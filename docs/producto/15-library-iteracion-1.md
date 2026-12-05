# Aviation Library — iteración 1

Alcance de Aviation Library en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, archivos y reglas; queda fuera lo que exige un proveedor de pago.** La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

Origen: `HAVECTRL_V08_Aviation_Library.pdf` v1.0 (9 oct 2026). Control de cambio 1: carpeta Library del 6 de noviembre (misma entrega de diseño que Crew; no hay PDF de especificación aparte en esa entrega). El prototipo muestra el expediente enriquecido, el flujo de publicación y el asistente apagado. Si origen, control de cambio y prototipo ya tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra.

## Qué entra

Un original, una edición. Pestañas **Documentos**, **Lector**, **Revisiones**, **Marcadores**. **Administración** solo para el administrador. **Asistente IA** se muestra cerrado: no hay proveedor ni se envía ningún documento.

El directorio agrupa por categoría, busca en metadatos (título, código, emisor, edición, referencia) y filtra estado, idioma y país. Pagina. Entrar a la vista no abre el primer documento: muestra bienvenida. Abrir un registro lleva al lector de esa edición.

Alta: código, título, categoría, edición, idioma y referencia de familia. El resto (emisor, fuente, licencia, vigencia, audiencia, flota, colección, enlace oficial HTTPS, permisos de descarga/impresión) se completa al editar. Las ediciones del mismo manual comparten la referencia; cada una es un registro nuevo. El PDF original se adjunta al registro. Un enlace oficial no simula un archivo local.

Quien tiene el módulo registra un **borrador**. Puede pasarlo a revisión. Un administrador aprueba y publica. Publicar como vigente exige emisor, fuente, licencia, edición verificada, fecha efectiva alcanzada y un PDF o un enlace oficial. La edición vigente anterior de esa familia pasa a sustituida en la misma operación. El catálogo de lectura muestra vigente y sustituido de audiencia organización, si la licencia no venció. Borrador, en revisión, aprobado y retirado quedan en Administración y, para el autor, en “mis borradores”.

El lector pide elegir el documento. Si hay PDF, lo abre en la ficha (página, zoom nativo). Si no hay archivo, lo dice y ofrece la fuente oficial. Una edición sustituida avisa y enlaza a la vigente. Guardar, publicar o leer **no** certifica competencia ni sustituye el original.

Un marcador guarda página y nota de quien inició sesión, sobre una edición vigente o sustituida visible. No se ve el marcador de otra persona. Una edición nueva no mueve la página guardada. Si se retira el acceso, el marcador deja de abrir el original.

Revisiones: línea de ediciones de la familia y **comparación visual** de dos PDF. No se presenta como diferencia automática ni como enmienda oficial.

Administración: catálogo completo, transiciones, historial de versiones internas y constancia de lectura (persona, edición, fecha). La constancia no demuestra entrenamiento.

Descarga e impresión siguen la licencia declarada en la ficha. Ver el original no equivale a descargarlo. Un administrador puede consultar un archivo con licencia vencida; un lector no.

## Qué no entra

- Consulta a un modelo de IA, citas generadas, traducción automática ni envío de PDF a un proveedor.
- OCR, índice de texto del archivo, miniaturas generadas ni diferencia automática de páginas.
- Suscripción OACI, AIP u otra fuente de actualización pagada. HAVECTRL no incorpora sola esas publicaciones.
- Correo de avisos, acuse automático a un grupo y políticas offline (duda 6 cerrada).
- Resaltados dentro del PDF, carpetas compartidas de notas ni distribución a otra compañía.
- Revisores delegados distintos del administrador (la matriz de perfiles no los nombra).

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/library/documents` | Catálogo visible para ese perfil. Query `category`, `status`, `language`, `country`, `reference`, `mine` |
| `GET` | `/library/categories` | Categorías con conteo del catálogo visible |
| `GET` | `/library/documents/:id` | Ficha, familia, archivo y edición vigente de la referencia |
| `POST` | `/library/documents` | Alta en borrador |
| `PUT` | `/library/documents/:id` | Edición de metadatos (borrador / en revisión; administrador en los demás) |
| `POST` | `/library/documents/:id/transition` | Cambio de estado con fundamento |
| `GET` | `/library/documents/:id/revisions` | Versiones internas conservadas |
| `GET` | `/library/bookmarks` | Marcadores de la sesión |
| `POST` | `/library/bookmarks` | Alta de marcador propio |
| `PUT` | `/library/bookmarks/:id` | Edita la nota propia |
| `DELETE` | `/library/bookmarks/:id` | Baja lógica del marcador propio |
| `POST` | `/library/acknowledgments` | Constancia de lectura de una edición visible |
| `GET` | `/library/acknowledgments` | Constancias propias, o todas si es administrador |
| `POST` | `/files` | PDF con `module=library` y el id del documento |
| `GET` | `/files/:id/download` | Bytes del original si la ficha es visible. `intent=download` exige `allow_download` |

Migración `014_library_editions.sql`: referencia, enmienda y marcadores. Migración `021_library_master.sql`: expediente enriquecido.
