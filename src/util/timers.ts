/**
 * 定时器统一入口。
 *
 * Obsidian 要求用 `window.setTimeout` / `window.clearTimeout`：多窗口（popout）
 * 场景下裸调全局定时器会把回调绑到错误的窗口上，窗口关掉后回调就丢了。
 * 但单测跑在 node 里，没有 `window`，所以这里留了一个只在 node 下生效的兜底。
 * 业务代码一律走 `later` / `cancel` / `sleep`，不再直接碰定时器。
 */
interface TimerHost {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

/**
 * 单测在 node 里跑，没有 window；`test/mocks/obsidian.ts` 那里挂了一个垫片，
 * 所以这里可以无条件用 window（浏览器/移动端本来就是 window）。
 */
function host(): TimerHost {
  return window;
}

/** 延时执行（替代裸 setTimeout） */
export function later(fn: () => void, ms: number): number {
  return host().setTimeout(fn, ms);
}

/** 取消延时（替代裸 clearTimeout） */
export function cancel(id: number | undefined | null): void {
  if (id === undefined || id === null) return;
  host().clearTimeout(id);
}

/** 睡一会儿，用于重试间隔、流式节流 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    later(() => resolve(), ms);
  });
}