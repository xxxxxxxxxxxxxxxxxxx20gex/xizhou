package main

import (
	"net/http"
	"testing"
)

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
