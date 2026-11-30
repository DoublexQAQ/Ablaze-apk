/**
 * TVBox 配置解析器
 * TVBox 结构：{ sites: [{key,name,type,api,searchable,...}], lives: [...] }
 * 只收 type=1（Apple CMS JSON 接口）且可搜索的站点
 */

export interface TVBoxSite {
  key?: string;
  name: string;
  type?: number;
  api: string;
  searchable?: number;
  ext?: unknown;
}

export interface ParsedSource {
  key: string;
  name: string;
  api: string;
  site: string;
  group: 'movie' | 'tv' | 'anime' | 'variety';
}

/** 规整 URL：去尾斜杠、去掉 ac= 查询参数（采集接口不接受预置 ac） */
function normUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let t = raw.trim();
  if (!/^https?:\/\//i.test(t)) return undefined;
  // 去掉 ?ac=list 这类预置参数
  t = t.replace(/[?#].*$/, '');
  t = t.replace(/\/+$/, '');
  // 补全 /api.php/provide/vod
  if (!/provide\/vod/i.test(t) && !/provide\/vod\//i.test(t)) {
    if (/\/api\.php$/i.test(t)) t = `${t}/provide/vod`;
  }
  return t;
}

/** 判断是不是 Apple CMS JSON 接口 */
function isAppleCms(api: string): boolean {
  // 标准形态
  if (/\/api\.php\/provide\/vod/i.test(api)) return true;
  // 部分站简化形态
  if (/\/provide\/vod/i.test(api)) return true;
  // 排除 XML / Spider / 特殊引擎
  if (/\.xml(\?|$)/i.test(api)) return false;
  if (/^(csp_|js:|py:|json:)/i.test(api)) return false;
  if (/\/(at|xml|xml)\//i.test(api)) return false;
  return false;
}

/** 从 api 推站点根 */
function siteOf(api: string): string {
  try {
    return new URL(api).origin;
  } catch {
    return '';
  }
}

/** 按名称猜分组 */
function groupOf(name: string): ParsedSource['group'] {
  const n = name || '';
  if (/动漫|番剧|动画|卡通/i.test(n)) return 'anime';
  if (/综艺|真人秀/i.test(n)) return 'variety';
  if (/剧|电视剧/i.test(n)) return 'tv';
  return 'movie';
}

/** 修正 JSON：TVBox 配置常见 // 注释、尾逗号、字符串内换行 */
export function repairJson(text: string): string {
  let s = String(text || '').trim();

  // 去 BOM
  s = s.replace(/^\uFEFF/, '');

  // 去 // 行注释（不在字符串内的）
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const n = s[i + 1];
    if (esc) { out += c; esc = false; continue; }
    if (c === '\\') { out += c; esc = true; continue; }
    if (c === '"') { inStr = !inStr; out += c; continue; }
    if (!inStr && c === '/' && n === '/') {
      // 跳到行尾
      while (i < s.length && s[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    out += c;
  }
  s = out;

  // 去尾逗号
  s = s.replace(/,(\s*[}\]])/g, '$1');

  return s;
}

/** 解析 TVBox 配置文本 → 源列表 */
export function parseTVBox(text: string): ParsedSource[] {
  let json: any;
  try {
    json = JSON.parse(repairJson(text));
  } catch {
    return [];
  }

  // 多仓：顶层是 urls 数组
  if (Array.isArray(json?.urls)) {
    return parseUrlsFormat(json.urls);
  }

  const sites: TVBoxSite[] = Array.isArray(json?.sites) ? json.sites : [];
  const out: ParsedSource[] = [];
  const seen = new Set<string>();

  for (const s of sites) {
    if (!s || typeof s !== 'object') continue;

    // 只要 type=1 或省略 type 但地址像 Apple CMS
    const type = typeof s.type === 'number' ? s.type : undefined;
    if (type !== undefined && type !== 0 && type !== 1) continue;
    if (s.searchable === 0) continue;

    const api = normUrl(s.api);
    if (!api) continue;
    if (!isAppleCms(api)) continue;
    if (seen.has(api)) continue;
    seen.add(api);

    const name = (s.name || '').trim() || siteOf(api);
    out.push({
      key: (s.key || name).replace(/[^\w\u4e00-\u9fa5]/g, '_'),
      name,
      api,
      site: siteOf(api),
      group: groupOf(name),
    });
  }

  return out;
}

/** 多仓格式：urls 里是 {url, name} 的仓库列表，需要二次拉取 */
function parseUrlsFormat(urls: any[]): ParsedSource[] {
  // 这里只返回空，由调用方决定是否递归拉
  return [];
}

/** 判断是否为多仓格式 */
export function isMultiRepo(text: string): boolean {
  try {
    const j = JSON.parse(repairJson(text));
    return Array.isArray(j?.urls);
  } catch {
    return false;
  }
}

/** 提取多仓里的子配置地址 */
export function extractRepoUrls(text: string): string[] {
  try {
    const j = JSON.parse(repairJson(text));
    if (!Array.isArray(j?.urls)) return [];
    return j.urls
      .map((u: any) => (typeof u === 'string' ? u : u?.url))
      .map((u: unknown) => normUrl(u))
      .filter((u: string | undefined): u is string => !!u);
  } catch {
    return [];
  }
}
