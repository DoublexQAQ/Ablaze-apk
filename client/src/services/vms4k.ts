import init4kvmsWasm, { build_play_url } from '../vendor/4kvmsWasm.js';
import wasmUrl from '../vendor/4kvmsWasmBg.wasm?url';
import { fetchHTML, fetchJSON } from '../utils/nativeFetch';
import { getSourceById } from '../utils/sources';

export interface Vms4kQuality {
  mtype: string;
  bitrate: number;
  title: string;
  description: string;
  isvip: boolean;
  locked: boolean;
  url: string;
}

export interface Vms4kPlayData {
  playId: string;
  subtitleUrl: string;
  currentQuality: number;
  qualityUrls: Vms4kQuality[];
}

export interface Vms4kPlayResult {
  data: Vms4kPlayData;
  requestedQuality: string;
  fallback: boolean;
}

export const VMS4K_DEFAULT_PLAY_KEY = 'X1VVWUBcVQAJAQ4FCgc7IUlYUUtc';

let wasmReady: Promise<void> | null = null;

function ensureWasm(): Promise<void> {
  if (!wasmReady) {
    wasmReady = fetch(wasmUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`WASM ${res.status}`);
        return res.arrayBuffer();
      })
      .then((bytes) => init4kvmsWasm({ module_or_path: new Uint8Array(bytes) }))
      .then(() => undefined);
  }
  return wasmReady;
}

interface Vms4kEpisodeRef {
  dataid: string;
  secretKey: string;
  playKey: string;
}

async function getVms4kEpisodeRef(
  animeId: string,
  playlistId: string,
  episode: number,
  sourceId?: string
): Promise<Vms4kEpisodeRef> {
  const source = getSourceById(sourceId);
  const html = await fetchHTML(source.detailPath(animeId), sourceId);
  const playKeyM = html.match(/userlink:'([^']+)'/);
  const playKey = playKeyM ? playKeyM[1] : VMS4K_DEFAULT_PLAY_KEY;

  const lineEpisodes = new Map<string, Map<number, string>>();
  const anchorRe = /<a[^>]+href="([^"]+)"[^>]*data-line="(\d+)"[^>]*data-episode="(\d+)"[^>]*dataid="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html))) {
    const [, , line, epStr, dataid] = m;
    if (!lineEpisodes.has(line)) lineEpisodes.set(line, new Map());
    lineEpisodes.get(line)!.set(parseInt(epStr, 10), dataid);
  }

  const lineId = lineEpisodes.has(playlistId) ? playlistId : (lineEpisodes.keys().next().value || '1');
  const episodes = lineEpisodes.get(lineId);
  const dataid = episodes?.get(episode) || (episodes ? Array.from(episodes.values())[0] : '');
  if (!dataid) throw new Error('未找到可播放的剧集');
  return { dataid, secretKey: animeId, playKey };
}

async function requestQuality(
  animeId: string,
  playlistId: string,
  episode: number,
  sourceId: string | undefined,
  quality: string
): Promise<{ code: number; message?: string; data?: Vms4kPlayData }> {
  const source = getSourceById(sourceId);
  const ref = await getVms4kEpisodeRef(animeId, playlistId, episode, sourceId);
  await ensureWasm();
  const apiUrl = build_play_url(ref.dataid, ref.secretKey, quality, ref.playKey);
  const path = apiUrl.startsWith(source.base) ? apiUrl.slice(source.base.length) : apiUrl;
  const json = await fetchJSON(path, sourceId);
  if (!json || typeof json !== 'object') throw new Error('取源接口返回异常');
  const raw = json as { code?: number; message?: string; data?: any };
  const rawData = raw.data;
  const data: Vms4kPlayData | undefined = rawData ? {
    playId: String(rawData.play_id ?? rawData.playId ?? ''),
    subtitleUrl: String(rawData.subtitle_url ?? rawData.subtitleUrl ?? ''),
    currentQuality: Number(rawData.current_quality ?? rawData.currentQuality ?? 0),
    qualityUrls: ((rawData.quality_urls ?? rawData.qualityUrls) || []).map((q: any) => ({
      mtype: String(q.mtype ?? ''),
      bitrate: Number(q.bitrate ?? 0),
      title: String(q.title ?? ''),
      description: String(q.description ?? ''),
      isvip: Boolean(q.isvip ?? q.is_vip ?? false),
      locked: Boolean(q.locked ?? false),
      url: String(q.url ?? ''),
    })),
  } : undefined;
  return { code: Number(raw.code), message: raw.message, data };
}

export async function fetchVms4kPlay(
  animeId: string,
  playlistId: string,
  episode: number,
  sourceId?: string,
  quality = '1080'
): Promise<Vms4kPlayResult> {
  const first = await requestQuality(animeId, playlistId, episode, sourceId, quality);
  if (first.code === 200 && first.data?.qualityUrls?.length) {
    return { data: first.data, requestedQuality: quality, fallback: false };
  }
  if (first.code === 200) {
    console.warn('[Ablaze] vms4k empty quality response', JSON.stringify(first).slice(0, 600));
    throw new Error('接口未返回清晰度');
  }
  if (first.code === 403 && quality !== '1080') {
    const fallback = await requestQuality(animeId, playlistId, episode, sourceId, '1080');
    if (fallback.code === 200 && fallback.data?.qualityUrls?.length) {
      return { data: fallback.data, requestedQuality: quality, fallback: true };
    }
  }
  throw new Error(first.message || '获取播放地址失败');
}
