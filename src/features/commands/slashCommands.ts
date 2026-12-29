import {
  ListCollapse,
  ListChecks,
  Plug,
  Package,
  ShieldCheck,
  Pencil,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";

export type SlashCommandId = "skills" | "plugins" | "mcp" | "compact" | "plan" | "goal" | "review" | "绘图";

export interface SlashCommandDefinition {
  id: SlashCommandId;
  label: string;
  description: string;
  icon: LucideIcon;
  requiresThread?: boolean;
  blockedWhileRunning?: boolean;
}

const SLASH_COMMANDS: SlashCommandDefinition[] = [
  { id: "skills", label: "技能", description: "附加到下一条消息", icon: Sparkles },
  { id: "plugins", label: "管理插件", description: "安装插件或创建组合", icon: Package },
  { id: "mcp", label: "MCP", description: "查看可用服务", icon: Plug },
  { id: "compact", label: "压缩上下文", description: "为后续对话腾出空间", icon: ListCollapse, requiresThread: true, blockedWhileRunning: true },
  { id: "plan", label: "计划模式", description: "先分析需求，制定执行计划", icon: ListChecks, blockedWhileRunning: true },
  { id: "goal", label: "目标", description: "持续推进任务", icon: Target, blockedWhileRunning: true },
  { id: "review", label: "代码审查", description: "检查当前修改中的问题", icon: ShieldCheck, requiresThread: true, blockedWhileRunning: true },
  { id: "绘图", label: "绘制草图", description: "画图并附到消息", icon: Pencil },
];

export function activeSlashCommandQuery(text: string) {
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(text);
  return match ? match[1].toLocaleLowerCase() : null;
}

export function matchingSlashCommands(query: string, sideChat = false) {
  const normalized = query.trim().toLocaleLowerCase();
  const commands = sideChat ? SLASH_COMMANDS.filter(item => item.id !== "goal") : SLASH_COMMANDS;
  if (!normalized) return commands;
  return commands.filter((command) => command.id.includes(normalized)
    || command.label.toLocaleLowerCase().includes(normalized));
}

export function parseSlashCommand(text: string) {
  const match = /^\/(\S+)(?:\s+(.*))?$/is.exec(text.trim());
  if (!match) return null;
  const name = match[1].toLocaleLowerCase();
  const command = SLASH_COMMANDS.find(item => item.id === name);
  if (!command) return null;
  // A menu command at the top of a pasted message must not consume its body.
  if (name !== "plan" && name !== "review" && name !== "goal" && /[\r\n]/.test(match[0])) return null;
  return { id: command.id, args: match[2]?.trim() ?? "" };
}
