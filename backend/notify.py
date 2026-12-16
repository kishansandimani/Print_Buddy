"""Phone alerts for PrintReady AI. Plain standard library.

What it does: keeps a short log of alerts and, if you add an SMS gateway, texts the saved phone number.
It cannot send a text by itself - a phone network needs a gateway. Two are supported:
  * Twilio:  set PR_TWILIO_SID, PR_TWILIO_TOKEN, PR_TWILIO_FROM  (your Twilio number)
  * Any web hook (your own, ntfy-style, a Zapier/Make URL ...): set PR_SMS_URL (optional PR_SMS_TOKEN).
    PrintReady POSTs JSON {"to": "+91...", "message": "..."} to it.
You can also put the same settings in backend/notify.json, for example
  {"twilio": {"sid": "AC...", "token": "...", "from": "+1555..."}}   or   {"webhook": "https://...", "token": "..."}
Without a gateway, alerts still show in the Dashboard and on the phone monitor page.
"""
import base64, json, os, re, threading, time, urllib.error, urllib.parse, urllib.request

EVENTS = {"problem": "Problems (temperature or stuck print, print paused)",
          "power": "Power loss or printer error",
          "filament": "Filament change needed (M600)",
          "done": "Print finished"}
DEFAULT = {"phone": "", "events": {"problem": True, "power": True, "filament": True, "done": False}}
LOG, SENT = [], []
LOCK = threading.Lock()
HERE = os.path.dirname(os.path.abspath(__file__))
DEDUPE_SECS, MAX_PER_HOUR = 120, 12

def clean_phone(s):
    """'+91 98765-43210' -> '+919876543210'. Returns '' for empty and None if it is not a valid international number."""
    s = (s or "").strip()
    if not s:
        return ""
    d = re.sub(r"[\s().-]", "", s)
    return d if re.fullmatch(r"\+[1-9]\d{7,14}", d) else None

def mask(p):
    return (p[:3] + " " + "•" * max(0, len(p) - 7) + " " + p[-4:]) if p and len(p) > 7 else p

def clean_cfg(raw):
    out = {"phone": "", "events": dict(DEFAULT["events"])}
    if isinstance(raw, dict):
        ph = clean_phone(raw.get("phone"))
        out["phone"] = ph or ""
        ev = raw.get("events")
        if isinstance(ev, dict):
            for k in EVENTS:
                if k in ev:
                    out["events"][k] = bool(ev[k])
    return out

def _file():
    try:
        with open(os.environ.get("PR_NOTIFY_FILE") or os.path.join(HERE, "notify.json"), encoding="utf8") as f:
            return json.load(f)
    except Exception:
        return {}

def provider():
    """Which gateway is set up, without ever returning a secret."""
    f, e = _file(), os.environ.get
    tw = {"sid": e("PR_TWILIO_SID") or (f.get("twilio") or {}).get("sid"), "token": e("PR_TWILIO_TOKEN") or (f.get("twilio") or {}).get("token"),
          "from": e("PR_TWILIO_FROM") or (f.get("twilio") or {}).get("from"), "base": e("PR_TWILIO_BASE") or "https://api.twilio.com"}
    if tw["sid"] and tw["token"] and tw["from"]:
        return {"kind": "twilio", "cfg": tw}
    url = e("PR_SMS_URL") or f.get("webhook")
    if url:
        return {"kind": "webhook", "cfg": {"url": url, "token": e("PR_SMS_TOKEN") or f.get("token") or ""}}
    return {"kind": "none", "cfg": {}}

def provider_public():
    k = provider()["kind"]
    return {"kind": k, "label": {"twilio": "Twilio SMS", "webhook": "SMS web hook", "none": "not set up"}[k]}

def _send(to, text):
    """Returns (ok, note). Network errors are returned, never raised."""
    p = provider()
    try:
        if p["kind"] == "twilio":
            c = p["cfg"]
            url = "%s/2010-04-01/Accounts/%s/Messages.json" % (c["base"].rstrip("/"), urllib.parse.quote(c["sid"]))
            data = urllib.parse.urlencode({"To": to, "From": c["from"], "Body": text}).encode()
            req = urllib.request.Request(url, data=data, method="POST")
            req.add_header("Authorization", "Basic " + base64.b64encode(("%s:%s" % (c["sid"], c["token"])).encode()).decode())
        elif p["kind"] == "webhook":
            c = p["cfg"]
            req = urllib.request.Request(c["url"], data=json.dumps({"to": to, "message": text}).encode(), method="POST")
            req.add_header("Content-Type", "application/json")
            if c["token"]:
                req.add_header("Authorization", "Bearer " + c["token"])
        else:
            return False, "no SMS gateway set up"
        with urllib.request.urlopen(req, timeout=10) as r:
            return (200 <= r.status < 300), "HTTP %d" % r.status
    except urllib.error.HTTPError as e:
        return False, "gateway said HTTP %d" % e.code
    except Exception as e:
        return False, "could not reach the gateway (%s)" % (getattr(e, "reason", None) or e)

def _log(kind, text, state):
    with LOCK:
        LOG.append({"t": int(time.time()), "kind": kind, "text": text[:160], "sms": state})
        del LOG[:-25]

def dispatch(kind, text, cfg, link="", force=False, wait=False):
    """Record an alert and text it if allowed. Returns the delivery state string. 'wait' makes it synchronous (tests, the test button)."""
    cfg = clean_cfg(cfg)
    if not force and not cfg["events"].get(kind, False):
        _log(kind, text, "off for this kind")
        return "off"
    if not cfg["phone"]:
        _log(kind, text, "no phone number saved")
        return "no phone"
    if provider()["kind"] == "none":
        _log(kind, text, "not texted: no SMS gateway set up")
        return "no gateway"
    now = time.time()
    with LOCK:
        SENT[:] = [x for x in SENT if now - x[0] < 3600]
        if not force and any(x[1] == (kind, text) and now - x[0] < DEDUPE_SECS for x in SENT):
            return "duplicate"
        if not force and len(SENT) >= MAX_PER_HOUR:
            state = "not texted: limit of %d texts per hour" % MAX_PER_HOUR
            LOG.append({"t": int(now), "kind": kind, "text": text[:160], "sms": state}); del LOG[:-25]
            return "limit"
        SENT.append((now, (kind, text)))
    msg = ("PrintReady: " + text)[:300] + ((" " + link) if link else "")
    def go():
        ok, note = _send(cfg["phone"], msg)
        _log(kind, text, ("texted to " + mask(cfg["phone"])) if ok else "text failed: " + note)
        return ok
    if wait:
        return "sent" if go() else "failed"
    threading.Thread(target=go, daemon=True).start()
    return "queued"
