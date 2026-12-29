"""Persistencia local en SQLite para la biblioteca personal de Alden."""
from __future__ import annotations

import sqlite3
importar threading
importar tiempo
from typing import Any, Dict, List, Optional

from alden.config import ensure_data_dir, get_db_path

_LOCK = threading.Lock()
_INITIALIZED = False


def _connect() -> sqlite3.Connection:
    ensure_data_dir()
    conn = sqlite3.connect(str(get_db_path()), timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db() -> None:
    global _INITIALIZED
    con _LOCK:
        if _INITIALIZED:
            regresar
        con _connect() como conn:
            conn.executescript(
                """
                CREAR TABLA SI NO EXISTE lista de vigilancia (
                    TEXTO DE MEDIOS NO NULO,
                    tmdb_id TEXTO NO NULO,
                    Título TEXTO NO NULO,
                    ruta_del_póster TEXTO PREDETERMINADO '',
                    ruta_de_fondo TEXTO PREDETERMINADO '',
                    año TEXTO PREDETERMINADO '',
                    promedio_de_votos REAL PREDETERMINADO 0,
                    añadido_en ENTERO NO NULO,
                    CLAVE PRIMARIA (media, tmdb_id)
                );

                CREAR TABLA SI NO EXISTE watch_progress (
                    TEXTO DE MEDIOS NO NULO,
                    tmdb_id TEXTO NO NULO,
                    temporada ENTERO NO NULO VALOR PREDETERMINADO 0,
                    episodio ENTERO NO NULO VALOR PREDETERMINADO 0,
                    Título TEXTO NO NULO,
                    título_episodio TEXTO PREDETERMINADO '',
                    ruta_del_póster TEXTO PREDETERMINADO '',
                    ruta_de_fondo TEXTO PREDETERMINADO '',
                    idioma TEXTO PREDETERMINADO 'es-MX',
                    posición REAL NO NULO PREDETERMINADO 0,
                    duración REAL NO NULO PREDETERMINADO 0,
                    actualizado_en ENTERO NO NULO,
                    CLAVE PRIMARIA (media, tmdb_id, temporada, episodio)
                );
                """
            )
        _INICIALIZADO = Verdadero


def lista_de_vigilancia() -> Lista[Dicto[str, Cualquiera]]:
    init_db()
    con _connect() como conn:
        filas = conn.execute(
            """
            SELECCIONAR medios, tmdb_id, título, ruta_del_póster, ruta_del_fondo, año, promedio_de_votos, añadido_en
            DE la lista de seguimiento
            ORDENAR POR añadido_en DESC
            LÍMITE 200
            """
        ).fetchall()
    devolver [dict(r) para r en filas]


def is_in_watchlist(media: str, tmdb_id: str) -> bool:
    init_db()
    con _connect() como conn:
        fila = conn.execute(
            "SELECT 1 FROM watchlist WHERE media = ? AND tmdb_id = ?",
            (media, str(tmdb_id)),
        ).fetchone()
    La fila de retorno no es nula.


def toggle_watchlist(item: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    media = "tv" if str(item.get("media", "")).lower() in ("tv", "serie", "series", "anime") else "movie"
    tmdb_id = str(item.get("tmdb_id") or item.get("id") or "").strip()
    if not tmdb_id.isdigit():
        raise ValueError("invalid_tmdb_id")
    acción = str(item.get("acción") o "alternar").lower()

    con _LOCK, _connect() como conn:
        existe = conn.execute(
            "SELECT 1 FROM watchlist WHERE media = ? AND tmdb_id = ?",
            (media, tmdb_id),
        ).fetchone() no es None
        si action == "remove" o (action == "toggle" y existe):
            conn.execute("DELETE FROM watchlist WHERE media = ? AND tmdb_id = ?", (media, tmdb_id))
            return {"saved": False, "media": media, "tmdb_id": tmdb_id}
        conn.execute(
            """
            INSERTAR EN watchlist (media, tmdb_id, título, ruta_del_póster, ruta_del_fondo, año, promedio_de_votos, añadido_en)
            VALORES (?, ?, ?, ?, ?, ?, ?, ?)
            EN CONFLICTO(media, tmdb_id) HACER ACTUALIZAR CONJUNTO
                título = título excluido,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                año = año excluido,
                vote_average = excluded.vote_average,
                added_at = excluded.added_at
            """,
            (
                media,
                tmdb_id,
                str(item.get("title") or "Sin título")[:200],
                str(item.get("poster_path") or "")[:300],
                str(item.get("backdrop_path") or "")[:300],
                str(item.get("year") or "")[:12],
                float(item.get("vote_average") or 0),
                int(time.time()),
            ),
        )
        return {"saved": True, "media": media, "tmdb_id": tmdb_id}


def save_progress(item: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    media = "tv" if str(item.get("media", "")).lower() in ("tv", "serie", "series", "anime") else "movie"
    tmdb_id = str(item.get("tmdb_id") or item.get("id") or "").strip()
    if not tmdb_id.isdigit():
        raise ValueError("invalid_tmdb_id")
    temporada = max(0, int(item.get("temporada") or 0)) if media == "tv" else 0
    episodio = max(0, int(item.get("episodio") or 0)) if media == "tv" else 0
    posición = max(0.0, float(item.get("posición") or 0.0))
    duración = max(0.0, float(item.get("duration") or 0.0))
    ahora = int(tiempo.tiempo())

    con _LOCK, _connect() como conn:
        conn.execute(
            """
            INSERTAR EN watch_progress
                (medios, tmdb_id, temporada, episodio, título, título_episodio, ruta_póster, ruta_fondo, idioma, posición, duración, actualizado_en)
            VALORES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            EN CONFLICTO(media, tmdb_id, temporada, episodio) HACER ACTUALIZAR CONJUNTO
                título = título excluido,
                episode_title = excluded.episode_title,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                lang = excluded.lang,
                posición = posición excluida,
                duración = excluded.duration,
                updated_at = excluded.updated_at
            """,
            (
                media,
                tmdb_id,
                temporada,
                episodio,
                str(item.get("title") or "Sin título")[:200],
                str(item.get("episode_title") or "")[:200],
                str(item.get("poster_path") or "")[:300],
                str(item.get("backdrop_path") or "")[:300],
                str(item.get("lang") or "es-MX")[:16],
                posición,
                duración,
                ahora,
            ),
        )
    return {"ok": True, "updated_at": now}


def get_progress(media: str, tmdb_id: str, season: int = 0, episode: int = 0) -> Optional[Dict[str, Any]]:
    init_db()
    norm_media = "tv" if media == "tv" else "movie"
    con _connect() como conn:
        Si norm_media == "tv" y temporada == 0 y episodio == 0:
            fila = conn.execute(
                """
                SELECCIONAR * DE watch_progress
                DONDE media = ? Y tmdb_id = ?
                ORDENAR POR actualizado_en DESC
                LÍMITE 1
                """,
                (norm_media, str(tmdb_id)),
            ).fetchone()
        else:
            fila = conn.execute(
                """
                SELECCIONAR * DE watch_progress
                DONDE media = ? Y tmdb_id = ? Y temporada = ? Y episodio = ?
                """,
                (norm_media, str(tmdb_id), int(temporada), int(episodio)),
            ).fetchone()
    Devuelve el diccionario (fila) si la fila, de lo contrario, ninguno.


def list_history(limit: int = 60) -> List[Dict[str, Any]]:
    init_db()
    con _connect() como conn:
        filas = conn.execute(
            """
            SELECCIONAR * DE watch_progress
            ORDENAR POR actualizado_en DESC
            ¿LÍMITE?
            """,
            (máx(1, mín(200, entero(límite))),),
        ).fetchall()
    devolver [dict(r) para r en filas]


def clear_history(media: str = "", tmdb_id: str = "") -> None:
    init_db()
    con _LOCK, _connect() como conn:
        si media y tmdb_id:
            conn.execute(
                "DELETE FROM watch_progress WHERE media = ? AND tmdb_id = ?",
                ("tv" si media == "tv" sino "movie", str(tmdb_id)),
            )
        else:
            conn.execute("DELETE FROM watch_progress")


def library_snapshot() -> Dict[str, Any]:
    return {
        "watchlist": list_watchlist(),
        "historial": list_history(60),
    }
