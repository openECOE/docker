"""Listener de supervisord: si un proceso queda en FATAL (no consigue arrancar), deja una marca y para supervisord.

init.sh ve la marca y termina con código 1, así ECS da la tarea por fallida y la repone.
"""
import os
import signal
import sys

MARK = "/run/openecoe/fatal"


def main():
    while True:
        sys.stdout.write("READY\n")
        sys.stdout.flush()
        header = dict(x.split(":", 1) for x in sys.stdin.readline().split())
        payload = sys.stdin.read(int(header["len"]))
        fields = dict(x.split(":", 1) for x in payload.split())
        name = fields.get("processname", "?")
        sys.stderr.write("[openecoe] el proceso %s no arranca (FATAL): se para el contenedor\n" % name)
        sys.stderr.flush()
        with open(MARK, "w") as f:
            f.write(name)
        os.kill(os.getppid(), signal.SIGTERM)
        sys.stdout.write("RESULT 2\nOK")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
