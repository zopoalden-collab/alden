import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Server, Smartphone, Tv, XCircle } from 'lucide-react';
import { api } from '../lib/api.js';
import { getNativeBridge, isTvMode } from '../lib/tvNav.js';

const APK_RELEASES_URL = 'https://github.com/zopoalden-collab/alden/releases/latest';

export default function SettingsView({ health, languages, defaultLang, onDefaultLangChange }) {
  const [providers, setProviders] = useState(null);
  const bridge = getNativeBridge();
  const isTv = isTvMode();
  let appVersion = '';
  let serverUrl = typeof window !== 'undefined' ? window.location.origin : '';
  if (bridge) {
    try {
      appVersion = bridge.getAppVersion?.() || '';
      serverUrl = bridge.getServerUrl?.() || serverUrl;
    } catch {
      /* noop */
    }
  }

  useEffect(() => {
    api
      .providers()
      .then((res) => setProviders(res))
      .catch(() => {});
  }, []);

  const StatusBadge = ({ ok, okLabel, failLabel }) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        color: ok ? 'var(--success)' : 'var(--accent-bright)',
        fontWeight: 600,
        fontSize: '0.88rem',
      }}
    >
      {ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
      {ok ? okLabel : failLabel}
    </span>
  );

  return (
    <div className="page-pad">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ajustes y motor</h1>
          <p className="page-subtitle">
            Estado del servidor de Alden, idioma preferido, app móvil/TV y proveedores cargados.
          </p>
        </div>
      </div>

      <div className="settings-grid">
        <div className="settings-panel">
          <h3>Estado del sistema</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.9rem' }}>
            <div>
              Servidor Python: <strong>{health?.python || '—'}</strong>
            </div>
            <div>
              Catálogo TMDB:{' '}
              <StatusBadge
                ok={Boolean(health?.tmdb_configured)}
                okLabel="Conectado"
                failLabel="Falta TMDB_API_KEY en .env"
              />
            </div>
            <div>
              OpenSubtitles:{' '}
              <StatusBadge
                ok={Boolean(health?.opensubtitles_configured)}
                okLabel="Activo"
                failLabel="Opcional (no configurado)"
              />
            </div>
            <div>
              Proveedores registrados: <strong>{providers?.count ?? health?.provider_count ?? 0}</strong>
            </div>
          </div>
        </div>

        <div className="settings-panel">
          <h3>Idioma de audio predeterminado</h3>
          <p style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)', marginTop: 0 }}>
            Alden separa cada idioma en su propia cadena de proveedores sin mezclar audios.
          </p>
          <div className="lang-picker">
            {(languages || []).map((l) => (
              <button
                key={l.code}
                type="button"
                className={`chip ${defaultLang === l.code ? 'active' : ''}`}
                onClick={() => onDefaultLangChange(l.code)}
              >
                {l.label_es || l.code}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-panel">
          <h3>App para Celular y TV</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-secondary)' }}>
              {isTv ? <Tv size={16} color="var(--accent-bright)" /> : <Smartphone size={16} color="var(--accent-bright)" />}
              <span>
                {bridge
                  ? `Alden App ${appVersion ? `v${appVersion}` : ''} · Modo ${isTv ? 'Android TV' : 'Celular'}`
                  : isTv
                    ? 'Navegador de TV detectado'
                    : 'Navegador web (compatible con instalación PWA)'}
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
              Servidor: {serverUrl}
            </div>
            <div className="hero-buttons" style={{ marginTop: 6 }}>
              {bridge?.openServerSettings ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => bridge.openServerSettings()}
                >
                  <Server size={14} />
                  Cambiar servidor
                </button>
              ) : (
                <a
                  className="btn btn-primary btn-sm"
                  href={APK_RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Download size={14} />
                  Descargar APK (Celular y TV)
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      {providers?.chains && (
        <div className="settings-panel">
          <h3>Cadenas de proveedores activas (`streams/registry.py`)</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 14 }}>
            {Object.entries(providers.chains).map(([langCode, list]) => (
              <div key={langCode}>
                <strong style={{ color: 'var(--accent-bright)' }}>
                  {langCode} ({list.length})
                </strong>
                <div className="provider-pills">
                  {list.map((name) => (
                    <span key={`${langCode}-${name}`} className="provider-pill">
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
