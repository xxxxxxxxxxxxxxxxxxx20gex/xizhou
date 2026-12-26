import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ModeKind } from "../../generated/app-server/ModeKind";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { UserInput } from "../../generated/app-server/v2/UserInput";
import { errorMessage } from "../../shared/errors";
import {
  permissionParams,
  threadPermissions,
  type ApprovalReviewerMode,
  type PermissionMode,
} from "../approvals/permissionModes";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import { RpcNotSentError, RpcResponseError, type AppServerClient } from "./appServerClient";
import { threadModelParams, wireModel } from "../models/modelDirectory";
import { validatedUserInput, turnModelParams, type FileMention, type ImageAttachment, type ExtensionMention } from "./sessionInput";
import { buildHostInstructions } from "./hostInstructions";
import type { AgentSessionAction } from "./sessionState";
import { canSteerRunningTurn, type RunningTurn, type RunningTurnKind } from "./useRunningTurns";

interface Props {
  titles?: import("./firstTurnTitles").FirstTurnTitles;
  completedTurnIdRef: MutableRefObject<string | null>;
  clientRef: MutableRefObject<AppServerClient | null>;
  threadIdRef: MutableRefObject<string | null>;
  threadOperationRef: MutableRefObject<symbol | null>;
  subscribedThreadIdsRef: MutableRefObject<Set<string>>;
  ensureConnected: () => Promise<AppServerClient>;
  ensureActiveThread: () => Promise<{ client: AppServerClient; threadId: string }>;
  settings: ModelSettings;
  modelError?: string;
  onModelAccepted?: (threadId: string, model: ModelSettings) => void;
  personalization?: PersonalizationSettings;
  permissionMode: PermissionMode;
  approvalReviewer: ApprovalReviewerMode;
  projectCwd: string | null;
  submitting: boolean;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  dispatch: Dispatch<AgentSessionAction>;
  getRunningTurn: (threadId: string) => RunningTurn | undefined;
  isThreadRunning: (threadId: string) => boolean;
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void;
  showActiveWith: (thread: Thread) => void;
  onThreadCreated?: (threadId: string) => void;
}

function startTurn(
  client: AppServerClient,
  threadId: string,
  input: UserInput[],
  clientUserMessageId: string,
  collaborationMode: ModeKind,
  settings: ModelSettings,
) {
  const collaboration = collaborationMode === "plan" ? {
    mode: collaborationMode,
    settings: {
      model: wireModel(settings),
      reasoning_effort: settings.reasoningEffort,
      developer_instructions: null,
    },
  } : undefined;
  return client.startTurn({
    threadId,
    clientUserMessageId,
    input,
    ...turnModelParams(settings),
  }, collaboration);
}

export function useTurnExecution(props: Props) {
  const unconfirmed = useRef(new Set<string>());
  const send = useCallback(async (
    text: string,
    mentions: FileMention[] = [],
    skills: ExtensionMention[] = [],
    collaborationMode: ModeKind = "default",
    images: ImageAttachment[] = [],
    goal: string | null = null,
  ) => {
    const message = text.trim();
    const activeThreadId = props.threadIdRef.current;
    if ((!message && mentions.length === 0 && images.length === 0) || props.submitting || props.threadOperationRef.current
      || (activeThreadId !== null && props.isThreadRunning(activeThreadId))) return false;

    const clientId = crypto.randomUUID();
    let firstModel: string | undefined;
    const subscriptions = props.subscribedThreadIdsRef.current;
    const token = Symbol();
    props.threadOperationRef.current = token;
    const isCurrent = () => props.threadOperationRef.current === token;
    props.setSubmitting(true);
    props.setError("");
    try {
      if (props.modelError) throw new Error(props.modelError);
      if (!activeThreadId && !props.projectCwd) throw new Error("工作目录未就绪，请检查运行环境中的普通对话工作目录，或选择项目。");
      const input = validatedUserInput(message, mentions, skills, images);
      const submittedAt = Date.now() / 1_000;
      const objective = goal?.trim();
      if (!objective) {
        props.dispatch({ type: "optimisticTurnSubmitted", clientId, userInput: input, submittedAt });
      }
      const client = activeThreadId ? (await props.ensureActiveThread()).client : await props.ensureConnected();
      if (!isCurrent()) return false;
      let threadId = activeThreadId;
      if (!threadId) {
        const permissions = permissionParams(props.permissionMode, props.approvalReviewer);
        const response = await client.startThread({
          ...threadModelParams(props.settings),
          cwd: props.projectCwd,
          ...permissions,
          developerInstructions: buildHostInstructions(props.personalization?.customInstructions),
          ephemeral: false,
        });
        if (!isCurrent()) return false;
        if (response.activePermissionProfile?.id !== permissions.permissions || response.approvalPolicy !== permissions.approvalPolicy) {
          await client.unsubscribeThread({ threadId: response.thread.id });
          subscriptions.delete(response.thread.id);
          throw new Error("内核返回的权限与选择不一致，请确认权限后重新发送。");
        }
        threadId = response.thread.id;
        if (props.personalization?.smartTitles && !response.thread.name && message) {
          firstModel = wireModel(props.settings) || response.model;
        }
        props.threadIdRef.current = threadId;
        subscriptions.add(threadId);
        const preview = message || mentions[0]?.name || images[0]?.name || "附件";
        const optimisticThread = { ...response.thread, model: wireModel(props.settings) || response.model, preview: response.thread.preview || preview };
        props.onThreadCreated?.(threadId);
        props.dispatch({
          type: "loadThread", thread: optimisticThread, permissions: threadPermissions(response),
          pendingClientId: objective ? undefined : clientId,
        });
        props.showActiveWith(optimisticThread);
      }

      if (!isCurrent() || props.threadIdRef.current !== threadId) return false;
      if (objective && activeThreadId) {
        const existing = await client.getThreadGoal({ threadId });
        if (!isCurrent()) return false;
        if (existing.goal) props.dispatch({ type: "threadGoalUpdated", notification: { threadId, goal: existing.goal } });
        if (unconfirmed.current.has(threadId)) {
          const { data } = await client.listThreadTurns({ threadId, limit: 1, itemsView: "full", sortDirection: "desc" });
          if (!isCurrent()) return false;
          unconfirmed.current.delete(threadId);
          throw new Error(existing.goal || data[0]?.status === "inProgress"
            ? "已找到目标或正在执行的回合，请查看进度。"
            : "暂未找到活动目标，请核对最近回复，确认需要后再提交。");
        }
        if (existing.goal) throw new Error("当前会话已有目标，请在目标栏继续、修改或清除。");
      }
      // A fast completion notification can precede the request acknowledgement.
      if (firstModel && client.generation !== undefined) {
        props.titles?.prepare(threadId, client.generation, firstModel, message, props.settings.route?.provider);
      }
      if (objective) {
        try {
          const result = await client.activateGoal({ threadId, input, ...turnModelParams(props.settings) }, objective);
          if (isCurrent()) props.onModelAccepted?.(threadId, props.settings);
          if (isCurrent()) props.dispatch({ type: "threadGoalUpdated", notification: { threadId, goal: result.goal } });
          return isCurrent();
        } catch (error) {
          if (error instanceof RpcNotSentError || error instanceof RpcResponseError) throw error;
          if (isCurrent()) unconfirmed.current.add(threadId);
          throw new Error("目标提交待核对，请重新打开会话确认目标和进度后再决定是否重试。");
        }
      }

      const response = await startTurn(
        client,
        threadId,
        input,
        clientId,
        collaborationMode,
        props.settings,
      ).catch(error => {
        if (error instanceof RpcResponseError || error instanceof RpcNotSentError) throw error;
        throw new Error("发送结果待核对，草稿已保留。请重新打开会话查看最近回复。 " + errorMessage(error));
      });
      if (isCurrent()) props.onModelAccepted?.(threadId, props.settings);
      if (isCurrent() && firstModel) props.titles?.started(threadId, response.turn.id);
      if (!isCurrent() || props.threadIdRef.current !== threadId) return true;
      if (props.completedTurnIdRef.current !== response.turn.id && response.turn.status === "inProgress") {
        props.markThreadRunning(threadId, response.turn.id, "regular");
      }
      props.dispatch({ type: "turnSubmitted", turn: response.turn, clientId, userInput: input, submittedAt });
      return true;
    } catch (sendError) {
      if (!isCurrent()) return false;
      if (firstModel && props.threadIdRef.current) props.titles?.cancel(props.threadIdRef.current);
      props.dispatch({ type: "turnSubmissionFailed", clientId });
      props.setError(errorMessage(sendError));
      return false;
    } finally {
      if (isCurrent()) {
        props.threadOperationRef.current = null;
        props.setSubmitting(false);
      }
    }
  }, [props]);

  const steer = useCallback(async (
    text: string,
    mentions: FileMention[] = [],
    skills: ExtensionMention[] = [],
    images: ImageAttachment[] = [],
  ) => {
    const message = text.trim();
    const threadId = props.threadIdRef.current;
    const runningTurn = threadId ? props.getRunningTurn(threadId) : undefined;
    if ((!message && mentions.length === 0 && images.length === 0) || !threadId || !canSteerRunningTurn(runningTurn)
      || props.threadOperationRef.current) return false;
    const token = Symbol();
    props.threadOperationRef.current = token;
    props.setError("");
    const clientId = crypto.randomUUID();
    try {
      const input = validatedUserInput(message, mentions, skills, images, "补充指令和附件路径");
      props.dispatch({ type: "optimisticSteer", threadId, turnId: runningTurn.turnId, clientId, userInput: input });
      const { client } = await props.ensureActiveThread();
      if (props.threadOperationRef.current !== token) return false;
      await client.steerTurn({
        threadId,
        clientUserMessageId: clientId,
        expectedTurnId: runningTurn.turnId,
        input,
      });
      return true;
    } catch (steerError) {
      if (props.threadOperationRef.current !== token) return false;
      props.dispatch({ type: "steerFailed", threadId, clientId });
      props.setError(errorMessage(steerError));
      return false;
    } finally {
      if (props.threadOperationRef.current === token) props.threadOperationRef.current = null;
    }
  }, [props]);

  const interrupt = useCallback(async () => {
    const threadId = props.threadIdRef.current;
    const runningTurn = threadId ? props.getRunningTurn(threadId) : undefined;
    if (!threadId || !runningTurn?.turnId || !props.clientRef.current) return;
    try {
      await props.clientRef.current.interruptTurn({ threadId, turnId: runningTurn.turnId });
    } catch (interruptError) {
      props.setError(errorMessage(interruptError));
    }
  }, [props]);

  return { send, steer, interrupt };
}
