# Session Exports & Comparative Analysis Directory

Drop exported session reports here (`trenchdesk-arena-24h-*.md`, `trenchdesk-arena-24h-*.json`, or individual bot `.md` logs) when running an external audit or post-session review.

- Tracked in Git: **No** (except this `README.md`) — raw `.json` and timestamped `.md` reports remain local/private via `.gitignore`.
- Automatic Analysis Bundle:
  ```bash
  npm run analyze:pack
  ```
  Generates `analysis-bundle.md` at repository root combining `docs/CODEBASE_MAP.md`, core engine signatures, and summaries of every session file found in `docs/sessions/`.
