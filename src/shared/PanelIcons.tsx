/** Rounded two-corner controls shared by side chat and the file inspector. */
export function PanelExpandIcon({ expanded }: { expanded: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d={expanded
      ? "M13.5 4v5a1.5 1.5 0 0 0 1.5 1.5h5M10.5 20v-5A1.5 1.5 0 0 0 9 13.5H4"
      : "M13.5 4h4A2.5 2.5 0 0 1 20 6.5v4M10.5 20h-4A2.5 2.5 0 0 1 4 17.5v-4"} />
  </svg>;
}

export function SidebarIcon({ side = "right" }: { side?: "left" | "right" }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
    <rect x="2.75" y="3.75" width="18.5" height="16.5" rx="4.5" />
    <path d={side === "left" ? "M9 4v16" : "M15 4v16"} />
  </svg>;
}
