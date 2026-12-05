# Communication — iteración 1

Alcance de Communication en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base y reglas; queda fuera lo que exige un proveedor de pago** (audio/video en vivo, transcripción, minuta asistida, correo). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

Origen: `HAVECTRL_V07_Communication.pdf` v1.2 (9 oct 2026). Control de cambio 1: carpeta Comunication del 6 de noviembre (misma entrega de diseño; no hay PDF de especificación aparte). El prototipo conserva las tres pestañas, el directorio, la agenda UTC, el enlace de Teams/Zoom/Meet, el RSVP y las actas con constancia y versiones. Si origen, control de cambio y prototipo ya tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra.

## Qué entra

Tres pestañas: **Calls**, **Meetings**, **Meeting Minutes**. Entrar al módulo no elige a la primera persona ni a la primera reunión. Un alta abre el formulario vacío. En un modal, Cancelar a la izquierda y la acción principal a la derecha.

**Directorio (COM-01).** Compañeros activos de la compañía: nombre y función. No muestra correo, teléfono, expediente médico ni licencia. La presencia es **desconocida**: no se infiere conexión, estado de vuelo ni cuenta conectada.

**Calls, sala cerrada.** La pestaña existe. No hay proveedor: no se activa cámara, micrófono, timbrado, grabación, chat ni compartir pantalla. El botón de llamar queda deshabilitado. Sí entra el **registro manual de coordinación** (participantes, audio/video declarado, resultado, contexto, notas) y el historial propio. Los enlaces de reunión programados se listan; abrirlos sale al proveedor externo y **no** marca asistencia.

**Meetings.** Agenda de la semana en UTC (lunes a domingo). Convocar: título, inicio, fin posterior al inicio, zona IANA, agenda, descripción, participantes del directorio, proveedor (`unconfigured` / Teams / Zoom / Meet) y enlace HTTPS ya existente. Convocar con Teams, Zoom o Meet exige un enlace de ese dominio. `unconfigured` permite la reunión interna sin enlace. Estados: borrador, convocada, cancelada, finalizada (el organizador cierra después del inicio; no implica una llamada en vivo). El organizador queda como participante. **No se envía correo** (duda 6 cerrada). **No se crea una sala.** Abrir el enlace no confirma asistencia ni duración. El RSVP (acepto / rechazo) es intención, no asistencia. Una reunión no cambia un rol, no acredita horas y no libera una aeronave. Borrador: solo el organizador (y el administrador). Convocada: organizador, participantes y administrador.

**Meeting Minutes.** Acta aparte de la reunión: asistentes, ausentes, temas, acuerdos, acciones, significado de la constancia (`read_acknowledgment` o `content_agreement`), origen **manual**. Flujo: borrador → en revisión → congelada para constancias → sustituida. Congelar fija el SHA-256 del contenido; esa versión no se reescribe. Una versión nueva no arrastra constancias. La constancia es personal, de un asistente listado, sobre esa versión; **no** es firma digital certificada, acuerdo unánime ni autorización operacional. Se puede adjuntar un PDF del acta escrita; adjuntarlo no sustituye el texto ni es una transcripción.

## Qué no entra

- Audio, video, timbrado, grabación, transcripción o sala creada por HAVECTRL.
- Presencia en línea, ocupado o “en vuelo” inferida de otra fuente.
- Correo de convocatoria o acuse (duda 6 cerrada).
- Minuta o resumen generados por un modelo. La pestaña de IA no existe aquí: el indicador queda en “no configurado”.
- Chat persistente, compartir pantalla y archivo permanente de audio o video.
- Identificación biométrica del hablante.
- Tareas automáticas en Crew, Flights, Maintenance u otros módulos.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/communication/directory` | Compañeros activos. Presencia siempre `unknown` |
| `GET` | `/communication/meetings` | Reuniones visibles. Query `weekStart`, `weekEnd` |
| `GET` | `/communication/meetings/:id` | Ficha, participantes y RSVP |
| `POST` | `/communication/meetings` | Alta (organizador = sesión) |
| `PUT` | `/communication/meetings/:id` | Edición en borrador, organizador |
| `POST` | `/communication/meetings/:id/transition` | Convocar, cancelar o finalizar |
| `POST` | `/communication/meetings/:id/response` | RSVP personal |
| `GET` | `/communication/minutes` | Actas de reuniones visibles |
| `GET` | `/communication/minutes/:id` | Acta, constancias y hash |
| `POST` | `/communication/minutes` | Alta en borrador. `replacesId` abre versión nueva |
| `PUT` | `/communication/minutes/:id` | Edición si no está congelada |
| `POST` | `/communication/minutes/:id/transition` | Revisión, congelar, sustituir |
| `POST` | `/communication/minutes/:id/acknowledgments` | Constancia personal de esa versión |
| `GET` | `/communication/call-notes` | Notas propias de coordinación |
| `POST` | `/communication/call-notes` | Alta de nota manual |
| `POST` | `/files` | PDF con `module=communication` y el id del acta |

Migración `013_meeting_minutes.sql`: texto de acta y enlace en la reunión (histórico). Migración `022_communication_master.sql`: expediente de convocatoria, participantes, RSVP, actas versionadas, constancias y notas de llamada.
