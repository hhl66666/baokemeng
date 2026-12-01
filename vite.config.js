import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { studioBridge } from './scripts/studio-bridge.mjs';

const html = file => new URL(file, import.meta.url).pathname;

export default defineConfig({
  // 桥只挂在 dev server 上（configureServer 不参与构建），产物里没有任何写盘接口。
  plugins: [vue(), studioBridge()],
  server: {
    host: '0.0.0.0',
    watch: { usePolling: true, interval: 200 },
  },
  preview: { host: '0.0.0.0' },
  build: {
    rollupOptions: {
      input: { main: html('index.html'), studio: html('studio.html') },
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
