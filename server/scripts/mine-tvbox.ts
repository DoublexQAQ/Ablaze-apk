/**
 * TVBox 源批量挖掘 + 探活
 * 1. 拉若干公开 TVBox 配置（多仓/单仓）
 * 2. 抽出全部 Apple CMS 站点
 * 3. 逐个探活（搜索 + 分片真伪）
 * 4. 输出可用清单，可直接灌进 sources.ts
 */
import { parseTVBox, extractRepoUrls, isMultiRepo, type ParsedSource } from '../src/cms/tvbox.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

// 公开 TVBox 多仓/单仓配置（社区广泛流传的地址）
const REPOS = [
  'http://tvbox.86886.wang/api.json',
  'https://tvbox.cainisi.cf/Tbox.json',
  'https://raw.liucn.cc/box/m.json',
  'https://cdn.jsdelivr.net/gh/gaotianliuyun/gao@master/tvbox/json/index.json',
  'https://ghproxy.net/https://raw.githubusercontent.com/gaotianliuyun/gao/master/tvbox/json/index.json',
  'https://raw.githubusercontent.com/gaotianliuyun/gao/master/tvbox/json/index.json',
  'https://cdn.jsdelivr.net/gh/gaotianliuyun/gao@master/js/json/index.json',
  'https://cdn.jsdelivr.net/gh/yw88075/tvbox@main/XYQ.json',
  'https://cdn.jsdelivr.net/gh/yw88075/tvbox@main/demo.json',
  'https://cdn.jsdelivr.net/gh/Putalone/Collect@main/TVBox.json',
  'https://cdn.jsdelivr.net/gh/q215613905/TVBoxOSC@master/api.json',
  'https://cdn.jsdelivr.net/gh/FongMi/CatVodSpider@main/json/config.json',
  'https://cdn.jsdelivr.net/gh/xiaoyaDev/xiaoya-alist@main/tvbox/config.json',
  'https://cdn.jsdelivr.net/gh/vpei/tvbox@main/config.json',
  'https://cdn.jsdelivr.net/gh/lm317379829/PyramidStore@main/pyramid.json',
  'https://cdn.jsdelivr.net/gh/yaney01/Yaney01@main/api.json',
  'https://cdn.jsdelivr.net/gh/hafrey1/LunaTV-config@main/config.json',
  'https://cdn.jsdelivr.net/gh/hafrey1/LunaTV-config@main/luna-config.json',
  'https://cdn.jsdelivr.net/gh/wahengchang/tvbox@main/tvbox.json',
  'https://cdn.jsdelivr.net/gh/n3rdx/tvbox-config@main/config.json',
];

async function fetchText(url: string, ms = 12000): Promise<string | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, Accept: '*/*' },
      redirect: 'follow',
    });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function getJson(url: string, ms = 10000): Promise<any | null> {
  const t = await fetchText(url, ms);
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

function segOk(buf: Buffer): boolean {
  if (!buf || buf.length < 500) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50) return false;
  if (buf[0] === 0x47) return true;
  const box = buf.subarray(4, 8).toString('ascii');
  return ['ftyp', 'styp', 'moof', 'sidx'].includes(box);
}

async function fetchBuf(url: string, ms = 10000, ref?: string): Promise<Buffer | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, ...(ref ? { Referer: ref } : {}) },
      redirect: 'follow',
    });
    if (!r.ok) return null;
    return Buffer.from(await r.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** 探活一个源：搜索 + 分片真伪 */
async function probe(src: ParsedSource): Promise<{ ok: boolean; maxH: number; segMs: number; why?: string }> {
  const titles = ['庆余年', '狂飙', '三体'];
  let maxH = 0;
  let segMs = 0;
  let good = 0;

  for (const title of titles) {
    const api = `${src.api}${src.api.includes('?') ? '&' : '?'}ac=videolist&wd=${encodeURIComponent(title)}`;
    const buf = await fetchBuf(api, 8000, src.site + '/');
    if (!buf) continue;
    let j: any;
    try { j = JSON.parse(buf.toString('utf8')); } catch { continue; }
    const vod = j.list?.[0];
    if (!vod) continue;

    const groups = String(vod.vod_play_url || '').split('$$$');
    let master = '';
    for (const g of groups) {
      const eps = g.split('#').map((s) => { const i = s.indexOf('$'); return i >= 0 ? s.slice(i + 1).trim() : ''; });
      const hit = eps.find((u) => u.includes('.m3u8'));
      if (hit) { master = hit; break; }
    }
    if (!master) continue;

    const mb = await fetchBuf(master, 8000, src.site + '/');
    if (!mb) continue;
    const mt = mb.toString('utf8');
    if (!mt.includes('#EXTM3U')) continue;

    for (const line of mt.split('\n')) {
      const r2 = line.match(/RESOLUTION=\d+x(\d+)/);
      if (r2) maxH = Math.max(maxH, Number(r2[1]));
    }

    const base = master.slice(0, master.lastIndexOf('/') + 1);
    const nc = mt.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    let mediaUrl = master;
    let body = mt;
    if (nc[0]?.includes('.m3u8')) {
      mediaUrl = nc[0].startsWith('http') ? nc[0] : base + nc[0];
      const r3 = await fetchBuf(mediaUrl, 8000, src.site + '/');
      if (!r3) continue;
      body = r3.toString('utf8');
    }
    const mbase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
    const seg = body.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))[0];
    if (!seg) continue;
    const su = seg.startsWith('http') ? seg : mbase + seg;

    const t0 = Date.now();
    const sg = await fetchBuf(su, 12000, src.site + '/');
    if (sg && segOk(sg.buf ?? sg)) {
      good++;
      segMs = Date.now() - t0;
    }
  }

  return { ok: good > 0, maxH, segMs, why: good === 0 ? '分片全挂' : undefined };
}

(async () => {
  console.log('=== 阶段 1：拉取 TVBox 配置 ===\n');
  const allSources: ParsedSource[] = [];
  const seenApi = new Set<string>();
  const repoConfigs: string[] = [];

  for (const repo of REPOS) {
    const txt = await fetchText(repo);
    if (!txt) { console.log(`  ✗ ${repo.slice(0, 60)}`); continue; }

    if (isMultiRepo(txt)) {
      const subs = extractRepoUrls(txt);
      console.log(`  📦 ${repo.slice(0, 55)} → 多仓 ${subs.length} 个子配置`);
      for (const s of subs) {
        const st = await fetchText(s, 10000);
        if (st) repoConfigs.push(st);
      }
    } else {
      repoConfigs.push(txt);
      console.log(`  ✓ ${repo.slice(0, 60)}`);
    }
  }

  for (const cfg of repoConfigs) {
    const list = parseTVBox(cfg);
    for (const s of list) {
      if (seenApi.has(s.api)) continue;
      seenApi.add(s.api);
      allSources.push(s);
    }
  }

  console.log(`\n抽取到去重 Apple CMS 源: ${allSources.length} 个\n`);

  console.log('=== 阶段 2：批量探活（可能较慢）===\n');
  const alive: (ParsedSource & { maxH: number; segMs: number })[] = [];

  // 并发 6 个一批
  const CONC = 6;
  for (let i = 0; i < allSources.length; i += CONC) {
    const batch = allSources.slice(i, i + CONC);
    const res = await Promise.all(batch.map(async (s) => ({ s, r: await probe(s) })));
    for (const { s, r } of res) {
      if (r.ok) {
        alive.push({ ...s, maxH: r.maxH, segMs: r.segMs });
        console.log(`  ✅ ${s.name.padEnd(16)} ${String(r.maxH).padStart(4)}p ${r.segMs}ms  ${s.api}`);
      }
    }
    process.stdout.write(`\r  进度 ${Math.min(i + CONC, allSources.length)}/${allSources.length}  可用 ${alive.length}   `);
  }

  console.log(`\n\n${'='.repeat(70)}`);
  console.log(`探活完成：${alive.length}/${allSources.length} 可用`);
  console.log('='.repeat(70));

  alive.sort((a, b) => b.maxH - a.maxH || a.segMs - b.segMs);
  const out = alive.map((s, i) => ({
    key: `tb${i + 1}`,
    name: s.name,
    api: s.api,
    site: s.site,
    group: s.group,
    maxH: s.maxH,
    segMs: s.segMs,
  }));

  const fs = await import('node:fs');
  fs.writeFileSync('tvbox-alive.json', JSON.stringify(out, null, 2));

  console.log('\n可用于 sources.ts 的条目：\n');
  console.log('export const CMS_SOURCES: CmsSource[] = [');
  for (const s of out.slice(0, 30)) {
    console.log(`  { key: '${s.key}', name: '${s.name.replace(/'/g, '')}', api: '${s.api}', site: '${s.site}', group: '${s.group}', priority: ${s.maxH >= 1080 ? 8 : 5} },`);
  }
  console.log('];');
  console.log('\n明细 → tvbox-alive.json');
})();
