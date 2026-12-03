# Climb Training – 10-week plan PWA

A mobile-first, offline-capable Progressive Web App for a personal 10-week climbing block.
Plain HTML/CSS/JS (no build step, no dependencies, no backend, no tracking). All data stays on your phone.

```
index.html            app shell + bottom tab bar
plan.json             ★ THE PLAN – phases, sessions, exercises, loads per week, goals, tests
manifest.webmanifest  PWA manifest (name, icons, colors)
sw.js                 service worker – caches everything for offline use
css/styles.css        styles (dark default, light optional)
js/app.js             screens + router
js/plan.js            reads plan.json, works out week / phase / loads
js/store.js           local storage, export / import
js/timer.js           hang / repeater / rest timers, beeps, vibration, wake lock
js/charts.js          small SVG charts
js/ui.js              helpers
icons/                app icons
```

## Run locally

The app loads `plan.json` with `fetch`, so you need a local web server (opening `index.html` straight from disk won't work).

```bash
cd TrainingProgram
python -m http.server 8000
```

Open <http://localhost:8000>. To try it on your phone, use the same Wi-Fi network and open `http://<your-computer-ip>:8000`.
(Offline mode and installing need HTTPS, so test those on the deployed site. `localhost` is the only exception.)

## Deploy for free

### GitHub Pages
1. Create a new GitHub repository and upload all files in this folder (with `index.html` at the top level).
   ```bash
   git init && git add . && git commit -m "Climb training app"
   git branch -M main
   git remote add origin https://github.com/<you>/climb-training.git
   git push -u origin main
   ```
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)` → Save**.
3. After a minute the app is live at `https://<you>.github.io/climb-training/`.

### Netlify
- Easiest: go to <https://app.netlify.com/drop> and drag this folder onto the page. You get an HTTPS URL right away.
- Or connect the GitHub repo in Netlify ("Add new site → Import from Git"). No build command; publish directory `.`.

## Install on your phone

**iPhone (Safari):** open the site URL in **Safari** → tap **Share** (square with arrow) → **Add to Home Screen** → Add.
Open it from the home-screen icon once while online. After that it works fully offline.

**Android (Chrome):** open the URL → Chrome shows **Install app** (or ⋮ menu → **Install app / Add to Home screen**).

Notes:
- iPhone doesn't support vibration from web apps, and the ring/silent switch can mute the beeps. Turn the silent switch off at the gym.
- The screen stays awake during timers on browsers that support the Wake Lock API (Chrome on Android, Safari on iOS 16.4+).

## Using the app

- **Today:** current week, phase and next session. First set your start date (or do it later in ⚙︎ Settings).
- **Session:** each exercise is a card with the load for *this* week, sets × reps, rest, and "How / why".
  Inputs are prefilled with the planned values, so you only change what's different (use the big − / + buttons).
  Timer buttons open a full-screen timer. When a timer finishes (or you stop it early), the sets you completed are filled in automatically.
  Your in-progress session is saved continuously, so you can close the app and resume later.
- **Bouldering cards:** your active Kilter / outdoor projects are added automatically. Log attempts, mark sent, and update moves done.
  Saving the session updates the project (sent status, moves done).
- **Week 10:** the schedule switches to Deload → Retest day 1 → Retest day 2. Logging the retest days fills in the
  "Retest (week 10)" results, which the Progress tab compares with week 0 (including % bodyweight).
- **Backup:** ⚙︎ Settings → Export creates a JSON file. Import replaces all data with a file's contents. Export regularly:
  data only lives on this device, and clearing browser data deletes it.

## Editing the plan (`plan.json`)

Everything about the training lives in `plan.json`. The app code never needs to change.

**Change a load:** each exercise has a default for weeks 1–3, and `byWeek` overrides for later weeks:

```json
{
  "id": "hang",
  "name": "Max hangs – 20mm half crimp",
  "kind": "sets",
  "sets": 5, "reps": "10 s", "rest": "3 min",
  "load": { "label": "+12–15 kg", "kg": 13 },
  "byWeek": [
    { "weeks": [4, 6], "load": { "label": "+17–20 kg", "kg": 18 } },
    { "weeks": [7, 9], "load": { "label": "+20–23 kg", "kg": 21 } }
  ],
  "timer": { "type": "hang", "work": 10, "rest": 180, "sets": 5 },
  "how": "...", "why": "..."
}
```

- `label` is the range shown in the plan. `kg` is the number prefilled when you log the exercise.
- A `byWeek` entry can override **any** field (`sets`, `reps`, `name`, `how`, `timer`, …) for weeks `[from, to]`.
  Nested objects like `load` and `timer` are merged, so `{ "timer": { "sets": 4 } }` only changes the set count.

**Exercise kinds**
| `kind` | Logs |
|---|---|
| `sets` | load (if `load` is given), sets done, reps/time, done ✓ |
| `boulder` | problems: name, grade, attempts, sent, moves done, notes. `"projectType": "kilter"` or `"outdoor"` adds your active projects automatically |
| `check` | done ✓ + note (drills, warm-ups) |
| `test` | one test result. `"test"` must match an id in `tests` |

Add `"optional": true` to show a card as optional (dashed border).

**Timers**
- `{ "type": "hang", "work": 10, "rest": 180, "sets": 5 }`: 5 s get-ready, then hang / rest × sets. Add `"label": "HOLD"` for core holds.
- `{ "type": "repeater", "on": 7, "off": 3, "reps": 6, "sets": 3, "setRest": 180 }`
- `{ "type": "rest", "presets": [180, 240, 300] }`: pick 3 / 4 / 5 min.

**Other sections**
- `phases`: name, week range, focus text.
- `schedule`: `"default": ["A","B","C"]`, plus per-week overrides such as `"10": ["D","T1","T2"]`.
- `sessions`: add or rename sessions freely. Sessions with the same `variantGroup` (C and CO) count as the same weekly slot.
- `goals`, `extras`, `athlete.baseline`, `tests`.

After editing, check the JSON is valid (for example by pasting it into <https://jsonlint.com>), then redeploy.

**Getting updates onto your phone:** the app shows the cached version first and downloads the new one in the
background, so changes show up the **second** time you open the app. When you change app code (not just `plan.json`),
also bump `VERSION` in `sw.js` (e.g. `'v2'`) so old cached files are cleared.

Your logged data is never touched by plan edits. If you delete or rename an exercise `id`, old log entries for that id
simply won't be shown.
