# Informes de Campo — reorganización por carpetas (02/12/2026)

*Fuente: pedido de Santiago del 02/12 + el Word "App monitoreo.docx" que dejó
Pablo Suárez (agrónomo) con las etapas en las que va a campo.*

**Estado:** desarrollado y probado en local (v40). Falta publicar: pegar
`09_informes_campo.gs` y `01_backend_principal.gs` en Apps Script, nueva
versión, y después el push.

---

## 1. Decisiones (cerradas con Santiago el 02/12)

| Tema | Decisión |
|---|---|
| Código del contrato de producción | **No** es el mismo que el contrato comercial (CN26-…). Lo crea **el operario**. |
| Socios | Puede haber **varios por contrato**. Cada **campo** tiene su socio (se elige de los del contrato o se escribe uno nuevo, que se suma al contrato). |
| Gira previa y Envío de semilla | **Quedan**, como etapas extra. |
| Calidad de inoculado | **Lista desplegable** (sirve mucho a campo) **+ observaciones**. Todo bloque tiene observaciones libres. |
| Rendimiento por vainas | **Un número estimado** que pone el agrónomo (kg/ha), sin fórmula. |
| Varias visitas por etapa | Se permite, pero es raro (cada ida cuesta). El campo muestra cuántas visitas tiene cada etapa. |
| Informes ya cargados | Eran todos de prueba: no se migra nada. |
| Responsable | Sale de la lista de usuarios de la app (hoja `Usuarios`). Antes usaba una lista fija sin Pablo. |

---

## 2. Estructura de carpetas

```
Producción → Informes de Campo
  📁 Contrato de producción   CP26-001 · Campaña · Cultivo · Variedad · Socios
     📁 Campo (Establecimiento)   Don Manuel · Socio
        · Lotes: 9F (45 ha, 52 cm) · M8 · M9
        · Tira de etapas: Siembra 10/11 ✓ · Emergencia 28/11 ✓ · Etapas posteriores · Secado
        📄 Informes del campo, del más nuevo al más viejo
```

- El botón rojo del encabezado crea lo que corresponde al nivel: **Nuevo
  contrato**, **Nuevo campo** o **Nuevo informe**.
- La flecha de atrás sube de carpeta antes de salir del módulo.
- El informe se crea desde adentro del campo, así el encabezado que repite
  Pablo (**Socio, Establecimiento, Fecha**) sale solo.
- **Alcance:** *Todo el campo* (una sola medición) o *Por lote* (se tocan los
  lotes recorridos; una tarjeta de medición por lote). Los textos (plagas,
  malezas, acciones) valen para todo el informe.
- No se puede borrar un contrato con campos ni un campo con informes.

---

## 3. Las etapas

| Etapa | Se mide (por lote o una vez) | Bloques (lista / chips + observaciones) |
|---|---|---|
| 🔎 Gira previa *(extra)* | Humedad, nota | Condición, malezas, observaciones, acciones |
| 🚛 Envío de semilla *(extra)* | Kg, nota | Detalle del envío, observaciones, acciones |
| 🌱 **1ª Siembra** | Humedad de la cama de siembra, profundidad (cm), densidad (sem/m) | **Calidad de inoculado** (desplegable), plagas, malezas, acciones |
| 📏 **2ª Emergencia** | Estado fenológico, **población lograda** | Plagas, enfermedades, malezas, acciones |
| 🌾 **Etapas posteriores** | Estado fenológico, rinde estimado (kg/ha) | Plagas, enfermedades, malezas, otras observaciones (nódulos, desarrollo, estructura), acciones |
| ☀️ **Secado** | Estado fenológico, vainas por planta, rinde estimado | Plagas, enfermedades, malezas, otras observaciones, acciones y estrategia de secado (cosechadoras, silobolsa) |

Plagas y enfermedades van **separadas** (en la v1 estaban juntas). Todas las
etapas terminan en fotos/videos y en el mensaje de WhatsApp.

**Población lograda:** se cargan los conteos de distintos puntos, en 1 m o en
3 m de surco, y la distancia entre líneas (viene del lote):

    plantas/m  = promedio de los conteos ÷ metros contados
    plantas/ha = plantas/m × 10.000 ÷ distancia entre líneas (m)

Ej.: 12, 14 y 13 plantas en 1 m a 52 cm → 13 pl/m → 250.000 pl/ha.

---

## 4. Datos

Contratos y campos se guardan primero en el celular (`localStorage`,
`braun_prod_estructura_v1`) y suben solos cuando hay señal; los informes, como
antes, en IndexedDB. En el Sheet (detalle en
[ESTRUCTURA_SHEET.md](ESTRUCTURA_SHEET.md) §7):

| Hoja | Qué guarda |
|---|---|
| `Contratos_Produccion` | Un contrato por fila; socios en una celda. |
| `Campos_Produccion` | Un campo por fila; lotes en JSON. |
| `Informes_Campo` | Las columnas de la v1 + `Id_Campo`, `Establecimiento`, `Socio`, `Alcance`, `Lotes_JSON`. |
| `Informes_Campo_Lotes` | Una fila por lote medido, para consultar y graficar (conteos, plantas/ha, rinde…). |

Backend: [09_informes_campo.gs](09_informes_campo.gs) (antes vivía en `01`).

---

## 5. Pruebas

- `node test_informes_campo.js`: backend completo (contratos, campos, informes,
  repetidos, borrados protegidos) + cálculo de población y mensaje.
- Recorrido en Chrome (headless, tamaño celular) contra `prueba_local.mjs`,
  que ahora trae un contrato de ejemplo con dos campos y dos informes.

## 6. Queda para más adelante

- Que el agrónomo vea la **evolución de un lote** (plantas/ha a lo largo de la
  campaña): el dato ya queda en `Informes_Campo_Lotes`.
- PDF y correo del informe.
- Subir fotos y videos al servidor (Fase 3 de DOCUMENTACION_PRODUCCION_V2.md).
