# Crew — iteración 1

Alcance de Crew en la primera iteración. El corte de la fase sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

Fuente: `HAVECTRL_V02_Crew.pdf` v1.1, el control de cambio `HAVECTRL_CREW_Especificacion_actualizada_2026-11-05.pdf` y el prototipo. Si el volumen y el resumen MVP chocan, manda [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md). El control de cambio manda sobre el volumen 02 en lo que el propietario decidió después.

## Qué entra

Tres pestañas: Data, Schedule y Experience. El prototipo enseña el caso de uso. El calendario de Schedule que ya está en el frontend se mantiene: es más compacto que el del prototipo y no se reemplaza.

Data. El alta de quien aparece en Tripulación se hace en Configuración → Usuarios y roles, con Crear usuario (datos básicos, vincular expediente y roles). Cargo, base y equipo no se piden en esa cuenta; se editan después en la ficha. Camisa, pantalón y calzado se editan en Tallas, en la misma ficha y aparte de cargo, base y equipo. Si el alta se pide desde un módulo, abre esa misma modal sobre Configuración. Al guardar con éxito vuelve al módulo de origen y deja abierta la ficha nueva. Cancelar también vuelve. Editar usuario desde la ficha abre la misma pantalla con Editar usuario. Al guardar o cancelar vuelve a esa ficha. Licencia, médico y el resto de documentos viven en la ficha, no en el alta. Entrar a Datos selecciona a la primera persona del directorio, salvo cuando se vuelve de un alta guardada: entonces queda la ficha nueva. El administrador es quien crea usuarios, porque Configuración es suya. Editar cargo, base o equipo sigue en la ficha de Crew.

La ficha ordena los documentos así: identidad, viaje, licencia, instructor, idioma, médico, formación, talla y otros. Cada documento pide país, autoridad y clasificación. Una licencia puede llevar una habilitación con designador de 2 a 4 caracteres y su función; ese designador no crea una aeronave. Si la renovación trae el documento anterior, solo lo sustituye cuando se acepta y la fecha efectiva ya llegó. Rechazarla deja el anterior vigente. El orden distinto por compañía se guarda con `PUT /crew/document-order`; la pantalla sigue el orden fijo. Cada documento tiene revisión y vigencia por separado: aceptado puede estar vencido, y uno futuro no desplaza al vigente. El trabajador propone; el responsable acepta. El PDF de una credencial se adjunta en el formulario de ese documento y queda vinculado a él. Es opcional al guardar y se puede añadir al editar la misma fila. Un archivo nuevo conserva el anterior. Un archivo sin credencial queda aparte. Subir el archivo no acepta el documento ni habilita a la persona. Los archivos van con `POST /files` (`module=crew`, `entityId` del trabajador, `recordId` de la credencial cuando corresponde).

Schedule publica el rol de servicio a mano sobre el calendario compacto: día, semana y mes, filtros por actividad y estado, alta en blanco o sobre un día vacío. Pulsar una programación la selecciona. Un borrador ofrece editar, publicar y desactivar. Si ya está en el rol, Guardar en Editar deja el cambio publicado y Publicar no se vuelve a ofrecer. Quien no publica solo pide un cambio. Editar abre el formulario. El arrastre solo cambia el día. El día operativo es el de America/Caracas. **Hoy y el futuro se planifican.** Un día pasado se ve en otro color, como deshabilitado: no hay alta, ni arrastre hacia ese día, ni borrador de guardias que empiece ahí. Consultar una asignación ya existente de un día pasado sí; enmendarla en el mismo día conserva el identificador. Lo que de verdad voló se registra en Flights/LOG. Datos, Programación y Experiencia paginan cada uno su propio `GET /crew` (`page`, `pageSize` 20, `q` y filtros). El pager de Programación vive en el tablero y, al cambiar de página, redibuja esas personas. El directorio de Datos no es el de Experiencia. Las actividades son vuelo, trabajo, guardia, día libre, descanso, formación, ausencia, vacaciones, posicionamiento e indisponible. Día libre, descanso, ausencia y vacaciones no son lo mismo. El directorio filtra por equipo y el horizonte del documento se elige en 7, 30, 60 o 90 días.

El botón, el título del modal y la tarea se llaman **Asignar**. El alta en blanco abre el formulario vacío y la persona es el primer campo; pulsar un día vacío trae a esa persona y ese día. La captura pide actividad del catálogo, descripción breve de 2 a 100 caracteres, intervalo con fecha y hora completas en 24 h, zona UTC o America/Caracas (fin posterior al inicio; al cruzar medianoche, la fecha siguiente), función ejercida, base/lugar y referencia de vuelo, tarea o curso. Se persiste el instante en UTC y la zona de origen. El alta nace en borrador; cancelar exige motivo. Programar no acredita horas. El reloj de 12 h del navegador no se usa. Si la actividad es vuelo, se elige un vuelo ya cargado.

El borrador de guardias rota a las personas visibles, con horarios 08:00–14:00 y 14:00–19:00 en hora de Caracas. Antes de guardar, la pantalla muestra persona, horario y solapes. Si hay solape, guardar exige confirmación. Se guarda como borrador. No crea vuelos y no publica. Repetir el mismo lote no duplica. Cambiar la persona de una actividad que no es vuelo se hace en esa misma edición y conserva el identificador; entra por `PUT /crew/assignments/:id` con `workerId`. Una actividad de vuelo no cambia de persona por esa vía: el equipo se guarda entero.

El equipo de un vuelo se arma en Equipo de vuelo. Son de 1 a 30 personas, sin repetir a nadie, con un solo instructor, un piloto al mando y un primer oficial. El alta abre el formulario vacío. La pantalla muestra los solapes antes de guardar y, si los hay, pide confirmación. El guardado es uno solo (`POST /crew/flight-teams`) y queda en borrador. Programar el equipo no acredita horas.

Cada jefe publica solo su equipo (`admin`, `jefe_operaciones`, `jefe_pilotos`, `jefe_cabina`, `jefe_mantenimiento`, `jefe_despacho`). El trabajador de línea no publica. El calendario publicado es general: verlo no abre el expediente personal. Pasaportes, licencias, médico y archivos quedan en el propio expediente o en el del equipo del jefe. Detalle en [19-roles-iteracion-1.md](19-roles-iteracion-1.md). El trabajador pide un cambio; el calendario no se mueve hasta que se aprueba y se publica.

Experience muestra horas (un decimal) del LOG confirmado: los totales, las ventanas de 3, 6 y 12 meses, el gráfico de los últimos 12 meses y las horas por matrícula y por función. El simulador no suma vuelo real y en el gráfico va aparte del vuelo. El saldo inicial sin fecha no se reparte por meses ni entra en el gráfico. El rol previsto no acredita horas. La experiencia previa elige categoría (vuelo real, simulador, técnico, despacho, cabina o línea). Noche e instrumentos no superan el total y solo aplican a vuelo o simulador. Una fecha futura se rechaza. Solo lo aceptado suma. Una corrección nacida del LOG se hace en Flights.

Experience sale del LOG confirmado de quien realmente voló o trabajó. El rol previsto no acredita horas. El simulador no suma vuelo real. El saldo inicial sin fechas no se reparte por meses inventados.

La pantalla es un directorio a la izquierda y la ficha a la derecha. El banner es `havectrl-frontend/public/heroes/hero-crew.jpeg`, la misma foto del prototipo (`public/modules/crew.jpeg`). El título queda a la izquierda. Todos los banners de módulo comparten esa altura: 15.3125rem.

Borrar un trabajador es baja lógica: `deleted_at`, `status = inactive`, y en cascada sus asignaciones, experiencia y documentos. El registro permanece.

## Qué no entra

El generador con cobertura mínima, cuotas de libres, fatiga, descanso, equidad, bloqueo y regeneración queda fuera. El control de cambio del 5 de noviembre lo deja pendiente. El borrador de guardias de esta iteración no lo reemplaza. También quedan fuera el aviso por correo al publicar (duda 6 cerrada: bandeja interna), la confirmación de lectura, el CV, el diseñador de campos y acreditar horas a cabina, técnicos, servicios o Training como si hubieran volado.

Tampoco entran el OCR que solo propone campos, el asistente de Crew, el calendario ancho del prototipo ni el catálogo regulatorio de todos los países. El directorio parte del retrato ficticio de ejemplo (hombre o mujer según el primer nombre). Desde la ficha se puede reemplazar con JPG, PNG o WebP de hasta 5 MB; la última imagen se muestra en el directorio y en el expediente. No es una foto de identidad.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/crew` | Lista vivos |
| `GET` | `/crew/:id` | Detalle, asignaciones, experiencia, documentos y adjuntos |
| `POST` | `/crew` | Alta |
| `PUT` | `/crew/:id` | Edición parcial |
| `DELETE` | `/crew/:id` | Baja lógica |
| `POST` | `/crew/:id/documents` | Alta de documento |
| `PUT` | `/crew/documents/:documentId` | Edición parcial |
| `DELETE` | `/crew/documents/:documentId` | Baja lógica |
| `GET` / `POST` / `DELETE` | `/crew/assignments` y `/crew/:id/assignments` | Rol manual |
| `PUT` | `/crew/assignments/:id` | Edita. Si no es vuelo, puede cambiar de trabajador y conserva el id |
| `GET` / `PUT` | `/crew/document-order` | Orden de categorías de la compañía. Lo guarda el administrador |
| `POST` | `/crew/standby-rotation` | Borrador de guardias. `preview: true` devuelve el lote y los solapes sin guardar. Si hay solape, guardar lleva `acknowledgeConflicts: true`. El mismo `batchId` no duplica |
| `POST` | `/crew/flight-teams` | Equipo de un vuelo ya cargado, en un solo guardado. `preview: true` devuelve los solapes. Si los hay, guardar lleva `acknowledgeConflicts: true` |

Tabla `crew.worker_documents`, migraciones `007_crew_worker_documents.sql`, `015_crew_change_control.sql` y `029_crew_assignment_capture.sql`.
