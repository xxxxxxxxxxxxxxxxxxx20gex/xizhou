package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

func TestPermissionResponseIsActionableAndDoesNotRetry(t *testing.T) {
	for status, hint := range map[int]string{403: "模型权限", 404: "密钥分组"} {
		var calls atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			http.Error(w, "private upstream detail", status)
		}))
		t.Cleanup(server.Close)
		b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{BaseURL: server.URL, Key: "test", Models: []route{{ID: "demo", Protocol: "responses"}}}}})
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"demo","input":[]}`))
		if w.Code != status || calls.Load() != 1 || !strings.Contains(w.Body.String(), hint) || strings.Contains(w.Body.String(), "private upstream detail") {
			t.Errorf("unexpected handling of status %d", status)
		}
	}
}

func TestRoutedRequestIsolation(t *testing.T) {
	var calls atomic.Int32
	const model = "org/Mixed"
	channels := []channel{}
	for _, site := range []string{"one", "two"} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			if r.Header.Get("Authorization") != "Bearer "+site || r.URL.Path != "/v1/responses" {
				t.Errorf("wrong route for %s", site)
			}
			if r.Header.Get("session_id") != "" || r.Header.Get("x-codex-turn-state") != "" {
				t.Error("forwarded upstream state")
			}
			var body struct {
				Model string
				Input []map[string]any
				Text  struct{ Verbosity string }
				Tools []any
				Cache string `json:"prompt_cache_key"`
			}
			if json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != model || body.Cache != "" ||
				body.Text.Verbosity != site || len(body.Input) != 2 || body.Input[0]["text"] != "xz-"+site+"/"+model ||
				body.Input[1]["image_url"] != "data:image/png;base64,abc" {
				t.Errorf("changed content or wrong upstream parameters for %s", site)
			}
			if (site == "one" && len(body.Tools) != 1) || (site == "two" && len(body.Tools) != 2) {
				t.Error("wrong web search policy")
			}
			_, _ = io.WriteString(w, `{"output":[]}`)
		}))
		t.Cleanup(server.Close)
		channels = append(channels, channel{Prefix: "xz-" + site + "/", BaseURL: server.URL + "/v1", Key: site, Verbosity: site, DisableSearch: site == "one", Models: []route{{ID: model, Protocol: "responses"}}})
	}
	b, err := newBridge(config{Token: fixtureToken, Channels: channels})
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for _, site := range []string{"one", "two", "one", "two"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			alias := "xz-" + site + "/" + model
			req := submit(b, "/v1/responses", `{"model":"`+alias+`","prompt_cache_key":"old","input":[{"text":"`+alias+`"},{"image_url":"data:image/png;base64,abc"}],"tools":[{"type":"web_search"},{"type":"function"}]}`)
			req.Header.Set("session_id", "old")
			req.Header.Set("x-codex-turn-state", "old")
			w := httptest.NewRecorder()
			b.ServeHTTP(w, req)
			if w.Code != 200 {
				t.Errorf("response %d", w.Code)
			}
		}()
	}
	wg.Wait()
	for _, raw := range []string{
		`{"model":"org/Mixed"}`, `{"model":"xz-one/org/mixed"}`, `{"model":"xz-gone/org/Mixed"}`,
		`{"model":"xz-two/org/Mixed","previous_response_id":"previous"}`,
		`{"model":"xz-two/org/Mixed","conversation":{"id":"foreign"}}`,
	} {
		w := httptest.NewRecorder()
		b.ServeHTTP(w, submit(b, "/v1/responses", raw))
		if w.Code != 400 {
			t.Errorf("unexpected status %d", w.Code)
		}
	}
	if calls.Load() != 4 {
		t.Errorf("unexpected request count %d", calls.Load())
	}
}

func TestSingleSiteBridgePreservesNativeHistory(t *testing.T) {
	const body = `{"model":"native","input":[{"type":"reasoning","encrypted_content":"opaque"}],"prompt_cache_key":"same-site"}`
	const reply = `{"output":[{"type":"reasoning","encrypted_content":"opaque"}]}`
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got, err := io.ReadAll(r.Body)
		if err != nil || string(got) != body || r.Header.Get("x-codex-turn-state") != "same-site" {
			t.Error("single-site request was rewritten")
		}
		_, _ = io.WriteString(w, reply)
	}))
	defer s.Close()
	b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{BaseURL: s.URL, Key: "mock", Models: []route{
		{ID: "native", Protocol: "responses"}, {ID: "translated", Protocol: "chat"},
	}}}})
	if err != nil {
		t.Fatal(err)
	}
	req := submit(b, "/v1/responses", body)
	req.Header.Set("x-codex-turn-state", "same-site")
	w := httptest.NewRecorder()
	b.ServeHTTP(w, req)
	if w.Code != http.StatusOK || w.Body.String() != reply {
		t.Error("single-site response was rewritten")
	}
}

func TestScopedHistorySurvivesSameDestinationOnly(t *testing.T) {
	a := destination{&channel{Prefix: "xz-a/"}, route{ID: "model", Protocol: "responses"}}
	b := destination{&channel{Prefix: "xz-b/"}, a.route}
	const opaque = `{"type":"reasoning","encrypted_content":"opaque","summary":[]}`
	const compaction = `{"type":"compaction","encrypted_content":"compact"}`
	w := httptest.NewRecorder()
	a.relayResponses(flushingWriter{w}, strings.NewReader("event: response.output_item.done\r\ndata: "+`{"item":`+opaque+`}`+"\r\n\r\n"))
	if !strings.Contains(w.Body.String(), `"encrypted_content":"xz1:xz-a/opaque"`) {
		t.Fatal("missing SSE item provenance")
	}
	response := a.scopeOutput([]byte(`{"response":{"output":[` + opaque + `,{"type":"message","text":"opaque"}]}}`))
	if !strings.Contains(string(response), "xz1:xz-a/opaque") || !strings.Contains(string(response), `"text":"opaque"`) {
		t.Error("response provenance")
	}
	for _, item := range []string{opaque, compaction} {
		tagged := a.scopeOutput([]byte(`{"output":[` + item + `]}`))
		raw := []byte(strings.Replace(string(tagged), `"output"`, `"input"`, 1))
		original, err := a.upstreamBody(raw)
		if err != nil || strings.Contains(string(original), a.scope()) || !strings.Contains(string(original), `"encrypted_content":"`) {
			t.Fatal("lost same-channel history")
		}
		other, err := b.upstreamBody(raw)
		if item == opaque && (err != nil || !strings.Contains(string(other), `"input":[]`)) {
			t.Fatal("forwarded private reasoning")
		}
		if item == compaction && err == nil {
			t.Fatal("expected incompatible compacted history to stop before network I/O")
		}
	}
	if _, err := a.upstreamBody([]byte(`{"input":[` + compaction + `]}`)); err == nil {
		t.Fatal("unknown compaction provenance")
	}
}

func TestGeminiAuthenticationMatchesSource(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		google := strings.HasSuffix(r.URL.Path, "native:generateContent")
		if (r.Header.Get("X-Goog-Api-Key") == "mock") != google || (r.Header.Get("Authorization") == "Bearer mock") == google {
			t.Error("incorrect Gemini authentication")
		}
		_, _ = io.WriteString(w, `{"candidates":[{"content":{"parts":[{"text":"OK"}]},"finishReason":"STOP"}]}`)
	}))
	defer s.Close()
	b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{Prefix: "xz-a/", BaseURL: s.URL + "/v1", Key: "mock", Models: []route{
		{ID: "models/native", Protocol: "gemini", GoogleAuth: true}, {ID: "custom", Protocol: "gemini"},
	}}}})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"models/native", "custom"} {
		w := httptest.NewRecorder()
		b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"xz-a/`+id+`","input":"test"}`))
		if w.Code != 200 {
			t.Errorf("status %d", w.Code)
		}
	}
}

func TestMultipleProtocolsKeepOriginalModelAndOnlyPrimaryEffort(t *testing.T) {
	for _, prefix := range []string{"", "xz-station/"} {
		var calls atomic.Int32
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			calls.Add(1)
			var body map[string]any
			if json.NewDecoder(r.Body).Decode(&body) != nil || body["model"] != "team/Shared" || r.URL.Path != "/v1/responses" {
				t.Error("protocol-specific alias leaked or reached the wrong endpoint")
			}
			_, _ = io.WriteString(w, `{"output":[]}`)
		}))
		b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{Prefix: prefix, BaseURL: s.URL + "/v1", Key: "mock", Models: []route{
			{ID: "team/Shared", Protocol: "claude", Protocols: []string{"claude", "responses", "chat"}, Effort: "high"},
		}}}})
		if err != nil {
			s.Close()
			t.Fatal(err)
		}
		base := "xz"
		if prefix != "" {
			base = "xz-station"
		}
		if b.routes[base+".chat/team/Shared"].Effort != "" || b.routes[base+".claude/team/Shared"].Effort != "high" {
			t.Error("effort crossed protocol boundaries")
		}
		for protocol, code := range map[string]int{"responses": 200, "gemini": 400} {
			w := httptest.NewRecorder()
			b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"`+base+"."+protocol+`/team/Shared"}`))
			if w.Code != code {
				t.Errorf("%s: got %d", protocol, w.Code)
			}
		}
		s.Close()
		if calls.Load() != 1 {
			t.Error("unadvertised endpoint was contacted")
		}
	}
}
