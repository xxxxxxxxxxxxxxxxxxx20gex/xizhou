package main

import (
	"encoding/json"
	"net/http"
	"os"
	"testing"
)

func TestOfficialCompatibilityOverrides(t *testing.T) {
	for _, tc := range []struct{ protocol, root, want, model string }{
		{"chat", "https://generativelanguage.googleapis.com/v1beta", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "demo"},
		{"gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "https://generativelanguage.googleapis.com/v1beta/models/demo:generateContent", "models/demo"},
		{"chat", "https://example.test/v1beta", "https://example.test/v1beta/chat/completions", "models/demo"},
		{"chat", "https://api.anthropic.com", "https://api.anthropic.com/v1/chat/completions", "models/demo"},
	} {
		b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{BaseURL: tc.root, Key: "fixture", Models: []route{{ID: "models/demo", Protocol: tc.protocol}}}}})
		if err != nil {
			t.Fatal(err)
		}
		target := b.routes["models/demo"]
		if tc.protocol == "gemini" && !target.GoogleAuth {
			t.Error("official Gemini endpoint requires Google credentials")
		}
		if got := protocols[tc.protocol].endpoint(target, false); got != tc.want || target.ID != tc.model {
			t.Errorf("%s sent to %s with model %q", tc.protocol, got, target.ID)
		}
	}
}

func TestSDKAndProtocolContracts(t *testing.T) {
	for name := range protocols {
		if !validProtocol(name) {
			t.Errorf("%s adapter or SDK translator incomplete", name)
		}
	}
	if validProtocol("unknown") {
		t.Fatal("unexpected protocol")
	}
	for _, tc := range []struct {
		name, base, suffix, header string
		google                     bool
	}{
		{"responses", "https://api.deepseek.com", "/responses", "Authorization", false},
		{"chat", "https://generativelanguage.googleapis.com/v1beta/openai", "/chat/completions", "Authorization", false},
		{"chat", "https://example.test/v1", "/chat/completions", "Authorization", true},
		{"claude", "https://api.anthropic.com", "/v1/messages", "X-Api-Key", false},
		{"claude", "https://api.deepseek.com", "/anthropic/v1/messages", "X-Api-Key", false},
		{"claude", "https://api.deepseek.com/anthropic", "/v1/messages", "X-Api-Key", false},
		{"claude", "https://example.test/anthropic", "/messages", "X-Api-Key", false},
		{"gemini", "https://generativelanguage.googleapis.com", "/v1beta/models/demo:generateContent", "X-Goog-Api-Key", true},
		{"gemini", "https://example.test", "/v1beta/models/demo:generateContent", "Authorization", false},
	} {
		d := destination{&channel{BaseURL: tc.base, Key: "fixture"}, route{ID: "models/demo", Protocol: tc.name, GoogleAuth: tc.google}}
		p := protocols[tc.name]
		if url := p.endpoint(d, false); url != tc.base+tc.suffix {
			t.Errorf("%s got %s", tc.name, url)
		}
		h := http.Header{}
		p.authorize(h, d)
		for _, key := range []string{"Authorization", "X-Api-Key", "X-Goog-Api-Key"} {
			if (h.Get(key) != "") != (tc.header == key) {
				t.Errorf("wrong %s header for %s", key, tc.name)
			}
		}
	}
}

func TestOfficialServicePaths(t *testing.T) {
	// Exercise the same relative paths the host sends to the bridge.
	var services map[string]struct{ Paths map[string]string }
	data, err := os.ReadFile("../src/features/models/compatibleServices.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &services); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ name, host, chat, responses, messages string }{
		{"bigmodel", "https://open.bigmodel.cn", "/api/paas/v4/chat/completions", "/api/v1/responses", "/api/anthropic/v1/messages"},
		{"bailian", "https://ws-test.cn-beijing.maas.aliyuncs.com", "/compatible-mode/v1/chat/completions", "/compatible-mode/v1/responses", "/apps/anthropic/v1/messages"},
	} {
		paths := services[tc.name].Paths
		b, err := newBridge(config{Token: fixtureToken, Channels: []channel{{
			BaseURL: tc.host + paths["responses"], ProtocolPaths: paths, Key: "fixture", Prefix: "xz-official/",
			Models: []route{{ID: "glm-5.3", Protocol: "responses", Protocols: []string{"responses", "chat", "claude"}}},
		}}})
		if err != nil {
			t.Fatal(err)
		}
		for protocol, expected := range map[string]string{"chat": tc.chat, "responses": tc.responses, "claude": tc.messages} {
			target := b.routes["xz-official."+protocol+"/glm-5.3"]
			if got := protocols[protocol].endpoint(target, true); got != tc.host+expected {
				t.Errorf("%s %s: got %s", tc.name, protocol, got)
			}
		}
	}
}
