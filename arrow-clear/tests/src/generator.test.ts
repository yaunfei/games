import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLevelConfig, LEVEL_COUNT, spareForLevel } from '../../assets/scripts/config/LevelConfig';
import { GameSession } from '../../assets/scripts/core/GameSession';
import { assess, generateLevel } from '../../assets/scripts/core/LevelGenerator';
import { SeededRandom } from '../../assets/scripts/core/SeededRandom';
import { solve } from '../../assets/scripts/core/Solver';
import { Level, LevelConfig } from '../../assets/scripts/core/Types';

const levels: Level[] = [];
for (let id = 1; id <= LEVEL_COUNT; id++) {
  const level = generateLevel(getLevelConfig(id));
  assert.ok(level, `第 ${id} 关生成失败`);
  levels.push(level!);
}

test('100 关全部可解，求解步数不超过步数上限', () => {
  for (const level of levels) {
    const result = solve(level);
    assert.ok(result.solution, `第 ${level.config.id} 关无解`);
    assert.equal(result.solution!.length, level.arrows.length, `第 ${level.config.id} 关没有清空`);
    assert.ok(result.solution!.length <= level.config.stepLimit, `第 ${level.config.id} 关超出步数`);
  }
});

test('生成器给出的解法合法：按顺序发射，每一支都成功', () => {
  for (const level of levels) {
    const session = new GameSession(level);
    assert.deepEqual(level.solution.slice().sort((a, b) => a - b), level.arrows.map((a) => a.id).sort((a, b) => a - b));
    for (const id of level.solution) {
      const event = session.launch(id);
      assert.equal(event.type, 'launch', `第 ${level.config.id} 关解法第 ${id} 步失败: ${event.type}`);
    }
    assert.equal(session.getStatus(), 'won');
    assert.equal(session.state.stepsLeft, spareForLevel(level.config.id), '按解法走完剩下的步数 = 容错步数');
  }
});

test('同一份参数重复生成，结果完全一致', () => {
  for (const level of levels) {
    assert.deepEqual(generateLevel(level.config), level, `第 ${level.config.id} 关不确定`);
  }
});

test('生成关卡满足约束：开局可发射数量在区间内，锁链和叠层不超过配置', () => {
  for (const level of levels) {
    const c = level.config;
    if (c.fixedArrows) continue;
    const m = assess(level);
    assert.ok(m.initialClear >= c.minClear, `第 ${c.id} 关开局可发射箭头过少: ${m.initialClear}`);
    assert.ok(m.initialClear <= c.maxClear, `第 ${c.id} 关开局可发射箭头过多: ${m.initialClear}`);
    // 箭头数取整后，小棋盘的比例会略高于配置上限（例如 8 支箭里 3 支畅通 = 37.5%）
    assert.ok(m.initialClearRatio <= 0.4, `第 ${c.id} 关开局可发射比例过高: ${m.initialClearRatio}`);
    assert.ok(m.score >= c.minScore && m.score <= c.maxScore, `第 ${c.id} 关难度评分 ${m.score} 不在区间内`);
    assert.equal(m.stackCount, c.stackCount, `第 ${c.id} 关叠层数量不符`);
    assert.ok(m.lockCount <= c.lockCount, `第 ${c.id} 关锁链数量超过配置`);
  }
});

test('每章都实际出现了对应机制', () => {
  const hasLocks = (from: number, to: number) => levels.slice(from - 1, to).some((l) => l.arrows.some((a) => a.lockRequirement));
  const hasStacks = (from: number, to: number) => levels.slice(from - 1, to).some((l) => l.arrows.some((a) => a.stackLayer === 1));
  assert.ok(!hasLocks(1, 40) && hasLocks(41, 60) && !hasStacks(1, 60));
  assert.ok(hasStacks(61, 80) && !hasLocks(61, 80));
  assert.ok(hasLocks(81, 100) && hasStacks(81, 100));
});

test('箭头数全程只增不减；步数上限 = 箭头数 + 容错步数', () => {
  let previous = 0;
  for (const level of levels) {
    const n = level.arrows.length;
    assert.ok(n >= previous, `第 ${level.config.id} 关箭头数比上一关少`);
    previous = n;
    assert.equal(level.config.arrowCount, n);
    assert.equal(level.config.stepLimit, n + spareForLevel(level.config.id));
  }
});

test('前 3 关是手工教学关，布局符合教学目标', () => {
  assert.equal(levels[0].arrows.length, 1);
  // 第 2 关：两支箭，一支挡住另一支，开局只有一支可发射
  assert.equal(levels[1].arrows.length, 2);
  assert.equal(assess(levels[1]).initialClear, 1);
  // 第 3 关：四支箭，开局只有一支可发射
  assert.equal(assess(levels[2]).initialClear, 1);
  for (const level of levels.slice(0, 3)) assert.ok(level.config.hint);
});

test('10,000 组随机参数全部生成成功且可解', () => {
  const rng = new SeededRandom(20261210);
  for (let i = 0; i < 10000; i++) {
    const width = 2 + rng.int(8);
    const height = 2 + rng.int(8);
    const holes: Array<[number, number]> = [];
    const holeMax = Math.floor(width * height * 0.2);
    for (let k = rng.int(holeMax + 1); k > 0; k--) holes.push([rng.int(width), rng.int(height)]);
    const usable = width * height - new Set(holes.map(([x, y]) => y * width + x)).size;
    // 先定占用的格子数，叠层数量不能超过格子数
    const cellCount = 1 + rng.int(usable);
    const stackCount = rng.int(Math.floor(cellCount / 2) + 1);
    const arrowCount = cellCount + stackCount;
    const config: LevelConfig = {
      id: 1000 + i,
      seed: rng.next() * 4294967296 >>> 0,
      generatorVersion: 0,
      width,
      height,
      arrowCount,
      stepLimit: arrowCount,
      holes,
      lockCount: rng.int(Math.floor(arrowCount / 3) + 1),
      stackCount,
      minClear: 1,
      maxClear: arrowCount,
      minScore: 0,
      maxScore: 100000,
    };
    const level = generateLevel(config);
    assert.ok(level, `参数 ${i} 生成失败`);
    // 每支箭头都在棋盘内的可用格上，同一格最多上层、下层各一支
    const seen = new Set<string>();
    for (const a of level!.arrows) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x < width && a.y < height);
      const key = a.y * width + a.x + ':' + (a.stackLayer ?? 0);
      assert.ok(!seen.has(key), `参数 ${i}: 同一格同一层出现两支箭头`);
      seen.add(key);
    }
    const result = solve(level!);
    assert.ok(result.solution, `参数 ${i} 不可解`);
    assert.equal(result.solution!.length, arrowCount);
  }
});
