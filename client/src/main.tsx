import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { restoreFromDisk, backupDebounced } from './utils/persist';
import { useUserStore } from './stores/userStore';
import { saveProgress, addWatchHistory } from './utils/storage';
import { applyTheme, getThemeId, applyBackground, getBackgroundId } from './utils/theme';

// APK 启动：尝试从公共目录恢复观看数据（卸载重装后找回），再加载到 store
restoreFromDisk()
  .then(() => {
    // 无论本地是否有数据都重新加载，避免启动时 store 为空导致历史/收藏不显示
    useUserStore.getState().loadHistory();
    useUserStore.getState().loadFavorites();
    useUserStore.getState().loadSearchHistory();
  })
  .catch(() => {});

// 原生播放器退出后，MainActivity 会把进度 JSON 回调到这里，写入网页端本地存储
(window as any).__ablazeSaveNativeProgress = (raw: any) => {
  try {
    const progress = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!progress?.animeId) return;
    const episode = Number(progress.episode) || 1;
    const playlistId = progress.playlistId || '1';
    const episodeTitle = progress.episodeTitle || `第${episode}集`;
    const currentTime = Number(progress.currentTime) || 0;
    const duration = Number(progress.duration) || 0;
    saveProgress({
      animeId: progress.animeId,
      playlistId,
      episode,
      currentTime,
      duration,
      updatedAt: Number(progress.updatedAt) || Date.now(),
      title: progress.title || progress.animeId,
      episodeTitle,
      cover: progress.cover || '',
      source: progress.source || undefined,
    });
    addWatchHistory({
      animeId: progress.animeId,
      title: progress.title || progress.animeId,
      cover: progress.cover || '',
      lastPlaylistId: playlistId,
      lastEpisode: episode,
      lastEpisodeTitle: episodeTitle,
      watchedAt: Number(progress.updatedAt) || Date.now(),
      progress: duration > 0 ? Math.max(1, Math.min(100, Math.round((currentTime / duration) * 100))) : 1,
      source: progress.source || undefined,
    });
    useUserStore.getState().loadHistory();
    backupDebounced();
    console.log('[Ablaze] native progress synced to web:', progress.animeId, episode);
    window.dispatchEvent(new Event('ablaze:data-synced'));
  } catch {}
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

applyTheme(getThemeId());
applyBackground(getBackgroundId());

// 状态栏：非沉浸模式 + 深色背景，让顶部内容完整显示
function applyStatusBar() {
  try {
    (window as any).NativeBridge?.setStatusBar?.('#0B0E16', true);
  } catch {}
}
window.addEventListener('load', () => setTimeout(applyStatusBar, 300));
setTimeout(applyStatusBar, 600);
