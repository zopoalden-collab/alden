import React, { useEffect, useRef, useState } from 'react';
import { Search, Settings, X } from 'lucide-react';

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
  const [searchOpen, setSearchOpen] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
    }
  }, [searchOpen]);

  const showSearchPanel = searchOpen || Boolean(searchQuery);

  const handleCloseSearch = () => {
    setSearchOpen(false);
    onSearchChange('');
  };

  const handleSelectTab = (id) => {
    setSearchOpen(false);
    onNavigate(id);
  };

  return (
    <header className={`alden-nav ${scrolled ? 'scrolled' : ''}`}>
      <button
        type="button"
        className="nav-brand"
        onClick={() => handleSelectTab('home')}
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
            onClick={() => handleSelectTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="nav-actions">
        <button
          type="button"
          className="nav-search-toggle"
          onClick={() => setSearchOpen(true)}
          aria-label="Abrir buscador"
          title="Buscar títulos"
        >
          <Search size={17} />
        </button>
        <button
          type="button"
          className={`nav-icon-btn ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => handleSelectTab('settings')}
          aria-label="Ajustes y motor de streams"
          title="Ajustes y proveedores"
        >
          <Settings size={17} />
        </button>
      </div>

      {showSearchPanel && (
        <div className="nav-search-panel" role="search">
          <div className="nav-search-field">
            <Search size={16} className="nav-search-icon" />
            <input
              ref={inputRef}
              id="alden-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  handleCloseSearch();
                }
              }}
              placeholder="Buscar películas, series, anime o dramas..."
              aria-label="Buscar películas, series, anime o dramas"
            />
          </div>
          <button
            type="button"
            className="nav-search-close"
            onClick={handleCloseSearch}
            aria-label="Cerrar búsqueda"
          >
            <X size={17} />
          </button>
        </div>
      )}
    </header>
  );
}
