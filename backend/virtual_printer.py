#!/usr/bin/env python3
"""PrintReady virtual 3D printer.

A software printer that speaks the Moonraker (Klipper) HTTP API, so PrintReady (or Mainsail/Fluidd) connects to it
exactly like a real printer: upload G-code, start / pause / resume / cancel, read temperatures, position and progress.
It runs the G-code line by line with realistic timing and firmware-style checks (home first, bed limits, cold extrusion).

Run on its own:   python virtual_printer.py --port 7125 --name "Virtual Ender" --profile ender220 --speed 10
PrintReady starts these for you from Dashboard > Printer Fleet > "+ Virtual printer".
Standard library only.
"""
import collections, http.server, random, socketserver, json, math, os, re, sys, threading, time, urllib.parse

PROFILES = {
    "ender220": {"name": "Ender-3 style 220", "W": 220, "D": 220, "H": 250, "accel": 1000},
    "corexy256": {"name": "CoreXY 256", "W": 256, "D": 256, "H": 256, "accel": 3000},
    "prusa250": {"name": "Bed-slinger 250x210", "W": 250, "D": 210, "H": 210, "accel": 1500},
    "mini180": {"name": "Compact 180 mini", "W": 180, "D": 180, "H": 180, "accel": 1200},
    "cr300": {"name": "Large 300 (CR-10 style)", "W": 300, "D": 300, "H": 400, "accel": 800},
}
AMBIENT = 25.0
JUNCTION_V = 5.0      # mm/s the toolhead keeps through a sharp corner
MAX_Z_SPEED = 8.0     # mm/s
BLEND_LEN = 8.0       # extruding moves shorter than this blend into their neighbours (no stop at each end)
HOT_UP, HOT_DOWN, BED_UP, BED_DOWN = 5.0, 2.0, 0.8, 0.3       # degrees per simulated second
MIN_EXTRUDE_TEMP, MAX_HOT, MAX_BED = 170.0, 300.0, 120.0
MAX_UPLOAD = 300 * 1024 * 1024
SPEEDS = (1, 5, 10, 20, 50, 100, 200, 500, 1000)
FAULT_HELP = {   # kind: (name, what to do, message shown while it is active)
    "runout": ("Filament runout", "Load new filament, then fix the problem.", "Filament runout detected. Load new filament, press Fix problem, then resume."),
    "clog": ("Nozzle clog", "Clear the nozzle, then fix the problem.", "Filament is not moving: nozzle clog suspected. Clear the nozzle, press Fix problem, then resume."),
    "thermal": ("Thermal runaway", "Restart the printer.", ""),
    "power": ("Power loss", "Restore power.", ""),
}


class PrinterError(Exception):
    """A firmware-style error. fatal=True puts the whole printer into the error (shutdown) state."""
    def __init__(self, msg, fatal=False):
        super().__init__(msg)
        self.fatal = fatal


def _params(tokens):
    out = {}
    for t in tokens[1:]:
        if len(t) >= 2 and t[0].isalpha():
            try:
                out[t[0].upper()] = float(t[1:])
            except ValueError:
                out[t[0].upper()] = t[1:]
    return out


def safe_name(name):
    name = os.path.basename(str(name).replace("\\", "/"))
    name = re.sub(r"[^\w.\- ]", "_", name).strip(" .")[:100]
    return name


class VirtualPrinter:
    def __init__(self, name="Virtual Printer", port=7125, profile="ender220", speed=1.0, folder=None):
        self.name = name
        self.port = int(port)
        self.profile = profile if profile in PROFILES else "ender220"
        d = PROFILES[self.profile]
        self.W, self.D, self.H = d["W"], d["D"], d["H"]
        self.folder = folder or os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "virtual", str(self.port))
        self.gdir = os.path.join(self.folder, "gcodes")
        os.makedirs(self.gdir, exist_ok=True)
        self.lock = threading.RLock()
        self.speed = max(1.0, min(1000.0, float(speed)))
        self.running = False
        self.httpd = None
        self.rec_path = os.path.join(self.folder, "recovery.json")
        self.accel = float(d.get("accel", 1500))   # mm/s^2, M204 changes it
        self.chaos = 0.0                 # random faults per simulated print hour (0 = only the ones you inject)
        self.trail = collections.deque(maxlen=5000)   # recent extruded segments, for the simulated camera
        self.arcq = []
        self.rec = self._rec_load()      # power-loss recovery point saved while printing (survives a power cut)
        self.ooze = 0.0                  # simulated filament leaked from the hot nozzle while the power is off (mm)
        self.reset()

    # ------------------------------------------------------------------ state
    def reset(self):
        self.state = "standby"          # standby | printing | paused | complete | cancelled | error
        self.message = ""
        self.hot = self.bed = AMBIENT
        self.hot_t = self.bed_t = 0.0
        self.fan = 0.0
        self.x = self.y = self.z = self.e = 0.0
        self.homed = set()
        self.abs_xyz = self.abs_e = True
        self.feed = 1800.0
        self.speed_pct = 100.0
        self.mv = None
        self.wait = None
        self.job = None
        self.filename = ""
        self.file_pos = 0
        self.file_size = 0
        self.print_duration = 0.0
        self.total_duration = 0.0
        self.filament_used = 0.0
        self.fil_base = 0.0
        self.layer = 0
        self.layer_z = -1.0
        self.total_layers = 0
        self.display_msg = ""
        self.unknown_commands = 0
        self.progress_done = 0.0
        self.shutdown = False
        self.fault = ""                 # runout | clog | thermal | power  (injected for testing)
        self.power = True
        self.bed_mesh = None            # filled by G29 (simulated probing)
        self.arcq = []                  # straight pieces of an arc (G2/G3) still to run
        self.trail.clear() if hasattr(self, 'trail') else None
        self.filament_changes = 0       # M600 pauses so far

    # ------------------------------------------------------------------ simulated auto bed leveling
    def _probe_mesh(self, n=5):
        """A virtual printer has no real bed, so G29 'probes' a made-up but repeatable surface (a slight tilt plus a gentle bowl, in mm)."""
        seed = (self.port * 2654435761) & 0xFFFFFFFF
        tx, ty = ((seed >> 3) % 9 - 4) * 0.012, ((seed >> 9) % 9 - 4) * 0.012
        grid = []
        for j in range(n):
            row = []
            for i in range(n):
                u, v = i / (n - 1) - 0.5, j / (n - 1) - 0.5
                row.append(round(tx * u * 10 + ty * v * 10 + 0.25 * (u * u + v * v) - 0.03, 3))
            grid.append(row)
        flat = [z for r in grid for z in r]
        return {"points": n * n, "min": min(flat), "max": max(flat), "range": round(max(flat) - min(flat), 3), "grid": grid, "simulated": True}

    # ------------------------------------------------------------------ power-loss recovery
    def _rec_load(self):
        try:
            with open(self.rec_path, "r", encoding="utf-8") as f:
                d = json.load(f)
            return d if isinstance(d, dict) and d.get("file") and isinstance(d.get("idx"), int) else None
        except Exception:
            return None

    def _rec_clear(self):
        self.rec = None
        try:
            os.remove(self.rec_path)
        except OSError:
            pass

    def _rec_save(self, idx):
        """Like a real printer saving its position to the SD card: written every 50 lines and at each new layer."""
        self.rec = {"file": self.filename, "idx": idx, "x": round(self.x, 3), "y": round(self.y, 3), "z": round(self.z, 3), "e": round(self.e, 4),
                    "hot": self.hot_t, "bed": self.bed_t, "fan": round(self.fan, 3), "feed": self.feed, "abs_e": self.abs_e,
                    "layer": self.layer, "layers": self.total_layers, "pos": int(self.file_pos), "size": int(self.file_size), "t": int(time.time())}
        try:
            tmp = self.rec_path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.rec, f)
            os.replace(tmp, self.rec_path)
        except OSError:
            pass

    def recovery_info(self):
        r = self.rec
        if not r:
            return None
        return {"file": r["file"], "layer": r.get("layer", 0), "layers": r.get("layers", 0), "z": r["z"],
                "percent": round(100.0 * r.get("pos", 0) / r["size"]) if r.get("size") else 0, "ooze_mm": round(self.ooze, 1),
                "ready": bool(self.power and not self.shutdown and self.state in ("standby", "complete", "cancelled")
                              and os.path.isfile(os.path.join(self.gdir, safe_name(r["file"]))))}

    def recover(self):
        """Continue a print that was cut short by a power loss (the same idea as Marlin/Klipper power-loss recovery)."""
        with self.lock:
            r = self.rec
            if not r:
                raise PrinterError("There is no interrupted print to recover.")
            if not self.power or self.fault:
                raise PrinterError("Restore the power first (press Fix problem).")
            if self.shutdown or self.state in ("printing", "paused", "error"):
                raise PrinterError("The printer must be idle before it can recover a print.")
            fp = os.path.join(self.gdir, safe_name(r["file"]))
            if not os.path.isfile(fp):
                raise PrinterError("The G-code file %s is gone, so the print cannot continue." % r["file"])
            self.start(r["file"])
            job = self.job
            lines = job["lines"]
            idx = min(max(0, r["idx"]), len(lines))
            off = lines[idx][0] if idx < len(lines) else self.file_size
            prime = 5.0 + min(10.0, self.ooze)          # purge a little extra when the nozzle leaked while it was off
            z, e = float(r["z"]), float(r["e"])
            pre = ["M140 S%g" % r["bed"], "M104 S%g" % r["hot"], "M190 S%g" % r["bed"], "M109 S%g" % r["hot"],
                   "G28 X Y", "G92 Z%g" % z, "G90", "M82", "G92 E0", "G1 E%g F300" % prime, "G1 E%g F1800" % (prime - 2), "G92 E%g" % e,
                   "G1 Z%g F600" % min(self.H, z + 3), "G1 X%g Y%g F6000" % (r["x"], r["y"]), "G1 Z%g F600" % z]
            if r.get("fan"):
                pre.append("M106 S%d" % round(r["fan"] * 255))
            pre.append("G1 F%g" % r["feed"])
            if not r.get("abs_e", True):
                pre.append("M83")
            job["lines"] = [(off, l.encode()) for l in pre] + lines[idx:]
            job["npre"], job["orig"] = len(pre), idx
            self.homed = {"Z"}               # Z is restored from the saved value, as in real recovery (the gantry is assumed not to have dropped)
            self.layer, self.layer_z = int(r.get("layer", 0)), z - 0.0001
            self.file_pos = off
            self.message = "Recovering the print from layer %s (%s)." % (r.get("layer", "?"), r["file"])
            self.ooze = 0.0

    def fail(self, msg, fatal=False):
        self.mv = self.wait = None
        self.state = "error"
        self.message = msg
        if fatal:
            self._rec_clear()
            self.shutdown = True
            self.hot_t = self.bed_t = 0.0
            self.job = None

    # ------------------------------------------------------------------ physics
    def _heat(self, dt):
        def step(cur, tgt, up, down):
            if tgt > cur:
                return min(tgt, cur + up * dt)
            if tgt <= 0:
                return AMBIENT + (cur - AMBIENT) * math.exp(-dt / 90.0)
            return max(tgt, cur - down * dt)
        self.hot = max(AMBIENT, step(self.hot, self.hot_t, HOT_UP, HOT_DOWN))
        self.bed = max(AMBIENT, step(self.bed, self.bed_t, BED_UP, BED_DOWN))

    def _advance(self, dt):
        """Move the printer forward by dt simulated seconds."""
        with self.lock:
            if not self.power:                      # no power: nothing moves, everything cools down
                if self.rec and self.hot > 170:     # a hot nozzle sitting on the print keeps dripping (illustrative rate)
                    self.ooze += 0.05 * dt
                self._heat(dt)
                return
            remaining = dt
            guard = 0
            while remaining > 1e-9:
                guard += 1
                if self.state != "printing" or guard > 400000:
                    self._heat(remaining)
                    return
                if self.mv is None and self.wait is None:
                    self._next_line()
                    continue
                if self.mv is not None:
                    step = min(remaining, self.mv["dur"] - self.mv["t"])
                elif self.wait["kind"] == "dwell":
                    step = min(remaining, self.wait["left"])
                else:
                    step = min(remaining, 0.05)
                step = max(step, 1e-9)
                if self.chaos > 0 and self.state == "printing" and not self.fault and random.random() < self.chaos * step / 3600.0:
                    try:
                        self.inject_fault(random.choice(["runout", "clog", "runout"]))
                    except PrinterError:
                        pass
                    if self.state != "printing":
                        return
                self._heat(step)
                self.print_duration += step
                self.total_duration += step
                remaining -= step
                if self.mv is not None:
                    self.mv["t"] += step
                    self._update_pos()
                    if self.mv["t"] >= self.mv["dur"] - 1e-12:
                        self._finish_move()
                else:
                    w = self.wait
                    if w["kind"] == "dwell":
                        w["left"] -= step
                        if w["left"] <= 1e-9:
                            self.wait = None
                    elif w["kind"] == "hot" and self.hot >= w["target"] - 1.0:
                        self.wait = None
                    elif w["kind"] == "bed" and self.bed >= w["target"] - 1.0:
                        self.wait = None

    def _update_pos(self):
        m = self.mv
        f = min(1.0, m["t"] / m["dur"]) if m["dur"] > 0 else 1.0
        self.x = m["x0"] + (m["x1"] - m["x0"]) * f
        self.y = m["y0"] + (m["y1"] - m["y0"]) * f
        self.z = m["z0"] + (m["z1"] - m["z0"]) * f
        self.e = m["e0"] + (m["e1"] - m["e0"]) * f
        self.filament_used = self.fil_base + m["fil"] * f

    def _finish_move(self):
        m = self.mv
        if m["fil"] > 0:
            self.trail.append((round(m["x0"], 2), round(m["y0"], 2), round(m["x1"], 2), round(m["y1"], 2), round(m["z1"], 2)))
        self.x, self.y, self.z, self.e = m["x1"], m["y1"], m["z1"], m["e1"]
        self.fil_base += m["fil"]
        self.filament_used = self.fil_base
        self.homed |= m.get("homes", set())
        self.mv = None

    # ------------------------------------------------------------------ G-code interpreter
    def _next_line(self):
        if self.arcq:                           # the straight pieces of an arc come before the next file line
            seg = self.arcq.pop(0)
            try:
                self._move(seg, True, True)
            except PrinterError as e:
                self.arcq = []
                self.fail(str(e), e.fatal)
            return
        job = self.job
        if job is None or job["idx"] >= len(job["lines"]):
            self._finish("complete")
            return
        off, raw = job["lines"][job["idx"]]
        job["idx"] += 1
        self.file_pos = off
        k = job["idx"] - 1                      # index of the line about to run; the printer is between moves right now
        if k >= job.get("npre", 0) and (k % 50 == 0 or self.layer != job.get("rl")):
            job["rl"] = self.layer
            self._rec_save(k - job.get("npre", 0) + job.get("orig", 0))
        line = raw.split(b";", 1)[0].decode("latin-1").strip()
        if not line:
            return
        try:
            self._run(line, printing=True)
        except PrinterError as e:
            self.fail(str(e), e.fatal)

    def _finish(self, state):
        self.state = state
        self._rec_clear()
        self.mv = self.wait = None
        if state == "complete":
            self.file_pos = self.file_size
            self.progress_done = 1.0
        else:
            self.hot_t = self.bed_t = 0.0

    def _check_temp(self, t, top, what):
        if t < 0 or t > top:
            raise PrinterError("Requested temperature (%.1f) outside range (0.0:%.1f) for %s" % (t, top, what), fatal=False)

    def _run(self, line, printing):
        u = line.upper()
        tok = u.split()
        cmd = tok[0]
        p = _params(tok)
        if cmd in ("G0", "G1"):
            self._move(p, printing)
        elif cmd in ("G2", "G3"):
            self._arc(cmd == "G2", p, printing)
        elif cmd == "M204":
            a = p.get("S") if isinstance(p.get("S"), float) else p.get("P")
            if isinstance(a, float) and a > 0:
                self.accel = max(50.0, min(30000.0, a))
        elif cmd == "G28":
            axes = set("".join(t for t in tok[1:] if t in ("X", "Y", "Z"))) or set("XYZ")
            self._home(axes, printing)
        elif cmd == "G90":
            self.abs_xyz = True
        elif cmd == "G91":
            self.abs_xyz = False
        elif cmd == "M82":
            self.abs_e = True
        elif cmd == "M83":
            self.abs_e = False
        elif cmd == "G92":
            for k, attr in (("X", "x"), ("Y", "y"), ("Z", "z"), ("E", "e")):
                if isinstance(p.get(k), float):
                    setattr(self, attr, p[k])
        elif cmd in ("M104", "M109"):
            t = float(p.get("S", 0) or 0)
            self._check_temp(t, MAX_HOT, "extruder")
            self.hot_t = t
            if cmd == "M109" and t > 0 and printing:
                self.wait = {"kind": "hot", "target": t}
        elif cmd in ("M140", "M190"):
            t = float(p.get("S", 0) or 0)
            self._check_temp(t, MAX_BED, "heater_bed")
            self.bed_t = t
            if cmd == "M190" and t > 0 and printing:
                self.wait = {"kind": "bed", "target": t}
        elif cmd == "SET_HEATER_TEMPERATURE":
            m = re.search(r"HEATER=(\w+)", u)
            tg = re.search(r"TARGET=([\d.]+)", u)
            if m and tg:
                t = float(tg.group(1))
                if m.group(1) == "EXTRUDER":
                    self._check_temp(t, MAX_HOT, "extruder")
                    self.hot_t = t
                elif m.group(1) == "HEATER_BED":
                    self._check_temp(t, MAX_BED, "heater_bed")
                    self.bed_t = t
        elif cmd == "M106":
            sv = p.get("S")
            self.fan = max(0.0, min(1.0, (sv if isinstance(sv, float) else 255.0) / 255.0))
        elif cmd == "M107":
            self.fan = 0.0
        elif cmd == "M220":
            if isinstance(p.get("S"), float):
                self.speed_pct = max(10.0, min(500.0, p["S"]))
        elif cmd == "G4":
            sec = (p.get("P", 0) / 1000.0 if isinstance(p.get("P"), float) else 0.0) + (p.get("S", 0) if isinstance(p.get("S"), float) else 0.0)
            if printing and sec > 0:
                self.wait = {"kind": "dwell", "left": sec}
        elif cmd in ("G29", "BED_MESH_CALIBRATE"):
            self.bed_mesh = self._probe_mesh()
            if printing:
                self.wait = {"kind": "dwell", "left": 15.0}
        elif cmd in ("M84", "M18"):
            self.homed.clear()
        elif cmd == "M600":
            if printing:
                self.filament_changes += 1
                self.state = "paused"
                self.message = "Filament change (M600): load the new filament, then resume."
        elif cmd == "M112":
            raise PrinterError("Shutdown due to M112 command", fatal=True)
        elif cmd in ("M117", "M118"):
            self.display_msg = line[4:].strip()[:80]
        else:
            self.unknown_commands += 1       # slicer macros and tuning commands (M205, M900, START_PRINT ...) are ignored

    def _arc(self, cw, p, printing):
        """G2/G3: a circular move, run as short straight pieces. Needs I/J (centre offset) or R."""
        nx = self._target(p, "X", self.x, self.abs_xyz)
        ny = self._target(p, "Y", self.y, self.abs_xyz)
        nz = self._target(p, "Z", self.z, self.abs_xyz)
        ne = self._target(p, "E", self.e, self.abs_e)
        i, j, r = p.get("I"), p.get("J"), p.get("R")
        if isinstance(i, float) or isinstance(j, float):
            cx, cy = self.x + (i if isinstance(i, float) else 0.0), self.y + (j if isinstance(j, float) else 0.0)
        elif isinstance(r, float) and r != 0:
            mx, my = (self.x + nx) / 2.0, (self.y + ny) / 2.0
            d = math.hypot(nx - self.x, ny - self.y)
            if d < 1e-9 or abs(r) < d / 2.0 - 1e-6:
                raise PrinterError("G2/G3 radius is too small for the move")
            h = math.sqrt(max(0.0, r * r - d * d / 4.0))
            ux, uy = -(ny - self.y) / d, (nx - self.x) / d
            best = None
            for sg in (1.0, -1.0):                      # two possible centres: keep the one whose sweep matches (short arc for R>0, long arc for R<0)
                tx, ty = mx + sg * h * ux, my + sg * h * uy
                s0, s1 = math.atan2(self.y - ty, self.x - tx), math.atan2(ny - ty, nx - tx)
                dd = s1 - s0
                if cw and dd >= 0:
                    dd -= 2 * math.pi
                if (not cw) and dd <= 0:
                    dd += 2 * math.pi
                if (abs(dd) <= math.pi + 1e-9) == (r > 0):
                    best = (tx, ty)
                    break
            if best is None:
                best = (mx + h * ux, my + h * uy)
            cx, cy = best
        else:
            raise PrinterError("G2/G3 needs I/J or R")
        rad = math.hypot(self.x - cx, self.y - cy)
        if rad < 1e-6:
            raise PrinterError("G2/G3 arc has no radius")
        a0, a1 = math.atan2(self.y - cy, self.x - cx), math.atan2(ny - cy, nx - cx)
        da = a1 - a0
        if cw:
            if da >= -1e-9:
                da -= 2 * math.pi
        elif da <= 1e-9:
            da += 2 * math.pi
        n = max(2, min(720, int(math.ceil(abs(da) * rad / 0.5))))
        segs = []
        for k in range(1, n + 1):
            f = k / float(n)
            a = a0 + da * f
            segs.append({"X": nx if k == n else cx + rad * math.cos(a), "Y": ny if k == n else cy + rad * math.sin(a),
                         "Z": self.z + (nz - self.z) * f, "E": self.e + (ne - self.e) * f})
        if not printing:
            self.x, self.y, self.z, self.e = nx, ny, nz, ne
            return
        self.arcq = segs

    def _target(self, p, key, cur, absolute):
        v = p.get(key)
        if not isinstance(v, float):
            return cur
        return v if absolute else cur + v

    def _move(self, p, printing, force_abs=False):
        if isinstance(p.get("F"), float):
            self.feed = max(1.0, p["F"])
        nx = self._target(p, "X", self.x, self.abs_xyz or force_abs)
        ny = self._target(p, "Y", self.y, self.abs_xyz or force_abs)
        nz = self._target(p, "Z", self.z, self.abs_xyz or force_abs)
        ne = self._target(p, "E", self.e, self.abs_e or force_abs)
        dx, dy, dz, de = nx - self.x, ny - self.y, nz - self.z, ne - self.e
        if abs(dx) < 1e-9 and abs(dy) < 1e-9 and abs(dz) < 1e-9 and abs(de) < 1e-9:
            return
        need = {a for a, d in (("X", dx), ("Y", dy), ("Z", dz)) if abs(d) > 1e-9}
        if need - self.homed:
            raise PrinterError("Must home axis first: " + " ".join(sorted(need - self.homed)))
        if nx < -0.001 or nx > self.W + 0.001 or ny < -0.001 or ny > self.D + 0.001 or nz < -0.001 or nz > self.H + 0.001:
            raise PrinterError("Move out of range: %.3f %.3f %.3f [%.3f]" % (nx, ny, nz, ne))
        if de > 1e-9 and self.hot < MIN_EXTRUDE_TEMP:
            raise PrinterError("Extrude below minimum temp. See the 'min_extrude_temp' config option for details")
        if not printing:                       # jogging while idle: move instantly
            self.x, self.y, self.z, self.e = nx, ny, nz, ne
            return
        ln = math.sqrt(dx * dx + dy * dy + dz * dz)
        spd = max(0.1, self.feed / 60.0 * self.speed_pct / 100.0)
        if abs(dz) > 1e-9 and ln > 1e-6:
            spd = min(spd, MAX_Z_SPEED * ln / abs(dz))            # the Z axis is slow
        extruding = de > 1e-6 and (abs(dx) > 1e-9 or abs(dy) > 1e-9)
        if ln <= 1e-6:
            dur = abs(de) / spd
        elif extruding and ln < BLEND_LEN:
            dur = ln / spd
        else:                                                      # trapezoid: speed up, cruise, slow down (acceleration limit)
            a = max(50.0, self.accel)
            v0 = min(JUNCTION_V, spd)
            dacc = (spd * spd - v0 * v0) / (2 * a)
            if ln >= 2 * dacc:
                dur = 2 * (spd - v0) / a + (ln - 2 * dacc) / spd
            else:
                vp = math.sqrt(v0 * v0 + a * ln)
                dur = 2 * (vp - v0) / a
        dur = max(1e-3, dur)
        if de > 1e-6 and (abs(dx) > 1e-9 or abs(dy) > 1e-9) and nz > self.layer_z + 0.005:
            self.layer += 1
            self.layer_z = nz
        self.mv = {"x0": self.x, "y0": self.y, "z0": self.z, "e0": self.e, "x1": nx, "y1": ny, "z1": nz, "e1": ne,
                   "dur": dur, "t": 0.0, "fil": max(0.0, de) if (abs(dx) > 1e-9 or abs(dy) > 1e-9) else 0.0}

    def _home(self, axes, printing):
        tx = 0.0 if "X" in axes else self.x
        ty = 0.0 if "Y" in axes else self.y
        tz = 0.0 if "Z" in axes else self.z
        if not printing:
            self.x, self.y, self.z = tx, ty, tz
            self.homed |= axes
            return
        dist = math.sqrt((tx - self.x) ** 2 + (ty - self.y) ** 2 + (tz - self.z) ** 2)
        self.mv = {"x0": self.x, "y0": self.y, "z0": self.z, "e0": self.e, "x1": tx, "y1": ty, "z1": tz, "e1": self.e,
                   "dur": max(2.0, dist / 80.0), "t": 0.0, "fil": 0.0, "homes": set(axes)}

    # ------------------------------------------------------------------ commands from the network
    def files(self):
        out = []
        for n in sorted(os.listdir(self.gdir)):
            fp = os.path.join(self.gdir, n)
            if os.path.isfile(fp) and n.lower().endswith((".gcode", ".g", ".gco", ".gc")):
                out.append({"path": n, "modified": os.path.getmtime(fp), "size": os.path.getsize(fp), "permissions": "rw"})
        return out

    def save_file(self, name, data):
        name = safe_name(name)
        if not name or not name.lower().endswith((".gcode", ".g", ".gco", ".gc")):
            raise PrinterError("Unsupported file type (use .gcode)")
        fp = os.path.join(self.gdir, name)
        tmp = fp + ".part"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, fp)
        return name

    def start(self, name):
        with self.lock:
            name = safe_name(name)
            fp = os.path.join(self.gdir, name)
            if self.state in ("printing", "paused"):
                raise PrinterError("Print job already in progress")
            if self.shutdown:
                raise PrinterError("Printer is in shutdown state (%s). Restart the printer first." % (self.message or "error"))
            if not name or not os.path.isfile(fp):
                raise PrinterError("File not found: " + str(name))
            data = open(fp, "rb").read()
            lines, off = [], 0
            for raw in data.split(b"\n"):
                lines.append((off, raw))
                off += len(raw) + 1
            self._rec_clear()
            self.ooze = 0.0
            self.job = {"lines": lines, "idx": 0}
            self.filename, self.file_size = name, len(data)
            self.state, self.message = "printing", ""
            self.mv = self.wait = None
            self.file_pos, self.progress_done = 0, 0.0
            self.print_duration = self.total_duration = 0.0
            self.filament_used = self.fil_base = 0.0
            self.layer, self.layer_z = 0, -1.0
            self.total_layers = self._count_layers(lines)
            self.abs_xyz = self.abs_e = True
            self.speed_pct = 100.0

    def _count_layers(self, lines):
        z, e, ab, ae, layers, lz, x, y = 0.0, 0.0, True, True, 0, -1.0, 0.0, 0.0
        for _, raw in lines:
            s = raw.split(b";", 1)[0].decode("latin-1").upper().split()
            if not s:
                continue
            if s[0] == "G90":
                ab = True
            elif s[0] == "G91":
                ab = False
            elif s[0] == "M82":
                ae = True
            elif s[0] == "M83":
                ae = False
            elif s[0] == "G92":
                p = _params(s)
                if isinstance(p.get("E"), float):
                    e = p["E"]
            elif s[0] == "G28":
                x = y = z = 0.0
            elif s[0] in ("G0", "G1"):
                p = _params(s)
                nx, ny = self._target(p, "X", x, ab), self._target(p, "Y", y, ab)
                nz, ne = self._target(p, "Z", z, ab), self._target(p, "E", e, ae)
                if ne - e > 1e-6 and (abs(nx - x) > 1e-9 or abs(ny - y) > 1e-9) and nz > lz + 0.005:
                    layers += 1
                    lz = nz
                x, y, z, e = nx, ny, nz, ne
        return layers

    def pause(self):
        with self.lock:
            if self.state != "printing":
                raise PrinterError("Cannot pause: no print in progress")
            self.state = "paused"

    def resume(self):
        with self.lock:
            if self.state != "paused":
                raise PrinterError("Cannot resume: print is not paused")
            if self.fault in FAULT_HELP:
                raise PrinterError("Cannot resume: %s is still active. %s" % (FAULT_HELP[self.fault][0], FAULT_HELP[self.fault][1]))
            self.state, self.message = "printing", ""

    def cancel(self):
        with self.lock:
            if self.state not in ("printing", "paused"):
                raise PrinterError("Cannot cancel: no print in progress")
            self._finish("cancelled")

    def firmware_restart(self):
        with self.lock:
            if self.state in ("printing", "paused"):
                raise PrinterError("Printer is busy printing")
            keep = (self.speed, self.profile)
            self.reset()
            self.speed, self.profile = keep

    def snapshot_svg(self):
        """A simulated camera picture: a top-down view of the bed with what has been printed so far, drawn from the G-code the printer ran.
        It is NOT a real photo."""
        with self.lock:
            W, D = self.W, self.D
            S = 3.0
            pw, ph = W * S, D * S
            segs = list(self.trail)
            zmax = max([z for *_, z in segs] or [1.0]) or 1.0
            out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">' % (pw, ph + 34, pw, ph + 34),
                   '<rect width="100%%" height="100%%" fill="#2a2140"/><rect x="0" y="0" width="%d" height="%d" fill="#3b3157"/>' % (pw, ph)]
            for gx in range(0, int(W) + 1, 20):
                out.append('<line x1="%g" y1="0" x2="%g" y2="%d" stroke="#4a3f6b" stroke-width="1"/>' % (gx * S, gx * S, ph))
            for gy in range(0, int(D) + 1, 20):
                out.append('<line x1="0" y1="%g" x2="%d" y2="%g" stroke="#4a3f6b" stroke-width="1"/>' % (ph - gy * S, pw, ph - gy * S))
            for x0, y0, x1, y1, z in segs:
                t = min(1.0, z / zmax)
                col = "#%02x%02x%02x" % (int(255 - 90 * t), int(110 + 80 * t), int(190 + 40 * t))
                out.append('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="2.2" stroke-linecap="round"/>' % (x0 * S, ph - y0 * S, x1 * S, ph - y1 * S, col))
            out.append('<circle cx="%.1f" cy="%.1f" r="7" fill="#ffb703" stroke="#fff" stroke-width="2"/>' % (self.x * S, ph - self.y * S))
            out.append('<text x="10" y="%d" font-family="monospace" font-size="15" fill="#e9defc">%s | Z %.2f | layer %d/%d | nozzle %d C | bed %d C | simulated camera</text>' % (
                ph + 22, self.state.upper(), self.z, self.layer, self.total_layers, round(self.hot), round(self.bed)))
            out.append("</svg>")
            return "".join(out)

    def inject_fault(self, kind):
        """Make something go wrong, like a real printer: runout, clog, thermal runaway or power loss. 'clear' fixes it."""
        with self.lock:
            kind = str(kind or "").strip().lower()
            if kind == "clear":
                return self.clear_fault()
            if kind not in FAULT_HELP:
                raise PrinterError("Unknown fault '%s'. Use: runout, clog, thermal, power or clear" % kind)
            if self.fault:
                raise PrinterError("A fault is already active (%s). Fix it first." % self.fault)
            if kind in ("runout", "clog"):
                if self.state != "printing":
                    raise PrinterError("Start a print first: this fault can only happen while printing")
                self.fault, self.state = kind, "paused"
                self.message = FAULT_HELP[kind][2]
            elif kind == "thermal":
                if self.state not in ("printing", "paused") and self.hot_t <= 0:
                    raise PrinterError("Heat the nozzle or start a print first: thermal runaway needs a hot heater")
                self.fault = "thermal"
                self.fail("Heater extruder not heating at expected rate", True)
            else:
                self.fault, self.power = "power", False
                self.state, self.job, self.mv, self.wait = "standby", None, None, None
                self.hot_t = self.bed_t = 0.0

    def clear_fault(self):
        with self.lock:
            if not self.fault:
                raise PrinterError("There is no fault to fix")
            kind = self.fault
            if kind in ("runout", "clog"):
                self.fault = ""
                self.message = "Fault fixed (%s). You can resume the print." % FAULT_HELP[kind][0]
            else:                              # thermal shutdown or power loss: the printer restarts and the print is lost
                keep = (self.speed, self.profile)
                self.reset()
                self.speed, self.profile = keep
                if kind == "power" and self.rec:
                    self.message = "Power was restored. Layer %s of %s was saved: press Recover print to continue." % (self.rec.get("layer", "?"), self.rec.get("layers", "?"))
                else:
                    self.message = "Power was restored. The print was lost." if kind == "power" else ""

    def set_speed(self, v):
        with self.lock:
            self.speed = max(1.0, min(1000.0, float(v)))

    def script(self, text):
        """Immediate G-code (jogging, preheating) like Mainsail's console. Returns None or raises PrinterError."""
        with self.lock:
            if self.state == "error":
                raise PrinterError("Printer is in shutdown state. Use FIRMWARE_RESTART.")
            for ln in str(text).replace("\r", "").split("\n"):
                ln = ln.split(";", 1)[0].strip()
                if not ln:
                    continue
                cmd = ln.upper().split()[0]
                busy = self.state in ("printing", "paused")
                if busy and cmd in ("G0", "G1", "G28", "G92", "G29", "M84", "M18"):
                    raise PrinterError("Printer is busy printing")
                if cmd == "FIRMWARE_RESTART" or cmd == "RESTART":
                    self.firmware_restart()
                    continue
                try:
                    self._run(ln, printing=False)
                except PrinterError as e:
                    if e.fatal:
                        self.fail(str(e), True)
                    raise

    # ------------------------------------------------------------------ Moonraker-style status
    def progress(self):
        if self.job is None or not self.file_size:
            return self.progress_done
        return max(0.0, min(1.0, self.file_pos / float(self.file_size)))

    def objects(self, names):
        with self.lock:
            st = {}
            full = {
                "extruder": {"temperature": round(self.hot, 2), "target": self.hot_t, "power": 1.0 if self.hot < self.hot_t else 0.0},
                "heater_bed": {"temperature": round(self.bed, 2), "target": self.bed_t, "power": 1.0 if self.bed < self.bed_t else 0.0},
                "print_stats": {"filename": self.filename, "total_duration": round(self.total_duration, 3), "print_duration": round(self.print_duration, 3),
                                "filament_used": round(self.filament_used, 3), "state": self.state, "message": self.message,
                                "info": {"total_layer": self.total_layers, "current_layer": self.layer}},
                "display_status": {"progress": round(self.progress(), 5), "message": self.display_msg or None},
                "virtual_sdcard": {"file_path": os.path.join(self.gdir, self.filename) if self.filename else None, "progress": round(self.progress(), 5),
                                   "is_active": self.state == "printing", "file_position": int(self.file_pos), "file_size": int(self.file_size)},
                "toolhead": {"position": [round(self.x, 4), round(self.y, 4), round(self.z, 4), round(self.e, 4)], "homed_axes": "".join(a.lower() for a in "XYZ" if a in self.homed),
                             "print_time": round(self.total_duration, 3), "extruder": "extruder", "max_velocity": 300, "max_accel": 3000,
                             "axis_minimum": [0, 0, 0, 0], "axis_maximum": [self.W, self.D, self.H, 0]},
                "fan": {"speed": round(self.fan, 3)},
                "virtual_printer": {"fault": self.fault, "power": self.power, "speed": self.speed, "profile": self.profile, "recovery": self.recovery_info(), "ooze_mm": round(self.ooze, 1)},
                "gcode_move": {"speed_factor": self.speed_pct / 100.0, "extrude_factor": 1.0, "absolute_coordinates": self.abs_xyz,
                               "absolute_extrude": self.abs_e, "position": [self.x, self.y, self.z, self.e], "gcode_position": [self.x, self.y, self.z, self.e]},
                "webhooks": {"state": "shutdown" if self.shutdown else "ready", "state_message": self.message or "Printer is ready"},
            }
            for n in names:
                key = n.split("=", 1)[0]
                if key in full:
                    st[key] = full[key]
            return st, sorted(full)

    # ------------------------------------------------------------------ run loop + HTTP server
    def _loop(self):
        last = time.time()
        while self.running:
            now = time.time()
            real = min(now - last, 0.5)
            last = now
            try:
                self._advance(real * self.speed)
            except Exception as e:                     # never let a bug kill the printer thread
                with self.lock:
                    self.fail("Internal error: %s" % e)
            time.sleep(0.04)

    def serve(self, host="127.0.0.1"):
        printer = self

        class H(http.server.BaseHTTPRequestHandler):
            server_version = "VirtualMoonraker/1.0"

            def log_message(self, *a):
                pass

            def _send(self, code, body, ctype="application/json"):
                if not isinstance(body, (bytes, bytearray)):
                    body = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(body)

            def _err(self, code, msg):
                self._send(code, {"error": {"code": code, "message": msg}})

            def _ok(self, result="ok", code=200):
                self._send(code, {"result": result})

            def _body(self):
                try:
                    n = int(self.headers.get("Content-Length") or 0)
                except ValueError:
                    n = -1
                if n < 0 or n > MAX_UPLOAD:
                    self.close_connection = True
                    return None
                return self.rfile.read(n) if n else b""

            def do_GET(self):
                u = urllib.parse.urlparse(self.path)
                q = urllib.parse.parse_qs(u.query, keep_blank_values=True)
                p = u.path
                if not printer.power and not p.startswith("/virtual/"):
                    return self._err(503, "Printer has no power")
                try:
                    if p == "/printer/info":
                        return self._ok({"state": "error" if printer.shutdown else "ready",
                                         "state_message": printer.message or "Printer is ready", "hostname": "virtual-" + str(printer.port),
                                         "software_version": "v0.12.0-virtual", "cpu_info": "PrintReady virtual printer", "klipper_path": "(virtual)"})
                    if p == "/server/info":
                        return self._ok({"klippy_connected": True, "klippy_state": "ready", "components": ["file_manager", "history"],
                                         "moonraker_version": "v0.9.0-virtual", "api_version": [1, 4, 0], "name": printer.name, "virtual": True})
                    if p == "/printer/objects/list":
                        return self._ok({"objects": printer.objects([])[1]})
                    if p == "/printer/objects/query":
                        st, _ = printer.objects(list(q.keys()))
                        return self._ok({"eventtime": time.time(), "status": st})
                    if p == "/server/files/list":
                        return self._ok(printer.files())
                    if p == "/server/files/metadata":
                        name = safe_name(q.get("filename", [""])[0])
                        fp = os.path.join(printer.gdir, name)
                        if not name or not os.path.isfile(fp):
                            return self._err(404, "Metadata not available for " + name)
                        return self._ok({"filename": name, "size": os.path.getsize(fp), "modified": os.path.getmtime(fp), "slicer": "PrintReady AI"})
                    if p.startswith("/server/files/gcodes/"):
                        name = safe_name(urllib.parse.unquote(p[len("/server/files/gcodes/"):]))
                        fp = os.path.join(printer.gdir, name)
                        if not name or not os.path.isfile(fp):
                            return self._err(404, "File not found")
                        return self._send(200, open(fp, "rb").read(), "application/octet-stream")
                    if p == "/server/webcams/list":
                        return self._ok({"webcams": [{"name": "virtual-camera", "service": "virtual", "snapshot_url": "/virtual/snapshot.svg", "stream_url": "/virtual/snapshot.svg", "enabled": True}]})
                    if p == "/virtual/snapshot.svg":
                        return self._send(200, printer.snapshot_svg().encode("utf8"), "image/svg+xml")
                    if p == "/machine/system_info":
                        return self._ok({"system_info": {"cpu_info": {"model": "PrintReady virtual printer"}, "virtual": True}})
                    if p == "/virtual/info":
                        return self._ok({"name": printer.name, "profile": printer.profile, "speed": printer.speed, "bed": [printer.W, printer.D, printer.H], "speeds": list(SPEEDS), "fault": printer.fault, "power": printer.power})
                except Exception as e:
                    return self._err(500, "Internal error: %s" % e)
                self._err(404, "Not Found")

            def do_POST(self):
                u = urllib.parse.urlparse(self.path)
                q = urllib.parse.parse_qs(u.query, keep_blank_values=True)
                p = u.path
                body = self._body()
                if body is None:
                    return self._err(413, "Request too large")
                if not printer.power and not p.startswith("/virtual/"):
                    return self._err(503, "Printer has no power")
                try:
                    if p == "/virtual/fault":
                        k = q.get("type", [None])[0]
                        if k is None and body:
                            k = json.loads(body).get("type")
                        printer.inject_fault(k)
                        return self._ok({"fault": printer.fault, "state": printer.state})
                    if p == "/virtual/chaos":
                        v = q.get("rate", [None])[0]
                        if v is None and body:
                            v = json.loads(body).get("rate")
                        printer.chaos = max(0.0, min(60.0, float(v or 0)))
                        return self._ok({"chaos": printer.chaos})
                    if p == "/virtual/recover":
                        printer.recover()
                        return self._ok()
                    if p == "/printer/print/start":
                        printer.start(q.get("filename", [""])[0])
                        return self._ok()
                    if p == "/printer/print/pause":
                        printer.pause()
                        return self._ok()
                    if p == "/printer/print/resume":
                        printer.resume()
                        return self._ok()
                    if p == "/printer/print/cancel":
                        printer.cancel()
                        return self._ok()
                    if p == "/printer/gcode/script":
                        script = q.get("script", [""])[0]
                        if not script and body:
                            try:
                                script = json.loads(body).get("script", "")
                            except Exception:
                                script = body.decode("utf-8", "replace")
                        printer.script(script)
                        return self._ok()
                    if p == "/printer/emergency_stop":
                        with printer.lock:
                            printer.fail("Shutdown due to M112 command", True)
                        return self._ok()
                    if p in ("/printer/firmware_restart", "/printer/restart"):
                        printer.firmware_restart()
                        return self._ok()
                    if p == "/server/files/upload":
                        return self._upload(body)
                    if p == "/virtual/speed":
                        v = q.get("value", [None])[0]
                        if v is None and body:
                            v = json.loads(body).get("speed")
                        printer.set_speed(float(v))
                        return self._ok({"speed": printer.speed})
                except PrinterError as e:
                    return self._err(400, str(e))
                except (ValueError, TypeError) as e:
                    return self._err(400, "Bad request: %s" % e)
                except Exception as e:
                    return self._err(500, "Internal error: %s" % e)
                self._err(404, "Not Found")

            def do_DELETE(self):
                p = urllib.parse.urlparse(self.path).path
                if p.startswith("/server/files/gcodes/"):
                    name = safe_name(urllib.parse.unquote(p[len("/server/files/gcodes/"):]))
                    fp = os.path.join(printer.gdir, name)
                    if printer.filename == name and printer.state in ("printing", "paused"):
                        return self._err(403, "File is currently in use")
                    if not name or not os.path.isfile(fp):
                        return self._err(404, "File not found")
                    os.remove(fp)
                    return self._ok({"item": {"path": name, "root": "gcodes"}, "action": "delete_file"})
                self._err(404, "Not Found")

            def _upload(self, body):
                ctype = self.headers.get("Content-Type", "")
                m = re.search(r"boundary=([^;]+)", ctype)
                if not m:
                    return self._err(400, "Expected multipart/form-data")
                boundary = b"--" + m.group(1).strip().strip('"').encode()
                fields, fname, data = {}, None, None
                for part in body.split(boundary):
                    if b"\r\n\r\n" not in part:
                        continue
                    head, content = part.split(b"\r\n\r\n", 1)
                    if content.endswith(b"\r\n"):
                        content = content[:-2]
                    disp = head.decode("latin-1")
                    nm = re.search(r'name="([^"]*)"', disp)
                    fn = re.search(r'filename="([^"]*)"', disp)
                    if fn and nm and nm.group(1) == "file":
                        fname, data = fn.group(1), content
                    elif nm:
                        fields[nm.group(1)] = content.decode("utf-8", "replace")
                if fname is None or not data:
                    return self._err(400, "No file in the upload")
                try:
                    name = printer.save_file(fname, data)
                except PrinterError as e:
                    return self._err(400, str(e))
                started = False
                if fields.get("print", "").lower() == "true":
                    try:
                        printer.start(name)
                        started = True
                    except PrinterError:
                        started = False
                self._send(201, {"item": {"path": name, "root": "gcodes", "modified": time.time(), "size": len(data), "permissions": "rw"},
                                 "print_started": started, "print_queued": False, "action": "create_file"})

        class Server(socketserver.ThreadingTCPServer):
            allow_reuse_address = os.name != "nt"
            daemon_threads = True

        self.httpd = Server((host, self.port), H)
        self.running = True
        threading.Thread(target=self._loop, daemon=True).start()
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        return self

    def stop(self):
        self.running = False
        if self.httpd:
            try:
                self.httpd.shutdown()
                self.httpd.server_close()
            except Exception:
                pass
            self.httpd = None


def main(argv):
    import argparse
    ap = argparse.ArgumentParser(description="PrintReady virtual 3D printer (Moonraker API)")
    ap.add_argument("--port", type=int, default=7125)
    ap.add_argument("--name", default="Virtual Printer")
    ap.add_argument("--profile", default="ender220", choices=sorted(PROFILES))
    ap.add_argument("--speed", type=float, default=10.0, help="time acceleration, 1 = real time")
    a = ap.parse_args(argv)
    try:
        vp = VirtualPrinter(a.name, a.port, a.profile, a.speed).serve()
    except OSError:
        print("Port %d is already in use. Try: python virtual_printer.py --port %d" % (a.port, a.port + 1))
        return 1
    print("Virtual printer '%s' (%s, %d x %d x %d mm, %gx speed) is running at http://127.0.0.1:%d" % (a.name, vp.profile, vp.W, vp.D, vp.H, vp.speed, a.port))
    print("Add it in PrintReady: Dashboard > Printer Fleet > + Add printer > Klipper/Moonraker > that address.  Ctrl+C to stop.")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        vp.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
