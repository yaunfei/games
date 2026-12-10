/** 方向：0 上、1 右、2 下、3 左 */
export type Direction = 0 | 1 | 2 | 3;

export interface ArrowData {
  id: number;
  x: number;
  y: number;
  dir: Direction;
  /** 需要先清除的箭头数；0 或 undefined 表示无锁 */
  lockRequirement?: number;
  /** 0 表示上层，1 表示下层；undefined 视为上层 */
  stackLayer?: number;
}

/** 关卡参数：纯数据，可序列化。同一份参数在所有平台生成同一关 */
export interface LevelConfig {
  id: number;
  seed: number;
  generatorVersion: number;
  width: number;
  height: number;
  /** 箭头总数，含叠层的下层箭头 */
  arrowCount: number;
  stepLimit: number;
  /** 不可用格 */
  holes: Array<[number, number]>;
  lockCount: number;
  stackCount: number;
  /** 初始可发射箭头数量的允许区间 */
  minClear: number;
  maxClear: number;
  /** 难度评分的允许区间 */
  minScore: number;
  maxScore: number;
  /** 教学关：直接给出箭头布局，不走生成器 */
  fixedArrows?: ArrowData[];
  /** 开局时显示一次的提示文案 */
  hint?: string;
}

export interface Level {
  config: LevelConfig;
  arrows: ArrowData[];
  /** 一组合法解：箭头 id 的发射顺序 */
  solution: number[];
}

export interface MoveRecord {
  arrowId: number;
  stepsBefore: number;
  /** true 表示这次操作成功发射（箭头被移除）；false 表示被阻挡 */
  removed: boolean;
  clearedCountBefore: number;
  comboBefore: number;
  blockedAttemptsBefore: number;
}

export interface LevelState {
  arrows: Map<number, ArrowData>;
  removed: Set<number>;
  stepsLeft: number;
  clearedCount: number;
  history: MoveRecord[];
}

/** 按住箭头时的路径判定结果 */
export type LaunchState =
  /** 路径畅通，可以发射 */
  | { kind: 'clear'; path: Array<[number, number]> }
  /** 被其他箭头挡住 */
  | { kind: 'blocked'; path: Array<[number, number]>; blockerId: number }
  /** 锁链未满足，不能发射；remaining = 还需清除的箭头数 */
  | { kind: 'locked'; remaining: number }
  /** 已清除，或被上层箭头压住 */
  | { kind: 'unavailable' };
