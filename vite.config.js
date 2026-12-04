// 红果短剧 6.7：Windows x64 发行目标前端构建配置，运行版本由 package.json 提供。
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react(), {
    name: 'development-csp',
    apply: 'serve',
    // React Refresh injects an inline preamble only in the development server.
    transformIndexHtml: html => html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
      .replace("connect-src 'self'", "connect-src 'self' ws: wss:"),
  }],
  base: './',
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist-react',
    emptyOutDir: true,
    // 渲染进程固定运行在 Electron 自带 Chromium 上。默认 target 会让 lightningcss
    // 把标准 backdrop-filter 整条删除、只留 -webkit-backdrop-filter，而 Electron 45
    // 的 Chromium 已不再把该前缀当别名，导致全部玻璃质感在发行版中失效。
    // 锁定到本项目的 Chromium 基线后，标准属性被保留，玻璃层才真正生效。
    cssTarget: 'chrome130',
  },
});
