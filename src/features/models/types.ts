import type { ReasoningSummary } from "../../generated/app-server/ReasoningSummary";

type ReasoningEffort = string;
type Verbosity = "low" | "medium" | "high";
export type ServiceTier = "default" | "priority" | "flex";

/** 仅供选择器与本次请求使用。渠道配置始终保留上游原始模型 ID。 */
export interface RouteIdentity {
  channelId: string;
  originalId: string;
  provider: string;
  protocol: ModelProtocol;
}

export interface ModelSettings {
  route?: RouteIdentity;
  modelId: string;
  reasoningEffort: ReasoningEffort | null;
  reasoningSummary: ReasoningSummary | null;
  verbosity: Verbosity | null;
  serviceTier: ServiceTier;
}

export type VendorId = "openai" | "deepseek" | "yunyi" | "gateway";

export type ModelProtocol = "responses" | "chat" | "claude" | "gemini";
export interface ModelRoute {
  id: string;
  protocol: ModelProtocol;
  protocols?: ModelProtocol[];
  /** Menu choices only, used when the saved protocol falls outside the latest declaration. */
  replacementProtocols?: ModelProtocol[];
  effort?: string;
  source?: "directory" | "connection" | "manual";
  googleAuth?: boolean;
  publicOnly?: boolean;
}
export type ModelCategory = "language" | "image" | "video" | "audio" | "other";
export interface DiscoveredModel {
  category?: ModelCategory;
  id: string;
  protocols: ModelProtocol[];
  catalogProtocol?: ModelProtocol;
  toolOnly: boolean;
  owner?: string | null;
  publicOnly?: boolean;
  googleAuth?: boolean;
}
type ChannelCatalog = { kind: "vendorDefault" } | { kind: "file"; path: string } | { kind: "gateway"; models: ModelRoute[] };

/** 渠道 = 路由 + 模型目录 + 该渠道的对话参数。密钥不在这里，只以 `id` 索引系统凭据。 */
export interface Channel {
  id: string;
  vendor: VendorId;
  name: string;
  baseUrl: string;
  catalog: ChannelCatalog;
  conversation: ModelSettings;
}

/** activeChannelId 兼容原配置，表示新对话的默认渠道。 */
export interface ProviderSettings {
  schemaVersion: number;
  activeChannelId: string | null;
  routed?: boolean;
  channels: Channel[];
}

export interface ChannelSecretChange {
  channelId: string;
  secret: string | null;
}

export type ThemePreference = "dark" | "light" | "system";

export interface PersonalizationSettings {
  smartTitles: boolean;
  taskNotifications?: boolean;
  uiAnimations: boolean;
  customInstructions: string;
  theme: ThemePreference;
  contentWidth: "standard" | "wide" | "full";
}
