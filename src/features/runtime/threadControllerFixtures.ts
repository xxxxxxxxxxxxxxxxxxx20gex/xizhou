import { vi } from "vitest";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { ThreadQueueListResponse } from "../../generated/app-server/v2/ThreadQueueListResponse";
import type { ApprovalReviewerMode, PermissionMode } from "../approvals/permissionModes";
import type { AppServerClient } from "./appServerClient";

export function turn(id: string, status: Turn["status"] = "inProgress"): Turn {
  return {
    id,
    items: [],
    clientTurnId: null, rootTurnId: null, itemsView: "full",
    status,
    error: null,
    startedAt: 1,
    completedAt: status === "completed" ? 2 : null,
    durationMs: status === "completed" ? 1 : null,
  };
}

export function thread(id: string, overrides: Partial<Thread> = {}): Thread {
  return {
    id,
    environments: null,
    sessionId: id,
    attachedToThreadId: null, daybreakProgramPropagationEnrolled: null, forkedFromId: null,
    parentThreadId: null,
    preview: id,
    ephemeral: false,
    section: null,
    sectionEnteredAt: null,
    projectId: null,
    historyMode: "legacy",
    extra: null,
    model: null,
    reasoningEffort: null,
    canAcceptDirectInput: null,
    modelProvider: "openai",
    createdAt: 1,
    updatedAt: 1,
    recencyAt: 1,
    status: { type: "idle" },
    path: null,
    cwd: "C:\\work",
    cliVersion: "test",
    originator: null,
    source: "appServer",
    threadSource: null,
    agentNickname: null,
    agentRole: null,
    gitInfo: null,
    name: null,
    daybreakEnabled: null,
    turns: [],
    ...overrides,
  };
}

export function setup() {
  const threads = new Map([
    ["thread-a", thread("thread-a")],
    ["thread-b", thread("thread-b")],
  ]);
  const running = new Set<string>();
  threads.set("thread-fork", thread("thread-fork", { forkedFromId: "thread-a", turns: [turn("turn-previous", "completed")] }));
  const nativeQueues = new Map<string, ThreadQueueListResponse["data"]>();
  const client = {
    deleteThread: vi.fn(async () => ({})),
    listQueuedSubmissions: vi.fn(async ({ threadId }: { threadId: string }): Promise<ThreadQueueListResponse> => ({ data: nativeQueues.get(threadId) ?? [], nextCursor: null })),
    addQueuedSubmission: vi.fn(async (params: import("../../generated/app-server/v2/ThreadQueueAddParams").ThreadQueueAddParams) => {
      const queuedSubmission = { id: "server-" + params.clientUserMessageId, responsesapiClientMetadata: null, clientUserMessageId: params.clientUserMessageId, input: params.input };
      nativeQueues.set(params.threadId, [...(nativeQueues.get(params.threadId) ?? []), queuedSubmission]);
      return { queuedSubmission };
    }),
    updateQueuedSubmission: vi.fn(async ({ threadId, queuedSubmissionId, input }: import("../../generated/app-server/v2/ThreadQueueUpdateParams").ThreadQueueUpdateParams) => {
      const item = nativeQueues.get(threadId)?.find(row => row.id === queuedSubmissionId);
      if (!item) throw Error("unknown queue ID");
      item.input = input;
      return { queuedSubmission: item };
    }),
    deleteQueuedSubmission: vi.fn(async ({ threadId, queuedSubmissionId }: { threadId: string; queuedSubmissionId: string }) => {
      nativeQueues.set(threadId, (nativeQueues.get(threadId) ?? []).filter((item) => item.id !== queuedSubmissionId));
      return { deleted: true };
    }),
    startQueuedSubmission: vi.fn(async () => ({ turn: turn("native-turn") })),
    listThreads: vi.fn(async () => ({ data: [...threads.values()], nextCursor: null as string | null })),
    readThread: vi.fn(async ({ threadId }: { threadId: string }) => ({ thread: threads.get(threadId)! })),
    readThreadWithHistory: vi.fn(async (threadId: string) => ({ thread: threads.get(threadId)! })),
    listThreadTurns: vi.fn(async () => ({ data: [turn("last", "completed")], nextCursor: null, backwardsCursor: null })),
    revertThread: vi.fn(async () => ({ thread: thread("thread-a"), turnsBackwardsCursor: "retained", itemsBackwardsCursor: null })),
    hydrateThreadHistory: vi.fn(async (value: Thread) => ({ thread: value })),
    resumeThread: vi.fn(async ({ threadId }: { threadId: string }) => ({
      thread: threads.get(threadId)!, initialTurnsPage: { data: [] as Turn[], nextCursor: null as string | null },
      activePermissionProfile: { id: ":read-only", extends: null }, sandbox: { type: "readOnly", networkAccess: false },
      approvalPolicy: "on-request", approvalsReviewer: "user",
    })),
    updateThreadSettings: vi.fn(async () => ({})),
    unsubscribeThread: vi.fn(async () => ({})),
    startThread: vi.fn(async ({ permissions, approvalPolicy }: { permissions: string; approvalPolicy: string }) => ({
      thread: thread("thread-new"), activePermissionProfile: { id: permissions, extends: null }, approvalPolicy,
    })),
    forkThread: vi.fn(async ({ threadId, lastTurnId }: { threadId: string; lastTurnId?: string }) => ({
      thread: thread("thread-fork", {
        forkedFromId: threadId,
        turns: lastTurnId ? [turn(lastTurnId, "completed")] : [],
      }),
    })),
    getThreadGoal: vi.fn(async () => ({ goal: null })),
    activateGoal: vi.fn(async () => ({ goal: { threadId: "thread-a", status: "active" } })),
    startTurn: vi.fn(async (params: unknown, collaboration?: unknown) => {
      void params;
      void collaboration;
      return { turn: turn("turn-a") };
    }),
    steerTurn: vi.fn(async () => ({ turnId: "turn-a" })),
    startReview: vi.fn(async ({ threadId }: { threadId: string }) => ({
      reviewThreadId: threadId,
      turn: {
        ...turn("review-turn"),
        items: [{
          type: "userMessage" as const,
          id: "review-target",
          clientId: null,
          content: [{ type: "text" as const, text: "审查未提交更改", text_elements: [] }],
        }],
      },
    })),
  };
  const dispatch = vi.fn();
  const runningTurns = new Map<string, {
    turnId: string | null;
    kind: "regular" | "review" | "compact" | "unknown";
    activeFlags: [];
  }>();
  const markThreadRunning = vi.fn((
    threadId: string,
    turnId: string | null,
    kind: "regular" | "review" | "compact" | "unknown",
  ) => {
    running.add(threadId);
    runningTurns.set(threadId, { turnId, kind, activeFlags: [] });
  });
  const markThreadStopped = vi.fn((threadId: string) => {
    running.delete(threadId);
    runningTurns.delete(threadId);
  });
  const props = {
    clientRef: { current: client as unknown as AppServerClient },
    ensureConnected: vi.fn(async () => client as unknown as AppServerClient),
    settings: {
      baseUrl: "https://example.test/v1",
      modelId: "gpt-test",
      reasoningEffort: "none" as const,
      reasoningSummary: "auto" as const,
      verbosity: "low" as const,
      serviceTier: "default" as const,
    },
    personalization: {
      smartTitles: true,
      uiAnimations: true,
      customInstructions: "",
      theme: "dark" as const,
      contentWidth: "standard" as const,
    },
    permissionMode: "workspace" as PermissionMode,
    approvalReviewer: "user" as ApprovalReviewerMode,
    projectCwd: "C:\\work",
    dispatch,
    submitting: false,
    setSubmitting: vi.fn(),
    setError: vi.fn(),
    onRuntimeLog: vi.fn(),
    markThreadRunning,
    markThreadStopped,
    markThreadStatus: vi.fn(),
    getRunningTurn: vi.fn((threadId: string) => runningTurns.get(threadId)),
    isThreadRunning: vi.fn((threadId: string) => running.has(threadId)),
  };
  return { client, dispatch, props, running, runningTurns };
}
