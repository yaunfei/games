import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TouchFlow } from '../../assets/scripts/core/TouchFlow';

test('按住在原箭头上松手：发射', () => {
  const flow = new TouchFlow();
  flow.begin(5, 1000);
  assert.equal(flow.isPressing, true);
  assert.equal(flow.arrowId, 5);
  flow.move(true);
  assert.equal(flow.isOutside, false);
  assert.deepEqual(flow.end(true, 1400), { action: 'launch', arrowId: 5, delayMs: 0 });
  assert.equal(flow.isPressing, false);
});

test('快速点击：预览至少显示 MIN_PREVIEW_MS 再发射', () => {
  const flow = new TouchFlow();
  flow.begin(2, 1000);
  const result = flow.end(true, 1030);
  assert.deepEqual(result, { action: 'launch', arrowId: 2, delayMs: TouchFlow.MIN_PREVIEW_MS - 30 });
  assert.ok(TouchFlow.MIN_PREVIEW_MS > 0);
});

test('滑出后松手：取消，不发射', () => {
  const flow = new TouchFlow();
  flow.begin(2, 1000);
  flow.move(false);
  assert.equal(flow.isOutside, true);
  assert.deepEqual(flow.end(false, 1300), { action: 'none' });
  assert.equal(flow.isPressing, false);
});

test('滑出后又滑回原箭头：仍然可以发射', () => {
  const flow = new TouchFlow();
  flow.begin(2, 1000);
  flow.move(false);
  flow.move(true);
  assert.equal(flow.isOutside, false);
  assert.deepEqual(flow.end(true, 1500), { action: 'launch', arrowId: 2, delayMs: 0 });
});

test('在原箭头上松手但状态标记为滑出：不发射', () => {
  const flow = new TouchFlow();
  flow.begin(2, 1000);
  flow.move(false);
  flow.move(true);
  flow.end(false, 1200);
  assert.equal(flow.isPressing, false);
});

test('系统打断：取消本次操作', () => {
  const flow = new TouchFlow();
  flow.begin(2, 1000);
  flow.abort();
  assert.equal(flow.isPressing, false);
  assert.deepEqual(flow.end(true, 1200), { action: 'none' });
});

test('没有按下时的移动和松手都不产生操作', () => {
  const flow = new TouchFlow();
  flow.move(true);
  assert.equal(flow.isOutside, false);
  assert.deepEqual(flow.end(true, 0), { action: 'none' });
});
