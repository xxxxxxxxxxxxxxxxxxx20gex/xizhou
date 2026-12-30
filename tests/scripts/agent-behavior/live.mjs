// Invoked only by the ignored Windows test. Never look up a channel in JavaScript.
import { stdin } from "node:process";
import { text } from "node:stream/consumers";
import { boardTool } from "./board.mjs";
import { checkBoard } from "./run.mjs";

const [catalog, model, scenario] = process.argv.slice(2);
const { endpoint, token } = JSON.parse(await text(stdin));
if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(endpoint)) throw Error("Expected the local test bridge");

// Allow only the synthetic tool. Exclude local skill paths and client metadata
// from the sample. Real model decisions and tool outputs still go through Core.
async function respond(payload) {
  if (payload.input.some(item => item.type === "additional_tools")) throw Error("Unsupported native tool surface");
  const input = payload.input.map(item => item.type === "message" ? {
    ...item, content: item.content.filter(part => !part.text?.startsWith("<skills_instructions>")),
  } : item);
  const body = {
    model, input, stream: true, store: false, max_output_tokens: 512, parallel_tool_calls: false,
    tools: payload.tools.filter(tool => tool.name === boardTool.name),
  };
  const response = await fetch(endpoint + "/responses", {
    method: "POST", signal: AbortSignal.timeout(40000), redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error("Model request failed, HTTP " + response.status);
  let stream = "";
  const decoder = new TextDecoder();
  for await (const part of response.body) {
    stream += decoder.decode(part, { stream: true });
    if (stream.length > 512 * 1024) throw Error("Probe response too large");
  }
  return stream + decoder.decode();
}

await checkBoard(catalog, model, { scenario, respond });
