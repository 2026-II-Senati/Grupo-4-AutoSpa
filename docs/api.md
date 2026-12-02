# Contrato inicial de la API de AutoSpa

## 1. Convenciones compartidas

- Base local del backend: `http://localhost:3001`. React usa rutas relativas `/api/...` mediante el proxy de Vite.
- Solicitudes y respuestas JSON, UTF-8. POST exige `Content-Type: application/json`.
- Nombres camelCase; IDs como enteros positivos; importes PEN como strings con dos decimales; fechas ISO 8601 UTC.
- Éxito: `{"data": ...}`. Error: `{"error":{"code":"...","message":"...","details":[]}}`.
- details siempre es una lista de objetos field/message; vacía cuando el error no corresponde a un campo.
- La interfaz decide el comportamiento por HTTP y code; message se muestra al usuario.
- Las consultas devuelven todos los registros del alcance inicial, sin paginación ni filtros opcionales. No truncar silenciosamente. Paginación e historial se añadirán mediante otro contrato.
- El personal inicia sesión mediante una cookie de sesión `HttpOnly`. Los detalles y ejemplos están en [Autenticación](modulos/autenticacion.md).
- `GET /api/health` conserva su respuesta actual HTTP 200: `{"message":"Backend de AutoSpa disponible"}`, sin envolver en data.

## 2. GET /api/services

Devuelve únicamente servicios activos, ordenados por id ASC. No recibe cuerpo ni parámetros.
HTTP 200:

```json
{
  "data": [
    {
      "id": 1,
      "name": "Lavado básico",
      "description": "Lavado exterior",
      "price": "20.00"
    }
  ]
}
```

Campos: id integer; name string; description string o null; price string decimal.
Sin servicios: HTTP 200, `{"data":[]}`. Los inactivos no aparecen; no hace falta exponer isActive en esta consulta.
Los ejemplos son ficticios y no afirman que esos servicios existan en el repositorio.

## 3. Autenticación

Las rutas `POST /api/auth/login`, `GET /api/auth/me` y `POST /api/auth/logout` administran la sesión del personal. Login devuelve `data` con `id`, `name` y `email`, y establece una cookie `HttpOnly`. `/me` requiere sesión; logout responde `{"data":null}` y la cierra. Los contratos, errores y comandos para usar cookie jar se describen en [docs/modulos/autenticacion.md](modulos/autenticacion.md).

`GET /api/orders`, `POST /api/orders` y `PATCH /api/orders/:id/status` requieren una sesión válida. Sin sesión responden HTTP 401. `GET /api/services` es público.

## 4. POST /api/orders

Crea una visita con un único servicio. Solicitud:

```http
POST /api/orders
Content-Type: application/json
```

```json
{
  "plate": "abc-123",
  "customerName": "Juan Pérez",
  "customerPhone": "+51987654321",
  "serviceId": 1
}
```

| Campo         | Tipo JSON     | Obligatorio | Regla                                                            |
| ------------- | ------------- | ----------- | ---------------------------------------------------------------- |
| plate         | string        | Sí          | Formato y normalización del modelo; salida ABC123                |
| customerName  | string        | Sí          | Trim, 1–100 caracteres                                           |
| customerPhone | string o null | No          | Omitido/vacío = null; signo + opcional y 7–15 dígitos            |
| serviceId     | number entero | Sí          | 1–4294967295; servicio existente y activo; no aceptar string "1" |

El cuerpo debe ser un objeto JSON, no array ni null. Rechazar campos desconocidos con 422. En particular no aceptar id, status, serviceName, servicePrice ni fechas: los calcula el servidor. No aceptar varios servicios.

Se aplica primero la validación del cuerpo; luego se comprueba el servicio; después se inserta con garantía de placa única activa. Si hay varios problemas de campos, devolverlos en details. Si el servicio no está disponible y la placa también está ocupada, prevalece SERVICE_UNAVAILABLE.

HTTP 201, después de COMMIT:

```json
{
  "data": {
    "id": 42,
    "plate": "ABC123",
    "customerName": "Juan Pérez",
    "customerPhone": "+51987654321",
    "serviceId": 1,
    "serviceName": "Lavado básico",
    "servicePrice": "20.00",
    "predictedTotalReadyMin": "65.50",
    "status": "waiting",
    "createdAt": "2026-10-25T18:30:00.000Z",
    "updatedAt": "2026-10-25T18:30:00.000Z"
  }
}
```

HTTP 201 es la señal de éxito; la interfaz puede mostrar “Orden registrada correctamente.”. No requiere otro campo message.
No se define GET por ID en este sprint ni se anuncia una URL de recurso inexistente.

El objeto de orden de esta respuesta es exactamente el mismo utilizado por GET /api/orders.
customerPhone puede ser null; el resto de los campos del objeto no son nulos.
Los precios y nombres corresponden a lo conservado en la orden aunque el catálogo cambie.
`predictedTotalReadyMin` es un string decimal o null. La predicción se calcula después de confirmar el registro usando los conteos históricos de esa orden y no bloquea su creación si el servicio ML no está disponible.

## 5. GET /api/orders

Devuelve únicamente órdenes activas: waiting, washing y ready. Orden estable por created_at ASC y, ante empate, id ASC (atención de la más antigua primero). No recibe cuerpo ni parámetros.
Requiere sesión autenticada; sin ella devuelve HTTP 401.
HTTP 200:

```json
{
  "data": [
    {
      "id": 42,
      "plate": "ABC123",
      "customerName": "Juan Pérez",
      "customerPhone": "+51987654321",
      "serviceId": 1,
      "serviceName": "Lavado básico",
      "servicePrice": "20.00",
      "status": "waiting",
      "createdAt": "2026-10-25T18:30:00.000Z",
      "updatedAt": "2026-10-25T18:30:00.000Z"
    }
  ]
}
```

Sin órdenes activas: HTTP 200, `{"data":[]}`. delivered y cancelled permanecen guardadas, pero no se devuelven aquí.
Etiquetas: waiting = En espera; washing = En lavado; ready = Listo para entregar.
### 5.1. PATCH /api/orders/:id/status

Envía JSON con `expectedStatus` (el estado mostrado por el cliente) y `status` (el destino). Se permiten `waiting → washing → ready → delivered` y `waiting → cancelled`. Para cancelar se exige `reason` de 1 a 255 caracteres tras recortar espacios exteriores. Para el resto de acciones se omite `reason`.

La respuesta HTTP 200 contiene `{ "data": { ... } }` con la misma representación de orden que POST y GET, incluidos `createdAt` y `updatedAt` UTC. El estado, la actualización de la orden y su evento de auditoría se guardan en una transacción. El autor procede de la sesión. La consulta de historial pertenece a otro módulo. Consulta el [contrato de seguimiento y auditoría](modulos/ordenes-historial.md).

## 6. Errores

| HTTP | code                    | message exacto                                                      | Cuándo                                                               |
| ---- | ----------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 400  | INVALID_JSON            | El cuerpo de la solicitud no contiene JSON válido.                  | JSON mal formado                                                     |
| 401  | AUTHENTICATION_REQUIRED | Inicia sesión para continuar.                                     | Sesión ausente, vencida o usuario inactivo                           |
| 415  | UNSUPPORTED_MEDIA_TYPE  | Usa Content-Type: application/json.                                 | POST con otro tipo de contenido o sin él                             |
| 422  | VALIDATION_ERROR        | Revisa los datos de la orden.                                       | Campos ausentes, tipos, formato, longitud o propiedades desconocidas |
| 422  | SERVICE_UNAVAILABLE     | El servicio seleccionado no está disponible.                        | serviceId válido en formato, pero inexistente o inactivo             |
| 409  | ACTIVE_ORDER_EXISTS     | La placa ya tiene una orden activa.                                 | Conflicto del índice único de placa activa                           |
| 404  | ORDER_NOT_FOUND        | La orden no existe.                                                 | PATCH con ID válido que no corresponde a una orden                  |
| 409  | ORDER_STATUS_CONFLICT  | El estado actual de la orden no coincide con expectedStatus.        | El estado cambió desde la consulta                                  |
| 409  | INVALID_STATUS_TRANSITION | La transición solicitada no está permitida.                      | El estado coincide, pero el destino no está permitido               |
| 409  | WASHING_CAPACITY_REACHED | No hay puestos de lavado disponibles. Espera a que finalice un lavado. | Se intentó iniciar un lavado con dos órdenes activas en ese estado |
| 409  | ORDER_NOT_NEXT_IN_QUEUE | Debes atender primero la orden que llegó antes. | Se intentó iniciar una orden que no es la primera waiting |
| 503  | TEMPORARILY_UNAVAILABLE | El servicio no está disponible temporalmente. Inténtalo nuevamente. | BD inaccesible o conflicto transitorio no recuperado                 |
| 500  | INTERNAL_ERROR          | No se pudo completar la operación. Inténtalo nuevamente.            | Fallo inesperado                                                     |

GET puede devolver 500 o 503. Los errores del parser de Express deben convertirse al contrato; no devolver HTML ni trazas SQL.
Para un POST con Content-Type JSON y cuerpo vacío, devolver 422 VALIDATION_ERROR con field body.

Ejemplo HTTP 422:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Revisa los datos de la orden.",
    "details": [
      {
        "field": "plate",
        "message": "Ingresa una placa válida de seis caracteres."
      },
      { "field": "customerName", "message": "Ingresa el nombre del cliente." }
    ]
  }
}
```

Mensajes de campo acordados:

| field / condición                                 | message                                                        |
| ------------------------------------------------- | -------------------------------------------------------------- |
| body no es objeto o está ausente                  | Envía un objeto JSON con los datos de la orden.                |
| plate ausente, tipo incorrecto o formato inválido | Ingresa una placa válida de seis caracteres.                   |
| customerName ausente, vacío o tipo incorrecto     | Ingresa el nombre del cliente.                                 |
| customerName demasiado largo                      | El nombre del cliente admite hasta 100 caracteres.             |
| customerPhone inválido                            | Ingresa un teléfono de 7 a 15 dígitos, con + inicial opcional. |
| serviceId inválido o ausente                      | Selecciona un servicio válido.                                 |
| propiedad desconocida                             | Este campo no está permitido.                                  |

Para SERVICE_UNAVAILABLE: details contiene `{"field":"serviceId","message":"El servicio seleccionado no está disponible."}`.
Para ACTIVE_ORDER_EXISTS: details contiene `{"field":"plate","message":"La placa ya tiene una orden activa."}`.
Para 400, 415, 500 y 503: details es [].
Ante VALIDATION_ERROR, ordenar detalles por nombre de campo ASC para mantener resultados reproducibles.

Ejemplo HTTP 409:

```json
{
  "error": {
    "code": "ACTIVE_ORDER_EXISTS",
    "message": "La placa ya tiene una orden activa.",
    "details": [
      { "field": "plate", "message": "La placa ya tiene una orden activa." }
    ]
  }
}
```

Un fallo de red sin respuesta HTTP no tiene este JSON; React muestra “No se pudo conectar con el backend. Verifica que esté disponible.” y conserva los datos ingresados.
Deshabilitar el botón durante el envío evita dobles clics; la garantía ante concurrencia está en MySQL. No se promete idempotencia de POST: si se pierde una respuesta, consultar las órdenes antes de reenviar automáticamente.

## 7. POST /api/orders/predict

Consulta la estimación del modelo sin crear ni modificar órdenes. Requiere una sesión autenticada.

```json
{
  "serviceId": 1
}
```

Solo se aceptan los servicios activos 1, 2 y 3. El backend obtiene la hora y el día en `America/Lima`, así como los conteos actuales de órdenes `waiting` y `washing`, y prepara las cinco variables esperadas por FastAPI:

- `service_id`
- `day_of_week`
- `hour_of_day`
- `waiting_orders_at_arrival`
- `washing_orders_at_arrival`

Respuesta HTTP 200:

```json
{
  "data": {
    "estimatedMinutes": 65,
    "referenceDate": "2026-12-02T14:35:00.000Z",
    "unit": "minutes"
  }
}
```

Si el modelo no responde en 10 segundos, falla o devuelve una predicción inválida, se responde HTTP 503 con `ML_PREDICTION_UNAVAILABLE` y un mensaje comprensible. El cálculo no es obligatorio para registrar una orden.

## 8. Integración y comprobaciones previstas

| Caso                                                           | Resultado esperado                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| Consultas sin datos                                            | 200 y data []                                                |
| Catálogo con activo e inactivo                                 | Solo aparece el activo                                       |
| Creación válida y posterior GET                                | 201; mismo id y datos; visible después de recargar           |
| Sin placa / serviceId string / status enviado                  | 422 VALIDATION_ERROR; no se inserta                          |
| JSON mal formado                                               | 400 INVALID_JSON                                             |
| Servicio inexistente o inactivo                                | 422 SERVICE_UNAVAILABLE                                      |
| Placas abc-123 y ABC123, con primera activa                    | Primera 201; segunda 409                                     |
| Dos POST simultáneos de la misma placa libre y servicio activo | Exactamente un 201 y un 409; una fila nueva                  |
| Cambio de precio/nombre en catálogo de prueba                  | Orden conserva serviceName y servicePrice originales         |
| Orden delivered/cancelled preparada en BD de prueba            | No aparece en GET; permite nueva visita de esa placa         |
| Backend apagado / BD inaccesible                               | Error de red en React / HTTP 503 si Express sigue disponible |
