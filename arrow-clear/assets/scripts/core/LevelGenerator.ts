import { ArrowData, Direction, Level, LevelConfig } from './Types';
import { BoardModel } from './BoardModel';
import { MoveValidator } from './MoveValidator';
import { SeededRandom } from './SeededRandom';
import { solve } from './Solver';
import { initialStateOf } from './GameSession';

/** 生成器逻辑一变就要升版本：同一个种子用新逻辑会生成不同的关卡 */
export const GENERATOR_VERSION = 1;

/** 关卡的可测量属性，用于难度评分和生成器拒绝采样 */
export interface LevelMetrics {
  arrowCount: number;
  /** 开局时路径畅通的箭头数（不计锁链） */
  initialClear: number;
  initialClearRatio: number;
  /** 开局时“箭头 → 它路径上的箭头”的阻挡关系数 ÷ 箭头数 */
  blockDensity: number;
  /** 沿解法走时，每一步可发射箭头数的平均值；越小越难 */
  avgOptions: number;
  lockCount: number;
  stackCount: number;
  /** 容错步数 = 步数上限 − 箭头数 */
  spareSteps: number;
  score: number;
}

export interface GenerateOptions {
  /** 拒绝采样的最大尝试次数 */
  maxAttempts?: number;
}

/** 按关卡参数生成一关。参数不合法或所有尝试都失败时返回 null */
export function generateLevel(config: LevelConfig, options?: GenerateOptions): Level | null {
  if (config.fixedArrows) {
    const arrows = config.fixedArrows.map((a) => ({ ...a }));
    const level: Level = { config, arrows, solution: [] };
    const result = solve(level);
    if (!result.solution) return null;
    level.solution = result.solution;
    return level;
  }

  const maxAttempts = options?.maxAttempts ?? 80;
  let best: Level | null = null;
  let bestError = Infinity;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = new SeededRandom(SeededRandom.derive(config.seed, attempt));
    const level = buildOnce(config, rng);
    if (!level) continue;
    const error = constraintError(assess(level), config);
    if (error === 0) return level;
    // 没有命中约束时保留“最接近”的一次，保证总能出关；测试会报告这类关卡
    if (error < bestError) {
      bestError = error;
      best = level;
    }
  }
  return best;
}

/** 0 表示满足全部约束；数值越大偏离越多 */
function constraintError(m: LevelMetrics, c: LevelConfig): number {
  let error = 0;
  if (m.initialClear < c.minClear) error += c.minClear - m.initialClear;
  if (m.initialClear > c.maxClear) error += m.initialClear - c.maxClear;
  if (m.score < c.minScore) error += (c.minScore - m.score) / 10;
  if (m.score > c.maxScore) error += (m.score - c.maxScore) / 10;
  return error;
}

interface DirOption {
  dir: Direction;
  /** 这个方向上已经放置（也就是会更早被清除）的箭头数 */
  blockers: number;
}

/**
 * 反向生成：先把所有箭头的位置定好，再按“清除顺序”从早到晚逐个决定方向。
 * 一支箭头只有在它路径上的箭头都已经安排好（会更早被清除）之后，才能安排自己的方向。
 * 这样得到的清除顺序一定成立，关卡必然有解。
 */
function buildOnce(config: LevelConfig, rng: SeededRandom): Level | null {
  const board = new BoardModel(config.width, config.height, config.holes);
  const total = config.arrowCount;
  const stackCount = config.stackCount;
  const cellCount = total - stackCount;
  const usable = board.usableCells();
  if (cellCount > usable.length || stackCount > cellCount) return null;

  // 1. 位置：随机选取格子，再从中挑出叠层格
  const chosenKeys = rng.shuffle(usable.slice()).slice(0, cellCount);
  const stackedKeys = new Set<number>(rng.shuffle(chosenKeys.slice()).slice(0, stackCount));
  const chosen: boolean[] = new Array<boolean>(board.width * board.height).fill(false);
  const arrows: ArrowData[] = [];
  for (const key of chosenKeys) {
    chosen[key] = true;
    const x = key % board.width;
    const y = Math.floor(key / board.width);
    arrows.push({ id: arrows.length, x, y, dir: 0, stackLayer: 0 });
    if (stackedKeys.has(key)) arrows.push({ id: arrows.length, x, y, dir: 0, stackLayer: 1 });
  }

  // 2. 方向：按清除顺序逐个安排
  const unassigned = new Set<number>();
  for (const arrow of arrows) unassigned.add(arrow.id);
  const dirs: Direction[] = new Array<Direction>(total);
  const order: number[] = [];

  const optionsFor = (arrow: ArrowData, occ: (ArrowData | undefined)[]): DirOption[] => {
    const list: DirOption[] = [];
    for (let d = 0; d < 4; d++) {
      const dir = d as Direction;
      let clean = true;
      let blockers = 0;
      for (const [cx, cy] of board.rayCells(arrow.x, arrow.y, dir)) {
        const i = board.cellIndex(cx, cy);
        if (occ[i]) {
          clean = false;
          break;
        }
        if (chosen[i]) blockers++;
      }
      if (clean) list.push({ dir, blockers });
    }
    return list;
  };

  const targetClear = Math.max(2, Math.min(config.maxClear, rng.range(config.minClear, config.maxClear)));

  while (unassigned.size > 0) {
    const first = order.length === 0;

    // 还没安排的箭头里，当前可见、并且至少有一个方向路径干净的
    const occ = board.visibleArrows(arrows, (a) => unassigned.has(a.id));
    const cands: Array<{ arrow: ArrowData; options: DirOption[]; blockable: boolean }> = [];
    for (const arrow of arrows) {
      if (!unassigned.has(arrow.id)) continue;
      if (occ[board.cellIndex(arrow.x, arrow.y)] !== arrow) continue; // 被上层箭头压住
      const options = optionsFor(arrow, occ);
      if (options.length === 0) continue;
      // 干净的方向上有已安排的箭头 = 这支箭头开局时可以被挡住
      const blockable = options.some((o) => o.blockers > 0);
      cands.push({ arrow, options, blockable });
    }
    if (cands.length === 0) return null;

    // 第一步：安排开局就能发射的箭头，数量由关卡参数决定。
    // 之后：优先安排能被挡住的箭头；只会畅通的箭头尽量往后放，等它的其他方向打开。
    let pool = cands;
    if (!first) {
      const blockable = cands.filter((c) => c.blockable);
      if (blockable.length > 0) pool = blockable;
    }
    const count = first ? Math.min(targetClear, pool.length) : 1;
    for (let w = 0; w < count; w++) {
      const cand = pool.splice(rng.int(pool.length), 1)[0];
      // 优先选“被更多已安排箭头挡住”的方向，让这支箭头开局时是被挡住的
      const weights = cand.options.map((o) => (first || o.blockers === 0 ? 1 : 1 + 8 * o.blockers * o.blockers));
      const dir = cand.options[rng.weightedIndex(weights)].dir;
      dirs[cand.arrow.id] = dir;
      unassigned.delete(cand.arrow.id);
      order.push(cand.arrow.id);
    }
  }

  for (const arrow of arrows) arrow.dir = dirs[arrow.id];
  const level: Level = { config, arrows, solution: order };
  assignLocks(level, rng);
  return level;
}

/**
 * 锁链：挑一些“中途就已经畅通、但在解法里较晚才发射”的箭头，
 * 要求先清除若干支箭头才能发射。需求数不会超过它在解法里的位置，所以不会死锁。
 */
function assignLocks(level: Level, rng: SeededRandom): void {
  const count = level.config.lockCount;
  if (count <= 0) return;
  const validator = new MoveValidator(level);
  const state = initialStateOf(level);
  const arrows = level.arrows;
  const firstClearAt = new Array<number>(arrows.length).fill(-1);
  const solution = level.solution;
  for (let step = 0; step <= solution.length; step++) {
    const occ = validator.board.occupancy(state);
    for (const arrow of arrows) {
      if (firstClearAt[arrow.id] >= 0 || occ[validator.board.cellIndex(arrow.x, arrow.y)] !== arrow) continue;
      if (validator.evaluatePath(occ, arrow).kind === 'clear') firstClearAt[arrow.id] = step;
    }
    if (step < solution.length) {
      state.removed.add(solution[step]);
      state.clearedCount++;
    }
  }

  const candidates: Array<{ id: number; need: number }> = [];
  solution.forEach((id, index) => {
    const clearAt = firstClearAt[id];
    const gap = index - clearAt;
    // 开局就畅通的箭头不锁，避免锁住入口；间隙太小的锁没有实际作用
    if (clearAt < 1 || gap < 3 || (arrows[id].stackLayer ?? 0) > 0) return;
    candidates.push({ id, need: clearAt + rng.range(1, Math.min(3, gap)) });
  });
  rng.shuffle(candidates);
  for (let i = 0; i < Math.min(count, candidates.length); i++) {
    const c = candidates[i];
    arrows[c.id].lockRequirement = c.need;
  }
}

/** 计算关卡指标和难度评分 */
export function assess(level: Level): LevelMetrics {
  const validator = new MoveValidator(level);
  const board = validator.board;
  const state = initialStateOf(level);
  const arrows = level.arrows;
  const n = arrows.length;

  let initialClear = 0;
  let edges = 0;
  const start = board.occupancy(state);
  for (const arrow of arrows) {
    let onPath = 0;
    for (const [x, y] of board.rayCells(arrow.x, arrow.y, arrow.dir)) {
      if (start[board.cellIndex(x, y)]) onPath++;
    }
    edges += onPath;
    if (onPath === 0) initialClear++;
  }

  let optionsSum = 0;
  for (let i = 0; i < n; i++) {
    optionsSum += validator.legalArrows(state).length;
    state.removed.add(level.solution[i]);
    state.clearedCount++;
  }

  let locks = 0;
  let stacks = 0;
  for (const arrow of arrows) {
    if ((arrow.lockRequirement ?? 0) > 0) locks++;
    if ((arrow.stackLayer ?? 0) > 0) stacks++;
  }
  const spareSteps = level.config.stepLimit - n;
  const blockDensity = edges / n;
  const initialClearRatio = initialClear / n;

  // 权重是起始值，用试玩数据校准
  const score =
    1.0 * n +
    6.0 * blockDensity +
    3.0 * (1 / initialClearRatio) +
    2.0 * locks +
    1.0 * stacks +
    10.0 * (1 / (spareSteps + 1));

  return {
    arrowCount: n,
    initialClear,
    initialClearRatio,
    blockDensity,
    avgOptions: optionsSum / n,
    lockCount: locks,
    stackCount: stacks,
    spareSteps,
    score,
  };
}
