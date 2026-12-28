import React, { useEffect, useState } from 'react';
import { Search, Settings } from 'lucide-react';

const NAV_ITEMS = [
  { id: 'home', label: 'Inicio' },
  { id: 'movie', label: 'Películas' },
  { id: 'tv', label: 'Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'asia', label: 'Asia' },
  { id: 'live', label: 'TV en vivo' },
  { id: 'library', label: 'Mi lista' },
];

export default function Navbar({ activeTab, onNavigate, searchQuery, onSearchChange }) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={`alden-nav ${scrolled ? 'scrolled' : ''}`}>
      <button
        type="button"
        className="nav-brand"
        onClick={() => onNavigate('home')}
        aria-label="Ir al inicio de Alden"
      >
        <img src="/alden-mark.svg" alt="Alden" />
        <span>Alden</span>
      </button>

      <nav className="nav-links" aria-label="Navegación principal">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-link ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onNavigate(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="nav-actions">
        <div className="nav-search">
          <Search size={15} className="nav-search-icon" />
          <input
            id="alden-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar títulos..."
            aria-label="Buscar películas, series, anime o dramas"
          />
        </div>
        <button
          type="button"
          className={`nav-icon-btn ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => onNavigate('settings')}
          aria-label="Ajustes y motor de streams"
          title="Ajustes y proveedores"
        >
          <Settings size={17} />
        </button>
      </div>
    </header>
  );
}

