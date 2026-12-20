const API_BASE = "http://127.0.0.1:5000";

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_WIDGET" });
  } catch {
    // Tab may not have the content script (e.g., chrome:// pages).
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "GET_SELECTED") {
    fetch(`${API_BASE}/api/selected`)
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: "Server band hai. Terminal me 'python app.py' chalayein." }));
    return true;
  }

  if (msg.type === "ADD_SELECTED") {
    fetch(`${API_BASE}/api/selected`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(msg.payload || {}),
    })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: "Server band hai. Terminal me 'python app.py' chalayein." }));
    return true;
  }

  if (msg.type === "CLEAR_SELECTED") {
    fetch(`${API_BASE}/api/selected/clear`, { method: "POST" })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: "Server band hai." }));
    return true;
  }

  if (msg.type === "DOWNLOAD_CSV") {
    chrome.downloads.download(
      {
        url: `${API_BASE}/api/selected/download`,
        filename: "selected_videos.csv",
        conflictAction: "overwrite",
        saveAs: false,
      },
      (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          sendResponse({ ok: false, error: chrome.runtime.lastError?.message || "Download failed." });
        } else {
          sendResponse({ ok: true });
        }
      }
    );
    return true;
  }

  return false;
});
