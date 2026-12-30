/**
 * Claude 口径的 token 拆分与有效用量估算。
 *
 * 背景：面板以前直接累加 `prompt_tokens`，而每步都会把同一份上下文重发一遍，
 * 一个 10 步任务轻轻松松累出 148K——那个数字是「发送总量」，不是「实际用量」。
 * 上游网关已在服务端自动做前缀缓存（真机实测命中率 64% → 96%+），
 * 所以真正该看的是：当前上下文多大、多少走了缓存、多少是新增输入、多少是输出。
 *
 * 折算系数借用 Claude 的相对价格（缓存读 0.1×、缓存写 1.25×、输入 1×、输出 5×），
 * 用来把「发送总量」折算成「有效用量」；它是**估算**，不是实际账单（各网关折扣不同）。
 */

import type { Usage } from "../agent/types";
import { formatTokens } from "./format";

/** Claude 口径的相对计费系数 */
export const CLAUDE_WEIGHTS = {
  /** 缓存命中读取：基础输入价的 1/10 */
  cacheRead: 0.1,
  /** 缓存写入相对普通输入的额外部分（写入 1.25× = 1× + 0.25×） */
  cacheWriteExtra: 0.25,
  input: 1,
  output: 5,
} as const;

export interface UsageBreakdown {
  /** 最近一次请求发出的上下文大小（不随步骤累加） */
  contextTokens: number;
  /** 累计全量输入（旧口径，含缓存命中） */
  promptTokens: number;
  /** 累计缓存命中 */
  cachedTokens: number;
  /** 累计缓存写入（上游不报时为 0） */
  cacheCreationTokens: number;
  /** 累计未命中缓存的新增输入 */
  freshInputTokens: number;
  /** 累计输出 */
  completionTokens: number;
  /** 按 Claude 相对系数折算的有效 token（估算） */
  effectiveTokens: number;
  /** 累计缓存命中率 0..1 */
  cacheHitRate: number;
}

/**
 * 按 OpenAI 兼容口径拆分：`prompt_tokens` 已包含 `cached_tokens`（真机实测如此，
 * 例如单次 7508 prompt / 4800 cached）。Anthropic 原生 API 的 `input_tokens` 不含
 * cache_read，但本插件走的是 OpenAI 兼容 Chat Completions 通道。
 */
export function breakdownUsage(usage: Usage): UsageBreakdown {
  const promptTokens = Math.max(0, usage.promptTokens || 0);
  const cachedTokens = Math.min(promptTokens, Math.max(0, usage.cachedTokens ?? 0));
  const cacheCreationTokens = Math.max(0, usage.cacheCreationTokens ?? 0);
  const completionTokens = Math.max(0, usage.completionTokens || 0);
  const freshInputTokens = promptTokens - cachedTokens;
  const contextTokens = Math.max(0, usage.contextTokens ?? promptTokens);

  const effectiveTokens = Math.round(
    cachedTokens * CLAUDE_WEIGHTS.cacheRead +
      freshInputTokens * CLAUDE_WEIGHTS.input +
      // 缓存写入通常已经算在 prompt_tokens 里，这里只补相对普通输入的溢价，避免重复计入
      cacheCreationTokens * CLAUDE_WEIGHTS.cacheWriteExtra +
      completionTokens * CLAUDE_WEIGHTS.output,
  );

  return {
    contextTokens,
    promptTokens,
    cachedTokens,
    cacheCreationTokens,
    freshInputTokens,
    completionTokens,
    effectiveTokens,
    cacheHitRate: promptTokens > 0 ? cachedTokens / promptTokens : 0,
  };
}

/** 面板状态行：有效用量 + 当前上下文 + 缓存命中率（手机上一行放得下） */
export function formatClaudeUsage(usage: Usage): string {
  const b = breakdownUsage(usage);
  if (b.promptTokens === 0 && b.completionTokens === 0 && b.contextTokens === 0) {
    return "0 · 0↑ 0↓";
  }
  return `有效 ${formatTokens(b.effectiveTokens)} · 上下文 ${formatTokens(b.contextTokens)} · 缓存 ${Math.round(b.cacheHitRate * 100)}%`;
}

/** 悬停明细：把拆分与折算口径完整写清楚，方便核对真实账单 */
export function formatClaudeUsageDetail(usage: Usage): string {
  const b = breakdownUsage(usage);
  const lines = [
    `当前上下文 ${b.contextTokens.toLocaleString()} tokens（最近一次请求）`,
    `累计全量输入 ${b.promptTokens.toLocaleString()}：缓存命中 ${b.cachedTokens.toLocaleString()}（${Math.round(b.cacheHitRate * 100)}%）+ 新增输入 ${b.freshInputTokens.toLocaleString()}`,
    `累计输出 ${b.completionTokens.toLocaleString()}`,
  ];
  if (b.cacheCreationTokens > 0) {
    lines.push(`累计缓存写入 ${b.cacheCreationTokens.toLocaleString()}`);
  }
  lines.push(
    `按 Claude 相对系数估算 ≈ ${b.effectiveTokens.toLocaleString()} 有效 token（缓存 ×0.1 / 新增 ×1 / 输出 ×5），非实际账单`,
  );
  return lines.join("\n");
}
