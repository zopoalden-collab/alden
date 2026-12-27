import React, { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Maximize, Minimize, RefreshCw, Settings, Subtitles, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { getNativeBridge, isTvMode } from '../lib/tvNav.js';

function qualityTier(height = 0, width = 0) {
  const isLandscape = width >= height;
  if (height >= 2160 || (isLandscape && width >= 3800)) return 2160;
  if (height >= 1080 || (isLandscape && width >= 1900)) return 1080;
  if (height >= 720 || (isLandscape && width >= 1200)) return 720;
  if (height >= 480 || (isLandscape && width >= 800)) return 480;
  if (height >= 360 || (isLandscape && width >= 600)) return 360;
  return height || 0;
}

function labelForTier(tier) {
  if (tier >= 2160) return '4K';
  if (tier >= 1080) return '1080p Full HD';
  if (tier >= 720) return '720p HD';
  if (tier >= 480) return '480p';
  if (tier >= 360) return '360p';
  return tier > 0 ? `${tier}p` : 'Auto';
}

function buildQualityOptions(levels = []) {
  const byTier = new Map();
  levels.forEach((lvl, index) => {
    const tier = qualityTier(lvl?.height || 0, lvl?.width || 0);
    if (!tier) return;
    const bitrate = lvl?.bitrate || 0;
    const prev = byTier.get(tier);
    if (!prev || bitrate > prev.bitrate) {
      byTier.set(tier, {
        index,
        tier,
        bitrate,
        label: labelForTier(tier),
      });
    }
  });
  return Array.from(byTier.values()).sort((a, b) => b.tier - a.tier);
}

export default function PlayerModal({ session, languages, onClose, onProgressSaved }) {
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const lastSavedRef = useRef(0);
  const hudTimerRef = useRef(null);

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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudText, setHudText] = useState('');
  const [qualityLevels, setQualityLevels] = useState([]);
  const [selectedQuality, setSelectedQuality] = useState(-1);
  const [activeTier, setActiveTier] = useState(0);

  const isLive = session.mode === 'live';

  const showHud = useCallback((text) => {
    setHudText(text);
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setHudText(''), 1100);
  }, []);

  const destroyHls = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  }, []);

  const syncVideoQuality = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const tier = qualityTier(video.videoHeight || 0, video.videoWidth || 0);
    if (tier > 0) {
      setActiveTier((prev) => (prev === tier ? prev : tier));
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
      setQualityLevels([]);
      setSelectedQuality(-1);
      setActiveTier(0);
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
    if (!video || !src || useEmbed) {
      setQualityLevels([]);
      setSelectedQuality(-1);
      setActiveTier(0);
      return;
    }

    setQualityLevels([]);
    setSelectedQuality(-1);
    setActiveTier(0);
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

    let onMeta = null;
    let onErr = null;

    if (isHls && Hls.isSupported() && src.type !== 'mp4') {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: isLive,
        backBufferLength: 90,
        capLevelToPlayerSize: false,
        startLevel: -1,
        abrEwmaDefaultEstimate: 5000000,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const options = buildQualityOptions(hls.levels || []);
        setQualityLevels(options);
        if (options.length === 1) {
          setActiveTier(options[0].tier);
        } else if (hls.currentLevel >= 0 && hls.levels?.[hls.currentLevel]) {
          const cur = hls.levels[hls.currentLevel];
          const tier = qualityTier(cur.height || 0, cur.width || 0);
          if (tier > 0) setActiveTier(tier);
        }
        seekStart();
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lvl = hls.levels?.[data.level];
        if (lvl) {
          const tier = qualityTier(lvl.height || 0, lvl.width || 0);
          if (tier > 0) setActiveTier(tier);
        }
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
      onMeta = () => {
        seekStart();
        syncVideoQuality();
      };
      onErr = failOver;
      video.addEventListener('loadedmetadata', onMeta, { once: true });
      video.addEventListener('error', onErr, { once: true });
      video.play().catch(() => {});
    }

    return () => {
      if (onMeta) video.removeEventListener('loadedmetadata', onMeta);
      if (onErr) video.removeEventListener('error', onErr);
      destroyHls();
    };
  }, [activeIdx, destroyHls, isLive, session.startAt, sources, syncVideoQuality, useEmbed]);

  useEffect(() => {
    const bridge = getNativeBridge();
    try {
      bridge?.setPlayerActive?.(true);
    } catch {
      /* noop */
    }
    return () => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      try {
        bridge?.setPlayerActive?.(false);
        bridge?.toggleLandscape?.(false);
      } catch {
        /* noop */
      }
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      setIsFullscreen(fs);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current || videoRef.current;
    if (!el) return;
    const bridge = getNativeBridge();
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document).catch(() => {});
      try {
        bridge?.toggleLandscape?.(false);
      } catch {
        /* noop */
      }
    } else {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        req.call(el).catch(() => {
          const vReq = videoRef.current?.requestFullscreen || videoRef.current?.webkitEnterFullscreen;
          if (vReq) vReq.call(videoRef.current);
        });
      } else if (videoRef.current?.webkitEnterFullscreen) {
        videoRef.current.webkitEnterFullscreen();
      }
      try {
        bridge?.toggleLandscape?.(true);
      } catch {
        /* noop */
      }
    }
  }, []);

  const handleMediaAction = useCallback(
    (action) => {
      const video = videoRef.current;
      if (!video) return;
      if (action === 'toggle') {
        if (video.paused) {
          video.play().catch(() => {});
          showHud('Reproduciendo');
        } else {
          video.pause();
          showHud('En pausa');
        }
      } else if (action === 'play') {
        video.play().catch(() => {});
        showHud('Reproduciendo');
      } else if (action === 'pause') {
        video.pause();
        showHud('En pausa');
      } else if (action === 'rw' && !isLive) {
        video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
        showHud('-10 s');
      } else if (action === 'ff' && !isLive) {
        const next = (video.currentTime || 0) + 10;
        video.currentTime = video.duration ? Math.min(video.duration, next) : next;
        showHud('+10 s');
      }
    },
    [isLive, showHud]
  );

  useEffect(() => {
    window.__aldenMediaKey = handleMediaAction;
    return () => {
      delete window.__aldenMediaKey;
    };
  }, [handleMediaAction]);

  useEffect(() => {
    if (!loading && !error && !useEmbed && isTvMode()) {
      setTimeout(() => {
        videoRef.current?.focus({ preventScroll: true });
      }, 60);
    }
  }, [loading, error, useEmbed]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
        return;
      }
      const videoFocused = document.activeElement === videoRef.current;
      if (videoFocused && !useEmbed) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleMediaAction('toggle');
        } else if (e.key === 'ArrowLeft' && !isLive) {
          e.preventDefault();
          handleMediaAction('rw');
        } else if (e.key === 'ArrowRight' && !isLive) {
          e.preventDefault();
          handleMediaAction('ff');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleMediaAction, isLive, onClose, toggleFullscreen, useEmbed]);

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

  const handleQualityChange = (e) => {
    const nextLevel = Number(e.target.value);
    setSelectedQuality(nextLevel);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = nextLevel;
    }
    if (nextLevel === -1) {
      showHud('Calidad: Auto');
    } else {
      const match = qualityLevels.find((q) => q.index === nextLevel);
      showHud(`Calidad: ${match ? match.label : 'Manual'}`);
    }
  };

  const handleNextProvider = () => {
    const nextEx = provider ? [...excluded, provider] : excluded;
    setExcluded(nextEx);
    loadStream(lang, nextEx, true);
  };

  return (
    <div className="player-backdrop" role="dialog" aria-modal="true" aria-label="Reproductor Alden">
      <div className="player-topbar">
        <div className="player-meta">
          <div className="player-title">{session.title}</div>
          <div className="player-subtitle">
            {session.episode_title || (isLive ? 'Transmisión en vivo' : 'Alden Player')}
            {provider ? ` · Fuente: ${provider}` : ''}
          </div>
        </div>

        <div className="player-top-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
            <span className="hide-xs">{isFullscreen ? 'Salir' : 'Pantalla completa'}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
            Cerrar
          </button>
        </div>
      </div>

      <div ref={stageRef} className="player-stage">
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
            tabIndex={0}
            onLoadedMetadata={syncVideoQuality}
            onTimeUpdate={handleTimeUpdate}
          >
            {activeSubUrl && (
              <track kind="subtitles" src={activeSubUrl} default label="Subtítulos" />
            )}
          </video>
        )}

        {hudText && <div className="player-hud">{hudText}</div>}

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

          {!useEmbed && qualityLevels.length > 1 && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Settings size={15} color="var(--ink-secondary)" />
              <select
                className="filter-select"
                value={selectedQuality}
                onChange={handleQualityChange}
                aria-label="Seleccionar calidad de video"
              >
                <option value={-1}>
                  {activeTier > 0 ? `Auto (${labelForTier(activeTier)})` : 'Auto'}
                </option>
                {qualityLevels.map((q) => (
                  <option key={q.index} value={q.index}>
                    {q.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {!useEmbed && qualityLevels.length <= 1 && activeTier > 0 && (
            <span
              className="chip"
              title="Única calidad disponible en esta fuente"
              style={{ pointerEvents: 'none' }}
            >
              {labelForTier(activeTier)}
            </span>
          )}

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
