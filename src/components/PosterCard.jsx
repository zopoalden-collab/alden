import React from 'react';
import { Play, Star } from 'lucide-react';

export default function PosterCard({
  item,
  onOpen,
  progressPct = 0,
  subtitle,
  compact = false,
  rank = 0,
}) {
  const poster = item.poster_path;
  const rating = Number(item.vote_average || 0);
  const isTop10 = rank >= 1 && rank <= 10;
  const label =
    subtitle || [item.year, item.media === 'tv' ? 'Serie' : 'Película'].filter(Boolean).join(' · ');
  const showName = !compact || progressPct > 0 || Boolean(subtitle);
  const showSub = !compact ? Boolean(label) : Boolean(subtitle);

  return (
    <button
      type="button"
      className={compact ? 'poster-card is-compact' : 'poster-card'}
      onClick={() => onOpen(item)}
      aria-label={`Abrir ${item.title}`}
    >
      <div className="poster-media">
        {poster ? (
          <img src={poster} alt={item.title} loading="lazy" />
        ) : (
          <div className="poster-fallback">{item.title}</div>
        )}
        {isTop10 && (
          <span className="poster-top-badge" aria-label={`Top ${rank} en tendencias`}>
            <span className="poster-top-kicker">TOP</span>
            <span className="poster-top-num">10</span>
          </span>
        )}
        {!compact && !isTop10 && rating > 0 && (
          <span className="poster-rating">
            <Star size={11} fill="currentColor" />
            {rating.toFixed(1)}
          </span>
        )}
        <div className="poster-hover">
          <span className="poster-play-badge">
            <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />
          </span>
        </div>
        {progressPct > 0 && (
          <div className="poster-progress">
            <span style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }} />
          </div>
        )}
      </div>
      {showName && <div className="poster-name">{item.title}</div>}
      {showSub && <div className="poster-sub">{subtitle || label}</div>}
    </button>
  );
}
