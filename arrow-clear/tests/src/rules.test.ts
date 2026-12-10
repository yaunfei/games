import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GameSession, initialStateOf } from '../../assets/scripts/core/GameSession';
import { MoveValidator } from '../../assets/scripts/core/MoveValidator';
import { ArrowData, Direction, LaunchState, Level } from '../../assets/scripts/core/Types';
import { makeLevel } from './helpers';

function evaluate(level: Level, arrowId: number, removed: number[] = [], clearedCount = 0): LaunchState {
  const state = initialStateOf(level);
  for (const id of removed) state.removed.add(id);
  state.clearedCount = clearedCount;
  return new MoveValidator(level).evaluate(state, arrowId);
}

/** 在 id 为 topId 的箭头下面压一支下层箭头 */
function addBottom(level: Level, topId: number, dir: Direction): ArrowData {
  const top = level.arrows[topId];
  const bottom: ArrowData = { id: level.arrows.length, x: top.x, y: top.y, dir, stackLayer: 1 };
  level.arrows.push(bottom);
  level.config.arrowCount = level.arrows.length;
  level.config.stepLimit = level.arrows.length + 3;
  return bottom;
}

test('路径判定：四个方向、贴边朝外、不可用格', () => {
  for (const dir of [0, 1, 2, 3] as Direction[]) {
    assert.equal(evaluate(makeLevel([[2, 2, dir]], { width: 5, height: 5 }), 0).kind, 'clear');
  }

  // 贴着左边缘朝左：路径为空，畅通
  assert.deepEqual(evaluate(makeLevel([[0, 0, 3]]), 0), { kind: 'clear', path: [] });

  // 从 (0,0) 向右：依次经过 (1,0)、(2,0)
  assert.deepEqual(evaluate(makeLevel([[0, 0, 1]]), 0), { kind: 'clear', path: [[1, 0], [2, 0]] });

  // 不可用格是空的，不阻挡箭头
  const holes = makeLevel([[0, 0, 1]], { holes: [[1, 0], [2, 0]] });
  assert.deepEqual(evaluate(holes, 0), { kind: 'clear', path: [[1, 0], [2, 0]] });
});

test('路径判定：被挡住时停在第一支阻挡箭头', () => {
  // (0,0)→ 被 (2,0) 挡住
  const level = makeLevel([
    [0, 0, 1],
    [2, 0, 0],
  ]);
  assert.deepEqual(evaluate(level, 0), { kind: 'blocked', path: [[1, 0], [2, 0]], blockerId: 1 });

  // 只看第一支：后面还有箭头也只报第一支
  const three = makeLevel([
    [0, 0, 1],
    [1, 0, 0],
    [2, 0, 0],
  ]);
  assert.deepEqual(evaluate(three, 0), { kind: 'blocked', path: [[1, 0]], blockerId: 1 });

  // 不在路径上的箭头不算阻挡
  const aside = makeLevel([
    [0, 0, 1],
    [0, 1, 0],
  ]);
  assert.equal(evaluate(aside, 0).kind, 'clear');

  // 清除阻挡箭头后畅通
  assert.equal(evaluate(level, 0, [1]).kind, 'clear');
});

test('锁链：未满足时不可发射；清除足够数量后可以发射', () => {
  const level = makeLevel([
    [0, 0, 0],
    [0, 1, 3],
    [0, 2, 3],
  ]);
  level.arrows[2].lockRequirement = 2;
  assert.deepEqual(evaluate(level, 2, [], 0), { kind: 'locked', remaining: 2 });
  assert.deepEqual(evaluate(level, 2, [], 1), { kind: 'locked', remaining: 1 });
  assert.equal(evaluate(level, 2, [], 2).kind, 'clear');
});

test('叠层：上层未清除时下层不可见、不可点', () => {
  const level = makeLevel([[1, 1, 0]]);
  addBottom(level, 0, 2);
  assert.deepEqual(evaluate(level, 1), { kind: 'unavailable' });
  assert.equal(evaluate(level, 0).kind, 'clear');

  // 上层清除后，下层出现；已清除的上层不能再点
  assert.equal(evaluate(level, 1, [0]).kind, 'clear');
  assert.deepEqual(evaluate(level, 0, [0]), { kind: 'unavailable' });
});

test('叠层：下层出现后同样遵守路径规则', () => {
  const level = makeLevel([
    [1, 1, 0],
    [1, 0, 0],
  ]);
  addBottom(level, 0, 2); // 下层朝下，被 (1,0) 挡住
  assert.deepEqual(evaluate(level, 2, [0]), { kind: 'blocked', path: [[1, 0]], blockerId: 1 });
  assert.equal(evaluate(level, 2, [0, 1]).kind, 'clear');
});

test('无效目标：空格、不存在的箭头、已清除的箭头', () => {
  const level = makeLevel([[0, 0, 0]]);
  assert.deepEqual(evaluate(level, 7), { kind: 'unavailable' });
  assert.deepEqual(evaluate(level, 0, [0]), { kind: 'unavailable' });
});

test('叠层：上层发射后下层自动出现', () => {
  const level = makeLevel([[1, 1, 0]]);
  addBottom(level, 0, 2);
  const session = new GameSession(level);
  const event = session.launch(0);
  if (event.type !== 'launch') assert.fail('上层箭头应当发射成功');
  else assert.equal(event.revealedId, 1);
  assert.equal(session.topArrowAt(1, 1), 1);
  assert.equal(session.state.stepsLeft, level.config.stepLimit - 1);
});
