import { ChevronDown, SquareTerminal } from "lucide-react";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { ActivityDetails } from "./ActivityDetails";
import { TurnActivityItem } from "./TurnActivityItem";

type CommandItem = Extract<ThreadItem, { type: "commandExecution" }>;

export function CommandDrawer({ items }: { items: CommandItem[] }) {
  let failed = 0, declined = 0, running = 0;
  for (const item of items) {
    if (item.status === "failed") failed++;
    if (item.status === "declined") declined++;
    if (item.status === "inProgress") running++;
  }
  const executed = items.length - declined - running;
  const label = [
    running && `正在执行 ${running} 条命令`,
    executed && `已执行 ${executed} 条命令`,
    failed && `${failed} 条失败`,
    declined && `${declined} 条${executed || running ? "" : "命令"}未执行`,
  ].filter(Boolean).join(" · ");

  return (
    <ActivityDetails className="command-drawer"
      summary={<>
        <SquareTerminal aria-hidden="true" />
        <span className="command-drawer-label" title={items.length === 1 ? items[0].command : undefined}>{label}</span>
        <ChevronDown aria-hidden="true" />
      </>}>
      <div className="command-drawer-list">
        {items.map((item) => <TurnActivityItem item={item} key={item.id} />)}
      </div>
    </ActivityDetails>
  );
}
