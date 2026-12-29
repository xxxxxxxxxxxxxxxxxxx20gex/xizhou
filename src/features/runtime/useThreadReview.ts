import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ReviewTarget } from "../../generated/app-server/v2/ReviewTarget";
import { errorMessage } from "../../shared/errors";
import { assertModelVisibleInput } from "../../shared/modelVisibleInput";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";
import type { RunningTurnKind } from "./useRunningTurns";

interface Props {
  threadIdRef: MutableRefObject<string | null>;
  completedTurnIdRef: MutableRefObject<string | null>;
  threadOperationRef: MutableRefObject<symbol | null>;
  ensureActiveThread: () => Promise<{ client: AppServerClient; threadId: string }>;
  dispatch: Dispatch<AgentSessionAction>;
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void;
  setError: Dispatch<SetStateAction<string>>;
}

export function validateReviewTarget(target: ReviewTarget) {
  if (target.type === "custom") assertModelVisibleInput(target.instructions, "自定义审查要求");
  if (target.type === "baseBranch") assertModelVisibleInput(target.branch, "基础分支");
  if (target.type === "commit") {
    assertModelVisibleInput(target.sha, "Commit SHA");
    if (target.title) assertModelVisibleInput(target.title, "Commit 标题");
  }
}

export function useThreadReview({
  threadIdRef,
  completedTurnIdRef,
  threadOperationRef,
  ensureActiveThread,
  dispatch,
  markThreadRunning,
  setError,
}: Props) {
  return useCallback(async (target: ReviewTarget) => {
    if (threadOperationRef.current) return false;
    const token = Symbol();
    threadOperationRef.current = token;
    setError("");
    try {
      validateReviewTarget(target);
      const { client, threadId } = await ensureActiveThread();
      if (threadOperationRef.current !== token) return false;
      const startedAt = Date.now() / 1_000;
      const response = await client.startReview({ threadId, target });
      if (threadOperationRef.current !== token || threadIdRef.current !== threadId) return false;
      if (completedTurnIdRef.current === response.turn.id) return true;
      if (response.turn.status === "inProgress") markThreadRunning(threadId, response.turn.id, "review");
      dispatch({ type: "turnStarted", turn: response.turn, startedAt });
      return true;
    } catch (reviewError) {
      if (threadOperationRef.current === token) setError(errorMessage(reviewError));
      return false;
    } finally {
      if (threadOperationRef.current === token) threadOperationRef.current = null;
    }
  }, [
    threadIdRef,
    completedTurnIdRef,
    dispatch,
    ensureActiveThread,
    markThreadRunning,
    setError,
    threadOperationRef,
  ]);
}
