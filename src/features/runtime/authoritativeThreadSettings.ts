import type { ThreadSettings } from "../../generated/app-server/v2/ThreadSettings";
import { PERMISSION_MODES, type ThreadPermissions, type PermissionMode } from "../approvals/permissionModes";
import type { ModelSettings, ServiceTier } from "../models/types";

function serviceTierFromThread(value: string | null): ServiceTier {
  return value === "priority" || value === "flex" ? value : "default";
}

export function modelSettingsFromThread(
  current: ModelSettings,
  authoritative: ThreadSettings,
): ModelSettings {
  return {
    ...current,
    modelId: current.route ? current.modelId : authoritative.model,
    reasoningEffort: authoritative.effort,
    reasoningSummary: authoritative.summary,
    serviceTier: serviceTierFromThread(authoritative.serviceTier),
  };
}

export function permissionModeFromThread({ activePermissionProfile, sandboxPolicy }: ThreadPermissions): PermissionMode | "custom" {
  if (activePermissionProfile) {
    return PERMISSION_MODES.find(mode => mode.permissions === activePermissionProfile.id)?.id ?? "custom";
  }
  // Older sessions may only carry an effective policy, without profile provenance.
  switch (sandboxPolicy.type) {
    case "dangerFullAccess": return "full";
    case "workspaceWrite": return sandboxPolicy.networkAccess || sandboxPolicy.writableRoots.length ? "custom" : "workspace";
    case "readOnly": return sandboxPolicy.networkAccess ? "custom" : "read";
    case "externalSandbox": return "custom";
  }
}
