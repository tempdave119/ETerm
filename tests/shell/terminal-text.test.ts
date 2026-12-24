import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatGutterPrefix,
  terminalBufferToText,
  terminalSaveFileName,
  terminalSelectionToText,
} from '../../src/shell/terminal-text.ts';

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


test('terminal_gutter_prefix_formats_time_line_and_wrapped_blank', () => {
  const at = new Date(2026, 11, 24, 21, 22, 57).getTime();
  assert.equal(
    formatGutterPrefix(at, 7, { showTimestamps: true, showLineNumbers: true }),
    '[21:22:57] 7 ',
  );
  assert.equal(
    formatGutterPrefix(null, 8, { showTimestamps: true, showLineNumbers: true }),
    '           8 ',
  );
  assert.equal(formatGutterPrefix(null, null, { showTimestamps: true, showLineNumbers: true }), '');
  assert.equal(formatGutterPrefix(at, 7, { showTimestamps: false, showLineNumbers: true }), '7 ');
  assert.equal(formatGutterPrefix(at, 7, { showTimestamps: false, showLineNumbers: false }), '');
});

test('terminal_buffer_export_includes_gutter_columns_per_row', () => {
  const t1 = new Date(2026, 11, 24, 21, 22, 57).getTime();
  const t2 = new Date(2026, 11, 24, 21, 23, 1).getTime();
  const lines = [
    { text: 'Last login: Wed Dec 23', wrapped: false, time: t1, line: 1 },
    { text: 'root@ubt:~# ls', wrapped: false, time: t1, line: 2 },
    { text: '', wrapped: false, time: null, line: null },
    { text: 'panel-v2.6.0-linux-amd64', wrapped: false, time: t2, line: 3 },
    { text: '', wrapped: false, time: null, line: null },
  ];
  const text = terminalBufferToText(lines, { showTimestamps: true, showLineNumbers: true });
  assert.equal(
    text,
    '[21:22:57] 1 Last login: Wed Dec 23\n[21:22:57] 2 root@ubt:~# ls\n\n[21:23:01] 3 panel-v2.6.0-linux-amd64\n',
  );
  const onlyLine = terminalBufferToText(lines, { showTimestamps: false, showLineNumbers: true });
  assert.equal(
    onlyLine,
    '1 Last login: Wed Dec 23\n2 root@ubt:~# ls\n\n3 panel-v2.6.0-linux-amd64\n',
  );
});

test('terminal_selection_text_adds_gutter_prefix_and_clips_columns', () => {
  const t1 = new Date(2026, 11, 24, 21, 22, 57).getTime();
  const lines = [
    { text: 'root@ubt:~# ls', wrapped: false, time: t1, line: 1 },
    { text: 'panel-linux', wrapped: false, time: t1, line: 2 },
  ];
  const text = terminalSelectionToText(
    lines,
    { x: 0, y: 0 },
    { x: 11, y: 1 },
    { showTimestamps: true, showLineNumbers: true },
  );
  assert.equal(text, '[21:22:57] 1 root@ubt:~# ls\n[21:22:57] 2 panel-linux');
  const partial = terminalSelectionToText(
    lines,
    { x: 12, y: 0 },
    { x: 14, y: 0 },
    { showTimestamps: true, showLineNumbers: true },
  );
  assert.equal(partial, '[21:22:57] 1 ls');
});
