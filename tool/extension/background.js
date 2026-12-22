const STORAGE_KEY = "vlp_selected_videos";
const MAX_CATEGORY_LEN = 80;
const DEFAULT_CATEGORY = "Uncategorized";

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

const SECOND_LEVEL_TLDS = new Set(["co", "com", "net", "org", "gov", "edu", "ac"]);

function extractStudioName(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  try {
    let host = new URL(raw).hostname.toLowerCase().replace(/^(www|m)\./, "");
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

function cleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizeCategory(value) {
  const text = cleanText(value);
  if (!text || text.includes(",") || text.includes(";") || text.length > MAX_CATEGORY_LEN) {
    return DEFAULT_CATEGORY;
  }
  return text;
}

function titleFromUrl(url) {
  try {
    const seg = new URL(url).pathname.split("/").filter(Boolean).pop() || "";
    return cleanText(decodeURIComponent(seg).replace(/[-_]+/g, " ")) || "Untitled Video";
  } catch {
    return "Untitled Video";
  }
}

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

function normalizeRow(item = {}) {
  const row = {};
  for (const field of CSV_FIELDS) {
    row[field] =
      field === "category" ? normalizeCategory(item[field]) : String(item[field] ?? "").trim();
  }
  row.studio_name = row.studio_name || extractStudioName(row.video_page_url || row.video_preview_url);
  row.actress_name = row.actress_name || "Unknown";
  row.video_page_url = row.video_page_url || row.video_preview_url;
  row.video_preview_url = row.video_preview_url || row.video_page_url;
  row.video_title = row.video_title || titleFromUrl(row.video_page_url);
  if ((!row.profile_image_url || /\/placeholders\//i.test(row.profile_image_url)) && row.video_thumbnail_url) {
    row.profile_image_url = row.video_thumbnail_url;
  }
  if (!row.video_thumbnail_url && row.profile_image_url) {
    row.video_thumbnail_url = row.profile_image_url;
  }
  row.more_images = row.more_images || buildPornpicsFallbackUrl(row.actress_name, row.studio_name);
  return row;
}

function rowKey(row) {
  return (row.video_page_url || row.video_preview_url || "").trim().toLowerCase();
}

async function readRows() {
  const stored = await chrome.storage.local.get({ [STORAGE_KEY]: [] });
  const raw = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
  return raw.map(normalizeRow);
}

async function writeRows(rows) {
  await chrome.storage.local.set({ [STORAGE_KEY]: rows.map(normalizeRow) });
}

function csvCell(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(rows) {
  const lines = [CSV_FIELDS.join(",")];
  for (const row of rows) {
    const norm = normalizeRow(row);
    lines.push(CSV_FIELDS.map((field) => csvCell(norm[field])).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_WIDGET" });
  } catch {
    // Tab was open before extension reload or didn't have content script yet — inject it now.
    if (tab.url && /^https?:\/\//i.test(tab.url)) {
      try {
        await chrome.storage.local.set({ vlp_widget_hidden: false });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"],
        });
      } catch {
        // Protected page where injection isn't allowed.
      }
    }
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "GET_SELECTED") {
    readRows()
      .then((rows) => sendResponse({ ok: true, data: { count: rows.length, rows } }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Storage read failed." }));
    return true;
  }

  if (msg.type === "FETCH_HTML") {
    const targetUrl = String(msg.url || "").trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      sendResponse({ ok: false, error: "Invalid URL." });
      return false;
    }
    fetch(targetUrl, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        sendResponse({ ok: true, html, finalUrl: res.url || targetUrl });
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Fetch failed." }));
    return true;
  }

  if (msg.type === "CHECK_IMAGE") {
    const targetUrl = String(msg.url || "").trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      sendResponse({ ok: false });
      return false;
    }
    fetch(targetUrl, { method: "HEAD" })
      .then((res) => {
        const ctype = (res.headers.get("content-type") || "").toLowerCase();
        sendResponse({ ok: Boolean(res.ok && ctype.startsWith("image/")) });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === "CHECK_URL") {
    const targetUrl = String(msg.url || "").trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      sendResponse({ ok: false, status: 0, finalUrl: "" });
      return false;
    }
    fetch(targetUrl, { method: "HEAD", redirect: "follow" })
      .then((res) => {
        sendResponse({ ok: res.ok, status: res.status, finalUrl: res.url || targetUrl });
      })
      .catch(() => sendResponse({ ok: false, status: 0, finalUrl: "" }));
    return true;
  }

  if (msg.type === "SAVE_SELECTED") {
    const record = normalizeRow(msg.record || {});
    const key = rowKey(record);
    if (!key) {
      sendResponse({ ok: false, error: "Video URL missing." });
      return false;
    }

    readRows()
      .then(async (rows) => {
        if (rows.some((r) => rowKey(r) === key)) {
          sendResponse({
            ok: true,
            data: { status: "duplicate", count: rows.length, video: record },
          });
          return;
        }
        rows.push(record);
        await writeRows(rows);
        sendResponse({
          ok: true,
          data: { status: "added", count: rows.length, video: record },
        });
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Save failed." }));
    return true;
  }

  if (msg.type === "REMOVE_LAST") {
    readRows()
      .then(async (rows) => {
        if (rows.length === 0) {
          sendResponse({ ok: true, data: { count: 0, rows: [], removed: null } });
          return;
        }
        const removed = rows.pop();
        await writeRows(rows);
        sendResponse({ ok: true, data: { count: rows.length, rows, removed } });
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Undo failed." }));
    return true;
  }

  if (msg.type === "REMOVE_BY_KEY") {
    const targetKey = String(msg.key || "").trim().toLowerCase();
    readRows()
      .then(async (rows) => {
        const idx = rows.findIndex((r) => rowKey(r) === targetKey);
        if (idx === -1) {
          sendResponse({ ok: true, data: { count: rows.length, rows, removed: null } });
          return;
        }
        const [removed] = rows.splice(idx, 1);
        await writeRows(rows);
        sendResponse({ ok: true, data: { count: rows.length, rows, removed } });
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Delete failed." }));
    return true;
  }

  if (msg.type === "CLEAR_SELECTED") {
    writeRows([])
      .then(() => sendResponse({ ok: true, data: { count: 0, rows: [] } }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Clear failed." }));
    return true;
  }

  if (msg.type === "EXPORT_CSV") {
    readRows()
      .then((rows) => {
        const csvText = buildCsv(rows);
        const dataUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(csvText)}`;
        chrome.downloads.download(
          {
            url: dataUrl,
            filename: "selected_videos.csv",
            saveAs: true,
          },
          (downloadId) => {
            const err = chrome.runtime.lastError;
            if (err || !downloadId) {
              sendResponse({
                ok: false,
                error: err?.message || "Download canceled or blocked.",
              });
            } else {
              sendResponse({ ok: true, count: rows.length, downloadId });
            }
          }
        );
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Export failed." }));
    return true;
  }

  return false;
});
