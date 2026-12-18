/**
 * 输入框的按键判定，单独放这里是为了能单测（IME 组词、Shift+Enter 这些
 * 边界只靠手点很容易回归）。
 */
export interface SendKeyEvent {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  isComposing: boolean;
}

/**
 * 这一次按键是否应触发「发送」。
 *
 * - 桌面端：Enter 发送，Shift+Enter 换行
 * - 两端：Cmd/Ctrl+Enter 都能发送（手机上单按回车仍是换行，发送主要靠按钮）
 * - 输入法正在组词时（中文选词的回车）不发送，否则会把半句话发出去
 */
export function isSendKey(evt: SendKeyEvent, mobile: boolean): boolean {
  if (evt.key !== "Enter") return false;
  if (evt.metaKey || evt.ctrlKey) return true;
  if (mobile || evt.shiftKey) return false;
  return !evt.isComposing;
}