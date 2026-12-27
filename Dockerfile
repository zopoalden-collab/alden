FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ALDEN_HOST=0.0.0.0 \
    ALDEN_PORT=8000

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY alden_server.py ./
COPY alden ./alden
COPY streams ./streams
COPY tools ./tools
COPY data ./data
COPY THIRD_PARTY_NOTICES.md README.md ./
COPY --from=frontend /app/dist ./dist

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python3 -c "import os, urllib.request; p = os.environ.get('PORT') or os.environ.get('ALDEN_PORT') or '8000'; urllib.request.urlopen(f'http://127.0.0.1:{p}/api/health', timeout=4)" || exit 1
CMD ["python3", "alden_server.py"]
