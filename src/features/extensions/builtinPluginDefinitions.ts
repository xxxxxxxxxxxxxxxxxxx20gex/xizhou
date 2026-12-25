import { BriefcaseBusiness, FileText, Files, LayoutTemplate, MonitorCog, Presentation, Sheet, Sparkles } from "lucide-react";
import manifest from "../../../bundled/builtin-plugins/plugins/xizhou-office/plugin.json";

// Only the guide is shipped here. Members retain their original runtime package and skill path.
const officePlugin = {
  name: manifest.name,
  label: manifest.extensions["com.openai"].interface.displayName,
  keyword: "办公",
  Icon: BriefcaseBusiness,
  guide: { name: "office", title: "办公协作", description: "按任务选用当前可用的办公技能", Icon: Sparkles },
  members: [
    { owner: "documents", name: "documents", title: "Word 文档", description: "撰写、编辑和审阅文档", Icon: FileText, aliases: "docx" },
    { owner: "spreadsheets", name: "spreadsheets", title: "Excel 表格", description: "整理数据、编写公式和制作图表", Icon: Sheet, aliases: "xlsx csv 电子表格" },
    { owner: "presentations", name: "presentations", title: "演示文稿", description: "制作和编辑 PowerPoint 幻灯片", Icon: Presentation, aliases: "ppt pptx" },
    { owner: "pdf", name: "pdf", title: "PDF", description: "阅读、制作和检查 PDF 文件", Icon: Files, aliases: "" },
    { owner: "template-creator", name: "template-creator", title: "模板制作", description: "将常用版式保存为可复用的模板", Icon: LayoutTemplate, aliases: "" },
    { owner: "spreadsheets", name: "excel-live-control", title: "Excel 实时控制", description: "操作已打开的工作簿，需要先连接 Excel", Icon: MonitorCog, aliases: "" },
  ],
};

export const builtinDefinitions = [officePlugin];
