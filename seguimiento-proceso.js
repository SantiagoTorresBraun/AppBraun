// =============================================================================
// SEGUIMIENTO-PROCESO.JS — Merma y avance de un proceso (Flujo de Masa)
// -----------------------------------------------------------------------------
// Vive en el bloque "Seguimiento" de la carpeta del proceso, debajo de los
// controles de calidad (pedido-proceso.js lo pinta llamando a
// pintarSeguimientoProceso). Necesita que el proceso tenga pedido: los kg de
// materia prima y la merma solicitada salen de ahí.
//
// CARGA PARCIAL = el parte que manda la planta: fecha, kg de producto
// terminado (PT) por cada calibre del pedido y kg de descarte en cuatro tipos
// (Bajo zaranda, Colorimétrica, Prelimpieza, Otros). Se guardan en la hoja
// "Seguimiento_Proceso" (08_pedido_proceso.gs). Lo demás se CALCULA:
//
//     kg procesados    = PT + descartes
//     avance           = procesados / kg MP del pedido
//     merma acumulada  = descartes / kg MP del pedido   (% de la masa total)
//     merma proyectada = descartes / procesados         (se compara con la merma solicitada)
//     % de cada calibre y de cada descarte = kg / procesados (entre todos suman 100 %)
//     estimado al terminar = kg / procesados × kg MP    (regla de tres; recién
//                            desde AVANCE_MINIMO_PROYECCION, antes es adivinar)
//
// En la carga se puede sumar un calibre que el pedido no tenía (la planta
// terminó sacando 7 mm aparte, por ejemplo): queda marcado "no pedido".
//
// Con los números del PowerPoint: 66.600 de PT + 15.900 de descartes = 82.500
// procesados = 45,8 % de 180.000; merma proyectada 19,3 % contra 18 % pedido.
//
// Se carga desde la oficina, con conexión (como el pedido): no hay cola offline.
// "Finalizar proceso" lo cierra (no acepta más cargas) y se puede reabrir.
// =============================================================================

let cargasSeguimiento = [];          // todas las cargas parciales (de todos los procesos)
let seguimientoFormularioDe = null;  // Id_Pedido con el formulario abierto (null = cerrado)
let cargaEnEdicion = null;           // la carga que se está editando (null = nueva)
let idCargaNueva = null;             // id de la carga nueva: el MISMO en cada reintento

const SEGUIMIENTO_COPIA_LOCAL = 'seguimiento_proceso';
const TIPOS_DESCARTE = [
    { campo: 'Desc_Bajo_Zaranda', nombre: 'Bajo zaranda' },
    { campo: 'Desc_Colorimetrica', nombre: 'Colorimétrica' },
    { campo: 'Desc_Prelimpieza', nombre: 'Prelimpieza' },
    { campo: 'Desc_Otros', nombre: 'Otros' }
];
// Por debajo de este avance (%) el estimado al terminar no se muestra: con
// poco procesado la regla de tres no es confiable.
const AVANCE_MINIMO_PROYECCION = 20;

// La planta casi siempre pasa el ACUMULADO del proceso, no lo del día (pedido
// de Joni, 29/12/2026): cargarlo como parcial duplicaba kilos. En modo
// "acumulado" se escribe lo que pasó la planta y la app guarda la diferencia
// con lo ya cargado. La carga se sigue guardando como parcial (la diferencia),
// así el resto de los cálculos no cambia. El modo elegido se recuerda.
const CLAVE_MODO_CARGA = 'braun_seg_modo_carga';
let cierreAbiertoDe = null;          // Id_Pedido con el cuadro de "Finalizar" abierto

function modoCargaGuardado() {
    try { return localStorage.getItem(CLAVE_MODO_CARGA) === 'parcial' ? 'parcial' : 'acumulado'; }
    catch (e) { return 'acumulado'; }
}

// -----------------------------------------------------------------------------
// 1. CARGA DE DATOS
// -----------------------------------------------------------------------------
function cargarSeguimientoProceso() {
    if (!navigator.onLine) { restaurarCopiaSeguimiento(); return Promise.resolve(); }
    return fetch(urlBackend('read_seguimiento_proceso'))
        .then(res => res.json())
        .then(data => {
            const parecenCargas = Array.isArray(data) && (data.length === 0 || data.some(c => c && c.Id_Carga_Parcial));
            if (parecenCargas) {
                cargasSeguimiento = data.filter(c => c && c.Id_Carga_Parcial);
                if (typeof guardarHistorialLocal === 'function') guardarHistorialLocal(SEGUIMIENTO_COPIA_LOCAL, cargasSeguimiento);
            } else {
                console.warn('[seguimiento] El servidor no devolvió cargas; se conserva lo que había.');
                restaurarCopiaSeguimiento();
            }
        })
        .catch(err => {
            console.warn('[seguimiento] No se pudieron leer las cargas:', err);
            restaurarCopiaSeguimiento();
        });
}

function restaurarCopiaSeguimiento() {
    if (cargasSeguimiento.length || typeof leerHistorialLocal !== 'function') return;
    const copia = leerHistorialLocal(SEGUIMIENTO_COPIA_LOCAL);
    if (copia) cargasSeguimiento = copia.registros.filter(c => c && c.Id_Carga_Parcial);
}

// -----------------------------------------------------------------------------
// 2. CÁLCULOS
// -----------------------------------------------------------------------------
function numeroCarga(v) {
    const n = parseFloat(v);
    return isFinite(n) ? n : 0;
}

function calibresDeCarga(carga) {
    try {
        const obj = JSON.parse(carga.PT_Calibres || '{}');
        return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) { return {}; }
}

function cargasDelPedidoProceso(idPedido) {
    return cargasSeguimiento
        .filter(c => c.Id_Pedido === idPedido)
        .sort((a, b) => String(a.Fecha).localeCompare(String(b.Fecha)));
}

// Calibres en el orden del pedido; los que solo aparecen en cargas, al final.
function calibresDelPedidoSeguimiento(pedido) {
    const lista = String(pedido.Calibres || '').split(',').map(s => s.trim()).filter(Boolean);
    return lista.length ? lista : ['PT'];
}

function resumenSeguimiento(pedido) {
    const cargas = cargasDelPedidoProceso(pedido.Id_Pedido);
    const ptPorCalibre = {};
    calibresDelPedidoSeguimiento(pedido).forEach(c => { ptPorCalibre[c] = 0; });
    const descartes = {};
    TIPOS_DESCARTE.forEach(t => { descartes[t.campo] = 0; });

    cargas.forEach(c => {
        const cal = calibresDeCarga(c);
        Object.keys(cal).forEach(k => { ptPorCalibre[k] = (ptPorCalibre[k] || 0) + numeroCarga(cal[k]); });
        TIPOS_DESCARTE.forEach(t => { descartes[t.campo] += numeroCarga(c[t.campo]); });
    });

    const pt = Object.values(ptPorCalibre).reduce((s, v) => s + v, 0);
    const desc = Object.values(descartes).reduce((s, v) => s + v, 0);
    const procesados = pt + desc;
    const kgMP = numeroCarga(pedido.Kg_MP);
    const mermaPedida = pedido.Merma_Solicitada === '' || pedido.Merma_Solicitada === undefined
        ? null : numeroCarga(pedido.Merma_Solicitada);
    const proyectada = procesados > 0 ? (desc / procesados) * 100 : null;
    const avance = kgMP > 0 ? (procesados / kgMP) * 100 : null;
    const finalizado = String(pedido.Estado_Proceso || '') === 'Finalizado';
    // Un calibre que no está en el pedido y quedó en 0 (lo borraron de las cargas) no se muestra
    const calibresPedidos = calibresDelPedidoSeguimiento(pedido);
    Object.keys(ptPorCalibre).forEach(k => {
        if (!calibresPedidos.includes(k) && !ptPorCalibre[k]) delete ptPorCalibre[k];
    });
    // Estimado al terminar: solo en curso, con avance suficiente y sin haber pasado el total
    const proyectable = !finalizado && avance !== null && avance >= AVANCE_MINIMO_PROYECCION && avance < 100;
    return {
        cargas, ptPorCalibre, descartes, pt, desc, procesados, kgMP, mermaPedida, proyectada, avance, finalizado,
        calibresPedidos, proyectable,
        alTerminar: kg => proyectable ? (kg / procesados) * kgMP : null,
        mermaAcumulada: kgMP > 0 ? (desc / kgMP) * 100 : null,
        diferencia: (proyectada !== null && mermaPedida !== null) ? proyectada - mermaPedida : null
    };
}

const kgTexto = v => formatNumeroAR(v, 0) + ' kg';

// Punto de control del cierre (Joni, 29/12/2026): el avance tiene que dar
// 100 % tal como se ve en pantalla (redondeado a un decimal). Así una
// diferencia de balanza de pocos kilos no traba, pero una carga que falta o
// una sumada de más sí.
function controlCierre(r) {
    const redondeado = r.avance === null ? null : Math.round(r.avance * 10) / 10;
    return { ok: redondeado === 100, diferencia: r.kgMP - r.procesados };
}
const fechaSeguimiento = f => (typeof fechaCortaCarpetaCalidad === 'function') ? fechaCortaCarpetaCalidad(f) : (f || '-');
const pctTexto = v => (v === null || v === undefined) ? '—' : formatNumeroAR(v, 1) + ' %';

// Chips para la tarjeta del proceso (calidad.js 9-C): avance, alerta, finalizado.
function etiquetasSeguimientoHtml(pedido) {
    if (!pedido) return '';
    const r = resumenSeguimiento(pedido);
    if (r.finalizado) return ' <span class="ped-etiqueta ped-etiqueta-final"><i class="fas fa-flag-checkered"></i> Finalizado</span>';
    if (!r.cargas.length) return '';
    const alerta = r.diferencia !== null && r.diferencia > 0
        ? ' <span class="ped-etiqueta ped-etiqueta-alerta" title="Merma proyectada por encima de la pedida"><i class="fas fa-triangle-exclamation"></i> Merma ' + pctTexto(r.proyectada) + '</span>'
        : '';
    return ' <span class="ped-etiqueta ped-etiqueta-avance">Avance ' + pctTexto(r.avance) + '</span>' + alerta;
}

// -----------------------------------------------------------------------------
// 3. PANEL
// -----------------------------------------------------------------------------
function pintarSeguimientoProceso(caja, pedido) {
    if (!pedido) {
        caja.innerHTML = `
            <div class="ped-panel ped-panel-seguimiento">
                <span class="ped-panel-titulo"><i class="fas fa-chart-line"></i> Seguimiento</span>
                <p class="ped-vacio">Para seguir la merma y el avance, primero cargá el pedido del proceso: de ahí salen los kg a procesar y la merma pedida.</p>
            </div>`;
        return;
    }

    const r = resumenSeguimiento(pedido);
    const estado = r.finalizado
        ? `<span class="ped-etiqueta ped-etiqueta-final"><i class="fas fa-flag-checkered"></i> Finalizado${pedido.Fecha_Finalizado ? ' el ' + escapeHtml(fechaSeguimiento(pedido.Fecha_Finalizado)) : ''}</span>`
        : (r.cargas.length ? '<span class="ped-etiqueta ped-etiqueta-avance">En proceso</span>' : '<span class="ped-etiqueta ped-etiqueta-sin">Sin cargas</span>');

    let cuerpo = '';
    if (r.cargas.length) {
        const anchoAvance = Math.min(100, Math.max(0, r.avance || 0));
        // Estado de la merma: ícono + texto, nunca solo color
        let mermaEstado = '<span class="seg-sub">Sin merma pedida para comparar</span>';
        if (r.diferencia !== null) {
            const pp = formatNumeroAR(Math.abs(r.diferencia), 1) + ' pp';
            mermaEstado = r.diferencia > 0
                ? `<span class="seg-estado seg-estado-mal"><i class="fas fa-triangle-exclamation"></i> +${pp} sobre lo pedido</span>`
                : `<span class="seg-estado seg-estado-bien"><i class="fas fa-circle-check"></i> ${r.diferencia === 0 ? 'Igual a lo pedido' : '−' + pp + ', dentro de lo pedido'}</span>`;
        }

        // Todo sobre lo procesado (PT + descartes): calibres y descartes juntos suman 100 %.
        const filaBarra = (nombre, kg, noPedido) => {
            const pct = r.procesados > 0 ? (kg / r.procesados) * 100 : 0;
            const alTerminar = kg > 0 ? r.alTerminar(kg) : null;
            return `
                <div class="seg-fila">
                    <span class="seg-fila-nombre">${escapeHtml(nombre)}${noPedido ? ' <span class="seg-no-pedido">no pedido</span>' : ''}</span>
                    <span class="seg-fila-barra" aria-hidden="true"><span style="width:${pct.toFixed(1)}%"></span></span>
                    <span class="seg-fila-valor">${kgTexto(kg)} <small>${formatNumeroAR(pct, 1)} %</small></span>
                    ${alTerminar !== null ? `<span class="seg-fila-proy">≈ ${kgTexto(alTerminar)} al terminar</span>` : ''}
                </div>`;
        };
        const filasPT = Object.keys(r.ptPorCalibre)
            .map(c => filaBarra(c, r.ptPorCalibre[c], c !== 'PT' && !r.calibresPedidos.includes(c))).join('');
        const filasDesc = TIPOS_DESCARTE.map(t => filaBarra(t.nombre, r.descartes[t.campo], false)).join('');
        let notaProyeccion = '';
        if (r.proyectable) {
            notaProyeccion = `<p class="seg-sub seg-nota-proy">≈ al terminar: lo que daría sobre los ${kgTexto(r.kgMP)} del pedido si el proceso sigue saliendo como hasta ahora. Es un estimado.</p>`;
        } else if (!r.finalizado && r.avance !== null && r.avance < AVANCE_MINIMO_PROYECCION) {
            notaProyeccion = `<p class="seg-sub seg-nota-proy">El estimado al terminar aparece desde el ${AVANCE_MINIMO_PROYECCION} % de avance; antes hay muy poco procesado para proyectar.</p>`;
        }

        const filasTabla = r.cargas.slice().reverse().map(c => {
            const cal = calibresDeCarga(c);
            const desc = TIPOS_DESCARTE.reduce((s, t) => s + numeroCarga(c[t.campo]), 0);
            const pt = numeroCarga(c.PT_Total);
            const detallePT = Object.keys(cal).filter(k => numeroCarga(cal[k]) > 0)
                .map(k => escapeHtml(k) + ' ' + formatNumeroAR(cal[k], 0)).join(' · ');
            const acciones = r.finalizado ? '' : `
                <button type="button" class="btn-table-action" onclick="editarCargaParcial(${argJs(c.Id_Carga_Parcial)})" title="Editar carga" aria-label="Editar carga"><i class="fas fa-pen" style="color:#ef6c00;"></i></button>
                <button type="button" class="btn-table-action" onclick="eliminarCargaParcial(${argJs(c.Id_Carga_Parcial)})" title="Eliminar carga" aria-label="Eliminar carga"><i class="fas fa-trash" style="color:#c62828;"></i></button>`;
            return `
                <tr>
                    <td data-label="Fecha">${escapeHtml(fechaSeguimiento(c.Fecha))}</td>
                    <td data-label="PT">${kgTexto(pt)}${detallePT ? `<br><small class="seg-detalle">${detallePT}</small>` : ''}</td>
                    <td data-label="Descartes">${kgTexto(desc)}</td>
                    <td data-label="Procesado">${kgTexto(pt + desc)}</td>
                    <td class="td-acciones">${acciones}</td>
                </tr>
                ${c.Observaciones ? `<tr class="seg-obs"><td colspan="5">${escapeHtml(c.Observaciones)}</td></tr>` : ''}`;
        }).join('');

        cuerpo = `
            <div class="seg-avance">
                <div class="seg-avance-cab">
                    <span>Avance del proceso</span>
                    <b>${pctTexto(r.avance)}</b>
                </div>
                <div class="seg-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${(r.avance || 0).toFixed(1)}" aria-label="Avance del proceso">
                    <span style="width:${anchoAvance.toFixed(1)}%"></span>
                </div>
                <span class="seg-sub">${kgTexto(r.procesados)} procesados de ${kgTexto(r.kgMP)}</span>
            </div>

            <div class="seg-kpis">
                <div class="seg-kpi">
                    <span class="seg-kpi-label">Kg procesados</span>
                    <span class="seg-kpi-valor">${formatNumeroAR(r.procesados, 0)}</span>
                    <span class="seg-sub">PT ${formatNumeroAR(r.pt, 0)} · Descartes ${formatNumeroAR(r.desc, 0)}</span>
                </div>
                <div class="seg-kpi">
                    <span class="seg-kpi-label">Merma solicitada</span>
                    <span class="seg-kpi-valor">${pctTexto(r.mermaPedida)}</span>
                    <span class="seg-sub">Objetivo del pedido</span>
                </div>
                <div class="seg-kpi">
                    <span class="seg-kpi-label">Merma acumulada</span>
                    <span class="seg-kpi-valor">${formatNumeroAR(r.desc, 0)} kg</span>
                    <span class="seg-sub">${pctTexto(r.mermaAcumulada)} de la masa total</span>
                </div>
                <div class="seg-kpi">
                    <span class="seg-kpi-label">Merma proyectada</span>
                    <span class="seg-kpi-valor">${pctTexto(r.proyectada)}</span>
                    ${mermaEstado}
                </div>
            </div>

            <div class="seg-listas">
                <div class="seg-lista">
                    <h5>PT por calibre</h5>
                    ${filasPT}
                </div>
                <div class="seg-lista">
                    <h5>Descartes por tipo</h5>
                    ${filasDesc}
                </div>
            </div>
            ${notaProyeccion}

            <h5 class="seg-titulo-tabla">Cargas parciales (${r.cargas.length})</h5>
            <div class="table-responsive">
                <table class="data-table seg-tabla">
                    <thead><tr><th>Fecha</th><th>PT</th><th>Descartes</th><th>Procesado</th><th></th></tr></thead>
                    <tbody>${filasTabla}</tbody>
                </table>
            </div>`;
    } else {
        cuerpo = '<p class="ped-vacio">Todavía no hay cargas parciales. Cargá el primer parte de la planta con "Nueva carga parcial".</p>';
    }

    const formularioAbierto = seguimientoFormularioDe === pedido.Id_Pedido && !r.finalizado;
    const acciones = r.finalizado
        ? `<button type="button" class="ped-boton" onclick="cambiarEstadoProcesoPedido(${argJs(pedido.Id_Pedido)}, '')"><i class="fas fa-rotate-left"></i> Reabrir proceso</button>`
        : `${formularioAbierto || cierreAbiertoDe === pedido.Id_Pedido ? '' : `<button type="button" class="ped-boton ped-boton-principal" onclick="abrirFormularioCarga(${argJs(pedido.Id_Pedido)})"><i class="fas fa-plus"></i> Nueva carga parcial</button>`}
           ${r.cargas.length && cierreAbiertoDe !== pedido.Id_Pedido ? `<button type="button" class="ped-boton" onclick="abrirCierreProceso(${argJs(pedido.Id_Pedido)})"><i class="fas fa-flag-checkered"></i> Finalizar proceso</button>` : ''}`;

    caja.innerHTML = `
        <div class="ped-panel ped-panel-seguimiento">
            <div class="ped-panel-cab">
                <span class="ped-panel-titulo"><i class="fas fa-chart-line"></i> Seguimiento</span>
                ${estado}
            </div>
            ${cuerpo}
            ${formularioAbierto ? formularioCargaHtml(pedido) : ''}
            ${cierreAbiertoDe === pedido.Id_Pedido && !r.finalizado ? cierreProcesoHtml(pedido, r) : ''}
            <div class="ped-acciones">${acciones}</div>
        </div>`;
}

// -----------------------------------------------------------------------------
// 4. FORMULARIO DE CARGA PARCIAL (adentro del panel)
// -----------------------------------------------------------------------------
// Lo ya cargado en el proceso, por calibre y por descarte (sin la carga `excluir`).
function yaCargadoProceso(idPedido, excluir) {
    const pt = {}, desc = {};
    TIPOS_DESCARTE.forEach(t => { desc[t.campo] = 0; });
    cargasDelPedidoProceso(idPedido).filter(c => c.Id_Carga_Parcial !== excluir).forEach(c => {
        const cal = calibresDeCarga(c);
        Object.keys(cal).forEach(k => { pt[k] = (pt[k] || 0) + numeroCarga(cal[k]); });
        TIPOS_DESCARTE.forEach(t => { desc[t.campo] += numeroCarga(c[t.campo]); });
    });
    return { pt, desc };
}

// El modo acumulado aplica a una carga NUEVA de un proceso que ya tiene cargas
// (al editar se corrige el parcial tal cual quedó guardado).
function usaModoAcumulado(idPedido) {
    return !cargaEnEdicion && cargasDelPedidoProceso(idPedido).length > 0 && modoCargaGuardado() === 'acumulado';
}

function formularioCargaHtml(pedido) {
    const c = cargaEnEdicion;
    const cal = c ? calibresDeCarga(c) : {};
    const pedidos = calibresDelPedidoSeguimiento(pedido);
    const calibres = pedidos.slice();
    Object.keys(cal).forEach(k => { if (!calibres.includes(k)) calibres.push(k); });
    // Los calibres no pedidos que ya salieron en cargas anteriores también van.
    const previo = yaCargadoProceso(pedido.Id_Pedido, c ? c.Id_Carga_Parcial : null);
    Object.keys(previo.pt).forEach(k => { if (previo.pt[k] && !calibres.includes(k)) calibres.push(k); });
    const conModo = !c && cargasDelPedidoProceso(pedido.Id_Pedido).length > 0;
    const acumulado = conModo && modoCargaGuardado() === 'acumulado';
    const valor = v => (v === undefined || v === null || v === '' || numeroCarga(v) === 0) ? '' : valorPlanoParaEditar(v);
    const campoKg = (id, etiqueta, v, tipo, clave) => `
        <div class="form-group"><label for="${id}">${escapeHtml(etiqueta)}</label>
            <input type="text" inputmode="decimal" class="campo-numero-ar seg-kg" id="${id}" value="${escapeHtml(valor(v))}" placeholder="0"
                   data-tipo="${tipo}" data-clave="${escapeHtml(clave)}" oninput="actualizarVistaAcumulado(${argJs(pedido.Id_Pedido)})">
            <small class="seg-acum" id="${id}-acum"></small></div>`;
    const selectorModo = conModo ? `
            <div class="form-group seg-modo">
                <label>¿Qué te pasó la planta?</label>
                <div class="cal-vista-toggle">
                    <button type="button" class="${acumulado ? 'activo' : ''}" onclick="cambiarModoCarga('acumulado', ${argJs(pedido.Id_Pedido)})">El acumulado total</button>
                    <button type="button" class="${acumulado ? '' : 'activo'}" onclick="cambiarModoCarga('parcial', ${argJs(pedido.Id_Pedido)})">Solo lo de este parte</button>
                </div>
                <small class="seg-sub" id="seg-modo-ayuda">${acumulado
                    ? 'Escribí el total que lleva el proceso: la app resta lo ya cargado y guarda la diferencia. Lo que dejes vacío queda igual que antes.'
                    : 'Escribí solo los kilos de este parte.'}</small>
            </div>` : '';
    // Calibres del grano que la carga todavía no tiene: se pueden sumar aunque no estén en el pedido
    const extras = calibresDelGranoSeguimiento().filter(k => !calibres.includes(k));

    return `
        <form class="seg-form" onsubmit="guardarCargaDesdeFormulario(event, ${argJs(pedido.Id_Pedido)})">
            <h5>${c ? 'Editar carga parcial' : 'Nueva carga parcial'}</h5>
            <div class="form-group-row">
                <div class="form-group"><label for="seg-fecha">Fecha del parte *</label>
                    <input type="date" id="seg-fecha" value="${escapeHtml(c ? c.Fecha : hoyLocalISO())}" required></div>
            </div>
            ${selectorModo}
            <span class="seg-form-sub">Producto terminado (kg)</span>
            <div class="seg-form-grilla" id="seg-pt-grilla">
                ${calibres.map((k, i) => campoKg('seg-pt-' + i, etiquetaPTCarga(k, pedidos), cal[k], 'pt', k)).join('')}
            </div>
            ${extras.length ? `
            <div class="form-group seg-agregar-calibre">
                <label for="seg-calibre-extra">¿Salió un calibre que no estaba en el pedido?</label>
                <select id="seg-calibre-extra" onchange="agregarCalibreCarga(this, ${argJs(pedido.Id_Pedido)})">
                    <option value="">+ Agregar calibre no pedido</option>
                    ${extras.map(k => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join('')}
                </select>
            </div>` : ''}
            <span class="seg-form-sub">Descartes (kg)</span>
            <div class="seg-form-grilla">
                ${TIPOS_DESCARTE.map(t => campoKg('seg-' + t.campo, t.nombre, c ? c[t.campo] : '', 'desc', t.campo)).join('')}
            </div>
            <div class="form-group"><label for="seg-observaciones">Observaciones</label>
                <textarea id="seg-observaciones" rows="2" placeholder="Opcional">${escapeHtml(c ? c.Observaciones : '')}</textarea></div>
            <div class="ped-acciones">
                <button type="submit" id="btn-guardar-carga" class="ped-boton ped-boton-principal"><i class="fas fa-check"></i> ${c ? 'Guardar cambios' : 'Guardar carga'}</button>
                <button type="button" class="ped-boton" onclick="cerrarFormularioCarga()">Cancelar</button>
            </div>
            <input type="hidden" id="seg-calibres" value="${escapeHtml(JSON.stringify(calibres))}">
        </form>`;
}

function cambiarModoCarga(modo, idPedido) {
    try { localStorage.setItem(CLAVE_MODO_CARGA, modo); } catch (e) { /* sin localStorage: vale solo ahora */ }
    const caja = document.querySelector('.seg-modo');
    if (caja) {
        caja.querySelectorAll('button').forEach((b, i) => b.classList.toggle('activo', (i === 0) === (modo === 'acumulado')));
        document.getElementById('seg-modo-ayuda').textContent = modo === 'acumulado'
            ? 'Escribí el total que lleva el proceso: la app resta lo ya cargado y guarda la diferencia. Lo que dejes vacío queda igual que antes.'
            : 'Escribí solo los kilos de este parte.';
    }
    actualizarVistaAcumulado(idPedido);
}

// Debajo de cada campo: cuánto había y cuánto suma este parte. Sin repintar,
// para no perder lo que se está escribiendo.
function actualizarVistaAcumulado(idPedido) {
    const acumulado = usaModoAcumulado(idPedido);
    const previo = yaCargadoProceso(idPedido, null);
    document.querySelectorAll('.seg-form .seg-kg[data-clave]').forEach(input => {
        const nota = document.getElementById(input.id + '-acum');
        if (!nota) return;
        nota.classList.remove('seg-acum-mal');
        if (!acumulado) { nota.textContent = ''; return; }
        const antes = (input.dataset.tipo === 'pt' ? previo.pt : previo.desc)[input.dataset.clave] || 0;
        const escrito = input.value.trim();
        if (!escrito) { nota.textContent = `Ya cargado: ${formatNumeroAR(antes, 0)}`; return; }
        const delta = parseNumeroAR(escrito) - antes;
        nota.textContent = `Ya cargado ${formatNumeroAR(antes, 0)} → este parte ${formatNumeroAR(delta, 0)}`;
        if (delta < 0) nota.classList.add('seg-acum-mal');
    });
}

function calibresDelGranoSeguimiento() {
    return (typeof calibresDelGranoActual === 'function') ? calibresDelGranoActual() : [];
}

function etiquetaPTCarga(calibre, pedidos) {
    if (calibre === 'PT') return 'PT';
    return 'PT ' + calibre + (pedidos.includes(calibre) ? '' : ' (no pedido)');
}

// Suma el campo del calibre elegido sin repintar el formulario (lo ya escrito no se pierde).
function agregarCalibreCarga(select, idPedido) {
    const calibre = select.value;
    if (!calibre) return;
    const oculto = document.getElementById('seg-calibres');
    const calibres = JSON.parse(oculto.value || '[]');
    if (!calibres.includes(calibre)) {
        const i = calibres.length;
        calibres.push(calibre);
        oculto.value = JSON.stringify(calibres);
        const pedido = (typeof pedidosProceso !== 'undefined') ? pedidosProceso.find(p => p.Id_Pedido === idPedido) : null;
        const pedidos = pedido ? calibresDelPedidoSeguimiento(pedido) : [];
        document.getElementById('seg-pt-grilla').insertAdjacentHTML('beforeend', `
            <div class="form-group"><label for="seg-pt-${i}">${escapeHtml(etiquetaPTCarga(calibre, pedidos))}</label>
                <input type="text" inputmode="decimal" class="campo-numero-ar seg-kg" id="seg-pt-${i}" value="" placeholder="0"
                       data-tipo="pt" data-clave="${escapeHtml(calibre)}" oninput="actualizarVistaAcumulado(${argJs(idPedido)})">
                <small class="seg-acum" id="seg-pt-${i}-acum"></small></div>`);
        actualizarVistaAcumulado(idPedido);
        document.getElementById('seg-pt-' + i).focus();
    }
    select.querySelector(`option[value="${CSS.escape(calibre)}"]`)?.remove();
    select.value = '';
    if (select.options.length <= 1) select.closest('.seg-agregar-calibre').remove();
}

function repintarSeguimiento() {
    if (typeof filtrarYRenderizarCalidad === 'function') filtrarYRenderizarCalidad();
}

function abrirFormularioCarga(idPedido) {
    seguimientoFormularioDe = idPedido;
    cargaEnEdicion = null;
    idCargaNueva = 'CPA-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    cierreAbiertoDe = null;
    repintarSeguimiento();
    setTimeout(() => {
        actualizarVistaAcumulado(idPedido);
        const f = document.getElementById('seg-fecha');
        if (f) f.closest('form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
}

function cerrarFormularioCarga() {
    seguimientoFormularioDe = null;
    cargaEnEdicion = null;
    idCargaNueva = null;
    repintarSeguimiento();
}

function editarCargaParcial(idCarga) {
    const carga = cargasSeguimiento.find(c => c.Id_Carga_Parcial === idCarga);
    if (!carga) return;
    seguimientoFormularioDe = carga.Id_Pedido;
    cargaEnEdicion = carga;
    repintarSeguimiento();
    setTimeout(() => {
        const f = document.getElementById('seg-fecha');
        if (f) f.closest('form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
}

async function guardarCargaDesdeFormulario(evento, idPedido) {
    if (evento) evento.preventDefault();
    const calibres = JSON.parse(document.getElementById('seg-calibres').value || '[]');
    const ptCalibres = {};
    const pedido = (typeof pedidosProceso !== 'undefined') ? pedidosProceso.find(p => p.Id_Pedido === idPedido) : null;
    const pedidos = pedido ? calibresDelPedidoSeguimiento(pedido) : [];
    // Modo acumulado: lo escrito es el total del proceso; se guarda la
    // diferencia con lo ya cargado. Vacío = sin cambios. Menos que lo ya
    // cargado no puede ser: es un error de tipeo o una carga de más.
    const acumulado = usaModoAcumulado(idPedido);
    const previo = yaCargadoProceso(idPedido, null);
    const menores = [];
    const kgDe = (input, antes, nombre) => {
        if (!acumulado) return parseNumeroAR(input.value);
        if (!input.value.trim()) return 0;
        const delta = parseNumeroAR(input.value) - antes;
        if (delta < 0) menores.push(`${nombre}: escribiste ${formatNumeroAR(parseNumeroAR(input.value), 0)} y ya hay ${formatNumeroAR(antes, 0)} cargados`);
        return delta;
    };
    calibres.forEach((k, i) => {
        const kg = kgDe(document.getElementById('seg-pt-' + i), previo.pt[k] || 0, 'PT ' + k);
        // Un calibre no pedido que se agregó y quedó vacío no se guarda
        if (kg || pedidos.includes(k)) ptCalibres[k] = kg;
    });
    const descartes = {};
    TIPOS_DESCARTE.forEach(t => { descartes[t.campo] = kgDe(document.getElementById('seg-' + t.campo), previo.desc[t.campo] || 0, t.nombre); });
    if (menores.length) {
        alert('El acumulado no puede ser menor que lo ya cargado:\n\n' + menores.join('\n') +
            '\n\nSi lo que te pasó la planta es solo lo de este parte, elegí "Solo lo de este parte".');
        return;
    }

    const carga = {
        Id_Carga_Parcial: cargaEnEdicion ? cargaEnEdicion.Id_Carga_Parcial : idCargaNueva,
        Id_Pedido: idPedido,
        Fecha: document.getElementById('seg-fecha').value,
        PT_Calibres: JSON.stringify(ptCalibres),
        Observaciones: document.getElementById('seg-observaciones').value.trim(),
        usuario_registro: (typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''
    };
    TIPOS_DESCARTE.forEach(t => { carga[t.campo] = String(descartes[t.campo]); });
    carga.PT_Total = String(Object.values(ptCalibres).reduce((s, v) => s + v, 0));

    const total = numeroCarga(carga.PT_Total) + TIPOS_DESCARTE.reduce((s, t) => s + numeroCarga(carga[t.campo]), 0);
    if (!carga.Fecha) { alert('Falta la fecha del parte.'); return; }
    if (total <= 0) {
        alert(acumulado ? 'El acumulado es igual a lo ya cargado: no hay kilos nuevos para guardar.'
            : 'La carga no tiene kilos: completá el PT o algún descarte.');
        return;
    }
    if (!navigator.onLine) {
        alert('Sin conexión no se puede guardar la carga. Probá de nuevo cuando vuelva la señal; lo cargado queda en pantalla.');
        return;
    }

    const boton = document.getElementById('btn-guardar-carga');
    const textoOriginal = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
    const esNueva = !cargaEnEdicion;
    try {
        const resultado = await enviarAlBackend(Object.assign({
            _accion: esNueva ? 'guardar_carga_parcial' : 'actualizar_carga_parcial'
        }, carga));
        if (!resultado || !resultado.confirmado) {
            alert('No se pudo confirmar que la carga se guardó. Tocá "Guardar" de nuevo: no se duplica.');
            return;
        }
        cargasSeguimiento = cargasSeguimiento.filter(c => c.Id_Carga_Parcial !== carga.Id_Carga_Parcial).concat([carga]);
        if (typeof guardarHistorialLocal === 'function') guardarHistorialLocal(SEGUIMIENTO_COPIA_LOCAL, cargasSeguimiento);
        seguimientoFormularioDe = null;
        cargaEnEdicion = null;
        idCargaNueva = null;
        repintarSeguimiento();
        if (typeof avisoCorreo === 'function') avisoCorreo(esNueva ? 'Carga parcial guardada.' : 'Carga parcial actualizada.', 'ok');
    } catch (error) {
        console.error('No se pudo guardar la carga parcial:', error);
        alert('No se pudo guardar la carga: ' + (error.message || 'error desconocido'));
    } finally {
        if (boton.isConnected) { boton.disabled = false; boton.innerHTML = textoOriginal; }
    }
}

async function eliminarCargaParcial(idCarga) {
    const carga = cargasSeguimiento.find(c => c.Id_Carga_Parcial === idCarga);
    if (!carga) return;
    if (!confirm('¿Eliminar la carga parcial del ' + (carga.Fecha || '') + '?')) return;
    if (!navigator.onLine) { alert('Sin conexión no se puede eliminar la carga.'); return; }
    try {
        const resultado = await enviarAlBackend({ _accion: 'eliminar_carga_parcial', Id_Carga_Parcial: idCarga });
        if (!resultado || !resultado.confirmado) { alert('No se pudo confirmar que la carga se eliminó. Probá de nuevo.'); return; }
        cargasSeguimiento = cargasSeguimiento.filter(c => c.Id_Carga_Parcial !== idCarga);
        if (typeof guardarHistorialLocal === 'function') guardarHistorialLocal(SEGUIMIENTO_COPIA_LOCAL, cargasSeguimiento);
        repintarSeguimiento();
    } catch (error) {
        alert('No se pudo eliminar la carga: ' + (error.message || 'error desconocido'));
    }
}

// --- 6. CIERRE: fecha elegible y control del 100 % ---
function abrirCierreProceso(idPedido) {
    cierreAbiertoDe = idPedido;
    seguimientoFormularioDe = null;
    cargaEnEdicion = null;
    repintarSeguimiento();
    setTimeout(() => {
        const caja = document.querySelector('.seg-cierre');
        if (caja) caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
}

function cerrarCierreProceso() {
    cierreAbiertoDe = null;
    repintarSeguimiento();
}

function cierreProcesoHtml(pedido, r) {
    const ctl = controlCierre(r);
    const resumen = `
        <div class="seg-cierre-resumen">
            <span>Procesado: <b>${kgTexto(r.procesados)}</b> de ${kgTexto(r.kgMP)} (${pctTexto(r.avance)})</span>
            <span>Merma final: <b>${pctTexto(r.proyectada)}</b> · pedida ${pctTexto(r.mermaPedida)}</span>
        </div>`;
    if (!ctl.ok) {
        const falta = ctl.diferencia > 0;
        return `
        <div class="seg-form seg-cierre">
            <h5><i class="fas fa-flag-checkered"></i> Finalizar proceso</h5>
            ${resumen}
            <p class="seg-estado seg-estado-mal"><i class="fas fa-triangle-exclamation"></i>
                No se puede cerrar: el avance tiene que dar 100 %.
                ${falta ? `Faltan <b>${kgTexto(ctl.diferencia)}</b> por cargar.` : `Hay <b>${kgTexto(-ctl.diferencia)}</b> cargados de más.`}</p>
            <p class="seg-sub">${falta
                ? 'Revisá si falta algún parte de la planta.'
                : 'Revisá si una carga quedó sumada de más (por ejemplo, un acumulado cargado como parcial) o si cambiaron los kg del pedido.'}</p>
            <div class="ped-acciones"><button type="button" class="ped-boton" onclick="cerrarCierreProceso()">Volver</button></div>
        </div>`;
    }
    return `
        <div class="seg-form seg-cierre">
            <h5><i class="fas fa-flag-checkered"></i> Finalizar proceso</h5>
            ${resumen}
            <div class="form-group-row">
                <div class="form-group"><label for="seg-fecha-cierre">Fecha de cierre *</label>
                    <input type="date" id="seg-fecha-cierre" value="${escapeHtml(hoyLocalISO())}" max="${escapeHtml(hoyLocalISO())}" required></div>
            </div>
            <p class="seg-sub">Ponela del día en que terminó el proceso en la planta. No se van a poder agregar cargas hasta reabrirlo.</p>
            <div class="ped-acciones">
                <button type="button" class="ped-boton ped-boton-principal" onclick="cambiarEstadoProcesoPedido(${argJs(pedido.Id_Pedido)}, 'Finalizado')"><i class="fas fa-check"></i> Finalizar</button>
                <button type="button" class="ped-boton" onclick="cerrarCierreProceso()">Cancelar</button>
            </div>
        </div>`;
}

// estado: 'Finalizado' cierra el proceso; '' lo reabre.
async function cambiarEstadoProcesoPedido(idPedido, estado) {
    const pedido = (typeof pedidosProceso !== 'undefined') ? pedidosProceso.find(p => p.Id_Pedido === idPedido) : null;
    if (!pedido) return;
    let fechaCierre = '';
    if (estado === 'Finalizado') {
        if (!controlCierre(resumenSeguimiento(pedido)).ok) { abrirCierreProceso(idPedido); return; }
        const campo = document.getElementById('seg-fecha-cierre');
        fechaCierre = campo ? campo.value : hoyLocalISO();
        if (!fechaCierre) { alert('Poné la fecha de cierre.'); return; }
        if (fechaCierre > hoyLocalISO()) { alert('La fecha de cierre no puede ser posterior a hoy.'); return; }
    } else if (!confirm('¿Reabrir el proceso ' + (pedido.N_Proceso || '') + ' para cargar o corregir datos?')) {
        return;
    }
    if (!navigator.onLine) { alert('Sin conexión no se puede cambiar el estado del proceso.'); return; }
    try {
        const resultado = await enviarAlBackend({ _accion: 'estado_proceso_pedido', Id_Pedido: idPedido, Estado_Proceso: estado, Fecha_Finalizado: fechaCierre });
        if (!resultado || !resultado.confirmado) { alert('No se pudo confirmar el cambio. Probá de nuevo.'); return; }
        const resp = resultado.respuesta || {};
        pedido.Estado_Proceso = estado;
        pedido.Fecha_Finalizado = resp.Fecha_Finalizado !== undefined ? resp.Fecha_Finalizado : (estado ? fechaCierre : '');
        cierreAbiertoDe = null;
        if (typeof guardarHistorialLocal === 'function' && typeof PEDIDOS_COPIA_LOCAL !== 'undefined') {
            guardarHistorialLocal(PEDIDOS_COPIA_LOCAL, pedidosProceso);
        }
        seguimientoFormularioDe = null;
        repintarSeguimiento();
    } catch (error) {
        alert('No se pudo cambiar el estado del proceso: ' + (error.message || 'error desconocido'));
    }
}
