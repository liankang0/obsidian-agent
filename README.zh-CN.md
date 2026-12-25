# Local Harness

[English](README.md) | 简体中文

一个运行在 Obsidian 里的本地 AI Agent（harness）。目标场景只有一个：**在手机上用 Obsidian 时，让模型直接读写整个 Vault 干活**——而不是把文字复制粘贴到聊天框里。

> 状态：**v0.4.9**（已进入 Obsidian 社区插件目录，`minAppVersion` 1.12.7）。已在 Android 真机（自检）与桌面端验证。所有写入都经过 diff 确认弹窗，由你拍板；每轮改动都可以一键撤销。

## 为什么做成插件，而不是独立 App

独立 Android App 要为拿到 Vault 访问权苦苦挣扎（分区存储、SAF、拿不到真实路径）。做成 Obsidian 插件，这一整层问题直接消失：

- 宿主 App 已有 Vault 访问权，插件通过 `app.vault.adapter` 读写
- `metadataCache` 免费提供 frontmatter / 标签 / 双链 / 反链
- `workspace` / `editor` API 支持原地编辑与 diff 预览
- 一套代码覆盖 Android、iOS 与桌面端

代价是插件内没有 Node.js——不能起 shell、不能用 `git`、不能用 `ripgrep`。见[架构设计](docs/02-架构设计.md)（另附[英文版](docs/02-architecture.md)）。

## 核心能力

| 关注点 | 做法 |
|---|---|
| 运行位置 | 全部在插件内（agent 循环、检索、工具执行、checkpoint 落盘）；只有推理请求发往模型 API |
| 模型接入 | OpenAI 兼容协议；流式优先走 `fetch` + SSE，被 CORS 拦下时自动退回 `requestUrl` 非流式 |
| 连接引导 | 打开面板自动探活一次（15 秒超时）；只有没填 Key、连不上或模型名不对时才出现引导卡，连通后自动收起；关闭设置页再自动复检 |
| 写入 | **候选 + diff 预览 + 人工确认**——绝不静默覆盖。整篇覆盖必须先在同一轮完整 `read_file` 读过；读完后被外部改过会拒绝；新内容不足原文 40%（原文 ≥400 字符）视为疑似截断，需 `allowShrink` |
| 改文件 | 优先 `patch_file`（唯一命中；精确 → 忽略行尾空白 → 忽略首尾空白三级匹配） |
| 撤销 | 「撤销本轮」按记录的改前/改后文本逆序回放；外部改过的文件跳过并逐条说明，绝不产生半撤销 |
| 长任务 | 每步落 checkpoint，被杀后可续跑（不自动续跑，必须由你点继续） |
| 上下文 | 工具输出上限、批量读取、旧工具结果剪成占位、超长结果外溢到磁盘 |
| 记忆与 skill | 可选 AI 工作区（自动探测 `AI/` 或指定目录）：有界工作记忆、修改记录、检查清单；Vault 内 skill 渐进加载（`use_skill`） |
| 对话历史 | 多会话落盘，面板顶部可切换/新建 |
| 隐私 | 只读模式一键禁用所有写工具（即时生效，无需重载） |

Agent 面板在手机上的实际运行画面（Android 真机）：

![Local Harness Agent 面板（Android 真机）](docs/images/agent-panel-mobile.png)

工具清单（19 个）：`read_file` / `read_files`（批量，最多 20 个）/ `list_files` / `search` / `search_by_tag` / `list_by_frontmatter` / `get_links` / `get_backlinks` / `patch_file` / `create_note` / `write_file` / `move_note` / `trash_note` / `trash_folder` / `open_note` / `ask_user`（暂停等回话，可带可点选项）/ `record_memory` / `use_skill` / `read_checklist`。

安全护栏：敏感文件（`.env`、密钥、凭据）读写一律拒绝；配置目录禁读写；删除只进回收站，绝不硬删；改动文件数超过可配置阈值后，每次写入都需单独确认；整篇覆盖、受保护文件与删除永远逐次单独确认（目录级批准只用于 `patch_file` 局部修改）；连续工具失败触发熔断；`.canvas` / `.base` 写入前校验 JSON，坏 JSON 直接拒绝。

## 设置项

设置 → Local Harness 分四组：

- **模型**：API Base URL（默认 `https://api.deepseek.com`）、模型名（需支持工具调用）、API Key（优先存 Obsidian SecretStorage，不可用时才落到 `data.json`）、测试连接
- **行为**：温度、`max_tokens`、最大步数、改几个文件后逐次确认、请求超时、隐私模式（只读）
- **AI 工作区**：工作区目录（留空自动探测 `AI/`；不存在就停用，插件绝不凭空创建）、额外 skill 目录、额外保护路径
- **关于**：任务恢复与 diff 说明

面板顶部有「设置」按钮，点击直接跳到这个设置页。

## 网络请求披露

这个插件会发起网络请求，你应该确切知道什么会出网：

- **去哪里**：只发往你在插件设置里配置的 OpenAI 兼容端点，默认 `https://api.deepseek.com`。插件不带任何内置服务商，你不填 API Key 之前，它不会向任何地方发送任何东西。
- **发什么**：任务执行中，读到的笔记（或摘录）、文件名、工具结果会作为模型提示的一部分发往该端点——模型就是这样干活的。对话历史也会发送，agent 需要回看之前的轮次。
- **不发什么**：没有遥测、没有崩溃上报、没有分析统计，也不会请求你配置的端点之外的任何主机。API Key 存在 Obsidian 的 SecretStorage 里（含文档说明的本地设置降级方案），绝不上传。
- **本地产物**：run checkpoint、对话历史、日志、超长工具结果都写在你 Vault 内的 `<配置目录>/plugins/local-harness/` 下，除非你自己的同步服务去复制它们，否则不会离开你的设备。

在设置里打开**只读（隐私）模式**会禁用所有写工具，但不改变上述网络行为——推理始终需要端点。

## 快速开始

1. 从 Obsidian 社区插件列表搜索「Local Harness」安装；或从 release 资产把 `main.js`、`manifest.json`、`styles.css` 放进 `<vault>/<配置目录>/plugins/local-harness/`
2. 在 Obsidian 里启用插件（手机端 `isDesktopOnly` 为 `false`，列表里才可见）
3. 从侧边栏 ribbon 打开 Agent 面板（或命令「打开 Agent 面板」）：连不上模型时会出现配置引导卡，点「打开设置填写」，填好 Base URL + API Key + 模型名后关闭设置页，探活通过卡片自动收起
4. 下达任务，例如「列出所有带 #book 标签的笔记」

## 开发

需要 Node.js 22（见 `.nvmrc`；`nvm use` 会自动识别）。依赖已锁定——用 `npm ci`，保证每个克隆都从同一套版本构建：

```bash
npm ci
npm run build      # 类型检查 + 打包出 main.js
npm test           # 单元与集成测试（跨平台执行器 scripts/test.mjs）
npm run lint       # eslint-plugin-obsidianmd（与社区审核同一套规则）
```

48 项真机自检（47 项工具/循环剧本 + 1 项面板渲染，不调模型、不花 token）：在插件目录放一个 `selftest.flag` 文件并重载插件即可触发，报告落在 `selftest-report.json`。

发布：用 `npm run release -- <x.y.z>` 对齐版本号，补 `CHANGELOG.md`，推送 `master` 与不带 `v` 前缀的版本 tag；release 工作流自动构建并发布 `main.js`、`manifest.json`、`styles.css`（附构建来源证明）。

## 文档

- [docs/README.md](docs/README.md) — 文档索引（先读哪篇）
- [docs/01-需求与场景.md](docs/01-需求与场景.md) — 需求与场景
- [docs/02-架构设计.md](docs/02-架构设计.md) — 架构（附[英文版](docs/02-architecture.md)）
- [docs/03-工具集设计.md](docs/03-工具集设计.md) — 工具集与护栏
- [docs/04-移动端约束与对策.md](docs/04-移动端约束与对策.md) — 移动端约束
- [docs/05-竞品分析与取舍.md](docs/05-竞品分析与取舍.md) — 竞品分析与取舍
- [docs/06-路线图.md](docs/06-路线图.md) — 版本演进与路线图
- [docs/07-风险与开放问题.md](docs/07-风险与开放问题.md) — 风险与开放问题
- [docs/08-ADR.md](docs/08-ADR.md) — 架构决策记录
- [docs/09-空vault冒烟清单.md](docs/09-空vault冒烟清单.md) — 空 vault 冒烟清单
- [docs/10-代码地图.md](docs/10-代码地图.md) — 模块地图与改动指南
- [docs/11-工程实践与工具链.md](docs/11-工程实践与工具链.md) — 工程实践与外部参考

## 许可证

[MIT](LICENSE)
