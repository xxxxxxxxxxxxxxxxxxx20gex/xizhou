import { expect, it, vi } from "vitest";
import { AppServerClient } from "./appServerClient";
import { FakeTransport } from "./appServerClientTestSupport";

class ProvidersTransport extends FakeTransport {
  prepareBridge = vi.fn<(generation: number, legacy: boolean) => Promise<string>>(async () => "http://127.0.0.1:53001/v1");
  returnedProvider?: string;

  override async start() {
    return { ...await super.start(), nativeProviders: { "xz-a": {}, "xz-b": { model_verbosity: "low" } } };
  }

  override async send(line: string) {
    await super.send(line);
    const { id, method, params } = JSON.parse(line);
    if (!method?.startsWith("thread/")) return;
    const modelProvider = this.returnedProvider ?? params.modelProvider ?? "xz-b";
    const thread = { id: "t", modelProvider, model: "team/raw", turns: [] };
    this.emit({ id, result: { thread, modelProvider } });
  }
}

async function setup() {
  const transport = new ProvidersTransport();
  const client = new AppServerClient(transport);
  await client.start();
  return { client, transport };
}

it("lists all providers and takes the provider and model from history on resume and fork", async () => {
  const { client, transport } = await setup();
  await client.listThreads({ limit: 20 });
  expect(transport.sent[transport.sent.length - 1]?.params).toEqual({ modelProviders: [], limit: 20 });
  await client.startThread({ modelProvider: "xz-a", model: "team/raw" });
  await client.resumeThread({ threadId: "t", excludeTurns: true });
  await client.forkThread({ threadId: "t", ephemeral: true });
  const params = { model: "team/raw", modelProvider: "xz-b", config: { model_verbosity: "low" } };
  expect(transport.sent.slice(-4)).toMatchObject([
    { method: "thread/read", params: { includeTurns: false } },
    { method: "thread/resume", params },
    { method: "thread/read", params: { includeTurns: false } },
    { method: "thread/fork", params },
  ]);
  expect(transport.prepareBridge).not.toHaveBeenCalled();
});

it("isolates a missing translator and refuses mismatched or unavailable providers", async () => {
  const { client, transport } = await setup();
  transport.prepareBridge.mockRejectedValueOnce(new Error("missing translator"));
  await expect(client.startThread({ modelProvider: "xizhou_compat" })).rejects.toThrow("missing translator");
  await expect(client.startThread({ modelProvider: "xz-removed" })).rejects.toThrow("原渠道");
  expect(transport.sent.some(m => m.method === "thread/start")).toBe(false);
  await client.startThread({ modelProvider: "xz-a", model: "team/raw" });
  transport.returnedProvider = "xz-b";
  await expect(client.startThread({ modelProvider: "xz-a" })).rejects.toThrow("渠道与会话不一致");
  expect(transport.prepareBridge).toHaveBeenCalledTimes(1);
});

it("resumes single-site legacy history directly when Core registered the original provider", async () => {
  class SingleStation extends ProvidersTransport {
    override async start() {
      const process = await super.start();
      return { ...process, nativeProviders: { ...process.nativeProviders, codex_shell_gateway: {} } };
    }
  }
  const transport = new SingleStation();
  const client = new AppServerClient(transport);
  await client.start();
  await client.resumeThread({ threadId: "t", modelProvider: "codex_shell_gateway", model: "team/raw" });
  expect(transport.prepareBridge).not.toHaveBeenCalled();
});

it.each(["codex_shell_gateway", "xizhou_compat"])("prepares only %s while preserving plugin restrictions", async modelProvider => {
  const { client, transport } = await setup();
  const config = { web_search: "disabled", mcp_servers: {}, features: { shell_tool: false } };
  await client.startThread({ modelProvider, config });
  const legacy = modelProvider === "codex_shell_gateway";
  expect(transport.prepareBridge).toHaveBeenCalledWith(1, legacy);
  expect(transport.sent[transport.sent.length - 1]?.params).toMatchObject({ modelProvider, config: {
    ...config, model_providers: { [modelProvider]: {
      env_key: legacy ? "XIZHOU_KEY_LEGACY" : "XIZHOU_KEY_COMPAT",
      base_url: "http://127.0.0.1:53001/v1", wire_api: "responses",
    } },
  } });
});
