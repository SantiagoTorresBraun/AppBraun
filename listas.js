// =============================================================================
//  LISTAS COMPARTIDAS — desplegables que va armando la gente
// -----------------------------------------------------------------------------
//  Campañas, cultivos, variedades... Lo que un agrónomo agrega desde su celular
//  lo ven todos (hoja "Listas" del Sheet, 10_listas.gs). Las listas viejas de
//  ENUMS (app.js) quedan solo en cada celular; las que tienen que ser de todos
//  se van pasando acá de a una.
//
//  Listas dependientes: una opción puede colgar de otra (Padre). La variedad
//  "Norteño" cuelga del cultivo "Garbanzo": al elegir Garbanzo, el desplegable
//  de variedades muestra solo las de garbanzo.
//
//  Sin señal también se puede agregar: queda en el celular como pendiente y
//  sube sola cuando vuelve la conexión (mismo criterio que contratos y campos
//  en produccion-informes.js).
//
//  Uso desde un formulario:
//    poblarSelectLista(select, 'variedad', 'Garbanzo', valorActual)
//    <select onchange="cambioSelectLista(this, 'variedad', 'Garbanzo', 'variedad')">
// =============================================================================

const CLAVE_LISTAS = 'braun_listas_v1';
const OPCION_AGREGAR = '__agregar__';

// De fábrica: con esto arranca un celular nuevo aunque no tenga señal. La
// gente agrega el resto desde la app.
const LISTAS_BASE = [
    { Lista: 'campania', Padre: '', Valor: '26-27' },
    { Lista: 'campania', Padre: '', Valor: '27-28' },
    { Lista: 'cultivo', Padre: '', Valor: 'Garbanzo' },
    { Lista: 'cultivo', Padre: '', Valor: 'Poroto Mung' },
    // Para el antecesor de la gira previa y los seguimientos de Pablo con
    // otros clientes (reunión 30/12/2026).
    { Lista: 'cultivo', Padre: '', Valor: 'Soja' },
    { Lista: 'cultivo', Padre: '', Valor: 'Maíz' },
    { Lista: 'cultivo', Padre: '', Valor: 'Trigo' },
    { Lista: 'cultivo', Padre: '', Valor: 'Girasol' },
    { Lista: 'cultivo', Padre: '', Valor: 'Sorgo' },
    { Lista: 'variedad', Padre: 'Garbanzo', Valor: 'Norteño' },
    { Lista: 'variedad', Padre: 'Garbanzo', Valor: 'Kiara' },
    { Lista: 'variedad', Padre: 'Garbanzo', Valor: 'Kabuli' },
    { Lista: 'cliente', Padre: '', Valor: 'CAP. CORTES' }
];

function _igualLista(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function leerListasLocal() {
    try {
        const g = JSON.parse(localStorage.getItem(CLAVE_LISTAS) || '{}');
        return {
            opciones: Array.isArray(g.opciones) ? g.opciones : [],
            pendientes: Array.isArray(g.pendientes) ? g.pendientes : []
        };
    } catch (e) { return { opciones: [], pendientes: [] }; }
}

function guardarListasLocal(l) {
    try { localStorage.setItem(CLAVE_LISTAS, JSON.stringify(l)); }
    catch (e) { console.error('[listas] No se pudo guardar en el celular:', e); }
}

// Las opciones de una lista (de un padre, si es dependiente), sin repetidas:
// primero las de fábrica, después las que agregó la gente, en el orden en que
// se agregaron. Las campañas van de la más nueva a la más vieja.
function opcionesLista(lista, padre) {
    const l = leerListasLocal();
    const out = [];
    LISTAS_BASE.concat(l.opciones, l.pendientes).forEach(o => {
        if (!_igualLista(o.Lista, lista) || !_igualLista(o.Padre, padre || '')) return;
        const v = String(o.Valor || '').trim();
        if (v && !out.some(x => _igualLista(x, v))) out.push(v);
    });
    if (lista === 'campania') out.sort((a, b) => b.localeCompare(a, 'es', { numeric: true }));
    return out;
}

// Agrega una opción (devuelve el valor tal como quedó, o '' si no había nada).
// Si ya estaba con otras mayúsculas, devuelve la que estaba: no se duplica.
function agregarOpcionLista(lista, valor, padre) {
    const v = String(valor || '').trim().slice(0, 60);
    if (!v) return '';
    const existente = opcionesLista(lista, padre).find(x => _igualLista(x, v));
    if (existente) return existente;
    const l = leerListasLocal();
    l.pendientes.push({
        Lista: lista, Padre: padre || '', Valor: v,
        usuario_registro: (typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''
    });
    guardarListasLocal(l);
    sincronizarListas();
    return v;
}

// Sube las pendientes de a una. Si el servidor rechaza una (vacía, muy larga),
// se descarta: reintentarla no la va a arreglar.
let _subiendoListas = false;
async function sincronizarListas() {
    if (_subiendoListas || !navigator.onLine || typeof enviarAlBackend !== 'function') return;
    _subiendoListas = true;
    try {
        for (const p of leerListasLocal().pendientes.slice()) {
            let subio = false;
            try {
                const r = await enviarAlBackend(Object.assign({ _accion: 'agregar_opcion_lista' }, p));
                subio = !!(r && r.confirmado);
            } catch (err) {
                if (err && err.rechazadoPorBackend) {
                    console.warn('[listas] El servidor rechazó la opción "' + p.Valor + '":', err.message);
                    _sacarPendiente(p, false);
                } else console.error('[listas] No se pudo subir la opción:', err);
                continue;
            }
            if (subio) _sacarPendiente(p, true);
        }
    } finally { _subiendoListas = false; }
}

function _sacarPendiente(p, pasarAOpciones) {
    const l = leerListasLocal();
    l.pendientes = l.pendientes.filter(x => !(_igualLista(x.Lista, p.Lista) && _igualLista(x.Padre, p.Padre) && _igualLista(x.Valor, p.Valor)));
    if (pasarAOpciones) l.opciones.push({ Lista: p.Lista, Padre: p.Padre || '', Valor: p.Valor });
    guardarListasLocal(l);
}

// Trae lo que agregaron los demás. Lo pendiente del celular no se toca.
function cargarListasDesdeGoogle() {
    if (!navigator.onLine || typeof WEB_APP_URL === 'undefined' || WEB_APP_URL.includes('AQUÍ_VA')) return Promise.resolve();
    return fetch(urlBackend('read_listas'))
        .then(res => res.json())
        .then(data => {
            if (!data || !Array.isArray(data.opciones)) {
                console.warn('[listas] El servidor devolvió algo que no son listas; se conserva lo que había.');
                return;
            }
            const l = leerListasLocal();
            l.opciones = data.opciones.map(o => ({ Lista: o.Lista, Padre: o.Padre || '', Valor: o.Valor }));
            guardarListasLocal(l);
        })
        .catch(err => console.error('[listas] Error cargando las listas:', err))
        .then(sincronizarListas);
}

// Llena un <select>: "Elegí…", las opciones y al final "➕ Agregar…".
// Un valor guardado que no está en la lista (de antes, o de otro padre) se
// muestra igual para no perderlo.
function poblarSelectLista(select, lista, padre, valor, opciones) {
    if (!select) return;
    const cfg = Object.assign({ vacio: 'Elegí…', sinPadre: '' }, opciones || {});
    const dependeDeAlgo = padre !== undefined && padre !== null;
    if (dependeDeAlgo && !padre) {
        // Lista dependiente sin padre elegido: no hay nada para mostrar todavía.
        select.innerHTML = `<option value="">${_escLista(cfg.sinPadre || cfg.vacio)}</option>`;
        select.disabled = true;
        return;
    }
    select.disabled = false;
    const valores = opcionesLista(lista, padre);
    if (valor && !valores.some(x => _igualLista(x, valor))) valores.push(valor);
    select.innerHTML = `<option value="">${_escLista(cfg.vacio)}</option>` +
        valores.map(v => `<option value="${_escLista(v)}">${_escLista(v)}</option>`).join('') +
        `<option value="${OPCION_AGREGAR}">➕ Agregar…</option>`;
    const elegido = valores.find(x => _igualLista(x, valor));
    select.value = elegido || '';
    select.dataset.anterior = select.value;
}

// Para el onchange del select. Si eligió "➕ Agregar…", pide el nombre, lo
// agrega a la lista y lo deja elegido. Devuelve true si cambió el valor.
function cambioSelectLista(select, lista, padre, etiqueta) {
    if (select.value !== OPCION_AGREGAR) {
        const cambio = select.value !== select.dataset.anterior;
        select.dataset.anterior = select.value;
        return cambio;
    }
    const previo = select.dataset.anterior || '';
    const texto = prompt('Nueva ' + (etiqueta || 'opción') + (padre ? ' de ' + padre : '') + ':');
    const nuevo = agregarOpcionLista(lista, texto, padre);
    poblarSelectLista(select, lista, padre, nuevo || previo);
    return select.value !== previo;
}

function _escLista(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

window.addEventListener('online', () => { cargarListasDesdeGoogle(); });
// Al abrir la app se trae lo que agregaron los demás (una lectura liviana).
window.addEventListener('load', () => { cargarListasDesdeGoogle(); });
