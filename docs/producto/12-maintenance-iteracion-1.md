# Maintenance — iteración 1

Alcance de Maintenance en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, archivos y reglas; queda fuera lo que exige un proveedor de pago** (catálogo MEL oficial, IA, correo). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

La duda 3 de [05-dudas.md](05-dudas.md) **está cerrada:** el ciclo técnico del activo entra; el almacén (existencias, precios, aprobación de compra) no.

Origen: `HAVECTRL_V06_Maintenance.pdf`. Control de cambio 1: carpeta Maintenance del 6 de noviembre. El prototipo proyecta el expediente compartido con Aircraft y separa pestañas de aeronave y simulador; el flujo técnico (órdenes, liberación, Log Review del operador) queda aquí. Si origen, control de cambio y prototipo tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra.

## Qué entra

Siete pestañas, en el orden del volumen 06: **Overview**, **Log Review**, **Inspections**, **Discrepancies & Corrective Actions**, **Work Orders**, **Components & Materials**, **History**. Entrar al módulo no elige el primer registro. Un alta abre el formulario vacío. En un modal, Cancelar a la izquierda y la acción principal a la derecha. El selector aeronave/simulador filtra la misma flota; no hay un segundo producto.

**Overview.** Cuenta inspecciones vencidas, discrepancias abiertas, órdenes abiertas, LOG pendiente de revisión de mantenimiento, pedidos de material y liberaciones. No abre el primer expediente.

**Log Review.** Es la misma bitácora de Flights. Estados de revisión de mantenimiento: pendiente → borrador de revisión → revisado, o corrección pedida. Revisarla aquí no libera la aeronave, no cambia los minutos ni los ciclos y no vuelve a sumar horas. Una discrepancia puede seguir abierta con el LOG ya revisado. La confirmación del piloto (`pending` / `confirmed` / `reviewed` en Flights) es otro eje.

**Inspections.** Aeronave o simulador ya existente y un título. Fecha límite, límite de horas, intervalo declarado y umbral de aviso son opcionales. Vacío es desconocido: la proyección es `No estimate`. Cero es un límite declarado. El remanente se calcula contra las horas de célula declaradas; el umbral no cambia el intervalo. Estados: programada → vencida → cumplida. Cumplirla no libera.

**Discrepancies & Corrective Actions.** El mismo expediente que Aircraft. Se puede reportar el hallazgo desde Aircraft; el relato original queda protegido. Evaluación, acción, prueba y liberación de ese hallazgo son registros distintos. Diferir exige una referencia aplicable (MEL, CDL u otra), no una nota libre. Cerrar administrativamente no es liberar. La referencia MEL es texto interno: no hay catálogo oficial contratado.

**Work Orders.** Responsable, evidencia al terminar, pasos con firma de ejecución y bloqueo con motivo. Puede apuntar a una discrepancia de la misma aeronave. Terminarla exige evidencia. Si hay pasos abiertos, no se termina. Terminarla no libera la aeronave ni cambia su estado técnico.

**Components & Materials.** Vida, instalación y remoción del mismo equipo que vive en la ficha de Aircraft. El técnico puede pedir material (cantidad, unidad, nota). Recibir el material en el activo no aprueba la compra ni el pago: eso está en Operations Services. No hay existencias, precios ni almacén.

**History.** Trail de inspecciones, discrepancias, órdenes, pedidos, revisiones de LOG y liberaciones. No se reescribe.

**Liberación.** Declaración escrita con evidencia, distinta del cierre administrativo y del cierre de la orden. No cambia el estado técnico declarado: ese cambio sigue en la ficha de Aircraft.

Los PDF de evidencia se guardan con `module=maintenance`.

## Qué no entra

Catálogo MEL de pago, existencias, precios y almacén (duda 3 cerrada: quedan fuera), aprobación de compra o pago, correo (duda 6 cerrada: bandeja interna), IA, firma digital certificada, OMA como espacio con otros clientes, y cualquier API aeronáutica de pago.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/maintenance/overview` | Conteos del resumen |
| `GET` | `/maintenance/inspections` | Inspecciones vivas, con remanente. Query `kind` |
| `GET` | `/maintenance/inspections/:id` | Ficha y revisiones |
| `POST` | `/maintenance/inspections` | Alta |
| `PUT` | `/maintenance/inspections/:id` | Edición si no está cumplida |
| `POST` | `/maintenance/inspections/:id/transition` | Cambio de estado con motivo |
| `GET` | `/maintenance/discrepancies` | Discrepancias vivas. Query `aircraftId` o `kind` |
| `GET` | `/maintenance/discrepancies/:id` | Ficha, eventos y revisiones |
| `POST` | `/maintenance/discrepancies` | Alta. Autor = sesión. Relato original protegido |
| `PUT` | `/maintenance/discrepancies/:id` | Edición. No reescribe el relato original |
| `POST` | `/maintenance/discrepancies/:id/transition` | Abrir, diferir (con referencia) o cerrar |
| `POST` | `/maintenance/discrepancies/:id/events` | Evaluación, acción, prueba o liberación del hallazgo |
| `GET` | `/maintenance/work-orders` | Órdenes vivas |
| `GET` | `/maintenance/work-orders/:id` | Ficha, pasos y revisiones |
| `POST` | `/maintenance/work-orders` | Alta |
| `PUT` | `/maintenance/work-orders/:id` | Edición si no está terminada |
| `POST` | `/maintenance/work-orders/:id/transition` | Cambio de estado. `done` exige evidencia y pasos cerrados |
| `POST` | `/maintenance/work-orders/:id/steps` | Alta de paso |
| `POST` | `/maintenance/work-orders/:id/steps/:stepId/transition` | Cerrar paso con evidencia y firma |
| `GET` | `/maintenance/log-review` | La misma bitácora de Flights |
| `POST` | `/maintenance/log-review/:id/transition` | Revisión de mantenimiento. No altera minutos ni ciclos |
| `GET` | `/maintenance/components` | Equipos y componentes del expediente Aircraft |
| `POST` | `/maintenance/components/:id/move` | Instalar o remover sobre el mismo registro |
| `GET` | `/maintenance/material-requests` | Pedidos de material |
| `POST` | `/maintenance/material-requests` | Alta. No aprueba compra ni pago |
| `POST` | `/maintenance/material-requests/:id/transition` | Recibir o cancelar el pedido |
| `GET` | `/maintenance/releases` | Liberaciones técnicas |
| `POST` | `/maintenance/releases` | Alta. No cambia el estado técnico de Aircraft |
| `GET` | `/maintenance/history` | Trail inmutable |
| `POST` | `/files` | PDF con `module=maintenance` |

Migración `012_maintenance_evidence.sql`: acción correctiva y evidencia de texto. Migración `025_maintenance_master.sql`: remanente, eventos, pasos, Log Review de mantenimiento, pedidos, liberaciones e historial.
