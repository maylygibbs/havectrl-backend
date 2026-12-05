# Home — iteración 1

Alcance de Inicio en esta iteración. El corte de fase sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía resume con su base y reglas; queda fuera lo que exige un proveedor de pago** (mapa, ADS-B, meteorología, correo). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

La duda 5 de [05-dudas.md](05-dudas.md) sigue abierta. La duda 1 está cerrada: el expediente original de SMS lo leen el administrador y el jefe de SMS. La duda 6 está cerrada: no hay correo ni push; los avisos quedan en la app.

Fuente: `HAVECTRL_V01_Introduccion_Home_Settings.pdf` v2.2 (14 oct 2026; HOM-01 a HOM-12 y HOM-05A), el anexo visual, el control de cambio 1 y el prototipo. Si origen, control de cambio y prototipo tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra. Las cifras de una lámina de demostración no son datos de la flota.

## Qué entra

Home es el destino después del login. Muestra solo lo que esa persona puede abrir. Un módulo sin permiso no se delata con un contador ni con un vacío que parezca error: el widget se omite. Entrar no selecciona el primer registro de ningún módulo.

Orden: bienvenida; filtros de fecha y base; próxima asignación propia; tarjetas de los módulos concedidos; hoy, por estado; vuelos del día; resumen de flota; alertas y pendientes; actividad reciente; barra de fuentes. En un modal, Cancelar a la izquierda y la acción principal a la derecha.

**Bienvenida.** «YOU HAVE CONTROL.» / «TÚ TIENES EL CONTROL.» La foto es de referencia y no se etiqueta con una matrícula. Actualizar muestra la hora de la consulta.

**Próxima asignación.** Sale de la programación de Tripulación de esa persona (correo de la sesión = ficha). Si no hay ficha o no hay Crew, el bloque se omite.

**Tarjetas.** Cada una abre el módulo de origen. Tripulación, Aeronaves, Vuelos del día, solicitudes de Operations, controles de Maintenance, reuniones de Communication, documentos vigentes de Library y sesiones próximas de Training. Comunicación no inventa una bandeja de mensajes: Calls sigue cerrado. SMS no lleva un contador en la tarjeta si el perfil no lee el expediente.

**Hoy, por estado.** Cifras de acción de la fecha y la base. No duplican el inventario de las tarjetas. Vuelos por estado (planned, assigned, ready, departed, arrived, cancelled) no se mezclan. FPL sin presentar y LOG de llegados sin confirmar. Tripulación: servicios de vuelo del día sin matrícula. Aeronaves restringidas. Mantenimiento: discrepancias abiertas o diferidas, inspecciones con vencimiento en siete días, LOG en revisión Mx. Operations: gastos enviados o en revisión, y los devueltos del autor de la sesión. Comunicación: actas pendientes de reconocimiento de esa persona. Library en revisión. Training: sesiones por firmar. Acciones SMS vencidas solo si el perfil lee el expediente. Un módulo no concedido omite sus cifras. Un cero es una lectura. Cada cifra abre el módulo de origen.

**Vuelos del día.** Fecha, código, ruta, matrícula, EOBT y estado del vuelo registrado. Planned, assigned, ready, departed, arrived y cancelled no se mezclan. Que haya llegado la hora prevista no marca departed. Vacío verdadero: «No hay vuelos para este período». Sin el módulo Flights, el panel no se muestra.

**Flota.** Total de aeronaves del ámbito. Condición técnica y movimiento son ejes distintos. Técnica: en servicio, en mantenimiento, restringida, no disponible, desconocida. El gráfico de disponibilidad usa esas categorías y suma el total filtrado; **no mete «en tierra» en el mismo reparto**. Movimiento: en tierra o desconocido. En vuelo no se afirma: no hay fuente de seguimiento. Los simuladores, si hay, se anuncian aparte y no entran en el anillo. Home no levanta una restricción.

**Alertas.** Se derivan de registros internos: documentos de Crew por vencer, inspecciones, discrepancias abiertas y aeronaves restringidas. Cada una trae tipo, origen, fecha o límite y enlace al módulo. Reconocer confirma lectura y no cierra la causa ni alarga una vigencia. El relato SMS no entra en una alerta general. El conteo de reportes abiertos solo viaja si el perfil lee el expediente.

**SMS.** Dos puertas. Quien tiene el módulo puede abrir el canal de envío. Bandeja, cifras y actividad reservada: administrador y jefe de SMS. El resto ve documentos ya publicados y desidentificados, sin contador.

**Fuentes.** Seguimiento y meteorología figuran «fuente no disponible». La barra no dice «todos los sistemas operativos» por la sola ausencia de alertas: distingue consulta interna correcta de integración ausente.

**Estados.** Loading, sin permiso (widget omitido), sin red, datos parciales y fuente no disponible son distintos. Un vacío de vuelos o de tareas solo aparece si la consulta terminó bien.

## Qué no entra

Mapa, ADS-B, meteorología, NOTAM, correo y push (duda 6 cerrada), personalización de widgets (HOM-06 es propuesta), snooze, reasignar alerta, búsqueda global que recorra el relato SMS, y afirmar «en vuelo» sin fuente.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/home` | Resumen del ámbito. Query `date` (YYYY-MM-DD) y `base`. Omite cifras de un módulo no concedido. SMS reservado no viaja |
| `POST` | `/home/alerts/ack` | Reconoce una alerta. No resuelve el vencimiento |

Migración `028_home_master.sql`: constancia de lectura de alertas.
