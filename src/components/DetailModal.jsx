import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Play, X, Youtube } from 'lucide-react';
import { api } from '../lib/api.js';
import { isTvMode } from '../lib/tvNav.js';
import PosterCard from './PosterCard.jsx';

export default function DetailModal({
  target,
  languages,
  defaultLang,
  onClose,
  onPlay,
  onSelectTitle,
  onWatchlistChange,
}) {
  const playBtnRef = useRef(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lang, setLang] = useState(defaultLang || 'es-MX');
  const [season, setSeason] = useState(1);
  const [episodes, setEpisodes] = useState([]);
  const [loadingSeason, setLoadingSeason] = useState(false);

  useEffect(() => {
    const prevFocus = document.activeElement;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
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
  }, [onClose]);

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
    api
      .title(target.media, target.tmdb_id || target.id)
      .then((data) => {
        if (!alive) return;
        setDetail(data);
        if (data.media === 'tv' && data.seasons?.length) {
          const initialSeason = data.progress?.season || data.seasons[0].season_number || 1;
          setSeason(initialSeason);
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

  const handleToggleWatchlist = async () => {
    if (!detail) return;
    try {
      const res = await api.toggleWatchlist({
        media: detail.media,
        tmdb_id: detail.id,
        title: detail.title,
        poster_path: detail.poster_path,
        backdrop_path: detail.backdrop_path,
        year: detail.year,
        vote_average: detail.vote_average,
      });
      setDetail((prev) => (prev ? { ...prev, in_watchlist: res.saved } : prev));
      onWatchlistChange?.();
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

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar ficha">
          <X size={18} />
        </button>

        {loading && (
          <div style={{ padding: 72, display: 'flex', justifyContent: 'center' }}>
            <div className="spinner" />
          </div>
        )}

        {!loading && error && (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--ink-secondary)' }}>
            {error}
          </div>
        )}

        {!loading && detail && (
          <>
            <div
              className="detail-banner"
              style={{
                backgroundImage: detail.backdrop_path ? `url(${detail.backdrop_path})` : 'none',
              }}
            >
              <div className="detail-banner-scrim" />
              <div className="detail-banner-content">
                <div className="hero-kind" style={{ marginBottom: 8 }}>
                  {detail.is_anime ? 'Anime' : detail.media === 'tv' ? 'Serie' : 'Película'}
                </div>
                <h2>{detail.title}</h2>
                {detail.tagline && (
                  <p style={{ margin: '4px 0 0', color: 'var(--accent-bright)', fontStyle: 'italic' }}>
                    {detail.tagline}
                  </p>
                )}
              </div>
            </div>

            <div className="detail-body">
              <div className="detail-meta-row">
                {detail.year && <span>{detail.year}</span>}
                {detail.runtime > 0 && <span>· {detail.runtime} min</span>}
                {detail.vote_average > 0 && <span>· ★ {detail.vote_average.toFixed(1)}</span>}
                {detail.genres?.map((g) => (
                  <span key={g} className="detail-tag">
                    {g}
                  </span>
                ))}
              </div>

              <p style={{ margin: 0, lineHeight: 1.68, color: 'var(--ink-secondary)' }}>
                {detail.overview || 'Sin sinopsis disponible en español.'}
              </p>

              <div className="lang-picker">
                <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginRight: 4 }}>
                  Audio:
                </span>
                {(languages || []).map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    className={`chip ${lang === l.code ? 'active' : ''}`}
                    onClick={() => setLang(l.code)}
                  >
                    {l.label_es || l.code}
                  </button>
                ))}
              </div>

              <div className="hero-buttons">
                <button ref={playBtnRef} type="button" className="btn btn-primary" onClick={handlePlayMain}>
                  <Play size={16} fill="currentColor" />
                  {detail.progress?.position > 30 ? 'Continuar viendo' : 'Reproducir'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleToggleWatchlist}>
                  {detail.in_watchlist ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
                  {detail.in_watchlist ? 'En mi lista' : 'Guardar'}
                </button>
                {detail.trailer_key && (
                  <a
                    className="btn btn-ghost"
                    href={`https://www.youtube.com/watch?v=${detail.trailer_key}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Youtube size={16} />
                    Tráiler
                  </a>
                )}
              </div>

              {detail.media === 'tv' && detail.seasons?.length > 0 && (
                <section>
                  <div className="row-head">
                    <h3 className="row-title" style={{ fontSize: '1.18rem' }}>
                      Episodios
                    </h3>
                    <select
                      className="filter-select"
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
                    <div style={{ padding: 24, display: 'flex', justifyContent: 'center' }}>
                      <div className="spinner" />
                    </div>
                  ) : (
                    <div className="episodes-list">
                      {episodes.map((ep) => (
                        <button
                          key={ep.episode_number}
                          type="button"
                          className="episode-card"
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
                              startAt: 0,
                            })
                          }
                        >
                          {ep.still_path ? (
                            <img className="episode-still" src={ep.still_path} alt={ep.name} loading="lazy" />
                          ) : (
                            <div className="episode-still poster-fallback">E{ep.episode_number}</div>
                          )}
                          <div className="episode-info">
                            <span className="episode-num">Episodio {ep.episode_number}</span>
                            <span className="episode-name">{ep.name}</span>
                            {ep.overview && <span className="episode-desc">{ep.overview}</span>}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {detail.cast?.length > 0 && (
                <section>
                  <h3 className="row-title" style={{ fontSize: '1.15rem', marginBottom: 14 }}>
                    Reparto
                  </h3>
                  <div className="cast-strip">
                    {detail.cast.map((p) => (
                      <div key={p.id || p.name} className="cast-item">
                        {p.profile_path ? (
                          <img src={p.profile_path} alt={p.name} loading="lazy" />
                        ) : (
                          <div className="cast-avatar-fallback" />
                        )}
                        <div className="cast-name">{p.name}</div>
                        <div className="cast-role">{p.character}</div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {detail.recommendations?.length > 0 && (
                <section>
                  <h3 className="row-title" style={{ fontSize: '1.15rem', marginBottom: 14 }}>
                    Títulos relacionados
                  </h3>
                  <div className="row-scroll">
                    {detail.recommendations.slice(0, 12).map((rec) => (
                      <PosterCard
                        key={`${rec.media}-${rec.id}`}
                        item={rec}
                        onOpen={onSelectTitle}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
