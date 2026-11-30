import type { CmsSource } from './types.js';

/**
 * 采集站清单。全部为 Apple CMS 标准接口：
 *   搜索  {api}?ac=videolist&wd=关键词&pg=页码
 *   详情  {api}?ac=videolist&ids=vod_id
 *   列表  {api}?ac=videolist&t=type_id&pg=页码
 *   分类  {api}?ac=list
 * 换源只需改这张表，逻辑不动。
 *
 * 2026-11 实测（扫了 20 个候选源，只有这 2 个真能拉分片）：
 *   ffzy / ffzy5  → ffm3u8 线路稳定可播，分辨率 608p~1280p 视片源而定
 *   wujin         → 分片域 TLS 后挂死，全线路 0/6
 *   bdzy          → 分片是 JPEG 占位图，全线路 0/6
 *   其余 18 个候选源（lziapi/dyttzy/1080zyku/ukuapi/tiankong/heimuer/
 *   hongniuzy/baiwanzy/maotaizy/wolong/ikun/bfzy…）全部连不上或分片全挂。
 */
export const CMS_SOURCES: CmsSource[] = [
  {
    key: 'ffzy',
    name: '非凡资源',
    api: 'https://api.ffzyapi.com/api.php/provide/vod',
    site: 'https://www.ffzyapi.com',
    group: 'movie',
    priority: 10,
  },
  {
    key: 'ffzy5',
    name: '非凡备用',
    api: 'https://ffzy5.tv/api.php/provide/vod',
    site: 'https://ffzy5.tv',
    group: 'movie',
    priority: 9,
  },
  {
    key: 'lzizy',
    name: '量子资源',
    api: 'https://lzizy1.com/api.php/provide/vod',
    site: 'https://lzizy1.com',
    group: 'movie',
    priority: 8,
  },
  {
    key: 'wujin',
    name: '无尽资源',
    api: 'https://api.wujinapi.com/api.php/provide/vod',
    site: 'https://www.wujinapi.com',
    group: 'tv',
    priority: 1,
    deprioritized: true,
  },
  {
    key: 'bdzy',
    name: '百度资源',
    api: 'https://api.apibdzy.com/api.php/provide/vod',
    site: 'https://www.apibdzy.com',
    group: 'anime',
    priority: 1,
    deprioritized: true,
  },
];

export function findSource(key?: string): CmsSource {
  if (key) {
    const hit = CMS_SOURCES.find((s) => s.key === key);
    if (hit) return hit;
  }
  return CMS_SOURCES[0];
}

/** 用户可能填自己的采集接口：支持 source=custom:<url> 或 env 里的 DEFAULT_CMS_SOURCES */
export function resolveSource(key?: string): CmsSource | undefined {
  if (!key) return CMS_SOURCES[0];
  const hit = CMS_SOURCES.find((s) => s.key === key);
  if (hit) return hit;
  if (key.startsWith('http')) {
    try {
      const u = new URL(key);
      return { key, name: u.hostname, api: key.replace(/\/+$/, ''), site: u.origin, group: 'movie' };
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** 部署者可通过 DEFAULT_CMS_SOURCES 追加源：[{"name":"x","api":"https://x/api.php/provide/vod"}] */
export function envSources(): CmsSource[] {
  const raw = process.env.DEFAULT_CMS_SOURCES;
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: CmsSource[] = [];
    parsed.forEach((it: unknown, i: number) => {
      if (!it || typeof it !== 'object') return;
      const rec = it as Record<string, unknown>;
      const api = String(rec.api ?? rec.url ?? '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\//.test(api)) return;
      const g = String(rec.group);
      out.push({
        key: `env_${i}`,
        name: String(rec.name ?? `自建源${i + 1}`),
        api,
        site: typeof rec.site === 'string' ? rec.site : undefined,
        group: (['movie', 'tv', 'anime', 'variety'].includes(g) ? g : 'movie') as CmsSource['group'],
        adult: rec.adult === true,
      });
    });
    return out;
  } catch {
    return [];
  }
}

export function allSources(): CmsSource[] {
  return [...CMS_SOURCES, ...envSources()];
}
