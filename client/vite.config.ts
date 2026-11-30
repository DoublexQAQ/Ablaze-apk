import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react(), {
    name: 'start-express-server',
    configureServer(server) {
      // 自动启动 Express 后端服务器
      try {
        const { spawn } = require('child_process');
        const serverProcess = spawn('npx', ['tsx', '../server/src/index.ts'], {
          cwd: path.resolve(__dirname, '..'),
          stdio: 'inherit',
          shell: true,
        });
        serverProcess.on('error', () => {});
        server.httpServer?.once('close', () => {
          serverProcess.kill();
        });
        console.log('  🚀 Express server started on http://localhost:4000');
      } catch (e) {
        console.warn('  ⚠️  Express server not started, API will use fallback');
      }
    },
  }],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        timeout: 60000,
      },
      '/acg-proxy': {
        target: 'https://www.acgkkkk.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/acg-proxy/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://www.acgkkkk.com/');
          });
        },
      },
      // 源1 DEV 代理（nativeFetch 按 /proxy-<id> 拼接）
      '/proxy-acgkkkk': {
        target: 'https://www.acgkkkk.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy-acgkkkk/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://www.acgkkkk.com/');
          });
        },
      },
      // 多源 DEV 代理（与 nativeFetch 的 /proxy-<id> 对应）
      '/proxy-699dm': {
        target: 'https://www.699dm.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy-699dm/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://www.699dm.com/');
          });
        },
      },
      '/proxy-233dm': {
        target: 'https://cn.233dm.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy-233dm/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://cn.233dm.com/');
          });
        },
      },
      '/proxy-age985': {
        target: 'https://www.age985.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy-age985/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://www.age985.com/');
          });
        },
      },
      '/proxy-4kvms': {
        target: 'https://www.4kvms.org',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy-4kvms/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://www.4kvms.org/');
          });
        },
      },
      '/proxy-kdyy8': {
        target: 'https://www.kdyy8.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy-kdyy8/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0');
            proxyReq.setHeader('Referer', 'https://www.kdyy8.com/');
          });
        },
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
