.PHONY: env build up down logs

env:
	@if [ -f .env ]; then echo ".env ya existe; no se modifica"; else \
	  cp .env.example .env; \
	  for v in PASSWORD OPENECOE_SECRET OPENECOE_DB_PASSWORD MYSQL_ROOT_PASSWORD; do \
	    sed -i "s|^$$v=cambiar-esto$$|$$v=$$(openssl rand -hex 24)|" .env; \
	  done; \
	  echo ".env creado con valores aleatorios"; fi
build:
	docker compose up --build -d --remove-orphans
up:
	docker compose up -d
down:
	docker compose down
logs:
	docker compose logs -f
