import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  ChevronRight,
  Clock,
  Heart,
  Play,
  Settings,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import PosterCard from './PosterCard.jsx';

const AVATAR_STORAGE_KEY = 'alden_profile_avatar_v1';

function readStoredAvatar() {
  try {
    return localStorage.getItem(AVATAR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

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

  const fileInputRef = useRef(null);
  const [avatarUrl, setAvatarUrl] = useState(readStoredAvatar);
  const [expanded, setExpanded] = useState({
    history: false,
    likes: false,
    watchlist: false,
  });

  const toggleExpand = (key) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        setAvatarUrl(compressed);
        try {
          localStorage.setItem(AVATAR_STORAGE_KEY, compressed);
        } catch {
          /* noop */
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetAvatar = (e) => {
    e.stopPropagation();
    setAvatarUrl('');
    try {
      localStorage.removeItem(AVATAR_STORAGE_KEY);
    } catch {
      /* noop */
    }
  };

  return (
    <div className="page-pad profile-v2-page">
      {/* Barra superior: deja el espacio libre a la izquierda para Navbar.jsx y pone TV y Ajustes arriba a la derecha */}
      <div
        className="profile-v2-topbar"
        style={{ position: 'relative', zIndex: 80, justifyContent: 'flex-end' }}
      >
        {onNavigate && (
          <div className="profile-v2-top-actions">
            <button
              type="button"
              className="profile-v2-circle-btn"
              onClick={() => onNavigate('live')}
              aria-label="Ir a TV en vivo"
              title="TV en vivo"
            >
              <Tv size={19} />
            </button>
            <button
              type="button"
              className="profile-v2-circle-btn"
              onClick={() => onNavigate('settings')}
              aria-label="Abrir ajustes"
              title="Ajustes y motor de streams"
            >
              <Settings size={19} />
            </button>
          </div>
        )}
      </div>

      {/* Tarjeta principal de perfil */}
      <header className="profile-v2-card">
        <div className="profile-v2-avatar-wrap" style={{ position: 'relative' }}>
          <div className="profile-v2-avatar-btn" aria-hidden="true">
            <img
              src={avatarUrl || '/alden-mark.svg'}
              alt="Foto de perfil"
              className={avatarUrl ? 'is-photo' : 'is-logo'}
            />
            <span className="profile-v2-camera-badge" aria-hidden="true">
              <Camera size={12} />
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleAvatarChange}
            aria-label="Cambiar foto de perfil"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              opacity: 0,
              cursor: 'pointer',
              zIndex: 5,
            }}
          />

          {avatarUrl && (
            <button
              type="button"
              className="profile-v2-avatar-reset"
              onClick={handleResetAvatar}
              aria-label="Quitar foto de perfil"
              title="Volver al logo de Alden"
              style={{ zIndex: 6 }}
            >
              <X size={11} />
            </button>
          )}
        </div>

        <div className="profile-v2-info">
          <h1 className="profile-v2-name">Mi Alden</h1>
          <button
            type="button"
            className="profile-v2-change-link"
            onClick={() => fileInputRef.current?.click()}
          >
            Cambiar foto de perfil
          </button>
        </div>
      </header>

      {/* 3 tarjetas de contadores */}
      <div className="profile-v2-stats-grid">
        <div className="profile-v2-stat-card">
          <Clock size={18} className="profile-v2-stat-icon" />
          <div className="profile-v2-stat-num">{history.length}</div>
          <div className="profile-v2-stat-label">Viendo</div>
        </div>
        <div className="profile-v2-stat-card">
          <Heart size={18} className="profile-v2-stat-icon" />
          <div className="profile-v2-stat-num">{likes.length}</div>
          <div className="profile-v2-stat-label">Me gusta</div>
        </div>
        <div className="profile-v2-stat-card">
          <Bookmark size={18} className="profile-v2-stat-icon" />
          <div className="profile-v2-stat-num">{watchlist.length}</div>
          <div className="profile-v2-stat-label">En mi lista</div>
        </div>
      </div>

      {/* Continuar viendo */}
      <section className="profile-v2-section">
        <div className="profile-v2-section-head">
          <h2 className="profile-v2-section-title">Continuar viendo</h2>

          <div className="profile-v2-section-actions">
            {history.length > 2 && (
              <button
                type="button"
                className="profile-v2-link-btn"
                onClick={() => toggleExpand('history')}
              >
                <span>{expanded.history ? 'Ver menos' : 'Ver todo'}</span>
                <ChevronRight
                  size={15}
                  style={{
                    transform: expanded.history ? 'rotate(90deg)' : 'none',
                    transition: 'transform 0.2s ease',
                  }}
                />
              </button>
            )}
            {history.length > 0 && onClearHistory && (
              <button
                type="button"
                className="profile-v2-clear-btn"
                onClick={onClearHistory}
                title="Borrar historial"
              >
                <Trash2 size={14} />
                <span>Borrar historial</span>
              </button>
            )}
          </div>
        </div>

        {history.length === 0 ? (
          <div className="empty-state profile-empty">
            Aún no has empezado ningún título. Lo que vayas viendo aparecerá aquí para retomarlo donde te quedaste.
          </div>
        ) : (
          <div className={expanded.history ? 'profile-v2-history-grid' : 'profile-v2-history-row'}>
            {history.map((item) => {
              const pct =
                item.duration > 0
                  ? Math.min(100, Math.max(0, Math.round((item.position / item.duration) * 100)))
                  : 0;
              const thumb = item.backdrop_path || item.poster_path || '';
              const timeLabel = item.position > 0 ? formatTime(item.position) : '';
              const sub =
                item.media === 'tv' && item.season
                  ? `T${item.season}:E${item.episode || 1}${timeLabel ? ` · ${timeLabel}` : ''}`
                  : timeLabel
                    ? `Te quedaste en ${timeLabel}`
                    : pct > 0
                      ? `${pct}% visto`
                      : 'Continuar viendo';

              return (
                <button
                  key={`${item.media}-${item.tmdb_id || item.id}-${item.season || 0}-${item.episode || 0}`}
                  type="button"
                  className="profile-v2-history-card"
                  onClick={() => onOpenTitle?.(item)}
                >
                  <div className="profile-v2-history-thumb">
                    {thumb ? (
                      <img src={thumb} alt={item.title || ''} loading="lazy" />
                    ) : (
                      <div className="profile-history-fallback">{item.title || 'Sin portada'}</div>
                    )}
                    <div className="profile-v2-history-scrim" />
                    <span className="profile-v2-play-circle" aria-hidden="true">
                      <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
                    </span>
                    <div className="profile-v2-progress-track">
                      <span style={{ width: `${Math.max(pct, 6)}%` }} />
                    </div>
                  </div>

                  <div className="profile-v2-history-meta">
                    <div className="profile-v2-history-title">{item.title}</div>
                    <div className="profile-v2-history-sub">{sub}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Me gusta */}
      <section className="profile-v2-section">
        <div className="profile-v2-section-head">
          <h2 className="profile-v2-section-title">
            <Heart size={18} aria-hidden="true" />
            <span>Me gusta</span>
            {likes.length > 0 && <span className="profile-v2-count-pill">{likes.length}</span>}
          </h2>

          {likes.length > 3 && (
            <button
              type="button"
              className="profile-v2-link-btn"
              onClick={() => toggleExpand('likes')}
            >
              <span>{expanded.likes ? 'Ver menos' : 'Ver todo'}</span>
              <ChevronRight
                size={15}
                style={{
                  transform: expanded.likes ? 'rotate(90deg)' : 'none',
                  transition: 'transform 0.2s ease',
                }}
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

      {/* Mi lista */}
      <section className="profile-v2-section" style={{ marginBottom: 40 }}>
        <div className="profile-v2-section-head">
          <h2 className="profile-v2-section-title">
            <Bookmark size={18} aria-hidden="true" />
            <span>Mi lista</span>
            {watchlist.length > 0 && <span className="profile-v2-count-pill">{watchlist.length}</span>}
          </h2>

          {watchlist.length > 3 && (
            <button
              type="button"
              className="profile-v2-link-btn"
              onClick={() => toggleExpand('watchlist')}
            >
              <span>{expanded.watchlist ? 'Ver menos' : 'Ver todo'}</span>
              <ChevronRight
                size={15}
                style={{
                  transform: expanded.watchlist ? 'rotate(90deg)' : 'none',
                  transition: 'transform 0.2s ease',
                }}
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

