import type { GrantedPermissionProfile } from "../../generated/app-server/v2/GrantedPermissionProfile";
import type { CommandExecutionRequestApprovalParams } from "../../generated/app-server/v2/CommandExecutionRequestApprovalParams";
import type { FileChangeRequestApprovalParams } from "../../generated/app-server/v2/FileChangeRequestApprovalParams";
import type { McpServerElicitationRequestParams } from "../../generated/app-server/v2/McpServerElicitationRequestParams";
import type { PermissionsRequestApprovalParams } from "../../generated/app-server/v2/PermissionsRequestApprovalParams";
import type { ToolRequestUserInputParams } from "../../generated/app-server/v2/ToolRequestUserInputParams";
import {
  REVERSE_REQUEST_DISMISSED,
  type JsonRpcId,
  type JsonValue,
  type ReverseRequestResult,
} from "../../shared/jsonRpc";

export type ApprovalScope = "turn" | "session";

export type ServerInteractionPayload =
  | { kind: "commandApproval"; params: CommandExecutionRequestApprovalParams }
  | { kind: "fileChangeApproval"; params: FileChangeRequestApprovalParams }
  | { kind: "permissionsApproval"; params: PermissionsRequestApprovalParams }
  | { kind: "userInput"; params: ToolRequestUserInputParams }
  | { kind: "mcpElicitation"; params: McpServerElicitationRequestParams };

export type ServerInteraction = ServerInteractionPayload & { requestId: JsonRpcId; sequence: number };

const MAX_PENDING_INTERACTIONS = 32;

export function declineResult(interaction: ServerInteractionPayload): JsonValue {
  switch (interaction.kind) {
    case "permissionsApproval":
      return { permissions: {}, scope: "turn" };
    case "commandApproval":
    case "fileChangeApproval":
      return { decision: "decline" };
    case "userInput":
      return { answers: {} };
    case "mcpElicitation":
      return { action: "decline", content: null, _meta: null };
  }
}

export class ServerInteractionStore {
  private sequence = 0;
  private entries: ServerInteraction[] = [];
  private postponed = new WeakSet<ServerInteraction>();
  private listeners = new Set<() => void>();
  private resolvers = new Map<JsonRpcId, (result: ReverseRequestResult) => void>();

  getSnapshot = () => this.entries;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  request = (requestId: JsonRpcId, payload: ServerInteractionPayload) => (
    new Promise<ReverseRequestResult>((resolve) => {
      this.dismiss(requestId);
      if (this.entries.length >= MAX_PENDING_INTERACTIONS) {
        const oldest = this.entries[0];
        this.resolve(oldest.requestId, declineResult(oldest));
      }
      this.resolvers.set(requestId, resolve);
      this.entries = [...this.entries, { ...payload, requestId, sequence: ++this.sequence } as ServerInteraction];
      this.emitChange();
    })
  );

  approveCurrent = (scope: ApprovalScope, interaction = this.entries[0]) => {
    if (!this.entries.includes(interaction)) return;
    if (!interaction) return;
    if (interaction.kind === "commandApproval" || interaction.kind === "fileChangeApproval") {
      this.resolve(interaction.requestId, {
        decision: scope === "session" ? "acceptForSession" : "accept",
      });
      return;
    }
    if (interaction.kind !== "permissionsApproval") return;

    const granted: GrantedPermissionProfile = {};
    if (interaction.params.permissions.network) {
      granted.network = interaction.params.permissions.network;
    }
    if (interaction.params.permissions.fileSystem) {
      granted.fileSystem = interaction.params.permissions.fileSystem;
    }
    this.resolve(interaction.requestId, { permissions: granted as JsonValue, scope });
  };

  declineCurrent = (interaction = this.entries[0]) => {
    if (!this.entries.includes(interaction)) return;
    if (interaction) this.resolve(interaction.requestId, declineResult(interaction));
  };

  resolveCurrent = (result: JsonValue, interaction = this.entries[0]) => {
    if (!this.entries.includes(interaction)) return;
    if (interaction) this.resolve(interaction.requestId, result);
  };

  isPostponed(entry: ServerInteraction) {
    return this.postponed.has(entry);
  }

  postpone(entry: Extract<ServerInteraction, { kind: "userInput" }>) {
    if (!this.entries.includes(entry)) return;
    this.postponed.add(entry);
    this.entries = [...this.entries.filter(item => item !== entry), entry];
    this.emitChange();
  }

  focus(threadId: string, requestId: JsonRpcId) {
    const entry = this.entries.find(item => item.requestId === requestId && item.params.threadId === threadId);
    if (!entry) return;
    const resumed = this.postponed.delete(entry);
    if (!resumed && entry === this.entries[0]) return;
    this.entries = [entry, ...this.entries.filter(item => item !== entry)];
    this.emitChange();
  }

  dismiss = (requestId: JsonRpcId) => {
    this.resolve(requestId, REVERSE_REQUEST_DISMISSED);
  };

  clear = () => {
    if (this.resolvers.size === 0 && this.entries.length === 0) return;
    this.resolvers.forEach((resolve) => resolve(REVERSE_REQUEST_DISMISSED));
    this.resolvers.clear();
    this.entries = [];
    this.emitChange();
  };

  dispose = () => {
    this.clear();
    this.listeners.clear();
  };

  private resolve(requestId: JsonRpcId, result: ReverseRequestResult) {
    const resolver = this.resolvers.get(requestId);
    if (!resolver) return;
    this.resolvers.delete(requestId);
    this.entries = this.entries.filter((entry) => entry.requestId !== requestId);
    resolver(result);
    this.emitChange();
  }

  private emitChange() {
    this.listeners.forEach((listener) => listener());
  }
}
