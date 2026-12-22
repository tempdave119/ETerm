import test from 'node:test';
import assert from 'node:assert/strict';
import type { Terminal } from '@xterm/xterm';
import { resizeTerminal } from '../../src/shell/terminal-resize.ts';

interface ResizeCall {
  cols: number;
  rows: number;
  windowsMode: boolean | undefined;
}

function fakeTerminal(cols: number, rows: number): { term: Terminal; calls: ResizeCall[]; finalWindowsMode: () => boolean | undefined } {
  const calls: ResizeCall[] = [];
  const options: { windowsMode?: boolean } = {};
  let currentCols = cols;
  let currentRows = rows;
  const term = {
    get cols() {
      return currentCols;
    },
    get rows() {
      return currentRows;
    },
    options,
    resize(nextCols: number, nextRows: number) {
      calls.push({ cols: nextCols, rows: nextRows, windowsMode: options.windowsMode });
      currentCols = nextCols;
      currentRows = nextRows;
    },
  } as unknown as Terminal;
  return { term, calls, finalWindowsMode: () => options.windowsMode };
}

test('列宽变化先关重排，且列行同时变时分两步', () => {
  const { term, calls, finalWindowsMode } = fakeTerminal(80, 24);
  resizeTerminal(term, 40, 30);
  assert.deepEqual(calls, [
    { cols: 40, rows: 24, windowsMode: true },
    { cols: 40, rows: 30, windowsMode: false },
  ]);
  assert.equal(finalWindowsMode(), false);
});

test('只变列宽时只调一次 resize，结束后关掉内部开关', () => {
  const { term, calls, finalWindowsMode } = fakeTerminal(80, 24);
  resizeTerminal(term, 40, 24);
  assert.deepEqual(calls, [{ cols: 40, rows: 24, windowsMode: true }]);
  assert.equal(finalWindowsMode(), false);
});

test('只变行高时不进入关重排分支', () => {
  const { term, calls } = fakeTerminal(80, 24);
  resizeTerminal(term, 80, 30);
  assert.deepEqual(calls, [{ cols: 80, rows: 30, windowsMode: undefined }]);
});

test('尺寸没变不调用 resize', () => {
  const { term, calls } = fakeTerminal(80, 24);
  resizeTerminal(term, 80, 24);
  assert.equal(calls.length, 0);
});

test('resize 抛错也要恢复内部开关', () => {
  const options: { windowsMode?: boolean } = {};
  const term = {
    cols: 80,
    rows: 24,
    options,
    resize() {
      throw new Error('boom');
    },
  } as unknown as Terminal;
  assert.throws(() => resizeTerminal(term, 40, 24), /boom/);
  assert.equal(options.windowsMode, false);
});
