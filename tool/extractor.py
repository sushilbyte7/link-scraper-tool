import html
import json
import re
from urllib.parse import unquote, urljoin, urlparse

import requests
from bs4 import BeautifulSoup

MAX_CATEGORY_LEN = 80
DEFAULT_CATEGORY = "Uncategorized"

PREFERRED_CATEGORIES = (
    "Stepsister",
    "Step-Sister",
    "Stepsis",
    "Stepbrother",
    "Step-Brother",
    "Stepbro",
    "Step-Mom",
    "Stepmom",
    "Step-Aunt",
    "Step-Daughter",
    "Step-Dad",
    "Cheating",
    "MILF",
    "Mature",
    "Couples Fantasies",
    "College",
    "Cosplay",
    "Threesome",
    "Lesbian",
    "Solo",
    "POV",
    "Outdoor Sex",
    "Interracial",
    "Amateur",
    "Roleplay",
    "Step Fantasy",
    "Taboo",
    "Halloween",
    "Family",
    "Comedy",
    "Romance",
    "Reality",
    "Action",
    "Drama",
    "Documentary",
    "Tutorial",
    "Music",
    "Sports",
    "Gaming",
    "News",
)

CSV_FIELDS = [
    "studio_name",
    "actress_name",
    "category",
    "profile_image_url",
    "video_thumbnail_url",
    "video_title",
    "video_page_url",
    "video_preview_url",
    "more_images",
]

_WP_TO_VERIFY = {
    "mysislovesme.com": "https://www.sislovesme.com",
    "mypervmom.com": "https://www.pervmom.com",
    "mydadcrush.com": "https://www.dadcrush.com",
}

_VERIFY_TO_WP = {
    "sislovesme.com": "https://mysislovesme.com",
    "pervmom.com": "https://mypervmom.com",
    "dadcrush.com": "https://mydadcrush.com",
}

_SECOND_LEVEL_TLDS = {"co", "com", "net", "org", "gov", "edu", "ac"}


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", _clean_text(text).lower()).strip("-")


def _is_placeholder_image(url: str | None) -> bool:
    return not url or "/placeholders/" in url.lower()


def _title_tokens(text: str) -> set[str]:
    return {w for w in re.sub(r"[^a-z0-9\s]+", " ", _clean_text(text).lower()).split() if len(w) >= 3}


_PSMCDN_PROFILE_BASE = "https://imgt.psmcdn.net/cdn-cgi/image/width=840,quality=92,format=webp"
_PSMCDN_PROFILE_PATHS = (
    "tsv4/model/profiles/{slug}.jpg",
    "tour/sfw/model/profiles/{slug}.jpg",
    "tsv4/model/profiles/{slug}_v2.jpg",
    "tsv4/model/profiles/{slug}_v3.jpg",
)


def _find_psmcdn_profile_image(slug: str, client) -> str:
    under_slug = slug.replace("-", "_")
    for path_tpl in _PSMCDN_PROFILE_PATHS:
        url = f"{_PSMCDN_PROFILE_BASE}/{path_tpl.format(slug=under_slug)}"
        try:
            r = client.head(url, headers=HEADERS, timeout=6, allow_redirects=True)
            ctype = (r.headers.get("content-type") or "").lower()
            if r.ok and ctype.startswith("image/"):
                return url
        except Exception:
            continue
    return ""


def _enrich_from_sister_sites(rec: dict, session: requests.Session | None = None) -> dict:
    client = session or requests
    host = _normalize_host(urlparse(rec.get("video_page_url", "")).netloc)
    slug = _slugify(rec.get("actress_name", ""))

    # 1. WP site missing real profile photo -> check paired TeamSkeet /verify/models/{slug}/, then CDN directly
    if host in _WP_TO_VERIFY and slug and _is_placeholder_image(rec.get("profile_image_url")):
        model_url = f"{_WP_TO_VERIFY[host]}/verify/models/{slug}/"
        try:
            r = client.get(model_url, headers=HEADERS, timeout=12)
            if r.ok and "/verify/models/" in r.url.lower():
                s = BeautifulSoup(r.text, "lxml")
                under_slug = slug.replace("-", "_")
                for img in s.select("img[src]"):
                    src = img["src"].strip()
                    if "/model/profiles/" not in src.lower() or "/placeholders/" in src.lower():
                        continue
                    alt = _clean_text(img.get("alt") or "").lower()
                    if under_slug in src.lower() or alt == _clean_text(rec.get("actress_name")).lower():
                        rec["profile_image_url"] = urljoin(r.url, src)
                        break
        except Exception:
            pass
        if _is_placeholder_image(rec.get("profile_image_url")):
            cdn_profile = _find_psmcdn_profile_image(slug, client)
            if cdn_profile:
                rec["profile_image_url"] = cdn_profile

    # 2. TeamSkeet /verify/movies/ missing real preview mp4 -> check paired WP /tag/{slug}/
    if host in _VERIFY_TO_WP and slug and not rec.get("video_preview_url"):
        tag_url = f"{_VERIFY_TO_WP[host]}/tag/{slug}/"
        try:
            r = client.get(tag_url, headers=HEADERS, timeout=12)
            if r.ok:
                s = BeautifulSoup(r.text, "lxml")
                target_words = _title_tokens(rec.get("video_title", ""))
                best_url = ""
                best_score = 0
                for card in s.select("div.post, article.post"):
                    video_el = card.select_one("video.thumb-video, video")
                    raw_v = ""
                    if video_el:
                        raw_v = video_el.get("data-src") or video_el.get("src") or ""
                        if not raw_v:
                            src_el = video_el.select_one("source")
                            raw_v = (src_el.get("src") or "") if src_el else ""
                    if not raw_v:
                        continue
                    c_title = (
                        (card.select_one(".thumb-title").get_text(" ", strip=True) if card.select_one(".thumb-title") else "")
                        or ((card.select_one("a.thumb-link").get("title") or "") if card.select_one("a.thumb-link") else "")
                    )
                    score = len(target_words & _title_tokens(c_title))
                    if score > best_score:
                        best_score = score
                        best_url = urljoin(r.url, raw_v)
                if best_url and best_score >= 2:
                    rec["video_preview_url"] = best_url
        except Exception:
            pass

    return finalize_record(rec)


def _pornpics_fallback_url(actress_name: str = "", studio_name: str = "") -> str:
    actress = _clean_text(actress_name)
    if actress and actress.lower() != "unknown":
        return f"https://www.pornpics.de/?q={re.sub(r'%20', '+', requests.utils.quote(actress))}"
    studio = _clean_text(studio_name)
    if studio:
        return f"https://www.pornpics.de/?q={re.sub(r'%20', '+', requests.utils.quote(studio))}"
    return "https://www.pornpics.de/"


def _is_valid_pornpics_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or "pornpics.de" not in parsed.netloc.lower():
        return False
    path = parsed.path.lower()
    if re.fullmatch(r"/(?:pornstars|channels)/[^/]+/?", path):
        return True
    return "q=" in parsed.query.lower()


_PORNPICS_CACHE: dict[tuple[str, str], str] = {}


def find_more_images_url(
    actress_name: str = "",
    studio_name: str = "",
    session: requests.Session | None = None,
) -> str:
    actress = _clean_text(actress_name)
    if actress.lower() == "unknown":
        actress = ""
    studio = _clean_text(studio_name)
    model_slug = _slugify(actress)
    studio_slug = _slugify(studio)
    cache_key = (model_slug, studio_slug)
    if cache_key in _PORNPICS_CACHE:
        return _PORNPICS_CACHE[cache_key]

    client = session or requests
    candidates = []
    if model_slug:
        candidates.append(f"https://www.pornpics.de/pornstars/{model_slug}/")
    if studio_slug:
        candidates.append(f"https://www.pornpics.de/channels/{studio_slug}/")

    resolved = ""
    for candidate in candidates:
        try:
            r = client.head(candidate, headers=HEADERS, timeout=8, allow_redirects=True)
            if r.status_code == 200 and _is_valid_pornpics_url(r.url):
                resolved = r.url
                break
        except Exception:
            continue

    if not resolved:
        resolved = _pornpics_fallback_url(actress, studio)

    _PORNPICS_CACHE[cache_key] = resolved
    return resolved


def _attach_more_images(rec: dict, session: requests.Session | None = None) -> dict:
    out = finalize_record(rec)
    existing = str(rec.get("more_images") or "").strip()
    if not existing:
        out["more_images"] = find_more_images_url(
            out.get("actress_name", ""),
            out.get("studio_name", ""),
            session=session,
        )
    else:
        out["more_images"] = existing
    return out


def _attach_more_images_to_all(items: list[dict]) -> list[dict]:
    session = requests.Session()
    return [_attach_more_images(item, session=session) for item in items]


def finalize_record(rec: dict) -> dict:
    """Guarantee all 9 CSV columns are populated with real values or clean fallbacks."""
    out = dict(rec)
    out["video_page_url"] = str(out.get("video_page_url") or out.get("video_preview_url") or "").strip()
    out["video_preview_url"] = str(out.get("video_preview_url") or out["video_page_url"]).strip()
    out["studio_name"] = _clean_text(out.get("studio_name")) or extract_studio_name(
        out["video_page_url"] or out["video_preview_url"]
    )
    out["actress_name"] = _clean_text(out.get("actress_name")) or "Unknown"
    out["category"] = _normalize_category(out.get("category"))
    out["video_title"] = _clean_text(out.get("video_title")) or _fallback_title(
        out["video_page_url"] or out["video_preview_url"]
    )
    thumb = str(out.get("video_thumbnail_url") or "").strip()
    prof = str(out.get("profile_image_url") or "").strip()
    if _is_placeholder_image(prof) and thumb:
        prof = thumb
    if not thumb and prof:
        thumb = prof
    out["profile_image_url"] = prof
    out["video_thumbnail_url"] = thumb
    out["more_images"] = str(out.get("more_images") or "").strip() or _pornpics_fallback_url(
        out["actress_name"], out["studio_name"]
    )
    return out


def extract_studio_name(url: str | None) -> str:
    raw = str(url or "").strip()
    if not raw:
        return ""
    host = (urlparse(raw).hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    elif host.startswith("m."):
        host = host[2:]
    if not host or re.fullmatch(r"[\d.]+", host) or ":" in host:
        return host
    parts = [p for p in host.split(".") if p]
    if len(parts) <= 1:
        return host
    if len(parts) >= 3 and parts[-2] in _SECOND_LEVEL_TLDS and len(parts[-1]) == 2:
        return parts[-3]
    return parts[-2]

VIDEO_EXTENSIONS = (
    ".mp4",
    ".webm",
    ".m3u8",
    ".mpd",
    ".mov",
    ".mkv",
    ".m4v",
    ".avi",
    ".flv",
    ".ogv",
)

SKIP_EXTENSIONS = (
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".xml",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".svg",
    ".webp",
    ".ico",
    ".pdf",
    ".zip",
    ".rar",
    ".7z",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
    ".mp3",
    ".wav",
    ".ts",
    ".m4s",
)

SKIP_PATH_WORDS = (
    "/login",
    "/signin",
    "/signup",
    "/register",
    "/logout",
    "/privacy",
    "/terms",
    "/cookie",
    "/contact",
    "/about",
    "/faq",
    "/help",
    "/dmca",
    "/tos",
    "/rss",
    "/feed",
    "/account",
    "/settings",
    "/search",
    "/legal",
)

VIDEO_LINK_HINTS = (
    "video",
    "watch",
    "clip",
    "episode",
    "movie",
    "reel",
    "short",
    "play",
    "media",
    "embed",
    "/v/",
    "/e/",
)

EMBED_DOMAINS = (
    "youtube.com",
    "youtu.be",
    "youtube-nocookie.com",
    "vimeo.com",
    "dailymotion.com",
    "dai.ly",
    "twitch.tv",
    "streamable.com",
    "wistia.com",
    "wistia.net",
    "loom.com",
    "rumble.com",
    "bitchute.com",
    "odysee.com",
    "vidyard.com",
    "brightcove.net",
    "jwplayer.com",
    "mediadelivery.net",
)

VIDEO_PAGE_PATTERNS = (
    re.compile(r"^https?://(?:www\.|m\.)?youtube\.com/(?:watch\?.*v=|shorts/|embed/)", re.I),
    re.compile(r"^https?://youtu\.be/[A-Za-z0-9_-]+", re.I),
    re.compile(r"^https?://(?:player\.)?vimeo\.com/(?:video/)?\d+", re.I),
    re.compile(r"^https?://(?:www\.)?dailymotion\.com/(?:embed/)?video/", re.I),
)

RAW_URL_REGEX = re.compile(
    r"""https?://[^\s"'<>\\)\]]+?\.(?:mp4|webm|m3u8|mpd|mov|mkv|m4v|ogv)(?:\?[^\s"'<>\\)\]]*)?""",
    re.I,
)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}


def validate_url(url: str) -> str:
    url = (url or "").strip()
    if not url:
        raise ValueError("URL khali hai. Kripya ek valid URL dalein.")
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Invalid URL format. Example: https://example.com/videos")
    return url


def _is_video_file_url(url: str) -> bool:
    path = urlparse(url).path.lower()
    return path.endswith(VIDEO_EXTENSIONS)


def _is_embed_or_video_page(url: str) -> bool:
    if any(p.search(url) for p in VIDEO_PAGE_PATTERNS):
        return True
    parsed = urlparse(url)
    host = parsed.netloc.lower()
    if any(domain in host for domain in EMBED_DOMAINS):
        if "embed" in parsed.path.lower() or "player" in host:
            return True
    return False


def _clean_text(text: str | None) -> str:
    if not text:
        return ""
    return " ".join(html.unescape(text).split())


def _fallback_title(url: str, page_title: str = "") -> str:
    path = unquote(urlparse(url).path).rstrip("/")
    if path:
        name = path.split("/")[-1]
        if name and len(name) > 1:
            return name
    return page_title or "Untitled Video"


def _normalize_category(value: str | None) -> str:
    text = _clean_text(value)
    if not text or "," in text or ";" in text or len(text) > MAX_CATEGORY_LEN:
        return DEFAULT_CATEGORY
    return text


def _pick_single_category(tags: list[str], ld: dict | None = None, soup: BeautifulSoup | None = None) -> str:
    if isinstance(ld, dict):
        genre = ld.get("genre")
        if isinstance(genre, str):
            norm = _normalize_category(genre)
            if norm != DEFAULT_CATEGORY:
                return norm
        elif isinstance(genre, list) and genre:
            norm = _normalize_category(str(genre[0]))
            if norm != DEFAULT_CATEGORY:
                return norm

    if soup is not None:
        meta_sec = soup.find("meta", attrs={"property": "article:section"})
        if meta_sec and meta_sec.get("content"):
            norm = _normalize_category(meta_sec["content"])
            if norm != DEFAULT_CATEGORY:
                return norm

    tag_map = {}
    for raw in tags:
        clean = _clean_text(raw)
        if clean and "," not in clean and ";" not in clean and len(clean) <= MAX_CATEGORY_LEN:
            tag_map.setdefault(clean.lower(), clean)

    for preferred in PREFERRED_CATEGORIES:
        match = tag_map.get(preferred.lower())
        if match:
            return match

    return DEFAULT_CATEGORY


def _make_record(
    actress_name: str = "",
    category: str = DEFAULT_CATEGORY,
    profile_image_url: str = "",
    video_thumbnail_url: str = "",
    video_title: str = "",
    video_page_url: str = "",
    video_preview_url: str = "",
    studio_name: str = "",
    more_images: str = "",
) -> dict:
    page_url = (video_page_url or "").strip()
    preview_url = (video_preview_url or "").strip()
    return {
        "studio_name": _clean_text(studio_name) or extract_studio_name(page_url or preview_url),
        "actress_name": _clean_text(actress_name),
        "category": _normalize_category(category),
        "profile_image_url": (profile_image_url or "").strip(),
        "video_thumbnail_url": (video_thumbnail_url or "").strip(),
        "video_title": _clean_text(video_title),
        "video_page_url": page_url,
        "video_preview_url": preview_url,
        "more_images": (more_images or "").strip(),
    }


def _add_generic_item(
    items: list[dict],
    seen: set[str],
    title: str,
    raw_url: str,
    base_url: str,
    page_title: str = "",
    thumbnail_url: str = "",
    page_url: str = "",
    category: str = DEFAULT_CATEGORY,
) -> None:
    if not raw_url:
        return
    raw_url = raw_url.strip()
    if raw_url.startswith(("data:", "blob:", "javascript:", "#")):
        return
    full_url = urljoin(base_url, raw_url)
    parsed = urlparse(full_url)
    if parsed.scheme not in ("http", "https"):
        return
    if full_url in seen:
        return
    seen.add(full_url)
    items.append(
        _make_record(
            category=category,
            video_thumbnail_url=urljoin(base_url, thumbnail_url) if thumbnail_url else "",
            video_title=_clean_text(title) or _fallback_title(full_url, page_title),
            video_page_url=page_url or base_url,
            video_preview_url=full_url,
        )
    )


def _normalize_host(netloc: str) -> str:
    host = netloc.lower().split(":")[0]
    return host[4:] if host.startswith("www.") else host


def _is_skip_link(full_url: str, base_url: str) -> bool:
    parsed = urlparse(full_url)
    if parsed.scheme not in ("http", "https"):
        return True
    base_parsed = urlparse(base_url)
    if _normalize_host(parsed.netloc) != _normalize_host(base_parsed.netloc):
        return True
    if parsed.path.rstrip("/") == base_parsed.path.rstrip("/") and parsed.query == base_parsed.query:
        return True
    path_lower = parsed.path.lower()
    if path_lower.endswith(SKIP_EXTENSIONS) or path_lower.endswith(VIDEO_EXTENSIONS):
        return True
    if any(word in path_lower for word in SKIP_PATH_WORDS):
        return True
    return False


def _collect_candidate_links(base_url: str, soup: BeautifulSoup, url_filter: str = "") -> list[str]:
    filters = [f.strip().lower() for f in url_filter.split(",") if f.strip()]
    prioritized: list[str] = []
    fallback: list[str] = []
    seen: set[str] = set()

    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
            continue
        full_url = urljoin(base_url, href).split("#")[0]
        if full_url in seen or _is_skip_link(full_url, base_url):
            continue
        seen.add(full_url)

        if filters:
            if any(f in full_url.lower() for f in filters):
                prioritized.append(full_url)
            continue

        lower_url = full_url.lower()
        has_hint = any(h in lower_url for h in VIDEO_LINK_HINTS)
        has_media_thumb = a.find("img") is not None or a.find("video") is not None
        if has_hint or has_media_thumb:
            prioritized.append(full_url)
        else:
            fallback.append(full_url)

    return prioritized if filters else prioritized + fallback


def _merge_unique(target: list[dict], seen: set[str], new_items: list[dict]) -> None:
    for item in new_items:
        key = item.get("video_preview_url") or item.get("video_page_url")
        if not key or key in seen:
            continue
        seen.add(key)
        target.append(item)


def _img_src(img) -> str:
    if not img:
        return ""
    for attr in ("data-src", "data-lazy-src", "data-original", "src"):
        val = (img.get(attr) or "").strip()
        if val and not val.lower().startswith("data:"):
            return val
    for attr in ("data-srcset", "srcset"):
        raw = (img.get(attr) or "").strip()
        if raw:
            first = raw.split(",")[0].strip().split()[0]
            if first and not first.lower().startswith("data:"):
                return first
    return ""


def _iter_ld_json_objects(soup: BeautifulSoup):
    for script in soup.find_all("script", type="application/ld+json"):
        raw = script.string or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except (ValueError, TypeError):
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            obj = stack.pop(0)
            if not isinstance(obj, dict):
                continue
            graph = obj.get("@graph")
            if isinstance(graph, list):
                stack.extend(graph)
            yield obj


def _parse_ld_json_video(soup: BeautifulSoup) -> dict:
    for obj in _iter_ld_json_objects(soup):
        obj_type = obj.get("@type")
        if obj_type == "VideoObject" or (isinstance(obj_type, list) and "VideoObject" in obj_type):
            return obj
    return {}


def _extract_ld_json_thumbnail(soup: BeautifulSoup) -> str:
    for obj in _iter_ld_json_objects(soup):
        thumb = obj.get("thumbnailUrl")
        if isinstance(thumb, list) and thumb:
            thumb = thumb[0]
        if isinstance(thumb, str) and thumb.strip() and not thumb.strip().lower().startswith("data:"):
            return thumb.strip()
    return ""


def _extract_nv5_media(soup: BeautifulSoup, page_url: str, session: requests.Session | None = None) -> tuple[str, str]:
    shell = soup.select_one(".nv5-shell[data-nv5]")
    if not shell:
        return "", ""
    try:
        cfg = json.loads(shell["data-nv5"])
    except (ValueError, TypeError, KeyError):
        return "", ""
    client = session or requests
    post_id = str(cfg.get("post") or "").strip()

    endpoint = str(cfg.get("endpoint") or "").strip()
    if endpoint:
        try:
            r = client.get(urljoin(page_url, endpoint), headers=HEADERS, timeout=12)
            if r.ok:
                data = r.json()
                video_url = str(data.get("video_url") or "").strip()
                poster_url = str(data.get("poster") or "").strip()
                if video_url or poster_url:
                    return video_url, poster_url
        except Exception:
            pass

    manifest = str(cfg.get("manifest") or "").strip()
    if manifest and post_id:
        try:
            r = client.get(urljoin(page_url, manifest), headers=HEADERS, timeout=12)
            if r.ok:
                data = r.json()
                rec = (data.get("records") or {}).get(post_id) or {}
                video_url = str(rec.get("video_url") or "").strip()
                poster_url = str(rec.get("poster") or "").strip()
                if video_url or poster_url:
                    return video_url, poster_url
        except Exception:
            pass

    return "", ""


def _extract_project1_cards(base_url: str, soup: BeautifulSoup, url_filter: str = "") -> list[dict]:
    """Parse Project1 / MyPervyFamily-style listing cards with exact metadata."""
    filters = [f.strip().lower() for f in url_filter.split(",") if f.strip()]
    cards = soup.select("div.list-block-grid-child-container")
    results: list[dict] = []
    seen: set[str] = set()

    for card in cards:
        vid_a = card.find("a", href=lambda h: h and "/video/" in h)
        if not vid_a:
            continue
        page_url = urljoin(base_url, vid_a["href"])
        if page_url in seen:
            continue
        if filters and not any(f in page_url.lower() for f in filters):
            continue
        seen.add(page_url)

        title = vid_a.get("title") or vid_a.get_text(" ", strip=True)
        if not title:
            for link in card.find_all("a", href=lambda h: h and "/video/" in h):
                t = link.get("title") or link.get_text(" ", strip=True)
                if t:
                    title = t
                    break

        mb = card.find(attrs={"data-mediabook-src": True})
        preview_url = mb.get("data-mediabook-src", "").strip() if mb else ""

        img = card.find("img")
        thumb_url = _img_src(img)

        model_links = card.find_all("a", href=lambda h: h and "/model/" in h)
        actress_name = ""
        actress_href = ""
        if model_links:
            actress_name = _clean_text(model_links[0].get_text(" ", strip=True))
            actress_href = model_links[0].get("href", "")

        results.append(
            {
                "record": _make_record(
                    actress_name=actress_name,
                    video_thumbnail_url=thumb_url,
                    video_title=title,
                    video_page_url=page_url,
                    video_preview_url=preview_url,
                ),
                "actress_href": actress_href,
            }
        )

    return results


def _enrich_project1_detail(entry: dict, html_text: str, page_url: str) -> dict:
    soup = BeautifulSoup(html_text, "lxml")
    rec = dict(entry["record"])
    actress_href = entry.get("actress_href", "")
    ld = _parse_ld_json_video(soup)

    # video_title
    title_el = soup.select_one('[data-detail-title="true"]')
    if title_el:
        rec["video_title"] = _clean_text(title_el.get_text(" ", strip=True)) or rec["video_title"]
    elif not rec["video_title"] and ld.get("name"):
        rec["video_title"] = _clean_text(str(ld.get("name")))

    # actress_name + href fallback from video page
    if not rec["actress_name"]:
        actor_a = soup.select_one('[data-detail-actors="true"] a[href*="/model/"]')
        if actor_a:
            rec["actress_name"] = _clean_text(actor_a.get_text(" ", strip=True))
            actress_href = actress_href or actor_a.get("href", "")

    # profile_image_url matched to actress's exact /model/ link
    if actress_href:
        model_path = urlparse(urljoin(page_url, actress_href)).path.rstrip("/")
        for a in soup.find_all("a", href=True):
            if urlparse(urljoin(page_url, a["href"])).path.rstrip("/") != model_path:
                continue
            img = a.find("img", src=True)
            if img and img["src"].strip():
                rec["profile_image_url"] = urljoin(page_url, img["src"].strip())
                break
    if not rec["profile_image_url"]:
        img = soup.find("img", src=lambda s: s and "/model/profile_" in s)
        if img:
            rec["profile_image_url"] = urljoin(page_url, img["src"].strip())

    # category: single short, meaningful heading (max 80 chars, never comma-separated list)
    tag_links = soup.select("div.tag-section a.tag-link")
    tags = [_clean_text(a.get_text(" ", strip=True)) for a in tag_links]
    rec["category"] = _pick_single_category(tags, ld=ld, soup=soup)

    # video_thumbnail_url (prefer clean full poster from ld+json)
    thumb = ld.get("thumbnailUrl")
    if isinstance(thumb, str) and thumb.strip():
        rec["video_thumbnail_url"] = thumb.strip()

    # video_preview_url fallback from ld+json trailer if listing card had none
    if not rec["video_preview_url"]:
        content_url = ld.get("contentUrl")
        if isinstance(content_url, str) and content_url.strip():
            rec["video_preview_url"] = content_url.strip()
        elif isinstance(content_url, list):
            for c in content_url:
                if isinstance(c, dict):
                    view = (c.get("urls") or {}).get("view")
                    if view:
                        rec["video_preview_url"] = str(view).strip()
                        break

    return rec


def _extract_wp_video_cards(base_url: str, soup: BeautifulSoup, url_filter: str = "") -> list[dict]:
    """Parse WordPress video-elements listing cards (e.g., mysislovesme.com, brattysisters.com)."""
    filters = [f.strip().lower() for f in url_filter.split(",") if f.strip()]
    results: list[dict] = []
    seen: set[str] = set()

    for card in soup.select("div.post, article.post"):
        link = card.select_one("a.thumb-link[href], a.card__media[href], h2.entry-title a[href]")
        if not link:
            continue
        page_url = urljoin(base_url, link["href"])
        if page_url in seen:
            continue
        if filters and not any(f in page_url.lower() for f in filters):
            continue
        seen.add(page_url)

        title_el = card.select_one(".thumb-title, .card__title a, h2.entry-title a, .card__title")
        title = _clean_text(link.get("title") or (title_el.get_text(" ", strip=True) if title_el else ""))

        video_el = card.select_one("video.thumb-video, video")
        preview_url = ""
        if video_el:
            raw_v = video_el.get("src") or video_el.get("data-src") or ""
            if not raw_v:
                src_el = video_el.select_one("source")
                raw_v = (src_el.get("src") or src_el.get("data-src") or "") if src_el else ""
            preview_url = urljoin(base_url, raw_v) if raw_v else ""

        img = card.select_one("img.thumb-img, img.wp-post-image, img")
        raw_img = _img_src(img)
        thumb_url = urljoin(base_url, raw_img) if raw_img else ""

        actor_a = card.select_one(".starrings-below .actors a, a.cast-pill--f, a.cat-links.card__subtitle")
        actress_name = ""
        if actor_a:
            actress_name = re.sub(r"\s*[·•]\s*\d+\s*$", "", _clean_text(actor_a.get_text(" ", strip=True)))

        results.append(
            {
                "record": _make_record(
                    actress_name=actress_name,
                    video_thumbnail_url=thumb_url,
                    video_title=title,
                    video_page_url=page_url,
                    video_preview_url=preview_url,
                ),
                "actress_href": "",
            }
        )

    return results


def _enrich_wp_detail(entry: dict, html_text: str, page_url: str, session: requests.Session | None = None) -> dict:
    soup = BeautifulSoup(html_text, "lxml")
    rec = dict(entry["record"])
    ld = _parse_ld_json_video(soup)

    if not rec["video_title"]:
        h1 = soup.select_one("h1.entry-title, h1")
        rec["video_title"] = _clean_text(
            str(ld.get("name") or "")
            or (soup.find("meta", property="og:title") or {}).get("content", "")
            or (h1.get_text(" ", strip=True) if h1 else "")
            or (soup.title.string if soup.title and soup.title.string else "")
        )

    if not rec["actress_name"]:
        actor_a = soup.select_one(
            "a.cast-pill--f, a.cast-pill, .starrings-below .actors a, .entry-footer .cat-links a[rel='category tag']"
        )
        if actor_a:
            rec["actress_name"] = re.sub(r"\s*[·•]\s*\d+\s*$", "", _clean_text(actor_a.get_text(" ", strip=True)))

    tags = [
        _clean_text(a.get_text(" ", strip=True))
        for a in soup.select(
            '.single-keywords-nav a[href*="/keyword/"], .entry-footer .tags-links a[rel="tag"], a[href*="/category/"], a[rel="tag"]'
        )
    ]
    rec["category"] = _pick_single_category(tags, ld=ld, soup=soup)

    thumb = ld.get("thumbnailUrl")
    if isinstance(thumb, list) and thumb:
        thumb = thumb[0]
    if not (isinstance(thumb, str) and thumb.strip()):
        thumb = _extract_ld_json_thumbnail(soup)
    if isinstance(thumb, str) and thumb.strip():
        rec["video_thumbnail_url"] = urljoin(page_url, thumb.strip())
    elif not rec["video_thumbnail_url"]:
        og_img = soup.find("meta", property="og:image") or soup.find("meta", attrs={"name": "twitter:image"})
        if og_img and og_img.get("content"):
            rec["video_thumbnail_url"] = urljoin(page_url, og_img["content"].strip())
        else:
            vid_poster = soup.select_one("video[poster]")
            if vid_poster and vid_poster.get("poster") and not vid_poster["poster"].strip().lower().startswith("data:"):
                rec["video_thumbnail_url"] = urljoin(page_url, vid_poster["poster"].strip())

    if not rec["video_preview_url"]:
        content_url = ld.get("contentUrl")
        if isinstance(content_url, str) and content_url.strip():
            rec["video_preview_url"] = urljoin(page_url, content_url.strip())
        else:
            video_el = soup.select_one("video:not(.thumb-video)") or soup.select_one("video")
            if video_el:
                raw_v = video_el.get("src") or video_el.get("data-src") or ""
                if not raw_v:
                    src_el = video_el.select_one("source")
                    raw_v = (src_el.get("src") or src_el.get("data-src") or "") if src_el else ""
                if raw_v:
                    rec["video_preview_url"] = urljoin(page_url, raw_v)

    if not rec["video_preview_url"] or not rec["video_thumbnail_url"]:
        nv5_video, nv5_poster = _extract_nv5_media(soup, page_url, session=session)
        if not rec["video_preview_url"] and nv5_video:
            rec["video_preview_url"] = nv5_video
        if not rec["video_thumbnail_url"] and nv5_poster:
            rec["video_thumbnail_url"] = nv5_poster

    rec["studio_name"] = rec.get("studio_name") or extract_studio_name(page_url or rec["video_preview_url"])
    return rec


def _extract_teamskeet_verify_cards(base_url: str, soup: BeautifulSoup, url_filter: str = "") -> list[dict]:
    """Parse TeamSkeet /verify/movies/ cards (sislovesme, pervmom, dadcrush)."""
    filters = [f.strip().lower() for f in url_filter.split(",") if f.strip()]
    results: list[dict] = []
    seen: set[str] = set()

    for card in soup.select("a.vcard[href]"):
        page_url = urljoin(base_url, card["href"])
        if page_url in seen:
            continue
        if filters and not any(f in page_url.lower() for f in filters):
            continue
        seen.add(page_url)

        title_el = card.select_one(".vcard-title")
        title = _clean_text(title_el.get_text(" ", strip=True)) if title_el else ""

        actor_el = card.select_one(".vcard-views")
        actress_name = _clean_text(actor_el.get_text(" ", strip=True)) if actor_el else ""

        series_el = card.select_one(".vcard-series")
        category = _normalize_category(series_el.get_text(" ", strip=True) if series_el else "")

        img = card.select_one(".vcard-thumb img, img")
        raw_img = _img_src(img)
        thumb_url = urljoin(base_url, raw_img) if raw_img else ""

        results.append(
            {
                "record": _make_record(
                    actress_name=actress_name,
                    category=category,
                    video_thumbnail_url=thumb_url,
                    video_title=title,
                    video_page_url=page_url,
                    video_preview_url="",
                ),
                "actress_href": "",
            }
        )

    return results


def _enrich_teamskeet_verify_detail(entry: dict, html_text: str, page_url: str) -> dict:
    soup = BeautifulSoup(html_text, "lxml")
    rec = dict(entry["record"])

    h1 = soup.select_one("h1")
    if h1 and _clean_text(h1.get_text(" ", strip=True)):
        rec["video_title"] = _clean_text(h1.get_text(" ", strip=True))

    cast_card = soup.select_one("a.cast-card")
    if cast_card:
        cast_name = cast_card.select_one(".cast-name")
        if cast_name and _clean_text(cast_name.get_text(" ", strip=True)):
            rec["actress_name"] = _clean_text(cast_name.get_text(" ", strip=True))
        cast_img = cast_card.select_one("img.cast-av, img[src]")
        if cast_img and cast_img.get("src"):
            rec["profile_image_url"] = urljoin(page_url, cast_img["src"].strip())

    series_link = soup.select_one("a.series-link")
    if series_link and _clean_text(series_link.get_text(" ", strip=True)):
        rec["category"] = _normalize_category(series_link.get_text(" ", strip=True))

    for im in soup.select("img[src]"):
        s = im["src"].strip()
        if ("/shared/" in s or "poster" in s or "med." in s) and ("width=1280" in s or "width=960" in s or "width=720" in s):
            rec["video_thumbnail_url"] = urljoin(page_url, s)
            break

    video_el = soup.select_one("video")
    if video_el and not rec["video_preview_url"]:
        raw_v = video_el.get("src") or video_el.get("data-src") or ""
        if not raw_v:
            src_el = video_el.select_one("source")
            raw_v = (src_el.get("src") or src_el.get("data-src") or "") if src_el else ""
        if raw_v:
            rec["video_preview_url"] = urljoin(page_url, raw_v)

    rec["studio_name"] = rec.get("studio_name") or extract_studio_name(page_url)
    return rec


def _extract_bg_image_url(el, base_url: str) -> str:
    if not el:
        return ""
    style = el.get("style") or ""
    m = re.search(r"""url\(\s*(['"]?)(.*?)\1\s*\)""", style, re.I)
    if not m or not m.group(2).strip():
        return ""
    raw = html.unescape(m.group(2).strip())
    return "" if raw.lower().startswith("data:") else urljoin(base_url, raw)


def _extract_edge_title(soup: BeautifulSoup, hint_title: str = "") -> str:
    if _clean_text(hint_title):
        return _clean_text(hint_title)
    og = soup.find("meta", property="og:title")
    if og and og.get("content"):
        return re.sub(r"\s*[-|–]\s*BrattySis(?:\.com)?\s*$", "", _clean_text(og["content"]), flags=re.I)
    for sel in ("h1.content-pane-title", ".content-pane-title h1", "h1", ".content-pane-title"):
        el = soup.select_one(sel)
        if not el:
            continue
        lead = ""
        for node in el.children:
            if isinstance(node, str):
                lead += node
            elif lead.strip():
                break
        cleaned = _clean_text(lead)
        if cleaned:
            return cleaned
    page_title = _clean_text(soup.title.string if soup.title and soup.title.string else "")
    return re.sub(r"\s*[-|–]\s*BrattySis(?:\.com)?\s*$", "", page_title, flags=re.I)


def _extract_edgecms_cards(base_url: str, soup: BeautifulSoup, url_filter: str = "") -> list[dict]:
    """Parse EdgeCMS / Nubiles listing cards (e.g., brattysis.com/video/recent)."""
    filters = [f.strip().lower() for f in url_filter.split(",") if f.strip()]
    results: list[dict] = []
    seen: set[str] = set()

    for card in soup.select("div.content-grid-item"):
        link = card.select_one('a[href*="/video/watch/"]')
        if not link:
            continue
        page_url = urljoin(base_url, link["href"])
        if page_url in seen:
            continue
        if filters and not any(f in page_url.lower() for f in filters):
            continue
        seen.add(page_url)

        title_el = card.select_one("figcaption a[href*='/video/watch/'], .content-grid-title")
        title = _clean_text(link.get("title") or (title_el.get_text(" ", strip=True) if title_el else ""))

        img = card.select_one('a[href*="/video/watch/"] img, figure img, img')
        raw_img = _img_src(img)
        thumb_url = urljoin(base_url, raw_img) if raw_img else _extract_bg_image_url(card.select_one(".vjs-poster"), base_url)

        actor_a = card.select_one('a.content-pane-performer.model, a[href*="/model/profile/"]')
        actress_name = _clean_text(actor_a.get_text(" ", strip=True)) if actor_a else ""
        actress_href = actor_a.get("href", "") if actor_a else ""

        results.append(
            {
                "record": _make_record(
                    actress_name=actress_name,
                    video_thumbnail_url=thumb_url,
                    video_title=title,
                    video_page_url=page_url,
                    video_preview_url="",
                ),
                "actress_href": actress_href,
            }
        )

    return results


def _enrich_edgecms_detail(entry: dict, html_text: str, page_url: str, session: requests.Session | None = None) -> dict:
    soup = BeautifulSoup(html_text, "lxml")
    rec = dict(entry["record"])
    ld = _parse_ld_json_video(soup)

    rec["video_title"] = _extract_edge_title(soup, rec.get("video_title", ""))

    performer = soup.select_one('a.content-pane-performer.model, a[href*="/model/profile/"]')
    model_url = ""
    if performer:
        if not rec["actress_name"]:
            rec["actress_name"] = _clean_text(performer.get_text(" ", strip=True))
        if performer.get("href"):
            model_url = urljoin(page_url, performer["href"])
    elif entry.get("actress_href") and "/model/profile/" in entry["actress_href"]:
        model_url = urljoin(page_url, entry["actress_href"])

    tags = [
        _clean_text(a.get_text(" ", strip=True))
        for a in soup.select('a[href*="/tag/"], .tags a')
        if _clean_text(a.get_text(" ", strip=True)).lower() != "tags"
    ]
    rec["category"] = _pick_single_category(tags, ld=ld, soup=soup)

    vjs_video = soup.select_one("video.vjs-tech")
    poster = (vjs_video.get("poster") or "").strip() if vjs_video else ""
    if not poster:
        poster = _extract_bg_image_url(soup.select_one(".vjs-poster"), page_url)
    if not poster:
        og_img = soup.find("meta", property="og:image") or soup.find("meta", attrs={"name": "twitter:image"})
        poster = (og_img.get("content") or "").strip() if og_img else ""
    if poster and not poster.lower().startswith("data:"):
        rec["video_thumbnail_url"] = urljoin(page_url, poster)

    if not rec["video_preview_url"]:
        video_el = vjs_video or soup.select_one("video")
        best_src = ""
        best_res = -1
        if video_el:
            for src_el in video_el.select("source[src]"):
                s = (src_el.get("src") or "").strip()
                if not s:
                    continue
                try:
                    res_num = int(src_el.get("res") or 0)
                except ValueError:
                    res_num = 0
                if res_num >= best_res:
                    best_res = res_num
                    best_src = urljoin(page_url, s)
            if not best_src:
                raw_v = (video_el.get("src") or video_el.get("data-src") or "").strip()
                if raw_v:
                    best_src = urljoin(page_url, raw_v)
        if best_src:
            rec["video_preview_url"] = best_src

    inline_pic = _img_src(soup.select_one('img.model-profile-pic, img[alt^="Profile photo of"], img[src*="/models/"]'))
    if inline_pic:
        rec["profile_image_url"] = urljoin(page_url, inline_pic)
    elif model_url and _is_placeholder_image(rec.get("profile_image_url")):
        client = session or requests
        try:
            mr = client.get(model_url, headers=HEADERS, timeout=12)
            if mr.ok:
                msoup = BeautifulSoup(mr.text, "lxml")
                pic_src = _img_src(msoup.select_one('img.model-profile-pic, img[alt^="Profile photo of"], img[src*="/models/"]'))
                if pic_src:
                    rec["profile_image_url"] = urljoin(mr.url, pic_src)
        except Exception:
            pass

    rec["studio_name"] = rec.get("studio_name") or extract_studio_name(page_url)
    return rec


def _upgrade_watchporn_avatar(url: str) -> str:
    raw = str(url or "").strip()
    if not raw:
        return ""
    return re.sub(r"_w96\.webp(\?.*)?$", r"_w240.webp\1", raw, flags=re.I)


def _extract_watchporn_studio(soup: BeautifulSoup, page_url: str) -> str:
    studio_link = soup.select_one('.wp-studio[href*="/sites/"]')
    if studio_link and studio_link.get("href"):
        parts = [p for p in urlparse(studio_link["href"]).path.split("/") if p]
        if len(parts) >= 2 and parts[0].lower() == "sites":
            return re.sub(r"[^a-z0-9]+", "", parts[1].lower())
    studio_b = soup.select_one(".wp-studio b, .wp-studio__t b")
    if studio_b:
        name = re.sub(r"[^a-z0-9]+", "", _clean_text(studio_b.get_text(" ", strip=True)).lower())
        if name:
            return name
    return extract_studio_name(page_url)


def _extract_watchporn_cards(base_url: str, soup: BeautifulSoup, url_filter: str = "") -> list[dict]:
    """Parse KVS wp-card listings (e.g., watchporn.to/sites/brattysis/)."""
    filters = [f.strip().lower() for f in url_filter.split(",") if f.strip()]
    results: list[dict] = []
    seen: set[str] = set()

    for card in soup.select("div.wp-card"):
        link = card.select_one('a.wp-card__link[href*="/video/"], a[href*="/video/"]')
        if not link:
            continue
        page_url = urljoin(base_url, link["href"])
        if page_url in seen:
            continue
        if filters and not any(f in page_url.lower() for f in filters):
            continue
        seen.add(page_url)

        title_el = card.select_one("a.wp-ctitle")
        title = _clean_text((title_el.get_text(" ", strip=True) if title_el else "") or link.get("title") or "")

        img = card.select_one("img.thumb, img[data-preview], img")
        preview_raw = (img.get("data-preview") or "").strip() if img else ""
        preview_url = urljoin(base_url, preview_raw) if preview_raw else ""
        raw_thumb = _img_src(img)
        thumb_url = urljoin(base_url, raw_thumb) if raw_thumb else ""

        actor_a = card.select_one('.wp-perf a[href*="/models/"]')
        actress_name = _clean_text(actor_a.get_text(" ", strip=True)) if actor_a else ""
        actress_href = urljoin(base_url, actor_a["href"]) if actor_a and actor_a.get("href") else ""

        avatar_el = card.select_one('img.wp-av[src*="/models/"]')
        profile_url = _upgrade_watchporn_avatar(urljoin(base_url, _img_src(avatar_el))) if avatar_el and _img_src(avatar_el) else ""

        site_slug = ""
        path_parts = [p for p in urlparse(base_url).path.split("/") if p]
        if len(path_parts) >= 2 and path_parts[0].lower() == "sites":
            site_slug = re.sub(r"[^a-z0-9]+", "", path_parts[1].lower())

        results.append(
            {
                "record": _make_record(
                    studio_name=site_slug,
                    actress_name=actress_name,
                    profile_image_url=profile_url,
                    video_thumbnail_url=thumb_url,
                    video_title=title,
                    video_page_url=page_url,
                    video_preview_url=preview_url,
                ),
                "actress_href": actress_href,
            }
        )

    return results


def _enrich_watchporn_detail(entry: dict, html_text: str, page_url: str, session: requests.Session | None = None) -> dict:
    soup = BeautifulSoup(html_text, "lxml")
    rec = dict(entry["record"])
    ld = _parse_ld_json_video(soup)

    vi = soup.select_one(".wp-vi") or soup
    model_url = entry.get("actress_href") or ""
    if not rec["actress_name"]:
        for a in vi.select('a[href*="/models/"]'):
            href = (a.get("href") or "").strip()
            txt = _clean_text(a.get_text(" ", strip=True))
            if not txt or txt.lower() in ("pornstars", "models", "all →"):
                continue
            if re.search(r"/models/[^/]+/?$", urlparse(href).path):
                rec["actress_name"] = txt
                if not model_url:
                    model_url = urljoin(page_url, href)
                break

    if not rec["video_title"]:
        h1 = soup.select_one("h1.wp-vi__title, h1")
        raw_title = _clean_text(h1.get_text(" ", strip=True) if h1 else (soup.title.string if soup.title and soup.title.string else ""))
        if rec["actress_name"] and raw_title.lower().startswith(rec["actress_name"].lower() + " - "):
            raw_title = raw_title[len(rec["actress_name"]) + 3 :].strip()
        rec["video_title"] = raw_title

    cat_texts = [
        _clean_text(a.get_text(" ", strip=True))
        for a in vi.select('a[href*="/categories/"]')
        if _clean_text(a.get_text(" ", strip=True)).lower() not in ("categories", "all →")
    ]
    if not cat_texts:
        cat_texts = [
            _clean_text(a.get_text(" ", strip=True)).lstrip("#")
            for a in vi.select('.wp-tags a[href*="/tags/"], a[href*="/tags/"]')
        ]
    rec["category"] = _pick_single_category(cat_texts, ld=ld, soup=soup)

    og_img = soup.find("meta", property="og:image") or soup.find("meta", attrs={"name": "twitter:image"})
    if og_img and og_img.get("content") and "/logo" not in og_img["content"].lower():
        rec["video_thumbnail_url"] = urljoin(page_url, og_img["content"].strip())

    # If saving directly from a watch page without a card preview hint, only match this video's ID.
    if not rec["video_preview_url"]:
        vid_match = re.search(r"/video/(\d+)/", urlparse(page_url).path)
        if vid_match:
            vid_id = vid_match.group(1)
            for el in soup.select("[data-preview]"):
                dp = (el.get("data-preview") or "").strip()
                if f"/{vid_id}_preview.mp4" in dp:
                    rec["video_preview_url"] = urljoin(page_url, dp)
                    break

    if model_url and _is_placeholder_image(rec.get("profile_image_url")):
        client = session or requests
        try:
            mr = client.get(model_url, headers=HEADERS, timeout=12)
            if mr.ok:
                msoup = BeautifulSoup(mr.text, "lxml")
                target_alt = rec["actress_name"].lower()
                for im in msoup.select('img[src*="/models/"]'):
                    alt = _clean_text(im.get("alt") or "").lower()
                    if target_alt and alt == target_alt:
                        src = _img_src(im)
                        if src:
                            rec["profile_image_url"] = _upgrade_watchporn_avatar(urljoin(mr.url, src))
                            break
        except Exception:
            pass

    # Upgrade low-res watchporn.to model avatars (max 240px) with crisp 840px psmcdn portraits when available.
    slug = _slugify(rec.get("actress_name", ""))
    if slug and (
        _is_placeholder_image(rec.get("profile_image_url"))
        or re.search(r"watchporn\.to/contents/models/\d+/s\d+_w(?:96|240)\.webp", rec.get("profile_image_url") or "", re.I)
    ):
        hd_profile = _find_psmcdn_profile_image(slug, session or requests)
        if hd_profile:
            rec["profile_image_url"] = hd_profile

    rec["studio_name"] = _extract_watchporn_studio(soup, page_url) or rec.get("studio_name") or extract_studio_name(page_url)
    return rec


def extract_from_html(url: str, html_text: str | None = None, session: requests.Session | None = None) -> list[dict]:
    if html_text is None:
        client = session or requests
        resp = client.get(url, headers=HEADERS, timeout=20)
        resp.raise_for_status()
        html_text = resp.text

    soup = BeautifulSoup(html_text, "lxml")

    # Site-specific fast path for Project1 / MyPervyFamily listing pages
    p1_cards = _extract_project1_cards(url, soup)
    if p1_cards:
        return [entry["record"] for entry in p1_cards]

    # Site-specific fast path for WordPress video-elements listing pages (e.g., mysislovesme.com)
    wp_cards = _extract_wp_video_cards(url, soup)
    if wp_cards:
        return [entry["record"] for entry in wp_cards]

    # Site-specific fast path for TeamSkeet /verify/movies/ listing pages
    ts_cards = _extract_teamskeet_verify_cards(url, soup)
    if ts_cards:
        return [entry["record"] for entry in ts_cards]

    # Site-specific fast path for EdgeCMS / Nubiles listing pages (e.g., brattysis.com/video/recent)
    edge_cards = _extract_edgecms_cards(url, soup)
    if edge_cards:
        return [entry["record"] for entry in edge_cards]

    # Site-specific fast path for KVS wp-card listings (e.g., watchporn.to/sites/brattysis/)
    wp_kvs_cards = _extract_watchporn_cards(url, soup)
    if wp_kvs_cards:
        return [entry["record"] for entry in wp_kvs_cards]

    # Single Project1 video detail page
    if soup.select_one('[data-detail-title="true"]') or soup.select_one("div.tag-section a.tag-link"):
        rec = _enrich_project1_detail(
            {"record": _make_record(video_page_url=url), "actress_href": ""},
            html_text,
            url,
        )
        if rec["video_preview_url"] or rec["video_title"]:
            return [rec]

    # Single WordPress video-elements detail page
    if soup.select_one("a.cast-pill--f") or soup.select_one(".single-keywords-nav") or soup.select_one(".nv5-shell[data-nv5]"):
        rec = _enrich_wp_detail({"record": _make_record(video_page_url=url)}, html_text, url, session=session)
        if rec["video_preview_url"] or rec["video_title"]:
            return [rec]

    # Single TeamSkeet /verify/movies/ detail page
    if soup.select_one("a.cast-card") or "/verify/movies/" in url.lower():
        rec = _enrich_teamskeet_verify_detail({"record": _make_record(video_page_url=url)}, html_text, url)
        if rec["video_title"] or rec["actress_name"]:
            return [rec]

    # Single EdgeCMS / Nubiles detail page (e.g., brattysis.com/video/watch/...)
    if soup.select_one("video.vjs-tech") or soup.select_one('a.content-pane-performer.model') or "/video/watch/" in url.lower():
        rec = _enrich_edgecms_detail({"record": _make_record(video_page_url=url)}, html_text, url, session=session)
        if rec["video_title"] or rec["video_preview_url"]:
            return [rec]

    # Single KVS wp-vi detail page (e.g., watchporn.to/video/176990/...)
    if soup.select_one(".wp-vi") or ("watchporn.to" in urlparse(url).netloc.lower() and "/video/" in url.lower()):
        rec = _enrich_watchporn_detail({"record": _make_record(video_page_url=url)}, html_text, url, session=session)
        if rec["video_title"] or rec["video_preview_url"]:
            return [rec]

    page_title = _clean_text(soup.title.string if soup.title and soup.title.string else "")
    og_image_el = soup.find("meta", property="og:image")
    page_thumb = og_image_el.get("content", "") if og_image_el else ""
    items: list[dict] = []
    seen: set[str] = set()

    # Extract a single short category if available on generic pages; else Uncategorized
    ld_generic = _parse_ld_json_video(soup)
    page_category = _pick_single_category([], ld=ld_generic, soup=soup)
    # 1. Meta tags (og:video, twitter:player:stream)
    for meta in soup.find_all("meta"):
        prop = (meta.get("property") or meta.get("name") or "").lower()
        if prop in ("og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream"):
            content = meta.get("content")
            if content:
                _add_generic_item(items, seen, page_title, content, url, page_title, page_thumb, url, page_category)

    # 2. <video> and <source> tags
    for video in soup.find_all("video"):
        title = video.get("title") or video.get("aria-label") or video.get("data-title") or ""
        poster = video.get("poster") or page_thumb
        for attr in ("src", "data-src", "data-video-src"):
            val = video.get(attr)
            if val:
                _add_generic_item(items, seen, title or page_title, val, url, page_title, poster, url, page_category)
        for source in video.find_all("source"):
            s_val = source.get("src") or source.get("data-src")
            if s_val:
                s_title = source.get("title") or title or page_title
                _add_generic_item(items, seen, s_title, s_val, url, page_title, poster, url, page_category)

    # Standalone <source> tags outside <video>
    for source in soup.find_all("source"):
        s_type = (source.get("type") or "").lower()
        s_val = source.get("src") or source.get("data-src")
        if s_val and (s_type.startswith("video/") or _is_video_file_url(s_val)):
            _add_generic_item(items, seen, source.get("title") or page_title, s_val, url, page_title, page_thumb, url, page_category)

    # 3. <iframe> embeds
    for iframe in soup.find_all("iframe"):
        src = iframe.get("src") or iframe.get("data-src")
        if not src:
            continue
        full_src = urljoin(url, src)
        if _is_video_file_url(full_src) or _is_embed_or_video_page(full_src) or "embed" in full_src.lower():
            title = iframe.get("title") or iframe.get("aria-label") or page_title
            _add_generic_item(items, seen, title, full_src, url, page_title, page_thumb, url, page_category)

    # 4. <a> links to direct video files or known video pages
    for link in soup.find_all("a", href=True):
        href = link["href"]
        full_href = urljoin(url, href)
        img = link.find("img")
        thumb = img.get("src", "") if img else page_thumb
        if _is_video_file_url(full_href) or _is_embed_or_video_page(full_href):
            title = link.get_text(" ", strip=True) or link.get("title") or link.get("aria-label") or ""
            if not title and img:
                title = img.get("alt") or img.get("title") or ""
            _add_generic_item(items, seen, title or page_title, full_href, url, page_title, thumb, url, page_category)

    # 5. Raw regex scan for direct video URLs inside scripts / inline JSON
    normalized_html = html_text.replace("\\/", "/")
    for match in RAW_URL_REGEX.findall(normalized_html):
        _add_generic_item(items, seen, page_title, match, url, page_title, page_thumb, url, page_category)

    return items


def extract_by_crawling(url: str, max_pages: int = 20, url_filter: str = "") -> tuple[list[dict], dict]:
    session = requests.Session()
    resp = session.get(url, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    listing_html = resp.text
    soup = BeautifulSoup(listing_html, "lxml")

    # Project1 / MyPervyFamily structured crawl: keeps card preview URL & enriches each detail page
    p1_cards = _extract_project1_cards(resp.url, soup, url_filter=url_filter)
    if p1_cards:
        items: list[dict] = []
        pages_scanned = 1
        for entry in p1_cards[:max_pages]:
            detail_url = entry["record"]["video_page_url"]
            try:
                page_resp = session.get(detail_url, headers=HEADERS, timeout=15)
                page_resp.raise_for_status()
                pages_scanned += 1
                items.append(_enrich_project1_detail(entry, page_resp.text, page_resp.url))
            except Exception:
                items.append(entry["record"])
        return items, {"pages_scanned": pages_scanned, "candidate_links": len(p1_cards)}

    # WordPress video-elements crawl (e.g., mysislovesme.com)
    wp_cards = _extract_wp_video_cards(resp.url, soup, url_filter=url_filter)
    if wp_cards:
        items = []
        pages_scanned = 1
        for entry in wp_cards[:max_pages]:
            detail_url = entry["record"]["video_page_url"]
            try:
                page_resp = session.get(detail_url, headers=HEADERS, timeout=15)
                page_resp.raise_for_status()
                pages_scanned += 1
                items.append(_enrich_from_sister_sites(_enrich_wp_detail(entry, page_resp.text, page_resp.url, session=session), session))
            except Exception:
                items.append(finalize_record(entry["record"]))
        return items, {"pages_scanned": pages_scanned, "candidate_links": len(wp_cards)}

    # TeamSkeet /verify/movies/ crawl (sislovesme, pervmom, dadcrush)
    ts_cards = _extract_teamskeet_verify_cards(resp.url, soup, url_filter=url_filter)
    if ts_cards:
        items = []
        pages_scanned = 1
        for entry in ts_cards[:max_pages]:
            detail_url = entry["record"]["video_page_url"]
            try:
                page_resp = session.get(detail_url, headers=HEADERS, timeout=15)
                page_resp.raise_for_status()
                pages_scanned += 1
                items.append(_enrich_from_sister_sites(_enrich_teamskeet_verify_detail(entry, page_resp.text, page_resp.url), session))
            except Exception:
                items.append(finalize_record(entry["record"]))
        return items, {"pages_scanned": pages_scanned, "candidate_links": len(ts_cards)}

    # EdgeCMS / Nubiles crawl (e.g., brattysis.com/video/recent)
    edge_cards = _extract_edgecms_cards(resp.url, soup, url_filter=url_filter)
    if edge_cards:
        items = []
        pages_scanned = 1
        for entry in edge_cards[:max_pages]:
            detail_url = entry["record"]["video_page_url"]
            try:
                page_resp = session.get(detail_url, headers=HEADERS, timeout=15)
                page_resp.raise_for_status()
                pages_scanned += 1
                items.append(finalize_record(_enrich_edgecms_detail(entry, page_resp.text, page_resp.url, session=session)))
            except Exception:
                items.append(finalize_record(entry["record"]))
        return items, {"pages_scanned": pages_scanned, "candidate_links": len(edge_cards)}

    # KVS wp-card crawl (e.g., watchporn.to/sites/brattysis/)
    wp_kvs_cards = _extract_watchporn_cards(resp.url, soup, url_filter=url_filter)
    if wp_kvs_cards:
        items = []
        pages_scanned = 1
        for entry in wp_kvs_cards[:max_pages]:
            detail_url = entry["record"]["video_page_url"]
            try:
                page_resp = session.get(detail_url, headers=HEADERS, timeout=15)
                page_resp.raise_for_status()
                pages_scanned += 1
                items.append(finalize_record(_enrich_watchporn_detail(entry, page_resp.text, page_resp.url, session=session)))
            except Exception:
                items.append(finalize_record(entry["record"]))
        return items, {"pages_scanned": pages_scanned, "candidate_links": len(wp_kvs_cards)}

    items = []
    seen: set[str] = set()
    _merge_unique(items, seen, extract_from_html(resp.url, listing_html))

    candidates = _collect_candidate_links(resp.url, soup, url_filter=url_filter)
    pages_scanned = 1
    for link in candidates[:max_pages]:
        try:
            page_resp = session.get(link, headers=HEADERS, timeout=15)
            page_resp.raise_for_status()
            pages_scanned += 1
            _merge_unique(items, seen, extract_from_html(page_resp.url, page_resp.text))
        except Exception:
            continue

    return items, {"pages_scanned": pages_scanned, "candidate_links": len(candidates)}


def extract_with_browser(url: str, max_pages: int = 20, url_filter: str = "") -> tuple[list[dict], dict]:
    from playwright.sync_api import sync_playwright

    items: list[dict] = []
    seen: set[str] = set()
    page_streams: list[str] = []

    def _on_response(response):
        try:
            res_url = response.url
            lower_path = urlparse(res_url).path.lower()
            if lower_path.endswith((".ts", ".m4s")):
                return
            ctype = (response.headers.get("content-type") or "").lower()
            is_video_stream = (
                _is_video_file_url(res_url)
                or ctype.startswith("video/")
                or "mpegurl" in ctype
                or "dash+xml" in ctype
            )
            if is_video_stream:
                page_streams.append(res_url)
        except Exception:
            pass

    def _flush_page(page_url: str, page_title: str, page_html: str) -> None:
        _merge_unique(items, seen, extract_from_html(page_url, page_html))
        for stream_url in page_streams:
            _add_generic_item(items, seen, page_title, stream_url, page_url, page_title, "", page_url)
        page_streams.clear()

    pages_scanned = 0
    candidate_count = 0

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(user_agent=HEADERS["User-Agent"])
        page = context.new_page()
        page.on("response", _on_response)

        try:
            page_streams.clear()
            page.goto(url, wait_until="domcontentloaded", timeout=25000)
            page.wait_for_timeout(2000)
            pages_scanned += 1
            listing_html = page.content()
            soup = BeautifulSoup(listing_html, "lxml")

            p1_cards = _extract_project1_cards(page.url, soup, url_filter=url_filter)
            if p1_cards:
                candidate_count = len(p1_cards)
                for entry in p1_cards[:max_pages]:
                    detail_url = entry["record"]["video_page_url"]
                    try:
                        page_streams.clear()
                        page.goto(detail_url, wait_until="domcontentloaded", timeout=20000)
                        page.wait_for_timeout(1000)
                        pages_scanned += 1
                        items.append(_enrich_project1_detail(entry, page.content(), page.url))
                    except Exception:
                        items.append(entry["record"])
            else:
                _flush_page(page.url, _clean_text(page.title()), listing_html)
                candidates = _collect_candidate_links(page.url, soup, url_filter=url_filter)
                candidate_count = len(candidates)

                for link in candidates[:max_pages]:
                    try:
                        page_streams.clear()
                        page.goto(link, wait_until="domcontentloaded", timeout=20000)
                        page.wait_for_timeout(1500)
                        pages_scanned += 1
                        _flush_page(page.url, _clean_text(page.title()), page.content())
                    except Exception:
                        page_streams.clear()
                        continue
        finally:
            browser.close()

    return items, {"pages_scanned": pages_scanned, "candidate_links": candidate_count}


def extract_with_ytdlp(url: str) -> list[dict]:
    import yt_dlp

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "ignoreerrors": True,
    }
    items: list[dict] = []
    seen: set[str] = set()

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info:
        return items

    entries = info.get("entries") if isinstance(info, dict) and "entries" in info else [info]
    for entry in entries or []:
        if not entry:
            continue
        vid_url = entry.get("webpage_url") or entry.get("url")
        if not vid_url:
            continue
        if not vid_url.startswith(("http://", "https://")):
            vid_url = urljoin(url, vid_url)
        if vid_url in seen:
            continue
        seen.add(vid_url)
        title = _clean_text(entry.get("title")) or _fallback_title(vid_url)
        thumb = ""
        if isinstance(entry.get("thumbnail"), str):
            thumb = entry["thumbnail"]
        elif isinstance(entry.get("thumbnails"), list) and entry["thumbnails"]:
            thumb = entry["thumbnails"][-1].get("url", "")
        items.append(
            _make_record(
                video_thumbnail_url=thumb,
                video_title=title,
                video_page_url=vid_url,
                video_preview_url=vid_url,
            )
        )

    return items


def extract_single_video(url: str, hint: dict | None = None) -> dict:
    """Extract all 9 CSV fields for a single selected video page, preserving card hints."""
    clean_url = validate_url(url)
    hint = hint or {}

    base_record = _make_record(
        actress_name=str(hint.get("actress_name", "") or ""),
        category=str(hint.get("category", "") or DEFAULT_CATEGORY),
        profile_image_url=str(hint.get("profile_image_url", "") or ""),
        video_thumbnail_url=str(hint.get("video_thumbnail_url", "") or ""),
        video_title=str(hint.get("video_title", "") or ""),
        video_page_url=clean_url,
        video_preview_url=str(hint.get("video_preview_url", "") or ""),
        more_images=str(hint.get("more_images", "") or ""),
    )

    resp = requests.get(clean_url, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")

    if soup.select_one('[data-detail-title="true"]') or soup.select_one("div.tag-section a.tag-link"):
        entry = {
            "record": base_record,
            "actress_href": str(hint.get("actress_href", "") or ""),
        }
        return _attach_more_images(_enrich_project1_detail(entry, resp.text, resp.url))

    if soup.select_one("a.cast-pill--f") or soup.select_one(".single-keywords-nav") or soup.select_one(".nv5-shell[data-nv5]"):
        return _attach_more_images(_enrich_from_sister_sites(_enrich_wp_detail({"record": base_record}, resp.text, resp.url)))

    if soup.select_one("a.cast-card") or "/verify/movies/" in resp.url.lower():
        return _attach_more_images(_enrich_from_sister_sites(_enrich_teamskeet_verify_detail({"record": base_record}, resp.text, resp.url)))

    if soup.select_one("video.vjs-tech") or soup.select_one("a.content-pane-performer.model") or "/video/watch/" in resp.url.lower():
        return _attach_more_images(finalize_record(_enrich_edgecms_detail({"record": base_record}, resp.text, resp.url)))

    found = extract_from_html(resp.url, resp.text)
    if found:
        item = dict(found[0])
        for key in CSV_FIELDS:
            if not item.get(key) and base_record.get(key):
                item[key] = base_record[key]
        item["video_page_url"] = item.get("video_page_url") or clean_url
        item["category"] = _normalize_category(item.get("category"))
        return _attach_more_images(item)

    return _attach_more_images(base_record)


def extract_videos(
    url: str,
    mode: str = "html",
    max_pages: int = 20,
    url_filter: str = "",
) -> tuple[str, list[dict], dict]:
    clean_url = validate_url(url)
    max_pages = max(1, min(int(max_pages or 20), 100))

    if mode == "ytdlp":
        return clean_url, _attach_more_images_to_all(extract_with_ytdlp(clean_url)), {}
    if mode == "crawl":
        items, stats = extract_by_crawling(clean_url, max_pages=max_pages, url_filter=url_filter)
        return clean_url, _attach_more_images_to_all(items), stats
    if mode == "browser":
        items, stats = extract_with_browser(clean_url, max_pages=max_pages, url_filter=url_filter)
        return clean_url, _attach_more_images_to_all(items), stats
    return clean_url, _attach_more_images_to_all(extract_from_html(clean_url)), {"pages_scanned": 1}
