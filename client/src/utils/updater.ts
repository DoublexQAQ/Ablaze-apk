// 版本更新检查：读取 GitHub Releases，检测新版本；用国内镜像下载（GitHub 可能无法直接访问）
import { getVersion, getMode } from './nativeFetch';

const REPO = 'DoublexQAQ/Ablaze-apk';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
// API 请求镜像（GitHub API 直连在部分地区不可用，镜像优先）
const API_MIRRORS = [
  `https://gh-proxy.com/${API}`,
  `https://ghfast.top/${API}`,
  `https://ghproxy.net/${API}`,
];
// 国内下载加速镜像（按优先级）
const MIRRORS = [
  'https://gh-proxy.com/',
  'https://ghfast.top/',
  'https://ghproxy.net/',
];

export interface UpdateCheckResult {
  ok: boolean;
  error?: string;
  hasUpdate: boolean;
  latestVersion?: string;
  tag?: string;
  notes?: string;
  downloadUrl?: string;
  mirrorUrls?: string[];
}

function parseVersion(v: string): number[] {
  return String(v || '')
    .replace(/^v/i, '')
    .split(/[.\-_]/)
    .map((n) => parseInt(n, 10) || 0);
}

/** 只有最新版严格高于当前版才提示更新；相同或更低都视为已是最新。 */
function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

/** 把 GitHub 下载地址转成镜像地址；非 GitHub 地址原样返回。 */
function mirrorDownloadUrl(url: string): string[] {
  if (!/^https:\/\/github\.com\//i.test(url)) return [url];
  return MIRRORS.map((m) => m + url);
}

// APK 用 NativeHttp 桥请求（绕过 CORS）。单请求回调 + 超时，避免 UI 一直停在“检查中”。
function nativeHttpJson(url: string, timeoutMs = 20000): Promise<any> {
  return new Promise((resolve, reject) => {
    const cid = 'u' + Date.now() + Math.random().toString(36).slice(2, 10);
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      if ((window as any).__nativeHttpCallback === wrapper) {
        (window as any).__nativeHttpCallback = null;
      }
      reject(new Error('请求超时'));
    }, timeoutMs);
    const wrapper = (id: string, r: any) => {
      if (id !== cid || settled) return;
      settled = true;
      window.clearTimeout(timer);
      (window as any).__nativeHttpCallback = null;
      if (!r || r.error) reject(new Error(r?.error || '请求失败'));
      else if (r.status >= 400) reject(new Error('HTTP ' + r.status));
      else {
        try {
          let text = '{}';
          if (r.body) {
            const binary = atob(r.body);
            const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
            text = new TextDecoder('utf-8').decode(bytes);
          }
          resolve(JSON.parse(text));
        } catch (e) {
          reject(e instanceof Error ? e : new Error('响应解析失败'));
        }
      }
    };
    (window as any).__nativeHttpCallback = wrapper;
    const nh = (window as any).NativeHttp;
    if (!nh?.request) {
      window.clearTimeout(timer);
      reject(new Error('NativeHttp 不可用'));
      return;
    }
    nh.request('GET', url, JSON.stringify({ Accept: 'application/vnd.github+json' }), '', cid);
  });
}

function fetchWithTimeout(url: string, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const current = getVersion();
  let json: any = null;
  let lastError = '';
  const inApk = getMode() === 'APK';
  const urls = inApk ? [...API_MIRRORS, API] : [API];
  for (const url of urls) {
    try {
      json = inApk ? await nativeHttpJson(url, 12000) : await (await fetchWithTimeout(url)).json();
      if (json && json.tag_name) {
        console.log('[Ablaze] update check api ok', JSON.stringify({ url, tag: json.tag_name }));
        break;
      }
    } catch (e: any) {
      lastError = e?.message || String(e);
      console.warn('[Ablaze] update check api failed', JSON.stringify({ url, error: lastError }));
    }
  }
  if (!json || !json.tag_name) {
    return { ok: false, hasUpdate: false, error: lastError || 'GitHub 接口无响应' };
  }
  try {
    const tag = json.tag_name || '';
    const latestVersion = tag.replace(/^v/i, '');
    let assetUrl = '';
    const assets = json.assets || [];
    const apk = assets.find((a: any) => /\.apk$/i.test(a.name || ''));
    if (apk) assetUrl = apk.browser_download_url;
    if (!assetUrl) {
      assetUrl = `https://github.com/${REPO}/releases/download/${tag}/Ablaze-v${latestVersion}-debug.apk`;
    }
    const hasUpdate = isNewer(latestVersion, current);
    console.log('[Ablaze] update check result', JSON.stringify({ current, latest: latestVersion, hasUpdate, tag }));
    return {
      ok: true,
      hasUpdate,
      latestVersion,
      tag,
      notes: String(json.body || '').substring(0, 500),
      downloadUrl: assetUrl,
      mirrorUrls: mirrorDownloadUrl(assetUrl),
    };
  } catch (e: any) {
    return { ok: false, hasUpdate: false, error: e?.message || '版本信息解析失败' };
  }
}

/** 打开系统浏览器下载（优先镜像，国内可访问） */
export function openDownload(url: string): void {
  try {
    window.open(url, '_system');
  } catch {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.click();
  }
}
