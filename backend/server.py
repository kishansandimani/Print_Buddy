#!/usr/bin/env python3
"""PrintReady AI - tiny local server (Python standard library only).
Run:  python server.py        then open  http://localhost:8000
Everything is stored in ONE SQLite database file: ./data/printready.db (models, records, stats, settings,
print history, printers). Old v33 plain files in ./data are imported automatically the first time.
The AR share files (data/ar) stay as plain files because the separate AR server reads them."""
import atexit, base64, shutil, subprocess
import notify
try:
    import bambu
except ImportError:
    bambu = None
import http.server, socketserver, json, os, re, sys, time, secrets, socket, ssl, sqlite3, threading, urllib.parse, urllib.request, urllib.error, hashlib, hmac, http.cookies
try:
    import virtual_printer
except ImportError:          # the virtual printer is optional
    virtual_printer = None

ROOT = os.path.dirname(os.path.abspath(__file__))            # backend/ : server code and the data/ folder
FRONT = os.path.join(os.path.dirname(ROOT), "frontend")        # frontend/ : the pages the browser loads
DATA = os.path.join(ROOT, "data")
FILES = os.path.join(DATA, "files")          # only used to import models saved by v33 and older
RECORDS = os.path.join(DATA, "records.json")  # old v33 files, imported once (then left untouched as a backup)
STATS = os.path.join(DATA, "stats.json")
HISTORY = os.path.join(DATA, "history.json")
SETTINGS = os.path.join(DATA, "settings.json")
PRINTERS = os.path.join(DATA, "printers.json")
DB_PATH = os.path.join(DATA, "printready.db")
AR_DIR = os.path.join(DATA, "ar")
AR_PORT = 8001
AR_HTTPS = False
AR_RUNNING = [False]
MAX_FILE = 300 * 1024 * 1024
os.makedirs(AR_DIR, exist_ok=True)
os.makedirs(DATA, exist_ok=True)


# ---------------- database (SQLite, part of Python - no installs) ----------------
DB_LOCK = threading.Lock()   # one writer at a time; the server handles requests in several threads

def db():
    c = sqlite3.connect(DB_PATH, timeout=30)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA synchronous=NORMAL")
    return c

def init_db():
    with DB_LOCK, db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER);
        CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER, created INTEGER, data BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER, printer TEXT, action TEXT, file TEXT, ok INTEGER, note TEXT);
        CREATE TABLE IF NOT EXISTS printers (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, name TEXT, type TEXT, url TEXT, key TEXT);
        CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, password_hash BLOB NOT NULL, created INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS queue (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, data BLOB, size INTEGER, target TEXT, printer TEXT, status TEXT NOT NULL, created INTEGER, started INTEGER, finished INTEGER, note TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
        """)
        migrate_old_files(c)
    c.close()

def kv_get(key, default):
    c = db()
    try:
        r = c.execute("SELECT value FROM kv WHERE key=?", (key,)).fetchone()
        return r[0].encode("utf8") if r else default
    finally:
        c.close()

def kv_put(key, body, conn=None):
    text = body.decode("utf8") if isinstance(body, bytes) else body
    if conn is not None:
        conn.execute("INSERT INTO kv(key,value,updated) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated", (key, text, int(time.time() * 1000)))
        return
    with DB_LOCK, db() as c:
        kv_put(key, text, c)
    c.close()

def migrate_old_files(c):
    """One-time import of the plain files that v33 and older kept in ./data. The old files are NOT deleted."""
    if c.execute("SELECT 1 FROM kv WHERE key='_migrated_v34'").fetchone():
        return
    n = {"files": 0, "docs": 0, "history": 0, "printers": 0, "skipped": 0}
    for key, fp in (("records", RECORDS), ("stats", STATS), ("settings", SETTINGS)):
        try:
            raw = open(fp, "rb").read()
            json.loads(raw)
            kv_put(key, raw, c)
            n["docs"] += 1
        except FileNotFoundError:
            pass
        except Exception:
            n["skipped"] += 1
    try:
        for e in json.load(open(HISTORY, encoding="utf8")):
            c.execute("INSERT INTO history(t,printer,action,file,ok,note) VALUES(?,?,?,?,?,?)",
                      (e.get("t"), e.get("printer"), e.get("action"), e.get("file", ""), 1 if e.get("ok", True) else 0, e.get("note", "")))
            n["history"] += 1
    except Exception:
        pass
    try:
        for p in json.load(open(PRINTERS, encoding="utf8")):
            c.execute("INSERT OR IGNORE INTO printers(id,name,type,url,key) VALUES(?,?,?,?,?)", (p["id"], p["name"], p["type"], p["url"], p.get("key", "")))
            n["printers"] += 1
    except Exception:
        pass
    if os.path.isdir(FILES):
        for fn in os.listdir(FILES):
            m = re.fullmatch(r"(\d{1,20})\.bin", fn)
            if not m:
                continue
            try:
                fid = m.group(1)
                data = open(os.path.join(FILES, fn), "rb").read()
                try:
                    name = open(os.path.join(FILES, fid + ".name"), encoding="utf8").read()
                except Exception:
                    name = fid
                c.execute("INSERT OR REPLACE INTO files(id,name,size,created,data) VALUES(?,?,?,?,?)", (fid, name[:200], len(data), int(os.path.getmtime(os.path.join(FILES, fn)) * 1000), data))
                n["files"] += 1
            except Exception:
                n["skipped"] += 1
    kv_put("_migrated_v34", json.dumps(n), c)
    if n["files"] or n["docs"] or n["history"] or n["printers"]:
        print("  Imported your old data into printready.db: %(files)d models, %(docs)d settings/records files, %(history)d history entries, %(printers)d printers (old files left in place as a backup)." % n)


# ---------------- printers (Klipper/Moonraker and OctoPrint over your local network) ----------------
def load_printers():
    c = db()
    try:
        return [{"id": r[0], "name": r[1], "type": r[2], "url": r[3], "key": r[4] or ""} for r in c.execute("SELECT id,name,type,url,key FROM printers ORDER BY seq")]
    finally:
        c.close()

def add_printer(p):
    with DB_LOCK, db() as c:
        c.execute("INSERT INTO printers(id,name,type,url,key) VALUES(?,?,?,?,?)", (p["id"], p["name"], p["type"], p["url"], p.get("key", "")))
    c.close()

def delete_printer(pid):
    with DB_LOCK, db() as c:
        c.execute("DELETE FROM printers WHERE id=?", (pid,))
    c.close()

# ---------------- virtual printers (software printers that speak the Moonraker API) ----------------
VP = {}            # printer id -> running VirtualPrinter
VP_MAX = 6

def vp_cfg():
    try:
        return json.loads(kv_get("vprinters", b"[]").decode("utf8"))
    except Exception:
        return []

def vp_save():
    kv_put("vprinters", json.dumps([{"id": pid, "port": v.port, "profile": v.profile, "speed": v.speed, "name": v.name} for pid, v in VP.items()]))

def vp_free_port():
    used = {v.port for v in VP.values()}
    for port in range(7125, 7200):
        if port in used:
            continue
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", port))
            return port
        except OSError:
            continue
        finally:
            s.close()
    return None

def vp_create(name, profile, speed):
    if virtual_printer is None:
        raise ValueError("virtual_printer.py is missing from the PrintReady folder")
    if len(VP) >= VP_MAX:
        raise ValueError("You can run up to %d virtual printers. Remove one first." % VP_MAX)
    port = vp_free_port()
    if not port:
        raise ValueError("No free port found between 7125 and 7199")
    vp = virtual_printer.VirtualPrinter(name, port, profile, speed).serve()
    p = {"id": str(time.time_ns() // 1000), "name": name, "type": "moonraker", "url": "http://127.0.0.1:%d" % port, "key": ""}
    add_printer(p)
    VP[p["id"]] = vp
    vp_save()
    return p

def vp_remove(pid):
    vp = VP.pop(pid, None)
    if vp:
        vp.stop()
        folder = os.path.abspath(vp.folder)
        if folder.startswith(os.path.abspath(os.path.join(DATA, "virtual")) + os.sep):
            import shutil
            shutil.rmtree(folder, ignore_errors=True)
        vp_save()

def vp_start_saved():
    if virtual_printer is None:
        return
    known = {p["id"] for p in load_printers()}
    for e in vp_cfg():
        if e.get("id") not in known:
            continue
        try:
            VP[e["id"]] = virtual_printer.VirtualPrinter(e.get("name", "Virtual Printer"), int(e["port"]), e.get("profile", "ender220"), e.get("speed", 10)).serve()
        except Exception as ex:
            print("  (virtual printer '%s' could not start on port %s: %s)" % (e.get("name"), e.get("port"), ex))
    vp_save()

def public(p):
    d = {"id": p["id"], "name": p["name"], "type": p["type"], "url": p["url"], "hasKey": bool(p.get("key"))}
    v = VP.get(p["id"])
    if v:
        d.update({"virtual": True, "profile": v.profile, "speed": v.speed, "bed": [v.W, v.D, v.H]})
    return d

def fetch_json(url, key=None, timeout=4):
    req = urllib.request.Request(url, headers={"X-Api-Key": key} if key else {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())

def printer_status(p):
    out = _printer_status_raw(p)
    v = VP.get(p["id"])
    if v and isinstance(out, dict):
        out.update({"virtual": True, "fault": v.fault, "power": v.power, "recovery": v.recovery_info(), "ooze": round(v.ooze, 1), "bedMesh": v.bed_mesh, "accel": v.accel, "chaos": v.chaos, "filamentChanges": v.filament_changes})
        out.setdefault("profile", v.profile)
        out.setdefault("speedFactor", v.speed)
    return out


def _bambu_args(p):
    host = bambu.parse_url(p["url"]); serial, code = bambu.split_key(p.get("key"))
    return host, serial, code

def _printer_status_raw(p):
    base, key = p["url"], p.get("key")
    try:
        if p["type"] == "bambu":
            if bambu is None:
                return {"state": "offline", "error": "bambu.py is missing"}
            return bambu.status(*_bambu_args(p))
        if p["type"] == "moonraker":
            d = fetch_json(base + "/printer/objects/query?extruder&heater_bed&print_stats&display_status&toolhead&virtual_sdcard&fan", key)["result"]["status"]
            ps = d.get("print_stats", {})
            st = {"standby": "idle", "complete": "done", "cancelled": "idle"}.get(ps.get("state", "standby"), ps.get("state", "idle"))
            pos = (d.get("toolhead") or {}).get("position")
            sd = d.get("virtual_sdcard") or {}
            info = ps.get("info") or {}
            out = {"state": st, "file": ps.get("filename") or "", "progress": round((d.get("display_status", {}).get("progress") or 0) * 100),
                   "nozzle": round(d.get("extruder", {}).get("temperature", 0)), "nozzleTarget": round(d.get("extruder", {}).get("target", 0)),
                   "bed": round(d.get("heater_bed", {}).get("temperature", 0)), "bedTarget": round(d.get("heater_bed", {}).get("target", 0)),
                   "pos": [round(v, 3) for v in pos[:3]] if isinstance(pos, list) and len(pos) >= 3 else None,
                   "filePos": sd.get("file_position"), "fileSize": sd.get("file_size"), "printDuration": ps.get("print_duration"),
                   "filament": ps.get("filament_used"), "layer": info.get("current_layer"), "totalLayer": info.get("total_layer"),
                   "message": ps.get("message") or "", "fan": round(((d.get("fan") or {}).get("speed") or 0) * 100), "speedFactor": 1}
            v = VP.get(p["id"])
            if v:
                out.update({"virtual": True, "speedFactor": v.speed, "bed_mm": [v.W, v.D, v.H], "profile": v.profile})
            return out
        a = fetch_json(base + "/api/printer", key)
        fl = a.get("state", {}).get("flags", {})
        st = "error" if fl.get("error") else "paused" if fl.get("paused") else "printing" if fl.get("printing") else "idle"
        j = fetch_json(base + "/api/job", key)
        t = a.get("temperature", {})
        return {"state": st, "file": (j.get("job", {}).get("file", {}) or {}).get("name") or "", "progress": round((j.get("progress", {}).get("completion") or 0)),
                "nozzle": round(t.get("tool0", {}).get("actual") or 0), "nozzleTarget": round(t.get("tool0", {}).get("target") or 0),
                "bed": round(t.get("bed", {}).get("actual") or 0), "bedTarget": round(t.get("bed", {}).get("target") or 0)}
    except urllib.error.HTTPError as e:
        return {"state": "error" if e.code in (401, 403) else "offline", "error": "HTTP %d" % e.code}
    except Exception as e:
        return {"state": "offline", "error": str(e)[:80]}

def printer_cmd(p, action, name=None):
    if p["type"] == "bambu":
        if bambu is None:
            raise ValueError("bambu.py is missing")
        return bambu.command(*_bambu_args(p), action, name)
    h = {"X-Api-Key": p["key"]} if p.get("key") else {}
    if p["type"] == "moonraker":
        url = p["url"] + ("/printer/print/start?filename=" + urllib.parse.quote(name) if action == "start" else "/printer/firmware_restart" if action == "restart" else "/printer/print/" + action)
        req = urllib.request.Request(url, data=b"", headers=h, method="POST")
    else:
        h["Content-Type"] = "application/json"
        if action == "start":
            url, body = p["url"] + "/api/files/local/" + urllib.parse.quote(name), {"command": "select", "print": True}
        elif action == "cancel":
            url, body = p["url"] + "/api/job", {"command": "cancel"}
        else:
            url, body = p["url"] + "/api/job", {"command": "pause", "action": action}
        req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=h, method="POST")
    with urllib.request.urlopen(req, timeout=10) as r:
        return r.status

def printer_webcam(p):
    if p["type"] == "bambu":
        return None
    try:
        if p["type"] == "moonraker":
            d = fetch_json(p["url"] + "/server/webcams/list", p.get("key"))
            u = next((w.get("stream_url") for w in d["result"]["webcams"] if w.get("enabled", True) and w.get("stream_url")), None)
        else:
            w = fetch_json(p["url"] + "/api/settings", p.get("key")).get("webcam", {})
            u = w.get("streamUrl") if w.get("webcamEnabled", True) else None
        return urllib.parse.urljoin(p["url"] + "/", u) if u else None
    except Exception:
        return None

def printer_snapshot(p):
    """One still picture from the printer's own webcam: (content-type, bytes) or None. Works with Moonraker and OctoPrint webcam settings."""
    if p["type"] == "bambu":
        return None
    try:
        if p["type"] == "moonraker":
            d = fetch_json(p["url"] + "/server/webcams/list", p.get("key"))
            u = next((w.get("snapshot_url") for w in d["result"]["webcams"] if w.get("enabled", True) and w.get("snapshot_url")), None)
        else:
            w = fetch_json(p["url"] + "/api/settings", p.get("key")).get("webcam", {})
            u = w.get("snapshotUrl") if w.get("webcamEnabled", True) else None
        if not u:
            return None
        full = urllib.parse.urljoin(p["url"] + "/", u)
        if urllib.parse.urlparse(full).scheme not in ("http", "https"):
            return None
        req = urllib.request.Request(full)
        if p.get("key"):
            req.add_header("X-Api-Key", p["key"])
        with urllib.request.urlopen(req, timeout=6) as r:
            data = r.read(6 * 1024 * 1024)
            ct = r.headers.get("Content-Type", "image/jpeg").split(";")[0].strip()
        return (ct if ct.startswith("image/") else "image/jpeg"), data
    except Exception:
        return None

def log_event(p, action, name="", ok=True, note=""):
    try:
        with DB_LOCK, db() as c:
            c.execute("INSERT INTO history(t,printer,action,file,ok,note) VALUES(?,?,?,?,?,?)", (int(time.time() * 1000), p["name"], action, name, 1 if ok else 0, note))
            c.execute("DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY id DESC LIMIT 200)")
        c.close()
    except Exception as e:
        print("  (could not write history: %s)" % e)

def history_json():
    c = db()
    try:
        rows = c.execute("SELECT t,printer,action,file,ok,note FROM history ORDER BY id").fetchall()
    finally:
        c.close()
    return json.dumps([{"t": r[0], "printer": r[1], "action": r[2], "file": r[3], "ok": bool(r[4]), "note": r[5]} for r in rows]).encode()

def multipart(fields, fname, data):
    b = "----pr%d" % time.time_ns()
    out = b""
    for k, v in fields.items():
        out += ("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n" % (b, k, v)).encode()
    out += ("--%s\r\nContent-Disposition: form-data; name=\"file\"; filename=\"%s\"\r\nContent-Type: application/octet-stream\r\n\r\n" % (b, fname)).encode() + data + ("\r\n--%s--\r\n" % b).encode()
    return out, "multipart/form-data; boundary=" + b

def printer_upload(p, fname, data, start):
    key = p.get("key")
    if p["type"] == "bambu":
        if bambu is None:
            raise ValueError("bambu.py is missing")
        host, serial, code = _bambu_args(p)
        bambu.upload(host, serial, code, fname, data)
        if start:
            bambu.command(host, serial, code, "start", fname)
        return 200
    if p["type"] == "moonraker":
        url, fields = p["url"] + "/server/files/upload", {"print": "true" if start else "false"}
    else:
        url, fields = p["url"] + "/api/files/local", {"print": "true" if start else "false", "select": "true" if start else "false"}
    body, ctype = multipart(fields, fname, data)
    h = {"Content-Type": ctype}
    if key:
        h["X-Api-Key"] = key
    with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=h, method="POST"), timeout=60) as r:
        return r.status

# ---------------- AR share (tiny separate server that can ONLY show one model behind a secret link) ----------------
def ar_token():
    fp = os.path.join(AR_DIR, "token.txt")
    if os.path.exists(fp):
        t = open(fp).read().strip()
        if re.fullmatch(r"[A-Za-z0-9_-]{8,40}", t):
            return t
    t = secrets.token_urlsafe(9)
    open(fp, "w").write(t)
    return t

AR_TOKEN = ar_token()

def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

# ---- one-click secure link for phone AR: starts the free "cloudflared" helper if it is installed (it is not part of this project) ----
TUNNEL = {"state": "idle", "url": "", "msg": "", "proc": None}   # state: idle | starting | ready | missing | error
TUNNEL_LOCK = threading.Lock()
TUNNEL_RE = re.compile(r"https://[a-z0-9][a-z0-9-]*\.trycloudflare\.com")

def tunnel_status():
    with TUNNEL_LOCK:
        return {"state": TUNNEL["state"], "url": TUNNEL["url"], "msg": TUNNEL["msg"]}

def tunnel_stop():
    with TUNNEL_LOCK:
        p = TUNNEL["proc"]
        TUNNEL.update(proc=None, state="idle", url="", msg="")
    if p is not None and p.poll() is None:
        try:
            p.terminate()
            p.wait(timeout=5)
        except Exception:
            try:
                p.kill()
            except Exception:
                pass

atexit.register(tunnel_stop)

def tunnel_start():
    with TUNNEL_LOCK:
        if TUNNEL["state"] in ("starting", "ready"):
            return
    exe = shutil.which("cloudflared")
    if not exe:
        with TUNNEL_LOCK:
            TUNNEL.update(proc=None, state="missing", url="", msg="cloudflared is not installed.")
        return
    target = ("https" if AR_HTTPS else "http") + "://127.0.0.1:%d" % AR_PORT      # only the AR share page is exposed, never the main app
    cmd = [exe, "tunnel", "--no-autoupdate", "--url", target] + (["--no-tls-verify"] if AR_HTTPS else [])
    try:
        kw = {"creationflags": 0x08000000} if os.name == "nt" else {}                  # no extra console window on Windows
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, **kw)
    except OSError as e:
        with TUNNEL_LOCK:
            TUNNEL.update(proc=None, state="error", url="", msg="Could not start cloudflared: %s" % e)
        return
    with TUNNEL_LOCK:
        TUNNEL.update(proc=p, state="starting", url="", msg="")

    def reader():
        found = False
        try:
            for raw in iter(p.stdout.readline, b""):
                m = TUNNEL_RE.search(raw.decode("utf8", "ignore"))
                if m and not found:
                    found = True
                    with TUNNEL_LOCK:
                        if TUNNEL["proc"] is p:
                            TUNNEL.update(state="ready", url=m.group(0), msg="")
        except Exception:
            pass
        try:
            p.wait()
        except Exception:
            pass
        with TUNNEL_LOCK:
            if TUNNEL["proc"] is p:
                TUNNEL.update(proc=None, state="idle" if found else "error", url="", msg="" if found else "The helper stopped before it made a link. Check your internet connection.")

    def watchdog():
        time.sleep(45)
        with TUNNEL_LOCK:
            stuck = TUNNEL["proc"] is p and TUNNEL["state"] == "starting"
        if stuck:
            tunnel_stop()
            with TUNNEL_LOCK:
                TUNNEL.update(state="error", msg="It took too long. Check your internet connection and try again.")

    threading.Thread(target=reader, daemon=True).start()
    threading.Thread(target=watchdog, daemon=True).start()

# ---- account profile (display name + photo, saved per user in the database) and password rules ----
PROFILE_PHOTO = re.compile(r"data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)\Z")
PW_FAILS = {}          # user id -> times of recent wrong "current password" answers
PW_LOCK = threading.Lock()

def profile_load(uid):
    try:
        d = json.loads(kv_get("profile:%d" % uid, b"{}").decode("utf8"))
        if not isinstance(d, dict):
            d = {}
    except Exception:
        d = {}
    return {"name": d["name"] if isinstance(d.get("name"), str) else "", "photo": d["photo"] if isinstance(d.get("photo"), str) else ""}

def profile_check(data):
    """Returns (clean_changes, error). Only the keys that were sent are changed."""
    out = {}
    if "name" in data:
        n = data["name"]
        if not isinstance(n, str):
            return None, "The name must be text."
        n = " ".join(n.split())
        if len(n) > 24 or any(ord(ch) < 32 for ch in n):
            return None, "Use up to 24 characters for the name."
        out["name"] = n
    if "photo" in data:
        ph = data["photo"]
        if not isinstance(ph, str):
            return None, "The photo must be a picture."
        if ph:
            m = PROFILE_PHOTO.match(ph) if len(ph) <= 260000 else None
            if not m:
                return None, "That photo is not a small JPG, PNG or WebP picture."
            try:
                raw = base64.b64decode(m.group(2), validate=True)
            except Exception:
                return None, "That photo could not be read."
            magic = {"jpeg": raw[:3] == b"\xff\xd8\xff", "png": raw[:8] == b"\x89PNG\r\n\x1a\n", "webp": raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"}[m.group(1)]
            if not magic or len(raw) > 190000:
                return None, "That photo is not a valid picture, or it is too big (limit about 190 KB)."
        out["photo"] = ph
    return out, None

def password_throttled(uid):
    now = time.time()
    with PW_LOCK:
        L = [t for t in PW_FAILS.get(uid, []) if now - t < 600]
        PW_FAILS[uid] = L
        return len(L) >= 5

def password_failed(uid):
    with PW_LOCK:
        PW_FAILS.setdefault(uid, []).append(time.time())

# ---- print-farm queue: jobs wait here and a background worker hands each one to a free printer ----
QUEUE_SEEN = {}
QUEUE_NOTED = set()          # job id -> True once its printer was seen printing (so "idle" afterwards means finished)
QUEUE_LIMIT = 50

def queue_list():
    c = db()
    try:
        rows = c.execute("SELECT id,name,size,target,printer,status,created,started,finished,note FROM queue ORDER BY id DESC LIMIT 100").fetchall()
    finally:
        c.close()
    names = {p["id"]: p["name"] for p in load_printers()}
    return [{"id": r[0], "name": r[1], "size": r[2], "target": r[3] or "any", "printer": r[4] or "", "printerName": names.get(r[4] or "", ""), "status": r[5],
             "created": r[6], "started": r[7], "finished": r[8], "note": r[9] or ""} for r in rows]

def queue_add(name, data, target):
    with DB_LOCK:
        c = db()
        try:
            n = c.execute("SELECT COUNT(*) FROM queue WHERE status='queued'").fetchone()[0]
            if n >= QUEUE_LIMIT:
                return None
            cur = c.execute("INSERT INTO queue(name,data,size,target,status,created) VALUES(?,?,?,?,?,?)", (name, data, len(data), target, "queued", int(time.time() * 1000)))
            c.commit()
            return cur.lastrowid
        finally:
            c.close()

def queue_set(jid, **kw):
    sets = ",".join("%s=?" % k for k in kw)
    with DB_LOCK:
        c = db()
        try:
            c.execute("UPDATE queue SET %s WHERE id=?" % sets, tuple(kw.values()) + (jid,))
            c.commit()
        finally:
            c.close()

def queue_cancel(jid):
    """queued -> cancelled; printing -> asks the printer to cancel. Returns (ok, message)."""
    c = db()
    try:
        r = c.execute("SELECT status,printer,name FROM queue WHERE id=?", (jid,)).fetchone()
    finally:
        c.close()
    if not r:
        return False, "No such job."
    if r[0] == "queued":
        queue_set(jid, status="cancelled", finished=int(time.time() * 1000), data=b"", note="cancelled before it started")
        return True, "Cancelled."
    if r[0] == "printing":
        p = next((x for x in load_printers() if x["id"] == r[1]), None)
        try:
            vv = VP.get(r[1])
            if vv and vv.rec and vv.state not in ("printing", "paused"):
                vv._rec_clear()                      # the print was waiting for power-loss recovery: drop it
            elif p:
                printer_cmd(p, "cancel")
        except Exception as e:
            return False, "The printer did not accept the cancel: %s" % str(e)[:60]
        queue_set(jid, status="cancelled", finished=int(time.time() * 1000), data=b"", note="cancelled while printing")
        return True, "Cancelled on the printer."
    return False, "That job is already %s." % r[0]

def queue_shift(p, data):
    """The slicer centres on a 256 mm bed; move the G-code to the middle of a virtual printer's bed."""
    v = VP.get(p["id"])
    if not v:
        return data
    dx, dy = v.W / 2 - 128, v.D / 2 - 128
    if not dx and not dy:
        return data
    out = []
    for line in data.decode("utf8", "ignore").split("\n"):
        if re.match(r"G[01] ", line):
            line = re.sub(r"X(-?[\d.]+)", lambda m: "X%.2f" % (float(m.group(1)) + dx), line)
            line = re.sub(r"Y(-?[\d.]+)", lambda m: "Y%.2f" % (float(m.group(1)) + dy), line)
        out.append(line)
    return "\n".join(out).encode("utf8")

def queue_step():
    now = int(time.time() * 1000)
    printers = load_printers()
    by_id = {p["id"]: p for p in printers}
    c = db()
    try:
        active = c.execute("SELECT id,printer,started,name FROM queue WHERE status='printing'").fetchall()
        waiting = c.execute("SELECT id,name,target FROM queue WHERE status='queued' ORDER BY id").fetchall()
        done_count = {r[0]: r[1] for r in c.execute("SELECT printer,COUNT(*) FROM queue WHERE status='done' GROUP BY printer").fetchall()}
    finally:
        c.close()
    busy = set()
    for jid, pid, started, jname in active:
        p = by_id.get(pid)
        if not p:
            queue_set(jid, status="failed", finished=now, data=b"", note="the printer was removed")
            continue
        ps_ = printer_status(p)
        st = ps_.get("state")
        if ps_.get("virtual") and st not in ("printing", "paused") and (ps_.get("fault") == "power" or ps_.get("recovery")):
            busy.add(pid)                           # power was lost: keep the job and wait for the person to recover it
            queue_set(jid, note="power lost: recover the print on the Dashboard or stop the job")
            QUEUE_NOTED.add(jid)
            continue
        if st in ("printing", "paused"):
            if jid in QUEUE_NOTED:
                QUEUE_NOTED.discard(jid)
                queue_set(jid, note="")
            QUEUE_SEEN[jid] = True
            busy.add(pid)
        elif st == "done" or (st == "idle" and (QUEUE_SEEN.get(jid) or now - (started or now) > 30000)):
            queue_set(jid, status="done", finished=now, data=b"", note="finished")
            QUEUE_SEEN.pop(jid, None)
            notify_event("done", "%s finished printing on %s." % (jname, p["name"]))
        elif st == "error":
            queue_set(jid, status="failed", finished=now, data=b"", note="the printer reported an error")
            QUEUE_SEEN.pop(jid, None)
        else:
            busy.add(pid)          # offline or unknown: leave the job alone and wait
    for jid, name, target in waiting:
        cands = [p for p in printers if p["id"] not in busy and (target in ("", "any", None) or p["id"] == target)]
        free = []
        for p in cands:
            if printer_status(p).get("state") in ("idle", "done"):
                free.append(p)
        if not free:
            continue
        p = min(free, key=lambda x: (done_count.get(x["id"], 0), x["name"]))
        c = db()
        try:
            row = c.execute("SELECT data FROM queue WHERE id=? AND status='queued'", (jid,)).fetchone()
        finally:
            c.close()
        if not row or not row[0]:
            continue
        queue_set(jid, status="printing", printer=p["id"], started=now, note="")
        try:
            data = queue_shift(p, bytes(row[0]))
            printer_upload(p, name, data, False)
            printer_cmd(p, "start", name)
            log_event(p, "start", name, True, "from the queue")
            busy.add(p["id"])
        except Exception as e:
            queue_set(jid, status="failed", finished=now, data=b"", note="could not start: %s" % str(e)[:80])
            log_event(p, "start", name, False, "queue: %s" % str(e)[:60])

def queue_worker():
    while True:
        try:
            queue_step()
        except Exception as e:
            print("  (queue worker: %s)" % e)
        time.sleep(2)

# ---- print watchdog: watches temperatures and progress of every printer while it prints (no camera, no computer vision) ----
WD_TEMP = float(os.environ.get("PR_WD_TEMP", "25"))            # nozzle may be this many degrees off target ...
WD_TEMP_SECS = float(os.environ.get("PR_WD_TEMP_SECS", "20"))  # ... for this many seconds before we act
WD_STALL = float(os.environ.get("PR_WD_STALL", "120"))         # no progress at all for this many seconds while hot
WD_EVERY = float(os.environ.get("PR_WD_EVERY", "5"))
ALERTS, WD_MEM, WD_LAST = [], {}, {}

# ---- optional language model for the print assistant: any OpenAI-compatible chat endpoint you run or pay for ----
LLM_URL = os.environ.get("PR_LLM_URL", "").strip()          # e.g. http://localhost:11434/v1/chat/completions (Ollama) or https://api.openai.com/v1/chat/completions
LLM_MODEL = os.environ.get("PR_LLM_MODEL", "").strip() or "default"
LLM_KEY = os.environ.get("PR_LLM_KEY", "").strip()

def ask_llm(question, ctx):
    """Send the question plus a short summary of the open model and printers to the user's own LLM. Never invents an answer on failure."""
    try:
        summary = json.dumps(ctx if isinstance(ctx, dict) else {})[:6000]
        body = json.dumps({"model": LLM_MODEL, "temperature": 0.3, "max_tokens": 500, "messages": [
            {"role": "system", "content": "You are a concise 3D-printing helper inside PrintReady AI. Answer in under 120 words using the JSON context when it helps. Never claim you started or changed a print."},
            {"role": "user", "content": "Context: " + summary + "\n\nQuestion: " + question}]}).encode()
        hdr = {"Content-Type": "application/json"}
        if LLM_KEY:
            hdr["Authorization"] = "Bearer " + LLM_KEY
        with urllib.request.urlopen(urllib.request.Request(LLM_URL, body, hdr), timeout=30) as r:
            j = json.loads(r.read().decode("utf8"))
        t = (j.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()
        if not t:
            return {"mode": "rules", "error": "empty answer"}
        return {"mode": "llm", "answer": t[:1500], "model": LLM_MODEL}
    except Exception as e:
        return {"mode": "rules", "error": str(e)[:120]}
ALERT_LOCK = threading.Lock()

def watch_eval(mem, st, now):
    """Pure rule check. Returns (kind, message, pause_it) or None. 'mem' is kept per printer between calls."""
    state = st.get("state")
    if state != "printing":
        if state in ("error", "paused") and (st.get("fault") or state == "error") and "fault" not in mem.setdefault("alerted", set()):
            mem["alerted"].add("fault")
            return ("fault", st.get("message") or ("Printer reports %s" % state), False)
        if state not in ("printing", "paused", "error"):
            mem.clear()
        return None
    al = mem.setdefault("alerted", set())
    n, tg = st.get("nozzle") or 0, st.get("nozzleTarget") or 0
    if tg > 0 and abs(n - tg) <= 5:
        mem["heated"] = True
    if not mem.get("heated"):
        return None
    if tg > 0 and abs(n - tg) > WD_TEMP:
        mem.setdefault("bad_since", now)
        if now - mem["bad_since"] >= WD_TEMP_SECS and "temp" not in al:
            al.add("temp")
            return ("temp", "Nozzle is %d C but should be %d C" % (n, tg), True)
    else:
        mem.pop("bad_since", None)
    sig = (st.get("filePos"), st.get("progress"), st.get("layer"))
    bt, bd = st.get("bedTarget") or 0, st.get("bed") or 0
    if bt > 0 and abs(bd - bt) > 10:      # still waiting for the bed to heat: not a stall
        mem["sig"], mem["sig_t"] = sig, now
    elif sig != mem.get("sig"):
        mem["sig"], mem["sig_t"] = sig, now
    elif now - mem.get("sig_t", now) >= WD_STALL and "stall" not in al:
        al.add("stall")
        return ("stall", "No progress for %d seconds" % int(now - mem["sig_t"]), True)
    return None

def watch_once(p):
    st = printer_status(p)
    WD_LAST[p["id"]] = st
    msg_ = (st.get("message") or "")
    if st.get("state") == "paused" and ("M600" in msg_ or "ilament change" in msg_):
        if not FIL_SEEN.get(p["id"]):
            FIL_SEEN[p["id"]] = True
            notify_event("filament", "%s needs a filament change. Load the new filament, then resume." % p["name"])
    else:
        FIL_SEEN.pop(p["id"], None)
    hit = watch_eval(WD_MEM.setdefault(p["id"], {}), st, time.time())
    if not hit:
        return
    kind, msg, pause = hit
    paused = False
    if pause:
        try:
            printer_cmd(p, "pause")
            paused = True
        except Exception:
            pass
    note = ("%s%s" % (msg, " - print paused" if paused else ""))[:90]
    with ALERT_LOCK:
        ALERTS.append({"t": int(time.time()), "printer": p["name"], "id": p["id"], "kind": kind, "msg": note, "paused": paused})
        del ALERTS[:-30]
    log_event(p, "watchdog", st.get("file") or "", False, note)
    low = (msg or "").lower()
    notify_event("power" if kind == "fault" and "power" in low else "problem", "%s: %s" % (p["name"], note))

def watchdog_worker():
    while True:
        try:
            ps = load_printers()
            for p in ps:
                threading.Thread(target=lambda q=p: watch_once(q), daemon=True).start()
            for k in [k for k in WD_MEM if k not in {p["id"] for p in ps}]:
                WD_MEM.pop(k, None); WD_LAST.pop(k, None)
        except Exception as e:
            print("  (watchdog: %s)" % e)
        time.sleep(WD_EVERY)

MON_TOKEN = hashlib.sha256(("monitor:" + AR_TOKEN).encode()).hexdigest()[:20]

def alert_cfg():
    try:
        return notify.clean_cfg(json.loads(kv_get("alerts_cfg", b"{}").decode("utf8")))
    except Exception:
        return notify.clean_cfg({})

def notify_event(kind, text, force=False, wait=False):
    """Phone alert for a real event. Never raises: a broken gateway must not stop the watchdog or the queue."""
    try:
        link = ("%s://%s:%d/monitor/%s" % ("https" if AR_HTTPS else "http", lan_ip(), AR_PORT, MON_TOKEN)) if AR_RUNNING[0] else ""
        return notify.dispatch(kind, text, alert_cfg(), link, force, wait)
    except Exception as e:
        print("  (alerts: %s)" % e)
        return "error"

FIL_SEEN = {}

def monitor_data():
    out = []
    for p in load_printers():
        st = WD_LAST.get(p["id"]) or {}
        out.append({"name": p["name"], "state": st.get("state", "unknown"), "progress": st.get("progress") or 0, "file": st.get("file") or "",
                    "nozzle": st.get("nozzle"), "nozzleTarget": st.get("nozzleTarget"), "bed": st.get("bed"), "bedTarget": st.get("bedTarget"),
                    "layer": st.get("layer"), "totalLayer": st.get("totalLayer"), "message": st.get("message") or ""})
    q = queue_list()
    with ALERT_LOCK:
        al = list(ALERTS[-5:])
    return {"printers": out, "queue": {"waiting": sum(1 for x in q if x.get("status") == "queued"), "printing": sum(1 for x in q if x.get("status") == "printing")}, "alerts": al, "time": int(time.time())}

MON_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PrintReady monitor</title>
<style>body{margin:0;font:16px system-ui,sans-serif;background:#f5f0ff;color:#2a1659}h1{font-size:20px;margin:0;padding:16px}.c{margin:0 12px 12px;padding:14px;background:#fff;border-radius:16px;box-shadow:0 2px 10px #7c3aed22}
.b{height:10px;border-radius:9px;background:#eadcff;overflow:hidden;margin:8px 0}.b i{display:block;height:100%;background:linear-gradient(90deg,#a855f7,#ec4899)}.s{font-weight:700;text-transform:uppercase;font-size:12px}
.printing{color:#7c3aed}.error,.offline{color:#dc2626}.paused{color:#d97706}.idle,.done{color:#059669}.a{background:#fff1f2;border:1px solid #fecdd3}small{color:#6b5a8e}</style></head><body>
<h1>PrintReady monitor <small id=t></small></h1><div id=o><div class=c>Loading...</div></div>
<script>const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function go(){try{const d=await fetch('data.json',{cache:'no-store'}).then(r=>r.json());let h='';
d.alerts.slice().reverse().forEach(a=>h+='<div class="c a">&#9888; <b>'+esc(a.printer)+'</b>: '+esc(a.msg)+'<br><small>'+new Date(a.time*1000||a.t*1000).toLocaleTimeString()+'</small></div>');
if(!d.printers.length)h+='<div class=c>No printers added yet.</div>';
d.printers.forEach(p=>h+='<div class=c><div class="s '+esc(p.state)+'">'+esc(p.state)+'</div><b>'+esc(p.name)+'</b><div class=b><i style="width:'+(+p.progress||0)+'%"></i></div>'+(p.progress||0)+'%'+(p.file?' &middot; '+esc(p.file):'')+
'<br><small>Nozzle '+esc(p.nozzle)+'/'+esc(p.nozzleTarget)+' &deg;C &middot; Bed '+esc(p.bed)+'/'+esc(p.bedTarget)+' &deg;C'+(p.totalLayer?' &middot; Layer '+esc(p.layer)+'/'+esc(p.totalLayer):'')+'</small>'+(p.message?'<br><small>'+esc(p.message)+'</small>':'')+'</div>');
h+='<div class=c><small>Queue: '+d.queue.printing+' printing, '+d.queue.waiting+' waiting. Read-only view, you cannot control the printers from here.</small></div>';
o.innerHTML=h;t.textContent=new Date().toLocaleTimeString()}catch(e){t.textContent='offline'}}go();setInterval(go,3000)</script></body></html>"""

def firmware_info(p):
    """Read-only: what version is the printer running, and is it healthy? Nothing is changed on the printer."""
    out = {"id": p["id"], "name": p["name"], "type": p["type"], "online": False, "software": "", "host": "", "state": "", "message": "", "updates": None}
    try:
        if p["type"] == "moonraker":
            d = fetch_json(p["url"] + "/printer/info", p.get("key"))["result"]
            out.update(online=True, software=d.get("software_version", ""), host=d.get("hostname", ""), state=d.get("state", ""), message=d.get("state_message", ""))
            try:
                u = fetch_json(p["url"] + "/machine/update/status", p.get("key"))["result"]
                vi = u.get("version_info", {})
                out["updates"] = sorted(k for k, v in vi.items() if isinstance(v, dict) and v.get("version") and v.get("remote_version") and v["version"] != v["remote_version"])
            except Exception:
                out["updates"] = None
        elif p["type"] == "bambu":
            st = _printer_status_raw(p)
            out.update(online=st.get("state") != "offline", software="Bambu Lab (LAN mode, experimental)", host=bambu.parse_url(p["url"]) if bambu else "", state=st.get("state", ""), message=st.get("error", "") or st.get("message", ""))
        else:
            d = fetch_json(p["url"] + "/api/version", p.get("key"))
            out.update(online=True, software="OctoPrint " + str(d.get("server", "")), host=str(d.get("text", "")), state="ready")
    except Exception as e:
        out["message"] = str(e)[:80]
    return out

def inspect_glb(body):
    """Check that a .glb really is a complete glTF 2.0 binary and measure it from its actual vertex data.
    Returns (size_mm_xyz, None) or (None, "what is wrong")."""
    import array, struct
    if len(body) < 28 or body[:4] != b"glTF":
        return None, "expected a .glb file"
    version, total = struct.unpack_from("<II", body, 4)
    if version != 2:
        return None, "unsupported glTF version"
    if total != len(body):
        return None, "the .glb file is incomplete (length does not match)"
    pos, js, bin_off, bin_len = 12, None, 0, 0
    while pos + 8 <= len(body):
        clen, ctype = struct.unpack_from("<II", body, pos)
        start = pos + 8
        if start + clen > len(body):
            return None, "corrupt .glb data"
        if ctype == 0x4E4F534A and js is None:
            try:
                js = json.loads(body[start:start + clen].decode("utf-8"))
            except Exception:
                return None, "the .glb has invalid glTF JSON"
        elif ctype == 0x004E4942 and not bin_len:
            bin_off, bin_len = start, clen
        pos = start + clen + (-clen % 4)
    try:
        if not js or not bin_len:
            raise ValueError
        views, accs = js["bufferViews"], js["accessors"]
        sizes = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
        for a in accs:
            v = views[a["bufferView"]]
            if a.get("componentType") != 5126 or v.get("byteOffset", 0) + v["byteLength"] > bin_len or a["count"] * sizes[a["type"]] * 4 > v["byteLength"]:
                raise ValueError
        pa = accs[js["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
        if pa["type"] != "VEC3" or pa["count"] < 3:
            raise ValueError
        v = views[pa["bufferView"]]
        data = array.array("f")
        data.frombytes(body[bin_off + v.get("byteOffset", 0) + pa.get("byteOffset", 0): bin_off + v.get("byteOffset", 0) + pa.get("byteOffset", 0) + pa["count"] * 12])
        if sys.byteorder == "big":
            data.byteswap()
        dims = []
        for axis in range(3):
            col = data[axis::3]
            lo, hi = min(col), max(col)
            if lo != lo or hi != hi or abs(lo) > 1e6 or abs(hi) > 1e6:
                raise ValueError
            dims.append((hi - lo) * 1000.0)
            claimed = pa.get("min"), pa.get("max")
            if claimed[0] and claimed[1] and (abs(claimed[0][axis] - lo) > 1e-5 or abs(claimed[1][axis] - hi) > 1e-5):
                return None, "the .glb bounding box does not match its vertices"
    except Exception:
        return None, "the .glb has no valid position data"
    return dims, None

def write_atomic(path, data):
    """Write to a temporary file first, so a phone can never download a half-written file."""
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)

AR_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__NAME__ in AR</title><script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/3.5.0/model-viewer.min.js"></script>
<style>body{margin:0;font-family:system-ui,sans-serif;background:linear-gradient(160deg,#fff4fb,#f3eaff 55%,#e7f4ff);color:#4a2a8a;min-height:100vh;display:flex;flex-direction:column}
header{padding:14px 18px 6px}h1{margin:0 0 6px;font-size:20px;background:linear-gradient(90deg,#7c3aed,#ff5fa8);-webkit-background-clip:text;background-clip:text;color:transparent}
.chip{display:inline-block;background:#fff;border-radius:999px;padding:3px 10px;margin:0 6px 6px 0;font-size:12px;color:#7a6a99;box-shadow:0 3px 8px rgba(124,58,237,.15)}.chip.ok{color:#12805c;font-weight:700}.chip.bad{color:#c0334d;font-weight:700}
model-viewer{position:relative;flex:1;min-height:56vh;width:100%;--poster-color:transparent}
.ar{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);border:0;border-radius:999px;padding:14px 26px;font:700 16px system-ui;color:#fff;background:linear-gradient(90deg,#7c3aed,#ff5fa8);box-shadow:0 10px 24px rgba(124,58,237,.4)}
.dim{display:none;background:rgba(255,255,255,.95);color:#4a2a8a;border-radius:8px;padding:3px 8px;font:700 12px system-ui;box-shadow:0 3px 10px rgba(74,42,138,.25);white-space:nowrap;pointer-events:none}
.tools{display:flex;flex-wrap:wrap;gap:8px;padding:10px 18px 0;align-items:center}.tools button,.tools select{border:1px solid #e0d3fa;border-radius:999px;background:#fff;color:#5a00c6;padding:8px 14px;font:600 13px system-ui}.tools button.on{background:#7c3aed;color:#fff;border-color:#7c3aed}
#st{padding:8px 18px 0;font-size:13px;color:#c0334d;min-height:18px}
.note{padding:6px 18px 20px;font-size:13px;color:#7a6a99;line-height:1.5}.note b{color:#5a3aa0}
.how{margin:8px 18px 0;background:#fff;border-radius:16px;padding:10px 14px;box-shadow:0 4px 14px rgba(124,58,237,.12);font-size:14px;line-height:1.5}.how b{color:#5a00c6}.how ol{margin:6px 0 0;padding-left:20px}
details.more{margin:10px 18px 0}details.more summary{cursor:pointer;font-weight:700;font-size:13px;color:#7c3aed;padding:6px 0}details.more .tools{padding:6px 0 0}</style></head>
<body><header><h1>__NAME__</h1><span class="chip">__SIZE__</span><span class="chip">__COLOR__</span><span class="chip" id="chk">Checking size...</span></header>
<div class="how"><b>How to place it</b><ol><li>Tap <b>View in your room</b> below the model.</li><li>Move your phone slowly over the floor or a table until it finds the surface.</li><li>Tap once to place it. It appears at its real size.</li></ol></div>
<model-viewer id="mv" src="/ar/__TOKEN__/model.glb" ar ar-modes="webxr scene-viewer quick-look" ar-scale="fixed" ar-placement="floor" xr-environment camera-controls touch-action="pan-y" shadow-intensity="1" shadow-softness="1" environment-image="neutral" exposure="1.1" auto-rotate alt="__NAME__">
<button slot="ar-button" class="ar">View in your room (AR)</button>
<div slot="hotspot-w" class="dim" data-position="0 0 0" data-normal="0 0 1"></div><div slot="hotspot-d" class="dim" data-position="0 0 0" data-normal="1 0 0"></div><div slot="hotspot-h" class="dim" data-position="0 0 0" data-normal="-1 0 0"></div></model-viewer>
<details class="more"><summary>More options</summary><div class="tools"><button id="bd" type="button">Show dimensions</button><button id="bu" type="button">mm</button>
<select id="pl" aria-label="Where to place it"><option value="floor">Place on floor or table</option><option value="wall">Place on a wall</option></select></div></details>
<div id="st" role="status"></div>
<div class="note"><b>Tips:</b> use good light and a table with some texture (not a plain white sheet). The model is shown at 100% real size, so hold a ruler next to it to double-check. Colours on screens never match filament exactly.</div>
<script>
var mv=document.getElementById("mv"),chk=document.getElementById("chk"),st=document.getElementById("st"),EXP=__DIM__,inch=false,show=false,M3=null;
function fmt(v){return inch?(v/25.4).toFixed(2)+" in":v.toFixed(1)+" mm"}
function labels(){if(!M3)return;var c=mv.getBoundingBoxCenter(),d=mv.getDimensions(),W=d.x,H=d.y,D=d.z,names=["w","d","h"];
 var pos={w:[c.x,c.y-H/2,c.z+D/2],d:[c.x+W/2,c.y-H/2,c.z],h:[c.x-W/2,c.y,c.z+D/2]},txt={w:"W "+fmt(W*1000),d:"D "+fmt(D*1000),h:"H "+fmt(H*1000)};
 names.forEach(function(n){var el=mv.querySelector("[slot=hotspot-"+n+"]");if(!el)return;el.textContent=txt[n];el.style.display=show?"block":"none";
  try{mv.updateHotspot({name:"hotspot-"+n,position:pos[n][0]+" "+pos[n][1]+" "+pos[n][2],normal:n==="w"?"0 0 1":n==="d"?"1 0 0":"-1 0 0"})}catch(e){}})}
mv.addEventListener("load",function(){var d=mv.getDimensions();M3=[d.x*1000,d.y*1000,d.z*1000];
 var ok=true;if(EXP){for(var i=0;i<3;i++){if(Math.abs(M3[i]-EXP[i])>Math.max(0.05,0.005*Math.max(M3[i],EXP[i])))ok=false}}
 chk.textContent=(ok?"Size verified: ":"Size differs from the Studio: ")+M3[0].toFixed(1)+" x "+M3[2].toFixed(1)+" x "+M3[1].toFixed(1)+" mm (W x D x H)";chk.className="chip "+(ok?"ok":"bad");labels();
 if(!mv.canActivateAR){var secure=location.protocol==="https:"||location.hostname==="localhost";
  st.textContent=secure?"AR is not available on this browser or device. Use Chrome on an Android phone that supports ARCore, or Safari on an iPhone or iPad.":"AR needs a secure link. On the computer, open View in AR in the Studio, tap Make secure link, then scan the new code with this phone."}});
mv.addEventListener("error",function(){chk.textContent="The model could not be loaded";chk.className="chip bad"});
mv.addEventListener("ar-status",function(e){var s=e.detail&&e.detail.status;
 if(s==="session-started")st.textContent="Move your phone slowly over the table, then tap to place the model.";
 else if(s==="object-placed")st.textContent="";
 else if(s==="failed")st.textContent="AR could not start. Allow camera access when your phone asks, and make sure the link starts with https."});
mv.addEventListener("ar-tracking",function(e){if(e.detail&&e.detail.status==="not-tracking")st.textContent="Tracking lost. Point the camera at a textured surface in good light and move slowly."});
document.getElementById("bd").onclick=function(){show=!show;this.classList.toggle("on",show);this.textContent=show?"Hide dimensions":"Show dimensions";labels()};
document.getElementById("bu").onclick=function(){inch=!inch;this.textContent=inch?"inches":"mm";labels()};
document.getElementById("pl").onchange=function(){mv.setAttribute("ar-placement",this.value)};
</script></body></html>"""

class ARHandler(http.server.BaseHTTPRequestHandler):
    def _out(self, code, body, ctype="text/plain"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        base = "/ar/" + AR_TOKEN
        model = os.path.join(AR_DIR, "model.glb")
        if path in (base, base + "/"):
            if not os.path.exists(model):
                return self._out(404, b"No model shared yet - click View in AR in the Studio first.")
            try:
                meta = json.load(open(os.path.join(AR_DIR, "meta.json"), encoding="utf8"))
            except Exception:
                meta = {}
            esc = lambda x: str(x).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
            html = AR_PAGE.replace("__TOKEN__", AR_TOKEN).replace("__NAME__", esc(meta.get("name", "3D model"))).replace("__SIZE__", esc(meta.get("size", ""))).replace("__COLOR__", esc(meta.get("color", ""))).replace("__DIM__", json.dumps([float(x) for x in meta["dim"]]) if isinstance(meta.get("dim"), list) and len(meta["dim"]) == 3 and all(isinstance(x, (int, float)) for x in meta["dim"]) else "null")
            return self._out(200, html.encode("utf8"), "text/html; charset=utf-8")
        mon = "/monitor/" + MON_TOKEN
        if path in (mon, mon + "/"):
            return self._out(200, MON_PAGE.encode("utf8"), "text/html; charset=utf-8")
        if path == mon + "/data.json":
            return self._out(200, json.dumps(monitor_data()).encode(), "application/json")
        if path == base + "/model.glb" and os.path.exists(model):
            return self._out(200, open(model, "rb").read(), "model/gltf-binary")
        self._out(404, b"Not found")

    def log_message(self, *a):
        pass

def start_ar_server():
    try:
        socketserver.ThreadingTCPServer.allow_reuse_address = os.name != "nt"
        srv = socketserver.ThreadingTCPServer(("0.0.0.0", AR_PORT), ARHandler)
        if AR_HTTPS:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(AR_HTTPS[0], AR_HTTPS[1])
            srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return True
    except Exception as e:
        print("  (AR share server not started: %s)" % e)
        return False

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=FRONT, **k)

    def _send(self, code=200, body=b"", ctype="application/json", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _file_id(self, path):
        m = re.fullmatch(r"/api/files/(\d{1,20})", path)
        return m.group(1) if m else None

    def list_directory(self, path):
        self.send_error(404, "File not found")
        return None

    def translate_path(self, path):
        if "\x00" in urllib.parse.unquote(path):   # a null byte in a URL can never be a real file
            return os.path.join(FRONT, "no-such-file")
        return super().translate_path(path)

    def _body(self, limit):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = -1
        if n < 0 or n > limit:
            self.close_connection = True   # the unread body must not be mistaken for the next request
            return None
        return self.rfile.read(n)

    # Files and folders that must never be served as static files (database, source, hidden folders such as .venv).
    BLOCKED_TOP = {"data", "server.py", "build.py", "virtual_printer.py", "bambu.py", "notify.py", "notify.json", "src", "backend", "build.bat", "start.bat", "start.sh"}

    def _blocked(self, path):
        """True if this URL path points at something private. Checked on the cleaned-up path (so /./data/x,
        /%2e/data/x, /DATA/x, /server.py. and friends are caught) and again on the real file location."""
        segs = []
        for s in urllib.parse.unquote(path).replace("\\", "/").split("/"):
            s = s.split(":")[0].rstrip(". ").lower()
            if s in ("", "."):
                continue
            if s == "..":
                if segs:
                    segs.pop()
                continue
            segs.append(s)
        if segs and (segs[0] in self.BLOCKED_TOP or segs[0].startswith(".") or segs[-1].endswith((".db", ".db-wal", ".db-shm"))):
            return True
        try:
            rel = os.path.relpath(os.path.realpath(self.translate_path(path)), os.path.realpath(FRONT))
            first = os.path.normcase(rel).replace("\\", "/").split("/")[0].lower()
            if first in self.BLOCKED_TOP or (first.startswith(".") and first != "."):
                return True
        except Exception:
            pass
        return False

    def _printer_route(self, path):
        m = re.fullmatch(r"/api/printers/(\d{1,20})(/status|/print|/start|/cancel|/pause|/resume|/webcam|/snapshot|/file|/speed|/restart|/fault|/chaos|/recover|/firmware)?", path)
        return (m.group(1), m.group(2)) if m else (None, None)

    def _session_user(self):
        try:
            jar = http.cookies.SimpleCookie(self.headers.get("Cookie", ""))
            token = jar.get("pr_session").value if jar.get("pr_session") else ""
        except Exception:
            token = ""
        if not token:
            return None
        digest = hashlib.sha256(token.encode("ascii", "ignore")).hexdigest()
        now = int(time.time())
        with DB_LOCK:
            c = db()
            try:
                row = c.execute("SELECT users.id, users.username FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires>?", (digest, now)).fetchone()
                c.execute("DELETE FROM sessions WHERE expires<=?", (now,))
                c.commit()
            finally:
                c.close()
        return {"id": row[0], "username": row[1]} if row else None

    def _set_session(self, user_id):
        token = secrets.token_urlsafe(32)
        digest = hashlib.sha256(token.encode("ascii")).hexdigest()
        expires = int(time.time()) + 30 * 24 * 60 * 60
        with DB_LOCK:
            c = db()
            try:
                c.execute("INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)", (digest, user_id, expires))
                c.commit()
            finally:
                c.close()
        self._send(200, json.dumps({"ok": True}).encode(), extra={"Set-Cookie": "pr_session=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d" % (token, 30 * 24 * 60 * 60)})

    def _auth_json(self, body_limit=8192):
        try:
            raw = self._body(body_limit)
            data = json.loads(raw or b"{}")
            if not isinstance(data, dict):
                raise ValueError
            return data
        except Exception:
            return None

    def _login(self, data):
        if not data:
            return self._send(400, b'{"error":"Enter a username and password."}')
        username = str(data.get("username", "")).strip().lower()
        password = data.get("password", "")
        if not re.fullmatch(r"[a-z0-9_.-]{3,32}", username) or not isinstance(password, str) or len(password) > 1024:
            return self._send(400, b'{"error":"Enter a valid username and password."}')
        c = db()
        try:
            row = c.execute("SELECT id,salt,password_hash FROM users WHERE username=?", (username,)).fetchone()
        finally:
            c.close()
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes(row[1]) if row else b"printready-invalid-user", 310000)
        if not row or not hmac.compare_digest(candidate, bytes(row[2])):
            return self._send(401, b'{"error":"Username or password is incorrect."}')
        return self._set_session(row[0])

    def _register(self, data):
        if not data:
            return self._send(400, b'{"error":"Enter a username and password."}')
        username = str(data.get("username", "")).strip().lower()
        password = data.get("password", "")
        if not re.fullmatch(r"[a-z0-9_.-]{3,32}", username):
            return self._send(400, b'{"error":"Use 3-32 letters, numbers, dots, dashes, or underscores for the username."}')
        if not isinstance(password, str) or len(password) < 10 or len(password) > 1024:
            return self._send(400, b'{"error":"Password must be at least 10 characters."}')
        c = db()
        try:
            has_users = c.execute("SELECT COUNT(*) FROM users").fetchone()[0] > 0
        finally:
            c.close()
        if has_users and not self._session_user():
            return self._send(403, b'{"error":"An account already exists on this computer. Please sign in."}')
        salt = secrets.token_bytes(16)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310000)
        try:
            with DB_LOCK:
                c = db()
                try:
                    cur = c.execute("INSERT INTO users(username,salt,password_hash,created) VALUES(?,?,?,?)", (username, salt, digest, int(time.time())))
                    user_id = cur.lastrowid
                    c.commit()
                finally:
                    c.close()
        except sqlite3.IntegrityError:
            return self._send(409, b'{"error":"That username is already registered."}')
        return self._set_session(user_id)

    def _auth_page(self, path):
        user = self._session_user()
        if path == "/login.html":
            if user:
                self.send_response(302); self.send_header("Location", "/index.html"); self.end_headers(); return True
            return False
        if not user:
            self.send_response(302); self.send_header("Location", "/login.html"); self.end_headers(); return True
        return False

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/api/auth/login":
            return self._login(self._auth_json())
        if u.path == "/api/auth/register":
            return self._register(self._auth_json())
        if u.path == "/api/auth/logout":
            user = self._session_user()
            if user:
                try:
                    jar = http.cookies.SimpleCookie(self.headers.get("Cookie", "")); token = jar.get("pr_session").value
                    digest = hashlib.sha256(token.encode("ascii", "ignore")).hexdigest()
                    with DB_LOCK:
                        c = db()
                        try:
                            c.execute("DELETE FROM sessions WHERE token_hash=?", (digest,))
                            c.commit()
                        finally:
                            c.close()
                except Exception:
                    pass
            return self._send(200, b'{"ok":true}', extra={"Set-Cookie": "pr_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"})
        if not self._session_user():
            self.close_connection = True
            return self._send(401, b'{"error":"Sign in to continue."}')
        if u.path == "/api/assistant":
            raw = self._body(30000)
            try:
                data = json.loads((raw or b"{}").decode("utf8"))
                q = str(data.get("question", ""))[:400].strip()
                if not q or not isinstance(data, dict):
                    raise ValueError
            except Exception:
                return self._send(400, b'{"error":"Send a question."}')
            if not LLM_URL:
                return self._send(200, json.dumps({"mode": "rules"}).encode())
            return self._send(200, json.dumps(ask_llm(q, data.get("context"))).encode())
        if u.path in ("/api/alerts", "/api/alerts/test"):
            raw = self._body(4096)
            try:
                data = json.loads((raw or b"{}").decode("utf8"))
                if not isinstance(data, dict):
                    raise ValueError
            except Exception:
                return self._send(400, b'{"error":"Send JSON."}')
            if u.path == "/api/alerts":
                if "phone" in data and notify.clean_phone(data.get("phone")) is None:
                    return self._send(400, json.dumps({"error": "Enter the number with its country code, like +91 98765 43210."}).encode())
                cfg = notify.clean_cfg({"phone": data.get("phone", alert_cfg()["phone"]), "events": {**alert_cfg()["events"], **(data.get("events") if isinstance(data.get("events"), dict) else {})}})
                with DB_LOCK, db() as c:
                    kv_put("alerts_cfg", json.dumps(cfg), c)
                return self._send(200, json.dumps({"ok": True, "phone": cfg["phone"], "masked": notify.mask(cfg["phone"]), "events": cfg["events"]}).encode())
            cfg = alert_cfg()
            if not cfg["phone"]:
                return self._send(400, json.dumps({"error": "Save a phone number first."}).encode())
            res = notify_event("problem", "Test alert. If you can read this, phone alerts work.", force=True, wait=True)
            return self._send(200, json.dumps({"result": res, "provider": notify.provider_public(), "log": list(reversed(notify.LOG[-3:]))}).encode())
        if u.path == "/api/queue":
            q = urllib.parse.parse_qs(u.query)
            name = re.sub(r"[^\w.\- ]", "_", q.get("name", ["model.gcode"])[0])[:80] or "model.gcode"
            if not name.lower().endswith((".gcode", ".gco", ".g")):
                name += ".gcode"
            target = q.get("printer", ["any"])[0]
            if target != "any" and not any(p["id"] == target for p in load_printers()):
                return self._send(400, b'{"error":"unknown printer"}')
            body = self._body(MAX_FILE)
            if body is None:
                return self._send(413, b'{"error":"file too large"}')
            if len(body) < 20 or not re.search(rb"^G[01] ", body, re.M):
                return self._send(400, b'{"error":"that does not look like G-code"}')
            jid = queue_add(name, body, target)
            if jid is None:
                return self._send(429, b'{"error":"The queue is full (50 waiting jobs). Cancel some first."}')
            return self._send(200, json.dumps({"ok": True, "id": jid}).encode())
        m = re.fullmatch(r"/api/queue/(\d{1,12})/cancel", u.path)
        if m:
            ok_, msg = queue_cancel(int(m.group(1)))
            return self._send(200 if ok_ else 409, json.dumps({"ok": ok_, "message": msg, "error": "" if ok_ else msg}).encode())
        if u.path == "/api/queue/clear":
            with DB_LOCK:
                c = db()
                try:
                    c.execute("DELETE FROM queue WHERE status IN ('done','failed','cancelled')")
                    c.commit()
                finally:
                    c.close()
            return self._send(200, b'{"ok":true}')
        if u.path == "/api/profile":
            user = self._session_user()
            data = self._auth_json(300000)
            if not data:
                return self._send(400, b'{"error":"Nothing to save."}')
            changes, err = profile_check(data)
            if err:
                return self._send(400, json.dumps({"error": err}).encode())
            cur = profile_load(user["id"]); cur.update(changes)
            kv_put("profile:%d" % user["id"], json.dumps(cur))
            cur["username"] = user["username"]
            return self._send(200, json.dumps(cur).encode())
        if u.path == "/api/auth/password":
            user = self._session_user()
            data = self._auth_json()
            cur_pw, new_pw = (data or {}).get("current"), (data or {}).get("new")
            if not isinstance(cur_pw, str) or not isinstance(new_pw, str) or len(cur_pw) > 1024:
                return self._send(400, b'{"error":"Enter your current password and a new one."}')
            if len(new_pw) < 10 or len(new_pw) > 1024:
                return self._send(400, b'{"error":"The new password must be at least 10 characters."}')
            if password_throttled(user["id"]):
                return self._send(429, b'{"error":"Too many wrong tries. Please wait 10 minutes and try again."}')
            c = db()
            try:
                row = c.execute("SELECT salt,password_hash FROM users WHERE id=?", (user["id"],)).fetchone()
            finally:
                c.close()
            cand = hashlib.pbkdf2_hmac("sha256", cur_pw.encode("utf-8"), bytes(row[0]), 310000)
            if not hmac.compare_digest(cand, bytes(row[1])):
                password_failed(user["id"])
                return self._send(403, b'{"error":"Your current password is not right."}')
            if new_pw == cur_pw:
                return self._send(400, b'{"error":"The new password is the same as the old one."}')
            salt = secrets.token_bytes(16)
            digest = hashlib.pbkdf2_hmac("sha256", new_pw.encode("utf-8"), salt, 310000)
            try:
                jar = http.cookies.SimpleCookie(self.headers.get("Cookie", "")); keep = hashlib.sha256(jar.get("pr_session").value.encode("ascii", "ignore")).hexdigest()
            except Exception:
                keep = ""
            with DB_LOCK:
                c = db()
                try:
                    c.execute("UPDATE users SET salt=?, password_hash=? WHERE id=?", (salt, digest, user["id"]))
                    c.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", (user["id"], keep))     # every other device is signed out
                    c.commit()
                finally:
                    c.close()
            return self._send(200, b'{"ok":true}')
        if u.path == "/api/auth/signout-all":
            user = self._session_user()
            with DB_LOCK:
                c = db()
                try:
                    c.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
                    c.commit()
                finally:
                    c.close()
            return self._send(200, b'{"ok":true}', extra={"Set-Cookie": "pr_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"})
        if u.path == "/api/ar/tunnel":
            try:
                d = json.loads(self._body(4096) or b"{}")
                act = d.get("action")
                if act not in ("start", "stop"):
                    raise ValueError
            except Exception:
                return self._send(400, b'{"error":"action must be start or stop"}')
            if act == "stop":
                tunnel_stop()
            elif not AR_RUNNING[0]:
                return self._send(409, b'{"error":"Phone sharing is switched off (the app was started with --no-ar)."}')
            else:
                tunnel_start()
            return self._send(200, json.dumps(tunnel_status()).encode())
        if u.path == "/api/printers":
            try:
                d = json.loads(self._body(65536) or b"{}")
                url = str(d.get("url", "")).strip().rstrip("/")
                if d.get("type") == "bambu":
                    if bambu is None:
                        return self._send(400, b'{"error":"bambu.py is missing from the PrintReady folder"}')
                    host = bambu.parse_url(url); serial = str(d.get("serial", "")).strip(); code = str(d.get("code", "")).strip()
                    if not bambu.valid(host, serial, code) or not str(d.get("name", "")).strip():
                        return self._send(400, b'{"error":"Bambu Lab needs a name, the printer IP address, its serial number and the 8-character access code (all shown on the printer screen)."}')
                    d["key"], url = serial + ":" + code, "bambu://" + host
                elif d.get("type") not in ("moonraker", "octoprint") or not re.match(r"https?://", url) or not str(d.get("name", "")).strip():
                    raise ValueError
            except Exception:
                return self._send(400, b'{"error":"need name, type (moonraker|octoprint|bambu) and an http(s) url"}')
            p = {"id": str(time.time_ns() // 1000), "name": str(d["name"]).strip()[:60], "type": d["type"], "url": url, "key": str(d.get("key", "")).strip()}
            add_printer(p)
            return self._send(200, json.dumps(public(p)).encode())
        if u.path == "/api/virtual-printers":
            try:
                d = json.loads(self._body(4096) or b"{}")
                prof = str(d.get("profile", "ender220"))
                if virtual_printer is None or prof not in virtual_printer.PROFILES:
                    raise ValueError("Unknown printer profile")
                speed = float(d.get("speed", 10))
                if not 1 <= speed <= 1000:
                    raise ValueError("Speed must be between 1 and 1000")
                name = str(d.get("name") or "").strip()[:60] or "Virtual %s #%d" % (virtual_printer.PROFILES[prof]["name"], len(VP) + 1)
                return self._send(200, json.dumps(public(vp_create(name, prof, speed))).encode())
            except (ValueError, TypeError) as e:
                return self._send(400, json.dumps({"error": str(e)}).encode())
            except Exception as e:
                return self._send(500, json.dumps({"error": "could not start the virtual printer: %s" % e}).encode())
        pid, sub = self._printer_route(u.path)
        if pid and sub == "/chaos":
            v = VP.get(pid)
            if not v:
                return self._send(400, b'{"error":"Random faults exist only on virtual printers."}')
            try:
                rate = max(0.0, min(60.0, float(json.loads(self._body(1024) or b"{}").get("rate", 0))))
            except (ValueError, TypeError):
                return self._send(400, b'{"error":"rate must be a number"}')
            v.chaos = rate
            return self._send(200, json.dumps({"ok": True, "chaos": v.chaos}).encode())
        if pid and sub in ("/speed", "/restart", "/fault", "/recover"):
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            try:
                if sub == "/fault":
                    v = VP.get(pid)
                    if not v:
                        return self._send(400, b'{"error":"faults can only be injected into virtual printers"}')
                    kind = str(json.loads(self._body(1024) or b"{}").get("type", ""))
                    try:
                        v.inject_fault(kind)
                    except virtual_printer.PrinterError as e:
                        return self._send(400, json.dumps({"error": str(e)}).encode())
                    log_event(p, "fault", kind, True, "fault fixed" if kind == "clear" else "fault injected")
                    return self._send(200, json.dumps({"ok": True, "fault": v.fault, "state": v.state}).encode())
                if sub == "/recover":
                    v = VP.get(pid)
                    if not v:
                        return self._send(400, b'{"error":"Recovery is built into the virtual printer only. On a real printer use its own power-loss recovery (Klipper or Marlin settings)."}')
                    try:
                        v.recover()
                    except virtual_printer.PrinterError as e:
                        return self._send(400, json.dumps({"error": str(e)}).encode())
                    log_event(p, "recover", v.filename, True, "power-loss recovery")
                    return self._send(200, json.dumps({"ok": True, "state": v.state}).encode())
                if sub == "/speed":
                    v = VP.get(pid)
                    if not v:
                        return self._send(400, b'{"error":"only virtual printers have a speed setting"}')
                    sp = float(json.loads(self._body(1024) or b"{}").get("speed"))
                    if not 1 <= sp <= 1000:
                        raise ValueError("Speed must be between 1 and 1000")
                    v.set_speed(sp)
                    vp_save()
                    return self._send(200, json.dumps({"ok": True, "speed": v.speed}).encode())
                if p["type"] != "moonraker":
                    return self._send(400, b'{"error":"restart is only available for Klipper printers"}')
                printer_cmd(p, "restart")
                log_event(p, "restart", "", True, "firmware restart")
                return self._send(200, b'{"ok":true}')
            except (ValueError, TypeError) as e:
                return self._send(400, json.dumps({"error": str(e)}).encode())
            except urllib.error.HTTPError as e:
                return self._send(502, json.dumps({"error": "printer refused: HTTP %d" % e.code}).encode())
            except Exception as e:
                return self._send(502, json.dumps({"error": "could not reach printer: " + str(e)[:80]}).encode())
        if pid and sub in ("/start", "/cancel", "/pause", "/resume"):
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            state = printer_status(p).get("state")
            if sub == "/start":
                if state not in ("idle", "done") and not (state == "error" and p["id"] in VP):
                    log_event(p, "start", q0 if (q0 := urllib.parse.parse_qs(u.query).get("name", [""])[0]) else "", False, "refused: printer is " + str(state))
                    return self._send(409, json.dumps({"error": "printer is '%s' - it must be idle to start a print" % state}).encode())
                q = urllib.parse.parse_qs(u.query)
                name = re.sub(r"[^\w.\- ]", "_", q.get("name", [""])[0])[:80]
                if not name.lower().endswith((".gcode", ".gco", ".g")):
                    return self._send(400, b'{"error":"need a .gcode file name"}')
            else:
                need = {"/cancel": ("printing", "paused"), "/pause": ("printing",), "/resume": ("paused",)}[sub]
                if state not in need:
                    return self._send(409, json.dumps({"error": "cannot %s - printer is '%s'" % (sub[1:], state)}).encode())
                name = None
            try:
                printer_cmd(p, sub[1:], name)
                log_event(p, sub[1:], name or "")
                return self._send(200, b'{"ok":true}')
            except urllib.error.HTTPError as e:
                log_event(p, sub[1:], name or "", False, "HTTP %d" % e.code)
                return self._send(502, json.dumps({"error": "printer answered HTTP %d" % e.code}).encode())
            except Exception as e:
                log_event(p, sub[1:], name or "", False, "unreachable")
                return self._send(502, json.dumps({"error": "could not reach printer: " + str(e)[:80]}).encode())
        if pid and sub == "/print":
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            q = urllib.parse.parse_qs(u.query)
            name = re.sub(r"[^\w.\- ]", "_", q.get("name", ["model.gcode"])[0])[:80] or "model.gcode"
            body = self._body(MAX_FILE)
            if body is None:
                return self._send(413, b'{"error":"file too large"}')
            if not body:
                return self._send(400, b'{"error":"empty file"}')
            try:
                code = printer_upload(p, name, body, q.get("start", ["0"])[0] == "1")
                log_event(p, "uploaded", name, True, "%d KB" % (len(body) // 1024))
                return self._send(200, json.dumps({"ok": True, "status": code}).encode())
            except urllib.error.HTTPError as e:
                log_event(p, "uploaded", name, False, "HTTP %d" % e.code)
                return self._send(502, json.dumps({"error": "printer answered HTTP %d" % e.code}).encode())
            except Exception as e:
                log_event(p, "uploaded", name, False, "unreachable")
                return self._send(502, json.dumps({"error": "could not reach printer: " + str(e)[:80]}).encode())
        self._send(404, b'{"error":"not found"}')

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/favicon.ico":
            return self._send(204, b"", "image/x-icon")
        if path == "/api/auth/status":
            user = self._session_user()
            c = db()
            try: count = c.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            finally: c.close()
            return self._send(200, json.dumps({"authenticated": bool(user), "username": user["username"] if user else "", "userCount": count}).encode())
        if path == "/login.html":
            if self._auth_page(path): return
        elif not self._session_user():
            if path.startswith("/api/"):
                return self._send(401, b'{"error":"Sign in to continue."}')
            self.send_response(302); self.send_header("Location", "/login.html"); self.end_headers(); return
        if self._blocked(path):
            return self._send(404, b"not found", "text/plain")
        if path == "/api/watchdog":
            with ALERT_LOCK:
                al = list(ALERTS)
            return self._send(200, json.dumps({"alerts": al, "tempLimit": WD_TEMP, "tempSecs": WD_TEMP_SECS, "stallSecs": WD_STALL}).encode())
        if path == "/api/alerts":
            cfg = alert_cfg()
            return self._send(200, json.dumps({"phone": cfg["phone"], "masked": notify.mask(cfg["phone"]), "events": cfg["events"], "eventNames": notify.EVENTS,
                                               "provider": notify.provider_public(), "log": list(reversed(notify.LOG[-10:]))}).encode())
        if path == "/api/assistant":
            return self._send(200, json.dumps({"llm": bool(LLM_URL), "model": LLM_MODEL if LLM_URL else ""}).encode())
        if path == "/api/monitor":
            return self._send(200, json.dumps({"path": "/monitor/" + MON_TOKEN, "port": AR_PORT, "lanIp": lan_ip(), "https": bool(AR_HTTPS), "running": AR_RUNNING[0]}).encode())
        if path == "/api/queue":
            return self._send(200, json.dumps(queue_list()).encode())
        if path == "/api/firmware":
            ps = load_printers()
            res = [None] * len(ps)
            def one(i, p):
                res[i] = firmware_info(p)
            ts = [threading.Thread(target=one, args=(i, p)) for i, p in enumerate(ps)]
            [t.start() for t in ts]
            [t.join(8) for t in ts]
            return self._send(200, json.dumps([r or {"online": False, "message": "no answer"} for r in res]).encode())
        if path == "/api/profile":
            user = self._session_user()
            d = profile_load(user["id"]); d["username"] = user["username"]
            return self._send(200, json.dumps(d).encode())
        if path == "/api/printers":
            return self._send(200, json.dumps([public(p) for p in load_printers()]).encode())
        pid, sub = self._printer_route(path)
        if path == "/api/virtual-printers":
            profs = [{"id": k, "name": v["name"], "W": v["W"], "D": v["D"], "H": v["H"]} for k, v in (virtual_printer.PROFILES.items() if virtual_printer else [])]
            return self._send(200, json.dumps({"available": virtual_printer is not None, "profiles": profs, "speeds": list(virtual_printer.SPEEDS) if virtual_printer else [], "running": list(VP)}).encode())
        if pid and sub == "/file":
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            if p["type"] != "moonraker":
                return self._send(400, b'{"error":"downloading the print file is only available for Klipper printers"}')
            name = printer_status(p).get("file") or ""
            if not name:
                return self._send(404, b'{"error":"the printer has no file selected"}')
            try:
                req = urllib.request.Request(p["url"] + "/server/files/gcodes/" + urllib.parse.quote(name), headers={"X-Api-Key": p["key"]} if p.get("key") else {})
                with urllib.request.urlopen(req, timeout=30) as r:
                    data = r.read(MAX_FILE + 1)
                if len(data) > MAX_FILE:
                    return self._send(413, b'{"error":"file too large"}')
                self.send_response(200)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("X-Name", urllib.parse.quote(name))
                self.end_headers()
                self.wfile.write(data)
                return
            except urllib.error.HTTPError as e:
                return self._send(502, json.dumps({"error": "printer refused: HTTP %d" % e.code}).encode())
            except Exception as e:
                return self._send(502, json.dumps({"error": "could not reach printer: " + str(e)[:80]}).encode())
        if pid and sub == "/webcam":
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            return self._send(200, json.dumps({"url": printer_webcam(p)}).encode())
        if pid and sub == "/snapshot":
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            v = VP.get(pid)
            if v:                                   # virtual printer: a picture drawn from what it has printed (not a real photo)
                return self._send(200, v.snapshot_svg().encode("utf8"), "image/svg+xml")
            got = printer_snapshot(p)
            if not got:
                return self._send(404, b'{"error":"This printer has no camera set up (add a webcam in Klipper/Moonraker or OctoPrint)."}')
            return self._send(200, got[1], got[0])
        if pid and sub == "/status":
            p = next((x for x in load_printers() if x["id"] == pid), None)
            if not p:
                return self._send(404, b'{"error":"unknown printer"}')
            return self._send(200, json.dumps(printer_status(p)).encode())
        if path == "/api/ping":
            return self._send(200, b'{"ok":true}')
        if path == "/api/records":
            return self._send(200, kv_get("records", b"[]"))
        if path == "/api/ar":
            return self._send(200, json.dumps({"token": AR_TOKEN, "port": AR_PORT, "lanIp": lan_ip(), "https": bool(AR_HTTPS), "running": AR_RUNNING[0], "hasModel": os.path.exists(os.path.join(AR_DIR, "model.glb")), "tunnel": tunnel_status()}).encode())
        if path == "/api/settings":
            return self._send(200, kv_get("settings", b"{}"))
        if path == "/api/history":
            return self._send(200, history_json())
        if path == "/api/stats":
            return self._send(200, kv_get("stats", b"{}"))
        fid = self._file_id(path)
        if fid:
            c = db()
            try:
                r = c.execute("SELECT name, data FROM files WHERE id=?", (fid,)).fetchone()
            finally:
                c.close()
            if not r:
                return self._send(404, b'{"error":"not found"}')
            return self._send(200, bytes(r[1]), "application/octet-stream", {"X-Name": urllib.parse.quote(r[0])})
        return super().do_GET()

    def do_HEAD(self):
        path = urllib.parse.urlparse(self.path).path
        if path != "/login.html" and not self._session_user():
            return self._send(401, b"", "text/plain")
        if path.startswith("/api/") or self._blocked(path):
            return self._send(404, b"", "text/plain")
        return super().do_HEAD()

    def do_PUT(self):
        path = urllib.parse.urlparse(self.path).path
        if not self._session_user():
            self.close_connection = True
            return self._send(401, b'{"error":"Sign in to continue."}')
        if path == "/api/ar":
            body = self._body(120 * 1024 * 1024)
            if body is None:
                return self._send(413, b'{"error":"model too large for AR share"}')
            dim, err = inspect_glb(body or b"")
            if err:
                return self._send(400, json.dumps({"error": err}).encode())
            try:
                meta = json.loads(urllib.parse.unquote(self.headers.get("X-Meta", "{}")))
                if not isinstance(meta, dict):
                    meta = {}
            except Exception:
                meta = {}
            expect = meta.get("dim")
            matches = None
            if isinstance(expect, list) and len(expect) == 3 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in expect):
                matches = all(abs(a - b) <= max(0.05, 0.005 * max(a, b)) for a, b in zip(expect, dim))
            info = {k: str(meta.get(k, ""))[:120] for k in ("name", "size", "color")}
            info["dim"] = [round(d, 3) for d in dim]
            write_atomic(os.path.join(AR_DIR, "model.glb"), body)
            write_atomic(os.path.join(AR_DIR, "meta.json"), json.dumps(info).encode("utf8"))
            return self._send(200, json.dumps({"ok": True, "token": AR_TOKEN, "port": AR_PORT, "lanIp": lan_ip(), "https": bool(AR_HTTPS), "running": AR_RUNNING[0], "path": "/ar/" + AR_TOKEN + "/",
                                               "verified": {"dimMm": info["dim"], "matches": matches}}).encode())
        if path == "/api/settings":
            body = self._body(64 * 1024)
            if body is None:
                return self._send(413, b'{"error":"settings too large"}')
            try:
                if not isinstance(json.loads(body or b"{}"), dict):
                    raise ValueError
            except Exception:
                return self._send(400, b'{"error":"bad json"}')
            kv_put("settings", body)
            return self._send(200, b'{"ok":true}')
        if path == "/api/stats":
            body = self._body(1024 * 1024)
            if body is None:
                return self._send(413, b'{"error":"stats too large"}')
            try:
                if not isinstance(json.loads(body or b"{}"), dict):
                    raise ValueError
            except Exception:
                return self._send(400, b'{"error":"bad json"}')
            kv_put("stats", body)
            return self._send(200, b'{"ok":true}')
        if path == "/api/records":
            body = self._body(8 * 1024 * 1024)
            if body is None:
                return self._send(413, b'{"error":"records too large"}')
            try:
                if not isinstance(json.loads(body or b"[]"), list):
                    raise ValueError("records must be a list")
            except Exception:
                return self._send(400, b'{"error":"bad json"}')
            kv_put("records", body)
            return self._send(200, b'{"ok":true}')
        fid = self._file_id(path)
        if fid:
            body = self._body(MAX_FILE)
            if body is None:
                return self._send(413, b'{"error":"file too large"}')
            name = urllib.parse.unquote(self.headers.get("X-Name", fid))[:200]
            with DB_LOCK, db() as c:
                c.execute("INSERT OR REPLACE INTO files(id,name,size,created,data) VALUES(?,?,?,?,?)", (fid, name, len(body), int(time.time() * 1000), sqlite3.Binary(body)))
            c.close()
            return self._send(200, b'{"ok":true}')
        self._send(404, b'{"error":"not found"}')

    def do_DELETE(self):
        if not self._session_user():
            self.close_connection = True
            return self._send(401, b'{"error":"Sign in to continue."}')
        if urllib.parse.urlparse(self.path).path == "/api/history":
            with DB_LOCK, db() as c:
                c.execute("DELETE FROM history")
            c.close()
            return self._send(200, b'{"ok":true}')
        pid, sub = self._printer_route(urllib.parse.urlparse(self.path).path)
        if pid and not sub:
            vp_remove(pid)
            delete_printer(pid)
            return self._send(200, b'{"ok":true}')
        fid = self._file_id(urllib.parse.urlparse(self.path).path)
        if not fid:
            return self._send(404, b'{"error":"not found"}')
        with DB_LOCK, db() as c:
            c.execute("DELETE FROM files WHERE id=?", (fid,))
        c.close()
        self._send(200, b'{"ok":true}')

    def log_message(self, fmt, *args):
        if "/api/" not in str(args[0] if args else ""):
            sys.stderr.write("  " + fmt % args + "\n")

if __name__ == "__main__":
    args = sys.argv[1:]
    port = int(os.environ.get("PORT", "8000") or 8000)      # hosting services (Render...) give the port in PORT
    host = os.environ.get("PR_HOST", "127.0.0.1")           # set PR_HOST=0.0.0.0 when hosting; default stays local-only
    no_ar = "--no-ar" in args
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--ar-port" and i + 1 < len(args):
            AR_PORT = int(args[i + 1])
            i += 2
        elif a == "--ar-cert" and i + 3 < len(args) and args[i + 2] == "--ar-key":
            AR_HTTPS = (args[i + 1], args[i + 3])
            i += 4
        elif a.isdigit():
            port = int(a)
            i += 1
        else:
            i += 1
    init_db()
    vp_start_saved()
    threading.Thread(target=queue_worker, daemon=True).start()
    threading.Thread(target=watchdog_worker, daemon=True).start()
    socketserver.ThreadingTCPServer.allow_reuse_address = os.name != "nt"   # on Windows this option would let two copies share one port
    socketserver.ThreadingTCPServer.daemon_threads = True
    try:
        srv = socketserver.ThreadingTCPServer((host, port), Handler)
    except OSError:
        print(f"\nPort {port} is already in use - PrintReady is probably already running in another window.")
        print(f"Open http://localhost:{port} there, or close that window, or start on another port:  python server.py {port + 1}")
        sys.exit(1)
    with srv:
        print(f"PrintReady AI running at http://localhost:{port}  (Ctrl+C to stop)")
        print(f"Everything is saved in the database: {DB_PATH}")
        for pid, v in VP.items():
            print(f"Virtual printer '{v.name}' ({v.profile}, {v.speed:g}x speed) running at http://127.0.0.1:{v.port}")
        if not no_ar:
            AR_RUNNING[0] = start_ar_server()
            if AR_RUNNING[0]:
                print(f"AR share page (only shows one 3D model): {'https' if AR_HTTPS else 'http'}://{lan_ip()}:{AR_PORT}/ar/{AR_TOKEN}/")
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            print("\nBye! 🐾")
