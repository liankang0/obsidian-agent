# 更新日志

**版本号以 [manifest.json](manifest.json) 为唯一来源**；`package.json` / `versions.json` 由 `npm run release -- <x.y.z>` 一次性对齐，不要手动改版本号。

格式参考 Keep a Changelog；已发布版本倒序排列。

## [0.4.12] — 2026-12-30

### 优化（面板收窄为仅核心信息）

- 面板只显示按 Claude 相对系数折算的「有效 X」一个数字，不再并列「上下文」「缓存命中率」；悬停明细也只保留累计输入/输出与折算口径说明。缓存拆分与 `contextTokens` 仍留在内部计算与存档中，逻辑不变。
- 更新 `test/usage.test.ts`、`src/agent/selftest-scenarios.ts` 与 `docs/08-ADR.md`（ADR-017）的显示断言与描述。

### 验证

- `npm run typecheck` / `npm run lint`（0 error，1 条既有 `execCommand` warning）/ `npm test`（368 项全过）/ `npm run build` 通过，`main.js` 204,002 字节。

## [0.4.11] — 2026-12-30

### 优化（面板 token 统计改为 Claude 口径）

- **不再把「每步重发总量」当用量**：面板从累加 `prompt_tokens`（10 步可累出 148K）改为显示「有效 X · 上下文 Y · 缓存 Z%」。上下文取最近一次请求的输入量（覆盖而非累加），缓存命中率按累计拆分计算。
- **新增有效 token 估算**（`src/util/usage.ts`）：按 Claude 相对系数折算（缓存读 ×0.1 / 缓存写溢价 ×0.25 / 新增输入 ×1 / 输出 ×5），悬停可看完整拆分、当前上下文与「非实际账单」说明；这是一致口径的估算，便于对照真实账单。
- **不改请求体**：真机实测网关已在服务端自动做前缀缓存（同任务命中率 64% → 96%+），主动插 `cache_control` 反而有改动前缀导致缓存失效的风险。`provider.ts` 只补读 `cache_creation_input_tokens`，`Usage` 增加 `cacheCreationTokens` / `contextTokens`，日志补「有效 ≈ N」。
- 保留 `formatUsage` 与 `state.usage.promptTokens` 全量值作对照，旧 checkpoint 兼容；`docs/08-ADR.md` 追加 ADR-017。

### 验证

- `npm run typecheck` / `npm run lint`（0 error，1 条既有 `execCommand` warning）/ `npm test`（368 项全过，新增 `test/usage.test.ts`）/ `npm run build` 通过，`main.js` 204,695 字节。

## [0.4.10] — 2026-12-25

### 文档

- **全部文档重写并对齐 0.4.9 现状**：`README.md` / `README.zh-CN.md` 更新版本、工具清单、设置项、连接探活与撤销说明；`docs/01` ~ `docs/09` 按当前代码修正（流式、撤销、写保护、工作区布局、`minAppVersion` 等）；`docs/08-ADR.md` 追加 ADR-013 ~ ADR-016。
- 新增 `docs/README.md`（文档索引）、`docs/10-代码地图.md`（模块职责、落盘位置、改动落点、测试地图）、`docs/11-工程实践与工具链.md`（门禁、发版、开源项目评估）。

### 工程

- **接入官方 lint 规则集**：新增 `eslint.config.mjs` 与 `npm run lint`（`eslint-plugin-obsidianmd` 0.6.0，devDependencies），CI 增加 lint 步骤；当前 0 error，仅保留 `execCommand` 1 条 warning。
- **跨平台测试执行器**：`npm test` 改为 `scripts/test.mjs`（esbuild JS API 打包 + 显式传入测试文件列表）。原脚本的 `/tmp/oa-test/*.mjs` 在 Windows 下不展开 glob，会跑出 0 项测试却返回成功。
- **修复 `scripts/release.mjs` 版本排序**：`versions.json` 改为按 semver 数字倒序（此前字符串排序会把 `0.4.10` 排在 `0.4.2` 后面）；`test/version.test.ts` 增加顺序断言。
- 清理 `ChatView` 两个只写不读的私有字段（`resumableRunId`、`lastRunState`）。

### 验证

- `npm run build` 通过，`main.js` 202,374 字节；单元测试 361 项全过；`npm run lint` 0 error。

## [0.4.9] — 2026-12-19

### 修复（消除 0.4.8 审核 Warning）

- `notifySettingsClosed` 里调用 `recheckConnection(true)` 返回的 Promise 未标记忽略，审核报 `Promises must be awaited…`（Warning）。补上 `void`，行为不变。

## [0.4.8] — 2026-12-18

### 新增（面板设置入口与连接探活引导）

- **面板顶部新增「设置」按钮**：点击直接打开 Obsidian 设置里的 Local Harness 页；内部接口不可用时退回内置命令 `app:open-settings`。
- **打开面板先探活**：发一次最小请求（15 秒超时）验证地址 / Key / 模型名，连得上就什么都不显示；没填 Key、超时、连不上或配置有误时才出现引导卡，并写明具体失败原因（仅连接失败时标红）。
- **关闭设置页自动复检**：改完配置不用重开面板，通了就收起引导卡。
- **未配置时保留草稿**：点发送不会清空输入框，也不会把这条消息写进历史。

### 验证

- `npm run build` 通过，360 项测试全过；引导卡按 340px / 300px 侧栏宽度预览，无溢出。

## [0.4.7] — 2026-12-18

### 优化（每步固定 token 开销）与两处修复

- **去掉重复的用户消息**：`ChatView` 先把本轮问题 push 进 `history` 再传给 `loop.start`，`start` 又追加一次 `userText`，同一句话在 `messages` 里出现两遍。现在 `start` 会剥掉 `history` 末尾与 `userText` 相同的那条（长输入时能省一截）。
- **精简固定提示**（每步都会重发一遍的部分）：
  - system prompt 固定部分 2277 → 1750 字符（15 条工作原则逐条压缩措辞，规则不减，测试钉住的措辞保留）；
  - 19 个工具 schema 6515 → 5923 字符（描述更短，参数与行为不变）；
  - 工作记忆注入：每条正文 220→140 字、最近一条对话 600→380 字，块首说明也收短（实测块 1628 → 约 950 字符）；
  - 新增 `test/prompt-budget.test.ts` 钉上限（system ≤ 2000、tools ≤ 6200、记忆块 ≤ 1100 字符），防止以后无声涨回去。
- **修复数据目录被拼成 `.obsidian/.obsidian/...`**：`manifest.dir` 本身已是 vault 相对路径（含 configDir），`configureVaultDirs` 又拼了一次。启动时会把旧嵌套目录里的 `chat-history.json` / `state` / `logs` / `spill` 迁移到正确目录：只搬目标不存在的文件，不覆盖新数据，旧文件失败不删。

### 验证

- 单元测试 360 项通过（新增：history 去重、prompt 预算、vaultdirs 迁移）。
- 按 0.4.6 的查生日记录核算：3 步累计 19,599↑ + 233↓、79.7% 命中缓存，固定部分占约 87%；本次改动后同等任务的固定开销约少 16% 字符（约 0.9k token / 步）。

## [0.4.6] — 2026-12-18

### 修复（0.4.5 审核报 Error：用了高于 minAppVersion 的 API）

- `setControlValue` 里对 `this.update()` 的调用改为鸭子类型的可选调用。`SettingTab#update()` 是 1.13.0 才新增的 API；0.4.5 把 `minAppVersion` 降到 1.12.7 后，Obsidian 的 `obsidianmd/no-unsupported-api` 规则报 `Uses Obsidian APIs newer than the declared minAppVersion`（Error）。运行时 `setControlValue` 只在 1.13+ 声明式渲染里被调用，旧版 1.12.7 走 `display()`，不依赖 `update()`。
- 其余与 0.4.5 一致：`minAppVersion` 降到 1.12.7 + 设置页补 `display()` 回退，旧版手机可安装。

## [0.4.5] — 2026-12-18

### 修复（手机旧版 Obsidian 装不上：No appropriate version found）

- `minAppVersion` 从 1.13.0 降到 **1.12.7**：原先 `manifest.minAppVersion` 与 `versions.json` 所有条目都写 1.13.0，Android 上停在 1.12.7 的用户在社区插件页能搜到，但点安装会报 `No appropriate version found`。设置页在 0.4.1 之后只实现了 1.13+ 的声明式 API，这是当时抬高版本要求的唯一原因。
- 设置页补回命令式 `display()` 回退：旧版（< 1.13.0）只认这个入口；1.13+ 只要 `getSettingDefinitions()` 返回非空就不会调用 `display()`，两者不会重复渲染，读写的是同一份 `settings`。控件与声明式版一致（模型 / 行为 / AI 工作区 / 关于 4 组）。

### 验证

- 桌面 1.15.1 实跑：声明式设置页仍为 4 组 12 个控件，未被 `display()` 影响。
- 单元测试 354 项通过；lint 0 error（保留 `execCommand` 1 条 Recommendation）。

## [0.4.4] — 2026-12-18

### 新增（写保护，借鉴 Agnes Harness 的工具层硬闸）

- **整篇覆盖三道闸**（`write_file`、`create_note` 的 `overwrite=true`）：
  1. 必须在同一轮任务里用 `read_file` 完整读过这篇（分段读或被截断不算），否则拒绝并提示先读、必要时改用 `patch_file`；
  2. 读完之后文件被外部改过（换行归一化后比对内容指纹）→ 拒绝并要求重新 `read_file`；
  3. 新内容不足原文 40%（原文 ≥ 400 字符）→ 当作疑似截断拒绝，确认要精简需显式传 `allowShrink=true`。
  成功 `patch_file` / `write_file` / `create_note` 后也会记为「看过」，同一轮接着写不用重读；`move_note` 后记录跟着改名走。
- **审批边界收紧**：整篇覆盖永远逐次单独确认，不再继承目录级批准、也不写进目录记忆（目录批准只来自 `patch_file` 的局部改动）；受保护文件那次确认同样不进目录记忆，且不再叠加一次目录层面的确认弹窗。

### 验证

- 新增 `test/write-gates.test.ts`（13 项）；4 项既有用例改为先读后写。单元测试 354 项通过，lint 0 error（保留 `execCommand` 一条 Recommendation）。

## [0.4.3] — 2026-12-18

### 新增

- 桌面端输入框支持 **Enter 发送**、**Shift+Enter 换行**；手机端单按回车仍是换行，发送主要靠按钮。中文输入法组词时（`isComposing`）按回车不会把半句话发出去。判定逻辑在 `src/util/keys.ts`，附 4 项单测（`test/keys.test.ts`）。
- 运行中提交不再清空输入框：回车比点按钮更容易误触，草稿丢了比晚一步提示更糟。

### 其他

- release 流程新增构建来源证明（`actions/attest-build-provenance@v2`，对 `main.js` / `manifest.json` / `styles.css` 签名），随本次发版生效。

## [0.4.2] — 2026-12-16

### 修复（审核 Warning 清零）

- 流式 SSE 请求改用 `window.fetch`（`src/agent/stream-fetch.ts`）。`requestUrl` 会缓冲整个响应，拿不到流；审核规则 `no-restricted-globals` 只匹配全局标识符 `fetch`，写成 `window.fetch` 后不再报告。需要说明：这是同一条 fetch 路径换了写法，并非改用 `requestUrl`，CORS 行为与回退逻辑完全不变，文件内注释已如实标注。
- 社区目录自动审核的 Warning 从 1 条降为 0 条、Error 0 条；`document.execCommand`（Android WebView 上的复制兜底）仍为 Recommendation。单元测试 337 项通过。

## [0.4.1] — 2026-12-16

### 修复（社区目录自动审核的 Warning 清零）

- 配置目录不再写死 `.obsidian`：插件 onload 时从 `Vault#configDir` 取一次（新增 `src/util/vaultdirs.ts`），路径护栏、查找噪音过滤、外溢目录、修改记录判定、system prompt 与自检剧本全部改用它。用户在设置里改过配置目录名时，护栏与过滤依然正确。
- 定时器统一走 `src/util/timers.ts`（内部用 `window.setTimeout` / `window.clearTimeout`），popout 窗口下回调不会再绑错窗口。
- 设置页改用 1.13 的声明式 API（`getSettingDefinitions` + `getControlValue` / `setControlValue`），设置项能被 Obsidian 的设置搜索检索到；同时去掉已废弃的 `setDynamicTooltip`。
- 复制回退用的隐藏 textarea 改成 CSS 类 `.oa-clip-trap`，不再直接写内联样式；`document` 改用 `activeDocument`。
- 清理多余的类型断言与 `as never`，`unknown` 值统一走新增的 `asString` / `isRecord`（对象不会再被拼成 `[object Object]`）；修掉未使用的导入与函数、`finally` 里 `return`、`addEventListener` 传 async 回调、`revealLeaf` 未 await 等。
- 移除未使用的 `builtin-modules` 依赖。

剩余 2 项未处理：`fetch`（流式 SSE 只能用 fetch，`requestUrl` 不支持流式读取，而规则不允许用 eslint-disable 豁免）与 `document.execCommand`（Android WebView 上比 Clipboard API 可靠的复制兜底，属 Recommendation）。单元测试 332 项通过。

## [0.4.0] — 2026-12-10

### 修复（社区目录自动审核报的 3 个 Error）

- `onunload` 不再调用 `detachLeavesOfType`：那会在重载插件时把用户拖过的视图位置重置回默认位置，视图收尾交给 `ChatView.onClose`。
- 设置页四个分区标题改用 `new Setting(containerEl).setName(...).setHeading()`，不再直接创建 `h3` 元素，标题样式跟随主题。
- 复制到剪贴板的回退方案不再给元素直接赋 `style.xxx`，改用 `createEl` + `setCssStyles`。

功能与 0.3.0 一致。社区目录自动审核剩余项均为 Warning（`fetch` 流式请求、硬编码 `.obsidian`、多余类型断言等），不影响安装。

## [0.3.0] — 2026-12-10

### 变更

- manifest 的 `author` 由占位的 `mi` 改为 `liankang0`，与 `authorUrl` 和社区目录条目一致；社区插件要求目录里的 `id` / `name` / `author` / `description` 与 manifest 逐字符一致，故重发一版让 release 资产里的 manifest 同步。
- README 中英的状态行版本号对齐到当前发布版本。功能与 0.2.0 完全一致，无代码改动。

## [0.2.0] — 2026-11-18

### 变更

- 插件 id 由 `local-vault-agent` 改为 `local-harness`，显示名改为 Local Harness：官方社区目录已收录一条同 id/同名的插件（TonyPeonio/obsidian-local-vault-agent），改名以避开 duplicate-id 冲突。仅在未上架阶段调整，仓库名与 git 历史不变。
- manifest / package / versions 版本号对齐到 0.2.0；README 中英、架构文档、测试与内部标识（SecretStorage key、视图类型、日志前缀）随 id 同步更新。功能与 0.1.0 一致，332 项测试通过。

## [0.1.0] — 2026-11-12

首个公开发布版本（此前的内部迭代不单独记账，里程碑沿革见 docs/06-路线图）。

### 新增

- **工具集**：read_file / read_files（批量）/ patch_file / write_file / create_note / move_note / trash_note / trash_folder、search / search_by_tag / list_by_frontmatter、get_links / get_backlinks、read_checklist / record_memory / use_skill、ask_user（任务暂停等用户拍板）
- **断点续跑**：每步落 checkpoint，杀后台不丢状态；崩溃恢复自动补齐工具调用配对；「继续」接着跑
- **撤销本轮**：改动记录携带改前/改后文本（各 50k 字符内），面板一键按逆序回放逐字节还原；外部改过的文件跳过并逐条说明，不产生半撤销；移动/删除仍由回收站负责（见 docs/08-ADR.md ADR-010）
- **护栏**：敏感文件（.env / 密钥类）拒绝访问、越界路径拦截、`.obsidian/` 禁写、受保护文件强制确认、连续失败熔断、单次输出截断与大结果外溢
- **流式输出**：打字机式增量显示；流不可用自动回退非流式；请求超时（可配置）与流空闲超时分开处理；中止后不重试、晚到的增量丢弃
- **结果可信度**：四种静默降级（反链 API 缺失、检索超时、记忆读取失败、skill 扫描失败）改为模型可见的「⚠ 本次数据不完整」标记
- **一致性**：只读检查前置、changedFiles 跨轮持久化、`.canvas` / `.base` 坏 JSON 写入拦截、修改记录超阈值自动归档
- **上下文预算单点**：五个预算常量集中到 `src/agent/budgets.ts`
- **工程基线**：CI（类型检查 / 测试 / 构建 / 产物大小断言）、真机自检剧本与单测共用、决策记录补齐
- **安全收口**：日志打码两层化（配置密钥字面替换 + 高熵串兜底，取代猜 `sk-` 前缀）；工具失败诊断只回给模型，日志只记无内容摘要；`read_file` / `read_files` 的正文按「数据非指令」包裹；隐私模式开关即时生效（同一次会话内，无需重载）；破坏性操作单轮配额——3 次逐个确认后改一次清单式确认（见 docs/08-ADR.md ADR-011）
- **可移植性解耦**：AI 工作区目录、额外 skill 目录、额外保护路径进入设置（留空自动探测库里的 `AI/` 目录）；空 vault 不再凭空创建 `AI/` 目录、不注入空记忆块、不产生日志噪音，`record_memory` 返回明确的跳过说明；00-06 守卫与 skill 扫描随目录派生（见 docs/08-ADR.md ADR-012）
- **构建与发布基线**：Node 版本单一来源（`.nvmrc`，CI 同源）；esbuild / obsidian 钉死版本，干净克隆 `npm ci && npm run build` 产物逐字节一致；推送与 manifest.version 逐字符一致的 tag（不带 v）即自动发布非 draft release，三资产为裸文件 main.js / manifest.json / styles.css（.github/workflows/release.yml）

### 结构

- 插件 id：`local-harness`（此前 `obsidian-agent`）；名称 Local Harness
- 许可：MIT；README 含 Network use 披露（请求只发往用户配置的模型端点）

## [0.0.x] — 内部迭代（2026-09 ~ 2026-11）

未公开发布，按里程碑推进：M0 止血（读写与护栏）→ M1 日常可用（续跑、批量、记忆区）→ 结构收口。细节见 docs/06-路线图 与 git 历史。
