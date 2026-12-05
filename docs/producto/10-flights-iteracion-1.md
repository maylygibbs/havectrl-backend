# Flights — iteración 1

Alcance de Flights en la primera iteración. El corte sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md): **entra lo que la compañía registra con su base, formularios y reglas; queda fuera lo que exige un proveedor de pago** (mapa, ADS-B, clima, NOTAM, Lido, transmisión ATS). La ficha del módulo, en [03-modulos.md](03-modulos.md), remite aquí.

Origen: `HAVECTRL_V04_Flights.pdf`, FPL Venezuela (15 oct) y LOG (15 oct). Control de cambio 1: carpeta Flights del 6 de noviembre y Flights V2.0. El prototipo ya unifica el **mismo expediente de casillas** en dos papeles: OACI Doc 4444 Apéndice 2 e INAC/SNA Venezuela. Si origen, control de cambio y prototipo tienen una capacidad interna, esta iteración la implementa.

## Cómo se integran INAC y OACI

No son dos planes distintos. Las casillas 7 a 19 (y 3, 13, 15, 16, 18, 19) son el **modelo OACI**. El formulario INAC es ese mismo modelo con membrete del Instituto Nacional de Aeronáutica Civil / SNA, marca nacional/internacional y número de formulario. Cambiar de formato **conserva los datos**. DLA, CHG y CNL reutilizan identificación, salida, destino y casilla 22; el papel venezolano es el formulario conjunto. El manifiesto es anexo FPL (20 pasajeros por hoja). HAVECTRL prepara, valida, previsualiza e imprime. La presentación y la respuesta ATS se registran a mano, con evidencia. **No transmite** a INAC, ARO/AIS/COM, AFTN ni AMHS.

## Qué entra

Cuatro pestañas: **Flight Plan**, **Daily Log**, **Weight & Balance**, **Unit Converter**. Flight Planning de cálculo de rutas no es una pestaña (V2.0). Tracking y Weather no se muestran: dependen de API de pago y no se simula conexión. Entrar al módulo no elige el primer vuelo. Un alta abre el formulario vacío.

**Flight Plan.** Alta del vuelo (código, aeronave ya registrada que no sea simulador, fecha, origen, destino, EOBT). Formulario editable OACI o INAC, mensajes DLA/CHG/CNL y manifiesto. Estados documentales: borrador, preparado, presentado manualmente, aceptado según evidencia, cancelado. Presentado o aceptado exige evidencia. Generar PDF no significa que ATS aceptó el plan. El identificador ATS de la casilla 7 puede diferir de la matrícula. Un cambio posterior en Aircraft o Crew no reescribe un PDF ya emitido.

**Daily Log.** Bitácora del vuelo: tramos, minutos bloque/vuelo, ciclos, piloto, revisión. Confirmar suma una sola vez a Crew/Aircraft; no libera la aeronave. El conversor no aplica al LOG hasta que el tramo tenga el campo. Jefe de mantenimiento y técnico abren Flights en consulta de LOG; el plan y el peso y balance no se editan ahí. La revisión técnica sigue en Maintenance. King Air 350 y Learjet 45 son ejemplos de formato, no un límite de flota (duda 4 cerrada). Quién tiene `full` frente a `log` está en [19-roles-iteracion-1.md](19-roles-iteracion-1.md).

**Weight & Balance.** Calculadora preliminar (kg, m, estaciones, CG) **y** adjunto del documento externo. Los límites numéricos no sustituyen la envolvente AFM/POH ni autorizan el vuelo.

**Unit Converter.** Local, en el navegador. Magnitudes ya definidas; copiar incluye la unidad.

**Evento offline.** Se conserva la hora original del suceso al sincronizar.

## Qué no entra

Mapa, Flight Tracking, meteorología, NOTAM, motor de rutas, transmisión ATS, gastos dentro de Flights, asistente, OCR, firma digital certificada y correo (duda 6 cerrada). Una consulta que no existe no se presenta como “sin NOTAM”.

## Rutas

| Método | Ruta | Efecto |
| --- | --- | --- |
| `GET` | `/flights` | Lista |
| `POST` | `/flights` | Alta y tramo inicial. Borrador de plan |
| `GET` | `/flights/:id` | Detalle, plan, LOG, tramos, peso y balance |
| `PUT` | `/flights/:id` | Edición del vuelo |
| `PUT` | `/flights/:id/plan` | Formulario OACI/INAC, mensaje, manifiesto |
| `PUT` | `/flights/:id/log` | Bitácora. Confirmada acredita una sola vez |
| `PUT` | `/flights/:id/weight-balance` | Hoja de cálculo preliminar |
| `POST` | `/flights/:id/legs` | Alta de tramo |
| `PUT` | `/flights/legs/:legId` | Edición de tramo |
| `DELETE` | `/flights/legs/:legId` | Baja lógica del tramo |
| `POST` | `/flights/offline-events` | Evento con hora original |
| `POST` | `/files` | PDF con `module=flights` |

Migración `006_flight_legs.sql`: tramos. Migración `023_flights_master.sql`: formulario, W&B, LOG confirmado y eventos offline.
