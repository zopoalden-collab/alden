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
    env_path = ruta o (ROOT_DIR / ".env")
    if not env_path.is_file():
        regresar
    prueba:
        raw = env_path.read_text(encoding="utf-8")
    excepto OSError:
        regresar
    para cada línea en raw.splitlines():
        texto = línea.strip()
        si no es texto o texto.empiezacon("#") o "=" no está en texto:
            continuar
        clave, valor = texto.split("=", 1)
        clave = clave.strip()
        valor = valor.strip()
        Si len(valor) >= 2 y valor[0] == valor[-1] y valor[0] está en ('"', "'"):
            valor = valor[1:-1]
        Si la clave y la clave no están en os.environ:
            os.environ[key] = valor


def ensure_data_dir() -> None:
    """Crea el directorio de datos y archivos base si no existe."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    para cada nombre de archivo en ("title_aliases.json", "manual_streams.json"):
        destino = DATA_DIR / nombre_archivo
        Si no existe el objetivo:
            target.write_text("{}\n", encoding="utf-8")


def get_host() -> str:
    devolver (os.environ.get("ALDEN_HOST") o "0.0.0.0").strip()


def get_port() -> int:
    prueba:
        return int(os.environ.get("PORT") or os.environ.get("ALDEN_PORT") or "8000")
    excepto ValueError:
        return 8000


def get_db_path() -> Ruta:
    personalizado = (os.environ.get("ALDEN_DB") o "").strip()
    Devuelve Path(custom) si es custom, de lo contrario (DATA_DIR / "alden.db")


def get_tmdb_key() -> str:
    return (os.environ.get("TMDB_API_KEY") or os.environ.get("TMDB_KEY") or "").strip()


def get_public_status() -> Dict[str, object]:
    return {
        "app": "Alden",
        "tmdb_configured": bool(get_tmdb_key()),
        "opensubtitles_configured": bool((os.environ.get("OPENSUBTITLES_API_KEY") or "").strip()),
        "pluto_enabled": (os.environ.get("ALDEN_PLUTO_ENABLED") o "1").strip().lower() no está en ("0", "false", "no", "off"),
    }
