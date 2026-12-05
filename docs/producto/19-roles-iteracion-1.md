# Roles — iteración 1

Alcance de perfiles y permisos en la primera iteración. El corte de la fase sigue en [04-apis-e-iteraciones.md](04-apis-e-iteraciones.md). La duda 1 de [05-dudas.md](05-dudas.md) está cerrada: el original SMS lo leen administrador y jefe de SMS. La duda 5 sigue abierta.

Fuente: `HAVECTRL_Manual_Roles_y_Permisos_V1_4.pdf` (15 oct 2026), el volumen 01, el prototipo (`lib/policy.ts`) y `src/access.ts`. Si el volumen 01 nombra un cargo que el manual de diez perfiles no trae, el código lo conserva cuando ya está en el catálogo; no inventa pantallas nuevas.

## Qué es el calce

El **calce** es si lo documentado coincide con lo que el código concede. No es un rol. Tres capas:

1. **Módulo.** El menú y `assertModule`. Si el perfil no trae el módulo, la pantalla no se muestra y la API rechaza.
2. **Función dentro del módulo.** Ver no es Total. Consultar el calendario no es abrir pasaportes. Ver el LOG no es editar el FPL.
3. **Ámbito de personas.** Propio expediente, equipo del jefe, o toda la compañía.

`GET /auth/login` y `GET /auth/me` devuelven `modules` y `capabilities`. El front oculta botones con eso. El backend vuelve a comprobar: ocultar un menú no autoriza.

## Catálogo que sí está

El administrador asigna uno o más códigos. El acceso es la unión. `jefe_operaciones` **se queda** en el catálogo.

| Código | Origen | Módulos | Notas de esta iteración |
| --- | --- | --- | --- |
| `admin` | Matriz v1.4 | Todos, incluido Settings | Único que abre Configuración. Lee el expediente SMS. Publica roster. Edita aeronaves. |
| `jefe_operaciones` | Volumen 01 y prototipo. No está en los diez del v1.4 (duda 5 abierta) | Home, Crew, Aircraft, Flights, Operations, SMS, Communication, Library | Se mapea como operaciones de vuelo, como el jefe de pilotos. **No** lee el expediente SMS original (duda 1 cerrada). **No** abre Settings ni Maintenance. Publica roster y ve todos los expedientes de Crew. Aircraft en consulta. |
| `jefe_pilotos` | Matriz v1.4 | Igual que operaciones de vuelo | Flights completo. Roster. Todos los expedientes de Crew. Aircraft en consulta. |
| `jefe_sms` | Matriz v1.4 | Home, Crew, Aircraft, SMS, Communication, Library | Lee el expediente SMS original, con el administrador. |
| `jefe_cabina` | Matriz v1.4 | Línea: Home, Crew, Aircraft, SMS, Communication, Library | Publica el roster de cabina. Ve expedientes del equipo `cabin`. |
| `jefe_mantenimiento` | Matriz v1.4 | Incluye Maintenance y Flights | Edita Aircraft. En Flights solo consulta el LOG. Publica roster de `maintenance`. |
| `jefe_despacho` | Matriz v1.4 | Operaciones de vuelo | Flights completo. Publica roster de `operations`. Expedientes de ese equipo. |
| `piloto`, `piloto_al_mando`, `primer_oficial` | Matriz + legado `piloto` | Operaciones de vuelo | Flights completo. Expediente propio. Pueden reportar un hallazgo desde Aircraft. No publican roster. No editan la ficha de aeronave. |
| `tripulante_cabina` | Matriz v1.4 | Línea | Calendario general. Expediente propio. |
| `despachador` | Matriz v1.4 | Operaciones de vuelo | Flights completo. Expediente propio. No publica el roster (eso lo hace el jefe). |
| `tecnico` | Matriz v1.4 | Incluye Maintenance y Flights | Edita Aircraft. En Flights solo consulta el LOG. Expediente propio. |
| Roles académicos | Prototipo | Training (+ Library/Home; el alumno interno también Crew) | Escriben programas `admin`, `jefe_instruccion` y `coordinador_formacion`. El resto lee. |

No se implementan en esta iteración, y la duda 5 sigue abierta: supervisor de línea, revisor financiero y control documental.

## Qué entra por función

**Aircraft.** Consulta para quien tiene el módulo. Alta, edición, documentos, equipos, contadores y archivos: `admin`, `jefe_mantenimiento`, `tecnico`. Reportar un hallazgo desde Aircraft queda abierto para quien ve el módulo; nace en estado `open`. Cerrar, diferir o liberar sigue en Maintenance.

**Flights.** `full` (plan, LOG, peso y balance, alta): administrador, jefes de operaciones/pilotos/despacho, piloto al mando, primer oficial, piloto legado y despachador. `log`: jefe de mantenimiento y técnico, consulta de bitácora; el plan no se muestra. La revisión técnica del LOG sigue en Maintenance. Tracking no existe en esta iteración (RP11–RP14: nadie puede abrirlo).

**Crew.** El calendario publicado es general: ver la programación no abre pasaportes, licencias ni notas médicas. El expediente personal (documentos, archivos, correo, médico) es propio, del jefe de ese equipo, o de administrador / jefe de operaciones / jefe de pilotos. Cada jefe publica su equipo. El trabajador pide un cambio; el calendario no se mueve hasta que se aprueba y se publica. `GET /crew/assignable-flights` exige poder publicar.

**SMS.** El original lo leen administrador y jefe de SMS. Jefe de operaciones no. Quien tiene el módulo puede enviar un reporte. Duda 1 cerrada.

**Training.** Lo abren los perfiles académicos y el administrador. Escriben tres. Detalle en [17-training-iteracion-1.md](17-training-iteracion-1.md).

**Settings.** Solo `admin`.

## Capacidades de sesión

```
aircraftWrite, flights ('none' | 'log' | 'full'), rosterPublish, smsFile, trainingWrite, settingsAdmin
```

Código: `sessionCapabilities` en `src/access.ts`. El front no inventa un permiso que la sesión no trae.

## Qué no entra

Diseñador de cargos, roles configurables por compañía, Flight Tracking, ampliar la lectura SMS a jefe de operaciones, ni decidir los tres cargos de la duda 5. Un perfil que no está en `modules` no se delata en Home.
