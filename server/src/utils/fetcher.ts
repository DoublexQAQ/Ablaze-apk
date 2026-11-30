import fetch from 'node-fetch';

const BASE_URL = 'https://www.acgkkkk.com';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';

// 反机器人验证密钥（从页面 JS 中提取）
const VERIFY_KEY = new Uint8Array([0x4e, 0x3f, 0xa9, 0xc2, 0x12, 0x7d, 0x88, 0xef, 0x55, 0xaa, 0x0b, 0xcd, 0xde, 0xad, 0xbe, 0xef]);

// 生成反机器人验证 token（复现页面 JS 中的 refresh() 函数）
function generateVerifyToken(): string {
  const timestamp = Date.now().toString();
  const encoded = new TextEncoder().encode(timestamp);
  let result = '';
  for (let i = 0; i < encoded.length; i++) {
    result += String.fromCharCode(encoded[i] ^ VERIFY_KEY[i % VERIFY_KEY.length]);
  }
  return Buffer.from(result, 'binary').toString('base64');
}

// 绕过反机器人验证
async function bypassAntiBot(domain: string, verifyType: string = 'search'): Promise<boolean> {
  try {
    const token = generateVerifyToken();
    const verifyUrl = `https://${domain}/index.php/ajax/verify_check?type=${verifyType}`;
    const formData = new URLSearchParams();
    formData.append('i', token);

    const resp = await fetch(verifyUrl, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Referer': `https://${domain}/`,
        'X-Requested-With': 'XMLHttpRequest',
        'Cookie': cookieJar.get(domain) || '',
      },
      body: formData.toString(),
      signal: AbortSignal.timeout(10000),
    });

    // 保存验证成功后返回的 cookie
    const setCookie = resp.headers.get('set-cookie');
    if (setCookie) {
      const existing = cookieJar.get(domain) || '';
      const newCookies = setCookie.split(',').map(c => c.split(';')[0].trim()).join('; ');
      cookieJar.set(domain, existing ? `${existing}; ${newCookies}` : newCookies);
    }

    const body = await resp.text();
    try {
      const json = JSON.parse(body);
      return json.code === 1;
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

// 全局 Cookie 存储
const cookieJar: Map<string, string> = new Map();

export async function fetcher(path: string, retries = 3): Promise<string> {
  const url = path.startsWith('http') ? path : `${BASE_URL}${path}`;
  let lastError: Error | null = null;

  const domain = new URL(url).hostname;
  const savedCookie = cookieJar.get(domain) || '';

  for (let i = 0; i < retries; i++) {
    try {
      const headers: Record<string, string> = {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Referer': 'https://www.acgkkkk.com/',
      };
      if (savedCookie) {
        headers['Cookie'] = savedCookie;
      }

      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(15000),
        redirect: 'follow',
      });

      // 保存 Set-Cookie
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) {
        const existing = cookieJar.get(domain) || '';
        const newCookies = setCookie.split(',').map(c => c.split(';')[0].trim()).join('; ');
        cookieJar.set(domain, existing ? `${existing}; ${newCookies}` : newCookies);
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      const buffer = await res.arrayBuffer();
      const decoder = new TextDecoder('utf-8');
      const html = decoder.decode(buffer);

      // 检测反机器人验证页面，尝试自动绕过
      if (html.includes('系统安全验证') || html.includes('【ACG动漫】提醒您')) {
        console.log('Anti-bot detected, attempting bypass...');
        // 尝试绕过验证
        const bypassed = await bypassAntiBot(domain, path.includes('search') ? 'search' : 'vod');
        if (bypassed) {
          console.log('Anti-bot bypassed, retrying...');
          await new Promise((r) => setTimeout(r, 1000));
          continue; // 重试
        }
        console.log('Anti-bot bypass failed, waiting...');
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }

      return html;
    } catch (err) {
      lastError = err as Error;
      if (i < retries - 1) {
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
  }

  throw lastError || new Error(`Failed to fetch: ${path}`);
}

export function clearCookies(): void {
  cookieJar.clear();
}

