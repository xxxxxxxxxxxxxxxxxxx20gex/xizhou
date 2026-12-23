import { activeChannel, defaultConversation } from "./channels";
import type { Channel, ModelProtocol, ModelRoute, ModelSettings, ProviderSettings, RouteIdentity } from "./types";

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

// Look up by exact channel + upstream ID. The alias exists only inside Core and the local bridge.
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
  function lookup(id: string, saved?: RouteIdentity) {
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
    if (alias?.[2] && alias[2] !== protocol) {
      const alternate = route?.protocols?.find(p => p === alias[2]);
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
    return { ...preferences, modelId, route: { channelId: channel.id, originalId: id } };
  }

  // History stays bound to its original station until the user selects a replacement.
  function resolve(id: string, saved?: RouteIdentity): ModelSettings | null {
    const entry = lookup(id, saved);
    if (!entry || (keyed && !keyed.includes(entry.channel.id))) return null;
    return bind(entry.channel, entry.original, entry.protocol);
  }

  function current(model: ModelSettings, protocol?: ModelProtocol | null) {
    const found = resolve(model.modelId, model.route);
    if (protocol !== undefined && (!protocol || !found || protocolFor(found.modelId) !== protocol)) return null;
    return found ? { ...model, modelId: found.modelId, route: found.route } : null;
  }

  const defaultModel = active?.conversation.modelId ? resolve(active.conversation.modelId, {
    channelId: active.id, originalId: active.conversation.modelId,
  }) ?? defaultConversation() : defaultConversation();

  function choices(protocol?: ModelProtocol | null): ModelChoice[] {
    if (!active || !available || protocol === null) return [];
    const result: ModelChoice[] = [];
    for (const route of available.values()) {
      const target = protocol ?? route.protocol;
      if (target !== route.protocol && !route.protocols?.includes(target)) continue;
      const defaults = bind(active, route.id, target);
      result.push({ model: defaults.modelId, defaults, protocol: target });
    }
    return result;
  }

  function isPrimaryChoice(model: ModelSettings) {
    const route = model.route;
    return !!route && route.channelId === active?.id && available?.get(route.originalId)?.protocol === protocolFor(model.modelId);
  }

  return { defaultModel, resolve, current, protocolFor, choices, isPrimaryChoice,
    activeChannelId: primary?.id, hasAvailable: !!available?.size };
}

export type ModelDirectory = ReturnType<typeof createModelDirectory>;
