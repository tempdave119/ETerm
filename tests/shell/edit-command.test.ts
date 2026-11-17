import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEditTarget } from '../../src/shell/edit-command.ts';

function element(tagName: string, className = '', inXterm = false): Element {
  return {
    tagName,
    classList: { contains: (name: string) => className.split(/\s+/).includes(name) },
    closest: (selector: string) => (inXterm && selector === '.xterm' ? {} : null),
  } as unknown as Element;
}

test('xterm 子树内统一按终端处理', () => {
  assert.equal(resolveEditTarget(element('TEXTAREA', 'xterm-helper-textarea', true)), 'terminal');
  assert.equal(resolveEditTarget(element('DIV', '', true)), 'terminal');
  assert.equal(resolveEditTarget(element('TEXTAREA', 'renamed-class', true)), 'terminal');
});

test('普通输入框按输入框处理', () => {
  assert.equal(resolveEditTarget(element('INPUT')), 'input');
  assert.equal(resolveEditTarget(element('TEXTAREA', 'terminal-find-input')), 'input');
});

test('焦点不在可编辑元素时按终端处理', () => {
  assert.equal(resolveEditTarget(null), 'terminal');
  assert.equal(resolveEditTarget(element('BODY')), 'terminal');
  assert.equal(resolveEditTarget(element('CANVAS', 'xterm-screen')), 'terminal');
});