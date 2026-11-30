// 播放相关内存缓存：watch ↔ play 互跳时避免重复拉详情/探活
import type { VideoDetail } from '../types';
import type { CmsLineHealth } from './cms';

const detailCache = new Map<string, { d: VideoDetail; at: number }>();
const lineCache = new Map<string, { l: CmsLineHealth['lines']; at: number }>();

const DETAIL_TTL = 5 * 60_000;
const LINE_TTL = 5 * 60_000;

export function cacheDetail(animeId: string, d: VideoDetail): void {
  detailCache.set(animeId, { d, at: Date.now() });
}

export function getCachedDetail(animeId: string): VideoDetail | undefined {
  const hit = detailCache.get(animeId);
  if (!hit) return undefined;
  if (Date.now() - hit.at > DETAIL_TTL) {
    detailCache.delete(animeId);
    return undefined;
  }
  return hit.d;
}

export function cacheLines(animeId: string, lines: CmsLineHealth['lines']): void {
  lineCache.set(animeId, { l: lines, at: Date.now() });
}

export function getCachedLines(animeId: string): CmsLineHealth['lines'] | undefined {
  const hit = lineCache.get(animeId);
  if (!hit) return undefined;
  if (Date.now() - hit.at > LINE_TTL) {
    lineCache.delete(animeId);
    return undefined;
  }
  return hit.l;
}

export function clearPlayCache(): void {
  detailCache.clear();
  lineCache.clear();
}

// ── 分类目录缓存（分类页反复进出不重拉） ──
const classCache = new Map<string, { list: { type_id: number; type_pid: number; type_name: string }[]; at: number }>();
const CLASS_TTL = 30 * 60_000;

export function cacheClasses(key: string, list: { type_id: number; type_pid: number; type_name: string }[]): void {
  classCache.set(key, { list, at: Date.now() });
}

export function getCachedClasses(key: string): { type_id: number; type_pid: number; type_name: string }[] | undefined {
  const hit = classCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CLASS_TTL) {
    classCache.delete(key);
    return undefined;
  }
  return hit.list;
}
