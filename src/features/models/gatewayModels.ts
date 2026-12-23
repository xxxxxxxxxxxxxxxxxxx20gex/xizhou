import type { Channel, ChannelSecretChange, ProviderSettings } from "./types";

function routesChanged(before: Channel, after: Channel, multi: boolean) {
  const a = before.catalog;
  const b = after.catalog;
  if (a.kind !== b.kind) return true;
  if (a.kind !== "gateway" || b.kind !== "gateway") {
    return multi && before.conversation.modelId !== after.conversation.modelId;
  }
  if (a === b) return false;
  if (!multi && !a.models.some(route => route.protocol !== "responses") &&
      !b.models.some(route => route.protocol !== "responses")) return false;
  if (a.models.length !== b.models.length) return true;
  const previous = new Map(a.models.map(route => [route.id, route]));
  return b.models.some(route => {
    const other = previous.get(route.id);
    return other?.protocol !== route.protocol || other.effort !== route.effort || !!other.googleAuth !== !!route.googleAuth;
  });
}

// Only connection/bridge changes require replacing the process. Per-thread selection never enters here.
export function runtimeChange(before: ProviderSettings, after: ProviderSettings, secret?: ChannelSecretChange) {
  if (secret || before.channels.length !== after.channels.length) return true;
  return after.channels.some(channel => {
    const previous = before.channels.find(item => item.id === channel.id);
    return !previous || previous.vendor !== channel.vendor || previous.baseUrl !== channel.baseUrl
      || previous.conversation.verbosity !== channel.conversation.verbosity
      || routesChanged(previous, channel, after.routed || after.channels.length > 1);
  });
}
