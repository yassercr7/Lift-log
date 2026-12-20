# Lift log

A personal strength-training log that installs on a phone's Home Screen and works offline. It tracks weight, reps and RIR (reps in reserve) for each set, and suggests the next target for each exercise.

All data stays on the device, in IndexedDB. There is no server and no account. The only files hosted here are the app's own files.

## Install on iPhone

1. Open the GitHub Pages address for this repository in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open Lift log from the new icon. Its data belongs to that installed app.
4. Back up regularly: **Settings → Back up now** saves a `.json` file to Files or iCloud Drive.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Page shell |
| `app.css` | Styles (light and dark follow the phone) |
| `app.js` | All app logic |
| `sw.js` | Service worker: caches the app for offline use |
| `manifest.webmanifest`, `*.png` | Install metadata and icons |

## Data model

Every record is one document `{id, kind, ...}` in the IndexedDB store `liftlog/docs`.

| kind | id | contents |
| --- | --- | --- |
| `settings` | `settings` | `unit` (lb/kg), `rest` (s), `prog` (reps/weight), `trir`, `lastBackup` |
| `session` | `s_…` | `name, start, end, note, tags[], skip, imported?, exercises[]` |
| — exercise entry | | `exId, name, range[lo,hi], mode, trir, note, tags[], skip, deload, ss, sets[]` |
| — set | | `w` (kg), `r`, `rir` (0–6, 6 = 6+), `warm, note, tags[], skip` |
| `routine` | `r_…` | `name, exercises[{exId,name,range,mode,trir,ss,n}]` |
| `exercise` | `x_…` | custom exercise: `name, muscle, type` (c/i) |
| `exset` | `es_<exId>` | per-exercise settings: `range, mode, trir, stepKg, rest, plates, barKg` |
| `active` | `active` | the workout in progress (same shape as a session, plus `began`, `editing`) |

Built-in exercises have ids `b_<slug>` and are defined in `app.js` (`B`).

Weights are always stored in **kg**. They are converted for display, so switching units never changes the data.

**Backup file:** `{app:'lift-log', format:2, version, exported, docs:[…]}`. A file Claude makes from notes uses the same format, with `source:'claude-import'` and `imported` set on its sessions.

**Imported history (`seed.enc`):** the repo is public, so plain history is never committed (`seed.json` is git-ignored). `seed.enc` is that backup-format JSON encrypted with AES-256-GCM: 12-byte IV followed by ciphertext and tag. The 43-character base64url key is never stored in the repo; Yass pastes it once on the start screen (shown while the log has no workouts). If workouts already exist, only documents with new ids are added.

## Progression rules

`suggest()` handles targets between sessions. It uses the most recent session for the exercise, skipping workouts, exercises and sets marked "don't count", as well as deloads.

- **Reps first** (double progression): if every top set hit the top of the range, and reps + RIR ≥ top + target RIR, add one weight step and drop back to the bottom of the range. Otherwise keep the weight and add +1 rep per set, or +2 if RIR was 2 or more above target, or +0 if it was below target.
- **Weight first:** reps stay at the bottom of the range. If every top set reached it with reps + RIR ≥ bottom + target RIR, the new weight is the estimated weight for the bottom of the range at target RIR. That's at least one step up and at most +10%. If the sets fell well short, the weight goes down to the estimate.
- **Estimated strength:** `w × (1 + (reps + RIR)/30)`, which is Epley's formula with RIR added.

`adjustAfter()` adjusts targets within a session. After a ticked working set whose logged RIR differs from the target, the untouched sets are re-aimed from that set's estimate. Weight first changes the weight; reps first changes the reps, and the weight only once reps fall outside the range.

`stalled()` flags an exercise when the best estimate of its last 3 sessions isn't above the session before them.

## Releasing an update

1. Change the files.
2. Bump `VERSION` in **both** `app.js` and `sw.js`. Without the bump, phones keep the old version.
3. Push to `main`. Pages redeploys in about a minute. The app shows "New version ready — tap to update" the next time it's opened online.
4. Never rename stored fields without migrating them in the boot code in `app.js`, because existing phones hold the old shape.
