# PrintReady AI

Prepare 3D models for printing in one local workspace: upload, check, repair, slice to G-code, estimate cost, and control your printers. Runs on Python's standard library only, with a single SQLite file for data.

![Project showcase](docs/screenshots/showcase.png)

## Quick start

```bash
cd backend
python server.py        # Mac/Linux: python3 server.py   |   Windows: double-click start.bat in the main folder
```

Open <http://localhost:8000> and choose **Create an account** on first run. Press `Ctrl+C` to stop. Requires Python 3.8+ and no packages.

## Features

| Area | What it does |
|---|---|
| **Studio** | Upload `.stl` / `.obj` / `.3mf`; solid, wireframe, X-ray, heat-map and toolpath views; mesh integrity audit; **defect detection on upload** (holes, inside-out faces, broken or duplicate triangles, cut-off files are marked red in 3D, shown in a warning card and read aloud); Auto-Heal (removes bad triangles, flips normals, fills simple holes); lay flat, scale, fit to bed; slicer settings with material presets (PLA, PLA+, Silk PLA, PETG, ABS, TPU); G-code export; PDF report; filament colours |
| **Print Advisor** | The 💡 button in the Studio gives rule-based tips for the open model (repair first, bed fit, overhangs and supports, tall thin shapes, weak bed contact, material and setting mismatches, high infill, long prints) and a cost comparison of PLA, PLA+, Silk PLA, PETG, ABS and TPU in rupees (weight, time, strength, heat, ease). Fixed rules, not an AI model; figures are estimates and the filament prices are editable |
| **Dashboard** | Real statistics from your uploads, recent models, printer fleet (Klipper/Moonraker and OctoPrint), print history |
| **Showcase** | Build facts counted from the source on every build, print cost estimator in rupees with CSV export, honest feature status board |
| **Extras** | View in AR (three-step window with one-click secure link), my-account panel (click your photo in the top bar: photo, name, password, sign out everywhere), **Assembly** (several parts on one plate), **STL downloads** (sample pack, Download STL), voice commands and talking pals, guided tour, cute animated sign-in page (calms down if your system asks for reduced motion) |

## Virtual 3D printer

No printer? **Dashboard → Printer Fleet → + Virtual printer** creates a software printer that speaks the same Moonraker (Klipper) API as real hardware. PrintReady connects to it exactly like a real printer: send G-code from the Studio, start, pause, resume and cancel, and watch temperatures, position and progress. Changing to a real printer later only means adding its address instead.

- **One click from the Studio:** after you upload an STL, press **🖨️ Send to printer** at the bottom of the 3D view. Choose a printer (a virtual Ender-style one is the default, or create a new one), and PrintReady slices the model, uploads it, starts the print and opens the 3D simulator on that printer. The dialog warns if the model is bigger than the printer's bed. Real printers do not start until you confirm. In the dialog, **＋ New virtual printer** has a **printer model** list (Ender-3 style 220, CoreXY 256, bed-slinger 250x210, compact 180, large 300) with each bed size; it warns if your model is bigger than the bed and starts with the first model that fits.
- **Behaves like firmware:** it must be homed before moving, refuses moves outside its bed (profiles: Ender-3 style 220 by default, Large 300x300x400, CoreXY 256, Bed-slinger 250x210, Compact 180), refuses to extrude when the nozzle is cold, rejects impossible temperatures, and pauses on M600. A failed job shows its message and a **Restart** button.
- **Fault injection:** each virtual printer card has an *Inject fault* menu: filament runout, nozzle clog, thermal runaway and power loss. It pauses, shuts down or goes offline like real hardware, refuses to resume until you press *Fix problem*, and the Dashboard and Simulator show the message and speak a warning (using the Dashboard's voice setting).
- **See it in 3D:** every printer card in the Dashboard has a **3D view** button that opens the Simulator following that printer, and **Preview model** next to the virtual-printer picker opens the Simulator on the chosen model without creating a printer.
- **Time control:** each virtual printer has a speed (1× real time up to 1000×) in its Dashboard card and in the Simulator. Heating follows simple curves.
- **Up to 6 at once** (ports 7125 and up, bound to this computer only). They are remembered across restarts. Removing one deletes its files.
- **Run one by itself:** `python virtual_printer.py --port 7125 --profile corexy256 --speed 10`, then add `http://127.0.0.1:7125` as a Klipper/Moonraker printer. Mainsail or Fluidd can connect to it too.
- **Limits:** no acceleration or motor physics, no webcam picture, and faults happen only when you trigger them.

## Printer Simulator (Three.js)

Open **Simulator** in the top bar (v42 version: five switchable printer models, no Send button inside it). It plays your sliced G-code on a detailed 3D printer, so you can watch layers build, and read live layer, time, temperature, fan, speed and filament.

- **Five printer models:** choose under *Printer model* (or press `M`): **Ender-3 style** (default), **Large 300** (the same design at 300 x 300 x 400 mm), **i3 style** (aluminium side plates, two lead screws, smooth rods, direct-drive hotend), **CoreXY 256, enclosed** (glass panels, gantry that moves front-to-back, bed lowered by three lead screws, motor pulleys that turn with x+y and x-y) and **Compact 180, tower style** (one rear tower with a lead screw, cantilever X arm). They are styled after common printer designs, not copies of a product, and drawn entirely from code. Each moves like its real kind and keeps the nozzle tip exactly on the printed point. When you follow a virtual printer, the Simulator shows that printer's own model (the choice is locked until you pick *Simulation only*). Your choice is remembered in the browser. Belts are drawn but not animated.
- **Room:** the printer stands on a wooden table (with legs) in a simple room: tiled floor, painted walls with a panelled lower half, skirting, two windows, pictures, a door and a rug. It is built from plain coloured shapes inside `simulator.js` (method `room`), not images, and the walls disappear when you orbit behind them. The older animated room (`room.js`) is kept in the project but not loaded. It was checked with a stand-in for Three.js (positions and wall directions), not with a real render.
- **Photo to 3D (v50):** Studio > Photo → 3D model (or choose an image in the normal upload) turns a PNG/JPG/WebP into an STL, in your browser with plain JavaScript (`frontend/src/js/img2stl.js`). Two styles: *Relief* (brightness becomes height, like an embossed plate or lithophane) and *Raised shape* (a cut-out badge or keychain from a logo). You set width, height, base, detail and smoothing; the result is a closed solid that goes through the normal defect scan, slicing and Send to printer (or use *Create & send to printer*). Limit: a photo has no depth, so this is a height-map relief, not a 3D reconstruction of the object in the picture.
- **Phone alerts (v50):** Dashboard > Smart printing > 🔔 Phone alerts. Save your number with its country code (like +91 98765 43210) and pick what to be told about: problems (the watchdog paused a print), power loss or printer error, filament change (M600), print finished. See *Phone alerts setup* below. Alerts are always listed on the Dashboard and the phone monitor; a text is sent only when an SMS gateway is set up.
- **Landing card image (v50):** the home-page hero card shows the pastel robot-kitten-in-a-printer picture again (`frontend/src/img/hero-kitten.png`, cropped from a screenshot of v35, so it is about 560 px wide and can look soft on large screens; replace the file with the original and run `python build.py` for a sharper one).
- **The Ender model:** aluminium V-slot frame with real T-slot profiles, V-wheels that roll as the axes move, a lead screw that turns as the gantry rises, belts and motors, a textured magnetic build plate on springs and levelling knobs, a Bowden extruder, a hotend with nozzle, silicone sock, finned heatsink and spinning cooling fans, a PTFE tube and filament line that follow the hotend, and a filament spool on its holder that turns as filament is used, an LCD with text, and a hotend cable and a bed cable that follow the moving parts. Everything is built from code, so it needs no extra files.
- **Mechanics:** X is the hotend carriage on the gantry beam, Y is the bed sliding on its rail, Z raises the gantry. The nozzle tip always sits exactly on the point being printed (checked in the tests).
- **Look:** shadows, reflections on the metal parts, a workbench, and printed filament drawn as lines plus thin ribbons so it stays visible when you zoom in. The *Graphics* setting switches between High and Fast, and the page switches to Fast by itself if playback gets slow.
- **Camera:** drag to rotate, right-drag to pan, scroll to zoom, double-click for the home view. The view menu (or keys 1-7) glides between Iso, Front, Side, Rear, Top, Bed close-up and Nozzle close-up (which follows the nozzle).

- **From the Studio:** press *Export G-code* in the Studio and the simulator picks that G-code up automatically. You can also load any `.gcode` file or play the built-in demo.
- **Connected printers:** pick one under *Connect to a real printer* (real or virtual). For Klipper/Moonraker printers the simulator reads the printer's exact file position and nozzle position, loads the G-code it is printing, switches to the matching printer profile, and shows a *Printer link* check that the G-code matches what the printer is doing. OctoPrint printers are followed by progress and temperature.
- **Smooth by design:** the whole print is one GPU buffer revealed progressively, and drawing pauses when nothing changes. Large G-code files (400,000+ lines) load in about a second without freezing the page.
- **Offline:** save [three.min.js (r128)](https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js) as `vendor/three.min.js`. Without internet or that file it falls back to a 2D top view.
- Keys: `Space` play/pause, `R` restart, `1`-`7` camera views.

## Screenshots

![Sign in](docs/screenshots/login.png)

## How it is built

- **Server:** `server.py`, Python `http.server` + `sqlite3`. Accounts use salted PBKDF2 hashes and HttpOnly session cookies; every page and API needs sign-in.
- **Front end:** vanilla JavaScript, Tailwind CSS (CDN), and a custom Canvas 2D renderer for the Studio's model views. The Printer Simulator uses Three.js (r128).
- **Slicer:** a basic built-in slicer (2 walls, supports, retraction, fan control). It is experimental, so preview the G-code before printing.
- **Printers:** Klipper/Moonraker and OctoPrint over your local network.
- **Voice:** keyword commands using the browser's Web Speech API (Chrome/Edge). It is rule-based, not a language model.

## Project layout

```
backend/
  server.py          local server + API + SQLite (serves the frontend folder)
  virtual_printer.py software 3D printer (Moonraker API), started from the Dashboard
  notify.py          phone (SMS) alerts      bambu.py   Bambu Lab LAN mode (experimental)
  data/              created at run time: printready.db, AR link (git-ignored)
  requirements.txt   (empty: standard library only)
frontend/
  src/pages/         page templates      src/js/   scripts      src/css/   styles      src/img/   pal images
  vendor/            notes about optional third-party files
  build.py           builds the pages from src/ (run: python build.py)
  index/dashboard/studio/login/showcase/simulator.html   generated pages (do not edit; edit src/ and rebuild)
docs/                screenshots
.vscode/             VS Code run (F5) and build tasks
start.bat / start.sh runs the backend      build.bat   rebuilds the frontend
```

**Run in VS Code:** open the project folder, then press F5 ("PrintReady: run backend"), or run `start.bat`, or in a terminal `cd backend` then `python server.py`. Open http://localhost:8000. After editing `frontend/src`, run the task "Build frontend" (Ctrl+Shift+B) or `build.bat`.

To change anything: edit files in `frontend/src/`, run `python build.py` inside `frontend/`, reload the page.

## Printers and safety

- Dashboard → Printer Fleet → **Add printer**. Klipper/Moonraker: `http://192.168.1.50:7125`. OctoPrint: `http://octopi.local` plus the API key.
- *Send to printer* only uploads the G-code. Starting a print needs a second confirmation and the printer must be idle. Pause, resume and cancel ask for confirmation. **Voice can never start, pause, resume or cancel a print.**
- The first account is created on first run. After that, new accounts can only be made by someone already signed in. To reset a forgotten password, stop the server and delete `backend/data/printready.db` (this erases your saved data).
- Port 8000 controls your printers: never tunnel or port-forward it.
- `backend/data/printready.db` holds password hashes and printer API keys, which is why `data/` is git-ignored. Keep it private.

## Assembly and STL downloads

- **Assembly** (Studio tab): add files or sample parts, set copies, turn parts a quarter turn, choose the gap and plate size. The layout is a simple shelf packing and the window draws a top view. **Use this plate** joins everything into one mesh, which the Studio checks, slices, sends and exports like any other model. Parts are only placed side by side: no snapping together, no moving by hand.
- **Download Sample STL Pack** (landing page): a .zip with 12 small models generated in the browser, each a closed, outward-facing shape that lies flat on the plate. Samples can also be opened directly with `studio.html#sample=pawn` (ids: cube, pyramid, cup, vase, donut, gear, stand, heart, pawn, bracket, keycap, finger).
- **Download STL** (Studio, next to *Send to printer*): saves the model as it is now, with repairs and the scale slider included.
- The demo cards on the Dashboard download or open a simple stand-in shape, because the cards themselves are only illustrations.

## Print queue and firmware check

- **Studio:** *Add to queue* slices the open model and queues it. *Batch to queue* (or open `studio.html#batch`) slices several STL/OBJ/3MF files one after another with the same settings and queues each. Unsupported files are skipped and named. The last model stays open in the viewer.
- **Dashboard:** the *Print Queue* panel and the *Batch Slicing Queue* button show the live queue, let you stop or remove jobs, clear finished ones, and add ready G-code files.
- **How jobs run:** a background thread in `server.py` checks every 2 seconds. A job goes to a printer that is idle, matches the target you chose (or any), and is not already running a queue job; the printer with the fewest finished queue jobs goes first. One job per printer at a time. G-code is shifted to the bed centre only for virtual printers. Finished jobs drop their G-code from the database. Up to 50 waiting jobs.
- **Firmware Sync** is a read-only check: software version, host, state, and updates that Moonraker lists. It never flashes or changes a printer.
- **Not done / not verified:** there is no cloud slicing (the old demo rows were removed); the queue was tested with virtual printers only, not real Klipper or OctoPrint machines; if the server restarts during a job, that job is marked done or failed later from what the printer reports.

## Power loss and filament leaks

**Try it in the Simulator:** connect a virtual printer (Simulator → "Connect to a real printer"), then use "⚡ Choose a problem…" in the side panel (Power loss, Filament runout, Nozzle clog, Thermal runaway), then **Fix problem** and **Recover print**. The Dashboard printer card has the same controls.

- **What happens on a real printer:** when power is cut, the hot nozzle sits on the print and can drip. Software cannot act at that moment (nothing is running), so the real protections are hardware (a UPS or a power-loss module) and the printer's own recovery feature (Marlin *Power-Loss Recovery*, Klipper recovery macros). PrintReady does not change real printers.
- **Already in the G-code:** the slicer retracts the filament before every travel move (Slicer settings: retraction), which reduces oozing and stringing.
- **Virtual printers:** while printing, the printer saves a recovery point (file, line, layer, position, extruder value, temperatures, fan) to `data/virtual/<port>/recovery.json` every 50 lines and at each new layer. After *Power loss*, press **Fix problem**, then **Recover print**: it reheats, homes X/Y, restores the saved height, purges (extra if the nozzle leaked), moves back and continues from the saved line. Test result: the recovered print ended with the same filament total and height as an uninterrupted one.
- **Print queue:** a queue job on a printer that lost power waits for recovery (it is not counted as done). Stopping the job discards the recovery point.
- **Limits:** the nozzle leak amount is a simulated estimate, not a measurement. Recovery assumes the print did not move or shift while the power was off. Up to 50 lines (and the unfinished layer part) can be repeated, which is why real prints may show a small seam.

## Spool Telemetry

- **Spool Telemetry** (the card in the left sidebar of the Dashboard and Studio): click it to edit your spool (name, material, full weight, grams left). It warns when your latest analysed model needs more filament than is left, can subtract that amount, shows how much filament printers that are printing have used so far, and starts a new full spool. The numbers are what you type and are kept in this browser only: PrintReady has no spool scale or sensor.
- **Studio:** (v47 fix) the three buttons under the model (*Send to printer*, *View in AR*, *Download STL*) were covered by an invisible full-width info row, so mouse clicks missed them; they now sit on top. The *Send to printer* button now also shows with the built-in demo model. *View in AR* and *Download STL* still need a model you loaded.
- **Simulator:** the Send button that v45 added inside the Simulator was removed in v50 (the Simulator is the v42 version). Sending still works from the Studio and the Dashboard.

## Account

Click your photo and name in the top bar. The photo (cropped to a small square) and the display name are saved in your account in `data/printready.db`, so they follow you to other browsers on this computer. You can also change your password there (the other devices are signed out), or sign out on all devices. A wrong "current password" five times in a row pauses that box for 10 minutes.

## AR (optional, needs a phone)

Load a model in the Studio and click **📱 View in AR** (next to *Send to printer*). The window is now one panel with nothing to click:
- It **starts the secure link by itself** (phones only allow AR on an https link) and shows **one QR code**: scan it with the phone camera, tap *View in your room*, and move the phone slowly over a table. With the link on, the phone can be on any network.
- The link uses the free `cloudflared` helper, which is **not** part of this project. If it is missing, the window shows the one command to install it (`winget install Cloudflare.cloudflared` on Windows, then restart `python backend/server.py` and open the window again) and a *Try again* button. Meanwhile a clearly labelled **preview-only** QR (same Wi-Fi, no AR) is offered.
- **Closing the window turns the link off**, so nothing stays shared by accident. Keep the window open while you use it on the phone (on Android the phone fetches the file when you tap the AR button). Only the AR share page is exposed, never the main app.

*More options* has the file units, **Download .glb file**, and a box for your own https address (or start with `python backend/server.py --ar-cert cert.pem --ar-key key.pem`). The share page runs on port 8001 (secret link in `data/ar/token.txt`); `--no-ar` turns it off.

**Accuracy features**
- **Real size, checked three times:** the model is exported in metres at 100% scale (no pinch-resize). The Studio shows the real size in mm and inches, the server re-measures the exported file from its actual vertices, and the phone page measures it again and shows *Size verified* or a warning.
- **File units:** STL files carry no units. If your model was made in inches, cm or metres, choose that in the AR window and the file is rebuilt at the right size. Very small or very large sizes show a hint.
- **Faithful geometry:** inside-out models are reversed so they point outwards, zero-area triangles are removed, normals are recomputed from the geometry, and the model stands upright on the floor, centred.
- **On the phone:** dimension labels (mm or inches), floor/table or wall placement, real-world lighting (WebXR), and clear messages when AR cannot start or tracking is lost.
- **Safe delivery:** the server rejects incomplete or corrupt files and saves atomically, so a phone never receives a half-written model.

How exact the placement looks depends on your phone's tracking (ARCore on Android, ARKit on iPhone). Use good light and a textured surface, and check against a ruler.

## Real data instead of demo content (v48)

The Dashboard, Studio and landing page used to show made-up content (a Bambu X1C that was "Connected", 1,248 models, fake projects, reviews, download counts). All of that is gone:

- **Printers:** the header chip, printer card and greeting come from `/api/printers`, its status, the queue and the history, refreshed every 6 seconds (`src/js/live.js`). With no printer you see "No printer added".
- **Models and stats:** counts, hours and filament come only from models you have analysed. An empty account shows zeros. Until then the project area shows 4 real sample models (triangles, size, volume and a watertight check computed from the mesh) that open in the Studio or download as STL.
- **Spool:** starts as "No spool yet" until you save one.
- **Studio:** the file card, assistant line and session time follow the model that is loaded.
- **Name:** your display name, else your username (no fixed "Kira M.").
- **Landing page:** invented testimonials, ratings, community numbers and speed claims were replaced with plain descriptions of what the app does.
- **Still not real:** the landing hero picture is artwork, the community link has no server, and the newsletter box saves the address on this computer only.

## Smart printing features (v49)

Five ideas from a "smart printing" feature list, built as far as a plain-Python project honestly can:

- **Print watchdog (not AI failure detection):** a background thread checks every printer every 5 s. While a print runs it pauses the printer, logs it in the history and shows an alert on the Dashboard if the nozzle stays more than 25 C off target for 20 s, or if nothing moves for 120 s while hot (waiting for the bed to heat is not counted). It also reports printer errors and injected faults. It reads temperatures and progress only. **There is no camera, spaghetti detection or computer vision.** Limits can be changed with `PR_WD_TEMP`, `PR_WD_TEMP_SECS`, `PR_WD_STALL`, `PR_WD_EVERY`.
- **Auto bed leveling:** Studio settings > "Auto bed leveling" adds `G29` after `G28`. A virtual printer answers with a simulated 5x5 mesh (shown on the Dashboard). Real printers do their own probing; PrintReady only asks for it.
- **Filament runout:** the Studio compares what a print needs with the spool you entered in Spool Telemetry and warns if it will not be enough. By default it does **not** stop the print. If you turn on *Pause the print for a filament change* in Slicer settings, an `M600` pause is added at the layer where the spool runs out (the print then waits for Resume, which can look like a print that stopped halfway). A sensor-based runout exists only on virtual printers (fault injection) or on the printer itself.
- **Remote monitoring:** Dashboard > Smart printing > Phone monitor shows a link and QR code (`http://<your-PC>:8001/monitor/<secret>`). It is a read-only page: state, progress, temperatures, queue, alerts. The secret changes each start; anyone with the link can see the status. Same Wi-Fi only here; away from home would need the secure link (not tested).
- **Multi-colour:** Studio settings > "Colour change before layers" (e.g. `20, 45`) inserts `M600` at those layers. It is a manual filament swap, not an automatic multi-material system (no AMS/MMU).

## Known limits

Bambu Lab support is experimental and was only tested against a mock printer. Multi-colour means colour changes by layer on one nozzle (M600 pauses), not an AMS/MMU system. 3MF import does not read per-object extruder mapping. The slicer is still basic. The simulator draws lines and ribbons, not solid beads, and its Three.js scene could not be run in the test sandbox. The assistant is rule-based unless you connect your own language model. Screen colours never match real filament. No camera or computer-vision failure detection exists (the watchdog uses temperatures and progress; the virtual printer's camera picture is simulated). Cloud slicing does not exist (slicing runs in your browser). The queue and firmware check are tested on virtual printers only.

## More features (v50)

- **Photos from all angles → 3D**: Studio → 📸 Photos from all angles → 3D. Select 2-6 photos of one object (front, back, left, right, top, bottom; file names like `front.jpg` are recognised, or choose the side per photo). Each photo is cut out (pink preview; use the Cut-out slider if it is too big or small), the outlines are combined by carving a block of tiny cubes (shape from silhouette), and a closed STL is made at the real height you type. Mirrored photos are detected and flipped automatically. Tips: plain light background, object centred, camera far away and straight-on, same distance each time. Limits: outlines only, so holes, hollows and dents cannot be recovered; strong perspective makes the shape slightly off. Tested with computer-generated photos, not yet with real camera photos.
- **Self-intersection check**: the defect scan finds faces that cut through each other (models up to ~40,000 triangles are checked in full, bigger ones are sampled or skipped, and it says so).
- **3MF import**: shapes, plate layout, colours (basematerials/colour groups) and embedded Prusa/Orca-style settings are read. Colours stacked by height become colour changes automatically.
- **Slicer settings**: skirt/brim, grid or line infill, z-hop, top/bottom layers, first layer at half speed, outer wall last. Preview the G-code before printing.
- **Multi-colour**: ⚙️ Slicer settings → "Colour changes", like `20:ff5fa8, 45:3ccfa6`. The printer pauses (M600) at those layers so you swap filament.
- **Virtual printer realism**: acceleration (M204) and junction blending, G2/G3 arcs, a simulated camera (Dashboard → Smart printing → 📷) and optional random faults. The simulator draws arcs as curves.
- **Typed voice commands**: the box under the mic runs any voice command from the keyboard, in any browser.
- **Print assistant (🤖)**: ask about your model, settings, defects, time/filament, materials, print problems and printer status. It is **rule-based, not a language model**. To use your own model, set these before starting the server (any OpenAI-compatible chat endpoint, for example Ollama):

```
set PR_LLM_URL=http://localhost:11434/v1/chat/completions
set PR_LLM_MODEL=llama3
set PR_LLM_KEY=optional-key
```

  When set, questions plus a short summary of your model and printers are sent to that endpoint; if it fails, the built-in rules answer and the panel says so. (Tested here only with a mock endpoint.)
- **Bambu Lab (experimental)**: Dashboard → + Add printer → Bambu Lab. Needs LAN mode, the printer's IP, serial number and access code. Status over MQTT-TLS, pause/resume/stop, FTPS upload and start. **Never tested on a real printer.** PrintReady's generic G-code skips Bambu's own start routine, so stay next to the printer for a first test print.

## Phone alerts setup

A phone network can only be reached through a gateway, and PrintReady AI does not include one. Pick one, set it **before** starting `python server.py`, then use *Send test alert*:

**Twilio** (a Twilio account and number are needed; trial accounts only text numbers you have verified):
```
set PR_TWILIO_SID=ACxxxxxxxx
set PR_TWILIO_TOKEN=your_auth_token
set PR_TWILIO_FROM=+1555xxxxxxx
cd backend
python server.py
```

**Any web hook** (your own service, Zapier, Make, ...): PrintReady POSTs `{"to": "+91...", "message": "..."}` as JSON to the URL.
```
set PR_SMS_URL=https://example.com/send-sms
set PR_SMS_TOKEN=optional_bearer_token
```

You can put the same settings in `backend/notify.json` instead (it is in `.gitignore`):  `{"twilio": {"sid": "AC...", "token": "...", "from": "+1555..."}}`  or  `{"webhook": "https://...", "token": "..."}`.

Notes: texts include the phone-monitor link when the share server is running (same Wi-Fi only). The same alert is not texted twice within 2 minutes and at most 12 texts are sent an hour. Verified here with a local test gateway (web hook and Twilio-format requests); a real Twilio account and a real phone have not been tested. Linux/macOS: use `export` instead of `set`.

## Deploy on Render (optional)

New > Web Service > connect your GitHub repo, then: **Runtime** Python 3, **Build command** (leave empty), **Start command** `cd backend && python server.py --no-ar`, **Environment** `PR_HOST=0.0.0.0` (Render sets `PORT` itself). Add `PR_TWILIO_*` there if you want texts. Notes: the free plan sleeps when idle and its disk is wiped on every restart, so accounts and saved data are lost unless you add a paid Persistent Disk mounted at `backend/data`. Real printers on your home network and the AR phone link cannot be reached from Render; virtual printers work. Locally nothing changes (still `127.0.0.1:8000`). Only the start-up change was tested here (server answers on the given PORT/host); a real Render deploy was not tested.
#   P r i n t _ B u d d y  
 