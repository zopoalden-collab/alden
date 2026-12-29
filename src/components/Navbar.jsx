import React, { useEffect, useState } from 'react';

const PILL_ITEMS = [
  { id: 'movie', label: 'Películas' },
  { id: 'tv', label: 'Series' },
  { id: 'new_popular', label: 'Nuevo y popular' },
];

const CATEGORY_ITEMS = [
  { id: 'home', label: 'Inicio' },
  { id: 'anime', label: 'Anime' },
  { id: 'asia', label: 'Asia' },
  { id: 'live', label: 'TV en vivo' },
];

const TAB_TITLES = {
  home: 'Inicio',
  movie: 'Películas',
  new_popular: 'Nuevo y popular',
  tv: 'Series',
  anime: 'Anime',
  asia: 'Asia',
  live: 'TV en vivo',
  clips: 'Clips',
  search: 'Buscar',
  profile: 'Mi Alden',
  library: 'Mi Alden',
  settings: 'Ajustes',
};

const HIDE_PILLS_TABS = new Set(['clips', 'search', 'profile', 'library', 'settings']);
const CATEGORY_IDS = new Set(['anime', 'asia', 'live']);

export default function Navbar({ activeTab, onNavigate }) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const currentTitle = TAB_TITLES[activeTab] || 'Alden';
  const showPills = !HIDE_PILLS_TABS.has(activeTab);
  const isCategoryActive = CATEGORY_IDS.has(activeTab);
  const categoryLabel = isCategoryActive ? currentTitle : 'Categorías';

  const handleSelect = (id) => {
    setMenuOpen(false);
    onNavigate?.(id);
  };

  return (
    <header
      className={`alden-nav ${scrolled ? 'scrolled' : ''} ${showPills ? 'has-pills' : 'is-compact'} ${menuOpen ? 'menu-open' : ''}`}
    >
      <div className="nav-top-row">
        <button
          type="button"
          className="nav-brand"
          onClick={() => handleSelect('home')}
          aria-label="Ir al inicio de Alden"
        >
          <img src="/alden-mark.svg" alt="Alden" />
          <span className="nav-brand-title">{currentTitle}</span>
        </button>
      </div>

      {showPills && (
        <nav className="nav-pills" aria-label="Categorías principales">
          {PILL_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-pill ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelect(item.id)}
              >
                {item.label}
              </button>
            );
          })}

          <button
            type="button"
            className={`nav-pill nav-cat-trigger ${isCategoryActive || menuOpen ? 'active' : ''}`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span>{categoryLabel}</span>
            <svg
              className={`nav-cat-caret ${menuOpen ? 'is-open' : ''}`}
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </nav>
      )}

      {menuOpen && showPills && (
        <>
          <div
            className="nav-cat-backdrop"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="nav-cat-menu" role="menu" aria-label="Más categorías">
            {CATEGORY_ITEMS.map((cat) => {
              const isActive = activeTab === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="menuitem"
                  className={`nav-cat-item ${isActive ? 'active' : ''}`}
                  onClick={() => handleSelect(cat.id)}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </header>
  );
}
