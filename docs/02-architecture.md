# 02 Architecture

English | [简体中文](02-架构设计.md)

> Applies to v0.4.9. For per-file responsibilities and change points see [10-代码地图](10-代码地图.md) (Chinese).

## 1. Layers

```
┌──────────────────────────────────────────────────────────────┐
│ UI layer     ChatView (panel) / DiffModal / SessionModal / settings tab │
├──────────────────────────────────────────────────────────────┤
│ Session      AgentLoop (multi-turn + tool dispatch + retry + stream fallback) │
│              └─ Checkpoint (state/<runId>.json)                │
│              └─ ChatHistory (chat-history.json, multiple sessions) │
├──────────────────────────────────────────────────────────────┤
│ Tools        tools.ts: 19 tools (read / write / semantic / interactive / memory) │
│              └─ Guardrails: paths, sensitive files, rules, confirmations, quotas │
│              └─ Support: guard / undo / memory / skills / workspace  │
│                        approvals / changes / serialize / spill        │
├──────────────────────────────────────────────────────────────┤
│ Storage      app.vault.adapter / vault.process / metadataCache       │
│              app.fileManager / app.workspace / app.commands          │
├──────────────────────────────────────────────────────────────┤
│ Model        Provider (OpenAI-compatible: SSE stream + requestUrl fallback) │
└──────────────────────────────────────────────────────────────┘
```

Key point: **the session layer never touches the vault directly** — every file side effect goes through the tool layer, so guardrails only need to be implemented in one place.

## 2. Module responsibilities

| Module | Responsibility | Does NOT do |
|---|---|---|
| `main.ts` | Register views, commands, ribbon, settings tab (1.13+ declarative + legacy `display()` fallback); owns Loop / Provider / Logger; panel probe `checkConnection()` and `openSettings()` | Business logic |
| `agent/loop.ts` | Assemble system + history + user input; call the model (stream first, fallback, retry); execute tools; write checkpoints every step; write change log | Concrete file operations |
| `agent/provider.ts` | HTTP / SSE, auth, response parsing, error normalization (`ApiError.retryable`), `testConnection()` | Retry policy (lives in loop) |
| `agent/stream-fetch.ts` | Opens SSE via `window.fetch` and forwards `AbortSignal` | Parsing (in provider) |
| `agent/tools.ts` | Tool schemas + execution + read/write guardrails + undo capture + destructive quota | Network requests |
| `agent/guard.ts` | Hard boundary of rules: `deny` (00-06 files, skill dirs) / `confirm` (home notes, templates, extra protected paths) | File I/O |
| `agent/workspace.ts` | `WorkspaceLayout` single source of truth: explicit existing dir > auto-detected `AI/` > disabled; skill dirs; memory / checklist / changelog paths | Creating directories |
| `agent/undo.ts` | "Undo this round": reverse replay grouped by path, validated per file, written once; skip whole file on any mismatch | Metadata restoration (move/delete) |
| `agent/memory.ts` | 04/05 memory read/compact, 01/02 checklists, bounded memory block (140 chars per entry, 380 for latest) | Editing 00-06 |
| `agent/skills.ts` | Scan `SKILL.md` under `skills/` and workspace skill dirs; frontmatter parsing, slug checks, progressive disclosure | Injecting full bodies |
| `agent/approvals.ts` | In-session directory-level approval memory (only after a `patch_file` confirmation) | Cross-session persistence |
| `agent/history.ts` | `chat-history.json` multi-session store (≤2000 chars/entry, ≤100 entries/session, migrates old format) | Tool details (user/assistant text only) |
| `agent/changelog.ts` | Appends `03-修改记录.md` (one record per run, archived beyond 40k chars) | Model-writable files |
| `agent/changes.ts` | Groups `appliedOps` for the "this round's changes" card | Undo execution |
| `agent/budgets.ts` | All context budget constants (single place) | Enforcing budgets |
| `agent/serialize.ts` / `spill.ts` | Tool result serialization; oversized results spilled to `spill/` with head + path returned | User note I/O |
| `agent/prune.ts` | Replaces old tool results with placeholders (triggered at ≥16000 chars or ≥48 messages) | Touching user messages |
| `agent/pairing.ts` | Repairs `tool_calls` ↔ `tool` message pairing (synthesize missing results, drop orphans) before every request | — |
| `agent/trim.ts` | Trims cross-turn history to a char budget (4000 total, 1200 per turn) | — |
| `agent/states.ts` | Prunes old checkpoints (keep 7 days / 50 files; unfinished 10 files / 30 days) | Deleting unfinished tasks |
| `agent/selftest*.ts` | On-device self-test: 47 scripted steps + report written to `selftest-report.json` | Calling the model |
| `ui/ChatView.ts` | Panel: setup card, streaming bubble, changes card, two-step undo, ask cards, sessions, token usage | — |
| `ui/DiffModal.ts` | Line-level diff with accept/reject | — |
| `ui/SessionModal.ts` | Session list (open / new / delete) | — |
| `util/path.ts` / `sensitive.ts` | Path normalization, traversal blocking, blocked dirs, sensitive-file detection, size caps | File I/O |
| `util/fuzzy.ts` / `keys.ts` / `format.ts` / `value.ts` / `timers.ts` | Three-tier match + explanations, Enter-to-send, token formatting, type guards, `window` timers | — |
| `util/log.ts` | Ring buffer (300 lines) + daily files (7 days) + three-layer masking | Telemetry |
| `util/vaultdirs.ts` | Runtime config dir name (never hardcodes `.obsidian`); migrates legacy nested data dir | — |

## 3. Timeline of one run

```
User input
  → ChatView persists the user turn first (write-ahead)
  → loop.start(userText, history)
       ├─ history slimming (slimHistory, 4000-char budget)
       ├─ refreshLayout / refreshContext (workspace, skill index, memory, checklists)
       ├─ build system + history + user messages, write checkpoint
       └─ drive(state)
            ├─ repair tool pairing → prune old tool results if needed
            ├─ callModel()
            │    ├─ chatStream (SSE, onDelta → panel)
            │    ├─ stream failed before any delta → fall back to chat() (requestUrl)
            │    └─ ApiError.retryable: two retries (1s / 3s); never after abort
            ├─ no tool_calls → one empty-reply retry → failed if still empty; else done
            └─ tool_calls present:
                 ├─ finish_reason=length/max_tokens → execute none, feed back error
                 └─ for each call: executeTool()
                      ├─ argument checks → guardrails (read-only / path / sensitive / rules)
                      ├─ confirmations (protected / whole-file / delete / over threshold)
                      ├─ execute → truncate or spill → feed back as tool message
                      ├─ successful write → record appliedOps (with undo data)
                      └─ 3 consecutive tool failures → failed
                 ├─ repair pairing → write checkpoint
                 └─ loop back to callModel()
       └─ wrap-up: on done/awaiting_confirm, append change log (workspace enabled & something changed)
```

Stop conditions (any one triggers): no tool calls, `maxSteps` reached (default 20), user abort, 3 consecutive tool failures, model call failure after retries.

## 4. Checkpoints and resume

**Why it is a must**: Android kills background processes. If an 8-step run gets killed at step 5 and state lives only in memory, what the user sees is "notes half-edited, conversation gone".

Location: `<configDir>/plugins/local-harness/state/<runId>.json` (`configDir` comes from `Vault#configDir`).

```jsonc
{
  "runId": "20261225-1132-a1b2",
  "createdAt": 1766633121000,
  "updatedAt": 1766633212000,
  "status": "running",          // running | awaiting_confirm | done | failed | aborted
  "step": 4,
  "maxSteps": 20,
  "messages": [ /* full message array with repaired tool pairing */ ],
  "pendingToolCall": { "id": "...", "name": "patch_file", "args": {} },
  "appliedOps": [               // applied side effects + undo data
    { "tool": "patch_file", "path": "读书/xx.md", "at": 1766633200000,
      "op": "改", "detail": "+3 −1 行",
      "undo": { "kind": "patch", "old": "...", "new": "..." } }
  ],
  "usage": { "promptTokens": 12000, "completionTokens": 800, "cachedTokens": 9000 },
  "changedFiles": ["读书/xx.md"],
  "turnStart": 5,
  "memoryWritten": false,
  "pendingQuestion": { "text": "按哪个做？", "options": ["全做", "只改名"] }
}
```

State machine:

```
running ──ask_user──▶ awaiting_confirm ──user reply/resume──▶ running
   │
   ├──done──▶ done
   ├──error / circuit breaker / maxSteps──▶ failed
   └──user abort──▶ aborted
```

- Write-ahead: `start()` saves the checkpoint immediately, so a kill during the first model call still leaves "what the user asked".
- Before each tool call the pending call is persisted; after execution the message pairing is repaired and saved again.
- On startup `state/` is scanned; `running` / `awaiting_confirm` records produce a "resume unfinished task" prompt. **Never auto-resumes.**
- `changedFiles` is persisted so the `confirmAfterFiles` safety valve does not reset after resume.
- Pruning: finished runs kept 7 days / 50 files; unfinished 30 days / 10 files.

### 4.1 Undo this round (reverse replay over recorded changes, ADR-010)

- **Capture**: on successful `patch_file` / `write_file` / `create_note`, the before/after text is attached to `appliedOps.undo` and persisted with the checkpoint. If either side exceeds `UNDO_TEXT_CAP` (50k chars) it is dropped — better un-undoable than restoring from truncated text.
- **Replay**: `undo.ts` groups by path and simulates reverse-order replay; every file is validated first (for patch, `new` must occur exactly once in the current content; for write/create, current content must equal the after-version). Any mismatch → **skip the whole file and explain** — never a half-undone state.
- **Persistence**: after validation each file is written once via `vault.process`; undoing a "create" = move to trash when content matches.
- **Trade-off**: content-level only. Moves and deletes are skipped and explained (the trash is responsible for them). The entry lives in the changes card with a two-step confirmation.

## 5. Write path and guardrails

Every write goes through the same gates in order (cheap read-only checks first, dialogs last):

1. **Read-only mode** (`getReadOnly`, hot-read): write tools are removed from the tool schema and rejected again at execution.
2. **Path guardrail** (`util/path.ts`): rejects absolute paths / drive letters / `file://` / any `..` segment; blocks the config dir, `.git/`, `.trash/`; rejects sensitive files (`.env*`, `*credentials*`, `id_rsa*`, `*.pem`/`*.key`, camouflage suffixes) even for reading; writes only allow `.md` / `.canvas` / `.base`; reads capped at 1 MB.
3. **Rules guard** (`agent/guard.ts`): `deny` (`<aiDir>/0[0-6]-*`, `skills/`, `<aiDir>/skills/`, extra skill dirs) is final; `confirm` (home notes, templates, extra protected paths) always confirms individually and is never remembered at directory level.
4. **Whole-file write gates** (0.4.4):
   - a full `read_file` in the same run is required (partial reads / truncation do not count);
   - a changed content fingerprint since that read → reject and ask to re-read;
   - new content under 40% of the original (when the original is ≥400 chars) → suspected truncation, needs `allowShrink=true`;
   - successful writes are marked as observed, so continued edits in the same run need no re-read.
5. **Structured files**: `.canvas` / `.base` writes (including the full patched text) must be valid JSON.
6. **Confirmations**:

| Operation | Confirmation |
|---|---|
| `patch_file` | Not by default; once changed files in this run ≥ `confirmAfterFiles` (default 5), every edit confirms until approved; approval remembers the directory (only from `patch_file`); protected-file hits confirm separately and are not remembered |
| `create_note` (new) | No dialog (exists → refused unless `overwrite=true`) |
| `create_note` (overwrite) / `write_file` | **Always confirms**, never inherits directory approval |
| `move_note` | **Confirms** |
| `trash_note` / `trash_folder` | **Confirms**; first 3 deletions one by one, from the 4th a single checklist-style confirmation covering all deleted and pending paths, then the rest of the run is allowed |
| `record_memory` | No dialog (plugin bookkeeping, only 04/05) |

7. **Deletions** only use `fileManager.trashFile` (Obsidian trash / system trash), never physical deletion; `trash_folder` requires `recursive: true` for non-empty folders.

## 6. Context budget (`agent/budgets.ts`)

| Constant | Value | Purpose |
|---|---|---|
| `MAX_OUTPUT_CHARS` | 20000 | Single tool result cap (beyond → spilled to `spill/`, head 1200 chars + path fed back) |
| `MAX_INLINE_CHARS` | 4000 | Inline result cap |
| `BATCH_MAX_FILES` / `BATCH_PER_FILE_CHARS` / `BATCH_TOTAL_CHARS` | 20 / 3000 / 12000 | `read_files` batch budget |
| `HISTORY_BUDGET` / `HISTORY_TURN_CAP` | 4000 / 1200 | Cross-turn history budget and per-turn cap (panel sends last 12 turns) |
| `CONTEXT_CHARS_GATE` / `PRUNE_MAX_MESSAGES` | 16000 / 48 | Thresholds for pruning old tool results |
| `CHANGELOG` archive threshold | 40000 | `03-修改记录.md` auto-archives beyond this |

Fixed overhead is bounded by `test/prompt-budget.test.ts`: system prompt fixed part ≤2000 chars, 19 tool schemas ≤6200 chars, memory block ≤1100 chars.

## 7. Model calls and network semantics

- **Stream first** (ADR-009): `provider.chatStream()` uses `window.fetch` + SSE and emits `assistant_delta`; body includes `stream_options.include_usage`.
- **Automatic fallback**: if streaming fails **before any delta** (typically WebView CORS), the loop falls back to `requestUrl`-based `chat()`; once deltas were shown, it fails instead of re-sending.
- **Separate timeouts**: non-stream = whole-response cap; stream = idle cap (no new data). Default 90 s, configurable 10–600 s. The panel probe uses a 15 s timeout.
- **Thinking models**: on `finish_reason=length` with empty content and no delta shown, `max_tokens` is doubled up to 4× and retried.
- **Abort**: sets the flag and aborts the `AbortController`; never retries after abort; late deltas are dropped.
- **Retry**: only `ApiError.retryable` (429 / 5xx / network / timeout), twice (1 s, 3 s); 401/403/400 fail immediately.
- **Empty reply**: one system-reminder retry; a second empty reply fails with a hint to raise `maxTokens`.
- **Pairing repair**: before each request and after each batch of tool calls, missing tool results are synthesized and orphans dropped, with a system-reminder telling the model those calls did not take effect.

## 8. Error taxonomy

| Type | Example | Strategy |
|---|---|---|
| Transient / rate limit | Timeout, reset, 429, 5xx | Retry twice, 1 s / 3 s backoff |
| Auth / invalid request | 401 / 403 / 400 | Fail immediately, prompt to check key or model |
| Tool error | Missing file, no match, guardrail denial | **Feed back as a tool message** so the model can correct itself |
| Incomplete data | Backlink API missing, search timeout, memory/skill read failure | `ToolResult.degraded` → model sees "⚠ 本次数据不完整" and must not claim "none" |
| Internal bug | Uncaught exception | Log + abort run + keep checkpoint |

## 9. Memory, workspace and skills (ADR-012)

- **Workspace disabled by default**: when the setting is empty, an existing `AI/` folder is auto-detected; an explicit directory must exist. When disabled nothing is injected, no 03 is written, no Step 4 reminder appears, `record_memory` returns a `written:false` skip note — directories are never created implicitly.
- **Layout**: `<aiDir>/01-任务前检查清单.md`, `02-任务后质量检查清单.md`, `03-修改记录.md`, `04-临时工作记忆区.md`, `05-对话历史记录区.md`.
- **Bounded injection**: 04 contributes the latest 3 active entries (140 chars each); 05 contributes only its last entry (380 chars). Old 04 entries (>30 days or >8 entries) are moved to 05 before a run.
- **Change log**: one record per run, written by the plugin (models are told not to edit 03).
- **Skills**: scanned from `skills/` (root, always read-only for the model), `<aiDir>/skills/` and extra skill dirs; only name + description go into the system prompt; bodies are read on demand via `use_skill` (≤12000 chars, up to 40 skills).

## 10. Panel setup guide and connection probe (0.4.8)

- Opening the panel calls `recheckConnection(true)`: no key → "还差一步：填写 API Key"; with a key, a minimal request with a 15 s timeout; success hides the card and shows "就绪", failure shows the reason in red.
- Closing settings triggers `AgentSettingTab.hide()` → `notifySettingsClosed()` → re-probe; no need to reopen the panel.
- A message is never lost: with no key, Send keeps the draft and does not append to history.
- The header **Settings** button calls `openSettings()` (`app.setting.openTabById` on 1.13+, falling back to the `app:open-settings` command).

## 11. Why not MCP

MCP solves "let external clients access Obsidian"; this project is "run the agent inside Obsidian". Adding MCP would only add a layer of IPC, and on mobile there is no mature MCP client ecosystem anyway. **Calling the host APIs directly inside the plugin is the shortest path.**
