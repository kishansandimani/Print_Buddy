"""Bambu Lab printers in LAN mode (EXPERIMENTAL, plain Python standard library).

What it does: reads status over MQTT-over-TLS (port 8883), sends pause / resume / stop, uploads a file over implicit FTPS (port 990)
and asks the printer to print it. The printer must be in LAN mode (or have 'LAN access' on) and you need its IP, serial number and access code
(all on the printer's screen under Network / Device).

Honest status: written from Bambu's publicly documented LAN protocol and tested ONLY against a mock printer in this project's test-suite.
It has never been run against a real Bambu printer. Bambu firmware changes often, so expect to adjust things.
Also note: the G-code PrintReady slices is generic (Marlin style). Bambu printers normally print .3mf projects from Bambu Studio, with their own
start/end routine, so plain G-code may be refused or may skip calibration. Try a cheap test print first and stay next to the printer.
"""
import ftplib, json, os, socket, ssl, struct, time

MQTT_PORT = int(os.environ.get("PR_BAMBU_MQTT_PORT", "8883"))
FTP_PORT = int(os.environ.get("PR_BAMBU_FTP_PORT", "990"))
TIMEOUT = 8

def parse_url(url):
    """bambu://192.168.1.50  ->  '192.168.1.50'"""
    h = str(url or "").strip()
    if h.startswith("bambu://"):
        h = h[8:]
    h = h.strip("/")
    return h

def split_key(key):
    """The key field holds 'SERIAL:ACCESSCODE'."""
    s, _, c = str(key or "").partition(":")
    return s.strip(), c.strip()

def valid(host, serial, code):
    import re
    return bool(re.fullmatch(r"[A-Za-z0-9.\-]{1,100}", host or "")) and bool(re.fullmatch(r"[A-Za-z0-9]{6,32}", serial or "")) and bool(re.fullmatch(r"[A-Za-z0-9]{4,32}", code or ""))

def _ctx():
    c = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    c.check_hostname = False
    c.verify_mode = ssl.CERT_NONE          # Bambu printers use their own self-signed certificate
    return c

# ---------- a tiny MQTT 3.1.1 client (just what is needed) ----------
def _vlen(n):
    out = bytearray()
    while True:
        b = n % 128; n //= 128
        out.append(b | (128 if n else 0))
        if not n: return bytes(out)

def _str(s):
    b = s.encode(); return struct.pack(">H", len(b)) + b

def _pkt(first, body):
    return bytes([first]) + _vlen(len(body)) + body

def _read(sock, n):
    d = b""
    while len(d) < n:
        c = sock.recv(n - len(d))
        if not c: raise ConnectionError("printer closed the connection")
        d += c
    return d

def _read_pkt(sock):
    first = _read(sock, 1)[0]
    mult, ln = 1, 0
    for _ in range(4):
        b = _read(sock, 1)[0]
        ln += (b & 127) * mult; mult *= 128
        if not b & 128: break
    return first, _read(sock, ln) if ln else b""

class Mqtt:
    def __init__(self, host, serial, code):
        self.host, self.serial, self.code = host, serial, code
        self.s = None
    def __enter__(self):
        raw = socket.create_connection((self.host, MQTT_PORT), timeout=TIMEOUT)
        self.s = _ctx().wrap_socket(raw, server_hostname=self.host)
        self.s.settimeout(TIMEOUT)
        body = _str("MQTT") + bytes([4, 0xC2]) + struct.pack(">H", 30) + _str("printready-%d" % (time.time_ns() % 10**8)) + _str("bblp") + _str(self.code)
        self.s.sendall(_pkt(0x10, body))
        first, data = _read_pkt(self.s)
        if first >> 4 != 2 or len(data) < 2: raise ConnectionError("unexpected reply from the printer")
        if data[1] != 0:
            raise PermissionError("the printer refused the access code" if data[1] in (4, 5) else "the printer refused the connection (code %d)" % data[1])
        return self
    def __exit__(self, *a):
        try: self.s.sendall(_pkt(0xE0, b""))
        except Exception: pass
        try: self.s.close()
        except Exception: pass
    def subscribe(self, topic):
        self.s.sendall(_pkt(0x82, struct.pack(">H", 1) + _str(topic) + b"\x00"))
        while True:
            first, data = _read_pkt(self.s)
            if first >> 4 == 9: return
    def publish(self, topic, obj):
        self.s.sendall(_pkt(0x30, _str(topic) + json.dumps(obj).encode()))
    def messages(self, secs):
        """Yield (topic, json) until the time runs out."""
        end = time.time() + secs
        while time.time() < end:
            self.s.settimeout(max(0.2, end - time.time()))
            try: first, data = _read_pkt(self.s)
            except (socket.timeout, TimeoutError): return
            if first >> 4 == 3:
                tl = struct.unpack(">H", data[:2])[0]
                off = 2 + tl + (2 if (first >> 1) & 3 else 0)
                try: yield data[2:2 + tl].decode(), json.loads(data[off:].decode())
                except Exception: continue

STATES = {"IDLE": "idle", "RUNNING": "printing", "PAUSE": "paused", "FINISH": "done", "FAILED": "error", "PREPARE": "printing", "SLICING": "printing"}

def status(host, serial, code):
    """Ask for a full status report and map it to PrintReady's printer-status shape."""
    got = {}
    with Mqtt(host, serial, code) as m:
        m.subscribe("device/%s/report" % serial)
        m.publish("device/%s/request" % serial, {"pushing": {"sequence_id": "0", "command": "pushall"}})
        for _t, j in m.messages(5):
            if isinstance(j.get("print"), dict):
                got.update(j["print"])
                if "gcode_state" in got and "nozzle_temper" in got: break
    if not got:
        return {"state": "offline", "error": "no report from the printer (is LAN mode on?)"}
    n = lambda k: round(float(got.get(k) or 0))
    out = {"state": STATES.get(str(got.get("gcode_state", "IDLE")).upper(), "idle"), "file": got.get("subtask_name") or got.get("gcode_file") or "",
           "progress": n("mc_percent"), "nozzle": n("nozzle_temper"), "nozzleTarget": n("nozzle_target_temper"), "bed": n("bed_temper"), "bedTarget": n("bed_target_temper"),
           "layer": got.get("layer_num"), "totalLayer": got.get("total_layer_num"), "fan": n("cooling_fan_speed") * 100 // 15 if n("cooling_fan_speed") <= 15 else n("cooling_fan_speed"),
           "message": "", "speedFactor": 1, "experimental": "bambu"}
    if got.get("mc_remaining_time") is not None: out["remainingMin"] = n("mc_remaining_time")
    if got.get("print_error"): out["message"] = "printer error code %s" % got["print_error"]
    return out

def command(host, serial, code, action, name=None):
    cmd = {"pause": "pause", "resume": "resume", "cancel": "stop"}.get(action)
    with Mqtt(host, serial, code) as m:
        if action == "start":
            nm = os.path.basename(name or "")
            m.publish("device/%s/request" % serial, {"print": {"sequence_id": "1", "command": "gcode_file", "param": "/sdcard/" + nm}})
        elif cmd:
            m.publish("device/%s/request" % serial, {"print": {"sequence_id": "1", "command": cmd, "param": ""}})
        else:
            raise ValueError("this printer type does not support '%s'" % action)
    return 200

class _FTPS(ftplib.FTP_TLS):
    """Implicit FTPS: TLS from the first byte, and the data connection reuses the control connection's TLS session (Bambu needs that)."""
    def connect(self, host="", port=0, timeout=-999, source_address=None):
        if host: self.host = host
        if port: self.port = port
        if timeout != -999: self.timeout = timeout
        self.sock = socket.create_connection((self.host, self.port), self.timeout)
        self.af = self.sock.family
        self.sock = self.context.wrap_socket(self.sock, server_hostname=self.host)
        self.file = self.sock.makefile("r", encoding=self.encoding)
        self.welcome = self.getresp()
        return self.welcome
    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size

def upload(host, serial, code, fname, data):
    nm = os.path.basename(fname)
    f = _FTPS(context=_ctx(), timeout=30)
    try:
        f.connect(host, FTP_PORT)
        f.login("bblp", code)
        f.prot_p()
        import io
        # not storbinary(): Bambu's FTP server may drop the connection instead of answering the TLS goodbye, which is harmless
        conn = f.transfercmd("STOR " + nm)
        try:
            src = io.BytesIO(data)
            while True:
                blk = src.read(32768)
                if not blk: break
                conn.sendall(blk)
            try: conn.unwrap()
            except (OSError, ssl.SSLError, ValueError): pass
        finally:
            conn.close()
        f.voidresp()
    finally:
        try: f.close()
        except Exception: pass
    return 200
