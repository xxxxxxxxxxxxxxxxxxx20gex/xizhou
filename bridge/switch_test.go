package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestModelSwitchScopesReasoningToResponses(t *testing.T) {
	for _, prefix := range []string{"", "xz-station/"} {
		for _, protocol := range []string{"responses", "claude", "chat", "gemini"} {
			t.Run(prefix+protocol, func(t *testing.T) {
				var calls atomic.Int32
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					calls.Add(1)
					data, err := io.ReadAll(r.Body)
					if err != nil {
						t.Error(err)
						return
					}
					var req map[string]json.RawMessage
					if err := json.Unmarshal(data, &req); err != nil {
						t.Error(err)
						return
					}
					for _, text := range []string{"first question", "earlier answer", "new instructions", "follow-up"} {
						if !strings.Contains(string(data), text) {
							t.Errorf("lost history: %s", text)
						}
					}
					if protocol == "responses" {
						if !strings.Contains(string(req["reasoning"]), `"medium"`) {
							t.Error("native effort was dropped")
						}
					} else {
						for _, field := range []string{"reasoning", "thinking", "reasoning_effort", "thinkingConfig"} {
							if strings.Contains(string(data), `"`+field+`"`) {
								t.Errorf("inherited %s on %s", field, protocol)
							}
						}
					}
					w.WriteHeader(http.StatusBadRequest)
				}))
				defer server.Close()
				b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{Prefix: prefix, BaseURL: server.URL + "/v1", Key: "test", Models: []route{{ID: "demo", Protocol: protocol}}}}})
				if err != nil {
					t.Fatal(err)
				}
				w := httptest.NewRecorder()
				b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"`+prefix+`demo","stream":true,"reasoning":{"effort":"medium"},"input":[
                  {"type":"message","role":"user","content":[{"type":"input_text","text":"first question"}]},
                  {"type":"message","role":"assistant","content":[{"type":"output_text","text":"earlier answer"}]},
                  {"type":"message","role":"developer","content":[{"type":"input_text","text":"new instructions"}]},
                  {"type":"message","role":"user","content":[{"type":"input_text","text":"follow-up"}]}]}`))
				if calls.Load() != 1 || w.Code != http.StatusBadRequest {
					t.Errorf("upstream calls=%d, status=%d", calls.Load(), w.Code)
				}
			})
		}
	}
}

func TestExplicitRouteEffort(t *testing.T) {
	for _, tc := range []struct{ protocol, field, effort string }{
		{"claude", "output_config.effort", "high"},
		{"claude", "output_config.effort", "xhigh"},
		{"chat", "reasoning_effort", "high"},
		{"chat", "reasoning_effort", "max"},
		{"chat", "reasoning_effort", "none"},
		{"gemini", "generationConfig.thinkingConfig.thinkingLevel", "high"},
	} {
		t.Run(tc.protocol+"/"+tc.effort, func(t *testing.T) {
			seen := make(chan []byte, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				data, _ := io.ReadAll(r.Body)
				seen <- data
				w.WriteHeader(http.StatusBadRequest)
			}))
			defer server.Close()
			b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{BaseURL: server.URL + "/v1", Key: "fixture", Models: []route{{ID: "demo", Protocol: tc.protocol, Effort: tc.effort}}}}})
			if err != nil {
				t.Fatal(err)
			}
			w := httptest.NewRecorder()
			b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"demo","stream":true,"service_tier":"priority","text":{"verbosity":"low"},"reasoning":{"effort":"medium","summary":"auto"},"input":"test"}`))
			select {
			case data := <-seen:
				var value any
				if err := json.Unmarshal(data, &value); err != nil {
					t.Fatal(err)
				}
				for _, part := range strings.Split(tc.field, ".") {
					object, _ := value.(map[string]any)
					value = object[part]
				}
				if value != tc.effort || strings.Contains(string(data), "budget_tokens") || strings.Contains(string(data), "service_tier") || strings.Contains(string(data), "verbosity") {
					t.Errorf("unexpected upstream body %s", data)
				}
			default:
				t.Fatalf("no request, status %d", w.Code)
			}
		})
	}
}
