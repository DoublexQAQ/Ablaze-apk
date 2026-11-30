import type { Episode } from '../types';

interface Props {
  episodes: Episode[];
  currentEpisode: number;
  animeId: string;
  playlistId: string;
  watchedEpisodes: Set<number>;
  onSelect: (ep: number) => void;
}

export default function EpisodeGrid({
  episodes,
  currentEpisode,
  animeId,
  playlistId,
  watchedEpisodes,
  onSelect,
}: Props) {
  return (
    <div className="grid grid-cols-6 gap-2">
      {episodes.map((ep) => {
        const isCurrent = ep.index === currentEpisode;
        const isWatched = watchedEpisodes.has(ep.index);

        return (
          <button
            key={ep.index}
            onClick={() => onSelect(ep.index)}
            className={`py-2 px-1 rounded-lg text-xs font-number font-medium transition-all active:scale-90 border ${isCurrent
              ? 'chip-active border-white/25'
              : isWatched
              ? 'bg-ablaze-card text-ablaze-muted border-transparent'
              : 'bg-ablaze-card text-white border-white/5 hover:border-white/15'}`}
          >
            {ep.index}
          </button>
        );
      })}
    </div>
  );
}
