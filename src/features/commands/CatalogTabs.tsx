import { useId, type ReactNode } from "react";

export const catalogSources = ["系统内置", "个人"] as const;
export type CatalogSource = typeof catalogSources[number];

export function CatalogError({ message, retry }: { message: string; retry: () => void }) {
  if (!message) return null;
  return <p className="error" role="alert">{message}
    <button type="button" className="skill-management-install" onClick={retry}>重试</button>
  </p>;
}

interface Props<T extends string> {
  label: string;
  tabs: readonly T[];
  value: T;
  onSelect: (value: T) => void;
  disabled?: boolean;
  search?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

export function CatalogTabs<T extends string>({ label, tabs, value, onSelect, disabled, search, actions, children }: Props<T>) {
  const id = useId();
  return <>
    <div className={search ? "plugin-catalog-toolbar" : "plugin-source-toolbar"}>
      <div role="tablist" aria-label={label}>
        {tabs.map((name, index) => <button key={name} type="button" role="tab" id={id + "-" + index}
          aria-selected={value === name} tabIndex={value === name ? 0 : -1} aria-controls={id} disabled={disabled}
          onClick={() => onSelect(name)} onKeyDown={event => {
            const last = tabs.length - 1;
            const target = event.key === "Home" ? 0 : event.key === "End" ? last
              : event.key === "ArrowLeft" ? (index + last) % tabs.length
              : event.key === "ArrowRight" ? (index + 1) % tabs.length : -1;
            if (target < 0) return;
            event.preventDefault();
            onSelect(tabs[target]);
            document.getElementById(id + "-" + target)?.focus();
          }}>{name}</button>)}
      </div>
      {search}
      {actions}
    </div>
    <section id={id} role="tabpanel" aria-labelledby={id + "-" + tabs.indexOf(value)} tabIndex={0}>
      {children}
    </section>
  </>;
}
