# Local webtrees Docker environment & E2E tests

Zero-setup Docker Compose environment for developing and testing `topola-webtrees` in a live webtrees installation. Only Docker is required.

## Development server

From the repository root:

```bash
make dev-up      # start in background and wait until ready
make dev         # or run in foreground
```

Then open:
- **Topola chart (no login required):** http://localhost:8080/tree/sample/topola/I1
- **Webtrees home:** http://localhost:8080/ (admin login: `admin` / `admin123`)

Override port, host URL, or webtrees version as needed:

```bash
BASE_URL=http://10.0.1.51:8080 make dev-up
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
make test         # run against both pinned (2.2.6) and latest webtrees
make test-pinned  # pinned webtrees 2.2.6 only
make test-latest  # latest webtrees only
```

*(Without `make`: run `./tests/run.sh`, `./tests/run.sh pinned`, `./tests/run.sh latest`, or `./tests/run.sh <tag>`.)*

## What the bootstrap does

On first start (~20s while webtrees runs initial SQLite migrations), `docker/entrypoint.py` automatically:

1. Runs the webtrees setup wizard (SQLite, admin `admin` / `admin123`).
2. Copies sample portraits (`alice.jpg`, `robert.jpg`) and document (`census.jpg`) into `data/media/`.
3. Creates a `sample` family tree and imports `sample.ged` (15 individuals across 4 generations, rooted at `I1`).
4. Sets `sample` as the default public tree (`HIDE_LIVE_PEOPLE=0`, `PEDIGREE_ROOT_ID=I1`).
5. Enables `_topola-webtrees_` in `wt_module`.
6. Mounts `module.php`, `src/`, and `resources/` read-only into `modules_v4/topola-webtrees/` with `opcache.revalidate_freq=0` for instant reload on local edits.
