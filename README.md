# Local Harness

English | [简体中文](README.zh-CN.md)

A local AI agent (harness) that runs inside Obsidian. Designed for one scenario: **using Obsidian on your phone and letting the model read and write the whole vault to get work done** — instead of copy-pasting text into a chat box.

> Status: **v0.4.9** (community plugin, `minAppVersion` 1.12.7). Verified on Android (real device self-test) and desktop. Every write is shown as a diff and waits for your confirmation, and each run can be undone.

## Why a plugin, not a standalone app

A standalone Android app would have to fight for vault access (scoped storage, SAF, no real paths). As an Obsidian plugin, that entire layer disappears:

- The host app already has vault access; the plugin reads and writes through `app.vault.adapter`
- `metadataCache` provides frontmatter / tags / links / backlinks for free
- `workspace` / `editor` APIs enable in-place edits and diff previews
- One codebase covers Android, iOS and desktop

The trade-off: no Node.js inside the plugin — no shell, no `git`, no `ripgrep`. See the [architecture doc](docs/02-architecture.md); the remaining design docs are in Chinese.

## What it can do

| Concern | Approach |
|---|---|
| Where it runs | Everything in the plugin (agent loop, retrieval, tool execution, checkpointing); only inference calls go to the model API |
| Model access | OpenAI-compatible protocol; streaming via SSE (`fetch`) with automatic fallback to `requestUrl` when streaming is blocked |
| Connection guide | Opening the panel probes the endpoint once (15 s timeout); a setup card appears only when the key is missing, the endpoint is unreachable, or the model name is wrong, and hides itself once the connection works |
| Writes | **Candidate + diff preview + manual confirm** — never silently overwrite. Whole-file overwrite requires a prior full `read_file` in the same run, is refused if the file changed since it was read, and flags rewrites under 40% of the original as suspected truncation (needs `allowShrink`) |
| Editing | Prefers `patch_file` (unique exact/whitespace-tolerant replacement) over whole-file rewrites |
| Undo | "Undo this round" replays the recorded before/after text in reverse; files changed externally are skipped and explained — never a half-undone state |
| Long tasks | Checkpoint after every step; resume after being killed (never auto-resumes without your click) |
| Context | Per-tool output caps, batch reads, old tool results pruned to placeholders, large results spilled to disk |
| Memory & skills | Optional AI workspace (detected `AI/` folder or a configured directory): bounded working memory, change log, checklists; vault skills loaded progressively via `use_skill` |
| Chat history | Multiple sessions persisted on disk; switch from the panel header |
| Privacy | A read-only mode disables every write tool at once (hot-effective, no reload) |

The Agent panel running on a phone (Android, real device):

![Local Harness Agent panel on Android](docs/images/agent-panel-mobile.png)

Tools (19): `read_file` / `read_files` (batch, up to 20) / `list_files` / `search` / `search_by_tag` / `list_by_frontmatter` / `get_links` / `get_backlinks` / `patch_file` / `create_note` / `write_file` / `move_note` / `trash_note` / `trash_folder` / `open_note` / `ask_user` (pauses with tappable options) / `record_memory` / `use_skill` / `read_checklist`.

Safety rails: sensitive files (`.env`, keys, credentials) are refused for both read and write; the config directory is off-limits; deletions go to the trash, never hard-deleted; after a configurable number of changed files every write requires individual confirmation; whole-file overwrites, protected files and deletions are always confirmed individually (directory-level approval covers only local `patch_file` edits); consecutive tool failures trip a circuit breaker; `.canvas` / `.base` writes are rejected if they would produce invalid JSON.

## Settings

Settings → Local Harness has four groups:

- **Model**: API Base URL (default `https://api.deepseek.com`), model name (must support tool calling), API Key (stored in Obsidian SecretStorage, falling back to `data.json`), Test connection
- **Behaviour**: temperature, `max_tokens`, max steps, confirm-after-N-files, request timeout, privacy (read-only) mode
- **AI workspace**: workspace directory (empty = auto-detect `AI/`; never created for you), extra skill directories, extra protected paths
- **About**: resume and diff notes

The panel header has a **Settings** button that jumps straight to this tab.

## Network use

This plugin makes network requests, and you should know exactly what crosses the wire:

- **Where**: only to the OpenAI-compatible endpoint **you** configure in the plugin settings. The default is `https://api.deepseek.com`. The plugin ships with no built-in provider and sends nothing anywhere until you enter an API key.
- **What**: during a task, the notes it reads (or excerpts of them), file names, and tool results are sent to that endpoint as part of the model prompt — this is how the model does its work. Conversation history is also sent so the agent can refer back to earlier turns.
- **What is *not* sent**: there is no telemetry, no crash reporting, no analytics, and no request to any host other than the endpoint you configured. Your API key is stored in Obsidian's SecretStorage (with a documented fallback to local settings), never uploaded anywhere.
- **Local artifacts**: run checkpoints, chat history, logs, and oversized tool results are written under `<configDir>/plugins/local-harness/` inside your vault and never leave it unless your own sync service copies them.

Turning on **read-only (privacy) mode** in settings disables all write tools but does not change the network behavior described above — inference always requires the endpoint.

## Quick start

1. Install from the Obsidian community plugins list (search "Local Harness"), or copy the release assets (`main.js`, `manifest.json`, `styles.css`) into `<vault>/<configDir>/plugins/local-harness/`
2. Enable the plugin in Obsidian (on mobile, `isDesktopOnly` is `false`)
3. Open the Agent panel from the ribbon (or the command "打开 Agent 面板"): the setup card appears if the model is not reachable — press **设置** / **打开设置填写**, fill in Base URL + API Key + model name, then close settings; the card disappears once the probe succeeds
4. Give it a task, e.g. "list all notes tagged #book"

## Development

Requires Node.js 22 (see `.nvmrc`; `nvm use` picks it up). Dependencies are locked — use `npm ci` so every clone builds from the same versions:

```bash
npm ci
npm run build      # typecheck + bundle to main.js
npm test           # unit & integration tests (cross-platform runner: scripts/test.mjs)
npm run lint       # eslint-plugin-obsidianmd (same rule set as the community review)
```

A 48-item on-device self-test (47 scripted tool/loop steps + 1 panel render step — no model calls, no token cost) can be triggered by placing a `selftest.flag` file in the plugin directory and reloading the plugin; the report lands in `selftest-report.json`.

Release: bump `manifest.json` version with `npm run release -- <x.y.z>`, add a `CHANGELOG.md` entry, then push `master` and a tag equal to the version (no `v` prefix). The release workflow builds and publishes `main.js`, `manifest.json`, `styles.css` with build provenance attestations.

## Documentation

- [docs/README.md](docs/README.md) — documentation index (what to read first)
- [docs/01-需求与场景.md](docs/01-需求与场景.md) — requirements and scenarios
- [docs/02-architecture.md](docs/02-architecture.md) — architecture (English); [中文版](docs/02-架构设计.md)
- [docs/03-工具集设计.md](docs/03-工具集设计.md) — tool set and guardrails
- [docs/04-移动端约束与对策.md](docs/04-移动端约束与对策.md) — mobile constraints
- [docs/05-竞品分析与取舍.md](docs/05-竞品分析与取舍.md) — competitive analysis
- [docs/06-路线图.md](docs/06-路线图.md) — version history and roadmap
- [docs/07-风险与开放问题.md](docs/07-风险与开放问题.md) — risks and open questions
- [docs/08-ADR.md](docs/08-ADR.md) — architecture decision records
- [docs/09-空vault冒烟清单.md](docs/09-空vault冒烟清单.md) — empty-vault smoke checklist
- [docs/10-代码地图.md](docs/10-代码地图.md) — module map and where to change what
- [docs/11-工程实践与工具链.md](docs/11-工程实践与工具链.md) — tooling and external references

## License

[MIT](LICENSE)
