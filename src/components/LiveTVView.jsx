import React, { useEffect, useState } from 'react';
import { RefreshCw, Tv } from 'lucide-react';
import { api } from '../lib/api.js';

export default function LiveTVView({ onPlayChannel }) {
  const [data, setData] = useState({ channels: [], groups: [], loading: false });
  const [group, setGroup] = useState('');
  const [loading, setLoading] = useState(true);

  const load = (refresh = false) => {
    setLoading(true);
    api
      .tvChannels(refresh)
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(false);
  }, []);

  const visible = group
    ? (data.channels || []).filter((c) => c.group === group)
    : data.channels || [];

  return (
    <div className="page-pad">
      <div className="page-header">
        <div>
          <h1 className="page-title">TV en vivo</h1>
          <p className="page-subtitle">
            Canales públicos de Pluto TV, TVEnVivo y TV Plus integrados desde el motor de streams.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}>
          <RefreshCw size={14} />
          Actualizar lista
        </button>
      </div>

      {data.groups?.length > 0 && (
        <div className="filters-bar">
          <button
            type="button"
            className={`chip ${group === '' ? 'active' : ''}`}
            onClick={() => setGroup('')}
          >
            Todos ({data.channels.length})
          </button>
          {data.groups.map((g) => (
            <button
              key={g}
              type="button"
              className={`chip ${group === g ? 'active' : ''}`}
              onClick={() => setGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
          <div className="spinner" />
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <Tv size={28} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <div>
            {data.loading
              ? 'Descargando índice de canales públicos en segundo plano. Espera unos segundos y pulsa Actualizar.'
              : 'No se encontraron canales disponibles desde esta red en este momento.'}
          </div>
        </div>
      ) : (
        <div className="tv-grid">
          {visible.map((ch) => (
            <button
              key={`${ch.source}-${ch.id}`}
              type="button"
              className="tv-card"
              onClick={() => onPlayChannel(ch)}
            >
              {ch.logo ? (
                <img className="tv-logo" src={ch.logo} alt={ch.name} loading="lazy" />
              ) : (
                <div className="tv-logo" style={{ display: 'grid', placeItems: 'center' }}>
                  <Tv size={20} color="var(--accent)" />
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{ch.name}</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  <span className="tv-live-dot" />
                  {ch.group} {ch.country ? `· ${ch.country}` : ''}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
