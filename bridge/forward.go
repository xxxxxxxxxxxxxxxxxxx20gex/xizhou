package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/MoeForge/moego/ojson"
	tr "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator"
)

const maxReply = 32 << 20

func (b *bridge) forward(w http.ResponseWriter, r *http.Request, raw []byte, target destination, stream bool) {
	model := target.ID
	spec := protocols[target.Protocol]
	format := spec.format
	address := spec.endpoint(target, stream)
	if strings.HasSuffix(r.URL.Path, "/compact") {
		if format != responses {
			reject(w, 400, "当前协议无法远程压缩，请保留此会话并切回原模型或新建对话。")
			return
		}
		address += "/compact"
	}
	body := raw
	if format != responses {
		out := tr.TranslateRequestEnvelope(r.Context(), responses, format, tr.RequestEnvelope{Format: responses, Model: model, Body: raw, Stream: stream})
		if out.Err != nil || !json.Valid(out.Body) {
			reject(w, 400, "该请求无法转换为目标协议，请切换模型。")
			return
		}
		body = out.Body
		// Passing reasoning.effort through the Claude translator can invent
		// thinking.budget_tokens. Set native effort alongside any output format.
		if target.Protocol == "claude" && target.Effort != "" {
			var err error
			body, err = ojson.SetBytes(body, "output_config.effort", target.Effort)
			if err != nil {
				reject(w, 400, "无法设置 Messages 输出参数。")
				return
			}
		}
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, address, bytes.NewReader(body))
	if err != nil {
		reject(w, 400, "网关地址无效")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	if stream {
		req.Header.Set("Accept", "text/event-stream")
	}
	spec.authorize(req.Header, target)
	if format == responses {
		for _, key := range []string{"User-Agent", "OpenAI-Beta", "session_id", "originator", "x-codex-turn-state", "x-codex-turn-metadata", "x-client-request-id"} {
			if target.Prefix != "" && (key == "x-codex-turn-state" || key == "session_id" || key == "x-codex-turn-metadata") {
				continue
			}
			if v := r.Header.Get(key); v != "" {
				req.Header.Set(key, v)
			}
		}
	}
	res, err := b.client.Do(req)
	if err != nil {
		reject(w, 502, "上游请求失败，请检查连接和模型协议。")
		return
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		status := res.StatusCode
		if status < 400 {
			status = 400
		}
		message := "上游拒绝请求，请检查模型权限和协议。"
		switch status {
		case 401, 403:
			message = "当前渠道拒绝访问，请检查 API Key 和模型权限。"
		case 404:
			message = "当前渠道未找到模型或接口，请检查密钥分组、模型 ID 和服务地址。"
		}
		reject(w, status, message)
		return
	}
	if res.ContentLength > maxReply {
		reject(w, 502, "上游返回数据过大")
		return
	}
	var data []byte
	if !stream {
		data, err = io.ReadAll(io.LimitReader(res.Body, maxReply+1))
		if err != nil || len(data) > maxReply || !spec.validResult(data) {
			reject(w, 502, "上游未返回有效结果")
			return
		}
	}
	if format == responses {
		for _, key := range []string{"Content-Type", "x-request-id", "x-codex-turn-state", "x-models-etag", "openai-model"} {
			if target.Prefix != "" && (key == "x-codex-turn-state" || key == "openai-model") {
				continue
			}
			if v := res.Header.Get(key); v != "" {
				w.Header().Set(key, v)
			}
		}
		w.WriteHeader(res.StatusCode)
		if stream {
			target.relayResponses(flushingWriter{w}, res.Body)
		} else {
			_, _ = w.Write(target.scopeOutput(data))
		}
		return
	}
	if stream {
		translateEvents(w, r, res.Body, spec, model, raw, body)
		return
	}
	var state any
	translated := tr.TranslateNonStream(r.Context(), format, responses, model, raw, body, data, &state)
	if !json.Valid(translated) {
		reject(w, 502, "响应转换失败")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(translated)
}

// Do not let an empty/mismatched HTTP 200 envelope become a successful answer.
func (p protocolSpec) validResult(data []byte) bool {
	if p.format == responses {
		var result struct{ Error json.RawMessage }
		return json.Unmarshal(data, &result) == nil && (result.Error == nil || string(result.Error) == "null") && !bytes.Equal(data, []byte("null"))
	}
	var result upstreamPacket
	return result.decode(data) && p.hasResult(&result)
}

type flushingWriter struct{ http.ResponseWriter }

func (w flushingWriter) Write(p []byte) (int, error) {
	n, err := w.ResponseWriter.Write(p)
	if err == nil {
		err = http.NewResponseController(w.ResponseWriter).Flush()
	}
	return n, err
}
