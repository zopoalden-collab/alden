import React from 'react';
import { Play, Star } from 'lucide-react';

export default function PosterCard({ item, onOpen, progressPct = 0, subtitle }) {
  const poster = item.poster_path;
  const rating = Number(item.vote_average || 0);
  const label = subtitle || [item.year, item.media === 'tv' ? 'Serie' : 'Película'].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      className="poster-card"
      onClick={() => onOpen(item)}
      aria-label={`Abrir ${item.title}`}
    >
      <div className="poster-media">
        {poster ? (
          <img src={poster} alt={item.title} loading="lazy" />
        ) : (
          <div className="poster-fallback">{item.title}</div>
        )}
        {rating > 0 && (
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
      <div className="poster-name">{item.title}</div>
      {label && <div className="poster-sub">{label}</div>}
    </button>
  );
}
