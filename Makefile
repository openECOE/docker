.PHONY: env build up down logs

# Crea .env con valores aleatorios si no existe (nunca sobrescribe uno existente).
# Se escribe en un fichero temporal con umask 077 y solo se mueve a .env si todo ha ido bien.
env:
	@set -e; \
	if [ -f .env ]; then echo ".env ya existe; no se modifica"; exit 0; fi; \
	umask 077; \
	tmp=$$(mktemp .env.tmp.XXXXXX); \
	trap 'rm -f "$$tmp"' EXIT; \
	cp .env.example "$$tmp"; \
	for v in PASSWORD OPENECOE_SECRET OPENECOE_DB_PASSWORD MYSQL_ROOT_PASSWORD; do \
	  val=$$(openssl rand -hex 24) || val=""; \
	  if [ -z "$$val" ]; then echo "error: openssl no ha generado valor para $$v; no se crea .env" >&2; exit 1; fi; \
	  sed -i "s|^$$v=cambiar-esto$$|$$v=$$val|" "$$tmp"; \
	done; \
	if grep -q 'cambiar-esto' "$$tmp"; then \
	  echo "error: queda un marcador cambiar-esto en $$(grep 'cambiar-esto' "$$tmp" | head -n 1 | cut -d= -f1); no se crea .env" >&2; exit 1; \
	fi; \
	mv "$$tmp" .env; \
	chmod 600 .env; \
	echo ".env creado con valores aleatorios"
build:
	docker compose up --build -d --remove-orphans
up:
	docker compose up -d
down:
	docker compose down
logs:
	docker compose logs -f
