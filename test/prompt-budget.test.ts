/**
 * 固定提示成本护栏。
 *
 * system prompt 和 19 个工具 schema 每一步都会重新发一遍：0.4.6 实测一次查生日
 * 19.8K token 里有 87% 花在这两块上。这里钉上限，防止后续加说明时无声涨回去。
 * 数值按 0.4.7 实测（1750 / 5923）留了一点余量，继续瘦身后可以再调低。
 */

import assert from "node:assert/strict";
import test from "node:test";

import { buildSystemPrompt } from "../src/agent/loop";
import { getToolSpecs } from "../src/agent/tools";
import { buildMemoryBlock } from "../src/agent/memory";
import { MockApp } from "./mocks/obsidian";

const LOG = { info() {}, warn() {}, error() {} };

test("system prompt 固定部分不超过 2000 字符（不含记忆/清单/skill）", () => {
  const sys = buildSystemPrompt(new MockApp({}) as never);
  assert.ok(sys.length <= 2000, `system prompt 变成 ${sys.length} 字符，超过 2000 预算`);
});

test("工具 schema 总体不超过 6200 字符（每步都要发一遍）", () => {
  const app = new MockApp({});
  const specs = getToolSpecs({
    app: app as never,
    log: LOG,
    confirm: async () => true,
    changedFiles: new Set(),
    confirmAfterFiles: 5,
    readOnly: false,
    runId: "t",
    approvals: {} as never,
  });
  assert.equal(specs.length, 19, "工具数量变了，重新核对一下预算");
  const json = JSON.stringify(specs);
  assert.ok(json.length <= 6200, `工具 schema ${json.length} 字符，超过 6200 预算`);
});

test("工作记忆块不超过 1100 字符（每条正文 140、最近对话 380 封顶）", () => {
  const working =
    "### 任务A ✅\n**完成时间**: 2026-12-18 10:00:00\n**操作内容**: " +
    "很长的正文".repeat(60) +
    "\n### 任务B ✅\n**完成时间**: 2026-12-17 10:00:00\n**操作内容**: " +
    "很长".repeat(60) +
    "\n";
  // readMemory 会把最近一条对话 cut 到 HISTORY_CAP(380)；这里传已经 cut 过的内容
  const block = buildMemoryBlock({ working, history: "对话".repeat(190) });
  assert.ok(block.length <= 1100, `记忆块 ${block.length} 字符，超过 1100 预算`);
});
