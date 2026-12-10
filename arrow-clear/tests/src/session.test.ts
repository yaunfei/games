import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLevelConfig } from '../../assets/scripts/config/LevelConfig';
import { GameSession } from '../../assets/scripts/core/GameSession';
import { generateLevel } from '../../assets/scripts/core/LevelGenerator';
import { SeededRandom } from '../../assets/scripts/core/SeededRandom';
import { Level } from '../../assets/scripts/core/Types';
import { makeLevel } from './helpers';

// 3×3 棋盘，4 支箭头，步数上限 = 4 + 3 = 7（容错 3 步）：
//   (2,0)↑、(0,2)↑ 开局畅通；(0,0)→ 被 (2,0) 挡住；(0,1)↑ 被 (0,2) 挡住
const SOLUTION = [3, 2, 1, 0];
function sample(): Level {
  return makeLevel([
    [0, 0, 1],
    [2, 0, 0],
    [0, 1, 0],
    [0, 2, 0],
  ]);
}

test('成功发射消耗 1 步，连击递增', () => {
  const session = new GameSession(sample());
  assert.deepEqual(session.launch(3), { type: 'launch', arrowId: 3, combo: 1 });
  assert.deepEqual(session.launch(2), { type: 'launch', arrowId: 2, combo: 2 });
  assert.equal(session.state.stepsLeft, 5);
  assert.equal(session.state.clearedCount, 2);
  assert.equal(session.getRemaining(), 2);
});

test('被阻挡消耗 1 步，连击清零，箭头留在棋盘上', () => {
  const session = new GameSession(sample());
  session.launch(3);
  session.launch(2);
  assert.equal(session.getCombo(), 2);
  assert.deepEqual(session.launch(0), { type: 'blocked', arrowId: 0, blockerId: 1 });
  assert.equal(session.state.stepsLeft, 4);
  assert.equal(session.getCombo(), 0);
  assert.equal(session.getBlockedAttempts(), 1);
  assert.equal(session.getRemaining(), 2);
});

test('按住预览只读，不改变局面', () => {
  const session = new GameSession(sample());
  const steps = session.state.stepsLeft;
  assert.equal(session.preview(3).kind, 'clear');
  assert.equal(session.preview(2).kind, 'blocked');
  assert.equal(session.preview(0).kind, 'blocked');
  assert.equal(session.state.stepsLeft, steps);
  assert.equal(session.state.history.length, 0);
  session.launch(1);
  assert.equal(session.preview(0).kind, 'clear', '清除阻挡箭头后路径变绿');
});

test('锁链未满足时不消耗步数', () => {
  const level = sample();
  level.arrows[1].lockRequirement = 2;
  const session = new GameSession(level);
  assert.equal(session.preview(1).kind, 'locked');
  assert.deepEqual(session.launch(1), { type: 'locked', arrowId: 1, remaining: 2 });
  assert.equal(session.state.stepsLeft, level.config.stepLimit);
  assert.equal(session.getCombo(), 0);
  assert.equal(session.launch(3).type, 'launch');
  assert.deepEqual(session.launch(1), { type: 'locked', arrowId: 1, remaining: 1 });
  assert.equal(session.launch(2).type, 'launch');
  assert.equal(session.launch(1).type, 'launch');
});

test('点错次数超过容错步数就失败；加步后可以继续', () => {
  const session = new GameSession(sample());
  for (let i = 0; i < 3; i++) assert.equal(session.launch(0).type, 'blocked');
  assert.equal(session.getStatus(), 'playing', '点错 3 次后剩余步数恰好等于剩余箭头数，仍然可以通关');
  assert.equal(session.state.stepsLeft, session.getRemaining());
  assert.equal(session.launch(0).type, 'blocked');
  assert.equal(session.getStatus(), 'lost');
  assert.equal(session.stars(), 0);
  // 失败后不能再操作，也不能撤销
  assert.equal(session.launch(3).type, 'unavailable');
  assert.equal(session.undo(), false);
  session.addSteps(5);
  assert.equal(session.getStatus(), 'playing');
  assert.equal(session.state.stepsLeft, 8);
  assert.equal(session.launch(3).type, 'launch');
});

test('容错 0 步的关卡点错一次就失败', () => {
  const level = sample();
  level.config.stepLimit = level.arrows.length;
  const session = new GameSession(level);
  assert.equal(session.launch(0).type, 'blocked');
  assert.equal(session.getStatus(), 'lost');
  assert.equal(session.launch(3).type, 'unavailable');
});

test('清空所有箭头即过关，之后不能再操作', () => {
  const session = new GameSession(sample());
  assert.equal(session.getRemaining(), 4);
  for (const id of SOLUTION) assert.equal(session.launch(id).type, 'launch');
  assert.equal(session.getStatus(), 'won');
  assert.equal(session.getRemaining(), 0);
  assert.equal(session.state.stepsLeft, session.getSpare(), '每支箭头消耗 1 步，剩下的是容错步数');
  assert.equal(session.launch(0).type, 'unavailable');
  assert.equal(session.preview(0).kind, 'unavailable');
});

test('撤销：被挡的操作返还步数；成功的发射把箭头放回原位', () => {
  const level = sample();
  const session = new GameSession(level);
  session.launch(3);
  session.launch(2);
  session.launch(0); // 被挡
  assert.equal(session.state.stepsLeft, level.config.stepLimit - 3);
  assert.ok(session.undo());
  assert.equal(session.state.stepsLeft, level.config.stepLimit - 2);
  assert.equal(session.getCombo(), 2);
  assert.equal(session.getBlockedAttempts(), 0);

  assert.ok(session.undo());
  assert.equal(session.getRemaining(), 3, '撤销后箭头应放回棋盘');
  assert.equal(session.getCombo(), 1);
  assert.equal(session.state.clearedCount, 1);
  assert.equal(session.state.stepsLeft, level.config.stepLimit - 1);
  assert.ok(session.undo());
  assert.equal(session.state.clearedCount, 0);
  assert.equal(session.state.stepsLeft, level.config.stepLimit);
  assert.equal(session.undo(), false, '没有可撤销的操作时返回 false');
});

test('撤销不能在过关后使用', () => {
  const won = new GameSession(sample());
  for (const id of SOLUTION) won.launch(id);
  assert.equal(won.undo(), false);
});

test('撤销叠层发射时，下层箭头重新被压住', () => {
  const level = makeLevel([[1, 1, 0]]);
  level.arrows.push({ id: 1, x: 1, y: 1, dir: 2, stackLayer: 1 });
  level.config.arrowCount = 2;
  level.config.stepLimit = 5;
  const session = new GameSession(level);
  session.launch(0);
  assert.equal(session.topArrowAt(1, 1), 1);
  session.undo();
  assert.equal(session.topArrowAt(1, 1), 0);
});

test('星级：一次没错三星，点错少于容错步数二星，否则一星', () => {
  const three = new GameSession(sample());
  for (const id of SOLUTION) three.launch(id);
  assert.equal(three.stars(), 3);

  const two = new GameSession(sample());
  two.launch(0); // 点错 1 次
  for (const id of SOLUTION) two.launch(id);
  assert.equal(two.stars(), 2);

  const one = new GameSession(sample());
  for (let i = 0; i < 3; i++) one.launch(0); // 把容错步数全部用完
  for (const id of SOLUTION) one.launch(id);
  assert.equal(one.getStatus(), 'won');
  assert.equal(one.state.stepsLeft, 0);
  assert.equal(one.stars(), 1);

  // 容错 0 步：只要点错就失败，所以过关必然三星
  const tight = sample();
  tight.config.stepLimit = tight.arrows.length;
  const zero = new GameSession(tight);
  for (const id of SOLUTION) zero.launch(id);
  assert.equal(zero.stars(), 3);

  // 撤销过的点错不算
  const undone = new GameSession(sample());
  undone.launch(0);
  undone.undo();
  for (const id of SOLUTION) undone.launch(id);
  assert.equal(undone.stars(), 3);
});

test('提示给出的箭头当前一定可发射', () => {
  for (const id of [5, 20, 45, 70, 100]) {
    const session = new GameSession(generateLevel(getLevelConfig(id))!);
    const rng = new SeededRandom(id);
    for (let i = 0; i < 5; i++) {
      const hint = session.hint();
      assert.notEqual(hint, undefined);
      assert.equal(session.preview(hint!).kind, 'clear');
      // 随机走几步再提示
      const legal = session.validator.legalArrows(session.state);
      if (legal.length === 0) break;
      session.launch(legal[rng.int(legal.length)]);
    }
  }
});

test('任意一支可发射的箭头先发射，都一定能通关（不会走进死局）', () => {
  for (const id of [10, 30, 55, 75, 100]) {
    const level = generateLevel(getLevelConfig(id))!;
    const rng = new SeededRandom(id * 7);
    for (let round = 0; round < 100; round++) {
      const session = new GameSession(level);
      while (session.getStatus() === 'playing') {
        const legal = session.validator.legalArrows(session.state);
        assert.ok(legal.length > 0, `第 ${id} 关走到没有箭头可发射的死局`);
        assert.equal(session.launch(legal[rng.int(legal.length)]).type, 'launch');
      }
      assert.equal(session.getStatus(), 'won', `第 ${id} 关随机走法没有通关`);
      assert.equal(session.state.stepsLeft, session.getSpare());
    }
  }
});
