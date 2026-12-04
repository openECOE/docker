#!/usr/bin/env bash
# Entorno desechable de la batería e2e (proyecto de compose «openecoe-e2e»).
#   entorno.sh arrancar   genera .env.entorno si no existe, levanta y espera a que responda
#   entorno.sh parar      baja y borra los volúmenes
#   entorno.sh limpio     arranca, ejecuta toda la batería y para (aunque falle)
set -euo pipefail
cd "$(dirname "$0")/.."
FICHERO=.env.entorno
COMPOSE=(docker compose -f docker-compose.yml --env-file "$FICHERO")

generar() {
  [ -f "$FICHERO" ] && return 0
  command -v openssl >/dev/null || { echo "error: falta openssl" >&2; exit 1; }
  ( umask 077
    {
      echo "E2E_PUERTO=8445"
      echo "E2E_ADMIN_EMAIL=admin-e2e@openecoe.test"
      for v in E2E_ADMIN_PASSWORD OPENECOE_SECRET OPENECOE_DB_PASSWORD MYSQL_ROOT_PASSWORD; do
        echo "$v=$(openssl rand -hex 24)"
      done
    } > "$FICHERO" )
  echo "$FICHERO creado con valores aleatorios"
}

cargar() { set -a; . "./$FICHERO"; set +a; }

arrancar() {
  generar; cargar
  "${COMPOSE[@]}" up -d
  local url="https://localhost:${E2E_PUERTO:-8445}"
  echo "Esperando a $url/backend/status/ ..."
  for _ in $(seq 1 90); do
    if curl -ksf -o /dev/null "$url/backend/status/"; then echo "Entorno listo en $url"; return 0; fi
    sleep 2
  done
  echo "error: el entorno no responde tras 180 s" >&2
  "${COMPOSE[@]}" logs --tail 40 openecoe >&2 || true
  return 1
}

parar() {
  generar; cargar
  "${COMPOSE[@]}" down -v --remove-orphans
}

limpio() {
  local rc=0
  arrancar || rc=$?
  if [ "$rc" -eq 0 ]; then
    # El entorno desechable manda sobre cualquier .env (dotenv no pisa variables ya definidas).
    # (cargar ya ha exportado E2E_ADMIN_EMAIL y E2E_ADMIN_PASSWORD del entorno desechable.)
    E2E_BASE_URL="https://localhost:${E2E_PUERTO:-8445}" npx playwright test || rc=$?
  fi
  parar || true
  return "$rc"
}

case "${1:-}" in
  arrancar) arrancar ;;
  parar) parar ;;
  limpio) limpio ;;
  *) echo "uso: $0 arrancar|parar|limpio" >&2; exit 2 ;;
esac
