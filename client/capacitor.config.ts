import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ablaze.app',
  appName: 'Ablaze',
  webDir: 'dist',
  plugins: {
    CapacitorHttp: {
      enabled: true,  // 用原生HTTP接管fetch/XMLHttpRequest（APK无跨域限制）
    },
  },
};

export default config;
