import { getLevelConfig } from '../../assets/scripts/config/LevelConfig';
import { assess, generateLevel } from '../../assets/scripts/core/LevelGenerator';
import { solve } from '../../assets/scripts/core/Solver';

const pad = (v: number | string, w: number) => String(v).padStart(w);
const fixed = (v: number, d = 2) => v.toFixed(d);

console.log(
  pad('id', 3) + pad('board', 8) + pad('n', 5) + pad('clear', 7) + pad('ratio', 7) +
    pad('blkD', 6) + pad('opt', 6) + pad('lock', 5) + pad('stk', 4) + pad('spare', 6) +
    pad('score', 8) + pad('band', 15) + pad('states', 7),
);

let misses = 0;
let totalTime = 0;
const scores: number[] = [];
for (let id = 1; id <= 100; id++) {
  const config = getLevelConfig(id);
  const t0 = Date.now();
  const level = generateLevel(config)!;
  const dt = Date.now() - t0;
  totalTime += dt;
  if (!level) {
    console.log(pad(id, 3) + ' 生成失败');
    misses++;
    continue;
  }
  const m = assess(level);
  const result = solve(level);
  scores.push(m.score);
  const ok =
    !!config.fixedArrows ||
    (m.initialClear >= config.minClear &&
    m.initialClear <= config.maxClear &&
    m.score >= config.minScore &&
    m.score <= config.maxScore &&
    result.solution !== null);
  if (!ok) misses++;
  console.log(
    pad(id, 3) +
      pad(config.width + 'x' + config.height + (config.holes.length ? '-' + config.holes.length : ''), 8) +
      pad(m.arrowCount, 5) +
      pad(m.initialClear + (m.initialClear < config.minClear || m.initialClear > config.maxClear ? '!' : ''), 7) +
      pad(fixed(m.initialClearRatio), 7) +
      pad(fixed(m.blockDensity), 6) +
      pad(fixed(m.avgOptions, 1), 6) +
      pad(m.lockCount + '/' + config.lockCount, 5) +
      pad(m.stackCount, 4) +
      pad(m.spareSteps, 6) +
      pad(fixed(m.score, 1) + (m.score < config.minScore || m.score > config.maxScore ? '!' : ''), 8) +
      pad(fixed(config.minScore, 0) + '-' + fixed(config.maxScore, 0), 15) +
      pad(result.solution ? result.visitedStates : 'X', 7),
  );
}
console.log(`\n未命中约束或不可解的关卡: ${misses} / 100；生成总耗时 ${totalTime} ms`);
console.log(`评分范围: ${fixed(Math.min(...scores), 1)} ~ ${fixed(Math.max(...scores), 1)}`);
