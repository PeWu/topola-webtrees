WEBTREES_VERSION ?= 2.2.6
PORT ?= 8080
BASE_URL ?= http://localhost:$(PORT)
PRETTY_URLS ?= TRUE
DEV_COMPOSE = docker compose -p topola-webtrees-dev -f docker/docker-compose.yml

.PHONY: help viewer viewer-clean dev dev-up dev-down dev-reset dev-logs test test-bundle test-live test-ugly test-pinned test-latest

help:
	@echo "Bundled viewer:"
	@echo "  make viewer       Build pinned topola-viewer into resources/viewer/ (bundle mode)"
	@echo "  make viewer-clean Remove resources/viewer/ (switches dev server to live mode)"
	@echo ""
	@echo "Development server:"
	@echo "  make dev          Start live webtrees dev server (foreground, http://localhost:$(PORT))"
	@echo "  make dev-up       Start dev server in the background"
	@echo "  make dev-down     Stop dev server"
	@echo "  make dev-reset    Wipe dev database and re-import sample.ged"
	@echo "  make dev-logs     Follow dev server logs"
	@echo ""
	@echo "Automated E2E tests:"
	@echo "  make test         Run E2E tests (bundle + live) against pinned ($(WEBTREES_VERSION)) and latest webtrees"
	@echo "  make test-bundle  Run bundle-mode E2E tests against pinned webtrees $(WEBTREES_VERSION)"
	@echo "  make test-live    Run live-mode E2E tests against pinned webtrees $(WEBTREES_VERSION)"
	@echo "  make test-ugly    Run bundle-mode E2E tests with PRETTY_URLS=FALSE"
	@echo "  make test-pinned  Run E2E tests (bundle + live) against pinned webtrees $(WEBTREES_VERSION)"
	@echo "  make test-latest  Run E2E tests (bundle + live) against latest webtrees"
	@echo ""
	@echo "Overrides: WEBTREES_VERSION=latest PORT=8080 PRETTY_URLS=FALSE TOPOLA_VIEWER_DIR=../topola-viewer"

viewer:
	./scripts/build-viewer.sh

viewer-clean:
	rm -rf resources/viewer .cache/viewer-built-ref

dev:
	WEBTREES_VERSION=$(WEBTREES_VERSION) PORT=$(PORT) BASE_URL=$(BASE_URL) PRETTY_URLS=$(PRETTY_URLS) $(DEV_COMPOSE) up

dev-up:
	WEBTREES_VERSION=$(WEBTREES_VERSION) PORT=$(PORT) BASE_URL=$(BASE_URL) PRETTY_URLS=$(PRETTY_URLS) $(DEV_COMPOSE) up -d --wait
	@echo "Dev server ready: $(BASE_URL)/tree/sample/topola/I1"

dev-down:
	$(DEV_COMPOSE) down

dev-reset:
	$(DEV_COMPOSE) down -v
	WEBTREES_VERSION=$(WEBTREES_VERSION) PORT=$(PORT) BASE_URL=$(BASE_URL) PRETTY_URLS=$(PRETTY_URLS) $(DEV_COMPOSE) up -d --wait
	@echo "Dev server reset and ready: $(BASE_URL)/tree/sample/topola/I1"

dev-logs:
	$(DEV_COMPOSE) logs -f

test:
	VIEWER_MODE=both ./tests/run.sh all

test-bundle:
	VIEWER_MODE=bundle ./tests/run.sh pinned

test-live:
	VIEWER_MODE=live ./tests/run.sh pinned

test-ugly:
	VIEWER_MODE=bundle PRETTY_URLS=FALSE ./tests/run.sh pinned

test-pinned:
	VIEWER_MODE=both ./tests/run.sh pinned

test-latest:
	VIEWER_MODE=both ./tests/run.sh latest
