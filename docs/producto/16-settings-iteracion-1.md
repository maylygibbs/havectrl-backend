# Settings — iteración 1

Alcance de Configuración en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí. La duda 1 de [05-dudas.md](05-dudas.md) está cerrada: el expediente original de SMS lo leen el administrador y el jefe de SMS. Jefe de operaciones está en el catálogo de roles y no abre esa lectura. La duda 6 está cerrada: no hay proveedor de correo; los avisos no salen de la aplicación.

Fuente: `HAVECTRL_V01_Home_Settings_Usuarios_V3_0.pdf`, el volumen de origen y el prototipo. El manual describe ocho áreas. Esta iteración las muestra todas y deja hecho lo que se puede cumplir sin inventar un mecanismo.

## Qué entra

Mis preferencias, para cualquier persona con sesión. Idioma de la cuenta, zona horaria, formato de fecha y reloj de 12 o 24 horas. El reloj de la barra usa esa preferencia. Cambiarla no modifica la magnitud guardada ni un formulario oficial. HAVECTRL, matrículas y códigos oficiales no se traducen.

Compañía e identidad, para el administrador. Nombre, razón social, identificación fiscal, dirección, contactos, lema y colores. La marca HAVECTRL queda fija. El logo del operador es para los PDF y no se carga en esta pantalla.

Usuarios y roles. La grilla muestra el mismo retrato ficticio de ejemplo que Tripulación. El administrador crea y edita la cuenta en una ficha de tres pestañas: datos básicos, vincular expediente y roles. Datos básicos: nombre y apellido, correo de acceso y contraseña. Al crear, la cuenta nace activa. Al editar, el correo queda fijo, la contraseña se deja vacía si no cambia y el estado (activo o suspendido) va en esa pestaña. Vincular expediente marca en qué directorio aparece la ficha: Tripulación, Formación o los dos; se pueden marcar varios. No es un rol ni un permiso. Marcar Formación no crea el acceso del alumno. Roles: se pueden marcar varios del catálogo del prototipo (los mismos nombres de `lib/policy.ts`, más el perfil `piloto` ya existente). **Jefe de operaciones se conserva.** El acceso es la unión. El calce de cada código está en [19-roles-iteracion-1.md](19-roles-iteracion-1.md). Los roles académicos abren Formación según [17-training-iteracion-1.md](17-training-iteracion-1.md); el alumno interno también ve Tripulación. El expediente original de SMS sigue con el administrador y el jefe de SMS. La compañía no se queda sin un administrador activo. El cargo y la base se muestran en la grilla cuando ese correo ya tiene ficha en Tripulación; no se piden al crear la cuenta. Si otro módulo pide un usuario nuevo, abre Configuración → Usuarios y roles con Crear usuario. Al guardar con éxito vuelve al módulo de origen y deja abierta la ficha nueva. Cancelar también vuelve. Si pide editar un usuario, abre esa misma pantalla con Editar usuario. Al guardar o cancelar vuelve a la ficha de origen.

Unidades y tiempo. La unidad técnica sigue en el registro de origen. El conversor de Vuelos no reescribe esa fuente.

Alertas y reglas. La alerta se atiende en su expediente. Verla no borra el vencimiento. El correo y el aviso push no están conectados. El contenido de un reporte SMS no sale de su expediente.

Plantillas y numeración. Plan de vuelo, libro diario y peso y balance se editan en Vuelos. Configuración no publica una segunda copia. Un número anulado no se reutiliza.

Integraciones. Cada conexión figura `Not configured`. No hay campos de credenciales. No se muestra Connected.

Seguridad y auditoría. La sesión es de ese navegador y de esa compañía. Una compañía no lee a otra. No se anuncia un segundo factor. Los cambios de compañía, de perfil y de suspensión quedan en `identity.settings_audit` con autor, acción, destino y el valor anterior y el nuevo.

## Qué no entra

Diseñador de cargos y de roles, delegaciones con sustituto, invitación por correo, revocación de un token ya emitido, editor central de plantillas, simulación de impacto de una regla, MFA y el acceso por ChatGPT del prototipo. El botón de nueva organización tampoco: la compañía la decide el hostname.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` / `PATCH` | `/settings/preferences` | Presentación de quien tiene la sesión. No exige el módulo Settings |
| `GET` / `PATCH` | `/settings/company` | Identidad de la compañía |
| `GET` | `/settings/users` y `/settings/profiles` | Cuentas y perfiles. La cuenta trae el cargo, la base y la vinculación de expediente si el correo coincide con una ficha de persona |
| `POST` | `/settings/users` | Crea la cuenta activa con uno o más roles y la vinculación de expediente. La contraseña no queda en la auditoría |
| `PATCH` | `/settings/users/:email` | Edita nombre, roles, vinculación de expediente, estado y contraseña. Conserva un administrador activo |
| `PATCH` | `/settings/users/:email/profile` | Cambia el perfil. Conserva un administrador activo |
| `PATCH` | `/settings/users/:email/active` | Suspende o reactiva |
| `GET` | `/settings/audit` | Últimos cambios de configuración |
| `POST` | `/crew` | Alta de la persona, usada desde esta pantalla |
