// xizhou-bridge is private to one app-server session. Its parent keeps stdin
// open; no configuration file, external listener or management API is needed.
package main

import (
	"bufio"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode"
)

type route struct {
	ID         string
	Protocol   string
	Protocols  []string
	Effort     string
	GoogleAuth bool
}
type channel struct {
	Prefix        string
	BaseURL       string
	ProtocolPaths map[string]string
	Key           string
	Models        []route
	Verbosity     string
	DisableSearch bool
}

type config struct {
	Token    string
	Channels []channel
}

type destination struct {
	*channel
	route
}

type bridge struct {
	token  string
	routes map[string]destination
	client *http.Client
	slots  chan struct{}
}

func newBridge(cfg config) (*bridge, error) {
	if token, err := hex.DecodeString(cfg.Token); err != nil || len(token) != 32 {
		return nil, errors.New("invalid session token")
	}
	if len(cfg.Channels) == 0 {
		return nil, errors.New("no channels")
	}
	routes := make(map[string]destination)
	prefixes := make(map[string]bool)
	checked := make(map[string]bool)
	for i := range cfg.Channels {
		ch := &cfg.Channels[i]
		u, err := url.Parse(strings.TrimRight(ch.BaseURL, "/"))
		if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery || ch.Key == "" || len(ch.Models) == 0 || len(ch.Models) > 1000 {
			return nil, errors.New("invalid gateway")
		}
		local := u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1"
		if u.Scheme != "https" && !(u.Scheme == "http" && local) {
			return nil, errors.New("invalid transport")
		}
		if prefixes[ch.Prefix] || (ch.Prefix == "" && len(cfg.Channels) > 1) ||
			(ch.Prefix != "" && (!strings.HasSuffix(ch.Prefix, "/") || strings.Count(ch.Prefix, "/") != 1)) {
			return nil, errors.New("invalid route prefix")
		}
		prefixes[ch.Prefix] = true
		ch.BaseURL = u.String()
		prefix := strings.TrimSuffix(ch.Prefix, "/")
		if prefix == "" {
			prefix = "xz"
		}
		register := func(alias string, m route) error {
			if !checked[m.Protocol] {
				if !validProtocol(m.Protocol) {
					return errors.New("unsupported model protocol")
				}
				checked[m.Protocol] = true
			}
			if !validModel(m.ID, m.Protocol) || routes[alias].channel != nil {
				return errors.New("invalid model")
			}
			routes[alias] = ch.destination(m)
			return nil
		}
		for _, m := range ch.Models {
			// Core defaults and pre-existing threads can still use the original ID.
			if err := register(ch.Prefix+m.ID, m); err != nil {
				return nil, err
			}
			for _, protocol := range m.Protocols {
				target := m
				target.Protocol = protocol
				if protocol != m.Protocol {
					target.Effort = ""
				}
				if err := register(prefix+"."+protocol+"/"+m.ID, target); err != nil {
					return nil, err
				}
			}
		}
	}
	return &bridge{token: cfg.Token, routes: routes,
		slots: make(chan struct{}, 8),
		client: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
			Timeout:       15 * time.Minute,
			Transport:     &http.Transport{MaxIdleConns: 8, IdleConnTimeout: 60 * time.Second, TLSHandshakeTimeout: 12 * time.Second, ResponseHeaderTimeout: 120 * time.Second},
		}}, nil
}

func validModel(id, protocol string) bool {
	if len(id) == 0 || len(id) > 256 || strings.TrimSpace(id) != id || strings.IndexFunc(id, unicode.IsControl) != -1 {
		return false
	}
	if protocol != "gemini" {
		return true
	}
	name := strings.TrimPrefix(id, "models/")
	return name != "" && name != "." && name != ".." && !strings.ContainsAny(name, "/\\:?#%")
}

func main() {
	// A dedicated pipe carries the upstream key once. Never log SDK payloads.
	input := bufio.NewReader(io.LimitReader(os.Stdin, 8*1024*1024))
	line, err := input.ReadBytes('\n')
	if err != nil {
		os.Exit(1)
	}
	var cfg config
	if json.Unmarshal(line, &cfg) != nil {
		os.Exit(1)
	}
	b, err := newBridge(cfg)
	if err != nil {
		os.Exit(1)
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		os.Exit(1)
	}
	server := &http.Server{Handler: b, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32768, ErrorLog: log.New(io.Discard, "", 0)}
	if json.NewEncoder(os.Stdout).Encode(map[string]any{"port": ln.Addr().(*net.TCPAddr).Port}) != nil {
		os.Exit(1)
	}
	go func() {
		_, _ = input.ReadByte()
		server.Close()
	}()
	if err = server.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		os.Exit(1)
	}
}

func reject(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"type": "gateway_error", "message": msg}})
}

func (b *bridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost || (r.URL.Path != "/v1/responses" && r.URL.Path != "/v1/responses/compact") || r.URL.IsAbs() || r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+b.token)) != 1 {
		reject(w, 403, "Local connection rejected")
		return
	}
	select {
	case b.slots <- struct{}{}:
		defer func() { <-b.slots }()
	default:
		reject(w, 429, "本地兼容通道繁忙")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20))
	if err != nil {
		reject(w, 413, "请求过大或读取失败")
		return
	}
	var req struct {
		Model  string
		Stream bool
	}
	if json.Unmarshal(raw, &req) != nil {
		reject(w, 400, "模型请求格式无效。")
		return
	}
	target, ok := b.routes[req.Model]
	if !ok {
		reject(w, 400, "模型或渠道不可用，请重新选择模型或检查渠道密钥。")
		return
	}
	if target.Prefix != "" || target.Protocol != "responses" || req.Model != target.ID {
		raw, err = target.upstreamBody(raw)
		if err != nil {
			reject(w, 400, err.Error())
			return
		}
	}
	b.forward(w, r, raw, target, req.Stream)
}
