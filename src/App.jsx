import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Play, Search, X } from 'lucide-react';
import { api } from './lib/api.js';
import Navbar from './components/Navbar.jsx';
import BottomNav from './components/BottomNav.jsx';
import ClipsView from './components/ClipsView.jsx';
import PosterCard from './components/PosterCard.jsx';
import DetailModal from './components/DetailModal.jsx';
import PlayerModal from './components/PlayerModal.jsx';
import LiveTVView from './components/LiveTVView.jsx';
import LibraryView from './components/LibraryView.jsx';
import SettingsView from './components/SettingsView.jsx';

const VALID_TABS = new Set([
  'home',
  'new_popular',
  'movie',
  'tv',
  'anime',
  'asia',
  'clips',
  'live',
  'search',
  'profile',
  'library',
  'settings',
]);
const VALID_ASIA_TABS = new Set(['kdrama', 'cdrama']);
const VALID_SORTS = new Set([
  'popularity.desc',
  'vote_average.desc',
  'primary_release_date.desc',
]);

function readInitialRoute() {
  try {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    const rawTab = params.get('tab') || '';
    const tab = VALID_TABS.has(rawTab) ? rawTab : 'home';
    const rawAsia = params.get('asia') || '';
    const asiaTab = VALID_ASIA_TABS.has(rawAsia) ? rawAsia : 'kdrama';
    const genre = params.get('genre') || '';
    const year = params.get('year') || '';
    const rawSort = params.get('sort') || '';
    const sortBy = VALID_SORTS.has(rawSort) ? rawSort : 'popularity.desc';
    const parsedPage = Number.parseInt(params.get('page') || '1', 10);
    const safePage = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const searchQuery = tab === 'search' ? params.get('q') || '' : '';

    let detailTarget = null;
    const pathMatch = url.pathname.match(/^\/title\/(movie|tv)\/(\d+)\/?$/i);
    if (pathMatch) {
      const media = pathMatch[1].toLowerCase();
      const id = Number(pathMatch[2]);
      if (Number.isFinite(id) && id > 0) {
        detailTarget = { media, id, tmdb_id: id };
      }
    } else {
      const qMedia = (params.get('media') || '').toLowerCase();
      const qId = Number(params.get('id') || 0);
      if ((qMedia === 'movie' || qMedia === 'tv') && Number.isFinite(qId) && qId > 0) {
        detailTarget = { media: qMedia, id: qId, tmdb_id: qId };
      }
    }

    return {
      tab,
      asiaTab,
      genre,
      year,
      sortBy,
      page: ['movie', 'tv', 'anime', 'asia'].includes(tab) ? safePage : 1,
      newPopularPage: tab === 'new_popular' ? safePage : 1,
      searchQuery,
      detailTarget,
    };
  } catch {
    return {
      tab: 'home',
      asiaTab: 'kdrama',
      genre: '',
      year: '',
      sortBy: 'popularity.desc',
      page: 1,
      newPopularPage: 1,
      searchQuery: '',
      detailTarget: null,
    };
  }
}

function readDefaultLang() {
  try {
    return localStorage.getItem('alden_default_lang') || 'es-MX';
  } catch {
    return 'es-MX';
  }
}

function CatalogRow({ row, onOpen, onOpenLink }) {
  const scrollerRef = useRef(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const isTop10 = row.style === 'top10';
  const showTitles = Boolean(row.show_titles);
  const items = row.items || [];

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 8);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(updateArrows);
    window.addEventListener('resize', updateArrows);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateArrows);
    };
  }, [items.length, updateArrows]);

  const scrollByPage = (dir) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.round(el.clientWidth * 0.78),
      behavior: 'smooth',
    });
  };

  return (
    <section className={`catalog-row ${showTitles ? 'has-titles' : ''} ${isTop10 ? 'is-top10-row' : ''}`}>
      <div className="row-head">
        {row.link ? (
          <button
            type="button"
            className="row-title-btn"
            onClick={() => onOpenLink(row.link)}
          >
            <span>{row.title}</span>
            <ChevronRight size={20} strokeWidth={2.5} aria-hidden="true" />
          </button>
        ) : (
          <h2 className="row-title">{row.title}</h2>
        )}
      </div>

      <div className="row-scroller-wrap">
        <div
          ref={scrollerRef}
          className={`row-scroll ${isTop10 ? 'is-top10' : 'is-standard'}`}
          onScroll={updateArrows}
        >
          {items.map((item, idx) => (
            <PosterCard
              key={`${row.id}-${item.media}-${item.id}`}
              item={item}
              compact
              numbered={isTop10}
              rank={isTop10 ? idx + 1 : 0}
              showTitle={showTitles}
              showBrandMark={!isTop10}
              onOpen={onOpen}
            />
          ))}
        </div>

        {canPrev && (
          <button
            type="button"
            className="row-chevron is-prev"
            onClick={() => scrollByPage(-1)}
            aria-label={`Anterior en ${row.title}`}
          >
            <ChevronLeft size={22} strokeWidth={2.4} />
          </button>
        )}

        {canNext && (
          <button
            type="button"
            className="row-chevron is-next"
            onClick={() => scrollByPage(1)}
            aria-label={`Ver más en ${row.title}`}
          >
            <ChevronRight size={22} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </section>
  );
}

export default function App() {
  const searchInputRef = useRef(null);
  const playReqIdRef = useRef(0);
  const [initialRoute] = useState(() => readInitialRoute());

  const [tab, setTab] = useState(initialRoute.tab);
  const [asiaTab, setAsiaTab] = useState(initialRoute.asiaTab);
  const [health, setHealth] = useState(null);
  const [languages, setLanguages] = useState([]);
  const [defaultLang, setDefaultLang] = useState(() => readDefaultLang());

  const [homeData, setHomeData] = useState(null);
  const [spotlightIdx, setSpotlightIdx] = useState(0);
  const [failedLogos, setFailedLogos] = useState({});
  const [loadingHome, setLoadingHome] = useState(true);

  const [newPopularData, setNewPopularData] = useState({
    tmdb_configured: true,
    page: 1,
    total_pages: 1,
    results: [],
    rows: [],
  });
  const [newPopularPage, setNewPopularPage] = useState(initialRoute.newPopularPage);
  const [loadingNewPopular, setLoadingNewPopular] = useState(false);

  const [searchQuery, setSearchQuery] = useState(initialRoute.searchQuery);
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [genres, setGenres] = useState([]);
  const [selectedGenre, setSelectedGenre] = useState(initialRoute.genre);
  const [selectedYear, setSelectedYear] = useState(initialRoute.year);
  const [sortBy, setSortBy] = useState(initialRoute.sortBy);
  const [page, setPage] = useState(initialRoute.page);
  const [discoverData, setDiscoverData] = useState({ results: [], total_pages: 1, page: 1 });
  const [loadingDiscover, setLoadingDiscover] = useState(false);

  const [library, setLibrary] = useState({ watchlist: [], likes: [], history: [] });
  const [detailTarget, setDetailTarget] = useState(initialRoute.detailTarget);
  const [playerSession, setPlayerSession] = useState(null);

  const refreshLibrary = useCallback(() => {
    api
      .library()
      .then((res) =>
        setLibrary({
          watchlist: Array.isArray(res?.watchlist) ? res.watchlist : [],
          likes: Array.isArray(res?.likes) ? res.likes : [],
          history: Array.isArray(res?.history) ? res.history : [],
        })
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .health()
      .then((res) => {
        setHealth(res);
        setLanguages(res.languages || []);
      })
      .catch(() => {});
    refreshLibrary();
    api
      .home()
      .then((res) => setHomeData(res))
      .catch(() => setHomeData({ tmdb_configured: false, rows: [] }))
      .finally(() => setLoadingHome(false));
  }, [refreshLibrary]);

  useEffect(() => {
    try {
      localStorage.setItem('alden_default_lang', defaultLang);
    } catch {
      /* noop */
    }
  }, [defaultLang]);

  useEffect(() => {
    try {
      const params = new URLSearchParams();
      if (tab && tab !== 'home') {
        params.set('tab', tab);
      }
      if (tab === 'asia' && asiaTab !== 'kdrama') {
        params.set('asia', asiaTab);
      }
      if (['movie', 'tv', 'anime', 'asia'].includes(tab)) {
        if (selectedGenre && tab !== 'anime') params.set('genre', selectedGenre);
        if (selectedYear) params.set('year', selectedYear);
        if (sortBy && sortBy !== 'popularity.desc') params.set('sort', sortBy);
        if (page > 1) params.set('page', String(page));
      } else if (tab === 'new_popular' && newPopularPage > 1) {
        params.set('page', String(newPopularPage));
      } else if (tab === 'search' && searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      }
      if (detailTarget) {
        const media = detailTarget.media;
        const id = detailTarget.tmdb_id ?? detailTarget.id;
        if ((media === 'movie' || media === 'tv') && id) {
          params.set('media', media);
          params.set('id', String(id));
        }
      }
      const qs = params.toString();
      const nextUrl = qs ? `/?${qs}` : '/';
      const current = `${window.location.pathname}${window.location.search}`;
      if (current !== nextUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    } catch {
      /* noop */
    }
  }, [tab, asiaTab, selectedGenre, selectedYear, sortBy, page, newPopularPage, searchQuery, detailTarget]);

  useEffect(() => {
    const onPopState = () => {
      const next = readInitialRoute();
      setTab(next.tab);
      setAsiaTab(next.asiaTab);
      setSelectedGenre(next.genre);
      setSelectedYear(next.year);
      setSortBy(next.sortBy);
      setPage(next.page);
      setNewPopularPage(next.newPopularPage);
      setSearchQuery(next.searchQuery);
      setDetailTarget(next.detailTarget);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (tab === 'profile' || tab === 'library') {
      refreshLibrary();
    }
  }, [tab, refreshLibrary]);

  useEffect(() => {
    if (tab === 'search') {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [tab]);

  const spotlights = homeData?.spotlight || [];
  useEffect(() => {
    if (spotlights.length <= 1 || tab !== 'home') return;
    const id = setInterval(() => {
      setSpotlightIdx((i) => (i + 1) % spotlights.length);
    }, 9000);
    return () => clearInterval(id);
  }, [spotlights.length, tab]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      setSearching(true);
      api
        .search(q)
        .then((res) => {
          if (alive) setSearchResults(res.results || []);
        })
        .catch(() => {
          if (alive) setSearchResults([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 320);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    if (tab !== 'new_popular') return;
    let alive = true;
    setLoadingNewPopular(true);
    api
      .newPopular(newPopularPage)
      .then((res) => {
        if (alive && res) {
          setNewPopularData({
            tmdb_configured: res.tmdb_configured !== false,
            page: Number(res.page || newPopularPage),
            total_pages: Number(res.total_pages || 1),
            results: Array.isArray(res.results) ? res.results : [],
            rows: Array.isArray(res.rows) ? res.rows : [],
          });
        }
      })
      .catch(() => {
        if (alive) {
          setNewPopularData({
            tmdb_configured: true,
            page: newPopularPage,
            total_pages: 1,
            results: [],
            rows: [],
          });
        }
      })
      .finally(() => {
        if (alive) setLoadingNewPopular(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, newPopularPage]);

  useEffect(() => {
    if (!['movie', 'tv', 'anime', 'asia'].includes(tab)) return;
    let alive = true;
    const isAnime = tab === 'anime';
    const isAsia = tab === 'asia';
    const media = isAnime || isAsia ? 'tv' : tab;
    const isKdrama = isAsia && asiaTab === 'kdrama';
    const isCdrama = isAsia && asiaTab === 'cdrama';

    if (!isAnime) {
      api
        .genres(media)
        .then((res) => {
          if (!alive) return;
          const list = res.genres || [];
          setGenres(isAsia ? list.filter((g) => String(g.id) !== '16') : list);
        })
        .catch(() => {
          if (alive) setGenres([]);
        });
    } else {
      setGenres([]);
    }

    setLoadingDiscover(true);
    api
      .discover({
        media,
        genre: isAnime ? '' : selectedGenre,
        year: selectedYear,
        sort: sortBy,
        page,
        anime: isAnime,
        originalLanguage: isKdrama ? 'ko' : '',
        originCountry: isCdrama ? 'CN|TW|HK' : '',
        withoutGenres: isAsia ? '16' : '',
      })
      .then((res) => {
        if (alive) setDiscoverData(res);
      })
      .catch(() => {
        if (alive) setDiscoverData({ results: [], total_pages: 1, page: 1 });
      })
      .finally(() => {
        if (alive) setLoadingDiscover(false);
      });

    return () => {
      alive = false;
    };
  }, [tab, asiaTab, selectedGenre, selectedYear, sortBy, page]);
  const suggestedItems = useMemo(() => {
    const out = [];
    const seen = new Set();
    for (const row of homeData?.rows || []) {
      for (const item of row.items || []) {
        const key = `${item.media}:${item.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
        if (out.length >= 18) return out;
      }
    }
    return out;
  }, [homeData]);

  const openDirectPlayback = useCallback(
    async (item, options = {}) => {
      const reqId = ++playReqIdRef.current;
      const media = item?.media === 'tv' ? 'tv' : 'movie';
      const tmdbId = item?.tmdb_id ?? item?.id;
      if (!tmdbId) return;

      const hasSeasonVal =
        options.season !== undefined && options.season !== null
          ? true
          : item?.season !== undefined && item?.season !== null;
      const sn = media === 'tv' ? (hasSeasonVal ? Number(options.season ?? item.season) : 1) : 1;
      const ep = media === 'tv' ? Number(options.episode ?? item?.episode ?? 1) || 1 : 1;
      const lang = options.lang || item?.lang || defaultLang;
      const startAt = Number(options.startAt ?? 0) || 0;
      const epTitle =
        options.episode_title ??
        item?.episode_title ??
        (media === 'tv' ? (sn === 0 ? `ESP E${ep}` : `T${sn}:E${ep}`) : '');

      const baseSession = {
        media,
        tmdb_id: tmdbId,
        imdb_id: item?.imdb_id || '',
        title: item?.title || '',
        episode_title: epTitle,
        poster_path: item?.poster_path || '',
        backdrop_path: item?.backdrop_path || '',
        season: sn,
        episode: ep,
        lang,
        startAt,
      };

      if (media !== 'tv') {
        setPlayerSession(baseSession);
        return;
      }

      let episodes = [];
      try {
        const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 900));
        const seasonData = await Promise.race([
          api.season(tmdbId, sn).catch(() => null),
          timeoutPromise,
        ]);
        if (Array.isArray(seasonData?.episodes)) {
          episodes = seasonData.episodes;
        }
      } catch {
        /* noop */
      }

      if (reqId !== playReqIdRef.current) return;
      const matched = episodes.find((e) => Number(e.episode_number) === ep);
      const formattedTitle =
        matched && matched.name
          ? `${sn === 0 ? `ESP E${ep}` : `T${sn}:E${ep}`} · ${matched.name}`
          : epTitle;

      setPlayerSession({
        ...baseSession,
        episode_title: formattedTitle,
        episodes,
      });
    },
    [defaultLang]
  );

  const handleResumeHistory = useCallback(
    (item) => {
      const pos = Number(item?.position || 0);
      const dur = Number(item?.duration || 0);
      const isFinished = dur > 0 && pos / dur >= 0.92;
      if (isFinished && item?.media === 'tv') {
        setDetailTarget(item);
        return;
      }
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

  const handleNavigate = (nextTab) => {
    if (nextTab === 'search' && tab === 'search') {
      searchInputRef.current?.focus();
      return;
    }
    if (nextTab !== 'search') {
      setSearchQuery('');
    }
    setTab(nextTab);
    setSelectedGenre('');
    setSelectedYear('');
    setSortBy('popularity.desc');
    setPage(1);
    setNewPopularPage(1);
    window.scrollTo(0, 0);
  };

  const handleOpenRowLink = (link) => {
    if (!link?.tab) return;
    setSearchQuery('');
    setTab(link.tab);
    if (link.asiaTab) setAsiaTab(link.asiaTab);
    setSelectedGenre(link.genre || '');
    setSelectedYear('');
    setSortBy(link.sort || 'popularity.desc');
    setPage(1);
    setNewPopularPage(1);
    window.scrollTo(0, 0);
  };

  const handleClearHistory = () => {
    api
      .clearHistory()
      .then(() => refreshLibrary())
      .catch(() => {});
  };

  const handlePlayChannel = (ch) => {
    setPlayerSession({
      mode: 'live',
      tvSource: ch.source,
      tvId: ch.id,
      title: ch.name,
      episode_title: `${ch.group} · En vivo`,
      lang: 'es-MX',
    });
  };

  const handlePlayFromClip = (clip) => {
    openDirectPlayback(clip, {
      season: 1,
      episode: 1,
      lang: defaultLang,
      startAt: 0,
    });
  };

  const hero = spotlights[spotlightIdx] || homeData?.hero;
  const heroLogo = hero?.logo_path && !failedLogos[hero.logo_path] ? hero.logo_path : '';
  const heroMobileBg = hero?.hero_poster_path || hero?.poster_path || hero?.backdrop_path || '';
  const heroDesktopBg = hero?.backdrop_path || hero?.hero_poster_path || hero?.poster_path || '';
  const years = Array.from({ length: 30 }, (_, i) => String(new Date().getFullYear() - i));

  useEffect(() => {
    window.__aldenHandleBack = () => {
      if (playerSession) {
        setPlayerSession(null);
        refreshLibrary();
        return true;
      }
      if (detailTarget) {
        setDetailTarget(null);
        return true;
      }
      if (tab === 'search' && searchQuery.trim()) {
        setSearchQuery('');
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
        setSearchQuery('');
        setSelectedGenre('');
        setSelectedYear('');
        setSortBy('popularity.desc');
        setPage(1);
        setNewPopularPage(1);
        window.scrollTo(0, 0);
        return true;
      }
      return false;
    };
    return () => {
      delete window.__aldenHandleBack;
    };
  }, [playerSession, detailTarget, searchQuery, tab, refreshLibrary]);

  return (
    <div className="alden-shell has-bottom-nav">
      <Navbar activeTab={tab} onNavigate={handleNavigate} />

      <main className="alden-main">
        {tab === 'search' ? (
          <div className="page-pad search-page">
            <div className="search-page-bar" role="search">
              <Search size={18} className="search-page-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                id="alden-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && searchQuery) {
                    setSearchQuery('');
                  }
                }}
                placeholder="Buscar películas, series, anime o dramas..."
                aria-label="Buscar películas, series, anime o dramas"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-page-clear"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Limpiar búsqueda"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {searchQuery.trim() ? (
              <>
                <div className="page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="page-title">Resultados para “{searchQuery.trim()}”</h1>
                    <p className="page-subtitle">
                      {searching
                        ? 'Buscando en el catálogo…'
                        : `${searchResults.length} títulos encontrados`}
                    </p>
                  </div>
                </div>
                {searching ? (
                  <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
                    <div className="spinner" />
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="empty-state">
                    No encontramos coincidencias para esa búsqueda.
                  </div>
                ) : (
                  <div className="poster-grid">
                    {searchResults.map((item) => (
                      <PosterCard
                        key={`${item.media}-${item.id}`}
                        item={item}
                        onOpen={(t) => setDetailTarget(t)}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <section>
                <div className="page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="page-title">Tendencias ahora</h1>
                    <p className="page-subtitle">
                      Escribe un título arriba o explora lo más visto hoy.
                    </p>
                  </div>
                </div>
                {suggestedItems.length === 0 ? (
                  <div className="empty-state">
                    Escribe arriba para buscar películas, series o anime.
                  </div>
                ) : (
                  <div className="poster-grid">
                    {suggestedItems.map((item) => (
                      <PosterCard
                        key={`sug-${item.media}-${item.id}`}
                        item={item}
                        onOpen={(t) => setDetailTarget(t)}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        ) : tab === 'clips' ? (
          <ClipsView
            library={library}
            onOpenTitle={(t) => setDetailTarget(t)}
            onPlayTitle={handlePlayFromClip}
            onLibraryChange={refreshLibrary}
          />
        ) : tab === 'home' ? (
          loadingHome ? (
            <div style={{ padding: 180, display: 'flex', justifyContent: 'center' }}>
              <div className="spinner" />
            </div>
          ) : (
            <>
              {hero && (
                <section className="hero">
                  <div
                    className="hero-backdrop"
                    style={{
                      '--hero-bg-desktop': heroDesktopBg ? `url(${heroDesktopBg})` : 'none',
                      '--hero-bg-mobile': heroMobileBg ? `url(${heroMobileBg})` : 'none',
                    }}
                  />
                  <div className="hero-scrim" />
                  <div className="hero-content">
                    <div className="hero-kicker">
                      <img src="/alden-mark.png" alt="" className="hero-kicker-mark" />
                      <span>{hero.media === 'tv' ? 'Serie' : 'Película'}</span>
                    </div>

                    {heroLogo ? (
                      <img
                        className="hero-logo"
                        src={heroLogo}
                        alt={hero.title}
                        onError={() =>
                          setFailedLogos((prev) => ({ ...prev, [heroLogo]: true }))
                        }
                      />
                    ) : (
                      <h1 className="hero-title">{hero.title}</h1>
                    )}

                    {hero.genres?.length > 0 ? (
                      <div className="hero-genres">{hero.genres.join(' • ')}</div>
                    ) : (
                      <div className="hero-meta">
                        {hero.year && <span>{hero.year}</span>}
                        {hero.vote_average > 0 && <span>★ {hero.vote_average.toFixed(1)}</span>}
                      </div>
                    )}

                    {hero.overview && <p className="hero-overview">{hero.overview}</p>}

                    <div className="hero-buttons">
                      <button
                        type="button"
                        className="btn btn-hero-play"
                        onClick={() =>
                          openDirectPlayback(hero, {
                            season: 1,
                            episode: 1,
                            lang: defaultLang,
                            startAt: 0,
                          })
                        }
                      >
                        <Play size={17} fill="currentColor" />
                        Reproducir
                      </button>
                      <button
                        type="button"
                        className="btn btn-hero-secondary"
                        onClick={() => setDetailTarget(hero)}
                      >
                        <Info size={17} />
                        Detalles
                      </button>
                    </div>
                  </div>
                  {spotlights.length > 1 && (
                    <div className="hero-dots">
                      {spotlights.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`hero-dot ${idx === spotlightIdx ? 'active' : ''}`}
                          onClick={() => setSpotlightIdx(idx)}
                          aria-label={`Destacado ${idx + 1}`}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              <div className="rows-wrap">
                {library.history?.length > 0 && (
                  <section className="catalog-row">
                    <div className="row-head">
                      <h2 className="row-title">Continuar viendo</h2>
                    </div>
                    <div className="row-scroll is-standard">
                      {library.history.slice(0, 12).map((item) => {
                        const pct =
                          item.duration > 0 ? Math.round((item.position / item.duration) * 100) : 0;
                        const isFinished = pct >= 92;
                        const hasSeason =
                          item.media === 'tv' &&
                          item.season !== undefined &&
                          item.season !== null;
                        const sn = Number(item.season ?? 0);
                        const ep = Number(item.episode || 1);
                        const subtitle = hasSeason
                          ? `${sn === 0 ? `ESP E${ep}` : `T${sn} E${ep}`}${isFinished ? ' · Visto' : ''}`
                          : `${pct}% visto`;

                        return (
                          <PosterCard
                            key={`hist-${item.media}-${item.tmdb_id ?? item.id}-${item.season ?? 0}-${item.episode ?? 0}`}
                            item={item}
                            compact
                            progressPct={pct}
                            subtitle={subtitle}
                            actionLabel={
                              isFinished && item.media === 'tv'
                                ? `Abrir ${item.title}`
                                : `Reanudar ${item.title}`
                            }
                            onOpen={handleResumeHistory}
                            onInfo={(t) => setDetailTarget(t)}
                            onRemove={handleRemoveHistoryItem}
                          />
                        );
                      })}
                    </div>
                  </section>
                )}

                {(homeData?.rows || []).length > 0 ? (
                  (homeData.rows || []).map((row) => (
                    <CatalogRow
                      key={row.id}
                      row={row}
                      onOpen={(t) => setDetailTarget(t)}
                      onOpenLink={handleOpenRowLink}
                    />
                  ))
                ) : (
                  <div className="empty-state" style={{ margin: '48px 16px' }}>
                    No se pudo cargar el catálogo en este momento. Revisa tu conexión o la clave de TMDB en el servidor.
                  </div>
                )}
              </div>
            </>
          )
        ) : tab === 'new_popular' ? (
          <div className="page-pad has-top-pills">
            <div className="page-header">
              <div>
                <h1 className="page-title">Nuevo y popular</h1>
                <p className="page-subtitle">
                  Tendencias de la semana, estrenos recientes, series en emisión y próximos lanzamientos.
                </p>
              </div>
            </div>

            {loadingNewPopular ? (
              <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
                <div className="spinner" />
              </div>
            ) : newPopularPage === 1 && newPopularData.rows?.length > 0 ? (
              <div className="rows-wrap is-embedded">
                {newPopularData.rows.map((row) => (
                  <CatalogRow
                    key={row.id}
                    row={row}
                    onOpen={(t) => setDetailTarget(t)}
                    onOpenLink={handleOpenRowLink}
                  />
                ))}
              </div>
            ) : newPopularData.results?.length === 0 ? (
              <div className="empty-state">No se encontraron estrenos en esta página.</div>
            ) : (
              <div className="poster-grid">
                {newPopularData.results.map((item) => (
                  <PosterCard
                    key={`np-${item.media}-${item.id}`}
                    item={item}
                    onOpen={(t) => setDetailTarget(t)}
                  />
                ))}
              </div>
            )}

            {!loadingNewPopular && newPopularData.total_pages > 1 && (
              <div className="pagination">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={newPopularPage <= 1}
                  onClick={() => {
                    setNewPopularPage((p) => Math.max(1, p - 1));
                    window.scrollTo(0, 0);
                  }}
                >
                  <ChevronLeft size={16} />
                  Anterior
                </button>
                <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                  Página {newPopularPage} de {newPopularData.total_pages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={newPopularPage >= newPopularData.total_pages}
                  onClick={() => {
                    setNewPopularPage((p) => Math.min(newPopularData.total_pages, p + 1));
                    window.scrollTo(0, 0);
                  }}
                >
                  Siguiente
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        ) : ['movie', 'tv', 'anime', 'asia'].includes(tab) ? (
          <div className={`page-pad ${['movie', 'tv', 'anime', 'asia'].includes(tab) ? 'has-top-pills' : ''}`}>
            <div className="page-header">
              <div>
                <h1 className="page-title">
                  {tab === 'movie'
                    ? 'Películas'
                    : tab === 'tv'
                      ? 'Series'
                      : tab === 'anime'
                        ? 'Anime'
                        : 'Asia'}
                </h1>
                <p className="page-subtitle">
                  {tab === 'asia'
                    ? asiaTab === 'kdrama'
                      ? 'K-Drama · Series coreanas por género, año y popularidad.'
                      : 'C-Drama · Series chinas, taiwanesas y de Hong Kong por género, año y popularidad.'
                    : 'Explora por género, año u orden de popularidad.'}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <select
                  className="filter-select"
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filtrar por año"
                >
                  <option value="">Todos los años</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <select
                  className="filter-select"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Ordenar títulos"
                >
                  <option value="popularity.desc">Más populares</option>
                  <option value="vote_average.desc">Mejor valoradas</option>
                  <option value="primary_release_date.desc">Más recientes</option>
                </select>
              </div>
            </div>

            {tab === 'asia' && (
              <div className="filters-bar" role="tablist" aria-label="Categorías de Asia">
                <button
                  type="button"
                  role="tab"
                  aria-selected={asiaTab === 'kdrama'}
                  className={`chip ${asiaTab === 'kdrama' ? 'active' : ''}`}
                  onClick={() => {
                    setAsiaTab('kdrama');
                    setSelectedGenre('');
                    setPage(1);
                  }}
                >
                  K-Drama
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={asiaTab === 'cdrama'}
                  className={`chip ${asiaTab === 'cdrama' ? 'active' : ''}`}
                  onClick={() => {
                    setAsiaTab('cdrama');
                    setSelectedGenre('');
                    setPage(1);
                  }}
                >
                  C-Drama
                </button>
              </div>
            )}

            {genres.length > 0 && (
              <div className="filters-bar">
                <button
                  type="button"
                  className={`chip ${selectedGenre === '' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedGenre('');
                    setPage(1);
                  }}
                >
                  Todos
                </button>
                {genres.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`chip ${String(selectedGenre) === String(g.id) ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedGenre(String(g.id));
                      setPage(1);
                    }}
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            )}

            {loadingDiscover ? (
              <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
                <div className="spinner" />
              </div>
            ) : discoverData.results?.length === 0 ? (
              <div className="empty-state">No se encontraron títulos con estos filtros.</div>
            ) : (
              <>
                <div className="poster-grid">
                  {(discoverData.results || []).map((item) => (
                    <PosterCard
                      key={`${item.media}-${item.id}`}
                      item={item}
                      onOpen={(t) => setDetailTarget(t)}
                    />
                  ))}
                </div>

                {discoverData.total_pages > 1 && (
                  <div className="pagination">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={page <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo(0, 0);
                      }}
                    >
                      <ChevronLeft size={16} />
                      Anterior
                    </button>
                    <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                      Página {page} de {discoverData.total_pages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={page >= discoverData.total_pages}
                      onClick={() => {
                        setPage((p) => Math.min(discoverData.total_pages, p + 1));
                        window.scrollTo(0, 0);
                      }}
                    >
                      Siguiente
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : tab === 'live' ? (
          <LiveTVView onPlayChannel={handlePlayChannel} />
        ) : tab === 'profile' || tab === 'library' ? (
          <LibraryView
            library={library}
            onOpenTitle={(t) => setDetailTarget(t)}
            onClearHistory={handleClearHistory}
            onNavigate={handleNavigate}
          />
        ) : (
          <SettingsView
            health={health}
            languages={languages}
            defaultLang={defaultLang}
            onDefaultLangChange={setDefaultLang}
          />
        )}
      </main>

      <footer className="alden-footer">
        <span>Alden · Plataforma personal de streaming</span>
        <span>
          Catálogo impulsado por la API de TMDB (sin afiliación). Motor de streams bajo licencia MIT.
        </span>
      </footer>

      <BottomNav activeTab={tab} onNavigate={handleNavigate} />

      {detailTarget && (
        <DetailModal
          target={detailTarget}
          languages={languages}
          defaultLang={defaultLang}
          onClose={() => setDetailTarget(null)}
          onSelectTitle={(next) => setDetailTarget(next)}
          onWatchlistChange={refreshLibrary}
          onLikesChange={refreshLibrary}
          onPlay={(session) => {
            setDetailTarget(null);
            setPlayerSession(session);
          }}
        />
      )}

      {playerSession && (
        <PlayerModal
          session={playerSession}
          languages={languages}
          onClose={() => {
            setPlayerSession(null);
            refreshLibrary();
          }}
          onProgressSaved={refreshLibrary}
          onPlayNext={(nextSess) => {
            setPlayerSession(nextSess);
            refreshLibrary();
          }}
        />
      )}
    </div>
  );
}
