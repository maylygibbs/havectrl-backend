# Training — iteración 1

Alcance de Formación en esta iteración. El corte de fase sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, archivos y reglas; queda fuera lo que exige un proveedor de pago o un canal de correo.** La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

La duda 5 de [05-dudas.md](05-dudas.md) sigue abierta. La duda 6 está cerrada: invitaciones y recordatorios no salen por correo. El portal del alumno (SP-01) queda fuera: 04 1C lo dice.

Fuente: `HAVECTRL_Training_Manual_Completo.pdf` (24 oct 2026), el portal `HAVECTRL_Student_Portal.pdf` SP-01 (21 oct 2026), el control de cambio 1 (carpeta de diseño del 6 de noviembre, misma entrega que Crew) y el prototipo. SP-01 manda sobre el portal del alumno. La regla D2-02 del 28 oct 2026 manda sobre el Maestro: Training puede usar aeronaves reales y simuladores sin Operations, con expediente de activo único. La casilla Training de esa ficha ya vive en [09-aircraft-iteracion-1.md](09-aircraft-iteracion-1.md); Formación la consulta, no la inventa. Si origen, control de cambio y prototipo tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra.

## Qué entra

Siete pestañas del centro, en este orden: Resumen, Programas, Participantes, Programación, Sesiones, Evaluaciones y Registros. Entrar al módulo no elige el primer registro. Un alta abre el formulario vacío. En un modal, Cancelar a la izquierda y la acción principal a la derecha.

Una persona tiene un ID. Vincular expediente (Configuración → Usuarios) marca en qué directorio aparece: Tripulación, Formación o los dos. No es un rol ni un permiso. Marcar Formación no crea el login del alumno. Registrar un participante externo no crea empleado ni cuenta de acceso.

Quien abre el módulo lo lee. Escriben el administrador, el jefe de instrucción y el coordinador de formación. El título de instructor, evaluador o emisor no concede por sí mismo firmar, acreditar ni emitir.

**Resumen.** Conteos derivados: programas activos, participantes activos, sesiones próximas, documentos vencidos y activos con Training marcado. Abrir una ficha no acredita plaza comercial ni aptitud. Las notas de calidad del centro (hallazgo, responsable, vencimiento) viven aquí, no como pestaña propia.

**Programas.** Catálogo con código, versión, título, audiencia (interno, externo o ambos), responsable, descripción, requisitos y condiciones de terminación. Estados: borrador, activo, archivado. Una convocatoria fija programa, código, fechas, cupo y sede. Estados: borrador, abierta, cancelada. Materiales del programa: título, edición, categoría e instrucciones; PDF con `module=training`. Publicar el material lo deja disponible en el centro; no lo envía por correo.

**Participantes.** Directorio de quienes tienen Formación en el listado. Interno: se vincula a la ficha ya existente de Tripulación y se conserva el ID. Externo: nace solo en Formación. Inscripción: una activa por persona y convocatoria, con cupo. Retirar no borra el historial.

**Programación.** Sesiones: convocatoria, título, actividad (teoría, práctica en tierra, simulador, vuelo real), inicio, fin, zona, sede, instructor (ficha de Tripulación) y activo de Training. El activo debe tener Training marcado en Aircraft. Un simulador no cubre un vuelo real; una aeronave viva no cubre una sesión de simulador. Al programar se rechaza el solape con otra sesión del mismo activo o instructor, y con una asignación viva de Crew del instructor. Programar no declara aptitud ni reserva un vuelo de Operations.

**Sesiones.** La misma agenda, con vida interna: borrador → programada → confirmada → en curso → firmada → acreditada, o cancelada antes de iniciar. Confirmar no es una firma certificada. Firmar deja constancia de quién y cuándo, con el perfil que ya puede escribir Formación. La asistencia (presente, ausente, tarde, justificado) se declara por inscripción. El Simulator Log es un registro de Formación (dispositivo, minutos, nota): no crea un LOG de Flights. Acreditar minutos de formación los anota en créditos de Training; **no actualiza horas de vuelo de Crew ni el LOG de Flights**.

**Evaluaciones.** Plantilla con código, versión, programa y mínimo. Publicar la congela. La hoja individual nace en borrador ligada a una inscripción. La nota (0–100) calcula el resultado (cumple / no cumple) contra el mínimo de la plantilla: no hay un resultado editable encima del cálculo. Publicar la hoja la incluye en el orden de mérito. El mérito es un ranking derivado de hojas publicadas, no un título.

**Registros.** Documentos del participante (título, edición, emisión, vencimiento) con el flujo presentar → revisar → validar o rechazar. Certificado interno: declaración de la compañía (participante, convocatoria, texto). Emitirlo no es un certificado de autoridad aeronáutica ni un envío por correo. El PDF se guarda con `module=training`.

## Qué no entra

El portal del alumno (SP-01: Mi formación, Biblioteca de aprendizaje, Mi perfil), invitaciones, recordatorios de 24 h y 2 h (duda 6 cerrada), delegaciones con alcance, facultades docentes verificables como permiso aparte, requisitos estructurados por etapa, firma digital certificada, envío a una autoridad, IA, catálogos tarifarios de pago, y acreditar esas horas como si el alumno hubiera volado en Flights.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/training/overview` | Conteos, próximas sesiones y notas de calidad |
| `GET` / `POST` | `/training/programs` | Catálogo. El alta nace en borrador |
| `PUT` | `/training/programs/:id` | Edita un borrador |
| `PUT` | `/training/programs/:id/status` | Activa o archiva |
| `GET` / `POST` | `/training/courses` | Convocatorias |
| `PUT` | `/training/courses/:id` | Edita un borrador |
| `PUT` | `/training/courses/:id/status` | Abre o cancela |
| `GET` / `POST` | `/training/participants` | Directorio. El interno reutiliza el trabajador |
| `PUT` | `/training/participants/:id/status` | Archiva o reactiva |
| `GET` / `POST` | `/training/enrollments` | Inscripciones. Respeta cupo y unicidad |
| `PUT` | `/training/enrollments/:id/status` | Inscribe o retira |
| `GET` / `POST` | `/training/sessions` | Sesiones. El activo debe tener Training |
| `PUT` | `/training/sessions/:id` | Edita un borrador o una programada |
| `PUT` | `/training/sessions/:id/status` | Confirma, inicia, firma, acredita o cancela. Acreditar no toca Flights |
| `GET` / `POST` | `/training/attendance` | Asistencia de una sesión |
| `GET` / `POST` | `/training/templates` | Plantillas de evaluación |
| `PUT` | `/training/templates/:id` | Edita un borrador |
| `PUT` | `/training/templates/:id/status` | Publica o archiva |
| `GET` / `POST` | `/training/assessments` | Hojas individuales |
| `PUT` | `/training/assessments/:id/score` | Nota y resultado calculado |
| `PUT` | `/training/assessments/:id/status` | Publica una hoja ya calificada |
| `GET` | `/training/merit` | Orden de mérito de hojas publicadas |
| `GET` / `POST` | `/training/documents` | Documentos del participante |
| `PUT` | `/training/documents/:id/status` | Presenta, revisa, valida o rechaza |
| `GET` / `POST` | `/training/certificates` | Certificado interno declarado |
| `PUT` | `/training/certificates/:id/status` | Emite. No es un CA |
| `GET` / `POST` | `/training/materials` | Materiales del programa |
| `PUT` | `/training/materials/:id/status` | Publica o archiva |
| `GET` | `/training/credits` | Minutos acreditados en Formación |
| `GET` / `POST` | `/training/quality` | Notas de calidad del centro |
| `POST` | `/files` | PDF con `module=training` |

Los listados piden `page`, `pageSize` y `q` y responden `{ items, page, pageSize, total }`.

Migración `027_training_master.sql`: activo e instructor en la sesión, Simulator Log, asistencia, créditos, calificación, mérito, certificado interno, materiales y calidad.
