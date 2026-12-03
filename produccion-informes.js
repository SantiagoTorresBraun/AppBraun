// =========================================================================
// PRODUCCIÓN → SUBMÓDULO "INFORMES DE CAMPO"
// -------------------------------------------------------------------------
// Qué resuelve: hoy el equipo de producción escribe a mano, en el celular y a
// pleno sol, mensajes de 40 líneas en un grupo de WhatsApp (siembra, conteo de
// nacimiento, estadios). Este submódulo los arma solo, a partir de datos que
// además quedan GUARDADOS Y ESTRUCTURADOS — que es lo que WhatsApp nunca va a
// poder dar: la evolución de un lote a lo largo de la campaña.
//
// Se recorre como carpetas, igual que Flujo de Masa en Calidad:
//
//   Contrato de producción  →  Campo (Establecimiento, con sus lotes)  →  Informes
//
// Contratos y campos los crea el operario desde el celular. Cada informe es de
// una ETAPA (las de Pablo: Siembra, Emergencia, Etapas posteriores y Secado,
// más Gira previa y Envío de semilla) y puede ser de todo el campo o por lote.
//
// El otro submódulo (produccion.js, "Muestreo de Campo") NO se toca: es otro
// modelo de trabajo, el de monitoreo punto por punto con GPS.
//
// Diseño: DISEÑO_INFORMES_CAMPO.md (carpetas y etapas) y
// DOCUMENTACION_PRODUCCION_V2.md (media, offline y límites).
//
// DOS DECISIONES QUE NO SON DETALLE:
//
//   1. La media se guarda como Blob en un store APARTE ("informes_media"),
//      nunca como base64 adentro del informe. Base64 infla 33% y obliga a
//      tener el archivo entero como string de JavaScript: una foto aguanta,
//      un video de 60 MB tira abajo el navegador. Y al estar en otro store,
//      listar los informes no carga ni un byte de video.
//
//   2. El informe (texto) y la media se sincronizan por separado. El texto son
//      2 KB y sube aunque haya una sola barra de señal. Si se mandara todo
//      junto, una foto que falla haría fallar el informe entero — que es
//      exactamente lo que le pasa hoy al submódulo de Muestreo.
//
// Reutiliza de app.js: db, WEB_APP_URL, enviarAlBackend, urlBackend,
// cambiarVista, ENUMS, parseNumeroUsuario, escapeHtml, hoyLocalISO,
// obtenerSesion, usuarioRegistroActual. De auth.js: obtenerUsuariosApp.
// =========================================================================

// ---------------------------------------------------------------------------
// 1. CATÁLOGOS
// ---------------------------------------------------------------------------

// Estados fenológicos de las legumbres (garbanzo, poroto mung).
const ESTADIOS = ['VE', 'VC', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10', 'V11', 'V12', 'Vn',
                  'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8'];

// Las etapas en las que se va a campo. Siembra, Emergencia, Etapas posteriores
// y Secado son las del Word de Pablo ("App monitoreo.docx"); Gira previa y
// Envío de semilla quedaron de la v1. Cada una pide campos DISTINTOS: ese es
// todo el secreto de que el formulario sea simple.
//   camposLote → se miden una vez por lote (o una sola vez si es de todo el campo)
//   bloques    → se cuentan una vez para todo el informe
const TIPOS_INFORME = [
    {
        id: 'gira', label: 'Gira previa', emoji: '🔎', extra: true,
        titulo: 'Gira de recorrida — lotes a sembrar',
        camposLote: ['humedad', 'nota'],
        bloques: ['condicion', 'malezas', 'observaciones', 'acciones']
    },
    {
        id: 'semilla', label: 'Envío de semilla', emoji: '🚛', extra: true,
        titulo: 'Envío de semilla',
        camposLote: ['kg', 'nota'],
        bloques: ['semilla', 'observaciones', 'acciones']
    },
    {
        id: 'siembra', label: 'Siembra', emoji: '🌱',
        titulo: '1ª etapa — Siembra',
        camposLote: ['humedad', 'prof_cm', 'sem_m'],
        bloques: ['inoculado', 'plagas', 'malezas', 'acciones']
    },
    {
        id: 'emergencia', label: 'Emergencia', emoji: '📏',
        titulo: '2ª etapa — Emergencia',
        camposLote: ['estadio', 'poblacion'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'acciones']
    },
    {
        id: 'posteriores', label: 'Etapas posteriores', emoji: '🌾',
        titulo: 'Seguimiento — etapas posteriores',
        camposLote: ['estadio', 'rinde_est'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'otras_obs', 'acciones']
    },
    {
        id: 'secado', label: 'Secado', emoji: '☀️',
        titulo: 'Etapa de secado',
        camposLote: ['estadio', 'vainas_planta', 'rinde_est'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'otras_obs', 'acciones_secado']
    }
];

// Los campos que puede tener la medición de un lote. `unidad` va en el mensaje.
// "poblacion" es especial: se cargan conteos y la app calcula plantas/ha.
const CAMPOS_LOTE = {
    humedad:       { label: 'Humedad de la cama de siembra', tipo: 'select',
                     opciones: ['Muy buena', 'Buena', 'Justa', 'Escasa', 'Excesiva'] },
    prof_cm:       { label: 'Profundidad de siembra', tipo: 'num', unidad: 'cm' },
    sem_m:         { label: 'Densidad de siembra', tipo: 'num', unidad: 'sem/m' },
    estadio:       { label: 'Estado fenológico', tipo: 'select', opciones: ESTADIOS },
    poblacion:     { label: 'Población lograda', tipo: 'poblacion' },
    vainas_planta: { label: 'Vainas por planta', tipo: 'num', unidad: '' },
    rinde_est:     { label: 'Rinde estimado', tipo: 'num', unidad: 'kg/ha',
                     ayuda: 'Por conteo de vainas, en etapas reproductivas avanzadas' },
    kg:            { label: 'Kg enviados', tipo: 'num', unidad: 'kg' },
    nota:          { label: 'Nota', tipo: 'texto', placeholder: 'Opcional' }
};

// Bloques narrados. Los chips son las frases que más se repiten: se tocan y la
// app arma la oración, en vez de tipearla con el sol de frente. Los que tienen
// `opciones` suman una lista desplegable (calificación) arriba de los chips.
// Todos tienen además texto libre para observaciones.
const BLOQUES_TEXTO = {
    condicion: {
        label: 'Condición general', emoji: '🫧',
        chips: ['Humedad muy buena', 'Humedad buena', 'Humedad justa', 'Piso firme', 'Lote parejo', 'Buena cama de siembra']
    },
    semilla: {
        label: 'Detalle del envío', emoji: '🚛',
        chips: ['Inoculado en planta', 'Inoculado a campo', 'Semilla curada', 'Entregado en bigbag']
    },
    inoculado: {
        label: 'Calidad de inoculado', emoji: '🧪',
        opciones: ['Muy buena', 'Buena', 'Regular', 'Mala', 'Sin inocular'],
        chips: ['Inoculado en planta', 'Inoculado a campo', 'Cobertura pareja', 'Cobertura despareja']
    },
    plagas: {
        label: 'Plagas', emoji: '🐛', listado: true,
        chips: ['Sin plagas de importancia económica', 'Orugas cortadoras', 'Isoca bolillera', 'Isoca medidora',
                'Chinches', 'Trips', 'Pulgones', 'Defoliación leve']
    },
    enfermedades: {
        label: 'Enfermedades', emoji: '🍂', listado: true,
        chips: ['Sin enfermedades', 'Fusarium', 'Alternaria', 'Rizoctonia', 'Ascochyta', 'Esclerotinia', 'Botrytis']
    },
    malezas: {
        label: 'Malezas', emoji: '🌿', listado: true,
        chips: ['Lote limpio', 'Parietaria', 'Peludilla', 'Malva', 'Girasol guacho', 'Soja guacha',
                'Rama negra', 'Yuyo colorado', 'Sorgo de Alepo', 'Chloris']
    },
    otras_obs: {
        label: 'Otras observaciones', emoji: '📝',
        chips: ['Nodulación muy buena', 'Nodulación escasa', 'Buen desarrollo', 'Desarrollo desparejo',
                'Buena estructura de cultivo', 'Buena ramificación']
    },
    observaciones: { label: 'Observaciones', emoji: '📝', chips: [] },
    acciones: {
        label: 'Acciones', emoji: '🔎',
        chips: ['Sin acciones pendientes', 'Aplicar herbicida', 'Aplicar insecticida', 'Aplicar fungicida',
                'Continuar monitoreando', 'Nueva evaluación esta semana']
    },
    acciones_secado: {
        label: 'Acciones y estrategia de secado', emoji: '🔎',
        chips: ['Aplicar desecante', 'Esperar secado natural', 'Preparar cosechadoras', 'Preparar silobolsas',
                'Continuar monitoreando']
    }
};

const LOTE_GENERAL = 'Todo el campo';
const CLAVE_ESTRUCTURA = 'braun_prod_estructura_v1';
const CLAVE_MATRICULA = 'braun_inf_matricula';

// ---------------------------------------------------------------------------
// 2. ESTADO DEL SUBMÓDULO
// ---------------------------------------------------------------------------
let informeActual = null;        // el informe en edición (con .Lotes y .Textos)
let mediaActual = [];            // media del informe abierto: metadatos + objectURL (el Blob queda en IndexedDB)
let informesRemotos = [];        // lo que devolvió el backend
let informesPintados = [];       // los informes de la carpeta abierta, para abrir por índice
let carpetaContrato = null;      // Id_Contrato abierto (null = viendo los contratos)
let carpetaCampo = null;         // Id_Campo abierto (null = viendo los campos del contrato)
let contratoEnEdicion = null;    // copia del contrato del modal (null = nuevo)
let campoEnEdicion = null;       // copia del campo del modal
let nuevoInformeSel = { tipo: 'siembra', alcance: 'general', lotes: [] };

// Conserva el 0: escapeHtml(0) devuelve '' y un "% de daño = 0" aparecía vacío
// al volver a abrir el informe (DAT-11 de la auditoría del 30/10).
const escInf = s => (s === 0 ? '0' : (typeof escapeHtml === 'function')
    ? escapeHtml(s)
    : ((s === undefined || s === null) ? '' : String(s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')));

function tipoInforme(id) {
    return TIPOS_INFORME.find(t => t.id === id) || TIPOS_INFORME[2];
}

// Número al estilo argentino (coma decimal), sin ceros al pedo: 14,3 y no 14,30.
function numAR(v) {
    if (v === '' || v === null || v === undefined) return '';
    const n = Number(v);
    if (isNaN(n)) return String(v);
    return n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
}

function fechaCortaAR(iso) {
    if (!iso) return '';
    const p = String(iso).split('-');
    if (p.length !== 3) return String(iso);
    return `${p[2]}/${p[1]}/${p[0]}`;
}

function idNuevo(prefijo) {
    return prefijo + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
}

// ---------------------------------------------------------------------------
// 3. CONTRATOS Y CAMPOS (copia local + Sheet)
// ---------------------------------------------------------------------------
// Los crea el operario en el campo, muchas veces sin señal: se guardan primero
// en el celular (localStorage, son pocos y livianos) y suben solos cuando hay
// conexión. `_synced: false` = falta subirlo; `_error` = el servidor lo
// rechazó (código repetido, por ejemplo) y no se reintenta hasta editarlo.
function leerEstructura() {
    try {
        const e = JSON.parse(localStorage.getItem(CLAVE_ESTRUCTURA) || '{}');
        return {
            contratos: Array.isArray(e.contratos) ? e.contratos : [],
            campos: Array.isArray(e.campos) ? e.campos : [],
            eliminados: Array.isArray(e.eliminados) ? e.eliminados : []
        };
    } catch (err) { return { contratos: [], campos: [], eliminados: [] }; }
}

function guardarEstructura(e) {
    try { localStorage.setItem(CLAVE_ESTRUCTURA, JSON.stringify(e)); }
    catch (err) { console.error('[informes] No se pudo guardar en el celular:', err); }
}

function contratoPorId(id) { return leerEstructura().contratos.find(c => c.Id_Contrato === id) || null; }
function campoPorId(id) { return leerEstructura().campos.find(c => c.Id_Campo === id) || null; }

// Une lo del servidor con lo del celular. Lo pendiente del celular gana (es lo
// último que se tocó); lo ya subido que el servidor no devuelve se borró en
// otro dispositivo y se va.
function unirConServidor(locales, remotos, clave, eliminados) {
    const borrados = new Set(eliminados.map(x => x.id));
    const porId = {};
    remotos.forEach(r => { if (r[clave] && !borrados.has(r[clave])) porId[r[clave]] = Object.assign({}, r, { _synced: true }); });
    locales.forEach(l => { if (l._synced === false) porId[l[clave]] = l; });
    return Object.values(porId);
}

function cargarEstructuraDesdeGoogle() {
    if (!navigator.onLine || typeof WEB_APP_URL === 'undefined' || WEB_APP_URL.includes('AQUÍ_VA')) return Promise.resolve();
    return fetch(urlBackend('read_estructura_produccion'))
        .then(res => res.json())
        .then(data => {
            if (!data || !Array.isArray(data.contratos) || !Array.isArray(data.campos)) {
                console.warn('[informes] El servidor devolvió algo que no son contratos; se conserva lo que había.');
                return;
            }
            const e = leerEstructura();
            e.contratos = unirConServidor(e.contratos, data.contratos, 'Id_Contrato', e.eliminados);
            e.campos = unirConServidor(e.campos, data.campos, 'Id_Campo', e.eliminados);
            guardarEstructura(e);
            refrescarSiVisible();
        })
        .catch(err => console.error('[informes] Error cargando contratos y campos:', err));
}

// Sube lo pendiente, de a uno y en orden: contratos antes que sus campos, y al
// borrar, campos antes que su contrato (el servidor no borra un contrato con campos).
let _subiendoEstructura = false;
async function sincronizarEstructura() {
    if (_subiendoEstructura || !navigator.onLine || typeof enviarAlBackend !== 'function') return;
    _subiendoEstructura = true;
    try {
        const pendientes = leerEstructura();
        const subir = [
            ...pendientes.contratos.filter(c => c._synced === false && !c._error).map(c => ({ tipo: 'contrato', item: c })),
            ...pendientes.campos.filter(c => c._synced === false && !c._error).map(c => ({ tipo: 'campo', item: c }))
        ];
        for (const p of subir) {
            const clave = p.tipo === 'contrato' ? 'Id_Contrato' : 'Id_Campo';
            const payload = Object.assign({ _accion: p.tipo === 'contrato' ? 'guardar_contrato_produccion' : 'guardar_campo_produccion' }, p.item);
            delete payload._synced; delete payload._error;
            try {
                const r = await enviarAlBackend(payload);
                if (!r || !r.confirmado) continue;
                marcarEstructura(p.tipo, p.item[clave], JSON.stringify(p.item), { _synced: true });
            } catch (err) {
                if (err && err.rechazadoPorBackend) marcarEstructura(p.tipo, p.item[clave], JSON.stringify(p.item), { _error: err.message });
                else console.error('[informes] No se pudo subir el ' + p.tipo + ':', err);
            }
        }

        const orden = { campo: 0, contrato: 1 };
        const borrar = leerEstructura().eliminados.slice().sort((a, b) => orden[a.tipo] - orden[b.tipo]);
        for (const b of borrar) {
            const payload = b.tipo === 'contrato'
                ? { _accion: 'eliminar_contrato_produccion', Id_Contrato: b.id }
                : { _accion: 'eliminar_campo_produccion', Id_Campo: b.id };
            try {
                const r = await enviarAlBackend(payload);
                if (r && r.confirmado) quitarEliminado(b.id);
            } catch (err) {
                // El servidor no lo dejó borrar (alguien le cargó algo desde otro
                // celular): se deja de insistir y vuelve a aparecer en la próxima lectura.
                if (err && err.rechazadoPorBackend) {
                    console.warn('[informes] El servidor no dejó borrar:', err.message);
                    quitarEliminado(b.id);
                } else console.error('[informes] No se pudo borrar:', err);
            }
        }
    } finally {
        _subiendoEstructura = false;
        refrescarSiVisible();
    }
}

// Aplica `cambios` solo si el registro sigue igual al que se mandó: si se
// editó mientras viajaba, queda pendiente y sale en la próxima pasada.
function marcarEstructura(tipo, id, versionEnviada, cambios) {
    const e = leerEstructura();
    const lista = tipo === 'contrato' ? e.contratos : e.campos;
    const clave = tipo === 'contrato' ? 'Id_Contrato' : 'Id_Campo';
    const item = lista.find(x => x[clave] === id);
    if (!item || JSON.stringify(item) !== versionEnviada) return;
    Object.assign(item, cambios);
    guardarEstructura(e);
}

function quitarEliminado(id) {
    const e = leerEstructura();
    e.eliminados = e.eliminados.filter(x => x.id !== id);
    guardarEstructura(e);
}

// --- 3.1 Modal de contrato ---
function abrirModalContrato(id) {
    const c = id ? contratoPorId(id) : null;
    contratoEnEdicion = c ? JSON.parse(JSON.stringify(c)) : null;
    document.getElementById('mc-titulo').textContent = c ? 'Editar contrato' : 'Nuevo contrato de producción';
    document.getElementById('mc-codigo').value = c ? c.Codigo || '' : '';
    document.getElementById('mc-campania').value = c ? c.Campania || '' : '';
    document.getElementById('mc-cultivo').value = c ? c.Cultivo || '' : '';
    document.getElementById('mc-variedad').value = c ? c.Variedad || '' : '';
    document.getElementById('mc-observaciones').value = c ? c.Observaciones || '' : '';
    document.getElementById('mc-socio-nuevo').value = '';
    document.getElementById('mc-cultivos').innerHTML = ((typeof ENUMS !== 'undefined' && ENUMS.cultivoCampo) || [])
        .map(x => `<option value="${escInf(x)}">`).join('');
    document.getElementById('mc-socios').dataset.lista = JSON.stringify(c ? (c.Socios || []) : []);
    pintarSociosModal();
    const tieneCampos = !!(c && leerEstructura().campos.some(x => x.Id_Contrato === c.Id_Contrato));
    const btnEliminar = document.getElementById('mc-eliminar');
    btnEliminar.classList.toggle('hidden', !c);
    btnEliminar.disabled = tieneCampos;
    btnEliminar.title = tieneCampos ? 'Tiene campos: borralos primero' : '';
    document.getElementById('modal-contrato-prod').classList.add('active');
    if (!c) setTimeout(() => document.getElementById('mc-codigo').focus(), 50);
}

function cerrarModalContrato() {
    document.getElementById('modal-contrato-prod').classList.remove('active');
    contratoEnEdicion = null;
}

function sociosDelModal() {
    try { return JSON.parse(document.getElementById('mc-socios').dataset.lista || '[]'); } catch (e) { return []; }
}

function pintarSociosModal() {
    const caja = document.getElementById('mc-socios');
    const socios = sociosDelModal();
    caja.innerHTML = socios.length
        ? socios.map((s, i) => `<span class="inf-socio-chip">${escInf(s)}
            <button type="button" onclick="quitarSocioModal(${i})" title="Quitar">&times;</button></span>`).join('')
        : '<span class="inf-ayuda">Todavía no hay socios. Puede haber varios por contrato.</span>';
}

function agregarSocioModal() {
    const input = document.getElementById('mc-socio-nuevo');
    const nombre = input.value.trim();
    if (!nombre) return;
    const socios = sociosDelModal();
    if (!socios.some(s => s.toLowerCase() === nombre.toLowerCase())) socios.push(nombre);
    document.getElementById('mc-socios').dataset.lista = JSON.stringify(socios);
    input.value = '';
    input.focus();
    pintarSociosModal();
}

function quitarSocioModal(i) {
    const socios = sociosDelModal();
    socios.splice(i, 1);
    document.getElementById('mc-socios').dataset.lista = JSON.stringify(socios);
    pintarSociosModal();
}

function guardarContratoModal() {
    const codigo = document.getElementById('mc-codigo').value.trim();
    if (!codigo) { alert('Poné el código del contrato.'); return; }
    // Si quedó un socio escrito sin tocar "Agregar", se suma igual.
    if (document.getElementById('mc-socio-nuevo').value.trim()) agregarSocioModal();

    const e = leerEstructura();
    const id = contratoEnEdicion ? contratoEnEdicion.Id_Contrato : idNuevo('CP');
    if (e.contratos.some(c => c.Id_Contrato !== id && (c.Codigo || '').toLowerCase() === codigo.toLowerCase())) {
        alert('Ya hay un contrato con el código ' + codigo + '.');
        return;
    }
    const contrato = {
        Id_Contrato: id,
        Codigo: codigo,
        Campania: document.getElementById('mc-campania').value.trim(),
        Cultivo: document.getElementById('mc-cultivo').value.trim(),
        Variedad: document.getElementById('mc-variedad').value.trim(),
        Socios: sociosDelModal(),
        Observaciones: document.getElementById('mc-observaciones').value.trim(),
        usuario_registro: (contratoEnEdicion && contratoEnEdicion.usuario_registro) ||
            ((typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''),
        _synced: false
    };
    const i = e.contratos.findIndex(c => c.Id_Contrato === id);
    if (i === -1) e.contratos.push(contrato); else e.contratos[i] = contrato;
    // Si cambió el código, los campos lo llevan copiado.
    e.campos.forEach(c => {
        if (c.Id_Contrato === id && c.Codigo_Contrato !== codigo) { c.Codigo_Contrato = codigo; c._synced = false; delete c._error; }
    });
    guardarEstructura(e);
    cerrarModalContrato();
    if (i === -1) carpetaContrato = id; // recién creado: se entra directo a cargarle campos
    renderInformesCampo();
    sincronizarEstructura();
}

function eliminarContratoModal() {
    if (!contratoEnEdicion) return;
    const id = contratoEnEdicion.Id_Contrato;
    const e = leerEstructura();
    if (e.campos.some(c => c.Id_Contrato === id)) { alert('El contrato tiene campos. Borralos primero.'); return; }
    if (!confirm('¿Eliminar el contrato ' + contratoEnEdicion.Codigo + '?')) return;
    // Se avisa al servidor siempre: aunque figure pendiente, puede haber llegado
    // sin que el celular se enterara. Borrar algo que no está no es error.
    e.contratos = e.contratos.filter(c => c.Id_Contrato !== id);
    e.eliminados.push({ tipo: 'contrato', id: id });
    guardarEstructura(e);
    cerrarModalContrato();
    carpetaContrato = null;
    carpetaCampo = null;
    renderInformesCampo();
    sincronizarEstructura();
}

// --- 3.2 Modal de campo ---
function abrirModalCampo(id) {
    const contrato = contratoPorId(carpetaContrato);
    if (!contrato) return;
    const c = id ? campoPorId(id) : null;
    campoEnEdicion = c ? JSON.parse(JSON.stringify(c)) : { Lotes: [] };
    document.getElementById('mca-titulo').textContent = c ? 'Editar campo' : 'Nuevo campo';
    document.getElementById('mca-contrato').textContent = contrato.Codigo;
    document.getElementById('mca-establecimiento').value = c ? c.Establecimiento || '' : '';
    // Socio: se elige de los del contrato, o se escribe uno nuevo (que se suma al contrato).
    const socios = contrato.Socios || [];
    document.getElementById('mca-socios').innerHTML = socios.map(s => `<option value="${escInf(s)}">`).join('');
    document.getElementById('mca-socio').value = c ? c.Socio || '' : (socios.length === 1 ? socios[0] : '');
    pintarLotesModalCampo();
    const tieneInformes = !!c;
    const btnEliminar = document.getElementById('mca-eliminar');
    btnEliminar.classList.toggle('hidden', !c);
    if (c) {
        // Se habilita cuando se sabe si tiene informes (están en IndexedDB).
        btnEliminar.disabled = true;
        obtenerInformesTodos().then(lista => {
            const conInformes = lista.some(x => x.Id_Campo === c.Id_Campo);
            btnEliminar.disabled = conInformes;
            btnEliminar.title = conInformes ? 'Tiene informes: borralos primero' : '';
        });
    }
    document.getElementById('modal-campo-prod').classList.add('active');
    if (!tieneInformes) setTimeout(() => document.getElementById('mca-establecimiento').focus(), 50);
}

function cerrarModalCampo() {
    document.getElementById('modal-campo-prod').classList.remove('active');
    campoEnEdicion = null;
}

function pintarLotesModalCampo() {
    const caja = document.getElementById('mca-lotes');
    const lotes = campoEnEdicion.Lotes || [];
    caja.innerHTML = lotes.length ? lotes.map((l, i) => `
        <div class="inf-lote-fila">
            <input type="text" value="${escInf(l.Lote || '')}" placeholder="Lote (ej. 9F)" maxlength="30"
                   oninput="setLoteModalCampo(${i},'Lote',this.value)">
            <input type="text" inputmode="decimal" value="${escInf(l.Sup_ha === undefined ? '' : numAR(l.Sup_ha))}" placeholder="ha"
                   oninput="setLoteModalCampo(${i},'Sup_ha',this.value)">
            <input type="text" inputmode="decimal" value="${escInf(l.Dist_cm === undefined ? '' : numAR(l.Dist_cm))}" placeholder="cm"
                   oninput="setLoteModalCampo(${i},'Dist_cm',this.value)">
            <button type="button" class="btn-inf-borrar" onclick="quitarLoteModalCampo(${i})" title="Quitar lote"><i class="fas fa-trash"></i></button>
        </div>`).join('')
        : '<p class="inf-ayuda">Sin lotes. Si el informe va a ser siempre de todo el campo, no hace falta cargarlos.</p>';
    document.getElementById('mca-lotes-cab').classList.toggle('hidden', !lotes.length);
}

function agregarLoteModalCampo() {
    campoEnEdicion.Lotes = campoEnEdicion.Lotes || [];
    // La distancia entre líneas suele ser la misma en todo el campo: se copia la del lote anterior.
    const anterior = campoEnEdicion.Lotes[campoEnEdicion.Lotes.length - 1];
    campoEnEdicion.Lotes.push({ Lote: '', Dist_cm: anterior && anterior.Dist_cm !== '' ? anterior.Dist_cm : undefined });
    pintarLotesModalCampo();
    const inputs = document.querySelectorAll('#mca-lotes .inf-lote-fila input:first-child');
    if (inputs.length) inputs[inputs.length - 1].focus();
}

function quitarLoteModalCampo(i) {
    campoEnEdicion.Lotes.splice(i, 1);
    pintarLotesModalCampo();
}

function setLoteModalCampo(i, campo, valor) {
    const l = campoEnEdicion.Lotes[i];
    if (!l) return;
    if (campo === 'Lote') l.Lote = valor;
    else l[campo] = String(valor).trim() === '' ? undefined : parseNumeroUsuario(valor);
}

function guardarCampoModal() {
    const establecimiento = document.getElementById('mca-establecimiento').value.trim();
    if (!establecimiento) { alert('Poné el nombre del campo.'); return; }
    const contrato = contratoPorId(carpetaContrato);
    if (!contrato) return;
    const e = leerEstructura();
    const id = campoEnEdicion.Id_Campo || idNuevo('CA');
    if (e.campos.some(c => c.Id_Campo !== id && c.Id_Contrato === contrato.Id_Contrato &&
            (c.Establecimiento || '').toLowerCase() === establecimiento.toLowerCase())) {
        alert('El campo ' + establecimiento + ' ya está cargado en este contrato.');
        return;
    }
    const nombres = new Set();
    const lotes = (campoEnEdicion.Lotes || []).filter(l => {
        const n = String(l.Lote || '').trim().toUpperCase();
        if (!n || nombres.has(n)) return false;
        nombres.add(n);
        return true;
    }).map(l => ({ Lote: String(l.Lote).trim(), Sup_ha: l.Sup_ha, Dist_cm: l.Dist_cm }));

    const socio = document.getElementById('mca-socio').value.trim();
    const campo = {
        Id_Campo: id,
        Id_Contrato: contrato.Id_Contrato,
        Codigo_Contrato: contrato.Codigo,
        Establecimiento: establecimiento,
        Socio: socio,
        Lotes: lotes,
        usuario_registro: campoEnEdicion.usuario_registro ||
            ((typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''),
        _synced: false
    };
    const i = e.campos.findIndex(c => c.Id_Campo === id);
    if (i === -1) e.campos.push(campo); else e.campos[i] = campo;
    // Un socio nuevo escrito en el campo pasa a ser socio del contrato.
    const ct = e.contratos.find(c => c.Id_Contrato === contrato.Id_Contrato);
    if (socio && ct && !(ct.Socios || []).some(s => s.toLowerCase() === socio.toLowerCase())) {
        ct.Socios = (ct.Socios || []).concat([socio]);
        ct._synced = false;
        delete ct._error;
    }
    guardarEstructura(e);
    cerrarModalCampo();
    if (i === -1) carpetaCampo = id;
    renderInformesCampo();
    sincronizarEstructura();
}

async function eliminarCampoModal() {
    if (!campoEnEdicion || !campoEnEdicion.Id_Campo) return;
    const id = campoEnEdicion.Id_Campo;
    const informes = await obtenerInformesTodos();
    if (informes.some(x => x.Id_Campo === id)) { alert('El campo tiene informes. Borralos primero.'); return; }
    if (!confirm('¿Eliminar el campo ' + campoEnEdicion.Establecimiento + '?')) return;
    const e = leerEstructura();
    e.campos = e.campos.filter(c => c.Id_Campo !== id);
    e.eliminados.push({ tipo: 'campo', id: id });
    guardarEstructura(e);
    cerrarModalCampo();
    carpetaCampo = null;
    renderInformesCampo();
    sincronizarEstructura();
}

// ---------------------------------------------------------------------------
// 4. CARPETAS: Contratos → Campos → Informes
// ---------------------------------------------------------------------------
function abrirInformesCampo() {
    carpetaContrato = null;
    carpetaCampo = null;
    cambiarVista('view-informes-campo');
    pedirAlmacenamientoPersistente();
    mostrarEspacioDisponible();
    renderInformesCampo();
    if (navigator.onLine) {
        cargarEstructuraDesdeGoogle().then(sincronizarEstructura);
        cargarInformesDesdeGoogle();
    }
}

function refrescarSiVisible() {
    const vista = document.getElementById('view-informes-campo');
    if (vista && !vista.classList.contains('hidden')) renderInformesCampo();
}

// Local pisa a remoto: la copia del dispositivo es la de trabajo y puede tener
// cambios que todavía no subieron.
async function obtenerInformesTodos() {
    const locales = await obtenerInformesLocales();
    const porId = {};
    informesRemotos.forEach(r => { porId[r.Id_Informe] = r; });
    locales.forEach(l => { porId[l.Id_Informe] = l; });
    return Object.values(porId);
}

function abrirCarpetaContrato(id) { carpetaContrato = id; carpetaCampo = null; renderInformesCampo(); window.scrollTo(0, 0); }
function abrirCarpetaCampo(id) { carpetaCampo = id; renderInformesCampo(); window.scrollTo(0, 0); }

function subirNivelInformes() {
    if (carpetaCampo) carpetaCampo = null;
    else carpetaContrato = null;
    renderInformesCampo();
}

// La flecha de atrás del encabezado sube de carpeta antes de salir del módulo.
// Devuelve true si se encargó (app.js no hace nada más).
function atrasEnInformesCampo() {
    const vistaInforme = document.getElementById('view-informe-activo');
    if (vistaInforme && !vistaInforme.classList.contains('hidden')) {
        volverAListaInformes();
        return true;
    }
    const vista = document.getElementById('view-informes-campo');
    if (!vista || vista.classList.contains('hidden') || (!carpetaContrato && !carpetaCampo)) return false;
    subirNivelInformes();
    return true;
}

// El botón del encabezado crea lo que corresponde al nivel en el que se está.
function accionNuevoInformes() {
    if (carpetaCampo) abrirModalNuevoInforme();
    else if (carpetaContrato) abrirModalCampo(null);
    else abrirModalContrato(null);
}

function resumenLista(lista, max) {
    const n = max || 2;
    if (lista.length <= n) return lista.join(', ');
    return lista.slice(0, n).join(', ') + ` y ${lista.length - n} más`;
}

function badgePendiente(item) {
    if (item && item._error) return `<span class="informe-badge-error" title="${escInf(item._error)}"><i class="fas fa-triangle-exclamation"></i> No se pudo subir</span>`;
    if (item && item._synced === false) return '<span class="informe-badge-pendiente"><i class="fas fa-cloud-arrow-up"></i> Sin sincronizar</span>';
    return '';
}

async function renderInformesCampo() {
    const e = leerEstructura();
    // Una carpeta que ya no existe (se borró en otro celular) se cierra sola.
    if (carpetaContrato && !e.contratos.some(c => c.Id_Contrato === carpetaContrato)) { carpetaContrato = null; carpetaCampo = null; }
    if (carpetaCampo && !e.campos.some(c => c.Id_Campo === carpetaCampo)) carpetaCampo = null;

    const informes = await obtenerInformesTodos();
    const contrato = carpetaContrato ? e.contratos.find(c => c.Id_Contrato === carpetaContrato) : null;
    const campo = carpetaCampo ? e.campos.find(c => c.Id_Campo === carpetaCampo) : null;

    // Encabezado y barra de la carpeta abierta
    const titulo = document.getElementById('inf-header-titulo');
    const subtitulo = document.getElementById('inf-header-subtitulo');
    const btnNuevo = document.getElementById('btn-inf-nuevo-texto');
    const barra = document.getElementById('inf-carpeta-abierta');
    barra.classList.toggle('hidden', !contrato);
    if (campo) {
        titulo.textContent = campo.Establecimiento;
        subtitulo.textContent = `Contrato ${contrato.Codigo}${campo.Socio ? ' · ' + campo.Socio : ''}`;
        btnNuevo.textContent = 'Nuevo informe';
        document.getElementById('inf-carpeta-volver-texto').textContent = contrato.Codigo;
        document.getElementById('inf-carpeta-nombre').textContent = campo.Establecimiento;
    } else if (contrato) {
        titulo.textContent = `Contrato ${contrato.Codigo}`;
        subtitulo.textContent = [contrato.Campania, contrato.Cultivo].filter(Boolean).join(' · ') || 'Campos del contrato';
        btnNuevo.textContent = 'Nuevo campo';
        document.getElementById('inf-carpeta-volver-texto').textContent = 'Contratos';
        document.getElementById('inf-carpeta-nombre').textContent = contrato.Codigo;
    } else {
        titulo.textContent = 'Informes de Campo';
        subtitulo.textContent = 'Contratos de producción, sus campos y las visitas';
        btnNuevo.textContent = 'Nuevo contrato';
    }

    const ficha = document.getElementById('inf-ficha');
    const grilla = document.getElementById('inf-carpetas');
    const etapas = document.getElementById('inf-etapas');
    const lista = document.getElementById('lista-informes');

    if (campo) {
        ficha.innerHTML = fichaCampo(campo);
        grilla.innerHTML = '';
        const deCampo = informes.filter(x => x.Id_Campo === campo.Id_Campo)
            .sort((a, b) => String(b.Fecha || '').localeCompare(String(a.Fecha || '')));
        etapas.innerHTML = tiraEtapas(deCampo);
        pintarListaInformes(deCampo);
    } else if (contrato) {
        ficha.innerHTML = fichaContrato(contrato);
        etapas.innerHTML = '';
        lista.innerHTML = '';
        informesPintados = [];
        pintarCarpetasCampos(e.campos.filter(c => c.Id_Contrato === contrato.Id_Contrato), informes);
    } else {
        ficha.innerHTML = '';
        etapas.innerHTML = '';
        lista.innerHTML = '';
        informesPintados = [];
        pintarCarpetasContratos(e, informes);
    }
}

function pintarCarpetasContratos(e, informes) {
    const caja = document.getElementById('inf-carpetas');
    if (!e.contratos.length) {
        caja.innerHTML = `<div class="cal-carpetas-vacio">Todavía no hay contratos de producción.<br>
            Tocá <b>Nuevo contrato</b> para crear el primero.</div>`;
        return;
    }
    const ordenados = e.contratos.slice().sort((a, b) =>
        String(b.Campania || '').localeCompare(String(a.Campania || '')) || String(a.Codigo).localeCompare(String(b.Codigo)));
    caja.innerHTML = ordenados.map(c => {
        const campos = e.campos.filter(x => x.Id_Contrato === c.Id_Contrato);
        const delContrato = informes.filter(x => x.Id_Contrato === c.Id_Contrato);
        const ultima = delContrato.map(x => x.Fecha || '').sort().pop();
        return `<button type="button" class="cal-carpeta" onclick="abrirCarpetaContrato('${escInf(c.Id_Contrato)}')">
            <div class="cal-carpeta-cab">
                <span class="cal-carpeta-nombre"><i class="fas fa-folder"></i> ${escInf(c.Codigo)}</span>
                <span class="cal-carpeta-cantidad">${campos.length} campo${campos.length === 1 ? '' : 's'}</span>
            </div>
            ${c.Campania || c.Cultivo ? `<div class="cal-carpeta-dato">${escInf([c.Campania, c.Cultivo, c.Variedad].filter(Boolean).join(' · '))}</div>` : ''}
            ${(c.Socios || []).length ? `<div class="cal-carpeta-dato">Socios: <b>${escInf(resumenLista(c.Socios))}</b></div>` : ''}
            <div class="cal-carpeta-dato">${delContrato.length ? `<b>${delContrato.length}</b> informe${delContrato.length === 1 ? '' : 's'} · último ${escInf(fechaCortaAR(ultima))}` : 'Sin informes todavía'}</div>
            ${badgePendiente(c) ? `<div class="cal-carpeta-dato">${badgePendiente(c)}</div>` : ''}
        </button>`;
    }).join('');
}

function pintarCarpetasCampos(campos, informes) {
    const caja = document.getElementById('inf-carpetas');
    if (!campos.length) {
        caja.innerHTML = `<div class="cal-carpetas-vacio">Este contrato todavía no tiene campos.<br>
            Tocá <b>Nuevo campo</b> para cargar el primero.</div>`;
        return;
    }
    caja.innerHTML = campos.slice().sort((a, b) => String(a.Establecimiento).localeCompare(String(b.Establecimiento))).map(c => {
        const delCampo = informes.filter(x => x.Id_Campo === c.Id_Campo)
            .sort((a, b) => String(b.Fecha || '').localeCompare(String(a.Fecha || '')));
        const ultimo = delCampo[0];
        const lotes = (c.Lotes || []).map(l => l.Lote);
        return `<button type="button" class="cal-carpeta" onclick="abrirCarpetaCampo('${escInf(c.Id_Campo)}')">
            <div class="cal-carpeta-cab">
                <span class="cal-carpeta-nombre"><i class="fas fa-folder"></i> ${escInf(c.Establecimiento)}</span>
                <span class="cal-carpeta-cantidad">${delCampo.length} informe${delCampo.length === 1 ? '' : 's'}</span>
            </div>
            ${c.Socio ? `<div class="cal-carpeta-dato">Socio: <b>${escInf(c.Socio)}</b></div>` : ''}
            <div class="cal-carpeta-dato">${lotes.length ? `Lotes: <b>${escInf(resumenLista(lotes, 4))}</b>` : 'Sin lotes cargados'}</div>
            <div class="cal-carpeta-dato">${ultimo ? `Último: <b>${tipoInforme(ultimo.Tipo).emoji} ${escInf(tipoInforme(ultimo.Tipo).label)}</b> · ${escInf(fechaCortaAR(ultimo.Fecha))}` : 'Sin informes todavía'}</div>
            ${badgePendiente(c) ? `<div class="cal-carpeta-dato">${badgePendiente(c)}</div>` : ''}
        </button>`;
    }).join('');
}

function fichaContrato(c) {
    const datos = [
        ['Campaña', c.Campania], ['Cultivo', c.Cultivo], ['Variedad', c.Variedad],
        ['Socios', (c.Socios || []).join(', ')], ['Observaciones', c.Observaciones]
    ].filter(d => d[1]);
    return `<div class="inf-ficha">
        <div class="inf-ficha-datos">
            ${datos.length ? datos.map(d => `<div><span>${d[0]}</span><b>${escInf(d[1])}</b></div>`).join('') : '<div><span>Contrato</span><b>Sin datos cargados</b></div>'}
        </div>
        <div class="inf-ficha-acciones">
            ${badgePendiente(c)}
            <button type="button" class="cal-carpeta-volver" onclick="abrirModalContrato('${escInf(c.Id_Contrato)}')"><i class="fas fa-pen"></i> Editar contrato</button>
        </div>
    </div>`;
}

function fichaCampo(c) {
    const lotes = (c.Lotes || []).map(l => {
        const extra = [l.Sup_ha !== undefined && l.Sup_ha !== '' ? numAR(l.Sup_ha) + ' ha' : '',
                       l.Dist_cm !== undefined && l.Dist_cm !== '' ? numAR(l.Dist_cm) + ' cm' : ''].filter(Boolean).join(' · ');
        return `<span class="inf-lote-chip">${escInf(l.Lote)}${extra ? ` <small>${escInf(extra)}</small>` : ''}</span>`;
    }).join('');
    return `<div class="inf-ficha">
        <div class="inf-ficha-datos">
            <div><span>Socio</span><b>${escInf(c.Socio || '—')}</b></div>
            <div class="inf-ficha-lotes"><span>Lotes</span>${lotes || '<b>Sin lotes cargados</b>'}</div>
        </div>
        <div class="inf-ficha-acciones">
            ${badgePendiente(c)}
            <button type="button" class="cal-carpeta-volver" onclick="abrirModalCampo('${escInf(c.Id_Campo)}')"><i class="fas fa-pen"></i> Editar campo</button>
        </div>
    </div>`;
}

// En qué etapa va el campo: cada etapa con su última visita. Ayuda a no repetir
// una visita (cada ida al campo cuesta) y a ver de un vistazo qué falta.
// Gira previa y Envío de semilla son opcionales: se ven solo si se hicieron.
function tiraEtapas(informes) {
    return `<div class="inf-etapas">${TIPOS_INFORME.map(t => {
        const deEtapa = informes.filter(x => x.Tipo === t.id);
        const hecha = deEtapa.length > 0;
        if (t.extra && !hecha) return '';
        const ultima = hecha ? fechaCortaAR(deEtapa[0].Fecha) : '';
        return `<div class="inf-etapa${hecha ? ' hecha' : ''}">
            <span>${t.emoji} ${escInf(t.label)}</span>
            <small>${hecha ? escInf(ultima) + (deEtapa.length > 1 ? ` · ${deEtapa.length} visitas` : '') : 'Pendiente'}</small>
        </div>`;
    }).join('')}</div>`;
}

function pintarListaInformes(lista) {
    const cont = document.getElementById('lista-informes');
    informesPintados = lista;
    if (!lista.length) {
        cont.innerHTML = '<p class="lista-vacia">Todavía no hay informes de este campo. Tocá <b>Nuevo informe</b>.</p>';
        return;
    }
    cont.innerHTML = lista.map((x, i) => {
        const t = tipoInforme(x.Tipo);
        const lotes = (x.Lotes || []).filter(l => l.Lote).map(l => l.Lote).join(' · ');
        return `<div class="informe-card" onclick="abrirInformeDesdeLista(${i})">
            <div class="informe-card-top">
                <span class="informe-tipo">${t.emoji} ${escInf(t.label)}</span>
                <span class="informe-fecha">${escInf(fechaCortaAR(x.Fecha))}</span>
            </div>
            <div class="informe-card-body">
                <b>${x.Alcance === 'general' ? 'Todo el campo' : 'Por lote'}</b>
                ${lotes && x.Alcance !== 'general' ? `<span class="informe-lotes">${escInf(lotes)}</span>` : ''}
            </div>
            <div class="informe-card-pie">
                <span>${escInf(x.Responsable || '')}</span>
                ${x._synced === false ? '<span class="informe-badge-pendiente"><i class="fas fa-cloud-arrow-up"></i> Sin sincronizar</span>' : ''}
            </div>
        </div>`;
    }).join('');
}

// ---------------------------------------------------------------------------
// 5. ESPACIO EN EL DISPOSITIVO
// ---------------------------------------------------------------------------
// Un agrónomo que sale a recorrer con el celular lleno tiene que enterarse ANTES
// de salir, no al volver con 40 fotos que no se pudieron guardar.
function pedirAlmacenamientoPersistente() {
    // Sin esto, lo que guarda la app es "best effort": el sistema lo puede
    // borrar bajo presión de espacio. En iPhone, además, Safari purga a los 7
    // días si la app NO está instalada en la pantalla de inicio.
    if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persisted().then(ya => {
            if (!ya) navigator.storage.persist().catch(() => { });
        }).catch(() => { });
    }
}

function mostrarEspacioDisponible() {
    const box = document.getElementById('inf-storage-box');
    if (!box || !navigator.storage || !navigator.storage.estimate) return;
    navigator.storage.estimate().then(est => {
        const usado = est.usage || 0;
        const total = est.quota || 0;
        if (!total) return;
        const pct = Math.min(100, Math.round(usado / total * 100));
        const gb = b => (b / 1073741824).toFixed(b > 1073741824 ? 1 : 2) + ' GB';
        document.getElementById('inf-storage-detalle').textContent =
            `${gb(usado)} usados · ${gb(total - usado)} libres en este dispositivo`;
        const relleno = document.getElementById('inf-storage-relleno');
        relleno.style.width = pct + '%';
        box.classList.remove('hidden', 'inf-storage-alerta');
        if (pct >= 80) {
            box.classList.add('inf-storage-alerta');
            document.getElementById('inf-storage-detalle').textContent =
                `⚠️ Queda poco espacio: ${gb(total - usado)} libres. Sincronizá antes de salir al campo.`;
        }
    }).catch(() => { });
}

// ---------------------------------------------------------------------------
// 6. CREAR EL INFORME (desde adentro de un campo)
// ---------------------------------------------------------------------------
// Socio, establecimiento y contrato salen de la carpeta: es el encabezado que
// Pablo repite en todas las etapas, y acá no se tipea nunca.
function abrirModalNuevoInforme() {
    const campo = campoPorId(carpetaCampo);
    if (!campo) return;
    const contrato = contratoPorId(campo.Id_Contrato);
    document.getElementById('ni-contexto').textContent =
        [contrato && 'Contrato ' + contrato.Codigo, campo.Establecimiento, campo.Socio].filter(Boolean).join(' · ');
    document.getElementById('ni-fecha').value = hoyLocalISO();
    poblarResponsables(document.getElementById('ni-responsable'));
    let matricula = '';
    try { matricula = localStorage.getItem(CLAVE_MATRICULA) || ''; } catch (e) { /* sin localStorage */ }
    document.getElementById('ni-matricula').value = matricula;
    nuevoInformeSel = { tipo: nuevoInformeSel.tipo || 'siembra', alcance: 'general', lotes: [] };
    pintarModalNuevoInforme();
    document.getElementById('modal-nuevo-informe').classList.add('active');
}

function cerrarModalNuevoInforme() {
    document.getElementById('modal-nuevo-informe').classList.remove('active');
}

// Responsable: los usuarios de la app (hoja "Usuarios"), no una lista fija.
// Con la lista fija ENUMS.personal, Pablo —el agrónomo— no aparecía.
function poblarResponsables(select, valor) {
    const sesion = (typeof obtenerSesion === 'function') ? obtenerSesion() : null;
    const nombres = (typeof obtenerUsuariosApp === 'function' ? obtenerUsuariosApp() : [])
        .map(u => u.nombre).filter(Boolean);
    const elegido = valor || (sesion && sesion.nombre) || '';
    if (elegido && !nombres.includes(elegido)) nombres.unshift(elegido);
    nombres.sort((a, b) => a.localeCompare(b, 'es'));
    select.innerHTML = nombres.map(n => `<option value="${escInf(n)}">${escInf(n)}</option>`).join('');
    select.value = elegido;
}

function pintarModalNuevoInforme() {
    const campo = campoPorId(carpetaCampo);
    const lotes = (campo && campo.Lotes) || [];
    document.getElementById('ni-etapas').innerHTML = TIPOS_INFORME.map(t => `
        <button type="button" class="chip-tipo ${t.id === nuevoInformeSel.tipo ? 'activo' : ''}"
                onclick="nuevoInformeSel.tipo='${t.id}'; pintarModalNuevoInforme()">${t.emoji} ${escInf(t.label)}</button>`).join('');

    if (!lotes.length) nuevoInformeSel.alcance = 'general';
    document.getElementById('ni-alcance').innerHTML = `
        <button type="button" class="chip-tipo ${nuevoInformeSel.alcance === 'general' ? 'activo' : ''}"
                onclick="nuevoInformeSel.alcance='general'; pintarModalNuevoInforme()"><i class="fas fa-border-all"></i> Todo el campo</button>
        <button type="button" class="chip-tipo ${nuevoInformeSel.alcance === 'lotes' ? 'activo' : ''}" ${lotes.length ? '' : 'disabled'}
                onclick="nuevoInformeSel.alcance='lotes'; pintarModalNuevoInforme()"><i class="fas fa-table-cells"></i> Por lote</button>`;

    const cajaLotes = document.getElementById('ni-lotes');
    if (!lotes.length) {
        cajaLotes.innerHTML = '<p class="inf-ayuda">Este campo no tiene lotes cargados. Para informar por lote, agregalos con <b>Editar campo</b>.</p>';
    } else if (nuevoInformeSel.alcance === 'lotes') {
        cajaLotes.innerHTML = `<p class="inf-ayuda">¿Qué lotes recorriste?</p><div class="chips-frases">${lotes.map(l => `
            <button type="button" class="chip-frase ${nuevoInformeSel.lotes.includes(l.Lote) ? 'activo' : ''}"
                    onclick="toggleLoteNuevoInforme(this.dataset.lote)" data-lote="${escInf(l.Lote)}">${escInf(l.Lote)}</button>`).join('')}</div>`;
    } else {
        cajaLotes.innerHTML = '';
    }
}

function toggleLoteNuevoInforme(lote) {
    const i = nuevoInformeSel.lotes.indexOf(lote);
    if (i === -1) nuevoInformeSel.lotes.push(lote); else nuevoInformeSel.lotes.splice(i, 1);
    pintarModalNuevoInforme();
}

// La distancia entre líneas de todo el campo, si todos los lotes tienen la misma.
function distComunDelCampo(campo) {
    const dists = ((campo && campo.Lotes) || []).map(l => l.Dist_cm).filter(d => d !== undefined && d !== '');
    return dists.length && dists.every(d => d === dists[0]) ? dists[0] : '';
}

function empezarInforme() {
    const campo = campoPorId(carpetaCampo);
    if (!campo) return;
    const contrato = contratoPorId(campo.Id_Contrato) || {};
    const porLote = nuevoInformeSel.alcance === 'lotes';
    if (porLote && !nuevoInformeSel.lotes.length) { alert('Elegí al menos un lote, o cambiá a "Todo el campo".'); return; }
    const fecha = document.getElementById('ni-fecha').value;
    if (!fecha) { alert('Poné la fecha de la visita.'); return; }

    const catalogo = campo.Lotes || [];
    const lotes = porLote
        ? catalogo.filter(l => nuevoInformeSel.lotes.includes(l.Lote)).map(l => ({ Lote: l.Lote, dist_cm: l.Dist_cm === undefined ? '' : l.Dist_cm }))
        : [{ Lote: LOTE_GENERAL, dist_cm: distComunDelCampo(campo) }];
    const matricula = document.getElementById('ni-matricula').value.trim();
    try { localStorage.setItem(CLAVE_MATRICULA, matricula); } catch (e) { /* sin localStorage */ }

    informeActual = {
        Id_Informe: 'IC-' + Date.now(),
        Id_Contrato: contrato.Id_Contrato || campo.Id_Contrato,
        Codigo: contrato.Codigo || campo.Codigo_Contrato || '',
        Campania: contrato.Campania || '',
        Cultivo: contrato.Cultivo || '',
        Variedad: contrato.Variedad || '',
        Id_Campo: campo.Id_Campo,
        Establecimiento: campo.Establecimiento,
        Socio: campo.Socio || '',
        Fecha: fecha,
        Tipo: nuevoInformeSel.tipo,
        Alcance: porLote ? 'lotes' : 'general',
        Responsable: document.getElementById('ni-responsable').value,
        Matricula: matricula,
        Lotes: lotes,
        Textos: {},
        Estado: 'Borrador',
        usuario_registro: (typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''
    };
    mediaActual = [];
    cerrarModalNuevoInforme();
    guardarInformeLocal(function () {
        renderInformeActivo();
        cambiarVista('view-informe-activo');
        window.scrollTo(0, 0);
    });
}

// ---------------------------------------------------------------------------
// 7. VISTA DEL INFORME ABIERTO
// ---------------------------------------------------------------------------
function renderInformeActivo() {
    const inf = informeActual;
    if (!inf) return;
    const t = tipoInforme(inf.Tipo);

    document.getElementById('ia-titulo').textContent = `${t.emoji} ${t.label}`;
    document.getElementById('ia-subtitulo').textContent =
        [inf.Establecimiento, inf.Socio, fechaCortaAR(inf.Fecha)].filter(Boolean).join(' · ');

    const general = inf.Alcance === 'general';
    document.getElementById('ia-lotes-titulo').textContent = general ? 'Mediciones · todo el campo' : 'Mediciones por lote';
    document.getElementById('ia-btn-lote').classList.toggle('hidden', general);
    renderLotesInforme();
    renderBloquesTexto();
    renderMediaInforme();
}

// --- 7.1 Mediciones (por lote, o una sola si es de todo el campo) ---
function renderLotesInforme() {
    const inf = informeActual;
    const t = tipoInforme(inf.Tipo);
    const cont = document.getElementById('ia-lotes');
    const general = inf.Alcance === 'general';
    document.getElementById('ia-contador-lotes').textContent = general ? '' : (inf.Lotes || []).length;
    document.getElementById('ia-contador-lotes').classList.toggle('hidden', general);

    if (!inf.Lotes || inf.Lotes.length === 0) {
        cont.innerHTML = '<p class="lista-vacia">Sin lotes todavía. Tocá <b>“+ Lote”</b>.</p>';
        return;
    }

    const campo = campoPorId(inf.Id_Campo);
    const lotesCatalogo = ((campo && campo.Lotes) || []).map(x => x.Lote);

    cont.innerHTML = inf.Lotes.map((l, i) => {
        const campos = t.camposLote.map(k => campoMedicionHtml(k, l, i)).join('');
        const cabeza = general
            ? `<div class="inf-lote-general"><i class="fas fa-border-all"></i> ${escInf(LOTE_GENERAL)}</div>`
            : `<select class="inf-lote-select" onchange="setCampoLote(${i},'Lote',this.value)">
                    <option value="">— Elegí el lote —</option>
                    ${lotesCatalogo.map(x => `<option value="${escInf(x)}" ${x === l.Lote ? 'selected' : ''}>${escInf(x)}</option>`).join('')}
                    ${l.Lote && !lotesCatalogo.includes(l.Lote) ? `<option value="${escInf(l.Lote)}" selected>${escInf(l.Lote)}</option>` : ''}
                </select>
                <button type="button" class="btn-inf-borrar" onclick="eliminarLoteInforme(${i})" title="Quitar lote">
                    <i class="fas fa-trash"></i>
                </button>`;
        return `<div class="inf-lote-card">
            <div class="inf-lote-head">${cabeza}</div>
            <div class="inf-lote-campos">${campos}</div>
        </div>`;
    }).join('');
}

function campoMedicionHtml(k, l, i) {
    const def = CAMPOS_LOTE[k];
    if (!def) return '';
    const val = l[k] === undefined ? '' : l[k];
    if (def.tipo === 'poblacion') return poblacionHtml(l, i);
    if (def.tipo === 'select') {
        return `<div class="form-group">
            <label>${escInf(def.label)}</label>
            <select onchange="setCampoLote(${i},'${k}',this.value)">
                <option value="">—</option>
                ${def.opciones.map(o => `<option ${o === val ? 'selected' : ''}>${escInf(o)}</option>`).join('')}
                ${val && !def.opciones.includes(val) ? `<option selected>${escInf(val)}</option>` : ''}
            </select></div>`;
    }
    if (def.tipo === 'num') {
        return `<div class="form-group">
            <label>${escInf(def.label)}${def.unidad ? ' (' + def.unidad + ')' : ''}</label>
            <input type="text" inputmode="decimal" value="${escInf(val === '' ? '' : numAR(val))}"
                   onchange="setCampoLote(${i},'${k}',this.value)" placeholder="0">
            ${def.ayuda ? `<small class="inf-ayuda">${escInf(def.ayuda)}</small>` : ''}</div>`;
    }
    return `<div class="form-group">
        <label>${escInf(def.label)}</label>
        <input type="text" value="${escInf(val)}" placeholder="${escInf(def.placeholder || '')}"
               onchange="setCampoLote(${i},'${k}',this.value)"></div>`;
}

function agregarLoteInforme() {
    if (!informeActual) return;
    informeActual.Lotes = informeActual.Lotes || [];
    informeActual.Lotes.push({ Lote: '' });
    guardarInformeLocal(renderLotesInforme);
}

function eliminarLoteInforme(i) {
    if (!informeActual) return;
    informeActual.Lotes.splice(i, 1);
    guardarInformeLocal(renderLotesInforme);
}

function setCampoLote(i, campo, valor) {
    if (!informeActual || !informeActual.Lotes[i]) return;
    // Los numéricos se guardan como número: antes quedaba el texto tal cual, y
    // "14.3" se leía después como 143 (parseNumeroUsuario, en app.js).
    const def = CAMPOS_LOTE[campo];
    if (def && def.tipo === 'num' && String(valor).trim() !== '') valor = parseNumeroUsuario(valor);
    informeActual.Lotes[i][campo] = valor;
    // Al elegir el lote, se trae su distancia entre líneas para la población.
    if (campo === 'Lote') {
        const c = campoPorId(informeActual.Id_Campo);
        const delCatalogo = ((c && c.Lotes) || []).find(x => x.Lote === valor);
        if (delCatalogo && delCatalogo.Dist_cm !== undefined && delCatalogo.Dist_cm !== '') {
            informeActual.Lotes[i].dist_cm = delCatalogo.Dist_cm;
            aplicarPoblacion(informeActual.Lotes[i]);
            guardarInformeLocal(renderLotesInforme);
            return;
        }
    }
    // Sin re-render: el usuario puede estar tipeando en el campo de al lado.
    guardarInformeLocal();
}

// --- 7.2 Población lograda ---
// Pablo cuenta plantas en distintos puntos (en 1 m o en 3 m de surco) y con la
// distancia entre líneas lo lleva a plantas por hectárea:
//   plantas/m  = promedio de los conteos ÷ metros contados
//   plantas/ha = plantas/m × 10.000 m² ÷ distancia entre líneas (m)
function calcularPoblacion(l) {
    const metros = Number(l.metros_conteo) || 1;
    const conteos = (l.conteos || []).map(Number).filter(n => !isNaN(n));
    if (!conteos.length) return { plantas_m: '', plantas_ha: '' };
    const porMetro = conteos.reduce((a, b) => a + b, 0) / conteos.length / metros;
    const dist = Number(l.dist_cm);
    return {
        plantas_m: Math.round(porMetro * 10) / 10,
        plantas_ha: dist > 0 ? Math.round(porMetro * 10000 / (dist / 100)) : ''
    };
}

function aplicarPoblacion(l) {
    Object.assign(l, calcularPoblacion(l));
}

function textoPoblacion(l) {
    if (l.plantas_m === '' || l.plantas_m === undefined) return 'Cargá los conteos para calcular la población.';
    return `${numAR(l.plantas_m)} plantas/m` + (l.plantas_ha !== '' && l.plantas_ha !== undefined
        ? ` · ${numAR(l.plantas_ha)} plantas/ha` : ' · falta la distancia entre líneas para las plantas/ha');
}

function inputConteo(i, valor) {
    return `<input type="text" inputmode="numeric" class="inf-pob-conteo" value="${escInf(valor === undefined ? '' : numAR(valor))}"
                   placeholder="${valor === undefined ? '+' : ''}" oninput="setConteo(${i})">`;
}

function poblacionHtml(l, i) {
    const metros = Number(l.metros_conteo) || 1;
    const conteos = l.conteos || [];
    return `<div class="inf-poblacion">
        <label>Población lograda</label>
        <div class="inf-pob-opciones">
            <span>Contando plantas en</span>
            <div class="cal-vista-toggle">
                <button type="button" class="${metros === 1 ? 'activo' : ''}" onclick="setMetrosConteo(${i},1)">1 m</button>
                <button type="button" class="${metros === 3 ? 'activo' : ''}" onclick="setMetrosConteo(${i},3)">3 m</button>
            </div>
            <span>a</span>
            <input type="text" inputmode="decimal" class="inf-pob-dist" value="${escInf(l.dist_cm === undefined || l.dist_cm === '' ? '' : numAR(l.dist_cm))}"
                   placeholder="52" oninput="setDistLote(${i}, this.value)">
            <span>cm entre líneas</span>
        </div>
        <div class="inf-pob-conteos" id="pob-conteos-${i}">
            ${conteos.map(c => inputConteo(i, c)).join('')}${inputConteo(i)}
        </div>
        <div class="inf-pob-resultado" id="pob-res-${i}">${escInf(textoPoblacion(l))}</div>
    </div>`;
}

// Se actualiza en el lugar, sin volver a pintar: si no, el teclado se cierra
// cada vez que se pasa al conteo siguiente.
function setConteo(i) {
    const l = informeActual && informeActual.Lotes[i];
    const caja = document.getElementById('pob-conteos-' + i);
    if (!l || !caja) return;
    const inputs = Array.from(caja.querySelectorAll('input'));
    l.conteos = inputs.map(x => x.value.trim()).filter(v => v !== '').map(parseNumeroUsuario);
    aplicarPoblacion(l);
    if (inputs[inputs.length - 1].value.trim() !== '') caja.insertAdjacentHTML('beforeend', inputConteo(i));
    document.getElementById('pob-res-' + i).textContent = textoPoblacion(l);
    guardarInformeLocal();
}

function setDistLote(i, valor) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return;
    l.dist_cm = String(valor).trim() === '' ? '' : parseNumeroUsuario(valor);
    aplicarPoblacion(l);
    document.getElementById('pob-res-' + i).textContent = textoPoblacion(l);
    guardarInformeLocal();
}

function setMetrosConteo(i, metros) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return;
    l.metros_conteo = metros;
    aplicarPoblacion(l);
    guardarInformeLocal(renderLotesInforme);
}

// --- 7.3 Bloques narrados ---
function renderBloquesTexto() {
    const inf = informeActual;
    const t = tipoInforme(inf.Tipo);
    const cont = document.getElementById('ia-bloques-texto');
    inf.Textos = inf.Textos || {};

    const hayVoz = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

    cont.innerHTML = t.bloques.map(k => {
        const def = BLOQUES_TEXTO[k];
        if (!def) return '';
        const estado = inf.Textos[k] || { chips: [], texto: '' };
        const chips = def.chips.map(c => `
            <button type="button" class="chip-frase ${(estado.chips || []).includes(c) ? 'activo' : ''}"
                    onclick="toggleChipBloque('${k}', this.dataset.frase)" data-frase="${escInf(c)}">${escInf(c)}</button>`).join('');
        const desplegable = def.opciones
            ? `<select class="inf-bloque-select" onchange="setValorBloque('${k}', this.value)">
                    <option value="">— Elegí —</option>
                    ${def.opciones.map(o => `<option ${o === estado.valor ? 'selected' : ''}>${escInf(o)}</option>`).join('')}
               </select>`
            : '';

        return `<div class="inf-bloque">
            <div class="inf-bloque-header">
                <h3>${def.emoji} ${escInf(def.label)}</h3>
                ${hayVoz ? `<button type="button" class="btn-inf-voz" onclick="dictarBloque('${k}', this)" title="Dictar">
                    <i class="fas fa-microphone"></i></button>` : ''}
            </div>
            ${desplegable}
            ${chips ? `<div class="chips-frases">${chips}</div>` : ''}
            <textarea id="txt-bloque-${k}" class="inf-textarea" rows="2"
                      placeholder="Observaciones…"
                      onchange="setTextoBloque('${k}', this.value)">${escInf(estado.texto)}</textarea>
        </div>`;
    }).join('');
}

function estadoBloque(k) {
    informeActual.Textos = informeActual.Textos || {};
    const estado = informeActual.Textos[k] || { chips: [], texto: '' };
    estado.chips = estado.chips || [];
    informeActual.Textos[k] = estado;
    return estado;
}

function toggleChipBloque(k, frase) {
    if (!informeActual) return;
    const estado = estadoBloque(k);
    const i = estado.chips.indexOf(frase);
    if (i === -1) estado.chips.push(frase); else estado.chips.splice(i, 1);
    guardarInformeLocal(renderBloquesTexto);
}

function setValorBloque(k, valor) {
    if (!informeActual) return;
    estadoBloque(k).valor = valor;
    guardarInformeLocal();
}

function setTextoBloque(k, valor) {
    if (!informeActual) return;
    estadoBloque(k).texto = valor;
    guardarInformeLocal();
}

// Dictado por voz. Necesita señal (el reconocimiento corre en el servidor del
// navegador), así que es un extra: sin internet los chips y el teclado siguen.
function dictarBloque(k, boton) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) return;
    const rec = new Rec();
    rec.lang = 'es-AR';
    rec.interimResults = false;
    rec.continuous = false;
    boton.classList.add('grabando');
    rec.onresult = function (ev) {
        const texto = ev.results[0][0].transcript;
        const ta = document.getElementById('txt-bloque-' + k);
        const nuevo = (ta.value ? ta.value.trim() + ' ' : '') + texto;
        ta.value = nuevo;
        setTextoBloque(k, nuevo);
    };
    rec.onerror = function () { alert('No se pudo escuchar. Probá de nuevo o escribilo.'); };
    rec.onend = function () { boton.classList.remove('grabando'); };
    rec.start();
}

// ---------------------------------------------------------------------------
// 8. MEDIA (foto / video / audio)
// ---------------------------------------------------------------------------
// Las fotos se comprimen a 1280 px y se les estampa la etiqueta del lote, que
// es lo que hoy hacen a mano con otra app. Los videos y audios se guardan tal
// cual: recomprimir video en el navegador es lento y de calidad dudosa, y el
// archivo se va a WhatsApp desde acá igual.
function agregarMediaInforme(input) {
    if (!informeActual || !input.files || !input.files.length) return;
    const archivos = Array.from(input.files);
    input.value = ''; // permite volver a elegir el mismo archivo

    const etiqueta = etiquetaSugerida();
    let pendientes = archivos.length;

    archivos.forEach(file => {
        const esImagen = file.type.indexOf('image/') === 0;
        const seguir = blob => {
            guardarMediaEnDB({
                Id_Informe: informeActual.Id_Informe,
                Tipo: esImagen ? 'foto' : (file.type.indexOf('video/') === 0 ? 'video' : 'audio'),
                Nombre: file.name || ('archivo.' + (file.type.split('/')[1] || 'bin')),
                MimeType: blob.type || file.type,
                Etiqueta: etiqueta,
                Lote: (informeActual.Lotes && informeActual.Lotes.length === 1) ? informeActual.Lotes[0].Lote : '',
                Tamanio: blob.size,
                Blob: blob,
                Estado_Subida: 'solo_local'
            }, () => {
                if (--pendientes === 0) cargarMediaDelInforme(renderMediaInforme);
            });
        };
        if (esImagen) comprimirYEtiquetar(file, etiqueta, seguir);
        else seguir(file);
    });
}

// La etiqueta que se estampa en la foto: "Don Manuel · 9F · 14,3 sem/m".
// Es exactamente el rótulo que hoy ponen a mano en las fotos del grupo.
function etiquetaSugerida() {
    const inf = informeActual;
    if (!inf) return '';
    const l = (inf.Lotes || [])[0];
    const lugar = [inf.Establecimiento, l && l.Lote && l.Lote !== LOTE_GENERAL ? l.Lote : ''].filter(Boolean).join(' · ');
    if (!l) return lugar || inf.Codigo || '';
    const t = tipoInforme(inf.Tipo);
    const clave = t.camposLote.find(k => CAMPOS_LOTE[k] && CAMPOS_LOTE[k].tipo === 'num' && l[k] !== undefined && l[k] !== '');
    let dato = '';
    if (t.camposLote.includes('poblacion') && l.plantas_m !== undefined && l.plantas_m !== '') dato = `${numAR(l.plantas_m)} pl/m`;
    else if (clave) dato = conUnidad(numAR(parseNumeroUsuario(l[clave])), CAMPOS_LOTE[clave].unidad);
    return [lugar, dato].filter(Boolean).join(' · ');
}

function comprimirYEtiquetar(file, etiqueta, cb) {
    const reader = new FileReader();
    reader.onload = function (ev) {
        const img = new Image();
        img.onload = function () {
            const maxW = 1280;
            const escala = Math.min(1, maxW / img.width);
            const w = Math.round(img.width * escala);
            const h = Math.round(img.height * escala);
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);

            if (etiqueta) {
                const fs = Math.max(14, Math.round(h * 0.035));
                ctx.font = `700 ${fs}px Arial, sans-serif`;
                const texto = etiqueta;
                const ancho = ctx.measureText(texto).width + fs;
                const alto = fs * 1.9;
                const x = w - ancho - fs * 0.6;
                const y = h - alto - fs * 0.6;
                ctx.fillStyle = 'rgba(255,255,255,0.92)';
                ctx.fillRect(x, y, ancho, alto);
                ctx.fillStyle = '#1a1a1a';
                ctx.textBaseline = 'middle';
                ctx.fillText(texto, x + fs * 0.5, y + alto / 2);
            }

            canvas.toBlob(b => cb(b || file), 'image/jpeg', 0.72);
        };
        img.onerror = function () { cb(file); }; // si no se puede procesar, va el original
        img.src = ev.target.result;
    };
    reader.onerror = function () { cb(file); };
    reader.readAsDataURL(file);
}

function guardarMediaEnDB(registro, cb) {
    if (!db || !db.objectStoreNames.contains('informes_media')) { if (cb) cb(); return; }
    const tx = db.transaction(['informes_media'], 'readwrite');
    const req = tx.objectStore('informes_media').add(registro);
    req.onsuccess = function () { if (cb) cb(); };
    req.onerror = function (ev) {
        console.error('[informes] No se pudo guardar la media:', ev.target.error);
        alert('⚠️ No se pudo guardar el archivo en este celular.\n\nPuede que no quede espacio. Fijate la barra de arriba.');
        if (cb) cb();
    };
}

function cargarMediaDelInforme(cb) {
    mediaActual.forEach(m => { if (m.url) URL.revokeObjectURL(m.url); });
    mediaActual = [];
    if (!db || !informeActual || !db.objectStoreNames.contains('informes_media')) { if (cb) cb(); return; }
    const tx = db.transaction(['informes_media'], 'readonly');
    const idx = tx.objectStore('informes_media').index('por_informe');
    idx.getAll(informeActual.Id_Informe).onsuccess = function (e) {
        mediaActual = (e.target.result || []).map(m => {
            // objectURL solo para mostrar: el Blob sigue viviendo en IndexedDB,
            // no se duplica en memoria.
            const copia = Object.assign({}, m);
            copia.url = m.Blob ? URL.createObjectURL(m.Blob) : '';
            return copia;
        });
        if (cb) cb();
    };
}

function renderMediaInforme() {
    const cont = document.getElementById('ia-media');
    if (!cont) return;
    document.getElementById('ia-contador-media').textContent = mediaActual.length;

    if (mediaActual.length === 0) {
        cont.innerHTML = '<p class="lista-vacia">Sin fotos ni videos todavía.</p>';
        return;
    }

    const kb = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';

    cont.innerHTML = mediaActual.map((m, i) => {
        const vista = m.Tipo === 'foto'
            ? `<img src="${m.url}" alt="${escInf(m.Etiqueta)}">`
            : (m.Tipo === 'video'
                ? `<video src="${m.url}" controls preload="metadata"></video>`
                : `<div class="inf-media-audio"><i class="fas fa-microphone-lines"></i><audio src="${m.url}" controls></audio></div>`);
        return `<div class="inf-media-item">
            ${vista}
            <div class="inf-media-pie">
                <span>${escInf(m.Etiqueta || m.Nombre)} · ${kb(m.Tamanio || 0)}</span>
                <button type="button" class="btn-inf-borrar" onclick="eliminarMediaInforme(${m.id})" title="Quitar"><i class="fas fa-trash"></i></button>
            </div>
        </div>`;
    }).join('');
}

function eliminarMediaInforme(id) {
    if (!db) return;
    if (!confirm('¿Quitar este archivo del informe?')) return;
    const tx = db.transaction(['informes_media'], 'readwrite');
    tx.objectStore('informes_media').delete(id).onsuccess = function () {
        cargarMediaDelInforme(renderMediaInforme);
        mostrarEspacioDisponible();
    };
}

// ---------------------------------------------------------------------------
// 9. EL MENSAJE DE WHATSAPP  ← el producto final del submódulo
// ---------------------------------------------------------------------------
// Encabezado igual en todas las etapas (Socio, Establecimiento, Fecha: el que
// usa Pablo), después las mediciones y después los bloques narrados.
function generarMensajeInforme(inf) {
    const t = tipoInforme(inf.Tipo);
    const L = [];

    L.push(`👇🏻 CTTO ${inf.Codigo || ''}`);
    if (inf.Socio) L.push(`🤝 Socio: ${inf.Socio}`);
    if (inf.Establecimiento) L.push(`🏡 Establecimiento: ${inf.Establecimiento}`);
    L.push(`📅 ${fechaCortaAR(inf.Fecha)}`);
    L.push('');
    L.push(`${t.emoji} ${t.titulo}${inf.Cultivo ? ' — ' + inf.Cultivo : ''}`);
    if (inf.Variedad) L.push(`🌱 Variedad: ${inf.Variedad}`);

    // Mediciones: una tarjeta por lote, o una sola si es de todo el campo
    (inf.Lotes || []).filter(l => l.Lote).forEach(l => {
        const lineas = t.camposLote.map(k => valorMedicion(k, l)).filter(Boolean);
        L.push('');
        L.push(`🔹 ${l.Lote}`);
        lineas.forEach(x => L.push(`* ${x}`));
    });

    // Bloques narrados: lo elegido en la lista + los chips + lo escrito a mano.
    t.bloques.forEach(k => {
        const def = BLOQUES_TEXTO[k];
        const texto = textoBloque(def, (inf.Textos || {})[k]);
        if (!texto) return;
        L.push('');
        L.push(`${def.emoji} ${def.label}: ${texto}`);
    });

    if (inf.Responsable) {
        L.push('');
        L.push(`👤 ${inf.Responsable}${inf.Matricula ? ' — Mat. ' + inf.Matricula : ''}`);
    }

    return L.join('\n');
}

// "Etiqueta: valor" de una medición, o '' si no se cargó.
function valorMedicion(k, l) {
    const def = CAMPOS_LOTE[k];
    if (!def) return '';
    if (def.tipo === 'poblacion') {
        if (l.plantas_m === undefined || l.plantas_m === '') return '';
        const n = (l.conteos || []).length;
        const detalle = [n ? `${n} conteo${n === 1 ? '' : 's'} en ${Number(l.metros_conteo) || 1} m` : '',
                         l.dist_cm !== undefined && l.dist_cm !== '' ? `a ${numAR(l.dist_cm)} cm` : ''].filter(Boolean).join(', ');
        const ha = l.plantas_ha !== undefined && l.plantas_ha !== '' ? ` · ${numAR(l.plantas_ha)} pl/ha` : '';
        return `${def.label}: ${numAR(l.plantas_m)} pl/m${ha}${detalle ? ` (${detalle})` : ''}`;
    }
    const v = l[k];
    if (v === undefined || v === null || String(v).trim() === '') return '';
    if (def.tipo === 'num') return `${def.label}: ${conUnidad(numAR(parseNumeroUsuario(v)), def.unidad)}`;
    return def.label === 'Nota' ? String(v) : `${def.label}: ${v}`;
}

function textoBloque(def, estado) {
    if (!def || !estado) return '';
    const partes = [];
    if (estado.valor) partes.push(estado.valor + '.');
    if (estado.chips && estado.chips.length) partes.push(unirFrases(estado.chips, def.listado));
    if (estado.texto && estado.texto.trim()) partes.push(estado.texto.trim());
    return partes.join(' ');
}

// Los bloques de enumeración (malezas, plagas) se leen como lista —
// "parietaria, peludilla, malva y girasol guacho" — igual que los escriben hoy.
// Los demás son afirmaciones sueltas y van separadas por punto.
// "6 cm" lleva espacio; "3%" no. Detalle chico que se nota en el mensaje.
function conUnidad(valor, unidad) {
    if (!unidad) return String(valor);
    return unidad === '%' ? valor + '%' : valor + ' ' + unidad;
}

function unirFrases(chips, esListado) {
    if (!chips.length) return '';
    if (!esListado) return chips.join('. ') + '.';
    const items = chips.map((c, i) => i === 0 ? c : c.charAt(0).toLowerCase() + c.slice(1));
    if (items.length === 1) return items[0] + '.';
    return items.slice(0, -1).join(', ') + ' y ' + items[items.length - 1] + '.';
}

function armarMensajeInforme() {
    if (!informeActual) return;
    document.getElementById('inf-mensaje-texto').value = generarMensajeInforme(informeActual);
    document.getElementById('modal-mensaje-informe').classList.add('active');
}

function cerrarMensajeInforme() {
    document.getElementById('modal-mensaje-informe').classList.remove('active');
}

function copiarMensajeInforme() {
    const ta = document.getElementById('inf-mensaje-texto');
    const texto = ta.value;
    const exito = () => alert('✅ Mensaje copiado. Pegalo en el grupo.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(exito).catch(() => { ta.select(); document.execCommand('copy'); exito(); });
    } else {
        ta.select(); document.execCommand('copy'); exito();
    }
}

// Compartir: el texto + los archivos, en una sola hoja de compartir del celular.
// Si el navegador no sabe compartir archivos, va el texto solo y se avisa.
async function compartirInforme() {
    const texto = document.getElementById('inf-mensaje-texto').value;
    const archivos = mediaActual
        .filter(m => m.Blob)
        .map(m => new File([m.Blob], nombreArchivoMedia(m), { type: m.MimeType || m.Blob.type }));

    try {
        if (archivos.length && navigator.canShare && navigator.canShare({ files: archivos })) {
            await navigator.share({ text: texto, files: archivos });
            return;
        }
        if (navigator.share) {
            await navigator.share({ text: texto });
            if (archivos.length) alert('Se compartió el texto. Este navegador no puede mandar los archivos juntos: adjuntalos a mano desde la galería.');
            return;
        }
        copiarMensajeInforme();
    } catch (err) {
        if (err && err.name === 'AbortError') return; // el usuario canceló: no es un error
        console.error('[informes] No se pudo compartir:', err);
        copiarMensajeInforme();
    }
}

function nombreArchivoMedia(m) {
    const ext = (m.MimeType || '').split('/')[1] || 'jpg';
    const base = (m.Etiqueta || m.Nombre || 'archivo').replace(/[^\w\-]+/g, '_').slice(0, 40);
    return `${base}_${m.id}.${ext}`;
}

// ---------------------------------------------------------------------------
// 10. PERSISTENCIA LOCAL Y SINCRONIZACIÓN DE INFORMES
// ---------------------------------------------------------------------------
// Guardar en el dispositivo es instantáneo y va en CADA cambio: nunca hay un
// "guardar" que se pueda olvidar. Subir al servidor, en cambio, va con retraso.
//
// Por qué el retraso: cargar un informe son decenas de cambios (cada número de
// cada lote, cada chip). Un POST por cambio serían decenas de ejecuciones de
// Apps Script para un informe, y la cuota de runtime es de 6 h por DÍA para
// toda la app — correos y guardado de cargas incluidos. Con 4 segundos de
// espera, una carga entera termina siendo un par de subidas.
let _timerSyncInformes = null;
function agendarSyncInformes() {
    if (!navigator.onLine) return;
    clearTimeout(_timerSyncInformes);
    _timerSyncInformes = setTimeout(sincronizarInformesPendientes, 4000);
}

function guardarInformeLocal(cb) {
    if (!db || !informeActual || !db.objectStoreNames.contains('informes_campo')) { if (cb) cb(); return; }
    informeActual._synced = false;
    const tx = db.transaction(['informes_campo'], 'readwrite');
    const store = tx.objectStore('informes_campo');
    const req = (informeActual.id !== undefined) ? store.put(informeActual) : store.add(informeActual);
    req.onsuccess = function (e) {
        if (informeActual.id === undefined) informeActual.id = e.target.result;
        agendarSyncInformes();
        if (cb) cb();
    };
    req.onerror = function (ev) {
        console.error('[informes] No se pudo guardar el informe:', ev.target.error);
        if (cb) cb();
    };
}

function obtenerInformesLocales() {
    return new Promise(resolve => {
        if (typeof db === 'undefined' || !db || !db.objectStoreNames.contains('informes_campo')) { resolve([]); return; }
        try {
            const tx = db.transaction(['informes_campo'], 'readonly');
            const req = tx.objectStore('informes_campo').getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        } catch (e) { resolve([]); }
    });
}

// Sube SOLO el texto del informe (2 KB). La media se queda en el dispositivo
// hasta la Fase 3 (subida directa a Drive). Ver DOCUMENTACION_PRODUCCION_V2.md §6.
// De paso sube los contratos y campos pendientes.
function sincronizarInformesPendientes() {
    sincronizarEstructura();
    if (!db || !navigator.onLine || typeof WEB_APP_URL === 'undefined' || WEB_APP_URL.includes('AQUÍ_VA')) return;
    if (!db.objectStoreNames.contains('informes_campo')) return;

    const tx = db.transaction(['informes_campo'], 'readonly');
    tx.objectStore('informes_campo').getAll().onsuccess = function (e) {
        (e.target.result || []).filter(x => x._synced === false).forEach(function (item) {
            const payload = Object.assign({ _accion: 'actualizar_informe' }, item);
            delete payload.id;
            delete payload._synced;
            // El backend guarda los bloques narrados ya resueltos a texto: el
            // Sheet es para leer, no para volver a armar la frase.
            payload.Textos_Plano = JSON.stringify(item.Textos || {});
            payload.Mensaje = generarMensajeInforme(item);

            enviarAlBackend(payload)
                .then(function (r) {
                    // enviarAlBackend resuelve también cuando NO pudo leer la
                    // respuesta (sinConfirmar): eso no es una confirmación.
                    if (!r || !r.confirmado) return;
                    const up = db.transaction(['informes_campo'], 'readwrite');
                    const store = up.objectStore('informes_campo');
                    store.get(item.id).onsuccess = function (ev) {
                        const rec = ev.target.result;
                        if (!rec) return;
                        // Si se editó mientras viajaba el envío, lo confirmado es la
                        // versión vieja: queda pendiente y la nueva sale en la próxima pasada.
                        if (JSON.stringify(rec) !== JSON.stringify(item)) return;
                        rec._synced = true;
                        store.put(rec);
                        if (informeActual && informeActual.id === item.id) informeActual._synced = true;
                    };
                })
                .catch(function (err) {
                    // Queda con _synced:false y se reintenta en la próxima pasada.
                    console.error('[informes] No se pudo sincronizar:', err);
                });
        });
    };
}

function cargarInformesDesdeGoogle() {
    if (!navigator.onLine || typeof WEB_APP_URL === 'undefined' || WEB_APP_URL.includes('AQUÍ_VA')) return;
    fetch(urlBackend("read_informes"))
        .then(res => res.json())
        .then(data => {
            // Mismo cuidado que en Calidad y Producción: un filtro que da cero
            // puede ser "no hay informes" o "me mandaron otra cosa".
            const pareceInformes = Array.isArray(data) && (data.length === 0 || data.some(x => x && x.Id_Informe));
            if (pareceInformes) informesRemotos = data.filter(x => x && x.Id_Informe);
            else console.warn('[informes] El servidor devolvió algo que no son informes; se conserva lo que había.');
            refrescarSiVisible();
        })
        .catch(err => console.error('[informes] Error cargando informes:', err));
}

// ---------------------------------------------------------------------------
// 11. ABRIR, BORRAR Y VOLVER
// ---------------------------------------------------------------------------
function abrirInformeDesdeLista(i) {
    const x = informesPintados[i];
    if (!x) return;
    informeActual = JSON.parse(JSON.stringify(x));
    informeActual.Lotes = informeActual.Lotes || [];
    informeActual.Textos = informeActual.Textos || {};
    if (x.id !== undefined) informeActual.id = x.id;
    cargarMediaDelInforme(function () {
        renderInformeActivo();
        cambiarVista('view-informe-activo');
        window.scrollTo(0, 0);
    });
}

// Borra el informe en los tres lados: el Sheet, el store local y su media.
// La media va primero: si se borrara el informe y fallara lo otro, quedarían
// gigabytes de video huérfanos en el celular sin ninguna pantalla que los muestre.
function eliminarInformeActual() {
    if (!informeActual) return;
    if (!confirm('¿Eliminar este informe?\n\nSe borran también las fotos y videos guardados en este celular. No se puede deshacer.')) return;

    const id = informeActual.Id_Informe;
    const idLocal = informeActual.id;

    if (db && db.objectStoreNames.contains('informes_media')) {
        const txM = db.transaction(['informes_media'], 'readwrite');
        const store = txM.objectStore('informes_media');
        store.index('por_informe').getAllKeys(id).onsuccess = function (e) {
            (e.target.result || []).forEach(k => store.delete(k));
        };
    }

    const seguir = function () {
        if (navigator.onLine && typeof enviarAlBackend === 'function') {
            enviarAlBackend({ _accion: 'eliminar_informe', Id_Informe: id })
                .catch(err => console.error('[informes] No se pudo borrar en el servidor:', err));
        }
        informesRemotos = informesRemotos.filter(x => x.Id_Informe !== id);
        informeActual = null;
        volverAListaInformes();
    };

    if (db && idLocal !== undefined && db.objectStoreNames.contains('informes_campo')) {
        const tx = db.transaction(['informes_campo'], 'readwrite');
        tx.objectStore('informes_campo').delete(idLocal).onsuccess = seguir;
    } else {
        seguir();
    }
}

// Vuelve a la carpeta del campo del informe (que sigue abierta). Saca el
// informe del historial: si no, la flecha de atrás volvía a abrirlo.
function volverAListaInformes() {
    mediaActual.forEach(m => { if (m.url) URL.revokeObjectURL(m.url); });
    mediaActual = [];
    if (typeof vistaHistorialNavegacion !== 'undefined' &&
        vistaHistorialNavegacion[vistaHistorialNavegacion.length - 1] === 'view-informe-activo') vistaHistorialNavegacion.pop();
    cambiarVista('view-informes-campo');
    renderInformesCampo();
    mostrarEspacioDisponible();
}

// Reintento cuando vuelve la señal, igual que el resto de la app.
window.addEventListener('online', function () {
    sincronizarInformesPendientes();
    cargarEstructuraDesdeGoogle();
    cargarInformesDesdeGoogle();
});
