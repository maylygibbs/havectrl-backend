# Aircraft — iteración 1

Alcance de Aircraft en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, archivos y reglas; queda fuera lo que exige un proveedor de pago.** La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

Origen: `HAVECTRL_V03_Aircraft_Registro_Maestro_V1_2.pdf` (20 oct 2026). Control de cambio 1: `HAVECTRL_Aircraft_Especificacion_actualizada_2026-11-05.pdf`. El prototipo muestra el expediente enriquecido y las reglas de negocio. Si origen, control de cambio y prototipo ya tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra.

## Qué entra

Un activo, un expediente. Selector **Aeronaves / Simuladores / Modelos**. Aeronaves: Resumen, Documentos, Discrepancias y acciones correctivas, Historial de vuelos. Simuladores: las tres primeras y Historial de utilización. La habilitación Operations / Training vive en el Resumen; no es pestaña ni módulo.

El directorio busca matrícula (actual o alias), serial, modelo o designador. Filtra estado de ficha, estado técnico, base y uso. Pagina. Marca el próximo vencimiento de documento y el número de hallazgos abiertos. Entrar a Aeronaves o a Simuladores abre la primera ficha visible de esa lista. Si el filtro no deja ninguna, el centro no muestra bienvenida. Al guardar se abre esa ficha.

Modelos es la tercera pestaña del selector. El directorio queda a la izquierda y la ficha al centro: código, fabricante, designador OACI opcional y notas. El alta abre un modal vacío. Al guardar, queda abierta la ficha de ese modelo. Retirar es baja lógica: el código deja de ofrecerse y las matrículas que ya lo citan lo conservan.

Foto privada (JPG/PNG/WebP ≤ 5 MB) en directorio y cabecera; sin foto, placeholder. Nunca se rellena con una imagen DEMO ni de otro activo.

Alta corta: tipo, matrícula o código, modelo, serial o motivo pendiente, y base. El tipo no cambia después de crear. Un serial + modelo ya vivo no se duplica. El resto se completa al editar, en grupos. El modelo sale del catálogo de la compañía o se escribe. Designador OACI opcional, 2–4 alfanuméricos, sin consulta en línea. La ficha nace en borrador con estado técnico desconocido. Activar exige serial, base, operador, país y fecha efectiva. Archivar conserva historia y exige que no queden asignaciones futuras de Crew con esa matrícula. Cambiar matrícula conserva el `id` y deja alias. Guardar o activar **no** libera ni declara aeronavegabilidad.

Horas de célula y ciclos pueden quedar vacíos. Vacío es desconocido; cero es saldo declarado. Un simulador no admite Operations ni ciclos de aeronave.

Documentos del activo: categoría (u otra con nombre propio), título, número, emisor, fechas, fundamento si no vence, revisión administrativa, vínculo opcional a un equipo de la ficha y PDF aparte (el archivo cuelga del documento, no de la foto del activo). La vigencia visible se deriva de revisión + fechas + horizonte 7/30/60/90. Renovar crea versión nueva y conserva la anterior. El archivo no habilita el activo.

Equipos de emergencia y componentes (motor, hélice, APU u otro) se registran en la ficha del activo: cantidad, posición, P/N, serial, condición y controles declarados. No se inventan intervalos ni se liberan. Esto no es el almacén de Maintenance (duda 3 cerrada: el almacén queda fuera).

Discrepancias: el mismo expediente que Maintenance. Se puede **reportar el hallazgo desde Aircraft** (quien tiene el módulo; nace `open`); el original queda protegido. Cerrar, diferir o liberar sigue en Maintenance. Editar la ficha, documentos, equipos y contadores es Total de mantenimiento (`admin`, `jefe_mantenimiento`, `tecnico`). El resto consulta. Ver [19-roles-iteracion-1.md](19-roles-iteracion-1.md).

Historial: saldo inicial y movimientos manuales con fuente y revisión; más los vuelos ya registrados de esa aeronave. El saldo inicial no puede solaparse con movimientos ya incluidos. Solo lo revisado (aceptado, con fundamento) suma en el Resumen; si aún no hay historial aceptado se muestra el saldo declarado de la ficha. Programación de Crew no suma. El LOG de Flights, cuando confirme, publicará tramos; hasta entonces el aviso lo dice. El seguimiento en vivo no vive aquí.

Trazabilidad interna: cada edición guarda versión, autor y motivo. Imprimir usa la vista actual; no es un PDF técnico firmado.

## Qué no entra

- Análisis de documentos con IA, extracción automática ni consulta OACI en línea.
- Foto ilustrativa DEMO, generación de retratos ni herencia de imagen de otro activo.
- Cálculo de peso y balance, motor de rendimiento o envolvente (ampliación nombrada en [04](04-apis-e-iteraciones.md); sí se guarda texto de configuración con fuente).
- Existencias, precios y almacén de Maintenance (duda 3 cerrada).
- Diferimiento MEL, firma de liberación y cierre técnico.
- Mapa, ADS-B, meteorología, NOTAM o transmisión ATS.
- Correo de avisos (duda 6 cerrada: bandeja interna).

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/aircraft` | Lista vivas. Query `kind`, `status` (técnico), `recordStatus`, `base`, `use`. Incluye `next_expiry` y `open_discrepancies` |
| `GET` | `/aircraft/:id` | Ficha, documentos, equipos, discrepancias, uso, vuelos, alias, foto |
| `POST` | `/aircraft` | Alta |
| `PUT` | `/aircraft/:id` | Edición parcial; conserva alias si cambia la matrícula |
| `GET` | `/aircraft/models` | Catálogo de modelos de la compañía. Lista paginada (`page`, `pageSize`, `q`) |
| `POST` | `/aircraft/models` | Alta de modelo |
| `PUT` | `/aircraft/models/:id` | Edición |
| `DELETE` | `/aircraft/models/:id` | Baja lógica |
| `POST` | `/aircraft/:id/documents` | Alta de documento |
| `PUT` | `/aircraft/documents/:documentId` | Edición parcial |
| `DELETE` | `/aircraft/documents/:documentId` | Baja lógica |
| `POST` | `/aircraft/:id/equipment` | Alta de equipo o componente |
| `PUT` | `/aircraft/equipment/:id` | Edición |
| `DELETE` | `/aircraft/equipment/:id` | Baja lógica |
| `POST` | `/aircraft/:id/usage` | Alta de saldo o movimiento histórico |
| `PUT` | `/aircraft/usage/:id` | Revisión o anulación con fundamento |
| `POST` | `/aircraft/:id/discrepancies` | Reporta hallazgo en el expediente de Maintenance |
| `GET` | `/aircraft/:id/revisions` | Versiones conservadas |

Archivos: `POST /files` con `module=aircraft`. Foto = último JPEG/PNG/WebP del activo.

Migración `010_aircraft_counters_nullable.sql`: horas y ciclos nulos. Migración `020_aircraft_master.sql`: expediente enriquecido.
