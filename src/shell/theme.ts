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
    background: '#1e1e1e',
    foreground: '#f5f5f7',
    cursor: '#0a84ff',
    selectionBackground: 'rgba(10, 132, 255, 0.35)',
    black: '#2a2a2c',
    red: '#ff453a',
    green: '#30d158',
    yellow: '#ffd60a',
    blue: '#0a84ff',
    magenta: '#bf5af2',
    cyan: '#64d2ff',
    white: '#d1d1d6',
    brightBlack: '#8e8e93',
    brightRed: '#ff6961',
    brightGreen: '#5be37d',
    brightYellow: '#ffe620',
    brightBlue: '#409cff',
    brightMagenta: '#da8fff',
    brightCyan: '#70d7ff',
    brightWhite: '#ffffff',
  },
  light: {
    background: '#ffffff',
    foreground: '#1d1d1f',
    cursor: '#007aff',
    selectionBackground: 'rgba(0, 122, 255, 0.22)',
    black: '#1d1d1f',
    red: '#c41a16',
    green: '#1a7f37',
    yellow: '#9a6700',
    blue: '#0066cc',
    magenta: '#a637b0',
    cyan: '#007c89',
    white: '#6e6e73',
    brightBlack: '#8e8e93',
    brightRed: '#ff3b30',
    brightGreen: '#248a3d',
    brightYellow: '#b25000',
    brightBlue: '#007aff',
    brightMagenta: '#bf5af2',
    brightCyan: '#00a6b8',
    brightWhite: '#000000',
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
