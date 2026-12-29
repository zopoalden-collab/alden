"""Integración de catálogos externos (Internet Archive, TVmaze, AniList, Kitsu y OMDb)."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import html
import re
import threading
import time
import unicodedata
import urllib.parse
from typing import Any, Dict, List, Optional, Set, Tuple

import requests

from alden.config import get_omdb_key

_UA = {"User-Agent": "Alden/1.0", "Accept": "application/json"}
_TIMEOUT = 7
_CACHE: Dict[str, Tuple[float, Any]] = {}
_CACHE_LOCK = threading.Lock()
_MAX_CACHE = 400
_TTL_SHORT = 900
_TTL_LONG = 3600

_EXT_ID_RE = re.compile(r"^(ia|tz|al|kt|om|omdb)_([A-Za-z0-9._-]+)$")
_IMDB_RE = re.compile(r"^tt\d{5,10}$", re.IGNORECASE)


# ── Helpers de texto, IDs y caché ─────────────────────────────────────
def _norm_title_only(value: str) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = text.encode("ascii", "ignore").decode("ascii").lower()
    text = re.sub(r"[^a-z0-9\s]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _clean_html(value: Any) -> str:
    if isinstance(value, list):
        value = " ".join(str(x) for x in value if x)
    text = html.unescape(str(value or ""))
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _first_str(value: Any) -> str:
    if isinstance(value, list):
        for item in value:
            s = str(item or "").strip()
            if s:
                return s
        return ""
    return str(value or "").strip()


def _safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _safe_int(value: Any, default: int = 0) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def _cache_get(key: str) -> Tuple[bool, Any]:
    now = time.monotonic()
    with _CACHE_LOCK:
        hit = _CACHE.get(key)
        if hit and hit[0] > now:
            return True, hit[1]
    return False, None


def _cache_set(key: str, value: Any, ttl: int = _TTL_SHORT) -> Any:
    now = time.monotonic()
    with _CACHE_LOCK:
        if len(_CACHE) >= _MAX_CACHE:
            oldest = sorted(_CACHE.items(), key=lambda kv: kv[1][0])[: max(1, _MAX_CACHE // 5)]
            for k, _ in oldest:
                _CACHE.pop(k, None)
        _CACHE[key] = (now + ttl, value)
    return value


def _http_get_json(url: str, params: Optional[Dict[str, Any]] = None, ttl: int = _TTL_SHORT) -> Any:
    cache_key = "GET:" + url + "?" + urllib.parse.urlencode(sorted((k, str(v)) for k, v in (params or {}).items()))
    hit, cached = _cache_get(cache_key)
    if hit:
        return cached
    resp = requests.get(url, params=params, headers=_UA, timeout=_TIMEOUT)
    resp.raise_for_status()
    data = resp.json()
    return _cache_set(cache_key, data, ttl=ttl)


def _http_post_json(url: str, payload: Dict[str, Any], ttl: int = _TTL_SHORT) -> Any:
    cache_key = "POST:" + url + ":" + repr(sorted(payload.items()))
    hit, cached = _cache_get(cache_key)
    if hit:
        return cached
    headers = {**_UA, "Content-Type": "application/json"}
    resp = requests.post(url, json=payload, headers=headers, timeout=_TIMEOUT)
    resp.raise_for_status()
    data = resp.json()
    return _cache_set(cache_key, data, ttl=ttl)


# ── Validación de IDs ─────────────────────────────────────────────────
def split_external_id(value: str) -> Tuple[str, str]:
    text = str(value or "").strip()
    m = _EXT_ID_RE.fullmatch(text)
    if not m:
        return "", text
    prefix, raw = m.groups()
    if prefix == "omdb":
        prefix = "om"
    if prefix == "ia" and (".." in raw or raw.startswith(".")):
        return "", text
    if prefix in ("tz", "al", "kt") and not raw.isdigit():
        return "", text
    if prefix == "om" and not _IMDB_RE.fullmatch(raw):
        return "", text
    return prefix, raw


def is_external_id(value: str) -> bool:
    prefix, raw = split_external_id(value)
    return bool(prefix and raw)


def is_valid_catalog_id(value: str) -> bool:
    tid = str(value or "").strip()
    if not tid:
        return False
    return tid.isdigit() or is_external_id(tid)


def dedupe_append(base: List[Dict[str, Any]], extras: List[Dict[str, Any]], limit: int = 40) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    seen_ids: Set[Tuple[str, str]] = set()
    seen_titles: Set[Tuple[str, str, str]] = set()

    for item in list(base or []) + list(extras or []):
        if not isinstance(item, dict):
            continue
        media = str(item.get("media") or "movie")
        tid = str(item.get("id") or "")
        if not tid:
            continue
        id_key = (media, tid)
        tn = _norm_title_only(str(item.get("title") or ""))
        yr = str(item.get("year") or "")[:4]
        title_key = (media, tn, yr) if (tn and yr) else ("", "", "")

        if id_key in seen_ids:
            continue
        if title_key[0] and title_key in seen_titles:
            continue
        seen_ids.add(id_key)
        if title_key[0]:
            seen_titles.add(title_key)
        out.append(item)
        if len(out) >= limit:
            break
    return out


def _base_detail(card: Dict[str, Any], **extra: Any) -> Dict[str, Any]:
    detail = {
        **card,
        "tagline": "",
        "runtime": 0,
        "certification": "",
        "director": "",
        "status": "",
        "genres": card.get("genres") or [],
        "is_anime": bool(card.get("is_anime")),
        "imdb_id": card.get("imdb_id") or "",
        "trailer_key": "",
        "cast": [],
        "seasons": [],
        "number_of_seasons": 0,
        "number_of_episodes": 0,
        "recommendations": [],
    }
    detail.update(extra)
    return detail


# ── Internet Archive (dominio público, MP4 directos) ──────────────────
def _ia_doc_to_card(doc: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    ident = str(doc.get("identifier") or "").strip()
    if not ident or ".." in ident or not re.fullmatch(r"[A-Za-z0-9._-]+", ident):
        return None
    title = _first_str(doc.get("title")) or ident
    year_raw = _first_str(doc.get("year")) or _first_str(doc.get("date"))
    year = year_raw[:4] if len(year_raw) >= 4 and year_raw[:4].isdigit() else ""
    thumb = f"https://archive.org/services/img/{urllib.parse.quote(ident, safe='')}"
    return {
        "id": f"ia_{ident}",
        "tmdb_id": f"ia_{ident}",
        "media": "movie",
        "title": title,
        "original_title": title,
        "overview": _clean_html(doc.get("description"))[:450],
        "year": year,
        "release_date": f"{year}-01-01" if year else "",
        "vote_average": 0.0,
        "popularity": float(_safe_int(doc.get("downloads"), 0)),
        "genre_ids": [],
        "poster_path": thumb,
        "backdrop_path": thumb,
        "original_language": "en",
        "source": "internet_archive",
    }


def _ia_search(query: str = "", rows: int = 16, page: int = 1) -> List[Dict[str, Any]]:
    try:
        base_q = 'collection:(feature_films) AND mediatype:(movies) AND format:("MPEG4" OR "h.264")'
        if query:
            safe_q = re.sub(r'["\\]', " ", query).strip()
            q = f'({base_q}) AND title:("{safe_q}" OR {safe_q})'
        else:
            q = base_q
        params = {
            "q": q,
            "fl[]": ["identifier", "title", "description", "year", "downloads"],
            "sort[]": ["downloads desc"],
            "rows": max(1, min(30, int(rows))),
            "page": max(1, int(page)),
            "output": "json",
        }
        data = _http_get_json("https://archive.org/advancedsearch.php", params=params, ttl=_TTL_SHORT)
        docs = ((data or {}).get("response") or {}).get("docs") or []
        return [c for c in (_ia_doc_to_card(d) for d in docs) if c]
    except Exception:
        return []


def ia_get_streams(identifier: str) -> List[Dict[str, Any]]:
    ident = str(identifier or "").strip()
    if not ident or ".." in ident or not re.fullmatch(r"[A-Za-z0-9._-]+", ident):
        return []
    try:
        data = _http_get_json(f"https://archive.org/metadata/{urllib.parse.quote(ident, safe='')}", ttl=_TTL_LONG)
    except Exception:
        return []
    files = (data or {}).get("files") or []
    candidates: List[Tuple[int, int, str, str]] = []
    for f in files:
        name = str(f.get("name") or "").strip()
        fmt = str(f.get("format") or "").lower()
        if not name or not (name.lower().endswith(".mp4") or "mpeg4" in fmt or "h.264" in fmt):
            continue
        if not name.lower().endswith(".mp4"):
            continue
        height = _safe_int(f.get("height"), 0)
        size = _safe_int(f.get("size"), 0)
        candidates.append((height, size, name, fmt))
    if not candidates:
        return []

    filtered = [c for c in candidates if "thumb" not in c[2].lower() and "sample" not in c[2].lower()]
    pool = filtered or candidates
    pool.sort(key=lambda x: (x[0], x[1]), reverse=True)

    sources: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()
    for height, _size, name, _fmt in pool[:5]:
        encoded_name = urllib.parse.quote(name, safe="/")
        url = f"https://archive.org/download/{urllib.parse.quote(ident, safe='')}/{encoded_name}"
        if url in seen_urls:
            continue
        seen_urls.add(url)
        label = f"Internet Archive · {height}p" if height > 0 else "Internet Archive · MP4"
        sources.append(
            {
                "label": label,
                "url": url,
                "direct_url": url,
                "type": "mp4",
                "direct": True,
                "audio": None,
            }
        )
    return sources


def _ia_get_detail(ident: str) -> Optional[Dict[str, Any]]:
    if not ident or ".." in ident or not re.fullmatch(r"[A-Za-z0-9._-]+", ident):
        return None
    try:
        data = _http_get_json(f"https://archive.org/metadata/{urllib.parse.quote(ident, safe='')}", ttl=_TTL_LONG)
    except Exception:
        return None
    meta = (data or {}).get("metadata") or {}
    if not meta:
        return None
    card = _ia_doc_to_card(
        {
            "identifier": ident,
            "title": meta.get("title"),
            "description": meta.get("description"),
            "year": meta.get("year") or meta.get("date"),
            "downloads": meta.get("downloads") or 0,
        }
    )
    if not card:
        return None
    subjects = meta.get("subject")
    if isinstance(subjects, list):
        genres = [str(s).strip() for s in subjects[:4] if str(s).strip()]
    elif isinstance(subjects, str):
        genres = [s.strip() for s in subjects.split(";")[:4] if s.strip()]
    else:
        genres = []
    runtime_min = 0
    for f in (data or {}).get("files") or []:
        if str(f.get("name") or "").lower().endswith(".mp4") and f.get("length"):
            raw_len = str(f.get("length"))
            if ":" in raw_len:
                parts = raw_len.split(":")
                if len(parts) == 3:
                    runtime_min = _safe_int(parts[0]) * 60 + _safe_int(parts[1])
                elif len(parts) == 2:
                    runtime_min = _safe_int(parts[0])
            else:
                runtime_min = _safe_int(raw_len) // 60
            if runtime_min > 0:
                break
    return _base_detail(
        card,
        director=_first_str(meta.get("creator")),
        genres=genres or ["Dominio público"],
        runtime=runtime_min,
        status="Disponible",
    )


# ── TVmaze (series y episodios) ───────────────────────────────────────
def _tvmaze_show_to_card(show: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    sid = show.get("id")
    if not sid:
        return None
    title = str(show.get("name") or "Sin título").strip()
    premiered = str(show.get("premiered") or "").strip()
    img = show.get("image") or {}
    poster = str(img.get("original") or img.get("medium") or "")
    rating = _safe_float((show.get("rating") or {}).get("average"), 0.0)
    externals = show.get("externals") or {}
    return {
        "id": f"tz_{sid}",
        "tmdb_id": f"tz_{sid}",
        "media": "tv",
        "title": title,
        "original_title": title,
        "overview": _clean_html(show.get("summary")),
        "year": premiered[:4] if premiered else "",
        "release_date": premiered,
        "vote_average": round(rating, 1),
        "popularity": float(_safe_int(show.get("weight"), 0)),
        "genre_ids": [],
        "genres": list(show.get("genres") or [])[:4],
        "poster_path": poster,
        "backdrop_path": poster,
        "original_language": str(show.get("language") or "")[:2].lower(),
        "imdb_id": str(externals.get("imdb") or ""),
        "source": "tvmaze",
    }


def _tvmaze_home(limit: int = 18) -> List[Dict[str, Any]]:
    try:
        shows = _http_get_json("https://api.tvmaze.com/shows", params={"page": 0}, ttl=_TTL_LONG) or []
        shows = sorted(shows, key=lambda s: _safe_int(s.get("weight"), 0), reverse=True)
        return [c for c in (_tvmaze_show_to_card(s) for s in shows[:limit]) if c]
    except Exception:
        return []


def _tvmaze_search(query: str, limit: int = 12) -> List[Dict[str, Any]]:
    try:
        rows = _http_get_json("https://api.tvmaze.com/search/shows", params={"q": query}, ttl=_TTL_SHORT) or []
        out: List[Dict[str, Any]] = []
        for entry in rows[:limit]:
            show = (entry or {}).get("show")
            if not isinstance(show, dict):
                continue
            card = _tvmaze_show_to_card(show)
            if card:
                out.append(card)
        return out
    except Exception:
        return []


def _tvmaze_get_detail(show_id: str) -> Optional[Dict[str, Any]]:
    if not str(show_id).isdigit():
        return None
    try:
        show = _http_get_json(f"https://api.tvmaze.com/shows/{show_id}", ttl=_TTL_LONG)
    except Exception:
        return None
    if not isinstance(show, dict):
        return None
    card = _tvmaze_show_to_card(show)
    if not card:
        return None

    seasons: List[Dict[str, Any]] = []
    total_eps = 0
    try:
        eps = _http_get_json(f"https://api.tvmaze.com/shows/{show_id}/episodes", ttl=_TTL_LONG) or []
        counts: Dict[int, Dict[str, Any]] = {}
        for ep in eps:
            sn = _safe_int(ep.get("season"), 0)
            if sn < 1:
                continue
            total_eps += 1
            bucket = counts.setdefault(sn, {"count": 0, "air_date": str(ep.get("airdate") or "")})
            bucket["count"] += 1
        for sn in sorted(counts):
            seasons.append(
                {
                    "season_number": sn,
                    "name": f"Temporada {sn}",
                    "episode_count": counts[sn]["count"],
                    "air_date": counts[sn]["air_date"],
                    "poster_path": card["poster_path"],
                }
            )
    except Exception:
        pass

    return _base_detail(
        card,
        runtime=_safe_int(show.get("averageRuntime") or show.get("runtime"), 0),
        status=str(show.get("status") or ""),
        seasons=seasons,
        number_of_seasons=len(seasons),
        number_of_episodes=total_eps,
    )


def tvmaze_get_season_episodes(show_id: str, season: int) -> Dict[str, Any]:
    sid = str(show_id or "").strip()
    sn = max(1, _safe_int(season, 1))
    empty = {"tmdb_id": f"tz_{sid}", "season_number": sn, "name": f"Temporada {sn}", "episodes": []}
    if not sid.isdigit():
        return empty
    try:
        eps = _http_get_json(f"https://api.tvmaze.com/shows/{sid}/episodes", ttl=_TTL_LONG) or []
    except Exception:
        return empty
    episodes: List[Dict[str, Any]] = []
    for ep in eps:
        if _safe_int(ep.get("season"), 0) != sn:
            continue
        img = ep.get("image") or {}
        rating = _safe_float((ep.get("rating") or {}).get("average"), 0.0)
        episodes.append(
            {
                "episode_number": _safe_int(ep.get("number"), 0),
                "name": str(ep.get("name") or f"Episodio {ep.get('number')}"),
                "overview": _clean_html(ep.get("summary")),
                "air_date": str(ep.get("airdate") or ""),
                "runtime": _safe_int(ep.get("runtime"), 0),
                "vote_average": round(rating, 1),
                "still_path": str(img.get("original") or img.get("medium") or ""),
            }
        )
    return {"tmdb_id": f"tz_{sid}", "season_number": sn, "name": f"Temporada {sn}", "episodes": episodes}


def enrich_tv_with_tvmaze(detail: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(detail, dict):
        return detail
    out = dict(detail)
    imdb_id = str(out.get("imdb_id") or "").strip()
    title = str(out.get("title") or out.get("original_title") or "").strip()
    show: Optional[Dict[str, Any]] = None
    try:
        if imdb_id and _IMDB_RE.fullmatch(imdb_id):
            show = _http_get_json("https://api.tvmaze.com/lookup/shows", params={"imdb": imdb_id}, ttl=_TTL_LONG)
        elif title and (not out.get("overview") or not out.get("poster_path")):
            cand = _http_get_json("https://api.tvmaze.com/singlesearch/shows", params={"q": title}, ttl=_TTL_LONG)
            if isinstance(cand, dict) and _norm_title_only(cand.get("name") or "") == _norm_title_only(title):
                show = cand
    except Exception:
        return out
    if not isinstance(show, dict):
        return out
    if not out.get("overview") and show.get("summary"):
        out["overview"] = _clean_html(show.get("summary"))
    img = show.get("image") or {}
    if not out.get("poster_path") and (img.get("original") or img.get("medium")):
        out["poster_path"] = str(img.get("original") or img.get("medium"))
    if not out.get("backdrop_path") and img.get("original"):
        out["backdrop_path"] = str(img.get("original"))
    if not out.get("runtime") and (show.get("averageRuntime") or show.get("runtime")):
        out["runtime"] = _safe_int(show.get("averageRuntime") or show.get("runtime"), 0)
    if not out.get("status") and show.get("status"):
        out["status"] = str(show.get("status"))
    if not out.get("vote_average") and (show.get("rating") or {}).get("average"):
        out["vote_average"] = round(_safe_float(show["rating"]["average"]), 1)
    return out


# ── AniList (GraphQL público) ─────────────────────────────────────────
_ANILIST_URL = "https://graphql.anilist.co"
_ANILIST_FIELDS = """
  id
  title { romaji english native }
  description(asHtml: false)
  coverImage { extraLarge large }
  bannerImage
  startDate { year month day }
  averageScore
  popularity
  episodes
  duration
  genres
  status
  trailer { id site }
"""


def _anilist_node_to_card(node: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    aid = node.get("id")
    if not aid:
        return None
    titles = node.get("title") or {}
    title = str(titles.get("english") or titles.get("romaji") or titles.get("native") or "Sin título").strip()
    orig = str(titles.get("native") or titles.get("romaji") or title).strip()
    sd = node.get("startDate") or {}
    yr = sd.get("year")
    mo = sd.get("month") or 1
    dy = sd.get("day") or 1
    release = f"{int(yr):04d}-{int(mo):02d}-{int(dy):02d}" if yr else ""
    cover = node.get("coverImage") or {}
    poster = str(cover.get("extraLarge") or cover.get("large") or "")
    banner = str(node.get("bannerImage") or poster)
    score = round(_safe_float(node.get("averageScore"), 0.0) / 10.0, 1)
    return {
        "id": f"al_{aid}",
        "tmdb_id": f"al_{aid}",
        "media": "tv",
        "title": title,
        "original_title": orig,
        "overview": _clean_html(node.get("description")),
        "year": str(yr) if yr else "",
        "release_date": release,
        "vote_average": score,
        "popularity": float(_safe_int(node.get("popularity"), 0)),
        "genre_ids": [16],
        "genres": list(node.get("genres") or [])[:4],
        "poster_path": poster,
        "backdrop_path": banner,
        "original_language": "ja",
        "is_anime": True,
        "source": "anilist",
    }


def _anilist_discover(page: int = 1, per_page: int = 16, year: str = "", sort: str = "popularity.desc") -> List[Dict[str, Any]]:
    sort_map = {
        "vote_average.desc": "SCORE_DESC",
        "first_air_date.desc": "START_DATE_DESC",
        "primary_release_date.desc": "START_DATE_DESC",
    }
    al_sort = sort_map.get(sort, "POPULARITY_DESC")
    variables: Dict[str, Any] = {"page": max(1, int(page)), "perPage": max(1, min(25, int(per_page)))}
    if year and year.isdigit() and len(year) == 4:
        variables["year"] = int(year)
        query = (
            f"query ($page: Int, $perPage: Int, $year: Int) {{ Page(page: $page, perPage: $perPage) "
            f"{{ media(type: ANIME, sort: [{al_sort}], seasonYear: $year) {{ {_ANILIST_FIELDS} }} }} }}"
        )
    else:
        query = (
            f"query ($page: Int, $perPage: Int) {{ Page(page: $page, perPage: $perPage) "
            f"{{ media(type: ANIME, sort: [{al_sort}]) {{ {_ANILIST_FIELDS} }} }} }}"
        )
    try:
        data = _http_post_json(_ANILIST_URL, {"query": query, "variables": variables}, ttl=_TTL_SHORT)
        items = (((data or {}).get("data") or {}).get("Page") or {}).get("media") or []
        return [c for c in (_anilist_node_to_card(n) for n in items) if c]
    except Exception:
        return []


def _anilist_search(search_text: str, page: int = 1, per_page: int = 12) -> List[Dict[str, Any]]:
    query = (
        f"query ($search: String, $page: Int, $perPage: Int) {{ Page(page: $page, perPage: $perPage) "
        f"{{ media(type: ANIME, search: $search, sort: [SEARCH_MATCH, POPULARITY_DESC]) {{ {_ANILIST_FIELDS} }} }} }}"
    )
    try:
        data = _http_post_json(
            _ANILIST_URL,
            {"query": query, "variables": {"search": search_text, "page": max(1, int(page)), "perPage": per_page}},
            ttl=_TTL_SHORT,
        )
        items = (((data or {}).get("data") or {}).get("Page") or {}).get("media") or []
        return [c for c in (_anilist_node_to_card(n) for n in items) if c]
    except Exception:
        return []


def _anilist_get_detail(anime_id: str) -> Optional[Dict[str, Any]]:
    if not str(anime_id).isdigit():
        return None
    query = f"query ($id: Int) {{ Media(id: $id, type: ANIME) {{ {_ANILIST_FIELDS} }} }}"
    try:
        data = _http_post_json(_ANILIST_URL, {"query": query, "variables": {"id": int(anime_id)}}, ttl=_TTL_LONG)
    except Exception:
        return None
    node = ((data or {}).get("data") or {}).get("Media")
    if not isinstance(node, dict):
        return None
    card = _anilist_node_to_card(node)
    if not card:
        return None
    trailer = node.get("trailer") or {}
    t_key = str(trailer.get("id") or "") if str(trailer.get("site") or "").lower() == "youtube" else ""
    ep_count = _safe_int(node.get("episodes"), 0)
    seasons = (
        [{"season_number": 1, "name": "Temporada 1", "episode_count": ep_count, "air_date": card["release_date"], "poster_path": card["poster_path"]}]
        if ep_count > 0
        else []
    )
    return _base_detail(
        card,
        runtime=_safe_int(node.get("duration"), 0),
        status=str(node.get("status") or ""),
        trailer_key=t_key,
        seasons=seasons,
        number_of_seasons=1 if seasons else 0,
        number_of_episodes=ep_count,
    )


# ── Kitsu (JSON:API público) ──────────────────────────────────────────
def _kitsu_item_to_card(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    kid = item.get("id")
    attrs = item.get("attributes") or {}
    if not kid or not attrs:
        return None
    titles = attrs.get("titles") or {}
    title = str(attrs.get("canonicalTitle") or titles.get("en") or titles.get("en_jp") or "Sin título").strip()
    orig = str(titles.get("ja_jp") or titles.get("en_jp") or title).strip()
    start_date = str(attrs.get("startDate") or "").strip()
    poster_obj = attrs.get("posterImage") or {}
    cover_obj = attrs.get("coverImage") or {}
    poster = str(poster_obj.get("large") or poster_obj.get("original") or poster_obj.get("medium") or "")
    backdrop = str(cover_obj.get("large") or cover_obj.get("original") or poster)
    rating = round(_safe_float(attrs.get("averageRating"), 0.0) / 10.0, 1)
    pop_rank = _safe_int(attrs.get("popularityRank"), 100000)
    return {
        "id": f"kt_{kid}",
        "tmdb_id": f"kt_{kid}",
        "media": "tv",
        "title": title,
        "original_title": orig,
        "overview": _clean_html(attrs.get("synopsis")),
        "year": start_date[:4] if start_date else "",
        "release_date": start_date,
        "vote_average": rating,
        "popularity": float(max(0, 100000 - pop_rank)),
        "genre_ids": [16],
        "poster_path": poster,
        "backdrop_path": backdrop,
        "original_language": "ja",
        "is_anime": True,
        "source": "kitsu",
    }


def _kitsu_discover(page: int = 1, limit: int = 14, year: str = "", sort: str = "popularity.desc") -> List[Dict[str, Any]]:
    sort_map = {
        "vote_average.desc": "-averageRating",
        "first_air_date.desc": "-startDate",
        "primary_release_date.desc": "-startDate",
    }
    params: Dict[str, Any] = {
        "page[limit]": max(1, min(20, int(limit))),
        "page[offset]": max(0, (int(page) - 1) * int(limit)),
        "sort": sort_map.get(sort, "-userCount"),
    }
    if year and year.isdigit() and len(year) == 4:
        params["filter[seasonYear]"] = year
    try:
        data = _http_get_json("https://kitsu.io/api/edge/anime", params=params, ttl=_TTL_SHORT)
        rows = (data or {}).get("data") or []
        return [c for c in (_kitsu_item_to_card(r) for r in rows) if c]
    except Exception:
        return []


def _kitsu_search(query: str, limit: int = 10) -> List[Dict[str, Any]]:
    try:
        data = _http_get_json(
            "https://kitsu.io/api/edge/anime",
            params={"filter[text]": query, "page[limit]": max(1, min(20, int(limit)))},
            ttl=_TTL_SHORT,
        )
        rows = (data or {}).get("data") or []
        return [c for c in (_kitsu_item_to_card(r) for r in rows) if c]
    except Exception:
        return []


def _kitsu_get_detail(kitsu_id: str) -> Optional[Dict[str, Any]]:
    if not str(kitsu_id).isdigit():
        return None
    try:
        data = _http_get_json(f"https://kitsu.io/api/edge/anime/{kitsu_id}", ttl=_TTL_LONG)
    except Exception:
        return None
    item = (data or {}).get("data")
    if not isinstance(item, dict):
        return None
    card = _kitsu_item_to_card(item)
    if not card:
        return None
    attrs = item.get("attributes") or {}
    ep_count = _safe_int(attrs.get("episodeCount"), 0)
    seasons = (
        [{"season_number": 1, "name": "Temporada 1", "episode_count": ep_count, "air_date": card["release_date"], "poster_path": card["poster_path"]}]
        if ep_count > 0
        else []
    )
    return _base_detail(
        card,
        runtime=_safe_int(attrs.get("episodeLength"), 0),
        certification=str(attrs.get("ageRating") or ""),
        status=str(attrs.get("status") or ""),
        trailer_key=str(attrs.get("youtubeVideoId") or ""),
        seasons=seasons,
        number_of_seasons=1 if seasons else 0,
        number_of_episodes=ep_count,
    )


# ── OMDb (opcional si existe OMDB_API_KEY) ────────────────────────────
def _omdb_clean(value: Any) -> str:
    text = str(value or "").strip()
    return "" if text.upper() == "N/A" else text


def _omdb_search(query: str, page: int = 1) -> List[Dict[str, Any]]:
    key = get_omdb_key()
    if not key:
        return []
    try:
        data = _http_get_json("https://www.omdbapi.com/", params={"apikey": key, "s": query, "page": max(1, int(page))}, ttl=_TTL_SHORT)
        if not isinstance(data, dict) or data.get("Response") != "True":
            return []
        out: List[Dict[str, Any]] = []
        for item in data.get("Search") or []:
            imdb_id = _omdb_clean(item.get("imdbID"))
            if not _IMDB_RE.fullmatch(imdb_id):
                continue
            media = "tv" if str(item.get("Type") or "").lower() == "series" else "movie"
            poster = _omdb_clean(item.get("Poster"))
            yr = _omdb_clean(item.get("Year"))[:4]
            title = _omdb_clean(item.get("Title")) or "Sin título"
            out.append(
                {
                    "id": f"om_{imdb_id}",
                    "tmdb_id": f"om_{imdb_id}",
                    "media": media,
                    "title": title,
                    "original_title": title,
                    "overview": "",
                    "year": yr if yr.isdigit() else "",
                    "release_date": f"{yr}-01-01" if yr.isdigit() else "",
                    "vote_average": 0.0,
                    "popularity": 0.0,
                    "genre_ids": [],
                    "poster_path": poster,
                    "backdrop_path": poster,
                    "original_language": "en",
                    "imdb_id": imdb_id,
                    "source": "omdb",
                }
            )
        return out
    except Exception:
        return []


def _omdb_get_detail(imdb_id: str) -> Optional[Dict[str, Any]]:
    key = get_omdb_key()
    if not key or not _IMDB_RE.fullmatch(imdb_id):
        return None
    try:
        data = _http_get_json("https://www.omdbapi.com/", params={"apikey": key, "i": imdb_id, "plot": "full"}, ttl=_TTL_LONG)
    except Exception:
        return None
    if not isinstance(data, dict) or data.get("Response") != "True":
        return None
    media = "tv" if str(data.get("Type") or "").lower() == "series" else "movie"
    poster = _omdb_clean(data.get("Poster"))
    yr = _omdb_clean(data.get("Year"))[:4]
    title = _omdb_clean(data.get("Title")) or "Sin título"
    genres = [g.strip() for g in _omdb_clean(data.get("Genre")).split(",") if g.strip()]
    runtime_m = re.search(r"\d+", _omdb_clean(data.get("Runtime")))
    card = {
        "id": f"om_{imdb_id}",
        "tmdb_id": f"om_{imdb_id}",
        "media": media,
        "title": title,
        "original_title": title,
        "overview": _omdb_clean(data.get("Plot")),
        "year": yr if yr.isdigit() else "",
        "release_date": f"{yr}-01-01" if yr.isdigit() else "",
        "vote_average": round(_safe_float(_omdb_clean(data.get("imdbRating")), 0.0), 1),
        "popularity": 0.0,
        "genre_ids": [],
        "genres": genres,
        "poster_path": poster,
        "backdrop_path": poster,
        "original_language": _omdb_clean(data.get("Language"))[:2].lower(),
        "imdb_id": imdb_id,
        "source": "omdb",
    }
    return _base_detail(
        card,
        runtime=int(runtime_m.group(0)) if runtime_m else 0,
        certification=_omdb_clean(data.get("Rated")),
        director=_omdb_clean(data.get("Director")),
    )


def enrich_detail_with_omdb(detail: Dict[str, Any]) -> Dict[str, Any]:
    key = get_omdb_key()
    if not key or not isinstance(detail, dict):
        return detail
    out = dict(detail)
    imdb_id = str(out.get("imdb_id") or "").strip()
    params: Dict[str, Any] = {"apikey": key}
    if imdb_id and _IMDB_RE.fullmatch(imdb_id):
        params["i"] = imdb_id
    else:
        title = str(out.get("original_title") or out.get("title") or "").strip()
        if not title:
            return out
        params["t"] = title
        yr = str(out.get("year") or "").strip()
        if yr.isdigit() and len(yr) == 4:
            params["y"] = yr
    try:
        data = _http_get_json("https://www.omdbapi.com/", params=params, ttl=_TTL_LONG)
    except Exception:
        return out
    if not isinstance(data, dict) or data.get("Response") != "True":
        return out
    if not out.get("overview") and _omdb_clean(data.get("Plot")):
        out["overview"] = _omdb_clean(data.get("Plot"))
    if not out.get("certification") and _omdb_clean(data.get("Rated")):
        out["certification"] = _omdb_clean(data.get("Rated"))
    if not out.get("director") and _omdb_clean(data.get("Director")):
        out["director"] = _omdb_clean(data.get("Director"))
    if not out.get("imdb_id") and _IMDB_RE.fullmatch(_omdb_clean(data.get("imdbID"))):
        out["imdb_id"] = _omdb_clean(data.get("imdbID"))
    if not out.get("runtime"):
        rm = re.search(r"\d+", _omdb_clean(data.get("Runtime")))
        if rm:
            out["runtime"] = int(rm.group(0))
    if not out.get("vote_average"):
        rt = _safe_float(_omdb_clean(data.get("imdbRating")), 0.0)
        if rt > 0:
            out["vote_average"] = round(rt, 1)
    if not out.get("poster_path") and _omdb_clean(data.get("Poster")):
        out["poster_path"] = _omdb_clean(data.get("Poster"))
    return out


# ── Funciones públicas requeridas por alden/tmdb.py ───────────────────
def get_external_detail(ext_id: str) -> Optional[Dict[str, Any]]:
    prefix, raw = split_external_id(ext_id)
    if prefix == "ia":
        return _ia_get_detail(raw)
    if prefix == "tz":
        return _tvmaze_get_detail(raw)
    if prefix == "al":
        return _anilist_get_detail(raw)
    if prefix == "kt":
        return _kitsu_get_detail(raw)
    if prefix == "om":
        return _omdb_get_detail(raw)
    return None


def discover_anime_extras(page: int = 1, year: str = "", sort: str = "popularity.desc") -> List[Dict[str, Any]]:
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_al = pool.submit(_anilist_discover, page, 16, year, sort)
        f_kt = pool.submit(_kitsu_discover, page, 12, year, sort)
        al_items = f_al.result() or []
        kt_items = f_kt.result() or []
    return dedupe_append(al_items, kt_items, limit=28)


def search_external(query: str, page: int = 1) -> List[Dict[str, Any]]:
    q = str(query or "").strip()
    if not q:
        return []
    p = max(1, int(page or 1))
    jobs = {
        "al": lambda: _anilist_search(q, page=p, per_page=10),
        "kt": lambda: _kitsu_search(q, limit=8) if p == 1 else [],
        "tz": lambda: _tvmaze_search(q, limit=10) if p == 1 else [],
        "ia": lambda: _ia_search(q, rows=8, page=p),
        "om": lambda: _omdb_search(q, page=p) if get_omdb_key() else [],
    }
    collected: List[Dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = [pool.submit(fn) for fn in jobs.values()]
        for fut in futures:
            try:
                res = fut.result(timeout=_TIMEOUT + 1) or []
            except Exception:
                res = []
            collected = dedupe_append(collected, res, limit=40)
    return collected


def fetch_home_rows() -> List[Dict[str, Any]]:
    jobs = {
        "ext_anilist": ("AniList · Anime destacado", lambda: _anilist_discover(page=1, per_page=18)),
        "ext_kitsu": ("Kitsu · Anime en tendencia", lambda: _kitsu_discover(page=1, limit=18)),
        "ext_tvmaze": ("TVmaze · Series internacionales", lambda: _tvmaze_home(limit=18)),
        "ext_ia": ("Internet Archive · Cine clásico gratis", lambda: _ia_search(rows=18, page=1)),
    }
    results: Dict[str, List[Dict[str, Any]]] = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        fmap = {pool.submit(fn): (rid, title) for rid, (title, fn) in jobs.items()}
        for fut, (rid, _title) in fmap.items():
            try:
                results[rid] = fut.result(timeout=_TIMEOUT + 1) or []
            except Exception:
                results[rid] = []

    rows: List[Dict[str, Any]] = []
    for rid, (title, _fn) in jobs.items():
        items = results.get(rid) or []
        if not items:
            continue
        rows.append(
            {
                "id": rid,
                "title": title,
                "style": "standard",
                "show_titles": True,
                "link": None,
                "items": items[:18],
            }
        )
    return rows
