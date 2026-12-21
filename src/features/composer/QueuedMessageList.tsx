import { useCallback, useRef, useState } from "react";
import { ArrowUp, ArrowDown, GripVertical, X, CornerDownRight, FilePenLine, ListEnd, MoreHorizontal, Paperclip, Trash2 } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { ContextMenu } from "../../shared/ContextMenu";
import { useHistoryDrag } from "../threads/useHistoryDrag";
import { ImageThumbnail } from "../attachments/AttachmentGallery";
import type { QueuedTurnInput } from "../runtime/useQueuedTurns";
import "./QueuedMessageList.css";

interface Props {
  items: QueuedTurnInput[];
  editing?: QueuedTurnInput | null;
  onEditing?: (item: QueuedTurnInput | null, expected?: QueuedTurnInput) => void;
  onSave?: (item: QueuedTurnInput) => Promise<void>;
  onReorder?: (ids: string[]) => Promise<void>;
  running: boolean;
  canSteer: boolean;
  readFile: (path: string) => Promise<string>;
  onEdit: (item: QueuedTurnInput) => void | Promise<void>;
  onSteer: (item: QueuedTurnInput) => Promise<void>;
  onRemove: (id: string) => void | Promise<void>;
  onResume: () => void;
  onError: (error: unknown) => void;
}

export function QueuedMessageList({ items, editing, onEditing, onSave, onReorder, running, canSteer, readFile, onEdit, onSteer, onRemove, onResume, onError }: Props) {
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement; x: number; y: number } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const closeMenu = useCallback(() => setMenu(null), []);
  const menuItem = menu && items.find((item) => item.id === menu.id);

  async function perform(id: string, operation: () => void | Promise<void>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPendingId(id);
    try { await operation(); } catch (error) { onError(error); }
    finally { pendingRef.current = false; setPendingId(null); }
  }

  const confirmed = items.filter(item => item.serverId && !item.addFailure);
  const sorted = confirmed.map(item => item.serverId!);
  const sortable = !!onReorder && sorted.length > 1 && !editing;
  const move = (id: string, target: string, after: boolean) => {
    if (pendingId || !sortable || !target || !sorted.includes(id)) return;
    const ids = sorted.filter(key => key !== id);
    ids.splice(ids.indexOf(target) + Number(after), 0, id);
    if (ids.some((key, i) => key !== sorted[i])) void perform(id, () => onReorder(ids));
  };
  const drag = useHistoryDrag(sorted.map(id => ({ id, group: "queue" })), sortable && !pendingId, move, "data-queued-id", JSON.stringify(sorted));
  const menuIndex = menuItem?.serverId ? sorted.indexOf(menuItem.serverId) : -1;
  if (items.length === 0 && !editing) return null;
  const queuedCount = items.filter(item => !item.addFailure).length;
  return (
    <section className="queued-message-panel" aria-label="待发送消息">
      {editing && onEditing && <QueuedEditor value={editing} change={onEditing} busy={pendingId !== null}
        queued={confirmed.some(row => row.id === editing.id && row.serverId === editing.serverId)}
        save={onSave && (() => void perform(editing.id, async () => { await onSave(editing); onEditing(null, editing); }))} />}
      {!running && queuedCount > 0 && <div className="queued-message-heading"><span>待发送 · {queuedCount}</span><button type="button" disabled={!!pendingId} onClick={onResume}>继续发送</button></div>}
      <ul className="queued-message-list" aria-label={`${items.length} 条待发送消息`} onScroll={closeMenu}>
        {items.map((item) => {
          const label = item.text || [...item.mentions, ...(item.images ?? [])].map((attachment) => attachment.name).join("、") || "附件";
          const preview = item.images?.[0];
          const busy = pendingId !== null || !!editing;
          const index = item.serverId ? sorted.indexOf(item.serverId) : -1;
          const drop = item.serverId && drag.target?.id === item.serverId;
          return <li className="queued-message-row" key={item.id} data-queued-id={item.serverId}
            data-drop={drop ? drag.target?.after ? "after" : "before" : undefined}>
            {sortable && index >= 0 ? <button className="queue-grip" type="button" aria-label={`调整顺序：${label}`}
              title="拖动或按 Alt + ↑ / ↓ 调整顺序" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onPointerDown={e => drag.pointerDown(e, item.serverId!)} onPointerMove={drag.pointerMove}
              onPointerUp={drag.pointerUp} onPointerCancel={drag.cancel} onLostPointerCapture={drag.cancel}
              onKeyDown={e => {
                if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
                e.preventDefault();
                const down = e.key === "ArrowDown";
                move(item.serverId!, sorted[index + (down ? 1 : -1)], down);
              }}><GripVertical aria-hidden="true" /></button>
              : <ListEnd className="queued-message-icon" aria-hidden="true" />}
            {preview ? <span className="queued-message-thumbnail"><ImageThumbnail image={preview} readFile={readFile} /></span>
              : item.mentions.length > 0 && <Paperclip className="queued-message-icon" aria-label="包含文件附件" />}
            <span className="queued-message-text" title={label}>{label}</span>
            {item.addFailure ? <div className="queued-message-actions">
              <span className="queued-message-failure">{item.addFailure === "unknown" ? "未确认，请核对" : "入队失败"}</span>
              <button type="button" className="queued-message-steer" disabled={busy} onClick={() => void perform(item.id, () => onEdit(item))}>恢复编辑</button>
              <CompactIconButton label="丢弃本地副本" icon={<Trash2 aria-hidden="true" />} disabled={busy} onClick={() => void perform(item.id, () => onRemove(item.id))} />
            </div> : <div className="queued-message-actions">
              {running && <button type="button" className="queued-message-steer" disabled={!canSteer || busy} onClick={() => void perform(item.id, () => onSteer(item))} aria-label={`引导发送待发送消息：${label}`} title={canSteer ? "立即引导当前任务" : "当前阶段暂不可引导"}><CornerDownRight aria-hidden="true" /><span>{pendingId === item.id ? "处理中" : "引导"}</span></button>}
              <CompactIconButton className="queued-message-delete" label={`取消待发送消息：${label}`} title="取消待发送" icon={<Trash2 aria-hidden="true" />} disabled={busy} onClick={() => void perform(item.id, () => onRemove(item.id))} />
              <CompactIconButton label={`消息操作：${label}`} title="更多操作" icon={<MoreHorizontal aria-hidden="true" />} disabled={busy} aria-haspopup="menu" aria-expanded={menu?.id === item.id} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
                const anchor = event.currentTarget;
                const bounds = anchor.getBoundingClientRect();
                setMenu((current) => current?.id === item.id ? null : { id: item.id, anchor, x: bounds.right - 200, y: bounds.bottom + 4 });
              }} />
            </div>}
          </li>;
        })}
      </ul>
      {menu && menuItem && !menuItem.addFailure && <ContextMenu x={menu.x} y={menu.y} anchor={menu.anchor} label="待发送消息操作" onClose={closeMenu} onError={onError} actions={[
        { label: onSave && onEditing && menuItem.serverId ? "编辑消息" : "撤回并编辑", icon: <FilePenLine aria-hidden="true" />,
          run: () => onSave && onEditing && menuItem.serverId ? onEditing(menuItem) : perform(menuItem.id, () => onEdit(menuItem)) },
        ...sortable && menuIndex >= 0 ? [
          { label: "上移", icon: <ArrowUp aria-hidden="true" />, disabled: menuIndex === 0, run: () => move(sorted[menuIndex], sorted[menuIndex - 1], false) },
          { label: "下移", icon: <ArrowDown aria-hidden="true" />, disabled: menuIndex === sorted.length - 1, run: () => move(sorted[menuIndex], sorted[menuIndex + 1], true) },
        ] : [],
        { label: "取消待发送", icon: <Trash2 aria-hidden="true" />, run: () => perform(menuItem.id, () => onRemove(menuItem.id)) },
      ]} />}
    </section>
  );
}

function QueuedEditor({ value, change, busy, queued, save }: {
  value: QueuedTurnInput; change: (value: QueuedTurnInput | null) => void;
  busy: boolean; queued: boolean; save?: () => void;
}) {
  const empty = !value.text.trim() && !value.mentions.length && !value.images?.length;
  return <div className="queue-editor">
    <textarea autoFocus rows={2} aria-label="编辑待发内容" disabled={busy} value={value.text}
      onChange={e => change({ ...value, text: e.target.value })}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || busy) return;
        if (e.key === "Escape") change(null);
        if (e.ctrlKey && e.key === "Enter" && queued && !empty) save?.();
      }} />
    <div className="queue-editor-actions">
      {(["skills", "mentions", "images"] as const).map(key => value[key]?.map((ref, i) =>
        <button key={key + i} type="button" className="secondary-button" disabled={busy} title={ref.name}
          onClick={() => change({ ...value, [key]: value[key]?.filter(entry => entry !== ref) })}>
          <span>{ref.name}</span><X aria-label="移除" /></button>))}
      {!queued && <small role="status">原消息已离开队列，可能已发出。请复制修改稿。</small>}
      <button type="button" className="secondary-button" disabled={busy} onClick={() => change(null)}>取消</button>
      {queued && save && <button type="button" className="primary-button" disabled={busy || empty} onClick={save}>保存</button>}
    </div>
  </div>;
}
