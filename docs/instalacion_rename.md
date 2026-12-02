# Instalación y ejecución definitiva de AutoSpa

Esta guía describe cómo levantar el proyecto desde cero en Windows con PowerShell.

AutoSpa puede ejecutarse de dos formas:

1. **Sin Docker:** Node.js, npm y MySQL se ejecutan directamente en la computadora.
2. **Con Docker Compose:** se pueden ejecutar solo MySQL y npm local, o toda la aplicación dentro de contenedores.

La aplicación usa:

- React 19 y Vite 8 en el frontend.
- Node.js 24.22.1 y Express 5 en el backend.
- Sequelize y Umzug para MySQL y migraciones.
- MySQL 8.0.16 o posterior. MariaDB no está admitido.
- Docker Compose opcional para MySQL y/o la aplicación completa.

No publicar contraseñas, `SESSION_SECRET`, archivos de sesión ni respaldos reales.

## 1. Obtener el proyecto

Requisitos para una copia Git:

- Git.
- Docker Desktop en cualquier modalidad que utilice Docker Compose.
- Node.js 24.22.1 y npm 11.19.1 solo para la ejecución sin Docker o con Docker limitado a MySQL.
- Una cuenta de usuario con permisos para crear bases o un administrador que prepare una base.

Comprobar las herramientas instaladas:

```powershell
git --version
node --version
npm --version
docker --version
docker compose version
```

Clonar y entrar al proyecto:

```powershell
git clone https://github.com/2026-II-Senati/Grupo-4-AutoSpa.git
cd Grupo-4-AutoSpa
git switch develop
git pull --ff-only origin develop
git rev-parse HEAD
```

El último comando permite registrar exactamente qué revisión se utilizó.

> Trabaja siempre con una rama o una revisión conocida. No usar `develop` como si fuera el último código publicado si se está validando otra rama o Pull Request.

## 2. Elegir una modalidad

| Modalidad | Necesita Node/npm local | Necesita MySQL local | Acceso principal |
| --- | --- | --- | --- |
| Desarrollo con dos procesos npm | Sí | Sí, o MySQL mediante Compose | `http://localhost:3000` |
| Backend y frontend integrados con npm | Sí | Sí, o MySQL mediante Compose | `http://localhost:3001` |
| Solo MySQL con Docker + backend/frontend npm | Sí | No | `http://localhost:3000` o `3001` |
| Aplicación completa en Docker Compose | No | No | `http://localhost:8080` |

Los puertos locales de Docker pueden cambiarse desde el archivo `.env` de la raíz.

## 3. Instalación sin Docker

Esta modalidad necesita un servidor MySQL 8.0.16 o posterior ejecutándose en la computadora.

### 3.1 Instalar dependencias

Desde la raíz:

```powershell
npm --prefix backend ci
npm --prefix frontend ci
```

No instalar paquetes nuevos salvo que una tarea de desarrollo lo requiera.

### 3.2 Configurar el backend

Crear `backend/.env` solo si todavía no existe:

```powershell
if (-not (Test-Path -LiteralPath backend/.env)) {
    Copy-Item -LiteralPath backend/.env.example -Destination backend/.env
}
```

Editar `backend/.env`:

```dotenv
PORT=3001
SESSION_SECRET=reemplaza_por_un_secreto_aleatorio_de_al_menos_32_caracteres
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=autospa
DB_USER=autospa_app
DB_PASSWORD=cambia_esta_contrasena
DB_LOGGING=false
```

Variables:

- `PORT`: puerto HTTP del backend.
- `SESSION_SECRET`: secreto aleatorio de al menos 32 caracteres.
- `DB_HOST` y `DB_PORT`: servidor y puerto MySQL.
- `DB_NAME`: base exclusiva del proyecto.
- `DB_USER` y `DB_PASSWORD`: usuario de aplicación, nunca `root`.
- `DB_LOGGING=true` muestra SQL; mantenerlo en `false` durante uso normal.

No sobrescribir un archivo `.env` que contenga datos válidos. Las variables ya definidas en la sesión de PowerShell tienen prioridad sobre el archivo.

Generar un secreto de ejemplo:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### 3.3 Crear un usuario MySQL

El usuario recomendado necesita permisos únicamente sobre la base del proyecto.

Ejemplo como administrador en MySQL:

```sql
CREATE USER IF NOT EXISTS 'autospa_app'@'localhost'
IDENTIFIED BY 'cambia_esta_contrasena';

CREATE DATABASE IF NOT EXISTS autospa
CHARACTER SET utf8mb4
COLLATE utf8mb4_0900_ai_ci;

GRANT ALL PRIVILEGES ON autospa.* TO 'autospa_app'@'localhost';
FLUSH PRIVILEGES;
```

Si MySQL funciona mediante `127.0.0.1`, también puede ser necesario `autospa_app`@`127.0.0.1` o `%`, según la configuración de MySQL. No concedas permisos globales ni uses `root` desde el backend.

Si el usuario no tiene permiso para crear bases, pide al administrador que cree `DB_NAME` y luego otorga los privilegios sobre ese nombre.

### 3.4 Crear y preparar la base

Desde `backend/`:

```powershell
cd backend
npm run db:create
npm run db:check
npm run db:migrate
npm run db:seed
npm run db:status
cd ..
```

Comportamiento:

- `db:create` crea la base definida por `DB_NAME`.
- `db:check` verifica la conexión y la versión.
- `db:migrate` registra y aplica las migraciones pendientes.
- `db:seed` carga los datos iniciales.
- `db:status` muestra las migraciones y seeders aplicados y pendientes.

En una instalación limpia deben quedar registrados seis migraciones y dos seeders. Las migraciones nuevas incluyen la preparación de datos de llegada para Machine Learning, pero no integran ni entrenan modelos.

Los seeders cargan cinco servicios:

| ID | Servicio | Estado |
| --- | --- | --- |
| 1 | Lavado básico | Activo |
| 2 | Lavado premium | Activo |
| 3 | Encerado | Activo |
| 4 | Lavado de motor | Inactivo |
| 5 | Aspirado express | Inactivo |

No modificar los identificadores ni cambiar el catálogo como parte de una instalación.

### 3.5 Crear una cuenta del personal

Con las migraciones aplicadas y desde `backend/`:

```powershell
$securePassword = Read-Host "Contraseña local" -AsSecureString
$env:AUTOSPA_USER_NAME = Read-Host "Nombre"
$env:AUTOSPA_USER_EMAIL = Read-Host "Correo"
$env:AUTOSPA_USER_PASSWORD = (New-Object System.Net.NetworkCredential("", $securePassword)).Password

try {
    npm run user:create
} finally {
    Remove-Item Env:AUTOSPA_USER_NAME, Env:AUTOSPA_USER_EMAIL, Env:AUTOSPA_USER_PASSWORD -ErrorAction SilentlyContinue
    Remove-Variable securePassword -ErrorAction SilentlyContinue
}

cd ..
```

El correo se normaliza a minúsculas y la contraseña se guarda como hash scrypt. No se crea una cuenta pública desde el frontend.

### 3.6 Levantar frontend y backend por separado

Terminal 1:

```powershell
cd backend
npm start
```

Terminal 2:

```powershell
cd frontend
$env:VITE_USE_MOCK_API = "false"
npm run dev
```

Abrir:

- Interfaz: `http://localhost:3000`
- API y salud: `http://localhost:3001/api/health`

Vite usa el puerto 3000 y envía las rutas `/api` al backend en 3001.

### 3.7 Levantar backend e interfaz desde Express

Con dependencias y la base preparadas:

```powershell
cd backend
$env:VITE_USE_MOCK_API = "false"
npm run start:app
```

El comando:

1. Compila el frontend.
2. Sirve `frontend/dist` desde Express.
3. Expone la interfaz y `/api` en el mismo origen.

Abrir `http://localhost:3001`.

No usar `npm run preview` como modo integrado: previsualiza el frontend en el puerto 3000, pero no agrega el proxy `/api` configurado para Vite.

### 3.8 Detener el modo local

Presiona `Ctrl+C` en cada terminal abierta con `npm start`, `npm run dev` o `npm run start:app`.

## 4. Docker Compose con MySQL solamente

Esta modalidad mantiene Node.js y npm en la computadora, pero reemplaza MySQL local por un contenedor.

### 4.1 Crear el entorno de Compose

Desde la raíz:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Editar `.env`:

```dotenv
MYSQL_PORT=3307
APP_PORT=8080
MYSQL_DATABASE=autospa
MYSQL_USER=autospa_app
MYSQL_PASSWORD=cambia_esta_contrasena
MYSQL_ROOT_PASSWORD=cambia_esta_contrasena_root
```

Levantar solo MySQL:

```powershell
docker compose up -d mysql
docker compose ps
docker compose logs mysql
```

La imagen usa MySQL 8.4.9 y publica el puerto `127.0.0.1:3307` de forma predeterminada.

### 4.2 Conectar el backend local

Crear `backend/.env` si no existe y configurarlo:

```dotenv
PORT=3001
SESSION_SECRET=reemplaza_por_un_secreto_aleatorio_de_al_menos_32_caracteres
DB_HOST=127.0.0.1
DB_PORT=3307
DB_NAME=autospa
DB_USER=autospa_app
DB_PASSWORD=la_misma_contrasena_de_MYSQL_PASSWORD
DB_LOGGING=false
```

Los valores deben coincidir con el `.env` de la raíz. No usar `root` como usuario de la aplicación.

Preparar la base:

```powershell
npm --prefix backend run db:check
npm --prefix backend run db:migrate
npm --prefix backend run db:seed
npm --prefix backend run db:status
```

Levantar frontend y backend:

```powershell
cd backend
npm start
```

En otra terminal:

```powershell
cd frontend
$env:VITE_USE_MOCK_API = "false"
npm run dev
```

### 4.3 Detener MySQL

```powershell
docker compose stop mysql
docker compose start mysql
docker compose down
```

`docker compose down` conserva el volumen con nombre. `docker compose down -v` elimina el volumen y todos los datos.

## 5. Docker Compose con aplicación completa

Esta modalidad no necesita Node.js, npm ni MySQL instalados en la computadora. Solo necesita Docker Desktop iniciado.

También contiene el servicio `ml`, que ejecuta la API FastAPI del modelo en la red interna de Compose.

El contenedor `app` se conecta mediante `ML_API_URL=http://ml:8001`. El puerto 8001 no se publica al host.

Docker Compose construye una imagen que:

- Instala las dependencias de backend y frontend.
- Compila React.
- Ejecuta Express como usuario `node`.
- Sirve React y `/api` desde `http://localhost:8080`.
- Conecta la aplicación al contenedor `mysql` en el puerto interno 3306.

### 5.1 Preparación inicial

Desde la raíz:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Editar `.env` y reemplazar todas las contraseñas de ejemplo:

```dotenv
MYSQL_PORT=3307
APP_PORT=8080
MYSQL_DATABASE=autospa
MYSQL_USER=autospa_app
MYSQL_PASSWORD=cambia_esta_contrasena
MYSQL_ROOT_PASSWORD=cambia_esta_contrasena_root
SESSION_ALLOW_LOCAL_HTTP=true
```

Crear `.env.app` en la raíz solo si no existe:

```powershell
if (-not (Test-Path -LiteralPath .env.app)) {
    Set-Content -LiteralPath .env.app -Encoding UTF8 -Value "SESSION_SECRET=REEMPLAZAR_CON_32_O_MAS_CARACTERES"
}
```

Reemplazar el valor por un secreto generado sin depender de Node.js local:

```powershell
docker run --rm node:24.22.1-bookworm-slim node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Contenido mínimo:

```dotenv
SESSION_SECRET=secreto_generado_localmente
```

`NODE_ENV`, `PORT`, la conexión MySQL, `TZ` y `SESSION_ALLOW_LOCAL_HTTP` los proporciona Compose.

### 5.2 Construir y levantar

```powershell
docker compose up -d --build
docker compose ps
docker compose logs app
docker compose logs mysql
docker compose logs ml
```

El servicio `mysql` debe estar `healthy` antes de que `app` complete su arranque.

No ejecutar automáticamente migraciones al levantar: deben ejecutarse una vez y después de cambios en las migraciones.

### 5.3 Aplicar migraciones y datos iniciales

```powershell
docker compose run --rm app npm run db:check
docker compose run --rm app npm run db:migrate
docker compose run --rm app npm run db:seed
docker compose run --rm app npm run db:status
```

Comandos opcionales:

- `db:seed` carga los datos de demostración.
- `db:migrate:undo` revierte la última migración.
- `db:seed:undo` retira los seeders.
- `db:reset` elimina migraciones, recrea tablas y recarga datos. Solo para bases locales prescindibles.

No ejecutar `db:reset` ni `down -v` sobre datos que deban conservarse.

### 5.4 Crear el usuario dentro de Docker

Generar un usuario con variables temporales en PowerShell:

```powershell
$securePassword = Read-Host "Contraseña local" -AsSecureString
$password = (New-Object System.Net.NetworkCredential("", $securePassword)).Password

docker compose run --rm `
  -e "AUTOSPA_USER_NAME=Administrador" `
  -e "AUTOSPA_USER_EMAIL=admin@autospa.local" `
  -e "AUTOSPA_USER_PASSWORD=$password" `
  app node scripts/create-user.js

Remove-Variable password
Remove-Variable securePassword
```

Cambiar el nombre y correo por datos locales. La contraseña no se almacena en el repositorio.

### 5.5 Abrir la aplicación

Abrir `http://localhost:8080`, o el puerto definido por `APP_PORT`.

Iniciar sesión con la cuenta creada. La interfaz también usa la API real desde el mismo contenedor.

Comprobaciones básicas:

```powershell
curl.exe -i http://localhost:8080/api/health
curl.exe -i http://localhost:8080/api/services
```

`GET /api/services` es público. `POST /api/orders`, `GET /api/orders` y los cambios de estado requieren sesión.

### 5.6 Uso habitual

```powershell
docker compose ps
docker compose up -d
docker compose logs -f app
docker compose logs mysql
docker compose stop
docker compose start
docker compose down
```

- `stop` conserva contenedores y datos.
- `start` vuelve a iniciar contenedores existentes.
- `down` elimina contenedores y red; conserva el volumen.
- `down -v` elimina los datos. No ejecutarlo como reparación.

## 6. Actualizaciones y reconstrucciones

Tras descargar código nuevo:

```powershell
git pull --ff-only
```

Sin Docker:

```powershell
npm --prefix backend ci
npm --prefix frontend ci
cd backend
npm run db:check
npm run db:migrate
npm run db:status
cd ..
npm --prefix frontend run build
cd backend
npm start
```

Con Docker completo:

```powershell
docker compose up -d --build app
docker compose run --rm app npm run db:check
docker compose run --rm app npm run db:migrate
docker compose run --rm app npm run db:status
```

La aplicación dentro de Docker contiene una copia del código y debe reconstruirse después de cambios en frontend o backend.

## 7. Datos de demostración y modo mock

La aplicación usa la API real por defecto.

En Vite local puede activarse la demostración solo con una variable:

```powershell
$env:VITE_USE_MOCK_API = "true"
npm run dev
```

Para volver a la API real:

```powershell
$env:VITE_USE_MOCK_API = "false"
npm run dev
```

Al compilar React:

```powershell
$env:VITE_USE_MOCK_API = "false"
npm --prefix frontend run build
```

Docker usa siempre `VITE_USE_MOCK_API=false` en el `Dockerfile`.

El modo demostración guarda órdenes en `localStorage` y no usa MySQL. No reemplaza una validación con la API real.

## 8. Comprobación básica desde cero

### 8.1 Salud del sistema

Sin Docker, backend npm:

```powershell
curl.exe -i http://localhost:3001/api/health
curl.exe -i http://localhost:3001/api/services
```

Con Docker completo:

```powershell
curl.exe -i http://localhost:8080/api/health
curl.exe -i http://localhost:8080/api/services
```

La respuesta de salud debe ser HTTP 200.

### 8.2 Inicio de sesión

Desde npm local o Docker, mantén una cookie en una carpeta temporal:

```powershell
curl.exe -i -c cookies.txt -H "Content-Type: application/json" `
  -d '{"email":"admin@autospa.local","password":"contraseña-local"}' `
  http://localhost:3001/api/auth/login
```

En Docker reemplaza el origen por `http://localhost:8080`.

Consultar la sesión y las órdenes:

```powershell
curl.exe -i -b cookies.txt http://localhost:3001/api/auth/me
curl.exe -i -b cookies.txt http://localhost:3001/api/orders
```

Eliminar la cookie cuando termine:

```powershell
Remove-Item -LiteralPath cookies.txt -ErrorAction SilentlyContinue
```

### 8.3 Recorrido mínimo

Con una cuenta activa:

1. Iniciar sesión.
2. Registrar una orden con un servicio activo.
3. Confirmar que aparece en estado `waiting`.
4. Iniciar el lavado.
5. Confirmar el estado `washing`.
6. Marcar como listo.
7. Confirmar el estado `ready`.
8. Marcar como entregado.
9. Confirmar que desaparece del listado de órdenes activas.
10. Recargar y verificar que los datos almacenados persistieron.

Las reglas actuales permiten como máximo dos vehículos en `washing` y atienden primero la primera orden `waiting`.

## 9. Persistencia y mantenimiento de datos

Sin Docker, MySQL conserva los datos en su almacenamiento local. Detener el backend no elimina registros.

Con Docker:

- El volumen `mysql-data` conserva bases y tablas.
- Detener o reiniciar contenedores no elimina datos.
- `docker compose down` elimina contenedores y red, no el volumen.
- `docker compose down -v` elimina el volumen y todos los datos.

Para una base nueva en Docker:

```powershell
docker compose down -v
docker compose up -d --build
docker compose run --rm app npm run db:migrate
docker compose run --rm app npm run db:seed
```

Solo ejecutar estos comandos si la pérdida de todos los datos locales fue aceptada.

## 10. Copias locales

No incluir respaldos con datos reales dentro de Git.

Sin Docker:

```powershell
mysqldump -h 127.0.0.1 -P 3306 -u autospa_app -p autospa > respaldo-autospa.sql
```

Con MySQL de Docker:

```powershell
docker compose exec mysql mysqldump -uautospa_app -p autospa > respaldo-autospa.sql
```

PowerShell solicitará la contraseña según el modo utilizado.

## 11. Solución de problemas

| Problema | Acción |
| --- | --- |
| `Faltan variables de entorno` | Crear `backend/.env` desde `.env.example`. |
| `ECONNREFUSED` | Verificar que MySQL esté iniciado y que host/puerto sean correctos. |
| Usuario o contraseña incorrectos | Revisar `DB_USER`, `DB_PASSWORD` o las variables `MYSQL_*`; no usar `root`. |
| Base inexistente | Ejecutar `npm run db:create` en modo local o verificar `MYSQL_DATABASE` en Docker. |
| Puerto ocupado | Cambiar `PORT`, `MYSQL_PORT` o `APP_PORT` según el proceso. |
| Docker no responde | Iniciar Docker Desktop y esperar `Engine running`. |
| MySQL no está `healthy` | Revisar `docker compose logs mysql` y reiniciar el contenedor. |
| App se reinicia | Revisar `docker compose logs app`; normalmente es MySQL, credenciales o `SESSION_SECRET`. |
| Sesión no persiste por HTTP | Confirmar `SESSION_ALLOW_LOCAL_HTTP=true` en el Compose local. |
| No aparece React | Reconstruir con `npm --prefix frontend run build` o `docker compose up -d --build app`. |
| Aparece modo demostración | Verificar `VITE_USE_MOCK_API=false` y reconstruir después de cambiarlo. |
| Migración ya aplicada pero falta una tabla | Revisar `db:status` y no ejecutar `db:reset` automáticamente. Usar una base nueva o diagnosticar el estado real. |
| Archivos `.env` o cookies aparecen para Git | Nunca agregarlos. Confirmar con `git status` y retirar secretos antes de subir cambios. |

## 12. Comandos que destruyen datos

Usar solo con autorización y una base local prescindible:

- `npm run db:reset`
- `docker compose down -v`
- Retirar manualmente el volumen de MySQL.
- Restaurar sobre una base con datos reales sin respaldo.

Antes de ejecutar alguno:

1. Confirmar `DB_NAME` o `MYSQL_DATABASE`.
2. Crear un respaldo.
3. Confirmar que los datos pueden perderse.
4. Registrar qué usuario y equipo ejecuta la operación.
