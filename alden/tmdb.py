"""Cliente ligero para la API de TMDB con caché en memoria."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
desde datetime importar fecha, datetime
import re
importar threading
importar tiempo
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

import requests

from alden.config import get_tmdb_key

_BASE = "https://api.themoviedb.org/3"
_IMG = "https://image.tmdb.org/t/p"
_CACHE: Dict[str, Tuple[float, Any]] = {}
_CACHE_LOCK = threading.Lock()
_MAX_CACHE = 600
_TTL_SHORT = 300
_TTL_LONG = 1800

_DEMO_NOTICE = (
    "Configura TMDB_API_KEY en tu archivo .env para cargar el catálogo completo"
    "de películas, series y anime desde The Movie Database".
)


def _norm_media(value: str, fallback: str = "movie") -> str:
    bajo = (valor o valor de reserva).strip().lower()
    si es bajo en ("tv", "serie", "series", "anime"):
        devolver "tv"
    si es bajo en ("movie", "pelicula", "peliculas", "film"):
        devolver "película"
    devolver alternativa


def _tmdb_get(path: str, params: Optional[Dict[str, Any]] = None, ttl: int = _TTL_SHORT) -> Dict[str, Any]:
    clave = obtener_clave_tmdb()
    Si no es clave:
        raise RuntimeError("missing_tmdb_api_key")

    consulta = {"idioma": "es-MX", **(parámetros o {})}
    cache_key = path + "?" + urllib.parse.urlencode(sorted((k, str(v)) for k, v in query.items()))
    ahora = time.monotonic()
    con _CACHE_LOCK:
        hit = _CACHE.get(cache_key)
        si hit y hit[0] > ahora:
            return hit[1]

    encabezados = {"Accept": "application/json", "User-Agent": "Alden/1.0"}
    if key.startswith("eyJ"):
        encabezados["Autorización"] = f"Portador {clave}"
    else:
        query["api_key"] = key

    resp = requests.get(f"{_BASE}{path}", headers=headers, params=query, timeout=12)
    resp.raise_for_status()
    datos = resp.json()

    con _CACHE_LOCK:
        Si len(_CACHE) >= _MAX_CACHE:
            más antiguo = ordenado(_CACHE.items(), clave=lambda kv: kv[1][0])[: max(1, _MAX_CACHE // 5)]
            para k, _ en el más antiguo:
                _CACHE.pop(k, None)
        _CACHE[cache_key] = (ahora + ttl, datos)
    devolver datos


def _safe_tmdb_get(path: str, params: Optional[Dict[str, Any]] = None, ttl: int = _TTL_SHORT) -> Dict[str, Any]:
    prueba:
        return _tmdb_get(path, params=params, ttl=ttl)
    excepto Excepción:
        return {}


def _compute_badge(date_str: str, allow_upcoming: bool = False) -> str:
    s = (fecha_cadena o "").strip()
    Si len(s) != 10:
        devolver ""
    prueba:
        rel = datetime.strptime(s, "%Y-%m-%d").date()
    excepto ValueError:
        devolver ""
    días = (fecha.hoy() - rel).días
    Si 0 <= días <= 75:
        return "Recién agregada"
    Si allow_upcoming y -90 <= días < 0:
        return "Próximamente"
    devolver ""


def _pick_youtube_video(videos: List[Dict[str, Any]], lang_fallback: str = "") -> Optional[Dict[str, str]]:
    candidatos: Lista[Tupla[Tupla[int, int, int], Diccionario[str, str]]] = []
    para vid en videos o []:
        if str(vid.get("site") or "").lower() != "youtube":
            continuar
        vtype = str(vid.get("type") or "")
        Si vtype no está en ("Trailer", "Teaser"):
            continuar
        clave = str(vid.get("clave") o "").strip()
        Si no es clave:
            continuar
        iso = str(vid.get("iso_639_1") or lang_fallback or "").lower()
        lang_order = 0 si iso == "es" más (1 si iso == "en" más 2)
        type_order = 0 si vtype == "Trailer" else 1
        official_order = 0 si vid.get("official") sino 1
        info = {
            "clave": clave,
            "nombre": str(vid.get("nombre") or ("Tráiler oficial" if vtype == "Trailer" else "Teaser")).strip(),
            "type_label": "Tráiler" if vtype == "Trailer" else "Teaser",
            "lang_label": "ES" if iso == "es" else ("EN" if iso == "en" else iso.upper()),
        }
        candidatos.append(((orden_idioma, orden_tipo, orden_oficial), información))
    Si no hay candidatos:
        Devolver Ninguno
    candidatos.sort(key=lambda x: x[0])
    devolver candidatos[0][1]


def _fetch_trailer_video(media: str, tid: str, skip_es: bool = False) -> Optional[Dict[str, str]]:
    Si no es tid o no es str(tid).isdigit():
        Devolver Ninguno
    m = _norm_media(media)
    if not skip_es:
        es_data = _safe_tmdb_get(f"/{m}/{tid}/videos", {"language": "es-MX"}, ttl=_TTL_LONG)
        picked = _pick_youtube_video(es_data.get("results") or [], lang_fallback="es")
        Si se selecciona:
            devolver seleccionado
    en_data = _safe_tmdb_get(f"/{m}/{tid}/videos", {"language": "en-US"}, ttl=_TTL_LONG)
    return _pick_youtube_video(en_data.get("results") or [], lang_fallback="en")


def _fetch_title_logo(media: str, tid: str) -> str:
    Si no es tid o no es str(tid).isdigit():
        devolver ""
    m = _norm_media(media)
    prueba:
        data = _tmdb_get(
            f"/{m}/{tid}/images",
            {"language": "null", "include_image_language": "es,en,null"},
            ttl=_TTL_LONG,
        )
    excepto Excepción:
        devolver ""

    logotipos = [x para x en (data.get("logos") o []) si str(x.get("file_path") o "").startswith("/")]
    Si no son logotipos:
        devolver ""

    def _rank(item: Dict[str, Any]) -> Tuple[int, float, int]:
        lang = item.get("iso_639_1")
        lang_order = 0 si lang == "es" más (1 si lang == "en" más 2)
        return (lang_order, -float(item.get("vote_average") or 0), -int(item.get("vote_count") or 0))

    mejor_ruta = str(min(logos, key=_rank).get("file_path") or "")
    if best_path.lower().endswith(".svg"):
        return f"{_IMG}/original{best_path}"
    return f"{_IMG}/w500{best_path}"


def _attach_spotlight_meta(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    prueba:
        géneros_de_películas = {int(g["id"]): g["name"] para g en obtener_géneros("película") si g.obtener("id") y g.obtener("name")}
    excepto Excepción:
        géneros_de_películas = {}
    prueba:
        tv_genres = {int(g["id"]): g["name"] for g in get_genres("tv") if g.get("id") and g.get("name")}
    excepto Excepción:
        tv_genres = {}

    enriquecido: Lista[Dict[str, Any]] = []
    para tarjeta en artículos:
        copy = dict(card)
        gmap = tv_genres si copy.get("media") == "tv" else movie_genres
        nombres = [
            gmap[int(gid)]
            para gid en (copy.get("genre_ids") o [])
            Si str(gid).isdigit() y int(gid) está en gmap
        ]
        copy["genres"] = names[:3]
        póster = str(copy.get("poster_path") or "")
        if poster.startswith(f"{_IMG}/w500/"):
            copy["hero_poster_path"] = poster.replace(f"{_IMG}/w500/", f"{_IMG}/w780/", 1)
        elif poster:
            copy["hero_poster_path"] = póster
        copy["logo_path"] = _fetch_title_logo(copy.get("media", "movie"), str(copy.get("id") or ""))
        enriched.append(copy)
    devolver enriquecido


def _extract_certification(data: Dict[str, Any], media: str) -> str:
    si media == "película":
        rel_groups = (data.get("release_dates") or {}).get("results") or []
        por_cc = {str(g.get("iso_3166_1") o "").upper(): g.get("release_dates") o [] para g en rel_groups}
        para cc en ("MX", "US", "ES", *by_cc.keys()):
            para cada entrada en by_cc.get(cc, []):
                cert = str(entry.get("certification") or "").strip()
                if cert:
                    certificado de retorno
        devolver ""

    rating_groups = (data.get("content_ratings") or {}).get("results") or []
    por_cc = {str(g.get("iso_3166_1") o "").upper(): str(g.get("rating") o "").strip() para g en rating_groups}
    para cc en ("MX", "US", "ES", *by_cc.keys()):
        certificado = by_cc.get(cc, "")
        if cert:
            certificado de retorno
    devolver ""


def _extract_director(data: Dict[str, Any], media: str) -> str:
    tripulación = (data.get("credits") or {}).get("crew") or []
    si media == "película":
        nombres = [str(p.get("nombre") o "").strip() para p en crew si p.get("trabajo") == "Director" y p.get("nombre")]
        return ", ".join(list(dict.fromkeys(names))[:2])

    creadores = [str(p.get("nombre") o "").strip() para p en (data.get("creado_por") o []) si p.get("nombre")]
    Si no son los creadores:
        creadores = [
            str(p.get("name") o "").strip()
            para p en la tripulación
            si p.get("job") está en ("Executive Producer", "Series Director") y p.get("name")
        ]
    return ", ".join(list(dict.fromkeys(creators))[:2])


def _shape_card(raw: Dict[str, Any], media_hint: str = "") -> Optional[Dict[str, Any]]:
    tid = raw.get("id")
    Si no es tid:
        Devolver Ninguno
    mtype = raw.get("media_type") o media_hint o ("tv" if raw.get("first_air_date") o raw.get("name") else "movie")
    Si mtype no está en ("película", "tv"):
        Devolver Ninguno
    título = raw.get("título") o raw.get("nombre") o raw.get("título_original") o raw.get("nombre_original") o "Sin título"
    date_str = raw.get("release_date") o raw.get("first_air_date") o ""
    póster = raw.get("poster_path") o ""
    fondo = raw.get("backdrop_path") o ""
    return {
        "id": str(tid),
        "tmdb_id": str(tid),
        "media": mtype,
        "título": título,
        "título_original": raw.get("título_original") o raw.get("nombre_original") o título,
        "descripción general": raw.get("descripción general") o "",
        "año": date_str[:4] if date_str else "",
        "release_date": date_str,
        "vote_average": round(float(raw.get("vote_average") or 0), 1),
        "popularidad": float(raw.get("popularidad") or 0),
        "genre_ids": raw.get("genre_ids") o [],
        "poster_path": f"{_IMG}/w500{poster}" if poster.startswith("/") else poster,
        "backdrop_path": f"{_IMG}/w1280{backdrop}" if backdrop.startswith("/") else backdrop,
        "original_language": raw.get("original_language") o "",
    }


def _shape_list(items: List[Dict[str, Any]], media_hint: str = "", limit: int = 20) -> List[Dict[str, Any]]:
    out = []
    visto = establecer()
    para raw en items o []:
        tarjeta = _shape_card(raw, media_hint=media_hint)
        Si no es una tarjeta:
            continuar
        clave = (tarjeta["media"], tarjeta["id"])
        si se ve la llave:
            continuar
        seen.add(key)
        out.append(card)
        Si len(out) >= límite:
            break
    regresar


def _priorizar_único(
    tarjetas: Lista[Diccionario[cadena, Cualquiera]],
    used_front: Set[Tuple[str, str]],
    top10_keys: Set[Tuple[str, str]],
    límite: int = 18,
    track_count: int = 5,
) -> Lista[Diccionario[str, Cualquiera]]:
    fresco: Lista[Dict[str, Any]] = []
    repetido: Lista[Diccionario[str, Cualquiera]] = []
    para tarjeta en tarjetas:
        item = dict(card)
        clave = (elemento["media"], elemento["id"])
        item["in_top10"] = clave en top10_keys
        item["badge"] = _compute_badge(item.get("release_date") or "")
        si la clave está en used_front:
            repeated.append(item)
        else:
            fresh.append(item)
    ordenado = (fresco + repetido)[:límite]
    para c en ordered[:track_count]:
        used_front.add((c["media"], c["id"]))
    devolver ordenado


_HOME_REGION_PRIMARY = "MX"
_HOME_REGION_FALLBACK = "US"

_PLATFORM_MATCHERS: Dict[str, Tuple[Tuple[str, ...], str]] = {
    "prime": (("amazon prime video", "prime video"), r"\b(?:amazon\s+)?prime\s+video\b"),
    "disney": (("disney plus", "disney+"), r"\bdisney(?:\+|\s+plus\b)"),
    "netflix": (("netflix",), r"\bnetflix\b"),
    "máx": (("máx", "hbo máx"), r"\bhbo\s+máx\b"),
    "apple_tv": (("apple tv+", "apple tv plus"), r"\bapple\s+tv(?:\+|\s+plus\b)"),
    "paramount": (("paramount+", "paramount plus"), r"\bparamount(?:\+|\s+plus\b)"),
    "crunchyroll": (("crunchyroll",), r"\bcrunchyroll\b"),
    "vix": (("vix",), r"\bvix\b"),
    "viki": (("rakuten viki", "viki"), r"\bviki\b"),
}

_EXCLUED_PROVIDER_TOKENS = ("channel", "canal", "store", "addon", "with ads")


def _merge_interleaved(lists: List[List[Dict[str, Any]]], limit: int = 20) -> List[Dict[str, Any]]:
    Salida: Lista[Dict[str, Any]] = []
    visto: Set[Tuple[str, str]] = set()
    max_len = max((len(lst) para lst en listas), default=0)
    para idx en range(max_len):
        para lst en listas:
            Si idx >= len(lst):
                continuar
            tarjeta = lst[idx]
            clave = (tarjeta["media"], tarjeta["id"])
            si se ve la llave:
                continuar
            seen.add(key)
            out.append(card)
            Si len(out) >= límite:
                regresar
    regresar


def _resolve_provider_ids(media: str, region: str, platform_key: str) -> str:
    matcher = _PLATFORM_MATCHERS.get(platform_key)
    Si no es un comparador:
        devolver ""
    nombres_exactos, patrón = coincidente
    m = _norm_media(media)
    datos = _safe_tmdb_get(f"/watch/providers/{m}", {"watch_region": region}, ttl=_TTL_LONG)
    encontrado: List[str] = []
    para entrada en data.get("resultados") o []:
        pid = entry.get("provider_id")
        if not pid:
            continuar
        raw_name = str(entry.get("provider_name") or "").strip().lower()
        if not raw_name:
            continuar
        si alguno(tok en raw_name para tok en _EXCLUDED_PROVIDER_TOKENS):
            continuar
        Si raw_name está en exact_names o re.search(pattern, raw_name):
            spid = str(pid)
            Si no se encuentra el spid:
                found.append(spid)
    return "|".join(found)


def _fetch_with_fallbacks(
    intentos: Lista[Tupla[str, Diccionario[str, Cualquiera], str]],
    *,
    platform_key: str = "",
    media_for_dynamic: str = "",
    monetización: str = "",
    regiones_dinámicas: Tupla[str, ...] = (_REGIÓN_INICIO_PRIMARIA, _REGIÓN_INICIO_RESERVA),
    min_items: int = 6,
    límite: int = 20,
) -> Lista[Diccionario[str, Cualquiera]]:
    mejor: Lista[Diccionario[str, Cualquiera]] = []
    tried_provider_queries: Set[Tuple[str, str]] = set()

    para ruta, parámetros, sugerencia en intentos:
        Si path.startswith("/discover/") y params.get("with_watch_providers") y params.get("watch_region"):
            tried_provider_queries.add((str(params["watch_region"]), str(params["with_watch_providers"])))
        payload = _safe_tmdb_get(path, params)
        tarjetas = _shape_list(payload.get("results") or [], media_hint=hint, limit=limit)
        Si len(cards) > len(best):
            mejor = tarjetas
        Si len(best) >= min_items:
            devolver mejor

    si platform_key y media_for_dynamic:
        m = _norm_media(media_for_dynamic)
        para cada región en regiones_dinámicas:
            resuelto = _resolver_proveedores_ids(m, región, clave_plataforma)
            si no se resuelve o (región, resuelto) en tried_provider_queries:
                continuar
            tried_provider_queries.add((region, resolved))
            dyn_params: Dict[str, Any] = {
                "with_watch_providers": resuelto,
                "watch_region": región,
                "sort_by": "popularity.desc",
                "página": 1,
            }
            Si se trata de monetización:
                dyn_params["with_watch_monetization_types"] = monetization
            payload = _safe_tmdb_get(f"/discover/{m}", dyn_params)
            tarjetas = _shape_list(payload.get("results") or [], media_hint=m, limit=limit)
            Si len(cards) > len(best):
                mejor = tarjetas
            Si len(best) >= min_items:
                devolver mejor

    devolver mejor


def _discover_provider(
    media: str,
    provider_ids: str,
    *,
    platform_key: str,
    monetización: str = "tarifa plana",
    network_ids: str = "",
    extra_params: Optional[Dict[str, Any]] = None,
    fallback_attempts: Optional[List[Tuple[str, Dict[str, Any], str]]] = None,
    min_items: int = 6,
) -> Lista[Diccionario[str, Cualquiera]]:
    m = _norm_media(media)
    base_extra = dict(extra_params o {})
    intentos: List[Tuple[str, Dict[str, Any], str]] = []

    para cada región en (_REGIÓN_ORIGEN_PRINCIPAL, _REGIÓN_ORIGEN_RESERVA):
        p: Dict[str, Any] = {
            "with_watch_providers": provider_ids,
            "watch_region": región,
            "sort_by": "popularity.desc",
            "página": 1,
            **base_extra,
        }
        Si se trata de monetización:
            p["with_watch_monetization_types"] = monetización
        attempts.append((f"/discover/{m}", p, m))

    # Respaldo dinámico por nombre de proveedor antes de pasar a red/temática
    tarjetas = _fetch_with_fallbacks(
        intentos,
        platform_key=platform_key,
        media_for_dynamic=m,
        monetización=monetización,
        min_items=min_items,
    )
    Si len(cards) >= min_items:
        Tarjetas de devolución

    extra_attempts: List[Tuple[str, Dict[str, Any], str]] = []
    Si se trata de monetización:
        extra_attempts.append(
            (
                f"/discover/{m}",
                {
                    "with_watch_providers": provider_ids,
                    "watch_region": _HOME_REGION_PRIMARY,
                    "sort_by": "popularity.desc",
                    "página": 1,
                    **base_extra,
                },
                m,
            )
        )
    si m == "tv" y network_ids:
        extra_attempts.append(
            (
                "/discover/tv",
                {
                    "with_networks": network_ids,
                    "sort_by": "popularity.desc",
                    "página": 1,
                    **base_extra,
                },
                "tv",
            )
        )
    if fallback_attempts:
        extra_attempts.extend(fallback_attempts)

    if not extra_attempts:
        Tarjetas de devolución

    alt = _fetch_with_fallbacks(extra_attempts, min_items=min_items)
    Devuelve alt si len(alt) > len(cards) de lo contrario cards


def get_home() -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": Falso,
            "aviso": _DEMO_NOTICE,
            "hero": Ninguno,
            "filas": [],
        }

    # Definición de consultas base en paralelo para un inicio rápido y variado
    especificaciones: Lista[Tupla[str, str, Diccionario[str, Cualquiera], str]] = [
        ("trending_day", "/trending/all/day", {}, ""),
        ("trending_week", "/trending/all/week", {}, ""),
        ("now_playing", "/movie/now_playing", {"page": 1, "region": "MX"}, "movie"),
        ("movies_pop", "/movie/popular", {"page": 1}, "movie"),
        ("tv_pop", "/tv/popular", {"page": 1}, "tv"),
        ("latam_tv", "/discover/tv", {"with_origin_country": "MX|CO|AR|CL|PE|VE", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("thriller", "/discover/movie", {"with_genres": "53", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("romcom", "/discover/movie", {"with_genres": "35,10749", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("acción", "/descubrir/película", {"con_géneros": "28", "ordenar_por": "popularidad.desc", "página": 1}, "película"),
        ("spanish_tv", "/discover/tv", {"with_origin_country": "ES", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("crime_tv", "/discover/tv", {"with_genres": "80", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("anime_tv", "/discover/tv", {"with_genres": "16", "with_original_language": "ja", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("drama_tv", "/discover/tv", {"with_genres": "18", "without_genres": "16", "with_original_language": "en|es", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("ciencia ficción", "/descubrir/película", {"con_géneros": "878", "ordenar_por": "popularidad.desc", "página": 1}, "película"),
        ("kdrama", "/discover/tv", {"with_original_language": "ko", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("cdrama", "/discover/tv", {"with_origin_country": "CN|TW|HK", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("jdrama", "/discover/tv", {"with_original_language": "ja", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("kmovies", "/discover/movie", {"with_original_language": "ko", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("asian_movies", "/discover/movie", {"with_origin_country": "JP|KR|CN|TW|HK|TH", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("movies_top", "/movie/top_rated", {"page": 1}, "movie"),
    ]

    # Consultas por plataforma con respaldo automático por región, proveedor y red
    platform_jobs = {
        "prime_movies": lambda: _discover_provider("movie", "119|9", platform_key="prime", monetization="flatrate"),
        "prime_tv": lambda: _discover_provider("tv", "119|9", platform_key="prime", monetization="flatrate", network_ids="1024"),
        "disney_movies": lambda: _discover_provider("movie", "337", platform_key="disney", monetization="flatrate"),
        "disney_tv": lambda: _discover_provider("tv", "337", platform_key="disney", monetization="flatrate", network_ids="2739"),
        "netflix_tv": lambda: _discover_provider("tv", "8", platform_key="netflix", monetization="flatrate", network_ids="213"),
        "netflix_movies": lambda: _discover_provider("movie", "8", platform_key="netflix", monetization="flatrate"),
        "max_tv": lambda: _discover_provider("tv", "1899|384", platform_key="max", monetization="flatrate"),
        "max_movies": lambda: _discover_provider("movie", "1899|384", platform_key="max", monetization="flatrate"),
        "apple_tv_shows": lambda: _discover_provider("tv", "350", platform_key="apple_tv", monetization="flatrate", network_ids="2552"),
        "apple_tv_movies": lambda: _discover_provider("movie", "350", platform_key="apple_tv", monetization="flatrate"),
        "paramount_tv": lambda: _discover_provider("tv", "531", platform_key="paramount", monetization="flatrate"),
        "paramount_movies": lambda: _discover_provider("movie", "531", platform_key="paramount", monetization="flatrate"),
        "crunchyroll_anime": lambda: _discover_provider(
            "tv",
            "283",
            platform_key="crunchyroll",
            monetización="tarifa plana|gratis|anuncios",
            extra_params={"with_genres": "16"},
            fallback_attempts=[
                ("/discover/tv", {"with_watch_providers": "283", "watch_region": _HOME_REGION_FALLBACK, "sort_by": "popularity.desc", "page": 1}, "tv"),
                ("/discover/tv", {"with_genres": "16", "with_original_language": "ja", "sort_by": "vote_average.desc", "vote_count.gte": 120, "page": 1}, "tv"),
            ],
        ),
        "vix_tv": lambda: _discover_provider(
            "tv",
            "457",
            platform_key="vix",
            monetización="tarifa plana|gratis|anuncios",
            fallback_attempts=[
                ("/discover/tv", {"with_original_language": "es", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
            ],
        ),
        "vix_movies": lambda: _discover_provider(
            "película",
            "457",
            platform_key="vix",
            monetización="tarifa plana|gratis|anuncios",
            fallback_attempts=[
                ("/discover/movie", {"with_original_language": "es", "sort_by": "popularity.desc", "page": 1}, "movie"),
            ],
        ),
        "thaidrama": lambda: _fetch_with_fallbacks(
            [
                ("/discover/tv", {"with_origin_country": "TH", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
                ("/discover/tv", {"with_original_language": "th", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
            ],
            min_items=6,
        ),
        "viki_asia": lambda: _discover_provider(
            "tv",
            "344",
            platform_key="viki",
            monetización="tarifa plana|gratis|anuncios",
            fallback_attempts=[
                ("/discover/tv", {"with_original_language": "ko|ja|zh|th", "without_genres": "16", "sort_by": "vote_average.desc", "vote_count.gte": 50, "page": 1}, "tv"),
            ],
        ),
    }

    results_map: Dict[str, List[Dict[str, Any]]] = {}
    con ThreadPoolExecutor(max_workers=8) como pool:
        future_map = {
            pool.submit(_safe_tmdb_get, path, params): (clave, sugerencia)
            para clave, ruta, parámetros, sugerencia en las especificaciones
        }
        platform_futures = {
            pool.submit(fn): clave
            para clave, fn en platform_jobs.items()
        }
        para futuro, (clave, pista) en future_map.items():
            payload = future.result() o {}
            results_map[key] = _shape_list(payload.get("results") or [], media_hint=hint, limit=20)
        Para el futuro, clave en platform_futures.items():
            prueba:
                results_map[clave] = futuro.resultado() o []
            excepto Excepción:
                results_map[key] = []

    día_tendencia = mapa_resultados.get("día_tendencia") o []
    semana_tendencia = mapa_resultados.get("semana_tendencia") o []

    apple_tv_items = _merge_interleaved([results_map.get("apple_tv_shows") or [], results_map.get("apple_tv_movies") or []], limit=20)
    paramount_items = _merge_interleaved([results_map.get("paramount_tv") or [], results_map.get("paramount_movies") or []], limit=20)
    vix_items = _merge_interleaved([results_map.get("vix_tv") or [], results_map.get("vix_movies") or []], limit=20)

    # Top 10 hoy (números grandes 1..10)
    top10_source = trending_day si len(trending_day) >= 6 sino trending_week
    top10_cards: List[Dict[str, Any]] = []
    top10_keys: Set[Tuple[str, str]] = set()
    para tarjeta en top10_source[:10]:
        copy = dict(card)
        copy["in_top10"] = True
        copy["badge"] = _compute_badge(copy.get("release_date") or "")
        top10_cards.append(copy)
        top10_keys.add((copy["media"], copy["id"]))

    hero_source = trending_week o trending_day
    candidatos_héroe = [c para c en fuente_héroe si c.get("backdrop_path") y c.get("overview")]
    foco de atención = _adjuntar_meta_foco_atención(héroes_candidatos[:5]) si héroe_candidatos sino _adjuntar_meta_foco_atención(fuente_héroe[:1])
    héroe = foco[0] si foco sino Ninguno

    # Evitar que los mismos títulos salgan primero en cada fila consecutiva
    used_front: Set[Tuple[str, str]] = {(c["media"], c["id"]) for c in top10_cards[:6]}

    row_defs: List[Tuple[str, str, str, Optional[Dict[str, str]], List[Dict[str, Any]], int]] = [
        ("new_popular", "Nuevo y popular", "standard", {"tab": "new_popular"}, results_map.get("now_playing") or trending_week, 18),
        ("prime_movies", "Prime Video · Películas", "standard", None, results_map.get("prime_movies") o [], 18),
        ("prime_tv", "Prime Video · Series", "standard", None, results_map.get("prime_tv") o [], 18),
        ("disney_movies", "Disney+ · Películas", "standard", None, results_map.get("disney_movies") o [], 18),
        ("disney_tv", "Disney+ · Series", "standard", None, results_map.get("disney_tv") o [], 18),
        ("netflix_tv", "Netflix · Series", "standard", None, results_map.get("netflix_tv") o [], 18),
        ("netflix_movies", "Netflix · Películas", "standard", None, results_map.get("netflix_movies") o [], 18),
        ("max_tv", "Max · Series", "standard", None, results_map.get("max_tv") o [], 18),
        ("max_movies", "Max · Películas", "standard", None, results_map.get("max_movies") o [], 18),
        ("apple_tv", "Apple TV+", "estándar", Ninguno, apple_tv_items, 18),
        ("paramount_plus", "Paramount+", "standard", Ninguno, paramount_items, 18),
        ("crunchyroll_anime", "Crunchyroll · Anime", "standard", {"tab": "anime"}, results_map.get("crunchyroll_anime") o [], 18),
        ("vix_es", "ViX · En español", "standard", Ninguno, vix_items, 18),
        ("movies", "Películas populares", "standard", {"tab": "movie"}, results_map.get("movies_pop") o [], 18),
        ("latam_tv", "Series latinoamericanas", "standard", None, results_map.get("latam_tv") o [], 18),
        ("thriller", "Películas de suspense", "standard", {"tab": "movie", "genre": "53"}, results_map.get("thriller") or [], 18),
        ("romcom", "Comedia romántica", "standard", {"tab": "movie", "genre": "10749"}, results_map.get("romcom") o [], 18),
        ("action", "Películas de acción", "standard", {"tab": "movie", "genre": "28"}, results_map.get("action") o [], 18),
        ("spanish_tv", "Series españolas", "standard", None, results_map.get("spanish_tv") o [], 18),
        ("anime", "Anime", "standard", {"tab": "anime"}, results_map.get("anime_tv") o [], 18),
        ("crime_tv", "Crímenes y misterio", "standard", {"tab": "tv", "genre": "80"}, results_map.get("crime_tv") or [], 18),
        ("drama_tv", "Series dramáticas", "standard", {"tab": "tv", "genre": "18"}, results_map.get("drama_tv") or [], 18),
        ("scifi", "Ciencia ficción", "standard", {"tab": "movie", "genre": "878"}, results_map.get("scifi") or [], 18),
        ("kdrama", "K-Dramas", "estándar", {"tab": "asia", "asiaTab": "kdrama"}, results_map.get("kdrama") o [], 18),
        ("cdrama", "C-Dramas", "standard", {"tab": "asia", "asiaTab": "cdrama"}, results_map.get("cdrama") o [], 18),
        ("jdrama", "J-Dramas", "standard", None, results_map.get("jdrama") o [], 18),
        ("thaidrama", "Dramas tailandeses", "standard", None, results_map.get("thaidrama") o [], 18),
        ("viki_asia", "Rakuten Viki · Dramas asiáticos", "standard", None, results_map.get("viki_asia") o [], 18),
        ("kmovies", "Películas coreanas", "standard", None, results_map.get("kmovies") o [], 18),
        ("asian_movies", "Cine asiático", "standard", None, results_map.get("asian_movies") o [], 18),
        ("series", "Series destacadas", "standard", {"tab": "tv"}, results_map.get("tv_pop") or [], 18),
        ("top", "Aclamadas por la crítica", "standard", {"tab": "movie", "sort": "vote_average.desc"}, results_map.get("movies_top") o [], 18),
    ]

    filas: Lista[Dicto[str, Cualquiera]] = []
    if top10_cards:
        filas.añadir(
            {
                "id": "top10",
                "título": "Top 10 hoy",
                "style": "top10",
                "show_titles": Falso,
                "link": Ninguno,
                "items": top10_cards,
            }
        )

    para row_id, title, style, link, raw_cards, limit en row_defs:
        if not raw_cards:
            continuar
        ordenado = _priorizar_único(tarjetas_sin_certificar, frente_usado, 10_claves_principales, límite=límite, contador_de_pistas=5)
        Si no se ordena:
            continuar
        filas.añadir(
            {
                "id": row_id,
                "título": título,
                "estilo": estilo,
                "show_titles": Verdadero,
                "link": link,
                "elementos": ordenados,
            }
        )

    return {
        "tmdb_configured": Verdadero,
        "hero": héroe,
        "spotlight": foco,
        "filas": filas,
    }


def get_new_popular(page: int = 1) -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": Falso,
            "aviso": _DEMO_NOTICE,
            "página": 1,
            "total_pages": 1,
            "resultados": [],
            "filas": [],
        }

    prueba:
        p = max(1, min(20, int(página o 1)))
    excepto (TypeError, ValueError):
        p = 1

    especificaciones: Lista[Tupla[str, str, Diccionario[str, Cualquiera], str]] = [
        ("tendencia", "/tendencia/toda/semana", {"página": p}, ""),
        ("now_playing", "/movie/now_playing", {"page": p, "region": "MX"}, "movie"),
        ("en_el_aire", "/tv/en_el_aire", {"página": p}, "tv"),
        ("próximamente", "/película/próximamente", {"página": p, "región": "MX"}, "película"),
    ]

    results_map: Dict[str, List[Dict[str, Any]]] = {}
    max_pages = 1
    con ThreadPoolExecutor(max_workers=4) como pool:
        future_map = {
            pool.submit(_safe_tmdb_get, path, params): (clave, sugerencia)
            para clave, ruta, parámetros, sugerencia en las especificaciones
        }
        para futuro, (clave, pista) en future_map.items():
            payload = future.result() o {}
            max_pages = max(max_pages, int(payload.get("total_pages") or 1))
            results_map[key] = _shape_list(payload.get("results") or [], media_hint=hint, limit=20)

    tendencia = results_map.get("trending") o []
    ahora_reproduciendo = mapa_resultados.get("ahora_reproduciendo") o []
    en_el_aire = results_map.get("en_el_aire") o []
    próximos = results_map.get("próximos") o []

    top10_keys: Set[Tuple[str, str]] = {(c["media"], c["id"]) for c in trending[:10]} if p == 1 else set()

    def _decorate(cards: List[Dict[str, Any]], allow_upcoming: bool = False) -> List[Dict[str, Any]]:
        Salida: Lista[Dict[str, Any]] = []
        para c en tarjetas:
            copy = dict(c)
            copy["in_top10"] = (copy["media"], copy["id"]) en top10_keys
            copy["badge"] = _compute_badge(copy.get("release_date") or "", allow_upcoming=allow_upcoming)
            out.append(copy)
        regresar

    combinado: List[Dict[str, Any]] = []
    visto: Set[Tuple[str, str]] = set()
    para tarjeta en (
        _decorate(trending)
        + _decorate(now_playing)
        + _decorate(on_the_air)
        + _decorate(upcoming, allow_upcoming=True)
    ):
        clave = (tarjeta["media"], tarjeta["id"])
        si se ve la llave:
            continuar
        seen.add(key)
        combined.append(card)

    filas: Lista[Dicto[str, Cualquiera]] = []
    si p == 1:
        usado_frente: Set[Tuple[str, str]] = set()
        row_defs: List[Tuple[str, str, str, List[Dict[str, Any]], bool]] = [
            ("np_top10", "Top 10 esta semana", "top10", tendencia[:10], False),
            ("np_now", "En cines y recién estrenadas", "standard", now_playing, False),
            ("np_air", "Series en emisión", "standard", on_the_air, False),
            ("np_upcoming", "Próximamente", "estándar", próximo, Verdadero),
        ]
        para row_id, title, style, raw_cards, allow_up en row_defs:
            if not raw_cards:
                continuar
            si style == "top10":
                items = _decorate(raw_cards[:10])
                para c en items[:6]:
                    used_front.add((c["media"], c["id"]))
                filas.añadir(
                    {
                        "id": row_id,
                        "título": título,
                        "style": "top10",
                        "show_titles": Falso,
                        "link": Ninguno,
                        "items": items,
                    }
                )
            else:
                ordenado = _priorizar_único(tarjetas_sin_certificar, frente_usado, 10_claves_principales, límite=18, recuento_de_pistas=5)
                if allow_up:
                    para el artículo en pedido:
                        item["badge"] = _compute_badge(item.get("release_date") or "", allow_upcoming=True)
                filas.añadir(
                    {
                        "id": row_id,
                        "título": título,
                        "estilo": "estándar",
                        "show_titles": Verdadero,
                        "link": Ninguno,
                        "elementos": ordenados,
                    }
                )

    return {
        "tmdb_configured": Verdadero,
        "página": p,
        "total_pages": min(20, max_pages),
        "resultados": combinados,
        "filas": filas,
    }


def get_clips(page: int = 1, media: str = "") -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": Falso,
            "aviso": _DEMO_NOTICE,
            "página": 1,
            "total_pages": 1,
            "media": "",
            "clips": [],
        }

    prueba:
        p = max(1, min(20, int(página o 1)))
    excepto (TypeError, ValueError):
        p = 1

    m_filter = (media o "").strip().lower()
    Si m_filter está en ("movie", "pelicula", "peliculas"):
        ruta, sugerencia = "/trending/movie/week", "película"
        m_filter = "película"
    elif m_filter in ("tv", "serie", "series"):
        ruta, sugerencia = "/trending/tv/week", "tv"
        m_filter = "tv"
    else:
        ruta, sugerencia = "/tendencia/todos/semana", ""
        m_filter = ""

    payload = _safe_tmdb_get(path, {"page": p}, ttl=_TTL_SHORT)
    total_páginas = min(20, max(1, int(payload.get("total_páginas") or 1)))
    candidatos = _shape_list(payload.get("resultados") or [], media_hint=hint, limit=18)

    Si no hay candidatos:
        return {
            "tmdb_configured": Verdadero,
            "página": p,
            "total_pages": total_pages,
            "media": m_filter,
            "clips": [],
        }

    con ThreadPoolExecutor(max_workers=6) como pool:
        future_map = {
            pool.submit(_fetch_trailer_video, c["media"], c["id"]): c
            para c en candidatos
        }
        trailers_by_key: Dict[Tuple[str, str], Optional[Dict[str, str]]] = {}
        para el futuro, tarjeta en future_map.items():
            prueba:
                trailers_by_key[(card["media"], card["id"])] = future.result()
            excepto Excepción:
                tráileres_por_clave[(tarjeta["media"], tarjeta["id"])] = Ninguno

    clips: List[Dict[str, Any]] = []
    para tarjeta en candidatos:
        tr = trailers_by_key.get((card["media"], card["id"]))
        if not tr:
            continuar
        clips.append(
            {
                **tarjeta,
                "trailer_key": tr["key"],
                "trailer_name": tr["name"],
                "trailer_type": tr["type_label"],
                "trailer_lang": tr["lang_label"],
                "miniatura": f"https://img.youtube.com/vi/{tr['key']}/hqdefault.jpg",
                "insignia": _compute_badge(card.get("release_date") or "", allow_upcoming=True),
            }
        )

    return {
        "tmdb_configured": Verdadero,
        "página": p,
        "total_pages": total_pages,
        "media": m_filter,
        "clips": clips,
    }


def get_genres(media: str = "movie") -> List[Dict[str, Any]]:
    if not get_tmdb_key():
        return []
    m = _norm_media(media)
    datos = _tmdb_get(f"/género/{m}/lista", ttl=_TTL_LONG)
    devolver data.get("genres") o []


def discover(
    *,
    media: str = "película",
    género: str = "",
    año: str = "",
    ordenar: str = "popularidad.desc",
    página: int = 1,
    anime: bool = False,
    idioma_original: str = "",
    país_origen: str = "",
    sin_géneros: str = "",
) -> Dict[str, Any]:
    if not get_tmdb_key():
        return {"tmdb_configured": False, "notice": _DEMO_NOTICE, "results": [], "page": 1, "total_pages": 1}

    m = "tv" si anime sino _norm_media(media)
    allowed_sorts = {"popularity.desc", "vote_average.desc", "primary_release_date.desc", "first_air_date.desc"}
    ordenar_por = ordenar si ordenar está en los tipos permitidos sino "popularidad.desc"
    si m == "tv" y sort_by == "primary_release_date.desc":
        sort_by = "first_air_date.desc"
    si m == "película" y sort_by == "first_air_date.desc":
        sort_by = "primary_release_date.desc"

    parámetros: Dict[str, Any] = {"sort_by": sort_by, "page": max(1, min(500, int(page or 1)))}
    si sort_by == "vote_average.desc":
        params["vote_count.gte"] = 150
    si anime:
        params["with_genres"] = "16"
        params["with_original_language"] = "ja"
    else:
        género_limpio = (género o "").strip()
        si genre_clean y re.fullmatch(r"\d+([|,]\d+)*", genre_clean):
            params["with_genres"] = genre_clean
        lang_clean = (idioma_original o "").strip().lower()
        si lang_clean y re.fullmatch(r"[az]{2}([|,][az]{2})*", lang_clean):
            params["with_original_language"] = lang_clean
        country_clean = (origin_country o "").strip().upper()
        si country_clean y re.fullmatch(r"[AZ]{2}([|,][AZ]{2})*", country_clean):
            params["with_origin_country"] = country_clean
        sin_limpieza = (sin_géneros o "").strip()
        si without_clean y re.fullmatch(r"\d+([|,]\d+)*", without_clean):
            params["without_genres"] = without_clean
    Si año y año.isdigit() y len(año) == 4:
        params["primary_release_year" if m == "movie" else "first_air_date_year"] = año

    datos = _tmdb_get(f"/discover/{m}", parámetros)
    return {
        "tmdb_configured": Verdadero,
        "media": m,
        "page": data.get("page", 1),
        "total_pages": min(500, int(data.get("total_pages") or 1)),
        "total_results": int(data.get("total_results") or 0),
        "resultados": _shape_list(data.get("resultados") or [], media_hint=m, limit=20),
    }


def búsqueda(consulta: str, página: int = 1) -> Diccionario[str, Any]:
    q = (consulta o "").strip()
    Si no es q:
        return {"tmdb_configured": bool(get_tmdb_key()), "query": "", "results": [], "page": 1, "total_pages": 1}
    if not get_tmdb_key():
        return {"tmdb_configured": False, "notice": _DEMO_NOTICE, "query": q, "results": [], "page": 1, "total_pages": 1}

    datos = _tmdb_get("/search/multi", {"query": q, "page": max(1, min(20, int(page or 1))), "include_adult": "false"})
    resultados = _shape_list(data.get("resultados") or [], limit=24)
    return {
        "tmdb_configured": Verdadero,
        "consulta": q,
        "page": data.get("page", 1),
        "total_pages": min(20, int(data.get("total_pages") or 1)),
        "total_results": int(data.get("total_results") or len(results)),
        "resultados": resultados,
    }


def get_title_details(media: str, tmdb_id: str) -> Dict[str, Any]:
    m = _norm_media(media)
    tid = str(tmdb_id o "").strip()
    if not tid.isdigit():
        raise ValueError("invalid_tmdb_id")
    if not get_tmdb_key():
        raise RuntimeError("missing_tmdb_api_key")

    append = "credits,videos,recommendations,external_ids"
    si m == "tv":
        append += ",content_ratings"
    else:
        append += ",release_dates"

    datos = _tmdb_get(f"/{m}/{tid}", {"append_to_response": append}, ttl=_TTL_LONG)
    base = _shape_card(data, media_hint=m) o {}

    cast = []
    para persona en ((data.get("credits") o {}).get("cast") o [])[:14]:
        perfil = persona.get("ruta_perfil") o ""
        cast.append(
            {
                "id": person.get("id"),
                "nombre": persona.get("nombre") o "",
                "personaje": persona.obtener("personaje") o "",
                "profile_path": f"{_IMG}/w185{profile}" if profile.startswith("/") else "",
            }
        )

    trailer_picked = _pick_youtube_video((data.get("videos") or {}).get("results") or [], lang_fallback="es")
    Si no se selecciona el tráiler:
        trailer_picked = _fetch_trailer_video(m, tid, skip_es=True)
    trailer_key = trailer_picked["key"] if trailer_picked else ""

    temporadas = []
    si m == "tv":
        para s en data.get("seasons") o []:
            sn = s.get("season_number")
            Si sn es None o sn < 1 o int(s.get("episode_count") o 0) <= 0:
                continuar
            sp = s.get("poster_path") o ""
            temporadas.añadir(
                {
                    "season_number": int(sn),
                    "nombre": s.get("nombre") o f"Temporada {sn}",
                    "episode_count": int(s.get("episode_count") or 0),
                    "air_date": s.get("air_date") o "",
                    "poster_path": f"{_IMG}/w342{sp}" if sp.startswith("/") else "",
                }
            )

    tiempo_de_ejecución = datos.obtener("tiempo_de_ejecución") o ((datos.obtener("tiempo_de_ejecución_episodio") o [0])[0] si m == "tv" sino 0) o 0
    recs = _shape_list(((data.get("recommendations") or {}).get("results") or []), media_hint=m, limit=14)
    imdb_id = data.get("imdb_id") o (data.get("external_ids") o {}).get("imdb_id") o ""
    géneros = [g.get("nombre") para g en (data.get("géneros") o []) si g.get("nombre")]
    is_anime = any(g.get("id") == 16 for g in (data.get("genres") or [])) and (data.get("original_language") == "ja")

    return {
        **base,
        "eslogan": data.get("eslogan") o "",
        "runtime": int(runtime),
        "certificación": _extract_certification(data, m),
        "director": _extract_director(data, m),
        "estado": data.get("estado") o "",
        "géneros": géneros,
        "is_anime": is_anime,
        "imdb_id": imdb_id,
        "trailer_key": trailer_key,
        "cast": cast,
        "estaciones": estaciones,
        "número_de_temporadas": int(data.get("número_de_temporadas") or len(seasons)),
        "número_de_episodios": int(data.get("número_de_episodios") or 0),
        "recomendaciones": recomendaciones,
    }


def get_season_episodes(tmdb_id: str, season: int) -> Dict[str, Any]:
    tid = str(tmdb_id o "").strip()
    if not tid.isdigit():
        raise ValueError("invalid_tmdb_id")
    sn = max(1, int(temporada o 1))
    datos = _tmdb_get(f"/tv/{tid}/season/{sn}", ttl=_TTL_LONG)
    episodios = []
    para ep en data.get("episodes") o []:
        aún = ep.get("still_path") o ""
        episodes.append(
            {
                "episode_number": int(ep.get("episode_number") or 0),
                "nombre": ep.get("nombre") o f"Episodio {ep.get('número_de_episodio')}",
                "descripción general": ep.get("descripción general") o "",
                "air_date": ep.get("air_date") o "",
                "runtime": int(ep.get("runtime") or 0),
                "vote_average": round(float(ep.get("vote_average") or 0), 1),
                "still_path": f"{_IMG}/w500{still}" if still.startswith("/") else "",
            }
        )
    return {
        "tmdb_id": tid,
        "season_number": sn,
        "nombre": data.get("nombre") o f"Temporada {sn}",
        "episodios": episodios,
    }
