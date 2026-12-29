import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Folder, Paperclip, Plus } from "lucide-react";
import { commandDisabled } from "../commands/SlashCommandMenu";
import { matchingSlashCommands, type SlashCommandId } from "../commands/slashCommands";
import { errorMessage } from "../../shared/errors";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { moveMenuFocus } from "../../shared/menuNavigation";

interface Props {
  hasThread: boolean;
  sideChat?: boolean;
  running: boolean;
  onSelectPaths: (paths: string[], directory: boolean) => void;
  onCommand: (id: SlashCommandId) => void;
  onError: (message: string) => void;
  onOpen: () => void;
}

type AttachmentProps = Pick<Props, "onSelectPaths" | "onError"> & { onClose: () => void };

function AttachmentActions({ onSelectPaths, onError, onClose }: AttachmentProps) {
  const picking = useRef(false);
  useEffect(() => () => { picking.current = false; }, []);

  async function choose(directory: boolean) {
    if (picking.current) return;
    picking.current = true;
    try {
      const selected = await open({ multiple: true, directory, title: directory ? "添加文件夹" : "添加文件" });
      if (!picking.current) return;
      const paths = typeof selected === "string" ? [selected] : selected;
      if (paths?.length) onSelectPaths(paths, directory);
      onClose();
    } catch (error) {
      if (picking.current) {
        onClose();
        onError(errorMessage(error));
      }
    } finally {
      picking.current = false;
    }
  }

  return <>
    <button type="button" role="menuitem" onClick={() => void choose(false)}>
      <Paperclip aria-hidden="true" /><span>添加文件</span>
    </button>
    <button type="button" role="menuitem" onClick={() => void choose(true)}>
      <Folder aria-hidden="true" /><span>添加文件夹</span>
    </button>
  </>;
}

export function ComposerAttachmentMenu(props: AttachmentProps) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => { menu.current?.querySelector("button")?.focus(); }, []);
  return <div className="composer-add-menu composer-attachment-menu" ref={menu} role="menu" aria-label="文件和文件夹"
    onKeyDown={event => {
      if (event.key === "Escape" || event.key === "Tab") props.onClose();
      else moveMenuFocus(event, event.currentTarget);
    }}>
    <AttachmentActions {...props} />
  </div>;
}

export function ComposerAddMenu({ hasThread, sideChat, running, onSelectPaths, onCommand, onError, onOpen }: Props) {
  const [openState, setOpenState] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useDismissiblePopover<HTMLDivElement>({
    open: openState,
    onClose: () => setOpenState(false),
  });
  const commands = matchingSlashCommands("", sideChat);

  useEffect(() => {
    if (openState) menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [openState]);

  function closeAndRestoreFocus() {
    rootRef.current?.querySelector<HTMLButtonElement>(".composer-add-button")?.focus();
    setOpenState(false);
  }

  function toggleMenu() {
    if (!openState) onOpen();
    setOpenState(!openState);
  }

  function selectCommand(id: SlashCommandId) {
    closeAndRestoreFocus();
    onCommand(id);
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") setOpenState(false);
    else moveMenuFocus(event, event.currentTarget);
  }

  return (
    <div ref={rootRef} className="composer-add-menu-anchor">
      <CompactIconButton className={`composer-add-button${openState ? " active" : ""}`} label="添加与命令" title="添加文件、文件夹或使用命令" icon={<Plus aria-hidden="true" />} onClick={toggleMenu} aria-expanded={openState} aria-haspopup="menu" />
      {openState && <div ref={menuRef} className="composer-add-menu" role="menu" aria-label="添加与命令" onKeyDown={handleMenuKeyDown}>
        <AttachmentActions onSelectPaths={onSelectPaths} onError={onError} onClose={closeAndRestoreFocus} />
        <hr />
        {commands.map((command) => {
          const disabled = commandDisabled(command, hasThread, running);
          const Icon = command.icon;
          return <button key={command.id} type="button" role="menuitem" title={command.description} disabled={disabled} onClick={() => selectCommand(command.id)}>
            <Icon aria-hidden="true" />
            <span>{command.label}</span>
            <kbd>/{command.id}</kbd>
          </button>;
        })}
      </div>}
    </div>
  );
}
