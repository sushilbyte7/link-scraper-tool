(() => {
  if (window.__videoLinkPickerLoaded) return;
  window.__videoLinkPickerLoaded = true;

  // Never inject inside the local Video Link Extractor dashboard itself.
  if (location.hostname === "127.0.0.1" && location.port === "5000") return;

  const MAX_CATEGORY_LEN = 80;
  const DEFAULT_CATEGORY = "Uncategorized";
  const STORAGE_KEY = "vlp_selected_videos";
  const PICKER_KEY = "vlp_picker_on";
  const HIDDEN_KEY = "vlp_widget_hidden";

  const CSV_FIELDS = [
    "studio_name",
    "actress_name",
    "category",
    "profile_image_url",
    "video_thumbnail_url",
    "video_title",
    "video_page_url",
    "video_preview_url",
    "more_images",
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
  let hidden = true;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText =
    "all: initial; display: none; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;";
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
      .btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .btn.warn {
        background: #7c2d12;
        border-color: #c2410c;
        color: #ffedd5;
      }
      .btn.warn:hover:not(:disabled) {
        background: #9a3412;
      }
      .meta-btn {
        background: transparent;
        border: none;
        padding: 0;
        color: #cbd5e1;
        font-size: 11.5px;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .meta-btn:hover {
        color: #fff;
      }
      .saved-list {
        max-height: 170px;
        overflow-y: auto;
        border: 1px solid #334155;
        border-radius: 8px;
        background: #0f172a;
        display: flex;
        flex-direction: column;
      }
      .saved-list.collapsed {
        display: none;
      }
      .saved-empty {
        padding: 8px;
        color: #64748b;
        font-size: 11px;
        text-align: center;
      }
      .saved-item {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 8px;
        border-bottom: 1px solid #1e293b;
      }
      .saved-item:last-child {
        border-bottom: none;
      }
      .saved-info {
        flex: 1;
        min-width: 0;
      }
      .saved-title {
        font-size: 11px;
        font-weight: 600;
        color: #f1f5f9;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .saved-sub {
        font-size: 10px;
        color: #94a3b8;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .del-btn {
        background: transparent;
        border: 1px solid #475569;
        color: #fca5a5;
        width: 22px;
        height: 22px;
        border-radius: 5px;
        cursor: pointer;
        font-size: 13px;
        line-height: 1;
        flex-shrink: 0;
        padding: 0;
      }
      .del-btn:hover {
        background: #7f1d1d;
        border-color: #ef4444;
        color: #fff;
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
          <button type="button" class="meta-btn" id="list-toggle" title="Show/hide saved rows">
            <span id="list-arrow">▸</span>
            <span>Saved rows</span>
          </button>
          <span class="count-badge" id="count">0</span>
        </div>
        <div class="saved-list collapsed" id="saved-list"></div>
        <div class="actions">
          <button class="btn full" id="page-btn">+ Add Current Page</button>
          <button class="btn full warn" id="undo-btn" disabled>Undo Last</button>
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
  const listToggle = shadow.getElementById("list-toggle");
  const listArrow = shadow.getElementById("list-arrow");
  const savedListEl = shadow.getElementById("saved-list");
  const countEl = shadow.getElementById("count");
  const pageBtn = shadow.getElementById("page-btn");
  const undoBtn = shadow.getElementById("undo-btn");
  const dlBtn = shadow.getElementById("dl-btn");
  const clearBtn = shadow.getElementById("clear-btn");
  const statusEl = shadow.getElementById("status");
  let listOpen = false;
  let savedRows = [];

  function rowKey(row) {
    return String(row?.video_page_url || row?.video_preview_url || "").trim().toLowerCase();
  }

  function renderSavedList(rows) {
    savedRows = Array.isArray(rows) ? rows : [];
    countEl.textContent = String(savedRows.length);
    undoBtn.disabled = savedRows.length === 0;
    savedListEl.innerHTML = "";
    if (savedRows.length === 0) {
      const empty = document.createElement("div");
      empty.className = "saved-empty";
      empty.textContent = "No videos saved yet.";
      savedListEl.appendChild(empty);
      return;
    }
    // Show newest saved rows at the top so wrong clicks are easy to remove.
    for (let i = savedRows.length - 1; i >= 0; i--) {
      const r = savedRows[i];
      const item = document.createElement("div");
      item.className = "saved-item";

      const info = document.createElement("div");
      info.className = "saved-info";
      const title = document.createElement("div");
      title.className = "saved-title";
      title.textContent = r.video_title || "Untitled Video";
      title.title = r.video_title || "";
      const sub = document.createElement("div");
      sub.className = "saved-sub";
      sub.textContent = [r.actress_name, r.studio_name].filter(Boolean).join(" · ");
      info.append(title, sub);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "del-btn";
      del.textContent = "×";
      del.title = "Remove this row";
      del.addEventListener("click", async () => {
        const res = await sendMsg({ type: "REMOVE_BY_KEY", key: rowKey(r) });
        if (res?.ok && res.data) {
          renderSavedList(res.data.rows || []);
          const name = res.data.removed?.video_title || "Row";
          setStatus(`Removed: ${name}`, "warn");
        } else {
          setStatus(res?.error || "Remove failed.", "err");
        }
      });

      item.append(info, del);
      savedListEl.appendChild(item);
    }
  }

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

  function getImgSrc(img) {
    if (!img) return "";
    for (const attr of ["data-src", "data-lazy-src", "data-original", "src"]) {
      const val = (img.getAttribute?.(attr) || "").trim();
      if (val && !/^data:/i.test(val)) return val;
    }
    const cur = (img.currentSrc || "").trim();
    if (cur && !/^data:/i.test(cur)) return cur;
    for (const attr of ["data-srcset", "srcset"]) {
      const raw = (img.getAttribute?.(attr) || "").trim();
      if (raw) {
        const first = raw.split(",")[0].trim().split(/\s+/)[0];
        if (first && !/^data:/i.test(first)) return first;
      }
    }
    return "";
  }

  function iterLdJsonObjects(doc) {
    const out = [];
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      const raw = script.textContent || "";
      if (!raw.trim()) continue;
      try {
        const data = JSON.parse(raw);
        const stack = Array.isArray(data) ? [...data] : [data];
        while (stack.length) {
          const obj = stack.shift();
          if (!obj || typeof obj !== "object") continue;
          if (Array.isArray(obj["@graph"])) {
            stack.push(...obj["@graph"]);
          }
          out.push(obj);
        }
      } catch {
        // Ignore invalid JSON-LD blocks.
      }
    }
    return out;
  }

  function parseLdJsonVideo(doc) {
    for (const obj of iterLdJsonObjects(doc)) {
      const t = obj["@type"];
      if (t === "VideoObject" || (Array.isArray(t) && t.includes("VideoObject"))) {
        return obj;
      }
    }
    return null;
  }

  function extractLdJsonThumbnail(doc) {
    for (const obj of iterLdJsonObjects(doc)) {
      let thumb = obj.thumbnailUrl;
      if (Array.isArray(thumb) && thumb.length) thumb = thumb[0];
      if (typeof thumb === "string" && thumb.trim() && !/^data:/i.test(thumb.trim())) {
        return thumb.trim();
      }
    }
    return "";
  }

  async function extractNv5Media(doc, pageUrl) {
    const shell = doc.querySelector?.(".nv5-shell[data-nv5]");
    if (!shell) return { videoUrl: "", posterUrl: "" };
    let cfg;
    try {
      cfg = JSON.parse(shell.getAttribute("data-nv5") || "{}");
    } catch {
      return { videoUrl: "", posterUrl: "" };
    }
    const postId = String(cfg.post || "").trim();

    if (cfg.endpoint) {
      const url = absUrl(cfg.endpoint, pageUrl);
      if (url) {
        const res = await sendMsg({ type: "FETCH_HTML", url });
        if (res?.ok && res.html) {
          try {
            const data = JSON.parse(res.html);
            if (data.video_url || data.poster) {
              return {
                videoUrl: absUrl(data.video_url, pageUrl),
                posterUrl: absUrl(data.poster, pageUrl),
              };
            }
          } catch {
            // Fall through to manifest.
          }
        }
      }
    }

    if (cfg.manifest && postId) {
      const url = absUrl(cfg.manifest, pageUrl);
      if (url) {
        const res = await sendMsg({ type: "FETCH_HTML", url });
        if (res?.ok && res.html) {
          try {
            const data = JSON.parse(res.html);
            const rec = data?.records?.[postId] || {};
            if (rec.video_url || rec.poster) {
              return {
                videoUrl: absUrl(rec.video_url, pageUrl),
                posterUrl: absUrl(rec.poster, pageUrl),
              };
            }
          } catch {
            // Ignore malformed manifest.
          }
        }
      }
    }

    return { videoUrl: "", posterUrl: "" };
  }

  function extractBgImageUrl(el, base) {
    const style = el?.getAttribute?.("style") || "";
    const m = style.match(/url\(\s*(['"]?)(.*?)\1\s*\)/i);
    if (!m || !m[2]) return "";
    return absUrl(m[2].trim(), base);
  }

  function extractEdgeTitle(doc, pageUrl, hintTitle = "") {
    if (cleanText(hintTitle)) return cleanText(hintTitle);
    const ogTitle = cleanText(doc.querySelector('meta[property="og:title"]')?.content || "");
    if (ogTitle) return ogTitle.replace(/\s*[-|–]\s*BrattySis(?:\.com)?\s*$/i, "").trim();
    const h1 = doc.querySelector("h1.content-pane-title, .content-pane-title h1, h1");
    if (h1) {
      let lead = "";
      for (const node of h1.childNodes) {
        if (node.nodeType === 3) {
          lead += node.textContent;
        } else if (lead.trim()) {
          break;
        }
      }
      const cleaned = cleanText(lead);
      if (cleaned) return cleaned;
    }
    const pane = doc.querySelector(".content-pane-title");
    if (pane) {
      let lead = "";
      for (const node of pane.childNodes) {
        if (node.nodeType === 3) {
          lead += node.textContent;
        } else if (lead.trim()) {
          break;
        }
      }
      const cleaned = cleanText(lead);
      if (cleaned) return cleaned;
    }
    return cleanText(String(doc.title || "").replace(/\s*[-|–]\s*BrattySis(?:\.com)?\s*$/i, ""));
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

    // EdgeCMS / Nubiles network detail page (e.g., brattysis.com/video/watch/...)
    const edgePerformer = doc.querySelector('a.content-pane-performer.model, a[href*="/model/profile/"]');
    const vjsVideo = doc.querySelector("video.vjs-tech");
    const isEdgeCms =
      Boolean(edgePerformer) ||
      Boolean(vjsVideo) ||
      Boolean(doc.querySelector(".vjs-poster")) ||
      /\/video\/watch\/\d+/i.test(pageUrl);

    if (isEdgeCms) {
      rec.video_title = extractEdgeTitle(doc, pageUrl, rec.video_title);

      if (edgePerformer) {
        if (!rec.actress_name) {
          rec.actress_name = cleanText(edgePerformer.textContent);
        }
        rec._model_profile_url = absUrl(edgePerformer.getAttribute("href"), pageUrl);
      } else if (hint.actress_href && /\/model\/profile\//i.test(hint.actress_href)) {
        rec._model_profile_url = absUrl(hint.actress_href, pageUrl);
      }

      const tags = Array.from(doc.querySelectorAll('a[href*="/tag/"], .tags a'))
        .map((a) => cleanText(a.textContent))
        .filter((t) => t && t.toLowerCase() !== "tags");
      rec.category = pickSingleCategory(tags, ld, doc);

      const vjsPoster =
        vjsVideo?.getAttribute("poster") ||
        extractBgImageUrl(doc.querySelector(".vjs-poster"), pageUrl) ||
        doc.querySelector('meta[property="og:image"]')?.content ||
        doc.querySelector('meta[name="twitter:image"]')?.content ||
        "";
      const absPoster = absUrl(vjsPoster, pageUrl);
      if (absPoster) {
        rec.video_thumbnail_url = absPoster;
      }

      if (!rec.video_preview_url) {
        const videoEl = vjsVideo || doc.querySelector("video");
        let bestSrc = "";
        let bestRes = -1;
        if (videoEl) {
          for (const srcEl of videoEl.querySelectorAll("source[src]")) {
            const s = absUrl(srcEl.getAttribute("src"), pageUrl);
            if (!s) continue;
            const resNum = parseInt(srcEl.getAttribute("res") || "0", 10) || 0;
            if (resNum >= bestRes) {
              bestRes = resNum;
              bestSrc = s;
            }
          }
          if (!bestSrc) {
            bestSrc = absUrl(videoEl.getAttribute("src") || videoEl.getAttribute("data-src") || "", pageUrl);
          }
        }
        if (bestSrc) rec.video_preview_url = bestSrc;
      }

      // If model profile photo is already present on this page, grab it directly.
      const inlineProfilePic = getImgSrc(
        doc.querySelector('img.model-profile-pic, img[alt^="Profile photo of"], img[src*="/models/"]')
      );
      if (inlineProfilePic) {
        rec.profile_image_url = absUrl(inlineProfilePic, pageUrl);
      }

      return rec;
    }

    // KVS wp-card / wp-vi detail page (e.g., watchporn.to/video/176990/...)
    const wpVi = doc.querySelector(".wp-vi");
    const isWatchPorn = Boolean(wpVi) || (/watchporn\.to$/i.test(normHost(pageUrl)) && /\/video\/\d+/i.test(pageUrl));
    if (isWatchPorn) {
      const root = wpVi || doc;
      const studioLink = root.querySelector('.wp-studio[href*="/sites/"]');
      if (studioLink) {
        try {
          const parts = new URL(absUrl(studioLink.getAttribute("href"), pageUrl)).pathname.split("/").filter(Boolean);
          if (parts.length >= 2 && parts[0].toLowerCase() === "sites") {
            rec.studio_name = parts[1].toLowerCase().replace(/[^a-z0-9]+/g, "");
          }
        } catch {
          // ignore
        }
      }
      if (!rec.studio_name) {
        const sb = root.querySelector(".wp-studio b, .wp-studio__t b");
        const slug = cleanText(sb?.textContent || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
        if (slug) rec.studio_name = slug;
      }

      if (hint.actress_href && !rec._model_profile_url) {
        rec._model_profile_url = absUrl(hint.actress_href, pageUrl);
      }
      if (!rec.actress_name) {
        for (const a of root.querySelectorAll('a[href*="/models/"]')) {
          const href = a.getAttribute("href") || "";
          const txt = cleanText(a.textContent);
          if (!txt || /^(pornstars|models|all\s*→)$/i.test(txt)) continue;
          if (/\/models\/[^/]+\/?$/i.test(href)) {
            rec.actress_name = txt;
            if (!rec._model_profile_url) rec._model_profile_url = absUrl(href, pageUrl);
            break;
          }
        }
      }

      if (!rec.video_title) {
        let rawTitle = cleanText(doc.querySelector("h1.wp-vi__title, h1")?.textContent || doc.title);
        if (rec.actress_name && rawTitle.toLowerCase().startsWith(`${rec.actress_name.toLowerCase()} - `)) {
          rawTitle = rawTitle.slice(rec.actress_name.length + 3).trim();
        }
        rec.video_title = rawTitle;
      }

      const cats = Array.from(root.querySelectorAll('a[href*="/categories/"]'))
        .map((a) => cleanText(a.textContent))
        .filter((t) => t && !/^(categories|all\s*→)$/i.test(t));
      const tags = cats.length
        ? cats
        : Array.from(root.querySelectorAll('.wp-tags a[href*="/tags/"], a[href*="/tags/"]'))
            .map((a) => cleanText(a.textContent).replace(/^#/, ""));
      rec.category = pickSingleCategory(tags, ld, doc);

      const ogImg =
        doc.querySelector('meta[property="og:image"]')?.content ||
        doc.querySelector('meta[name="twitter:image"]')?.content ||
        "";
      if (ogImg && !/\/logo/i.test(ogImg)) {
        rec.video_thumbnail_url = absUrl(ogImg, pageUrl) || rec.video_thumbnail_url;
      }

      if (!rec.video_preview_url) {
        const vidMatch = pageUrl.match(/\/video\/(\d+)\//i);
        if (vidMatch) {
          const vidId = vidMatch[1];
          for (const el of doc.querySelectorAll("[data-preview]")) {
            const dp = el.getAttribute("data-preview") || "";
            if (dp.includes(`/${vidId}_preview.mp4`)) {
              rec.video_preview_url = absUrl(dp, pageUrl);
              break;
            }
          }
        }
      }

      if (hint.profile_image_url) {
        rec.profile_image_url = hint.profile_image_url;
      }

      return rec;
    }

    // Generic video page extraction (also supports WordPress video-elements sites like mysislovesme.com, brattysisters.com)
    const detailTags = Array.from(
      doc.querySelectorAll('.single-keywords-nav a[href*="/keyword/"], .entry-footer .tags-links a[rel="tag"], a[href*="/category/"], a[rel="tag"]')
    ).map((a) => cleanText(a.textContent));
    rec.category = pickSingleCategory(detailTags, ld, doc);

    if (!rec.actress_name) {
      const fPill = doc.querySelector(
        "a.cast-pill--f, a.cast-pill, .starrings-below .actors a, .entry-footer .cat-links a[rel='category tag']"
      );
      if (fPill) {
        const rawName = cleanText(fPill.textContent).replace(/\s*[·•]\s*\d+\s*$/, "").trim();
        rec.actress_name = rawName;
      }
    }

    if (!rec.video_title) {
      rec.video_title = cleanText(
        ld?.name ||
          doc.querySelector('meta[property="og:title"]')?.content ||
          doc.querySelector("h1.entry-title, h1")?.textContent ||
          doc.title
      );
    }

    let ldThumb = Array.isArray(ld?.thumbnailUrl) ? ld.thumbnailUrl[0] : ld?.thumbnailUrl;
    if (typeof ldThumb !== "string" || !ldThumb.trim()) {
      ldThumb = extractLdJsonThumbnail(doc);
    }
    if (typeof ldThumb === "string" && ldThumb.trim()) {
      rec.video_thumbnail_url = absUrl(ldThumb, pageUrl) || rec.video_thumbnail_url;
    } else if (!rec.video_thumbnail_url) {
      const thumb =
        doc.querySelector('meta[property="og:image"]')?.content ||
        doc.querySelector('meta[name="twitter:image"]')?.content ||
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
      renderSavedList(res.data.rows || []);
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
      setStatus("Picker OFF. Press Alt+P to enable.");
    } else {
      setStatus("Click any video card to save it.", "ok");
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
    const wpKvsCard = target.closest("div.wp-card");
    if (wpKvsCard && wpKvsCard.querySelector('a[href*="/video/"]')) return wpKvsCard;
    const p1Card = target.closest("div.list-block-grid-child-container");
    if (p1Card) return p1Card;
    const wpCard = target.closest("div.post, article.post");
    if (wpCard && wpCard.querySelector("a.thumb-link, a.card__media, video.thumb-video")) return wpCard;
    const tsCard = target.closest("a.vcard, div.rg-cell");
    if (tsCard && (tsCard.matches("a.vcard") || tsCard.querySelector("a.vcard"))) return tsCard.matches("a.vcard") ? tsCard : tsCard.querySelector("a.vcard");
    const edgeCard = target.closest("div.content-grid-item");
    if (edgeCard && edgeCard.querySelector('a[href*="/video/watch/"]')) return edgeCard;
    const vidLink = target.closest('a.thumb-link, a[href*="/video/watch/"], a[href*="/video/"], a[href*="/verify/movies/"], a[href*="/watch"], a[href*="/clip/"]');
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

    const vidLink = el.matches?.('a.vcard, a[href*="/video/watch/"], a[href*="/video/"], a.thumb-link, a.card__media')
      ? el
      : el.querySelector?.('a[href*="/video/watch/"], a.vcard, a[href*="/video/"], a.thumb-link, a.card__media, h2.entry-title a[href]') ||
        (el.matches?.("a[href]") ? el : el.querySelector?.("a[href]"));

    const pageUrl = vidLink ? absUrl(vidLink.getAttribute("href")) : location.href;

    let title =
      cleanText(el.querySelector?.("a.wp-ctitle")?.textContent || "") ||
      cleanText(el.querySelector?.(".vcard-title")?.textContent || "") ||
      vidLink?.getAttribute("title") ||
      cleanText(
        el.querySelector?.(
          ".thumb-title, .card__title a, h2.entry-title a, .card__title, figcaption a[href*='/video/watch/'], .content-grid-title"
        )?.textContent || ""
      ) ||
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
    const dpEl = el.querySelector?.("[data-preview]");
    const videoEl = el.querySelector?.("video");
    const previewUrl =
      mbEl?.getAttribute("data-mediabook-src") ||
      dpEl?.getAttribute("data-preview") ||
      videoEl?.currentSrc ||
      videoEl?.getAttribute("src") ||
      videoEl?.getAttribute("data-src") ||
      videoEl?.querySelector?.("source")?.getAttribute("src") ||
      videoEl?.querySelector?.("source")?.getAttribute("data-src") ||
      "";

    const img =
      el.querySelector?.('a[href*="/video/watch/"] img, figure img, img');
    const thumbUrl = getImgSrc(img) || extractBgImageUrl(el.querySelector?.(".vjs-poster"), location.href);

    const modelLink = el.querySelector?.(
      '.wp-perf a[href*="/models/"], a.content-pane-performer.model, a[href*="/model/profile/"], a[href*="/model/"], .starrings-below .actors a, a.cast-pill--f, a.cat-links.card__subtitle'
    );
    const vcardModel = el.querySelector?.(".vcard-views");
    const actressName = cleanText(modelLink?.textContent || vcardModel?.textContent || "")
      .replace(/\s*[·•]\s*\d+\s*$/, "")
      .trim();
    const actressHref = modelLink?.getAttribute("href") || "";
    const vcardSeries = cleanText(el.querySelector?.(".vcard-series")?.textContent || "");
    const wpAvatarEl = el.querySelector?.('img.wp-av[src*="/models/"]');
    const wpAvatarRaw = wpAvatarEl ? absUrl(getImgSrc(wpAvatarEl), location.href) : "";
    const profileImageUrl = wpAvatarRaw ? wpAvatarRaw.replace(/_w96\.webp(\?.*)?$/i, "_w240.webp$1") : "";

    return {
      actress_name: actressName,
      actress_href: actressHref,
      profile_image_url: profileImageUrl,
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

  const pornpicsCache = new Map();

  function buildPornpicsFallbackUrl(actressName, studioName) {
    const actress = cleanText(actressName);
    if (actress && actress.toLowerCase() !== "unknown") {
      return `https://www.pornpics.de/?q=${encodeURIComponent(actress).replace(/%20/g, "+")}`;
    }
    const studio = cleanText(studioName);
    if (studio) {
      return `https://www.pornpics.de/?q=${encodeURIComponent(studio).replace(/%20/g, "+")}`;
    }
    return "https://www.pornpics.de/";
  }

  function isValidPornpicsUrl(url) {
    try {
      const parsed = new URL(url);
      if (!/^https?:$/i.test(parsed.protocol) || !/pornpics\.de$/i.test(parsed.hostname)) {
        return false;
      }
      if (/^\/(?:pornstars|channels)\/[^/]+\/?$/i.test(parsed.pathname)) {
        return true;
      }
      return parsed.searchParams.has("q") && Boolean(parsed.searchParams.get("q"));
    } catch {
      return false;
    }
  }

  async function findMoreImagesUrl(actressName, studioName) {
    const rawActress = cleanText(actressName);
    const actress = rawActress.toLowerCase() === "unknown" ? "" : rawActress;
    const studio = cleanText(studioName);
    const modelSlug = slugify(actress);
    const studioSlug = slugify(studio);
    const cacheKey = `${modelSlug}|${studioSlug}`;
    if (pornpicsCache.has(cacheKey)) return pornpicsCache.get(cacheKey);

    const candidates = [];
    if (modelSlug) candidates.push(`https://www.pornpics.de/pornstars/${modelSlug}/`);
    if (studioSlug) candidates.push(`https://www.pornpics.de/channels/${studioSlug}/`);

    let resolved = "";
    for (const candidate of candidates) {
      const check = await sendMsg({ type: "CHECK_URL", url: candidate });
      if (check?.ok && check.status === 200 && isValidPornpicsUrl(check.finalUrl)) {
        resolved = check.finalUrl;
        break;
      }
    }

    if (!resolved) {
      resolved = buildPornpicsFallbackUrl(actress, studio);
    }

    pornpicsCache.set(cacheKey, resolved);
    return resolved;
  }

  async function findPsmcdnProfileImage(slug) {
    if (!slug) return "";
    const underSlug = slug.replace(/-/g, "_");
    const base = "https://imgt.psmcdn.net/cdn-cgi/image/width=840,quality=92,format=webp";
    const paths = [
      `tsv4/model/profiles/${underSlug}.jpg`,
      `tour/sfw/model/profiles/${underSlug}.jpg`,
      `tsv4/model/profiles/${underSlug}_v2.jpg`,
      `tsv4/model/profiles/${underSlug}_v3.jpg`,
    ];
    for (const path of paths) {
      const candidate = `${base}/${path}`;
      const check = await sendMsg({ type: "CHECK_IMAGE", url: candidate });
      if (check?.ok) return candidate;
    }
    return "";
  }

  async function enrichFromSisterSites(rec) {
    const host = normHost(rec.video_page_url);
    const slug = slugify(rec.actress_name);

    // 1. WP site missing real profile photo -> check paired TeamSkeet /verify/models/{slug}/, then CDN directly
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
      if (isPlaceholderImage(rec.profile_image_url)) {
        const cdnProfile = await findPsmcdnProfileImage(slug);
        if (cdnProfile) rec.profile_image_url = cdnProfile;
      }
    }

    // Upgrade low-res watchporn.to model avatars (max 240px) with crisp 840px psmcdn portraits when available.
    if (
      slug &&
      (isPlaceholderImage(rec.profile_image_url) ||
        /watchporn\.to\/contents\/models\/\d+\/s\d+_w(?:96|240)\.webp/i.test(rec.profile_image_url || ""))
    ) {
      const hdProfile = await findPsmcdnProfileImage(slug);
      if (hdProfile) rec.profile_image_url = hdProfile;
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

    // 3. Guarantee all 9 columns are non-empty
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
    if (!cleanText(rec.more_images)) {
      rec.more_images = await findMoreImagesUrl(rec.actress_name, rec.studio_name);
    }
    return rec;
  }

  function isChallengeResponse(finalUrl, htmlText) {
    if (/\/turnstile\/challenge/i.test(String(finalUrl || ""))) return true;
    return /<title>\s*Security Check\s*<\/title>/i.test(String(htmlText || "").slice(0, 4000));
  }

  async function fetchPageHtml(url) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(url, location.href).origin === location.origin;
    } catch {
      sameOrigin = false;
    }

    if (sameOrigin) {
      try {
        const res = await fetch(url, { credentials: "include" });
        if (res.ok) {
          const html = await res.text();
          const finalUrl = res.url || url;
          if (isChallengeResponse(finalUrl, html)) {
            return { ok: false, error: "Site returned Security Check page." };
          }
          return { ok: true, html, finalUrl };
        }
      } catch {
        // Fall through to background fetch.
      }
    }

    const res = await sendMsg({ type: "FETCH_HTML", url });
    if (res?.ok && isChallengeResponse(res.finalUrl, res.html)) {
      return { ok: false, error: "Site returned Security Check page." };
    }
    return res;
  }

  async function saveFromHint(hint, flashEl = null) {
    const pageUrl = absUrl(hint.video_page_url);
    if (!pageUrl) {
      setStatus("Video URL not found.", "err");
      return;
    }

    setStatus("Extracting video details...");
    let record;
    let detailDoc = null;
    let detailUrl = pageUrl;
    const isCurrentPage = pageUrl.split("#")[0] === location.href.split("#")[0];

    if (isCurrentPage) {
      detailDoc = document;
      detailUrl = location.href;
      record = extractFromDetailDoc(document, document.documentElement.outerHTML, location.href, hint);
    } else {
      // Use same-origin tab fetch when possible (preserves verified session), else background worker.
      const fetched = await fetchPageHtml(pageUrl);
      if (fetched?.ok && fetched.html) {
        const parser = new DOMParser();
        detailDoc = parser.parseFromString(fetched.html, "text/html");
        detailUrl = fetched.finalUrl || pageUrl;
        record = extractFromDetailDoc(detailDoc, fetched.html, detailUrl, hint);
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
    }

    if (!record) return;
    let modelPhotoMissingReason = "";
    if (record._model_profile_url && isPlaceholderImage(record.profile_image_url)) {
      const mUrl = record._model_profile_url;
      delete record._model_profile_url;
      const mFetched = await fetchPageHtml(mUrl);
      if (mFetched?.ok && mFetched.html) {
        const mDoc = new DOMParser().parseFromString(mFetched.html, "text/html");
        let picEl = mDoc.querySelector('img.model-profile-pic, img[alt^="Profile photo of"]');
        if (!picEl && record.actress_name) {
          const targetAlt = cleanText(record.actress_name).toLowerCase();
          for (const candidate of mDoc.querySelectorAll('img[src*="/models/"]')) {
            if (cleanText(candidate.getAttribute("alt") || "").toLowerCase() === targetAlt) {
              picEl = candidate;
              break;
            }
          }
        }
        if (!picEl) {
          picEl = mDoc.querySelector('img[src*="/models/"]');
        }
        const picSrc = getImgSrc(picEl);
        if (picSrc) {
          const absPic = absUrl(picSrc, mFetched.finalUrl || mUrl);
          record.profile_image_url = absPic.replace(/_w96\.webp(\?.*)?$/i, "_w240.webp$1");
        } else {
          modelPhotoMissingReason = "model photo element not found";
        }
      } else {
        modelPhotoMissingReason = mFetched?.error || "model page fetch failed";
      }
    } else {
      delete record._model_profile_url;
    }
    if (detailDoc && (!record.video_preview_url || !record.video_thumbnail_url)) {
      const nv5 = await extractNv5Media(detailDoc, detailUrl);
      if (!record.video_preview_url && nv5.videoUrl) record.video_preview_url = nv5.videoUrl;
      if (!record.video_thumbnail_url && nv5.posterUrl) record.video_thumbnail_url = nv5.posterUrl;
    }
    record = await enrichFromSisterSites(record);

    const res = await sendMsg({ type: "SAVE_SELECTED", record });
    if (!res?.ok) {
      setStatus(res?.error || "Save failed.", "err");
      return;
    }

    const data = res.data || {};
    await refreshCount();
    const title = data.video?.video_title || "Video";
    const cat = data.video?.category || DEFAULT_CATEGORY;
    if (data.status === "duplicate") {
      setStatus(`Already saved: ${title}`, "warn");
    } else if (modelPhotoMissingReason) {
      setStatus(`Saved (no model photo: ${modelPhotoMissingReason}): ${title}`, "warn");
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
  function setHidden(next, persist = true) {
    hidden = Boolean(next);
    host.style.display = hidden ? "none" : "block";
    if (hidden) {
      setPicker(false, persist);
    } else {
      refreshCount();
    }
    if (persist && chrome?.storage?.local) {
      chrome.storage.local.set({ [HIDDEN_KEY]: hidden });
    }
  }

  closeBtn.addEventListener("click", () => {
    setHidden(true);
  });
  listToggle.addEventListener("click", () => {
    listOpen = !listOpen;
    savedListEl.classList.toggle("collapsed", !listOpen);
    listArrow.textContent = listOpen ? "▾" : "▸";
    if (listOpen) refreshCount();
  });
  undoBtn.addEventListener("click", async () => {
    const res = await sendMsg({ type: "REMOVE_LAST" });
    if (res?.ok && res.data) {
      renderSavedList(res.data.rows || []);
      if (res.data.removed) {
        setStatus(`Removed: ${res.data.removed.video_title || "Last row"}`, "warn");
      } else {
        setStatus("No saved rows to remove.", "warn");
      }
    } else {
      setStatus(res?.error || "Undo failed.", "err");
    }
  });
  pageBtn.addEventListener("click", () => {
    saveFromHint({ video_page_url: location.href });
  });
  dlBtn.addEventListener("click", async () => {
    setStatus("Opening save dialog...");
    const res = await sendMsg({ type: "EXPORT_CSV" });
    if (!res?.ok) {
      setStatus(res?.error || "CSV export failed.", "err");
      return;
    }
    setStatus(`Saved selected_videos.csv (${res.count} rows).`, "ok");
  });
  clearBtn.addEventListener("click", async () => {
    const res = await sendMsg({ type: "CLEAR_SELECTED" });
    if (res?.ok) {
      renderSavedList([]);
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

  // Keep counter, visibility, and picker state synced across pages/tabs
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEY]) {
      const next = Array.isArray(changes[STORAGE_KEY].newValue)
        ? changes[STORAGE_KEY].newValue
        : [];
      renderSavedList(next);
    }
    if (changes[HIDDEN_KEY]) {
      const nextHidden = Boolean(changes[HIDDEN_KEY].newValue);
      if (nextHidden !== hidden) setHidden(nextHidden, false);
    }
    if (changes[PICKER_KEY]) {
      const nextOn = Boolean(changes[PICKER_KEY].newValue);
      if (nextOn !== pickerOn && !hidden) setPicker(nextOn, false);
      else if (!nextOn && pickerOn) setPicker(false, false);
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "TOGGLE_WIDGET") {
      setHidden(!hidden);
    }
  });

  refreshCount();
  if (chrome?.storage?.local) {
    chrome.storage.local.get({ [PICKER_KEY]: false, [HIDDEN_KEY]: false }, (res) => {
      const startHidden = Boolean(res && res[HIDDEN_KEY]);
      setHidden(startHidden, false);
      if (!startHidden && res && res[PICKER_KEY]) {
        setPicker(true, false);
      }
    });
  } else {
    setHidden(false, false);
  }
})();
