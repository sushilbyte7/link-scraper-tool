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
    "Step-Mom",
    "Stepmom",
    "Step-Aunt",
    "Step-Daughter",
    "Step-Dad",
    "MILF",
    "Mature",
    "Couples Fantasies",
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
    "actress_name",
    "category",
    "movie_title",
    "profile_image_url",
    "video_thumbnail_url",
    "video_title",
    "video_page_url",
    "video_preview_url",
]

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
    movie_title: str = "",
    profile_image_url: str = "",
    video_thumbnail_url: str = "",
    video_title: str = "",
    video_page_url: str = "",
    video_preview_url: str = "",
) -> dict:
    return {
        "actress_name": _clean_text(actress_name),
        "category": _normalize_category(category),
        "movie_title": _clean_text(movie_title),
        "profile_image_url": (profile_image_url or "").strip(),
        "video_thumbnail_url": (video_thumbnail_url or "").strip(),
        "video_title": _clean_text(video_title),
        "video_page_url": (video_page_url or "").strip(),
        "video_preview_url": (video_preview_url or "").strip(),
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


def _parse_ld_json_video(soup: BeautifulSoup) -> dict:
    for script in soup.find_all("script", type="application/ld+json"):
        raw = script.string or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except (ValueError, TypeError):
            continue
        candidates = data if isinstance(data, list) else [data]
        for obj in candidates:
            if isinstance(obj, dict) and obj.get("@type") == "VideoObject":
                return obj
    return {}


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
        thumb_url = img.get("src", "").strip() if img else ""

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

    # movie_title (collection/movie/series link if present on the page)
    movie_a = soup.select_one(
        '[class*="collection"] a[href*="/movie/"], '
        '[class*="collection"] a[href*="/collection/"], '
        '[class*="collection"] a[href*="/series/"], '
        '[class*="collection"] a[href*="/dvd/"]'
    )
    if movie_a:
        rec["movie_title"] = _clean_text(movie_a.get_text(" ", strip=True))
    elif isinstance(ld.get("partOfSeries"), dict) and ld["partOfSeries"].get("name"):
        rec["movie_title"] = _clean_text(str(ld["partOfSeries"]["name"]))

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

    # Single Project1 video detail page
    if soup.select_one('[data-detail-title="true"]') or soup.select_one("div.tag-section a.tag-link"):
        rec = _enrich_project1_detail(
            {"record": _make_record(video_page_url=url), "actress_href": ""},
            html_text,
            url,
        )
        if rec["video_preview_url"] or rec["video_title"]:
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
    """Extract all 8 CSV fields for a single selected video page, preserving card hints."""
    clean_url = validate_url(url)
    hint = hint or {}

    base_record = _make_record(
        actress_name=str(hint.get("actress_name", "") or ""),
        category=str(hint.get("category", "") or DEFAULT_CATEGORY),
        movie_title=str(hint.get("movie_title", "") or ""),
        profile_image_url=str(hint.get("profile_image_url", "") or ""),
        video_thumbnail_url=str(hint.get("video_thumbnail_url", "") or ""),
        video_title=str(hint.get("video_title", "") or ""),
        video_page_url=clean_url,
        video_preview_url=str(hint.get("video_preview_url", "") or ""),
    )

    resp = requests.get(clean_url, headers=HEADERS, timeout=20)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "lxml")

    if soup.select_one('[data-detail-title="true"]') or soup.select_one("div.tag-section a.tag-link"):
        entry = {
            "record": base_record,
            "actress_href": str(hint.get("actress_href", "") or ""),
        }
        return _enrich_project1_detail(entry, resp.text, resp.url)

    found = extract_from_html(resp.url, resp.text)
    if found:
        item = dict(found[0])
        for key in CSV_FIELDS:
            if not item.get(key) and base_record.get(key):
                item[key] = base_record[key]
        item["video_page_url"] = item.get("video_page_url") or clean_url
        item["category"] = _normalize_category(item.get("category"))
        return item

    return base_record


def extract_videos(
    url: str,
    mode: str = "html",
    max_pages: int = 20,
    url_filter: str = "",
) -> tuple[str, list[dict], dict]:
    clean_url = validate_url(url)
    max_pages = max(1, min(int(max_pages or 20), 100))

    if mode == "ytdlp":
        return clean_url, extract_with_ytdlp(clean_url), {}
    if mode == "crawl":
        items, stats = extract_by_crawling(clean_url, max_pages=max_pages, url_filter=url_filter)
        return clean_url, items, stats
    if mode == "browser":
        items, stats = extract_with_browser(clean_url, max_pages=max_pages, url_filter=url_filter)
        return clean_url, items, stats
    return clean_url, extract_from_html(clean_url), {"pages_scanned": 1}
