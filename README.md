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

The application initializes its PGlite schema automatically. Compose mounts
the persistent `spectra-pglite` volume at `/app/.data/spectra`. The Docker
image uses digest-pinned Node images, builds on Debian and runs as the non-root
`node` user on Alpine; Chromium is only needed by the capture client, not the
server. Compose passes `SPECTRA_PUBLIC_ORIGIN` as both a build-time site URL
and the runtime `NUXT_SITE_URL`, so generated SEO metadata uses the deployed
origin for local and published images.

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

### Vercel feasibility

Nuxt supports deployment to Vercel through Nitro's Vercel preset
([Nuxt deployment guide](https://nuxt.com/deploy/vercel)), but the current
Spectra application is not suitable for durable Vercel serverless deployment.
PGlite stores its database in the local filesystem, which is not durable or
shared across function instances; in-memory mode also loses data.
The in-process GitHub check retry timer likewise cannot be relied on in
short-lived functions.

A future deployment would need a managed, persistent database and an explicit
migration of the PGlite data and Drizzle integration, including transactions,
roles and row-level security. It would also need a durable, concurrency-safe
replacement for the retry worker and validation of serverless compatibility.
Vercel Functions limit request and response bodies to
[4.5 MB](https://vercel.com/docs/functions/limitations), below Spectra's
25 MB upload limit. Supporting larger captures would require a redesigned
upload path, such as direct uploads to object storage, or lower limits.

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

## Administrator database viewer

Authenticated administrators can access the read-only viewer at
`/admin/database` in development. It exposes only allowlisted metadata columns,
not credentials, tokens, or screenshot image data. In production it is
disabled by default. For Compose deployments, set `NUXT_PUBLIC_DB_VIEWER=true`
in `.env`, then run `docker compose up -d app` to recreate the container with
the new setting. For other deployments, set the variable on the server and
restart it.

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

The capture client is a standalone npm package in `capture/`. Build a tarball
from a reviewed Spectra checkout, then install it in the tested project:

```sh
# In the Spectra checkout:
npm pack ./capture
# In the project to test (use the actual tarball path and version):
npm install --save-dev /path/to/jojomatik-spectra-capture-2.0.4-beta.3.tgz
npx playwright install --with-deps chromium
npx spectra-capture --config spectra.yml
```

The package requires Node 24 or newer. `npm pack` compiles the TypeScript
sources to JavaScript using the package's `prepack` TypeScript build; the
consumer does not need the Spectra source tree or a TypeScript runtime. Its
configuration path, Storybook build command and output directory are resolved
from the current working directory, not the package directory. Install the
same Playwright version and browser on CI for consistent screenshots.

Commit the consumer's package manifest and lockfile, and make the tarball
available to CI (or install a published copy of the package when available).
The following action runs the already installed local binary; it does not
install dependencies, browsers, or start the application. Pin the action to
a reviewed commit and use a consistent Node version:

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
  with:
    persist-credentials: false
- uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
  with:
    node-version: "26.15.0"
- run: npm ci
- run: npx playwright install --with-deps chromium
# Start the application at the baseUrl in spectra.yml here.
- uses: jojomatik/spectra@REPLACE_WITH_REVIEWED_COMMIT
  with:
    url: ${{ secrets.SPECTRA_URL }}
    token: ${{ secrets.SPECTRA_TOKEN }}
    # Optional: config: custom.yml
    # Optional: working-directory: path/to/project
```

For a subdirectory, install the package in that directory and set
`working-directory`; `config` is relative to that directory. The action passes
its inputs as environment variables rather than interpolating them into shell
commands. GitHub event metadata supplies the default branch. Avoid exposing
secrets to untrusted pull requests or build scripts.

For Spectra's own protected pages, its workflow additionally sets
`SPECTRA_CAPTURE_USERNAME` and `SPECTRA_CAPTURE_PASSWORD` for its disposable
local application. These optional variables are specifically for Spectra
login, not general-purpose browser automation.

## Development

Use Node 26.15 or later and Yarn Classic: `yarn install --frozen-lockfile`,
`yarn dev`, `yarn lint`, `yarn build`, and `yarn build-storybook`. The server
initializes PGlite and applies the Drizzle migrations in `/drizzle`
automatically. Run `yarn build:capture` to compile the standalone capture
package. For
For the browser-backed capture test in `yarn test:unit`, install Chromium with
`yarn playwright install chromium`. Tests use an in-memory PGlite database and
need no database service or configuration. Vitest runs Node and Nuxt projects;
coverage is written to the single `coverage/lcov.info` file. `yarn db:check`
verifies migrations and `yarn test:release-notes` validates release metadata.
Storybook stories under
`stories/` document representative password-input and build-table states; use
`yarn storybook` to inspect them locally. `yarn test:capture-package` packs and
installs the standalone CLI in a separate consumer, then exercises a real
browser capture; it needs network access for npm dependencies and an installed
Chromium. CI also starts the built Docker image, checks the rendered page, and
repeats the smoke test after a container restart; no Chromatic token is used.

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
  active December 2026 releases, loads the TypeScript capture client from its
  package launcher. Node deliberately rejects direct execution of TypeScript
  files under `node_modules`, so the tiny launcher remains `.mjs`.

Pixelmatch produces the diff image; an additional exact RGBA check accounts for
transparent pixel and dimension changes that visual color comparison can miss.

The existing [blockcluster](https://github.com/jojomatik/blockcluster) project
was consulted for its authentication, session, API and migration patterns;
its AGPL code and visual design were not copied.
