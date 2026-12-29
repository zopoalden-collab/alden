import React from 'react';
import { Play, Star } from 'lucide-react';

export default function PosterCard({
  item,
  onOpen,
  compact = false,
  numbered = false,
  rank = 0,
  showTitle = false,
  showBrandMark = false,
  progressPct = 0,
  subtitle = '',
}) {
  const poster = item?.poster_path || item?.backdrop_path || '';
  const isNumbered = Boolean(numbered && rank >= 1 && rank <= 10);
  const showTop10Ribbon = !isNumbered && Boolean(item?.in_top10 || (rank >= 1 && rank <= 10));
  const showBadgePill = !isNumbered && progressPct <= 0 && Boolean(item?.badge);
  const showCenteredTitle = !isNumbered && Boolean(showTitle);
  const showGridMeta = !isNumbered && !showCenteredTitle && (!compact || Boolean(subtitle));

  const cardClasses = [
    'poster-card',
    compact && !showCenteredTitle ? 'is-compact' : '',
    showCenteredTitle ? 'has-center-title' : '',
    isNumbered ? 'is-numbered' : '',
    isNumbered && rank >= 10 ? 'is-rank-10' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={cardClasses}
      onClick={() => onOpen?.(item)}
      aria-label={isNumbered ? `${rank}. ${item?.title || 'Título'}` : item?.title || 'Ver título'}
    >
      {isNumbered && (
        <svg
          className={`poster-rank-svg ${rank >= 10 ? 'is-double' : ''}`}
          viewBox={rank >= 10 ? '0 0 126 112' : '0 0 82 112'}
          aria-hidden="true"
        >
          <text
            x="6"
            y="98"
            fontFamily="var(--font-display)"
            fontSize={rank >= 10 ? '96' : '114'}
            fontWeight="900"
            fill="#0a0a0a"
            stroke="rgba(255, 255, 255, 0.92)"
            strokeWidth="4.6"
            strokeLinejoin="round"
            paintOrder="stroke fill"
            letterSpacing={rank >= 10 ? '-8' : '0'}
          >
            {rank}
          </text>
        </svg>
      )}

      <div className="poster-media">
        {poster ? (
          <img src={poster} alt={item?.title || ''} loading="lazy" />
        ) : (
          <div className="poster-fallback">{item?.title || 'Sin portada'}</div>
        )}

        {showBrandMark && !isNumbered && (
          <img src="/alden-mark.svg" alt="" className="poster-brand-mark" aria-hidden="true" />
        )}

        {showTop10Ribbon && (
          <div className="poster-top-badge" aria-label="Top 10">
            <span className="poster-top-kicker">TOP</span>
            <span className="poster-top-num">10</span>
          </div>
        )}

        {!compact && !showTop10Ribbon && !isNumbered && item?.vote_average > 0 && (
          <div className="poster-rating">
            <Star size={11} fill="currentColor" strokeWidth={0} />
            <span>{Number(item.vote_average).toFixed(1)}</span>
          </div>
        )}

        {showBadgePill && <div className="poster-status-pill">{item.badge}</div>}

        <div className="poster-hover" aria-hidden="true">
          <div className="poster-play-badge">
            <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
          </div>
        </div>

        {progressPct > 0 && (
          <div className="poster-progress">
            <span style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }} />
          </div>
        )}
      </div>

      {showCenteredTitle && <div className="poster-title-center">{item?.title}</div>}

      {showGridMeta && (
        <div className="poster-meta">
          {!compact && <div className="poster-name">{item?.title}</div>}
          {(subtitle || (!compact && item?.year)) && (
            <div className="poster-sub">
              {subtitle ||
                `${item?.year || ''}${item?.media === 'tv' ? ' · Serie' : ''}`.trim()}
            </div>
          )}
        </div>
      )}
    </button>
  );
}

