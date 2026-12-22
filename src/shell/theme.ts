/**
 * 主题解析与应用：内置深浅两套兜底，外部主题只覆盖白名单颜色。
 * 变量挂在 html 上，切换时不重建面板；xterm 只认具体值，由这里合并调色板。
 */

import type { ITheme } from '@xterm/xterm';
import {
  UI_THEME_TOKENS,
  externalThemeId,
  type ThemeBase,
  type ThemeDefinition,
  type ThemePreference,
} from '../shared/theme.ts';

// xterm 只认具体值，不认 CSS 变量；两套调色板与 tokens.css 的深浅色保持同值。
export const TERMINAL_THEMES: Record<ThemeBase, ITheme> = {
  dark: {
    background: '#0b1118',
    foreground: '#e8f0f8',
    cursor: '#6fa8ff',
    selectionBackground: 'rgba(111, 168, 255, 0.26)',
    black: '#101923',
    red: '#ff7d91',
    green: '#58c9a0',
    yellow: '#e6b45f',
    blue: '#6fa8ff',
    magenta: '#b79cff',
    cyan: '#6bd6e8',
    white: '#c9d7e6',
    brightBlack: '#50677c',
    brightRed: '#ff9cac',
    brightGreen: '#7dddb9',
    brightYellow: '#f2c97d',
    brightBlue: '#93beff',
    brightMagenta: '#cdb7ff',
    brightCyan: '#8ce3f1',
    brightWhite: '#f4f9ff',
  },
  light: {
    background: '#f4f7fa',
    foreground: '#142232',
    cursor: '#1b5fd1',
    selectionBackground: 'rgba(27, 95, 209, 0.18)',
    black: '#142232',
    red: '#bf3548',
    green: '#0c7a5e',
    yellow: '#96600a',
    blue: '#1b5fd1',
    magenta: '#7b3fb0',
    cyan: '#0b7289',
    white: '#5b6c7e',
    brightBlack: '#7d8fa1',
    brightRed: '#d94c60',
    brightGreen: '#169a78',
    brightYellow: '#b1770f',
    brightBlue: '#3576dd',
    brightMagenta: '#9558c4',
    brightCyan: '#1389a3',
    brightWhite: '#101d2c',
  },
};

export interface ResolvedTheme {
  base: ThemeBase;
  definition: ThemeDefinition | null;
  /** 选中的外部主题文件缺失；界面仍按系统主题显示。 */
  missing: boolean;
}

export function resolveTheme(
  preference: ThemePreference,
  systemTheme: ThemeBase,
  themes: ThemeDefinition[],
): ResolvedTheme {
  if (preference === 'dark' || preference === 'light') {
    return { base: preference, definition: null, missing: false };
  }
  if (preference === 'system') {
    return { base: systemTheme, definition: null, missing: false };
  }

  const id = externalThemeId(preference);
  const definition = id ? (themes.find((theme) => theme.id === id) ?? null) : null;
  if (definition) return { base: definition.base, definition, missing: false };
  return { base: systemTheme, definition: null, missing: true };
}

export function terminalThemeFor(base: ThemeBase, definition: ThemeDefinition | null): ITheme {
  return { ...TERMINAL_THEMES[base], ...(definition?.terminal ?? {}) };
}

/** 切换主题先清空上一份外部覆盖，再写入当前主题提供的颜色。 */
export function applyUiTheme(base: ThemeBase, definition: ThemeDefinition | null): void {
  const root = document.documentElement;
  root.dataset.theme = base;
  for (const token of UI_THEME_TOKENS) root.style.removeProperty(token);
  if (!definition) return;
  for (const [token, value] of Object.entries(definition.ui)) {
    root.style.setProperty(token, value);
  }
}
