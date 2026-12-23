package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	tr "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator"
	_ "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator/builtin"
)

const responses = tr.FormatOpenAIResponse

// The SDK owns payload translation. This table owns the HTTP contract and the
// evidence required to accept a translated reply as complete.
type protocolSpec struct {
	format        tr.Format
	endpoint      func(destination, bool) string
	authorize     func(http.Header, destination)
	hasResult     func(*upstreamPacket) bool
	finished      func(*upstreamPacket) bool
	finalizeOnEOF bool
}

type upstreamPacket struct {
	Error   json.RawMessage
	Type    string
	Choices []struct {
		Reason string `json:"finish_reason"`
	}
	Candidates []struct{ FinishReason string }
	Content    []struct{}
}

func bearer(h http.Header, d destination) { h.Set("Authorization", "Bearer "+d.Key) }

// Normalize once, after the exact alias has been captured. Only the official
// service roots have known sibling paths. Relay prefixes and IDs are opaque.
func (ch *channel) destination(m route) destination {
	root := ch.BaseURL
	if path := ch.ProtocolPaths[m.Protocol]; path != "" {
		// The host and credential always come from the validated channel.
		u, _ := url.Parse(root)
		u.Path, u.RawPath = path, ""
		root = u.String()
	}
	switch root {
	case "https://generativelanguage.googleapis.com", "https://generativelanguage.googleapis.com/v1",
		"https://generativelanguage.googleapis.com/v1beta", "https://generativelanguage.googleapis.com/v1beta/openai":
		switch m.Protocol {
		case "chat":
			root = "https://generativelanguage.googleapis.com/v1beta/openai"
			m.ID = strings.TrimPrefix(m.ID, "models/")
		case "gemini":
			root = "https://generativelanguage.googleapis.com/v1beta"
			m.GoogleAuth = true
		}
	case "https://api.anthropic.com":
		if m.Protocol == "chat" {
			root += "/v1"
		}
	}
	if root != ch.BaseURL {
		site := *ch
		site.BaseURL = root
		ch = &site
	}
	return destination{ch, m}
}

var protocols = map[string]protocolSpec{
	"responses": {
		format:    responses,
		endpoint:  func(d destination, _ bool) string { return d.BaseURL + "/responses" },
		authorize: bearer,
	},
	"chat": {
		format:        tr.FormatOpenAI,
		endpoint:      func(d destination, _ bool) string { return d.BaseURL + "/chat/completions" },
		authorize:     bearer,
		hasResult:     func(p *upstreamPacket) bool { return len(p.Choices) > 0 },
		finished:      func(p *upstreamPacket) bool { return len(p.Choices) > 0 && p.Choices[0].Reason != "" },
		finalizeOnEOF: true,
	},
	"claude": {
		format: tr.FormatClaude,
		endpoint: func(d destination, _ bool) string {
			root := d.BaseURL
			u, _ := url.Parse(root)
			if strings.EqualFold(u.Hostname(), "api.deepseek.com") && (u.Path == "" || u.Path == "/v1" || u.Path == "/anthropic") {
				u.Path = "/anthropic/v1/messages"
				return u.String()
			}
			if u.Path == "" {
				root += "/v1"
			}
			return root + "/messages"
		},
		authorize: func(h http.Header, d destination) {
			h.Set("X-Api-Key", d.Key)
			h.Set("Anthropic-Version", "2023-06-01")
		},
		hasResult: func(p *upstreamPacket) bool { return len(p.Content) > 0 },
		finished:  func(p *upstreamPacket) bool { return p.Type == "message_stop" },
	},
	"gemini": {
		format: tr.FormatGemini,
		endpoint: func(d destination, stream bool) string {
			method := ":generateContent"
			if stream {
				method = ":streamGenerateContent?alt=sse"
			}
			root := strings.TrimSuffix(d.BaseURL, "/v1")
			if !strings.HasSuffix(root, "/v1beta") {
				root += "/v1beta"
			}
			return root + "/models/" + url.PathEscape(strings.TrimPrefix(d.ID, "models/")) + method
		},
		authorize: func(h http.Header, d destination) {
			if d.GoogleAuth {
				h.Set("X-Goog-Api-Key", d.Key)
			} else {
				bearer(h, d)
			}
		},
		hasResult:     func(p *upstreamPacket) bool { return len(p.Candidates) > 0 },
		finished:      func(p *upstreamPacket) bool { return len(p.Candidates) > 0 && p.Candidates[0].FinishReason != "" },
		finalizeOnEOF: true,
	},
}

// Check registration once at startup. A missing SDK translator can otherwise
// pass through a request unchanged to an incompatible endpoint.
func validProtocol(name string) bool {
	p, ok := protocols[name]
	if !ok || p.endpoint == nil || p.authorize == nil {
		return false
	}
	return p.format == responses || (p.finished != nil && p.hasResult != nil && tr.HasRequestTransformer(responses, p.format) &&
		tr.HasStreamResponseTransformer(responses, p.format) &&
		tr.HasNonStreamResponseTransformer(responses, p.format))
}
