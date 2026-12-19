# Spectra principles

- Spectra is self-hosted; keep deployment simple and preserve persistent PGlite
  data and the non-root Docker runtime. Chromium belongs in capture CI, not
  the server image.
- Keep the Drizzle schema and `database/drizzle/` migrations in sync; migrations
  run automatically at startup. Do not revive standalone PostgreSQL migrations.
- Preserve project isolation, secure authentication and GitHub secret handling.
  Keep tokens and private keys out of logs, source and client responses.
- Preserve deterministic screenshot capture and review, including protection
  against incomplete default-branch uploads changing baselines silently.
- Make focused changes, update relevant documentation and verify the affected
  behavior with the smallest practical tests.
