#!/usr/bin/env bash
set -euo pipefail

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[Alden] Se creó .env desde .env.example. Añade tu TMDB_API_KEY antes de explorar el catálogo."
fi

if [ ! -d dist ]; then
  echo "[Alden] Compilando frontend..."
  npm install
  npm run build
fi

echo "[Alden] Iniciando servidor en http://localhost:${ALDEN_PORT:-8000} ..."
exec python3 alden_server.py
