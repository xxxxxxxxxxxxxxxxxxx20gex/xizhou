import { useState } from "react";
import type { InstalledModule } from "./moduleLibrary";
import { errorMessage } from "../shared/errors";
import "./modules.css";

export default function ChecklistPage({ item: { current, checked }, onChange, onClose }: {
  item: InstalledModule;
  onChange: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const selected = new Set(checked);
  const done = current.items.filter(item => selected.has(item.id)).length;
  return <section className="workspace-page module-checklist" aria-label={current.name}>
    <div className="workspace-page-content">
      <header>
        <h1>{current.name}</h1>
        <span role="status">{done} / {current.items.length}</span>
        <button type="button" onClick={onClose}>返回会话</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {current.items.map(({ id, text }) =>
        <label key={id}>
          <input type="checkbox" checked={selected.has(id)} onChange={event => {
            try {
              onChange(event.target.checked ? [...checked, id] : checked.filter(value => value !== id));
              setError("");
            } catch (reason) {
              setError("无法保存进度。" + errorMessage(reason));
            }
          }} />
          <span>{text}</span>
        </label>)}
    </div>
  </section>;
}
