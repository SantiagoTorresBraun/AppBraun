// =========================================================================
// MÓDULO: CONTROL DE CALIDAD
// Arquitectura escalable por grano: para habilitar un grano nuevo alcanza con
// completar su entrada en CALIDAD_CONFIG (habilitado: true + calibres/defectos).
// Reutiliza la infraestructura global de app.js: db (IndexedDB), WEB_APP_URL,
// ENUMS/poblarSelect, cambiarVista y los estilos premium existentes.
// =========================================================================

// --- 1. CONFIGURACIÓN POR GRANO (modelo de datos del Google Sheet) ---
const CALIDAD_CONFIG = {
    GARBANZO: {
        habilitado: true,
        nombre: "Garbanzo",
        ruta: "garbanzo",
        // Columnas de calibre del Sheet (suman "Total Granos Buenos")
        calibres: ["10mm", "9mm", "8mm", "7mm", "Bajo zaranda"],
        // Columnas de defectos físicos del Sheet (suman "Total de Daños")
        defectos: [
            "Partidos", "Roidos", "Picados", "Moho", "Brotados", "Verdes",
            "Ardidos y Chuzos", "Lavados", "Blanqueados", "Sucios",
            "Manchados", "Tocados", "Pelados/Decorticados"
        ]
    },
    POROTO_MUNG: {
        habilitado: true,
        nombre: "Poroto Mung",
        ruta: "poroto-mung",
        // Columnas exactas de la hoja "Control de Calidad Mung"
        calibres: ["4mm", "3,5mm", "3,25mm", "3mm", "Bajo zaranda"],
        defectos: [
            "Partidos", "Roidos", "Picados", "Moho", "Brotados", "Descolorido",
            "Ardidos y Chuzos", "Lev. Descoloridos", "Otro tipo", "Sucios",
            "Manchados", "Lev. Manchados", "Cascados", "Pelados/Descorticados",
            "Daño Mecanico", "Arrugados", "Helados"
        ]
    }
};

// --- 1-B. TIPOS DE CONTROL (ver DISEÑO_CALIDAD_COSECHA_FM.md) ---
// Los dos tipos se guardan en la MISMA hoja de cada grano; la columna
// "Tipo de Control" dice de cuál es cada fila.
const TIPOS_CONTROL_CALIDAD = {
    "COSECHA":       { nombre: "Control de Cosecha",       corto: "Cosecha",       ruta: "cosecha" },
    "FLUJO DE MASA": { nombre: "Control de Flujo de Masa", corto: "Flujo de Masa", ruta: "flujo-de-masa" }
};
// Los controles viejos (AppSheet) no tienen tipo: se decidió que todos cuenten
// como Flujo de Masa. No se reescribe el Sheet; el tipo queda grabado recién
// cuando alguien edita el control y lo guarda.
const TIPO_CONTROL_HISTORICO = "FLUJO DE MASA";

function tipoControlDe(item) {
    const tipo = String((item && item["Tipo de Control"]) || '').trim().toUpperCase();
    return TIPOS_CONTROL_CALIDAD[tipo] ? tipo : TIPO_CONTROL_HISTORICO;
}

// --- 2. ESTADO DEL MÓDULO ---
let granoActual = "GARBANZO";
let tipoControlActual = "COSECHA";

// Vista del historial: "carpetas" (agrupado por contrato, como pide la
// propuesta) o "lista" (el historial plano de siempre). Se recuerda por
// dispositivo. contratoCalidadAbierto: null = viendo las carpetas; "" = la
// carpeta "Sin contrato"; cualquier otro texto = ese contrato.
const CALIDAD_VISTA_KEY = "braun_calidad_vista_historial";
let vistaHistorialCalidad = (function () {
    try { return localStorage.getItem(CALIDAD_VISTA_KEY) === "lista" ? "lista" : "carpetas"; }
    catch (e) { return "carpetas"; }
})();
let contratoCalidadAbierto = null;
let carpetasCalidadPintadas = [];   // lo que se ve, para abrir por índice
// Segundo nivel, solo en Flujo de Masa y dentro de un contrato: una carpeta
// por N° de Proceso. null = viendo los procesos del contrato; "" = "Sin N° de
// proceso"; cualquier otro texto = la clave del proceso (ver claveProcesoCalidad).
let procesoCalidadAbierto = null;
let procesosCalidadPintados = [];
let historialCalidad = [];          // registros ya sincronizados (vienen del Sheet)
// Controles que el servidor confirmó en esta sesión, por Id_Calidad. Sirven
// para que no desaparezcan de la lista si una lectura del Sheet llega sin ellos.
const calidadConfirmadasRecientes = new Map();
let idCalidadEnEdicion = null;      // Id_Calidad en edición (null = registro nuevo)
const fotosCalidad = { "imagen 1": "", "imagen 2": "", "imagen 3": "", "imagen 4": "" };
let fotosCalidadEnProceso = 0;
// true desde que el operario toca algo del formulario hasta que lo guarda o lo
// vacía: es lo que decide si hay un borrador que guardar (sección 11).
let calidadFormularioTocado = false;

function nombreGranoActual() {
    return (CALIDAD_CONFIG[granoActual] || {}).nombre || "";
}

function nombreTipoControlActual() {
    return TIPOS_CONTROL_CALIDAD[tipoControlActual].nombre;
}

// Título del header de la app con el módulo abierto ("Cosecha · Garbanzo")
function tituloModuloCalidad() {
    return `${TIPOS_CONTROL_CALIDAD[tipoControlActual].corto} · ${nombreGranoActual()}`;
}

// Nombre legible del grano de UN registro (no del que está abierto en pantalla).
// Lo usa correo.js para armar el asunto y el cuerpo del mail.
function nombreGranoCalidad(granoKey) {
    return (CALIDAD_CONFIG[granoKey] || CALIDAD_CONFIG[granoActual] || {}).nombre || String(granoKey || "");
}

// --- 3. RUTEO INTERNO (#/control-calidad/cosecha/garbanzo) ---
function actualizarHashCalidad() {
    const cfg = CALIDAD_CONFIG[granoActual];
    if (cfg) history.replaceState(null, "", `#/control-calidad/${TIPOS_CONTROL_CALIDAD[tipoControlActual].ruta}/${cfg.ruta}`);
}

function abrirCalidadDesdeHash() {
    // Formato actual: #/control-calidad/<tipo>/<grano>
    // Formato viejo:  #/control-calidad/<grano>  (links guardados) → Flujo de Masa
    const match = (location.hash || "").match(/^#\/control-calidad\/([a-z-]+)(?:\/([a-z-]+))?/);
    if (!match) return false;
    let tipoKey = Object.keys(TIPOS_CONTROL_CALIDAD).find(k => TIPOS_CONTROL_CALIDAD[k].ruta === match[1]);
    let rutaGrano = match[2];
    if (!tipoKey) { tipoKey = TIPO_CONTROL_HISTORICO; rutaGrano = match[1]; }
    const granoKey = Object.keys(CALIDAD_CONFIG).find(k => CALIDAD_CONFIG[k].ruta === rutaGrano);
    if (granoKey && CALIDAD_CONFIG[granoKey].habilitado) {
        tipoControlActual = tipoKey;
        abrirModuloCalidad(granoKey);
        return true;
    }
    return false;
}

// --- 4. NAVEGACIÓN Y ARMADO DE PANTALLA ---
// Paso 1: Cosecha o Flujo de Masa. Paso 2: el grano (abrirModuloCalidad).
function elegirTipoControlCalidad(tipoKey) {
    if (!TIPOS_CONTROL_CALIDAD[tipoKey]) return;
    tipoControlActual = tipoKey;
    document.getElementById('lbl-tipo-control-grano').textContent = nombreTipoControlActual();
    cambiarVista('view-submenu-calidad-grano');
}

// Muestra solo los campos del tipo de control abierto. Los campos obligatorios
// del bloque oculto dejan de serlo: si no, el navegador frena el guardado por
// un campo que el operario ni ve.
function aplicarTipoControlFormulario() {
    document.querySelectorAll('.cal-bloque-tipo').forEach(bloque => {
        const visible = bloque.dataset.tipoControl === tipoControlActual;
        bloque.classList.toggle('hidden', !visible);
        bloque.querySelectorAll('[data-requerido-tipo]').forEach(inp => { inp.required = visible; });
    });
    document.getElementById('lbl-tipo-control-actual').textContent = nombreTipoControlActual();
    document.getElementById('lbl-tipo-control-form').textContent = nombreTipoControlActual();
    document.getElementById('th-cal-referencia').textContent = etiquetaReferenciaCalidad();
}

function etiquetaReferenciaCalidad() {
    return tipoControlActual === "COSECHA" ? "Contrato / Campo" : "Contrato / Proceso / Lote";
}

// Sugerencias de Campo / Establecimiento con lo ya cargado en otros controles
function actualizarSugerenciasCamposCalidad() {
    const lista = document.getElementById('cal-lista-campos');
    if (!lista) return;
    const campos = [...new Set(historialCalidad.map(r => String(r["Campo / Establecimiento"] || '').trim()).filter(Boolean))].sort();
    lista.innerHTML = campos.map(c => `<option value="${escapeHtml(c)}">`).join('');
}

function abrirModuloCalidad(granoKey) {
    const cfg = CALIDAD_CONFIG[granoKey];
    if (!cfg) return;
    if (!cfg.habilitado) {
        alert(`El módulo de calidad de ${cfg.nombre} está en desarrollo. ¡Próximamente!`);
        return;
    }

    granoActual = granoKey;
    contratoCalidadAbierto = null;
    procesoCalidadAbierto = null;
    document.getElementById('lbl-grano-actual').textContent = cfg.nombre;
    document.getElementById('lbl-grano-form').textContent = cfg.nombre;

    resetFormularioCalidad();
    switchTabCalidad('historial');
    cambiarVista('view-modulo-calidad');
    actualizarHashCalidad();
    filtrarYRenderizarCalidad();
    // Pedidos de Proceso (pedido-proceso.js): solo en Flujo de Masa
    if (typeof alAbrirModuloCalidadPedidos === 'function') alAbrirModuloCalidadPedidos();
}

function switchTabCalidad(tabName) {
    const historial = document.getElementById('tab-content-historial-calidad');
    const nuevo = document.getElementById('tab-content-nuevo-calidad');
    if (typeof ocultarFormularioPedido === 'function') ocultarFormularioPedido();
    if (tabName === 'nuevo') {
        historial.classList.add('hidden');
        nuevo.classList.remove('hidden');
        // Si se toca "Nuevo Control" adentro de una carpeta, el control es de
        // ese contrato (y de ese proceso): se completa solo (si no se está
        // editando otro).
        if (!idCalidadEnEdicion && contratoCalidadAbierto) {
            const campo = document.getElementById(tipoControlActual === "COSECHA" ? 'cal-contrato-prod' : 'cal-contrato-fm');
            if (campo && !campo.value.trim()) campo.value = contratoCalidadAbierto;
            const proceso = procesosCalidadPintados.find(p => p.clave && p.clave === procesoCalidadAbierto);
            const campoProceso = document.getElementById('cal-proceso');
            if (proceso && campoProceso && !campoProceso.value.trim()) campoProceso.value = proceso.nombre;
        }
    } else {
        nuevo.classList.add('hidden');
        historial.classList.remove('hidden');
        filtrarYRenderizarCalidad();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormularioCalidad() {
    const form = document.getElementById('form-calidad');
    if (!form) return;
    form.reset();
    document.getElementById('cal-fecha').value = hoyLocalISO();

    // Poblar selects de enums (Cliente, Muestreo, Tipo, Calibre, Envase)
    document.querySelectorAll('#form-calidad select.enum-select').forEach(sel => {
        poblarSelect(sel, sel.dataset.enum, '');
    });

    // Reconstruir inputs analíticos según el grano activo
    construirCamposAnaliticos();
    aplicarTipoControlFormulario();
    actualizarSugerenciasCamposCalidad();

    // "Muestreo en" arranca en el lugar típico del tipo (si sigue en la lista)
    const muestreoPorDefecto = tipoControlActual === "COSECHA" ? "Campo" : "Planta";
    if ((ENUMS.muestreo || []).includes(muestreoPorDefecto)) {
        poblarSelect(document.getElementById('cal-muestreo'), 'muestreo', muestreoPorDefecto);
    }

    // Limpiar fotos
    for (let i = 1; i <= 4; i++) pintarFotoCalidad(i, "");

    idCalidadEnEdicion = null;
    document.getElementById('btn-guardar-calidad').textContent = "Guardar Control de Calidad";
    document.getElementById('btn-cancelar-edicion-calidad').classList.add('hidden');
    recalcularTotalesCalidad();

    // Formulario vacío: si había un borrador, ya no hace falta.
    calidadFormularioTocado = false;
    if (typeof borradorCambio === 'function') borradorCambio('calidad');
}

// Muestra en el recuadro i (1 a 4) la foto `valor` (base64 o link de Drive), o
// lo deja vacío. La usan el formulario nuevo, la edición y el borrador.
function pintarFotoCalidad(i, valor) {
    fotosCalidad[`imagen ${i}`] = valor || "";
    const prev = document.getElementById(`cal-p${i}`);
    if (!prev) return;
    const box = prev.closest('.photo-box');
    if (valor && esImagenRenderizable(valor)) {
        prev.innerHTML = '';
        prev.style.backgroundImage = `url(${valor})`;
        prev.style.backgroundSize = 'cover';
        prev.style.backgroundPosition = 'center center';
        if (box) box.classList.add('has-photo');
    } else {
        prev.innerHTML = "📸 Sin foto";
        prev.style.backgroundImage = '';
        prev.onclick = null;
        if (box) box.classList.remove('has-photo');
    }
}

function cancelarEdicionCalidad() {
    resetFormularioCalidad();
    switchTabCalidad('historial');
}

// Convierte un nombre de columna ("Ardidos y Chuzos") en un id de input seguro
function slugCampoCalidad(nombre) {
    return 'cal-var-' + nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

// Genera los inputs de porcentaje para calibres y defectos según CALIDAD_CONFIG
function construirCamposAnaliticos() {
    const cfg = CALIDAD_CONFIG[granoActual];
    const armarGrupo = (wrapperId, campos, cssClase) => {
        const wrapper = document.getElementById(wrapperId);
        wrapper.innerHTML = "";
        campos.forEach(nombre => {
            const div = document.createElement('div');
            div.className = 'calidad-campo-pct';
            div.innerHTML = `
                <label for="${slugCampoCalidad(nombre)}">${nombre}</label>
                <div class="input-pct-wrap">
                    <input type="text" inputmode="decimal" id="${slugCampoCalidad(nombre)}" class="${cssClase} campo-numero-ar"
                           data-campo="${nombre}" value="0">
                    <span>g</span>
                </div>`;
            wrapper.appendChild(div);
        });
        wrapper.querySelectorAll('input').forEach(inp => inp.addEventListener('input', recalcularTotalesCalidad));
    };
    armarGrupo('wrapper-calibres-calidad', cfg.calibres, 'input-calibre-cal');
    armarGrupo('wrapper-defectos-calidad', cfg.defectos, 'input-defecto-cal');

    // El peso de muestra y la materia extraña son inputs fijos del HTML (no se
    // regeneran), así que se cablean una sola vez: también entran en los totales.
    ['cal-peso-muestra', 'cal-materia-extrana'].forEach(id => {
        const inp = document.getElementById(id);
        if (inp && !inp.dataset.totalesCableado) {
            inp.addEventListener('input', recalcularTotalesCalidad);
            inp.dataset.totalesCableado = "1";
        }
    });
}

// --- 5. CAMPOS CALCULADOS (fórmulas del modelo AppSheet) ---
function leerSumaInputs(selector) {
    let suma = 0;
    document.querySelectorAll(selector).forEach(inp => { suma += parseNumeroAR(inp.value); });
    return suma;
}

// El laboratorio pesa en GRAMOS (lo normal son 200 g de muestra). Todos los
// inputs analíticos están en gramos y se convierten a porcentaje contra el peso
// de muestra analizada, que es lo que se guarda y lo que ve el cliente en el PDF.
// Materia Extraña es peso que sale de esa misma muestra, así que suma al total.
// Compara a 2 decimales (lo que se ve en pantalla): 100,25 % no cierra.
//
// Al EDITAR un control guardado hay ±0,05 % de margen: el Sheet guarda los
// porcentajes redondeados a 2 decimales y al volver a pasarlos a gramos la
// suma puede dar 99,99 %. Sin el margen, ese control no se podía volver a
// guardar (DAT-08 de la auditoría del 30/10). Un control nuevo sigue exigiendo
// el 100 % exacto.
const MARGEN_MUESTRA_EDICION_PCT = 0.05;
function muestraDescuadrada(pct, esEdicion) {
    if (esEdicion) return Math.abs(pct - 100) > MARGEN_MUESTRA_EDICION_PCT + 1e-9;
    return Math.round(pct * 100) !== 10000;
}

function recalcularTotalesCalidad() {
    const pesoMuestra = parseNumeroAR(document.getElementById('cal-peso-muestra').value);
    const buenosG  = leerSumaInputs('.input-calibre-cal');   // 10mm + 9mm + 8mm + 7mm + Bajo zaranda
    const daniosG  = leerSumaInputs('.input-defecto-cal');   // suma de defectos físicos
    const materiaExtranaG = parseNumeroAR(document.getElementById('cal-materia-extrana').value);
    const totalMuestraG = buenosG + daniosG + materiaExtranaG;   // Total Muestra Cargada (g)
    const kg = parseNumeroAR(document.getElementById('cal-kg').value);

    // Si todavía no cargaron el peso de muestra no se puede porcentuar: se muestra 0
    // en vez de dividir por cero, y el submit lo bloquea con un aviso claro.
    const aPct = g => pesoMuestra > 0 ? (g / pesoMuestra) * 100 : 0;
    const totalBuenos    = aPct(buenosG);
    const totalDanios    = aPct(daniosG);
    const materiaExtrana = aPct(materiaExtranaG);
    const totalMuestraPct = aPct(totalMuestraG);   // tiene que cerrar en 100%

    document.getElementById('total-granos-buenos').textContent = formatNumeroAR(totalBuenos, 2) + " %";
    document.getElementById('total-danios').textContent = formatNumeroAR(totalDanios, 2) + " %";
    document.getElementById('total-muestra-cargada').textContent = formatNumeroAR(totalMuestraG, 2) + " g";
    const elPct = document.getElementById('total-muestra-pct');
    elPct.textContent = formatNumeroAR(totalMuestraPct, 2) + " %";
    // Alerta visual si la muestra no cierra en 100% (faltó pesar algo o se cargó de más)
    elPct.closest('.calidad-total-card').classList.toggle('descuadrada', muestraDescuadrada(totalMuestraPct, !!idCalidadEnEdicion) && totalMuestraG > 0);

    return {
        pesoMuestra, buenosG, daniosG, materiaExtranaG, totalMuestraG,
        totalBuenos, totalDanios, materiaExtrana, totalMuestraPct, kg
    };
}

// --- 6. FOTOS (compresión idéntica al módulo de carga) ---
function configurarFotoCalidad(inputId, previewId, keyName) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.addEventListener("change", function(e) {
        const file = e.target.files[0];
        if (!file) return;
        fotosCalidadEnProceso++;
        const previewDiv = document.getElementById(previewId);
        previewDiv.innerHTML = "⏳ Procesando...";

        const reader = new FileReader();
        reader.onload = function(event) {
            const img = new Image();
            img.onload = function() {
                try {
                    // ALTA RESOLUCIÓN A PROPÓSITO (03/11/2026): en estas fotos
                    // se evalúa el grano y comercial las usa para vender. Antes
                    // se bajaban a 600 px y JPEG 50% (igual que Carga) y en el
                    // PDF no se distinguía nada. Ahora: lado mayor 2048 px y
                    // calidad 88% (~0,5-1 MB por foto). Es seguro: la cola
                    // offline usa IndexedDB, el historial local no guarda
                    // fotos y el backend las pasa a Drive al guardar.
                    const canvas = document.createElement("canvas");
                    const LADO_MAX = 2048;
                    let width = img.width, height = img.height;
                    const escala = Math.min(1, LADO_MAX / Math.max(width, height));
                    width = Math.round(width * escala); height = Math.round(height * escala);
                    canvas.width = width; canvas.height = height;
                    const ctx = canvas.getContext("2d");
                    ctx.imageSmoothingQuality = "high";
                    ctx.drawImage(img, 0, 0, width, height);
                    const compressed = canvas.toDataURL("image/jpeg", 0.88);
                    fotosCalidad[keyName] = compressed;
                    previewDiv.innerHTML = '';
                    previewDiv.style.backgroundImage = `url(${compressed})`;
                    previewDiv.style.backgroundSize = 'cover';
                    previewDiv.style.backgroundPosition = 'center center';
                    const box = previewDiv.closest('.photo-box'); if (box) box.classList.add('has-photo');
                    marcarCalidadTocada();
                } catch (err) {
                    console.error("Error al comprimir la foto:", keyName, err);
                    previewDiv.innerHTML = "⚠️ Error, reintentá la foto";
                } finally {
                    fotosCalidadEnProceso--;
                }
            };
            img.onerror = function() {
                previewDiv.innerHTML = "⚠️ Error, reintentá la foto";
                fotosCalidadEnProceso--;
            };
            img.src = event.target.result;
        };
        reader.onerror = function() {
            previewDiv.innerHTML = "⚠️ Error, reintentá la foto";
            fotosCalidadEnProceso--;
        };
        reader.readAsDataURL(file);
    });
}

// --- 7. CONSTRUCCIÓN DEL PAYLOAD (claves EXACTAS del Google Sheet) ---
function construirRegistroCalidad(idParaGuardar) {
    const totales = recalcularTotalesCalidad();

    const registro = {
        "Id_Calidad": idParaGuardar,
        // Auditoría: email del operario logueado que crea/modifica el control
        "usuario_registro": usuarioRegistroActual(),
        "Grano": granoActual,
        "Tipo de Control": tipoControlActual,
        "Fecha Analisis": document.getElementById('cal-fecha').value,
        "Cliente": document.getElementById('cal-cliente').value,
        "Muestreo en": document.getElementById('cal-muestreo').value,
        // Contrato Comercial, Variedad, N° CTG y Tipo salieron del formulario:
        // no se usaban al cargar un control. Tampoco se mandan los campos del
        // OTRO tipo de control (ver más abajo).
        //
        // No se mandan como "" a propósito, se OMITEN. El backend distingue las
        // dos cosas: al ACTUALIZAR saltea las claves que no llegan (`undefined`)
        // y deja la celda como está, así editar un control viejo no le borra los
        // datos que ya tenía. Mandar "" sí los borraría.
        "Calibre": document.getElementById('cal-calibre').value,
        "Kg": parseNumeroAR(document.getElementById('cal-kg').value),

        "Humedad": parseNumeroAR(document.getElementById('cal-humedad').value),
        // Materia Extraña se carga en gramos pero se guarda en % como el resto del análisis
        "Materia Extraña": Number(totales.materiaExtrana.toFixed(2)),
        "Insectos Vivos o Muertos": document.querySelector('input[name="cal_insectos"]:checked').value,
        "Olor": document.querySelector('input[name="cal_olor"]:checked').value,
        "observaciones": document.getElementById('cal-observaciones').value,

        // Campos calculados (se envían resueltos para que el Sheet no dependa de fórmulas)
        "Total Granos Buenos": Number(totales.totalBuenos.toFixed(2)),
        "Total de Daños": Number(totales.totalDanios.toFixed(2)),
        // Peso sobre el que se porcentuó todo el análisis (normalmente 200 g)
        "Peso Muestra (g)": Number(totales.pesoMuestra.toFixed(2)),
        "Total Muestra Cargada": Number(totales.totalMuestraG.toFixed(2)),
        "Total Muestra %": Number(totales.totalMuestraPct.toFixed(2)),

        // Multimedia y archivos
        "imagen 1": fotosCalidad["imagen 1"] || "",
        "imagen 2": fotosCalidad["imagen 2"] || "",
        "imagen 3": fotosCalidad["imagen 3"] || "",
        "imagen 4": fotosCalidad["imagen 4"] || "",
        "Archivo2": 0,
        "PDF Control Calidad": ""
    };

    // Campos propios del tipo de control. "N° Lote Cliente" (Cosecha) e
    // "ID Planta" (Flujo de Masa) son la misma columna del Sheet.
    const valor = id => document.getElementById(id).value.trim();
    if (tipoControlActual === "COSECHA") {
        Object.assign(registro, {
            "Contrato Produccion": valor('cal-contrato-prod'),
            "Campo / Establecimiento": valor('cal-campo'),
            "N° Lote Cliente/Planta": valor('cal-lote-cliente-cosecha'),
            "Rinde/ha": parseNumeroAR(document.getElementById('cal-rinde').value)
        });
    } else {
        Object.assign(registro, {
            "Contrato FM": valor('cal-contrato-fm'),
            "Planta": document.getElementById('cal-planta').value,
            "N° Proceso": valor('cal-proceso'),
            "N° Lote Cliente/Planta": valor('cal-lote-cliente'),
            "N° Lote BRC": valor('cal-lote-brc'),
            "N° Lote": valor('cal-lote'),
            "Envase": document.getElementById('cal-envase').value
        });
    }

    // Variables analíticas dinámicas (calibres y defectos del grano activo).
    // Se cargan en gramos y se guardan en % sobre el peso de muestra analizada,
    // para que todo el histórico (incluidos los controles viejos de AppSheet,
    // que ya venían en %) sea comparable y el PDF del cliente sea correcto.
    const pesoMuestra = totales.pesoMuestra;
    document.querySelectorAll('.input-calibre-cal, .input-defecto-cal').forEach(inp => {
        const gramos = parseNumeroAR(inp.value);
        const pct = pesoMuestra > 0 ? (gramos / pesoMuestra) * 100 : 0;
        registro[inp.dataset.campo] = Number(pct.toFixed(2));
    });

    return registro;
}

// --- 8. GUARDADO: COLA OFFLINE (IndexedDB) + SYNC AL BACKEND ---
document.getElementById('form-calidad').addEventListener('submit', function(e) {
    e.preventDefault();

    if (fotosCalidadEnProceso > 0) {
        alert("Esperá un instante: todavía se están procesando fotos. Volvé a tocar \"Guardar\" en unos segundos.");
        return;
    }

    const totales = recalcularTotalesCalidad();
    if (!(totales.pesoMuestra > 0)) {
        alert("Cargá el \"Peso de Muestra Analizada (g)\" (normalmente 200 g): sin ese dato no se pueden calcular los porcentajes.");
        document.getElementById('cal-peso-muestra').focus();
        return;
    }
    // La muestra tiene que cerrar justo en 100%: si no, no se deja guardar
    if (muestraDescuadrada(totales.totalMuestraPct, !!idCalidadEnEdicion)) {
        alert(`No se puede guardar: cargaste ${formatNumeroAR(totales.totalMuestraG, 2)} g (calibres + defectos + materia extraña) sobre una muestra de ${formatNumeroAR(totales.pesoMuestra, 2)} g, o sea ${formatNumeroAR(totales.totalMuestraPct, 2)} %.\n\nLa muestra tiene que cerrar en 100 %. Revisá los gramos cargados.`);
        return;
    }

    const esEdicion = !!idCalidadEnEdicion;
    const idParaGuardar = idCalidadEnEdicion || ("CC-" + Date.now());
    const registro = construirRegistroCalidad(idParaGuardar);

    if (esEdicion) {
        actualizarCalidadExistente(registro);
    } else {
        guardarCalidadNueva(registro);
    }
});

function guardarCalidadNueva(registro) {
    if (!db) { alert("La base local todavía no está lista, intentá de nuevo en un instante."); return; }
    const tx = db.transaction(["controles_calidad"], "readwrite");
    const req = tx.objectStore("controles_calidad").add(registro);

    req.onsuccess = function() {
        alert(`¡Control de calidad de ${nombreGranoActual()} guardado en este celular!\n\n` +
              `Se envía solo al servidor. Mientras no llegue figura como "Pendiente" en el historial: ` +
              `no borres la app ni los datos del navegador hasta que desaparezca esa marca.`);
        resetFormularioCalidad();
        switchTabCalidad('historial');
        if (navigator.onLine) sincronizarCalidadPendientes();
    };
    req.onerror = function(e) {
        console.error("Error al guardar calidad en IndexedDB:", e.target.error);
        alert("⚠️ No se pudo guardar el control en este dispositivo. Motivo: " + (e.target.error ? e.target.error.message : "desconocido"));
    };
}

function actualizarCalidadExistente(registro) {
    if (!db) { alert("La base local todavía no está lista, intentá de nuevo en un instante."); return; }
    const tx = db.transaction(["controles_calidad"], "readwrite");
    const store = tx.objectStore("controles_calidad");
    let encontradoEnColaLocal = false;

    store.openCursor().onsuccess = function(e) {
        const cursor = e.target.result;
        if (cursor) {
            if (cursor.value["Id_Calidad"] === registro["Id_Calidad"]) {
                encontradoEnColaLocal = true;
                // Si lo que estaba en cola era una edición (o un alta que salió
                // sin confirmar), viaja como edición: como alta, el backend
                // diría "ya existía" y la corrección no llegaría.
                const actualizado = Object.assign({}, registro, { id: cursor.value.id });
                const accion = colaAccionAlEditar(cursor.value, "actualizar_calidad");
                if (accion) {
                    actualizado._accion = accion;
                    sinCamposDeAppSheet(actualizado);
                }
                cursor.update(actualizado);
            }
            cursor.continue();
        } else {
            if (!encontradoEnColaLocal) {
                // Ya estaba sincronizado. ANTES se mandaba directo al backend y,
                // sin señal o con la red cortada a mitad, la edición se perdía
                // aunque la app dijera "guardados". Ahora entra a la misma cola
                // que los controles nuevos: queda en el celular hasta que el
                // servidor la confirma.
                const idx = historialCalidad.findIndex(r => r["Id_Calidad"] === registro["Id_Calidad"]);
                if (idx !== -1) historialCalidad[idx] = registro;
                encolarEdicionCalidad(registro);
                return;
            }
            if (navigator.onLine) sincronizarCalidadPendientes();
            alert("¡Cambios del control de calidad guardados en este celular! Se envían solos al servidor.");
            resetFormularioCalidad();
            switchTabCalidad('historial');
        }
    };
}

// "Archivo2" y "PDF Control Calidad" son de AppSheet: la app los manda vacíos
// en el alta, pero en una edición pisaban el link al PDF de los controles
// viejos (actualizarCalidad escribe todo lo que no sea undefined).
function sinCamposDeAppSheet(registro) {
    delete registro["Archivo2"];
    delete registro["PDF Control Calidad"];
    return registro;
}

function encolarEdicionCalidad(registro) {
    const tx = db.transaction(["controles_calidad"], "readwrite");
    const req = tx.objectStore("controles_calidad").add(sinCamposDeAppSheet(Object.assign({}, registro, { _accion: "actualizar_calidad" })));
    req.onsuccess = function() {
        alert("¡Cambios del control de calidad guardados en este celular!\n\n" +
              "Se envían solos al servidor. Mientras no lleguen, el control figura como \"Pendiente\".");
        resetFormularioCalidad();
        switchTabCalidad('historial');
        if (navigator.onLine) sincronizarCalidadPendientes();
    };
    req.onerror = function(e) {
        console.error("Error al encolar la edición de calidad:", e.target.error);
        alert("⚠️ No se pudieron guardar los cambios en este dispositivo. Motivo: " +
              (e.target.error ? e.target.error.message : "desconocido") + "\n\nNo salgas del formulario: volvé a tocar Guardar.");
    };
}

// La cola avisa que el servidor confirmó este control (alta o edición). Pasa a
// la lista de lo que ya está en el servidor para que no desaparezca de la
// pantalla al salir de la cola local.
function calidadConfirmadaPorServidor(item) {
    const limpio = Object.assign({}, item);
    ['id', '_accion', '_pendienteSync', '_intentos', '_ultimoError', '_ultimoIntento', '_proximoIntento',
     '_fallido', '_errorDeDatos', '_sinConfirmar', '_enviosSinConfirmar'].forEach(c => delete limpio[c]);
    const id = limpio["Id_Calidad"];
    if (!id) return;
    calidadConfirmadasRecientes.set(id, limpio);
    const idx = historialCalidad.findIndex(r => r["Id_Calidad"] === id);
    if (idx !== -1) historialCalidad[idx] = limpio;
    else historialCalidad.unshift(limpio);
}

// Sube al backend (Google Apps Script) los registros en cola y los saca de IndexedDB
// La cola de Control de Calidad. La lógica está en cola-sync.js.
// Tenía el mismo bug que Control de Carga: la recursión vivía solo en el
// .then(), así que un control rechazado (por ejemplo, si Drive no aceptaba las
// fotos) frenaba la cola entera y los controles siguientes no salían nunca.
function sincronizarCalidadPendientes() {
    if (typeof sincronizarCola !== 'function') return;
    sincronizarCola(colaPorStore('controles_calidad'));
}

// --- 9. HISTORIAL: LECTURA DEL BACKEND + RENDER DE LA LISTA ---

// La hoja "Control Calidad Garbanzo" viene de AppSheet, así que los datos llegan
// "como se ven" en el Sheet: fechas "8/10/2025", porcentajes "25,20%" (texto con
// coma decimal) y fotos como rutas de Drive. Estas funciones los convierten al
// formato que usa la app (yyyy-mm-dd y números), para que filtros, orden,
// edición y PDF funcionen igual que con los registros creados desde la app.

const CAMPOS_NUMERICOS_CALIDAD = [
    "Kg", "Rinde/ha", "Humedad", "Materia Extraña", "Peso Muestra (g)",
    "Total Granos Buenos", "Total de Daños",
    "Total Muestra Cargada", "Total Muestra %"
];

function normalizarNumeroSheet(valor) {
    if (typeof valor === 'number') return valor;
    if (valor === null || valor === undefined || valor === '') return 0;
    let s = String(valor).trim().replace('%', '').trim();
    if (s.includes(',')) {
        // Formato es-AR: "1.234,56" → puntos de miles fuera, coma decimal a punto
        s = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
        // Solo puntos de miles: "250.000" → 250000
        s = s.replace(/\./g, '');
    }
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
}

function normalizarFechaSheet(valor) {
    if (!valor) return '';
    const s = String(valor).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);   // ISO o ISO+hora
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);      // d/m/aaaa o d/m/aa (locale es-AR)
    if (m) {
        const anio = m[3].length === 2 ? `20${m[3]}` : m[3];    // "26" → "2026"
        return `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    return s;
}

// Google dejó de permitir incrustar imágenes con el formato "uc?export=view".
// Convertimos cualquier link de Drive al CDN final de Google (lh3), que sirve
// la imagen directo (sin redirección) y con CORS abierto: funciona tanto en
// <img> como para descargarla con fetch al armar el PDF.
function extraerIdDrive(valor) {
    const m = String(valor || '').match(/(?:drive\.google\.com\/(?:uc\?(?:[^#]*&)?id=|file\/d\/|open\?id=|thumbnail\?id=)|lh3\.googleusercontent\.com\/d\/)([\w-]+)/);
    return m ? m[1] : null;
}

function normalizarUrlImagenDrive(valor) {
    if (!valor) return valor;
    const id = extraerIdDrive(valor);
    return id ? `https://lh3.googleusercontent.com/d/${id}=w800` : valor;
}

function normalizarRegistroCalidadRemoto(r) {
    const reg = Object.assign({}, r);
    if (!reg["Grano"]) reg["Grano"] = "GARBANZO";
    reg["Fecha Analisis"] = normalizarFechaSheet(reg["Fecha Analisis"]);
    ["imagen 1", "imagen 2", "imagen 3", "imagen 4"].forEach(k => {
        if (reg[k]) reg[k] = normalizarUrlImagenDrive(reg[k]);
    });

    // Campos fijos + todos los calibres/defectos definidos para cualquier grano
    const numericos = new Set(CAMPOS_NUMERICOS_CALIDAD);
    Object.values(CALIDAD_CONFIG).forEach(cfg => {
        (cfg.calibres || []).forEach(c => numericos.add(c));
        (cfg.defectos || []).forEach(d => numericos.add(d));
    });
    numericos.forEach(campo => {
        if (campo in reg) reg[campo] = normalizarNumeroSheet(reg[campo]);
    });
    return reg;
}

// Una foto se puede mostrar si es base64 (sacada desde la app) o una URL
// (resuelta por el Apps Script desde la ruta de AppSheet en Drive).
// Solo http(s) o una imagen embebida: cualquier otra cosa (javascript:, etc.)
// no se pone nunca en un src, venga de donde venga el dato.
function esImagenRenderizable(valor) {
    if (!valor) return false;
    return /^(data:image\/|https?:\/\/)/i.test(String(valor));
}

// Cuantas veces se reintenta antes de darse por vencido. El problema es
// INTERMITENTE: casi siempre alcanza con pedirlo de nuevo.
const CALIDAD_INTENTOS = 3;
const CALIDAD_ESPERA_MS = 800;

// Mira SI la respuesta es lo que se pidio.
//
// Devuelve: "ok" | "vacia" | "no-es-calidad" | "no-es-lista"
//
// La distincion entre "vacia" y "no-es-calidad" es la clave de todo este
// arreglo. Antes las dos daban cero registros y se trataban igual, asi que
// recibir las CARGAS por error se veia identico a "no hay controles".
function clasificarRespuestaCalidad(data) {
    if (!Array.isArray(data)) return "no-es-lista";
    if (data.length === 0) return "vacia";
    if (data.some(r => r && r["Id_Calidad"])) return "ok";
    // Vinieron registros, pero ninguno es de calidad. Si tienen Id_Carga, el
    // backend nos mando el historial de CARGAS: el ?action se perdio por el
    // camino (el 302 de Apps Script lo lleva adentro de una clave opaca).
    if (data.some(r => r && r["Id_Carga"])) return "no-es-calidad";
    return "no-es-calidad";
}

function cargarHistorialCalidadDesdeGoogle(intento) {
    intento = intento || 1;
    if (!navigator.onLine || WEB_APP_URL.includes("AQUÍ_VA")) { restaurarCalidadGuardada(); return; }

    // El _ que cambia en cada pedido evita que un cache intermedio (proxy,
    // navegador) devuelva la respuesta de OTRA accion.
    const url = urlBackend("read_calidad", `_=${Date.now()}_${intento}`);

    fetch(url)
        .then(res => res.json())
        .then(data => {
            const que = clasificarRespuestaCalidad(data);

            if (que === "ok") {
                const soloCalidad = data.filter(r => r && r["Id_Calidad"]);
                historialCalidad = soloCalidad.map(normalizarRegistroCalidadRemoto);
                // Lo que se confirmó recién y todavía no vino en esta lectura
                // (la lectura salió antes de que llegara, o el Sheet tarda en
                // mostrarlo) se mantiene: si no, desaparecería de la pantalla.
                const idsServidor = new Set(soloCalidad.map(r => r["Id_Calidad"]));
                calidadConfirmadasRecientes.forEach((item, id) => {
                    if (idsServidor.has(id)) calidadConfirmadasRecientes.delete(id);
                    else historialCalidad.unshift(item);
                });
                // Lo que quedó "sin confirmar" en la cola y SÍ está en el
                // servidor llegó bien: recién ahora sale del celular.
                if (typeof colaConfirmarPorServidor === "function") {
                    colaConfirmarPorServidor("controles_calidad", "Id_Calidad", idsServidor)
                        .then(borrados => { if (borrados) filtrarYRenderizarCalidad(); });
                }
                // Copia para poder verlo sin señal (Calidad no trae base64:
                // sus imágenes ya son rutas, así que se guarda casi entero).
                guardarHistorialLocal("calidad", historialCalidad);
                avisoHistorialGuardado("tabla-calidad-body", null);
                filtrarYRenderizarCalidad();
                return;
            }

            if (que === "vacia") {
                // El servidor contestó bien y dice que no hay controles. Es una
                // respuesta válida: NO se reintenta ni se pisa lo que ya haya.
                console.warn("[calidad] El servidor devolvió una lista vacía.");
                if (historialCalidad.length === 0) filtrarYRenderizarCalidad();
                return;
            }

            // Llegó cualquier otra cosa: lo más común es el historial de CARGAS,
            // porque el ?action se perdió. Esto NO es "no hay controles".
            console.warn("[calidad] El servidor devolvió algo que no son controles de calidad" +
                " (" + que + ", " + (Array.isArray(data) ? data.length + " registros" : typeof data) + ")." +
                " Intento " + intento + " de " + CALIDAD_INTENTOS + ".");

            if (intento < CALIDAD_INTENTOS) {
                setTimeout(function () { cargarHistorialCalidadDesdeGoogle(intento + 1); }, CALIDAD_ESPERA_MS * intento);
                return;
            }

            // Se acabaron los intentos. NUNCA se pisa historialCalidad con vacío:
            // si ya había datos, se dejan. Si no, se muestra la copia guardada o
            // el motivo real.
            restaurarCalidadGuardada("el servidor devolvió datos de otro módulo");
        })
        .catch(err => {
            console.error("[calidad] Error cargando el historial (intento " + intento + "):", err);
            if (intento < CALIDAD_INTENTOS) {
                setTimeout(function () { cargarHistorialCalidadDesdeGoogle(intento + 1); }, CALIDAD_ESPERA_MS * intento);
                return;
            }
            restaurarCalidadGuardada(err && err.message ? err.message : "error de red");
        });
}

// Sin señal, o si el backend no contestó: la copia guardada en el celular.
// El chequeo de length evita pisar datos frescos: lo viejo nunca gana.
function restaurarCalidadGuardada(motivo) {
    if (historialCalidad.length > 0) return;
    const copia = (typeof leerHistorialLocal === "function") ? leerHistorialLocal("calidad") : null;

    if (!copia) {
        // Ni datos del servidor ni copia guardada. ANTES acá no pasaba nada y
        // la tabla quedaba con "No hay controles de calidad registrados", que
        // es mentira: los controles están, lo que falló fue traerlos.
        if (typeof avisoTablaSinDatos === "function") {
            avisoTablaSinDatos("tabla-calidad-body", 6,
                "No se pudo cargar el historial" + (motivo ? " (" + motivo + ")" : "") +
                ". Los controles NO se perdieron: revisá la conexión y volvé a entrar.");
        }
        return;
    }

    historialCalidad = copia.registros;
    avisoHistorialGuardado("tabla-calidad-body", copia);
    filtrarYRenderizarCalidad();
}

function obtenerCalidadLocales() {
    return new Promise((resolve) => {
        if (!db || !db.objectStoreNames.contains("controles_calidad")) { resolve([]); return; }
        try {
            const tx = db.transaction(["controles_calidad"], "readonly");
            const req = tx.objectStore("controles_calidad").getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        } catch (err) { resolve([]); }
    });
}

async function filtrarYRenderizarCalidad() {
    const tbody = document.getElementById('tabla-calidad-body');
    if (!tbody) return;

    const txt = (document.getElementById('filter-cal-search').value || '').toLowerCase();
    const fechaDesde = document.getElementById('filter-cal-fecha-desde').value;
    const fechaHasta = document.getElementById('filter-cal-fecha-hasta').value;

    const locales = (await obtenerCalidadLocales()).map(r => Object.assign({}, r, { _pendienteSync: true }));

    // RED DE CONTENCIÓN. Si el historial quedó vacío pero hay una copia
    // guardada en el celular, se usa la copia. Sin esto, cualquier cosa que
    // deje historialCalidad en [] hace que la tabla pase de 64 filas a "no hay
    // controles registrados", que es lo peor que puede decir: parece que los
    // datos no existen cuando en realidad están en el Sheet.
    if (historialCalidad.length === 0 && typeof leerHistorialLocal === "function") {
        const copiaLocal = leerHistorialLocal("calidad");
        if (copiaLocal && copiaLocal.registros && copiaLocal.registros.length) {
            historialCalidad = copiaLocal.registros;
            if (typeof avisoHistorialGuardado === "function") {
                avisoHistorialGuardado("tabla-calidad-body", copiaLocal);
            }

            // EL RASTRO VA ACÁ, no en el "no hay controles" de más abajo.
            // Al rellenar con la copia, la tabla ya nunca queda vacía, así
            // que aquel rastro no se escribía NUNCA y el hallazgo 14 seguía
            // sin poder diagnosticarse. Este es el momento exacto en que
            // algo dejó historialCalidad vacío: acá es donde sirve el stack.
            console.warn("[calidad] historialCalidad estaba VACÍO y se usó la copia guardada del " +
                (copiaLocal.fecha || "?") +
                ". online=" + navigator.onLine +
                " grano=" + granoActual +
                "\nQuién llegó hasta acá:\n" + (new Error().stack || "(sin rastro)"));
        }
    }

    const idsLocales = new Set(locales.map(r => r["Id_Calidad"]));
    const remotos = historialCalidad.filter(r => !idsLocales.has(r["Id_Calidad"]));
    const lista = locales.concat(remotos);

    let filtrados = lista.filter(item => {
        if ((item["Grano"] || "GARBANZO") !== granoActual) return false;
        if (tipoControlDe(item) !== tipoControlActual) return false;
        const fecha = item["Fecha Analisis"] || '';
        if (fechaDesde && fecha && fecha < fechaDesde) return false;
        if (fechaHasta && fecha && fecha > fechaHasta) return false;
        if (txt) {
            const buscable = [
                item["Cliente"], item["Variedad"], item["N° Lote"], item["N° Lote BRC"],
                item["N° Lote Cliente/Planta"], item["Contrato Comercial"],
                item["Contrato Produccion"], item["Contrato FM"], item["N° Proceso"],
                item["Campo / Establecimiento"], item["Planta"]
            ].join(' ').toLowerCase();
            if (!buscable.includes(txt)) return false;
        }
        return true;
    });

    filtrados.sort((a, b) => (b["Fecha Analisis"] || '').localeCompare(a["Fecha Analisis"] || ''));

    // Vista por contrato: sin carpeta abierta se muestran las carpetas; con
    // una abierta, la tabla de siempre pero solo con sus controles. Los
    // filtros de arriba (fechas, búsqueda) valen para las dos cosas.
    pintarBarraVistaCalidad();
    if (vistaHistorialCalidad === "carpetas") {
        if (contratoCalidadAbierto === null) {
            pintarCarpetasCalidad(filtrados);
            return;
        }
        filtrados = filtrados.filter(item => contratoCalidadDe(item) === contratoCalidadAbierto);
        if (hayNivelProcesoCalidad()) {
            if (procesoCalidadAbierto === null) {
                pintarCarpetasProcesoCalidad(filtrados);
                return;
            }
            filtrados = filtrados.filter(item => claveProcesoCalidad(item) === procesoCalidadAbierto);
        }
    }

    // Si la tabla YA tenía filas y ahora queda vacía, algo se perdió por el
    // camino. Se deja el rastro con el stack para saber quién la vacío: es la
    // única forma de agarrar esto si pasa en el celular de un operario.
    const teniaFilas = tbody.getAttribute("data-tenia-filas") === "1";
    tbody.setAttribute("data-tenia-filas", filtrados.length ? "1" : "0");

    tbody.innerHTML = "";
    if (filtrados.length === 0) {
        if (teniaFilas) {
            console.warn("[calidad] La tabla TENÍA datos y quedó vacía." +
                " historialCalidad=" + historialCalidad.length +
                " locales=" + locales.length +
                " grano=" + granoActual +
                " filtroTexto=" + JSON.stringify(txt) +
                " desde=" + JSON.stringify(fechaDesde) + " hasta=" + JSON.stringify(fechaHasta) +
                "\nQuién la vacío:\n" + (new Error().stack || "(sin rastro)"));
        }
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#999;">No hay controles de calidad registrados.</td></tr>`;
        return;
    }

    filtrados.forEach(item => {
        const tr = document.createElement('tr');
        const dataString = btoa(unescape(encodeURIComponent(JSON.stringify(item))));
        // Click en la fila → vista detalle solo lectura (los botones de la
        // columna Acciones tienen stopPropagation, así que no interfieren)
        tr.style.cursor = 'pointer';
        tr.onclick = () => abrirDetalleCalidad(dataString);
        const foto = [item["imagen 1"], item["imagen 2"], item["imagen 3"], item["imagen 4"]].find(esImagenRenderizable) || "";
        const miniatura = foto
            ? `<img src="${escapeHtml(foto)}" class="thumb-historial" alt="Muestra">`
            : `<div class="thumb-historial thumb-vacia"><i class="fas fa-seedling"></i></div>`;
        const etiquetaPendiente = item._pendienteSync
            ? `<br><span class="badge-pendiente" title="${escapeHtml('Guardado en este celular, todavía no llegó al servidor' + (item._ultimoError ? '. Último intento: ' + item._ultimoError : '')).replace(/"/g, '&quot;')}"><i class="fas fa-clock"></i> Pendiente de envío</span>`
            : '';
        // Referencia según el tipo; los controles viejos sin contrato muestran lote / variedad
        const referencia = (tipoControlActual === "COSECHA"
                ? [item["Contrato Produccion"], item["Campo / Establecimiento"]]
                : [item["Contrato FM"], item["N° Proceso"], item["Calibre"], item["N° Lote Cliente/Planta"]]
            ).filter(Boolean).join(' / ')
            || [item["N° Lote"], item["Variedad"]].filter(Boolean).join(' / ') || '-';

        tr.innerHTML = `
            <td data-label="Foto" class="td-thumb">${miniatura}</td>
            <td data-label="Fecha" class="td-fecha">${escapeHtml(item["Fecha Analisis"] || '-')}<span class="reg-num-movil">#${escapeHtml(item["Id_Calidad"] || '')}</span></td>
            <td data-label="Cliente"><b>${escapeHtml(item["Cliente"] || '-')}</b>${etiquetaPendiente}</td>
            <td data-label="${etiquetaReferenciaCalidad()}">${escapeHtml(referencia)}</td>
            <td data-label="Kg">${escapeHtml(String(item["Kg"] || 0))} kg</td>
            <td class="td-acciones" onclick="event.stopPropagation();">
                <button class="btn-table-action" onclick="cargarCalidadParaEditar('${dataString}')" title="Editar control">
                    <i class="fas fa-pen" style="color:#ef6c00; font-size: 1.1rem; cursor:pointer;"></i>
                </button>
                <button class="btn-table-action" onclick="eliminarCalidad('${dataString}')" title="Eliminar control">
                    <i class="fas fa-trash" style="color:#c62828; font-size: 1.1rem; cursor:pointer;"></i>
                </button>
                <button class="btn-table-action" onclick="generarPDFCalidad('${dataString}')" title="Descargar PDF">
                    <i class="fas fa-file-pdf" style="color:#b71c1c; font-size: 1.2rem; cursor:pointer;"></i>
                </button>
                ${typeof botonCorreoHistorialHtml === 'function' ? botonCorreoHistorialHtml(item, dataString, 'calidad') : ''}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

// --- 9-B. VISTA POR CONTRATO ("CARPETAS") ---
// Cada contrato es una carpeta con todos sus controles: Cosecha se agrupa por
// Contrato de Producción y Flujo de Masa por Contrato FM. Los controles sin
// contrato (los viejos de AppSheet, en general) van a "Sin contrato".

function contratoCalidadDe(item) {
    const campo = tipoControlDe(item) === "COSECHA" ? "Contrato Produccion" : "Contrato FM";
    return String(item[campo] || '').trim();
}

// Las carpetas de proceso existen solo en Flujo de Masa y adentro de un
// contrato de verdad. Cosecha y "Sin contrato" (los controles viejos de
// AppSheet, que en N° Proceso tienen cosas como "Cosecha El Orejón") siguen
// mostrando la tabla directo, como antes.
function hayNivelProcesoCalidad() {
    return vistaHistorialCalidad === "carpetas"
        && tipoControlActual === "FLUJO DE MASA"
        && !!contratoCalidadAbierto;
}

// Un mismo proceso se carga a veces "PR 574" y a veces "PR574": la clave
// ignora mayúsculas, espacios, guiones, puntos y guiones bajos para que caigan
// en la misma carpeta. El Sheet no se toca.
function claveProcesoCalidad(item) {
    return String(item["N° Proceso"] || '').toUpperCase().replace(/[\s\-_.]/g, '');
}

function cambiarVistaHistorialCalidad(vista) {
    vistaHistorialCalidad = vista === "lista" ? "lista" : "carpetas";
    contratoCalidadAbierto = null;
    procesoCalidadAbierto = null;
    try { localStorage.setItem(CALIDAD_VISTA_KEY, vistaHistorialCalidad); } catch (e) { /* sin storage */ }
    filtrarYRenderizarCalidad();
}

function abrirCarpetaCalidad(indice) {
    const carpeta = carpetasCalidadPintadas[indice];
    if (!carpeta) return;
    contratoCalidadAbierto = carpeta.contrato;
    procesoCalidadAbierto = null;
    filtrarYRenderizarCalidad();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function abrirProcesoCalidad(indice) {
    const proceso = procesosCalidadPintados[indice];
    if (!proceso) return;
    procesoCalidadAbierto = proceso.clave;
    filtrarYRenderizarCalidad();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// "Volver" sube un nivel: del proceso a los procesos del contrato, y de ahí a
// los contratos.
function cerrarCarpetaCalidad() {
    if (hayNivelProcesoCalidad() && procesoCalidadAbierto !== null) {
        procesoCalidadAbierto = null;
    } else {
        contratoCalidadAbierto = null;
        procesoCalidadAbierto = null;
    }
    filtrarYRenderizarCalidad();
}

// Botones de vista, la "miga" de la carpeta abierta y qué se ve (carpetas o tabla)
function pintarBarraVistaCalidad() {
    const enCarpetas = vistaHistorialCalidad === "carpetas";
    const carpetaAbierta = enCarpetas && contratoCalidadAbierto !== null;
    const conProcesos = hayNivelProcesoCalidad();
    const procesoAbierto = conProcesos && procesoCalidadAbierto !== null;
    // Grilla de carpetas: la de contratos, o la de procesos de un contrato FM
    const veGrilla = enCarpetas && (!carpetaAbierta || (conProcesos && !procesoAbierto));

    let titulo = '';
    if (carpetaAbierta) {
        titulo = contratoCalidadAbierto || 'Sin contrato';
        if (procesoAbierto) {
            const proceso = procesosCalidadPintados.find(p => p.clave === procesoCalidadAbierto);
            // Recién guardado un pedido, la carpeta se abre sin haber pintado la grilla
            const pedido = (!proceso && typeof pedidoDeProceso === 'function')
                ? pedidoDeProceso(contratoCalidadAbierto, procesoCalidadAbierto) : null;
            titulo += ' › ' + (proceso ? proceso.nombre : (pedido ? pedido.N_Proceso : (procesoCalidadAbierto || 'Sin N° de proceso')));
        }
    }

    document.getElementById('btn-cal-vista-carpetas').classList.toggle('activo', enCarpetas);
    document.getElementById('btn-cal-vista-lista').classList.toggle('activo', !enCarpetas);
    document.getElementById('cal-carpeta-abierta').classList.toggle('hidden', !carpetaAbierta);
    document.getElementById('cal-carpeta-nombre').textContent = titulo;
    document.getElementById('cal-carpeta-volver-texto').textContent = procesoAbierto ? 'Procesos' : 'Contratos';
    document.getElementById('cal-carpetas').classList.toggle('hidden', !veGrilla);
    document.getElementById('cal-tabla-wrapper').classList.toggle('hidden', veGrilla);
    // Proceso abierto: el pedido arriba de la tabla y el seguimiento abajo (pedido-proceso.js)
    if (typeof pintarPanelProcesoPedido === 'function') {
        pintarPanelProcesoPedido(procesoAbierto && procesoCalidadAbierto ? procesoCalidadAbierto : null);
    }
}

// Fecha corta de las tarjetas (2026-11-03 → 03/11/26) y listas resumidas
// ("Viel, Tecnocampo y 2 más"). Las usan las carpetas de contrato y de proceso.
function fechaCortaCarpetaCalidad(f) {
    const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : (f || '-');
}

function resumenListaCarpetaCalidad(lista) {
    return lista.length <= 2 ? lista.join(', ') : `${lista.slice(0, 2).join(', ')} y ${lista.length - 2} más`;
}

function periodoCarpetaCalidad(desde, hasta) {
    return desde === hasta
        ? fechaCortaCarpetaCalidad(hasta)
        : `${fechaCortaCarpetaCalidad(desde)} al ${fechaCortaCarpetaCalidad(hasta)}`;
}

function pintarCarpetasCalidad(controles) {
    const caja = document.getElementById('cal-carpetas');
    const porContrato = {};
    controles.forEach(item => {
        const contrato = contratoCalidadDe(item);
        (porContrato[contrato] = porContrato[contrato] || []).push(item);
    });
    // Flujo de Masa: un contrato que todavía solo tiene un pedido (sin
    // controles) también es carpeta (pedido-proceso.js).
    const pedidosPorContrato = {};
    if (typeof pedidosVisiblesCalidad === 'function') {
        pedidosVisiblesCalidad().forEach(p => {
            const contrato = contratoDelPedido(p);
            (pedidosPorContrato[contrato] = pedidosPorContrato[contrato] || []).push(p);
            if (!porContrato[contrato]) porContrato[contrato] = [];
        });
    }

    const unicos = (lista, campo) => [...new Set(lista.map(i => String(i[campo] || '').trim()).filter(Boolean))];
    carpetasCalidadPintadas = Object.keys(porContrato).map(contrato => {
        const items = porContrato[contrato];   // ya vienen del más nuevo al más viejo
        const pedidos = pedidosPorContrato[contrato] || [];
        const fechas = items.map(i => i["Fecha Analisis"]).concat(pedidos.map(p => p.Fecha)).filter(Boolean).sort();
        const lugares = unicos(items, tipoControlActual === "COSECHA" ? "Campo / Establecimiento" : "Planta");
        unicos(pedidos, "Planta").forEach(pl => { if (!lugares.includes(pl)) lugares.push(pl); });
        return {
            contrato,
            items,
            pedidos: pedidos.length,
            desde: fechas[0] || '',
            hasta: fechas[fechas.length - 1] || '',
            clientes: unicos(items, "Cliente"),
            lugares,
            kg: items.reduce((t, i) => t + (Number(i["Kg"]) || 0), 0),
            pendientes: items.filter(i => i._pendienteSync).length
        };
    });
    // El contrato con actividad más reciente primero; "Sin contrato" al final
    carpetasCalidadPintadas.sort((a, b) => {
        if (!a.contrato !== !b.contrato) return a.contrato ? -1 : 1;
        return b.hasta.localeCompare(a.hasta);
    });

    if (!carpetasCalidadPintadas.length) {
        caja.innerHTML = '<p class="cal-carpetas-vacio">No hay controles registrados.</p>';
        return;
    }

    const resumen = resumenListaCarpetaCalidad;
    const etiquetaLugar = tipoControlActual === "COSECHA" ? "Campo" : "Planta";

    caja.innerHTML = carpetasCalidadPintadas.map((c, i) => {
        const n = c.items.length;
        const periodo = periodoCarpetaCalidad(c.desde, c.hasta);
        return `
            <button type="button" class="cal-carpeta${c.contrato ? '' : ' sin-contrato'}" onclick="abrirCarpetaCalidad(${i})">
                <div class="cal-carpeta-cab">
                    <span class="cal-carpeta-nombre"><i class="fas fa-folder"></i> ${escapeHtml(c.contrato || 'Sin contrato')}</span>
                    <span class="cal-carpeta-cantidad">${n} control${n === 1 ? '' : 'es'}</span>
                </div>
                ${c.pedidos ? `<div class="cal-carpeta-dato">Pedidos de proceso: <b>${c.pedidos}</b></div>` : ''}
                ${c.clientes.length ? `<div class="cal-carpeta-dato">Cliente: <b>${escapeHtml(resumen(c.clientes))}</b></div>` : ''}
                ${c.lugares.length ? `<div class="cal-carpeta-dato">${etiquetaLugar}: <b>${escapeHtml(resumen(c.lugares))}</b></div>` : ''}
                <div class="cal-carpeta-dato">${escapeHtml(periodo)}${c.kg ? ` · <b>${formatNumeroAR(c.kg, 0)} kg</b>` : ''}</div>
                ${c.pendientes ? `<div class="cal-carpeta-dato"><span class="badge-pendiente"><i class="fas fa-clock"></i> ${c.pendientes} sin subir</span></div>` : ''}
            </button>`;
    }).join('');
}

// --- 9-C. CARPETAS DE PROCESO (Flujo de Masa, adentro de un Contrato FM) ---
// Un contrato tiene varios procesos y cada proceso es una carpeta. El mismo
// proceso se controla en varios calibres (PR 622 en 9 mm y 8 mm): es UNA
// carpeta, y el calibre se ve en cada control. Más adelante, adentro de cada
// proceso van a estar también el Pedido de proceso y el Seguimiento.
function pintarCarpetasProcesoCalidad(controles) {
    const caja = document.getElementById('cal-carpetas');
    const porProceso = {};
    controles.forEach(item => {
        const clave = claveProcesoCalidad(item);
        (porProceso[clave] = porProceso[clave] || []).push(item);
    });
    // Un proceso con pedido y todavía sin controles también es carpeta: el
    // pedido es lo primero que se carga (pedido-proceso.js).
    const hayPedidos = typeof pedidosVisiblesCalidad === 'function';
    if (hayPedidos) {
        pedidosVisiblesCalidad()
            .filter(p => contratoDelPedido(p) === contratoCalidadAbierto)
            .forEach(p => {
                const clave = clavePedidoProceso(p);
                if (!porProceso[clave]) porProceso[clave] = [];
            });
    }

    const unicos = (lista, campo) => [...new Set(lista.map(i => String(i[campo] || '').trim()).filter(Boolean))];
    procesosCalidadPintados = Object.keys(porProceso).map(clave => {
        const items = porProceso[clave];   // ya vienen del más nuevo al más viejo
        const pedido = hayPedidos ? pedidoDeProceso(contratoCalidadAbierto, clave) : null;
        const fechas = items.map(i => i["Fecha Analisis"]).concat(pedido ? [pedido.Fecha] : []).filter(Boolean).sort();
        // Sin controles todavía: los calibres que pidió el pedido
        const calibres = items.length ? unicos(items, "Calibre")
            : (pedido ? String(pedido.Calibres || '').split(',').map(s => s.trim()).filter(Boolean) : []);
        const plantas = unicos(items, "Planta");
        if (pedido && pedido.Planta && !plantas.includes(pedido.Planta)) plantas.push(pedido.Planta);
        return {
            clave,
            // Se muestra como lo escribieron en el control más reciente (o en el pedido)
            nombre: String((items.length ? items[0]["N° Proceso"] : (pedido ? pedido.N_Proceso : '')) || '').trim(),
            items,
            pedido,
            desde: fechas[0] || '',
            hasta: fechas[fechas.length - 1] || '',
            // De mayor a menor: 9mm · 8mm · 7mm
            calibres: calibres.sort((a, b) =>
                (parseFloat(b.replace(',', '.')) || 0) - (parseFloat(a.replace(',', '.')) || 0)),
            plantas,
            pendientes: items.filter(i => i._pendienteSync).length
        };
    });
    // El proceso con actividad más reciente primero; "Sin N° de proceso" al final
    procesosCalidadPintados.sort((a, b) => {
        if (!a.clave !== !b.clave) return a.clave ? -1 : 1;
        return b.hasta.localeCompare(a.hasta);
    });

    if (!procesosCalidadPintados.length) {
        caja.innerHTML = '<p class="cal-carpetas-vacio">No hay controles en este contrato.</p>';
        return;
    }

    caja.innerHTML = procesosCalidadPintados.map((p, i) => {
        const n = p.items.length;
        return `
            <button type="button" class="cal-carpeta${p.clave ? '' : ' sin-contrato'}" onclick="abrirProcesoCalidad(${i})">
                <div class="cal-carpeta-cab">
                    <span class="cal-carpeta-nombre"><i class="fas fa-folder"></i> ${escapeHtml(p.clave ? p.nombre : 'Sin N° de proceso')}</span>
                    <span class="cal-carpeta-cantidad">${n} control${n === 1 ? '' : 'es'}</span>
                </div>
                ${hayPedidos && p.clave ? `<div class="cal-carpeta-dato cal-carpeta-etiquetas">${etiquetaPedidoProcesoHtml(p.pedido)}${typeof etiquetasSeguimientoHtml === 'function' ? etiquetasSeguimientoHtml(p.pedido) : ''}</div>` : ''}
                ${p.calibres.length ? `<div class="cal-carpeta-dato">Calibre: <b>${escapeHtml(p.calibres.join(' · '))}</b></div>` : ''}
                ${p.plantas.length ? `<div class="cal-carpeta-dato">Planta: <b>${escapeHtml(resumenListaCarpetaCalidad(p.plantas))}</b></div>` : ''}
                <div class="cal-carpeta-dato">${escapeHtml(periodoCarpetaCalidad(p.desde, p.hasta))}</div>
                ${p.pendientes ? `<div class="cal-carpeta-dato"><span class="badge-pendiente"><i class="fas fa-clock"></i> ${p.pendientes} sin subir</span></div>` : ''}
            </button>`;
    }).join('');
}

// --- 10-A. VISTA DETALLE (SOLO LECTURA, mismo patrón que Control de Carga) ---
let calidadDetalleActual = null;

function abrirDetalleCalidad(dataString) {
    try {
        const item = JSON.parse(decodeURIComponent(escape(atob(dataString))));
        calidadDetalleActual = item;
        const cfg = CALIDAD_CONFIG[item["Grano"]] || CALIDAD_CONFIG[granoActual];
        const num = v => typeof v === 'number' ? v : (parseFloat(v) || 0);
        const texto = (id, valor) => {
            const el = document.getElementById(id);
            if (el) el.textContent = (valor === undefined || valor === null || valor === '') ? '-' : valor;
        };

        document.getElementById('det-cal-titulo-grano').textContent = cfg.nombre;
        const tipoItem = tipoControlDe(item);
        const esCosecha = tipoItem === "COSECHA";

        // Información general
        texto('det-cal-tipo-control', TIPOS_CONTROL_CALIDAD[tipoItem].nombre +
            (item["Tipo de Control"] ? '' : ' (control anterior, sin tipo grabado)'));
        texto('det-cal-fecha', item["Fecha Analisis"]);
        texto('det-cal-cliente', item["Cliente"]);
        texto('det-cal-muestreo', item["Muestreo en"]);
        texto('det-cal-kg', num(item["Kg"]) ? num(item["Kg"]).toLocaleString('es-AR') + ' kg' : '-');
        const pesoMuestraDet = num(item["Peso Muestra (g)"]);
        texto('det-cal-peso-muestra', pesoMuestraDet ? formatNumeroAR(pesoMuestraDet, 2) + ' g' : '-');
        texto('det-cal-tipo', item["Tipo"]);
        texto('det-cal-calibre', item["Calibre"]);
        texto('det-cal-envase', item["Envase"]);
        texto('det-cal-variedad', item["Variedad"]);

        // Lotes y contratos
        texto('det-cal-lote', item["N° Lote"]);
        texto('det-cal-lote-brc', item["N° Lote BRC"]);
        texto('det-cal-lote-cliente', item["N° Lote Cliente/Planta"]);
        texto('det-cal-ctg', item["N° CTG"]);
        texto('det-cal-contrato-prod', item["Contrato Produccion"]);
        texto('det-cal-contrato-com', item["Contrato Comercial"]);
        texto('det-cal-contrato-fm', item["Contrato FM"]);
        texto('det-cal-proceso', item["N° Proceso"]);
        texto('det-cal-campo', item["Campo / Establecimiento"]);
        texto('det-cal-rinde', num(item["Rinde/ha"]) ? formatNumeroAR(num(item["Rinde/ha"]), 2) + ' kg/ha' : '-');
        texto('det-cal-planta', item["Planta"]);
        document.getElementById('det-cal-lote-cliente-label').textContent = esCosecha ? 'N° Lote Cliente' : 'ID Planta (partida del lote)';

        // Se ocultan los datos que no corresponden al tipo, salvo que el control
        // los tenga cargados (los viejos pueden tener de todo).
        const soloDe = {
            "COSECHA": ['det-cal-campo', 'det-cal-rinde', 'det-cal-contrato-prod'],
            "FLUJO DE MASA": ['det-cal-planta', 'det-cal-proceso', 'det-cal-contrato-fm', 'det-cal-envase', 'det-cal-lote-brc', 'det-cal-lote']
        };
        Object.keys(soloDe).forEach(tipo => soloDe[tipo].forEach(id => {
            const el = document.getElementById(id);
            const ocultar = tipo !== tipoItem && el.textContent === '-';
            el.closest('.detalle-item').classList.toggle('hidden', ocultar);
        }));

        // Analítica: calibres, defectos y condición (con totales recalculados)
        const fila = (nombre, valor) => `<div class="detalle-verificacion"><span>${escapeHtml(String(nombre))}</span><span class="valor">${valor}</span></div>`;
        const totalBuenos = cfg.calibres.reduce((s, c) => s + num(item[c]), 0);
        const totalDanios = cfg.defectos.reduce((s, d) => s + num(item[d]), 0);
        document.getElementById('det-cal-calibres').innerHTML =
            cfg.calibres.map(c => fila(c, pdfFormatearPct(num(item[c])))).join('') +
            fila('TOTAL GRANOS BUENOS', `<b>${pdfFormatearPct(totalBuenos)}</b>`);
        document.getElementById('det-cal-defectos').innerHTML =
            cfg.defectos.map(d => fila(d, pdfFormatearPct(num(item[d])))).join('') +
            fila('TOTAL DE DAÑOS', `<b>${pdfFormatearPct(totalDanios)}</b>`);
        document.getElementById('det-cal-condicion').innerHTML =
            fila('Humedad', pdfFormatearPct(num(item["Humedad"]))) +
            fila('Materia Extraña', pdfFormatearPct(num(item["Materia Extraña"]))) +
            fila('Insectos Vivos o Muertos', item["Insectos Vivos o Muertos"] === 'SI' ? '✕ Sí' : '✓ No') +
            fila('Olor', item["Olor"] === 'SI' ? '✕ Sí' : '✓ No');

        texto('det-cal-observaciones', item["observaciones"]);

        // Fotos
        const contFotos = document.getElementById('det-cal-fotos');
        const fotos = [1, 2, 3, 4]
            .map(i => ({ nombre: `Imagen ${i}`, src: item[`imagen ${i}`] }))
            .filter(f => esImagenRenderizable(f.src));
        contFotos.innerHTML = fotos.length > 0
            ? fotos.map(f => `
                <div class="detalle-foto-box">
                    <img src="${escapeHtml(f.src)}" alt="${f.nombre}" class="detalle-foto-img">
                    <div class="detalle-foto-label">${f.nombre}</div>
                </div>`).join('')
            : '<p style="color: #999;">No hay fotos registradas</p>';

        cambiarVista('view-detalle-calidad');
        window.scrollTo({ top: 0 });
    } catch (e) {
        console.error("Error al abrir el detalle de calidad:", e);
        alert("No se pudo abrir el detalle de este control.");
    }
}

function cerrarDetalleCalidad() {
    calidadDetalleActual = null;
    cambiarVista('view-modulo-calidad');
}

function editarDesdeDetalleCalidad() {
    if (!calidadDetalleActual) return;
    const dataString = btoa(unescape(encodeURIComponent(JSON.stringify(calidadDetalleActual))));
    cargarCalidadParaEditar(dataString);
}

function pdfDesdeDetalleCalidad() {
    if (!calidadDetalleActual) return;
    const dataString = btoa(unescape(encodeURIComponent(JSON.stringify(calidadDetalleActual))));
    generarPDFCalidad(dataString);
}

function enviarCorreoDesdeDetalleCalidad() {
    if (!calidadDetalleActual) return;
    if (typeof abrirModalCorreo !== 'function') {
        alert("El módulo de correo no se cargó. Recargá la app (Ctrl+F5) e intentá de nuevo.");
        return;
    }
    abrirModalCorreo(calidadDetalleActual, 'calidad');
}

function eliminarDesdeDetalleCalidad() {
    if (!calidadDetalleActual) return;
    const dataString = btoa(unescape(encodeURIComponent(JSON.stringify(calidadDetalleActual))));
    eliminarCalidad(dataString); // pide confirmación adentro
    cerrarDetalleCalidad();
}

// --- 10. EDICIÓN Y BORRADO ---
function cargarCalidadParaEditar(base64Data) {
    try {
        const item = JSON.parse(decodeURIComponent(escape(atob(base64Data))));

        granoActual = item["Grano"] || granoActual;
        tipoControlActual = tipoControlDe(item);
        document.getElementById('lbl-grano-actual').textContent = nombreGranoActual();
        document.getElementById('lbl-grano-form').textContent = nombreGranoActual();
        resetFormularioCalidad();
        switchTabCalidad('nuevo');
        cambiarVista('view-modulo-calidad');

        // Cabecera
        document.getElementById('cal-fecha').value = item["Fecha Analisis"] || "";
        poblarSelect(document.getElementById('cal-cliente'), 'cliente', item["Cliente"] || "");
        poblarSelect(document.getElementById('cal-muestreo'), 'muestreo', item["Muestreo en"] || "");
        // Campos de los dos tipos: solo se ve y se guarda el bloque del tipo del control
        document.getElementById('cal-contrato-prod').value = item["Contrato Produccion"] || "";
        document.getElementById('cal-campo').value = item["Campo / Establecimiento"] || "";
        document.getElementById('cal-lote-cliente-cosecha').value = item["N° Lote Cliente/Planta"] || "";
        document.getElementById('cal-rinde').value = valorPlanoParaEditar(item["Rinde/ha"] || 0);
        document.getElementById('cal-contrato-fm').value = item["Contrato FM"] || "";
        poblarSelect(document.getElementById('cal-planta'), 'plantaCalidad', item["Planta"] || "");
        document.getElementById('cal-lote-cliente').value = item["N° Lote Cliente/Planta"] || "";
        document.getElementById('cal-lote-brc').value = item["N° Lote BRC"] || "";
        document.getElementById('cal-proceso').value = item["N° Proceso"] || "";
        document.getElementById('cal-lote').value = item["N° Lote"] || "";
        // Los campos que salieron del formulario ya no se cargan acá: sus inputs
        // no existen y getElementById devolvería null. Sus valores siguen en el
        // Sheet y se ven en el detalle del control.
        poblarSelect(document.getElementById('cal-calibre'), 'calibre', item["Calibre"] || "");
        poblarSelect(document.getElementById('cal-envase'), 'envase', item["Envase"] || "");
        document.getElementById('cal-kg').value = valorPlanoParaEditar(item["Kg"] || 0);

        // Variables analíticas: en el Sheet están en %, en el formulario se editan
        // en gramos, así que hay que convertirlas contra el peso de muestra del
        // control. Los controles viejos (AppSheet) no tienen esa columna: se asume
        // 100 g, con lo cual gramos == % y el registro vuelve a guardarse idéntico.
        const pesoGuardado = Number(item["Peso Muestra (g)"]) > 0 ? Number(item["Peso Muestra (g)"]) : 100;
        document.getElementById('cal-peso-muestra').value = valorPlanoParaEditar(pesoGuardado);
        const aGramos = pct => Number((((Number(pct) || 0) / 100) * pesoGuardado).toFixed(2));

        document.querySelectorAll('.input-calibre-cal, .input-defecto-cal').forEach(inp => {
            inp.value = valorPlanoParaEditar(aGramos(item[inp.dataset.campo]));
        });

        // Condición (Humedad sigue siendo un % directo, no una fracción de peso)
        document.getElementById('cal-humedad').value = valorPlanoParaEditar(item["Humedad"] || 0);
        document.getElementById('cal-materia-extrana').value = valorPlanoParaEditar(aGramos(item["Materia Extraña"]));
        const radioInsectos = document.querySelector(`input[name="cal_insectos"][value="${item["Insectos Vivos o Muertos"] || 'NO'}"]`);
        if (radioInsectos) radioInsectos.checked = true;
        const radioOlor = document.querySelector(`input[name="cal_olor"][value="${item["Olor"] || 'NO'}"]`);
        if (radioOlor) radioOlor.checked = true;
        document.getElementById('cal-observaciones').value = item["observaciones"] || "";

        // Fotos
        for (let i = 1; i <= 4; i++) pintarFotoCalidad(i, item[`imagen ${i}`]);

        recalcularTotalesCalidad();

        idCalidadEnEdicion = item["Id_Calidad"];
        document.getElementById('btn-guardar-calidad').textContent = "Guardar Cambios";
        document.getElementById('btn-cancelar-edicion-calidad').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
        console.error("Error al cargar el control de calidad para editar:", error);
        alert("No se pudo cargar este control para editarlo.");
    }
}

function eliminarCalidad(base64Data) {
    try {
        const item = JSON.parse(decodeURIComponent(escape(atob(base64Data))));
        const confirmado = confirm(`¿Seguro que querés eliminar el control de calidad de "${item["Cliente"] || 'este registro'}" (${item["Fecha Analisis"] || ''})? Esta acción no se puede deshacer.`);
        if (!confirmado) return;

        // 1) Sacarlo de la cola offline si todavía estaba ahí
        if (db) {
            const tx = db.transaction(["controles_calidad"], "readwrite");
            tx.objectStore("controles_calidad").openCursor().onsuccess = function(e) {
                const cursor = e.target.result;
                if (cursor) {
                    if (cursor.value["Id_Calidad"] === item["Id_Calidad"]) cursor.delete();
                    cursor.continue();
                } else {
                    filtrarYRenderizarCalidad();
                }
            };
        }

        // 2) Sacarlo de la vista en memoria
        historialCalidad = historialCalidad.filter(r => r["Id_Calidad"] !== item["Id_Calidad"]);
        calidadConfirmadasRecientes.delete(item["Id_Calidad"]);
        filtrarYRenderizarCalidad();

        // 3) Avisar al backend (el Apps Script debe atender _accion: "eliminar_calidad")
        if (navigator.onLine && !WEB_APP_URL.includes("AQUÍ_VA")) {
            enviarAlBackend({ _accion: "eliminar_calidad", "Id_Calidad": item["Id_Calidad"], "Grano": item["Grano"] || granoActual })
                .catch(err => {
                    console.error("No se pudo notificar el borrado de calidad:", err);
                    if (err && err.rechazadoPorBackend) {
                        alert("⚠️ El control se borró de este dispositivo pero NO del servidor.\n\n" +
                              "Motivo: " + err.message + "\n\n" +
                              "Va a volver a aparecer la próxima vez que se recargue el historial.");
                    }
                });
        }
    } catch (error) {
        console.error("Error al eliminar el control de calidad:", error);
        alert("No se pudo eliminar este control.");
    }
}

// --- 10-B. BORRADOR (borradores.js) ---
// En el campo, el teléfono se bloquea a mitad del control y el sistema cierra
// la app para liberar memoria. Mientras el formulario tiene algo cargado, se
// guarda una copia en el teléfono; al volver a abrir, se reabre tal cual.
function marcarCalidadTocada() {
    calidadFormularioTocado = true;
    if (typeof borradorCambio === 'function') borradorCambio('calidad');
}

function capturarBorradorCalidad() {
    const vista = document.getElementById('view-modulo-calidad');
    if (!calidadFormularioTocado || !vista || vista.classList.contains('hidden')) return null;
    return {
        datos: {
            grano: granoActual,
            tipo: tipoControlActual,
            idEnEdicion: idCalidadEnEdicion,
            contrato: contratoCalidadAbierto,
            proceso: procesoCalidadAbierto,
            formulario: camposDelFormulario(document.getElementById('form-calidad')),
            scroll: window.scrollY
        },
        adjuntos: Object.assign({}, fotosCalidad)
    };
}

function restaurarBorradorCalidad(datos, adjuntos) {
    const cfg = CALIDAD_CONFIG[datos.grano];
    if (!cfg || !cfg.habilitado || !TIPOS_CONTROL_CALIDAD[datos.tipo]) return false;

    // El mismo camino que hace el operario (menú › Calidad › tipo › grano), así
    // la flecha de volver funciona como siempre. Arranca del menú porque al
    // abrir, la app ya pudo haber entrado a Calidad por la dirección (#/control-calidad).
    cambiarVista('view-menu-principal');
    cambiarVista('view-submenu-calidad');
    elegirTipoControlCalidad(datos.tipo);
    abrirModuloCalidad(datos.grano);      // arma el formulario de ese grano y tipo, vacío
    contratoCalidadAbierto = datos.contrato === undefined ? null : datos.contrato;
    procesoCalidadAbierto = datos.proceso === undefined ? null : datos.proceso;
    switchTabCalidad('nuevo');

    aplicarCamposAlFormulario(document.getElementById('form-calidad'), datos.formulario);
    for (let i = 1; i <= 4; i++) pintarFotoCalidad(i, (adjuntos || {})[`imagen ${i}`]);
    recalcularTotalesCalidad();
    if (datos.idEnEdicion) {
        idCalidadEnEdicion = datos.idEnEdicion;
        document.getElementById('btn-guardar-calidad').textContent = "Guardar Cambios";
        document.getElementById('btn-cancelar-edicion-calidad').classList.remove('hidden');
    }
    calidadFormularioTocado = true;
    window.scrollTo({ top: datos.scroll || 0, behavior: 'auto' });

    return `${TIPOS_CONTROL_CALIDAD[datos.tipo].nombre} de ${cfg.nombre}${datos.idEnEdicion ? ' (edición)' : ''}`;
}

// --- 11. PDF DEL CONTROL DE CALIDAD ---
// Réplica del reporte original de AppSheet: header rojo "Reporte de Calidad",
// tablas "Condición del Lote" + "Análisis", sello SENASA, nota legal, página
// de fotos con banners y página final con gráficos (torta + barras).

const LOGO_SENASA = "data:image/png;base64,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";

// Paleta del reporte (colores fijos por identidad, nunca por posición)
// Nota legal del pie del reporte. Está acá porque se usa dos veces: una para
// medir cuánto espacio ocupa (y así reservarlo antes de dibujar la tabla) y
// otra para escribirla. Si estuviera duplicada, el cálculo y el texto real
// podrían quedar desfasados.
const TEXTO_NOTA_LEGAL_CALIDAD = "Este informe corresponde a un control de proceso o de cosecha en campo. Los resultados son orientativos y reflejan solo la muestra analizada; no representan la totalidad del lote ni deben considerarse como un certificado final de calidad.";

const PDF_ROJO_BRAUN = [163, 30, 30];      // header y acentos
const PDF_MARRON_TABLA = [66, 52, 46];     // barras oscuras de las tablas
const PDF_NARANJA_FOTO = [211, 84, 42];    // banners de la página de fotos
// Verdes por calibre (asignación fija por posición del calibre en la config),
// amarillo para "Bajo zaranda", azul para "Total de daños".
const PDF_VERDES_CALIBRES = ["#b7dfae", "#8ecd85", "#57b25e", "#2e8b47", "#176334"];
const PDF_AMARILLO_ZARANDA = "#e8a917";
const PDF_AZUL_DANIOS = "#2b6cb0";

function pdfFormatearPct(n) {
    return (typeof n === 'number' ? n : (parseFloat(n) || 0)).toFixed(2).replace('.', ',') + ' %';
}

// Descarga una foto (URL de Drive o base64) y la devuelve como dataURL.
// Importante: drive.google.com/thumbnail responde una redirección 302 SIN
// encabezados CORS y el fetch del navegador falla ahí. Por eso siempre
// descargamos del CDN final (lh3.googleusercontent.com), que responde la
// imagen directo y con CORS abierto. Devuelve null si no se pudo.
function cargarImagenParaPDF(src) {
    const bajar = url => fetch(url)
        .then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(blob => new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result);
            fr.onerror = reject;
            fr.readAsDataURL(blob);
        }));

    return new Promise(resolve => {
        if (!src) return resolve(null);
        const v = String(src);
        if (v.startsWith('data:image')) return resolve(v);
        if (!v.startsWith('http')) return resolve(null);

        const id = extraerIdDrive(v);
        const urlDirecta = id ? `https://lh3.googleusercontent.com/d/${id}=w2048` : v;
        bajar(urlDirecta)
            .then(resolve)
            .catch(() => {
                // Reintento con la URL original por si no era un link de Drive
                if (urlDirecta !== v) bajar(v).then(resolve).catch(() => resolve(null));
                else resolve(null);
            });
    });
}

// Prepara una foto para el PDF: la achica si es enorme, pero NO la recorta.
//
// Antes esto era recortarImagenACaja(), que hacía un recorte estilo "cover"
// contra una caja vertical (87x100). Con las fotos apaisadas que sacan los
// operarios eso descartaba los costados y se comía las etiquetas del cartel
// ("9mm" quedaba en "mm"). Ahora se conserva la foto entera y es el dibujado
// el que la encaja centrada dentro de la celda (ver PÁGINA 2 del PDF).
//
// Devuelve { data, ancho, alto } para no tener que releer las medidas después.
function prepararImagenPDF(dataUrl, ladoMaximo) {
    // 2048 px: a 87 mm de ancho da ~600 dpi, así al hacer zoom con los dedos
    // en el PDF el grano se sigue viendo nítido.
    const MAX = ladoMaximo || 2048;
    return new Promise(resolve => {
        if (!dataUrl) return resolve(null);
        const img = new Image();
        img.onload = () => {
            try {
                let w = img.width, h = img.height;
                if (!w || !h) return resolve(null);

                // Solo se achica si algún lado supera el máximo; nunca se agranda.
                const escala = Math.min(1, MAX / Math.max(w, h));
                w = Math.round(w * escala);
                h = Math.round(h * escala);

                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                const ctx = c.getContext('2d');
                // Fondo blanco: si la foto viniera con transparencia, en el PDF
                // el canal alfa se ve negro.
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);

                resolve({ data: c.toDataURL('image/jpeg', 0.88), ancho: w, alto: h });
            } catch (e) { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = dataUrl;
    });
}

// Dibuja una imagen respetando su proporción real dentro de una caja.
// Sin esto hay que hardcodear ancho y alto, y si no coinciden con la relación
// real del archivo el logo sale estirado o aplastado. Con getImageProperties()
// se lee la medida verdadera y se ajusta sola.
//
// alineacion: 'izquierda' | 'derecha' | 'centro' (horizontal dentro de la caja).
// Devuelve la altura realmente usada, para poder seguir dibujando debajo.
function pdfImagenProporcional(doc, imagen, x, y, anchoCaja, altoCaja, alineacion) {
    try {
        const props = doc.getImageProperties(imagen);
        const ratio = props.width / props.height;

        // "contain": entra completa, sin recortes ni deformación
        let w = anchoCaja, h = w / ratio;
        if (h > altoCaja) { h = altoCaja; w = h * ratio; }

        let ox = x;
        if (alineacion === 'derecha') ox = x + (anchoCaja - w);
        else if (alineacion === 'centro') ox = x + (anchoCaja - w) / 2;

        const oy = y + (altoCaja - h) / 2; // siempre centrada en vertical
        doc.addImage(imagen, 'PNG', ox, oy, w, h);
        return h;
    } catch (e) {
        return 0;
    }
}

function pdfLuminanciaHex(hex) {
    const n = hex.replace('#', '');
    const r = parseInt(n.substr(0, 2), 16) / 255;
    const g = parseInt(n.substr(2, 2), 16) / 255;
    const b = parseInt(n.substr(4, 2), 16) / 255;
    return 0.299 * r + 0.587 * g + 0.114 * b;
}

// Gráfico de torta con leyenda (la identidad va por etiqueta, nunca solo por color)
function dibujarTortaCalidad(porciones) {
    const escala = 3, W = 330, H = Math.max(170, 34 + porciones.length * 16);
    const canvas = document.createElement('canvas');
    canvas.width = W * escala; canvas.height = H * escala;
    const ctx = canvas.getContext('2d');
    ctx.scale(escala, escala);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);

    const total = porciones.reduce((s, p) => s + p.valor, 0) || 1;
    const cx = 82, cy = H / 2, r = Math.min(70, H / 2 - 12);
    let ang = -Math.PI / 2;
    porciones.forEach(p => {
        const delta = (p.valor / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, ang, ang + delta);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke(); // separador entre porciones
        if (p.valor / total >= 0.055) { // etiqueta directa solo si entra
            const mid = ang + delta / 2;
            ctx.fillStyle = pdfLuminanciaHex(p.color) > 0.62 ? '#3a3a3a' : '#ffffff';
            ctx.font = 'bold 9px Helvetica, Arial, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(pdfFormatearPct(p.valor), cx + Math.cos(mid) * r * 0.62, cy + Math.sin(mid) * r * 0.62);
        }
        ang += delta;
    });

    let ly = cy - (porciones.length - 1) * 8;
    porciones.forEach(p => {
        ctx.fillStyle = p.color;
        ctx.fillRect(168, ly - 5, 10, 10);
        ctx.strokeStyle = '#d0d0d0'; ctx.lineWidth = 0.5; ctx.strokeRect(168, ly - 5, 10, 10);
        ctx.fillStyle = '#3a3a3a';
        ctx.font = '10px Helvetica, Arial, sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(`${p.nombre} — ${pdfFormatearPct(p.valor)}`, 184, ly);
        ly += 16;
    });

    return { dataUrl: canvas.toDataURL('image/png'), ratio: H / W };
}

// Barras horizontales de defectos (una sola serie: un solo tono, valores directos)
function dibujarBarrasDefectos(defectos) {
    const escala = 3, filaH = 17, W = 330;
    const H = 12 + defectos.length * filaH + 8;
    const canvas = document.createElement('canvas');
    canvas.width = W * escala; canvas.height = H * escala;
    const ctx = canvas.getContext('2d');
    ctx.scale(escala, escala);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);

    const maxVal = Math.max.apply(null, defectos.map(d => d.valor)) || 1;
    const xBar = 118, anchoMax = W - xBar - 48;
    defectos.forEach((d, i) => {
        const y = 12 + i * filaH + filaH / 2;
        ctx.fillStyle = '#3a3a3a';
        ctx.font = '9.5px Helvetica, Arial, sans-serif';
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(d.nombre, xBar - 6, y);
        const w = Math.max(2, (d.valor / maxVal) * anchoMax);
        ctx.fillStyle = PDF_AZUL_DANIOS;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(xBar, y - 5.5, w, 11, [0, 3, 3, 0]) : ctx.rect(xBar, y - 5.5, w, 11);
        ctx.fill();
        ctx.fillStyle = '#3a3a3a';
        ctx.textAlign = 'left';
        ctx.fillText(pdfFormatearPct(d.valor), xBar + w + 5, y);
    });

    return { dataUrl: canvas.toDataURL('image/png'), ratio: H / W };
}

// modo: undefined -> descarga el archivo (comportamiento de siempre)
//       'blob'    -> no descarga nada y devuelve { doc, nombreArchivo, item },
//                    para que correo.js lo adjunte al mail.
async function generarPDFCalidad(base64Data, modo) {
    document.body.style.cursor = 'wait';
    try {
        const item = JSON.parse(decodeURIComponent(escape(atob(base64Data))));
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const cfg = CALIDAD_CONFIG[item["Grano"]] || CALIDAD_CONFIG[granoActual];
        const margen = 14;
        const anchoUtil = 210 - margen * 2;

        const num = v => typeof v === 'number' ? v : (parseFloat(v) || 0);
        const totalBuenos = cfg.calibres.reduce((s, c) => s + num(item[c]), 0);
        const totalDanios = cfg.defectos.reduce((s, d) => s + num(item[d]), 0);
        const fechaVisible = (() => {
            const m = String(item["Fecha Analisis"] || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
            return m ? `${m[3]}/${m[2]}/${m[1]}` : (item["Fecha Analisis"] || '-');
        })();

        // ---- Descargar las fotos ANTES de armar el documento ----
        // Se guardan enteras (con sus medidas reales): el encuadre se resuelve
        // al dibujarlas en la página 2, para que ninguna quede recortada.
        const fotosCargadas = await Promise.all([1, 2, 3, 4].map(i =>
            cargarImagenParaPDF(item[`imagen ${i}`]).then(d => prepararImagenPDF(d))
        ));

        // ================= PÁGINA 1: REPORTE =================
        // Header redondeado rojo con logo Braun blanco
        doc.setFillColor(PDF_ROJO_BRAUN[0], PDF_ROJO_BRAUN[1], PDF_ROJO_BRAUN[2]);
        doc.roundedRect(margen, 10, anchoUtil, 18, 4, 4, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(14);
        doc.setFont(undefined, 'bold');
        doc.text("Reporte de Calidad", margen + 7, 21.5);
        // Logo pegado al lado derecho de la barra, con su proporción real y
        // centrado verticalmente dentro de los 18 mm de alto del header.
        pdfImagenProporcional(doc, LOGO_BRAUN_BLANCO, margen + anchoUtil - 46, 12.5, 38, 13, 'derecha');

        // Fecha AC / Cliente / N° Proceso
        let y = 38;
        const lineaDato = (etiqueta, valor) => {
            doc.setFontSize(11);
            doc.setFont(undefined, 'bold');
            doc.setTextColor(PDF_ROJO_BRAUN[0], PDF_ROJO_BRAUN[1], PDF_ROJO_BRAUN[2]);
            doc.text(etiqueta, margen, y);
            doc.setFont(undefined, 'normal');
            doc.setTextColor(45, 45, 45);
            doc.text(String(valor || '-'), margen + doc.getTextWidth(etiqueta) + 3, y);
            y += 8;
        };
        // El título no cambia ("Reporte de Calidad"); lo que cambia según el
        // tipo de control son los datos de identificación del lote.
        const esCosecha = tipoControlDe(item) === "COSECHA";
        lineaDato("Fecha AC:", fechaVisible);
        lineaDato("Cliente:", item["Cliente"]);
        if (esCosecha) lineaDato("Campo:", item["Campo / Establecimiento"]);
        else lineaDato("N° Proceso:", item["N° Proceso"]);
        const yTablas = y + 3;

        // ---- Tabla izquierda: "Condición del Lote" ----
        const xIzq = margen, wIzq = 76;
        doc.setFillColor(PDF_MARRON_TABLA[0], PDF_MARRON_TABLA[1], PDF_MARRON_TABLA[2]);
        doc.rect(xIzq, yTablas, wIzq, 7, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(10);
        doc.setFont(undefined, 'bold');
        doc.text("Condición del Lote:", xIzq + wIzq / 2, yTablas + 4.8, { align: 'center' });

        const filaKg = ["Kg:", num(item["Kg"]) ? num(item["Kg"]).toLocaleString('es-AR', { minimumFractionDigits: 2 }) : '-'];
        const filasLote = esCosecha ? [
            ["Contrato Prod.:", item["Contrato Produccion"] || '-'],
            ["N° Lote Cliente:", item["N° Lote Cliente/Planta"] || '-'],
            ["Calibre:", item["Calibre"] || '-'],
            filaKg,
            ["Rinde:", num(item["Rinde/ha"]) ? formatNumeroAR(num(item["Rinde/ha"]), 2) + ' kg/ha' : '-']
        ] : [
            // Los controles viejos no tienen Contrato FM ni Planta: esas filas
            // solo aparecen si hay dato, así el reporte de siempre queda igual.
            ...(item["Contrato FM"] ? [["Contrato FM:", item["Contrato FM"]]] : []),
            ...(item["Planta"] ? [["Planta:", item["Planta"]]] : []),
            ["N° Lote:", item["N° Lote"] || (((item["Tipo"] || '') + (item["N° Lote BRC"] || '')) || '-')],
            ["ID Planta:", item["N° Lote Cliente/Planta"] || '-'],
            ["Calibre:", item["Calibre"] || '-'],
            ["Envase:", item["Envase"] || '-'],
            filaKg
        ];
        let yIzq = yTablas + 13;
        doc.setTextColor(45, 45, 45);
        filasLote.forEach(([et, val]) => {
            doc.setFontSize(9);
            doc.setFont(undefined, 'bold');
            doc.text(et, xIzq + 1, yIzq, { maxWidth: 32 });
            doc.setFont(undefined, 'normal');
            doc.text(String(val), xIzq + 35, yIzq, { maxWidth: wIzq - 36 });
            yIzq += 9;
        });
        // Sello SENASA (también con su proporción real)
        const altoSenasa = pdfImagenProporcional(doc, LOGO_SENASA, xIzq + 2, yIzq + 2, 44, 13, 'izquierda');
        yIzq += altoSenasa + 6;

        // ---- Tabla derecha: "Análisis" ----
        const xDer = 98, wDer = 98;
        const wGrupo = 28, wValor = 24, wEtiqueta = wDer - wGrupo - wValor;
        const grupos = [
            { titulo: "Granos Buenos", filas: cfg.calibres.map(c => [c, pdfFormatearPct(num(item[c]))]), total: ["Total granos buenos", pdfFormatearPct(totalBuenos)] },
            { titulo: "Defectos y Daños", filas: cfg.defectos.map(d => [d, pdfFormatearPct(num(item[d]))]), total: ["Total de daños", pdfFormatearPct(totalDanios)] },
            { titulo: "Condiciones", filas: [
                ["Humedad", pdfFormatearPct(num(item["Humedad"]))],
                ["Materia Extraña", pdfFormatearPct(num(item["Materia Extraña"]))],
                ["Insectos Vivos o Muertos", item["Insectos Vivos o Muertos"] || 'NO'],
                ["Olor", item["Olor"] || 'NO']
            ], total: null }
        ];
        const totalFilas = grupos.reduce((s, g) => s + g.filas.length + (g.total ? 1 : 0), 0);

        // ---- Reserva de espacio para el pie (observaciones + nota legal) ----
        // Se mide ANTES de dibujar la tabla. Sin esto, el alto de fila se elegía
        // mirando solo la tabla: con granos de muchos defectos (Poroto Mung tiene
        // 28 filas contra 24 de Garbanzo) la tabla llegaba casi al pie y las
        // observaciones se iban solas a una hoja nueva, que quedaba casi vacía.
        // Ahora las filas se comprimen apenas lo necesario para que todo entre.
        const LIMITE_INFERIOR = 285;   // A4 = 297 mm, dejamos margen al pie
        const SEP_TABLA_OBS = 10;

        // splitTextToSize corta según el tamaño de fuente ACTIVO, así que hay que
        // fijar el mismo que se va a usar al escribir; si no, la cuenta de líneas
        // no coincide con lo que después se dibuja.
        doc.setFontSize(10);
        const textoObs = doc.splitTextToSize(String(item["observaciones"] || '-'), anchoUtil - 32);
        doc.setFontSize(8);
        const textoNota = doc.splitTextToSize(TEXTO_NOTA_LEGAL_CALIDAD, anchoUtil - 24);
        const altoBloquePie = Math.max(6, textoObs.length * 4.6) + 6      // observaciones
                            + 4.5 + textoNota.length * 3.6 + 4;          // nota legal

        const yTopeTabla = LIMITE_INFERIOR - altoBloquePie - SEP_TABLA_OBS;
        const altoFila = Math.max(4.6, Math.min(7, (yTopeTabla - (yTablas + 7)) / totalFilas));

        doc.setFillColor(PDF_MARRON_TABLA[0], PDF_MARRON_TABLA[1], PDF_MARRON_TABLA[2]);
        doc.rect(xDer, yTablas, wDer, 7, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(10);
        doc.setFont(undefined, 'bold');
        doc.text("Análisis", xDer + wDer / 2, yTablas + 4.8, { align: 'center' });

        let yFila = yTablas + 7;
        doc.setDrawColor(130, 130, 130);
        grupos.forEach(g => {
            const hGrupo = g.filas.length * altoFila;
            doc.rect(xDer, yFila, wGrupo, hGrupo);
            doc.setTextColor(45, 45, 45);
            doc.setFontSize(8.5);
            doc.setFont(undefined, 'bold');
            doc.text(g.titulo, xDer + wGrupo / 2, yFila + hGrupo / 2 + 1, { align: 'center', maxWidth: wGrupo - 3 });
            g.filas.forEach(([et, val], i) => {
                const fy = yFila + i * altoFila;
                doc.rect(xDer + wGrupo, fy, wEtiqueta, altoFila);
                doc.rect(xDer + wGrupo + wEtiqueta, fy, wValor, altoFila);
                doc.setFontSize(7.8);
                doc.setFont(undefined, 'normal');
                doc.text(String(et), xDer + wGrupo + 2, fy + altoFila / 2 + 1, { maxWidth: wEtiqueta - 3 });
                doc.setFont(undefined, 'bold');
                doc.text(String(val), xDer + wDer - 2, fy + altoFila / 2 + 1, { align: 'right' });
            });
            yFila += hGrupo;
            if (g.total) {
                doc.setFillColor(PDF_MARRON_TABLA[0], PDF_MARRON_TABLA[1], PDF_MARRON_TABLA[2]);
                doc.rect(xDer, yFila, wDer, altoFila, 'F');
                doc.setTextColor(255, 255, 255);
                doc.setFontSize(8.3);
                doc.setFont(undefined, 'bold');
                doc.text(g.total[0], xDer + 3, yFila + altoFila / 2 + 1);
                doc.text(g.total[1], xDer + wDer - 2, yFila + altoFila / 2 + 1, { align: 'right' });
                yFila += altoFila;
            }
        });

        // ---- Observaciones + nota legal ----
        // Solo se pasa a otra hoja si el bloque REALMENTE no entra. Antes se
        // comparaba contra un número fijo (262) sin mirar cuánto ocupaba el
        // contenido, y saltaba de página aunque hubiera lugar de sobra.
        let yObs = Math.max(yIzq, yFila) + SEP_TABLA_OBS;
        if (yObs + altoBloquePie > LIMITE_INFERIOR) { doc.addPage(); yObs = 20; }

        doc.setFontSize(10);
        doc.setFont(undefined, 'bold');
        doc.setTextColor(PDF_ROJO_BRAUN[0], PDF_ROJO_BRAUN[1], PDF_ROJO_BRAUN[2]);
        doc.text("Observaciones:", margen, yObs);
        doc.setFont(undefined, 'normal');
        doc.setTextColor(45, 45, 45);
        doc.text(textoObs, margen + 32, yObs);
        yObs += Math.max(6, textoObs.length * 4.6) + 6;

        doc.setFontSize(8);
        doc.setFont(undefined, 'bolditalic');
        doc.setTextColor(80, 80, 80);
        doc.text("Nota:", margen + 12, yObs);
        doc.setFont(undefined, 'italic');
        doc.text(textoNota, margen + 12, yObs + 4.5);

        // ================= PÁGINA 2: FOTOS =================
        const etiquetasFotos = ["MUESTRA GENERAL 1:", "FOTO EN MANO 2:", "CALIBRES 3:", "DAÑOS 4:"];
        // Link de cada foto: si está en Drive, tocarla en el PDF la abre en
        // tamaño completo (como hacía el PDF de AppSheet). Las que todavía son
        // base64 (control sin sincronizar) no tienen link, pero van embebidas
        // en alta y se pueden ampliar con los dedos.
        const fotosDisponibles = fotosCargadas
            .map((f, i) => {
                if (!f) return null;
                const idDrive = extraerIdDrive(item[`imagen ${i + 1}`]);
                const link = idDrive ? `https://drive.google.com/file/d/${idDrive}/view` : '';
                return Object.assign({}, f, { titulo: etiquetasFotos[i], link: link });
            })
            .filter(Boolean);

        if (fotosDisponibles.length > 0) {
            doc.addPage();
            if (fotosDisponibles.some(f => f.link)) {
                doc.setTextColor(120, 120, 120);
                doc.setFontSize(8.5);
                doc.setFont(undefined, 'italic');
                doc.text("Tocá cualquier foto para abrirla en tamaño completo.", 105, 11, { align: 'center' });
            }

            const anchoCelda = 87;   // 87 + 8 + 87 = 182 = ancho útil de la hoja
            const gap = 8;
            const ALTO_BARRA = 8;    // franja naranja del título
            const ALTO_MAX_FOTO = 108;
            const SEP_FILAS = 12;
            const Y_INICIAL = 16;
            const LIMITE_Y = 283;    // A4 son 297 mm: dejamos margen inferior

            let yFila = Y_INICIAL;

            // Se recorre de a dos fotos (una fila). La altura de cada fila la
            // define la foto que más necesite, así una apaisada no arrastra a
            // una vertical a un tamaño ridículo ni deja media hoja en blanco.
            for (let i = 0; i < fotosDisponibles.length; i += 2) {
                const filaFotos = fotosDisponibles.slice(i, i + 2);

                const altoFila = Math.min(
                    ALTO_MAX_FOTO,
                    Math.max.apply(null, filaFotos.map(function (f) {
                        return anchoCelda / (f.ancho / f.alto); // alto si ocupa todo el ancho
                    }))
                );

                // Salto de página controlado: la fila entra entera o pasa a la
                // siguiente hoja. Nunca queda una foto cortada al pie.
                if (yFila + ALTO_BARRA + altoFila > LIMITE_Y) {
                    doc.addPage();
                    yFila = Y_INICIAL;
                }

                filaFotos.forEach(function (f, col) {
                    const fx = margen + col * (anchoCelda + gap);

                    // Barra de título
                    doc.setFillColor(PDF_NARANJA_FOTO[0], PDF_NARANJA_FOTO[1], PDF_NARANJA_FOTO[2]);
                    doc.rect(fx, yFila, anchoCelda, ALTO_BARRA, 'F');
                    doc.setTextColor(255, 255, 255);
                    doc.setFontSize(9.5);
                    doc.setFont(undefined, 'bolditalic');
                    doc.text(f.titulo, fx + anchoCelda / 2, yFila + 5.5, { align: 'center' });

                    // Fondo gris claro de la celda: las bandas que sobran cuando
                    // la foto no tiene la misma proporción quedan prolijas.
                    const yCelda = yFila + ALTO_BARRA;
                    doc.setFillColor(244, 244, 244);
                    doc.rect(fx, yCelda, anchoCelda, altoFila, 'F');

                    // Encaje "contain": la foto entra COMPLETA y centrada.
                    const ratio = f.ancho / f.alto;
                    let w = anchoCelda, h = w / ratio;
                    if (h > altoFila) { h = altoFila; w = h * ratio; }
                    const ox = fx + (anchoCelda - w) / 2;
                    const oy = yCelda + (altoFila - h) / 2;

                    try {
                        doc.addImage(f.data, 'JPEG', ox, oy, w, h);
                        if (f.link) doc.link(ox, oy, w, h, { url: f.link });
                    }
                    catch (e) {
                        doc.setTextColor(120, 120, 120);
                        doc.setFontSize(9);
                        doc.setFont(undefined, 'normal');
                        doc.text("(no se pudo incluir la imagen)", fx + 4, yCelda + 20);
                    }
                });

                yFila += ALTO_BARRA + altoFila + SEP_FILAS;
            }
        }

        // ================= PÁGINA 3: GRÁFICOS =================
        doc.addPage();
        doc.setFillColor(PDF_ROJO_BRAUN[0], PDF_ROJO_BRAUN[1], PDF_ROJO_BRAUN[2]);
        doc.roundedRect(margen, 10, anchoUtil, 14, 3, 3, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(12);
        doc.setFont(undefined, 'bold');
        doc.text(`Resumen Gráfico — ${cfg.nombre}`, margen + 6, 19);

        // Torta: calibres en verdes, Bajo zaranda en amarillo, Total de daños en azul
        const porcionesTorta = [];
        cfg.calibres.forEach((c, i) => {
            const v = num(item[c]);
            if (v <= 0) return;
            const esZaranda = c.toLowerCase().indexOf('bajo zaranda') !== -1;
            porcionesTorta.push({
                nombre: c,
                valor: v,
                color: esZaranda ? PDF_AMARILLO_ZARANDA : PDF_VERDES_CALIBRES[i % PDF_VERDES_CALIBRES.length]
            });
        });
        if (totalDanios > 0) porcionesTorta.push({ nombre: "Total de daños", valor: totalDanios, color: PDF_AZUL_DANIOS });

        let yGraf = 34;
        doc.setTextColor(45, 45, 45);
        doc.setFontSize(11);
        doc.setFont(undefined, 'bold');
        doc.text("Composición de la muestra (%)", margen, yGraf);
        yGraf += 4;
        if (porcionesTorta.length > 0) {
            const torta = dibujarTortaCalidad(porcionesTorta);
            const wTorta = 168;
            doc.addImage(torta.dataUrl, 'PNG', margen, yGraf, wTorta, wTorta * torta.ratio);
            yGraf += wTorta * torta.ratio + 12;
        } else {
            doc.setFont(undefined, 'normal');
            doc.text("Sin datos de calibres en esta muestra.", margen, yGraf + 6);
            yGraf += 16;
        }

        // Barras: defectos con valor > 0, de mayor a menor
        const defectosConValor = cfg.defectos
            .map(d => ({ nombre: d, valor: num(item[d]) }))
            .filter(d => d.valor > 0)
            .sort((a, b) => b.valor - a.valor);
        doc.setFontSize(11);
        doc.setFont(undefined, 'bold');
        doc.text("Defectos y daños registrados (%)", margen, yGraf);
        yGraf += 4;
        if (defectosConValor.length > 0) {
            const barras = dibujarBarrasDefectos(defectosConValor);
            const wBarras = 168;
            if (yGraf + wBarras * barras.ratio > 282) { doc.addPage(); yGraf = 20; }
            doc.addImage(barras.dataUrl, 'PNG', margen, yGraf, wBarras, wBarras * barras.ratio);
        } else {
            doc.setFont(undefined, 'normal');
            doc.text("Sin defectos registrados en esta muestra.", margen, yGraf + 6);
        }

        const nombreArchivo = `Calidad_${String(cfg.nombre).replace(/\s+/g, '_')}_${item["Fecha Analisis"] || ''}_${item["Id_Calidad"] || ''}.pdf`;
        if (modo === 'blob') return { doc: doc, nombreArchivo: nombreArchivo, item: item };
        doc.save(nombreArchivo);
    } catch (error) {
        console.error("Error al generar el PDF de calidad:", error);
        // En modo 'blob' quien llama (correo.js) muestra su propio aviso
        if (modo === 'blob') throw error;
        alert("No se pudo generar el PDF de este control.");
    } finally {
        document.body.style.cursor = '';
    }
}

// --- 12. INICIALIZACIÓN DEL MÓDULO ---
document.addEventListener("DOMContentLoaded", () => {
    // Fotos del formulario de calidad
    configurarFotoCalidad("cal-f1", "cal-p1", "imagen 1");
    configurarFotoCalidad("cal-f2", "cal-p2", "imagen 2");
    configurarFotoCalidad("cal-f3", "cal-p3", "imagen 3");
    configurarFotoCalidad("cal-f4", "cal-p4", "imagen 4");

    // Filtros del historial en vivo
    document.getElementById('filter-cal-search').addEventListener('input', filtrarYRenderizarCalidad);
    document.getElementById('filter-cal-fecha-desde').addEventListener('change', filtrarYRenderizarCalidad);
    document.getElementById('filter-cal-fecha-hasta').addEventListener('change', filtrarYRenderizarCalidad);

    // El Kg de cabecera participa del resumen: recalculamos al cambiarlo
    document.getElementById('cal-kg').addEventListener('input', recalcularTotalesCalidad);

    // Borrador (sección 10-B): cualquier cambio del formulario se guarda en el teléfono
    const formCalidad = document.getElementById('form-calidad');
    formCalidad.addEventListener('input', marcarCalidadTocada);
    formCalidad.addEventListener('change', marcarCalidadTocada);
    if (typeof registrarBorrador === 'function') {
        registrarBorrador('calidad', { capturar: capturarBorradorCalidad, restaurar: restaurarBorradorCalidad });
    }

    // Ruteo interno: si la URL trae #/control-calidad/<grano> y hay sesión, abrimos directo
    if (haySesionActiva()) {
        abrirCalidadDesdeHash();
    }
});

// Exponer las funciones usadas desde el HTML
window.abrirModuloCalidad = abrirModuloCalidad;
window.elegirTipoControlCalidad = elegirTipoControlCalidad;
window.cambiarVistaHistorialCalidad = cambiarVistaHistorialCalidad;
window.abrirCarpetaCalidad = abrirCarpetaCalidad;
window.cerrarCarpetaCalidad = cerrarCarpetaCalidad;
window.tituloModuloCalidad = tituloModuloCalidad;
window.switchTabCalidad = switchTabCalidad;
window.cancelarEdicionCalidad = cancelarEdicionCalidad;
window.cargarCalidadParaEditar = cargarCalidadParaEditar;
window.eliminarCalidad = eliminarCalidad;
window.generarPDFCalidad = generarPDFCalidad;
window.nombreGranoActual = nombreGranoActual;
window.abrirDetalleCalidad = abrirDetalleCalidad;
window.cerrarDetalleCalidad = cerrarDetalleCalidad;
window.editarDesdeDetalleCalidad = editarDesdeDetalleCalidad;
window.pdfDesdeDetalleCalidad = pdfDesdeDetalleCalidad;
window.enviarCorreoDesdeDetalleCalidad = enviarCorreoDesdeDetalleCalidad;
window.nombreGranoCalidad = nombreGranoCalidad;
window.eliminarDesdeDetalleCalidad = eliminarDesdeDetalleCalidad;
