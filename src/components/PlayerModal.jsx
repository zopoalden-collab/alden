import React, { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { RefreshCw, Subtitles, X } from 'lucide-react';
import { api } from '../lib/api.js';

export default function PlayerModal({ session, languages, onClose, onProgressSaved }) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const lastSavedRef = useRef(0);

  const [lang, setLang] = useState(session.lang || 'es-MX');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState('');
  const [sources, setSources] = useState([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [embeds, setEmbeds] = useState([]);
  const [useEmbed, setUseEmbed] = useState(false);
  const [excluded, setExcluded] = useState([]);
  const [subsList, setSubsList] = useState([]);
  const [activeSubUrl, setActiveSubUrl] = useState('');

  const isLive = session.mode === 'live';

  const destroyHls = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  }, []);

  const loadStream = useCallback(
    async (reqLang, nextExclude = [], fresh = false) => {
      setLoading(true);
      setError('');
      setUseEmbed(false);
      setSources([]);
      setEmbeds([]);
      setActiveIdx(0);
      destroyHls();

      try {
        if (isLive) {
          const res = await api.tvResolve(session.tvSource, session.tvId);
          if (!res.ok || !res.url) {
            throw new Error('Este canal no está disponible en este momento.');
          }
          setProvider(session.tvSource?.toUpperCase() || 'TV');
          setSources([{ label: 'Señal en vivo', url: res.url, type: 'hls' }]);
          return;
        }

        const res = await api.stream({
          media: session.media,
          id: session.tmdb_id,
          lang: reqLang,
          season: session.season || 1,
          episode: session.episode || 1,
          imdbId: session.imdb_id || '',
          fresh,
          exclude: nextExclude,
        });

        setProvider(res.provider || '');
        setEmbeds(res.embeds || []);
        if (res.ok && res.sources?.length) {
          setSources(res.sources);
        } else {
          setError(res.message || 'No se encontraron fuentes directas para este idioma.');
        }
      } catch (err) {
        setError(err.message || 'Error al buscar fuentes de video.');
      } finally {
        setLoading(false);
      }
    },
    [destroyHls, isLive, session]
  );

  useEffect(() => {
    loadStream(lang, []);
  }, [lang, loadStream]);

  useEffect(() => {
    if (isLive) return;
    api
      .subs({
        tmdbId: session.tmdb_id,
        imdbId: session.imdb_id || '',
        media: session.media,
        season: session.media === 'tv' ? session.season : undefined,
        episode: session.media === 'tv' ? session.episode : undefined,
        langs: 'es,en',
      })
      .then((res) => {
        if (res?.ok && Array.isArray(res.subs)) {
          setSubsList(res.subs.slice(0, 12));
        }
      })
      .catch(() => {});
  }, [isLive, session]);

  useEffect(() => {
    const video = videoRef.current;
    const src = sources[activeIdx];
    if (!video || !src || useEmbed) return;

    destroyHls();
    const url = src.url;
    const isHls = src.type === 'hls' || /\.m3u8/i.test(url) || url.includes('/api/hls');

    const failOver = () => {
      if (activeIdx + 1 < sources.length) {
        setActiveIdx((i) => i + 1);
      } else {
        setError('La fuente falló al reproducir. Prueba con otro servidor o idioma.');
      }
    };

    const seekStart = () => {
      if (!isLive && session.startAt > 15 && video.duration > session.startAt + 10) {
        try {
          video.currentTime = session.startAt;
        } catch {
          /* noop */
        }
      }
    };

    if (isHls && Hls.isSupported() && src.type !== 'mp4') {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: isLive,
        backBufferLength: 90,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        seekStart();
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            failOver();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            failOver();
          }
        }
      });
    } else {
      video.src = url;
      video.addEventListener('loadedmetadata', seekStart, { once: true });
      video.addEventListener('error', failOver, { once: true });
      video.play().catch(() => {});
    }

    return () => {
      destroyHls();
    };
  }, [activeIdx, destroyHls, isLive, session.startAt, sources, useEmbed]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleTimeUpdate = () => {
    if (isLive || !videoRef.current) return;
    const now = Date.now();
    if (now - lastSavedRef.current < 10000) return;
    lastSavedRef.current = now;
    const pos = videoRef.current.currentTime || 0;
    const dur = videoRef.current.duration || 0;
    if (pos < 5 || !dur) return;
    api
      .saveProgress({
        media: session.media,
        tmdb_id: session.tmdb_id,
        season: session.season || 0,
        episode: session.episode || 0,
        title: session.title,
        episode_title: session.episode_title || '',
        poster_path: session.poster_path || '',
        backdrop_path: session.backdrop_path || '',
        lang,
        position: pos,
        duration: dur,
      })
      .then(() => onProgressSaved?.())
      .catch(() => {});
  };

  const handleNextProvider = () => {
    const nextEx = provider ? [...excluded, provider] : excluded;
    setExcluded(nextEx);
    loadStream(lang, nextEx, true);
  };

  return (
    <div className="player-backdrop" role="dialog" aria-modal="true" aria-label="Reproductor Alden">
      <div className="player-topbar">
        <div>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', fontWeight: 600 }}>
            {session.title}
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            {session.episode_title || (isLive ? 'Transmisión en vivo' : 'Alden Player')}
            {provider ? ` · Fuente: ${provider}` : ''}
          </div>
        </div>

        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          <X size={16} />
          Cerrar
        </button>
      </div>

      <div className="player-stage">
        {useEmbed && embeds[0] ? (
          <iframe
            className="player-iframe"
            src={embeds[0]}
            allowFullScreen
            allow="autoplay; fullscreen; encrypted-media"
            title={session.title}
          />
        ) : (
          <video
            ref={videoRef}
            className="player-video"
            controls
            playsInline
            onTimeUpdate={handleTimeUpdate}
          >
            {activeSubUrl && (
              <track kind="subtitles" src={activeSubUrl} default label="Subtítulos" />
            )}
          </video>
        )}

        {loading && (
          <div className="player-status">
            <div className="spinner" />
            <div style={{ color: 'var(--ink-secondary)' }}>
              Buscando y verificando el mejor stream en {lang}…
            </div>
          </div>
        )}

        {!loading && error && !useEmbed && (
          <div className="player-status">
            <div style={{ maxWidth: 460, color: 'var(--ink-primary)', fontWeight: 500 }}>{error}</div>
            <div className="hero-buttons" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleNextProvider}>
                <RefreshCw size={14} />
                Probar otro proveedor
              </button>
              {embeds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setUseEmbed(true)}
                >
                  Abrir reproductor alternativo
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="player-controls-bar">
        <div className="lang-picker">
          {!isLive &&
            (languages || []).map((l) => (
              <button
                key={l.code}
                type="button"
                className={`chip ${lang === l.code ? 'active' : ''}`}
                onClick={() => {
                  setExcluded([]);
                  setLang(l.code);
                }}
              >
                {l.label_es || l.code}
              </button>
            ))}
        </div>

        <div className="lang-picker">
          {sources.map((src, idx) => (
            <button
              key={src.url}
              type="button"
              className={`chip ${!useEmbed && idx === activeIdx ? 'active' : ''}`}
              onClick={() => {
                setUseEmbed(false);
                setActiveIdx(idx);
              }}
            >
              {src.label}
            </button>
          ))}

          {!isLive && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleNextProvider}>
              <RefreshCw size={14} />
              Cambiar fuente
            </button>
          )}

          {subsList.length > 0 && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Subtitles size={15} color="var(--ink-secondary)" />
              <select
                className="filter-select"
                value={activeSubUrl}
                onChange={(e) => setActiveSubUrl(e.target.value)}
                aria-label="Seleccionar subtítulos"
              >
                <option value="">Sin subtítulos</option>
                {subsList.map((s) => (
                  <option key={s.file_id} value={`/api/subs/download?file_id=${s.file_id}`}>
                    {s.label || s.language}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
