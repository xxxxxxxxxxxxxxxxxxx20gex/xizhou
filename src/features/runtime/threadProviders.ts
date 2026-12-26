import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadStartParams } from "../../generated/app-server/v2/ThreadStartParams";
import { COMPAT_PROVIDER, LEGACY_PROVIDER } from "../models/modelDirectory";
import type { AppServerProcess, AppServerTransport } from "./appServerTransport";

type ProviderParams = Pick<ThreadStartParams, "model" | "modelProvider" | "config"> & { threadId?: string };

// Core uses the default provider for a fork unless the caller supplies the
// source identity. Resumes also need the original per-thread config after exit.
export async function prepareThreadProvider<T extends ProviderParams>(
  params: T, process: AppServerProcess, transport: AppServerTransport,
  read: (id: string) => Promise<Thread>,
): Promise<T> {
  const source = !params.modelProvider && params.threadId ? await read(params.threadId) : undefined;
  const provider = params.modelProvider ?? source?.modelProvider;
  if (!provider) throw new Error("无法确认会话渠道，请重新选择模型。");
  let overrides: ThreadStartParams["config"];
  const native = process.nativeProviders?.[provider];
  if (native && (provider.startsWith("xz-") || provider === LEGACY_PROVIDER)) {
    overrides = native;
  } else if (provider === COMPAT_PROVIDER || provider === LEGACY_PROVIDER) {
    if (!transport.prepareBridge) throw new Error("当前环境无法启动兼容组件。");
    const legacy = provider === LEGACY_PROVIDER;
    const base = await transport.prepareBridge(process.generation, legacy);
    overrides = { model_providers: { [provider]: {
      name: "xizhou", base_url: base, wire_api: "responses", requires_openai_auth: false,
      env_key: legacy ? "XIZHOU_KEY_LEGACY" : "XIZHOU_KEY_COMPAT",
      request_max_retries: 0, stream_max_retries: 0,
    } } };
  } else {
    throw new Error("原渠道不可用，请恢复渠道或新建对话。");
  }
  return {
    ...params, modelProvider: provider,
    ...(!params.model && source?.model && { model: source.model }),
    config: { ...overrides, ...params.config },
  };
}
