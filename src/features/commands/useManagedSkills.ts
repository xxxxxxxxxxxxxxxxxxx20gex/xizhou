import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import type { CatalogSource } from "./CatalogTabs";
import { builtins, classifySkills, type Builtin } from "./skillCatalog";
import type { SkillUpdate } from "./SkillUpdateAction";

export interface SkillManagementOptions {
  codexHome: string;
  revision: number;
  loadSkills: (forceReload?: boolean) => Promise<SkillMetadata[]>;
  setEnabled: (path: string, enabled: boolean) => Promise<boolean>;
  onChanged: () => void;
}

export function useManagedSkills(
  { codexHome, revision, loadSkills, setEnabled, onChanged }: SkillManagementOptions,
  { active, checkUpdates }: { active: boolean; checkUpdates: boolean },
) {
  const [loadedSkills, setSkills] = useState<SkillMetadata[]>();
  const catalog = useMemo(() => classifySkills(loadedSkills ?? [], codexHome), [loadedSkills, codexHome]);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [updates, setUpdates] = useState<Record<string, SkillUpdate>>({});
  const [checkError, setCheckError] = useState("");
  const [updated, setUpdated] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const selectedSkill = selectedPath ? loadedSkills?.find(skill => skill.path === selectedPath) : undefined;

  useEffect(() => {
    if (!active) return;
    let current = true;
    void loadSkills(true).then(items => {
      if (!current) return;
      setSkills(items);
      setLoadError("");
      setSelectedPath(path => path && items.some(item => item.path === path) ? path : null);
    }).catch(value => { if (current) setLoadError(errorMessage(value)); });
    return () => { current = false; };
  }, [loadSkills, active, revision]);
  useEffect(() => {
    if (!codexHome || !checkUpdates) return;
    let current = true;
    void invoke<Record<string, SkillUpdate>>("builtin_skill_updates", { codexHome }).then((result) => {
      if (!current) return;
      setUpdates(result);
      setCheckError("");
    }).catch((value) => {
      if (!current) return;
      setUpdates({});
      setCheckError(`无法检查技能更新：${errorMessage(value)}`);
    });
    return () => { current = false; };
  }, [codexHome, revision, checkUpdates]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      setBusy(false);
    }
  }

  function toggle(skill: SkillMetadata) {
    return run(async () => {
      const enabled = await setEnabled(skill.path, !skill.enabled);
      setSkills(items => items?.map(item => item.path === skill.path ? { ...item, enabled } : item));
      if (enabled === skill.enabled) setError("配置已保存，但有效状态受上层策略限制。");
    });
  }

  function importLocal(onImported: (source: CatalogSource) => void) {
    return run(async () => {
      const selected = await open({ directory: true, multiple: false, title: "选择包含 SKILL.md 的 Skill 目录" });
      if (typeof selected !== "string") return;
      await invoke("install_local_skill", { source: selected });
      // The installer keeps the folder name, which can match an uninstalled bundled skill.
      const folder = selected.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase();
      onImported(builtins.some(item => item.id === folder) ? "系统内置" : "个人");
      onChanged();
    });
  }

  function installBuiltin(command: Builtin["command"]) {
    setUpdated("");
    return run(async () => {
      const path = await invoke<string>(command);
      try {
        if (await setEnabled(path, false)) setError("技能已安装，但有效状态仍为启用，请检查上层配置。");
      } catch (value) {
        setError(`技能已安装，但默认关闭失败，请检查开关状态：${errorMessage(value)}`);
      }
      onChanged();
    });
  }

  function updateBuiltin(name: Builtin["id"], expected: SkillUpdate) {
    setUpdated("");
    return run(async () => {
      try {
        await invoke("update_builtin_skill", { codexHome, name, expected });
        setUpdates(items => ({ ...items, [name]: { state: "current" } }));
        setUpdated(name);
      } finally {
        // A rejected update can mean the local copy changed since the last check.
        onChanged();
      }
    });
  }

  function uninstall(skill: SkillMetadata) {
    if (skill.scope !== "user" || skill.pluginId) return;
    setUpdated("");
    return run(async () => {
      await invoke("uninstall_local_skill", { path: skill.path });
      onChanged();
    });
  }

  return {
    ...catalog, loadedSkills, loadError, selectedSkill, setSelectedPath,
    updates, checkError, updated, busy, error, clearError: () => setError(""),
    toggle, importLocal, installBuiltin, updateBuiltin, uninstall,
  };
}

export type ManagedSkills = ReturnType<typeof useManagedSkills>;
