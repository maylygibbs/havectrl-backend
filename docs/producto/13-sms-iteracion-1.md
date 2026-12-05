# SMS — iteración 1

Alcance de SMS en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, archivos y reglas; queda fuera lo que exige un proveedor de pago** (correo, notificación a una autoridad, IA). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

La duda 1 de [05-dudas.md](05-dudas.md) **está cerrada:** el expediente original lo leen el administrador y el jefe de SMS. No entra el jefe de operaciones ni un permiso aparte para revelar identidades.

Origen: `HAVECTRL_V07_SMS.pdf` v2.0 (14 oct 2026; el encabezado interno dice volumen 09). Control de cambio 1: carpeta SMS del 6 de noviembre. El prototipo arma las siete pestañas y, además, un jefe de operaciones designado y un permiso de identidad. Esas dos ampliaciones **no** entran: la duda 1 las dejó fuera. Si origen, control de cambio y prototipo tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra. La app no certifica cumplimiento OACI ni la regulación nacional.

## Qué entra

Siete pestañas: **Overview**, **Safety Reports**, **Risk Register**, **Action Plans**, **Safety Documents**, **Assurance**, **Training**. Entrar al módulo no elige el primer registro. Un alta abre el formulario vacío. En un modal, Cancelar a la izquierda y la acción principal a la derecha.

Cualquier perfil con el módulo puede **enviar** un reporte: título, relato y severidad baja, media o alta. El envío anónimo guarda el relato y deja el correo en blanco: no se conserva un metadato que identifique al autor. Enviar no selecciona un reporte y no notifica a una autoridad.

El expediente original (bandeja, relato, evaluaciones, riesgos, cifras de Overview, aseguramiento y necesidades de formación SMS) lo consultan el administrador y el jefe de SMS. El resto ve el canal de envío, el aviso de reserva y los **documentos ya publicados y desidentificados**. Home no muestra el contador a quien no puede leer el expediente. La búsqueda del listado no recorre el relato ni el correo.

El relato original es inmutable. Quien lee el expediente puede pasar un reporte de abierto a en revisión y a cerrado, registrar una evaluación, y redactar un **extracto autorizado** para Maintenance. El extracto no es el expediente. Cerrar un reporte no lo envía a una autoridad y no libera una aeronave.

**Risk Register.** Peligro, consecuencia, probabilidad y severidad declaradas por el operador. No hay matriz universal ni aceptación formal de riesgo. Reabrir no acepta el riesgo. Completar una acción no cierra el peligro.

**Action Plans.** Propuesta → asignada → en curso → pendiente de verificación → cerrada, o ineficaz y vuelta a en curso. Cerrar exige la verificación de eficacia.

**Safety Documents.** Texto desidentificado, revisión SMS, revisión de operaciones, aprobación, versión y constancia de lectura. No se copia el relato reservado. Un documento en borrador o en revisión no se publica.

**Assurance.** Indicadores y cambios o auditorías internas. El valor lo declara el operador.

**Training.** Necesidad de formación SMS (referencia de audiencia). No es el módulo Training ni el portal del alumno.

Los PDF de documentos y acciones se guardan con `module=sms`. El reporte original no lleva adjunto.

## Qué no entra

Designar al jefe de operaciones como lector del original, un permiso separado para revelar identidades, correo (duda 6 cerrada), notificación a una autoridad, IA, firma digital certificada, una matriz de riesgo universal y el canal anónimo de un proveedor externo.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/sms/overview` | Conteos. Vacío si el perfil no lee el expediente |
| `GET` | `/sms/reports` | Expediente. Vacío si el perfil no puede leerlo. La búsqueda no recorre relato ni correo |
| `GET` | `/sms/reports/:id` | Ficha, extracto y revisiones. Reservado |
| `POST` | `/sms/reports` | Alta. El anónimo no guarda el correo. Cualquier perfil con el módulo |
| `POST` | `/sms/reports/:id/transition` | Abierto, en revisión o cerrado. Reservado. No reescribe el relato |
| `PUT` | `/sms/reports/:id/extract` | Extracto autorizado para Maintenance. Reservado |
| `GET` | `/sms/assessments` | Evaluaciones. Reservado |
| `POST` | `/sms/assessments` | Alta. Reservado |
| `POST` | `/sms/assessments/:id/transition` | Cambio de estado. Reservado |
| `GET` | `/sms/risks` | Peligros. Reservado |
| `POST` | `/sms/risks` | Alta. Reservado |
| `POST` | `/sms/risks/:id/transition` | Cambio de estado. Reservado |
| `GET` | `/sms/actions` | Planes. Reservado |
| `POST` | `/sms/actions` | Alta. Reservado |
| `POST` | `/sms/actions/:id/transition` | Cambio de estado. Cerrar exige verificación |
| `GET` | `/sms/documents` | Publicados desidentificados para quien tiene el módulo; todos si lee el expediente |
| `GET` | `/sms/documents/:id` | Ficha. El relato del reporte no viaja |
| `POST` | `/sms/documents` | Alta. Reservado |
| `POST` | `/sms/documents/:id/transition` | Revisión y aprobación. Aprobar exige desidentificación |
| `POST` | `/sms/documents/:id/read` | Constancia de lectura |
| `GET` | `/sms/indicators` | Indicadores. Reservado |
| `POST` | `/sms/indicators` | Alta. Reservado |
| `POST` | `/sms/indicators/:id/transition` | Cambio de estado |
| `GET` | `/sms/changes` | Auditorías y cambios. Reservado |
| `POST` | `/sms/changes` | Alta. Reservado |
| `POST` | `/sms/changes/:id/transition` | Cambio de estado |
| `GET` | `/sms/training-needs` | Necesidades de formación SMS. Reservado |
| `POST` | `/sms/training-needs` | Alta. Reservado |
| `POST` | `/sms/training-needs/:id/transition` | Cambio de estado |
| `POST` | `/files` | PDF con `module=sms`. No se adjunta al reporte original |

Migración `026_sms_master.sql`: evaluaciones, riesgos, acciones, documentos desidentificados, aseguramiento, necesidades de formación, extracto autorizado e historial.
