// v1.0.3: import.meta.env.DEV 在 vite dev 为 true，vite build 为 false
// APK 中 Capacitor 也用 localhost，不能用 hostname 区分！
import { getSourceById, getSource } from './sources';

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36';
const APP_VERSION = '1.0';

const isDev = import.meta.env.DEV; // 仅 Vite dev server 为 true

export function getVersion(): string {
  try {
    const nativeVersion = (window as any)?.NativeBridge?.getVersionName?.();
    if (nativeVersion && /^\d/.test(String(nativeVersion))) return String(nativeVersion);
  } catch {}
  return APP_VERSION;
}
export function getMode(): string { return isDev ? 'DEV' : 'APK'; }

// 运行时获取 CapacitorHttp（不通过 import，避免 Vite 打包问题）
function getNativeHttp(): any {
  try {
    const win = window as any;
    // Capacitor 注入的全局插件
    if (win.Capacitor?.CapacitorHttp) return win.Capacitor.CapacitorHttp;
    if (win.Capacitor?.Plugins?.CapacitorHttp) return win.Capacitor.Plugins.CapacitorHttp;
    // 尝试动态导入（需要模块已加载）
    const mod = (window as any).CapacitorCore;
    if (mod?.CapacitorHttp) return mod.CapacitorHttp;
  } catch {}
  return null;
}

export async function fetchHTML(path: string, sourceId?: string): Promise<string> {
  const src = getSourceById(sourceId);
  const site = src.base;
  // DEV: 每个源对应一个 Vite 代理路径（/proxy-<id>）
  const url = path.startsWith('http') ? path
    : (isDev ? `/proxy-${src.id}` : site) + path;

  console.log('[Ablaze v' + APP_VERSION + '] fetchHTML:', url);

  // 桌面 Dev: Vite 代理
  if (isDev) {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'zh-CN' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  // APK: 使用 CapacitorHttp 原生 HTTP（从运行时桥接获取）
  const CapHttp = getNativeHttp();
  if (CapHttp) {
    try {
      const res = await CapHttp.get({
        url,
        headers: {
          'User-Agent': UA,
          Accept: 'text/html',
          'Accept-Language': 'zh-CN',
          Referer: site + '/',
        },
        connectTimeout: 15000,
        readTimeout: 15000,
      });
      console.log('[Ablaze v' + APP_VERSION + '] CapHttp OK:', res.status, 'len:', res.data?.length);
      if (res.status === 200 && res.data) {
        return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
      }
      throw new Error(`CapHttp status ${res.status}`);
    } catch (e: any) {
      console.error('[Ablaze v' + APP_VERSION + '] CapHttp failed:', e.message || e);
    }
  } else {
    console.warn('[Ablaze v' + APP_VERSION + '] CapacitorHttp NOT available, trying fetch...');
  }

  // 兜底: WebView fetch（可能被 CapacitorHttp 补丁接管）
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'zh-CN', Referer: site + '/' },
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`Fetch ${res.status}`);
    return res.text();
  } catch (e: any) {
    throw new Error(`请求失败(${url}): ${e.message || e}`);
  }
}

/** 请求 JSON（用于 maccms ajax 接口） */
export async function fetchJSON(path: string, sourceId?: string): Promise<any | null> {
  try {
    const text = await fetchHTML(path, sourceId);
    return JSON.parse(text);
  } catch {
    return null;
  }
}
