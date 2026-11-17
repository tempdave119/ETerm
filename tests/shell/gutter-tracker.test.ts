import test from 'node:test';
import assert from 'node:assert/strict';
import { GutterTracker } from '../../src/shell/gutter-tracker.ts';

type Input = Parameters<GutterTracker['record']>[0];

function record(tracker: GutterTracker, overrides: Partial<Input> & Pick<Input, 'endRow'>): void {
  tracker.record({ bufferLength: overrides.endRow + 1, newlines: 1, atCapacity: false, ...overrides });
}

test('折行产生的缓冲行按同一时刻记录', () => {
  const tracker = new GutterTracker();
  // 一行长内容折成 5 个缓冲行：光标推进到 4，数据里只有 1 个换行。
  record(tracker, { endRow: 4, bufferLength: 5, newlines: 1, now: 1_000 });
  for (let row = 1; row <= 4; row += 1) {
    assert.equal(tracker.timeOf(row), 1_000, `row ${row}`);
  }
});

test('分批输出时各行时间互不串行', () => {
  const tracker = new GutterTracker();
  record(tracker, { endRow: 2, bufferLength: 3, now: 1_000 });
  record(tracker, { endRow: 4, bufferLength: 5, now: 2_000 });
  assert.equal(tracker.timeOf(1), 1_000);
  assert.equal(tracker.timeOf(2), 1_000);
  assert.equal(tracker.timeOf(3), 2_000);
  assert.equal(tracker.timeOf(4), 2_000);
});

test('同一屏内的空行填充不算 scrollback 丢弃', () => {
  const tracker = new GutterTracker();
  // 初始缓冲就有一屏空行，写入两行时长度不变，不能当封顶处理。
  record(tracker, { endRow: 2, bufferLength: 27, newlines: 2, atCapacity: false, now: 1_000 });
  assert.equal(tracker.lineOf(0), 1);
  assert.equal(tracker.timeOf(1), 1_000);
  assert.equal(tracker.timeOf(2), 1_000);
});

test('原地覆盖（进度条回车）不刷新首次时间', () => {
  const tracker = new GutterTracker();
  record(tracker, { endRow: 2, bufferLength: 3, now: 1_000 });
  record(tracker, { endRow: 2, bufferLength: 3, newlines: 0, now: 2_000 });
  assert.equal(tracker.timeOf(2), 1_000);
});

test('scrollback 封顶后同一批的多行都有时间，行号继续递增', () => {
  const tracker = new GutterTracker();
  record(tracker, { endRow: 99, bufferLength: 100, now: 1_000 });
  const before = tracker.lineOf(98);
  // 封顶：缓冲总行数不变，一批写入 3 行，顶部行被挤出 3 行。
  tracker.record({ endRow: 99, bufferLength: 100, newlines: 3, atCapacity: true, now: 2_000 });
  // 旧行身份不变：它在缓冲里前移三位，逻辑行号与时间都不变。
  assert.equal(tracker.lineOf(95), before);
  assert.equal(tracker.timeOf(95), 1_000);
  // 新写入的三行都拿到新时间，末行行号比旧末行大 3。
  for (const row of [97, 98, 99]) assert.equal(tracker.timeOf(row), 2_000, `row ${row}`);
  assert.equal(tracker.lineOf(99), before + 4);
});

test('一批数据跨过 scrollback 上限时丢弃行数也计入行号', () => {
  const tracker = new GutterTracker();
  record(tracker, { endRow: 90, bufferLength: 91, now: 1_000 });
  const before = tracker.lineOf(90);
  // 缓冲从 91 涨到 100，同时挤掉 91+20-100=11 行。
  tracker.record({ endRow: 99, bufferLength: 100, newlines: 20, atCapacity: true, now: 2_000 });
  for (let row = 80; row <= 99; row += 1) assert.equal(tracker.timeOf(row), 2_000, `row ${row}`);
  assert.equal(tracker.lineOf(99), before + 20);
});

test('清屏后行号不回退', () => {
  const tracker = new GutterTracker();
  record(tracker, { endRow: 20, bufferLength: 21, now: 1_000 });
  const last = tracker.lineOf(20);
  record(tracker, { endRow: 0, bufferLength: 5, newlines: 0, now: 2_000 });
  assert.equal(tracker.lineOf(0), last + 1);
  assert.equal(tracker.timeOf(0), 2_000);
});

test('行号在同一屏内连续（每行一个缓冲行号）', () => {
  const tracker = new GutterTracker();
  record(tracker, { endRow: 10, bufferLength: 11, now: 1_000 });
  for (let row = 0; row < 10; row += 1) {
    assert.equal(tracker.lineOf(row + 1) - tracker.lineOf(row), 1);
  }
});