import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  ChevronRight,
  Clock,
  Heart,
  Pencil,
  Play,
  Plus,
  Settings,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import PosterCard from './PosterCard.jsx';

const AVATAR_STORAGE_KEY = 'alden_profile_avatar_v1';
const BANNER_STORAGE_KEY = 'alden_profile_banner_v1';
const BRAND_MARK_PRIMARY = '/alden-mark.png';
const BRAND_MARK_FALLBACK = '/alden-mark.svg';

function readStoredValue(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function saveStoredValue(key, value) {
  try {
    if (value) {
      localStorage.setItem(key, value);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    /* localStorage lleno o bloqueado */
  }
}

function compressImageToDataUrl(file, targetW, targetH, quality, onDone) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const imgRatio = img.width / img.height;
      const targetRatio = targetW / targetH;
      let sx = 0;
      let sy = 0;
      let sw = img.width;
      let sh = img.height;

      if (imgRatio > targetRatio) {
        sw = img.height * targetRatio;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / targetRatio;
        sy = (img.height - sh) / 2;
      }

      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
      onDone(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = typeof reader.result === 'string' ? reader.result : '';
  };
  reader.readAsDataURL(file);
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

  const avatarInputRef = useRef(null);
  const bannerInputRef = useRef(null);

  const [brandMark, setBrandMark] = useState(BRAND_MARK_PRIMARY);
  const [avatarUrl, setAvatarUrl] = useState(() => readStoredValue(AVATAR_STORAGE_KEY));
  const [bannerUrl, setBannerUrl] = useState(() => readStoredValue(BANNER_STORAGE_KEY));
  const [expanded, setExpanded] = useState({
    history: false,
    likes: false,
    watchlist: false,
  });

  useEffect(() => {
    document.body.classList.add('is-profile-view');
    return () => {
      document.body.classList.remove('is-profile-view');
    };
  }, []);

  const handleBrandMarkError = () => {
    setBrandMark((prev) => (prev === BRAND_MARK_FALLBACK ? prev : BRAND_MARK_FALLBACK));
  };

  const toggleExpand = (key) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    compressImageToDataUrl(file, 256, 256, 0.85, (compressed) => {
      setAvatarUrl(compressed);
      saveStoredValue(AVATAR_STORAGE_KEY, compressed);
    });
    e.target.value = '';
  };

  const handleBannerChange = (e) => {
    const file = e.target.files?.[0];
    compressImageToDataUrl(file, 960, 480, 0.82, (compressed) => {
      setBannerUrl(compressed);
      saveStoredValue(BANNER_STORAGE_KEY, compressed);
    });
    e.target.value = '';
  };

  const handleResetAvatar = (e) => {
    e.stopPropagation();
    setAvatarUrl('');
    saveStoredValue(AVATAR_STORAGE_KEY, '');
  };

  const handleResetBanner = (e) => {
    e.stopPropagation();
    setBannerUrl('');
    saveStoredValue(BANNER_STORAGE_KEY, '');
  };

  return (
    <div className="profile-v3-page">
      {/* Portada (banner) estilo TikTok */}
      <div className={`profile-v3-banner ${bannerUrl ? 'has-custom' : ''}`}>
        {bannerUrl ? (
          <img src={bannerUrl} alt="Portada del perfil" className="profile-v3-banner-img" />
        ) : (
          <div className="profile-v3-banner-lights" aria-hidden="true" />
        )}
        <div className="profile-v3-banner-scrim" aria-hidden="true" />

        <div className="profile-v3-topbar">
          <div className="profile-v3-banner-controls">
            <div className="profile-v3-circle-btn profile-v3-edit-wrap" title="Cambiar portada">
              <Pencil size={18} aria-hidden="true" />
              <input
                ref={bannerInputRef}
                type="file"
                accept="image/*"
                onChange={handleBannerChange}
                aria-label="Cambiar portada del perfil"
                className="profile-v3-file-overlay"
              />
            </div>

            {bannerUrl && (
              <button
                type="button"
                className="profile-v3-circle-btn is-mini"
                onClick={handleResetBanner}
                aria-label="Quitar portada"
                title="Volver a la portada de Alden"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {onNavigate && (
            <div className="profile-v3-top-actions">
              <button
                type="button"
                className="profile-v3-circle-btn"
                onClick={() => onNavigate('live')}
                aria-label="Ir a TV en vivo"
                title="TV en vivo"
              >
                <Tv size={19} />
              </button>
              <button
                type="button"
                className="profile-v3-circle-btn"
                onClick={() => onNavigate('settings')}
                aria-label="Abrir ajustes"
                title="Ajustes y motor de streams"
              >
                <Settings size={19} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Contenido principal */}
      <div className="profile-v3-body">
        {/* Cabecera: A Mi Alden a la izquierda y foto de perfil con burbuja + a la derecha */}
        <header className="profile-v3-hero">
          <div className="profile-v3-identity">
            <div className="profile-v3-brand-row">
              <img
                src={brandMark}
                alt=""
                className="profile-v3-brand-mark"
                onError={handleBrandMarkError}
              />
              <h1 className="profile-v3-name">Mi Alden</h1>
            </div>

            <button
              type="button"
              className="profile-v3-change-pill"
              onClick={() => avatarInputRef.current?.click()}
            >
              Cambiar foto de perfil
            </button>
          </div>

          <div className="profile-v3-avatar-wrap">
            <span className="profile-v3-plus-bubble" aria-hidden="true">
              <Plus size={16} strokeWidth={2.3} />
            </span>

            <div className="profile-v3-avatar-ring" aria-hidden="true">
              <img
                src={avatarUrl || brandMark}
                alt="Foto de perfil"
                className={avatarUrl ? 'is-photo' : 'is-logo'}
                onError={handleBrandMarkError}
              />
            </div>

            <span className="profile-v3-camera-badge" aria-hidden="true">
              <Camera size={13} />
            </span>

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              aria-label="Cambiar foto de perfil"
              className="profile-v3-avatar-input"
            />

            {avatarUrl && (
              <button
                type="button"
                className="profile-v3-avatar-reset"
                onClick={handleResetAvatar}
                aria-label="Quitar foto de perfil"
                title="Volver al logo de Alden"
              >
                <X size={11} />
              </button>
            )}
          </div>
        </header>

        {/* Contadores en una sola barra con divisores verticales */}
        <div className="profile-v3-stats-row">
          <div className="profile-v3-stat-item">
            <div className="profile-v3-stat-top">
              <Clock size={17} className="profile-v3-stat-icon" aria-hidden="true" />
              <span className="profile-v3-stat-num">{history.length}</span>
            </div>
            <div className="profile-v3-stat-label">Viendo</div>
          </div>

          <div className="profile-v3-stat-item">
            <div className="profile-v3-stat-top">
              <Heart size={17} className="profile-v3-stat-icon" aria-hidden="true" />
              <span className="profile-v3-stat-num">{likes.length}</span>
            </div>
            <div className="profile-v3-stat-label">Me gusta</div>
          </div>

          <div className="profile-v3-stat-item">
            <div className="profile-v3-stat-top">
              <Bookmark size={17} className="profile-v3-stat-icon" aria-hidden="true" />
              <span className="profile-v3-stat-num">{watchlist.length}</span>
            </div>
            <div className="profile-v3-stat-label">En mi lista</div>
          </div>
        </div>

        {/* Continuar viendo */}
        <section className="profile-v3-section">
          <div className="profile-v3-section-head">
            <h2 className="profile-v3-section-title">Continuar viendo</h2>

            <div className="profile-v3-section-actions">
              {history.length > 2 && (
                <button
                  type="button"
                  className="profile-v3-link-btn"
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
                  className="profile-v3-clear-pill"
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
            <div className={expanded.history ? 'profile-v3-history-grid' : 'profile-v3-history-row'}>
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
                    className="profile-v3-history-card"
                    onClick={() => onOpenTitle?.(item)}
                  >
                    <div className="profile-v3-history-thumb">
                      {thumb ? (
                        <img src={thumb} alt={item.title || ''} loading="lazy" />
                      ) : (
                        <div className="profile-history-fallback">{item.title || 'Sin portada'}</div>
                      )}
                      <div className="profile-v3-history-scrim" />
                      <span className="profile-v3-play-circle" aria-hidden="true">
                        <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
                      </span>
                      <div className="profile-v3-progress-track">
                        <span style={{ width: `${Math.max(pct, 6)}%` }} />
                      </div>
                    </div>

                    <div className="profile-v3-history-meta">
                      <div className="profile-v3-history-title">{item.title}</div>
                      <div className="profile-v3-history-sub">{sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Me gusta */}
        <section className="profile-v3-section">
          <div className="profile-v3-section-head">
            <h2 className="profile-v3-section-title">
              <Heart size={18} aria-hidden="true" />
              <span>Me gusta</span>
              {likes.length > 0 && <span className="profile-v3-count-pill">{likes.length}</span>}
            </h2>

            {likes.length > 3 && (
              <button
                type="button"
                className="profile-v3-link-btn"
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
        <section className="profile-v3-section" style={{ marginBottom: 40 }}>
          <div className="profile-v3-section-head">
            <h2 className="profile-v3-section-title">
              <Bookmark size={18} aria-hidden="true" />
              <span>Mi lista</span>
              {watchlist.length > 0 && (
                <span className="profile-v3-count-pill">{watchlist.length}</span>
              )}
            </h2>

            {watchlist.length > 3 && (
              <button
                type="button"
                className="profile-v3-link-btn"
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
    </div>
  );
}
