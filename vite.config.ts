import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/**
 * 生产构建注入 CSP：dev 的 HMR 需要内联脚本与 ws 连接，只在 build 阶段收紧。
 * style-src 必须留 unsafe-inline —— xterm 用内联样式算行列尺寸。
 */
function cspPlugin(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src eterm-plugin:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'eterm-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '</head>',
        `    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n  </head>`,
      );
    },
  };
}

// 渲染层根目录独立，构建产物与主进程一起进 dist/，避免在源码目录留中间文件。
export default defineConfig({
  root: fileURLToPath(new URL('./src/shell', import.meta.url)),
  base: './',
  plugins: [react(), cspPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/renderer', import.meta.url)),
    emptyOutDir: true,
  },
});
