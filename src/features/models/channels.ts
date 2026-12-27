import type { Channel, ModelSettings, ProviderSettings, VendorId } from "./types";

export interface VendorDescriptor {
  id: VendorId;
  label: string;
  defaultBaseUrl: string;
}

/** 内置厂商表。厂商只描述协议差异，不描述用户选择。 */
export const VENDORS: VendorDescriptor[] = [
  {
    id: "openai",
    label: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    defaultBaseUrl: "https://api.deepseek.com",
  },
  { id: "yunyi", label: "云驿", defaultBaseUrl: "https://gateway.doublell.online/v1" },
  { id: "gateway", label: "自定义网关", defaultBaseUrl: "" },
];

export function vendorDescriptor(vendor: VendorId): VendorDescriptor {
  return VENDORS.find((descriptor) => descriptor.id === vendor) ?? VENDORS[0];
}

export function channelRoot(baseUrl: string) {
  return baseUrl.trim().replace(/\/+$/, "");
}

export function defaultConversation(): ModelSettings {
  return {
    modelId: "",
    reasoningEffort: null,
    reasoningSummary: null,
    verbosity: null,
    serviceTier: "default",
  };
}

const CHANNEL_ID_ALPHABET = "0123456789abcdef";

export function generateChannelId(vendor: VendorId, existing: Channel[]): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    let suffix = "";
    for (let index = 0; index < 8; index += 1) {
      suffix += CHANNEL_ID_ALPHABET[Math.floor(Math.random() * CHANNEL_ID_ALPHABET.length)];
    }
    const candidate = `${vendor}-${suffix}`;
    if (!existing.some((channel) => channel.id === candidate)) return candidate;
  }
  return `${vendor}-${Date.now().toString(16).slice(-8)}`;
}

export function createChannel(vendor: VendorId, existing: Channel[]): Channel {
  const descriptor = vendorDescriptor(vendor);
  return {
    id: generateChannelId(vendor, existing),
    vendor,
    name: descriptor.label,
    baseUrl: descriptor.defaultBaseUrl,
    catalog: { kind: "vendorDefault" },
    conversation: defaultConversation(),
  };
}

export function activeChannel(settings: ProviderSettings): Channel | null {
  if (settings.activeChannelId) {
    const match = settings.channels.find((channel) => channel.id === settings.activeChannelId);
    if (match) return match;
  }
  return settings.channels[0] ?? null;
}

export function replaceChannel(settings: ProviderSettings, channel: Channel): ProviderSettings {
  return {
    ...settings,
    channels: settings.channels.map((current) => (current.id === channel.id ? channel : current)),
  };
}
