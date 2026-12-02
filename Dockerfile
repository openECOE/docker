# openECOE en una sola imagen: WebUI (estático), API, cronómetro y worker de trabajos, con nginx delante.
#
# Parte de la imagen del API (openecoe/api:<API_VERSION>, Python 3.15 sobre Debian 13) y le añade nginx,
# supervisord y la WebUI (openecoe/webui:<WEBUI_VERSION>). Sin root (uid 48): solo escucha en el 8443 con TLS
# (certificado autofirmado generado al arrancar) y funciona con --cap-drop ALL, no-new-privileges y el sistema de
# ficheros de solo lectura (escribe en /tmp y /run).
ARG API_VERSION=latest
ARG WEBUI_VERSION=latest

FROM openecoe/webui:${WEBUI_VERSION} AS webui

FROM openecoe/api:${API_VERSION}
ARG API_VERSION
ARG WEBUI_VERSION
ARG GIT_COMMIT="-"
ARG OPENECOE_VERSION=develop
USER root

# nginx (con los módulos realip, ssl y stub_status), openssl para el certificado y envsubst para el env.js de la WebUI.
COPY deploy/requirements-supervisor.txt /tmp/requirements-supervisor.txt
RUN apt-get update \
 && apt-get install -y --no-install-recommends nginx openssl gettext-base \
 && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled /etc/nginx/sites-available /etc/nginx/conf.d \
 && python -m venv /opt/supervisor \
 && /opt/supervisor/bin/pip install --no-cache-dir --disable-pip-version-check --require-hashes \
      -r /tmp/requirements-supervisor.txt \
 && /opt/supervisor/bin/pip uninstall -y pip \
 && rm /tmp/requirements-supervisor.txt

# WebUI: solo los ficheros estáticos. El env.js se genera al arrancar en /run/openecoe (init.d/30-webui).
COPY --from=webui /usr/share/nginx/html /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/supervisord.conf /etc/openecoe/supervisord.conf
COPY deploy/init.sh deploy/supervisor-fatal.py /usr/local/lib/openecoe/
COPY deploy/init.d/ /init.d/

# Todo de root y sin escritura para la aplicación; sin binarios setuid/setgid.
RUN rm -f /usr/share/nginx/html/assets/env.js \
 && chmod -R go-w /usr/share/nginx/html /etc/nginx /etc/openecoe /usr/local/lib/openecoe /init.d \
 && chmod 0755 /usr/local/lib/openecoe/init.sh /init.d/* \
 && ln -s /tmp/openecoe /run/openecoe \
 && install -d -o 48 -g 48 -m 0700 /var/lib/openecoe \
 && find / -xdev -type f -perm /6000 -exec chmod a-s {} + \
 && OS="$(grep '^PRETTY_NAME=' /etc/os-release | cut -d= -f2 | tr -d '"')" \
 && NGINX="$(nginx -v 2>&1 | cut -d/ -f2)" \
 && printf 'one-for-all builded %s [%s] -> %s -> openecoe-api:%s openecoe-webui:%s nginx-%s\n' \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$GIT_COMMIT" "$OS" "$API_VERSION" "$WEBUI_VERSION" "$NGINX" >> /etc/os-release

# Procesos del API (gunicorn, 4 hilos cada uno) e hilos del cronómetro (uno por conexión websocket).
# /var/lib/openecoe es el punto de montaje de los datos que tienen que sobrevivir a un reinicio (estado de los
# cronómetros y exportaciones: OPENECOE_CHRONO_DIR y OPENECOE_ARCHIVE_DIR). Sin las variables, todo va a /tmp.
ENV WEB_CONCURRENCY=4 \
    CHRONO_THREADS=100 \
    OPENECOE_VERSION=$OPENECOE_VERSION

USER 48:48
EXPOSE 8443
ENTRYPOINT ["/usr/local/lib/openecoe/init.sh"]
CMD ["/opt/supervisor/bin/supervisord", "-c", "/etc/openecoe/supervisord.conf"]
