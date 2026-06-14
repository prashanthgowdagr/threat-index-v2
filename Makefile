.PHONY: build up down logs ps test

build:
	docker compose build

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

ps:
	docker compose ps

# Smoke test the running stack via the frontend proxy.
test:
	curl -fsS -X POST http://localhost:8080/api/scans \
		-H 'Content-Type: application/json' \
		-d '{"url":"https://example.com"}' | head
