"""Configuración centralizada y carga de variables de entorno para Alden."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Dict

ROOT_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT_DIR / "data"
DIST_DIR = ROOT_DIR / "dist"


def load_env_file(path: Path | None = None) -> None:
    """Carga un archivo `.env` simple sin sobrescribir variables ya definidas."""
    env_path = path or (ROOT_DIR / ".env")
    if not env_path.is_file():
        return
    try:
        raw = env_path.read_text(encoding="utf-8")
    except OSError:
        return
    for line in raw.splitlines():
        text = line.strip()
        if not text or text.startswith("#") or "=" not in text:
            continue
        key, value = text.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


def ensure_data_dir() -> None:
    """Crea el directorio de datos y archivos base si no existen."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for filename in ("title_aliases.json", "manual_streams.json"):
        target = DATA_DIR / filename
        if not target.exists():
            target.write_text("{}\n", encoding="utf-8")


def get_host() -> str:
    return (os.environ.get("ALDEN_HOST") or "0.0.0.0").strip()


def get_port() -> int:
    try:
        return int(os.environ.get("PORT") or os.environ.get("ALDEN_PORT") or "8000")
    except ValueError:
        return 8000


def get_db_path() -> Path:
    custom = (os.environ.get("ALDEN_DB") or "").strip()
    return Path(custom) if custom else (DATA_DIR / "alden.db")


def get_tmdb_key() -> str:
    return (os.environ.get("TMDB_API_KEY") or os.environ.get("TMDB_KEY") or "").strip()


def get_omdb_key() -> str:
    return (os.environ.get("OMDB_API_KEY") or os.environ.get("OMDB_KEY") or "").strip()


def get_public_status() -> Dict[str, object]:
    omdb_ok = bool(get_omdb_key())
    return {
        "app": "Alden",
        "tmdb_configured": bool(get_tmdb_key()),
        "omdb_configured": omdb_ok,
        "external_catalogs": ["internet_archive", "tvmaze", "anilist", "kitsu"] + (["omdb"] if omdb_ok else []),
        "opensubtitles_configured": bool((os.environ.get("OPENSUBTITLES_API_KEY") or "").strip()),
        "pluto_enabled": (os.environ.get("ALDEN_PLUTO_ENABLED") or "1").strip().lower() not in ("0", "false", "no", "off"),
    }

