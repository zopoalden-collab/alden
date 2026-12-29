import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Heart,
  Play,
  Plus,
  Send,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { isTvMode } from '../lib/tvNav.js';
import PosterCard from './PosterCard.jsx';

function formatRuntime(mins) {
  const m = Number(mins || 0);
  if (m <= 0) return '';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

export default function DetailModal({
  target,
  languages,
  defaultLang,
  onClose,
  onPlay,
  onSelectTitle,
  onWatchlistChange,
  onLikesChange,
}) {
  const playBtnRef = useRef(null);
  const tabsRef = useRef(null);
  const modalRef = useRef(null);

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lang, setLang] = useState(defaultLang || 'es-MX');
  const [season, setSeason] = useState(1);
  const [episodes, setEpisodes] = useState([]);
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [activeTab, setActiveTab] = useState('similar');
  const [playingTrailer, setPlayingTrailer] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const prevFocus = document.activeElement;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (playingTrailer) {
          setPlayingTrailer(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try {
          prevFocus.focus({ preventScroll: true });
        } catch {
          /* noop */
        }
      }
    };
  }, [onClose, playingTrailer]);

  useEffect(() => {
    if (!loading && detail && (isTvMode() || document.documentElement.classList.contains('dpad-active'))) {
      setTimeout(() => {
        playBtnRef.current?.focus({ preventScroll: false });
      }, 40);
    }
  }, [loading, detail]);

  useEffect(() => {
    setLang(defaultLang || 'es-MX');
  }, [defaultLang]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setDetail(null);
    setEpisodes([]);
    setPlayingTrailer(false);
    setCopied(false);

    if (modalRef.current) {
      modalRef.current.scrollTop = 0;
    }

    api
      .title(target.media, target.tmdb_id || target.id)
      .then((data) => {
        if (!alive) return;
        setDetail(data);
        if (data.media === 'tv' && data.seasons?.length) {
          const savedSeason = Number(data.progress?.season || 0);
          const hasSaved = data.seasons.some((s) => s.season_number === savedSeason);
          setSeason(hasSaved ? savedSeason : data.seasons[0].season_number || 1);
          setActiveTab('episodes');
        } else if (data.recommendations?.length) {
          setActiveTab('similar');
        } else if (data.trailer_key) {
          setActiveTab('trailers');
        } else {
          setActiveTab('cast');
        }
      })
      .catch((err) => {
        if (alive) setError(err.message || 'No se pudo cargar la ficha.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [target.media, target.tmdb_id, target.id]);

  useEffect(() => {
    if (!detail || detail.media !== 'tv') return;
    let alive = true;
    setLoadingSeason(true);
    api
      .season(detail.id, season)
      .then((data) => {
        if (alive) setEpisodes(data.episodes || []);
      })
      .catch(() => {
        if (alive) setEpisodes([]);
      })
      .finally(() => {
        if (alive) setLoadingSeason(false);
      });
    return () => {
      alive = false;
    };
  }, [detail, season]);

  const buildLibraryPayload = () => ({
    media: detail.media,
    tmdb_id: detail.id,
    title: detail.title,
    poster_path: detail.poster_path,
    backdrop_path: detail.backdrop_path,
    year: detail.year,
    vote_average: detail.vote_average,
  });

  const handleToggleWatchlist = async () => {
    if (!detail) return;
    try {
      const res = await api.toggleWatchlist(buildLibraryPayload());
      setDetail((prev) => (prev ? { ...prev, in_watchlist: Boolean(res?.saved) } : prev));
      onWatchlistChange?.();
    } catch {
      /* noop */
    }
  };

  const handleToggleLike = async () => {
    if (!detail || typeof api.toggleLike !== 'function') return;
    try {
      const res = await api.toggleLike(buildLibraryPayload());
      const liked = Boolean(res?.saved ?? res?.liked);
      setDetail((prev) => (prev ? { ...prev, in_likes: liked } : prev));
      if (onLikesChange) {
        onLikesChange();
      } else {
        onWatchlistChange?.();
      }
    } catch {
      /* noop */
    }
  };

  const handlePlayMain = () => {
    if (!detail) return;
    const ep = detail.media === 'tv' ? detail.progress?.episode || 1 : 1;
    const sn = detail.media === 'tv' ? detail.progress?.season || season || 1 : 1;
    onPlay({
      media: detail.media,
      tmdb_id: detail.id,
      imdb_id: detail.imdb_id || '',
      title: detail.title,
      episode_title: '',
      poster_path: detail.poster_path,
      backdrop_path: detail.backdrop_path,
      season: sn,
      episode: ep,
      lang,
      startAt: detail.progress?.position || 0,
    });
  };

  const handleBannerPlay = () => {
    if (!detail) return;
    if (detail.trailer_key) {
      setPlayingTrailer(true);
    } else {
      handlePlayMain();
    }
  };

  const handleOpenTrailer = () => {
    if (!detail?.trailer_key) return;
    setPlayingTrailer(true);
    if (modalRef.current) {
      modalRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleShare = async () => {
    if (!detail) return;
    const shareText = `${detail.title}${detail.year ? ` (${detail.year})` : ''}`;
    const shareUrl = `https://www.themoviedb.org/${detail.media}/${detail.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: detail.title, text: shareText, url: shareUrl });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} · ${shareUrl}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 2200);
      }
    } catch {
      /* noop */
    }
  };

  const jumpToCast = () => {
    setActiveTab('cast');
    setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const mediaLabel = detail?.is_anime ? 'Anime' : detail?.media === 'tv' ? 'Serie' : 'Película';
  const durationLabel =
    detail?.media === 'tv'
      ? detail.number_of_seasons > 0
        ? `${detail.number_of_seasons} ${detail.number_of_seasons === 1 ? 'temporada' : 'temporadas'}`
        : formatRuntime(detail.runtime)
      : formatRuntime(detail?.runtime);

  const castPreview = (detail?.cast || []).slice(0, 3).map((p) => p.name).filter(Boolean).join(', ');
  const hasMoreCast = (detail?.cast?.length || 0) > 3;

  const tabs = detail
    ? [
        ...(detail.media === 'tv' && detail.seasons?.length > 0
          ? [{ id: 'episodes', label: 'Episodios' }]
          : []),
        ...(detail.recommendations?.length > 0
          ? [{ id: 'similar', label: 'Más como esto' }]
          : []),
        ...(detail.trailer_key
          ? [{ id: 'trailers', label: 'Tráilers y más' }]
          : []),
        ...(detail.cast?.length > 0
          ? [{ id: 'cast', label: 'Reparto' }]
          : []),
      ]
    : [];

  return (
    <div className="modal-backdrop detail-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        ref={modalRef}
        className="modal-card detail-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="detail-floating-close">
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Cerrar ficha"
          >
            <X size={18} />
          </button>
        </div>

        {loading && (
          <div style={{ padding: 96, display: 'flex', justifyContent: 'center' }}>
            <div className="spinner" />
          </div>
        )}

        {!loading && error && (
          <div style={{ padding: 64, textAlign: 'center', color: 'var(--ink-secondary)' }}>
            {error}
          </div>
        )}

        {!loading && detail && (
          <>
            <div className="detail-hero-media">
              {playingTrailer && detail.trailer_key ? (
                <>
                  <iframe
                    className="detail-trailer-iframe"
                    src={`https://www.youtube-nocookie.com/embed/${detail.trailer_key}?autoplay=1&rel=0&modestbranding=1`}
                    title={`Tráiler de ${detail.title}`}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                  />
                  <button
                    type="button"
                    className="detail-trailer-back"
                    onClick={() => setPlayingTrailer(false)}
                  >
                    Cerrar tráiler
                  </button>
                </>
              ) : (
                <>
                  {detail.backdrop_path || detail.poster_path ? (
                    <img
                      className="detail-hero-img"
                      src={detail.backdrop_path || detail.poster_path}
                      alt={detail.title}
                    />
                  ) : (
                    <div className="detail-hero-placeholder">{detail.title}</div>
                  )}
                  <div className="detail-hero-scrim" />
                  <button
                    type="button"
                    className="detail-hero-play"
                    onClick={handleBannerPlay}
                    aria-label={detail.trailer_key ? 'Ver tráiler' : `Reproducir ${detail.title}`}
                  >
                    <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
                  </button>
                  {detail.trailer_key && (
                    <button
                      type="button"
                      className="detail-trailer-pill"
                      onClick={() => setPlayingTrailer(true)}
                    >
                      Tráiler
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="detail-body">
              <div className="detail-brand-kicker">
                <img src="/alden-mark.svg" alt="" className="detail-kicker-mark" />
                <span>{mediaLabel}</span>
              </div>

              <h2 className="detail-title">{detail.title}</h2>

              <div className="detail-meta-row">
                {detail.year && <span>{detail.year}</span>}
                {detail.certification && <span className="detail-badge">{detail.certification}</span>}
                {durationLabel && <span>{durationLabel}</span>}
                <span className="detail-badge">HD</span>
                <span className="detail-badge">SUB</span>
                {detail.vote_average > 0 && (
                  <span className="detail-rating-text">★ {detail.vote_average.toFixed(1)}</span>
                )}
              </div>

              <div className="detail-primary-stack">
                <button
                  ref={playBtnRef}
                  type="button"
                  className="btn detail-btn-play"
                  onClick={handlePlayMain}
                >
                  <Play size={18} fill="currentColor" />
                  {detail.progress?.position > 30
                    ? detail.media === 'tv' && detail.progress?.episode
                      ? `Continuar T${detail.progress.season || 1}:E${detail.progress.episode}`
                      : 'Continuar viendo'
                    : 'Reproducir'}
                </button>

                <label className="detail-audio-bar">
                  <Volume2 size={17} className="detail-audio-icon" />
                  <span className="detail-audio-label">Audio:</span>
                  <select
                    className="detail-audio-select"
                    value={lang}
                    onChange={(e) => setLang(e.target.value)}
                    aria-label="Idioma de audio"
                  >
                    {(languages || []).map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label_es || l.code}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={17} className="detail-audio-caret" />
                </label>
              </div>

              <p className="detail-overview">
                {detail.overview || 'Sin sinopsis disponible en español.'}
              </p>

              {(castPreview || detail.director) && (
                <div className="detail-credits">
                  {castPreview && (
                    <div className="detail-credit-line">
                      <span>Reparto: </span>
                      {castPreview}
                      {hasMoreCast && (
                        <>
                          {' '}
                          <button type="button" className="detail-cast-more" onClick={jumpToCast}>
                            … más
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {detail.director && (
                    <div className="detail-credit-line">
                      <span>{detail.media === 'tv' ? 'Creación: ' : 'Dirección: '}</span>
                      {detail.director}
                    </div>
                  )}
                </div>
              )}

              <div className="detail-actions-row">
                <button
                  type="button"
                  className={`detail-action-btn ${detail.in_watchlist ? 'active' : ''}`}
                  aria-pressed={Boolean(detail.in_watchlist)}
                  onClick={handleToggleWatchlist}
                >
                  {detail.in_watchlist ? <Check size={22} /> : <Plus size={22} />}
                  <span>Mi lista</span>
                </button>

                <button
                  type="button"
                  className={`detail-action-btn is-like ${detail.in_likes ? 'active' : ''}`}
                  aria-pressed={Boolean(detail.in_likes)}
                  onClick={handleToggleLike}
                >
                  <Heart size={22} fill={detail.in_likes ? 'currentColor' : 'none'} />
                  <span>Me gusta</span>
                </button>

                {detail.trailer_key && (
                  <button
                    type="button"
                    className="detail-action-btn"
                    onClick={handleOpenTrailer}
                  >
                    <Youtube size={22} />
                    <span>Tráiler</span>
                  </button>
                )}

                <button type="button" className="detail-action-btn" onClick={handleShare}>
                  {copied ? <Check size={21} /> : <Send size={20} />}
                  <span>{copied ? 'Copiado' : 'Compartir'}</span>
                </button>
              </div>

              {tabs.length > 0 && (
                <div className="detail-tabs-wrap" ref={tabsRef}>
                  <div className="detail-tabs" role="tablist" aria-label="Información del título">
                    {tabs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === t.id}
                        className={`detail-tab ${activeTab === t.id ? 'active' : ''}`}
                        onClick={() => setActiveTab(t.id)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="detail-tab-panel">
                    {activeTab === 'episodes' && detail.media === 'tv' && (
                      <section>
                        <div className="detail-season-head">
                          <select
                            className="detail-season-select"
                            value={season}
                            onChange={(e) => setSeason(Number(e.target.value))}
                            aria-label="Seleccionar temporada"
                          >
                            {detail.seasons.map((s) => (
                              <option key={s.season_number} value={s.season_number}>
                                {s.name} ({s.episode_count} ep.)
                              </option>
                            ))}
                          </select>
                        </div>

                        {loadingSeason ? (
                          <div style={{ padding: 32, display: 'flex', justifyContent: 'center' }}>
                            <div className="spinner" />
                          </div>
                        ) : episodes.length === 0 ? (
                          <div className="empty-state">
                            No hay episodios disponibles para esta temporada.
                          </div>
                        ) : (
                          <div className="detail-episodes-list">
                            {episodes.map((ep) => {
                              const thumb = ep.still_path || detail.backdrop_path || detail.poster_path;
                              const isCurrent =
                                Number(detail.progress?.season || 0) === season &&
                                Number(detail.progress?.episode || 0) === ep.episode_number;
                              const pct =
                                isCurrent && detail.progress?.duration > 0
                                  ? Math.min(
                                      100,
                                      Math.max(
                                        4,
                                        Math.round((detail.progress.position / detail.progress.duration) * 100)
                                      )
                                    )
                                  : 0;
                              const epMeta = [
                                `E${ep.episode_number}`,
                                `T${season}`,
                                ep.runtime > 0 ? formatRuntime(ep.runtime) : '',
                              ]
                                .filter(Boolean)
                                .join(' · ');

                              return (
                                <button
                                  key={ep.episode_number}
                                  type="button"
                                  className={`detail-episode-row ${isCurrent ? 'is-current' : ''}`}
                                  onClick={() =>
                                    onPlay({
                                      media: 'tv',
                                      tmdb_id: detail.id,
                                      imdb_id: detail.imdb_id || '',
                                      title: detail.title,
                                      episode_title: `T${season} E${ep.episode_number} · ${ep.name}`,
                                      poster_path: detail.poster_path,
                                      backdrop_path: detail.backdrop_path,
                                      season,
                                      episode: ep.episode_number,
                                      lang,
                                      startAt: isCurrent ? detail.progress?.position || 0 : 0,
                                    })
                                  }
                                >
                                  <div className="detail-ep-thumb">
                                    {thumb ? (
                                      <img
                                        src={thumb}
                                        alt={ep.name}
                                        loading="lazy"
                                        className={ep.still_path ? '' : 'is-fallback'}
                                      />
                                    ) : (
                                      <div className="detail-ep-placeholder">E{ep.episode_number}</div>
                                    )}
                                    <span className="detail-ep-play">
                                      <Play size={14} fill="currentColor" style={{ marginLeft: 1 }} />
                                    </span>
                                    {!ep.still_path && thumb && (
                                      <span className="detail-ep-num-chip">E{ep.episode_number}</span>
                                    )}
                                    {pct > 0 && (
                                      <span className="detail-ep-progress">
                                        <span style={{ width: `${pct}%` }} />
                                      </span>
                                    )}
                                  </div>

                                  <div className="detail-ep-info">
                                    <div className="detail-ep-title">
                                      {ep.name || `Episodio ${ep.episode_number}`}
                                    </div>
                                    <div className="detail-ep-meta">{epMeta}</div>
                                    {ep.overview && (
                                      <div className="detail-ep-desc">{ep.overview}</div>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}

                    {activeTab === 'similar' && detail.recommendations?.length > 0 && (
                      <div className="detail-similar-grid">
                        {detail.recommendations.slice(0, 12).map((rec) => (
                          <PosterCard
                            key={`${rec.media}-${rec.id}`}
                            item={rec}
                            compact
                            onOpen={onSelectTitle}
                          />
                        ))}
                      </div>
                    )}

                    {activeTab === 'trailers' && detail.trailer_key && (
                      <div className="detail-trailers-panel">
                        <button
                          type="button"
                          className="detail-trailer-card"
                          onClick={handleOpenTrailer}
                        >
                          <div className="detail-ep-thumb detail-trailer-thumb">
                            <img
                              src={`https://img.youtube.com/vi/${detail.trailer_key}/hqdefault.jpg`}
                              alt={`Tráiler de ${detail.title}`}
                              loading="lazy"
                            />
                            <span className="detail-ep-play">
                              <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                            </span>
                          </div>
                          <div className="detail-ep-info">
                            <div className="detail-ep-title">Tráiler oficial · {detail.title}</div>
                            <div className="detail-ep-meta">Reproducir en la parte superior</div>
                          </div>
                        </button>
                        <a
                          className="btn btn-ghost btn-sm"
                          style={{ alignSelf: 'flex-start' }}
                          href={`https://www.youtube.com/watch?v=${detail.trailer_key}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Youtube size={16} />
                          Abrir en YouTube
                        </a>
                      </div>
                    )}

                    {activeTab === 'cast' && detail.cast?.length > 0 && (
                      <div className="detail-cast-grid">
                        {detail.cast.map((p) => (
                          <div key={p.id || p.name} className="cast-item">
                            {p.profile_path ? (
                              <img src={p.profile_path} alt={p.name} loading="lazy" />
                            ) : (
                              <div className="cast-avatar-fallback" />
                            )}
                            <div className="cast-name">{p.name}</div>
                            {p.character && <div className="cast-role">{p.character}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

