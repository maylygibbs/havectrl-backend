# UI alineada al Anexo Visual

Documento técnico de la maquetación frontend según `HAVECTRL_Anexo_Visual.pdf` (12 láminas).

## Fuentes de diseño

| Fuente | Uso |
| --- | --- |
| `HAVECTRL_Anexo_Visual.pdf` | Láminas de interfaz (estructura, tabs, layout) |
| `design-assets/marketing/source-pack-20261021/` | Pack oficial de heroes y logos (2026-10-21) |
| `design-assets/anexo-laminas/sheet-*.png` | Extracción de láminas PDF (referencia, no runtime) |
| `havectrl-frontend/public/heroes/` | Banners servidos por Vite |
| `havectrl-frontend/public/logo-havectrl.png` | Logo sin fondo en login, sidebar y settings |

## Heroes por módulo (assets oficiales)

| Módulo | Archivo | Origen |
| --- | --- | --- |
| Home | `heroes/hero-home.jpeg` | Prototipo `public/modules/home.jpeg` (jet al atardecer) |
| Flights | `heroes/hero-flights.jpeg` | Prototipo `public/modules/flights.jpeg` |
| Operations | `heroes/hero-operations.jpeg` | Prototipo `public/modules/operation-services.jpeg` |
| Maintenance | `heroes/hero-maintenance.jpeg` | Prototipo `public/modules/maintenance.jpeg` |
| SMS | `heroes/hero-sms.jpeg` | Prototipo `public/modules/sms.jpeg` |
| Communication | `heroes/hero-communication.jpeg` | Prototipo `public/modules/communication.jpeg` |
| Library | `heroes/hero-library.jpeg` | Prototipo `public/modules/aviation-library.jpeg` |
| Crew | `heroes/hero-crew.jpeg` | Prototipo `public/modules/crew.jpeg` |
| Aircraft | `heroes/hero-aircraft.jpeg` | Prototipo `public/modules/aircraft.jpeg` |
| Training | `heroes/hero-training.jpeg` | Prototipo `public/modules/training.jpeg` |

Detalle de rutas: `design-assets/marketing/README.md`.

## Shell

- Sidebar oscura con logo, módulos e identidad de usuario.
- Barra superior con búsqueda, reloj e idioma.
- Área de contenido clara con paneles y tablas.

## Módulos montados

| Módulo | Tabs (Anexo) | Hero | Layout |
| --- | --- | --- | --- |
| Home | — | `heroes/hero-home.jpeg` | Métricas + vuelos + flota + actividad |
| Settings | General, Units, Alerts, Roles, Templates, Integrations | — | Perfil compañía + usuarios |
| Crew | Data, Schedule, Experience | `hero-crew.jpeg` | Master-detail + CRUD; alta/edición en modal |
| Aircraft | Aeronaves, Simuladores, Modelos | `hero-aircraft.jpeg` | Lista a la izquierda y ficha al centro. En el activo: Resumen, Documentos, Discrepancias e Historial |
| Flights | Planning, Plan, Daily Log, W&B, Tracking, Weather, Converter | `hero-flights.jpeg` | Tabs + listados API; detalle de vuelo en `Modal`; búsqueda por grilla vía `DataTable` / `TableSearchBar` |
| Operations | Overview, Fees, Services, Payments, Documents | `hero-operations.jpeg` | Servicios y gastos |
| Maintenance | Overview, Inspections, Discrepancies, Orders, Components, History | `hero-maintenance.jpeg` | Tabs + tablas API |
| Communication | Calls, Meetings | `hero-communication.jpeg` | Meetings con datos; Calls placeholder |
| SMS / Library | — | `hero-sms.jpeg` / `hero-library.jpeg` | SMS: grilla fija + reporte en modal; Library catálogo |

## Componentes compartidos

- `src/ui/ModuleChrome.tsx` — hero, tabs, master list, status pills
- `src/ui/Modal.tsx` — diálogo modal para formularios de alta/edición (Crew, SMS)
- `src/ui/ConfirmModal.tsx` + `useConfirm` — confirmaciones de borrado lógico (sin `window.confirm`)
- `src/ui/FilePreviewModal.tsx` — vista previa de adjuntos (imagen / PDF) en modal ancho
- `src/ui/table.tsx` — tablas y panel de detalle
- `src/modules/*Page.tsx` — pantallas por módulo

## Nota de producto

Las pestañas siguen la estructura del anexo. Los flujos profundos (mapa de ruta, video call, conversor, etc.) quedan como layout/placeholder cuando la API de la iteración aún no los expone. Los listados y CRUD existentes siguen operativos.
