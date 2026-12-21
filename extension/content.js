(() => {
  if (window.__videoLinkPickerLoaded) return;
  window.__videoLinkPickerLoaded = true;

  // Never inject inside the local Video Link Extractor dashboard itself.
  if (location.hostname === "127.0.0.1" && location.port === "5000") return;

  const MAX_CATEGORY_LEN = 80;
  const DEFAULT_CATEGORY = "Uncategorized";
  const STORAGE_KEY = "vlp_selected_videos";
  const PICKER_KEY = "vlp_picker_on";

  const CSV_FIELDS = [
    "studio_name",
    "actress_name",
    "category",
    "profile_image_url",
    "video_thumbnail_url",
    "video_title",
    "video_page_url",
    "video_preview_url",
  ];

  const WP_TO_VERIFY = {
    "mysislovesme.com": "https://www.sislovesme.com",
    "mypervmom.com": "https://www.pervmom.com",
    "mydadcrush.com": "https://www.dadcrush.com",
  };

  const VERIFY_TO_WP = {
    "sislovesme.com": "https://mysislovesme.com",
    "pervmom.com": "https://mypervmom.com",
    "dadcrush.com": "https://mydadcrush.com",
  };

  const SECOND_LEVEL_TLDS = new Set(["co", "com", "net", "org", "gov", "edu", "ac"]);

  function extractStudioName(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    try {
      const host = new URL(raw).hostname.toLowerCase().replace(/^(www|m)\./, "");
      if (!host || /^[\d.]+$/.test(host) || host.includes(":")) return host;
      const parts = host.split(".").filter(Boolean);
      if (parts.length <= 1) return host;
      if (parts.length >= 3 && SECOND_LEVEL_TLDS.has(parts[parts.length - 2]) && parts[parts.length - 1].length === 2) {
        return parts[parts.length - 3];
      }
      return parts[parts.length - 2];
    } catch {
      return "";
    }
  }

  const PREFERRED_CATEGORIES = [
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
  ];

  const VIDEO_EXT_RE = /\.(mp4|webm|m3u8|mpd|mov|mkv|m4v|avi|flv|ogv)(?:$|[?#])/i;
  const RAW_URL_RE = /https?:\/\/[^\s"'<>\\)\]]+?\.(?:mp4|webm|m3u8|mpd|mov|mkv|m4v|ogv)(?:\?[^\s"'<>\\)\]]*)?/i;

  const HOST_ID = "vlp-floating-widget-host";
  // Remove any stale widget left behind after an extension reload.
  const staleHost = document.getElementById(HOST_ID);
  if (staleHost) staleHost.remove();

  let pickerOn = false;
  let hoveredEl = null;
  let minimized = false;
  let hidden = false;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText =
    "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;";
  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      .panel {
        width: 268px;
        background: rgba(15, 23, 42, 0.96);
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
        font-size: 12px;
        overflow: hidden;
        user-select: none;
        backdrop-filter: blur(8px);
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 10px;
        background: #1e293b;
        cursor: move;
        font-weight: 600;
      }
      .title {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        background: #64748b;
      }
      .dot.on {
        background: #22c55e;
        box-shadow: 0 0 8px #22c55e;
      }
      .hdr-btns {
        display: flex;
        gap: 4px;
      }
      .icon-btn {
        background: transparent;
        border: none;
        color: #cbd5e1;
        font-size: 15px;
        line-height: 1;
        padding: 2px 5px;
        cursor: pointer;
        border-radius: 4px;
      }
      .icon-btn:hover {
        background: #334155;
        color: #fff;
      }
      .body {
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .body.collapsed {
        display: none;
      }
      .pick-btn {
        width: 100%;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid #475569;
        background: #1e293b;
        color: #f8fafc;
        font-weight: 600;
        font-size: 12.5px;
        cursor: pointer;
      }
      .pick-btn.on {
        background: #16a34a;
        border-color: #22c55e;
        color: #fff;
      }
      .meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        color: #cbd5e1;
        font-size: 11.5px;
      }
      .count-badge {
        background: #334155;
        color: #fff;
        padding: 2px 7px;
        border-radius: 999px;
        font-weight: 600;
      }
      .actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }
      .btn {
        padding: 6px 8px;
        border-radius: 7px;
        border: 1px solid #475569;
        background: #0f172a;
        color: #e2e8f0;
        font-size: 11.5px;
        cursor: pointer;
      }
      .btn:hover {
        background: #1e293b;
      }
      .btn.primary {
        background: #2563eb;
        border-color: #3b82f6;
        color: #fff;
      }
      .btn.full {
        grid-column: span 2;
      }
      .status {
        font-size: 11px;
        line-height: 1.35;
        color: #cbd5e1;
        word-break: break-word;
        min-height: 15px;
      }
      .status.ok { color: #86efac; }
      .status.warn { color: #fde68a; }
      .status.err { color: #fca5a5; }
    </style>
    <div class="panel" id="panel">
      <div class="header" id="drag-handle">
        <div class="title">
          <span class="dot" id="dot"></span>
          <span>Video Picker CSV</span>
        </div>
        <div class="hdr-btns">
          <button class="icon-btn" id="min-btn" title="Minimize">–</button>
          <button class="icon-btn" id="close-btn" title="Hide (click extension icon to show)">×</button>
        </div>
      </div>
      <div class="body" id="body">
        <button class="pick-btn" id="pick-btn">Picker: OFF (Alt+P)</button>
        <div class="meta">
          <span>Saved (Standalone)</span>
          <span class="count-badge" id="count">0</span>
        </div>
        <div class="actions">
          <button class="btn full" id="page-btn">+ Add Current Page</button>
          <button class="btn primary" id="dl-btn">Download CSV</button>
          <button class="btn" id="clear-btn">Clear</button>
        </div>
        <div class="status" id="status">Ready. No server needed.</div>
      </div>
    </div>
  `;

  document.documentElement.appendChild(host);

  const dragHandle = shadow.getElementById("drag-handle");
  const bodyEl = shadow.getElementById("body");
  const dotEl = shadow.getElementById("dot");
  const minBtn = shadow.getElementById("min-btn");
  const closeBtn = shadow.getElementById("close-btn");
  const pickBtn = shadow.getElementById("pick-btn");
  const countEl = shadow.getElementById("count");
  const pageBtn = shadow.getElementById("page-btn");
  const dlBtn = shadow.getElementById("dl-btn");
  const clearBtn = shadow.getElementById("clear-btn");
  const statusEl = shadow.getElementById("status");

  function cleanText(text) {
    return String(text ?? "").replace(/\s+/g, " ").trim();
  }

  function absUrl(raw, base = location.href) {
    if (!raw) return "";
    const trimmed = String(raw).trim();
    if (!trimmed || /^(data:|blob:|javascript:|#)/i.test(trimmed)) return "";
    try {
      const resolved = new URL(trimmed, base).href;
      return /^https?:\/\//i.test(resolved) ? resolved : "";
    } catch {
      return "";
    }
  }

  function normalizeCategory(value) {
    const text = cleanText(value);
    if (!text || text.includes(",") || text.includes(";") || text.length > MAX_CATEGORY_LEN) {
      return DEFAULT_CATEGORY;
    }
    return text;
  }

  function pickSingleCategory(tags, ld = null, doc = null) {
    if (ld && typeof ld === "object") {
      const genre = ld.genre;
      if (typeof genre === "string") {
        const norm = normalizeCategory(genre);
        if (norm !== DEFAULT_CATEGORY) return norm;
      } else if (Array.isArray(genre) && genre.length) {
        const norm = normalizeCategory(String(genre[0]));
        if (norm !== DEFAULT_CATEGORY) return norm;
      }
    }

    if (doc) {
      const metaSec = doc.querySelector('meta[property="article:section"]');
      if (metaSec?.content) {
        const norm = normalizeCategory(metaSec.content);
        if (norm !== DEFAULT_CATEGORY) return norm;
      }
    }

    const tagMap = new Map();
    for (const raw of tags || []) {
      const clean = cleanText(raw);
      if (clean && !clean.includes(",") && !clean.includes(";") && clean.length <= MAX_CATEGORY_LEN) {
        const key = clean.toLowerCase();
        if (!tagMap.has(key)) tagMap.set(key, clean);
      }
    }

    for (const preferred of PREFERRED_CATEGORIES) {
      const match = tagMap.get(preferred.toLowerCase());
      if (match) return match;
    }

    return DEFAULT_CATEGORY;
  }

  function parseLdJsonVideo(doc) {
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      const raw = script.textContent || "";
      if (!raw.trim()) continue;
      try {
        const data = JSON.parse(raw);
        const list = Array.isArray(data) ? data : [data];
        for (const obj of list) {
          if (obj && typeof obj === "object" && obj["@type"] === "VideoObject") {
            return obj;
          }
        }
      } catch {
        // Ignore invalid JSON-LD blocks.
      }
    }
    return null;
  }

  function extractFromDetailDoc(doc, htmlText, pageUrl, hint = {}) {
    const rec = {
      actress_name: cleanText(hint.actress_name),
      category: normalizeCategory(hint.category),
      profile_image_url: absUrl(hint.profile_image_url, pageUrl),
      video_thumbnail_url: absUrl(hint.video_thumbnail_url, pageUrl),
      video_title: cleanText(hint.video_title),
      video_page_url: pageUrl,
      video_preview_url: absUrl(hint.video_preview_url, pageUrl),
      studio_name: cleanText(hint.studio_name) || extractStudioName(pageUrl),
    };

    const ld = parseLdJsonVideo(doc);
    const isProject1 =
      Boolean(doc.querySelector('[data-detail-title="true"]')) ||
      Boolean(doc.querySelector("div.tag-section a.tag-link"));

    if (isProject1) {
      const titleEl = doc.querySelector('[data-detail-title="true"]');
      if (titleEl) {
        rec.video_title = cleanText(titleEl.textContent) || rec.video_title;
      } else if (!rec.video_title && ld?.name) {
        rec.video_title = cleanText(ld.name);
      }

      let actressHref = hint.actress_href || "";
      if (!rec.actress_name) {
        const actorLink = doc.querySelector('[data-detail-actors="true"] a[href*="/model/"]');
        if (actorLink) {
          rec.actress_name = cleanText(actorLink.textContent);
          actressHref = actressHref || actorLink.getAttribute("href") || "";
        }
      }

      if (actressHref && !rec.profile_image_url) {
        try {
          const targetPath = new URL(actressHref, pageUrl).pathname.replace(/\/+$/, "");
          for (const a of doc.querySelectorAll("a[href]")) {
            const aPath = new URL(a.getAttribute("href"), pageUrl).pathname.replace(/\/+$/, "");
            if (aPath !== targetPath) continue;
            const img = a.querySelector("img[src]");
            if (img?.getAttribute("src")) {
              rec.profile_image_url = absUrl(img.getAttribute("src"), pageUrl);
              break;
            }
          }
        } catch {
          // Fallback below.
        }
      }
      if (!rec.profile_image_url) {
        const img = doc.querySelector('img[src*="/model/profile_"]');
        if (img?.getAttribute("src")) {
          rec.profile_image_url = absUrl(img.getAttribute("src"), pageUrl);
        }
      }

      const tags = Array.from(doc.querySelectorAll("div.tag-section a.tag-link")).map((a) =>
        cleanText(a.textContent)
      );
      rec.category = pickSingleCategory(tags, ld, doc);

      if (typeof ld?.thumbnailUrl === "string" && ld.thumbnailUrl.trim()) {
        rec.video_thumbnail_url = absUrl(ld.thumbnailUrl, pageUrl) || rec.video_thumbnail_url;
      }

      if (!rec.video_preview_url && ld?.contentUrl) {
        if (typeof ld.contentUrl === "string") {
          rec.video_preview_url = absUrl(ld.contentUrl, pageUrl);
        } else if (Array.isArray(ld.contentUrl)) {
          for (const entry of ld.contentUrl) {
            const view = entry?.urls?.view;
            if (view) {
              rec.video_preview_url = absUrl(view, pageUrl);
              break;
            }
          }
        }
      }

      return rec;
    }

    // TeamSkeet /verify/movies/ detail page (sislovesme, pervmom, dadcrush)
    const castCard = doc.querySelector("a.cast-card");
    const isTeamSkeetVerify =
      Boolean(castCard) ||
      Boolean(doc.querySelector("a.series-link")) ||
      /\/verify\/movies\//i.test(pageUrl);

    if (isTeamSkeetVerify) {
      const h1 = doc.querySelector("h1");
      if (h1 && cleanText(h1.textContent)) {
        rec.video_title = cleanText(h1.textContent);
      }

      if (castCard) {
        const castName = castCard.querySelector(".cast-name");
        if (castName && cleanText(castName.textContent)) {
          rec.actress_name = cleanText(castName.textContent);
        }
        const castImg = castCard.querySelector("img.cast-av, img[src]");
        if (castImg?.getAttribute("src")) {
          rec.profile_image_url = absUrl(castImg.getAttribute("src"), pageUrl);
        }
      }

      const seriesLink = doc.querySelector("a.series-link");
      if (seriesLink && cleanText(seriesLink.textContent)) {
        rec.category = normalizeCategory(seriesLink.textContent);
      }

      const highResPoster = Array.from(doc.querySelectorAll("img[src]")).find((im) => {
        const s = im.getAttribute("src") || "";
        return /\/shared\/|poster|med\./i.test(s) && /width=1280|width=960|width=720/i.test(s);
      });
      if (highResPoster?.getAttribute("src")) {
        rec.video_thumbnail_url = absUrl(highResPoster.getAttribute("src"), pageUrl);
      }

      // Preview clip fallback if ever present on the page
      const videoEl = doc.querySelector("video");
      const rawV =
        videoEl?.getAttribute("src") ||
        videoEl?.getAttribute("data-src") ||
        videoEl?.querySelector("source")?.getAttribute("src") ||
        "";
      if (!rec.video_preview_url && rawV) {
        rec.video_preview_url = absUrl(rawV, pageUrl);
      }

      return rec;
    }

    // Generic video page extraction (also supports WordPress video-elements sites like mysislovesme.com)
    const detailTags = Array.from(
      doc.querySelectorAll('.single-keywords-nav a[href*="/keyword/"], a[href*="/category/"], a[rel="tag"]')
    ).map((a) => cleanText(a.textContent));
    rec.category = pickSingleCategory(detailTags, ld, doc);

    if (!rec.actress_name) {
      const fPill = doc.querySelector("a.cast-pill--f, a.cast-pill, .starrings-below .actors a");
      if (fPill) {
        const rawName = cleanText(fPill.textContent).replace(/\s*[·•]\s*\d+\s*$/, "").trim();
        rec.actress_name = rawName;
      }
    }

    if (!rec.video_title) {
      rec.video_title = cleanText(
        ld?.name ||
          doc.querySelector('meta[property="og:title"]')?.content ||
          doc.querySelector("h1")?.textContent ||
          doc.title
      );
    }

    const ldThumb = Array.isArray(ld?.thumbnailUrl) ? ld.thumbnailUrl[0] : ld?.thumbnailUrl;
    if (typeof ldThumb === "string" && ldThumb.trim()) {
      rec.video_thumbnail_url = absUrl(ldThumb, pageUrl) || rec.video_thumbnail_url;
    } else if (!rec.video_thumbnail_url) {
      const thumb =
        doc.querySelector('meta[property="og:image"]')?.content ||
        doc.querySelector("video[poster]")?.getAttribute("poster") ||
        "";
      rec.video_thumbnail_url = absUrl(thumb, pageUrl);
    }

    if (!rec.video_preview_url) {
      const metaVideo =
        doc.querySelector('meta[property="og:video:secure_url"]')?.content ||
        doc.querySelector('meta[property="og:video:url"]')?.content ||
        doc.querySelector('meta[property="og:video"]')?.content ||
        doc.querySelector('meta[name="twitter:player:stream"]')?.content ||
        "";
      const ldContent =
        typeof ld?.contentUrl === "string"
          ? ld.contentUrl
          : Array.isArray(ld?.contentUrl)
            ? ld.contentUrl.find((c) => c?.urls?.view)?.urls?.view || ""
            : "";
      const videoEl = doc.querySelector("video:not(.thumb-video)") || doc.querySelector("video");
      const videoSrc =
        videoEl?.getAttribute("src") ||
        videoEl?.getAttribute("data-src") ||
        videoEl?.querySelector("source")?.getAttribute("src") ||
        videoEl?.querySelector("source")?.getAttribute("data-src") ||
        doc.querySelector('source[type^="video/"]')?.getAttribute("src") ||
        "";
      let iframeSrc = "";
      for (const iframe of doc.querySelectorAll("iframe")) {
        const s = iframe.getAttribute("src") || iframe.getAttribute("data-src") || "";
        if (/youtube|youtu\.be|vimeo|dailymotion|embed|player/i.test(s) || VIDEO_EXT_RE.test(s)) {
          iframeSrc = s;
          break;
        }
      }
      const rawNormalized = String(htmlText || "").replace(/\\\//g, "/");
      const regexMatch = rawNormalized.match(RAW_URL_RE)?.[0] || "";
      rec.video_preview_url = absUrl(metaVideo || ldContent || videoSrc || iframeSrc || regexMatch, pageUrl);
    }

    return rec;
  }

  function sendMsg(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(res || { ok: false, error: "No response." });
        }
      });
    });
  }

  function setStatus(text, kind = "") {
    statusEl.textContent = text;
    statusEl.className = `status ${kind}`.trim();
  }

  async function refreshCount() {
    const res = await sendMsg({ type: "GET_SELECTED" });
    if (res?.ok && res.data) {
      countEl.textContent = String(res.data.count ?? 0);
    }
  }

  function clearHighlight() {
    if (hoveredEl) {
      hoveredEl.style.outline = hoveredEl.dataset.__vlpOldOutline || "";
      hoveredEl.style.outlineOffset = hoveredEl.dataset.__vlpOldOffset || "";
      delete hoveredEl.dataset.__vlpOldOutline;
      delete hoveredEl.dataset.__vlpOldOffset;
      hoveredEl = null;
    }
  }

  function highlightElement(el) {
    if (hoveredEl === el) return;
    clearHighlight();
    if (!el) return;
    hoveredEl = el;
    el.dataset.__vlpOldOutline = el.style.outline || "";
    el.dataset.__vlpOldOffset = el.style.outlineOffset || "";
    el.style.outline = "3px solid #22c55e";
    el.style.outlineOffset = "-2px";
  }

  function setPicker(next, persist = true) {
    pickerOn = Boolean(next);
    dotEl.classList.toggle("on", pickerOn);
    pickBtn.classList.toggle("on", pickerOn);
    pickBtn.textContent = pickerOn ? "Picker: ON — Click video (Alt+P)" : "Picker: OFF (Alt+P)";
    if (!pickerOn) {
      clearHighlight();
      setStatus("Picker OFF. (Alt+P se ON karein)");
    } else {
      setStatus("Kisi bhi video card pe tap/click karein.", "ok");
    }
    if (persist && chrome?.storage?.local) {
      chrome.storage.local.set({ [PICKER_KEY]: pickerOn });
    }
  }

  function findVideoTarget(target) {
    if (!target || target === host || host.contains(target)) return null;
    // Never hijack pagination / next / prev links
    if (target.closest('a[rel="next"], a[rel="prev"], a[aria-label*="next" i], a[aria-label*="prev" i], nav[aria-label*="pagination" i], [class*="pagination"] a')) {
      return null;
    }
    const p1Card = target.closest("div.list-block-grid-child-container");
    if (p1Card) return p1Card;
    const wpCard = target.closest("div.post, article.post");
    if (wpCard && wpCard.querySelector("a.thumb-link, video.thumb-video")) return wpCard;
    const tsCard = target.closest("a.vcard, div.rg-cell");
    if (tsCard && (tsCard.matches("a.vcard") || tsCard.querySelector("a.vcard"))) return tsCard.matches("a.vcard") ? tsCard : tsCard.querySelector("a.vcard");
    const vidLink = target.closest('a.thumb-link, a[href*="/video/"], a[href*="/verify/movies/"], a[href*="/watch"], a[href*="/clip/"]');
    if (vidLink) return vidLink;
    const anyLinkWithMedia = target.closest("a[href]");
    if (anyLinkWithMedia && anyLinkWithMedia.querySelector("img, video")) return anyLinkWithMedia;
    const videoEl = target.closest("video");
    if (videoEl) return videoEl;
    return null;
  }

  function extractCardHint(el) {
    if (el.tagName === "VIDEO") {
      const src =
        el.currentSrc || el.getAttribute("src") || el.querySelector("source")?.getAttribute("src") || "";
      return {
        video_page_url: location.href,
        video_preview_url: absUrl(src),
        video_thumbnail_url: absUrl(el.getAttribute("poster") || ""),
        video_title: cleanText(el.getAttribute("title") || document.title),
        studio_name: extractStudioName(location.href),
      };
    }

    const vidLink = el.matches?.('a.vcard, a[href*="/video/"], a.thumb-link')
      ? el
      : el.querySelector?.('a.vcard, a[href*="/video/"], a.thumb-link') ||
        (el.matches?.("a[href]") ? el : el.querySelector?.("a[href]"));

    const pageUrl = vidLink ? absUrl(vidLink.getAttribute("href")) : location.href;

    let title =
      cleanText(el.querySelector?.(".vcard-title")?.textContent || "") ||
      vidLink?.getAttribute("title") ||
      cleanText(el.querySelector?.(".thumb-title")?.textContent || "") ||
      vidLink?.textContent?.trim() ||
      "";
    if (!title && el.querySelectorAll) {
      for (const a of el.querySelectorAll('a[href*="/video/"]')) {
        const t = a.getAttribute("title") || a.textContent?.trim() || "";
        if (t) {
          title = t;
          break;
        }
      }
    }

    const mbEl = el.querySelector?.("[data-mediabook-src]") || el.closest?.("[data-mediabook-src]");
    const videoEl = el.querySelector?.("video");
    const previewUrl =
      mbEl?.getAttribute("data-mediabook-src") ||
      videoEl?.currentSrc ||
      videoEl?.getAttribute("src") ||
      videoEl?.getAttribute("data-src") ||
      videoEl?.querySelector?.("source")?.getAttribute("src") ||
      videoEl?.querySelector?.("source")?.getAttribute("data-src") ||
      "";

    const img = el.querySelector?.("img");
    const thumbUrl = img?.getAttribute("src") || img?.getAttribute("data-src") || "";

    const modelLink = el.querySelector?.('a[href*="/model/"], .starrings-below .actors a, a.cast-pill--f');
    const vcardModel = el.querySelector?.(".vcard-views");
    const actressName = cleanText(modelLink?.textContent || vcardModel?.textContent || "")
      .replace(/\s*[·•]\s*\d+\s*$/, "")
      .trim();
    const actressHref = modelLink?.getAttribute("href") || "";
    const vcardSeries = cleanText(el.querySelector?.(".vcard-series")?.textContent || "");

    return {
      actress_name: actressName,
      actress_href: actressHref,
      category: vcardSeries ? normalizeCategory(vcardSeries) : DEFAULT_CATEGORY,
      video_thumbnail_url: absUrl(thumbUrl),
      video_title: cleanText(title),
      video_page_url: pageUrl,
      video_preview_url: absUrl(previewUrl),
    };
  }

  function slugify(text) {
    return cleanText(text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function normHost(url) {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^(www|m)\./, "");
    } catch {
      return "";
    }
  }

  function isPlaceholderImage(url) {
    return !url || /\/placeholders\//i.test(url);
  }

  function titleFromUrl(url) {
    try {
      const seg = new URL(url).pathname.split("/").filter(Boolean).pop() || "";
      return cleanText(decodeURIComponent(seg).replace(/[-_]+/g, " ")) || "Untitled Video";
    } catch {
      return "Untitled Video";
    }
  }

  function titleTokens(text) {
    return new Set(
      cleanText(text)
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  }

  async function enrichFromSisterSites(rec) {
    const host = normHost(rec.video_page_url);
    const slug = slugify(rec.actress_name);

    // 1. WP site missing real profile photo -> check paired TeamSkeet /verify/models/{slug}/
    if (WP_TO_VERIFY[host] && slug && isPlaceholderImage(rec.profile_image_url)) {
      const modelUrl = `${WP_TO_VERIFY[host]}/verify/models/${slug}/`;
      const fetched = await sendMsg({ type: "FETCH_HTML", url: modelUrl });
      if (fetched?.ok && fetched.html && /\/verify\/models\//i.test(fetched.finalUrl || "")) {
        const doc = new DOMParser().parseFromString(fetched.html, "text/html");
        const underSlug = slug.replace(/-/g, "_");
        for (const img of doc.querySelectorAll("img[src]")) {
          const src = img.getAttribute("src") || "";
          if (!/\/model\/profiles\//i.test(src) || /\/placeholders\//i.test(src)) continue;
          const alt = cleanText(img.getAttribute("alt") || "").toLowerCase();
          if (src.toLowerCase().includes(underSlug) || alt === cleanText(rec.actress_name).toLowerCase()) {
            rec.profile_image_url = absUrl(src, fetched.finalUrl || modelUrl);
            break;
          }
        }
      }
    }

    // 2. TeamSkeet /verify/movies/ missing real preview mp4 -> check paired WP /tag/{slug}/
    if (VERIFY_TO_WP[host] && slug && !rec.video_preview_url) {
      const tagUrl = `${VERIFY_TO_WP[host]}/tag/${slug}/`;
      const fetched = await sendMsg({ type: "FETCH_HTML", url: tagUrl });
      if (fetched?.ok && fetched.html) {
        const doc = new DOMParser().parseFromString(fetched.html, "text/html");
        const targetWords = titleTokens(rec.video_title);
        let bestUrl = "";
        let bestScore = 0;
        for (const card of doc.querySelectorAll("div.post, article.post")) {
          const videoEl = card.querySelector("video.thumb-video, video");
          const rawV =
            videoEl?.getAttribute("data-src") ||
            videoEl?.getAttribute("src") ||
            videoEl?.querySelector("source")?.getAttribute("src") ||
            "";
          if (!rawV) continue;
          const cTitle =
            card.querySelector(".thumb-title")?.textContent ||
            card.querySelector("a.thumb-link")?.getAttribute("title") ||
            "";
          const cWords = titleTokens(cTitle);
          let score = 0;
          for (const w of targetWords) {
            if (cWords.has(w)) score++;
          }
          if (score > bestScore) {
            bestScore = score;
            bestUrl = absUrl(rawV, fetched.finalUrl || tagUrl);
          }
        }
        if (bestUrl && bestScore >= 2) {
          rec.video_preview_url = bestUrl;
        }
      }
    }

    // 3. Guarantee all 8 columns are non-empty
    rec.studio_name = cleanText(rec.studio_name) || extractStudioName(rec.video_page_url || rec.video_preview_url);
    rec.actress_name = cleanText(rec.actress_name) || "Unknown";
    rec.category = normalizeCategory(rec.category);
    rec.video_title = cleanText(rec.video_title) || titleFromUrl(rec.video_page_url || rec.video_preview_url);
    rec.video_page_url = cleanText(rec.video_page_url) || cleanText(rec.video_preview_url);
    rec.video_preview_url = cleanText(rec.video_preview_url) || rec.video_page_url;
    if (isPlaceholderImage(rec.profile_image_url) && rec.video_thumbnail_url) {
      rec.profile_image_url = rec.video_thumbnail_url;
    }
    if (!rec.video_thumbnail_url && rec.profile_image_url) {
      rec.video_thumbnail_url = rec.profile_image_url;
    }
    return rec;
  }

  async function saveFromHint(hint, flashEl = null) {
    const pageUrl = absUrl(hint.video_page_url);
    if (!pageUrl) {
      setStatus("Video URL nahi mila.", "err");
      return;
    }

    setStatus("Extracting video details...");
    let record;

    // Fetch target detail page via background worker (avoids CORS).
    const fetched = await sendMsg({ type: "FETCH_HTML", url: pageUrl });
    if (fetched?.ok && fetched.html) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(fetched.html, "text/html");
      record = extractFromDetailDoc(doc, fetched.html, fetched.finalUrl || pageUrl, hint);
    } else if (pageUrl === location.href) {
      record = extractFromDetailDoc(document, document.documentElement.outerHTML, location.href, hint);
    } else if (hint.video_preview_url) {
      record = {
        actress_name: cleanText(hint.actress_name),
        category: DEFAULT_CATEGORY,
        profile_image_url: "",
        video_thumbnail_url: absUrl(hint.video_thumbnail_url),
        video_title: cleanText(hint.video_title),
        video_page_url: pageUrl,
        video_preview_url: absUrl(hint.video_preview_url),
        studio_name: extractStudioName(pageUrl || hint.video_preview_url),
      };
    } else {
      setStatus(fetched?.error || "Page fetch failed.", "err");
      return;
    }

    if (!record) return;
    record = await enrichFromSisterSites(record);

    const res = await sendMsg({ type: "SAVE_SELECTED", record });
    if (!res?.ok) {
      setStatus(res?.error || "Save failed.", "err");
      return;
    }

    const data = res.data || {};
    countEl.textContent = String(data.count ?? 0);
    const title = data.video?.video_title || "Video";
    const cat = data.video?.category || DEFAULT_CATEGORY;
    if (data.status === "duplicate") {
      setStatus(`Already saved: ${title}`, "warn");
    } else {
      setStatus(`Saved: ${title} (${cat})`, "ok");
    }

    if (flashEl) {
      flashEl.style.transition = "box-shadow 0.25s ease";
      flashEl.style.boxShadow = "inset 0 0 0 4px #22c55e";
      setTimeout(() => {
        flashEl.style.boxShadow = "";
      }, 700);
    }
  }

  document.addEventListener(
    "mouseover",
    (e) => {
      if (!pickerOn || hidden) return;
      const target = findVideoTarget(e.target);
      if (target) highlightElement(target);
      else clearHighlight();
    },
    true
  );

  document.addEventListener(
    "click",
    (e) => {
      if (!pickerOn || hidden) return;
      if (e.target === host || host.contains(e.target)) return;
      const target = findVideoTarget(e.target);
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      saveFromHint(extractCardHint(target), target);
    },
    true
  );

  // Drag floating widget cleanly
  let dragging = false;
  let offsetX = 0;
  let offsetY = 0;
  dragHandle.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) return;
    dragging = true;
    const rect = host.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;
    host.style.right = "auto";
    host.style.bottom = "auto";
    host.style.left = `${rect.left}px`;
    host.style.top = `${rect.top}px`;
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const x = Math.max(0, Math.min(window.innerWidth - 60, e.clientX - offsetX));
    const y = Math.max(0, Math.min(window.innerHeight - 40, e.clientY - offsetY));
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
  });

  pickBtn.addEventListener("click", () => setPicker(!pickerOn));
  minBtn.addEventListener("click", () => {
    minimized = !minimized;
    bodyEl.classList.toggle("collapsed", minimized);
    minBtn.textContent = minimized ? "+" : "–";
  });
  closeBtn.addEventListener("click", () => {
    setPicker(false);
    hidden = true;
    host.style.display = "none";
  });
  pageBtn.addEventListener("click", () => {
    saveFromHint({ video_page_url: location.href });
  });
  dlBtn.addEventListener("click", async () => {
    const res = await sendMsg({ type: "EXPORT_CSV" });
    if (!res?.ok) {
      setStatus(res?.error || "CSV export failed.", "err");
      return;
    }
    const blob = new Blob([res.csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "selected_videos.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatus(`Downloaded selected_videos.csv (${res.count} rows).`, "ok");
  });
  clearBtn.addEventListener("click", async () => {
    const res = await sendMsg({ type: "CLEAR_SELECTED" });
    if (res?.ok) {
      countEl.textContent = "0";
      setStatus("Saved list cleared.", "warn");
    } else {
      setStatus(res?.error || "Clear failed.", "err");
    }
  });

  // Keyboard shortcut: Alt+P toggles Picker ON/OFF
  document.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key.toLowerCase() !== "p") return;
    const active = document.activeElement;
    if (active && (active.matches("input, textarea, select") || active.isContentEditable)) return;
    if (hidden) return;
    e.preventDefault();
    setPicker(!pickerOn);
  });

  // Keep counter and picker state synced across pages/tabs
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEY]) {
      const next = Array.isArray(changes[STORAGE_KEY].newValue)
        ? changes[STORAGE_KEY].newValue
        : [];
      countEl.textContent = String(next.length);
    }
    if (changes[PICKER_KEY]) {
      const nextOn = Boolean(changes[PICKER_KEY].newValue);
      if (nextOn !== pickerOn) setPicker(nextOn, false);
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "TOGGLE_WIDGET") {
      hidden = !hidden;
      host.style.display = hidden ? "none" : "block";
      if (!hidden) refreshCount();
      else setPicker(false);
    }
  });

  refreshCount();
  if (chrome?.storage?.local) {
    chrome.storage.local.get({ [PICKER_KEY]: false }, (res) => {
      if (res && res[PICKER_KEY]) {
        setPicker(true, false);
      }
    });
  }
})();
