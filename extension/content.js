(() => {
  if (window.__videoLinkPickerLoaded) return;
  window.__videoLinkPickerLoaded = true;

  // Never inject inside the local Video Link Extractor dashboard itself.
  if (location.hostname === "127.0.0.1" && location.port === "5000") return;

  const HOST_ID = "vlp-floating-widget-host";
  let pickerOn = false;
  let hoveredEl = null;
  let minimized = false;
  let hidden = false;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;";
  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = `
    <style>
      .panel {
        width: 264px;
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
        <button class="pick-btn" id="pick-btn">Picker: OFF (Tap to enable)</button>
        <div class="meta">
          <span>Saved in CSV</span>
          <span class="count-badge" id="count">0</span>
        </div>
        <div class="actions">
          <button class="btn full" id="page-btn">+ Add Current Page</button>
          <button class="btn primary" id="dl-btn">Download CSV</button>
          <button class="btn" id="clear-btn">Clear</button>
        </div>
        <div class="status" id="status">Ready.</div>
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

  function setStatus(text, kind = "") {
    statusEl.textContent = text;
    statusEl.className = `status ${kind}`.trim();
  }

  function refreshCount() {
    chrome.runtime.sendMessage({ type: "GET_SELECTED" }, (res) => {
      if (res && res.ok && res.data) {
        countEl.textContent = String(res.data.count ?? 0);
      }
    });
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

  function setPicker(next) {
    pickerOn = next;
    dotEl.classList.toggle("on", pickerOn);
    pickBtn.classList.toggle("on", pickerOn);
    pickBtn.textContent = pickerOn ? "Picker: ON (Click any video)" : "Picker: OFF (Tap to enable)";
    if (!pickerOn) {
      clearHighlight();
      setStatus("Picker OFF.");
    } else {
      setStatus("Kisi bhi video card pe tap/click karein.", "ok");
    }
  }

  function findVideoTarget(target) {
    if (!target || target === host || host.contains(target)) return null;
    const p1Card = target.closest("div.list-block-grid-child-container");
    if (p1Card) return p1Card;
    const vidLink = target.closest('a[href*="/video/"], a[href*="/watch"], a[href*="/clip/"]');
    if (vidLink) return vidLink;
    const anyLinkWithMedia = target.closest("a[href]");
    if (anyLinkWithMedia && anyLinkWithMedia.querySelector("img, video")) return anyLinkWithMedia;
    const videoEl = target.closest("video");
    if (videoEl) return videoEl;
    return null;
  }

  function absUrl(raw) {
    if (!raw) return "";
    try {
      return new URL(raw, location.href).href;
    } catch {
      return raw;
    }
  }

  function extractCardPayload(el) {
    if (el.tagName === "VIDEO") {
      const src = el.currentSrc || el.getAttribute("src") || el.querySelector("source")?.getAttribute("src") || "";
      return {
        video_page_url: location.href,
        video_preview_url: absUrl(src),
        video_thumbnail_url: absUrl(el.getAttribute("poster") || ""),
        video_title: el.getAttribute("title") || document.title || "",
      };
    }

    const vidLink =
      el.matches?.('a[href*="/video/"]')
        ? el
        : el.querySelector?.('a[href*="/video/"]') || (el.matches?.("a[href]") ? el : el.querySelector?.("a[href]"));

    const pageUrl = vidLink ? absUrl(vidLink.getAttribute("href")) : location.href;

    let title = vidLink?.getAttribute("title") || vidLink?.textContent?.trim() || "";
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
    const previewUrl =
      mbEl?.getAttribute("data-mediabook-src") ||
      el.querySelector?.("video")?.currentSrc ||
      el.querySelector?.("video")?.getAttribute("src") ||
      el.querySelector?.("video source")?.getAttribute("src") ||
      "";

    const img = el.querySelector?.("img");
    const thumbUrl = img?.getAttribute("src") || "";

    const modelLink = el.querySelector?.('a[href*="/model/"]');
    const actressName = modelLink?.textContent?.trim() || "";
    const actressHref = modelLink?.getAttribute("href") || "";

    return {
      actress_name: actressName,
      actress_href: actressHref,
      video_thumbnail_url: absUrl(thumbUrl),
      video_title: title,
      video_page_url: pageUrl,
      video_preview_url: absUrl(previewUrl),
    };
  }

  function savePayload(payload, flashEl = null) {
    if (!payload.video_page_url) {
      setStatus("Video URL nahi mila.", "err");
      return;
    }
    setStatus("Saving video data...");
    chrome.runtime.sendMessage({ type: "ADD_SELECTED", payload }, (res) => {
      if (!res || !res.ok) {
        setStatus(res?.error || res?.data?.error || "Save failed.", "err");
        return;
      }
      const data = res.data || {};
      countEl.textContent = String(data.count ?? 0);
      const title = data.video?.video_title || "Video";
      const cat = data.video?.category || "Uncategorized";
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
    });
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
      const payload = extractCardPayload(target);
      savePayload(payload, target);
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
    savePayload({ video_page_url: location.href });
  });
  dlBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "DOWNLOAD_CSV" }, (res) => {
      if (res && res.ok) setStatus("selected_videos.csv downloaded!", "ok");
      else setStatus(res?.error || "Download failed.", "err");
    });
  });
  clearBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "CLEAR_SELECTED" }, (res) => {
      if (res && res.ok) {
        countEl.textContent = "0";
        setStatus("CSV list cleared.", "warn");
      } else {
        setStatus(res?.error || "Clear failed.", "err");
      }
    });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "TOGGLE_WIDGET") {
      hidden = !hidden;
      host.style.display = hidden ? "none" : "block";
      if (!hidden) refreshCount();
      else setPicker(false);
    }
  });

  refreshCount();
})();
