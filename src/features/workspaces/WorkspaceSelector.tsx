import { useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Folder, X } from "lucide-react";
import { ContextMenu } from "../../shared/ContextMenu";
import { threadButtonState } from "../../shared/threadButtonState";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";
import { projectName } from "./workspaceState";

type Choice = { key: string; label: string };

interface Props {
  path: string | null;
  name?: string | null;
  disabled: boolean;
  switching?: boolean;
  choices?: (path: string) => Choice[];
  onChange: (path: string | null, key?: string) => void;
  onError: (message: string) => void;
}

export function WorkspaceSelector({ path, name, disabled, switching, choices, onChange, onError }: Props) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<{ anchor: HTMLButtonElement; path: string; options: Choice[]; x: number; y: number }>();
  if (picker && (disabled || switching)) setPicker(undefined);

  async function chooseProject() {
    try {
      const selected = await open({ directory: true, multiple: false, title: "选择 Codex 项目目录" });
      if (typeof selected !== "string" || !anchor.current) return;
      const options = choices?.(selected) ?? [];
      if (options.length < 2) return onChange(selected, options[0]?.key);
      const rect = anchor.current.getBoundingClientRect();
      setPicker({ anchor: anchor.current, path: selected, options, x: rect.left, y: rect.bottom + 4 });
    } catch (error) {
      onError(errorMessage(error));
    }
  }

  return (
    <div className={`composer-workspace-selector${path ? " has-project" : " empty-project"}`}>
      <button
        type="button"
        ref={anchor}
        className="composer-workspace-button"
        {...threadButtonState(switching, disabled)}
        onClick={() => void chooseProject()}
        aria-label={path ? `当前项目：${name || projectName(path)}` : "选择项目"}
        title={path ? `${path}（点击切换项目）` : "选择项目（可选）"}
      >
        <Folder aria-hidden="true" />
        <span>{path ? name || projectName(path) : "选择项目"}</span>
      </button>
      {picker && <ContextMenu
        label="选择所属项目" anchor={picker.anchor} x={picker.x} y={picker.y}
        onClose={() => setPicker(undefined)} onError={error => onError(errorMessage(error))}
        actions={picker.options.map(option => ({
          label: option.label, icon: <Folder />, run: () => onChange(picker.path, option.key),
        }))} />}
      {path && <CompactIconButton
        className="clear-workspace-button"
        {...threadButtonState(switching, disabled)}
        onClick={() => onChange(null)}
        label="取消自定义项目"
        title="取消自定义项目，使用默认工作区"
        icon={<X aria-hidden="true" />}
      />}
    </div>
  );
}
