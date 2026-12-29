import React, { useState } from 'react';
import {
  Bookmark,
  ChevronRight,
  Clock,
  Heart,
  Play,
  Settings,
  Trash2,
  Tv,
} from 'lucide-react';
import PosterCard from './PosterCard.jsx';

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function LibraryView({
  library,
  onOpenTitle,
  onClearHistory,
  onNavigate,
}) {
  const history = library?.history || [];
  const likes = library?.likes || [];
  const watchlist = library?.watchlist || [];

  const [expanded, setExpanded] = useState({
    history: false,
    likes: false,
    watchlist: false,
  });

  const toggleExpand = (key) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="page-pad profile-page">
      <header className="profile-header">
        <div className="profile-identity">
          <div className="profile-avatar" aria-hidden="true">
            <img src="/alden-mark.svg" alt="" />
          </div>
          <div className="profile-info">
            <h1 className="profile-name">Mi Alden</h1>
            <p className="profile-stats">
              {history.length} viendo · {likes.length} me gusta · {watchlist.length} en mi lista
            </p>
          </div>
        </div>

        <div className="profile-actions">
          {onNavigate && (
            <>
              <button
                type="button"
                className="profile-icon-btn"
                onClick={() => onNavigate('live')}
                aria-label="Ir a TV en vivo"
                title="TV en vivo"
              >
                <Tv size={19} />
              </button>
              <button
                type="button"
                className="profile-icon-btn"
                onClick={() => onNavigate('settings')}
                aria-label="Abrir ajustes"
                title="Ajustes y motor de streams"
              >
                <Settings size={19} />
              </button>
            </>
          )}
        </div>
      </header>

      <section className="profile-section">
        <div className="profile-section-head">
          <h2 className="profile-section-title">
            <Clock size={18} aria-hidden="true" />
            <span>Continuar viendo</span>
            {history.length > 0 && <span className="profile-count">{history.length}</span>}
          </h2>

          <div className="profile-section-actions">
            {history.length > 2 && (
              <button
                type="button"
                className="profile-more-btn"
                onClick={() => toggleExpand('history')}
              >
                <span>{expanded.history ? 'Ver menos' : 'Ver todo'}</span>
                <ChevronRight
                  size={16}
                  className={expanded.history ? 'is-rotated' : ''}
                  aria-hidden="true"
                />
              </button>
            )}
            {history.length > 0 && onClearHistory && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClearHistory}
                title="Limpiar historial"
              >
                <Trash2 size={14} />
                <span className="hide-xs">Limpiar</span>
              </button>
            )}
          </div>
        </div>

        {history.length === 0 ? (
          <div className="empty-state profile-empty">
            Aún no has empezado ningún título. Lo que vayas viendo aparecerá aquí para retomarlo donde te quedaste.
          </div>
        ) : (
          <div className={expanded.history ? 'profile-history-grid' : 'profile-history-row'}>
            {history.map((item) => {
              const pct =
                item.duration > 0
                  ? Math.min(100, Math.max(0, Math.round((item.position / item.duration) * 100)))
                  : 0;
              const thumb = item.backdrop_path || item.poster_path || '';
              const isPosterFallback = !item.backdrop_path && Boolean(item.poster_path);
              const badgeText =
                item.position > 0 ? formatTime(item.position) : pct > 0 ? `${pct}%` : 'Ver';
              const metaParts = [];
              if (item.media === 'tv' && item.season) {
                metaParts.push(`T${item.season}:E${item.episode || 1}`);
              }
              if (pct > 0) metaParts.push(`${pct}% visto`);
              const sub = metaParts.join(' · ') || 'Continuar viendo';

              return (
                <button
                  key={`${item.media}-${item.tmdb_id || item.id}-${item.season || 0}-${item.episode || 0}`}
                  type="button"
                  className="profile-history-card"
                  onClick={() => onOpenTitle?.(item)}
                >
                  <div className="profile-history-thumb">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={item.title || ''}
                        loading="lazy"
                        className={isPosterFallback ? 'is-poster-fallback' : ''}
                      />
                    ) : (
                      <div className="profile-history-fallback">{item.title || 'Sin portada'}</div>
                    )}

                    <span className="profile-history-pill">
                      <Play size={11} fill="currentColor" style={{ marginLeft: 1 }} />
                      <span>{badgeText}</span>
                    </span>

                    {pct > 0 && (
                      <div className="poster-progress">
                        <span style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    )}
                  </div>

                  <div className="profile-history-meta">
                    <div className="profile-history-title">{item.title}</div>
                    <div className="profile-history-sub">{sub}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="profile-section">
        <div className="profile-section-head">
          <h2 className="profile-section-title">
            <Heart size={18} aria-hidden="true" />
            <span>Me gusta</span>
            {likes.length > 0 && <span className="profile-count">{likes.length}</span>}
          </h2>

          {likes.length > 3 && (
            <button
              type="button"
              className="profile-more-btn"
              onClick={() => toggleExpand('likes')}
            >
              <span>{expanded.likes ? 'Ver menos' : 'Ver todo'}</span>
              <ChevronRight
                size={16}
                className={expanded.likes ? 'is-rotated' : ''}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {likes.length === 0 ? (
          <div className="empty-state profile-empty">
            Toca el botón de corazón (Me gusta) en cualquier película o serie para guardarla en tus favoritos.
          </div>
        ) : (
          <div className={expanded.likes ? 'poster-grid' : 'row-scroll is-standard'}>
            {likes.map((item) => (
              <PosterCard
                key={`like-${item.media}-${item.tmdb_id || item.id}`}
                item={item}
                compact
                showTitle
                showBrandMark
                onOpen={onOpenTitle}
              />
            ))}
          </div>
        )}
      </section>

      <section className="profile-section">
        <div className="profile-section-head">
          <h2 className="profile-section-title">
            <Bookmark size={18} aria-hidden="true" />
            <span>Mi lista</span>
            {watchlist.length > 0 && <span className="profile-count">{watchlist.length}</span>}
          </h2>

          {watchlist.length > 3 && (
            <button
              type="button"
              className="profile-more-btn"
              onClick={() => toggleExpand('watchlist')}
            >
              <span>{expanded.watchlist ? 'Ver menos' : 'Ver todo'}</span>
              <ChevronRight
                size={16}
                className={expanded.watchlist ? 'is-rotated' : ''}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {watchlist.length === 0 ? (
          <div className="empty-state profile-empty">
            Usa el botón + Mi lista en cualquier ficha para guardar lo que quieras ver después.
          </div>
        ) : (
          <div className={expanded.watchlist ? 'poster-grid' : 'row-scroll is-standard'}>
            {watchlist.map((item) => (
              <PosterCard
                key={`wl-${item.media}-${item.tmdb_id || item.id}`}
                item={item}
                compact
                showTitle
                showBrandMark
                onOpen={onOpenTitle}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

