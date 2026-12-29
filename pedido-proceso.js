// =============================================================================
// PEDIDO-PROCESO.JS — Pedido de Proceso (Control de Calidad › Flujo de Masa)
// -----------------------------------------------------------------------------
// QUÉ ES
//   La orden que la oficina le manda a la planta para procesar un lote de un
//   Contrato FM: kg de materia prima, merma solicitada, calibres a seleccionar y
//   parámetros de calidad. Vive adentro de la carpeta del proceso, junto a los
//   controles de calidad de ese proceso (calidad.js, secciones 9-B y 9-C):
//
//       Flujo de Masa › Contrato FM › N° de Proceso › Pedido + Controles + Seguimiento
//
//   Al guardar un pedido nuevo aparece la carpeta del proceso (y la del
//   contrato, si no existía) y se abre el envío por mail a la planta, que es el
//   mismo de siempre (correo.js, tipo "pedido").
//
// QUÉ NO TOCA
//   Se guarda en su propia hoja del Sheet ("Pedido_Proceso", 08_pedido_proceso.gs)
//   y no escribe nada de los controles de calidad. calidad.js solo lo consulta
//   para dibujar las carpetas, siempre con typeof: si este archivo no estuviera,
//   las carpetas se ven como antes.
//
//   Se guarda SOLO con conexión (es trabajo de oficina, no de campo): no hay
//   cola offline. Sin señal se ven los pedidos de la última copia guardada.
//
//   Un proceso tiene UN pedido: Contrato FM + N° de Proceso + grano no se
//   repite (lo controla también el backend).
// =============================================================================

let pedidosProceso = [];                 // los del Sheet (todos los granos)
let pedidoEnEdicion = null;              // el pedido que se está editando (null = nuevo)
let pedidoIdNuevo = null;                // id del pedido nuevo: el MISMO en cada reintento
let pedidoCalibres = [];                 // los calibres del formulario: [{Calibre, TD_Max, Obs}]
let calibrePedidoEnEdicion = null;       // índice del calibre abierto en el editor (-1 = nuevo, null = cerrado)
const pedidoCalidadMarcada = new Set();

const PEDIDOS_COPIA_LOCAL = 'pedidos_proceso';
const PEDIDO_PARAMETROS_CALIDAD = ['BZ', 'SZ', 'Volátil', 'TD'];

function esFlujoDeMasaAbierto() {
    return typeof tipoControlActual !== 'undefined' && tipoControlActual === 'FLUJO DE MASA';
}

// -----------------------------------------------------------------------------
// 1. CARGA DE LOS PEDIDOS
// -----------------------------------------------------------------------------

// Lo llama abrirModuloCalidad: el botón "Nuevo Pedido" solo existe en Flujo de Masa.
function alAbrirModuloCalidadPedidos() {
    const boton = document.getElementById('btn-nuevo-pedido');
    if (boton) boton.classList.toggle('hidden', !esFlujoDeMasaAbierto());
    ocultarFormularioPedido();
    if (esFlujoDeMasaAbierto()) {
        cargarPedidosProceso();
        // Seguimiento (seguimiento-proceso.js): merma y avance de cada proceso
        if (typeof cargarSeguimientoProceso === 'function') cargarSeguimientoProceso().then(repintarCarpetasConPedidos);
    }
}

function cargarPedidosProceso() {
    if (!navigator.onLine) { restaurarCopiaPedidos(); repintarCarpetasConPedidos(); return Promise.resolve(); }
    return fetch(urlBackend('read_pedidos_proceso'))
        .then(res => res.json())
        .then(data => {
            // Si el backend todavía no tiene este módulo, ?action desconocida
            // devuelve el historial de cargas: eso NO son pedidos y se ignora.
            const parecenPedidos = Array.isArray(data) && (data.length === 0 || data.some(p => p && p.Id_Pedido));
            if (parecenPedidos) {
                pedidosProceso = data.filter(p => p && p.Id_Pedido);
                if (typeof guardarHistorialLocal === 'function') guardarHistorialLocal(PEDIDOS_COPIA_LOCAL, pedidosProceso);
            } else {
                console.warn('[pedidos] El servidor no devolvió pedidos; se conserva lo que había.');
                restaurarCopiaPedidos();
            }
        })
        .catch(err => {
            console.warn('[pedidos] No se pudieron leer los pedidos:', err);
            restaurarCopiaPedidos();
        })
        .then(repintarCarpetasConPedidos);
}

function restaurarCopiaPedidos() {
    if (pedidosProceso.length || typeof leerHistorialLocal !== 'function') return;
    const copia = leerHistorialLocal(PEDIDOS_COPIA_LOCAL);
    if (copia) pedidosProceso = copia.registros.filter(p => p && p.Id_Pedido);
}

function repintarCarpetasConPedidos() {
    const historialVisible = !document.getElementById('tab-content-historial-calidad').classList.contains('hidden');
    if (esFlujoDeMasaAbierto() && historialVisible && typeof filtrarYRenderizarCalidad === 'function') {
        filtrarYRenderizarCalidad();
    }
}

// -----------------------------------------------------------------------------
// 2. CONSULTAS QUE USA calidad.js PARA LAS CARPETAS
// -----------------------------------------------------------------------------
function clavePedidoProceso(pedido) {
    return String(pedido.N_Proceso || '').toUpperCase().replace(/[\s\-_.]/g, '');
}

function contratoDelPedido(pedido) {
    return String(pedido.Contrato_FM || '').trim();
}

function pedidosDelGranoActual() {
    if (typeof granoActual === 'undefined') return [];
    return pedidosProceso.filter(p => String(p.Grano || 'GARBANZO').toUpperCase() === granoActual);
}

// Los mismos filtros de arriba del historial (fechas y búsqueda) valen para
// los pedidos: un contrato que solo tiene pedido aparece si el pedido coincide.
function pedidoPasaFiltros(pedido) {
    const txt = (document.getElementById('filter-cal-search').value || '').toLowerCase();
    const desde = document.getElementById('filter-cal-fecha-desde').value;
    const hasta = document.getElementById('filter-cal-fecha-hasta').value;
    const fecha = pedido.Fecha || '';
    if (desde && fecha && fecha < desde) return false;
    if (hasta && fecha && fecha > hasta) return false;
    if (txt) {
        const buscable = [pedido.Contrato_FM, pedido.Contrato_Produccion, pedido.Contrato_Comercial,
            pedido.N_Proceso, pedido.Planta, pedido.Observaciones].join(' ').toLowerCase();
        if (!buscable.includes(txt)) return false;
    }
    return true;
}

// Pedidos que tienen que tener carpeta en la vista actual (solo Flujo de Masa).
function pedidosVisiblesCalidad() {
    if (!esFlujoDeMasaAbierto()) return [];
    return pedidosDelGranoActual().filter(p => contratoDelPedido(p) && clavePedidoProceso(p) && pedidoPasaFiltros(p));
}

function pedidoDeProceso(contrato, clave) {
    if (!contrato || !clave) return null;
    return pedidosDelGranoActual().find(p => contratoDelPedido(p) === contrato && clavePedidoProceso(p) === clave) || null;
}

// Los calibres del pedido con su TD máx. y su observación. Los pedidos de antes
// del 07/12/2026 solo tienen "Calibres" en texto: salen sin TD ni observación.
function calibresDetalleDe(pedido) {
    if (!pedido) return [];
    try {
        const lista = JSON.parse(pedido.Calibres_Detalle || '[]');
        if (Array.isArray(lista) && lista.length) {
            return lista.filter(c => c && c.Calibre).map(c => ({
                Calibre: String(c.Calibre), TD_Max: String(c.TD_Max === undefined || c.TD_Max === null ? '' : c.TD_Max), Obs: String(c.Obs || '')
            }));
        }
    } catch (e) { /* texto roto: se usa la lista simple */ }
    return listaDesdeTexto(pedido.Calibres).map(c => ({ Calibre: c, TD_Max: '', Obs: '' }));
}

const tdMaxTexto = td => (td === '' || td === undefined || td === null) ? '' : formatNumeroAR(td, 2) + ' %';

// "9mm (TD máx. 7 %), 8mm": para el mail y los lugares donde va en una línea.
function textoCalibresPedido(pedido) {
    return calibresDetalleDe(pedido)
        .map(c => c.Calibre + (c.TD_Max !== '' ? ' (TD máx. ' + tdMaxTexto(c.TD_Max) + ')' : ''))
        .join(', ');
}

// --- Controles de calidad contra el TD máx. de cada calibre ---
const mismoCalibre = (a, b) => String(a || '').toLowerCase().replace(/\s/g, '') === String(b || '').toLowerCase().replace(/\s/g, '');

// Los controles de Flujo de Masa del proceso (misma regla que las carpetas de calidad.js 9-C).
function controlesDelProcesoPedido(contrato, clave) {
    if (typeof historialCalidad === 'undefined' || typeof contratoCalidadDe !== 'function' || typeof claveProcesoCalidad !== 'function') return [];
    return historialCalidad.filter(i => contratoCalidadDe(i) === contrato && claveProcesoCalidad(i) === clave &&
        (typeof tipoControlDe !== 'function' || tipoControlDe(i) === 'FLUJO DE MASA'));
}

// Por calibre con TD máx.: cuántos controles hay y cuáles se pasan.
function controlesContraTD(calibre, controles) {
    const delCalibre = controles.filter(i => mismoCalibre(i["Calibre"], calibre.Calibre));
    if (calibre.TD_Max === '') return { total: delCalibre.length, fuera: [] };
    const tope = parseNumeroUsuario(calibre.TD_Max);
    const fuera = delCalibre
        .filter(i => i["Total de Daños"] !== '' && i["Total de Daños"] !== undefined && parseNumeroUsuario(i["Total de Daños"]) > tope)
        .sort((a, b) => String(b["Fecha Analisis"] || '').localeCompare(String(a["Fecha Analisis"] || '')));
    return { total: delCalibre.length, fuera };
}

function estadoTDHtml(calibre, controles) {
    if (calibre.TD_Max === '') return '';
    const r = controlesContraTD(calibre, controles);
    if (!r.total) return '<span class="seg-sub">Todavía no hay controles de este calibre</span>';
    if (!r.fuera.length) {
        return `<span class="seg-estado seg-estado-bien"><i class="fas fa-circle-check"></i> ${r.total === 1 ? 'El control está' : 'Los ' + r.total + ' controles están'} dentro del TD máx.</span>`;
    }
    const peor = r.fuera.map(i => formatNumeroAR(parseNumeroUsuario(i["Total de Daños"]), 2) + ' %' +
        (i["Fecha Analisis"] && typeof fechaCortaCarpetaCalidad === 'function' ? ' el ' + fechaCortaCarpetaCalidad(i["Fecha Analisis"]) : ''));
    return `<span class="seg-estado seg-estado-mal"><i class="fas fa-triangle-exclamation"></i> ${r.fuera.length} de ${r.total} control${r.total === 1 ? '' : 'es'} pasa${r.fuera.length === 1 ? '' : 'n'} el TD máx.: ${escapeHtml(peor.slice(0, 3).join(', '))}${peor.length > 3 ? '…' : ''}</span>`;
}

// Cuántos calibres del pedido tienen algún control por encima del TD máx. (para la tarjeta del proceso).
function calibresFueraDeTD(pedido, contrato, clave) {
    const controles = controlesDelProcesoPedido(contrato, clave);
    return calibresDetalleDe(pedido).filter(c => controlesContraTD(c, controles).fuera.length).length;
}

// Etiqueta de la tarjeta del proceso: "Pedido enviado", "Pedido sin enviar" o "Sin pedido".
function etiquetaPedidoProcesoHtml(pedido) {
    if (!pedido) return '<span class="ped-etiqueta ped-etiqueta-sin">Sin pedido</span>';
    const enviado = typeof estadoCorreoDeItem === 'function' && estadoCorreoDeItem(pedido) === 'enviado';
    const fueraTD = calibresFueraDeTD(pedido, contratoDelPedido(pedido), clavePedidoProceso(pedido));
    return (enviado
        ? '<span class="ped-etiqueta ped-etiqueta-enviado">Pedido enviado</span>'
        : '<span class="ped-etiqueta ped-etiqueta-pendiente">Pedido sin enviar</span>') +
        (fueraTD ? ' <span class="ped-etiqueta ped-etiqueta-alerta" title="Hay controles con más daño que el TD máx. pedido"><i class="fas fa-triangle-exclamation"></i> TD fuera de lo pedido</span>' : '');
}

// -----------------------------------------------------------------------------
// 3. PANEL DE LA CARPETA DEL PROCESO (pedido arriba, seguimiento abajo)
// -----------------------------------------------------------------------------
// clave: la del proceso abierto, o null si no hay un proceso abierto.
function pintarPanelProcesoPedido(clave) {
    const cajaPedido = document.getElementById('cal-proceso-pedido');
    const cajaSeguimiento = document.getElementById('cal-proceso-seguimiento');
    if (!cajaPedido || !cajaSeguimiento) return;
    const visible = !!clave && esFlujoDeMasaAbierto();
    cajaPedido.classList.toggle('hidden', !visible);
    cajaSeguimiento.classList.toggle('hidden', !visible);
    if (!visible) { cajaPedido.innerHTML = ''; cajaSeguimiento.innerHTML = ''; return; }

    const contrato = contratoCalidadAbierto;
    const pedido = pedidoDeProceso(contrato, clave);
    let bloquePedido;
    if (pedido) {
        const dato = (etiqueta, valor) => valor
            ? `<div class="ped-dato"><span>${escapeHtml(etiqueta)}</span><b>${escapeHtml(valor)}</b></div>` : '';
        const kg = pedido.Kg_MP ? formatNumeroAR(pedido.Kg_MP, 0) + ' kg' : '';
        const merma = pedido.Merma_Solicitada ? formatNumeroAR(pedido.Merma_Solicitada, 2) + ' %' : '';
        const enviado = typeof estadoCorreoDeItem === 'function' && estadoCorreoDeItem(pedido) === 'enviado';
        const controles = controlesDelProcesoPedido(contrato, clave);
        const calibres = calibresDetalleDe(pedido);
        const bloqueCalibres = calibres.length ? `
            <div class="ped-calibres-panel">
                <span class="ped-calibres-panel-titulo">Calibres solicitados</span>
                ${calibres.map(c => `
                    <div class="ped-calibre-fila">
                        <div class="ped-calibre-cab"><b>${escapeHtml(c.Calibre)}</b>${c.TD_Max !== '' ? `<span>TD máx. ${escapeHtml(tdMaxTexto(c.TD_Max))}</span>` : ''}</div>
                        ${c.Obs ? `<p>${escapeHtml(c.Obs)}</p>` : ''}
                        ${estadoTDHtml(c, controles)}
                    </div>`).join('')}
            </div>` : '';
        bloquePedido = `
            <div class="ped-panel-cab">
                <span class="ped-panel-titulo"><i class="fas fa-file-signature"></i> Pedido de proceso</span>
                ${etiquetaPedidoProcesoHtml(pedido)}
            </div>
            <div class="ped-datos">
                ${dato('Planta', pedido.Planta)}
                ${dato('Cliente', pedido.Cliente)}
                ${dato('Kg MP a procesar', kg)}
                ${dato('Silos', pedido.Silos)}
                ${dato('Merma solicitada', merma)}
                ${dato('Calidad', pedido.Calidad)}
                ${dato('Contrato de producción', pedido.Contrato_Produccion)}
                ${dato('Contrato comercial', pedido.Contrato_Comercial)}
                ${dato('Fecha del pedido', pedido.Fecha)}
            </div>
            ${bloqueCalibres}
            ${pedido.Observaciones ? `<p class="ped-observaciones">${escapeHtml(pedido.Observaciones)}</p>` : ''}
            ${pedido.Estado_Correo ? `<p class="ped-estado-correo"><i class="fas fa-envelope"></i> ${escapeHtml(pedido.Estado_Correo)}</p>` : ''}
            <div class="ped-acciones">
                <button type="button" class="ped-boton" onclick="generarPDFPedido(${argJs(pedido.Id_Pedido)})"><i class="fas fa-file-pdf"></i> Ver PDF</button>
                <button type="button" class="ped-boton" onclick="enviarPedidoPorMail(${argJs(pedido.Id_Pedido)})"><i class="fas fa-envelope"></i> ${enviado ? 'Reenviar' : 'Enviar a planta'}</button>
                <button type="button" class="ped-boton" onclick="editarPedido(${argJs(pedido.Id_Pedido)})"><i class="fas fa-pen"></i> Editar</button>
                <button type="button" class="ped-boton ped-boton-peligro" onclick="eliminarPedido(${argJs(pedido.Id_Pedido)})" aria-label="Eliminar pedido" title="Eliminar pedido"><i class="fas fa-trash"></i></button>
            </div>`;
    } else {
        bloquePedido = `
            <div class="ped-panel-cab">
                <span class="ped-panel-titulo"><i class="fas fa-file-signature"></i> Pedido de proceso</span>
                ${etiquetaPedidoProcesoHtml(null)}
            </div>
            <p class="ped-vacio">Este proceso todavía no tiene pedido cargado.</p>
            <div class="ped-acciones">
                <button type="button" class="ped-boton ped-boton-principal" onclick="abrirFormularioPedido()"><i class="fas fa-plus"></i> Cargar pedido</button>
            </div>`;
    }

    cajaPedido.innerHTML = `
        <div class="ped-panel">${bloquePedido}</div>
        <h4 class="ped-subtitulo"><i class="fas fa-clipboard-check"></i> Controles de calidad</h4>`;

    if (typeof pintarSeguimientoProceso === 'function') {
        pintarSeguimientoProceso(cajaSeguimiento, pedido);
    } else {
        cajaSeguimiento.innerHTML = '';
    }
}

// -----------------------------------------------------------------------------
// 4. FORMULARIO (nuevo / editar)
// -----------------------------------------------------------------------------
function valorCampoPedido(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
}

function ponerCampoPedido(id, valor) {
    const el = document.getElementById(id);
    if (el) el.value = valor === undefined || valor === null ? '' : valor;
}

function calibresDelGranoActual() {
    const cfg = (typeof CALIDAD_CONFIG !== 'undefined' && CALIDAD_CONFIG[granoActual]) || {};
    return (cfg.calibres || []).filter(c => !/zaranda/i.test(c));
}

function listaDesdeTexto(texto) {
    return String(texto || '').split(/[,·]/).map(s => s.trim()).filter(Boolean);
}

function pintarChipsPedido() {
    const chip = (grupo, valor, marcado) =>
        `<button type="button" class="ped-chip${marcado ? ' activo' : ''}" aria-pressed="${marcado ? 'true' : 'false'}" onclick="alternarChipPedido(${argJs(grupo)}, ${argJs(valor)})">${escapeHtml(valor)}</button>`;
    const calidad = PEDIDO_PARAMETROS_CALIDAD.slice();
    pedidoCalidadMarcada.forEach(c => { if (!calidad.includes(c)) calidad.push(c); });
    document.getElementById('ped-calidad').innerHTML = calidad.map(c => chip('calidad', c, pedidoCalidadMarcada.has(c))).join('');
}

function alternarChipPedido(grupo, valor) {
    if (pedidoCalidadMarcada.has(valor)) pedidoCalidadMarcada.delete(valor); else pedidoCalidadMarcada.add(valor);
    pintarChipsPedido();
}

// --- Calibres solicitados: cada uno con su TD máx. y su observación ---
// "+ Agregar calibre" abre el editor; cada calibre queda como tarjeta que se
// puede editar o quitar. Un calibre no se repite en el mismo pedido.
function pintarCalibresPedido() {
    const caja = document.getElementById('ped-calibres');
    caja.innerHTML = pedidoCalibres.length ? pedidoCalibres.map((c, i) => `
        <div class="ped-calibre-tarjeta">
            <div class="ped-calibre-cab">
                <b>${escapeHtml(c.Calibre)}</b>
                <span>${c.TD_Max !== '' ? 'TD máx. ' + escapeHtml(tdMaxTexto(c.TD_Max)) : 'Sin TD máx.'}</span>
                <span class="ped-calibre-botones">
                    <button type="button" class="btn-table-action" onclick="abrirEditorCalibrePedido(${i})" title="Editar calibre" aria-label="Editar ${escapeHtml(c.Calibre)}"><i class="fas fa-pen"></i></button>
                    <button type="button" class="btn-table-action" onclick="quitarCalibrePedido(${i})" title="Quitar calibre" aria-label="Quitar ${escapeHtml(c.Calibre)}"><i class="fas fa-xmark"></i></button>
                </span>
            </div>
            ${c.Obs ? `<p>${escapeHtml(c.Obs)}</p>` : ''}
        </div>`).join('') : '<p class="ped-vacio">Todavía no agregaste calibres.</p>';
    const abierto = calibrePedidoEnEdicion !== null;
    document.getElementById('ped-calibre-editor').classList.toggle('hidden', !abierto);
    document.getElementById('btn-agregar-calibre-pedido').classList.toggle('hidden', abierto);
}

// indice: el calibre a editar, o -1 para uno nuevo.
function abrirEditorCalibrePedido(indice) {
    const actual = indice >= 0 ? pedidoCalibres[indice] : null;
    // En la lista: los del grano que todavía no están en el pedido (más el que se edita)
    const usados = pedidoCalibres.filter((_, i) => i !== indice).map(c => c.Calibre);
    const opciones = calibresDelGranoActual().filter(c => !usados.includes(c));
    if (actual && !opciones.includes(actual.Calibre)) opciones.push(actual.Calibre);
    if (!opciones.length) { alert('Ya están todos los calibres en el pedido.'); return; }
    const select = document.getElementById('ped-cal-calibre');
    select.innerHTML = '<option value="">Elegí el calibre</option>' +
        opciones.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    select.value = actual ? actual.Calibre : '';
    ponerCampoPedido('ped-cal-td', actual && actual.TD_Max !== '' ? valorPlanoParaEditar(actual.TD_Max) : '');
    ponerCampoPedido('ped-cal-obs', actual ? actual.Obs : '');
    calibrePedidoEnEdicion = indice;
    pintarCalibresPedido();
    select.focus();
}

function cerrarEditorCalibrePedido() {
    calibrePedidoEnEdicion = null;
    pintarCalibresPedido();
}

function confirmarCalibrePedido() {
    const calibre = valorCampoPedido('ped-cal-calibre');
    const tdTexto = valorCampoPedido('ped-cal-td');
    if (!calibre) { alert('Elegí el calibre.'); return; }
    const td = tdTexto ? parseNumeroUsuario(tdTexto) : null;
    if (td !== null && (!isFinite(td) || td < 0 || td > 100)) { alert('El TD máx. tiene que ser un porcentaje entre 0 y 100.'); return; }
    const nuevo = { Calibre: calibre, TD_Max: td === null ? '' : String(td), Obs: valorCampoPedido('ped-cal-obs') };
    if (calibrePedidoEnEdicion >= 0) pedidoCalibres[calibrePedidoEnEdicion] = nuevo;
    else pedidoCalibres.push(nuevo);
    // Siempre en el orden de la lista del grano (10, 9, 8, 7 mm)
    const orden = calibresDelGranoActual();
    pedidoCalibres.sort((a, b) => {
        const ia = orden.indexOf(a.Calibre), ib = orden.indexOf(b.Calibre);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    cerrarEditorCalibrePedido();
}

function quitarCalibrePedido(indice) {
    pedidoCalibres.splice(indice, 1);
    if (calibrePedidoEnEdicion !== null) calibrePedidoEnEdicion = null;
    pintarCalibresPedido();
}

// Sin argumentos: pedido nuevo, con el contrato (y el proceso) de la carpeta abierta.
function abrirFormularioPedido(pedido) {
    if (!esFlujoDeMasaAbierto()) return;
    pedidoEnEdicion = pedido || null;
    if (!pedido) {
        pedidoIdNuevo = 'PED-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    }

    let contrato = '', proceso = '';
    if (pedido) {
        contrato = pedido.Contrato_FM; proceso = pedido.N_Proceso;
    } else if (contratoCalidadAbierto) {
        contrato = contratoCalidadAbierto;
        const abierto = (typeof procesosCalidadPintados !== 'undefined')
            ? procesosCalidadPintados.find(p => p.clave && p.clave === procesoCalidadAbierto) : null;
        if (abierto) {
            proceso = abierto.nombre;
        } else if (procesoCalidadAbierto && typeof historialCalidad !== 'undefined') {
            // La carpeta se abrió sin pasar por la grilla: el nombre sale de sus controles
            const control = historialCalidad.find(i => contratoCalidadDe(i) === contrato && claveProcesoCalidad(i) === procesoCalidadAbierto);
            proceso = control ? String(control["N° Proceso"] || '').trim() : procesoCalidadAbierto;
        }
    }

    ponerCampoPedido('ped-contrato-fm', contrato);
    ponerCampoPedido('ped-contrato-prod', pedido ? pedido.Contrato_Produccion : '');
    ponerCampoPedido('ped-contrato-com', pedido ? pedido.Contrato_Comercial : '');
    ponerCampoPedido('ped-proceso', proceso);
    ponerCampoPedido('ped-kg', pedido && pedido.Kg_MP ? valorPlanoParaEditar(pedido.Kg_MP) : '');
    ponerCampoPedido('ped-merma', pedido && pedido.Merma_Solicitada ? valorPlanoParaEditar(pedido.Merma_Solicitada) : '');
    ponerCampoPedido('ped-observaciones', pedido ? pedido.Observaciones : '');
    ponerCampoPedido('ped-silos', pedido ? pedido.Silos : '');
    // Cliente: lista compartida (listas.js), se agregan desde el mismo desplegable.
    if (typeof poblarSelectLista === 'function') {
        poblarSelectLista(document.getElementById('ped-cliente'), 'cliente', undefined, pedido ? pedido.Cliente : '');
    }
    if (typeof poblarSelect === 'function') {
        poblarSelect(document.getElementById('ped-planta'), 'plantaCalidad', pedido ? pedido.Planta : '');
    }

    pedidoCalibres = pedido ? calibresDetalleDe(pedido) : [];
    calibrePedidoEnEdicion = null;
    pedidoCalidadMarcada.clear();
    if (pedido) listaDesdeTexto(pedido.Calidad).forEach(c => pedidoCalidadMarcada.add(c));
    pintarCalibresPedido();
    pintarChipsPedido();

    document.getElementById('lbl-titulo-pedido').textContent = pedido
        ? 'Editar Pedido ' + (pedido.N_Proceso || '') : 'Nuevo Pedido de Proceso';
    document.getElementById('lbl-grano-pedido').textContent = (typeof nombreGranoActual === 'function') ? nombreGranoActual() : '';

    document.getElementById('tab-content-historial-calidad').classList.add('hidden');
    document.getElementById('tab-content-nuevo-calidad').classList.add('hidden');
    document.getElementById('tab-content-pedido-calidad').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function ocultarFormularioPedido() {
    const tab = document.getElementById('tab-content-pedido-calidad');
    if (tab) tab.classList.add('hidden');
}

function cerrarFormularioPedido() {
    ocultarFormularioPedido();
    pedidoEnEdicion = null;
    document.getElementById('tab-content-historial-calidad').classList.remove('hidden');
    if (typeof filtrarYRenderizarCalidad === 'function') filtrarYRenderizarCalidad();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function editarPedido(idPedido) {
    const pedido = pedidosProceso.find(p => p.Id_Pedido === idPedido);
    if (pedido) abrirFormularioPedido(pedido);
}

function calidadMarcadaEnOrden() {
    return Array.from(pedidoCalidadMarcada).sort((a, b) => {
        const ia = PEDIDO_PARAMETROS_CALIDAD.indexOf(a), ib = PEDIDO_PARAMETROS_CALIDAD.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
}

async function guardarPedidoDesdeFormulario(evento) {
    if (evento) evento.preventDefault();
    if (calibrePedidoEnEdicion !== null) {
        alert('Terminá de cargar el calibre que tenés abierto ("Listo" o "Cancelar") antes de guardar el pedido.');
        return;
    }

    const kg = parseNumeroAR(valorCampoPedido('ped-kg'));
    const mermaTexto = valorCampoPedido('ped-merma');
    const pedido = {
        Id_Pedido: pedidoEnEdicion ? pedidoEnEdicion.Id_Pedido : pedidoIdNuevo,
        Fecha: pedidoEnEdicion ? (pedidoEnEdicion.Fecha || hoyLocalISO()) : hoyLocalISO(),
        Grano: granoActual,
        Contrato_FM: valorCampoPedido('ped-contrato-fm').toUpperCase(),
        Contrato_Produccion: valorCampoPedido('ped-contrato-prod').toUpperCase(),
        Contrato_Comercial: valorCampoPedido('ped-contrato-com').toUpperCase(),
        N_Proceso: valorCampoPedido('ped-proceso'),
        Planta: valorCampoPedido('ped-planta'),
        Kg_MP: kg > 0 ? String(kg) : '',
        Merma_Solicitada: mermaTexto ? String(parseNumeroUsuario(mermaTexto)) : '',
        Calibres: pedidoCalibres.map(c => c.Calibre).join(', '),
        Calibres_Detalle: JSON.stringify(pedidoCalibres),
        Calidad: calidadMarcadaEnOrden().join(', '),
        Observaciones: valorCampoPedido('ped-observaciones'),
        Cliente: valorCampoPedido('ped-cliente') === (typeof OPCION_AGREGAR !== 'undefined' ? OPCION_AGREGAR : '__agregar__') ? '' : valorCampoPedido('ped-cliente'),
        Silos: valorCampoPedido('ped-silos'),
        usuario_registro: (typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''
    };

    const faltan = [];
    if (!pedido.Contrato_FM) faltan.push('el Contrato de Flujo de Masa');
    if (!pedido.N_Proceso) faltan.push('el N° de Proceso');
    if (!pedido.Planta) faltan.push('la planta');
    if (!pedido.Kg_MP) faltan.push('los kg a procesar');
    if (faltan.length) { alert('Falta completar ' + faltan.join(', ') + '.'); return; }

    const clave = clavePedidoProceso(pedido);
    const repetido = pedidosProceso.find(p => p.Id_Pedido !== pedido.Id_Pedido &&
        String(p.Grano || '').toUpperCase() === granoActual &&
        contratoDelPedido(p) === pedido.Contrato_FM && clavePedidoProceso(p) === clave);
    if (repetido) {
        alert('El proceso ' + pedido.N_Proceso + ' del contrato ' + pedido.Contrato_FM +
            ' ya tiene un pedido. Abrí su carpeta y editalo en lugar de cargar otro.');
        return;
    }

    if (!navigator.onLine) {
        alert('Sin conexión no se puede guardar el pedido. Probá de nuevo cuando vuelva la señal; lo que cargaste queda en pantalla.');
        return;
    }

    const boton = document.getElementById('btn-guardar-pedido');
    const textoOriginal = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
    const esNuevo = !pedidoEnEdicion;
    try {
        const resultado = await enviarAlBackend(Object.assign({
            _accion: esNuevo ? 'guardar_pedido_proceso' : 'actualizar_pedido_proceso'
        }, pedido));
        if (!resultado || !resultado.confirmado) {
            // Puede haber llegado o no. Reintentar es seguro: el id es el mismo
            // y el backend no lo guarda dos veces.
            alert('No se pudo confirmar que el pedido se guardó (la conexión respondió mal). ' +
                'Tocá "Guardar pedido" de nuevo: no se duplica.');
            return;
        }

        // Se conserva la constancia del mail y el cierre de un pedido editado
        if (!esNuevo) {
            pedido.Correo = pedidoEnEdicion.Correo || '';
            pedido.Estado_Correo = pedidoEnEdicion.Estado_Correo || '';
            pedido.Estado_Proceso = pedidoEnEdicion.Estado_Proceso || '';
            pedido.Fecha_Finalizado = pedidoEnEdicion.Fecha_Finalizado || '';
        }
        pedidosProceso = pedidosProceso.filter(p => p.Id_Pedido !== pedido.Id_Pedido).concat([pedido]);
        if (typeof guardarHistorialLocal === 'function') guardarHistorialLocal(PEDIDOS_COPIA_LOCAL, pedidosProceso);

        // Se abre la carpeta del proceso: ahí queda el pedido con sus controles
        vistaHistorialCalidad = 'carpetas';
        contratoCalidadAbierto = pedido.Contrato_FM;
        procesoCalidadAbierto = clave;
        pedidoEnEdicion = null;
        pedidoIdNuevo = null;
        cerrarFormularioPedido();

        if (esNuevo) {
            // Mismo paso que en la maqueta: guardar → revisar el mail → enviar.
            if (typeof abrirModalCorreo === 'function') abrirModalCorreo(pedido, 'pedido');
        } else if (typeof avisoCorreo === 'function') {
            avisoCorreo('Pedido actualizado. Si cambió algo que la planta tiene que saber, reenvialo desde "Reenviar".', 'info');
        }
    } catch (error) {
        console.error('No se pudo guardar el pedido:', error);
        alert('No se pudo guardar el pedido: ' + (error.message || 'error desconocido'));
    } finally {
        boton.disabled = false;
        boton.innerHTML = textoOriginal;
    }
}

async function eliminarPedido(idPedido) {
    const pedido = pedidosProceso.find(p => p.Id_Pedido === idPedido);
    if (!pedido) return;
    if (typeof cargasDelPedidoProceso === 'function' && cargasDelPedidoProceso(idPedido).length) {
        alert('Este pedido tiene cargas de seguimiento. Borralas primero si de verdad querés eliminar el pedido.');
        return;
    }
    if (!confirm('¿Eliminar el pedido del proceso ' + (pedido.N_Proceso || '') + '?\n\n' +
        'Los controles de calidad del proceso NO se borran.')) return;
    if (!navigator.onLine) { alert('Sin conexión no se puede eliminar el pedido.'); return; }
    try {
        const resultado = await enviarAlBackend({ _accion: 'eliminar_pedido_proceso', Id_Pedido: idPedido });
        if (!resultado || !resultado.confirmado) {
            alert('No se pudo confirmar que el pedido se eliminó. Probá de nuevo.');
            return;
        }
        pedidosProceso = pedidosProceso.filter(p => p.Id_Pedido !== idPedido);
        if (typeof guardarHistorialLocal === 'function') guardarHistorialLocal(PEDIDOS_COPIA_LOCAL, pedidosProceso);
        if (typeof filtrarYRenderizarCalidad === 'function') filtrarYRenderizarCalidad();
    } catch (error) {
        alert('No se pudo eliminar el pedido: ' + (error.message || 'error desconocido'));
    }
}

function enviarPedidoPorMail(idPedido) {
    const pedido = pedidosProceso.find(p => p.Id_Pedido === idPedido);
    if (pedido && typeof abrirModalCorreo === 'function') abrirModalCorreo(pedido, 'pedido');
}

// -----------------------------------------------------------------------------
// 5. PDF DEL PEDIDO (el mismo para "Ver PDF" y para el adjunto del mail)
// -----------------------------------------------------------------------------
function nombreArchivoPedido(pedido) {
    const limpio = t => String(t || '').replace(/[\\\/:*?"<>|\s]+/g, '_');
    return 'Pedido_Proceso_' + (limpio(pedido.N_Proceso) || 'Braun') + '_' + limpio(pedido.Contrato_FM) + '.pdf';
}

function generarPDFPedido(pedidoOId, modo) {
    const paraAdjuntar = modo === 'blob';
    const pedido = (typeof pedidoOId === 'string')
        ? pedidosProceso.find(p => p.Id_Pedido === pedidoOId) : pedidoOId;
    if (!pedido) {
        if (paraAdjuntar) throw new Error('No encontré ese pedido.');
        alert('No encontré ese pedido.');
        return;
    }

    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
        const ROJO = [183, 28, 28], GRIS = [40, 40, 40], GRIS_CLARO = [110, 110, 110];
        const X = 14, ANCHO = 182;
        const grano = (typeof nombreGranoCalidad === 'function') ? nombreGranoCalidad(pedido.Grano) : (pedido.Grano || '');

        // Banner rojo con el N° de proceso
        doc.setFillColor(...ROJO);
        doc.rect(0, 0, 210, 32, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(19);
        doc.text('Pedido de Proceso', X, 17);
        doc.setFontSize(12);
        // Pedido de Joni (29/12/2026): arriba va el Contrato de Flujo de Masa; el N° de proceso baja a los datos.
        doc.text(pedido.Contrato_FM || '-', X, 26);
        try {
            if (typeof LOGO_BRAUN_BLANCO !== 'undefined') doc.addImage(LOGO_BRAUN_BLANCO, 'PNG', 150, 4.5, 44, 23.6);
        } catch (logoErr) { console.error('No se pudo insertar el logo:', logoErr); }

        let y = 44;
        const titulo = (texto) => {
            doc.setTextColor(...ROJO);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.text(texto.toUpperCase(), X, y);
            doc.setDrawColor(...ROJO);
            doc.setLineWidth(0.4);
            doc.line(X, y + 1.5, X + ANCHO, y + 1.5);
            y += 8;
        };
        const fila = (etiqueta, valor) => {
            doc.setTextColor(...GRIS_CLARO);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9.5);
            doc.text(etiqueta, X, y);
            doc.setTextColor(...GRIS);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10.5);
            const lineas = doc.splitTextToSize(String(valor || '-'), ANCHO - 62);
            doc.text(lineas, X + 62, y);
            y += 7 * Math.max(1, lineas.length);
        };

        // Datos del pedido en el orden que pidió Joni (29/12/2026). Los
        // contratos de producción y comercial no van: a la planta no le sirven.
        titulo('Datos del pedido');
        fila('Fecha', pedido.Fecha);
        fila('Planta', pedido.Planta);
        fila('Especie', grano);
        fila('N° de Proceso', pedido.N_Proceso);
        fila('Cliente', pedido.Cliente);
        fila('Kg de MP a procesar', pedido.Kg_MP ? formatNumeroAR(pedido.Kg_MP, 0) + ' kg' : '-');
        fila('Silos', pedido.Silos);
        y += 3;

        // Calibres y merma: tabla Calibre | TD máx. | Observaciones particulares,
        // y debajo la merma solicitada (y la calidad, en los pedidos que la tienen).
        const calibres = calibresDetalleDe(pedido);
        const merma = pedido.Merma_Solicitada ? formatNumeroAR(pedido.Merma_Solicitada, 2) + ' %' : '';
        if (calibres.length || merma) titulo('Calibres y merma solicitados');
        if (calibres.length) {
            const COL_TD = X + 30, COL_OBS = X + 62;
            doc.setTextColor(...GRIS);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.text('Calibre', X, y);
            doc.text('TD máx.', COL_TD, y);
            doc.text('Observaciones particulares', COL_OBS, y);
            y += 3;
            doc.setDrawColor(200, 200, 200);
            doc.setLineWidth(0.2);
            doc.line(X, y, X + ANCHO, y);
            y += 6;
            calibres.forEach(c => {
                const obs = doc.splitTextToSize(c.Obs || '-', ANCHO - (COL_OBS - X));
                const alto = 5.5 * obs.length;
                if (y + alto > 270) { doc.addPage(); y = 20; }
                doc.setTextColor(...GRIS);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(10.5);
                doc.text(c.Calibre, X, y);
                doc.setFont('helvetica', 'normal');
                doc.text(c.TD_Max !== '' ? tdMaxTexto(c.TD_Max) : '-', COL_TD, y);
                doc.setFontSize(10);
                doc.text(obs, COL_OBS, y);
                y += alto + 1.5;
                doc.line(X, y, X + ANCHO, y);
                y += 6;
            });
            y += 2;
        }
        if (merma) fila('Merma solicitada', merma);
        if (pedido.Calidad) fila('Calidad', pedido.Calidad);
        if (merma || pedido.Calidad) y += 3;

        titulo('Observaciones');
        doc.setTextColor(...GRIS);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10.5);
        const obs = doc.splitTextToSize(pedido.Observaciones || 'Sin observaciones.', ANCHO);
        doc.text(obs, X, y);
        y += 6 * obs.length;

        // Firmas, abajo de todo
        const yFirma = Math.max(y + 25, 250);
        doc.setDrawColor(150, 150, 150);
        doc.setLineWidth(0.3);
        doc.line(X, yFirma, X + 80, yFirma);
        doc.line(X + 102, yFirma, X + ANCHO, yFirma);
        doc.setTextColor(...GRIS_CLARO);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.text('Solicitó (Braun)', X, yFirma + 5);
        doc.text('Recibió (planta)', X + 102, yFirma + 5);
        doc.setTextColor(...GRIS);
        doc.setFont('helvetica', 'bold');
        doc.text(String(pedido.usuario_registro || ''), X, yFirma + 10);

        if (typeof agregarPiePagina === 'function') agregarPiePagina(doc);

        const nombreArchivo = nombreArchivoPedido(pedido);
        if (paraAdjuntar) return { doc: doc, nombreArchivo: nombreArchivo, item: pedido };
        doc.save(nombreArchivo);
    } catch (err) {
        console.error('No se pudo generar el PDF del pedido:', err);
        if (paraAdjuntar) throw err;
        alert('Ocurrió un inconveniente al generar el PDF del pedido.');
    }
}
