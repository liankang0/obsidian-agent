/**
 * Claude 口径的 token 有效用量估算。
 *
 * 背景：面板以前直接累加 `prompt_tokens`，而每步都会把同一份上下文重发一遍，
 * 一个 10 步任务轻轻松松累出 148K——那个数字是「发送总量」，不是「实际用量」。
 * 上游网关已在服务端自动做前缀缓存（真机实测命中率 64% → 96%+），
 * 所以面板只显示一个折算后的「有效 token」核心数字，缓存拆分仅用于内部计算。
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

/** 面板状态行：只保留有效用量这一个核心数字（与 Claude 一样简洁，不摆缓存细节） */
export function formatClaudeUsage(usage: Usage): string {
  const b = breakdownUsage(usage);
  if (b.promptTokens === 0 && b.completionTokens === 0 && b.contextTokens === 0) {
    return "0";
  }
  return `有效 ${formatTokens(b.effectiveTokens)}`;
}

/** 悬停明细：只给输入/输出拆分与折算口径，缓存细节仅在内部计算时使用 */
export function formatClaudeUsageDetail(usage: Usage): string {
  const b = breakdownUsage(usage);
  return [
    `累计输入 ${b.promptTokens.toLocaleString()} + 输出 ${b.completionTokens.toLocaleString()}`,
    `按 Claude 相对系数估算 ≈ ${b.effectiveTokens.toLocaleString()} 有效 token（估算，非实际账单）`,
  ].join("\n");
}
