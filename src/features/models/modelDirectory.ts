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
  const routes = new Map<string, ModelRoute[]>();
  const allowed = new Map<string, Map<string, ModelProtocol>>();
  const legacyProtocols = new Map<string, ModelProtocol | null>();
  const positions = new Map<string, number>();
  for (const [index, channel] of providers.channels.entries()) {
    positions.set(channel.id, index + 1);
    const models = channelRoutes(channel);
    routes.set(channel.id, models);
    allowed.set(channel.id, new Map(models.map(item => [item.id, item.protocol])));
    if (multi) for (const { id, protocol } of models) {
      const previous = legacyProtocols.get(id);
      legacyProtocols.set(id, previous === undefined || previous === protocol ? protocol : null);
    }
  }

  // An old raw ID can identify a protocol without identifying a destination.
  function protocolFor(id: string): ModelProtocol | null {
    if (native) return "responses";
    if (!multi) return allowed.get(providers.channels[0]?.id)?.get(id) ?? null;
    const alias = /^xz-([^/]+)\/(.+)$/.exec(id);
    return alias ? allowed.get(alias[1])?.get(alias[2]) ?? null : legacyProtocols.get(id) ?? null;
  }

  function connected(channel: Channel) {
    return !keyed || keyed.includes(channel.id);
  }

  function identity(channel: Channel, originalId: string): RouteIdentity {
    return { channelId: channel.id, channelNumber: positions.get(channel.id)!, originalId };
  }

  function bind(channel: Channel, actual: ModelSettings) {
    const original = actual.modelId;
    return {
      ...actual, modelId: multi ? `xz-${channel.id}/${original}` : original,
      route: identity(channel, original),
    };
  }

  function preferences(channel: Channel, id: string) {
    if (allowed.get(channel.id)?.get(id) !== "responses" && !native) return { ...defaultConversation(), modelId: id };
    const saved = channel.conversation;
    return saved.modelId === id ? saved : { ...defaultConversation(), modelId: id, verbosity: saved.verbosity };
  }

  // Legacy sessions only recorded a raw ID. Multiple matches, a deleted alias or a missing
  // credential must never silently select another provider (even with the exact same ID).
  function resolve(id: string, saved?: RouteIdentity): ModelSettings | null {
    const alias = multi && !saved && /^xz-([^/]+)\/(.+)$/.exec(id);
    const original = saved?.originalId ?? (alias ? alias[2] : id);
    const channel = saved ? channels.get(saved.channelId)
      : alias ? channels.get(alias[1]) : multi ? null : providers.channels[0];
    if (!channel || !connected(channel) || (!original && !native) || (!native && !allowed.get(channel.id)?.has(original))) return null;
    return bind(channel, preferences(channel, original));
  }

  function current(model: ModelSettings, protocol?: ModelProtocol | null) {
    const found = resolve(model.modelId, model.route);
    if (protocol !== undefined && (!protocol || !found || protocolFor(found.modelId) !== protocol)) return null;
    return found ? { ...model, modelId: found.modelId, route: found.route } : null;
  }

  const primary = activeChannel(providers);
  const defaultModel = primary && connected(primary) && primary.conversation.modelId
    ? bind(primary, preferences(primary, primary.conversation.modelId)) : defaultConversation();

  function choices(): ModelChoice[] {
    return providers.channels.flatMap(channel => {
      if (!connected(channel)) return [];
      return routes.get(channel.id)!.map(({ id, protocol }) => {
        const defaults = bind(channel, preferences(channel, id));
        return { model: defaults.modelId, defaults, protocol };
      });
    });
  }

  const hasAvailable = providers.channels.some(channel => connected(channel) && routes.get(channel.id)!.length > 0);
  return { defaultModel, resolve, current, protocolFor, choices, hasAvailable };
}

export type ModelDirectory = ReturnType<typeof createModelDirectory>;
