import { api } from './api';
import { getProgress } from './storage';
import { canUseNativePlayer, getPlayerEngine } from './playerEngine';
import { getSource, shouldForceWeb } from './sources';
import type { VideoDetail } from '../types';
import { fetchVms4kPlay } from '../services/vms4k';

export interface LaunchPlaybackParams {
  animeId: string;
  playlistId: string;
  episode: number;
  title?: string;
  cover?: string;
  detail?: VideoDetail | null;
  sourceId?: string;
  playerUrl?: string;
  onWeb: () => void;
}

export interface NativeLaunchResult {
  launched: boolean;
  fallbackToWeb: boolean;
}

export function webPlaybackUrl(animeId: string, playlistId: string, episode: number, sourceId?: string, playerUrl?: string): string {
  const params = new URLSearchParams();
  if (sourceId) params.set('source', sourceId);
  if (playerUrl) params.set('playerUrl', playerUrl);
  const qs = params.toString();
  return `/play/${animeId}/${playlistId}/${episode}${qs ? `?${qs}` : ''}`;
}

/**
 * 直接拉起原生播放器（ExoPlayer）。返回是否成功启动，以及播放器内部用户是否主动选择了网页回退。
 * 原生播放失败时由 PlayerActivity 弹窗让用户决定，不会悄悄切 iframe。
 */
export async function launchNativePlayer(params: LaunchPlaybackParams): Promise<NativeLaunchResult> {
  try {
    let detail = params.detail && params.detail.playlists?.length ? params.detail : null;
    if (!detail) {
      detail = await api.getDetail(params.animeId, params.sourceId).catch(() => null);
    }

    const progress = getProgress(params.animeId, params.playlistId, params.episode);
    const playData = await api
      .getPlayUrl(params.animeId, params.playlistId, params.episode, params.sourceId)
      .catch(() => null);
    let streamUrl = playData?.playUrl?.startsWith('http') ? playData.playUrl : '';
    if (!streamUrl && params.sourceId === '4kvms') {
      try {
        const vms = await fetchVms4kPlay(params.animeId, params.playlistId, params.episode, params.sourceId, '1080');
        const url = vms.data.qualityUrls?.[0]?.url;
        if (url?.startsWith('http')) streamUrl = url;
      } catch (e) {
        console.warn('[Ablaze] vms4k stream resolve failed', e);
      }
    }

    const plugin = (window as any).Capacitor?.Plugins?.AblazePlayer;
    if (!plugin?.play) return { launched: false, fallbackToWeb: false };

    const result = await plugin.play({
      title: params.title || detail?.title || params.animeId,
      cover: params.cover || detail?.cover || '',
      animeId: params.animeId,
      playlistId: params.playlistId,
      episode: params.episode,
      sourceId: params.sourceId || getSource().id,
      streamUrl,
      resumePositionMs: progress && progress.currentTime > 3 ? Math.round(progress.currentTime * 1000) : 0,
      detailJson: JSON.stringify(
        (detail?.playlists || []).map((p) => ({
          id: p.id,
          name: p.name,
          episodes: p.episodes.map((e) => ({ index: e.index, title: e.title })),
        }))
      ),
    });

    return { launched: true, fallbackToWeb: !!result?.fallbackToWeb };
  } catch {
    return { launched: false, fallbackToWeb: false };
  }
}

/**
 * 统一播放入口：APK 默认走原生播放器，设置里切到“网页播放器”或原生解析失败时回退网页端。
 */
export async function launchPlayback(params: LaunchPlaybackParams) {
  const webUrl = webPlaybackUrl(params.animeId, params.playlistId, params.episode, params.sourceId, params.playerUrl);

  if (!canUseNativePlayer() || getPlayerEngine() === 'web' || shouldForceWeb(params.sourceId)) {
    params.onWeb();
    return;
  }

  const res = await launchNativePlayer(params);
  if (!res.launched || res.fallbackToWeb) {
    params.onWeb();
  }
}
