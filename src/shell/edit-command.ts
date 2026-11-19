/** 菜单里的三个编辑动作，调用方只在命中这三个值时才会进来。 */
export type EditCommand = 'edit.copy' | 'edit.paste' | 'edit.selectAll';

export type EditTarget = 'terminal' | 'input';

/**
 * 编辑命令落到谁身上：xterm 的键盘输入由内部的隐藏 textarea 承接，但选区在 canvas 上，
 * 复制 / 粘贴必须走终端自己的剪贴板通道；普通输入框则按输入框处理。
 */
export function resolveEditTarget(activeElement: Element | null): EditTarget {
  if (!activeElement) return 'terminal';
  // 整棵 .xterm 子树都算终端，不依赖具体的 textarea class 名。
  if (activeElement.closest('.xterm')) return 'terminal';
  const tag = activeElement.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return 'terminal';
  return 'input';
}

/**
 * 输入框里是否有可复制的选区。
 * number / email 一类输入框拿不到选区（selectionStart 为 null），统一按「没有」处理，
 * 避免调用方先 preventDefault 再发现无内容可复制，变成「按了没反应」。
 */
export function hasInputSelection(input: HTMLInputElement | HTMLTextAreaElement): boolean {
  return (input.selectionEnd ?? 0) > (input.selectionStart ?? 0);
}

/**
 * 输入框内的编辑动作：菜单注册 ⌘C / ⌘V 后系统粘贴不会再落到输入框，
 * 这里按选区手动读写剪贴板；insertText 会派发 input 事件，受控组件的状态照常同步。
 */
export function applyEditCommandToInput(
  command: EditCommand,
  input: HTMLInputElement | HTMLTextAreaElement,
): void {
  if (command === 'edit.selectAll') {
    input.select();
    return;
  }
  if (command === 'edit.copy') {
    if (!hasInputSelection(input)) return;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    void window.eterm.writeClipboard(input.value.slice(start, end)).then((result) => {
      // 静默失败会让「选中了却复制不了」变得无法诊断。
      if (!result.ok) console.error('复制选区到剪贴板失败', result.error);
    });
    return;
  }
  void window.eterm.readClipboard().then((result) => {
    if (!result.ok || !result.value) return;
    // 单行输入框不能带换行，否则粘贴进来的值会多出空白。
    const text = input.tagName === 'INPUT' ? result.value.replace(/[\r\n]+/g, ' ') : result.value;
    input.focus();
    document.execCommand('insertText', false, text);
  });
}