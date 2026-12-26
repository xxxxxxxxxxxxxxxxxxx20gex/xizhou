import { activeChannel, defaultConversation } from "./channels";
import type { Channel, ModelProtocol, ModelRoute, ModelSettings, ProviderSettings, RouteIdentity } from "./types";

type SavedChoice = Pick<RouteIdentity, "channelId" | "originalId"> & { protocol?: ModelProtocol };

export interface ModelChoice {
  model: string;
  defaults: ModelSettings;
  protocol: ModelProtocol;
}

export function modelLabel(settings: ModelSettings) {
  return settings.route?.originalId || settings.modelId || "选择模型";
}

export function chooseModel(settings: ModelSettings, model: ModelChoice): ModelSettings {
  return settings.modelId === model.model ? settings : model.defaults;
}

function channelRoutes(channel: Channel): ModelRoute[] {
  if (channel.catalog.kind === "gateway") return channel.catalog.models;
  const id = channel.conversation.modelId;
  return id ? [{ id, protocol: "responses" }] : [];
}

// Picker IDs keep different channels/protocols distinct. Only the compatibility
// provider receives an alias on the wire. Native threads store the upstream ID.
export const COMPAT_PROVIDER = "xizhou_compat";
export const LEGACY_PROVIDER = "codex_shell_gateway";

function nativeChannel(provider?: string) {
  return provider?.startsWith("xz-") ? provider.slice(3) : undefined;
}

export function wireModel(settings: ModelSettings) {
  const { route, modelId } = settings;
  if (route?.provider === COMPAT_PROVIDER) return `xz-${route.channelId}.${route.protocol}/${route.originalId}`;
  return route && nativeChannel(route.provider) ? route.originalId : modelId;
}

export function threadModelParams(settings: ModelSettings) {
  const modelProvider = settings.route?.provider;
  return { model: wireModel(settings), ...(modelProvider && { modelProvider }) };
}

export function createModelDirectory(providers: ProviderSettings, keyed?: string[]) {
  const multi = providers.routed || providers.channels.length > 1;
  const native = !multi && providers.channels[0]?.catalog.kind === "vendorDefault";
  const channels = new Map(providers.channels.map(channel => [channel.id, channel]));
  const primary = activeChannel(providers);
  const routes = new Map<string, Map<string, ModelRoute>>();
  const legacyProtocols = new Map<string, ModelProtocol | null>();
  for (const channel of providers.channels) {
    const models = channelRoutes(channel);
    routes.set(channel.id, new Map(models.map(item => [item.id, item])));
    if (multi) for (const { id, protocol, protocols } of models) {
      rememberLegacy(id, protocol);
      for (const endpoint of protocols ?? []) rememberLegacy(`xz.${endpoint}/${id}`, endpoint);
    }
  }
  function rememberLegacy(id: string, protocol: ModelProtocol) {
    const previous = legacyProtocols.get(id);
    legacyProtocols.set(id, previous === undefined || previous === protocol ? protocol : null);
  }

  const active = primary && (!keyed || keyed.includes(primary.id)) ? primary : null;
  const available = active && routes.get(active.id);

  // Protocol-qualified IDs let Core keep a thread on its chosen endpoint even
  // after the default for that upstream model changes.
  function lookup(id: string, saved?: SavedChoice) {
    const raw = saved ? id === saved.originalId : !multi && (native || available?.has(id));
    const alias = raw ? null : /^xz(?:-([a-z0-9-]+))?(?:\.([a-z]+))?\/(.+)$/.exec(id);
    if (alias && !saved && !multi && (alias[1] || !alias[2])) return null;
    const channelId = saved?.channelId ?? (multi ? alias?.[1] : primary?.id);
    const channel = channelId && channels.get(channelId);
    if (!channel) return null;
    const original = saved?.originalId ?? alias?.[3] ?? id;
    const route = routes.get(channel.id)?.get(original);
    const protocol = route?.protocol ?? (native ? "responses" : null);
    if (!protocol) return null;
    const requested = saved?.protocol ?? alias?.[2];
    if (requested && requested !== protocol) {
      const alternate = route?.protocols?.find(p => p === requested);
      return alternate ? { channel, original, protocol: alternate } : null;
    }
    return { channel, original, protocol };
  }

  function protocolFor(id: string): ModelProtocol | null {
    return lookup(id)?.protocol ?? (multi ? legacyProtocols.get(id) : null) ?? null;
  }

  function bind(channel: Channel, id: string, protocol: ModelProtocol): ModelSettings {
    const route = routes.get(channel.id)?.get(id);
    const prefix = multi ? `xz-${channel.id}` : "xz";
    const modelId = (route?.protocols?.length ?? 0) > 1 ? `${prefix}.${protocol}/${id}` : multi ? `${prefix}/${id}` : id;
    const saved = channel.conversation;
    const preferences = protocol !== "responses" ? defaultConversation()
      : saved.modelId === id && route?.protocol === protocol ? saved : { ...defaultConversation(), verbosity: saved.verbosity };
    const provider = protocol === "responses" ? `xz-${channel.id}` : COMPAT_PROVIDER;
    return { ...preferences, modelId, route: { channelId: channel.id, originalId: id, provider, protocol } };
  }

  // History stays bound to its original station until the user selects a replacement.
  function resolve(id: string, saved?: SavedChoice): ModelSettings | null {
    const entry = lookup(id, saved);
    if (!entry || (keyed && !keyed.includes(entry.channel.id))) return null;
    return bind(entry.channel, entry.original, entry.protocol);
  }

  function recorded(id: string, provider: string) {
    const channelId = nativeChannel(provider);
    if (channelId) {
      const channel = channels.get(channelId);
      if (!channel || (keyed && !keyed.includes(channelId))) return { original: null, protocol: null };
      const route = routes.get(channelId)?.get(id);
      const supported = route?.protocol === "responses" || route?.protocols?.includes("responses");
      const original = supported || (native && !route) ? bind(channel, id, "responses") : null;
      return { original, protocol: "responses" as const };
    }
    if (provider === COMPAT_PROVIDER) {
      const match = /^xz-([a-z0-9-]+)\.(chat|claude|gemini)\/(.+)$/.exec(id);
      if (!match) return { original: null, protocol: null };
      const [, site, name, upstream] = match;
      const protocol = name as ModelProtocol;
      const channel = channels.get(site);
      const route = routes.get(site)?.get(upstream);
      const enabled = route?.protocol === protocol || route?.protocols?.includes(protocol);
      const original = channel && enabled && (!keyed || keyed.includes(site)) ? bind(channel, upstream, protocol) : null;
      return { original, protocol };
    }
    if (provider !== LEGACY_PROVIDER) return { original: null, protocol: null };
    const protocol = protocolFor(id);
    const model = resolve(id);
    return { original: model && current(model, protocol, provider), protocol };
  }

  function current(model: ModelSettings, protocol?: ModelProtocol | null, provider?: string) {
    const found = resolve(model.modelId, model.route);
    if (protocol !== undefined && found?.route?.protocol !== protocol) return null;
    if (!found?.route || (nativeChannel(provider) && provider !== found.route.provider)) return null;
    const route = provider === LEGACY_PROVIDER ? { ...found.route, provider } : found.route;
    return { ...model, modelId: found.modelId, route };
  }

  const defaultModel = active?.conversation.modelId ? resolve(active.conversation.modelId, {
    channelId: active.id, originalId: active.conversation.modelId,
  }) ?? defaultConversation() : defaultConversation();

  function choices(protocol?: ModelProtocol | null, provider?: string): ModelChoice[] {
    const channelId = nativeChannel(provider);
    const channel = channelId ? channels.get(channelId) : active;
    if (!channel || protocol === null || (keyed && !keyed.includes(channel.id))) return [];
    const result: ModelChoice[] = [];
    for (const route of routes.get(channel.id)!.values()) {
      const target = protocol ?? route.protocol;
      if (target !== route.protocol && !route.protocols?.includes(target)) continue;
      const defaults = bind(channel, route.id, target);
      result.push({ model: defaults.modelId, defaults, protocol: target });
    }
    return result;
  }

  function isPrimaryChoice(model: ModelSettings) {
    const route = model.route;
    return !!route && route.channelId === active?.id && available?.get(route.originalId)?.protocol === protocolFor(model.modelId);
  }

  return { defaultModel, resolve, recorded, current, protocolFor, choices, isPrimaryChoice,
    activeChannelId: primary?.id, hasAvailable: !!available?.size };
}

export type ModelDirectory = ReturnType<typeof createModelDirectory>;
