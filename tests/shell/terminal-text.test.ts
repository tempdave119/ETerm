import test from 'node:test';
import assert from 'node:assert/strict';
import { terminalBufferToText, terminalSaveFileName } from '../../src/shell/terminal-text.ts';

test('terminal_buffer_joins_soft_wrapped_lines', () => {
  const text = terminalBufferToText([
    { text: 'line one', wrapped: false },
    { text: ' continues', wrapped: true },
    { text: 'second', wrapped: false },
  ]);
  assert.equal(text, 'line one continues\nsecond\n');
});

test('terminal_buffer_keeps_inner_blank_lines_and_trims_tail', () => {
  const text = terminalBufferToText([
    { text: 'first', wrapped: false },
    { text: '', wrapped: false },
    { text: 'last', wrapped: false },
    { text: '', wrapped: false },
    { text: '   ', wrapped: false },
  ]);
  assert.equal(text, 'first\n\nlast\n');
});

test('terminal_buffer_empty_when_only_blank_lines', () => {
  assert.equal(
    terminalBufferToText([
      { text: '', wrapped: false },
      { text: '  ', wrapped: false },
    ]),
    '',
  );
});

test('terminal_file_name_sanitizes_title_and_stamps_time', () => {
  const now = new Date(2026, 11, 24, 20, 5, 9);
  assert.equal(terminalSaveFileName('psz-ubt', now), 'psz-ubt-20261224-200509.txt');
  assert.equal(terminalSaveFileName('a/b:c*d?', now), 'a_b_c_d_-20261224-200509.txt');
  assert.equal(terminalSaveFileName('   ', now), 'terminal-20261224-200509.txt');
});
