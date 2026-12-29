import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Play, Sparkles } from 'lucide-react';
import { api } from './lib/api.js';
import Navbar from './components/Navbar.jsx';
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

  const [library, setLibrary] = useState({ watchlist: [], history: [] });
  const [detailTarget, setDetailTarget] = useState(null);
  const [playerSession, setPlayerSession] = useState(null);

  const refreshLibrary = useCallback(() => {
    api
      .library()
      .then((res) => setLibrary(res))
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

  // Rotación suave del hero spotlight
  const spotlights = homeData?.spotlight || [];
  useEffect(() => {
    if (spotlights.length <= 1 || tab !== 'home' || searchQuery.trim()) return;
    const id = setInterval(() => {
      setSpotlightIdx((i) => (i + 1) % spotlights.length);
    }, 9000);
    return () => clearInterval(id);
  }, [spotlights.length, tab, searchQuery]);

  // Búsqueda con debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setSearching(true);
      api
        .search(q)
        .then((res) => setSearchResults(res.results || []))
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 320);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Carga de géneros y discover para Películas, Series, Anime y Asia (K-Drama / C-Drama)
  useEffect(() => {
    if (!['movie', 'tv', 'anime', 'asia'].includes(tab)) return;
    const isAnime = tab === 'anime';
    const isAsia = tab === 'asia';
    const media = isAnime || isAsia ? 'tv' : tab;
    const isKdrama = isAsia && asiaTab === 'kdrama';
    const isCdrama = isAsia && asiaTab === 'cdrama';

    if (!isAnime) {
      api
        .genres(media)
        .then((res) => {
          const list = res.genres || [];
          setGenres(isAsia ? list.filter((g) => String(g.id) !== '16') : list);
        })
        .catch(() => setGenres([]));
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
      .then((res) => setDiscoverData(res))
      .catch(() => setDiscoverData({ results: [], total_pages: 1, page: 1 }))
      .finally(() => setLoadingDiscover(false));
  }, [tab, asiaTab, selectedGenre, selectedYear, sortBy, page]);

  const handleNavigate = (nextTab) => {
    setSearchQuery('');
    setTab(nextTab);
    setSelectedGenre('');
    setSelectedYear('');
    setSortBy('popularity.desc');
    setPage(1);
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
      if (searchQuery.trim()) {
        setSearchQuery('');
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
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
    <div className="alden-shell">
      <Navbar
        activeTab={tab}
        onNavigate={handleNavigate}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <main className="alden-main">
        {searchQuery.trim() ? (
          <div className="page-pad">
            <div className="page-header">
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
                {homeData?.tmdb_configured === false
                  ? 'Configura TMDB_API_KEY en tu archivo .env para habilitar la búsqueda.'
                  : 'No encontramos coincidencias para esa búsqueda.'}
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
          </div>
        ) : tab === 'home' ? (
          loadingHome ? (
            <div style={{ padding: 180, display: 'flex', justifyContent: 'center' }}>
              <div className="spinner" />
            </div>
          ) : !homeData?.tmdb_configured ? (
            <section className="setup-panel">
              <Sparkles size={28} color="var(--accent)" />
              <h1>Bienvenido a Alden</h1>
              <p>
                Tu servidor local y el motor de resolución de streams ({health?.provider_count || 0}{' '}
                proveedores) ya están activos. Para mostrar el catálogo completo de películas, series
                y anime, añade tu clave gratuita de TMDB en el archivo <code>.env</code> y reinicia el
                servidor:
              </p>
              <code className="setup-code">
                cp .env.example .env{'\n'}
                # Dentro de .env:{'\n'}
                TMDB_API_KEY=tu_api_key_de_themoviedb
              </code>
              <div className="hero-buttons">
                <button type="button" className="btn btn-primary" onClick={() => handleNavigate('live')}>
                  Ir a TV en vivo
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => handleNavigate('settings')}>
                  Ver estado del motor
                </button>
              </div>
            </section>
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
                          setPlayerSession({
                            media: hero.media,
                            tmdb_id: hero.id,
                            title: hero.title,
                            poster_path: hero.poster_path,
                            backdrop_path: hero.backdrop_path,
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
                        return (
                          <PosterCard
                            key={`hist-${item.media}-${item.tmdb_id}-${item.season}-${item.episode}`}
                            item={item}
                            compact
                            progressPct={pct}
                            subtitle={
                              item.media === 'tv' && item.season
                                ? `T${item.season} E${item.episode}`
                                : `${pct}% visto`
                            }
                            onOpen={(t) => setDetailTarget(t)}
                          />
                        );
                      })}
                    </div>
                  </section>
                )}

                {(homeData.rows || []).map((row) => (
                  <CatalogRow
                    key={row.id}
                    row={row}
                    onOpen={(t) => setDetailTarget(t)}
                    onOpenLink={handleOpenRowLink}
                  />
                ))}
              </div>
            </>
          )
        ) : ['movie', 'tv', 'anime', 'asia'].includes(tab) ? (
          <div className="page-pad">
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
            ) : discoverData.tmdb_configured === false ? (
              <div className="empty-state">
                Configura <code>TMDB_API_KEY</code> en <code>.env</code> para explorar el catálogo.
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
                        window.scrollTo({ top: 0, behavior: 'smooth' });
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
                        window.scrollTo({ top: 0, behavior: 'smooth' });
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
        ) : tab === 'library' ? (
          <LibraryView
            library={library}
            onOpenTitle={(t) => setDetailTarget(t)}
            onClearHistory={handleClearHistory}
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

      {detailTarget && (
        <DetailModal
          target={detailTarget}
          languages={languages}
          defaultLang={defaultLang}
          onClose={() => setDetailTarget(null)}
          onSelectTitle={(next) => setDetailTarget(next)}
          onWatchlistChange={refreshLibrary}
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
        />
      )}
    </div>
  );
}

