#!/usr/bin/env python3
"""
Alden — Servidor HTTP principal (API REST + proxy HLS + frontend estático).

Usa el motor de resolución de streams bajo licencia MIT (`streams/`) con una
arquitectura de servidor y frontend completamente propia de Alden.

Uso:
    python3 alden_server.py
"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from alden.config import DIST_DIR, ensure_data_dir, get_host, get_port, get_public_status, load_env_file

# Cargar `.env` antes de importar `streams` para que tome STREAM_SIGN_KEY, TMDB_API_KEY, etc.
load_env_file()
ensure_data_dir()

from alden import library, tmdb, tv  # noqa: E402
from streams import hls_local, playback_access, prefetch_stream, registry, resolve_stream, subtitles  # noqa: E402

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def _parse_query(raw_query: str) -> Dict[str, str]:
    parsed = parse_qs(raw_query, keep_blank_values=True)
    return {k: v[0] for k, v in parsed.items() if v}


def _safe_int(val: Any, default: int = 1, lo: int = 0, hi: int = 9999) -> int:
    try:
        return max(lo, min(hi, int(val)))
    except (TypeError, ValueError):
        return default


def _extract_media_cookie(headers: Dict[str, str], ip: str, origin: str, secure: bool) -> Tuple[Dict[str, str], Optional[str]]:
    """Asegura que exista la cookie `alden_media` para emitir permisos de /api/hls."""
    normalized: Dict[str, str] = {}
    for k, v in headers.items():
        if k.lower() == "cookie":
            normalized["Cookie"] = f"{normalized.get('Cookie', '')}; {v}".strip("; ")
        else:
            normalized[k] = v
    browser = playback_access.browser_id(normalized, ip=ip)
    if browser:
        return normalized, None
    _, resp_headers = playback_access.bootstrap(normalized, ip=ip, secure=secure, origin=origin)
    set_cookie = (resp_headers or {}).get("Set-Cookie")
    if not set_cookie:
        return normalized, None
    cookie_pair = set_cookie.split(";", 1)[0]
    existing = normalized.get("Cookie") or ""
    normalized["Cookie"] = f"{existing}; {cookie_pair}".strip("; ")
    return normalized, set_cookie


class AldenHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Alden/1.0"

    # ── Utilidades requeridas por streams.hls_local / playback_access ──
    def _client_ip(self) -> str:
        forwarded = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        trust_proxy = (os.environ.get("ALDEN_TRUST_PROXY") or "0").strip().lower() in ("1", "true", "yes", "on")
        if forwarded and (self._direct_local() or trust_proxy):
            return forwarded
        return (self.client_address[0] if self.client_address else "127.0.0.1")

    def _direct_local(self) -> bool:
        ip = self.client_address[0] if self.client_address else ""
        return ip in ("127.0.0.1", "::1", "")

    def _local_preview(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0].lower().strip("[]")
        return host in ("localhost", "127.0.0.1", "::1")

    def _media_origin(self, *, allow_native: bool = True) -> str:
        origin = playback_access.request_origin(self.headers.get("Origin") or "")
        if origin:
            return origin
        ref_origin = playback_access.request_origin(self.headers.get("Referer") or "", referer=True)
        if ref_origin:
            return ref_origin
        host = (self.headers.get("Host") or f"localhost:{get_port()}").strip()
        scheme = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip()
        if scheme not in ("http", "https"):
            scheme = "http"
        return f"{scheme}://{host}"

    def _ip_ban_reject(self) -> bool:
        return False

    def send_rate_limited(self, retry: int = 2) -> None:
        self._send_json({"ok": False, "error": "rate_limited"}, status=429, extra_headers={"Retry-After": str(retry)})

    def log_message(self, fmt: str, *args: Any) -> None:
        path = getattr(self, "path", "")
        if path.startswith("/api/hls?"):
            return
        sys.stderr.write(f"[alden] {self.address_string()} - {fmt % args}\n")

    # ── Helpers de respuesta HTTP ──────────────────────────────────────
    def _send_json(
        self,
        payload: Any,
        status: int = 200,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self, max_bytes: int = 65536) -> Dict[str, Any]:
        length = _safe_int(self.headers.get("Content-Length"), default=0, lo=0, hi=max_bytes)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}

    def _serve_static(self, req_path: str) -> None:
        if not DIST_DIR.is_dir():
            html = (
                "<!doctype html><html lang='es'><head><meta charset='utf-8'><title>Alden</title></head>"
                "<body style='background:#0f0e0d;color:#f4efe6;font-family:system-ui;padding:3rem'>"
                "<h1>Alden Backend activo</h1>"
                "<p>Compila el frontend con <code>npm install && npm run build</code> o arranca "
                "<code>npm run dev</code> en otra terminal.</p></body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return

        rel = unquote(req_path).lstrip("/")
        target = (DIST_DIR / rel).resolve()
        try:
            target.relative_to(DIST_DIR.resolve())
        except ValueError:
            return self._send_json({"error": "forbidden"}, status=403)

        if not rel or not target.is_file():
            target = DIST_DIR / "index.html"

        data = target.read_bytes()
        ctype, _ = mimetypes.guess_type(str(target))
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        if "/assets/" in target.as_posix():
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ── Enrutamiento ──────────────────────────────────────────────────
    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = _parse_query(parsed.query)

        try:
            if path == "/api/hls":
                return hls_local.handle_hls(self, query)

            if path == "/api/health":
                return self._handle_health()

            if path == "/api/home":
                return self._send_json(tmdb.get_home())

            if path == "/api/new-popular":
                return self._send_json(
                    tmdb.get_new_popular(page=_safe_int(query.get("page"), 1, 1, 20))
                )

            if path == "/api/clips":
                return self._send_json(
                    tmdb.get_clips(
                        page=_safe_int(query.get("page"), 1, 1, 20),
                        media=query.get("media", ""),
                    )
                )

            if path == "/api/genres":
                return self._send_json({"genres": tmdb.get_genres(query.get("media", "movie"))})

            if path == "/api/discover":
                return self._send_json(
                    tmdb.discover(
                        media=query.get("media", "movie"),
                        genre=query.get("genre", ""),
                        year=query.get("year", ""),
                        sort=query.get("sort", "popularity.desc"),
                        page=_safe_int(query.get("page"), 1, 1, 500),
                        anime=query.get("anime", "0") in ("1", "true", "yes"),
                        original_language=query.get("original_language", "").strip(),
                        origin_country=query.get("origin_country", "").strip(),
                        without_genres=query.get("without_genres", "").strip(),
                    )
                )

            if path == "/api/search":
                return self._send_json(tmdb.search(query.get("q", ""), page=_safe_int(query.get("page"), 1, 1, 20)))

            m_title = re.fullmatch(r"/api/title/(movie|tv)/([A-Za-z0-9._-]+)", path)
            if m_title:
                media, tid = m_title.groups()
                detail = tmdb.get_title_details(media, tid)
                lib_id = str(detail.get("tmdb_id") or detail.get("id") or tid)
                detail["in_watchlist"] = library.is_in_watchlist(media, lib_id)
                detail["liked"] = library.is_liked(media, lib_id) if hasattr(library, "is_liked") else False
                detail["progress"] = library.get_progress(media, lib_id)
                return self._send_json(detail)

            m_season = re.fullmatch(r"/api/tv/([A-Za-z0-9._-]+)/season/([0-9]+)", path)
            if m_season:
                tid, sn = m_season.groups()
                return self._send_json(tmdb.get_season_episodes(tid, int(sn)))

            if path == "/api/languages":
                return self._send_json({"languages": list(registry.AUDIO_LANGS)})

            if path == "/api/providers":
                return self._handle_providers()

            if path == "/api/stream":
                return self._handle_stream(query)

            if path == "/api/subs":
                return self._handle_subs_search(query)

            if path == "/api/subs/download":
                return self._handle_subs_download(query)

            if path == "/api/tv/channels":
                refresh = query.get("refresh", "0") in ("1", "true")
                return self._send_json(tv.list_channels(force_refresh=refresh))

            if path == "/api/tv/resolve":
                return self._handle_tv_resolve(query)

            if path == "/api/library":
                return self._send_json(library.library_snapshot())

            if path == "/api/library/likes":
                likes = library.list_likes() if hasattr(library, "list_likes") else []
                return self._send_json({"likes": likes})

            if path.startswith("/api/"):
                return self._send_json({"ok": False, "error": "not_found"}, status=404)

            return self._serve_static(parsed.path)
        except RuntimeError as exc:
            if str(exc) == "missing_tmdb_api_key":
                return self._send_json(
                    {
                        "ok": False,
                        "tmdb_configured": False,
                        "error": "missing_tmdb_api_key",
                        "message": "Configura TMDB_API_KEY en tu archivo .env para consultar el catálogo.",
                    },
                    status=503,
                )
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )
        except ValueError as exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        try:
            body = self._read_json()
            if path == "/api/stream/prefetch":
                media = str(body.get("media") or "movie")
                tid = str(body.get("tmdb_id") or body.get("id") or "")
                lang = str(body.get("lang") or "es-MX")
                season = _safe_int(body.get("season"), 1, 1, 200)
                episode = _safe_int(body.get("episode"), 1, 1, 2000)
                if tid.isdigit():
                    prefetch_stream(media=media, tmdb_id=tid, lang=lang, season=season, episode=episode)
                return self._send_json({"ok": True})

            if path == "/api/library/watchlist":
                return self._send_json(library.toggle_watchlist(body))

            if path == "/api/library/likes":
                if hasattr(library, "toggle_like"):
                    return self._send_json(library.toggle_like(body))
                return self._send_json({"ok": False, "error": "likes_not_supported"}, status=501)

            if path == "/api/library/progress":
                return self._send_json(library.save_progress(body))

            return self._send_json({"ok": False, "error": "not_found"}, status=404)
        except ValueError as exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = _parse_query(parsed.query)
        try:
            if path == "/api/library/history":
                library.clear_history(query.get("media", ""), query.get("tmdb_id", ""))
                return self._send_json({"ok": True})
            return self._send_json({"ok": False, "error": "not_found"}, status=404)
        except Exception as exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )

    # ── Handlers especializados ───────────────────────────────────────
    def _handle_health(self) -> None:
        chains = {code: list(registry.CHAINS.get(code) or []) for code in registry.CHAINS}
        all_providers = sorted({p for lst in chains.values() for p in lst})
        status = {
            "ok": True,
            **get_public_status(),
            "python": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
            "languages": list(registry.AUDIO_LANGS),
            "provider_count": len(all_providers),
        }
        self._send_json(status)

    def _handle_providers(self) -> None:
        chains = {k: list(v) for k, v in registry.CHAINS.items()}
        unique = sorted({p for lst in chains.values() for p in lst})
        self._send_json(
            {
                "ok": True,
                "count": len(unique),
                "providers": unique,
                "chains": chains,
                "languages": list(registry.AUDIO_LANGS),
                "skipped": list(getattr(registry, "SKIPPED", [])),
            }
        )

    def _handle_stream(self, query: Dict[str, str]) -> None:
        tid = (query.get("id") or query.get("tmdb_id") or "").strip()
        if not tid:
            return self._send_json({"ok": False, "error": "invalid_tmdb_id"}, status=400)
        media = "tv" if (query.get("media") or "").lower() in ("tv", "serie", "series", "anime") else "movie"
        lang = (query.get("lang") or "es-MX").strip()
        season = _safe_int(query.get("season"), 1, 1, 200)
        episode = _safe_int(query.get("episode"), 1, 1, 2000)
        imdb_id = (query.get("imdb_id") or "").strip() or None

        if tid.startswith("ia_"):
            ia_sources = tmdb.get_external_streams(media, tid)
            return self._send_json(
                {
                    "ok": bool(ia_sources),
                    "provider": "internet_archive",
                    "lang": "en-US",
                    "requested_lang": lang,
                    "stream_type": "mp4" if ia_sources else None,
                    "sources": ia_sources,
                    "embeds": [],
                    "lang_fallback": False,
                    "sibling_es": False,
                    "tried": ["internet_archive"],
                    "cached": False,
                    "error": None if ia_sources else "no_mp4_found",
                    "message": None if ia_sources else "Este título de Internet Archive no tiene archivo MP4 reproducible directo.",
                }
            )

        if not tid.isdigit():
            resolved_tid, resolved_imdb = tmdb.resolve_tmdb_id_for_external(media, tid)
            if resolved_tid and resolved_tid.isdigit():
                tid = resolved_tid
                if not imdb_id and resolved_imdb:
                    imdb_id = resolved_imdb
            else:
                return self._send_json(
                    {
                        "ok": False,
                        "provider": None,
                        "lang": lang,
                        "requested_lang": lang,
                        "stream_type": None,
                        "sources": [],
                        "embeds": [],
                        "tried": [],
                        "cached": False,
                        "error": "external_no_stream_match",
                        "message": "No se encontró coincidencia en TMDB para reproducir este título externo.",
                    }
                )

        skip_cache = query.get("fresh", "0") in ("1", "true")
        exclude_raw = (query.get("exclude") or "").strip()
        exclude = [x.strip() for x in exclude_raw.split(",") if x.strip()] if exclude_raw else None

        res = resolve_stream(
            media=media,
            tmdb_id=tid,
            lang=lang,
            season=season,
            episode=episode,
            imdb_id=imdb_id,
            skip_cache=skip_cache,
            exclude=exclude,
        )

        raw_streams: List[Dict[str, Any]] = res.get("streams") or []
        extra_headers: Dict[str, str] = {}
        playback_sources: List[Dict[str, Any]] = []

        if raw_streams:
            grant_sources = []
            for item in raw_streams:
                url = item.get("url") or ""
                ref = item.get("ref") or ""
                src_headers = item.get("headers")
                if src_headers:
                    grant_sources.append((url, ref, src_headers))
                else:
                    grant_sources.append((url, ref))

            origin = self._media_origin()
            ip = self._client_ip()
            secure = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip() == "https"
            req_headers, set_cookie = _extract_media_cookie(dict(self.headers.items()), ip, origin, secure)
            if set_cookie:
                extra_headers["Set-Cookie"] = set_cookie

            grant = playback_access.issue(req_headers, "vod", ip=ip, origin=origin, sources=grant_sources)
            for idx, item in enumerate(raw_streams):
                proxied = playback_access.root_url(grant, idx) if grant else (item.get("proxy_url") or "")
                playback_sources.append(
                    {
                        "label": f"Servidor {idx + 1}" + (f" · {item['audio']}" if item.get("audio") else ""),
                        "url": proxied or item.get("url"),
                        "direct_url": item.get("url") if item.get("direct") else None,
                        "type": item.get("type") or "hls",
                        "direct": bool(item.get("direct")),
                        "audio": item.get("audio"),
                    }
                )

        response = {
            "ok": bool(playback_sources),
            "provider": res.get("provider"),
            "lang": res.get("lang") or lang,
            "requested_lang": res.get("requested_lang") or lang,
            "stream_type": res.get("stream_type"),
            "sources": playback_sources,
            "embeds": res.get("embeds") or [],
            "lang_fallback": bool(res.get("lang_fallback")),
            "sibling_es": bool(res.get("sibling_es")),
            "tried": res.get("tried") or [],
            "cached": bool(res.get("cached")),
            "error": res.get("error"),
            "message": res.get("message"),
        }
        self._send_json(response, extra_headers=extra_headers)

    def _handle_subs_search(self, query: Dict[str, str]) -> None:
        tid = (query.get("tmdb_id") or query.get("id") or "").strip() or None
        imdb_id = (query.get("imdb_id") or "").strip() or None
        media = query.get("media", "movie")
        season = _safe_int(query.get("season"), 0, 0, 200) or None
        episode = _safe_int(query.get("episode"), 0, 0, 2000) or None
        langs = query.get("langs", "es,en")
        res = subtitles.search_subs(
            tmdb_id=tid,
            imdb_id=imdb_id,
            media=media,
            season=season,
            episode=episode,
            languages=langs,
        )
        self._send_json(res)

    def _handle_subs_download(self, query: Dict[str, str]) -> None:
        fid = _safe_int(query.get("file_id"), 0, 0, 10**12)
        if not fid:
            return self._send_json({"ok": False, "error": "missing_file_id"}, status=400)
        res = subtitles.download_sub(fid)
        if not res.get("ok"):
            return self._send_json(res, status=400)
        vtt = (res.get("vtt") or "").encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/vtt; charset=utf-8")
        self.send_header("Content-Length", str(len(vtt)))
        self.end_headers()
        self.wfile.write(vtt)

    def _handle_tv_resolve(self, query: Dict[str, str]) -> None:
        source = query.get("source", "")
        cid = query.get("id", "")
        resolved = tv.resolve_channel(source, cid)
        if not resolved:
            return self._send_json({"ok": False, "error": "channel_unavailable"}, status=404)
        url, ref = resolved
        origin = self._media_origin()
        ip = self._client_ip()
        secure = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip() == "https"
        req_headers, set_cookie = _extract_media_cookie(dict(self.headers.items()), ip, origin, secure)
        extra_headers = {"Set-Cookie": set_cookie} if set_cookie else {}
        grant = playback_access.issue(req_headers, "live", ip=ip, origin=origin, sources=[(url, ref)])
        stream_url = playback_access.root_url(grant, 0) if grant else url
        self._send_json({"ok": True, "url": stream_url, "type": "hls"}, extra_headers=extra_headers)


def main() -> None:
    host = get_host()
    port = get_port()
    library.init_db()
    server = ThreadingHTTPServer((host, port), AldenHandler)
    print(f"Alden escuchando en http://{host}:{port}", flush=True)
    if not get_public_status()["tmdb_configured"]:
        print("[aviso] TMDB_API_KEY no configurada en .env (añádela para cargar el catálogo).", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDeteniendo Alden...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
