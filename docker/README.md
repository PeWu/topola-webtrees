# Local webtrees Docker environment & E2E tests

Docker Compose environment for developing and testing `topola-webtrees` in a live webtrees installation. Docker is required to run webtrees and Playwright; Node.js/npm is additionally required to build the bundled viewer (`make viewer`).

## Development server

From the repository root:

```bash
make viewer      # optional: build pinned topola-viewer into resources/viewer/ (bundle mode)
make dev-up      # start in background and wait until ready
make dev         # or run in foreground
```

When `resources/viewer/index.html` exists, the addon runs in **bundle** mode (serving Topola Viewer locally). Run `make viewer-clean` to remove `resources/viewer/` and switch back to **live** mode (`pewu.github.io`).

To build the bundle from a local sibling `topola-viewer` checkout:

```bash
TOPOLA_VIEWER_DIR=../topola-viewer make viewer
```

Then open:
- **Topola chart (no login required):** http://localhost:8080/tree/sample/topola/I1
- **Webtrees home:** http://localhost:8080/ (admin login: `admin` / `admin123`)

Override port, host URL, URL rewriting, or webtrees version as needed:

```bash
BASE_URL=http://10.0.1.51:8080 make dev-up
PRETTY_URLS=FALSE make dev-up
WEBTREES_VERSION=latest make dev-up
```

Other handy commands:

```bash
make dev-logs    # follow PHP / Apache logs
make dev-down    # stop the dev server
make dev-reset   # wipe SQLite DB and re-import sample.ged
```

*(Without `make`: run `docker compose -f docker/docker-compose.yml up -d --wait`.)*

## Automated E2E tests

Runs Playwright tests against an isolated, ephemeral webtrees container (never conflicts with a running dev server):

```bash
make test         # run bundle + live against pinned (2.2.6) and latest webtrees
make test-bundle  # bundle mode against pinned webtrees 2.2.6
make test-live    # live mode against pinned webtrees 2.2.6
make test-ugly    # bundle mode with PRETTY_URLS=FALSE against pinned webtrees 2.2.6
make test-pinned  # bundle + live against pinned webtrees 2.2.6
make test-latest  # bundle + live against latest webtrees
```

*(Without `make`: run `./tests/run.sh`, `VIEWER_MODE=bundle ./tests/run.sh pinned`, `VIEWER_MODE=live ./tests/run.sh pinned`, or `VIEWER_MODE=bundle PRETTY_URLS=FALSE ./tests/run.sh pinned`.)*

## What the bootstrap does

On first start (~20s while webtrees runs initial SQLite migrations), `docker/entrypoint.py` automatically:

1. Runs the webtrees setup wizard (SQLite, admin `admin` / `admin123`).
2. Copies sample portraits (`alice.jpg`, `robert.jpg`) and document (`census.jpg`) into `data/media/`.
3. Creates a `sample` family tree and imports `sample.ged` (15 individuals across 4 generations, rooted at `I1`).
4. Sets `sample` as the default public tree (`HIDE_LIVE_PEOPLE=0`, `PEDIGREE_ROOT_ID=I1`).
5. Enables `_topola-webtrees_` in `wt_module`.
6. Mounts `module.php`, `src/`, and `resources/` read-only into `modules_v4/topola-webtrees/` with `opcache.revalidate_freq=0` for instant reload on local edits.
