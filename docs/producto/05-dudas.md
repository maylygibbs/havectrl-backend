# Dudas abiertas

No bloquean el documento de alcance. Sí bloquean implementar el punto afectado. Hasta responder, se aplica la opción más estrecha.

Cerradas: 1, 2, 3, 4, 6 y 7. **Abierta: 5** (supervisor de línea, revisor financiero, control documental y si los cargos serán configurables).

## 1. Quién lee el expediente SMS

El resumen MVP, la presentación y el volumen 01 dicen que el original lo consultan tres cargos: administrador principal, jefe de operaciones y jefe de SMS.

El manual de roles v1.4, posterior, dice que la gestión completa es del administrador y del jefe de SMS. En su matriz de diez perfiles no existe “jefe de operaciones”. El jefe de pilotos solo puede reportar.

**Decisión en vigor (21 nov 2026):** el original lo leen el administrador y el jefe de SMS. Jefe de operaciones no. Quien tiene el módulo puede enviar un reporte y ver documentos ya publicados y desidentificados. Operaciones recibe extractos y acciones, no el relato ni la identidad. Si un explotador une accountable manager y director de operaciones en la misma persona, se le asignan los dos perfiles. No hay un permiso aparte para revelar identidades. Ver [13-sms-iteracion-1.md](13-sms-iteracion-1.md) y [19-roles-iteracion-1.md](19-roles-iteracion-1.md).

## 2. Marca de la aplicación y marca del cliente

Los manuales fijan logo HAVECTRL y paleta negra, blanca, plateada y azul cielo. El logo del operador entra solo en los PDF.

La arquitectura ya creada guarda colores distintos por tenant.

**Decisión en vigor (opción B):** cada cliente pinta la aplicación con sus colores de `branding` (`primary_color`, `accent_color`). El logo HAVECTRL permanece en la app. El logo del operador entra en PDF exportados cuando existan.

## 3. Qué entra en “mantenimiento básico”

El volumen 06 describe siete pestañas, inventario incluido. El resumen MVP incluye inspecciones, discrepancias, acciones, evidencia y seguimiento, y aparta inventario y órdenes avanzadas.

**Decisión en vigor (21 nov 2026):** la aeronavegabilidad continua en esta plataforma es el ciclo técnico del activo, no el almacén. Entran las siete pestañas ya montadas: Overview, Log Review, Inspections, Discrepancies, Work Orders, Components & Materials (vida en el activo, instalación, remoción y pedido de material) e History. Liberar no es cerrar una orden. Existencias, precios, stock y aprobación de compra **quedan fuera**: eso es almacén/CMMS, no el expediente de la aeronave. El pedido de material no paga ni autoriza la compra; eso sigue en Operations Services. Ver [12-maintenance-iteracion-1.md](12-maintenance-iteracion-1.md).

## 4. Plantillas iniciales del LOG

El manual del LOG nombra King Air 350 y Learjet 45 como bases iniciales. ¿Son las dos únicas plantillas del MVP o solo el ejemplo del formato?

**Decisión en vigor (21 nov 2026):** King Air 350 y Learjet 45 son **ejemplos de formato**, no las únicas aeronaves del producto. Un explotador con flota mixta no puede quedar limitado a dos tipos. Cualquier aeronave registrada tiene Daily Log. El modelo de la ficha puede sugerir libro y hoja; no bloquea el alta. La compañía agrega modelos. Ver [10-flights-iteracion-1.md](10-flights-iteracion-1.md).

## 5. Perfiles que el volumen 01 llama “propuesta”

Jefe de operaciones, supervisor de línea, revisor financiero y control documental no están en la matriz de diez perfiles. ¿El MVP implementa solo esos diez, y el resto se crea como cargo configurable sin pantallas nuevas?

El código de esta iteración **conserva** `jefe_operaciones` en el catálogo y lo mapea como operaciones de vuelo (como el jefe de pilotos). La lectura del original SMS ya está cerrada en la duda 1. Eso no decide los otros tres cargos ni si los cargos serán configurables. Ver [19-roles-iteracion-1.md](19-roles-iteracion-1.md).

## 6. Aviso por correo

Home y Settings hablan de correo y de no meter documentos personales en el aviso. No hay un proveedor elegido. ¿La iteración 1 se queda en la bandeja interna?

**Decisión en vigor (21 nov 2026):** la iteración 1 se queda en la bandeja interna (Home, Communication, alertas de la app). No hay correo saliente ni push: es un proveedor de pago y no está contratado. Aunque más adelante exista correo, el relato SMS, las identidades y los documentos personales **no salen** del expediente. Una convocatoria, un roster o un certificado interno no se envían por correo en este corte. Ver [18-home-iteracion-1.md](18-home-iteracion-1.md) y [16-settings-iteracion-1.md](16-settings-iteracion-1.md).

## 7. Corte de la iteración 1

Este documento toma la fase 1 entera (hitos 1A, 1B y 1C) como la iteración 1. Si la iteración 1 debe ser solo la base 1A, el resto de la fase 1 pasa a iteraciones intermedias. Hace falta confirmar ese corte antes de estimar.

**Decisión en vigor (21 nov 2026):** la iteración 1 **es la fase 1 completa** (1A, 1B y 1C): todo lo interno, sin APIs de pago. No se parte en iteraciones intermedias. Mapas, ADS-B, clima, NOTAM, Lido, correo y pasarela quedan en la fase 2 o aparte, según [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md).
