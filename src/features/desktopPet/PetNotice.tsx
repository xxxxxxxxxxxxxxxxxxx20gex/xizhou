import { useEffect, useEffectEvent, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { FolderOpen, X } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";

export type Notice = { message: string; path?: string; error?: boolean };

export async function exportPetFile(file: Blob, signal?: AbortSignal): Promise<Notice | undefined> {
  const bytes = await file.arrayBuffer();
  signal?.throwIfAborted();
  const path = await invoke<string | null>("plugin:desktop-pet|export_file", bytes);
  if (path) return { message: `已保存到 ${path}`, path };
}

export function PetNotice({ notice, dismiss }: { notice: Notice; dismiss: () => void }) {
  const [failure, setFailure] = useState("");
  const [opening, setOpening] = useState(false);
  const [paused, pause] = useState(false);
  const close = useEffectEvent(dismiss);
  const { message, path, error } = notice;
  useEffect(() => {
    if (error || failure || opening || paused) return;
    const timer = window.setTimeout(() => close(), path ? 12000 : 4000);
    return () => window.clearTimeout(timer);
  }, [notice, path, error, failure, opening, paused]);

  async function reveal() {
    if (!path || opening) return;
    setOpening(true);
    try { await revealItemInDir(path); setFailure(""); }
    catch (reason) { setFailure(`无法打开文件夹，${errorMessage(reason)}`); }
    finally { setOpening(false); }
  }
  return <div className="pet-notice" onPointerEnter={() => pause(true)}
    onPointerLeave={e => pause(e.currentTarget.contains(document.activeElement))}
    onFocus={() => pause(true)} onBlur={e => pause(e.currentTarget.contains(e.relatedTarget))}>
    <div>
      <p role={error ? "alert" : "status"}>{message}</p>
      {failure && <p role="alert">{failure}</p>}
    </div>
    {path && <button disabled={opening} onClick={reveal}><FolderOpen />在文件夹中显示</button>}
    <CompactIconButton label="关闭提示" icon={<X />} onClick={dismiss} />
  </div>;
}
