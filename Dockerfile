FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json ./
RUN npm install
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
CMD ["python3", "alden_server.py"]
