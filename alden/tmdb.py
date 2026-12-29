"""Cliente ligero para la API de TMDB con caché en memoria."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
import re
import threading
import time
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
    "Configura TMDB_API_KEY en tu archivo .env para cargar el catálogo completo "
    "de películas, series y anime desde The Movie Database."
)


def _norm_media(value: str, fallback: str = "movie") -> str:
    low = (value or fallback).strip().lower()
    if low in ("tv", "serie", "series", "anime"):
        return "tv"
    if low in ("movie", "pelicula", "peliculas", "film"):
        return "movie"
    return fallback


def _tmdb_get(path: str, params: Optional[Dict[str, Any]] = None, ttl: int = _TTL_SHORT) -> Dict[str, Any]:
    key = get_tmdb_key()
    if not key:
        raise RuntimeError("missing_tmdb_api_key")

    query = {"language": "es-MX", **(params or {})}
    cache_key = path + "?" + urllib.parse.urlencode(sorted((k, str(v)) for k, v in query.items()))
    now = time.monotonic()
    with _CACHE_LOCK:
        hit = _CACHE.get(cache_key)
        if hit and hit[0] > now:
            return hit[1]

    headers = {"Accept": "application/json", "User-Agent": "Alden/1.0"}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    else:
        query["api_key"] = key

    resp = requests.get(f"{_BASE}{path}", headers=headers, params=query, timeout=12)
    resp.raise_for_status()
    data = resp.json()

    with _CACHE_LOCK:
        if len(_CACHE) >= _MAX_CACHE:
            oldest = sorted(_CACHE.items(), key=lambda kv: kv[1][0])[: max(1, _MAX_CACHE // 5)]
            for k, _ in oldest:
                _CACHE.pop(k, None)
        _CACHE[cache_key] = (now + ttl, data)
    return data


def _safe_tmdb_get(path: str, params: Optional[Dict[str, Any]] = None, ttl: int = _TTL_SHORT) -> Dict[str, Any]:
    try:
        return _tmdb_get(path, params=params, ttl=ttl)
    except Exception:
        return {}


def _compute_badge(date_str: str, allow_upcoming: bool = False) -> str:
    s = (date_str or "").strip()
    if len(s) != 10:
        return ""
    try:
        rel = datetime.strptime(s, "%Y-%m-%d").date()
    except ValueError:
        return ""
    days = (date.today() - rel).days
    if 0 <= days <= 75:
        return "Recién agregada"
    if allow_upcoming and -90 <= days < 0:
        return "Próximamente"
    return ""


def _pick_youtube_video(videos: List[Dict[str, Any]], lang_fallback: str = "") -> Optional[Dict[str, str]]:
    candidates: List[Tuple[Tuple[int, int, int], Dict[str, str]]] = []
    for vid in videos or []:
        if str(vid.get("site") or "").lower() != "youtube":
            continue
        vtype = str(vid.get("type") or "")
        if vtype not in ("Trailer", "Teaser"):
            continue
        key = str(vid.get("key") or "").strip()
        if not key:
            continue
        iso = str(vid.get("iso_639_1") or lang_fallback or "").lower()
        lang_order = 0 if iso == "es" else (1 if iso == "en" else 2)
        type_order = 0 if vtype == "Trailer" else 1
        official_order = 0 if vid.get("official") else 1
        info = {
            "key": key,
            "name": str(vid.get("name") or ("Tráiler oficial" if vtype == "Trailer" else "Teaser")).strip(),
            "type_label": "Tráiler" if vtype == "Trailer" else "Teaser",
            "lang_label": "ES" if iso == "es" else ("EN" if iso == "en" else iso.upper()),
        }
        candidates.append(((lang_order, type_order, official_order), info))
    if not candidates:
        return None
    candidates.sort(key=lambda x: x[0])
    return candidates[0][1]


def _fetch_trailer_video(media: str, tid: str, skip_es: bool = False) -> Optional[Dict[str, str]]:
    if not tid or not str(tid).isdigit():
        return None
    m = _norm_media(media)
    if not skip_es:
        es_data = _safe_tmdb_get(f"/{m}/{tid}/videos", {"language": "es-MX"}, ttl=_TTL_LONG)
        picked = _pick_youtube_video(es_data.get("results") or [], lang_fallback="es")
        if picked:
            return picked
    en_data = _safe_tmdb_get(f"/{m}/{tid}/videos", {"language": "en-US"}, ttl=_TTL_LONG)
    return _pick_youtube_video(en_data.get("results") or [], lang_fallback="en")


def _fetch_title_logo(media: str, tid: str) -> str:
    if not tid or not str(tid).isdigit():
        return ""
    m = _norm_media(media)
    try:
        data = _tmdb_get(
            f"/{m}/{tid}/images",
            {"language": "null", "include_image_language": "es,en,null"},
            ttl=_TTL_LONG,
        )
    except Exception:
        return ""

    logos = [x for x in (data.get("logos") or []) if str(x.get("file_path") or "").startswith("/")]
    if not logos:
        return ""

    def _rank(item: Dict[str, Any]) -> Tuple[int, float, int]:
        lang = item.get("iso_639_1")
        lang_order = 0 if lang == "es" else (1 if lang == "en" else 2)
        return (lang_order, -float(item.get("vote_average") or 0), -int(item.get("vote_count") or 0))

    best_path = str(min(logos, key=_rank).get("file_path") or "")
    if best_path.lower().endswith(".svg"):
        return f"{_IMG}/original{best_path}"
    return f"{_IMG}/w500{best_path}"


def _attach_spotlight_meta(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    try:
        movie_genres = {int(g["id"]): g["name"] for g in get_genres("movie") if g.get("id") and g.get("name")}
    except Exception:
        movie_genres = {}
    try:
        tv_genres = {int(g["id"]): g["name"] for g in get_genres("tv") if g.get("id") and g.get("name")}
    except Exception:
        tv_genres = {}

    enriched: List[Dict[str, Any]] = []
    for card in items:
        copy = dict(card)
        gmap = tv_genres if copy.get("media") == "tv" else movie_genres
        names = [
            gmap[int(gid)]
            for gid in (copy.get("genre_ids") or [])
            if str(gid).isdigit() and int(gid) in gmap
        ]
        copy["genres"] = names[:3]
        poster = str(copy.get("poster_path") or "")
        if poster.startswith(f"{_IMG}/w500/"):
            copy["hero_poster_path"] = poster.replace(f"{_IMG}/w500/", f"{_IMG}/w780/", 1)
        elif poster:
            copy["hero_poster_path"] = poster
        copy["logo_path"] = _fetch_title_logo(copy.get("media", "movie"), str(copy.get("id") or ""))
        enriched.append(copy)
    return enriched


def _extract_certification(data: Dict[str, Any], media: str) -> str:
    if media == "movie":
        rel_groups = (data.get("release_dates") or {}).get("results") or []
        by_cc = {str(g.get("iso_3166_1") or "").upper(): g.get("release_dates") or [] for g in rel_groups}
        for cc in ("MX", "US", "ES", *by_cc.keys()):
            for entry in by_cc.get(cc, []):
                cert = str(entry.get("certification") or "").strip()
                if cert:
                    return cert
        return ""

    rating_groups = (data.get("content_ratings") or {}).get("results") or []
    by_cc = {str(g.get("iso_3166_1") or "").upper(): str(g.get("rating") or "").strip() for g in rating_groups}
    for cc in ("MX", "US", "ES", *by_cc.keys()):
        cert = by_cc.get(cc, "")
        if cert:
            return cert
    return ""


def _extract_director(data: Dict[str, Any], media: str) -> str:
    crew = (data.get("credits") or {}).get("crew") or []
    if media == "movie":
        names = [str(p.get("name") or "").strip() for p in crew if p.get("job") == "Director" and p.get("name")]
        return ", ".join(list(dict.fromkeys(names))[:2])

    creators = [str(p.get("name") or "").strip() for p in (data.get("created_by") or []) if p.get("name")]
    if not creators:
        creators = [
            str(p.get("name") or "").strip()
            for p in crew
            if p.get("job") in ("Executive Producer", "Series Director") and p.get("name")
        ]
    return ", ".join(list(dict.fromkeys(creators))[:2])


def _shape_card(raw: Dict[str, Any], media_hint: str = "") -> Optional[Dict[str, Any]]:
    tid = raw.get("id")
    if not tid:
        return None
    mtype = raw.get("media_type") or media_hint or ("tv" if raw.get("first_air_date") or raw.get("name") else "movie")
    if mtype not in ("movie", "tv"):
        return None
    title = raw.get("title") or raw.get("name") or raw.get("original_title") or raw.get("original_name") or "Sin título"
    date_str = raw.get("release_date") or raw.get("first_air_date") or ""
    poster = raw.get("poster_path") or ""
    backdrop = raw.get("backdrop_path") or ""
    return {
        "id": str(tid),
        "tmdb_id": str(tid),
        "media": mtype,
        "title": title,
        "original_title": raw.get("original_title") or raw.get("original_name") or title,
        "overview": raw.get("overview") or "",
        "year": date_str[:4] if date_str else "",
        "release_date": date_str,
        "vote_average": round(float(raw.get("vote_average") or 0), 1),
        "popularity": float(raw.get("popularity") or 0),
        "genre_ids": raw.get("genre_ids") or [],
        "poster_path": f"{_IMG}/w500{poster}" if poster.startswith("/") else poster,
        "backdrop_path": f"{_IMG}/w1280{backdrop}" if backdrop.startswith("/") else backdrop,
        "original_language": raw.get("original_language") or "",
    }


def _shape_list(items: List[Dict[str, Any]], media_hint: str = "", limit: int = 20) -> List[Dict[str, Any]]:
    out = []
    seen = set()
    for raw in items or []:
        card = _shape_card(raw, media_hint=media_hint)
        if not card:
            continue
        key = (card["media"], card["id"])
        if key in seen:
            continue
        seen.add(key)
        out.append(card)
        if len(out) >= limit:
            break
    return out


def _prioritize_unique(
    cards: List[Dict[str, Any]],
    used_front: Set[Tuple[str, str]],
    top10_keys: Set[Tuple[str, str]],
    limit: int = 18,
    track_count: int = 5,
) -> List[Dict[str, Any]]:
    fresh: List[Dict[str, Any]] = []
    repeated: List[Dict[str, Any]] = []
    for card in cards:
        item = dict(card)
        key = (item["media"], item["id"])
        item["in_top10"] = key in top10_keys
        item["badge"] = _compute_badge(item.get("release_date") or "")
        if key in used_front:
            repeated.append(item)
        else:
            fresh.append(item)
    ordered = (fresh + repeated)[:limit]
    for c in ordered[:track_count]:
        used_front.add((c["media"], c["id"]))
    return ordered


def get_home() -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": False,
            "notice": _DEMO_NOTICE,
            "hero": None,
            "rows": [],
        }

    # Definición de consultas en paralelo para un inicio rápido y variado
    specs: List[Tuple[str, str, Dict[str, Any], str]] = [
        ("trending_day", "/trending/all/day", {}, ""),
        ("trending_week", "/trending/all/week", {}, ""),
        ("now_playing", "/movie/now_playing", {"page": 1, "region": "MX"}, "movie"),
        ("movies_pop", "/movie/popular", {"page": 1}, "movie"),
        ("tv_pop", "/tv/popular", {"page": 1}, "tv"),
        ("latam_tv", "/discover/tv", {"with_origin_country": "MX|CO|AR|CL|PE|VE", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("thriller", "/discover/movie", {"with_genres": "53", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("romcom", "/discover/movie", {"with_genres": "35,10749", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("action", "/discover/movie", {"with_genres": "28", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("spanish_tv", "/discover/tv", {"with_origin_country": "ES", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("crime_tv", "/discover/tv", {"with_genres": "80", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("anime_tv", "/discover/tv", {"with_genres": "16", "with_original_language": "ja", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("drama_tv", "/discover/tv", {"with_genres": "18", "without_genres": "16", "with_original_language": "en|es", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("scifi", "/discover/movie", {"with_genres": "878", "sort_by": "popularity.desc", "page": 1}, "movie"),
        ("kdrama", "/discover/tv", {"with_original_language": "ko", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("cdrama", "/discover/tv", {"with_origin_country": "CN|TW|HK", "without_genres": "16", "sort_by": "popularity.desc", "page": 1}, "tv"),
        ("movies_top", "/movie/top_rated", {"page": 1}, "movie"),
    ]

    results_map: Dict[str, List[Dict[str, Any]]] = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        future_map = {
            pool.submit(_safe_tmdb_get, path, params): (key, hint)
            for key, path, params, hint in specs
        }
        for future, (key, hint) in future_map.items():
            payload = future.result() or {}
            results_map[key] = _shape_list(payload.get("results") or [], media_hint=hint, limit=20)

    trending_day = results_map.get("trending_day") or []
    trending_week = results_map.get("trending_week") or []

    # Top 10 hoy (números grandes 1..10)
    top10_source = trending_day if len(trending_day) >= 6 else trending_week
    top10_cards: List[Dict[str, Any]] = []
    top10_keys: Set[Tuple[str, str]] = set()
    for card in top10_source[:10]:
        copy = dict(card)
        copy["in_top10"] = True
        copy["badge"] = _compute_badge(copy.get("release_date") or "")
        top10_cards.append(copy)
        top10_keys.add((copy["media"], copy["id"]))

    hero_source = trending_week or trending_day
    hero_candidates = [c for c in hero_source if c.get("backdrop_path") and c.get("overview")]
    spotlight = _attach_spotlight_meta(hero_candidates[:5]) if hero_candidates else _attach_spotlight_meta(hero_source[:1])
    hero = spotlight[0] if spotlight else None

    # Evitar que los mismos títulos salgan primero en cada fila consecutiva
    used_front: Set[Tuple[str, str]] = {(c["media"], c["id"]) for c in top10_cards[:6]}

    row_defs: List[Tuple[str, str, str, Optional[Dict[str, str]], List[Dict[str, Any]], int]] = [
        ("new_popular", "Nuevo y popular", "standard", {"tab": "new_popular"}, results_map.get("now_playing") or trending_week, 18),
        ("movies", "Películas populares", "standard", {"tab": "movie"}, results_map.get("movies_pop") or [], 18),
        ("latam_tv", "Series latinoamericanas", "standard", None, results_map.get("latam_tv") or [], 18),
        ("thriller", "Películas de suspense", "standard", {"tab": "movie", "genre": "53"}, results_map.get("thriller") or [], 18),
        ("romcom", "Comedia romántica", "standard", {"tab": "movie", "genre": "10749"}, results_map.get("romcom") or [], 18),
        ("action", "Películas de acción", "standard", {"tab": "movie", "genre": "28"}, results_map.get("action") or [], 18),
        ("spanish_tv", "Series españolas", "standard", None, results_map.get("spanish_tv") or [], 18),
        ("anime", "Anime", "standard", {"tab": "anime"}, results_map.get("anime_tv") or [], 18),
        ("crime_tv", "Crímenes y misterio", "standard", {"tab": "tv", "genre": "80"}, results_map.get("crime_tv") or [], 18),
        ("drama_tv", "Series dramáticas", "standard", {"tab": "tv", "genre": "18"}, results_map.get("drama_tv") or [], 18),
        ("scifi", "Ciencia ficción", "standard", {"tab": "movie", "genre": "878"}, results_map.get("scifi") or [], 18),
        ("kdrama", "K-Dramas", "standard", {"tab": "asia", "asiaTab": "kdrama"}, results_map.get("kdrama") or [], 18),
        ("cdrama", "C-Dramas", "standard", {"tab": "asia", "asiaTab": "cdrama"}, results_map.get("cdrama") or [], 18),
        ("series", "Series destacadas", "standard", {"tab": "tv"}, results_map.get("tv_pop") or [], 18),
        ("top", "Aclamadas por la crítica", "standard", {"tab": "movie", "sort": "vote_average.desc"}, results_map.get("movies_top") or [], 18),
    ]

    rows: List[Dict[str, Any]] = []
    if top10_cards:
        rows.append(
            {
                "id": "top10",
                "title": "Top 10 hoy",
                "style": "top10",
                "show_titles": False,
                "link": None,
                "items": top10_cards,
            }
        )

    for row_id, title, style, link, raw_cards, limit in row_defs:
        if not raw_cards:
            continue
        ordered = _prioritize_unique(raw_cards, used_front, top10_keys, limit=limit, track_count=5)
        if not ordered:
            continue
        rows.append(
            {
                "id": row_id,
                "title": title,
                "style": style,
                "show_titles": True,
                "link": link,
                "items": ordered,
            }
        )

    return {
        "tmdb_configured": True,
        "hero": hero,
        "spotlight": spotlight,
        "rows": rows,
    }


def get_new_popular(page: int = 1) -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": False,
            "notice": _DEMO_NOTICE,
            "page": 1,
            "total_pages": 1,
            "results": [],
            "rows": [],
        }

    try:
        p = max(1, min(20, int(page or 1)))
    except (TypeError, ValueError):
        p = 1

    specs: List[Tuple[str, str, Dict[str, Any], str]] = [
        ("trending", "/trending/all/week", {"page": p}, ""),
        ("now_playing", "/movie/now_playing", {"page": p, "region": "MX"}, "movie"),
        ("on_the_air", "/tv/on_the_air", {"page": p}, "tv"),
        ("upcoming", "/movie/upcoming", {"page": p, "region": "MX"}, "movie"),
    ]

    results_map: Dict[str, List[Dict[str, Any]]] = {}
    max_pages = 1
    with ThreadPoolExecutor(max_workers=4) as pool:
        future_map = {
            pool.submit(_safe_tmdb_get, path, params): (key, hint)
            for key, path, params, hint in specs
        }
        for future, (key, hint) in future_map.items():
            payload = future.result() or {}
            max_pages = max(max_pages, int(payload.get("total_pages") or 1))
            results_map[key] = _shape_list(payload.get("results") or [], media_hint=hint, limit=20)

    trending = results_map.get("trending") or []
    now_playing = results_map.get("now_playing") or []
    on_the_air = results_map.get("on_the_air") or []
    upcoming = results_map.get("upcoming") or []

    top10_keys: Set[Tuple[str, str]] = {(c["media"], c["id"]) for c in trending[:10]} if p == 1 else set()

    def _decorate(cards: List[Dict[str, Any]], allow_upcoming: bool = False) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for c in cards:
            copy = dict(c)
            copy["in_top10"] = (copy["media"], copy["id"]) in top10_keys
            copy["badge"] = _compute_badge(copy.get("release_date") or "", allow_upcoming=allow_upcoming)
            out.append(copy)
        return out

    combined: List[Dict[str, Any]] = []
    seen: Set[Tuple[str, str]] = set()
    for card in (
        _decorate(trending)
        + _decorate(now_playing)
        + _decorate(on_the_air)
        + _decorate(upcoming, allow_upcoming=True)
    ):
        key = (card["media"], card["id"])
        if key in seen:
            continue
        seen.add(key)
        combined.append(card)

    rows: List[Dict[str, Any]] = []
    if p == 1:
        used_front: Set[Tuple[str, str]] = set()
        row_defs: List[Tuple[str, str, str, List[Dict[str, Any]], bool]] = [
            ("np_top10", "Top 10 esta semana", "top10", trending[:10], False),
            ("np_now", "En cines y recién estrenadas", "standard", now_playing, False),
            ("np_air", "Series en emisión", "standard", on_the_air, False),
            ("np_upcoming", "Próximamente", "standard", upcoming, True),
        ]
        for row_id, title, style, raw_cards, allow_up in row_defs:
            if not raw_cards:
                continue
            if style == "top10":
                items = _decorate(raw_cards[:10])
                for c in items[:6]:
                    used_front.add((c["media"], c["id"]))
                rows.append(
                    {
                        "id": row_id,
                        "title": title,
                        "style": "top10",
                        "show_titles": False,
                        "link": None,
                        "items": items,
                    }
                )
            else:
                ordered = _prioritize_unique(raw_cards, used_front, top10_keys, limit=18, track_count=5)
                if allow_up:
                    for item in ordered:
                        item["badge"] = _compute_badge(item.get("release_date") or "", allow_upcoming=True)
                rows.append(
                    {
                        "id": row_id,
                        "title": title,
                        "style": "standard",
                        "show_titles": True,
                        "link": None,
                        "items": ordered,
                    }
                )

    return {
        "tmdb_configured": True,
        "page": p,
        "total_pages": min(20, max_pages),
        "results": combined,
        "rows": rows,
    }


def get_clips(page: int = 1, media: str = "") -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": False,
            "notice": _DEMO_NOTICE,
            "page": 1,
            "total_pages": 1,
            "media": "",
            "clips": [],
        }

    try:
        p = max(1, min(20, int(page or 1)))
    except (TypeError, ValueError):
        p = 1

    m_filter = (media or "").strip().lower()
    if m_filter in ("movie", "pelicula", "peliculas"):
        path, hint = "/trending/movie/week", "movie"
        m_filter = "movie"
    elif m_filter in ("tv", "serie", "series"):
        path, hint = "/trending/tv/week", "tv"
        m_filter = "tv"
    else:
        path, hint = "/trending/all/week", ""
        m_filter = ""

    payload = _safe_tmdb_get(path, {"page": p}, ttl=_TTL_SHORT)
    total_pages = min(20, max(1, int(payload.get("total_pages") or 1)))
    candidates = _shape_list(payload.get("results") or [], media_hint=hint, limit=18)

    if not candidates:
        return {
            "tmdb_configured": True,
            "page": p,
            "total_pages": total_pages,
            "media": m_filter,
            "clips": [],
        }

    with ThreadPoolExecutor(max_workers=6) as pool:
        future_map = {
            pool.submit(_fetch_trailer_video, c["media"], c["id"]): c
            for c in candidates
        }
        trailers_by_key: Dict[Tuple[str, str], Optional[Dict[str, str]]] = {}
        for future, card in future_map.items():
            try:
                trailers_by_key[(card["media"], card["id"])] = future.result()
            except Exception:
                trailers_by_key[(card["media"], card["id"])] = None

    clips: List[Dict[str, Any]] = []
    for card in candidates:
        tr = trailers_by_key.get((card["media"], card["id"]))
        if not tr:
            continue
        clips.append(
            {
                **card,
                "trailer_key": tr["key"],
                "trailer_name": tr["name"],
                "trailer_type": tr["type_label"],
                "trailer_lang": tr["lang_label"],
                "thumbnail": f"https://img.youtube.com/vi/{tr['key']}/hqdefault.jpg",
                "badge": _compute_badge(card.get("release_date") or "", allow_upcoming=True),
            }
        )

    return {
        "tmdb_configured": True,
        "page": p,
        "total_pages": total_pages,
        "media": m_filter,
        "clips": clips,
    }


def get_genres(media: str = "movie") -> List[Dict[str, Any]]:
    if not get_tmdb_key():
        return []
    m = _norm_media(media)
    data = _tmdb_get(f"/genre/{m}/list", ttl=_TTL_LONG)
    return data.get("genres") or []


def discover(
    *,
    media: str = "movie",
    genre: str = "",
    year: str = "",
    sort: str = "popularity.desc",
    page: int = 1,
    anime: bool = False,
    original_language: str = "",
    origin_country: str = "",
    without_genres: str = "",
) -> Dict[str, Any]:
    if not get_tmdb_key():
        return {"tmdb_configured": False, "notice": _DEMO_NOTICE, "results": [], "page": 1, "total_pages": 1}

    m = "tv" if anime else _norm_media(media)
    allowed_sorts = {"popularity.desc", "vote_average.desc", "primary_release_date.desc", "first_air_date.desc"}
    sort_by = sort if sort in allowed_sorts else "popularity.desc"
    if m == "tv" and sort_by == "primary_release_date.desc":
        sort_by = "first_air_date.desc"
    if m == "movie" and sort_by == "first_air_date.desc":
        sort_by = "primary_release_date.desc"

    params: Dict[str, Any] = {"sort_by": sort_by, "page": max(1, min(500, int(page or 1)))}
    if sort_by == "vote_average.desc":
        params["vote_count.gte"] = 150
    if anime:
        params["with_genres"] = "16"
        params["with_original_language"] = "ja"
    else:
        genre_clean = (genre or "").strip()
        if genre_clean and re.fullmatch(r"\d+([|,]\d+)*", genre_clean):
            params["with_genres"] = genre_clean
        lang_clean = (original_language or "").strip().lower()
        if lang_clean and re.fullmatch(r"[a-z]{2}([|,][a-z]{2})*", lang_clean):
            params["with_original_language"] = lang_clean
        country_clean = (origin_country or "").strip().upper()
        if country_clean and re.fullmatch(r"[A-Z]{2}([|,][A-Z]{2})*", country_clean):
            params["with_origin_country"] = country_clean
        without_clean = (without_genres or "").strip()
        if without_clean and re.fullmatch(r"\d+([|,]\d+)*", without_clean):
            params["without_genres"] = without_clean
    if year and year.isdigit() and len(year) == 4:
        params["primary_release_year" if m == "movie" else "first_air_date_year"] = year

    data = _tmdb_get(f"/discover/{m}", params)
    return {
        "tmdb_configured": True,
        "media": m,
        "page": data.get("page", 1),
        "total_pages": min(500, int(data.get("total_pages") or 1)),
        "total_results": int(data.get("total_results") or 0),
        "results": _shape_list(data.get("results") or [], media_hint=m, limit=20),
    }


def search(query: str, page: int = 1) -> Dict[str, Any]:
    q = (query or "").strip()
    if not q:
        return {"tmdb_configured": bool(get_tmdb_key()), "query": "", "results": [], "page": 1, "total_pages": 1}
    if not get_tmdb_key():
        return {"tmdb_configured": False, "notice": _DEMO_NOTICE, "query": q, "results": [], "page": 1, "total_pages": 1}

    data = _tmdb_get("/search/multi", {"query": q, "page": max(1, min(20, int(page or 1))), "include_adult": "false"})
    results = _shape_list(data.get("results") or [], limit=24)
    return {
        "tmdb_configured": True,
        "query": q,
        "page": data.get("page", 1),
        "total_pages": min(20, int(data.get("total_pages") or 1)),
        "total_results": int(data.get("total_results") or len(results)),
        "results": results,
    }


def get_title_details(media: str, tmdb_id: str) -> Dict[str, Any]:
    m = _norm_media(media)
    tid = str(tmdb_id or "").strip()
    if not tid.isdigit():
        raise ValueError("invalid_tmdb_id")
    if not get_tmdb_key():
        raise RuntimeError("missing_tmdb_api_key")

    append = "credits,videos,recommendations,external_ids"
    if m == "tv":
        append += ",content_ratings"
    else:
        append += ",release_dates"

    data = _tmdb_get(f"/{m}/{tid}", {"append_to_response": append}, ttl=_TTL_LONG)
    base = _shape_card(data, media_hint=m) or {}

    cast = []
    for person in ((data.get("credits") or {}).get("cast") or [])[:14]:
        profile = person.get("profile_path") or ""
        cast.append(
            {
                "id": person.get("id"),
                "name": person.get("name") or "",
                "character": person.get("character") or "",
                "profile_path": f"{_IMG}/w185{profile}" if profile.startswith("/") else "",
            }
        )

    trailer_picked = _pick_youtube_video((data.get("videos") or {}).get("results") or [], lang_fallback="es")
    if not trailer_picked:
        trailer_picked = _fetch_trailer_video(m, tid, skip_es=True)
    trailer_key = trailer_picked["key"] if trailer_picked else ""

    seasons = []
    if m == "tv":
        for s in data.get("seasons") or []:
            sn = s.get("season_number")
            if sn is None or sn < 1 or int(s.get("episode_count") or 0) <= 0:
                continue
            sp = s.get("poster_path") or ""
            seasons.append(
                {
                    "season_number": int(sn),
                    "name": s.get("name") or f"Temporada {sn}",
                    "episode_count": int(s.get("episode_count") or 0),
                    "air_date": s.get("air_date") or "",
                    "poster_path": f"{_IMG}/w342{sp}" if sp.startswith("/") else "",
                }
            )

    runtime = data.get("runtime") or ((data.get("episode_run_time") or [0])[0] if m == "tv" else 0) or 0
    recs = _shape_list(((data.get("recommendations") or {}).get("results") or []), media_hint=m, limit=14)
    imdb_id = data.get("imdb_id") or (data.get("external_ids") or {}).get("imdb_id") or ""
    genres = [g.get("name") for g in (data.get("genres") or []) if g.get("name")]
    is_anime = any(g.get("id") == 16 for g in (data.get("genres") or [])) and (data.get("original_language") == "ja")

    return {
        **base,
        "tagline": data.get("tagline") or "",
        "runtime": int(runtime),
        "certification": _extract_certification(data, m),
        "director": _extract_director(data, m),
        "status": data.get("status") or "",
        "genres": genres,
        "is_anime": is_anime,
        "imdb_id": imdb_id,
        "trailer_key": trailer_key,
        "cast": cast,
        "seasons": seasons,
        "number_of_seasons": int(data.get("number_of_seasons") or len(seasons)),
        "number_of_episodes": int(data.get("number_of_episodes") or 0),
        "recommendations": recs,
    }


def get_season_episodes(tmdb_id: str, season: int) -> Dict[str, Any]:
    tid = str(tmdb_id or "").strip()
    if not tid.isdigit():
        raise ValueError("invalid_tmdb_id")
    sn = max(1, int(season or 1))
    data = _tmdb_get(f"/tv/{tid}/season/{sn}", ttl=_TTL_LONG)
    episodes = []
    for ep in data.get("episodes") or []:
        still = ep.get("still_path") or ""
        episodes.append(
            {
                "episode_number": int(ep.get("episode_number") or 0),
                "name": ep.get("name") or f"Episodio {ep.get('episode_number')}",
                "overview": ep.get("overview") or "",
                "air_date": ep.get("air_date") or "",
                "runtime": int(ep.get("runtime") or 0),
                "vote_average": round(float(ep.get("vote_average") or 0), 1),
                "still_path": f"{_IMG}/w500{still}" if still.startswith("/") else "",
            }
        )
    return {
        "tmdb_id": tid,
        "season_number": sn,
        "name": data.get("name") or f"Temporada {sn}",
        "episodes": episodes,
    }

