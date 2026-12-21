import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Paperclip, Plus } from "lucide-react";
import { commandDisabled } from "../commands/SlashCommandMenu";
import { matchingSlashCommands, type SlashCommandId } from "../commands/slashCommands";
import { errorMessage } from "../../shared/errors";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { moveMenuFocus } from "../../shared/menuNavigation";

interface Props {
  hasThread: boolean;
  running: boolean;
  onSelectPaths: (paths: string[]) => void;
  onCommand: (id: SlashCommandId) => void;
  onError: (message: string) => void;
  onOpen: () => void;
}

export function ComposerAddMenu({ hasThread, running, onSelectPaths, onCommand, onError, onOpen }: Props) {
  const [openState, setOpenState] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useDismissiblePopover<HTMLDivElement>({
    open: openState,
    onClose: () => setOpenState(false),
  });
  const commands = matchingSlashCommands("");

  useEffect(() => {
    if (openState) menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [openState]);

  function closeAndRestoreFocus() {
    rootRef.current?.querySelector<HTMLButtonElement>(".composer-add-button")?.focus();
    setOpenState(false);
  }

  async function choosePaths() {
    try {
      const selected = await open({ multiple: true, directory: false, title: "添加文件" });
      if (Array.isArray(selected)) onSelectPaths(selected);
      else if (typeof selected === "string") onSelectPaths([selected]);
      closeAndRestoreFocus();
    } catch (error) {
      onError(errorMessage(error));
    }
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
      <CompactIconButton className={`composer-add-button${openState ? " active" : ""}`} label="添加与命令" title="添加文件或使用 Codex 命令" icon={<Plus aria-hidden="true" />} onClick={toggleMenu} aria-expanded={openState} aria-haspopup="menu" />
      {openState && <div ref={menuRef} className="composer-add-menu" role="menu" aria-label="添加与命令" onKeyDown={handleMenuKeyDown}>
        <button type="button" role="menuitem" onClick={() => void choosePaths()}>
          <Paperclip aria-hidden="true" />
          <span>添加文件</span><small>文件夹可拖入</small>
        </button>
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
