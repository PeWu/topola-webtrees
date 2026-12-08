WEBTREES_VERSION ?= 2.2.6
PORT ?= 8080
BASE_URL ?= http://localhost:$(PORT)
DEV_COMPOSE = docker compose -p topola-webtrees-dev -f docker/docker-compose.yml

.PHONY: help dev dev-up dev-down dev-reset dev-logs test test-pinned test-latest

help:
	@echo "Development server:"
	@echo "  make dev          Start live webtrees dev server (foreground, http://localhost:$(PORT))"
	@echo "  make dev-up       Start dev server in the background"
	@echo "  make dev-down     Stop dev server"
	@echo "  make dev-reset    Wipe dev database and re-import sample.ged"
	@echo "  make dev-logs     Follow dev server logs"
	@echo ""
	@echo "Automated E2E tests:"
	@echo "  make test         Run E2E tests against pinned ($(WEBTREES_VERSION)) and latest webtrees"
	@echo "  make test-pinned  Run E2E tests against pinned webtrees $(WEBTREES_VERSION)"
	@echo "  make test-latest  Run E2E tests against latest webtrees"
	@echo ""
	@echo "Overrides: WEBTREES_VERSION=latest PORT=8080 BASE_URL=http://10.0.1.51:8080 make dev"

dev:
	WEBTREES_VERSION=$(WEBTREES_VERSION) PORT=$(PORT) BASE_URL=$(BASE_URL) $(DEV_COMPOSE) up

dev-up:
	WEBTREES_VERSION=$(WEBTREES_VERSION) PORT=$(PORT) BASE_URL=$(BASE_URL) $(DEV_COMPOSE) up -d --wait
	@echo "Dev server ready: $(BASE_URL)/tree/sample/topola/I1"

dev-down:
	$(DEV_COMPOSE) down

dev-reset:
	$(DEV_COMPOSE) down -v
	WEBTREES_VERSION=$(WEBTREES_VERSION) PORT=$(PORT) BASE_URL=$(BASE_URL) $(DEV_COMPOSE) up -d --wait
	@echo "Dev server reset and ready: $(BASE_URL)/tree/sample/topola/I1"

dev-logs:
	$(DEV_COMPOSE) logs -f

test:
	./tests/run.sh all

test-pinned:
	./tests/run.sh pinned

test-latest:
	./tests/run.sh latest
