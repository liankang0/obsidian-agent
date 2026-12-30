import assert from "node:assert/strict";
import test from "node:test";

import { accumulateUsageForTest } from "../src/agent/loop";
import type { RunState } from "../src/agent/types";
import {
  breakdownUsage,
  formatClaudeUsage,
  formatClaudeUsageDetail,
} from "../src/util/usage";

function emptyState(): RunState {
  return {
    runId: "t",
    createdAt: 0,
    updatedAt: 0,
    status: "done",
    step: 0,
    maxSteps: 20,
    messages: [],
    appliedOps: [],
    usage: { promptTokens: 0, completionTokens: 0 },
  };
}

test("按 Claude 口径拆分缓存命中与新增输入，并折算有效 token", () => {
  // 真机实测形状的累计值：10 步共发 7000，其中 6000 命中缓存、输出 300
  const b = breakdownUsage({
    promptTokens: 7000,
    cachedTokens: 6000,
    completionTokens: 300,
    contextTokens: 710,
  });
  assert.equal(b.contextTokens, 710);
  assert.equal(b.cachedTokens, 6000);
  assert.equal(b.freshInputTokens, 1000);
  assert.equal(b.completionTokens, 300);
  assert.equal(b.cacheHitRate, 6000 / 7000);
  // 6000*0.1 + 1000*1 + 300*5 = 3100
  assert.equal(b.effectiveTokens, 3100);
});

test("缓存写入只补溢价，不与已计入 prompt_tokens 的部分重复计费", () => {
  const b = breakdownUsage({
    promptTokens: 1000,
    cachedTokens: 400,
    cacheCreationTokens: 200,
    completionTokens: 100,
  });
  // 400*0.1 + 600*1 + 200*0.25 + 100*5 = 1190
  assert.equal(b.effectiveTokens, 1190);
});

test("上游没报缓存字段时按未命中处理，命中率 0", () => {
  const b = breakdownUsage({ promptTokens: 1200, completionTokens: 80 });
  assert.equal(b.cachedTokens, 0);
  assert.equal(b.freshInputTokens, 1200);
  assert.equal(b.cacheHitRate, 0);
  assert.equal(b.contextTokens, 1200);
  assert.equal(b.effectiveTokens, 1600);
});

test("cachedTokens 超过 promptTokens 时夹紧，不产生负的新增输入", () => {
  const b = breakdownUsage({ promptTokens: 500, cachedTokens: 900, completionTokens: 0 });
  assert.equal(b.cachedTokens, 500);
  assert.equal(b.freshInputTokens, 0);
  assert.equal(b.cacheHitRate, 1);
});

test("面板显示有效用量、当前上下文与缓存命中率", () => {
  const s = formatClaudeUsage({
    promptTokens: 7000,
    cachedTokens: 6000,
    completionTokens: 300,
    contextTokens: 710,
  });
  assert.equal(s, "有效 3.1K · 上下文 710 · 缓存 86%");
  assert.equal(formatClaudeUsage({ promptTokens: 0, completionTokens: 0 }), "0 · 0↑ 0↓");
});

test("悬停明细包含拆分与估算口径说明", () => {
  const d = formatClaudeUsageDetail({
    promptTokens: 7000,
    cachedTokens: 6000,
    completionTokens: 300,
    contextTokens: 710,
  });
  assert.ok(d.includes("当前上下文 710 tokens"));
  assert.ok(d.includes("缓存命中 6,000（86%）+ 新增输入 1,000"));
  assert.ok(d.includes("按 Claude 相对系数估算 ≈ 3,100 有效 token"));
  assert.ok(d.includes("非实际账单"));
});

test("累积用量时上下文取最近一次请求，不随步数累加", () => {
  const state = emptyState();
  accumulateUsageForTest(state, { promptTokens: 7508, completionTokens: 100, cachedTokens: 4800 });
  accumulateUsageForTest(state, { promptTokens: 7109, completionTokens: 50, cachedTokens: 6848 });
  assert.equal(state.usage.promptTokens, 14617);
  assert.equal(state.usage.cachedTokens, 11648);
  assert.equal(state.usage.contextTokens, 7109);
  assert.equal(formatClaudeUsage(state.usage), "有效 4.9K · 上下文 7.1K · 缓存 80%");
});
