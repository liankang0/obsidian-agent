/**
 * unknown 值的安全转换。
 *
 * 工具参数、模型返回的 JSON、元数据缓存里拿到的都是 `unknown`。
 * 直接用 String() 会把对象变成 `[object Object]`，直接读属性又过不了类型检查，
 * 所以统一走这两个函数。
 */

/** 是普通对象（非 null、非数组） */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** 转字符串：null/undefined → ""，对象/数组 → JSON，其余 → String */
export function asString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v);
  try {
    return JSON.stringify(v) ?? "";
  } catch {
    return "";
  }
}