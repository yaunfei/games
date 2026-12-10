import { ArrowData, LaunchState, Level, LevelState } from './Types';
import { BoardModel } from './BoardModel';

/**
 * 发射判定：一支箭头现在能不能发射，以及原因。
 * 判定顺序：是否存在且可见 → 锁链是否满足 → 路径是否畅通。
 */
export class MoveValidator {
  readonly board: BoardModel;

  /** 下层箭头 id → 压在它上面的箭头 id */
  readonly cover: Map<number, number> = new Map<number, number>();

  constructor(level: Level) {
    const c = level.config;
    this.board = new BoardModel(c.width, c.height, c.holes);
    const topByCell: Map<number, ArrowData> = new Map<number, ArrowData>();
    for (const arrow of level.arrows) {
      if ((arrow.stackLayer ?? 0) === 0) topByCell.set(this.board.cellIndex(arrow.x, arrow.y), arrow);
    }
    for (const arrow of level.arrows) {
      if ((arrow.stackLayer ?? 0) > 0) {
        const top = topByCell.get(this.board.cellIndex(arrow.x, arrow.y));
        if (top) this.cover.set(arrow.id, top.id);
      }
    }
  }

  /** 箭头是否可见可点：还没被清除，且压在它上面的箭头已经清除 */
  isExposed(state: LevelState, arrow: ArrowData): boolean {
    if (state.removed.has(arrow.id)) return false;
    const topId = this.cover.get(arrow.id);
    return topId === undefined || state.removed.has(topId);
  }

  evaluate(state: LevelState, arrowId: number): LaunchState {
    const arrow = state.arrows.get(arrowId);
    if (!arrow || !this.isExposed(state, arrow)) return { kind: 'unavailable' };
    const need = arrow.lockRequirement ?? 0;
    if (need > state.clearedCount) return { kind: 'locked', remaining: need - state.clearedCount };
    return this.evaluatePath(this.board.occupancy(state), arrow);
  }

  /** 在给定占用表下判断箭头路径。生成器和求解器复用 */
  evaluatePath(occ: (ArrowData | undefined)[], arrow: ArrowData): LaunchState {
    const path: Array<[number, number]> = [];
    for (const [cx, cy] of this.board.rayCells(arrow.x, arrow.y, arrow.dir)) {
      path.push([cx, cy]);
      const hit = occ[this.board.cellIndex(cx, cy)];
      if (hit) return { kind: 'blocked', path, blockerId: hit.id };
    }
    return { kind: 'clear', path };
  }

  /** 路径畅通的箭头数量，不计锁链。生成器和难度评估用 */
  countPathClear(occ: (ArrowData | undefined)[], arrows: ArrowData[]): number {
    let count = 0;
    for (const arrow of arrows) {
      if (occ[this.board.cellIndex(arrow.x, arrow.y)] === arrow && this.evaluatePath(occ, arrow).kind === 'clear') count++;
    }
    return count;
  }

  /** 当前可发射的箭头 id：可见、锁链已满足、路径畅通 */
  legalArrows(state: LevelState): number[] {
    const occ = this.board.occupancy(state);
    const result: number[] = [];
    for (const arrow of state.arrows.values()) {
      if (occ[this.board.cellIndex(arrow.x, arrow.y)] !== arrow) continue;
      if ((arrow.lockRequirement ?? 0) > state.clearedCount) continue;
      if (this.evaluatePath(occ, arrow).kind === 'clear') result.push(arrow.id);
    }
    return result;
  }

  /** 当前格子上的可见箭头 id */
  topArrowAt(state: LevelState, x: number, y: number): number | undefined {
    if (!this.board.inBounds(x, y)) return undefined;
    return this.board.occupancy(state)[this.board.cellIndex(x, y)]?.id;
  }
}
