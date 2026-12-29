#!/usr/bin/env python3
"""
Alden — Servidor HTTP principal (API REST + proxy HLS + frontend estático).

Usa el motor de resolución de streams bajo licencia MIT (`streams/`) con una
arquitectura de servidor y frontend completamente propia de Alden.

Uso:
    python3 alden_server.py
"""
from __future__ import annotations

importar json
import mimetypes
import os
import re
import sys
importar traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from alden.config import DIST_DIR, ensure_data_dir, get_host, get_port, get_public_status, load_env_file

# Cargar `.env` antes de importar `streams` para que tome STREAM_SIGN_KEY, TMDB_API_KEY, etc.
load_env_file()
ensure_data_dir()

from alden import library, tmdb, tv # noqa: E402
from streams import hls_local, playback_access, prefetch_stream, registry, resolve_stream, subtitles # noqa: E402

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def _parse_query(raw_query: str) -> Dict[str, str]:
    analizado = analizar_qs(consulta_sin_procesar, mantener_valores_en_blanco=Verdadero)
    devolver {k: v[0] para k, v en parsed.items() si v}


def _safe_int(val: Any, default: int = 1, lo: int = 0, hi: int = 9999) -> int:
    prueba:
        devolver max(lo, min(hi, int(val)))
    excepto (TypeError, ValueError):
        devolver valor predeterminado


def _extract_media_cookie(headers: Dict[str, str], ip: str, origin: str, secure: bool) -> Tuple[Dict[str, str], Optional[str]]:
    """Asegure que existe la cookie `alden_media` para emitir permisos de /api/hls."""
    normalizado: Dict[str, str] = {}
    para k, v en headers.items():
        si k.lower() == "cookie":
            normalizado["Cookie"] = f"{normalizado.get('Cookie', '')}; {v}".strip("; ")
        else:
            normalizado[k] = v
    navegador = playback_access.browser_id(normalizado, ip=ip)
    Si el navegador:
        Devuelve normalizado, Ninguno
    _, resp_headers = playback_access.bootstrap(normalized, ip=ip, secure=secure, origin=origin)
    set_cookie = (resp_headers o {}).get("Set-Cookie")
    if not set_cookie:
        Devuelve normalizado, Ninguno
    cookie_pair = set_cookie.split(";", 1)[0]
    existente = normalizado.get("Cookie") o ""
    normalizado["Cookie"] = f"{existiendo}; {par_de_cookies}".strip("; ")
    return normalized, set_cookie


class AldenHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Alden/1.0"

    # ── Utilidades requeridas por streams.hls_local / playback_access ──
    def _client_ip(self) -> str:
        reenviado = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        trust_proxy = (os.environ.get("ALDEN_TRUST_PROXY") or "0").strip().lower() in ("1", "true", "yes", "on")
        si se reenvía y (self._direct_local() o trust_proxy):
            reenviado
        return (self.client_address[0] if self.client_address else "127.0.0.1")

    def _direct_local(self) -> bool:
        ip = self.client_address[0] if self.client_address else ""
        devolver ip en ("127.0.0.1", "::1", "")

    def _local_preview(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0].lower().strip("[]")
        devolver host en ("localhost", "127.0.0.1", "::1")

    def _media_origin(self, *, allow_native: bool = True) -> str:
        origen = playback_access.request_origin(self.headers.get("Origin") or "")
        if origin:
            regresar origen
        ref_origin = playback_access.request_origin(self.headers.get("Referer") or "", referer=True)
        if ref_origin:
            return ref_origin
        host = (self.headers.get("Host") or f"localhost:{get_port()}").strip()
        esquema = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip()
        Si el esquema no está en ("http", "https"):
            esquema = "http"
        return f"{scheme}://{host}"

    def _ip_ban_reject(self) -> bool:
        devolver Falso

    def send_rate_limited(self, retry: int = 2) -> None:
        self._send_json({"ok": False, "error": "rate_limited"}, status=429, extra_headers={"Retry-After": str(retry)})

    def log_message(self, fmt: str, *args: Any) -> None:
        ruta = getattr(self, "ruta", "")
        if path.startswith("/api/hls?"):
            return # Evitar inundar la consola con segmentos HLS.
        sys.stderr.write(f"[alden] {self.address_string()} - {fmt % args}\n")

    # ── Ayudantes de respuesta HTTP ──────────────────────────────────────
    def _send_json(
        self,
        carga útil: Cualquiera,
        estado: int = 200,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> Ninguno:
        cuerpo = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            para k, v en extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self, max_bytes: int = 65536) -> Dict[str, Any]:
        longitud = _safe_int(self.headers.get("Content-Length"), default=0, lo=0, hi=max_bytes)
        Si la longitud es menor o igual a 0:
            return {}
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        devolver datos si isinstance(data, dict) de lo contrario {}

    def _serve_static(self, req_path: str) -> None:
        Si no DIST_DIR.is_dir():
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
            regresar

        rel = unquote(req_path).lstrip("/")
        objetivo = (DIST_DIR / rel).resolver()
        prueba:
            target.relative_to(DIST_DIR.resolve())
        excepto ValueError:
            return self._send_json({"error": "forbidden"}, status=403)

        Si no es rel o no es target.is_file():
            destino = DIST_DIR / "index.html"

        datos = target.read_bytes()
        ctype, _ = mimetypes.guess_type(str(target))
        self.send_response(200)
        self.send_header("Content-Type", ctype o "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        Si "/assets/" está en target.as_posix():
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ──Enrutamiento ───────────────────────── ─────────────────────────
    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        analizado = urlparse(self.path)
        ruta = ruta analizada.rstrip("/") o "/"
        consulta = _parse_query(parsed.query)

        prueba:
            si path == "/api/hls":
                return hls_local.handle_hls(self, query)

            si path == "/api/health":
                return self._handle_health()

            si path == "/api/home":
                return self._send_json(tmdb.get_home())

            si path == "/api/new-popular":
                return self._send_json(
                    tmdb.get_new_popular(page=_safe_int(query.get("page"), 1, 1, 20))
                )

            si path == "/api/clips":
                return self._send_json(
                    tmdb.get_clips(
                        página=_safe_int(query.get("página"), 1, 1, 20),
                        media=query.get("media", ""),
                    )
                )

            si path == "/api/genres":
                return self._send_json({"genres": tmdb.get_genres(query.get("media", "movie"))})

            si path == "/api/discover":
                return self._send_json(
                    tmdb.discover(
                        media=query.get("media", "movie"),
                        género=query.get("género", ""),
                        año=query.get("año", ""),
                        sort=query.get("sort", "popularity.desc"),
                        página=_safe_int(query.get("página"), 1, 1, 500),
                        anime=query.get("anime", "0") in ("1", "true", "yes"),
                        original_language=query.get("original_language", "").strip(),
                        origin_country=query.get("origin_country", "").strip(),
                        without_genres=query.get("without_genres", "").strip(),
                    )
                )

            si path == "/api/search":
                return self._send_json(tmdb.search(query.get("q", ""), page=_safe_int(query.get("page"), 1, 1, 20)))

            m_title = re.fullmatch(r"/api/title/(movie|tv)/([0-9]+)", path)
            if m_title:
                medios, tid = m_title.groups()
                detalle = tmdb.get_title_details(media, tid)
                detalle["en_lista_de_seguimiento"] = biblioteca.está_en_lista_de_seguimiento(medio, tid)
                detalle["me gusta"] = biblioteca.is_liked(media, tid) si tieneattr(biblioteca, "is_liked") sino Falso
                detalle["progreso"] = biblioteca.obtener_progreso(medio, tid)
                return self._send_json(detail)

            m_season = re.fullmatch(r"/api/tv/([0-9]+)/season/([0-9]+)", path)
            if m_season:
                tid, sn = m_season.groups()
                return self._send_json(tmdb.get_season_episodes(tid, int(sn)))

            si path == "/api/languages":
                return self._send_json({"languages": list(registry.AUDIO_LANGS)})

            si path == "/api/providers":
                return self._handle_providers()

            si path == "/api/stream":
                return self._handle_stream(query)

            si path == "/api/subs":
                return self._handle_subs_search(query)

            si path == "/api/subs/download":
                return self._handle_subs_download(query)

            si path == "/api/tv/channels":
                actualizar = consulta.get("actualizar", "0") en ("1", "verdadero")
                return self._send_json(tv.list_channels(force_refresh=refresh))

            Si path == "/api/tv/resolve":
                return self._handle_tv_resolve(query)

            si path == "/api/library":
                return self._send_json(library.library_snapshot())

            si path == "/api/library/likes":
                likes = library.list_likes() if hasattr(library, "list_likes") else []
                return self._send_json({"likes": likes})

            if path.startswith("/api/"):
                return self._send_json({"ok": False, "error": "not_found"}, status=404)

            return self._serve_static(parsed.path)
        excepto RuntimeError como exc:
            if str(exc) == "missing_tmdb_api_key":
                return self._send_json(
                    {
                        "ok": Falso,
                        "tmdb_configured": Falso,
                        "error": "missing_tmdb_api_key",
                        "message": "Configura TMDB_API_KEY en tu archivo .env para consultar el catálogo.",
                    },
                    estado=503,
                )
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": Falso,
                    "error": "internal_error",
                    "mensaje": f"{type(exc).__name__}: {exc}",
                },
                estado=500,
            )
        excepto ValueError como exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=400)
        excepto Excepción como exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": Falso,
                    "error": "internal_error",
                    "mensaje": f"{type(exc).__name__}: {exc}",
                },
                estado=500,
            )

    def do_POST(self) -> None:
        analizado = urlparse(self.path)
        ruta = ruta analizada.rstrip("/") o "/"
        prueba:
            body = self._read_json()
            si path == "/api/stream/prefetch":
                media = str(body.get("media") or "movie")
                tid = str(body.get("tmdb_id") or body.get("id") or "")
                idioma = str(body.get("lang") or "es-MX")
                temporada = _safe_int(body.get("temporada"), 1, 1, 200)
                episodio = _safe_int(body.get("episodio"), 1, 1, 2000)
                if tid.isdigit():
                    prefetch_stream(media=media, tmdb_id=tid, lang=lang, season=season, episode=episode)
                return self._send_json({"ok": True})

            si path == "/api/library/watchlist":
                return self._send_json(library.toggle_watchlist(body))

            si path == "/api/library/likes":
                if hasattr(library, "toggle_like"):
                    return self._send_json(library.toggle_like(body))
                return self._send_json({"ok": False, "error": "likes_not_supported"}, status=501)

            si path == "/api/library/progress":
                return self._send_json(library.save_progress(body))

            return self._send_json({"ok": False, "error": "not_found"}, status=404)
        excepto ValueError como exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=400)
        excepto Excepción como exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": Falso,
                    "error": "internal_error",
                    "mensaje": f"{type(exc).__name__}: {exc}",
                },
                estado=500,
            )

    def do_DELETE(self) -> None:
        analizado = urlparse(self.path)
        ruta = ruta analizada.rstrip("/") o "/"
        consulta = _parse_query(parsed.query)
        prueba:
            si path == "/api/library/history":
                biblioteca.clear_history(query.get("media", ""), query.get("tmdb_id", ""))
                return self._send_json({"ok": True})
            return self._send_json({"ok": False, "error": "not_found"}, status=404)
        excepto Excepción como exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": Falso,
                    "error": "internal_error",
                    "mensaje": f"{type(exc).__name__}: {exc}",
                },
                estado=500,
            )

    # ── Manejadores especializados ───────────────────────────────────────
    def _handle_health(self) -> None:
        cadenas = {código: lista(registro.CHAINS.get(código) o []) para código en registro.CHAINS}
        todos_proveedores = ordenado({p para lst en cadenas.valores() para p en lst})
        estado = {
            "ok": Verdadero,
            **get_public_status(),
            "python": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
            "idiomas": lista(registro.AUDIO_LANGS),
            "provider_count": len(all_providers),
        }
        self._send_json(status)

    def _handle_providers(self) -> None:
        cadenas = {k: lista(v) para k, v en registry.CHAINS.items()}
        único = ordenado({p para lst en cadenas.valores() para p en lst})
        self._send_json(
            {
                "ok": Verdadero,
                "count": len(unique),
                "proveedores": único,
                "cadenas": cadenas,
                "idiomas": lista(registro.AUDIO_LANGS),
                "omitido": lista(getattr(registro, "OMITIDO", [])),
            }
        )

    def _handle_stream(self, query: Dict[str, str]) -> None:
        tid = (query.get("id") or query.get("tmdb_id") or "").strip()
        if not tid.isdigit():
            return self._send_json({"ok": False, "error": "invalid_tmdb_id"}, status=400)
        media = "tv" if (query.get("media") or "").lower() in ("tv", "serie", "series", "anime") else "movie"
        idioma = (consulta.get("lang") o "es-MX").strip()
        temporada = _safe_int(query.get("temporada"), 1, 1, 200)
        episodio = _safe_int(query.get("episodio"), 1, 1, 2000)
        imdb_id = (query.get("imdb_id") or "").strip() or None
        skip_cache = query.get("fresh", "0") in ("1", "true")
        excluir_raw = (query.get("exclude") or "").strip()
        excluir = [x.strip() para x en excluir_raw.split(",") si x.strip()] si excluir_raw sino Ninguno

        res = resolve_stream(
            media=media,
            tmdb_id=tid,
            lang=lang,
            temporada=temporada,
            episodio=episodio,
            imdb_id=imdb_id,
            skip_cache=skip_cache,
            excluir=excluir,
        )

        raw_streams: List[Dict[str, Any]] = res.get("streams") o []
        extra_headers: Dict[str, str] = {}
        fuentes_de_reproducción: Lista[Dict[str, Any]] = []

        if raw_streams:
            grant_sources = []
            para cada elemento en raw_streams:
                url = item.get("url") o ""
                ref = item.get("ref") o ""
                src_headers = item.get("headers")
                if src_headers:
                    grant_sources.append((url, ref, src_headers))
                else:
                    grant_sources.append((url, ref))

            origen = self._media_origin()
            ip = self._client_ip()
            seguro = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip() == "https"
            req_headers, set_cookie = _extract_media_cookie(dict(self.headers.items()), ip, origin, secure)
            if set_cookie:
                extra_headers["Set-Cookie"] = set_cookie

            concesión = playback_access.issue(req_headers, "vod", ip=ip, origin=origin, sources=grant_sources)
            para idx, item en enumerate(raw_streams):
                proxied = playback_access.root_url(grant, idx) if grant else (item.get("proxy_url") or "")
                playback_sources.append(
                    {
                        "etiqueta": f"Servidor {idx + 1}" + (f" · {item['audio']}" if item.get("audio") else ""),
                        "url": proxyed o item.get("url"),
                        "direct_url": item.get("url") if item.get("direct") else None,
                        "tipo": item.get("tipo") o "hls",
                        "directo": bool(item.get("directo")),
                        "audio": item.get("audio"),
                    }
                )

        respuesta = {
            "ok": bool(playback_sources),
            "proveedor": res.get("proveedor"),
            "lang": res.get("lang") o lang,
            "requested_lang": res.get("requested_lang") o lang,
            "stream_type": res.get("stream_type"),
            "sources": playback_sources,
            "embeds": res.get("embeds") o [],
            "lang_fallback": bool(res.get("lang_fallback")),
            "sibling_es": bool(res.get("sibling_es")),
            "tried": res.get("tried") o [],
            "cached": bool(res.get("cached")),
            "error": res.get("error"),
            "mensaje": res.get("mensaje"),
        }
        self._send_json(respuesta, extra_headers=extra_headers)

    def _handle_subs_search(self, query: Dict[str, str]) -> None:
        tid = (query.get("tmdb_id") o query.get("id") o "").strip() o None
        imdb_id = (query.get("imdb_id") or "").strip() or None
        media = query.get("media", "movie")
        temporada = _safe_int(query.get("temporada"), 0, 0, 200) o None
        episodio = _safe_int(query.get("episode"), 0, 0, 2000) o None
        idiomas = query.get("idiomas", "es,en")
        res = subtítulos.search_subs(
            tmdb_id=tid,
            imdb_id=imdb_id,
            media=media,
            temporada=temporada,
            episodio=episodio,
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
        vtt = (res.get("vtt") o "").encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/vtt; charset=utf-8")
        self.send_header("Content-Length", str(len(vtt)))
        self.end_headers()
        self.wfile.write(vtt)

    def _handle_tv_resolve(self, query: Dict[str, str]) -> None:
        fuente = consulta.get("fuente", "")
        cid = query.get("id", "")
        resuelto = tv.resolve_channel(source, cid)
        Si no se resuelve:
            return self._send_json({"ok": False, "error": "channel_unavailable"}, status=404)
        URL, referencia = resuelta
        origen = self._media_origin()
        ip = self._client_ip()
        seguro = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip() == "https"
        req_headers, set_cookie = _extract_media_cookie(dict(self.headers.items()), ip, origin, secure)
        extra_headers = {"Set-Cookie": set_cookie} if set_cookie else {}
        grant = playback_access.issue(req_headers, "live", ip=ip, origin=origin, sources=[(url, ref)])
        stream_url = playback_access.root_url(grant, 0) if grant else url
        self._send_json({"ok": True, "url": stream_url, "type": "hls"}, extra_headers=extra_headers)


def main() -> Ninguno:
    host = get_host()
    puerto = obtener_puerto()
    library.init_db()
    servidor = ThreadingHTTPServer((host, puerto), AldenHandler)
    print(f"Alden escuchando en http://{host}:{port}", flush=True)
    if not get_public_status()["tmdb_configured"]:
        print("[aviso] TMDB_API_KEY no configurado en .env (añádela para cargar el catálogo).", flush=True)
    prueba:
        server.serve_forever()
    excepto KeyboardInterrupt:
        print("\nDeteniendo Alden...", flush=True)
    finalmente:
        server.server_close()


if __name__ == "__main__":
    main()
