# Operations Services — iteración 1

Alcance de Operations Services en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, archivos y reglas; queda fuera lo que exige un proveedor de pago** (pasarela, catálogo oficial de tarifas, OCR, correo). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

Origen: `HAVECTRL_V05_Operations_Services.pdf` v1.0 (9 oct 2026). Control de cambio 1: carpeta Operation Services del 6 de noviembre. El prototipo ya trae el ciclo manual completo: beneficiario, cantidades de entrega, obligaciones, comprobantes y historial de revisiones. Si origen, control de cambio y prototipo tienen una capacidad interna, esta iteración la implementa. La experiencia de uso no copia el prototipo al pie de la letra.

## Qué entra

Cinco pestañas: **Flight Overview**, **Airport Fees**, **Operational Services**, **Payments**, **Documents & Expenses**. Entrar al módulo no elige el primer registro ni el primer vuelo. Un alta abre el formulario vacío. En un modal, Cancelar a la izquierda y la acción principal a la derecha.

**Flight Overview.** Cuenta tasas, servicios, gastos y pagos. Muestra saldos **por moneda** (USD, EUR y VES no se suman). Tareas internas (pendiente, en curso, completada, cancelada) con responsable y vencimiento. El vuelo es un filtro opcional.

**Beneficiarios.** Proveedor o autoridad. Verificar exige la fuente escrita. Validar una tasa, confirmar un servicio o aprobar un gasto exige un beneficiario ya verificado.

**Airport Fees.** Liquidación por aeropuerto. Estados: borrador → por validar → validado (crea la obligación) o cancelado. Validar no paga.

**Operational Services.** Combustible, handling, catering, transporte, HOTAC u otro. Solicitud registrada a mano (canal, destinatario, mensaje). Cotización, confirmación con evidencia, entrega parcial o completa con cantidades acumuladas. Unidades y tipo de combustible son catálogo interno. Una entrega **no** actualiza el LOG, Crew, Aircraft ni el peso y balance. La cotización **no** es un gasto.

**Documents & Expenses.** Único alta de gasto. El autor sale de la sesión. Solo el autor presenta. Otra persona revisa y aprueba. El autor no aprueba el suyo. Devuelto abre una versión nueva; la anterior queda. Aprobar crea la obligación.

**Payments.** Liquida una obligación (tasa validada o gasto aprobado). La moneda coincide. Un pago confirmado no pasa el saldo. Registrar el comprobante no crea otro gasto y no mueve el dinero. HAVECTRL guarda el enlace `http`/`https` y el PDF declarado. Confirmar exige comprobación independiente escrita.

Cada transición guarda motivo, actor y revisión. Un mismo documento no crea dos importes. El importe es mayor que cero, salvo justificación de cero al validar o aprobar.

## Qué no entra

Pasarela, movimiento de dinero, correo (duda 6 cerrada), catálogo oficial de tarifas, OCR, firma digital certificada, conversión de moneda, un pago a varias obligaciones, anticipos y el paquete impreso compuesto. El botón del enlace oficial no simula un cobro.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/operations/overview` | Conteos, saldos por moneda, obligaciones abiertas |
| `GET` | `/operations/parties` | Beneficiarios vivos |
| `POST` | `/operations/parties` | Alta |
| `PUT` | `/operations/parties/:id` | Edición |
| `GET` | `/operations/services` | Tasas o servicios. Query `kind=fee` u `operational` |
| `GET` | `/operations/services/:id` | Ficha, obligación y revisiones |
| `POST` | `/operations/services` | Alta en borrador o solicitado |
| `PUT` | `/operations/services/:id` | Edición si no está cerrado |
| `POST` | `/operations/services/:id/transition` | Cambio de estado con motivo |
| `GET` | `/operations/expenses` | Gastos vivos |
| `GET` | `/operations/expenses/:id` | Ficha, obligación y revisiones |
| `POST` | `/operations/expenses` | Alta. Autor = sesión |
| `PUT` | `/operations/expenses/:id` | Edición en borrador o devuelto |
| `POST` | `/operations/expenses/:id/transition` | Presentar, revisar, aprobar o devolver |
| `POST` | `/operations/expenses/:id/revise` | Versión nueva desde un gasto devuelto |
| `GET` | `/operations/payments` | Pagos vivos |
| `POST` | `/operations/payments` | Alta contra una obligación |
| `POST` | `/operations/payments/:id/transition` | Confirmar, rechazar o revertir |
| `GET` | `/operations/tasks` | Tareas del overview |
| `POST` | `/operations/tasks` | Alta |
| `POST` | `/operations/tasks/:id/transition` | Cambio de estado |
| `POST` | `/files` | PDF con `module=operations` |

Migración `011_operations_payments.sql`: pagos y URL oficial. Migración `024_operations_master.sql`: beneficiarios, cantidades, obligaciones, tareas, revisiones y el ciclo de estados.
