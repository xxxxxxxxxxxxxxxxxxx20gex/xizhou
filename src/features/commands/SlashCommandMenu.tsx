import { useLayoutEffect } from "react";
import { ChevronRight } from "lucide-react";
import { useComposerMenu } from "../composer/useComposerMenu";
import { contextUsageView, type ContextUsage } from "../threads/contextUsage";
import { matchingSlashCommands, type SlashCommandDefinition, type SlashCommandId } from "./slashCommands";
import "./CommandPanels.css";

interface Props {
  query: string;
  sideChat?: boolean;
  selectedIndex: number;
  hasThread: boolean;
  running: boolean;
  usage?: ContextUsage | null;
  onHighlight: (index: number) => void;
  onSelect: (id: SlashCommandId) => void;
}

export function commandDisabled(command: SlashCommandDefinition, hasThread: boolean, running: boolean) {
  return Boolean((command.requiresThread && !hasThread) || (command.blockedWhileRunning && running));
}

export function nextCommandIndex(commands: SlashCommandDefinition[], current: number, direction: number,
  hasThread: boolean, running: boolean) {
  const count = commands.length;
  for (let step = 1; step <= count; step++) {
    const next = (current + step * direction + count) % count;
    if (!commandDisabled(commands[next], hasThread, running)) return next;
  }
  return current;
}

export function SlashCommandMenu({ query, sideChat, selectedIndex, hasThread, running, usage, onHighlight, onSelect }: Props) {
  const menu = useComposerMenu();
  const commands = matchingSlashCommands(query, sideChat);
  const percentage = usage && contextUsageView(usage).percentage;

  useLayoutEffect(() => {
    const list = menu.current!;
    const input = list.parentElement?.querySelector(".composer-input");
    const selected = list.querySelector('[aria-selected="true"]');
    if (!selected) return;
    selected.scrollIntoView({ block: "nearest" });
    input?.setAttribute("aria-activedescendant", selected.id);
    return () => input?.removeAttribute("aria-activedescendant");
  }, [menu, query, selectedIndex, hasThread, running]);

  return (
    <div ref={menu} id={sideChat ? "side-commands" : "composer-commands"} className="composer-command-menu slash-command-menu" role="listbox" aria-label="快捷命令">
      {commands.length === 0 && <p role="status">没有匹配的命令</p>}
      {commands.map((command, index) => {
        const disabled = commandDisabled(command, hasThread, running);
        const Icon = command.icon;
        const opensPanel = ["skills", "plugins", "mcp", "review", "绘图"].includes(command.id);
        const detail = command.id === "compact" && percentage != null
          ? `当前已使用 ${Math.round(percentage)}%` : command.description;
        return (
          <button key={command.id} id={(sideChat ? "side-command-" : "command-") + command.id} type="button" disabled={disabled}
            title={`/${command.id} · ${detail}`} role="option" aria-selected={!disabled && index === selectedIndex}
            onPointerMove={() => { if (!disabled && index !== selectedIndex) onHighlight(index); }}
            onMouseDown={event => event.preventDefault()} onClick={() => onSelect(command.id)}>
            <Icon aria-hidden="true" />
            <strong>{command.label}</strong>
            <small>{detail}</small>
            {opensPanel && <ChevronRight className="command-next" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
