"""
Caché local SQLite para streams, ranking rápido de proveedores y subtítulos .vtt.
"""
from __future__ import annotations

import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

_LOCK = threading.Lock()
_CONN: Optional[sqlite3.Connection] = None


def _db_path() -> Path:
    configured = (os.environ.get("ALDEN_CACHE_DB") or "").strip()
    if configured:
        return Path(configured)
    base = os.environ.get("ALDEN_DB") or Path(__file__).resolve().parents[1] / "data" / "alden.db"
    return Path(base).with_name("alden_cache.db")


def _conn() -> sqlite3.Connection:
    global _CONN
    if _CONN is None:
        path = _db_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        _CONN = sqlite3.connect(str(path), check_same_thread=False, timeout=5.0)
        _CONN.row_factory = sqlite3.Row
        _CONN.execute("PRAGMA journal_mode=WAL;")
        _CONN.execute("PRAGMA synchronous=NORMAL;")
        _init_schema(_CONN)
    return _CONN


def _init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS provider_stats (
            provider TEXT PRIMARY KEY,
            wins REAL NOT NULL DEFAULT 0,
            failures REAL NOT NULL DEFAULT 0,
            avg_ms REAL NOT NULL DEFAULT 4000,
            direct_wins REAL NOT NULL DEFAULT 0,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stream_cache (
            cache_key TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            stream_url TEXT NOT NULL,
            stream_type TEXT NOT NULL DEFAULT 'hls',
            lang TEXT NOT NULL,
            ref_url TEXT DEFAULT '',
            expires_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS subtitles_cache (
            sub_key TEXT PRIMARY KEY,
            lang TEXT NOT NULL,
            vtt_content TEXT NOT NULL,
            expires_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        """
    )
    conn.commit()


# ── Ranking de proveedores (rápido + directo primero) ──────────────────

def record_provider_stat(
    provider: str,
    ok: bool,
    elapsed_ms: float = 0.0,
    is_direct: bool = True,
) -> None:
    if not provider:
        return
    now = time.time()
    with _LOCK:
        c = _conn()
        row = c.execute(
            "SELECT wins, failures, avg_ms, direct_wins FROM provider_stats WHERE provider = ?",
            (provider,),
        ).fetchone()
        if row:
            wins = float(row["wins"]) + (1.0 if ok else 0.0)
            failures = float(row["failures"]) + (0.0 if ok else 1.0)
            old_avg = float(row["avg_ms"])
            avg_ms = (old_avg * 0.7 + elapsed_ms * 0.3) if (ok and elapsed_ms > 0) else old_avg
            direct_wins = float(row["direct_wins"]) + (1.0 if (ok and is_direct) else 0.0)
        else:
            wins = 1.0 if ok else 0.0
            failures = 0.0 if ok else 1.0
            avg_ms = elapsed_ms if (ok and elapsed_ms > 0) else 4000.0
            direct_wins = 1.0 if (ok and is_direct) else 0.0

        c.execute(
            """
            INSERT INTO provider_stats (provider, wins, failures, avg_ms, direct_wins, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(provider) DO UPDATE SET
                wins=excluded.wins,
                failures=excluded.failures,
                avg_ms=excluded.avg_ms,
                direct_wins=excluded.direct_wins,
                updated_at=excluded.updated_at
            """,
            (provider, wins, failures, avg_ms, direct_wins, now),
        )
        c.commit()


def load_provider_scores(providers: List[str]) -> Dict[str, Tuple[float, float, float, float]]:
    """Devuelve {provider: (wins, failures, avg_ms, direct_wins)}."""
    if not providers:
        return {}
    placeholders = ",".join("?" for _ in providers)
    with _LOCK:
        rows = _conn().execute(
            f"SELECT provider, wins, failures, avg_ms, direct_wins FROM provider_stats WHERE provider IN ({placeholders})",
            providers,
        ).fetchall()
    return {
        r["provider"]: (float(r["wins"]), float(r["failures"]), float(r["avg_ms"]), float(r["direct_wins"]))
        for r in rows
    }


# ── Caché de streams resueltos (1 clic al pre-resolver) ───────────────

def make_stream_key(content_type: str, content_id: str, season: int, episode: int, lang: str) -> str:
    return f"{content_type}:{content_id}:{season}:{episode}:{lang}"


def get_cached_stream(
    content_type: str, content_id: str, season: int, episode: int, lang: str
) -> Optional[Dict[str, Any]]:
    key = make_stream_key(content_type, content_id, season, episode, lang)
    now = time.time()
    with _LOCK:
        row = _conn().execute(
            "SELECT * FROM stream_cache WHERE cache_key = ? AND expires_at > ?",
            (key, now),
        ).fetchone()
    if not row:
        return None
    return {
        "provider": row["provider"],
        "stream_url": row["stream_url"],
        "stream_type": row["stream_type"],
        "lang": row["lang"],
        "ref_url": row["ref_url"],
        "cached": True,
    }


def set_cached_stream(
    content_type: str,
    content_id: str,
    season: int,
    episode: int,
    lang: str,
    *,
    provider: str,
    stream_url: str,
    stream_type: str = "hls",
    ref_url: str = "",
    ttl_sec: float = 1800.0,
) -> None:
    if not stream_url or not provider:
        return
    key = make_stream_key(content_type, content_id, season, episode, lang)
    now = time.time()
    with _LOCK:
        _conn().execute(
            """
            INSERT INTO stream_cache (cache_key, provider, stream_url, stream_type, lang, ref_url, expires_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                provider=excluded.provider,
                stream_url=excluded.stream_url,
                stream_type=excluded.stream_type,
                lang=excluded.lang,
                ref_url=excluded.ref_url,
                expires_at=excluded.expires_at,
                updated_at=excluded.updated_at
            """,
            (key, provider, stream_url, stream_type, lang, ref_url, now + ttl_sec, now),
        )
        _conn().commit()


# ── Caché de subtítulos .vtt por idioma ───────────────────────────────

def make_sub_key(tmdb_id: str, season: int, episode: int, lang: str) -> str:
    return f"{tmdb_id}:{season}:{episode}:{lang.lower()}"


def get_cached_subtitle(tmdb_id: str, season: int, episode: int, lang: str) -> Optional[str]:
    key = make_sub_key(tmdb_id, season, episode, lang)
    now = time.time()
    with _LOCK:
        row = _conn().execute(
            "SELECT vtt_content FROM subtitles_cache WHERE sub_key = ? AND expires_at > ?",
            (key, now),
        ).fetchone()
    return str(row["vtt_content"]) if row else None


def set_cached_subtitle(
    tmdb_id: str, season: int, episode: int, lang: str, vtt_content: str, ttl_sec: float = 86400 * 7
) -> None:
    if not vtt_content:
        return
    key = make_sub_key(tmdb_id, season, episode, lang)
    now = time.time()
    with _LOCK:
        _conn().execute(
            """
            INSERT INTO subtitles_cache (sub_key, lang, vtt_content, expires_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(sub_key) DO UPDATE SET
                vtt_content=excluded.vtt_content,
                expires_at=excluded.expires_at,
                updated_at=excluded.updated_at
            """,
            (key, lang.lower(), vtt_content, now + ttl_sec, now),
        )
        _conn().commit()
