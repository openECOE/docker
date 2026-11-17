#!/bin/bash
# Arranque: ejecuta /init.d/* en orden (se para en el primero que falle) y después el CMD (supervisord).

set -eu
trap 'echo "[openecoe] La inicialización ha fallado."' ERR

echo "[openecoe] starting (uid $(id -u))"
grep 'builded' /etc/os-release 2>/dev/null | sed 's/^/  /'

# /run/openecoe es un enlace a /tmp/openecoe: con el sistema de ficheros de solo lectura solo hace falta /tmp escribible.
install -d -m 0700 /tmp/openecoe /tmp/nginx "${OPENECOE_ARCHIVE_DIR:-/tmp/openecoe-archive}"
# --exit-on-error: se para en el primer init.d que falle (sin él, run-parts sigue con los demás).
run-parts --exit-on-error --report /init.d/
echo "[openecoe] started"

# El CMD no se lanza con exec: si un proceso queda en FATAL, supervisor-fatal.py deja la marca y para supervisord
# (que sale con 0); aquí se devuelve 1. SIGTERM y SIGINT se reenvían al CMD.
set +e
trap - ERR
MARK=/run/openecoe/fatal
rm -f "$MARK"
"$@" &
child=$!
trap 'kill -TERM "$child" 2>/dev/null' TERM INT
wait "$child"
rc=$?
# wait vuelve en cuanto llega una señal: se espera de nuevo hasta que el CMD termine de verdad.
while kill -0 "$child" 2>/dev/null; do
  wait "$child"
  rc=$?
done
if [ -f "$MARK" ]; then
  echo "[openecoe] parado porque el proceso $(cat "$MARK") no arranca"
  exit 1
fi
exit "$rc"
