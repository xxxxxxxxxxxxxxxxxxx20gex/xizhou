import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  MessageSquarePlus,
  MessageCircle,
  Boxes,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { Activity, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { PermissionModeSelector } from "./features/approvals/PermissionModeSelector";
import { AttachmentGallery, AttachmentPreviewDialog, SketchDialog } from "./features/attachments/AttachmentGallery";
import { ImageAnnotationContext } from "./features/attachments/ImageAnnotationContext";
import { McpCommandList } from "./features/commands/McpCommandList";
import { ReviewPanel } from "./features/commands/ReviewPanel";
import { SkillPicker } from "./features/commands/SkillPicker";
import { PluginAssistant } from "./features/commands/PluginAssistant";
import { SkillManagementPage } from "./features/commands/SkillManagementPage";
import { SendModeControl } from "./features/composer/SendModeControl";
import { ComposerAddMenu, ComposerAttachmentMenu } from "./features/composer/ComposerAddMenu";
import { ComposerIntentControl } from "./features/composer/ComposerIntentControl";
import { GoalEditor } from "./features/composer/GoalEditor";
import { useGoalInspector } from "./features/app/useGoalInspector";
import { ComposerGoalStatus } from "./features/composer/ComposerGoalStatus";
import { SlashCommandMenu } from "./features/commands/SlashCommandMenu";
import { modelLabel } from "./features/models/modelDirectory";
import { EffortPicker } from "./features/models/EffortPicker";
import { ModelQuickPicker } from "./features/models/ModelQuickPicker";
import { ModelSettingsPanel } from "./features/models/ModelSettingsPanel";
import { PreferencesPanel } from "./features/preferences/PreferencesPanel";
import { ContentWidthMenu } from "./features/layout/ContentWidthMenu";
import { SidebarFooter } from "./features/app/SidebarFooter";
import { useUpdateNotice } from "./features/preferences/useUpdateNotice";
import { RuntimeNoticeBanner } from "./features/runtime/RuntimeNoticeBanner";
import { visibleMainThread } from "./features/threads/historyGroups";
import { useTaskReturn } from "./features/app/useTaskReturn";
import { useTaskbarBadge } from "./features/window/useTaskbarBadge";
import { useAppController } from "./features/app/useAppController";
import { ServerInteractionDialog } from "./features/interactions/ServerInteractionDialog";
import { ConversationTimeline } from "./features/threads/ConversationTimeline";
import { ContextUsageControl } from "./features/threads/ContextUsageControl";
import { ThreadIndicator, useThreadIndicator } from "./features/threads/ThreadIndicator";
import { WorkspaceHistory } from "./features/app/WorkspaceHistory";
import { threadTitle, threadFullTitle } from "./features/threads/threadPresentation";
import { ComposerMentionMenu, type MentionKeyHandler } from "./features/composer/ComposerMentionMenu";
import { WorkspaceExplorer } from "./features/workspaces/WorkspaceExplorer";
import { SideChatPanel } from "./features/app/SideChatPanel";
import { WorkspaceSelector } from "./features/workspaces/WorkspaceSelector";
import { WindowTitleBar } from "./features/window/WindowTitleBar";
import { ContextMenuPolicy } from "./features/window/ContextMenuPolicy";
import { EmptyWorkspace } from "./features/layout/EmptyWorkspace";
import { defaultPins, pluginPages, type PluginId } from "./pluginRegistry";
import { useWorkbenchModules } from "./plugins/useWorkbenchModules";
import { LocalModulePage } from "./plugins/LocalModulePage";
import { PluginSlot } from "./plugins/host";
import { AgentPluginPage } from "./features/app/AgentPluginPage";
import { useComposerActivity } from "./plugins/workspaceActivity";
import { CompactIconButton } from "./shared/CompactIconButton";
import { threadButtonState } from "./shared/threadButtonState";
import { TransientNotice } from "./shared/TransientNotice";
import { QueuedMessageList } from "./features/composer/QueuedMessageList";
import { ComposerInput } from "./features/composer/ComposerInput";
import { ComposerResizeHandle } from "./features/composer/ComposerResizeHandle";
import { errorMessage } from "./shared/errors";
import { isMarkdownFile } from "./shared/filePreview";
import { isPathWithinRoot, resolveLinkedProjectPath } from "./shared/projectPath";
import { SidebarIcon } from "./shared/PanelIcons";
import { PANEL_LIMITS } from "./features/layout/panelLayout";

type MainView = "conversation" | "skills" | PluginId | `local:${string}`;

function App() {
  const updateNotice = useUpdateNotice();
  const composerInputRef = useRef<HTMLElement | null>(null);
  const mentionKey = useRef<MentionKeyHandler>(null);
  const [sketchOpen, setSketchOpen] = useState(false);
  const [mainView, setMainView] = useState<MainView>("conversation");
  const modules = useWorkbenchModules(pluginPages, defaultPins);
  const page = modules.pages.find(plugin => plugin.id === mainView);
  const controller = useAppController({ onOpenSketch: () => setSketchOpen(true) });
  const goalPanel = useGoalInspector(controller);
  const {
    workspaceGridRef,
    workspaceGridStyle,
    sidebarOpen,
    setSidebarOpen,
    filePanelLeft,
    inspectorOpen,
    setInspectorOpen,
    sidebarWidth,
    inspectorWidth,
    inspectorMaxWidth,
    inspectorMaximized,
    setInspectorMaximized,
    inspectorView,
    setInspectorView,
    resizingPanel,
    beginPanelResize,
    resizePanelByKey,
    resizePanel,
    finishPanelResize,
    session, queuedEdit, setQueuedEdit,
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
    saveAdvancedModelSettings, applyEffort, effortTarget,
    saveProviderSettings,
    providerSyncFailure,
    loadModels, listModels,
    personalization,
    preferenceState,
    savePersonalization,
    changeModelSettings,
    draft,
    setDraft,
    permissionMode,
    approvalReviewer,
    pendingProjectPath, pendingProjectName, currentProjectId,
    sidebarProjects,
    defaultProjectDirectory,
    applyWorkspace,
    workspaceExplorerInitialFile,
    mentions,
    setMentions,
    images,
    setImages,
    skills, setSkills,
    uiError,
    setUiError,
    commandNotice,
    setCommandNotice,
    commandPanel,
    setCommandPanel,
    composerIntent,
    setComposerIntent,
    setSlashMenuDismissed,
    slashSelectedIndex, setSlashSelectedIndex,
    composerRef,
    currentProjectPath, projectFolders,
    mentionQuery,
    slashQuery,
    slashMenuVisible,
    runSlashCommand,
    submitWithMode,
    steerQueuedTurn,
    editQueuedTurn, saveQueuedTurn,
    editLastMessage,
    startNewTask,
    changePermissionMode,
    changeApprovalReviewer,
    changeProject,
    openWorkspaceExplorer,
    selectMention,
    selectExtension,
    addDroppedPaths,
    openAttachments,
    attachSelection,
    handleComposerPaste,
    handleComposerKeyDown,
    toggleSkill, closeSkillPicker,
    setSkillEnabled,
  } = controller;
  const [positions] = useState(() => new Map<string, { id: string; offset: number }>());
  const indicator = useThreadIndicator(session);
  const windowRestore = useTaskbarBadge(session, indicator, sidebarProjects.removed, personalization.taskNotifications !== false);
  const returnToTask = useTaskReturn({
    session, hidden: sidebarProjects.removed, positions, report: setUiError,
    showConversation: () => { setInspectorMaximized(false); setMainView("conversation"); },
  });
  const typing = useComposerActivity(session.thread?.id, mainView === "conversation" && !!draft);

  useLayoutEffect(() => {
    // Body portals (context menus and previews) must inherit the selected theme too.
    const previous = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = personalization.theme;
    return () => {
      if (previous === undefined) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = previous;
    };
  }, [personalization.theme]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-animations-off", !personalization.uiAnimations);
    return () => root.removeAttribute("data-animations-off");
  }, [personalization.uiAnimations]);
  const sideChatInput = useRef<HTMLElement>(null);
  const [sideChatFocus, focusSideChat] = useState(0);
  useLayoutEffect(() => {
    if (sideChatFocus) sideChatInput.current?.focus({ preventScroll: true });
  }, [sideChatFocus]);

  function toggleInspectorMaximized(view?: "chat" | "files") {
    setInspectorOpen(true);
    if (view === "files") {
      // Keep the Explorer mounted when the maximize click races with a
      // drawer close/navigation update. Maximizing is a layout operation,
      // not a request to change the active feature.
      setInspectorView("files");
    }
    setInspectorMaximized((value) => !value);
  }

  const inspectorParentId = useRef(session.thread?.id);
  // Commit the matching panel before the new conversation is painted.
  useLayoutEffect(() => {
    const switched = inspectorParentId.current !== session.thread?.id;
    inspectorParentId.current = session.thread?.id;
    if (switched) {
      setInspectorMaximized(false);
      setInspectorView(session.sideChat.thread || session.sideChat.submitting ? "chat" : "home");
    } else if (inspectorView === "chat" && !session.sideChat.thread && !session.sideChat.submitting) {
      setInspectorMaximized(false);
      setInspectorView("home");
    }
  }, [inspectorView, session.thread?.id, session.sideChat.submitting, session.sideChat.thread, setInspectorMaximized, setInspectorView]);

  const resizingFiles = filePanelLeft !== null && resizingPanel === "inspector";
  const [composerCovered, setComposerCovered] = useState(false);
  useLayoutEffect(() => {
    // Measure once after dragging. The centered editor needs room for at least one character.
    const input = composerInputRef.current;
    setComposerCovered(filePanelLeft !== null && !resizingFiles && !!input &&
      filePanelLeft <= input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).fontSize));
  }, [filePanelLeft, resizingFiles, sidebarOpen, sidebarWidth, mainView, personalization.contentWidth]);
  const conversationCovered = inspectorMaximized || resizingFiles || composerCovered;

  function hideInspector() {
    setInspectorMaximized(false);
    setInspectorOpen(false);
  }

  const toggleInspector = inspectorOpen ? (goalPanel.visible ? goalPanel.hide : hideInspector) : () => setInspectorOpen(true);
  const inspectorLabel = inspectorOpen ? "隐藏右侧功能区" : "显示右侧功能区";

  function showInspectorHome() {
    setInspectorMaximized(false);
    setInspectorView("home");
  }

  function returnFromFiles() {
    hideInspector();
    setMainView("conversation");
  }

  function openSideChat() {
    if (session.openingThreadId !== null) return;
    setInspectorOpen(true);
    setInspectorView("chat");
    focusSideChat(request => request + 1);
    void session.sideChat.openChat();
  }

  function openLinkedThread(id: string) {
    return returnToTask(id, { reportFailure: false });
  }

  async function openConversationPath(path: string, anchor?: string) {
    const resolvedPath = resolveLinkedProjectPath(currentProjectPath ?? "", path);
    if (!resolvedPath) throw new Error("无法解析文件路径，请检查项目目录和链接");
    if (/\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(resolvedPath)) {
      setConversationImage(resolvedPath);
      return;
    }
    const inProject = currentProjectPath && (projectFolders ?? [currentProjectPath]).some(root => isPathWithinRoot(root, resolvedPath));
    if (currentProjectPath && (inProject || isMarkdownFile(resolvedPath))) {
      setInspectorOpen(true);
      setInspectorView("files");
      openWorkspaceExplorer({ path: resolvedPath, anchor });
      return;
    }
    await openResourceInExplorer(resolvedPath);
  }

  async function openResourceInExplorer(path: string) {
    const resolvedPath = resolveLinkedProjectPath(currentProjectPath ?? "", path);
    if (!resolvedPath) throw new Error("相对文件路径需要先选择项目");
    await invoke("reveal_path_in_explorer", { path: resolvedPath });
  }

  const [conversationImage, setConversationImage] = useState<string | null>(null);
  const openPage = useCallback((id: MainView) => {
    setMainView(id);
    setInspectorMaximized(false);
    setCommandPanel(null);
    setModelPickerOpen(false);
  }, [setCommandPanel, setInspectorMaximized, setModelPickerOpen]);

  const switchingThread = session.openingThreadId !== null;
  const needsModelSetup = !session.thread && !session.modelPending && !!session.modelNotice && !directory.hasAvailable;
  const threadBusy = session.submitting || session.threadActionId !== null;
  const newConversation = useCallback(async (project?: string, key?: string, keepUnsent = false) => {
    if (!keepUnsent && !await startNewTask(project, key)) return;
    openPage("conversation");
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }, [openPage, startNewTask, composerInputRef]);

  const handleShortcut = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (event.altKey && key === "s") {
      event.preventDefault();
      openSideChat();
      return;
    }
    if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const inspectorShortcut = event.code === "Backquote" || key === "`";
    if (!inspectorShortcut && key !== "n") return;
    event.preventDefault();
    if (event.repeat || document.querySelector('dialog[open], [aria-modal="true"]')) return;
    if (inspectorShortcut) toggleInspector();
    else if (!switchingThread && !threadBusy) {
      newConversation(undefined, undefined, !session.thread && !!(draft || mentions.length || images.length || skills.length));
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const mcp = {
    revision: session.mcpRevision, onChanged: session.mcpChanged,
    loadServers: session.listMcpServers, loginServer: session.loginMcpServer, reloadServers: session.reloadMcpServers,
    readResource: session.readMcpResource, readConfig: session.extensions.readMcpConfig, writeConfig: session.extensions.writeMcpConfig,
  };

  return (
    <ImageAnnotationContext.Provider value={(image, text) => {
      setImages((current) => current.some((item) => (item.path ?? item.url ?? item.fileId) === (image.path ?? image.url ?? image.fileId)) ? current : [...current, image]);
      if (text) setDraft((current) => current ? `${current}\n\n${text}` : text);
      setMainView("conversation");
      setInspectorMaximized(false);
      setCommandNotice(text ? "图片与批注已加入草稿，请确认后发送。" : "草图已加入附件，请确认后发送。");
    }}>
    <main className="app-shell" data-theme={personalization.theme}>
      {commandPanel && typeof commandPanel === "object" && <PluginAssistant key={session.codexHome} session={session}
        initial={commandPanel.plugins} ask={request => session.askPluginAgent(request, conversation)} onClose={() => setCommandPanel(null)} />}
      {conversationImage && <AttachmentPreviewDialog key={conversationImage} target={{ kind: "image", name: conversationImage.split(/[\\/]/).pop() || "图片", path: conversationImage }} readFile={session.readWorkspaceFile} onClose={() => setConversationImage(null)} onOpenPath={openResourceInExplorer} onOpenInExplorer={openResourceInExplorer} />}
      {sketchOpen && <SketchDialog readFile={session.readWorkspaceFile} onClose={() => setSketchOpen(false)} />}
      <WindowTitleBar>
        <CompactIconButton className="drawer-toggle-left" onClick={() => setSidebarOpen(open => !open)} aria-expanded={sidebarOpen}
          aria-controls="workspace-sidebar" label={sidebarOpen ? "隐藏左侧会话区" : "显示左侧会话区"} icon={<SidebarIcon side="left" />} />
        <CompactIconButton className="drawer-toggle-right" onClick={toggleInspector}
          aria-expanded={inspectorOpen} aria-controls="workspace-inspector" aria-keyshortcuts="Control+`"
          label={inspectorLabel} title={inspectorLabel + " (Ctrl+`)"} icon={<SidebarIcon />} />
        <ContentWidthMenu value={personalization.contentWidth} busy={preferenceState === "loading" || preferenceState === "saving"} onChange={contentWidth => savePersonalization({ contentWidth })} />
      </WindowTitleBar>
      <ContextMenuPolicy projectPath={currentProjectPath} />
      <section
        ref={workspaceGridRef}
        className={`workspace-grid ${sidebarOpen ? "" : "sidebar-hidden"} ${inspectorOpen ? "" : "inspector-hidden"} ${resizingPanel ? "resizing" : ""} ${inspectorView === "files" ? "inspector-files" : ""} ${inspectorMaximized ? "inspector-maximized" : ""}`}
        style={workspaceGridStyle}
      >
        <aside className="sidebar panel" id="workspace-sidebar">
          <nav className="sidebar-actions" aria-label="主要操作">
            <button className="sidebar-action sidebar-action-new" title="新建对话 (Ctrl+N)" aria-keyshortcuts="Control+N"
              onClick={() => newConversation()} {...threadButtonState(switchingThread, threadBusy)}>
              <MessageSquarePlus aria-hidden="true" />
              <span>新建对话</span>
            </button>
            <button type="button" className="sidebar-action" aria-current={mainView === "skills" ? "page" : undefined} onClick={() => openPage("skills")}>
              <Boxes aria-hidden="true" />
              <span>插件</span>
            </button>
            {modules.pinned.map(({ id, label, Icon, local }) => <button key={id} type="button" className="sidebar-action"
              title={local ? `${label} · ${local.current.id}` : label}
              aria-current={mainView === id ? "page" : undefined} onClick={() => openPage(id)}>
              <Icon /><span>{label}</span>
            </button>)}
          </nav>
          <WorkspaceHistory key={session.codexHome} session={session} projects={sidebarProjects}
            onNewProjectChat={newConversation}
            defaultProjectRoots={defaultProjectDirectory?.rootPaths} indicator={indicator}
            positions={positions} openLatest={returnToTask} setMainView={setMainView} />
          <SidebarFooter updates={updateNotice} openPreferences={openPreferences} />
        </aside>

        <div
          className={`panel-resizer sidebar-resizer ${sidebarOpen ? "" : "collapsed"}`}
          role="separator"
          aria-label="调整左侧功能区宽度"
          aria-orientation="vertical"
          aria-valuenow={sidebarWidth}
          aria-valuemin={PANEL_LIMITS.sidebar.minimum}
          aria-valuemax={PANEL_LIMITS.sidebar.maximum}
          tabIndex={sidebarOpen ? 0 : -1}
          onKeyDown={(event) => sidebarOpen && resizePanelByKey(event, "sidebar")}
          onPointerDown={(event) => sidebarOpen && beginPanelResize(event, "sidebar")}
          onPointerMove={(event) => resizePanel(event, "sidebar")}
          onPointerUp={finishPanelResize}
          onPointerCancel={finishPanelResize}
        />

        <section className="conversation panel" inert={conversationCovered} data-content-width={personalization.contentWidth}>
          <header className="conversation-header" title={mainView === "conversation" && session.thread ? `Session ID：${session.thread.id}` : undefined}>
            {mainView === "conversation" && session.thread && <ThreadIndicator state={indicator(session.thread)} />}
            <strong title={mainView === "conversation" && session.thread ? threadFullTitle(session.thread) : undefined}>{page?.label ?? (mainView === "skills" ? "插件" : session.thread ? threadTitle(session.thread) : "新对话")}</strong>
          </header>
          {pluginPages.map(({ id, Panel }) => <AgentPluginPage key={id} Panel={Panel} active={mainView === id} askAgent={session.askPluginAgent}
            directory={directory} settings={conversation} loadModels={loadModels}
            onClose={() => setMainView("conversation")} />)}
          {page?.local && <LocalModulePage key={page.id} item={page.local} modules={modules} onClose={() => openPage("conversation")} />}
          <SkillManagementPage key={session.codexHome} active={mainView === "skills"} modules={modules} onOpenModule={openPage}
            mcp={mcp} loadSkills={session.listSkills} revision={session.skillsRevision}
            codexHome={session.codexHome} setEnabled={setSkillEnabled} readSkillContent={session.extensions.readSkillContent}
            onOpenSkillPath={openResourceInExplorer} onChanged={session.skillsChanged}
            catalog={{ listPackages: session.extensions.listPackages, scope: { cwd: currentProjectPath, threadId: session.thread?.id },
              manage: pkg => setCommandPanel({ plugins: pkg ?? "" }) }}
            onClose={() => openPage("conversation")} />
          {mainView === "conversation" && <>
          {session.historyWindow.turns.length > 0 ? (
            <ConversationTimeline
              key={session.thread?.id ?? "new"}
              positions={positions}
              storageScope={session.codexHome}
              turns={session.historyWindow.turns}
              historyWindow={session.historyWindow}
              running={session.running}
              retryingMessage={session.retryingMessage}
              threadId={session.thread?.id}
              windowRestore={windowRestore}
              readState={!session.historyWindow.restoring && !session.historyWindow.newer && !session.historyWindow.busy && !session.historyWindow.focus && session.thread && !settingsOpen && !preferencesOpen && !conversationCovered && !session.historyArchived
                ? session.historyReadStates.get(session.thread.id) : undefined}
              onMarkRead={session.markThreadRead}
              forkDisabled={threadBusy}
              onFork={(threadId, lastTurnId) => void session.forkThread(threadId, lastTurnId)}
              onEditMessage={session.historyWindow.newer || session.historyWindow.restoring ? undefined : editLastMessage}
              onAnswerQuestions={(text) => session.running ? session.steer(text) : session.send(text)}
              plansByTurnId={session.plansByTurnId}
              activeItemTurnIds={session.activeItemTurnIds}
              mcpProgressByItemId={session.mcpProgressByItemId}
              processEventsByTurnId={session.processEventsByTurnId}
              readFile={session.readWorkspaceFile}
              pathExists={session.pathExists}
              onOpenPath={openConversationPath}
              onOpenInExplorer={openResourceInExplorer}
              onOpenError={setUiError}
              onOpenThread={openLinkedThread}
            />
          ) : (
            <div className="timeline"><EmptyWorkspace intent={composerIntent} disabled={session.running} onSelect={!session.thread ? setComposerIntent : undefined} /></div>
          )}
          {session.thread && session.turns.length > 0 && <PluginSlot slot="conversationDock" />}
          <div className="composer-wrap">
            <RuntimeNoticeBanner
              store={session.runtimeNoticeStore}
              threadId={session.thread?.id}
              onShowStatus={(destination) => openPreferences(destination)}
            />
            {session.error && <div className="composer-error" role="alert">{session.error}{session.canRestore && <button type="button" className="secondary-button" onClick={() => void session.restart()}>重新连接</button>}</div>}
            {session.modelNotice && !needsModelSetup && <div role="status" className="model-route-notice">
              <span>{session.modelNotice}</span>
              {session.modelPending ? <button type="button" onClick={() => session.selectModel(null)}>撤销</button>
                : session.modelProtocol !== null && <button type="button" onClick={() => directory.hasAvailable ? setModelPickerOpen(true) : openPreferences("providers")}>
                  {directory.hasAvailable ? "选择模型" : "管理渠道"}
                </button>}
            </div>}
            <TransientNotice key={session.thread?.id ?? "new"} message={uiError} onDismiss={() => setUiError("")} />
            <TransientNotice message={commandNotice} onDismiss={() => setCommandNotice("")} tone="success" />
            {!session.thread && !session.turns.length && <WorkspaceSelector
              key={session.codexHome} path={pendingProjectPath} name={pendingProjectName} choices={path => sidebarProjects.choices(path, session.activeHistory)}
              disabled={session.submitting} switching={switchingThread}
              onChange={changeProject}
              onError={setUiError}
            />}
            <QueuedMessageList key={session.thread?.id} items={session.queuedTurns} editing={queuedEdit} onEditing={setQueuedEdit}
              onSave={!session.queueUnsupported.edit ? saveQueuedTurn : undefined}
              onReorder={!session.queueUnsupported.reorder && session.thread ? ids => session.modifyQueue(session.thread!.id, ids) : undefined} running={session.running} canSteer={session.canSteer} readFile={session.readWorkspaceFile} onEdit={editQueuedTurn} onSteer={steerQueuedTurn} onRemove={session.removeQueued} onResume={() => void session.resumeQueued()} onError={(error) => setUiError(errorMessage(error))} />
            {session.threadGoal && <ComposerGoalStatus key={goalPanel.key} goal={session.threadGoal}
              busy={goalPanel.busy} running={session.running} editing={goalPanel.visible} editRef={goalPanel.editRef}
              onToggle={goalPanel.toggle} onEdit={goalPanel.open} onClear={goalPanel.clear} />}
            <div ref={composerRef} className="composer">
              <ComposerResizeHandle inputRef={composerInputRef} />
              <AttachmentGallery
                files={mentions}
                images={images}
                readFile={session.readWorkspaceFile}
                onOpenPath={openConversationPath}
                onRevealFolder={path => void openResourceInExplorer(path).catch(error => setUiError(errorMessage(error)))}
                onRemoveFile={(path) => setMentions((current) => current.filter((item) => item.path !== path))}
                onRemoveImage={(index) => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}
              />
              <ComposerInput inputRef={composerInputRef} value={draft} skills={skills}
                controls={mentionQuery !== null ? "composer-mentions" : slashMenuVisible ? "composer-commands" : undefined}
                onChange={(text, next) => {
                  if (text) typing.input(); else typing.stop();
                  setDraft(text);
                  if (next) setSkills(next);
                  setUiError(""); setCommandNotice(""); setSlashMenuDismissed(false);
                }} onBlur={typing.stop} onPaste={event => void handleComposerPaste(event)}
                onKeyDown={event => { if (!mentionKey.current?.(event)) handleComposerKeyDown(event); }}
                placeholder={session.running && !session.thread ? "可以继续输入下一条消息…"
                  : session.running ? "输入下一条消息，当前回答完成后发送…"
                  : !currentProjectPath && defaultProjectDirectory?.error ? "工作目录不可用，请选择项目或在运行环境中更改位置"
                  : composerIntent === "goal" ? "描述你的目标，最好包含可衡量的结果…"
                  : composerIntent === "plan" ? "描述需要分析和规划的任务…"
                  : currentProjectPath ? "描述任务，输入 @ 搜索技能、插件或文件，/ 使用命令…" : "正在准备默认项目目录…"} />
              {mentionQuery !== null && <ComposerMentionMenu ref={mentionKey} query={mentionQuery}
                key={JSON.stringify([session.codexHome, currentProjectPath, currentProjectId, session.thread?.id, projectFolders])}
                multiRoot={!!projectFolders && projectFolders.length > 1}
                revision={session.skillsRevision} installBuiltinPlugin={session.installBuiltinPlugin}
                home={session.codexHome} scope={{ cwd: currentProjectPath, threadId: session.thread?.id }}
                searchFiles={session.searchFiles} listSkills={session.listSkills} listPackages={session.extensions.listPackages}
                listLocalPlugins={session.extensions.listLocalPlugins}
                onFile={selectMention} onExtension={selectExtension} onAttachments={openAttachments} />}
              {commandPanel === "attachments" && <ComposerAttachmentMenu onSelectPaths={attachSelection}
                onError={message => { setSlashMenuDismissed(true); setUiError(message); }}
                onClose={() => { setCommandPanel(null); composerInputRef.current?.focus(); }} />}
              {slashMenuVisible && <SlashCommandMenu query={slashQuery ?? ""} selectedIndex={slashSelectedIndex}
                hasThread={Boolean(session.thread)} running={session.running} usage={session.tokenUsage}
                onHighlight={setSlashSelectedIndex} onSelect={(id) => void runSlashCommand(id)} />}
              {commandPanel === "skills" && <SkillPicker key={session.codexHome} codexHome={session.codexHome}
                scope={{ cwd: currentProjectPath, threadId: session.thread?.id }} selected={skills} revision={session.skillsRevision}
                loadSkills={session.listSkills} onToggle={toggleSkill} onClose={closeSkillPicker} />}
              {commandPanel === "mcp" && <McpCommandList home={session.codexHome} threadId={session.thread?.id}
                revision={session.mcpRevision} load={session.extensions.listEnabledMcp} />}
              {commandPanel === "review" && <ReviewPanel startReview={session.startReview} onStarted={() => { setCommandPanel(null); setCommandNotice("已在当前会话启动代码审查。"); }} onClose={() => setCommandPanel(null)} />}
              <div className="composer-toolbar">
                <div className="composer-tools">
                  <ComposerAddMenu
                    hasThread={Boolean(session.thread)}
                    running={session.running}
                    onSelectPaths={attachSelection}
                    onCommand={(id) => void runSlashCommand(id, "", false)}
                    onError={setUiError}
                    onOpen={() => { setModelPickerOpen(false); setCommandPanel(null); setSlashMenuDismissed(true); }}
                  />
                  <PermissionModeSelector
                    folderCount={projectFolders?.length}
                    key={JSON.stringify([session.thread?.id, currentProjectPath, session.codexHome])}
                    loadProfiles={session.listPermissionProfiles}
                    onError={setUiError}
                    disabled={threadBusy} switching={switchingThread}
                    canReview={session.threadSettings ? session.threadSettings.approvalPolicy !== "never" : permissionMode !== "full"}
                    value={session.thread && !session.threadSettings ? null : permissionMode}
                    savedMode={session.savedPermission}
                    reviewer={approvalReviewer}
                    onChange={changePermissionMode}
                    onReviewerChange={changeApprovalReviewer}
                  />
                  {composerIntent !== "default" && <ComposerIntentControl intent={composerIntent} onClear={() => { setComposerIntent("default"); setCommandNotice(""); }} />}
                  {session.thread && <ContextUsageControl usage={session.tokenUsage} running={session.running} onCompact={() => runSlashCommand("compact", "", false)} />}
                  {session.activityLabel && <span role="status" className="composer-activity">{session.activityLabel}</span>}
                </div>
                <div className="composer-actions">
                  <div className="model-picker-anchor">
                    {needsModelSetup || session.modelProtocol === null
                      ? <button type="button" className="model-button" onClick={() => openPreferences("providers")}>{needsModelSetup && !keyedChannels?.length ? "添加模型" : "管理渠道"}</button>
                      : <button type="button" className="model-button" onClick={() => setModelPickerOpen((open) => !open)}
                          aria-haspopup="dialog" aria-expanded={modelPickerOpen} disabled={session.submitting || switchingThread}
                          title={`选择模型 · ${modelLabel(conversation)}`}>
                          <span>{modelLabel(conversation)}</span>
                          <ChevronDown className="chevron-icon" aria-hidden="true" />
                        </button>}
                    {!needsModelSetup && session.modelProtocol !== null && effortTarget.model.route &&
                      <EffortPicker key={JSON.stringify([effortTarget.threadId, effortTarget.model.route])} model={effortTarget.model} settings={settings}
                        disabled={session.submitting || switchingThread} busy={session.running || session.runningThreadCount > 0 || session.sideChat.anySubmitting}
                        loadMetadata={listModels} onOpen={() => setModelPickerOpen(false)} onApply={applyEffort} />}
                    {modelPickerOpen && session.modelProtocol !== null && <ModelQuickPicker key={session.thread?.id} settings={conversation} protocol={session.modelProtocol} modelProvider={session.thread?.modelProvider} loadModels={loadModels} onChange={changeModelSettings} onAdvanced={() => { setModelPickerOpen(false); setSettingsOpen(true); }} onClose={() => setModelPickerOpen(false)} />}
                  </div>
                  <SendModeControl
                    canSteer={session.canSteer}
                    hasDraft={Boolean(draft.trim() || mentions.length > 0 || images.length > 0)}
                    running={session.running}
                    executing={session.running && !session.activityLabel}
                    onInterrupt={session.canInterrupt ? session.interrupt : undefined}
                    onQueue={() => void submitWithMode("queue")}
                    onSteer={() => void submitWithMode("steer")}
                  />
                </div>
              </div>
            </div>
          </div>
          </>}
        </section>

        <div
          className={`panel-resizer inspector-resizer ${inspectorOpen ? "" : "collapsed"}`}
          role="separator"
          aria-label="调整右侧功能区宽度"
          aria-orientation="vertical"
          aria-valuenow={inspectorWidth}
          aria-valuemin={PANEL_LIMITS.inspector.minimum}
          aria-valuemax={inspectorMaxWidth}
          tabIndex={inspectorOpen ? 0 : -1}
          onKeyDown={(event) => inspectorOpen && resizePanelByKey(event, "inspector")}
          onPointerDown={(event) => inspectorOpen && beginPanelResize(event, "inspector")}
          onPointerMove={(event) => resizePanel(event, "inspector")}
          onPointerUp={finishPanelResize}
          onPointerCancel={finishPanelResize}
        />

        <aside id="workspace-inspector" className={`inspector panel ${inspectorView === "home" ? "" : "inspector-detail inspector-" + inspectorView}`}>
          {inspectorView === "home" && <>
            <div className="inspector-heading"><strong>功能区</strong></div>
            {session.sideChat.error && <p className="error" role="alert">{session.sideChat.error}</p>}
            <div className="inspector-home" aria-label="右侧功能入口">
              <button type="button" className="inspector-feature-entry" onClick={() => {
                if (currentProjectPath) {
                  setInspectorOpen(true);
                  setInspectorView("files");
                  openWorkspaceExplorer(null);
                } else {
                  setInspectorView("files");
                }
              }}>
                <span className="inspector-feature-icon"><FolderOpen aria-hidden="true" /></span>
                <span><strong>项目文件</strong></span>
                <ChevronRight aria-hidden="true" />
              </button>
              <button type="button" className="inspector-feature-entry" onClick={openSideChat} {...threadButtonState(switchingThread, !session.sideChat.thread && (session.sideChat.submitting || !currentProjectPath))}>
                <span className="inspector-feature-icon"><MessageCircle aria-hidden="true" /></span>
                <span><strong>侧边聊天</strong></span><kbd>Ctrl Alt S</kbd>
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </>}
          <GoalEditor key={session.codexHome} goal={session.threadGoal} threadId={session.thread?.id}
            editing={inspectorView === "goal"}
            busy={goalPanel.busy} editorRef={goalPanel.editorRef} onSave={goalPanel.save}
            maximized={inspectorMaximized} onToggleMaximize={toggleInspectorMaximized}
            onClose={goalPanel.close} onHide={goalPanel.hide} />
          {(inspectorView === "files" || goalPanel.keepFiles) && currentProjectPath ? (
            <Activity mode={goalPanel.keepFiles ? "hidden" : "visible"}>
              <WorkspaceExplorer key={currentProjectId} rootPath={currentProjectPath} projectFolders={projectFolders}
                visible={inspectorOpen && !goalPanel.keepFiles}
                initialFile={workspaceExplorerInitialFile} conversationTitle={session.thread ? threadTitle(session.thread) : "新对话"}
                maximized={inspectorMaximized} onToggleMaximize={() => toggleInspectorMaximized("files")}
                onReturnToConversation={returnFromFiles} onClose={showInspectorHome}
                readDirectory={session.readWorkspaceDirectory} readFile={session.readWorkspaceFile}
                watchPath={session.watchWorkspacePath} searchFiles={session.searchFiles}
                onOpenPath={openConversationPath} onOpenThread={openLinkedThread}
                onRevealPath={openResourceInExplorer} onAddToConversation={path => {
                  addDroppedPaths([path]);
                  returnFromFiles();
                  setCommandNotice("文件已加入草稿，请确认后发送。");
                }} />
            </Activity>
          ) : inspectorView === "files" && <>
            <div className="inspector-heading inspector-detail-heading"><CompactIconButton onClick={showInspectorHome} label="返回功能区" icon={<ChevronLeft aria-hidden="true" />} /><strong>项目文件</strong></div>
            <div className="inspector-project-empty">项目路径尚未准备好。选择项目或等待默认工作区加载后，再从功能区打开项目文件。</div>
          </>}
          {inspectorView === "chat" && <SideChatPanel
            key={session.thread?.id ?? currentProjectId ?? "new"}
            onOpenPath={openConversationPath} onOpenThread={openLinkedThread}
            onRevealFolder={openResourceInExplorer} managePlugins={plugins => setCommandPanel({ plugins })}
            installBuiltinPlugin={session.installBuiltinPlugin}
            chat={session.sideChat} inputRef={sideChatInput} loadModels={loadModels} maximized={inspectorMaximized}
            onToggleMaximize={toggleInspectorMaximized}
            onHide={hideInspector}
            onBack={showInspectorHome}
            onClose={session.sideChat.close} addingDisabled={switchingThread}
          />}
        </aside>
      </section>

      {settingsOpen && <ModelSettingsPanel settings={directory.isPrimaryChoice(conversation) ? conversation : directory.defaultModel} providerSettings={settings} loadModels={loadModels} loadMetadata={listModels} onManageChannels={() => { setSettingsOpen(false); openPreferences("providers"); }} switchDisabled={session.running || session.runningThreadCount > 0 || session.sideChat.anySubmitting} onClose={() => setSettingsOpen(false)} onSave={saveAdvancedModelSettings} />}
      {preferencesOpen && preferenceState !== "loading" && <PreferencesPanel
        updates={updateNotice}
        settings={personalization}
        providerSettings={providerSyncFailure?.settings ?? settings} keyedChannels={keyedChannels}
        onSaveProviderSettings={saveProviderSettings}
        providerSyncError={providerSyncFailure?.message}
        providerSwitchBlocked={session.running || session.runningThreadCount > 0 || session.sideChat.anySubmitting}
        initialSection={preferencesSection}
        codexHome={session.codexHome}
        codexHomeDisabled={session.runningThreadCount > 0 || session.submitting || session.sideChat.anySubmitting}
        hasQueuedTurns={session.hasQueuedTurns} acquireRuntimeChange={session.acquireRuntimeChange}
        windowsSandboxReadiness={session.windowsSandboxReadiness}
        noticeStore={session.runtimeNoticeStore}
        logStore={session.runtimeLogStore}
        sandboxSetup={session.sandboxSetup}
        onSetupWindowsSandbox={session.setupWindowsSandbox}
        onChangeHome={session.changeHome}
        workspace={defaultProjectDirectory}
        onWorkspaceChange={applyWorkspace}
        onClose={() => setPreferencesOpen(false)}
        onSave={savePersonalization}
      />}
      <ServerInteractionDialog store={session.interactionStore} activeThreadId={session.thread?.id ?? null}
        visible={id => {
          const thread = session.activeHistory.find(item => item.id === id);
          return !thread || visibleMainThread(thread, sidebarProjects.removed);
        }}
        sideChatSource={session.sideChat.approvalSource} isMainThread={session.hasMainThread} onOpen={id => void returnToTask(id)} />
    </main>
    </ImageAnnotationContext.Provider>
  );
}

export default App;
