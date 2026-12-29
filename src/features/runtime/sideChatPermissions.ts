import type { ThreadStartResponse } from "../../generated/app-server/v2/ThreadStartResponse";
import { getPermissionMode, type ThreadPermissions } from "../approvals/permissionModes";
import { permissionModeFromThread } from "./authoritativeThreadSettings";

export interface SidePermissions extends Pick<ThreadPermissions, "approvalPolicy" | "approvalsReviewer"> {
  permissions: string;
}

export function inheritPermissions(parent: ThreadPermissions): SidePermissions {
  const { activePermissionProfile, approvalPolicy, approvalsReviewer } = parent;
  const mode = permissionModeFromThread(parent);
  const permissions = activePermissionProfile?.id ?? (mode !== "custom" && getPermissionMode(mode).permissions);
  if (!permissions) throw new Error("无法沿用未命名的自定义沙箱，请先在主对话选择权限。");
  return { permissions, approvalPolicy, approvalsReviewer };
}

export function confirmedPermissions(request: SidePermissions,
  result: Pick<ThreadStartResponse, "activePermissionProfile" | "approvalPolicy" | "approvalsReviewer">) {
  return result.activePermissionProfile?.id === request.permissions
    && result.approvalsReviewer === request.approvalsReviewer
    && JSON.stringify(result.approvalPolicy) === JSON.stringify(request.approvalPolicy);
}
