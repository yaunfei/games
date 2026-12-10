/**
 * “按住预览 → 滑出取消 → 松手发射”的交互状态机。纯逻辑，不依赖引擎。
 *
 * 视图层负责把触摸点换算成“手指是否还在原来按住的那支箭头上”，
 * 这里只决定什么时候预览、什么时候取消、松手后是否发射。
 */
export type TouchEndResult =
  | { action: 'launch'; arrowId: number; delayMs: number }
  | { action: 'none' };

export class TouchFlow {
  /** 快速点击时预览至少显示的时长（毫秒），保证“先看到预览，再发射” */
  static readonly MIN_PREVIEW_MS = 120;

  private pressedId: number | undefined = undefined;
  private pressedAt = 0;
  private outside = false;

  /** 是否正按着一支箭头 */
  get isPressing(): boolean {
    return this.pressedId !== undefined;
  }

  /** 正按着的箭头 id */
  get arrowId(): number | undefined {
    return this.pressedId;
  }

  /** 手指是否已经滑出原箭头；此时松手会取消 */
  get isOutside(): boolean {
    return this.outside;
  }

  begin(arrowId: number, nowMs: number): void {
    this.pressedId = arrowId;
    this.pressedAt = nowMs;
    this.outside = false;
  }

  /** 手指移动。onOriginal = 手指是否仍在原箭头上 */
  move(onOriginal: boolean): void {
    if (this.pressedId === undefined) return;
    this.outside = !onOriginal;
  }

  /** 松手：在原箭头上松手才发射；滑出后松手取消，不消耗步数 */
  end(onOriginal: boolean, nowMs: number): TouchEndResult {
    const id = this.pressedId;
    this.abort();
    if (id === undefined || !onOriginal) return { action: 'none' };
    const shown = nowMs - this.pressedAt;
    const delayMs = Math.max(0, TouchFlow.MIN_PREVIEW_MS - shown);
    return { action: 'launch', arrowId: id, delayMs };
  }

  /** 系统打断（触摸被取消）或关卡结束时调用 */
  abort(): void {
    this.pressedId = undefined;
    this.outside = false;
  }
}
