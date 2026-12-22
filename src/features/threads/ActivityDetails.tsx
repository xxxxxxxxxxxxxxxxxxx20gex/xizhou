import { useState, type ReactNode } from "react";

interface Props {
  className: string;
  summary: ReactNode;
  children: ReactNode;
  eager?: boolean;
}

// Keep opened children mounted so a collapse does not discard nested disclosure
// state or repeat a completed output read. The history window bounds their lifetime.
export function ActivityDetails({ className, summary, children, eager }: Props) {
  const [opened, setOpened] = useState(false);
  return (
    <details className={className} onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
      <summary>{summary}</summary>
      {(opened || eager) && children}
    </details>
  );
}
