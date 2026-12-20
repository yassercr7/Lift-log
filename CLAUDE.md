# Notes for Claude

This is Yass's personal workout app. It's a static web app on GitHub Pages and installs to his iPhone Home Screen. Read README.md first.

- His data lives only on his phone, in IndexedDB. Changes must keep existing data loading. Never rename or remove stored fields without a migration in the boot code.
- Every release bumps `VERSION` in both `app.js` and `sw.js`.
- Keep it dependency-free: plain JS, no build step, nothing loaded from other hosts, so offline keeps working.
- It's used one-handed at the gym on an iPhone. Tap targets ≥ 44px, inputs at 16px (otherwise iOS zooms in), and safe-area padding.
- Test before pushing. Run app.js under jsdom with `ResizeObserver` and `Blob.prototype.text` stubbed; IndexedDB falls back to localStorage there. Walk through: start a workout, log sets, finish, history, edit, progress, back up, restore.
- To turn his notes into history, produce a backup-format file (`app:'lift-log'`, `source:'claude-import'`, sessions with `imported` set, weights in kg). He imports it from Settings → Import or restore a file.
- The repo is public. Never commit plain workout history or notes (they mention injuries and places). Imported history ships only as `seed.enc` (see README); never commit its key.
