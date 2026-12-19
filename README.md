# Spectra

Spectra is a self-hosted visual regression testing application built on Nuxt,
Vue, Vuetify and embedded PGlite. Chromium runs in CI, not on the Spectra
server. Screenshot images and build history are stored in the PGlite database.

## Deployment

Install Docker Compose, copy `.env.example` to `.env`, and set the variables:

- Set a unique administrator username and password (at least 12 characters).
  They bootstrap the first administrator in a new database; changing these
  environment variables later does not change the stored account.
- Set `SPECTRA_PUBLIC_ORIGIN` to the external origin, e.g.
  `https://spectra.example.com`. Terminate HTTPS at a reverse proxy and forward
  it to `127.0.0.1:3000`. Keep `SPECTRA_SECURE_COOKIE=true` in production.
- To use a GitHub App, generate `SPECTRA_GITHUB_ENCRYPTION_KEY` with
  `openssl rand -base64 32`. Keep this key stable and back it up securely;
  without it the stored GitHub private key cannot be recovered.

This PGlite migration requires a new, empty database directory on first
startup. The application initializes its schema automatically. Existing
PostgreSQL data is not imported: take and verify a separate backup before
switching, and do not point PGlite at a PostgreSQL data directory. Compose
mounts the persistent `spectra-pglite` volume at `/app/.data/spectra`.

Run `docker compose up -d --build`, then sign in with the administrator
credentials. Spectra has `admin` and `user` account roles; admins manage
accounts, projects, and GitHub settings, while project data access is limited
to project members. Back up the database volume regularly and keep the
GitHub encryption key with the backup: without the same key the stored GitHub
private key cannot be recovered. Restrict access to `.env` and backups.

For a consistent backup, stop writes and archive the PGlite data directory:

```sh
docker compose stop app
docker compose run --rm --no-deps --entrypoint tar app \
  -C /app/.data -czf - spectra > "spectra-pglite-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
docker compose start app
```

Keep the archive and `.env` (including `SPECTRA_GITHUB_ENCRYPTION_KEY`) in
secure storage. To restore, stop the application, ensure the persistent volume
contains no existing database, and extract the archive into `/app/.data`:

```sh
docker compose stop app
docker compose run --rm --no-deps --entrypoint tar app \
  -C /app/.data -xzf - < spectra-pglite-backup.tar.gz
docker compose start app
```

For local HTTP development only, set `SPECTRA_SECURE_COOKIE=false` and use
`http://127.0.0.1:3000` as the origin.

Create a project under **Projects** and copy its token immediately; it is not
shown again. Rotate it under **Settings** if it is lost or compromised. Store
the token as a CI secret, not in the repository. Optionally install your own
GitHub App on the repository with Checks write permission and enter its App ID,
installation ID and private key under **Settings**. Spectra stores the key
encrypted and uses the Checks API to report builds for explicitly configured
project-to-`owner/repository` bindings. Failed check requests are retried from
a database queue, though enqueueing is not atomic with the build transaction
and an ambiguous GitHub timeout can result in duplicate checks.

## Configuration

Place `spectra.yml` in the repository being tested. The included file is also
Spectra's own configuration.

| Option | Meaning |
| --- | --- |
| `project.name` | Required project name. |
| `storybook.enabled` | Enable Storybook captures. Omit `storybook` for raw-only projects. |
| `storybook.buildCommand` | Command and arguments to build Storybook; default `npm run build-storybook`. Shell syntax is not supported. |
| `storybook.outputDirectory` | Static build directory; default `storybook-static`. |
| `storybook.url` | Optional URL of an already running Storybook, instead of building and serving it. |
| `baseUrl` | Base HTTP(S) URL for relative screenshot URLs. |
| `screenshots` | Array of raw screenshots; may be omitted for Storybook-only projects. |
| `screenshots[].name` | Required stable name, also used as the ID unless `id` is set. |
| `screenshots[].id` | Optional stable ID independent of the name or list order. |
| `screenshots[].url` | Absolute HTTP(S) URL or path relative to `baseUrl`. |
| `screenshots[].fullPage` | Capture the full page; defaults to `true`. |
| `viewport.width`, `viewport.height` | Chromium viewport in pixels; defaults to 1280 × 720. |

The CLI validates the configuration, builds and serves Storybook if enabled,
discovers stories from `index.json`, and captures each story and configured
URL. Start any application required by the raw URLs before running the CLI.
Run it from the tested repository's root with `SPECTRA_URL` and `SPECTRA_TOKEN`
set. GitHub event metadata supplies the repository, commit, branches and PR
number. A changed build exits nonzero so it can be reviewed.

Uploads are limited to 25 MB of JSON and 5,000 screenshots; each PNG is
limited to 5 MB, 4,096 pixels per side, and 8 million pixels. A failed capture
is not uploaded. Very large suites need to be reduced to fit these limits;
chunked uploads are not yet supported.

Complete default-branch uploads update the baseline automatically. If a
default-branch build is missing previously captured screenshots, it instead
requires explicit review before any baseline change; this avoids silently
discarding images from an incomplete collection. Approvals on a feature branch
apply to subsequent builds of that branch.
Run only one default-branch capture at a time: uploads are serialized, but
Spectra does not verify Git ancestry or reject an older build that arrives
after a newer one. The included workflow cancels superseded runs.
The default branch comes from GitHub event metadata; there is no separate
default-branch setting in the project UI.

## Dogfooding bootstrap

1. Deploy Spectra as above, sign in, and create a project for this repository.
2. Set repository Actions secrets `SPECTRA_URL` (the reachable HTTPS origin)
   and `SPECTRA_TOKEN` (the project token). Configure the GitHub App if checks
   are desired, and bind the project to this repository in **Settings**.
3. Enable `.github/workflows/spectra.yml` and run it on the default branch to
   establish the initial baseline. It builds an isolated Spectra application
   with an in-memory PGlite database, captures its Storybook and configured
   pages, and uploads them to the deployed instance.
4. Subsequent default-branch and same-repository pull request builds use the
   same capture and review path. Review differences in the deployed instance.

The workflow deliberately skips fork pull requests because it uses repository
secrets. Only run secret-bearing workflows on trusted code: a workflow or build
script in a pull request can read secrets available to its job.

## Example for another repository

The following illustrates the capture step after checking out and starting the
application under test. Pin the Spectra checkout to a reviewed commit or
release, and use the same Node version for reproducible screenshots:

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
  with:
    persist-credentials: false
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
  with:
    repository: jojomatik/spectra
    ref: REPLACE_WITH_REVIEWED_COMMIT
    path: .spectra-client
    persist-credentials: false
- uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
  with:
    node-version: "26.15.0"
- run: yarn install --frozen-lockfile
- run: yarn --cwd .spectra-client install --frozen-lockfile
- run: .spectra-client/node_modules/.bin/playwright install --with-deps chromium
# Start the application at the baseUrl in spectra.yml here.
- run: .spectra-client/node_modules/.bin/tsx .spectra-client/capture/cli.ts
  env:
    SPECTRA_URL: ${{ secrets.SPECTRA_URL }}
    SPECTRA_TOKEN: ${{ secrets.SPECTRA_TOKEN }}
    GITHUB_DEFAULT_BRANCH: ${{ github.event.repository.default_branch }}
```

For Spectra's own protected pages, its workflow additionally sets
`SPECTRA_CAPTURE_USERNAME` and `SPECTRA_CAPTURE_PASSWORD` for its disposable
local application. These optional variables are specifically for Spectra
login, not general-purpose browser automation.

## Development

Use Node 26.13 or later and Yarn Classic: `yarn install --frozen-lockfile`,
`yarn dev`, `yarn lint`, `yarn build`, and `yarn build-storybook`. The server
initializes PGlite and applies its schema migrations automatically. For
`yarn test`, install Chromium with `yarn playwright install chromium` and run
`yarn test`; the tests use an in-memory PGlite database and need no database
service or configuration.

The template's Chromatic workflow and command are not used. Chromatic remains
a transitive dependency of the inherited `@jojomatik/nuxt-bundle`; replacing
that bundle would also replace the existing Nuxt design foundation.

## Dependency decisions

The following snapshot was checked in December 2026; issue and star counts
change. The packages avoid maintaining a browser, database engine, image
codec, parser, or comparison engine in this project.

- [Playwright](https://github.com/microsoft/playwright), Apache-2.0, ~103k
  stars, 38 open issues, active December 2026 releases. Chromium is the largest
  runtime dependency and is installed in CI, not needed by the web server.
- [pixelmatch](https://github.com/mapbox/pixelmatch), ISC, ~7k stars, 8 open
  issues, release 8.0.0 in October 2026 and recent commits. Its raw-pixel API
  is small (~37 KB unpacked).
- [pngjs](https://github.com/pngjs/pngjs), MIT, ~750 stars and 52 open issues,
  last release in 2023 and last repository push in 2024. It is a small pure-JS
  PNG codec (~650 KB unpacked), but its maintenance inactivity is a risk.
- [PGlite](https://github.com/electric-sql/pglite), Apache-2.0, embeds
  PostgreSQL in the application process and persists its data in the mounted
  volume; the server does not need a separate database service.
- [yaml](https://github.com/eemeli/yaml), ISC, ~1.7k stars, 58 open issues,
  and [Zod](https://github.com/colinhacks/zod), MIT, ~45k stars, 164 open
  issues, both active in 2026, provide parsing and schema validation.
- [tsx](https://github.com/privatenumber/tsx), MIT, ~12k stars, 129 open issues,
  active December 2026 releases, executes the TypeScript capture client in CI
  (~405 KB unpacked, excluding dependencies).

Pixelmatch produces the diff image; an additional exact RGBA check accounts for
transparent pixel and dimension changes that visual color comparison can miss.

The existing [blockcluster](https://github.com/jojomatik/blockcluster) project
was consulted for its authentication, session, API and migration patterns;
its AGPL code and visual design were not copied.
