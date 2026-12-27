"""Agregador de canales de TV en vivo usando los proveedores MIT de streams/."""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from streams import pluto_tv, tvenvivo, tvplus_provider


def list_channels(force_refresh: bool = False) -> Dict[str, Any]:
    """Devuelve canales públicos de Pluto TV, TVEnVivo y TV Plus."""
    pluto_tv.refresh_catalog()
    channels: List[Dict[str, Any]] = []

    snap = pluto_tv.catalog_snapshot()
    if snap:
        _, payload = snap
        for cat in payload.get("categories") or payload.get("groups") or []:
            cat_label = cat.get("label") or cat.get("name") or "General"
            for ch in cat.get("channels") or []:
                channels.append(
                    {
                        "id": ch.get("id") or ch.get("slug") or "",
                        "source": "pluto",
                        "name": ch.get("name") or "Canal",
                        "logo": ch.get("logo") or "",
                        "group": cat_label,
                        "country": ch.get("country") or "",
                        "url": ch.get("url") or "",
                    }
                )

    try:
        tve_snap = tvenvivo.catalog_snapshot()
        tve_data = tve_snap[1] if tve_snap else (tvenvivo.catalog() if force_refresh else {})
        for ch in (tve_data or {}).get("channels") or []:
            slug = ch.get("slug") or ch.get("id") or ""
            if slug:
                channels.append(
                    {
                        "id": slug,
                        "source": "tvenvivo",
                        "name": ch.get("name") or slug,
                        "logo": ch.get("logo") or "",
                        "group": ch.get("group") or "TV en vivo",
                        "country": ch.get("country") or "",
                    }
                )
    except Exception:
        pass

    try:
        tvp = tvplus_provider.catalog_snapshot()
        if not tvp and force_refresh:
            tvplus_provider.refresh_catalog()
            tvp = tvplus_provider.catalog_snapshot()
        if tvp and isinstance(tvp, dict):
            for ch in tvp.get("channels") or []:
                slug = ch.get("slug") or ch.get("id") or ""
                if slug:
                    channels.append(
                        {
                            "id": slug,
                            "source": "tvplus",
                            "name": ch.get("name") or slug,
                            "logo": ch.get("logo") or "",
                            "group": ch.get("group") or "TV Plus",
                            "country": ch.get("country") or "",
                        }
                    )
    except Exception:
        pass

    groups = sorted({c["group"] for c in channels if c.get("group")})
    return {
        "ok": True,
        "count": len(channels),
        "groups": groups,
        "channels": channels[:400],
        "loading": len(channels) == 0 and pluto_tv.enabled(),
    }


def resolve_channel(source: str, channel_id: str) -> Optional[Tuple[str, str]]:
    """Resuelve (url, referer) para reproducir un canal a través de /api/hls."""
    src = (source or "").strip().lower()
    cid = (channel_id or "").strip()
    if not cid:
        return None

    if src == "pluto":
        if cid.startswith("https://"):
            return cid, "https://pluto.tv/"
        snap = pluto_tv.catalog_snapshot()
        if snap:
            _, payload = snap
            all_items = list(payload.get("channels") or [])
            for grp in payload.get("categories") or payload.get("groups") or []:
                all_items.extend(grp.get("channels") or [])
            for ch in all_items:
                if cid in (ch.get("id"), ch.get("slug")) and ch.get("url"):
                    url = pluto_tv.stitch_url(ch["url"]) or ch["url"]
                    return url, "https://pluto.tv/"
        return None

    if src == "tvenvivo":
        res = tvenvivo.resolve(cid)
        if res and res.get("url"):
            return res["url"], res.get("referer") or "https://tvenvivo.org/"
        return None

    if src == "tvplus":
        res = tvplus_provider.resolve(cid)
        if isinstance(res, dict) and res.get("url"):
            return res["url"], res.get("referer") or ""
        return None

    return None
