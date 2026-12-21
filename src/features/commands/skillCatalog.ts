import { isOfficeGuide, officeId, officeReference } from "../extensions/officePlugin";
import { BookOpen, FileSearch, FileText, Files, KeyRound, LayoutTemplate, MapPin, MonitorCog, Presentation, Sheet, Sparkles } from "lucide-react";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";

export const builtins = [
  { id: "image-gen", title: "通用生图", Icon: Sparkles, command: "install_builtin_skill",
    description: "通过自选渠道生成或编辑图片，支持参考图和本地纯色背景抠图。", aliases: "文生图 图生图 中转站" },
  { id: "amap", title: "高德地图", Icon: MapPin, command: "install_builtin_amap",
    description: "查询地点、路线和天气，绘制带时间表的真实地图行程图。", aliases: "测量距离" },
  { id: "project-management-docs", title: "项目文档管理", Icon: BookOpen, command: "install_builtin_project_docs",
    description: "整理项目文档与交接资料，核对代码变更，修正过期说明。", aliases: "AGENTS.md 索引 文档审查" },
  { id: "project-doc-audit", title: "项目文档质量治理规范", Icon: FileSearch, command: "install_builtin_project_doc_audit",
    description: "对照代码与生效状态审查项目文档，消除漂移、重复和无价值记录，保留关键约束", aliases: "文档审查 文档审核 信息漂移 去重" },
  { id: "local-credential-memory", title: "凭证管理", Icon: KeyRound, command: "install_builtin_credentials",
    description: "使用独立的明文凭证文件，按授权查找、保存和更新任务凭证。", aliases: "复用 导入 删除 API Key SSH" },
  { id: "cs-docs", title: "栖舟文档", Icon: BookOpen, command: "install_builtin_cs_docs",
    description: "说明栖舟当前实现、配置、开发流程和能力边界。", aliases: "xizhou 文档 实现 开发 CS Codex Shell" },
] as const;

export type Builtin = typeof builtins[number];

// Only group the runtime's office plugins. A user package can have the same skill names.
const officeMembers = [
  { owner: "documents", name: "documents", title: "Word 文档", description: "撰写、编辑和审阅文档", Icon: FileText, aliases: "docx" },
  { owner: "spreadsheets", name: "spreadsheets", title: "Excel 表格", description: "整理数据、编写公式和制作图表", Icon: Sheet, aliases: "xlsx csv 电子表格" },
  { owner: "presentations", name: "presentations", title: "演示文稿", description: "制作和编辑 PowerPoint 幻灯片", Icon: Presentation, aliases: "ppt pptx" },
  { owner: "pdf", name: "pdf", title: "PDF", description: "阅读、制作和检查 PDF 文件", Icon: Files, aliases: "" },
  { owner: "template-creator", name: "template-creator", title: "模板制作", description: "将常用版式保存为可复用的模板", Icon: LayoutTemplate, aliases: "" },
  { owner: "spreadsheets", name: "excel-live-control", title: "Excel 实时控制", description: "操作已打开的工作簿，需要先连接 Excel", Icon: MonitorCog, aliases: "" },
].map((item, order) => ({ ...item, order, source: officeReference.label, aliases: officeId + " 栖舟办公 xizhou office " + item.aliases }));

const guide = { title: "办公协作", description: "按任务选用当前可用的办公技能", Icon: Sparkles,
  order: -1, source: officeReference.label, aliases: officeId + " 栖舟办公 office" };

export function officeMember(skill: SkillMetadata) {
  if (isOfficeGuide(skill)) return guide;
  if (!skill.pluginId) return;
  const name = skill.name.toLowerCase();
  return officeMembers.find(item => skill.pluginId === item.owner + "@openai-primary-runtime"
    && (name === item.name || name === item.owner + ":" + item.name));
}

export function localFolder(skill: SkillMetadata, home: string) {
  if (!home || skill.pluginId || skill.scope !== "user") return null;
  const normalize = (value: string) => value.replace(/^\\\\\?\\/, "").replace(/\\/g, "/").toLowerCase();
  const root = `${normalize(home).replace(/\/$/, "")}/skills/`;
  const path = normalize(skill.path);
  return path.startsWith(root) ? /^([^/.][^/]*)\/skill\.md$/.exec(path.slice(root.length))?.[1] : null;
}

export type CatalogId = string;

export function classifySkills(skills: SkillMetadata[], home: string) {
  const installed = new Map<string, SkillMetadata>();
  const members = new Map<CatalogId, SkillMetadata[]>();
  const office: { order: number; skill: SkillMetadata }[] = [];
  const others: SkillMetadata[] = [];
  for (const skill of skills) {
    if (skill.pluginId) {
      const member = officeMember(skill);
      if (member) office.push({ order: member.order, skill });
      else {
        const group = members.get(skill.pluginId) ?? [];
        group.push(skill);
        members.set(skill.pluginId, group);
      }
      continue;
    }
    const folder = localFolder(skill, home);
    if (folder && builtins.some(item => item.id === folder)) installed.set(folder, skill);
    else others.push(skill);
  }
  if (office.length) members.set(officeId, [
    ...office.sort((a, b) => a.order - b.order).map(item => item.skill), ...members.get(officeId) ?? [],
  ]);
  others.sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.path.localeCompare(b.path, "en"));
  return { installed, members, others };
}

export function skillInfo(skill: SkillMetadata, builtin?: Builtin) {
  const member = officeMember(skill);
  if (member) return member;
  const source = skill.pluginId?.split("@")[0];
  if (skill.name === "openai-docs" && !builtin) {
    return { title: "OpenAI 官方文档", description: "查询官方 OpenAI、Codex 和 API 文档，不代表栖舟当前实现。", Icon: BookOpen, source };
  }
  const title = skill.interface?.displayName || skill.name;
  let description = skill.interface?.shortDescription || skill.shortDescription || skill.description;
  if (builtin?.id === "local-credential-memory" && !description.includes("明文")) {
    description = `使用独立的明文凭证文件。${description}`;
  }
  return { title, description, Icon: builtin?.Icon ?? Sparkles, source };
}

export function matchesSkillQuery(query: string, skill: SkillMetadata | undefined, ...catalogLabels: string[]) {
  return !query || [...catalogLabels, skill?.name, skill?.interface?.displayName,
    skill?.interface?.shortDescription, skill?.shortDescription, skill?.description]
    .join(" ").toLocaleLowerCase().includes(query);
}
