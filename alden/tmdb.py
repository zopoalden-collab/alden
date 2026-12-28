"""Cliente ligero para la API de TMDB con caché en memoria."""
from __future__ import annotations

import re
import threading
import time
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

import requests

from alden.config import get_tmdb_key

_BASE = "https://api.themoviedb.org/3"
_IMG = "https://image.tmdb.org/t/p"
_CACHE: Dict[str, Tuple[float, Any]] = {}
_CACHE_LOCK = threading.Lock()
_MAX_CACHE = 400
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


def get_home() -> Dict[str, Any]:
    if not get_tmdb_key():
        return {
            "tmdb_configured": False,
            "notice": _DEMO_NOTICE,
            "hero": None,
            "rows": [],
        }

    trending_all = _tmdb_get("/trending/all/week")
    movies_pop = _tmdb_get("/movie/popular", {"page": 1})
    tv_pop = _tmdb_get("/tv/popular", {"page": 1})
    movies_top = _tmdb_get("/movie/top_rated", {"page": 1})
    anime_tv = _tmdb_get(
        "/discover/tv",
        {"with_genres": "16", "with_original_language": "ja", "sort_by": "popularity.desc", "page": 1},
    )
    action_movies = _tmdb_get(
        "/discover/movie",
        {"with_genres": "28", "sort_by": "popularity.desc", "page": 1},
    )
    scifi_movies = _tmdb_get(
        "/discover/movie",
        {"with_genres": "878", "sort_by": "popularity.desc", "page": 1},
    )

    trending_cards = _shape_list(trending_all.get("results") or [], limit=18)
    hero_candidates = [c for c in trending_cards if c.get("backdrop_path") and c.get("overview")]
    spotlight = _attach_spotlight_meta(hero_candidates[:5]) if hero_candidates else _attach_spotlight_meta(trending_cards[:1])
    hero = spotlight[0] if spotlight else None

    return {
        "tmdb_configured": True,
        "hero": hero,
        "spotlight": spotlight,
        "rows": [
            {"id": "trending", "title": "Tendencias de la semana", "items": trending_cards},
            {"id": "movies", "title": "Películas populares", "items": _shape_list(movies_pop.get("results") or [], "movie", 18)},
            {"id": "series", "title": "Series destacadas", "items": _shape_list(tv_pop.get("results") or [], "tv", 18)},
            {"id": "anime", "title": "Anime en tendencia", "items": _shape_list(anime_tv.get("results") or [], "tv", 18)},
            {"id": "action", "title": "Acción y adrenalina", "items": _shape_list(action_movies.get("results") or [], "movie", 18)},
            {"id": "scifi", "title": "Ciencia ficción", "items": _shape_list(scifi_movies.get("results") or [], "movie", 18)},
            {"id": "top", "title": "Aclamadas por la crítica", "items": _shape_list(movies_top.get("results") or [], "movie", 18)},
        ],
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

    trailer_key = ""
    for vid in ((data.get("videos") or {}).get("results") or []):
        if vid.get("site") == "YouTube" and vid.get("type") in ("Trailer", "Teaser"):
            trailer_key = str(vid.get("key") or "")
            if vid.get("type") == "Trailer":
                break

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
