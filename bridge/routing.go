package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strings"
)

// Each alias is looked up before conversion. Keep IDs in history, nested tool
// inputs, numeric values and user text intact even if they contain the alias.
func (d destination) upstreamBody(raw []byte) ([]byte, error) {
	var request map[string]json.RawMessage
	if json.Unmarshal(raw, &request) != nil {
		return nil, errors.New("请求格式无效。")
	}
	for _, field := range []string{"previous_response_id", "conversation"} {
		if v := request[field]; len(v) > 0 && string(v) != "null" && string(v) != "\"\"" {
			return nil, errors.New("切换渠道需要完整的对话历史，请新建对话。")
		}
	}
	// Core retains the previous turn's effort when turn/start sends null.
	// Only an explicit route setting can opt into translated reasoning.
	if d.Protocol != "responses" {
		delete(request, "reasoning")
		delete(request, "service_tier")
		if d.Effort != "" && (d.Protocol == "chat" || d.Protocol == "gemini") {
			request["reasoning"], _ = json.Marshal(map[string]string{"effort": d.Effort})
		}
	} else if d.Prefix == "" {
		return raw, nil
	}
	if d.Prefix == "" {
		return json.Marshal(request)
	}
	request["model"], _ = json.Marshal(d.ID)
	// Upstream identifiers are scoped to one credential. Codex supplies the full input.
	delete(request, "prompt_cache_key")
	delete(request, "prompt_cache_retention")
	if d.DisableSearch && len(request["tools"]) > 0 {
		var tools []json.RawMessage
		if json.Unmarshal(request["tools"], &tools) == nil {
			keep := tools[:0]
			for _, tool := range tools {
				var t struct{ Type string }
				if json.Unmarshal(tool, &t) == nil && strings.HasPrefix(t.Type, "web_search") {
					continue
				}
				keep = append(keep, tool)
			}
			request["tools"], _ = json.Marshal(keep)
		}
	}
	if d.Verbosity != "" && d.Protocol == "responses" {
		var text map[string]json.RawMessage
		if v := request["text"]; len(v) > 0 && json.Unmarshal(v, &text) != nil {
			return nil, errors.New("文本参数格式无效。")
		}
		if text == nil {
			text = make(map[string]json.RawMessage)
		}
		text["verbosity"], _ = json.Marshal(d.Verbosity)
		request["text"], _ = json.Marshal(text)
	}
	// An upstream can only decrypt its own reasoning tokens. Never relay these
	// opaque items to another account. Preserve visible messages and tool results.
	if input := request["input"]; bytes.Contains(input, []byte(`"encrypted_content"`)) && len(input) > 0 && input[0] == '[' {
		var items []json.RawMessage
		if json.Unmarshal(input, &items) != nil {
			return nil, errors.New("会话内容无法读取。")
		}
		keep := items[:0]
		for _, item := range items {
			if bytes.Contains(item, []byte(`"encrypted_content"`)) {
				var info struct {
					Type      string
					Encrypted string `json:"encrypted_content"`
				}
				if json.Unmarshal(item, &info) == nil && info.Encrypted != "" {
					if original, match := strings.CutPrefix(info.Encrypted, d.scope()); match && d.Protocol == "responses" {
						var value map[string]json.RawMessage
						_ = json.Unmarshal(item, &value)
						value["encrypted_content"], _ = json.Marshal(original)
						item, _ = json.Marshal(value)
					} else if info.Type == "reasoning" {
						continue
					} else {
						return nil, errors.New("历史包含无法转移的压缩内容，请使用原渠道或新建对话。")
					}
				}
			}
			keep = append(keep, item)
		}
		request["input"], _ = json.Marshal(keep)
	}
	return json.Marshal(request)
}

// Core treats encrypted_content as opaque and persists it with the turn. Scope only
// Responses output items, never text, nested tool results or the user's input.
func (d destination) scope() string { return "xz1:" + d.Prefix }

func (d destination) scopeOutput(data []byte) []byte {
	if d.Prefix == "" || !bytes.Contains(data, []byte(`"encrypted_content"`)) {
		return data
	}
	var packet map[string]any
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if decoder.Decode(&packet) != nil {
		return data
	}
	changed := false
	tag := func(value any) {
		item, _ := value.(map[string]any)
		if text, _ := item["encrypted_content"].(string); text != "" {
			item["encrypted_content"] = d.scope() + text
			changed = true
		}
	}
	tag(packet["item"])
	response, _ := packet["response"].(map[string]any)
	if response == nil {
		response = packet
	}
	output, _ := response["output"].([]any)
	for _, item := range output {
		tag(item)
	}
	if !changed {
		return data
	}
	out, _ := json.Marshal(packet)
	return out
}

func (d destination) relayResponses(out flushingWriter, body io.Reader) {
	src := io.LimitReader(body, maxReply)
	if d.Prefix == "" {
		_, _ = io.Copy(out, src)
		return
	}
	// Streaming deltas pass through without JSON decoding. Buffer at most one SSE line.
	reader := bufio.NewReader(src)
	writer := bufio.NewWriter(out)
	for {
		line, err := reader.ReadBytes('\n')
		if data, ok := bytes.CutPrefix(line, []byte("data:")); ok && bytes.Contains(data, []byte(`"encrypted_content"`)) {
			packet := d.scopeOutput(bytes.TrimSpace(data))
			line = append(append([]byte("data: "), packet...), '\n')
		}
		if _, writeErr := writer.Write(line); writeErr != nil {
			return
		}
		if len(bytes.TrimSpace(line)) == 0 || err != nil {
			if writer.Flush() != nil || err != nil {
				return
			}
		}
	}
}
