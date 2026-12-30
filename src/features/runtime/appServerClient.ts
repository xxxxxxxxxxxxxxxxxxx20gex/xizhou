import { REVERSE_REQUEST_DISMISSED, type JsonRpcId, type JsonValue, type ReverseRequestResult } from "../../shared/jsonRpc";
import { APP_NAME, APP_VERSION } from "../../shared/appVersion";
import { ExtensionClient } from "./extensionClient";
import { managedPackageName } from "../extensions/pluginPolicy";
import { HISTORY_PAGE_SIZE, historyItemsView, hydrateThreadHistory as hydratePaginatedThreadHistory, relocatePastedImages } from "./threadHistoryClient";
import type { SkillsConfigWriteParams } from "../../generated/app-server/v2/SkillsConfigWriteParams";
import type { SkillsConfigWriteResponse } from "../../generated/app-server/v2/SkillsConfigWriteResponse";
import type { RemoteControlDisableParams } from "../../generated/app-server/v2/RemoteControlDisableParams";
import type { RemoteControlDisableResponse } from "../../generated/app-server/v2/RemoteControlDisableResponse";
import type { InitializeResponse } from "../../generated/app-server/InitializeResponse";
import type { CollaborationMode } from "../../generated/app-server/CollaborationMode";
import type { FuzzyFileSearchParams } from "../../generated/app-server/FuzzyFileSearchParams";
import type { FuzzyFileSearchResponse } from "../../generated/app-server/FuzzyFileSearchResponse";
import type { FsReadDirectoryParams } from "../../generated/app-server/v2/FsReadDirectoryParams";
import type { FsReadDirectoryResponse } from "../../generated/app-server/v2/FsReadDirectoryResponse";
import type { FsReadFileParams } from "../../generated/app-server/v2/FsReadFileParams";
import type { FsReadFileResponse } from "../../generated/app-server/v2/FsReadFileResponse";
import type { FsGetMetadataParams } from "../../generated/app-server/v2/FsGetMetadataParams";
import type { FsGetMetadataResponse } from "../../generated/app-server/v2/FsGetMetadataResponse";
import type { FsUnwatchParams } from "../../generated/app-server/v2/FsUnwatchParams";
import type { FsUnwatchResponse } from "../../generated/app-server/v2/FsUnwatchResponse";
import type { FsWatchParams } from "../../generated/app-server/v2/FsWatchParams";
import type { FsWatchResponse } from "../../generated/app-server/v2/FsWatchResponse";
import type { ModelListParams } from "../../generated/app-server/v2/ModelListParams";
import type { ModelListResponse } from "../../generated/app-server/v2/ModelListResponse";
import type { ModelProviderListResponse } from "../../generated/app-server/v2/ModelProviderListResponse";
import type { ThreadReadStateUpdateParams } from "../../generated/app-server/v2/ThreadReadStateUpdateParams";
import type { ThreadReadStateUpdateResponse } from "../../generated/app-server/v2/ThreadReadStateUpdateResponse";
import type { PermissionProfileListParams } from "../../generated/app-server/v2/PermissionProfileListParams";
import type { PermissionProfileListResponse } from "../../generated/app-server/v2/PermissionProfileListResponse";
import type { ListMcpServerStatusParams } from "../../generated/app-server/v2/ListMcpServerStatusParams";
import type { ListMcpServerStatusResponse } from "../../generated/app-server/v2/ListMcpServerStatusResponse";
import type { McpResourceReadParams } from "../../generated/app-server/v2/McpResourceReadParams";
import type { McpResourceReadResponse } from "../../generated/app-server/v2/McpResourceReadResponse";
import type { McpServerOauthLoginParams } from "../../generated/app-server/v2/McpServerOauthLoginParams";
import type { McpServerOauthLoginResponse } from "../../generated/app-server/v2/McpServerOauthLoginResponse";
import type { McpServerRefreshResponse } from "../../generated/app-server/v2/McpServerRefreshResponse";
import type { ReviewStartParams } from "../../generated/app-server/v2/ReviewStartParams";
import type { ReviewStartResponse } from "../../generated/app-server/v2/ReviewStartResponse";
import type { SkillsListParams } from "../../generated/app-server/v2/SkillsListParams";
import type { SkillsListResponse } from "../../generated/app-server/v2/SkillsListResponse";
import type { ThreadArchiveParams } from "../../generated/app-server/v2/ThreadArchiveParams";
import type { ThreadArchiveResponse } from "../../generated/app-server/v2/ThreadArchiveResponse";
import type { ThreadDeleteParams } from "../../generated/app-server/v2/ThreadDeleteParams";
import type { ThreadDeleteResponse } from "../../generated/app-server/v2/ThreadDeleteResponse";
import type { ThreadForkParams } from "../../generated/app-server/v2/ThreadForkParams";
import type { ThreadForkResponse } from "../../generated/app-server/v2/ThreadForkResponse";
import type { ThreadCompactStartParams } from "../../generated/app-server/v2/ThreadCompactStartParams";
import type { ThreadCompactStartResponse } from "../../generated/app-server/v2/ThreadCompactStartResponse";
import type { ThreadGoalClearParams } from "../../generated/app-server/v2/ThreadGoalClearParams";
import type { ThreadGoalClearResponse } from "../../generated/app-server/v2/ThreadGoalClearResponse";
import type { ThreadGoalGetParams } from "../../generated/app-server/v2/ThreadGoalGetParams";
import type { ThreadGoalGetResponse } from "../../generated/app-server/v2/ThreadGoalGetResponse";
import type { ThreadGoalSetParams } from "../../generated/app-server/v2/ThreadGoalSetParams";
import type { ThreadGoalSetResponse } from "../../generated/app-server/v2/ThreadGoalSetResponse";
import type { ThreadSearchParams, ThreadSearchResponse, ThreadSearchOccurrencesParams, ThreadSearchOccurrencesResponse } from "../../generated/app-server/v2";
import type { ProjectCreateParams } from "../../generated/app-server/v2/ProjectCreateParams";
import type { ProjectCreateResponse } from "../../generated/app-server/v2/ProjectCreateResponse";
import type { ProjectListParams } from "../../generated/app-server/v2/ProjectListParams";
import type { ProjectListResponse } from "../../generated/app-server/v2/ProjectListResponse";
import type { ProjectUpdateParams } from "../../generated/app-server/v2/ProjectUpdateParams";
import type { ProjectUpdateResponse } from "../../generated/app-server/v2/ProjectUpdateResponse";
import type { ThreadListParams } from "../../generated/app-server/v2/ThreadListParams";
import type { ThreadListResponse } from "../../generated/app-server/v2/ThreadListResponse";
import type { ThreadItemsListParams, ThreadItemsListResponse, ThreadItemsReadParams, ThreadItemsReadResponse } from "../../generated/app-server/v2";
import type { ThreadTurnsListParams } from "../../generated/app-server/v2/ThreadTurnsListParams";
import type { ThreadTurnsListResponse } from "../../generated/app-server/v2/ThreadTurnsListResponse";
import type { ThreadSettingsUpdateParams } from "../../generated/app-server/v2/ThreadSettingsUpdateParams";
import type { ThreadSettingsUpdateResponse } from "../../generated/app-server/v2/ThreadSettingsUpdateResponse";
import type { ThreadQueueUpdateParams, ThreadQueueUpdateResponse, ThreadQueueReorderParams, ThreadQueueReorderResponse } from "../../generated/app-server/v2";
import type { ThreadQueueAddParams } from "../../generated/app-server/v2/ThreadQueueAddParams";
import type { ThreadQueueAddResponse } from "../../generated/app-server/v2/ThreadQueueAddResponse";
import type { ThreadQueueListParams } from "../../generated/app-server/v2/ThreadQueueListParams";
import type { ThreadQueueListResponse } from "../../generated/app-server/v2/ThreadQueueListResponse";
import type { ThreadQueueDeleteParams } from "../../generated/app-server/v2/ThreadQueueDeleteParams";
import type { ThreadQueueDeleteResponse } from "../../generated/app-server/v2/ThreadQueueDeleteResponse";
import type { ThreadQueueStartParams } from "../../generated/app-server/v2/ThreadQueueStartParams";
import type { ThreadQueueStartResponse } from "../../generated/app-server/v2/ThreadQueueStartResponse";
import type { ThreadReadParams } from "../../generated/app-server/v2/ThreadReadParams";
import type { ThreadReadResponse } from "../../generated/app-server/v2/ThreadReadResponse";
import type { ThreadResumeParams } from "../../generated/app-server/v2/ThreadResumeParams";
import type { ThreadResumeResponse } from "../../generated/app-server/v2/ThreadResumeResponse";
import { prepareThreadProvider } from "./threadProviders";
import type { ThreadStartParams } from "../../generated/app-server/v2/ThreadStartParams";
import type { ThreadStartResponse } from "../../generated/app-server/v2/ThreadStartResponse";
import type { ThreadSetNameParams } from "../../generated/app-server/v2/ThreadSetNameParams";
import type { ThreadSetNameResponse } from "../../generated/app-server/v2/ThreadSetNameResponse";
import type { ThreadSectionMoveParams } from "../../generated/app-server/v2/ThreadSectionMoveParams";
import type { ThreadSectionMoveResponse } from "../../generated/app-server/v2/ThreadSectionMoveResponse";
import type { ThreadUnarchiveParams } from "../../generated/app-server/v2/ThreadUnarchiveParams";
import type { ThreadUnarchiveResponse } from "../../generated/app-server/v2/ThreadUnarchiveResponse";
import type { ThreadUnsubscribeParams } from "../../generated/app-server/v2/ThreadUnsubscribeParams";
import type { ThreadUnsubscribeResponse } from "../../generated/app-server/v2/ThreadUnsubscribeResponse";
import type { TurnInterruptParams } from "../../generated/app-server/v2/TurnInterruptParams";
import type { TurnInterruptResponse } from "../../generated/app-server/v2/TurnInterruptResponse";
import type { TurnStartParams } from "../../generated/app-server/v2/TurnStartParams";
import type { TurnStartResponse } from "../../generated/app-server/v2/TurnStartResponse";
import type { TurnSteerParams } from "../../generated/app-server/v2/TurnSteerParams";
import type { TurnSteerResponse } from "../../generated/app-server/v2/TurnSteerResponse";
import type { WindowsSandboxReadinessResponse } from "../../generated/app-server/v2/WindowsSandboxReadinessResponse";
import type { WindowsSandboxSetupStartParams } from "../../generated/app-server/v2/WindowsSandboxSetupStartParams";
import type { WindowsSandboxSetupStartResponse } from "../../generated/app-server/v2/WindowsSandboxSetupStartResponse";
import { asError, errorMessage } from "../../shared/errors";
import {
  TauriAppServerTransport,
  type AppServerProcess,
  type AppServerTransport,
  type DisposeListener,
} from "./appServerTransport";

export class RpcNotSentError extends Error {}
export class RpcResponseError extends Error {}
type AppServerClientStatus = "stopped" | "starting" | "ready" | "stopping";

interface JsonRpcMessage {
  id?: JsonRpcId;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: JsonValue };
}

interface PendingRequest {
  method: string;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

type NotificationHandler = (params: unknown) => void;
type LogHandler = (line: string) => void;
type ReverseRequestHandler = (params: unknown, requestId: JsonRpcId) => Promise<ReverseRequestResult>;
type ProtocolErrorHandler = (error: Error) => void;

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const EXECUTION_METHODS = new Set(["turn/start", "turn/steer", "review/start", "thread/compact/start", "thread/queue/add", "thread/queue/start", "thread/goal/set", "thread/start", "thread/fork"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMessage(raw: string): JsonRpcMessage {
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value)) throw new Error("app-server 返回的 JSON-RPC 消息不是对象");
  if (value.id !== undefined && typeof value.id !== "number" && typeof value.id !== "string") {
    throw new Error("app-server 返回了无效的 JSON-RPC id");
  }
  if (value.method !== undefined && typeof value.method !== "string") {
    throw new Error("app-server 返回了无效的 JSON-RPC method");
  }
  return value as JsonRpcMessage;
}

export class AppServerClient {
  private executionPaused = false;

  pauseExecution() {
    if (this.executionPaused || [...this.pending.values()].some((request) => EXECUTION_METHODS.has(request.method))) {
      throw new Error("运行环境正在切换或执行请求正在提交，请稍后重试");
    }
    this.executionPaused = true;
    return () => { this.executionPaused = false; };
  }
  private nextId = 1;
  readonly extensions = new ExtensionClient(this.request.bind(this));
  private pending = new Map<JsonRpcId, PendingRequest>();
  private notificationHandlers = new Map<string, Set<NotificationHandler>>();
  private logHandlers = new Set<LogHandler>();
  private reverseRequestHandlers = new Map<string, ReverseRequestHandler>();
  private protocolErrorHandlers = new Set<ProtocolErrorHandler>();
  private disposeTransportListeners: DisposeListener[] = [];
  private startPromise: Promise<void> | null = null;
  private status: AppServerClientStatus = "stopped";
  private initializeResponse: InitializeResponse | null = null;
  private activeProcess: AppServerProcess | null = null;

  constructor(
    private readonly transport: AppServerTransport = new TauriAppServerTransport(),
    private readonly requestTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  ) {}

  get connectionStatus() {
    return this.status;
  }

  get serverInfo() {
    return this.initializeResponse;
  }

  get generation() {
    return this.activeProcess?.generation;
  }

  async start(source: "automatic" | "switch" = "automatic") {
    if (this.status === "ready") return;
    if (this.executionPaused && source !== "switch") throw new Error("运行环境正在切换，请稍后重试");
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startConnection();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  async stop() {
    if (this.startPromise) await this.startPromise.catch(() => undefined);
    if (this.status === "stopped") return;
    this.status = "stopping";
    try {
      await this.transport.stop();
    } finally {
      this.handleStopped(new Error("app-server 已停止"));
    }
  }

  request<T>(method: string, params?: unknown) {
    if (this.executionPaused && EXECUTION_METHODS.has(method)) return Promise.reject<T>(new RpcNotSentError("运行环境正在切换，请稍后发送"));
    if (this.status !== "ready") {
      return Promise.reject(new RpcNotSentError("app-server 尚未完成初始化"));
    }
    return this.requestRaw<T>(method, params);
  }

  onNotification(method: string, handler: NotificationHandler) {
    const handlers = this.notificationHandlers.get(method) ?? new Set();
    handlers.add(handler);
    this.notificationHandlers.set(method, handlers);
    return () => {
      handlers.delete(handler);
      if (handlers.size === 0 && this.notificationHandlers.get(method) === handlers) {
        this.notificationHandlers.delete(method);
      }
    };
  }

  onLog(handler: LogHandler) {
    this.logHandlers.add(handler);
    return () => this.logHandlers.delete(handler);
  }

  onReverseRequest(method: string, handler: ReverseRequestHandler) {
    this.reverseRequestHandlers.set(method, handler);
    return () => {
      if (this.reverseRequestHandlers.get(method) === handler) {
        this.reverseRequestHandlers.delete(method);
      }
    };
  }

  onProtocolError(handler: ProtocolErrorHandler) {
    this.protocolErrorHandlers.add(handler);
    return () => this.protocolErrorHandlers.delete(handler);
  }

  listProjects(params: ProjectListParams) {
    return this.request<ProjectListResponse>("project/list", params);
  }

  createProject(params: ProjectCreateParams) {
    return this.request<ProjectCreateResponse>("project/create", params);
  }

  updateProject(params: ProjectUpdateParams) {
    return this.request<ProjectUpdateResponse>("project/update", params);
  }

  listThreads(params: ThreadListParams = {}) {
    return this.request<ThreadListResponse>("thread/list", { modelProviders: [], ...params });
  }

  searchThreads(params: ThreadSearchParams) {
    return this.request<ThreadSearchResponse>("thread/search", params);
  }

  searchOccurrences(params: ThreadSearchOccurrencesParams) {
    return this.request<ThreadSearchOccurrencesResponse>("thread/searchOccurrences", params);
  }

  private openThread<T extends ThreadStartParams | ThreadResumeParams | ThreadForkParams,
    R extends ThreadStartResponse | ThreadResumeResponse | ThreadForkResponse>(
    method: "thread/start" | "thread/resume" | "thread/fork", params: T,
  ): Promise<R> {
    const process = this.activeProcess;
    if (!process?.nativeProviders) return this.request<R>(method, params);
    return prepareThreadProvider(params, process, this.transport,
      async threadId => (await this.readThread({ threadId, includeTurns: false })).thread,
    ).then(async options => {
      if (process !== this.activeProcess) throw new RpcNotSentError("运行环境已切换");
      const result = await this.request<R>(method, options);
      if (result.modelProvider !== options.modelProvider || result.thread.modelProvider !== options.modelProvider) {
        throw new Error("内核返回的渠道与会话不一致，请重新打开会话。");
      }
      return result;
    });
  }

  resumeThread(params: ThreadResumeParams) {
    return this.withStoredImages(this.openThread<ThreadResumeParams, ThreadResumeResponse>("thread/resume", params), r => r.initialTurnsPage?.data ?? r.thread.turns);
  }

  private withStoredImages<T>(request: Promise<T>, turns: (result: T) => Array<Pick<ThreadReadResponse["thread"]["turns"][number], "items">>) {
    const origins = this.activeProcess?.previousHomes;
    const home = this.serverInfo?.codexHome;
    if (!origins?.length || !home) return request;
    return request.then(result => {
      relocatePastedImages(turns(result), origins, home);
      return result;
    });
  }

  readThread(params: ThreadReadParams) {
    return this.withStoredImages(this.request<ThreadReadResponse>("thread/read", params), r => r.thread.turns);
  }

  /**
   * Hydrate at most the newest visible turns using Core's paginated history.
   */
  async readThreadWithHistory(threadId: string, limit = 200) {
    const metadata = await this.readThread({ threadId, includeTurns: false });
    return this.hydrateThreadHistory(metadata.thread, undefined, limit);
  }

  async hydrateThreadHistory(thread: ThreadReadResponse["thread"], cursor: string | null | undefined, limit = 200) {
    if (thread.historyMode && cursor !== null) {
      const page = await this.listThreadTurns({ threadId: thread.id, cursor, limit: Math.min(HISTORY_PAGE_SIZE, limit), sortDirection: "desc", itemsView: historyItemsView(thread.historyMode) });
      return { thread: { ...thread, turns: [...page.data].reverse() }, history: { older: page.nextCursor } };
    }
    return { ...await hydratePaginatedThreadHistory(this.listThreadTurns.bind(this), thread, cursor, limit), history: undefined };
  }

  listThreadTurns(params: ThreadTurnsListParams) {
    return this.withStoredImages(this.request<ThreadTurnsListResponse>("thread/turns/list", params), r => r.data);
  }

  listThreadItems(params: ThreadItemsListParams) {
    return this.withStoredImages(this.request<ThreadItemsListResponse>("thread/items/list", params), result => [
      { items: result.data.map(entry => entry.item) },
    ]);
  }

  readThreadItems(params: ThreadItemsReadParams) {
    return this.request<ThreadItemsReadResponse>("thread/items/read", params);
  }

  listPermissionProfiles(params: PermissionProfileListParams) {
    return this.request<PermissionProfileListResponse>("permissionProfile/list", params);
  }

  updateThreadSettings(params: ThreadSettingsUpdateParams) {
    return this.request<ThreadSettingsUpdateResponse>("thread/settings/update", params);
  }

  async addQueuedSubmission(params: ThreadQueueAddParams) {
    try {
      this.extensions.checkContinuation(params, this.serverInfo?.codexHome);
    } catch (error) {
      throw new RpcNotSentError(errorMessage(error));
    }
    return this.request<ThreadQueueAddResponse>("thread/queue/add", params);
  }

  async updateQueuedSubmission(params: ThreadQueueUpdateParams) {
    this.extensions.checkContinuation(params, this.serverInfo?.codexHome);
    return this.request<ThreadQueueUpdateResponse>("thread/queue/update", params);
  }

  reorderQueuedSubmissions(params: ThreadQueueReorderParams) {
    return this.request<ThreadQueueReorderResponse>("thread/queue/reorder", params);
  }

  listQueuedSubmissions(params: ThreadQueueListParams) {
    return this.request<ThreadQueueListResponse>("thread/queue/list", params);
  }

  deleteQueuedSubmission(params: ThreadQueueDeleteParams) {
    return this.request<ThreadQueueDeleteResponse>("thread/queue/delete", params);
  }

  startQueuedSubmission(params: ThreadQueueStartParams) {
    return this.request<ThreadQueueStartResponse>("thread/queue/start", params);
  }

  forkThread(params: ThreadForkParams) {
    return this.openThread<ThreadForkParams, ThreadForkResponse>("thread/fork", params);
  }

  unsubscribeThread(params: ThreadUnsubscribeParams) {
    return this.request<ThreadUnsubscribeResponse>("thread/unsubscribe", params).then(result => {
      this.extensions.forget(params.threadId);
      return result;
    });
  }

  startThread(params: ThreadStartParams) {
    return this.openThread<ThreadStartParams, ThreadStartResponse>("thread/start", params);
  }

  setThreadName(params: ThreadSetNameParams) {
    return this.request<ThreadSetNameResponse>("thread/name/set", params);
  }

  moveThreadToSection(params: ThreadSectionMoveParams) {
    return this.request<ThreadSectionMoveResponse>("thread/section/move", params);
  }

  archiveThread(params: ThreadArchiveParams) {
    return this.request<ThreadArchiveResponse>("thread/archive", params);
  }

  unarchiveThread(params: ThreadUnarchiveParams) {
    return this.request<ThreadUnarchiveResponse>("thread/unarchive", params);
  }

  deleteThread(params: ThreadDeleteParams) {
    return this.request<ThreadDeleteResponse>("thread/delete", params);
  }

  compactThread(params: ThreadCompactStartParams) {
    return this.request<ThreadCompactStartResponse>("thread/compact/start", params);
  }

  getThreadGoal(params: ThreadGoalGetParams) {
    return this.request<ThreadGoalGetResponse>("thread/goal/get", params);
  }

  setThreadGoal(params: ThreadGoalSetParams) {
    return this.request<ThreadGoalSetResponse>("thread/goal/set", params);
  }

  clearThreadGoal(params: ThreadGoalClearParams) {
    return this.request<ThreadGoalClearResponse>("thread/goal/clear", params);
  }

  listSkills(params: SkillsListParams = {}) {
    return this.request<SkillsListResponse>("skills/list", params);
  }

  revertThread(params: import("../../generated/app-server/v2/ThreadRevertParams").ThreadRevertParams) {
    return this.request<import("../../generated/app-server/v2/ThreadRevertResponse").ThreadRevertResponse>("thread/revert", params);
  }

  writeSkillConfig(params: SkillsConfigWriteParams) {
    return this.request<SkillsConfigWriteResponse>("skills/config/write", params);
  }

  listMcpServers(params: ListMcpServerStatusParams = {}) {
    return this.request<ListMcpServerStatusResponse>("mcpServerStatus/list", params);
  }

  loginMcpServer(params: McpServerOauthLoginParams) {
    return this.request<McpServerOauthLoginResponse>("mcpServer/oauth/login", params);
  }

  reloadMcpServers() {
    return this.request<McpServerRefreshResponse>("config/mcpServer/reload");
  }

  readMcpResource(params: McpResourceReadParams) {
    return this.request<McpResourceReadResponse>("mcpServer/resource/read", params);
  }

  updateReadState(params: ThreadReadStateUpdateParams) {
    return this.request<ThreadReadStateUpdateResponse>("thread/readState/update", params);
  }

  listModelProviders() {
    return this.request<ModelProviderListResponse>("modelProvider/list", {});
  }

  listModels(params: ModelListParams = {}) {
    return this.request<ModelListResponse>("model/list", params);
  }

  fuzzyFileSearch(params: FuzzyFileSearchParams) {
    return this.request<FuzzyFileSearchResponse>("fuzzyFileSearch", params);
  }

  readDirectory(params: FsReadDirectoryParams) {
    return this.request<FsReadDirectoryResponse>("fs/readDirectory", params);
  }

  readFile(params: FsReadFileParams) {
    return this.request<FsReadFileResponse>("fs/readFile", params);
  }

  getMetadata(params: FsGetMetadataParams) {
    return this.request<FsGetMetadataResponse>("fs/getMetadata", params);
  }

  watchPath(params: FsWatchParams) {
    return this.request<FsWatchResponse>("fs/watch", params);
  }

  unwatchPath(params: FsUnwatchParams) {
    return this.request<FsUnwatchResponse>("fs/unwatch", params);
  }

  private async unavailablePlugins() {
    const generation = this.generation;
    // Service-only packages are registered even when there are no skills.
    const { config } = await this.extensions.readConfig();
    const plugins = config.plugins;
    if ((plugins != null && (typeof plugins !== "object" || Array.isArray(plugins))) || this.generation !== generation)
      throw new RpcNotSentError("无法核对个人插件，请检查插件记录。");
    return Object.keys(plugins ?? {}).filter(id => managedPackageName(id));
  }

  // These commands can start a turn before the first chat message has set plugin scope.
  async prepareSideChatCommand(params: ThreadSettingsUpdateParams) {
    const unavailable = this.extensions.catalogUnavailable ? await this.unavailablePlugins() : undefined;
    const { disabledPluginIds } = this.extensions.filterTurn(
      { threadId: params.threadId, input: [] }, this.serverInfo?.codexHome, unavailable,
    );
    return this.updateThreadSettings({ ...params, disabledPluginIds });
  }

  // Activating a goal starts Core's own turn. Apply the same per-thread policy first.
  async activateGoal(params: TurnStartParams & { model: string }, objective?: string) {
    const generation = this.generation;
    const unavailable = this.extensions.catalogUnavailable ? await this.unavailablePlugins() : undefined;
    const { threadId, model, effort, serviceTier, summary, disabledPluginIds } = this.extensions.filterTurn(params, this.serverInfo?.codexHome, unavailable);
    if (generation !== this.generation) throw new RpcNotSentError("运行环境已切换");
    await this.updateThreadSettings({
      threadId, model, effort, serviceTier, summary, disabledPluginIds,
      collaborationMode: { mode: "default", settings: {
        model: params.model, reasoning_effort: effort ?? null, developer_instructions: null,
      } },
    });
    if (generation !== this.generation) throw new RpcNotSentError("运行环境已切换");
    this.extensions.rememberTurn({ ...params, disabledPluginIds });
    return this.setThreadGoal({ threadId, objective, status: "active", origin: "user" });
  }

  async startTurn(params: TurnStartParams, collaborationMode?: CollaborationMode) {
    const unavailable = this.extensions.catalogUnavailable ? await this.unavailablePlugins() : undefined;
    params = this.extensions.filterTurn(params, this.serverInfo?.codexHome, unavailable);
    const result = await this.request<TurnStartResponse>(
      "turn/start",
      collaborationMode ? { ...params, collaborationMode } : params,
    );
    this.extensions.rememberTurn(params);
    return result;
  }

  interruptTurn(params: TurnInterruptParams) {
    return this.request<TurnInterruptResponse>("turn/interrupt", params);
  }

  async steerTurn(params: TurnSteerParams) {
    this.extensions.checkContinuation(params, this.serverInfo?.codexHome);
    return this.request<TurnSteerResponse>("turn/steer", params);
  }

  startReview(params: ReviewStartParams) {
    return this.request<ReviewStartResponse>("review/start", params);
  }

  readWindowsSandboxReadiness() {
    return this.request<WindowsSandboxReadinessResponse>("windowsSandbox/readiness");
  }

  startWindowsSandboxSetup(params: WindowsSandboxSetupStartParams) {
    return this.request<WindowsSandboxSetupStartResponse>("windowsSandbox/setupStart", params);
  }

  private async startConnection() {
    this.status = "starting";
    try {
      await this.attachTransportListeners();
      const process = await this.transport.start();
      this.activeProcess = process;
      this.extensions.setPackages(process.personalPlugins);
      this.initializeResponse = await this.requestRaw<InitializeResponse>("initialize", {
        clientInfo: { name: APP_NAME, title: "栖舟", version: APP_VERSION },
        capabilities: {
          experimentalApi: true,
          requestAttestation: false,
          mcpServerOpenaiFormElicitation: true,
        },
      });
      if (this.connectionStatus === "stopped") throw new Error("app-server 在初始化期间退出");
      await this.send({ method: "initialized" });
      if (this.activeProcess !== process || this.connectionStatus !== "starting") throw new Error("app-server 在初始化期间退出");
      this.status = "ready";
      // 栖舟只用本机 stdio。让本次 Core 停止等待 ChatGPT 远控认证，不改变账户偏好。
      void this.request<RemoteControlDisableResponse>("remoteControl/disable", {
        ephemeral: true,
      } satisfies RemoteControlDisableParams).catch(() => {
        if (this.activeProcess === process) this.logHandlers.forEach(log => log("未能关闭本次内核的远程控制等待。"));
      });
    } catch (error) {
      const connectionError = asError(error);
      if (this.activeProcess) await this.transport.stop().catch(() => undefined);
      this.handleStopped(connectionError);
      throw connectionError;
    }
  }

  private requestRaw<T>(method: string, params?: unknown) {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`app-server 请求超时：${method}`));
      }, this.requestTimeoutMs);
      this.pending.set(id, { method, resolve: (value) => resolve(value as T), reject, timeout });
      this.send({ id, method, params }).catch((error: unknown) => {
        const pending = this.pending.get(id);
        if (!pending) return;
        clearTimeout(pending.timeout);
        this.pending.delete(id);
        reject(asError(error));
      });
    });
  }

  private send(message: JsonRpcMessage) {
    return this.transport.send(JSON.stringify(message));
  }

  private receive(raw: string) {
    let message: JsonRpcMessage;
    try {
      message = parseMessage(raw);
    } catch (error) {
      this.emitProtocolError(new Error(`无法解析 app-server 消息：${asError(error).message}`));
      return;
    }

    if (message.id !== undefined && !message.method) {
      const pending = this.pending.get(message.id);
      if (!pending) {
        this.emitProtocolError(new Error(`收到未知 JSON-RPC 响应：${message.id}`));
        return;
      }
      clearTimeout(pending.timeout);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new RpcResponseError(`${message.error.code}: ${message.error.message}`));
      else {
        if (message.result && ["thread/start", "thread/resume", "thread/fork"].includes(pending.method)) {
          this.extensions.track(message.result as ThreadStartResponse | ThreadResumeResponse | ThreadForkResponse);
        }
        pending.resolve(message.result ?? null);
      }
      return;
    }

    if (message.method && message.id !== undefined) {
      void this.handleReverseRequest(message);
      return;
    }

    if (message.method) {
      if (message.method === "thread/settings/updated") this.extensions.update(message.params as import("../../generated/app-server/v2").ThreadSettingsUpdatedNotification);
      this.notificationHandlers.get(message.method)?.forEach((handler) => handler(message.params));
    }
  }

  private handleStopped(reason: Error) {
    const shouldNotify = this.status !== "stopped" || this.pending.size > 0;
    this.status = "stopped";
    this.initializeResponse = null;
    this.activeProcess = null;
    this.extensions.setPackages(undefined);
    this.disposeListeners();
    for (const request of this.pending.values()) {
      clearTimeout(request.timeout);
      request.reject(new Error(`${reason.message}（等待：${request.method}）`));
    }
    this.pending.clear();
    if (shouldNotify) {
      this.notificationHandlers.get("app-server/stopped")?.forEach((handler) => handler(undefined));
    }
  }

  private disposeListeners() {
    this.disposeTransportListeners.forEach((dispose) => dispose());
    this.disposeTransportListeners = [];
  }

  private async attachTransportListeners() {
    this.disposeListeners();
    const messageListener = await this.transport.onMessage((output) => {
      if (output.generation === this.activeProcess?.generation) this.receive(output.line);
    });
    this.disposeTransportListeners.push(messageListener);
    try {
      const logListener = await this.transport.onLog((output) => {
        if (output.generation !== this.activeProcess?.generation) return;
        this.logHandlers.forEach((handler) => handler(output.line));
      });
      this.disposeTransportListeners.push(logListener);
      const stoppedListener = await this.transport.onStopped((process) => {
        if (process.generation !== this.activeProcess?.generation) return;
        this.handleStopped(new Error("app-server 意外退出"));
      });
      this.disposeTransportListeners.push(stoppedListener);
    } catch (error) {
      this.disposeListeners();
      throw error;
    }
  }

  private emitProtocolError(error: Error) {
    this.protocolErrorHandlers.forEach((handler) => handler(error));
  }

  private async handleReverseRequest(message: JsonRpcMessage) {
    const handler = this.reverseRequestHandlers.get(message.method ?? "");
    try {
      if (!handler) throw new Error(`客户端尚未处理反向请求：${message.method}`);
      const result = await handler(message.params, message.id as JsonRpcId);
      if (result === REVERSE_REQUEST_DISMISSED) return;
      await this.send({ id: message.id, result });
    } catch (error) {
      await this.send({
        id: message.id,
        error: { code: -32603, message: errorMessage(error) },
      }).catch(() => undefined);
    }
  }
}
