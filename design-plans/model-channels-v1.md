# 模型渠道后续目标

现有能力见[模型配置状态](../docs/status/model-config-status.md)。以下只列未实施的范围。

## 未实施范围

- 文件模型目录：目前明确拒绝 catalog.file。未来接入前必须定义路径解析、目录格式校验与真实 Runtime 兼容验证，不仅增加输入框。
- 导入导出：密钥不得进入普通导出文件，导入必须处理渠道 ID 冲突及独立数据目录边界。
- 可选最小对话探测：与现有 /models 探针区分，执行前明确会产生模型用量。
- 多个独立的 Core Provider 并行执行、渠道级代理和自动故障转移仍未实施。单个 Provider 下的跨渠道并发见 [ADR-009](../docs/decisions/ADR-009-conversation-model-routing.md)。

这些目标尚未排期，不构成已完成能力或运行时契约。
