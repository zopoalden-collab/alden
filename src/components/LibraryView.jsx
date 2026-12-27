import React from 'react';
import { Trash2 } from 'lucide-react';
import PosterCard from './PosterCard.jsx';

export default function LibraryView({ library, onOpenTitle, onClearHistory }) {
  const history = library?.history || [];
  const watchlist = library?.watchlist || [];

  return (
    <div className="page-pad">
      <div className="page-header">
        <div>
          <h1 className="page-title">Mi lista</h1>
          <p className="page-subtitle">
            Tu historial de reproducción y títulos guardados localmente en SQLite (`data/alden.db`).
          </p>
        </div>
        {history.length > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClearHistory}>
            <Trash2 size={14} />
            Limpiar historial
          </button>
        )}
      </div>

      <section style={{ marginBottom: 42 }}>
        <h2 className="row-title" style={{ marginBottom: 16 }}>
          Continuar viendo
        </h2>
        {history.length === 0 ? (
          <div className="empty-state">Aún no has reproducido ningún título en Alden.</div>
        ) : (
          <div className="poster-grid">
            {history.map((item) => {
              const pct = item.duration > 0 ? Math.round((item.position / item.duration) * 100) : 0;
              const sub =
                item.media === 'tv' && item.season
                  ? `T${item.season} E${item.episode} · ${pct}%`
                  : `${pct}% visto`;
              return (
                <PosterCard
                  key={`${item.media}-${item.tmdb_id}-${item.season}-${item.episode}`}
                  item={item}
                  progressPct={pct}
                  subtitle={sub}
                  onOpen={onOpenTitle}
                />
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="row-title" style={{ marginBottom: 16 }}>
          Guardados ({watchlist.length})
        </h2>
        {watchlist.length === 0 ? (
          <div className="empty-state">
            Usa el botón Guardar en cualquier ficha para armar tu biblioteca personal.
          </div>
        ) : (
          <div className="poster-grid">
            {watchlist.map((item) => (
              <PosterCard
                key={`${item.media}-${item.tmdb_id}`}
                item={item}
                onOpen={onOpenTitle}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
