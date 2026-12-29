import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import {
  DEFAULT_APPROVAL_REVIEWER,
  DEFAULT_PERMISSION_MODE,
  permissionParams,
  type ApprovalReviewerMode,
  type PermissionMode,
} from "../approvals/permissionModes";
import { commandDisabled } from "../commands/SlashCommandMenu";
import { builtinPlugins } from "../extensions/builtinPlugins";
import { refreshSelectedSkills } from "../commands/skillSelection";
import { activeSlashCommandQuery, matchingSlashCommands } from "../commands/slashCommands";
import { composerSubmitAction } from "../composer/SendModeControl";
import { useComposerSubmission } from "../composer/useComposerSubmission";
import { useDropPaths } from "../../shared/useDropPaths";
import { useComposerDraft } from "../composer/useComposerDraft";
import { projectPathKey } from "../../shared/projectPath";
import { useResizablePanels } from "../layout/useResizablePanels";
import { replaceChannel } from "../models/channels";
import { createModelDirectory } from "../models/modelDirectory";
import { useProviderSettingsSave } from "../models/useProviderSettingsSave";
import type { AdvancedSettings } from "../models/ModelSettingsPanel";
import type { PersonalizationSettings, ProviderSettings } from "../models/types";
import type { PreferencesSection } from "../preferences/PreferencesPanel";
import { useAgentSession } from "../runtime/useAgentSession";
import type { ExtensionMention } from "../runtime/sessionInput";
import {
  activeFileMentionQuery,
  type DefaultProjectDirectory,
  replaceActiveMention,
  resolveFileSearchPath,
} from "../workspaces/workspaceState";
import { errorMessage } from "../../shared/errors";
import type { ProjectIndex } from "../threads/historyGroups";
import { useSidebarProjects } from "../threads/useSidebarProjects";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { reportActivity } from "../../plugins/workspaceActivity";
import { permissionModeFromThread } from "../runtime/authoritativeThreadSettings";

const initialProviderSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: null,
  channels: [],
};

const initialPersonalization: PersonalizationSettings = {
  smartTitles: true,
  taskNotifications: true,
  uiAnimations: true,
  customInstructions: "",
  theme: "light",
  contentWidth: "standard",
};

export function useAppController(options: { onOpenSketch?: () => void } = {}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [preferencesSection, setPreferencesSection] = useState<PreferencesSection>("personalization");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [settings, setSettings] = useState(initialProviderSettings);
  const [settingsReady, setSettingsReady] = useState(false);
  const [personalization, setPersonalization] = useState(initialPersonalization);
  const [preferenceState, setPreferenceState] = useState<"loading" | "ready" | "saving" | "failed">("loading");
  const [createdId, setCreatedId] = useState<string>();
  const [draftMode, setDraftMode] = useState<PermissionMode>(DEFAULT_PERMISSION_MODE);
  const [draftReviewer, setDraftReviewer] = useState<ApprovalReviewerMode>(DEFAULT_APPROVAL_REVIEWER);
  const [pendingProjectPath, setPendingProjectPath] = useState<string | null>(null);
  const [defaultProjectDirectory, setDefaultProjectDirectory] = useState<DefaultProjectDirectory | null>(null);
  const directoryRequest = useRef<symbol | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [workspaceExplorerInitialFile, setWorkspaceExplorerInitialFile] = useState<{ path: string; anchor?: string } | null>(null);
  const [uiError, setUiError] = useState("");
  const [slashMenuDismissed, setSlashMenuDismissed] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const panels = useResizablePanels();
  const newThreadCwd = pendingProjectPath ?? (loadingDirectory ? null : defaultProjectDirectory?.path ?? null);
  const [keyedChannels, setKeyedChannels] = useState<string[]>();
  const directory = useMemo(() => createModelDirectory(settings, keyedChannels), [settings, keyedChannels]);
  // The session determines the home. Only resolve its project index at execution time.
  const projectIndex = useRef<ProjectIndex | null>(null);
  const getProjectFolders = useCallback((cwd: string) => projectIndex.current?.get(projectPathKey(cwd))?.folders, []);
  const session = useAgentSession(directory.defaultModel, draftMode, draftReviewer, newThreadCwd, personalization, settingsReady,
    id => { setCreatedId(id); setPendingProjectPath(null); }, directory, getProjectFolders);
  const conversation = session.conversation;
  const composer = useComposerDraft(session.codexHome, session.thread?.id ?? "", createdId,
    pendingProjectPath ? projectPathKey(pendingProjectPath) : "");
  const { draft, setDraft, mentions, setMentions, images, setImages, skills, setSkills } = composer;
  const listModels = session.listModels;
  const loadModels = directory.choices;
  const submission = useComposerSubmission({
    session, composer, setUiError, setSlashMenuDismissed,
    onOpenSketch: options.onOpenSketch,
  });
  const { commandPanel, setCommandPanel, setCommandNotice, setComposerIntent, composerRef, runSlashCommand, submitWithMode } = submission;
  const sidebarProjects = useSidebarProjects(session.codexHome ?? "");
  useLayoutEffect(() => { projectIndex.current = sidebarProjects.byFolder; }, [sidebarProjects.byFolder]);
  const listAvailableSkills = session.listSkills;
  const hasSelectedSkills = useEffectEvent(() => skills.some(item => item.type !== "mention" || builtinPlugins.byPath(item.path)));
  useEffect(() => {
    if (!session.codexHome || !hasSelectedSkills()) return;
    let active = true;
    void listAvailableSkills(true).then((items) => {
      if (active) setSkills(selected => refreshSelectedSkills(selected, items));
    }).catch((error) => { if (active) setUiError(errorMessage(error)); });
    return () => { active = false; };
  }, [session.skillsRevision, session.codexHome, listAvailableSkills, setSkills]);
  const currentProjectPath = session.thread?.cwd ? String(session.thread.cwd) : newThreadCwd;
  const projectFolders = currentProjectPath ? sidebarProjects.byFolder.get(projectPathKey(currentProjectPath))?.folders : undefined;
  const mentionQuery = currentProjectPath && !slashMenuDismissed && !commandPanel ? activeFileMentionQuery(draft) : null;
  const typedSlashQuery = activeSlashCommandQuery(draft);
  const slashQuery = slashMenuDismissed ? null : typedSlashQuery;
  const slashCommands = slashQuery === null ? [] : matchingSlashCommands(slashQuery);
  const slashMenuVisible = commandPanel === null && slashQuery !== null;
  const authoritativeThreadSettings = session.threadSettings;
  const permissionMode = authoritativeThreadSettings ? permissionModeFromThread(authoritativeThreadSettings) : draftMode;
  const approvalReviewer = authoritativeThreadSettings?.approvalsReviewer ?? draftReviewer;
  const activeThreadId = session.thread?.id ?? null;
  const [applyingEffort, setApplyingEffort] = useState<{ threadId: string | null; model: typeof conversation }>();
  const readAuthoritativeGoal = session.getThreadGoal;
  const providerSave = useProviderSettingsSave(settings, setSettings, session, settingsReady,
    keyedChannels && { ids: keyedChannels, set: setKeyedChannels });
  const changeModelSettings = session.selectModel;
  const saveProviderSettings = providerSave.save;
  async function applyEffort(value: string | null) {
    const route = conversation.route!;
    if (route.protocol === "responses") {
      session.selectModel({ ...conversation, reasoningEffort: value }, true);
      return true;
    }
    // A compatibility restart temporarily clears the active thread before restoring it.
    setApplyingEffort({ threadId: activeThreadId, model: conversation });
    try {
      return await saveModelPreferences(route.channelId, route.originalId, value, true);
    } finally {
      setApplyingEffort(undefined);
    }
  }

  function saveModelPreferences(channelId: string, id: string, routeEffort: string | null | undefined,
    requiresRestart: boolean, next?: AdvancedSettings["conversation"]) {
    const target = settings.channels.find((channel) => channel.id === channelId);
    if (!target) throw new Error("所选渠道不存在，请重新打开设置");
    const catalog = target.catalog;
    const updated = routeEffort !== undefined && catalog.kind === "gateway"
      ? { ...catalog, models: catalog.models.map(route => route.id === id ? { ...route, effort: routeEffort ?? undefined } : route) }
      : catalog;
    return saveProviderSettings(replaceChannel(settings, { ...target, catalog: updated, conversation: next ?? target.conversation }), requiresRestart);
  }

  async function saveAdvancedModelSettings({ conversation: next, channelId, requiresRestart, routeEffort }: AdvancedSettings) {
    if (!await saveModelPreferences(channelId, next.modelId, routeEffort, requiresRestart, next)) return;
    const sameModel = conversation.route?.channelId === channelId && conversation.route.originalId === next.modelId
      && directory.isPrimaryChoice(conversation);
    if (sameModel && (session.thread || session.modelPending) && directory.protocolFor(conversation.modelId) === "responses") {
      session.selectModel({ ...next, modelId: conversation.modelId, route: conversation.route });
    }
    setSettingsOpen(false);
  }
  const persistedSettings = providerSave.persisted;

  async function savePersonalization(change: Partial<PersonalizationSettings>) {
    if (preferenceState === "failed") throw new Error("偏好读取失败，请重新启动后再试。");
    if (preferenceState !== "ready") throw new Error("正在读写偏好，请稍后重试。");
    const next = { ...personalization, ...change };
    setPreferenceState("saving");
    try {
      if ("__TAURI_INTERNALS__" in window) {
        await invoke("save_personalization_settings", { settings: next });
      }
      setPersonalization(next);
    } finally {
      setPreferenceState("ready");
    }
  }

  const loadProjectDirectory = useCallback(async () => {
    const request = Symbol();
    directoryRequest.current = request;
    setLoadingDirectory(true);
    try {
      const directory = await invoke<DefaultProjectDirectory>("get_default_project_directory");
      if (request === directoryRequest.current) setDefaultProjectDirectory(directory);
    } catch (error) {
      if (request !== directoryRequest.current) return;
      setDefaultProjectDirectory(null);
      setUiError(errorMessage(error));
    } finally {
      if (request === directoryRequest.current) setLoadingDirectory(false);
    }
  }, []);

  function applyWorkspace(directory: DefaultProjectDirectory) {
    directoryRequest.current = null;
    setLoadingDirectory(false);
    setDefaultProjectDirectory(directory);
    if (!session.thread && !pendingProjectPath) setWorkspaceExplorerInitialFile(null);
  }

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) {
      setSettingsReady(true);
      setPreferenceState("ready");
      return;
    }
    let active = true;
    const loadSettings = invoke<ProviderSettings>("load_model_settings")
      .then((loaded) => {
        if (!active) return;
        const normalized = { ...loaded, channels: loaded.channels.map((channel) => ({ ...channel, conversation: { ...channel.conversation, modelId: channel.conversation.modelId ?? "" } })) };
        persistedSettings.current = normalized;
        setSettings(normalized);
      })
      .catch((error) => { if (active) setUiError(`模型配置读取失败：${errorMessage(error)}`); });
    // v1 migration can move the key when loading settings.
    const loadKeys = loadSettings.then(() => invoke<string[]>("channel_secret_presence")).then(ids => {
      if (active) setKeyedChannels(ids);
    }).catch(error => {
      if (!active) return;
      setKeyedChannels([]);
      setUiError(`渠道密钥状态读取失败：${errorMessage(error)}`);
    });
    const loadPersonalization = invoke<PersonalizationSettings>("load_personalization_settings")
      .then((loaded) => {
        if (!active) return;
        setPersonalization(loaded);
        setPreferenceState("ready");
      })
      .catch((error) => {
        if (!active) return;
        setPreferenceState("failed");
        setUiError(errorMessage(error));
      });
    void Promise.allSettled([loadSettings, loadKeys, loadPersonalization, loadProjectDirectory()]).then(() => {
      if (active && persistedSettings.current) setSettingsReady(true);
    });
    return () => { active = false; directoryRequest.current = null; };
  }, [persistedSettings, loadProjectDirectory]);

  useEffect(() => {
    setUiError("");
    setCommandPanel(null);
    setCommandNotice("");
  }, [activeThreadId, setCommandNotice, setCommandPanel]);

  useEffect(() => {
    if (!activeThreadId) return;
    let active = true;
    void readAuthoritativeGoal().catch((error) => {
      if (active) setUiError(errorMessage(error));
    });
    return () => { active = false; };
  }, [activeThreadId, readAuthoritativeGoal]);

  useEffect(() => setSlashSelectedIndex(0), [slashQuery]);

  function closeSkillPicker() {
    setCommandPanel(null);
    // Selecting the first skill replaces the textarea. Resume typing after the preserved draft.
    const input = composerRef.current?.querySelector<HTMLElement>(".composer-input");
    if (!input) return;
    input.focus({ preventScroll: true });
    if (input instanceof HTMLTextAreaElement) input.setSelectionRange(input.value.length, input.value.length);
    else window.getSelection()?.collapse(input, input.childNodes.length);
  }

  useDismissiblePopover<HTMLDivElement>({
    open: mentionQuery !== null || slashMenuVisible || typeof commandPanel === "string",
    onClose: (reason) => {
      setSlashMenuDismissed(true);
      if (reason === "escape" && commandPanel === "skills") closeSkillPicker();
      else setCommandPanel(null);
    },
    isInside: (target) => target instanceof Element && Boolean(target.closest(".slash-command-menu, .agent-command-panel, .composer-add-menu, .file-mention-menu")
      || (mentionQuery !== null && target.closest(".composer-input"))),
  });

  const resetSession = session.startNewTask;
  const startNewTask = useCallback((project?: string) => {
    if (!project && !activeThreadId && !pendingProjectPath) {
      setDraft(""); setMentions([]); setSkills([]); setImages([]);
      setComposerIntent("default");
    }
    setPendingProjectPath(project ?? null);
    setCommandPanel(null);
    setSlashMenuDismissed(false);
    setCommandNotice("");
    setWorkspaceExplorerInitialFile(null);
    if (!project && "__TAURI_INTERNALS__" in window) void loadProjectDirectory();
    resetSession();
    reportActivity("newConversation");
  }, [activeThreadId, pendingProjectPath, resetSession, loadProjectDirectory, setDraft, setMentions,
    setSkills, setImages, setComposerIntent, setCommandPanel, setCommandNotice]);

  function changePermissionMode(next: PermissionMode) {
    if (next === permissionMode) return;
    if (!session.thread) return setDraftMode(next);
    void session.changePermissions(permissionParams(next, approvalReviewer));
  }

  function changeApprovalReviewer(next: ApprovalReviewerMode) {
    if (next === approvalReviewer) return;
    if (!session.thread) return setDraftReviewer(next);
    void session.changePermissions({ approvalsReviewer: next });
  }

  function changeProject(path: string | null) {
    if (session.thread) return;
    if (path) {
      if (!session.codexHome) { setUiError("运行环境尚未准备好，请连接后再选择项目。"); return; }
      if (!sidebarProjects.enroll(path)) return;
    }
    setWorkspaceExplorerInitialFile(null);
    composer.retarget(path ? projectPathKey(path) : "");
    setPendingProjectPath(path);
  }

  function selectMention(result: FuzzyFileSearchResult) {
    if (result.match_type === "directory") {
      if (projectFolders && projectFolders.length > 1 && mentionQuery) {
        addDroppedPaths([resolveFileSearchPath(result)], true);
        setDraft(current => replaceActiveMention(current, ""));
        return;
      }
      const directoryQuery = result.path.replace(/\\/g, "/").replace(/\/$/, "");
      setDraft((current) => replaceActiveMention(current, `@${directoryQuery}/`));
      return;
    }
    const mention = { name: result.file_name, path: resolveFileSearchPath(result) };
    setMentions((current) => current.some((item) => item.path === mention.path) ? current : [...current, mention]);
    setDraft((current) => replaceActiveMention(current, "@" + result.file_name + " "));
  }

  function selectExtension(item: ExtensionMention) {
    const text = replaceActiveMention(draft, "");
    const selected = { ...item, offset: text.length };
    setSkills(current => current.some(row => row.path === item.path) ? current : [...current, selected]);
    setDraft(text);
  }

  function addImages(paths: string[]) {
    setImages((current) => [...current, ...paths.filter((path) => !current.some((item) => item.path === path)).map((path) => ({ name: path.split(/[\\/]/).pop() || path, path }))]);
    setUiError("");
  }

  async function handleComposerPaste(event: ClipboardEvent<HTMLElement>) {
    const item = Array.from(event.clipboardData.items).find((entry) => entry.type.startsWith("image/"));
    const file = item?.getAsFile();
    if (!file) return;
    event.preventDefault();
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("无法读取剪贴板图片"));
        reader.onerror = () => reject(reader.error ?? new Error("无法读取剪贴板图片"));
        reader.readAsDataURL(file);
      });
      if (!("__TAURI_INTERNALS__" in window)) {
        setImages((current) => [...current, { name: `粘贴图片 ${current.length + 1}`, url }]);
      } else {
        const path = await invoke<string>("save_pasted_image", { dataUrl: url });
        setImages((current) => [...current, { name: path.split(/[\\/]/).pop() ?? "粘贴图片", path }]);
      }
      setUiError("");
    } catch (error) {
      setUiError(errorMessage(error));
    }
  }

  function addDroppedPaths(paths: string[], directory = false) {
    const files: string[] = [];
    const images: string[] = [];
    for (const path of new Set(paths)) {
      if (!directory && /\.(avif|png|jpe?g|gif|webp|bmp)$/i.test(path)) images.push(path);
      else files.push(path);
    }
    if (images.length) addImages(images);
    if (files.length) setMentions(current => [
      ...current,
      ...files.filter(path => !current.some(item => item.path === path)).map(path => ({
        name: path.split(/[\\/]/).pop() || path, path, ...(directory && { directory: true }),
      })),
    ]);
    setUiError("");
  }

  function openAttachments() {
    setModelPickerOpen(false);
    setCommandPanel("attachments");
  }

  function attachSelection(paths: string[], directory: boolean) {
    addDroppedPaths(paths, directory);
    if (activeFileMentionQuery(draft) === "") setDraft(current => current === draft ? replaceActiveMention(current, "") : current);
  }

  useDropPaths(composerRef, addDroppedPaths, setUiError);

  function handleComposerKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === "u") {
      event.preventDefault();
      if (!event.repeat) openAttachments();
      return;
    }
    if (slashMenuVisible && slashCommands.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        const count = slashCommands.length;
        for (let step = 1; step <= count; step++) {
          const next = (slashSelectedIndex + step * direction + count) % count;
          if (commandDisabled(slashCommands[next], Boolean(session.thread), session.running)) continue;
          setSlashSelectedIndex(next);
          break;
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setSlashMenuDismissed(true);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        const command = slashCommands[slashSelectedIndex] ?? slashCommands[0];
        if (command && commandDisabled(command, Boolean(session.thread), session.running)) {
          setUiError(command.requiresThread && !session.thread ? "请先发送一条消息创建 Session" : "当前任务运行期间不能执行该命令");
        } else if (command) {
          void runSlashCommand(command.id);
        }
        return;
      }
    }
    const action = composerSubmitAction(event, session.canSteer);
    if (!action) return;
    event.preventDefault();
    if (action === "steerUnavailable") {
      setUiError("当前阶段不可引导");
      return;
    }
    if (action === "steer") {
      void submitWithMode("steer");
      return;
    }
    void submitWithMode("queue");
  }

  function toggleSkill(skill: ExtensionMention) {
    setSkills((current) => current.some((item) => item.path === skill.path)
      ? current.filter((item) => item.path !== skill.path)
      : [...current, skill]);
  }

  async function setSkillEnabled(path: string, enabled: boolean) {
    const effectiveEnabled = await session.setSkillEnabled(path, enabled);
    if (!effectiveEnabled) {
      setSkills(selected => selected.filter(item => item.path !== path));
      if (skills.some(item => builtinPlugins.byPath(item.path))) session.skillsChanged();
    }
    return effectiveEnabled;
  }

  function openPreferences(section: PreferencesSection = "personalization") {
    setPreferencesSection(section);
    setPreferencesOpen(true);
  }

  return {
    ...panels,
    session,
    settingsOpen,
    setSettingsOpen,
    preferencesOpen,
    setPreferencesOpen,
    preferencesSection,
    openPreferences,
    modelPickerOpen,
    setModelPickerOpen,
    settings, keyedChannels, directory,
    conversation,
    setSettings,
    saveAdvancedModelSettings, applyEffort,
    effortTarget: applyingEffort ?? { threadId: activeThreadId, model: conversation },
    saveProviderSettings,
    providerSyncFailure: providerSave.syncFailure,
    loadModels, listModels,
    personalization,
    preferenceState,
    savePersonalization,
    changeModelSettings,
    queuedEdit: composer.queuedEdit, setQueuedEdit: composer.setQueuedEdit,
    draft,
    setDraft,
    permissionMode,
    approvalReviewer,
    pendingProjectPath,
    sidebarProjects,
    defaultProjectDirectory,
    applyWorkspace,
    workspaceExplorerInitialFile,
    mentions,
    setMentions,
    images,
    setImages,
    skills,
    setSkills,
    uiError,
    setUiError,
    ...submission,
    setSlashMenuDismissed,
    slashSelectedIndex,
    setSlashSelectedIndex,
    currentProjectPath, projectFolders,
    mentionQuery,
    slashQuery,
    slashMenuVisible,
    startNewTask,
    changePermissionMode,
    changeApprovalReviewer,
    changeProject,
    openWorkspaceExplorer: setWorkspaceExplorerInitialFile,
    selectMention,
    selectExtension,
    addDroppedPaths,
    openAttachments,
    attachSelection,
    handleComposerPaste,
    handleComposerKeyDown,
    toggleSkill, closeSkillPicker,
    setSkillEnabled,
  };
}
