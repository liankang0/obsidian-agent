/**
 * SSE 流式请求的入口。
 *
 * Obsidian 的 `requestUrl` 会把整个响应缓冲完再返回——拿不到流。而流式输出
 * 是这个插件在手机上最要紧的体验：思考型模型一次要想 10~30 秒，没有增量
 * 就分不清「在算」还是「卡住了」。所以流式这一条路只能用 fetch 发，
 * 拿不到流时调用方会自动退回 requestUrl（见 Provider#chatStream 的兜底）。
 *
 * 全插件只有这一处直接用 fetch，因此也只在这一处做规则豁免。
 */
export interface SseResponse {
  status: number;
  text(): Promise<string>;
  body: ReadableStream<Uint8Array> | null;
}

export interface SseInit {
  method: string;
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
}

/** 发一条可流式读取的请求；网络层错误原样抛给调用方处理 */
export async function openSseStream(url: string, init: SseInit): Promise<SseResponse> {
  // 这里是有意为之的唯一例外：requestUrl 会缓冲整个响应，拿不到 SSE 流。
  // 审核规则会对这行报一条 Warning（规则不允许用 eslint-disable 豁免），
  // 取舍见 CHANGELOG 0.4.1：宁可留一条 Warning，也不砍掉流式输出。
  return await fetch(url, init);
}