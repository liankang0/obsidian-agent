/**
 * 整篇写入的三道硬闸 + 审批边界。
 *
 * 借 AGH 的 FS_NOT_OBSERVED / FS_STALE_VERSION / FS_TRUNCATION_GUARD：
 *  1. 未读过的文件不许整篇覆盖（凭印象写最危险）
 *  2. 读过之后被外部改过 → 拒绝，要求重读
 *  3. 新内容不足原文 40% → 当成疑似截断，需 allowShrink=true
 * 以及：整篇覆盖与受保护文件的确认不吃目录级批准、不写进目录记忆。
 */

import assert from "node:assert/strict";
import test from "node:test";

import { executeTool, type ConfirmRequest, type ToolContext } from "../src/agent/tools";
import { ApprovalStore } from "../src/agent/approvals";
import { MockApp } from "./mocks/obsidian";

const LOG = { info() {}, warn() {}, error() {} };

function makeCtx(
  app: MockApp,
  opts: { approvals?: ApprovalStore; confirmAfterFiles?: number } = {},
): { ctx: ToolContext; calls: ConfirmRequest[] } {
  const calls: ConfirmRequest[] = [];
  const ctx: ToolContext = {
    app: app as never,
    log: LOG,
    confirm: async (r) => {
      calls.push(r);
      return true;
    },
    changedFiles: new Set<string>(),
    confirmAfterFiles: opts.confirmAfterFiles ?? 0,
    readOnly: false,
    runId: "t",
    approvals: opts.approvals ?? new ApprovalStore(),
  };
  return { ctx, calls };
}

const run = (ctx: ToolContext, name: string, args: Record<string, unknown>) =>
  executeTool({ id: "t1", name, args }, ctx);

// ── 闸 1：没读过，不许整篇覆盖 ──────────────────────────────────────────────

test("write_file：没读过就不许覆盖，连确认弹窗都不该出现", async () => {
  const app = new MockApp({ "笔记/a.md": "原文内容。\n" });
  const { ctx, calls } = makeCtx(app);
  const r = await run(ctx, "write_file", { path: "笔记/a.md", content: "新内容。\n" });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /还没有读过/);
  assert.equal(app.vault.rawContent("笔记/a.md"), "原文内容。\n", "拒绝后原文件必须原样");
  assert.equal(calls.length, 0);
});

test("read_file 之后整篇覆盖放行", async () => {
  const app = new MockApp({ "笔记/a.md": "原文内容。\n" });
  const { ctx } = makeCtx(app);
  const rd = await run(ctx, "read_file", { path: "笔记/a.md" });
  assert.equal(rd.ok, true, rd.error);
  const r = await run(ctx, "write_file", { path: "笔记/a.md", content: "新内容。\n" });
  assert.equal(r.ok, true, r.error);
  assert.equal(app.vault.rawContent("笔记/a.md"), "新内容。\n");
});

test("分段读（from/to）不算读过，整篇覆盖仍被拒", async () => {
  const app = new MockApp({ "笔记/分段.md": "一\n二\n三\n四\n" });
  const { ctx } = makeCtx(app);
  const rd = await run(ctx, "read_file", { path: "笔记/分段.md", from: 1, to: 2 });
  assert.equal(rd.ok, true, rd.error);
  const r = await run(ctx, "write_file", { path: "笔记/分段.md", content: "全改。\n" });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /还没有读过/);
});

test("读到的内容被截断时不算读过", async () => {
  const big = "长内容。".repeat(6000); // 24000 字符，超过单次输出上限
  const app = new MockApp({ "笔记/超大.md": big });
  const { ctx } = makeCtx(app);
  const rd = await run(ctx, "read_file", { path: "笔记/超大.md" });
  assert.equal(rd.ok, true, rd.error);
  const r = await run(ctx, "write_file", { path: "笔记/超大.md", content: "浓缩一下。\n" });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /还没有读过/);
});

test("create_note overwrite=true 同样要读过", async () => {
  const app = new MockApp({ "笔记/旧.md": "旧内容。\n" });
  const { ctx } = makeCtx(app);
  const r = await run(ctx, "create_note", { path: "笔记/旧.md", content: "新内容。\n", overwrite: true });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /还没有读过/);
  await run(ctx, "read_file", { path: "笔记/旧.md" });
  const ok = await run(ctx, "create_note", { path: "笔记/旧.md", content: "新内容。\n", overwrite: true });
  assert.equal(ok.ok, true, ok.error);
});

// ── 闸 2：读完之后被改过 ────────────────────────────────────────────────────

test("读过之后文件被外部改过 → 拒绝整篇覆盖并说明原因", async () => {
  const app = new MockApp({ "笔记/a.md": "原文内容。\n" });
  const { ctx } = makeCtx(app);
  await run(ctx, "read_file", { path: "笔记/a.md" });
  await (app.vault.adapter as unknown as { write(p: string, c: string): Promise<void> }).write(
    "笔记/a.md",
    "别人改过了。\n",
  );
  const r = await run(ctx, "write_file", { path: "笔记/a.md", content: "新内容。\n" });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /被改过/);
  assert.equal(app.vault.rawContent("笔记/a.md"), "别人改过了。\n", "外部改动不许被无声覆盖");
});

test("被拒后重新 read_file 即可写入（确认拿到的是新内容）", async () => {
  const app = new MockApp({ "笔记/a.md": "原文内容。\n" });
  const { ctx } = makeCtx(app);
  await run(ctx, "read_file", { path: "笔记/a.md" });
  await (app.vault.adapter as unknown as { write(p: string, c: string): Promise<void> }).write("笔记/a.md", "改过版。\n");
  assert.equal((await run(ctx, "write_file", { path: "笔记/a.md", content: "新。\n" })).ok, false);
  await run(ctx, "read_file", { path: "笔记/a.md" });
  const r = await run(ctx, "write_file", { path: "笔记/a.md", content: "新。\n" });
  assert.equal(r.ok, true, r.error);
  assert.equal(app.vault.rawContent("笔记/a.md"), "新。\n");
});

// ── 闸 3：缩水护栏 ──────────────────────────────────────────────────────────

test("新内容不足原文 40% 当成截断拒绝；allowShrink=true 才放行", async () => {
  const big = "这是一段很长的原文。".repeat(80) + "\n"; // 801 字符，超过 400 的门槛
  const app = new MockApp({ "笔记/长文.md": big });
  const { ctx } = makeCtx(app);
  await run(ctx, "read_file", { path: "笔记/长文.md" });

  const r1 = await run(ctx, "write_file", { path: "笔记/长文.md", content: "短。\n" });
  assert.equal(r1.ok, false);
  assert.match(String(r1.error), /40%/);
  assert.equal(app.vault.rawContent("笔记/长文.md"), big, "疑似截断时原文必须保持原样");

  const r2 = await run(ctx, "write_file", { path: "笔记/长文.md", content: "短。\n", allowShrink: true });
  assert.equal(r2.ok, true, r2.error);
  assert.equal(app.vault.rawContent("笔记/长文.md"), "短。\n");
});

test("小文件不受缩水护栏影响（原文不到 400 字符）", async () => {
  const app = new MockApp({ "笔记/小.md": "短原文。\n" });
  const { ctx } = makeCtx(app);
  await run(ctx, "read_file", { path: "笔记/小.md" });
  const r = await run(ctx, "write_file", { path: "笔记/小.md", content: "改。\n" });
  assert.equal(r.ok, true, r.error);
});

// ── 审批边界：整篇覆盖 / 受保护文件都不吃目录级批准 ──────────────────────────

test("patch_file：同目录的局部补丁仍享受目录级批准", async () => {
  const app = new MockApp({ "笔记/a.md": "a 旧。\n", "笔记/b.md": "b 旧。\n" });
  const approvals = new ApprovalStore();
  const { ctx, calls } = makeCtx(app, { approvals, confirmAfterFiles: 0 });
  assert.equal((await run(ctx, "patch_file", { path: "笔记/a.md", old: "a 旧。", new: "a 新。" })).ok, true);
  assert.equal(calls.length, 1);
  assert.equal((await run(ctx, "patch_file", { path: "笔记/b.md", old: "b 旧。", new: "b 新。" })).ok, true);
  assert.equal(calls.length, 1, "同一目录的第二次局部补丁不该再弹");
  assert.equal(approvals.isAllowed("笔记/c.md"), true);
});

test("write_file：整篇覆盖不继承目录级批准，也不写进目录记忆", async () => {
  const app = new MockApp({ "笔记/a.md": "a 原文。\n", "笔记/b.md": "b 原文。\n" });
  const approvals = new ApprovalStore();
  approvals.allow("笔记/a.md"); // 该目录此前已批准过
  const { ctx, calls } = makeCtx(app, { approvals, confirmAfterFiles: 0 });
  await run(ctx, "read_file", { path: "笔记/b.md" });

  const r = await run(ctx, "write_file", { path: "笔记/b.md", content: "b 新内容。\n" });
  assert.equal(r.ok, true, r.error);
  assert.equal(calls.length, 1, "目录批准过也要为整篇覆盖单独确认");
  assert.equal(approvals.isAllowed("笔记/c.md"), true);
  assert.equal(approvals.size, 1, "整篇覆盖不应新增或改动目录记忆");
});

test("create_note overwrite：同样不继承目录级批准", async () => {
  const app = new MockApp({ "笔记/a.md": "a 旧。\n", "笔记/b.md": "b 原文。\n" });
  const approvals = new ApprovalStore();
  approvals.allow("笔记/a.md");
  const { ctx, calls } = makeCtx(app, { approvals, confirmAfterFiles: 0 });
  await run(ctx, "read_file", { path: "笔记/b.md" });
  const r = await run(ctx, "create_note", { path: "笔记/b.md", content: "b 新。\n", overwrite: true });
  assert.equal(r.ok, true, r.error);
  assert.equal(calls.length, 1);
  assert.equal(approvals.size, 1);
});

test("受保护文件：只确认一次（不重复弹窗），且确认不进目录记忆", async () => {
  const app = new MockApp({ "首页.md": "# 首页\n\n内容。\n", "随意.md": "随意内容。\n" });
  const approvals = new ApprovalStore();
  const { ctx, calls } = makeCtx(app, { approvals, confirmAfterFiles: 0 });

  const r = await run(ctx, "patch_file", { path: "首页.md", old: "内容。", new: "内容改。" });
  assert.equal(r.ok, true, r.error);
  assert.equal(calls.length, 1, "受保护文件的确认只弹一次，不该再叠一次目录级别的确认");
  assert.equal(calls[0].summary.includes("受保护文件"), true);
  assert.equal(approvals.size, 0, "受保护文件的那次确认只授权这个文件，不该把整个目录记成已批准");

  // 同目录另一篇普通文件：没有目录记忆，仍要正常确认
  const r2 = await run(ctx, "patch_file", { path: "随意.md", old: "随意内容。", new: "随意改了。" });
  assert.equal(r2.ok, true, r2.error);
  assert.equal(calls.length, 2);
});
