import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Play,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import DetailModal from '../components/DetailModal.jsx';
import PlayerModal from '../components/PlayerModal.jsx';
import LiveTVView from '../components/LiveTVView.jsx';
import SettingsView from '../components/SettingsView.jsx';

const NAV_ITEMS = [
  { id: 'home', label: 'Inicio' },
  { id: 'tv', label: 'Series' },
  { id: 'movie', label: 'Películas' },
  { id: 'new_popular', label: 'Novedades más vistas' },
  { id: 'anime', label: 'Anime' },
  { id: 'live', label: 'TV en vivo' },
  { id: 'mylist', label: 'Mi lista' },
];

const DEFAULT_LANG_KEY = 'alden_default_lang';
const PREFS_STORAGE_KEY = 'alden_preferences';
const PROFILE_STORAGE_KEY = 'alden_profile';

const DEFAULT_PREFERENCES = {
  default_lang: 'es-MX',
  autoplay_next: true,
  autoplay_countdown_sec: 8,
  subtitle_lang: 'es',
  subtitles_enabled: false,
  quality: 'auto',
  theme: 'obsidian',
};

const DEFAULT_PROFILE = {
  id: 1,
  display_name: 'Alden',
  avatar_url: '',
  avatar_color: '#e50914',
  bio: '',
  updated_at: 0,
};

function readStorageJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* noop */
  }
}

function readDefaultLang() {
  try {
    const direct = localStorage.getItem(DEFAULT_LANG_KEY);
    if (direct) return direct;
    return readStorageJson(PREFS_STORAGE_KEY, DEFAULT_PREFERENCES).default_lang || 'es-MX';
  } catch {
    return 'es-MX';
  }
}

function resolveTmdbId(item) {
  for (const candidate of [item?.tmdb_id, item?.id]) {
    if (candidate === undefined || candidate === null) continue;
    const text = String(candidate).trim();
    if (/^\d+$/.test(text)) {
      const num = Number(text);
      if (Number.isSafeInteger(num) && num > 0) return num;
    }
  }
  return null;
}

function itemKey(item) {
  const media = item?.media || 'movie';
  const id = item?.tmdb_id ?? item?.id ?? '';
  return `${media}-${id}`;
}

function isSavedInWatchlist(watchlist, item) {
  if (!item) return false;
  const targetMedia = item.media || 'movie';
  const targetId = String(item.tmdb_id ?? item.id ?? '');
  return watchlist.some(
    (w) => (w.media || 'movie') === targetMedia && String(w.tmdb_id ?? w.id ?? '') === targetId
  );
}

function sanitizeAvatarUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return value;
  } catch {
    /* noop */
  }
  return '';
}

function buildYearOptions() {
  const current = new Date().getFullYear();
  const years = [];
  for (let y = current; y >= 1980; y -= 1) years.push(y);
  return years;
}

const YEAR_OPTIONS = buildYearOptions();

function PCCard({
  item,
  grid = false,
  inList = false,
  progressPct = 0,
  subtitle = '',
  rank = 0,
  onPlay,
  onInfo,
  onToggleList,
  onRemove,
}) {
  const backdrop = item?.backdrop_path || '';
  const poster = item?.poster_path || '';
  const imageSrc = backdrop || poster;
  const usingPosterFallback = !backdrop && Boolean(poster);
  const title = item?.title || item?.name || 'Título';
  const safeProgress = Number.isFinite(Number(progressPct))
    ? Math.max(0, Math.min(100, Number(progressPct)))
    : 0;
  const rating = Number(item?.vote_average || 0);
  const matchPct = rating > 0 ? Math.min(99, Math.round(rating * 10)) : 0;

  return (
    <article className={`pc-card ${grid ? 'pc-card-grid-item' : ''}`}>
      {imageSrc ? (
        <img
          src={imageSrc}
          alt={title}
          loading="lazy"
          decoding="async"
          className={`pc-card-img ${usingPosterFallback ? 'is-poster-fallback' : ''}`}
        />
      ) : (
        <div className="pc-card-fallback">{title}</div>
      )}

      <img src="/alden-mark.svg" alt="" className="pc-card-mark" aria-hidden="true" />

      {rank >= 1 && rank <= 10 && (
        <div className="pc-card-top10" aria-label={`Top ${rank}`}>
          <span>TOP</span>
          <strong>{rank}</strong>
        </div>
      )}

      <div className="pc-card-shade" aria-hidden="true" />

      <div className="pc-card-actions">
        {onPlay && (
          <button
            type="button"
            className="pc-card-action-btn is-play"
            onClick={(e) => {
              e.stopPropagation();
              onPlay(item);
            }}
            title={`Reproducir ${title}`}
            aria-label={`Reproducir ${title}`}
          >
            <Play size={13} fill="currentColor" style={{ marginLeft: 1 }} />
          </button>
        )}

        {onToggleList && (
          <button
            type="button"
            className={`pc-card-action-btn ${inList ? 'is-saved' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleList(item);
            }}
            title={inList ? 'Quitar de Mi lista' : 'Agregar a Mi lista'}
            aria-label={inList ? `Quitar ${title} de Mi lista` : `Agregar ${title} a Mi lista`}
          >
            {inList ? <Check size={13} strokeWidth={2.8} /> : <Plus size={14} />}
          </button>
        )}

        {onRemove && (
          <button
            type="button"
            className="pc-card-action-btn"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(item);
            }}
            title="Quitar de Continuar viendo"
            aria-label={`Quitar ${title} de Continuar viendo`}
          >
            <X size={13} />
          </button>
        )}

        <button
          type="button"
          className="pc-card-action-btn"
          onClick={(e) => {
            e.stopPropagation();
            onInfo(item);
          }}
          title="Más información"
          aria-label={`Más información sobre ${title}`}
        >
          <Info size={13} />
        </button>
      </div>

      <button
        type="button"
        className="pc-card-hit"
        onClick={() => onInfo(item)}
        aria-label={`Ver ${title}`}
      />

      <div className="pc-card-caption">
        <h3 className="pc-card-title">{title}</h3>
        <div className="pc-card-sub">
          {subtitle ? (
            <span>{subtitle}</span>
          ) : (
            <>
              {matchPct > 0 && <span className="pc-card-match">{matchPct}% para ti</span>}
              {item?.year && <span>{item.year}</span>}
              {item?.media === 'tv' && <span>Serie</span>}
            </>
          )}
        </div>
      </div>

      {safeProgress > 0 && (
        <div className="pc-card-progress" aria-hidden="true">
          <span style={{ width: `${Math.max(4, safeProgress)}%` }} />
        </div>
      )}
    </article>
  );
}

function PCRow({ title, items, watchlist, isTop10 = false, link, onOpenLink, onPlay, onInfo, onToggleList, onRemove }) {
  const trackRef = useRef(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateArrows = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 8);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(updateArrows);
    window.addEventListener('resize', updateArrows);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateArrows);
    };
  }, [items?.length, updateArrows]);

  const scrollPage = (dir) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.82), behavior: 'smooth' });
  };

  if (!Array.isArray(items) || items.length === 0) return null;

  return (
    <section className="pc-row">
      <div className="pc-row-head">
        {link && onOpenLink ? (
          <button
            type="button"
            className="pc-row-title-btn"
            onClick={() => onOpenLink(link)}
          >
            <span>{title}</span>
            <ChevronRight size={18} strokeWidth={2.6} />
            <span className="pc-row-title-explore">Explorar todo</span>
          </button>
        ) : (
          <h2 className="pc-row-title">{title}</h2>
        )}
      </div>

      <div className="pc-row-track-wrap">
        {canPrev && (
          <button
            type="button"
            className="pc-row-arrow is-prev"
            onClick={() => scrollPage(-1)}
            aria-label={`Anterior en ${title}`}
          >
            <ChevronLeft size={30} strokeWidth={2.2} />
          </button>
        )}

        <div ref={trackRef} className="pc-row-track" onScroll={updateArrows}>
          {items.map((item, idx) => {
            const pct =
              item?.duration > 0 ? Math.round((Number(item.position || 0) / Number(item.duration)) * 100) : 0;
            const hasSeason =
              item?.media === 'tv' && item?.season !== undefined && item?.season !== null;
            const sub = item?.__subtitle
              ? item.__subtitle
              : hasSeason && pct > 0
                ? `${Number(item.season) === 0 ? `ESP E${item.episode || 1}` : `T${item.season} E${item.episode || 1}`} · ${pct}%`
                : pct > 0
                  ? `${pct}% visto`
                  : '';

            const card = (
              <PCCard
                item={item}
                inList={isSavedInWatchlist(watchlist, item)}
                progressPct={pct}
                subtitle={sub}
                rank={isTop10 ? idx + 1 : 0}
                onPlay={onPlay}
                onInfo={onInfo}
                onToggleList={onToggleList}
                onRemove={onRemove}
              />
            );

            if (isTop10) {
              return (
                <div className="pc-top10-item" key={`${title}-${itemKey(item)}-${idx}`}>
                  <span className="pc-top10-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  {card}
                </div>
              );
            }

            return <React.Fragment key={`${title}-${itemKey(item)}-${idx}`}>{card}</React.Fragment>;
          })}
        </div>

        {canNext && (
          <button
            type="button"
            className="pc-row-arrow is-next"
            onClick={() => scrollPage(1)}
            aria-label={`Siguiente en ${title}`}
          >
            <ChevronRight size={30} strokeWidth={2.2} />
          </button>
        )}
      </div>
    </section>
  );
}

export default function AldenPC() {
  const searchInputRef = useRef(null);
  const playReqIdRef = useRef(0);
  const libraryReqIdRef = useRef(0);

  const [tab, setTab] = useState('home');
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [health, setHealth] = useState(null);
  const [languages, setLanguages] = useState([]);
  const [defaultLang, setDefaultLang] = useState(() => readDefaultLang());
  const [preferences, setPreferences] = useState(() => ({
    ...readStorageJson(PREFS_STORAGE_KEY, DEFAULT_PREFERENCES),
    default_lang: readDefaultLang(),
  }));
  const [profile, setProfile] = useState(() =>
    readStorageJson(PROFILE_STORAGE_KEY, DEFAULT_PROFILE)
  );
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [homeData, setHomeData] = useState(null);
  const [loadingHome, setLoadingHome] = useState(true);
  const [spotlightIdx, setSpotlightIdx] = useState(0);
  const [failedLogos, setFailedLogos] = useState({});

  const [library, setLibrary] = useState({ watchlist: [], likes: [], history: [] });

  const [genres, setGenres] = useState([]);
  const [selectedGenre, setSelectedGenre] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [sortBy, setSortBy] = useState('popularity.desc');
  const [page, setPage] = useState(1);
  const [kidsMedia, setKidsMedia] = useState('movie');
  const [discoverData, setDiscoverData] = useState({ results: [], total_pages: 1, page: 1 });
  const [loadingDiscover, setLoadingDiscover] = useState(false);

  const [newPopularData, setNewPopularData] = useState({ results: [], rows: [], total_pages: 1, page: 1 });
  const [loadingNewPopular, setLoadingNewPopular] = useState(false);

  const [detailTarget, setDetailTarget] = useState(null);
  const [playerSession, setPlayerSession] = useState(null);

  const refreshLibrary = useCallback(() => {
    const reqId = ++libraryReqIdRef.current;
    api
      .library()
      .then((res) => {
        if (reqId !== libraryReqIdRef.current || !res) return;
        setLibrary({
          watchlist: Array.isArray(res.watchlist) ? res.watchlist : [],
          likes: Array.isArray(res.likes) ? res.likes : [],
          history: Array.isArray(res.history) ? res.history : [],
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled((window.scrollY ?? 0) > 20);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Keyboard shortcuts for desktop PC experience
  useEffect(() => {
    const onKeyDown = (e) => {
      if (playerSession || detailTarget) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (e.key === 'Escape') {
          if (searchQuery) {
            setSearchQuery('');
          } else {
            setSearchOpen(false);
            e.target.blur();
          }
        }
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key === 'Escape' && searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerSession, detailTarget, searchOpen, searchQuery]);

  // Initial load: health, library, home, preferences, profile
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();

    api
      .health({ signal: controller.signal })
      .then((res) => {
        if (!alive || !res) return;
        setHealth(res);
        setLanguages(Array.isArray(res.languages) ? res.languages : []);
      })
      .catch(() => {});

    refreshLibrary();

    api
      .home({ signal: controller.signal })
      .then((res) => {
        if (alive && res) setHomeData(res);
      })
      .catch(() => {
        if (alive) setHomeData({ tmdb_configured: false, rows: [] });
      })
      .finally(() => {
        if (alive) setLoadingHome(false);
      });

    api
      .getPreferences({ signal: controller.signal })
      .then((res) => {
        if (!alive || !res?.preferences) return;
        const merged = { ...DEFAULT_PREFERENCES, ...res.preferences };
        if (Number(res.updated_at || 0) > 0) {
          setPreferences(merged);
          writeStorageJson(PREFS_STORAGE_KEY, merged);
          if (merged.default_lang) setDefaultLang(merged.default_lang);
        }
      })
      .catch(() => {});

    api
      .getProfile({ signal: controller.signal })
      .then((res) => {
        if (!alive || !res?.profile) return;
        const merged = { ...DEFAULT_PROFILE, ...res.profile };
        setProfile(merged);
        writeStorageJson(PROFILE_STORAGE_KEY, merged);
      })
      .catch(() => {});

    return () => {
      alive = false;
      controller.abort();
    };
  }, [refreshLibrary]);

  useEffect(() => {
    try {
      localStorage.setItem(DEFAULT_LANG_KEY, defaultLang);
    } catch {
      /* noop */
    }
  }, [defaultLang]);

  const spotlights = useMemo(() => {
    const raw = Array.isArray(homeData?.spotlight) ? homeData.spotlight : [];
    const list = raw.length ? raw : homeData?.hero ? [homeData.hero] : [];
    return list.slice(0, 6);
  }, [homeData]);

  // Auto-rotate hero spotlight subtly on Home
  useEffect(() => {
    if (tab !== 'home' || spotlights.length <= 1 || detailTarget || playerSession) return undefined;
    const timer = setInterval(() => {
      setSpotlightIdx((prev) => (prev + 1) % spotlights.length);
    }, 11000);
    return () => clearInterval(timer);
  }, [tab, spotlights.length, detailTarget, playerSession]);

  // Debounced live search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return undefined;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .search(q, 1, { signal: controller.signal })
        .then((res) => {
          setSearchResults(Array.isArray(res?.results) ? res.results : []);
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  // Load genres for movie / tv
  useEffect(() => {
    if (tab !== 'movie' && tab !== 'tv') {
      setGenres([]);
      return undefined;
    }
    let alive = true;
    api
      .genres(tab)
      .then((res) => {
        if (alive) setGenres(Array.isArray(res?.genres) ? res.genres : []);
      })
      .catch(() => {
        if (alive) setGenres([]);
      });
    return () => {
      alive = false;
    };
  }, [tab]);

  // Load discover catalog for movie / tv / anime / kids
  useEffect(() => {
    if (!['movie', 'tv', 'anime', 'kids'].includes(tab)) return undefined;
    const controller = new AbortController();
    setLoadingDiscover(true);

    const req =
      tab === 'anime'
        ? api.discover(
            {
              media: 'tv',
              year: selectedYear,
              sort: sortBy,
              page,
              anime: true,
            },
            { signal: controller.signal }
          )
        : tab === 'kids'
          ? api.discover(
              {
                media: kidsMedia,
                genre: kidsMedia === 'tv' ? '10762' : '10751',
                year: selectedYear,
                sort: sortBy,
                page,
              },
              { signal: controller.signal }
            )
          : api.discover(
              {
                media: tab,
                genre: selectedGenre,
                year: selectedYear,
                sort: sortBy,
                page,
              },
              { signal: controller.signal }
            );

    req
      .then((res) => {
        if (!res) return;
        setDiscoverData({
          results: Array.isArray(res.results) ? res.results : [],
          total_pages: Number(res.total_pages || 1),
          page: Number(res.page || page),
        });
      })
      .catch(() => {})
      .finally(() => setLoadingDiscover(false));

    return () => controller.abort();
  }, [tab, selectedGenre, selectedYear, sortBy, page, kidsMedia]);

  // Load Novedades más vistas
  useEffect(() => {
    if (tab !== 'new_popular') return undefined;
    const controller = new AbortController();
    setLoadingNewPopular(true);
    api
      .newPopular(page, { signal: controller.signal })
      .then((res) => {
        if (!res) return;
        setNewPopularData({
          results: Array.isArray(res.results) ? res.results : [],
          rows: Array.isArray(res.rows) ? res.rows : [],
          total_pages: Number(res.total_pages || 1),
          page: Number(res.page || page),
        });
      })
      .catch(() => {})
      .finally(() => setLoadingNewPopular(false));
    return () => controller.abort();
  }, [tab, page]);

  const handleNavigate = (nextTab) => {
    setTab(nextTab);
    setSelectedGenre('');
    setSelectedYear('');
    setSortBy('popularity.desc');
    setPage(1);
    if (nextTab !== 'search') {
      setSearchQuery('');
      setSearchOpen(false);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenRowLink = (link) => {
    if (!link?.tab) return;
    if (link.tab === 'asia') {
      handleNavigate('tv');
      return;
    }
    setTab(link.tab);
    setSelectedGenre(link.genre || '');
    setSelectedYear('');
    setSortBy(link.sort || 'popularity.desc');
    setPage(1);
    setSearchQuery('');
    setSearchOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleToggleWatchlist = useCallback(
    (item) => {
      if (!item) return;
      const payload = {
        media: item.media || 'movie',
        tmdb_id: item.tmdb_id ?? item.id,
        id: item.tmdb_id ?? item.id,
        title: item.title || item.name || '',
        poster_path: item.poster_path || '',
        backdrop_path: item.backdrop_path || '',
        year: item.year || '',
        vote_average: item.vote_average || 0,
      };
      api
        .toggleWatchlist(payload)
        .then(() => refreshLibrary())
        .catch(() => {});
    },
    [refreshLibrary]
  );

  const handleRemoveHistoryItem = useCallback(
    (item) => {
      const media = item?.media;
      const tmdbId = item?.tmdb_id ?? item?.id;
      if (!media || tmdbId === undefined || tmdbId === null || tmdbId === '') return;
      setLibrary((prev) => ({
        ...prev,
        history: (prev.history || []).filter(
          (h) => !(h.media === media && String(h.tmdb_id ?? h.id) === String(tmdbId))
        ),
      }));
      api
        .clearHistory(media, tmdbId)
        .then(() => refreshLibrary())
        .catch(() => refreshLibrary());
    },
    [refreshLibrary]
  );

  const openDirectPlayback = useCallback(
    (item, { season, episode, episode_title = '', lang, startAt = 0 } = {}) => {
      const media = item?.media || 'movie';
      const tmdbId = resolveTmdbId(item);
      if (!tmdbId) return;
      const useLang = lang || defaultLang;
      const safeSeason = media === 'tv' ? Number(season ?? 1) : 1;
      const safeEpisode = media === 'tv' ? Number(episode ?? 1) : 1;
      playReqIdRef.current += 1;

      setDetailTarget(null);
      setPlayerSession({
        mode: 'vod',
        media,
        tmdb_id: tmdbId,
        id: tmdbId,
        imdb_id: item.imdb_id || '',
        title: item.title || item.name || 'Título',
        poster_path: item.poster_path || '',
        backdrop_path: item.backdrop_path || '',
        year: item.year || '',
        lang: useLang,
        season: safeSeason,
        episode: safeEpisode,
        episode_title:
          episode_title ||
          (media === 'tv'
            ? safeSeason === 0
              ? `ESP E${safeEpisode}`
              : `T${safeSeason}:E${safeEpisode}`
            : ''),
        startAt: Number(startAt || 0),
        episodes: [],
      });
    },
    [defaultLang]
  );

  const handlePlayNextEpisode = useCallback(
    (nextEp, context = {}) => {
      const item = context.item || playerSession;
      if (!item || !nextEp) return;
      openDirectPlayback(item, {
        season: nextEp.season_number ?? context.season ?? item.season ?? 1,
        episode: nextEp.episode_number ?? 1,
        episode_title: nextEp.name || '',
        lang: context.lang || item.lang || defaultLang,
        startAt: 0,
      });
    },
    [playerSession, openDirectPlayback, defaultLang]
  );

  const handlePlayChannel = useCallback((ch) => {
    playReqIdRef.current += 1;
    setPlayerSession({
      mode: 'live',
      tvSource: ch.source,
      tvId: ch.id,
      title: ch.name,
      episode_title: `${ch.group} · En vivo`,
      lang: 'es-MX',
    });
  }, []);

  const handleResumeHistory = useCallback(
    (item) => {
      const pos = Number(item?.position || 0);
      const dur = Number(item?.duration || 0);
      const isFinished = dur > 0 && pos / dur >= 0.92;
      openDirectPlayback(item, {
        season: item?.season,
        episode: item?.episode,
        episode_title: item?.episode_title || '',
        lang: item?.lang || defaultLang,
        startAt: isFinished ? 0 : pos,
      });
    },
    [defaultLang, openDirectPlayback]
  );

  const hero = spotlights[spotlightIdx] || homeData?.hero;
  const heroBg = hero?.backdrop_path || hero?.hero_poster_path || hero?.poster_path || '';
  const heroLogo = hero?.logo_path && !failedLogos[hero.logo_path] ? hero.logo_path : '';
  const heroInList = isSavedInWatchlist(library.watchlist, hero);

  const avatarUrl = sanitizeAvatarUrl(profile?.avatar_url);
  const displayName = String(profile?.display_name || '').trim() || 'Alden';
  const avatarInitial = Array.from(displayName)[0]?.toUpperCase() || 'A';

  const isSearchActive = searchQuery.trim().length > 0;
  const navSolid = scrolled || tab !== 'home' || isSearchActive;

  const discoverTitle =
    tab === 'movie'
      ? 'Películas'
      : tab === 'tv'
        ? 'Series'
        : tab === 'anime'
          ? 'Anime'
          : tab === 'kids'
            ? 'Infantil y Familia'
            : 'Catálogo';

  return (
    <div className="pc-shell">
      <header className={`pc-nav ${scrolled ? 'is-scrolled' : ''} ${navSolid ? 'is-solid' : ''}`}>
        <div className="pc-nav-left">
          <button
            type="button"
            className="pc-brand"
            onClick={() => handleNavigate('home')}
            aria-label="Alden PC — Ir al inicio"
          >
            <img src="/alden-mark.svg" alt="" className="pc-brand-mark" />
            <span className="pc-brand-word">ALDEN</span>
            <span className="pc-brand-tag">PC</span>
          </button>

          <nav className="pc-nav-links" aria-label="Navegación principal">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`pc-nav-link ${tab === item.id && !isSearchActive ? 'is-active' : ''}`}
                aria-current={tab === item.id && !isSearchActive ? 'page' : undefined}
                onClick={() => handleNavigate(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="pc-nav-right">
          <div className={`pc-search-wrap ${searchOpen || isSearchActive ? 'is-open' : ''}`}>
            <button
              type="button"
              className="pc-search-icon-btn"
              onClick={() => {
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    requestAnimationFrame(() => searchInputRef.current?.focus());
                  }
                  return next;
                });
              }}
              aria-label="Buscar títulos"
              title="Buscar (/)"
            >
              <Search size={19} strokeWidth={2.2} />
            </button>
            <input
              ref={searchInputRef}
              type="search"
              className="pc-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Títulos, series, anime..."
              aria-label="Buscar películas, series o anime"
            />
            {isSearchActive && (
              <button
                type="button"
                className="pc-search-clear"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Limpiar búsqueda"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`pc-nav-kids ${tab === 'kids' && !isSearchActive ? 'is-active' : ''}`}
            onClick={() => handleNavigate('kids')}
            title="Contenido infantil y familiar"
          >
            INFANTIL
          </button>

          <button
            type="button"
            className={`pc-nav-icon-btn ${tab === 'settings' && !isSearchActive ? 'is-active' : ''}`}
            onClick={() => handleNavigate('settings')}
            aria-label="Ajustes"
            title="Ajustes"
          >
            <Settings size={18} />
          </button>

          <button
            type="button"
            className="pc-avatar-btn"
            onClick={() => handleNavigate('mylist')}
            aria-label={`Perfil de ${displayName}`}
            title={displayName}
          >
            {avatarUrl && !avatarFailed ? (
              <img src={avatarUrl} alt="" onError={() => setAvatarFailed(true)} />
            ) : (
              avatarInitial
            )}
          </button>
        </div>
      </header>

      <main className={`pc-main ${tab !== 'home' || isSearchActive ? 'is-page' : ''}`}>
        {isSearchActive ? (
          <section>
            <div className="pc-page-header">
              <div>
                <h1 className="pc-page-title">Resultados para “{searchQuery.trim()}”</h1>
                <p className="pc-page-subtitle">
                  {searching
                    ? 'Buscando en el catálogo...'
                    : `${searchResults.length} títulos encontrados`}
                </p>
              </div>
            </div>

            {searching ? (
              <div className="pc-loading-screen">
                <div className="spinner" />
              </div>
            ) : searchResults.length === 0 ? (
              <div className="pc-empty">
                No encontramos coincidencias para esa búsqueda. Prueba con otro título.
              </div>
            ) : (
              <div className="pc-grid">
                {searchResults.map((item) => (
                  <PCCard
                    key={itemKey(item)}
                    item={item}
                    grid
                    inList={isSavedInWatchlist(library.watchlist, item)}
                    onPlay={openDirectPlayback}
                    onInfo={(t) => setDetailTarget(t)}
                    onToggleList={handleToggleWatchlist}
                  />
                ))}
              </div>
            )}
          </section>
        ) : tab === 'home' ? (
          loadingHome ? (
            <div className="pc-loading-screen">
              <div className="spinner" />
            </div>
          ) : (
            <>
              {hero && (
                <section className="pc-hero">
                  {heroBg && (
                    <div
                      className="pc-hero-bg"
                      style={{ backgroundImage: `url(${heroBg})` }}
                      aria-hidden="true"
                    />
                  )}
                  <div className="pc-hero-vignette-left" aria-hidden="true" />
                  <div className="pc-hero-vignette-bottom" aria-hidden="true" />

                  <div className="pc-hero-content">
                    <div className="pc-hero-kicker">
                      <img src="/alden-mark.svg" alt="" />
                      <span>{hero.media === 'tv' ? 'Serie destacada' : 'Película destacada'}</span>
                    </div>

                    {heroLogo ? (
                      <img
                        src={heroLogo}
                        alt={hero.title}
                        className="pc-hero-logo"
                        onError={() =>
                          setFailedLogos((prev) => ({ ...prev, [heroLogo]: true }))
                        }
                      />
                    ) : (
                      <h1 className="pc-hero-title">{hero.title}</h1>
                    )}

                    <div className="pc-hero-meta">
                      {hero.vote_average > 0 && (
                        <span style={{ color: '#46d369' }}>
                          {Math.min(99, Math.round(Number(hero.vote_average) * 10))}% para ti
                        </span>
                      )}
                      {hero.year && (
                        <>
                          <span className="pc-hero-meta-dot">•</span>
                          <span>{hero.year}</span>
                        </>
                      )}
                      {Array.isArray(hero.genres) && hero.genres.length > 0 && (
                        <>
                          <span className="pc-hero-meta-dot">•</span>
                          <span>{hero.genres.slice(0, 3).join(' · ')}</span>
                        </>
                      )}
                    </div>

                    {hero.overview && <p className="pc-hero-overview">{hero.overview}</p>}

                    <div className="pc-hero-actions">
                      <button
                        type="button"
                        className="pc-btn-play"
                        onClick={() =>
                          openDirectPlayback(hero, {
                            season: 1,
                            episode: 1,
                            lang: defaultLang,
                            startAt: 0,
                          })
                        }
                      >
                        <Play size={19} fill="currentColor" style={{ marginLeft: 1 }} />
                        <span>Reproducir</span>
                      </button>

                      <button
                        type="button"
                        className="pc-btn-secondary"
                        onClick={() => handleToggleWatchlist(hero)}
                      >
                        {heroInList ? <Check size={19} /> : <Plus size={20} />}
                        <span>{heroInList ? 'En mi lista' : 'Mi lista'}</span>
                      </button>

                      <button
                        type="button"
                        className="pc-btn-secondary"
                        onClick={() => setDetailTarget(hero)}
                      >
                        <Info size={18} />
                        <span>Más info</span>
                      </button>
                    </div>
                  </div>

                  <div className="pc-hero-right-badge">
                    <span className="pc-hero-rating-chip">
                      {hero.year ? `HD · ${hero.year}` : hero.media === 'tv' ? 'SERIE HD' : 'PELÍCULA HD'}
                    </span>
                  </div>

                  {spotlights.length > 1 && (
                    <div className="pc-hero-dots" role="tablist" aria-label="Títulos destacados">
                      {spotlights.map((s, idx) => (
                        <button
                          key={`spot-${itemKey(s)}`}
                          type="button"
                          role="tab"
                          aria-selected={idx === spotlightIdx}
                          aria-label={`Destacado ${idx + 1}: ${s.title}`}
                          className={`pc-hero-dot ${idx === spotlightIdx ? 'is-active' : ''}`}
                          onClick={() => setSpotlightIdx(idx)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              <div className={`pc-rows-stack ${!hero ? 'no-hero' : ''}`}>
                {library.history?.length > 0 && (
                  <PCRow
                    title="Continuar viendo"
                    items={library.history.slice(0, 14)}
                    watchlist={library.watchlist}
                    onPlay={handleResumeHistory}
                    onInfo={(t) => setDetailTarget(t)}
                    onToggleList={handleToggleWatchlist}
                    onRemove={handleRemoveHistoryItem}
                  />
                )}

                {library.watchlist?.length > 0 && (
                  <PCRow
                    title="Mi lista"
                    items={library.watchlist.slice(0, 14)}
                    watchlist={library.watchlist}
                    link={{ tab: 'mylist' }}
                    onOpenLink={() => handleNavigate('mylist')}
                    onPlay={openDirectPlayback}
                    onInfo={(t) => setDetailTarget(t)}
                    onToggleList={handleToggleWatchlist}
                  />
                )}

                {(homeData?.rows || []).length > 0 ? (
                  (homeData.rows || []).map((row) => (
                    <PCRow
                      key={row.id}
                      title={row.title}
                      items={row.items || []}
                      watchlist={library.watchlist}
                      isTop10={row.style === 'top10'}
                      link={row.link}
                      onOpenLink={handleOpenRowLink}
                      onPlay={openDirectPlayback}
                      onInfo={(t) => setDetailTarget(t)}
                      onToggleList={handleToggleWatchlist}
                    />
                  ))
                ) : (
                  <div className="pc-empty" style={{ margin: '36px var(--pc-pad-x)' }}>
                    No se pudo cargar el catálogo en este momento. Revisa tu conexión o la clave
                    de TMDB en el servidor.
                  </div>
                )}
              </div>
            </>
          )
        ) : tab === 'mylist' ? (
          <section>
            <div className="pc-page-header">
              <div>
                <h1 className="pc-page-title">Mi lista</h1>
                <p className="pc-page-subtitle">
                  {library.watchlist.length === 1
                    ? '1 título guardado'
                    : `${library.watchlist.length} títulos guardados`}
                </p>
              </div>
            </div>

            {library.watchlist.length === 0 ? (
              <div className="pc-empty">
                Aún no tienes títulos en Mi lista. Pulsa <strong>+ Mi lista</strong> en cualquier
                película o serie para guardarla aquí.
              </div>
            ) : (
              <div className="pc-grid">
                {library.watchlist.map((item) => (
                  <PCCard
                    key={`wl-${itemKey(item)}`}
                    item={item}
                    grid
                    inList
                    onPlay={openDirectPlayback}
                    onInfo={(t) => setDetailTarget(t)}
                    onToggleList={handleToggleWatchlist}
                  />
                ))}
              </div>
            )}

            {library.history.length > 0 && (
              <>
                <h2 className="pc-grid-section-title">Continuar viendo</h2>
                <div className="pc-grid">
                  {library.history.slice(0, 18).map((item) => {
                    const pct =
                      item.duration > 0 ? Math.round((item.position / item.duration) * 100) : 0;
                    const subtitle =
                      item.media === 'tv' && item.season !== undefined && item.season !== null
                        ? `${Number(item.season) === 0 ? `ESP E${item.episode || 1}` : `T${item.season} E${item.episode || 1}`} · ${pct}%`
                        : `${pct}% visto`;
                    return (
                      <PCCard
                        key={`hist-${itemKey(item)}`}
                        item={item}
                        grid
                        inList={isSavedInWatchlist(library.watchlist, item)}
                        progressPct={pct}
                        subtitle={subtitle}
                        onPlay={handleResumeHistory}
                        onInfo={(t) => setDetailTarget(t)}
                        onToggleList={handleToggleWatchlist}
                        onRemove={handleRemoveHistoryItem}
                      />
                    );
                  })}
                </div>
              </>
            )}
          </section>
        ) : tab === 'new_popular' ? (
          <section>
            <div className="pc-page-header">
              <div>
                <h1 className="pc-page-title">Novedades más vistas</h1>
                <p className="pc-page-subtitle">Lo que más se está reproduciendo hoy en Alden PC.</p>
              </div>
            </div>

            {loadingNewPopular ? (
              <div className="pc-loading-screen">
                <div className="spinner" />
              </div>
            ) : (
              <>
                <div className="pc-grid">
                  {(newPopularData.results || []).map((item) => (
                    <PCCard
                      key={`np-${itemKey(item)}`}
                      item={item}
                      grid
                      inList={isSavedInWatchlist(library.watchlist, item)}
                      onPlay={openDirectPlayback}
                      onInfo={(t) => setDetailTarget(t)}
                      onToggleList={handleToggleWatchlist}
                    />
                  ))}
                </div>

                {newPopularData.total_pages > 1 && (
                  <div className="pc-pagination">
                    <button
                      type="button"
                      className="pc-page-btn"
                      disabled={page <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Anterior
                    </button>
                    <span style={{ color: '#b8b8b8', fontSize: 13.5 }}>
                      Página {page} de {Math.min(20, newPopularData.total_pages)}
                    </span>
                    <button
                      type="button"
                      className="pc-page-btn"
                      disabled={page >= Math.min(20, newPopularData.total_pages)}
                      onClick={() => {
                        setPage((p) => p + 1);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Siguiente
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : ['movie', 'tv', 'anime', 'kids'].includes(tab) ? (
          <section>
            <div className="pc-page-header">
              <div>
                <h1 className="pc-page-title">{discoverTitle}</h1>
                <p className="pc-page-subtitle">
                  {tab === 'kids'
                    ? 'Películas y series familiares seleccionadas para disfrutar en PC.'
                    : 'Explora en formato panorámico con filtros rápidos.'}
                </p>
              </div>

              <div className="pc-filters">
                {tab === 'kids' && (
                  <div className="pc-segment-tabs" role="tablist">
                    <button
                      type="button"
                      className={`pc-segment-btn ${kidsMedia === 'movie' ? 'is-active' : ''}`}
                      onClick={() => {
                        setKidsMedia('movie');
                        setPage(1);
                      }}
                    >
                      Películas
                    </button>
                    <button
                      type="button"
                      className={`pc-segment-btn ${kidsMedia === 'tv' ? 'is-active' : ''}`}
                      onClick={() => {
                        setKidsMedia('tv');
                        setPage(1);
                      }}
                    >
                      Series
                    </button>
                  </div>
                )}

                {(tab === 'movie' || tab === 'tv') && genres.length > 0 && (
                  <select
                    className="pc-select"
                    value={selectedGenre}
                    onChange={(e) => {
                      setSelectedGenre(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filtrar por género"
                  >
                    <option value="">Todos los géneros</option>
                    {genres.map((g) => (
                      <option key={g.id} value={String(g.id)}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  className="pc-select"
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filtrar por año"
                >
                  <option value="">Todos los años</option>
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                </select>

                <select
                  className="pc-select"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Ordenar catálogo"
                >
                  <option value="popularity.desc">Más populares</option>
                  <option value="vote_average.desc">Mejor valorados</option>
                  <option value="primary_release_date.desc">Más recientes</option>
                </select>
              </div>
            </div>

            {loadingDiscover ? (
              <div className="pc-loading-screen">
                <div className="spinner" />
              </div>
            ) : discoverData.results.length === 0 ? (
              <div className="pc-empty">
                No hay resultados con los filtros seleccionados.
              </div>
            ) : (
              <>
                <div className="pc-grid">
                  {discoverData.results.map((item) => (
                    <PCCard
                      key={`disc-${itemKey(item)}`}
                      item={item}
                      grid
                      inList={isSavedInWatchlist(library.watchlist, item)}
                      onPlay={openDirectPlayback}
                      onInfo={(t) => setDetailTarget(t)}
                      onToggleList={handleToggleWatchlist}
                    />
                  ))}
                </div>

                {discoverData.total_pages > 1 && (
                  <div className="pc-pagination">
                    <button
                      type="button"
                      className="pc-page-btn"
                      disabled={page <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Anterior
                    </button>
                    <span style={{ color: '#b8b8b8', fontSize: 13.5 }}>
                      Página {page} de {Math.min(500, discoverData.total_pages)}
                    </span>
                    <button
                      type="button"
                      className="pc-page-btn"
                      disabled={page >= Math.min(500, discoverData.total_pages)}
                      onClick={() => {
                        setPage((p) => p + 1);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Siguiente
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : tab === 'live' ? (
          <LiveTVView onPlayChannel={handlePlayChannel} />
        ) : tab === 'settings' ? (
          <SettingsView
            health={health}
            languages={languages}
            defaultLang={defaultLang}
            onDefaultLangChange={(lang) => {
              setDefaultLang(lang);
              setPreferences((prev) => {
                const next = { ...prev, default_lang: lang };
                writeStorageJson(PREFS_STORAGE_KEY, next);
                return next;
              });
            }}
            onProfileChange={(nextProfile) => {
              if (!nextProfile) return;
              const merged = { ...DEFAULT_PROFILE, ...nextProfile };
              setProfile(merged);
              setAvatarFailed(false);
              writeStorageJson(PROFILE_STORAGE_KEY, merged);
            }}
            onPreferencesChange={(nextPrefs) => {
              if (!nextPrefs) return;
              const merged = { ...DEFAULT_PREFERENCES, ...nextPrefs };
              setPreferences(merged);
              writeStorageJson(PREFS_STORAGE_KEY, merged);
              if (merged.default_lang) setDefaultLang(merged.default_lang);
            }}
          />
        ) : null}
      </main>

      <footer className="pc-footer">
        <div>
          <strong>Alden PC</strong> — Plataforma personal para computadora. Atajos: <code>/</code>{' '}
          buscar · <code>Esc</code> cerrar · <code>F11</code> pantalla completa.
        </div>
        <div className="pc-footer-links">
          <button type="button" onClick={() => handleNavigate('home')}>
            Inicio
          </button>
          <button type="button" onClick={() => handleNavigate('mylist')}>
            Mi lista
          </button>
          <button type="button" onClick={() => handleNavigate('settings')}>
            Ajustes
          </button>
          <a href="/">Versión móvil / TV</a>
        </div>
      </footer>

      {detailTarget && (
        <DetailModal
          target={detailTarget}
          languages={languages}
          defaultLang={defaultLang}
          onClose={() => setDetailTarget(null)}
          onPlay={(item, opts) => openDirectPlayback(item, opts)}
          onSelectTitle={(next) => setDetailTarget(next)}
          onWatchlistChange={refreshLibrary}
          onLikesChange={refreshLibrary}
        />
      )}

      {playerSession && (
        <PlayerModal
          session={playerSession}
          languages={languages}
          preferences={preferences}
          onClose={() => {
            playReqIdRef.current += 1;
            setPlayerSession(null);
            refreshLibrary();
          }}
          onProgressSaved={refreshLibrary}
          onPlayNext={handlePlayNextEpisode}
        />
      )}
    </div>
  );
}
