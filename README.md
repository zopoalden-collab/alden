<p align="center">
  <img src="public/alden-mark.svg" alt="Alden" width="76" />
</p>

<h1 align="center">Alden</h1>

<p align="center">
  Aplicación personal para descubrir y reproducir películas, series, anime y TV en vivo.<br />
  Interfaz y backend originales de <strong>Alden</strong> + motor de resolución de streams bajo licencia <strong>MIT</strong>.<br />
  <strong>Versión para computadora:</strong> <a href="pc/README.md">Alden PC (Windows / Desktop)</a> · ruta web <code>/pc</code>
</p>

---

## Contenido

- [Estructura del proyecto](#estructura-del-proyecto)
- [Arquitectura](#arquitectura)
- [Instalación y ejecución local](#instalación-y-ejecución-local)
- [Despliegue con Docker](#despliegue-con-docker)
- [Referencia de API](#referencia-de-api)
- [Variables de entorno](#variables-de-entorno)
- [Licencia y atribución](#licencia-y-atribución)

## Estructura del proyecto

```text
alden/
├── alden_server.py            # Servidor HTTP principal (API REST + proxy HLS + SPA estática)
├── alden/                     # Backend propio de Alden
│   ├── config.py              # Carga de .env y configuración general
│   ├── tmdb.py                # Cliente TMDB v3/v4 con caché en memoria
│   ├── library.py             # Persistencia local SQLite (Mi lista e historial)
│   └── tv.py                  # Agregador de TV en vivo (Pluto TV, TVEnVivo, TV Plus)
├── src/                       # Frontend original de Alden (React 19 + Vite 6 + Vanilla CSS)
│   ├── main.jsx
│   ├── App.jsx
│   ├── lib/api.js
│   ├── styles/
│   │   ├── tokens.css         # Paleta editorial obsidiana + ámbar cálido + marfil
│   │   └── app.css            # Estilos responsivos completos
│   └── components/
│       ├── Navbar.jsx
│       ├── PosterCard.jsx
│       ├── DetailModal.jsx    # Ficha, idiomas, temporadas, reparto y relacionados
│       ├── PlayerModal.jsx    # Reproductor hls.js con failover y subtítulos
│       ├── LiveTVView.jsx     # Catálogo de canales en vivo por categoría
│       ├── LibraryView.jsx    # Continuar viendo + guardados
│       └── SettingsView.jsx   # Diagnóstico del servidor y cadenas de proveedores
├── public/alden-mark.svg      # Logotipo SVG original de Alden
├── streams/                   # Motor de streams (MIT, ver streams/LICENSE)
│   ├── registry.py            # Registro de proveedores y cadenas por idioma
│   ├── service.py             # Orquestador con validación y respaldo
│   ├── hls_local.py           # Proxy local HLS/MP4 con URLs cifradas y protección SSRF
│   ├── playback_access.py     # Permisos firmados y cookies de reproducción
│   └── providers/             # Más de 70 adaptadores de fuentes de video
├── tools/stream_scraper/      # Scraper/verificador de streams (MIT)
├── data/                      # Datos locales (alden.db, title_aliases.json, manual_streams.json)
├── requirements.txt           # Dependencias Python
├── package.json               # Dependencias frontend
├── vite.config.js             # Configuración Vite con proxy /api → :8000
├── Dockerfile                 # Imagen multi-etapa (Node + Python)
├── docker-compose.yml
├── start.sh                   # Script rápido de arranque local
├── .env.example               # Plantilla de configuración
└── THIRD_PARTY_NOTICES.md     # Atribución MIT detallada
```

## Arquitectura

```text
Navegador (React + hls.js)
        │
        ├── GET /api/home, /api/discover, /api/search, /api/title/...  ──▶  TMDB API (caché TTL)
        ├── GET /api/library, POST /api/library/...                    ──▶  SQLite (data/alden.db)
        ├── GET /api/stream?media=...&id=...&lang=...                  ──▶  streams/service.py
        │                                                                      └──▶ proveedores por idioma
        ├── GET /api/tv/channels, /api/tv/resolve                      ──▶  Pluto TV / TVEnVivo / TV Plus
        └── GET /api/hls?p=<grant>&k=<slot>                            ──▶  streams/hls_local.py (proxy seguro)
```

## Instalación y ejecución local

### Requisitos

- **Python 3.10+**
- **Node.js 20+**
- Una clave gratuita de **TMDB** en [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api)

### Paso a paso

```bash
# 1. Instalar dependencias Python
python3 -m pip install -r requirements.txt

# 2. Instalar dependencias del frontend
npm install

# 3. Crear archivo de entorno y añadir tu TMDB_API_KEY
cp .env.example .env

# 4. Compilar frontend y arrancar (un solo servidor en el puerto 8000)
chmod +x start.sh
./start.sh
```

También puedes ejecutar backend y frontend por separado en modo desarrollo:

```bash
# Terminal 1 (API y proxy HLS en http://localhost:8000)
python3 alden_server.py

# Terminal 2 (Vite con recarga en caliente en http://localhost:5173)
npm run dev
```

## Despliegue con Docker

```bash
cp .env.example .env   # Añade tu TMDB_API_KEY
docker compose up -d --build
```

La aplicación quedará disponible en `http://localhost:8000`.

## Referencia de API

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/health` | Estado del servidor, versión de Python, idiomas y conteo de proveedores |
| `GET` | `/api/home` | Portada destacada y filas de tendencias, películas, series, anime y crítica |
| `GET` | `/api/genres?media=movie\|tv` | Lista de géneros de TMDB |
| `GET` | `/api/discover` | Explorador con filtros (`media`, `genre`, `year`, `sort`, `page`, `anime`) |
| `GET` | `/api/search?q=...` | Búsqueda multi-categoría en TMDB |
| `GET` | `/api/title/<movie\|tv>/<id>` | Ficha completa, reparto, temporadas, tráiler y relacionados |
| `GET` | `/api/tv/<id>/season/<n>` | Episodios de una temporada |
| `GET` | `/api/languages` | Idiomas de audio soportados (`es-MX`, `es-ES`, `en`, `fr`, `de`, `pt-BR`) |
| `GET` | `/api/providers` | Lista de proveedores y cadenas activas por idioma |
| `GET` | `/api/stream` | Resuelve un stream (`media`, `id`, `lang`, `season`, `episode`, `exclude`) |
| `POST` | `/api/stream/prefetch` | Precarga en segundo plano de un título o episodio |
| `GET` | `/api/hls` | Proxy HLS/MP4 firmado para reproducción segura sin exponer el CDN |
| `GET` | `/api/subs` | Búsqueda de subtítulos en OpenSubtitles (requiere API key opcional) |
| `GET` | `/api/subs/download?file_id=...` | Descarga subtítulos convertidos a WebVTT |
| `GET` | `/api/tv/channels` | Lista de canales públicos de TV en vivo |
| `GET` | `/api/tv/resolve` | Emite enlace proxied de un canal (`source`, `id`) |
| `GET` | `/api/library` | Devuelve `watchlist` y `history` guardados en SQLite |
| `POST` | `/api/library/watchlist` | Agrega/quita un título de Mi lista |
| `POST` | `/api/library/progress` | Guarda el progreso de reproducción para continuar viendo |
| `DELETE` | `/api/library/history` | Limpia el historial de reproducción |

## Variables de entorno

Consulta `.env.example` para ver todas las variables disponibles. Las más importantes son:

- `TMDB_API_KEY`: clave v3 o token Bearer v4 de TMDB (obligatoria para el catálogo).
- `STREAM_SIGN_KEY`: secreto fijo para firmar permisos internos de `/api/hls`.
- `ALDEN_PORT`: puerto HTTP del servidor (por defecto `8000`).
- `OPENSUBTITLES_API_KEY`: opcional, activa la búsqueda y descarga de subtítulos.
- `ALDEN_PLUTO_ENABLED`: `1` (activo por defecto) o `0` para desactivar Pluto TV.

## Licencia y atribución

- El código propio de **Alden** (`alden_server.py`, `alden/`, `src/`, estilos, logo SVG y configuración) fue escrito desde cero para este proyecto.
- Las carpetas `streams/` y `tools/stream_scraper/` se incluyen bajo la licencia **MIT** de `Kinoraaa/Kinora`. Los avisos íntegros de copyright y licencia están preservados en `streams/LICENSE`, `tools/stream_scraper/LICENSE` y `THIRD_PARTY_NOTICES.md`.
- No se incluyó ningún archivo propietario, marca ni diseño visual de Kinora.
- Este producto utiliza la API de TMDB, pero no está avalado ni certificado por TMDB.
