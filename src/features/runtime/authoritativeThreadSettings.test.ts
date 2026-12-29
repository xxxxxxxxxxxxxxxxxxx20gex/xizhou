import { describe, expect, it } from "vitest";
import type { ThreadSettings } from "../../generated/app-server/v2/ThreadSettings";
import type { ModelSettings } from "../models/types";
import {
  modelSettingsFromThread,
  permissionModeFromThread,
} from "./authoritativeThreadSettings";
import { inheritPermissions } from "./sideChatPermissions";

const current: ModelSettings = {
  modelId: "pending-model",
  reasoningEffort: "low",
  reasoningSummary: "concise",
  verbosity: "high",
  serviceTier: "flex",
};

function threadSettings(overrides: Partial<ThreadSettings> = {}): ThreadSettings {
  return {
    environments: null, disabledPluginIds: [],
    cwd: "C:\\work",
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots: [],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
    activePermissionProfile: null,
    model: "authoritative-model",
    modelProvider: "openai",
    serviceTier: "priority",
    effort: "high",
    summary: "detailed",
    collaborationMode: {
      mode: "default",
      settings: { model: "authoritative-model", reasoning_effort: "high", developer_instructions: null },
    },
    multiAgentMode: "explicitRequestOnly", personality: null,
    ...overrides,
  };
}

describe("authoritative Thread settings", () => {
  it("keeps named and legacy parent permissions without upgrading an unknown sandbox", () => {
    expect(inheritPermissions(threadSettings())).toEqual({
      permissions: ":workspace", approvalPolicy: "on-request", approvalsReviewer: "auto_review",
    });
    expect(inheritPermissions(threadSettings({ activePermissionProfile: { id: "team", extends: ":workspace" } })))
      .toMatchObject({ permissions: "team" });
    expect(() => inheritPermissions(threadSettings({ sandboxPolicy: { type: "externalSandbox", networkAccess: "restricted" } })))
      .toThrow("未命名");
  });

  it("applies Core-owned model parameters without replacing provider-only settings", () => {
    expect(modelSettingsFromThread(current, threadSettings())).toEqual({
      ...current,
      modelId: "authoritative-model",
      reasoningEffort: "high",
      reasoningSummary: "detailed",
      serviceTier: "priority",
    });
  });

  it("prefers profile provenance and never mislabels external or custom policies as read-only", () => {
    expect(permissionModeFromThread(threadSettings())).toBe("workspace");
    expect(permissionModeFromThread(threadSettings({ sandboxPolicy: { type: "dangerFullAccess" } }))).toBe("full");
    expect(permissionModeFromThread(threadSettings({ sandboxPolicy: { type: "externalSandbox", networkAccess: "restricted" } }))).toBe("custom");
    expect(permissionModeFromThread(threadSettings({ activePermissionProfile: { id: "team", extends: ":workspace" } }))).toBe("custom");
    expect(permissionModeFromThread(threadSettings({ sandboxPolicy: { type: "readOnly", networkAccess: true } }))).toBe("custom");
  });

  it("falls back to the standard service tier when Core reports no supported override", () => {
    expect(modelSettingsFromThread(current, threadSettings({ serviceTier: null })).serviceTier).toBe("default");
    expect(modelSettingsFromThread(current, threadSettings({ serviceTier: "future-tier" })).serviceTier).toBe("default");
  });

  it("applies authoritative parameters without exposing a raw legacy ID to a routed request", () => {
    const route = { channelId: "one", originalId: "gpt-a", provider: "xz-one", protocol: "responses" } as const;
    const actual = modelSettingsFromThread({ ...current, route, modelId: "xz-one/gpt-a" }, threadSettings({ model: "gpt-a" }));
    expect(actual).toMatchObject({ modelId: "xz-one/gpt-a", route, reasoningEffort: "high" });
  });
});
