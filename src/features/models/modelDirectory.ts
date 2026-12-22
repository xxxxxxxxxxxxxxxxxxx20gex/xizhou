import type { Model } from "../../generated/app-server/v2/Model";
import { activeChannel, appendOpenAiBuiltinModels, defaultConversation, reconcileConversation, selectModel } from "./channels";
import { gatewayModels } from "./gatewayModels";
import type { Channel, ModelRoute, ModelSettings, ProviderSettings, RouteIdentity } from "./types";

export interface ModelChoice extends Model {
  defaults?: ModelSettings;
  needsKey?: boolean;
  publicOnly?: boolean;
}

export function modelLabel(settings: ModelSettings) {
  return settings.route?.originalId || settings.modelId || "选择模型";
}

export function modelTitle(settings: ModelSettings) {
  return [modelLabel(settings), settings.route?.channelName].filter(Boolean).join(" · ");
}

export function chooseModel(settings: ModelSettings, model: ModelChoice): ModelSettings {
  return settings.modelId === model.model ? settings : model.defaults ?? selectModel(settings, model.model, model);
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
  const allowed = new Map<string, Set<string>>();
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const channel of providers.channels) {
    if (names.has(channel.name)) repeated.add(channel.name);
    names.add(channel.name);
    const models = channelRoutes(channel);
    routes.set(channel.id, models);
    allowed.set(channel.id, new Set(models.map(item => item.id)));
  }

  function connected(channel: Channel) {
    return !keyed || keyed.includes(channel.id);
  }

  function identity(channel: Channel, originalId: string): RouteIdentity {
    const channelName = repeated.has(channel.name) ? `${channel.name} · ${channel.id.slice(-8)}` : channel.name;
    return { channelId: channel.id, channelName, originalId };
  }

  function bind(channel: Channel, actual: ModelSettings) {
    const original = actual.modelId;
    return {
      ...actual, modelId: multi ? `xz-${channel.id}/${original}` : original,
      route: identity(channel, original),
    };
  }

  // Legacy sessions only recorded a raw ID. Multiple matches, a deleted alias or a missing
  // credential must never silently select another provider (even with the exact same ID).
  function resolve(id: string, saved?: RouteIdentity): ModelSettings | null {
    const alias = multi && !saved && /^xz-([^/]+)\/(.+)$/.exec(id);
    const original = saved?.originalId ?? (alias ? alias[2] : id);
    const channel = saved ? channels.get(saved.channelId)
      : alias ? channels.get(alias[1]) : multi ? null : providers.channels[0];
    if (!channel || !connected(channel) || (!original && !native) || (!native && !allowed.get(channel.id)?.has(original))) return null;
    return bind(channel, selectModel(channel.conversation, original));
  }

  function current(model: ModelSettings) {
    const found = resolve(model.modelId, model.route);
    return found ? { ...model, modelId: found.modelId, route: found.route } : null;
  }

  const primary = activeChannel(providers);
  const defaultModel = primary && connected(primary) && (native || primary.conversation.modelId)
    ? bind(primary, primary.conversation) : defaultConversation();

  function choices(core: Model[]): ModelChoice[] {
    return providers.channels.flatMap(channel => {
      const needsKey = !connected(channel);
      if (needsKey && channel.catalog.kind !== "gateway") return [];
      const models = native ? (channel.vendor === "openai" ? appendOpenAiBuiltinModels(core) : core)
        : gatewayModels(routes.get(channel.id)!, core);
      return models.map((model, index) => {
        const value = selectModel(channel.conversation, model.model, model);
        const defaults = bind(channel, reconcileConversation(value, [model]) ?? value);
        const publicOnly = !native && routes.get(channel.id)![index].publicOnly;
        return { ...model, id: defaults.modelId, model: defaults.modelId, defaults, needsKey, publicOnly };
      });
    });
  }

  const hasAvailable = providers.channels.some(channel => connected(channel) && (native || routes.get(channel.id)!.length > 0));
  const needMetadata = providers.channels.some(channel => connected(channel) &&
    (native || routes.get(channel.id)!.some(item => item.protocol === "responses")));
  return { defaultModel, resolve, current, choices, native, hasAvailable, needMetadata };
}

export type ModelDirectory = ReturnType<typeof createModelDirectory>;
