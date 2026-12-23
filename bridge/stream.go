package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net/http"

	tr "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator"
)

func (p *upstreamPacket) decode(data []byte) bool {
	return json.Unmarshal(data, p) == nil && (p.Error == nil || string(p.Error) == "null") && !bytes.Equal(data, []byte("null"))
}

// Preserve complete SSE events across transport chunks. The SDK keeps tool IDs,
// partial argument strings and usage in a separate state per request.
func translateEvents(w http.ResponseWriter, r *http.Request, src io.Reader, spec protocolSpec, model string, raw, body []byte) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	out := flushingWriter{w}
	var state any
	failed := func() {
		_, _ = out.Write([]byte("event: response.failed\ndata: {\"type\":\"response.failed\",\"response\":{\"status\":\"failed\",\"error\":{\"code\":\"invalid_response\",\"message\":\"上游流中断或协议不匹配，请检查模型设置。\"}}}\n\n"))
	}
	const maxEvent = 4 << 20
	sc := bufio.NewScanner(io.LimitReader(src, maxReply))
	sc.Buffer(make([]byte, 32<<10), maxEvent)
	var data []byte
	sawFinish := false
	emit := func(packet []byte) bool {
		done := bytes.Equal(packet, []byte("[DONE]"))
		// The SDK can synthesize a completed event from [DONE] alone.
		var event upstreamPacket
		if (done && !sawFinish) || (!done && !event.decode(packet)) {
			failed()
			return true
		}
		sawFinish = sawFinish || spec.finished(&event)
		for _, event := range tr.TranslateStream(r.Context(), spec.format, responses, model, raw, body, append([]byte("data: "), packet...), &state) {
			event = bytes.TrimSpace(event)
			if len(event) == 0 {
				continue
			}
			if _, err := out.Write(append(event, '\n', '\n')); err != nil {
				return true
			}
			for _, typ := range []string{"response.completed", "response.failed", "response.incomplete", "error"} {
				if bytes.HasPrefix(event, []byte("event: "+typ+"\n")) {
					return true
				}
			}
		}
		return false
	}
	for sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			if len(data) > 0 && emit(data) {
				return
			}
			data = nil
		} else if value, found := bytes.CutPrefix(line, []byte("data:")); found {
			if len(data) > 0 {
				data = append(data, '\n')
			}
			data = append(data, bytes.TrimSpace(value)...)
			if len(data) > maxEvent {
				failed()
				return
			}
		}
	}
	if sc.Err() == nil {
		if len(data) > 0 && emit(data) {
			return
		}
		// Only a complete finish_reason lets the SDK finalize on transport EOF.
		if sawFinish && spec.finalizeOnEOF && emit([]byte("[DONE]")) {
			return
		}
	}
	failed()
}
