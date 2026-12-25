import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { libraryKey, loadClips, playback, rulesKey } from "./petController";
import { PetPlayer, type PetControls } from "./PetPlayer";
import { useSprite } from "./useSprite";
import { usePetReaction } from "./usePetReaction";

export default function FloatingPet(): ReactElement {
  const { active: sprite, error: spriteError, ready } = useSprite("overlay");
  const [pack, setPack] = useState<ReturnType<typeof playback> | null>(null);
  const reaction = usePetReaction("overlay", undefined, ready && !!pack?.rules);
  const [error, setError] = useState("");
  const [operationError, setOperationError] = useState("");
  const controls = useRef<PetControls>(null);
  const menuOpen = useRef(false);
  useEffect(() => {
    let revision = 0;
    async function load() {
      if (revision < 0) return;
      const current = ++revision;
      try {
        const clips = await loadClips();
        if (revision !== current) return;
        setPack(playback(clips));
        setError(clips.length ? "" : "未找到桌宠素材");
      } catch (reason) { if (revision === current) setError(String(reason)); }
    }
    function changed(event: StorageEvent) {
      if (event.key === libraryKey) void load();
      if (event.key === rulesKey) setPack(current => current && playback(current.clips));
    }
    queueMicrotask(load);
    window.addEventListener("storage", changed);
    return () => { revision = -1; window.removeEventListener("storage", changed); };
  }, []);
  const report = (reason: unknown) => setOperationError(String(reason));
  const close = () => void getCurrentWindow().close().catch(report);
  function drag() {
    setOperationError("");
    void getCurrentWindow().startDragging().catch(report);
  }
  async function showMenu(keyboard: boolean) {
    if (menuOpen.current) return;
    menuOpen.current = true;
    setOperationError("");
    const snapshot = controls.current;
    try {
      const choice = await invoke<"change" | "pin" | "resume" | "close" | null>("plugin:desktop-pet|show_menu", {
        keyboard, canChange: snapshot?.canChange ?? false, pinned: snapshot?.pinned ?? null,
      });
      if (choice === "close") close();
      if (choice === "change") controls.current?.change();
      if (choice === "pin" && snapshot) controls.current?.pin(snapshot.current);
      if (choice === "resume") controls.current?.pin(null);
    } catch (reason) { report(reason); }
    finally { menuOpen.current = false; }
  }
  return <div className="pet-overlay" tabIndex={ready && pack?.rules ? undefined : 0}
    onContextMenu={event => { event.preventDefault(); void showMenu(event.button !== 2); }}
    onKeyDown={event => { if (event.key === "Escape" && !menuOpen.current && !event.repeat) close(); }}>
    {ready && pack?.rules && <PetPlayer sprite={sprite} ref={controls} key={sprite ? sprite.pack ?? "sprite" : JSON.stringify(pack.rules)} clips={pack.clips} rules={pack.rules} {...reaction} onDrag={drag} />}
    {(operationError || error || spriteError) && <span role="alert">{operationError || error || spriteError}</span>}
  </div>;
}
