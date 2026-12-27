# 任务时间线状态

- 模块职责：将主会话和侧聊的消息、计划、工具、命令与错误组织为多轮时间线。
- 当前状态：[时间线](../../src/features/threads/ConversationTimeline.tsx)按需加载历史、回复与命令输出，浏览旧页时可返回最新。
- 最近变更：按时间顺序合并相邻命令或看图操作，展开可查看命令、输出和图片。上下文压缩与公开摘要单独显示。
- 当前接口：`agentSessionReducer`、`ConversationTimeline`、`ConversationTurn`、`ConversationLink`、`TurnActivityGroup`、`TurnActivityItem`、`MarkdownContent`、`TurnFileChanges`、`TurnPlanView`。
- 最后更新：2026-12-28

## 历史读取与定位

![从历史搜索到原文定位、回合明细与命令输出的读取路径](../diagrams/conversation-history.svg)

- [打开会话](workspace-thread-status.md#目录与历史)首屏和翻页每次取 16 轮。未加载会话按 `thread/read` 的格式调用 `thread/turns/list`，已加载会话取[恢复回执](../../src/features/runtime/threadHistoryClient.ts)的首页。分页格式先读摘要，`legacy` 直接读完整回合。没有格式信息的旧接口保留[兼容读取](../../src/features/runtime/appServerClient.ts)。
- [历史窗口](../../src/features/runtime/useHistoryWindow.ts)最多保留 4 页，实时回合另有 200 轮上限。视口附近最多并发读取 3 项明细。支持延迟输出时，成功命令的非空输出在展开后读取，失败可在该项重试。
- 搜索先按 `turnCursor` 取页，再核对回合与消息 ID。定位失败不按相同文本猜测。按连接与会话最多记忆 64 个搜索或分页位置，恢复时先重读游标，再按回合和像素偏移对齐。与实时页重叠时保留最新顺序。
- 仅最新窗口允许末轮编辑和自动已读。正在定位或定位失败时暂停自动已读，回到最新后清除旧位置。未读到后续页的历史问题只读。[回答确认](../../src/features/runtime/asyncQuestionReply.ts)由时间线、状态圆点与系统提醒共用。

## 增量与按需渲染

- [折叠的执行过程](../../src/features/threads/ActivityDetails.tsx)、命令列表和记录正文首次展开才创建。再次展开保留嵌套状态和已读输出。搜索命中的回合可直接定位到过程中的消息。
- [活动行](../../src/features/threads/TurnActivityGroup.tsx)使用稳定 v2 的 `item/started`、`item/completed` 和回合明细。按 `commandExecution` 条目数分列运行、已执行和未执行，失败数属于已执行。连续 `imageView` 在展开后复用附件缩略图和预览。`contextCompaction` 无触发来源，不标注手动或自动。
- 若有 `reasoning.summary`，展示首行，多段摘要可展开。没有通用命令进度标题，不根据命令文本合成标题。`agentMessage` 的 commentary 仍按原位置显示。
- 草稿编辑不刷新整条时间线。[用户消息导航](../../src/features/threads/TimelineNavigation.tsx)按用户消息和可见位置更新。[摘要观察](../../src/features/threads/useSummaryFrame.ts)逐项解除，翻页后丢弃离开窗口的明细，迟到响应不清除新页或继续读取旧页。
- [回复与计划增量](../../src/features/runtime/turnReconciliation.ts)共用回合、条目定位。测试覆盖增量先于回合到达，同 ID 异类消息不拼接，保留回复阶段及其他回合的引用。
- 主会话和侧聊的[流式 Markdown](../../src/features/threads/ConversationTurn.tsx)按 40 ms 窗口合并追加内容。刷新和下一段文字同时到达时继续安排刷新，替换正文或结束回合立即显示完整结果。

## 输入确认与历史编辑

![首条消息的本地显示、内核确认与失败恢复](../diagrams/first-send.svg)

- [普通消息与计划](../../src/features/runtime/useTurnExecution.ts)通过输入校验后，时间线和底部输入框同时出现。内核连接、建会话及权限核对期间仅显示本地消息和提交状态，目标激活仍走独立路径。
- 主会话和侧聊共用[回合合并逻辑](../../src/features/runtime/turnReconciliation.ts)。新输入以 `clientUserMessageId` 对应 Core `userMessage.clientId`，不按文本去重。创建会话只继承匹配本次 ID 的占位，确认后按 ID 原位替换，避免排到先到的工具活动之后。旧历史可没有 ID。权限不符时不发送，失败只撤回未确认占位，按[草稿归属](workspace-thread-status.md#目录与历史)回填。
- 引导在等待连接或 `turn/steer` 时即显示“等待处理”，按实际接收顺序确认。其他用户事件不清除占位；回合结束仍未确认时标为“尚未确认接收”。失败只移除该本地占位，保留重试入口，重新加载以 Core 历史为准。排队撤回见[项目与线程](workspace-thread-status.md#排队与引导)。
- 用户消息单列插件引用，复制正文不带插件地址。末回合结束且只有一条用户输入时可编辑。提交前校验正文及附件路径的字节数。[回退前](../../src/features/runtime/useThreadRevert.ts)按新回合规则复核所选插件和技能，允许重新选择上一轮按需排除的包。
- `thread/revert` 用返回的元数据和游标刷新历史，与 `thread/reverted` 合并处理。切换、重置或新回合使旧响应失效。操作标识决定谁能释放提交状态，读取版本只决定能否应用历史。回退失败保留编辑草稿。回退成功后刷新或重发失败会清除旧编辑目标并保留草稿，此时原回合已移除。回退不撤销文件修改。
- `AsyncQuestionCard` 允许选项或自由输入，提交时锁定，失败保留答案。经 send／steer 发送 `send_user_message_question_reply`，`questionItemId` 包含工具名、消息 ID 和问题索引。只用已确认的历史消息按 ID 恢复已答状态，不从乐观占位或旧纯文本推断。内核重复给出的题目和选项只展示一次，保留独立的说明文字。确认后收起表单，用户气泡按题目和答案成对展示，复制与历史搜索使用纯文本。

## 回复、资源与布局

- 首个活动组全部为上下文压缩且紧接用户消息时，先展示用户消息，不依赖 `clientId` 判断。推理、工具和中途引导保持原顺序。
- 主会话和侧聊共用 [Core 展示判定](../../src/features/threads/agentMessagePresentation.ts)。`show` 允许正文；`hide`、`block` 或已标记但无展示指令时，界面显示替代文案。此规则收到结构化标记后才生效，不是流式预审。
- 提问、回复、计划及过程说明共用链接跳转，回复附件可点文件名打开。
- [识别规则](../../src/features/threads/conversationLinks.ts)覆盖 Markdown、普通文字中的网址和常见文件名，以及单独放在行内代码里的地址或路径。命令和围栏代码保留原文，展开的命令输出及工具结果只为显式地址添加跳转。用户消息只替换链接的显示，复制、编辑和历史仍使用原始内容。
- [链接跳转](../../src/features/threads/ConversationLink.tsx)将网页、邮件和电话交给系统，`#标题` 在本条回复内定位。`codex://threads/<id>` 和 `xizhou://threads/<id>` 复用主会话返回入口，沿用项目可见范围。文件和目录按[工作区规则](workspace-thread-status.md#项目文件与工作台事件)打开。
- `normalizeFileCitations` 将合法的 `:codex-file-citation{path="绝对路径" purpose="output|source"}` 转为链接，不改历史、代码块、行内代码或既有链接。无效指令保留文字，非法协议不打开。图片语法显示文字链接，不让浏览器直接加载磁盘路径。
- [回复附件](../../src/features/threads/TurnResourceOutputs.tsx)先处理文件引用指令。没有方括号或尖括号时跳过附件收集的额外 Markdown 解析，仍识别行内代码里的 Markdown 路径并去掉行列号。
- 完成回合的本地图片、Markdown、PDF 和表格经 `fs/getMetadata` 核实后进入回复附件。按规范化路径跨回复和过程去重，不合并不同路径的原图与预览。时间线内同一路径只共享在途请求；本地缩略图靠近视口才读取，远离后释放预览，过程资源折叠为文件行。另见[文件变更摘要](diff-status.md)。
- 主会话和侧聊共用[消息组件](../../src/features/threads/ConversationTurn.tsx)。鼠标移入提问或回复时，只显示该条消息的时间和操作，移出后隐藏并保留行高。操作获得键盘焦点时显示。无悬停能力的设备直接显示。生成中、等待处理和尚未确认接收等状态始终可见。计时独立于命令组，后续命令不会把「正在处理」移到正文下方。「生成中」位于命令和文件变更之后。若仅恢复到未结束的历史记录，尚未确认任务运行，保留正文，暂不显示处理结果或生成状态。
- 日期、分钟和操作同排，悬停时间可看秒数。有过程时只在过程区显示回合耗时，无过程时随回答时间显示。折叠摘要保留实际执行动作，没有动作和计时数据时显示“查看过程”。消息和表格复制均在原位反馈，失败可重试。
- [文件变更摘要](diff-status.md)直接统计结构化变更，沿用当前文件打开和定位入口。
- 代码块默认横向滚动，换行不改变复制内容。表格铺满正文列，宽表在表内横滚，流式追加保留滚动位置。右上角固定按钮复制当前表头和全部行列为 TSV，单元格内换行和制表符转为空格，不含链接目标和外围正文。
- 主会话输入区底部叠放，`ResizeObserver` 观察输入区边框盒，高度变化时只更新滚动容器的底部内边距和滚动避让距离。各回合不再继承输入区高度，导航与滚动轨道保持固定。原本在底部时继续贴底，阅读旧消息时保持位置。侧聊独立布局，视觉规范见 [DESIGN.md](../../DESIGN.md)。

## 风险与验证

- 已知问题：MCP／动态工具结果以截断 JSON 显示；单个超长命令日志尚未虚拟化。
- 下一步：验证长活动性能、WebView2 剪贴板与真实模型下的编辑重发链路。
- 验证证据：2026-12-24，`pnpm test ConversationTimeline TurnActivityGroup` 覆盖先回复后执行命令、计时刷新、重连和未结束的历史回合。[回退测试](../../src/features/runtime/useThreadRevert.test.tsx)检查迟到读取、重置与重开。渲染、链接、附件和交互见[历史与阅读](../verification/conversation.md#历史与阅读)，长会话分页和命令回读见[隔离核对](testing-release-status.md#对话能力隔离核对)。
