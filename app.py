import csv
import io
import os
import re
import threading
from urllib.parse import urlparse

from flask import Flask, Response, jsonify, render_template, request, send_file

from extractor import CSV_FIELDS, _normalize_category, extract_single_video, extract_videos

app = Flask(__name__)

SELECTED_CSV_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "selected_videos.csv")
_csv_lock = threading.Lock()


def _normalize_row(item: dict) -> dict:
    row = {}
    for field in CSV_FIELDS:
        val = item.get(field, "")
        row[field] = _normalize_category(val) if field == "category" else str(val or "").strip()
    return row


def _read_selected_rows() -> list[dict]:
    if not os.path.exists(SELECTED_CSV_PATH):
        return []
    with open(SELECTED_CSV_PATH, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        return [_normalize_row(r) for r in reader]


def _write_selected_rows(rows: list[dict]) -> None:
    with open(SELECTED_CSV_PATH, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_FIELDS)
        writer.writeheader()
        for r in rows:
            writer.writerow(_normalize_row(r))


def _row_key(row: dict) -> str:
    return (row.get("video_page_url") or row.get("video_preview_url") or "").strip().lower()


@app.get("/")
def index():
    return render_template("index.html")


@app.post("/extract")
def extract():
    data = request.get_json(silent=True) or {}
    url = data.get("url", "")
    mode = data.get("mode", "html")
    if mode not in ("html", "ytdlp", "crawl", "browser"):
        mode = "html"

    url_filter = str(data.get("url_filter", "") or "")
    try:
        max_pages = int(data.get("max_pages", 20))
    except (TypeError, ValueError):
        max_pages = 20

    try:
        clean_url, items, stats = extract_videos(url, mode=mode, max_pages=max_pages, url_filter=url_filter)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": f"Extraction failed: {exc}"}), 500

    return jsonify({"url": clean_url, "count": len(items), "videos": items, "stats": stats})


@app.post("/download")
def download():
    data = request.get_json(silent=True) or {}
    videos = data.get("videos") or []
    source_url = data.get("url", "")

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(CSV_FIELDS)
    for item in videos:
        if not isinstance(item, dict):
            continue
        row = _normalize_row(item)
        writer.writerow([row[field] for field in CSV_FIELDS])

    host = urlparse(source_url).netloc if source_url else "videos"
    safe_host = re.sub(r"[^a-zA-Z0-9._-]+", "_", host).strip("_") or "videos"
    filename = f"{safe_host}_videos.csv"

    # utf-8-sig ensures Excel displays Unicode/Hindi titles properly.
    csv_bytes = output.getvalue().encode("utf-8-sig")
    return Response(
        csv_bytes,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/selected")
def get_selected():
    with _csv_lock:
        rows = _read_selected_rows()
    return jsonify({"count": len(rows), "csv_path": SELECTED_CSV_PATH, "videos": rows})


@app.post("/api/selected")
def add_selected():
    data = request.get_json(silent=True) or {}
    page_url = str(data.get("video_page_url") or data.get("url") or "").strip()
    if not page_url:
        return jsonify({"error": "video_page_url missing."}), 400

    try:
        record = _normalize_row(extract_single_video(page_url, hint=data))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        # If the detail page request fails temporarily, still save valid card hint if preview exists
        fallback_preview = str(data.get("video_preview_url") or "").strip()
        if fallback_preview:
            record = _normalize_row({**data, "video_page_url": page_url})
        else:
            return jsonify({"error": f"Extraction failed: {exc}"}), 500

    key = _row_key(record)
    with _csv_lock:
        rows = _read_selected_rows()
        if key and any(_row_key(r) == key for r in rows):
            return jsonify(
                {"status": "duplicate", "count": len(rows), "csv_path": SELECTED_CSV_PATH, "video": record}
            )
        rows.append(record)
        _write_selected_rows(rows)
        total = len(rows)

    return jsonify({"status": "added", "count": total, "csv_path": SELECTED_CSV_PATH, "video": record})


@app.get("/api/selected/download")
def download_selected():
    with _csv_lock:
        if not os.path.exists(SELECTED_CSV_PATH):
            _write_selected_rows([])
    return send_file(
        SELECTED_CSV_PATH,
        mimetype="text/csv; charset=utf-8",
        as_attachment=True,
        download_name="selected_videos.csv",
    )


@app.post("/api/selected/clear")
def clear_selected():
    with _csv_lock:
        _write_selected_rows([])
    return jsonify({"status": "cleared", "count": 0, "csv_path": SELECTED_CSV_PATH})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
