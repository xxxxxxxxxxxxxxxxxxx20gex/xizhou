# 栖舟文档地图

[正式版使用指南](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/blob/v0.8.0/docs/user-guide.md) · [当前分支使用指南](user-guide.md) · [开发指南](development.md) · [文档维护约定](../AGENTS.md#文档治理)

## 从任务开始

| 要完成的任务 | 推荐入口 |
| --- | --- |
| 安装或更新 | [正式版快速开始](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/blob/v0.8.0/docs/user-guide.md#快速开始) · [安装与更新](user-guide.md#下载-windows-安装包) · [版本记录](status/testing-release-status.md#最近发布) · [Windows 安装兼容](../src-tauri/installer/README.md) |
| 开始对话或切换模型 | [配置渠道](user-guide.md#配置-gpt--deepseek) → [创建第一条对话](user-guide.md#创建第一条对话) · [已有对话的选模范围](user-guide.md#模型配置) · [多目录权限](user-guide.md#项目菜单) |
| 改变文件保存位置 | [只换工作目录](user-guide.md#只更改普通对话的工作目录) · [核对数据位置](user-guide.md#默认路径与隔离) |
| 搬迁或恢复历史 | [迁移会话和技能](user-guide.md#迁移会话和技能) · [切回已有数据](user-guide.md#切回已有数据) · [确认后清理原目录](user-guide.md#确认后清理原目录) |
| 换机开发或升级内核 | [从源码运行](development.md#从源码运行) · [构建与验证](development.md#构建与质量验证) · [升级内核](development.md#升级内核) |
| 提交或复查 | [提交粒度、标题与验证依据](../AGENTS.md#提交与复查) · [分支与发布](../AGENTS.md#分支与发布) |
| 发布 Windows 安装包 | [正式发布](windows-release.md#正式发布) · [打包隐私检查](windows-release.md#打包隐私检查) · [核对发布结果](windows-release.md#核对发布结果) · [排查和续发](windows-release.md#排查和续发) |

- 接手跨模块工作：[项目总状态](status/PROJECT_STATUS.md)。核对某项能力是否已交付时，分开看[全量门禁结果](status/PROJECT_STATUS.md#完整验证基线)、[专项覆盖与限制](status/testing-release-status.md#专项覆盖与边界)和[发布记录](status/testing-release-status.md#最近发布)。
- 排查会话问题可从[输入与历史编辑](status/timeline-status.md#输入确认与历史编辑)、[定位与已读](status/timeline-status.md#历史读取与定位)、[队列与引导](status/workspace-thread-status.md#排队与引导)、[临时侧聊](status/side-chat-status.md)或[后台提醒](status/ui-shell-status.md#后台任务提醒)进入。复测环境见[对话能力隔离核对](status/testing-release-status.md#对话能力隔离核对)。
- 评估未排期功能时，查看[对话体验候选项](../design-plans/conversation-experience.md)和[模型渠道后续目标](../design-plans/model-channels-v1.md)。
- 调整模型接入或更新 CLIProxyAPI，先看[原厂支持矩阵与协议升级检查](model-protocols.md)，再核对[模型配置](status/model-config-status.md)和[真实内核探针](verification/model-routing.md)。
- 修改界面：先读 [DESIGN.md](../DESIGN.md)，再查对应模块和[测试脚本](../tests/scripts/README.md)。设计方案不是验收记录。
- 更新首页或使用指南配图时，先推送原图和相应的 [WebP 缩略图](assets/previews/)，再把受影响的 jsDelivr 链接指向包含图片的提交。保留仓库原图链接，在 GitHub 检查预览、减少动态效果时的封面和原图跳转。
- 扩展工作台时先[选择接入方式](plugin-development.md#选择接入方式)，再查[界面插件示例](plugin-development.md#从一个页面开始)、[内置聚合包](status/agent-capabilities-status.md#内置聚合包接入)或[个人插件](status/agent-capabilities-status.md#个人插件)。排查可用性时分开核对[对话引用](status/agent-capabilities-status.md#输入框候选与引用)和 [MCP 启动](status/mcp-status.md#查询与启动)。

## 当前状态

| 排查主题 | 先读哪份文档 |
| --- | --- |
| 进程启动、内核来源、数据目录 | [Codex Runtime](status/runtime-status.md) |
| RPC、事件订阅、连接重置 | [app-server 客户端](status/app-server-client-status.md) |
| 生成类型、实验能力、兼容门禁 | [协议与生成类型](status/protocol-status.md) |
| 渠道与模型、兼容协议、参数和凭据保存 | [模型配置](status/model-config-status.md) · [凭据安全](status/credentials-status.md) |
| 项目分组、历史回执、待发队列与文件预览 | [工作区与线程](status/workspace-thread-status.md) |
| 侧聊权限、分叉、上下文刷新、选模和标签释放 | [临时侧聊](status/side-chat-status.md) |
| 消息顺序、编辑、问答、附件和文件统计 | [任务时间线](status/timeline-status.md) · [Diff 与文件变更](status/diff-status.md) |
| 权限、审批、反向请求 | [审批](status/approvals-status.md) |
| 个人插件、技能、回合引用、命令和目标 | [智能体命令与扩展能力](status/agent-capabilities-status.md) |
| MCP 启动时机、服务分组、配置与认证 | [MCP 服务](status/mcp-status.md) |
| 窗口、设置、后台通知、输入和草图 | [桌面 UI 壳](status/ui-shell-status.md) |
| 功能模块接入、个人清单、桌宠工坊和播放 | [宿主契约](plugin-development.md) · [清单示例](examples/release-check.json) · [桌宠](../src/features/desktopPet/README.md) |
| 质量门禁、专项证据、未验收项、发布资产 | [测试与发布](status/testing-release-status.md) |

## 架构图

[工作台 3D 依赖图](../README.md#项目结构) · [静态大图](assets/workbench-atlas-still.webp)

Archify Atlas 3D 基于 [`2c0252f` 的前端源码](https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou/tree/2c0252fae731f0701ecef3a4cd709ffd93c568e2/src)，按三级目录聚合 `src/` 下的 TypeScript 和 TSX，排除生成类型、声明、测试和测试夹具。图中只标主要模块，依赖包含类型导入。前端模块边界变化时，重新采集同一视角的动图和静态图，并更新来源提交。跨进程调用见下表。源图中标有 `meta.repository.revision` 的源码行号对应所标提交，排查当前行为时请对照模块状态和当前源码。

| 主题 | 预览 | 可编辑源图 | 设计依据 |
| --- | --- | --- | --- |
| 工作台、桌面宿主、Codex 内核、本机工具与模型服务 | [SVG](diagrams/workbench.svg) | [Archify JSON](diagrams/workbench.architecture.json) | [技术架构](../README.md#技术架构) · [连接与转发](status/runtime-status.md#连接与转发) |
| 渠道模型发现、本地协议选择、直连与历史恢复 | [SVG](diagrams/model-routing.svg) | [Archify JSON](diagrams/model-routing.architecture.json) | [ADR-011](decisions/ADR-011-native-providers.md) · [ADR-012](decisions/ADR-012-model-protocol-rules.md) · [协议与参数](model-protocols.md) |
| 内置 UI 插件主窗激活、独立窗口与临时智能体调用 | [SVG](diagrams/plugin-host.svg) | [Archify JSON](diagrams/plugin-host.architecture.json) | [宿主接入](plugin-development.md#按需加载与重试) · [桌宠](../src/features/desktopPet/README.md#维护与验证) |
| 功能模块的交付、侧栏固定与页面加载边界（设计） | [SVG](diagrams/workbench-modules.svg) | [Archify JSON](diagrams/workbench-modules.architecture.json) | [ADR-013](decisions/ADR-013-workbench-modules.md) |
| 个人插件安装授权、失败回退、内置声明与 `@` 引用整包或单项技能 | [SVG](diagrams/personal-plugins.svg) | [Archify JSON](diagrams/personal-plugins.architecture.json) | [内置聚合包](status/agent-capabilities-status.md#内置聚合包接入) · [ADR-007](decisions/ADR-007-personal-plugin-boundary.md) · [ADR-008](decisions/ADR-008-plugin-service-consent.md) |
| 插件与技能刷新、`/mcp` 只读列表与管理页连接查询 | [SVG](diagrams/extension-refresh.svg) | [Archify JSON](diagrams/extension-refresh.architecture.json) | [智能体命令与扩展能力](status/agent-capabilities-status.md#管理页刷新) |
| 侧聊按目录分组、权限继承、命令与插件范围 | [SVG](diagrams/side-chat-composer.svg) | [Archify JSON](diagrams/side-chat-composer.architecture.json) | [侧聊输入与命令](status/side-chat-status.md#输入与命令) |
| 首次发送的即时显示、权限核对与草稿恢复 | [SVG](diagrams/first-send.svg) | [Archify JSON](diagrams/first-send.architecture.json) | [输入确认与历史编辑](status/timeline-status.md#输入确认与历史编辑) |
| 共享目录的项目归属、工作区写入、侧聊、文件搜索和归档 | [SVG](diagrams/sidebar-projects.svg) | [Archify JSON](diagrams/sidebar-projects.architecture.json) | [侧栏收录与排序](status/workspace-thread-status.md#侧栏收录与排序) |
| 本地阅读、用量与权限、原文定位和按需恢复会话 | [SVG](diagrams/conversation-history.svg) | [Archify JSON](diagrams/conversation-history.architecture.json) | [历史读取与定位](status/timeline-status.md#历史读取与定位) · [目录与历史](status/workspace-thread-status.md#目录与历史) · [权限回显](status/approvals-status.md) |
| 会话红点、应用内待办、后台通知和返回原窗口 | [SVG](diagrams/task-return.svg) | [Archify JSON](diagrams/task-return.architecture.json) | [后台任务提醒](status/ui-shell-status.md#后台任务提醒) |

[图文件目录](diagrams/) · [维护约定](../AGENTS.md#动态更新触发矩阵) · [Archify 图库](https://archify.si/zh/gallery)

## 重要决策

| 主题 | 现行决策 |
| --- | --- |
| 执行核心与更新 | [原版 Core 的职责](../AGENTS.md#架构边界) · [ADR-003 兼容更新与协议门禁](decisions/ADR-003-compatible-runtime-updates.md) |
| 数据与历史 | [ADR-002 数据和凭据隔离](decisions/ADR-002-isolated-runtime-data.md) · [ADR-005 原生迁移保留旧会话编辑](decisions/ADR-005-native-history-migration.md) |
| 模型与渠道 | [ADR-011 按会话直连与按需转换](decisions/ADR-011-native-providers.md) · [ADR-012 原厂协议规则与渠道模型目录](decisions/ADR-012-model-protocol-rules.md) |
| 插件与功能模块 | [ADR-007 个人插件安装与选择](decisions/ADR-007-personal-plugin-boundary.md) · [ADR-008 本机服务启动授权](decisions/ADR-008-plugin-service-consent.md) · [ADR-013 功能模块导航与交付](decisions/ADR-013-workbench-modules.md) |

**追溯旧设计时再读**

- [ADR-001 内核选型](decisions/ADR-001-unmodified-codex-app-server.md)由 ADR-003 替代。
- [ADR-004 渠道与厂商](decisions/ADR-004-model-provider-channels.md)和 [ADR-006 混合渠道转换](decisions/ADR-006-optional-model-bridge.md)的全局激活与启动条件已替代。
- [ADR-009 会话选模](decisions/ADR-009-conversation-model-routing.md)保留渠道身份与凭据隔离，[ADR-010 多协议模型](decisions/ADR-010-multi-protocol-models.md)保留首选协议与会话协议的区分。Provider、转换启动和协议来源以 ADR-011、ADR-012 为准。

## 配套资料

- [v0.8.0 更新说明](releases/v0.8.0.md)涵盖多目录项目、侧聊权限、推理强度和功能模块。
- [v0.7.0 更新说明](releases/v0.7.0.md)涵盖原生渠道直连、内置技能开关与首次配置。
- [v0.6.0 更新说明](releases/v0.6.0.md)涵盖插件与技能引用、模型分类、历史搜索、多侧聊和后台任务提醒。
- [v0.5.0 更新说明](releases/v0.5.0.md)：同会话换模、侧聊选模、桌宠工坊、托盘和分步更新。
- [v0.4.0 更新说明](releases/v0.4.0.md)：内核升级、数据迁移与清理、Windows 沙箱及技能更新。
- [v0.3.2 更新说明](releases/v0.3.2.md)：Windows 名称统一、拼音安装目录及升级边界；发布验证见测试与发布状态。
- [v0.3.1 更新说明](releases/v0.3.1.md)：关于页、低频更新提醒和升级说明。
- [v0.3.0 更新说明](releases/v0.3.0.md)：栖舟品牌、Studio Notebook 和安装兼容边界。
- [随包许可证说明](../licenses/README.md)：Runtime、companion 和 ripgrep 的许可归属。
- 随包 Skill：[栖舟文档](../bundled/skills/cs-docs/SKILL.md) · [项目文档管理](../bundled/skills/project-management-docs/SKILL.md) · [项目文档质量治理规范](../bundled/skills/project-doc-audit/SKILL.md) · [凭证管理](../bundled/skills/local-credential-memory/SKILL.md) · [生图](../bundled/skills/image-gen/SKILL.md) · [高德地图](../bundled/skills/amap/SKILL.md)。[安装与更新](user-guide.md#技能)不依赖官方 Codex 的技能目录。

## 模块状态模板

按维护职责组织。跨模块流程在入口说明调用条件和结果，细节链接到负责实现的模块。架构决策归 ADR，插件规则归插件 README。一个主题有独立的调用方、生命周期和验证方法时再单列。

同一场景用新结论替换旧描述，保留影响判断的环境差异、限制和必要对照。已有[专项验证](status/testing-release-status.md#专项覆盖与边界)时，模块状态直接链接到对应小节。新增专题时更新直属导航。

状态文档使用以下字段。

```markdown
# <模块名>状态

- 模块职责：一句话说明稳定边界。
- 当前状态：当前已实现能力和未完成边界。
- 最近变更：最近一次有意义的行为变化，不写流水账。
- 当前接口：关键入口、数据流或对外约束。
- 已知问题：当前仍成立且可行动的问题；没有则写“无已知阻塞”。
- 下一步：最接近当前状态的 1-3 项，不写愿望清单。
- 验证证据：专项链接，或本模块独有的验证日期（YYYY-MM-DD）、环境、方法、结果和限制。全量统计只放项目总状态。
- 相关决策：可选，只链接直接相关 ADR。
- 最后更新：YYYY-MM-DD
```

## ADR 准入与模板

仅当决策影响长期架构、安全边界、数据归属、核心协议或跨模块协作，并且代价较高或未来可能再次被质疑时，才新增 ADR。局部重构、普通库选择和可由源码重建的事实不写 ADR。

```markdown
# ADR-NNN：标题

- 状态：proposed | accepted | superseded
- 记录日期：YYYY-MM-DD
- 影响范围：模块或边界

## 背景

## 决策

## 选择理由与未采用方案

## 后果

## 关联状态文档
```
