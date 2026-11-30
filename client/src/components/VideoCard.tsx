import { Link } from 'react-router-dom';
import type { VideoItem } from '../types';
import { Play } from 'lucide-react';

interface VideoCardProps {
  item: VideoItem;
  size?: 'small' | 'medium' | 'large';
  sourceId?: string;
}

/** CMS 聚合结果会带 sources 候选列表，转成详情页能识别的 alts 参数 */
function altsParam(item: any): string {
  const list = Array.isArray(item?.sources) ? item.sources : [];
  if (list.length < 2) return '';
  return list
    .map((s: any) => `${s.id}@${encodeURIComponent(s.sourceName || s.source || '')}`)
    .join(',');
}

export default function VideoCard({ item, size = 'medium', sourceId }: VideoCardProps) {
  const aspectClass =
    size === 'large'
      ? 'aspect-[2/3]'
      : size === 'small'
      ? 'aspect-[3/4]'
      : 'aspect-[2/3]';

  const alts = altsParam(item);
  const qs = new URLSearchParams();
  if (sourceId) qs.set('source', sourceId);
  if (alts) qs.set('alts', alts);
  const query = qs.toString();

  return (
    <Link
      to={`/detail/${item.id}${query ? `?${query}` : ''}`}
      className="block group active:scale-[0.97] transition-transform duration-150"
    >
      <div className={`${aspectClass} relative rounded-poster overflow-hidden bg-ablaze-card gradient-border hud-corner`}>
        {item.cover ? (
          <img
            src={item.cover}
            alt={item.title}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-ablaze-muted">
            <Play size={32} />
          </div>
        )}
        {/* 遮罩渐变 */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent opacity-60 group-hover:opacity-90 transition-opacity" />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />

        {/* 集数/状态角标 */}
        {item.episodeText && (
          <span className="absolute top-1.5 right-1.5 bg-black/60 backdrop-blur-sm text-white/95 text-[10px] px-1.5 py-0.5 rounded font-number border border-white/15">
            {item.episodeText}
          </span>
        )}

        {/* 播放图标 */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="w-10 h-10 rounded-full accent-gradient flex items-center justify-center shadow-[0_6px_22px_rgba(255,77,46,0.5)]">
            <Play size={18} fill="white" className="ml-0.5" />
          </div>
        </div>
      </div>

      <h3 className="text-[13px] font-medium text-white mt-1.5 line-clamp-2 leading-tight">
        {item.title}
      </h3>
      {item.category && (
        <p className="flex items-center gap-1 text-[10px] text-ablaze-muted mt-0.5">
          <span className="w-1 h-1 rounded-full bg-ablaze-cyan/80" />
          {item.category}
        </p>
      )}
      {alts && (
        <p className="text-[9px] text-ablaze-cyan/70 mt-0.5 font-number">
          {alts.split(',').length} 个源
        </p>
      )}
    </Link>
  );
}
