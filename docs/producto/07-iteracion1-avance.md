# Avance de la iteracion 1

Registro tecnico de lo ya entregado en codigo. No sustituye el corte de [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md).

## Soft delete

Todas las tablas de datos del tenant llevan `deleted_at timestamptz` (migracion `004_soft_delete_and_locale.sql`). Los listados y los conteos de Home filtran `WHERE deleted_at IS NULL`.

Borrar un trabajador de Crew pone `deleted_at = now()`, marca `status = 'inactive'` y desactiva en cascada logica sus `assignments`, `experience` y `worker_documents`. El registro permanece en la base.

## Idioma

`identity.users.preferred_language` admite `en` (por defecto) o `es`. El login y `GET /auth/me` lo devuelven. `PATCH /settings/language` lo actualiza para cualquier perfil autenticado (no exige el modulo Settings).

## Crew

Alcance, pantallas y rutas: [08-crew-iteracion-1.md](08-crew-iteracion-1.md).

## Marca de la aplicacion

Logo HAVECTRL fijo en el frontend. Cada tenant aplica `primary_color` y `accent_color` de su tabla `branding` a acentos, botones y barra superior (opcion B de la duda 2). El logo del operador queda para PDF exportados.

## Home alineado al Anexo Visual

Alcance, pantallas y rutas: [18-home-iteracion-1.md](18-home-iteracion-1.md). El shell usa sidebar oscura con iconos, contenido claro, busqueda y reloj. Home muestra hero con frase de marca (sin matrícula inventada), cards por modulo permitido, hoy por estado (vuelos, FPL/LOG, Mx, gastos y colas del ámbito), vuelos del dia, flota con técnica y movimiento separados, alertas internas, actividad reciente y barra de fuentes. Fuente visual: `HAVECTRL_Anexo_Visual.pdf` lamina Home. La foto del hero vive en `havectrl-frontend/public/heroes/hero-home.jpeg` (la misma del prototipo).

## Modulos montados al Anexo Visual

Todas las pantallas principales siguen las 12 laminas del anexo: heroes por modulo (`public/heroes/`), tabs (Crew/Aircraft/Flights/Operations/Maintenance/Communication/Settings) y layouts master-detail donde el anexo lo indica. Detalle tecnico en `/docs/tecnico/ui-anexo-visual.md` y criterio de negocio en `/docs/negocio/ui-modulos.md`. Las laminas extraidas viven en `design-assets/anexo-laminas/` (no se sirven en runtime).

## Assets de marketing (2026-10-21)

Pack oficial integrado en `havectrl-frontend/public/` (heroes + logos) y archivado en `design-assets/marketing/source-pack-20261021/`. Mapeo en `design-assets/marketing/README.md`.

## Iteracion 1A (en curso)

- Detalle de Crew y Aircraft devuelto en forma plana para la UI (assignments, experience, documents, discrepancies, flights).
- Schedule manual: `GET/POST/DELETE` en `/crew/assignments` y `/crew/:id/assignments`.
- Settings: `GET /settings/company` (branding del tenant).
- Matriz de acceso cubierta por `access.spec.ts`.
- Checklist 1A: `docs/tecnico/iteracion-1a-checklist.md`.
- Checklist cierre MVP (1A+1B+1C): `docs/tecnico/iteracion-1-cierre.md`.

## Training

Alcance, pantallas y rutas: [17-training-iteracion-1.md](17-training-iteracion-1.md). El listado de la cuenta (Tripulación y/o Formación) se persiste en `crew.workers.listings`. El portal SP-01 queda fuera.

## Roles

Alcance, catálogo y calce módulo / función / expediente: [19-roles-iteracion-1.md](19-roles-iteracion-1.md). Jefe de operaciones se conserva. Las dudas 1, 2, 3, 4, 6 y 7 están cerradas. La duda 5 sigue abierta.

## Pruebas

`npm test` (Vitest) cubre normalizacion de Crew, mapeo de unicidad Postgres y matriz de acceso (SMS reservado, módulos por perfil, Ver/Total de Aircraft y Flights, publicación del roster).
