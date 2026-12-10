import { ArrowData, Direction, LevelState } from './Types';

const DX = [0, 1, 0, -1];
const DY = [1, 0, -1, 0];

/** 网格与路径查询：尺寸、不可用格、沿方向到棋盘边缘的路径、每个格子上的可见箭头 */
export class BoardModel {
  private readonly holes: boolean[];

  constructor(public readonly width: number, public readonly height: number, holeList: Array<[number, number]>) {
    this.holes = new Array<boolean>(width * height).fill(false);
    for (const [x, y] of holeList) {
      if (this.inBounds(x, y)) this.holes[this.cellIndex(x, y)] = true;
    }
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  isHole(x: number, y: number): boolean {
    return this.holes[this.cellIndex(x, y)];
  }

  cellIndex(x: number, y: number): number {
    return y * this.width + x;
  }

  /** 可用格的索引列表（不含不可用格） */
  usableCells(): number[] {
    const result: number[] = [];
    for (let i = 0; i < this.holes.length; i++) {
      if (!this.holes[i]) result.push(i);
    }
    return result;
  }

  /** 从 (x, y) 沿 dir 到棋盘边缘经过的格子（不含起点）。不可用格是空的，不阻挡箭头 */
  rayCells(x: number, y: number, dir: Direction): Array<[number, number]> {
    const cells: Array<[number, number]> = [];
    let cx = x + DX[dir];
    let cy = y + DY[dir];
    while (this.inBounds(cx, cy)) {
      cells.push([cx, cy]);
      cx += DX[dir];
      cy += DY[dir];
    }
    return cells;
  }

  /**
   * 每个格子当前可见的箭头。present 为 false 的箭头视为“已不在棋盘上”。
   * 同一格有多支箭头时，只保留 stackLayer 最小的那支。
   */
  visibleArrows(arrows: Iterable<ArrowData>, present: (arrow: ArrowData) => boolean): (ArrowData | undefined)[] {
    const occ: (ArrowData | undefined)[] = new Array(this.width * this.height).fill(undefined);
    for (const arrow of arrows) {
      if (!present(arrow)) continue;
      const i = this.cellIndex(arrow.x, arrow.y);
      const cur = occ[i];
      if (!cur || layerOf(arrow) < layerOf(cur)) occ[i] = arrow;
    }
    return occ;
  }

  /** 当前局面每个格子上的可见箭头 */
  occupancy(state: LevelState): (ArrowData | undefined)[] {
    return this.visibleArrows(state.arrows.values(), (arrow) => !state.removed.has(arrow.id));
  }
}

function layerOf(arrow: ArrowData): number {
  return arrow.stackLayer ?? 0;
}
