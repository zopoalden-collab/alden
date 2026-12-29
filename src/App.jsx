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

  const [tab, setTab] = useState('home');
  const [asiaTab, setAsiaTab] = useState('kdrama');
  const [health, setHealth] = useState(null);
  const [languages, setLanguages] = useState([]);
  const [defaultLang, setDefaultLang] = useState(
    () => localStorage.getItem('alden_default_lang') || 'es-MX'
  );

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
  const [newPopularPage, setNewPopularPage] = useState(1);
  const [loadingNewPopular, setLoadingNewPopular] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [genres, setGenres] = useState([]);
  const [selectedGenre, setSelectedGenre] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [sortBy, setSortBy] = useState('popularity.desc');
  const [page, setPage] = useState(1);
  const [discoverData, setDiscoverData] = useState({ results: [], total_pages: 1, page: 1 });
  const [loadingDiscover, setLoadingDiscover] = useState(false);

  const [library, setLibrary] = useState({ watchlist: [], likes: [], history: [] });
  const [detailTarget, setDetailTarget] = useState(null);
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
    localStorage.setItem('alden_default_lang', defaultLang);
  }, [defaultLang]);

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

  // Rotación suave del hero spotlight
  const spotlights = homeData?.spotlight || [];
  useEffect(() => {
    if (spotlights.length <= 1 || tab !== 'home') return;
    const id = setInterval(() => {
      setSpotlightIdx((i) => (i + 1) % spotlights.length);
    }, 9000);
    return () => clearInterval(id);
  }, [spotlights.length, tab]);

  // Búsqueda con debounce en la pestaña Buscar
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

  // Carga de Nuevo y popular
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

  // Carga de géneros y discover para Películas, Series, Anime y Asia (K-Drama / C-Drama)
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    setPlayerSession({
      media: clip.media,
      tmdb_id: clip.tmdb_id || clip.id,
      title: clip.title,
      poster_path: clip.poster_path,
      backdrop_path: clip.backdrop_path,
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
        window.scrollTo({ top: 0, behavior: 'smooth' });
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
                      <img src="/alden-mark.svg" alt="" className="hero-kicker-mark" />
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
                      <div class

