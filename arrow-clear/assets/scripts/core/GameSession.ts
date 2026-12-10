import { ArrowData, LaunchState, Level, LevelState } from './Types';
import { MoveValidator } from './MoveValidator';

export type SessionStatus = 'playing' | 'won' | 'lost';

/** 一次点击产生的结果，视图层据此播放反馈 */
export type SessionEvent =
  /** 发射成功：箭头移除，连击 +1，不消耗步数 */
  | { type: 'launch'; arrowId: number; combo: number; revealedId?: number }
  /** 被阻挡：消耗 1 步，连击清零 */
  | { type: 'blocked'; arrowId: number; blockerId: number }
  /** 锁链未满足：不消耗步数 */
  | { type: 'locked'; arrowId: number; remaining: number }
  /** 点了空格或已清除的箭头：不消耗步数 */
  | { type: 'unavailable' };

export function initialStateOf(level: Level): LevelState {
  const arrows = new Map<number, ArrowData>();
  for (const arrow of level.arrows) arrows.set(arrow.id, arrow);
  return { arrows, removed: new Set<number>(), stepsLeft: level.config.stepLimit, clearedCount: 0, history: [] };
}

/** 一局游戏的对局规则：步数、连击、撤销、胜负、星级。纯逻辑，不依赖引擎 */export class GameSession {
  readonly level: Level;
  readonly state: LevelState;
  readonly validator: MoveValidator;
  /** 上层箭头 id → 被它压住的下层箭头 id */
  private readonly coveredBy: Map<number, number> = new Map<number, number>();
  private status: SessionStatus = 'playing';
  private combo = 0;
  private blockedAttempts = 0;

  constructor(level: Level) {
    this.level = level;
    this.state = initialStateOf(level);
    this.validator = new MoveValidator(level);
    for (const [bottomId, topId] of this.validator.cover) this.coveredBy.set(topId, bottomId);
  }

  getStatus(): SessionStatus {
    return this.status;
  }

  getCombo(): number {
    return this.combo;
  }

  getBlockedAttempts(): number {
    return this.blockedAttempts;
  }

  getRemaining(): number {
    return this.level.arrows.length - this.state.clearedCount;
  }

  /** 关卡的容错步数 = 步数上限 − 箭头数，也就是允许点错几次 */
  getSpare(): number {
    return this.level.config.stepLimit - this.level.arrows.length;
  }

  /** 按住时的预览信息，只读，不改变局面 */
  preview(arrowId: number): LaunchState {
    if (this.status !== 'playing') return { kind: 'unavailable' };
    return this.validator.evaluate(this.state, arrowId);
  }

  /** 某个格子上的可见箭头 id */
  topArrowAt(x: number, y: number): number | undefined {
    if (this.status !== 'playing') return undefined;
    return this.validator.topArrowAt(this.state, x, y);
  }

  /**
   * 松手发射。成功发射和被阻挡都消耗 1 步；锁链未满足、点到空格不消耗步数。
   * 每支剩下的箭头至少要 1 步，所以剩余步数一旦少于剩余箭头数，这一关就失败了。
   */
  launch(arrowId: number): SessionEvent {
    if (this.status !== 'playing') return { type: 'unavailable' };
    const result = this.validator.evaluate(this.state, arrowId);
    if (result.kind === 'clear') {
      this.state.history.push(this.record(arrowId, true));
      this.state.removed.add(arrowId);
      this.state.clearedCount++;
      this.state.stepsLeft--;
      this.combo++;
      if (this.state.clearedCount === this.level.arrows.length) this.status = 'won';
      else if (this.state.stepsLeft < this.getRemaining()) this.status = 'lost';
      const revealedId = this.coveredBy.get(arrowId);
      return revealedId === undefined
        ? { type: 'launch', arrowId, combo: this.combo }
        : { type: 'launch', arrowId, combo: this.combo, revealedId };
    }
    if (result.kind === 'blocked') {
      this.state.history.push(this.record(arrowId, false));
      this.state.stepsLeft--;
      this.combo = 0;
      this.blockedAttempts++;
      if (this.state.stepsLeft < this.getRemaining()) this.status = 'lost';
      return { type: 'blocked', arrowId, blockerId: result.blockerId };
    }
    if (result.kind === 'locked') return { type: 'locked', arrowId, remaining: result.remaining };
    return { type: 'unavailable' };
  }

  /** 撤销上一步：被挡的操作返还 1 步；成功的发射把箭头放回原位 */
  undo(): boolean {
    if (this.status !== 'playing') return false;
    const rec = this.state.history.pop();
    if (!rec) return false;
    this.state.stepsLeft = rec.stepsBefore;
    this.state.clearedCount = rec.clearedCountBefore;
    this.combo = rec.comboBefore;
    this.blockedAttempts = rec.blockedAttemptsBefore;
    if (rec.removed) this.state.removed.delete(rec.arrowId);
    return true;
  }

  /** 步数用完后加步，继续本局 */
  addSteps(count: number): void {
    this.state.stepsLeft += count;
    if (this.status === 'lost') this.status = 'playing';
  }

  /** 提示：沿生成器给出的解法，找第一支当前可发射的箭头 */
  hint(): number | undefined {
    if (this.status !== 'playing') return undefined;
    for (const id of this.level.solution) {
      if (!this.state.removed.has(id)) {
        if (this.validator.evaluate(this.state, id).kind === 'clear') return id;
        return undefined;
      }
    }
    return undefined;
  }

  /**
   * 星级按“点错了几次”计算，和关卡容错步数挂钩（容错 3 步时等价于：剩 3 步三星、剩 1—2 步二星、剩 0 步一星）：
   * 一次没错 = 三星；点错次数少于容错步数 = 二星；否则一星。
   */
  stars(): number {
    if (this.status !== 'won') return 0;
    if (this.blockedAttempts === 0) return 3;
    return this.blockedAttempts < this.getSpare() ? 2 : 1;
  }

  private record(arrowId: number, removed: boolean) {
    return {
      arrowId,
      stepsBefore: this.state.stepsLeft,
      removed,
      clearedCountBefore: this.state.clearedCount,
      comboBefore: this.combo,
      blockedAttemptsBefore: this.blockedAttempts,
    };
  }
}
