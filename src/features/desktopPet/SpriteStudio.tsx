import { Activity, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Download, Film, ImagePlus, Import, Package, Plus, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { prepareSprite, spriteFile, spriteLabels, type Sprite } from "./sprite";
import { replaceLoop } from "./replaceLoop";
import { GifMaker, type GifSources } from "./GifMaker";
import type { Clip } from "./petRules";
import { SpritePreview } from "./SpritePreview";
import type { SpriteStore } from "./useSprite";
import { whiteDog } from "./whiteDog";
import type { Flow } from "./workshop/graph";
import type { SpritePack } from "./spriteTiming";
import { exportPetFile, PetNotice, type Notice } from "./PetNotice";

type Draft = { sprite: Sprite; revision: number; row: number; rehearse: boolean };

const packs: Record<SpritePack, { series: string; name: string }> = {
  "white-v1": { series: "线条小狗", name: "小白" },
  "friends-v1": { series: "线条小狗", name: "双狗联动" },
};
const packIds = Object.keys(packs) as SpritePack[];
const packGroups = [...new Set(packIds.map(id => packs[id].series))].map(series => ({
  series, ids: packIds.filter(id => packs[id].series === series),
}));

function artwork(sprite: Sprite) {
  return sprite.pack ? packs[sprite.pack].name : "本地精灵图";
}

function SpriteMenu({ label, menuLabel = label, icon, disabled, busy, children }: {
  label: string; menuLabel?: string; icon: ReactNode; disabled: boolean; busy: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useDismissiblePopover<HTMLDivElement>({ open, onClose: () => setOpen(false) });
  useEffect(() => {
    if (!open) return;
    const menu = root.current!;
    const current = menu.querySelector<HTMLButtonElement>('[aria-current=true]');
    (current ?? menu.querySelector<HTMLButtonElement>('[role=menuitem]'))?.focus();
  }, [open, root]);

  return <div className="pet-pack-picker" ref={root}>
    <button ref={trigger} disabled={disabled} aria-disabled={disabled || busy}
      aria-haspopup="menu" aria-expanded={open} onClick={() => { if (!busy) setOpen(!open); }}>
      {icon}{label}<ChevronDown aria-hidden="true" />
    </button>
    {open && <div className="pet-pack-menu" role="menu" aria-label={menuLabel}
      onClick={event => {
        if (!(event.target as Element).closest('[role=menuitem]')) return;
        trigger.current?.focus();
        setOpen(false);
      }} onKeyDown={event => {
        if (event.key === "Tab") setOpen(false);
        else moveMenuFocus(event, event.currentTarget);
      }}>{children}</div>}
  </div>;
}

export function SpriteStudio({ clips, store, off, visible, suspended, onArrange }: {
  clips: Clip[]; store: SpriteStore; off: boolean; visible: boolean; suspended: boolean; onArrange: (flow: Flow) => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [making, setMaking] = useState(false);
  const [sources, setSources] = useState<GifSources>([]);
  const [removing, setRemoving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Notice>();
  const input = useRef<HTMLInputElement>(null);
  const sample = useRef<AbortController | null>(null);
  useEffect(() => () => sample.current?.abort(), []);
  const importing = useRef<"portrait" | "sheet" | number>("portrait");
  const preview = draft?.sprite ?? store.saved;
  const busy = loading || store.busy;
  const locked = busy || removing;
  if (!visible) return null;
  const active = off ? "桌宠已关闭" : `当前使用：${store.active ? artwork(store.active) : "GIF 表情"}`;

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setLoading(true); setResult(undefined);
    try { await task(); }
    catch (reason) { setResult({ message: errorMessage(reason), error: true }); }
    finally { setLoading(false); }
  }
  function pick(kind: "portrait" | "sheet" | number) {
    importing.current = kind;
    input.current?.click();
  }
  // A new canvas starts a new preview, even when its dimensions and timing match.
  function show(sprite: Sprite, row = 0, rehearse = false) {
    setDraft(previous => ({ sprite, revision: (previous?.revision ?? 0) + 1, row, rehearse }));
  }
  function tryPack(pack: SpritePack) {
    void run(async () => {
      const task = new AbortController();
      sample.current = task;
      const dog = await whiteDog(task.signal, pack);
      if (!task.signal.aborted) show(dog, 0, true);
    });
  }
  function commit(sprite: Sprite | undefined, active: boolean) {
    void run(async () => {
      await store.save(sprite, active);
      setDraft(undefined); setRemoving(false);
      setResult({ message: active ? off ? "精灵图已保存，请选择桌宠显示位置" : "已启用精灵图"
        : sprite ? "已切回 GIF" : "已移除精灵图" });
    });
  }

  const activePack = off ? undefined : store.active?.pack;
  const disabled = removing || making;
  const feedback = result && <PetNotice notice={result} dismiss={() => setResult(undefined)} />;
  return <>
    <div className="pet-options pet-sources" role="group" aria-label="精灵图素材">
      <SpriteMenu label="素材包" menuLabel="试用素材包" icon={<Package />} disabled={disabled} busy={busy}>
        {packGroups.map(({ series, ids }) => <div key={series} role="group" aria-label={series}>
          <p>{series}</p>
          {ids.map(id => <button key={id} role="menuitem" tabIndex={-1} disabled={locked || making}
            aria-current={id === (draft?.sprite.pack ?? activePack) || undefined} onClick={() => tryPack(id)}>
            {packs[id].name}
            {id === activePack ? <small>使用中</small> : id === draft?.sprite.pack && <small>预览中</small>}
          </button>)}
        </div>)}
      </SpriteMenu>
      <SpriteMenu label="制作与导入" icon={<Plus />} disabled={disabled} busy={busy}>
        <button role="menuitem" tabIndex={-1} onClick={() => pick("portrait")}><ImagePlus />从立绘生成</button>
        <button role="menuitem" tabIndex={-1} onClick={() => {
          setMaking(true); setResult(undefined);
        }}><Film />从 GIF 制作</button>
        <button role="menuitem" tabIndex={-1} onClick={() => pick("sheet")}><Import />导入精灵图</button>
      </SpriteMenu>
    </div>
    <div className="pet-studio">
      <input hidden type="file" accept="image/png" ref={input} onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void run(async () => {
          const target = importing.current;
          if (typeof target === "number") {
            if (!preview) throw new Error("请先选择角色");
            show(await replaceLoop(preview, target, file), target);
            setResult({ message: `已替换${spriteLabels[target]}循环帧，请预览后启用` });
          } else {
            show(await prepareSprite(file, target));
          }
        });
      }} />
      {making && <GifMaker sources={sources} clips={clips} onChange={setSources} onCancel={() => setMaking(false)}
        onPreview={sprite => { show(sprite); setMaking(false); }} />}
      {store.error && <p role="alert">{store.error}</p>}
      {!preview && (busy ? <p role="status">处理中…</p> : feedback)}
      {!making && preview && <Activity mode={suspended ? "hidden" : "visible"}>
        <SpritePreview key={`${preview.pack ?? preview.tracks.length}:${draft?.revision ?? 0}`} sprite={preview} rehearse={!!draft?.rehearse} initialRow={draft?.row ?? 0}
          onReplace={pick} onArrange={preview.pack || preview === store.active ? onArrange : undefined}
          title={artwork(preview)} status={draft ? `仅预览\n${active}` : !store.active ? `已保存\n${active}` : off ? "已选用，桌宠已关闭" : "使用中"} disabled={busy || removing}
          onTrack={(row, next) => {
            setResult(undefined);
            const tracks = preview.tracks.slice();
            tracks[row] = preview.pack ? { ...next, customTiming: true } : next;
            setDraft({ sprite: { ...preview, tracks }, row, revision: draft?.revision ?? 0, rehearse: false });
          }} />
        <footer>
          {busy ? <div className="pet-notice" role="status">处理中…</div> : feedback}
          {!removing && <button className="pet-export" disabled={busy} onClick={() => void run(async () => {
            setResult(await exportPetFile(spriteFile(preview)));
          })}><Download />导出 PNG</button>}
          {draft ? <button disabled={busy} onClick={() => { setDraft(undefined); setResult(undefined); }}>取消预览</button> : removing ? <>
            <p>仅删除本地副本，保留原文件。</p>
            <button disabled={busy} onClick={() => setRemoving(false)}>取消</button>
            <button disabled={busy} onClick={() => commit(undefined, false)}>确认移除</button>
          </> : <button disabled={busy} onClick={() => { setResult(undefined); setRemoving(true); }}><Trash2 />移除精灵图</button>}
          {!removing && (draft || !store.active ? <button className="pet-apply" disabled={busy} onClick={() => commit(preview, true)}>
            {draft && store.saved ? "替换并启用" : "启用精灵图"}</button> : <button disabled={busy} onClick={() => commit(preview, false)}>切回 GIF</button>)}
        </footer>
      </Activity>}
    </div>
  </>;
}
