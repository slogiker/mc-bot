# mc-bot Makefile: shortcuts for testing & development

.PHONY: test test-python test-watch build up down logs restart clean

# ──────────────────────────────────
# Automated Testing
# ──────────────────────────────────

## Run Node.js Vitest test suite
test:
	npm test

## Run TypeScript type check
typecheck:
	npm run typecheck

## Run Vitest in watch mode
test-watch:
	npm run test:watch

## Run legacy Python pytest tests inside Docker
test-python:
	docker compose -f tests/infra/docker-compose.test.yml up --build --abort-on-container-exit
	docker compose -f tests/infra/docker-compose.test.yml down --rmi local --volumes

# ──────────────────────────────────
# Production & Development Containers
# ──────────────────────────────────

## Build the production Docker image
build:
	docker compose build

## Start the bot in Docker (production)
up:
	docker compose up -d --build

## Stop the bot
down:
	docker compose down

## Restart the bot
restart:
	docker compose restart

## View live logs (Ctrl+C to stop)
logs:
	docker compose logs -f --tail=50

## Stop and remove ALL containers, images, and volumes (careful!)
clean:
	docker compose down --rmi local --volumes
	docker compose -f tests/infra/docker-compose.test.yml down --rmi local --volumes 2>/dev/null || true
