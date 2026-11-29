# Modelo de datos de AutoSpa — diseño completo y etapas de implementación



## 1. Alcance definido e implementación

MySQL es el motor confirmado y Sequelize el acceso a datos implementado. El código actual tiene conexión, migraciones y modelos de services/orders/users, registro y consultas API, autenticación de personal y formulario/listado React. La auditoría de órdenes tiene diseño para una entrega posterior. La validación ejecutada se mantiene en [comprobaciones.md](comprobaciones.md).

El diseño comprende cuatro entidades: `users`, `services`, `orders` y `order_status_changes`. Una orden pertenece a un servicio y un servicio puede aparecer en muchas órdenes. Cada visita genera una orden nueva. Los datos de cliente y vehículo se conservan en la orden; el alcance actual no requiere catálogos independientes de clientes o vehículos.

| Entidad o ampliación | Diseño en este documento | Implementación |
|---|---|---|
| services | Completo | Tabla/modelo y consulta de activos implementados; administración posterior |
| orders: datos de visita y servicio | Completo | Tabla/modelo, POST y consulta de activas implementados |
| users | Completo | Tabla/modelo y autenticación de personal implementados |
| orders.created_by_user_id | Definido | Etapa posterior de órdenes |
| order_status_changes | Completo | Etapa de seguimiento, después de autenticación |

“Completo” se refiere al alcance conocido del proyecto. El contrato HTTP del sprint sigue descrito en api.md; las operaciones futuras requieren su propio contrato.

Datos mínimos vigentes según [api.md](api.md): placa y nombre del cliente obligatorios; teléfono opcional. No se solicita DNI, marca, modelo ni color. Cliente y teléfono son datos de esa visita, no identificadores únicos. Formatos, longitudes y obligatoriedad ya están definidos en el contrato y aplicados por el validador actual.

Base de compatibilidad vigente: MySQL 8.0.16 o posterior, InnoDB y `utf8mb4`, exigida por la comprobación de conexión. Las restricciones CHECK deben aplicarse efectivamente. La versión ejecutada y su evidencia se registran en la guía de comprobaciones.

## 2. Convenciones

- Tablas y columnas en inglés y snake_case; API en camelCase.
- Identificadores `INT UNSIGNED AUTO_INCREMENT`, positivos; JSON los representa como números enteros.
- Importes en soles (PEN), `DECIMAL(10,2)`: entre 0.01 y 99999999.99. Nunca FLOAT. La API devuelve cadenas con dos decimales.
- Fechas `DATETIME(3)`, almacenadas en UTC; aplicación y conexión configuradas en UTC. La API devuelve ISO 8601 con `Z`. Criterio de presentación: hora de Lima cuando la interfaz muestre fechas; la lista actual no las muestra.
- `created_at` y `updated_at` se asignan en el servidor; Sequelize debe mapearlos explícitamente y actualizarlos. El navegador no los envía.
- Los campos NOT NULL no admiten cadenas vacías cuando representan nombres o placa.

## 3. Tabla services

| Columna | Tipo MySQL | Obligatorio | Clave / valor / regla |
|---|---|---|---|
| id | INT UNSIGNED | Sí | PK, AUTO_INCREMENT |
| name | VARCHAR(100) | Sí | Nombre recortado, 1–100 caracteres |
| description | VARCHAR(255) | No | NULL si se omite o queda vacía |
| price | DECIMAL(10,2) | Sí | CHECK (price > 0) |
| is_active | BOOLEAN | Sí | DEFAULT TRUE; CHECK (is_active IN (0,1)) |
| created_at | DATETIME(3) | Sí | Creación en UTC |
| updated_at | DATETIME(3) | Sí | Última modificación en UTC |

No se exige nombre único: el identificador distingue servicios. Se desactivan para retirarlos de nuevas órdenes. No se eliminan servicios referenciados por órdenes.

## 4. Tabla orders

| Columna | Tipo MySQL | Obligatorio | Clave / valor / regla |
|---|---|---|---|
| id | INT UNSIGNED | Sí | PK, AUTO_INCREMENT |
| plate | VARCHAR(6), ASCII, ascii_bin | Sí | Normalizada; CHECK de formato |
| customer_name | VARCHAR(100) | Sí | Recortado, 1–100 caracteres |
| customer_phone | VARCHAR(16) | No | NULL si se omite o está vacío; formato indicado abajo |
| service_id | INT UNSIGNED | Sí | FK a services.id; ON DELETE RESTRICT, ON UPDATE RESTRICT |
| service_name | VARCHAR(100) | Sí | Copia del nombre del servicio al crear |
| service_price | DECIMAL(10,2) | Sí | Copia del precio al crear; CHECK (service_price > 0) |
| waiting_orders_at_arrival | INT UNSIGNED | No | Conteo histórico de órdenes waiting inmediatamente antes del registro; NULL en órdenes anteriores |
| washing_orders_at_arrival | INT UNSIGNED | No | Conteo histórico de órdenes washing inmediatamente antes del registro; NULL en órdenes anteriores |
| status | VARCHAR(20), ASCII, ascii_bin | Sí | DEFAULT 'waiting'; CHECK de valores permitidos |
| created_at | DATETIME(3) | Sí | Fecha de ingreso en UTC |
| updated_at | DATETIME(3) | Sí | Última modificación en UTC |
| active_plate | VARCHAR(6), ASCII, ascii_bin, generada STORED | Calculado | Placa para estados activos; NULL para finales |
| created_by_user_id | INT UNSIGNED | No para registros anteriores; obligatorio en nuevas creaciones autenticadas | Columna futura; FK a users.id, ON DELETE RESTRICT, ON UPDATE RESTRICT |

Índices: PK `id`; FK/index `service_id`; índice `(status, created_at, id)`; UNIQUE `uq_orders_active_plate(active_plate)`. Al incorporar usuarios, añadir índice y FK sobre `created_by_user_id`.

`created_by_user_id` identifica a quien registra la visita; no identifica al cliente ni al último usuario que cambió su estado. No se añade en el sprint actual. Su incorporación y el tratamiento de órdenes anteriores se describen en la sección 10.

No existe una restricción única global sobre `plate`: impediría visitas posteriores. Tampoco se modifica retrospectivamente `service_name` o `service_price` al editar el catálogo. Las respuestas de órdenes utilizan estas copias, no el precio actual del servicio.

Las columnas `waiting_orders_at_arrival` y `washing_orders_at_arrival` se capturan dentro de la transacción de registro, contando únicamente órdenes existentes con esos estados antes del INSERT. No reciben valores del cliente y no se actualizan después. Las órdenes anteriores conservan NULL. El almacenamiento sigue en UTC y las variables temporales funcionales usan `America/Lima`; la conversión de `hour_of_day` y `day_of_week` queda centralizada en el backend.

`day_of_week` utiliza la codificación: lunes 0, martes 1, miércoles 2, jueves 3, viernes 4, sábado 5 y domingo 6. `hour_of_day` es un entero de 0 a 23. Ambas variables se calculan desde `orders.created_at` en la zona horaria `America/Lima`, sin cambiar el almacenamiento UTC ni agregar columnas históricas.

## 5. Validación y normalización

### Placa

Alcance vigente del contrato: placas ordinarias de seis caracteres; formatos especiales quedan fuera de este sprint. Es una política del proyecto, no una afirmación sobre todos los formatos legales de Perú.

1. Exigir string; recortar espacios exteriores y convertir a mayúsculas.
2. Admitir seis caracteres contiguos o un único guion entre el tercero y cuarto: expresión de entrada `^[A-Z0-9]{3}-?[0-9]{3}$`.
3. Retirar ese guion y guardar seis caracteres. No quitar arbitrariamente símbolos o espacios interiores.
4. Validar la forma persistida con `^[A-Z0-9]{3}[0-9]{3}$`.

Ejemplos: `" abc-123 "` y `"ABC123"` se guardan como `ABC123`; `"AB C123"`, `"ABC--123"` y `"ABC12"` se rechazan. La API siempre devuelve la forma sin guion.

### Cliente y teléfono

Nombre: string, trim, 1–100 caracteres Unicode; no exigir dos apellidos ni limitarlo a letras ASCII.
Teléfono: opcional; trim; vacío u omitido se convierte en NULL. Si se informa, debe cumplir `^\+?[0-9]{7,15}$`, sin espacios, guiones ni paréntesis. Se conserva como string para no perder prefijos o ceros. NULL explícito se acepta para este campo.
El backend valida todo aunque React también lo haga; no truncar valores largos silenciosamente.

## 6. Estados y unicidad de placa activa

| Código persistido / API | Etiqueta en pantalla | ¿Activa? |
|---|---|---|
| waiting | En espera | Sí |
| washing | En lavado | Sí |
| ready | Listo para entregar | Sí |
| delivered | Entregado | No |
| cancelled | Cancelado | No |

Toda creación comienza en `waiting`. Este sprint no expone cambios de estado ni cancelación. Se reserva `cancelled` para la regla de negocio de cancelación; las órdenes finales permanecen en la base aunque no aparezcan en la consulta de activas.

Extracto explicativo del diseño de orders; la fuente ejecutable es la [migración existente](../backend/src/db/migrations/20261026000002-create-orders.js). Este bloque no acredita su ejecución en una base concreta:

```sql
CONSTRAINT chk_orders_status CHECK (
  status IN ('waiting', 'washing', 'ready', 'delivered', 'cancelled')
),
CONSTRAINT chk_orders_plate CHECK (
  REGEXP_LIKE(plate, '^[A-Z0-9]{3}[0-9]{3}$', 'c')
),
active_plate VARCHAR(6) CHARACTER SET ascii COLLATE ascii_bin
  GENERATED ALWAYS AS (
    CASE WHEN status IN ('waiting', 'washing', 'ready')
      THEN plate ELSE NULL END
  ) STORED,
UNIQUE KEY uq_orders_active_plate (active_plate)
```

La columna generada evita depender de que cada endpoint mantenga una bandera. MySQL permite múltiples NULL en un índice UNIQUE: las órdenes finales liberan la placa sin borrar su historial. Dos INSERT simultáneos de la misma placa activa no pueden confirmar ambos.

Flujo requerido del registro:

1. Validar y normalizar el cuerpo.
2. Abrir una transacción InnoDB; leer el servicio por ID con bloqueo compartido mantenido hasta COMMIT, para conservar coherentemente disponibilidad, nombre y precio frente a una edición concurrente.
3. Si no existe o está inactivo, abortar con SERVICE_UNAVAILABLE.
4. Insertar la orden con las copias del servicio y estado waiting; confirmar antes de responder 201.
5. Ante colisión del índice específico uq_orders_active_plate, hacer ROLLBACK y devolver 409 ACTIVE_ORDER_EXISTS. No convertir cualquier error de unicidad en ese mensaje.
6. Otros fallos revierten toda la operación. Deadlocks/timeouts transitorios devuelven 503 TEMPORARILY_UNAVAILABLE si no se recuperan con reintentos internos acotados; no se informan como duplicados.

Diferencia de implementación identificada: el servicio actual usa `transaction.LOCK.UPDATE` (bloqueo exclusivo), mientras este diseño especifica bloqueo compartido. Ambos conservan la copia durante la transacción, pero el exclusivo reduce concurrencia. Se reporta para la entrega de backend; este PR documental no cambia código ni reescribe esa decisión.

Un SELECT previo para comprobar la placa puede mejorar el mensaje, pero no reemplaza el índice. No usar INSERT IGNORE, REPLACE ni upsert para crear órdenes: podrían ocultar el rechazo o modificar otra visita.

Referencia técnica: [MySQL: índices de columnas generadas](https://dev.mysql.com/doc/refman/8.4/en/create-table-secondary-indexes.html) y [CREATE TABLE e índices UNIQUE](https://dev.mysql.com/doc/refman/8.4/en/create-table.html).

## 7. Tabla users

Representa al personal que accede al sistema mediante autenticación por sesión.

| Columna | Tipo MySQL | Obligatorio | Clave / valor / regla |
|---|---|---|---|
| id | INT UNSIGNED | Sí | PK, AUTO_INCREMENT |
| name | VARCHAR(100) | Sí | Trim, 1–100 caracteres Unicode |
| email | VARCHAR(254), utf8mb4, utf8mb4_bin | Sí | Correo normalizado; UNIQUE uq_users_email |
| password_hash | VARCHAR(255) | Sí | Hash scrypt con salt aleatorio (N=32768, r=8, p=1) |
| is_active | BOOLEAN | Sí | DEFAULT TRUE; CHECK (is_active IN (0,1)) |
| created_at | DATETIME(3) | Sí | Creación UTC, asignada por el servidor |
| updated_at | DATETIME(3) | Sí | Última modificación UTC |

Índices: PK id y UNIQUE uq_users_email(email). El procedimiento local de creación y el login recortan y convierten el correo a minúsculas; se valida formato y longitud antes de persistir. El índice compara el valor normalizado. Un correo desactivado continúa reservado a su cuenta.

Nunca almacenar contraseñas en texto claro ni devolver password_hash en la API. La sesión usa una cookie HttpOnly firmada con un secreto de entorno. No se añaden roles porque las reglas actuales no distinguen permisos entre perfiles; si se acuerdan, requieren una ampliación explícita.

Desactivar una cuenta impide nuevas operaciones autenticadas y conserva su relación con órdenes y eventos. Las cuentas referenciadas no se eliminan físicamente. Las cuentas se crean mediante un procedimiento local; no hay registro público.

## 8. Tabla order_status_changes

Registro de auditoría de las transiciones reales, a implementar después de usuarios. Cada fila corresponderá a un cambio confirmado de una orden. La creación inicial en waiting se representa en el diseño mediante orders.created_at y el futuro orders.created_by_user_id, sin inventar una transición desde un estado inexistente.

| Columna | Tipo MySQL | Obligatorio | Clave / valor / regla |
|---|---|---|---|
| id | INT UNSIGNED | Sí | PK, AUTO_INCREMENT |
| order_id | INT UNSIGNED | Sí | FK a orders.id; ON DELETE RESTRICT, ON UPDATE RESTRICT |
| from_status | VARCHAR(20), ASCII, ascii_bin | Sí | Estado inmediatamente anterior |
| to_status | VARCHAR(20), ASCII, ascii_bin | Sí | Estado nuevo |
| changed_by_user_id | INT UNSIGNED | Sí | FK a users.id; ON DELETE RESTRICT, ON UPDATE RESTRICT |
| changed_at | DATETIME(3) | Sí | Fecha y hora UTC generadas por el servidor |
| reason | VARCHAR(255) | Solo en cancelación | Trim, 1–255 caracteres si to_status = cancelled; NULL en las demás transiciones |

Índices: PK id; índice (order_id, changed_at, id) para reconstruir la secuencia; índice changed_by_user_id para la FK. No incluir updated_at: los eventos confirmados son inmutables y no se editan ni eliminan mediante la aplicación. Ordenar por changed_at y luego id permite resolver empates de milisegundos.

Diseño de referencia para la entrega de seguimiento, siguiendo la secuencia de estados del negocio (no son endpoints disponibles):

| from_status | to_status permitido | Motivo |
|---|---|---|
| waiting | washing | NULL |
| washing | ready | NULL |
| ready | delivered | NULL |
| waiting | cancelled | Obligatorio |
| delivered o cancelled | Ninguno | Estado final |

Detalle por especificar en la entrega de seguimiento: autorización de saltos y retrocesos. La tabla anterior conserva el diseño de referencia y no se declara una política de permisos aprobada. Antes de crear sus restricciones CHECK y endpoints debe fijarse esa política y la validación del motivo de cancelación; la regla vigente exige cancelar solo en espera con motivo. El módulo de seguimiento está incluido en el proyecto.

La base valida la forma del evento; la coherencia entre ese evento y el estado actual exige lógica transaccional:

1. Obtener el usuario de la sesión autenticada; nunca confiar en un ID enviado por el navegador. Comprobar que esté activo.
2. Abrir transacción y bloquear la orden para actualización; releer su estado actual.
3. Validar la transición y el motivo contra ese estado; rechazar operaciones sobre un estado ya cambiado por otra solicitud.
4. Actualizar orders.status y updated_at e insertar el evento con la misma marca temporal y el usuario real.
5. Confirmar ambos cambios juntos. Si falla la inserción del evento, revertir también el cambio de estado.

Las escrituras de estado deben pasar por esta operación. El bloqueo de la orden serializa cambios concurrentes; la columna active_plate se recalcula automáticamente al finalizar o cancelar. La cancelación no borra la orden. El motivo se guarda en el evento, sin duplicarlo en orders.

## 9. Relaciones y conservación del historial

| Relación | Cardinalidad y significado |
|---|---|
| services.id → orders.service_id | Un servicio tiene cero o muchas órdenes; cada orden tiene exactamente un servicio |
| users.id → orders.created_by_user_id | Un usuario registra cero o muchas órdenes; cada nueva orden autenticada tiene un creador; las anteriores pueden carecer de él |
| orders.id → order_status_changes.order_id | Una orden tiene cero o muchos cambios; cada cambio pertenece a una orden |
| users.id → order_status_changes.changed_by_user_id | Un usuario realiza cero o muchos cambios; cada cambio identifica exactamente un usuario |

Todas las FK usan RESTRICT para eliminación y actualización de identificadores. Desactivar servicios o usuarios conserva los datos históricos. No realizar borrados en cascada de órdenes ni de eventos. Una orden sin cambios es válida y comienza en waiting.

El listado de historial y los indicadores se obtienen de orders y, cuando corresponda, order_status_changes; no necesitan tablas separadas en el alcance actual. Los indicadores filtran por orders.created_at y muestran orders.status, como indican las reglas del negocio.

## 10. Implementación por etapas y migración

1. **Implementación actual:** services y orders sin created_by_user_id, tres endpoints de servicios/órdenes y health según api.md. Solo se crean órdenes waiting; todavía no hay operaciones de cambio de estado.
2. **Autenticación:** users, login, consulta/cierre de sesión y middleware requireAuth implementados. La columna orders.created_by_user_id aún requiere una migración posterior; al incorporarla será nullable para órdenes existentes, que conservan NULL sin asignar un usuario ficticio.
3. **Seguimiento:** crear order_status_changes y habilitar la operación transaccional descrita. No reconstruir eventos anteriores sin evidencia. Las órdenes previas pueden comenzar a registrar sus cambios reales desde esta etapa.

Al implementar cada etapa, actualizar el contrato HTTP y la guía de instalación con las rutas y migraciones efectivas. Antes de activar seguimiento debe estar disponible autenticación. La definición anticipada de las cuatro entidades no acredita que ya existan sus tablas ni endpoints.

## 11. Validación y entregas posteriores

La implementación debe demostrar creación waiting, rechazo de servicio inactivo, copia histórica, normalización, concurrencia con un 201 y un 409, ausencia de filas parciales y reutilización de placa tras un estado final. El estado real de esas comprobaciones y del recorrido visual se registra en [comprobaciones.md](comprobaciones.md); no queda pendiente aprobar la elección de MySQL ni los campos del contrato vigente.

En las etapas posteriores se comprobará: correo duplicado rechazado tras normalización; usuario inactivo impedido de operar; órdenes anteriores con creador NULL sin atribuciones inventadas; cancelación solo desde waiting y con motivo; transición y evento confirmados o revertidos juntos; cambios concurrentes sin saltos ni eventos duplicados; conservación del historial al desactivar cuentas y servicios.
