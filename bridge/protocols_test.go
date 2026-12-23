package main

import (
	"net/http"
	"testing"
)

func TestOfficialCompatibilityOverrides(t *testing.T) {
	for _, tc := range []struct{ protocol, root, want, model string }{
		{"chat", "https://generativelanguage.googleapis.com/v1beta", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "demo"},
		{"gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "https://generativelanguage.googleapis.com/v1beta/models/demo:generateContent", "models/demo"},
		{"chat", "https://example.test/v1beta", "https://example.test/v1beta/chat/completions", "models/demo"},
		{"chat", "https://api.anthropic.com", "https://api.anthropic.com/v1/chat/completions", "models/demo"},
	} {
		b, err := newBridge(config{Channels: []channel{{BaseURL: tc.root, Key: "fixture", Models: []route{{ID: "models/demo", Protocol: tc.protocol}}}}})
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
