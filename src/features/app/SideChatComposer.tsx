import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { ArrowUp, ListChecks, Square, X } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { useDropPaths } from "../../shared/useDropPaths";
import { pasteComposerImage, splitAttachmentPaths } from "../composer/composerAttachments";
import { TransientNotice } from "../../shared/TransientNotice";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { AttachmentGallery, SketchDialog } from "../attachments/AttachmentGallery";
import { McpCommandList } from "../commands/McpCommandList";
import { ReviewPanel } from "../commands/ReviewPanel";
import { SkillPicker } from "../commands/SkillPicker";
import { commandDisabled, nextCommandIndex, SlashCommandMenu } from "../commands/SlashCommandMenu";
import { activeSlashCommandQuery, matchingSlashCommands, parseSlashCommand, type SlashCommandId } from "../commands/slashCommands";
import { ComposerAddMenu, ComposerAttachmentMenu } from "../composer/ComposerAddMenu";
import { ComposerInput } from "../composer/ComposerInput";
import { ComposerMentionMenu, type MentionKeyHandler } from "../composer/ComposerMentionMenu";
import { ComposerResizeHandle } from "../composer/ComposerResizeHandle";
import { ScopedModelPicker } from "../models/ScopedModelPicker";
import type { ModelDirectory } from "../models/modelDirectory";
import type { SideChat } from "../runtime/useSideChat";
import "../composer/SendModeControl.css";
import type { LinkActions } from "../threads/conversationLinks";
import { activeFileMentionQuery, replaceActiveMention, selectFileMention } from "../workspaces/workspaceState";

interface Props extends Pick<LinkActions, "onOpenPath"> {
  chat: SideChat;
  inputRef: RefObject<HTMLElement | null>;
  loadModels: ModelDirectory["choices"];
  onRevealFolder: (path: string) => Promise<void>;
  managePlugins: (query: string) => void;
  installBuiltinPlugin: (home: string, id: string) => Promise<void>;
  error: string;
  setError: (message: string) => void;
}

type Panel = "skills" | "mcp" | "review" | "attachments" | "绘图";

export function SideChatComposer({ chat, inputRef, loadModels, managePlugins, installBuiltinPlugin,
  onOpenPath, onRevealFolder, error, setError }: Props) {
  const { draft, skills, mentions, images, catalog, updateDraft, thread } = chat;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [dismissed, setDismissed] = useState(true);
  const [highlight, setHighlight] = useState(0);
  const mentionKey = useRef<MentionKeyHandler>(null);
  const locked = !thread || chat.submitting;
  const suggest = !locked && !dismissed && !panel;
  const mention = suggest ? activeFileMentionQuery(draft) : null;
  const slash = suggest && mention === null ? activeSlashCommandQuery(draft) : null;
  const commands = slash !== null ? matchingSlashCommands(slash, true) : [];
  const scope = { cwd: thread?.cwd, threadId: thread?.id };
  const sendable = !!(draft.trim() || mentions.length || images.length);

  useLayoutEffect(() => {
    setPanel(null);
    setDismissed(true);
    setHighlight(0);
  }, [chat.activeTabId]);

  function close(restore = true) {
    setDismissed(true);
    setPanel(null);
    if (!restore) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (input instanceof HTMLTextAreaElement) input.setSelectionRange(input.value.length, input.value.length);
    else window.getSelection()?.collapse(input, input.childNodes.length);
  }

  const composer = useRef<HTMLDivElement>(null);
  useDropPaths(composer, paths => { if (!locked) attach(paths, false); }, setError);
  useDismissiblePopover<HTMLDivElement>({
    open: !!panel && panel !== "绘图" || mention !== null || slash !== null,
    onClose: reason => close(reason === "escape"),
    returnFocus: false,
    isInside: target => target instanceof Element && Boolean(target.closest(
      ".side-chat-composer :is(.composer-command-menu, .file-mention-menu, .composer-attachment-menu)",
    ) || mention !== null && target === inputRef.current),
  });

  function attach(paths: string[], directory: boolean) {
    updateDraft(previous => {
      const selected = splitAttachmentPaths(paths, directory);
      const files = [...previous.mentions];
      const pictures = [...previous.images];
      for (const path of selected.files) {
        if (!files.some(item => item.path === path)) files.push({ name: path.split(/[\\/]/).pop() || path, path, directory });
      }
      for (const path of selected.images) {
        if (!pictures.some(item => item.path === path)) pictures.push({ name: path.split(/[\\/]/).pop() || path, path });
      }
      return { mentions: files, images: pictures, text: activeFileMentionQuery(previous.text) === ""
        ? replaceActiveMention(previous.text, "") : previous.text };
    });
  }

  function command(id: SlashCommandId, args = "", fromMenu = false) {
    const item = matchingSlashCommands("", true).find(row => row.id === id);
    if (!item || locked || commandDisabled(item, !!thread, chat.running)) return;
    const text = fromMenu ? draft : args ? "" : draft.replace(/(^|\s)\/[^\s/]*$/, "$1");
    setDismissed(true);
    setError("");
    if (id === "plugins") {
      if (!fromMenu) chat.setDraft(text);
      managePlugins(args);
    } else if (id === "plan") {
      updateDraft({ text: args || text, plan: !!args || !chat.plan });
      if (args) void chat.sendDraft();
      else inputRef.current?.focus();
    } else if (id === "compact" || id === "review" && args) {
      void chat.runThreadCommand(id === "review" ? { type: "custom", instructions: args } : undefined)
        .then(ok => { if (ok) updateDraft(previous => previous.text === draft ? { text } : {}); });
    } else if (id === "skills" || id === "mcp" || id === "review" || id === "绘图") {
      if (!fromMenu) chat.setDraft(text);
      setPanel(id);
    }
  }

  function submit() {
    if (locked || chat.running || !sendable) return;
    const parsed = parseSlashCommand(draft);
    if (parsed?.id === "goal") {
      setError("请在主对话使用 /" + parsed.id);
      return;
    }
    if (parsed) {
      if (parsed.args && parsed.id === "compact") setError("用法：/compact");
      else command(parsed.id, parsed.args);
      return;
    }
    setDismissed(true);
    void chat.sendDraft();
  }

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (locked || event.nativeEvent.isComposing || mentionKey.current?.(event)) return;
    if (panel) return;
    if (event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && event.key.toLowerCase() === "u") {
      event.preventDefault();
      if (!event.repeat) setPanel("attachments");
    } else if (commands.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setHighlight(nextCommandIndex(commands, highlight, event.key === "ArrowDown" ? 1 : -1, !!thread, chat.running));
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (commands.length) command((commands[highlight] ?? commands[0]).id);
      else submit();
    }
  }

  return <div className="side-chat-composer" ref={composer}>
    <ComposerResizeHandle inputRef={inputRef} variant="edge" />
    <TransientNotice key={chat.activeTabId} message={error} onDismiss={() => setError("")} />
    {chat.modelNotice && <div role="status" className="model-route-notice">{chat.modelNotice}</div>}
    {chat.plan && <button type="button" className="side-chat-plan" aria-label="退出计划模式"
      onClick={() => updateDraft({ plan: false })}><ListChecks />计划模式<X /></button>}
    <AttachmentGallery key={chat.activeTabId} files={mentions} images={images} readFile={catalog.readWorkspaceFile}
      onOpenPath={onOpenPath} onRevealFolder={path => void onRevealFolder(path).catch(value => setError(errorMessage(value)))}
      onRemoveFile={path => updateDraft({ mentions: mentions.filter(item => item.path !== path) })}
      onRemoveImage={index => updateDraft({ images: images.filter((_, i) => index !== i) })} />
    <ComposerInput inputRef={inputRef} sideChat readOnly={locked} value={draft} skills={skills}
      placeholder={!thread ? "正在准备侧聊…" : chat.running ? "可先起草，回复后再发送…" : "输入消息，@ 引用，/ 命令"}
      onPaste={event => {
        if (!locked) void pasteComposerImage(event, append => updateDraft(old => ({ images: append(old.images) })), setError);
      }}
      controls={mention !== null ? "side-mentions" : slash !== null ? "side-commands" : undefined}
      onChange={(text, next) => {
        if (next) updateDraft({ text, skills: next }); else chat.setDraft(text);
        setDismissed(false); setHighlight(0); setError("");
      }} onKeyDown={keyDown} />
    {mention !== null && <ComposerMentionMenu ref={mentionKey} sideChat installBuiltinPlugin={installBuiltinPlugin} query={mention} home={chat.codexHome} scope={scope}
      revision={chat.skillsRevision} multiRoot={catalog.multiRoot} searchFiles={catalog.searchFiles}
      listSkills={catalog.listSkills} listPackages={catalog.listPackages} listLocalPlugins={catalog.listLocalPlugins}
      onFile={file => {
        const { mention: chosen, text } = selectFileMention(draft, file, catalog.multiRoot);
        updateDraft({ text, mentions: chosen && !mentions.some(item => item.path === chosen.path) ? [...mentions, chosen] : mentions });
      }} onExtension={item => {
        const text = replaceActiveMention(draft, "");
        updateDraft({ text, skills: skills.some(row => row.path === item.path) ? skills : [...skills, { ...item, offset: text.length }] });
      }} onAttachments={() => setPanel("attachments")} />}
    {slash !== null && <SlashCommandMenu sideChat query={slash} selectedIndex={highlight}
      hasThread={!!thread} running={chat.running} usage={chat.tokenUsage} onHighlight={setHighlight} onSelect={command} />}
    {panel === "attachments" && <ComposerAttachmentMenu onSelectPaths={attach} onError={setError} onClose={() => close()} />}
    {panel === "skills" && <SkillPicker codexHome={chat.codexHome} scope={scope} revision={chat.skillsRevision}
      loadSkills={catalog.listSkills} selected={skills} onClose={() => close()}
      onToggle={item => updateDraft(previous => ({ skills: previous.skills.some(row => row.path === item.path)
        ? previous.skills.filter(row => row.path !== item.path) : [...previous.skills, item] }))} />}
    {panel === "mcp" && <McpCommandList home={chat.codexHome} threadId={thread?.id}
      revision={chat.mcpRevision} load={catalog.listEnabledMcp} />}
    {panel === "review" && <ReviewPanel startReview={chat.runThreadCommand} onStarted={() => close()} onClose={() => close()} />}
    {panel === "绘图" && <SketchDialog readFile={catalog.readWorkspaceFile} onClose={() => close()} />}
    <div className="side-chat-composer-footer">
      {!locked && <ComposerAddMenu key={chat.activeTabId} sideChat hasThread running={chat.running}
        onOpen={() => close(false)} onError={setError} onSelectPaths={attach} onCommand={id => command(id, "", true)} />}
      <ScopedModelPicker key={thread?.id} scope="侧聊" settings={chat.modelSettings} loadModels={loadModels}
        protocol={chat.protocol} canFollowMain={chat.canFollowMain}
        disabled={locked} running={chat.running} followsMain={chat.followsMain} onChange={chat.setModelOverride} />
      {chat.running ? (
        <button type="button" className="stop-button" onClick={() => void chat.interrupt()} title="停止侧边聊天" aria-label="停止侧边聊天"><Square aria-hidden="true" /></button>
      ) : (
        <button type="button" className="send-button" onClick={submit} disabled={locked || !sendable}
          title="Enter 发送 · Shift+Enter 换行" aria-label="发送"><ArrowUp aria-hidden="true" /></button>
      )}
    </div>
  </div>;
}
