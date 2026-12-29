"""Persistencia local en SQLite para la biblioteca personal de Alden."""
from __future__ import annotations

import sqlite3
import threading
import time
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
    with _LOCK:
        if _INITIALIZED:
            return
        with _connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS watchlist (
                    media TEXT NOT NULL,
                    tmdb_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    poster_path TEXT DEFAULT '',
                    backdrop_path TEXT DEFAULT '',
                    year TEXT DEFAULT '',
                    vote_average REAL DEFAULT 0,
                    added_at INTEGER NOT NULL,
                    PRIMARY KEY (media, tmdb_id)
                );

                CREATE TABLE IF NOT EXISTS likes (
                    media TEXT NOT NULL,
                    tmdb_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    poster_path TEXT DEFAULT '',
                    backdrop_path TEXT DEFAULT '',
                    year TEXT DEFAULT '',
                    vote_average REAL DEFAULT 0,
                    added_at INTEGER NOT NULL,
                    PRIMARY KEY (media, tmdb_id)
                );

                CREATE TABLE IF NOT EXISTS watch_progress (
                    media TEXT NOT NULL,
                    tmdb_id TEXT NOT NULL,
                    season INTEGER NOT NULL DEFAULT 0,
                    episode INTEGER NOT NULL DEFAULT 0,
                    title TEXT NOT NULL,
                    episode_title TEXT DEFAULT '',
                    poster_path TEXT DEFAULT '',
                    backdrop_path TEXT DEFAULT '',
                    lang TEXT DEFAULT 'es-MX',
                    position REAL NOT NULL DEFAULT 0,
                    duration REAL NOT NULL DEFAULT 0,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (media, tmdb_id, season, episode)
                );
                """
            )
        _INITIALIZED = True


def list_watchlist() -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT media, tmdb_id, title, poster_path, backdrop_path, year, vote_average, added_at
            FROM watchlist
            ORDER BY added_at DESC
            LIMIT 200
            """
        ).fetchall()
    return [dict(r) for r in rows]


def is_in_watchlist(media: str, tmdb_id: str) -> bool:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT 1 FROM watchlist WHERE media = ? AND tmdb_id = ?",
            (media, str(tmdb_id)),
        ).fetchone()
    return row is not None


def toggle_watchlist(item: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    media = "tv" if str(item.get("media", "")).lower() in ("tv", "serie", "series", "anime") else "movie"
    tmdb_id = str(item.get("tmdb_id") or item.get("id") or "").strip()
    if not tmdb_id.isdigit():
        raise ValueError("invalid_tmdb_id")
    action = str(item.get("action") or "toggle").lower()

    with _LOCK, _connect() as conn:
        exists = conn.execute(
            "SELECT 1 FROM watchlist WHERE media = ? AND tmdb_id = ?",
            (media, tmdb_id),
        ).fetchone() is not None
        if action == "remove" or (action == "toggle" and exists):
            conn.execute("DELETE FROM watchlist WHERE media = ? AND tmdb_id = ?", (media, tmdb_id))
            return {"saved": False, "media": media, "tmdb_id": tmdb_id}
        conn.execute(
            """
            INSERT INTO watchlist (media, tmdb_id, title, poster_path, backdrop_path, year, vote_average, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(media, tmdb_id) DO UPDATE SET
                title = excluded.title,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                year = excluded.year,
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


def list_likes() -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT media, tmdb_id, title, poster_path, backdrop_path, year, vote_average, added_at
            FROM likes
            ORDER BY added_at DESC
            LIMIT 200
            """
        ).fetchall()
    return [dict(r) for r in rows]


def is_liked(media: str, tmdb_id: str) -> bool:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT 1 FROM likes WHERE media = ? AND tmdb_id = ?",
            (media, str(tmdb_id)),
        ).fetchone()
    return row is not None


def toggle_like(item: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    media = "tv" if str(item.get("media", "")).lower() in ("tv", "serie", "series", "anime") else "movie"
    tmdb_id = str(item.get("tmdb_id") or item.get("id") or "").strip()
    if not tmdb_id.isdigit():
        raise ValueError("invalid_tmdb_id")
    action = str(item.get("action") or "toggle").lower()

    with _LOCK, _connect() as conn:
        exists = conn.execute(
            "SELECT 1 FROM likes WHERE media = ? AND tmdb_id = ?",
            (media, tmdb_id),
        ).fetchone() is not None
        if action == "remove" or (action == "toggle" and exists):
            conn.execute("DELETE FROM likes WHERE media = ? AND tmdb_id = ?", (media, tmdb_id))
            return {"saved": False, "liked": False, "media": media, "tmdb_id": tmdb_id}
        conn.execute(
            """
            INSERT INTO likes (media, tmdb_id, title, poster_path, backdrop_path, year, vote_average, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(media, tmdb_id) DO UPDATE SET
                title = excluded.title,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                year = excluded.year,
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
        return {"saved": True, "liked": True, "media": media, "tmdb_id": tmdb_id}


def save_progress(item: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    media = "tv" if str(item.get("media", "")).lower() in ("tv", "serie", "series", "anime") else "movie"
    tmdb_id = str(item.get("tmdb_id") or item.get("id") or "").strip()
    if not tmdb_id.isdigit():
        raise ValueError("invalid_tmdb_id")
    season = max(0, int(item.get("season") or 0)) if media == "tv" else 0
    episode = max(0, int(item.get("episode") or 0)) if media == "tv" else 0
    position = max(0.0, float(item.get("position") or 0.0))
    duration = max(0.0, float(item.get("duration") or 0.0))
    now = int(time.time())

    with _LOCK, _connect() as conn:
        conn.execute(
            """
            INSERT INTO watch_progress
                (media, tmdb_id, season, episode, title, episode_title, poster_path, backdrop_path, lang, position, duration, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(media, tmdb_id, season, episode) DO UPDATE SET
                title = excluded.title,
                episode_title = excluded.episode_title,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                lang = excluded.lang,
                position = excluded.position,
                duration = excluded.duration,
                updated_at = excluded.updated_at
            """,
            (
                media,
                tmdb_id,
                season,
                episode,
                str(item.get("title") or "Sin título")[:200],
                str(item.get("episode_title") or "")[:200],
                str(item.get("poster_path") or "")[:300],
                str(item.get("backdrop_path") or "")[:300],
                str(item.get("lang") or "es-MX")[:16],
                position,
                duration,
                now,
            ),
        )
    return {"ok": True, "updated_at": now}


def get_progress(media: str, tmdb_id: str, season: int = 0, episode: int = 0) -> Optional[Dict[str, Any]]:
    init_db()
    norm_media = "tv" if media == "tv" else "movie"
    with _connect() as conn:
        if norm_media == "tv" and season == 0 and episode == 0:
            row = conn.execute(
                """
                SELECT * FROM watch_progress
                WHERE media = ? AND tmdb_id = ?
                ORDER BY updated_at DESC
                LIMIT 1
                """,
                (norm_media, str(tmdb_id)),
            ).fetchone()
        else:
            row = conn.execute(
                """
                SELECT * FROM watch_progress
                WHERE media = ? AND tmdb_id = ? AND season = ? AND episode = ?
                """,
                (norm_media, str(tmdb_id), int(season), int(episode)),
            ).fetchone()
    return dict(row) if row else None


def list_history(limit: int = 60) -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM watch_progress
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            (max(1, min(200, int(limit))),),
        ).fetchall()
    return [dict(r) for r in rows]


def clear_history(media: str = "", tmdb_id: str = "") -> None:
    init_db()
    with _LOCK, _connect() as conn:
        if media and tmdb_id:
            conn.execute(
                "DELETE FROM watch_progress WHERE media = ? AND tmdb_id = ?",
                ("tv" if media == "tv" else "movie", str(tmdb_id)),
            )
        else:
            conn.execute("DELETE FROM watch_progress")


def library_snapshot() -> Dict[str, Any]:
    return {
        "watchlist": list_watchlist(),
        "likes": list_likes(),
        "history": list_history(60),
    }
