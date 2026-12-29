import React, { useEffect, useState } from 'react';

const PILL_ITEMS = [
  { id: 'movie', label: 'Películas' },
  { id: 'new_popular', label: 'Nuevo y popular' },
  { id: 'tv', label: 'Series' },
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

export default function Navbar({ activeTab, onNavigate }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const currentTitle = TAB_TITLES[activeTab] || 'Alden';
  const showPills = !HIDE_PILLS_TABS.has(activeTab);

  return (
    <header className={`alden-nav ${scrolled ? 'scrolled' : ''} ${showPills ? 'has-pills' : ''}`}>
      <div className="nav-top-row">
        <button
          type="button"
          className="nav-brand"
          onClick={() => onNavigate?.('home')}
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
                onClick={() => onNavigate?.(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}

