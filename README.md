# Imagen oficial Docker openECOE

Servidor funcional openECOE [disponible en Docker Hub](https://hub.docker.com/r/openecoe/one-for-all)

Esta imagen esta diseñada para proporcionar un servicio con todos los componentes del proyecto openECOE unificados.

![openECOE](/img/openECOE.png)


## Requisitos

Para iniciar los servicios de este repositorio, necesitarás tener Docker y Docker Compose instalados en tu máquina.

También hace uso de los siguientes servicios:

- Base de datos [MySQL](https://www.mysql.com/) o [MariaDB](https://mariadb.org/) para la persistencia de datos
- Servidor [Redis](https://redis.com/) para la gestión de trabajos en segundo plano

## Como usar esta imagen

Para ejecutar la aplicación, sigue los siguientes pasos:

1. Ejecuta el siguiente comando para iniciar la aplicación utilizando Docker Compose:

```
docker-compose up
```

Este comando iniciará los servicios definidos en el archivo docker-compose.yml (Redis, MySQL y la aplicación OpenECOE) en contenedores separados. También mapeará el puerto 8081 de tu máquina al puerto 8443 (HTTPS) de la aplicación.


2. Abre un navegador web y accede a la dirección `https://localhost:8081` para ver la aplicación en funcionamiento (el certificado es autofirmado: el navegador avisará la primera vez)

> Puedes acceder con las siguientes credenciales:
> - Usuario: ecoe@umh.es
> - Contraseña: Kui0chee

3. Para detener la aplicación, presiona `Ctrl+C` en la terminal donde se está ejecutando el comando `docker-compose up`. Esto detendrá los contenedores de la aplicación.

### Ejemplo [docker-compose.yml](/docker-compose.yml)

Este fichero de docker compose crea los contenedores necesarios para poner en funcionamiento la openECOE con una configuración básica.

El fichero se utiliza de referencia y se debe adaptar según las necesidades.

```yml
version: '3'
services:
  redis:
    image: redis:latest
    ports:
      - "6379:6379"
  db:
    image: mysql:latest
    ports:
      - "3306:3306"
    environment:
      MYSQL_ROOT_PASSWORD: openecoe_1234
      MYSQL_DATABASE: openECOE
      MYSQL_USER: openecoe
      MYSQL_PASSWORD: openecoe_pass
    cap_add:
      - SYS_NICE
    healthcheck:
      test: "mysqladmin ping -p$$MYSQL_ROOT_PASSWORD"
      timeout: 5s
      retries: 3
  openecoe:
    build: 
      context: .
      dockerfile: Dockerfile
    image: openecoe/one-for-all:latest
    ports:
      - 8081:8443
    environment:
      OPENECOE_SECRET: eiQuain4_aelohKa3_giGh6Fai_reeTh6Ai_Aegeic6l_ekuigo0M_aeph6Qua_uuZaac5n
      OPENECOE_DB_HOST: db
      OPENECOE_DB_PORT: 3306
      OPENECOE_DB_USER: openecoe
      OPENECOE_DB_PASSWORD: openecoe_pass
      OPENECOE_DB_NAME: openECOE
      OPENECOE_REDIS_HOST: redis
      OPENECOE_REDIS_PORT: 6379
      OPENECOE_REDIS_DB: 0
      
      # Usuario por defecto creado la primera vez
      EMAIL: ecoe@umh.es
      PASSWORD: Kui0chee
      FIRSTNAME: Open
      SURNAME: ECOE
      ORGANIZATION: UMH
      ALEMBIC_UPGRADE: DO

      # Configuración debug
      DEBUG: "False"

      # Estado de los cronómetros y exportaciones en un volumen, para que sobrevivan a un reinicio
      OPENECOE_CHRONO_DIR: /var/lib/openecoe/chrono
      OPENECOE_ARCHIVE_DIR: /var/lib/openecoe/archive
    # La imagen funciona sin root, sin capacidades y con el sistema de ficheros de solo lectura.
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: ["/tmp:mode=1777"]
    volumes:
      - datos:/var/lib/openecoe
    depends_on:
      redis:
        condition: service_started
      db:
        condition: service_healthy
```

## Cómo es la imagen

- Parte de la imagen del API (`openecoe/api`, Python 3.15 sobre Debian 13) y le añade nginx, supervisord y la WebUI
  (`openecoe/webui`).
- **Sin root:** todo corre con el uid 48. Funciona con `--cap-drop ALL`, `--security-opt no-new-privileges` y el
  sistema de ficheros de solo lectura, si `/tmp` es escribible (por ejemplo, un `tmpfs`, como en el
  `docker-compose.yml`). `/run/openecoe` es un enlace a `/tmp/openecoe`.
- **Solo HTTPS, en el 8443**, con un certificado autofirmado que se genera en cada arranque (la clave no va en la
  imagen). El API, el cronómetro y las estadísticas de nginx solo escuchan dentro del contenedor.
- **Procesos supervisados** (supervisord): nginx, API (gunicorn), cronómetro (gunicorn, websocket en `/socket.io`) y
  worker de trabajos (RQ). Si uno se cae, se vuelve a arrancar; si no consigue arrancar, el contenedor termina con
  error. Los logs salen por la salida estándar.
- **Arranque** (`deploy/init.d`): comprueba las variables obligatorias, genera el certificado y la configuración de la
  WebUI, aplica las migraciones y, la primera vez, crea la organización y el usuario administrador.
- Estadísticas de nginx (`stub_status`) en `http://127.0.0.1:8099/nginx_status`, para la monitorización.
- `/etc/os-release` lleva una línea `one-for-all builded <fecha> [<commit>] ...` (y otra del API) con las versiones.

## Persistencia

Hay dos cosas que tienen que sobrevivir a un reinicio del contenedor:

- **Estado de los cronómetros** (`OPENECOE_CHRONO_DIR`): la configuración de cada ECOE cargada y, cada segundo, el
  estado de cada ronda y cronómetro (minuto, segundo, pausa). Al arrancar se recupera y siguen donde estaban.
- **Exportaciones e informes** (`OPENECOE_ARCHIVE_DIR`): los ficheros que generan los trabajos en segundo plano y que
  se descargan después.

Sin las variables, van a `/tmp` y se pierden al reiniciar. Para conservarlos, monta un volumen persistente en
`/var/lib/openecoe` (ya existe en la imagen, del uid 48) y define:

```
OPENECOE_CHRONO_DIR=/var/lib/openecoe/chrono
OPENECOE_ARCHIVE_DIR=/var/lib/openecoe/archive
```

Los subdirectorios se crean al arrancar; si no se pueden crear o escribir (por ejemplo, porque falta el volumen), el
contenedor no arranca. `/tmp` tiene que seguir siendo un `tmpfs`: ahí están los sockets de los procesos, los
temporales de nginx y la caché de fontconfig, que no deben ir a un sistema de ficheros en red.

En ECS (Fargate), con EFS:

- Un *access point* por entorno, con usuario POSIX `48:48` y directorio raíz con propietario `48:48` y permisos
  `0700`.
- En la definición de la tarea:

  ```json
  "volumes": [{
    "name": "datos",
    "efsVolumeConfiguration": {
      "fileSystemId": "fs-xxxxxxxx",
      "transitEncryption": "ENABLED",
      "authorizationConfig": { "accessPointId": "fsap-xxxxxxxx", "iam": "ENABLED" }
    }
  }]
  ```

  y en el contenedor `"mountPoints": [{ "sourceVolume": "datos", "containerPath": "/var/lib/openecoe" }]` y las dos
  variables. El rol de la tarea necesita `elasticfilesystem:ClientMount` y `elasticfilesystem:ClientWrite` sobre el
  sistema de ficheros.
- **Una sola tarea a la vez:** el estado de los cronómetros también está en memoria y dos tareas con el mismo volumen
  correrían las mismas rondas por duplicado. En el servicio, `desiredCount` 1 y, en el despliegue,
  `minimumHealthyPercent` 0 y `maximumPercent` 100: la tarea vieja se para antes de arrancar la nueva (unos segundos
  sin cronómetro; después sigue donde estaba).

## Configuración

La aplicación se configura mediante variables de entorno. Puedes modificar estas variables para ajustar la configuración de la aplicación.

Las siguientes variables de entorno están definidas en el archivo docker-compose.yml
### General
- `OPENECOE_SECRET` (**obligatoria**, al menos 32 caracteres): clave para firmar las cookies de sesión.
- `OPENECOE_DB_HOST`: el nombre del host de la base de datos MySQL.
- `OPENECOE_DB_PORT`: el puerto de la base de datos MySQL.
- `OPENECOE_DB_USER`: el nombre de usuario para acceder a la base de datos MySQL.
- `OPENECOE_DB_PASSWORD`: la contraseña para acceder a la base de datos MySQL.
- `OPENECOE_DB_NAME`: el nombre de la base de datos MySQL que utiliza la aplicación.
- `OPENECOE_REDIS_HOST`: el nombre del host de Redis.
- `OPENECOE_REDIS_PORT`: el puerto de Redis.
- `OPENECOE_REDIS_DB`: la base de datos de Redis que utiliza la aplicación.
- `OPENECOE_DB_PARAMS`: parámetros de la conexión a MySQL en la URL; por ejemplo, para RDS con TLS,
  `?ssl_ca=/app/api/certs/global-bundle.pem`.
- `OPENECOE_REDIS_USER`, `OPENECOE_REDIS_PASSWORD` y `OPENECOE_REDIS_TLS` (`True` o `False`): acceso a Redis.
- `BACKEND_URL`: URL del API para la WebUI. Vacía (por defecto), la WebUI usa el mismo dominio.
- `WEB_CONCURRENCY` (4): procesos del API. `CHRONO_THREADS` (100): hilos del cronómetro, uno por conexión websocket.
- `OPENECOE_CHRONO_DIR` y `OPENECOE_ARCHIVE_DIR`: directorios del estado de los cronómetros y de las exportaciones
  (ver [Persistencia](#persistencia)). Sin ellas, `/tmp` y `/tmp/openecoe-archive`.

Son obligatorias `OPENECOE_DB_HOST`, `OPENECOE_DB_NAME`, `OPENECOE_DB_USER`, `OPENECOE_DB_PASSWORD`,
`OPENECOE_REDIS_HOST` y `OPENECOE_SECRET`: sin ellas el contenedor no arranca.
### Creación Usuario Inicial
- `EMAIL`: el correo electrónico del usuario por defecto creado la primera vez que se inicia la aplicación.
- `PASSWORD`: la contraseña del usuario por defecto creado la primera vez que se inicia la aplicación.
- `FIRSTNAME`: el nombre del usuario por defecto creado la primera vez que se inicia la aplicación.
- `SURNAME`: el apellido del usuario por defecto creado la primera vez que se inicia la aplicación.
- `ORGANIZATION`: la organización del usuario por defecto creado la primera vez que se inicia la aplicación.
- `ALEMBIC_UPGRADE`: con `DO` (por defecto) se aplican las migraciones de la base de datos al arrancar.

Sin `ORGANIZATION`, `EMAIL` y `PASSWORD` no se crea el usuario inicial. La contraseña no se escribe en el log.
### Depuración
- `DEBUG`: una marca utilizada para activar o desactivar el modo de depuración.
- Los logs van siempre a la salida estándar (`LOG_TO_STDOUT` no tiene efecto en esta imagen).

## Docker Hub

Esta imagen está [disponible en Docker Hub](https://hub.docker.com/r/openecoe/one-for-all). Puedes ejecutar la aplicación utilizando el siguiente comando:
```
docker-compose pull && docker-compose up
```

Esto descargará la imagen de Docker del repositorio de Docker Hub y ejecutará la aplicación utilizando Docker Compose.

## Contribución

Si deseas contribuir a este proyecto, por favor envía un pull request con tus cambios.

## Licencia

Este proyecto está bajo la licencia GNU GPLv3. Consulta el archivo [LICENSE](/LICENSE) para más detalles.

Para colaborar, consulta [CONTRIBUTING.md](CONTRIBUTING.md); para publicar versiones, [RELEASING.md](RELEASING.md).
