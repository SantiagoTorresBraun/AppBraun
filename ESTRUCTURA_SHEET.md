# Estructura del Google Sheet — hojas, campos y cómo se relacionan

Qué columna es cada cosa en `BD_BRC`, cómo se llama ese mismo dato adentro de la app, y
qué hojas se cruzan con cuáles.

Las hojas y quién las escribe están en [ALMACENAMIENTO_DATOS.md](ALMACENAMIENTO_DATOS.md#3-google-sheet--hojas-y-qué-guarda-cada-una).
Acá está el **detalle campo por campo**, que es lo que hace falta para entender por qué el
Agente de IA puede responder "cuántos kg de garbanzo 7mm se cargaron en agosto" cuando el
producto vive en una hoja y la fecha en otra.

**Todo lo de este archivo está verificado contra el código**, no contra la memoria: los
índices de columna salen de `insertarFilaOrden()` y del `doGet()` de
[01_backend_principal.gs](01_backend_principal.gs).

---

## 1. El modelo relacional en una imagen

```
                    ┌──────────────────────┐
                    │       Orden          │   ← 1 fila = 1 camión controlado
                    │  Id_Carga (clave)    │      Acá vive la FECHA
                    │  Fecha, chofer,      │
                    │  checklist, ESTATUS  │
                    └──────────┬───────────┘
                               │ Id_Carga
                 ┌─────────────┴─────────────┐
                 │                           │
     ┌───────────▼──────────┐    ┌───────────▼──────────────┐
     │      Producto        │    │   Contrato Comercial     │
     │  1 fila = 1 producto │    │  1 fila = 1 contrato /   │
     │  dentro de la carga  │    │  carta de porte          │
     │  producto, calibre,  │    │  destino, Kg CP,         │
     │  lote, envase, kg    │    │  Kg Descarga             │
     └──────────────────────┘    └──────────────────────────┘

     ┌──────────────────────┐              ┌──────────────────────────┐
     │      Muestreo        │──Id_Muestreo─▶│    Muestreo_Puntos      │
     │  1 fila = 1 muestreo │              │  1 fila = 1 punto        │
     └──────────────────────┘              └──────────────────────────┘

     Independientes (no se cruzan con nada):
     Control Calidad Garbanzo · Control de Calidad Mung · Tickets · Usuarios
```

**Ni `Producto` ni `Contrato Comercial` tienen fecha propia.** La fecha es la de su `Orden`.
Por eso el agente, al armar sus datasets, **copia la Fecha, el ESTATUS y el chofer de la
carga padre a cada renglón hijo**: así una pregunta por producto y por mes se resuelve en un
solo dataset, sin cruzar nada. Ver sección 7.

---

## 2. Hoja `Orden` — cabecera del Control de Carga

37 columnas. La columna 1 es la clave; el orden importa porque el backend escribe la fila
por posición (`appendRow`), no por nombre.

| # | Encabezado en el Sheet | Nombre en la app | Qué es |
|---|---|---|---|
| 1 | `Id_Carga` | `Id_Carga` | **Clave.** La genera la app (`BC-` o `PT-` + timestamp). Une con `Producto` y `Contrato Comercial`. |
| 2 | `Fecha` | `Fecha` | Fecha del control. **La única fecha de todo el árbol de la carga.** |
| 3 | `Archivo` | — | Heredada de AppSheet. **La app la deja vacía.** |
| 4 | `PDF` | — | Heredada de AppSheet. **La app la deja vacía.** |
| 5 | `Nombre y Apellido del chofer` | `Nombre_Chofer` | Texto libre — de ahí los duplicados de escritura (sección 8). |
| 6 | `Patente Chasis` | `Patente_Chasis` | Patente del camión. |
| 7 | `Patente Acoplado` | `Patente_Acoplado` | Patente del acoplado. |
| 8 | `Firma Chofer` | `Firma_Chofer` | Firma digital en base64. |
| 9 | `¿Aplica etiqueta?` | `Aplica_Etiqueta` | Checklist: SI / NO. |
| 10 | `Lona cubre y protege la carga` | `Lona_Protege` | Checklist: SI / NO. |
| 11 | `Piso chasis / acoplado libre de suciedad y otros granos` | `Piso_Libre_Suciedad` | Checklist: SI / NO. |
| 12 | `Piso y paredes chasis / acoplado libre de óxido` | `Libre_Oxido` | Checklist: SI / NO. |
| 13 | `Chasis y acoplados secos y exentos de insectos` | `Chasis_Secos_Insectos` | Checklist: SI / NO. |
| 14 | `Chasis y acoplados exentos de proliferación de hongos` | `Exentos_Hongos` | Checklist: SI / NO. |
| 15 | `Se instaló aislante en el piso para proteger la carga` | `Aislante_Piso` | Checklist: SI / NO. |
| 16 | `ESTATUS` | `ESTATUS` | **Resultado del control:** `ACEPTADO` · `OBSERVADO` · `RECHAZADO`. |
| 17 | `Firma Control` | `Firma_Control` | Firma del responsable, en base64. |
| 18 | `Elaboró` | `Elaboro` | Quién hizo el control. |
| 19 | `Indicaciones para la Descarga:` | `Indicaciones_Descarga` | Texto libre para el destino. |
| 20 | `Foto1` | `Foto_Frente` | Frente del camión. |
| 21 | `Foto2` | `Foto_Culo` | Parte trasera. |
| 22 | `Foto3` | `Foto_Interior_Chasis` | Interior del chasis. |
| 23 | `Foto4` | `Foto_Interior_Acoplado` | Interior del acoplado. |
| 24 | `Foto5` | `Foto_Proceso_Carga` | Proceso de carga. |
| 25 | `Foto6` | `Foto_Etiqueta_Bolsa` | Etiqueta de la bolsa. |
| 26 | `Foto7` | `Foto_Camion_Cargado` | Camión ya cargado. |
| 27 | `Foto8` | `Foto_Ticket_Balanza` | Ticket de balanza. |
| 28 | `Kg Cargados` | `Kg_Cargados` | Kilos declarados de la carga. |
| 29 | `Estado` | — | Distinta de `ESTATUS`. Heredada de AppSheet, **la app la deja vacía**. |
| 30-34 | `CP1` … `CP5` | — | Cartas de porte del modelo viejo. **Reemplazadas por la hoja `Contrato Comercial`**; quedan vacías. |
| 35 | `Correo` | `Correo` | Destinatario del reporte. |
| 36 | `Estado_Correo` | `Estado_Correo` | `Sin enviar`, `Enviado <fecha> a <mail>`, etc. |
| 37 | `Tipo_Carga` | `Tipo_Carga` | `PT` (producto terminado) o `MP` (materia prima). Columna agregada al final. |

| 38-41 | `Id_OC` · `Nro_OC` · `Id_Camion_OC` · `Nro_Camion_OC` | ídem | De qué camión de qué Orden de Carga es el control. Vacías si no viene de una. **Se escriben y leen por NOMBRE** (`escribirVinculoOC`), así que aunque se muevan no se rompen. Las crea el backend solo. |

> **Los nombres 3, 4, 29 y 30-34 existen pero nadie los llena.** Vienen de cuando el sistema
> era un AppSheet. No se borran para no correr las posiciones de todo lo demás.

### Las fotos de esta hoja pesan
A diferencia de Calidad y Producción, **las fotos de `Orden` se guardan como base64 dentro
de la propia celda**, no en Drive. Por eso `?action=read` devuelve **4,3 MB** para 251 cargas.
El agente descarta estas columnas antes de mirar nada (sección 7).

---

## 3. Hoja `Producto` — los productos de cada carga

11 columnas. **1:N con `Orden`**: una carga puede llevar varios productos.

| # | Encabezado en el Sheet | Nombre en la app | Qué es |
|---|---|---|---|
| 1 | `id_Producto` | — | UUID del renglón. La app no lo usa. |
| 2 | `Id_Carga` | `Id_Carga` | **A qué carga pertenece.** Une con `Orden`. |
| 3 | `Producto` | `producto` | Garbanzo, Poroto Mung, Lenteja, Poroto Negro… |
| 4 | `Calibre` | `calibre` | `8 mm`, `9 mm`, `3,5mm`… También trae valores que **no son calibres**: `PRELIMPIEZA`, `DESCARTES`, `Split`, `Mix`, `NATURAL`. |
| 5 | `Tipo` | `tipo` | `PT` o `MP`. |
| 6 | `N° de Lote` | `lote` | Número de lote. |
| 7 | `Posición en Planta` | `posicion` | Dónde estaba almacenado. |
| 8 | `Tipo de envases` | `envase` | Big Bag, Bolsas, Granel, Silo Bolsa. |
| 9 | `Cantidad de envases` | `cantidad` | Cuántos envases. |
| 10 | `Kg del envase` | `kg_envase` | Kilos por envase. |
| 11 | `Total Kg` | `total_kg` | **Kilos de este producto.** Es el campo a sumar para totales por producto o calibre. |

---

## 4. Hoja `Contrato Comercial` — contratos y cartas de porte

10 columnas. **1:N con `Orden`**.

| # | Encabezado en el Sheet | Nombre en la app | Qué es |
|---|---|---|---|
| 1 | `id_Contrato.Comercial` | — | UUID del renglón. |
| 2 | `Id_Carga` | `Id_Carga` | **A qué carga pertenece.** |
| 3 | `Contrato.Comercial` | `contrato_com` | Número de contrato comercial. |
| 4 | `Contrato.Cliente` | `contrato_cli` | Número de contrato del cliente. |
| 5 | `Carta de Porte` | `carta_porte` | Número de carta de porte. |
| 6 | `Destino de Mercadería` | `destino` | A dónde va la mercadería. |
| 7 | `Kg CP` | `kg_cp` | Kilos declarados en la carta de porte. |
| 8 | `Observaciones CP` | — | **El backend no la lee** (`doGet` saltea el índice 7). |
| 9 | `Kg Descarga` | `kg_descarga` | Kilos pesados al descargar. |
| 10 | `CP` | `archivo_cp` | ⚠️ **No es un número: es el ARCHIVO adjunto** de la carta de porte (link de Drive). Es el error de lectura más fácil de cometer en esta hoja. |
| — | `Patente Chasis` | `patente_chasis` | Patente del camión de esa carta de porte (solo MP; en PT va en `Orden`). Se lee y escribe **por nombre**: el backend la crea al final la primera vez que se guarda una (v42). |

> **`diferencia_carga` no existe en el Sheet.** Se calcula al vuelo:
> `Kg Descarga − Kg CP`. Un valor negativo significa que llegó menos de lo declarado.

---

## 5. Hojas de Control de Calidad

Dos hojas con la misma forma, una por grano:
- `Control Calidad Garbanzo`
- `Control de Calidad Mung` (se aceptan también `Control Calidad Mung` / `Control Calidad Poroto Mung`)

**No se relacionan con las cargas**: son análisis independientes.

A diferencia de las otras hojas, acá el backend **mapea por nombre de encabezado, no por
posición**. Consecuencia práctica: **agregar una columna nueva en el Sheet alcanza para que
el dato llegue solo**, sin tocar código.

| Grupo | Columnas | Qué es |
|---|---|---|
| Identificación | `Id_Calidad`, `Fecha Analisis`, `Cliente`, `Contrato Comercial`, `Contrato Produccion`, `Contrato FM`, `N° Proceso`, `N° CTG` | Quién, cuándo y contra qué contrato. |
| Lote y origen | `N° Lote BRC`, `N° Lote Cliente/Planta`, `Variedad`, `Muestreo en` (Planta / Campo), `Tipo` (PT/MP), `Kg` | De dónde salió la muestra. |
| Calibres Garbanzo | `10mm`, `9mm`, `8mm`, `7mm`, `Bajo zaranda` | % de cada calibre. Suman `Total Granos Buenos`. |
| Calibres Mung | `4mm`, `3,5mm`, `3,25mm`, `3mm`, `Bajo zaranda` | Ídem para poroto mung. |
| Defectos Garbanzo | `Verdes`, `Lavados`, `Blanqueados`, `Tocados`, `Pelados/Decorticados` | % de cada defecto. |
| Defectos Mung | `Descolorido`, `Lev. Descoloridos`, `Otro tipo`, `Lev. Manchados`, `Cascados`, `Pelados/Descorticados`, `Daño Mecanico`, `Arrugados`, `Helados` | % de cada defecto. |
| Defectos comunes | `Partidos`, `Roidos`, `Picados`, `Moho`, `Brotados`, `Ardidos y Chuzos`, `Sucios`, `Manchados` | % en ambos granos. |
| Condición | `Humedad`, `Materia Extraña` | % de humedad y de materia extraña. |
| Totales | `Total Granos Buenos`, `Total de Daños`, `Total Muestra %` | Sumatorias. |
| Adjuntos | `imagen 1` … `imagen 4`, `PDF Control Calidad` | Fotos en Drive y link al PDF. |
| Correo | `Correo`, `Estado_Correo` | Se **crean solas** al enviar el primer reporte. |

> ⚠️ **Todas las columnas de porcentaje se guardan divididas por 100 con formato `0.00%`.**
> La app manda `25.2`, la celda guarda `0.252` y se ve `25,20%`. Si a una celda le falta el
> formato de porcentaje, la próxima edición la vuelve a dividir por 100 y el valor se
> arruina. Está explicado en `repararFormatoPorcentajesCalidad()`.

**La columna `Grano` no existe en el Sheet**: la agrega el backend al leer, según de qué hoja
salió la fila. Vale `GARBANZO` o `POROTO_MUNG`.

---

## 6. Hojas de Orden de Carga (06/10/2026)

Cuatro hojas, una por nivel. Las crea solas el backend
([05_orden_carga.gs](05_orden_carga.gs)) la primera vez que se guarda una orden:
no hay que armarlas a mano.

```
Orden_Carga           1 fila = 1 orden de carga
  Id_OC (clave)       Nro_OC es el numero que usa la gente (2056)
     |
     +-- OC_Camion            1 fila = 1 camion         (Id_Camion, Id_OC)
            |
            +-- OC_CartaPorte  1 fila = 1 CP            (Id_CP, Id_Camion, Id_OC)
                   |
                   +-- OC_Lote 1 fila = 1 lote de esa CP (Id_Lote_OC, Id_CP, Id_OC)
```

**El nivel del medio es la diferencia con `Orden`.** Acá `Producto` y
`Contrato Comercial` no son hermanos: cada lote sabe a qué carta de porte
pertenece, porque cada CP declara un peso neto que se compone de lotes
concretos.

`Id_OC` se repite en las tres hojas hijas aunque ya esté en la madre: así una
orden se borra con un barrido por hoja, y consultar por orden no obliga a
encadenar tablas.

**Se leen y escriben POR NOMBRE de columna**, no por posición. A diferencia de
`Orden`, acá se puede agregar una columna al final de la lista `COLS_*` que
corresponda y listo.

| Hoja | Columnas |
|---|---|
| `Orden_Carga` | Id_OC, Nro_OC, Fecha, Contrato_Encabeza, Especie, Cosecha, Titular_CP, Remitente_Productor, Remitente_Venta, Destinatario(+CUIT), Destino(+CUIT, Planta, Direccion, Localidad, Provincia), Flete_Intermediario(+CUIT), Flete_Pagador(+CUIT), Objetivo_Kg, Observaciones, Total_Camiones, Total_Bolsas, Total_Kg, Estado, usuario_registro, Fecha_Registro, Titular_CP_CUIT, Correo, Estado_Correo |
| `OC_Camion` | Id_Camion, Id_OC, Nro_Camion, Transportista(+CUIT), Chofer(+CUIL), Dominio_Camion, Dominio_Acoplado, Km, Tarifa |
| `OC_CartaPorte` | Id_CP, Id_Camion, Id_OC, Nro_CP, Productor, Contrato_Comercial, CTG, Carta_Porte, Peso_Neto, Observaciones_CP |
| `OC_Lote` | Id_Lote_OC, Id_CP, Id_OC, Nro_Lote, Lote_BRC, Lote_Planta, Tipo, Calibre, Bolsas, Kg_Bolsa, Total_Kg |

> **Vínculo con `Orden` (30/10/2026):** cada Control de Transporte que sale de un
> camión de una orden guarda `Id_OC` + `Id_Camion_OC` (y `Nro_OC`,
> `Nro_Camion_OC`) en las columnas 38-41 de `Orden`. `Id_Camion` de `OC_Camion`
> no cambia al editar la orden. Ver
> [DOCUMENTACION_ORDEN_CARGA.md](DOCUMENTACION_ORDEN_CARGA.md), séptimo incremento.

---

## 7. Resto de las hojas

### `Muestreo` (módulo Producción)
`Id_Muestreo` · `Fecha` · `Establecimiento` · `Lote` · `Campania` · `Cultivo` · `Variedad` ·
`Responsable` · `Matricula` · `Observaciones` · `usuario_registro` · `Estado`

### `Muestreo_Puntos` — **1:N con `Muestreo`** por `Id_Muestreo`
`Id_Punto` · `Id_Muestreo` · `Orden` · `Lat` · `Long` · `Precision_m` · `Timestamp` ·
`Cultivo` · `Estado_Fenologico` · `Tipo_Observacion` · `Objetivo` · `Severidad` ·
`Incidencia_pct` · `Conteo_Valor` · `Conteo_Unidad` · `Nota` · `Foto`

### Informes de Campo (09_informes_campo.gs, 02/12/2026)
Carpetas de la app: Contrato de producción → Campo → Informes. Se escriben por
nombre de columna y como texto; las columnas nuevas se agregan solas al final.

- `Contratos_Produccion`: `Id_Contrato` · `Codigo` · `Campania` · `Cultivo` · `Variedad` ·
  `Socios` (varios, separados por `; `) · `Observaciones` · `usuario_registro` · `Fecha_Registro` · `Fecha_Modificacion`
- `Campos_Produccion` — **N:1 con el contrato** por `Id_Contrato`: `Id_Campo` · `Id_Contrato` ·
  `Codigo_Contrato` · `Establecimiento` · `Socio` · `Lotes` (JSON: lote, ha, cm entre líneas) · `usuario_registro` · fechas
- `Informes_Campo` — **N:1 con el campo** por `Id_Campo`: las 15 columnas de la v1 (`Id_Informe`, `Fecha`,
  `Tipo` = etapa, `Codigo`, `Responsable`, `Matricula`, `Textos_Plano`, `Mensaje`…) + `Id_Campo` ·
  `Establecimiento` · `Socio` · `Alcance` (`general` / `lotes`) · `Lotes_JSON` · `Fecha_Registro`
- `Informes_Campo_Lotes` — **1:N con el informe** por `Id_Informe`, una fila por lote medido (para
  consultar y graficar): `Lote` · `sem_m` · `prof_cm` · `humedad` · `estadio` · `conteos` ·
  `metros_conteo` · `dist_cm` · `plantas_m` · `plantas_ha` · `vainas_planta` · `rinde_est` · …

### `Tickets`
`id_ticket` · `fecha_creacion` · `fecha_cierre` · `nombre_solicitante` · `correo_solicitante` ·
`responsable_asignado` · `correo_responsable` · `prioridad` · `detalle_solicitud` ·
`estado_ticket` · `respuesta` · `fecha_respuesta` · `usuario_registro` · `archivo_adjunto`

### `Usuarios`
`nombre` · `email`. Se crea sola con los 8 usuarios semilla.

---

## 8. Cómo ve todo esto el Agente de IA

El agente no consulta las hojas: consulta **7 datasets** que arma
[agente.js](agente.js) en el navegador a partir de los datos ya descargados.

| Dataset | Sale de | Una fila es | Lo que se le agregó |
|---|---|---|---|
| `cargas` | `Orden` | un camión | Totales ya calculados de sus productos y contratos |
| `productos` | `Producto` | un producto | **`Fecha`, `ESTATUS` y chofer copiados de su carga** |
| `contratos` | `Contrato Comercial` | un contrato | **`Fecha` y `ESTATUS` copiados** + `Diferencia_Carga` calculada |
| `calidad` | las 2 hojas de calidad | un análisis | La columna `Grano` |
| `muestreos` | `Muestreo` | un muestreo | `Cantidad_Puntos` |
| `puntos_muestreo` | `Muestreo_Puntos` | un punto | Fecha, establecimiento y lote del muestreo padre |
| `tickets` | `Tickets` | un ticket | — |

**Por qué se copian las columnas del padre a los hijos.** Es la decisión de diseño que hace
que funcione la pregunta *"cuántos kg de garbanzo 7mm se cargaron en agosto"*: el producto
está en una hoja y la fecha en otra, pero como `productos` ya trae la fecha heredada, la
consulta se resuelve en un solo dataset. Sin esto, el agente respondía
*"no dispongo de una columna de fecha"*.

**Lo que el agente NUNCA ve** (se filtra en `AGENTE_PATRONES_OCULTOS`): fotos, firmas,
archivos adjuntos, base64 y la columna `CP`. Son megabytes que no aportan a ninguna consulta
y romperían el límite de tokens.

**Columnas concatenadas.** En `cargas`, campos como `Productos_Cargados` juntan los valores
de las filas hijas: `"Lenteja | Garbanzo"`. Sirven para buscar con *contiene*, **no para
agrupar** — agrupar por ahí devolvía un renglón "Lenteja | Garbanzo" con los kilos del camión
entero. El catálogo se lo avisa al planificador de forma explícita.

---

## 9. Problemas de datos detectados (26/08/2026)

Salieron al hacer que el agente responda sobre los datos reales. **No son fallas del agente:
afectan cualquier informe**, lo haga la IA o una tabla dinámica a mano.

| Problema | Ejemplo | Estado |
|---|---|---|
| **Un mismo calibre escrito de dos formas** | `8 mm` (2.003.500 kg) y `8mm` (25.625 kg) contaban separado. También `9 mm`/`9mm`, `7 mm`/`7mm`, `3.5mm`/`3,5mm`/`3,5 mm` | ✅ **Resuelto en el agente**: compara y agrupa ignorando espacios, mayúsculas, acentos y coma/punto decimal. El renglón se rotula con la escritura más usada. **En el Sheet siguen distintos.** |
| **Mismo chofer con el nombre dado vuelta** | `Taborda Lucas` (3) y `Lucas Taborda` (3) son la misma persona: deberían ser 6. Hay **203 choferes distintos en 251 cargas** | 🔴 **Sin resolver.** El orden de las palabras cambia; normalizar eso automáticamente es adivinar. Se arregla en el Sheet o con una lista de equivalencias. |
| **Cargas sin `ESTATUS`** | 7 de 251 aparecen como `(sin dato)` | 🔴 Sin resolver — hay que completarlas. |
| **`Calibre` mezcla calibres con procesos** | `PRELIMPIEZA`, `DESCARTES`, `Split`, `Mix`, `NATURAL` conviven con `8 mm` | 🟡 A decidir: si son categorías válidas, conviene una columna aparte. |
| **`Tipo_Carga` siempre vale `PT`** | Ninguna carga registrada como `MP` | 🟡 A verificar: ¿no se usa, o no se está guardando? |

---

## 10. Correos duplicados

Se movió a su propio archivo: **[DOCUMENTACION_CORREO.md](DOCUMENTACION_CORREO.md)**.
Ahí están los dos caminos de envío, las tres causas por las que llegaban dos veces
y qué cubre cada capa de protección.

---

## 11. Control de Carga MP (Materia Prima) — activado el 28/08/2026

Hasta ahora la tarjeta de Materia Prima del menú decía "Próximamente". Ya está
habilitada y **comparte las mismas hojas que PT**: se distinguen por la columna
`Tipo_Carga` de la hoja `Orden` (`MP` o `PT`), y el historial filtra por ahí.

### Qué cambia respecto de PT

La MP entra **a granel**, así que buena parte del control de PT no aplica:

| | PT | MP |
|---|---|---|
| Chofer y patentes | ✅ | ❌ |
| Lista de Verificación (7 puntos de higiene) | ✅ | ❌ |
| ESTATUS (Aceptado / Observado / Rechazado) | ✅ | ❌ |
| Firmas (chofer y control) | ✅ | ❌ |
| Registro fotográfico (8 fotos) | ✅ | ❌ |
| Cant. de Envases y Kg del Envase | ✅ | ❌ (se escribe el Total Kg a mano) |
| `Posición en Planta` | ✅ | Se llama **Lote Cliente** |
| Kg Descarga y Diferencia | En pantalla, no en el PDF | ❌ |
| **Observaciones CP** | Se carga y se guarda | ✅ **y sale en el PDF** |
| Indicaciones para la Descarga | ✅ | ✅ |

**Es la misma columna del Sheet.** `Lote Cliente` se guarda en `Posición en Planta`:
cambia la etiqueta según el tipo de carga, no la estructura de la hoja.

### Cómo está implementado

Un solo formulario y un solo generador de PDF, que se ramifican:

- **HTML**: los bloques que no van en MP llevan la clase `solo-pt` (15 en total,
  todos dentro de `#form-carga`).
- **CSS**: `body.carga-mp .solo-pt { display: none }`.
- **`aplicarModoCarga(tipo)`** en [app.js](app.js) prende o apaga la clase.
- **`generarPDFReporte`** usa la bandera `esMP` para elegir columnas y saltear bloques.

> ⚠️ **Esconder con CSS no alcanza.** Un `<input required>` **escondido** bloquea el
> submit y **no muestra ningún mensaje**: el navegador intenta enfocarlo, no puede,
> y el formulario simplemente no se envía. Por eso `aplicarModoCarga()` además les
> saca el atributo `required`, recordando cuáles lo tenían para devolvérselo al
> volver a PT. Si agregás un campo obligatorio dentro de un bloque `solo-pt`, esto
> ya lo cubre; si lo agregás por fuera, tenelo presente.

### Muchas cartas de porte

Una carga de MP suele traer **15 o más CP**. La tabla de contratos ya paginaba
sola (`dibujarTablaConBordes` mide cada fila y corta de página cuando no entra);
se verificó con 15 CP y entran todas, en una sola hoja.

### `Observaciones CP`

La columna **ya existía** en la hoja `Contrato Comercial` (posición 8) desde la
época de AppSheet, pero el backend **ni la escribía ni la leía**: quedaba siempre
vacía. Ahora se guarda y se lee en los dos tipos de carga. En el PDF aparece
**solo en MP**.

> Esto requiere **republicar el Apps Script**: son cambios en
> `guardarProductosYContratos()` y en `doGet()`.

### Un efecto colateral, a propósito

El historial mostraba `ACEPTADO` cuando `ESTATUS` venía vacío. Para MP eso sería
mentir —una carga MP no tiene veredicto—, así que ahora muestra `—` en gris.
De paso deja de inventar un estado para las **7 cargas PT sin ESTATUS** que ya
existían (ver sección 8).

---

## 12. Campos sacados de la carga de Control de Calidad (28/08/2026)

Seis campos salieron del **formulario** de Control de Calidad por no usarse:

`Contrato Producción` · `Contrato Comercial` · `Contrato FM` · `Variedad` ·
`N° CTG` · `Tipo` (Kabuli / Desi)

**Las columnas siguen existiendo en el Sheet y los registros viejos conservan sus
datos.** Lo único que cambia es que ya no se cargan al crear un control nuevo.
Se siguen viendo en:

- el **detalle** de cada control (los seis),
- la columna **"Lote / Variedad"** del historial,
- el **buscador** del historial (busca por Variedad, Contrato Comercial y Contrato Producción),
- el **PDF**, donde `Tipo` se usa como respaldo del `N° Lote` cuando está vacío.

### Se OMITEN, no se mandan vacíos

Los campos no se envían al backend como `""`: directamente **no se mandan**. El
backend distingue las dos cosas:

- `actualizarCalidad()` saltea las claves que llegan como `undefined` → **la celda
  queda como estaba**.
- Si se mandara `""`, editar un control viejo le **borraría** los contratos que
  ya tenía.

### El chequeo que conviene correr al sacar campos

Sacar un input del HTML deja los `document.getElementById('...')` del JS
devolviendo `null`, y el `.value` siguiente rompe **todo el guardado**. Es
silencioso hasta que alguien intenta guardar.

Vale la pena verificar que ningún `getElementById('x').algo` del JS apunte a un
id que no exista en `index.html`. Al hacerlo acá aparecieron además
`#tab-btn-nuevo` y `#tab-btn-historial` en [app.js](app.js), que no existen —
pero están protegidos con un `if`, así que no rompen nada.
