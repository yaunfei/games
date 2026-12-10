import { ArrowData, LevelConfig } from '../core/Types';
import { GENERATOR_VERSION } from '../core/LevelGenerator';
import { SeededRandom } from '../core/SeededRandom';

export const LEVEL_COUNT = 100;
export const CHAPTER_SIZE = 20;

/** 容错步数：步数上限 = 箭头数 + 容错步数。也就是这一关允许点错几次 */
export function spareForLevel(id: number): number {
  if (id <= 30) return 3;
  if (id <= 60) return 2;
  if (id <= 90) return 1;
  return 0;
}

/** 一段关卡的棋盘参数。段内从第一关到最后一关线性递进 */
interface Segment {
  levels: [number, number];
  size: [number, number];
  /** 不可用格数量 */
  holes: [number, number];
  /** 箭头总数（含叠层的下层箭头） */
  arrows: [number, number];
}

/** 每章 20 关，前 10 关和后 10 关各为一段。箭头数全程只增不减 */
const SEGMENTS: Segment[] = [
  { levels: [4, 8], size: [4, 4], holes: [0, 0], arrows: [7, 9] },
  { levels: [9, 20], size: [5, 5], holes: [0, 0], arrows: [12, 17] },
  { levels: [21, 30], size: [5, 5], holes: [0, 1], arrows: [17, 18] },
  { levels: [31, 40], size: [6, 6], holes: [2, 5], arrows: [21, 22] },
  { levels: [41, 50], size: [6, 6], holes: [2, 3], arrows: [22, 24] },
  { levels: [51, 60], size: [7, 7], holes: [3, 6], arrows: [27, 30] },
  { levels: [61, 70], size: [7, 7], holes: [2, 4], arrows: [30, 31] },
  { levels: [71, 80], size: [8, 8], holes: [4, 8], arrows: [37, 40] },
  { levels: [81, 90], size: [8, 8], holes: [3, 6], arrows: [40, 42] },
  { levels: [91, 100], size: [9, 9], holes: [6, 10], arrows: [47, 52] },
];

/** 每章的机制和难度参数。章内从第一关到最后一关线性递进 */
interface ChapterRule {
  /** 锁链箭数量 */
  locks: [number, number];
  /** 叠层箭数量 */
  stacks: [number, number];
  /** 开局可发射箭头占箭头数的比例：越少越难 */
  clearRatio: [number, number];
  /** 难度评分区间 */
  score: [number, number];
}

/**
 * 第 1 章纸上学堂（纯视线），第 2 章齿轮工厂（不规则空位），第 3 章星图回廊（锁链箭），
 * 第 4 章冰原驿站（叠层箭），第 5 章终局（锁链 + 叠层）。
 */
const CHAPTERS: ChapterRule[] = [
  { locks: [0, 0], stacks: [0, 0], clearRatio: [0.28, 0.35], score: [23, 36] },
  { locks: [0, 0], stacks: [0, 0], clearRatio: [0.2, 0.3], score: [36, 47] },
  { locks: [2, 8], stacks: [0, 0], clearRatio: [0.16, 0.26], score: [47, 65] },
  { locks: [0, 0], stacks: [3, 10], clearRatio: [0.14, 0.24], score: [65, 80] },
  { locks: [3, 10], stacks: [3, 10], clearRatio: [0.12, 0.22], score: [80, 112] },
];

/** 前 3 关手工设计，不走生成器 */
const TUTORIAL: { [id: number]: { arrows: ArrowData[]; hint: string } } = {
  1: {
    arrows: [{ id: 0, x: 1, y: 1, dir: 0 }],
    hint: '按住箭头看路径，滑出可取消，松手发射',
  },
  2: {
    arrows: [
      { id: 0, x: 1, y: 2, dir: 0 },
      { id: 1, x: 1, y: 1, dir: 0 },
    ],
    hint: '红色虚线表示被挡住，先清掉挡路的箭头',
  },
  3: {
    arrows: [
      { id: 0, x: 1, y: 2, dir: 0 },
      { id: 1, x: 1, y: 1, dir: 0 },
      { id: 2, x: 1, y: 0, dir: 0 },
      { id: 3, x: 0, y: 0, dir: 1 },
    ],
    hint: '被挡住的箭头发射会消耗 1 步，看准了再点',
  },
};

/** 取第 id 关的参数。同样的 id 在所有平台得到同样的参数 */
export function getLevelConfig(id: number): LevelConfig {
  if (id < 1 || id > LEVEL_COUNT) throw new Error('关卡编号超出范围: ' + id);
  const spare = spareForLevel(id);
  const seed = SeededRandom.derive(20261210, id);

  const tutorial = TUTORIAL[id];
  if (tutorial) {
    return {
      id,
      seed,
      generatorVersion: GENERATOR_VERSION,
      width: 3,
      height: 3,
      arrowCount: tutorial.arrows.length,
      stepLimit: tutorial.arrows.length + spare,
      holes: [],
      lockCount: 0,
      stackCount: 0,
      minClear: 1,
      maxClear: 1,
      minScore: 0,
      maxScore: 0,
      fixedArrows: tutorial.arrows,
      hint: tutorial.hint,
    };
  }

  const segment = SEGMENTS.find((s) => id >= s.levels[0] && id <= s.levels[1])!;
  const chapter = Math.floor((id - 1) / CHAPTER_SIZE);
  const rule = CHAPTERS[chapter];
  // 段内进度 0 → 1
  const ts = (id - segment.levels[0]) / (segment.levels[1] - segment.levels[0]);
  // 章内进度 0 → 1
  const tc = ((id - 1) % CHAPTER_SIZE) / (CHAPTER_SIZE - 1);

  const [width, height] = segment.size;
  const holes = makeHoles(width, height, Math.round(lerp(segment.holes[0], segment.holes[1], ts)), seed);
  const arrowCount = Math.round(lerp(segment.arrows[0], segment.arrows[1], ts));
  const minClear = Math.max(2, Math.ceil(arrowCount * rule.clearRatio[0]));
  const maxClear = Math.max(minClear, Math.floor(arrowCount * rule.clearRatio[1]));
  const expected = lerp(rule.score[0], rule.score[1], tc);

  return {
    id,
    seed,
    generatorVersion: GENERATOR_VERSION,
    width,
    height,
    arrowCount,
    stepLimit: arrowCount + spare,
    holes,
    lockCount: Math.round(lerp(rule.locks[0], rule.locks[1], tc)),
    stackCount: Math.round(lerp(rule.stacks[0], rule.stacks[1], tc)),
    minClear,
    maxClear,
    minScore: expected * 0.9,
    maxScore: expected * 1.1,
  };
}

/** 不可用格：左右对称，看起来像一个整体的形状 */
function makeHoles(width: number, height: number, count: number, seed: number): Array<[number, number]> {
  if (count <= 0) return [];
  const rng = new SeededRandom(SeededRandom.derive(seed, 77));
  const half = Math.ceil(width / 2);
  const cells: Array<[number, number]> = [];
  const used = new Set<number>();
  let guard = 0;
  while (cells.length < count && guard++ < 100) {
    const x = rng.int(half);
    const y = rng.int(height);
    if (used.has(y * width + x)) continue;
    used.add(y * width + x);
    cells.push([x, y]);
    // 镜像到右半边；居中的那一列没有镜像
    if (x !== width - 1 - x && cells.length < count) cells.push([width - 1 - x, y]);
  }
  return cells;
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}
