import { Play } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMemo } from 'react';
import { getContinueList, type ContinueItem } from '../utils/storage';

interface Props {
  /** 可传外部计算好的列表；不传则组件自己算 */
  items?: ContinueItem[];
  /** 最多展示几条 */
  limit?: number;
  title?: string;
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 剩余时长文案：腾讯视频风格「剩余 1 小时 23 分」 */
function fmtRemaining(sec: number): string {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `剩余 ${h} 小时 ${m} 分`;
  if (m > 0) return `剩余 ${m} 分`;
  return `剩余 ${Math.floor(sec)} 秒`;
}

export default function ContinueWatching({ items, limit = 10, title = '继续观看' }: Props) {
  const navigate = useNavigate();
  const list = useMemo(() => items ?? getContinueList(limit), [items, limit]);

  if (list.length === 0) return null;

  const open = (it: ContinueItem) => {
    // CMS 源统一走观看页（上播放器 / 下选集），从上次位置续播
    const qs = new URLSearchParams();
    qs.set('source', it.source || 'cms');
    if (it.currentTime > 5) qs.set('t', String(Math.floor(it.currentTime)));
    navigate(`/watch/${it.animeId}/${it.playlistId}/${it.episode}?${qs.toString()}`);
  };

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between px-4 mb-3">
        <h2 className="section-title text-base font-title text-white">{title}</h2>
        <span className="text-[10px] text-ablaze-muted">{list.length} 部</span>
      </div>
      <div
        className="flex gap-3 overflow-x-auto px-4 hide-scrollbar"
        style={{
          touchAction: 'pan-x',
          maskImage: 'linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%)',
        }}
      >
        {list.map((it) => {
          const pct = Math.max(1, Math.min(100, it.percent));
          return (
            <button
              key={it.animeId}
              onClick={() => open(it)}
              className="flex-shrink-0 w-40 text-left group active:scale-[0.97] transition-transform"
            >
              <div className="relative aspect-video rounded-lg overflow-hidden bg-ablaze-card mb-1.5 gradient-border">
                {it.cover ? (
                  <img
                    src={it.cover}
                    alt={it.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Play size={24} className="text-ablaze-muted" />
                  </div>
                )}

                {/* 进度条 */}
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/60">
                  <div
                    className="h-full accent-gradient shadow-[0_0_10px_rgba(255,77,46,0.8)] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {/* 时间角标：看至 12:34 */}
                <span className="absolute bottom-2 left-1.5 chip text-[9px] bg-black/65 font-number">
                  {it.advanced ? '新一集' : it.currentTime > 0 ? `看至 ${fmtTime(it.currentTime)}` : '未开始'}
                </span>

                {/* 悬浮播放 */}
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/25">
                  <div className="w-9 h-9 rounded-full accent-gradient flex items-center justify-center shadow-[0_6px_20px_rgba(255,77,46,0.5)]">
                    <Play size={16} fill="white" className="ml-0.5" />
                  </div>
                </div>
              </div>

              <p className="text-xs text-white line-clamp-1 font-medium">{it.title}</p>
              <p className="text-[10px] text-ablaze-muted mt-0.5 truncate">
                看至 {it.episodeTitle}
                {it.advanced ? '' : it.remaining > 0 ? ` · ${fmtRemaining(it.remaining)}` : ''}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
