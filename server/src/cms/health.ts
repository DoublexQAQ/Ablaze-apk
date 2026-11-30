/**
 * 源健康度 + 跨源替代。
 *
 * 实测：wujin / bdzy 当前是坏的（wujin 分片域挂死，bdzy 给假 JPEG），
 * ffzy / ffzy5 稳定。这里做两件事：
 *  1. 记住每个源最近的成败，坏的排后面（但不永久剔除，源站随时会修）
 *  2. 一条片在某个源里所有线路都坏时，去别的源找同名片顶上
 */
import type { CmsSource, CmsVod } from './types.js';
import { allSources } from './sources.js';
import { cmsSearch, cmsDetail, parsePlaylists } from './client.js';
import { probeAllLines, type ProbedLine } from './probe.js';

// ───────────── 源健康度 ─────────────

interface HealthRec {
  ok: number;
  fail: number;
  /** 连续失败次数 */
  streak: number;
  /** 连续阈值后进入冷却 */
  cooldownUntil: number;
  lastMs: number;
  lastErr?: string;
}

const health = new Map<string, HealthRec>();

const FAIL_THRESHOLD = Number(process.env.SRC_FAIL_THRESHOLD || 2);
const COOLDOWN_MS = Number(process.env.SRC_COOLDOWN_MS || 30 * 60_000);

function rec(key: string): HealthRec {
  let r = health.get(key);
  if (!r) {
    r = { ok: 0, fail: 0, streak: 0, cooldownUntil: 0, lastMs: 0 };
    health.set(key, r);
  }
  return r;
}

export function markOk(key: string, ms: number): void {
  const r = rec(key);
  r.ok++;
  r.streak = 0;
  r.cooldownUntil = 0;
  r.lastMs = ms;
  r.lastErr = undefined;
  // 每成功一次降一级（对齐 LibreTV 的行为）
}

export function markFail(key: string, err: string, ms: number): void {
  const r = rec(key);
  r.fail++;
  r.streak++;
  r.lastMs = ms;
  r.lastErr = err.slice(0, 120);
  if (r.streak >= FAIL_THRESHOLD) {
    // 阶梯冷却：第 1 次 30 分钟，第 2 次 2 小时，第 3 次及以后按倍数递增
    const level = r.streak - FAIL_THRESHOLD; // 0,1,2...
    const mult = Math.min(8, Math.pow(2, level));
    r.cooldownUntil = Date.now() + COOLDOWN_MS * mult;
  }
}

export function inCooldown(key: string): boolean {
  const r = health.get(key);
  if (!r) return false;
  if (r.cooldownUntil === 0) return false;
  if (Date.now() > r.cooldownUntil) {
    // 冷却到期，重置 streak 让它再试一次
    r.streak = 0;
    r.cooldownUntil = 0;
    return false;
  }
  return true;
}

export interface SourceHealthView {
  key: string;
  name: string;
  ok: number;
  fail: number;
  streak: number;
  cooldown: boolean;
  cooldownLeftMs: number;
  lastMs: number;
  lastErr?: string;
}

export function healthSnapshot(): SourceHealthView[] {
  return allSources().map((s) => {
    const r = rec(s.key);
    return {
      key: s.key,
      name: s.name,
      ok: r.ok,
      fail: r.fail,
      streak: r.streak,
      cooldown: inCooldown(s.key),
      cooldownLeftMs: Math.max(0, r.cooldownUntil - Date.now()),
      lastMs: r.lastMs,
      lastErr: r.lastErr,
    };
  });
}

export function resetHealth(key?: string): void {
  if (key) health.delete(key);
  else health.clear();
}

/** 按健康度排序源：静态 priority + 运行时成败，冷却中的沉底 */
export function rankSources(sources: CmsSource[]): CmsSource[] {
  const score = (s: CmsSource) => {
    // priority 越大越靠前，转成越小越靠前
    let v = -(s.priority ?? 5) * 10;
    if (s.deprioritized) v += 80; // 已知坏源沉底
    if (inCooldown(s.key)) v += 1000;
    const r = health.get(s.key);
    if (r) {
      v += r.streak * 50;
      v += r.fail * 5;
      v -= r.ok * 2;
      v += Math.min(200, r.lastMs / 100);
    }
    return v;
  };
  return [...sources].sort((a, b) => score(a) - score(b));
}

// ───────────── 跨源替代 ─────────────

/** 标题归一：去空格标点 */
function normTitle(s: string): string {
  return String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

export interface AlternativeCandidate {
  sourceKey: string;
  sourceName: string;
  vodId: string;
  title: string;
  playlists: ProbedLine[];
}

/**
 * 某片在某源全线路不可播时，去其它源找同名片，返回第一个能播的。
 * 上限：多源搜索 1 轮，每源探活 1 部。
 */
export async function findPlayableAlternative(
  title: string,
  exclude: string[],
  maxSources = Number(process.env.ALT_SOURCES || 3)
): Promise<AlternativeCandidate | null> {
  const target = normTitle(title);
  if (!target) return null;

  const others = rankSources(allSources().filter((s) => !s.adult && !exclude.includes(s.key) && !inCooldown(s.key)))
    .slice(0, maxSources);

  if (others.length === 0) return null;

  const searched = await Promise.all(
    others.map(async (src) => {
      try {
        const r = await cmsSearch(src, title, 1);
        const exact = r.list.filter((v) => normTitle(v.vod_name) === target);
        const pool = exact.length > 0 ? exact : r.list.slice(0, 2);
        if (pool.length === 0) return null;
        markOk(src.key, 0);
        return { src, vod: pool[0] as CmsVod };
      } catch (e) {
        markFail(src.key, e instanceof Error ? e.message : String(e), 0);
        return null;
      }
    })
  );

  for (const hit of searched) {
    if (!hit) continue;
    const playlists = parsePlaylists(hit.vod);
    if (playlists.length === 0) continue;
    const probed = await probeAllLines(hit.src, String(hit.vod.vod_id), playlists);
    if (probed.some((p) => p.health === 'ok')) {
      return {
        sourceKey: hit.src.key,
        sourceName: hit.src.name,
        vodId: String(hit.vod.vod_id),
        title: hit.vod.vod_name,
        playlists: probed,
      };
    }
  }
  return null;
}
