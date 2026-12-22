import { ArrowDown, CircleAlert, CircleArrowDown, CircleCheck, LoaderCircle, Settings } from "lucide-react";
import { useSyncExternalStore } from "react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { useUpdateNotice } from "../preferences/useUpdateNotice";

type Updates = ReturnType<typeof useUpdateNotice>;

interface Props {
  channel: string;
  updates: Updates;
  openPreferences: (section: "about" | "personalization") => void;
}

function UpdateButton({ updates, onOpen }: { updates: Updates; onOpen: () => void }) {
  const { phase, version, error, progress } = updates;
  const [received, total] = useSyncExternalStore(progress.subscribe, progress.getSnapshot);
  const download = phase === "idle" && !error;
  let label = "下载更新";
  let icon = <CircleArrowDown aria-hidden="true" />;
  if (phase === "downloading") {
    const percent = total ? Math.min(100, Math.floor(received / total * 100)) : null;
    const amount = percent === null ? (received / 1048576).toFixed(1) + " MB" : percent + "%";
    label = `正在下载更新 ${amount}，查看进度`;
    icon = <>
      <svg viewBox="0 0 20 20" aria-hidden="true" className="update-ring">
        <circle cx="10" cy="10" r="8.5" opacity="0.25" />
        <circle cx="10" cy="10" r="8.5" pathLength="100" strokeDasharray={`${percent ?? 25} 100`} />
      </svg>
      <ArrowDown aria-hidden="true" />
    </>;
  } else if (phase === "ready") {
    label = "更新已就绪，查看安装选项";
    icon = <CircleCheck aria-hidden="true" />;
  } else if (error) {
    label = "更新未完成，查看详情";
    icon = <CircleAlert aria-hidden="true" />;
  } else if (!download) {
    label = phase === "checking" ? "正在检查更新" : phase === "cancelling" ? "正在取消下载" : "正在安装";
    icon = <LoaderCircle aria-hidden="true" />;
  }

  return <CompactIconButton className="sidebar-update" data-state={phase === "idle" && error ? "error" : phase}
    label={`${label} · v${version}`} icon={icon}
    onClick={() => {
      onOpen();
      if (download) void updates.run("download");
    }} />;
}

export function SidebarFooter({ channel, updates, openPreferences }: Props) {
  return <div className="sidebar-footer">
    <button type="button" className="sidebar-settings" title="设置" aria-label="打开设置"
      onClick={() => openPreferences("personalization")}>
      <Settings aria-hidden="true" />
      <strong>{channel}</strong>
    </button>
    {updates.version && <UpdateButton updates={updates} onOpen={() => openPreferences("about")} />}
  </div>;
}
