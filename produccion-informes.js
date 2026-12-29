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

// Estados fenológicos. El garbanzo tiene escala propia: emerge con los
// cotiledones bajo tierra (no hay VC) y los estadios vegetativos se cuentan
// por nudos del tallo principal. Fuente: "El cultivo de garbanzo en Argentina"
// (Carreras, Mazzuferi y Karlin, eds., UNC), Tabla 5.1, pág. 93.
// Las demás legumbres (poroto mung) usan la escala tipo soja, sin descripción.
const ESTADIOS = ['VE', 'VC', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10', 'V11', 'V12', 'Vn',
                  'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8'];
const ESTADIOS_GARBANZO = [
    ['VE', 'Emergencia de la plántula sobre el suelo'],
    ['V1', '1er nudo sobre el suelo (hojas modificadas)'],
    ['V2', '2º nudo: 1ª hoja estipulada']
].concat([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(n => ['V' + n, n + ' nudos con hojas desarrolladas']), [
    ['R1', 'Inicio de floración: una flor abierta'],
    ['R2', 'La mayoría de las flores abiertas'],
    ['R3', 'Inicio de formación de vainas'],
    ['R4', 'Vainas de tamaño máximo, aplanadas'],
    ['R5', 'Inicio de formación de semilla en la vaina'],
    ['R6', 'Semillas llenan la vaina, que se redondea'],
    ['R7', 'Hojas viran de color; 50% de vainas amarillas'],
    ['R8', '90% de vainas amarillo-marrón']
]);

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
        camposLote: ['agua_util', 'nota'],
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
        camposLote: ['humedad', 'prof_cm', 'densidad'],
        bloques: ['inoculado', 'plagas', 'malezas', 'acciones']
    },
    // Emergencia y Etapas posteriores se unificaron (prueba del 29/12). Los
    // componentes del rinde aparecen según el estadio (ver componentesHtml).
    {
        id: 'posemergencia', label: 'Post emergencia', emoji: '🌿',
        titulo: '2ª etapa — Post emergencia',
        camposLote: ['estadio', 'poblacion', 'componentes'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'otras_obs', 'acciones']
    },
    {
        id: 'secado', label: 'Secado', emoji: '☀️',
        titulo: 'Etapa de secado',
        camposLote: ['estadio', 'componentes', 'madurez'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'otras_obs', 'acciones_secado']
    },
    // Retiradas: no se ofrecen para informes nuevos, pero los que ya se
    // cargaron se siguen abriendo y mostrando.
    {
        id: 'emergencia', label: 'Emergencia', emoji: '📏', retirado: true,
        titulo: '2ª etapa — Emergencia',
        camposLote: ['estadio', 'poblacion'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'acciones']
    },
    {
        id: 'posteriores', label: 'Etapas posteriores', emoji: '🌾', retirado: true,
        titulo: 'Seguimiento — etapas posteriores',
        camposLote: ['estadio', 'rinde_est'],
        bloques: ['plagas', 'enfermedades', 'malezas', 'otras_obs', 'acciones']
    }
];

// Los campos que puede tener la medición de un lote. `unidad` va en el mensaje.
// "poblacion" es especial: se cargan conteos y la app calcula plantas/ha.
const CAMPOS_LOTE = {
    humedad:       { label: 'Humedad de la cama de siembra', tipo: 'select',
                     opciones: ['Muy buena', 'Buena', 'Justa', 'Escasa', 'Excesiva'] },
    prof_cm:       { label: 'Profundidad de siembra', tipo: 'num', unidad: 'cm' },
    sem_m:         { label: 'Densidad de siembra', tipo: 'num', unidad: 'sem/m' },
    estadio:       { label: 'Estado fenológico', tipo: 'estadio' },
    poblacion:     { label: 'Población lograda', tipo: 'surco', surco: 'poblacion' },
    densidad:      { label: 'Densidad de siembra lograda', tipo: 'surco', surco: 'densidad' },
    componentes:   { label: 'Componentes del rinde', tipo: 'componentes' },
    madurez:       { label: 'Madurez', tipo: 'madurez' },
    vainas_planta: { label: 'Vainas por planta', tipo: 'num', unidad: '' },
    rinde_est:     { label: 'Rinde estimado', tipo: 'num', unidad: 'kg/ha',
                     ayuda: 'Por conteo de vainas, en etapas reproductivas avanzadas' },
    kg:            { label: 'Kg enviados', tipo: 'num', unidad: 'kg' },
    agua_util:     { label: 'Agua útil', tipo: 'agua_util' },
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

// Ubicaciones (lotes, puntos de medición): lat/lon sueltos, '' si no se marcó.
function tienePunto(lat, lon) {
    const ok = v => v !== undefined && v !== null && v !== '' && !isNaN(Number(v));
    return ok(lat) && ok(lon);
}
function textoPunto(lat, lon) { return Number(lat).toFixed(5) + ', ' + Number(lon).toFixed(5); }
function urlMapa(lat, lon) { return 'https://www.google.com/maps?q=' + Number(lat) + ',' + Number(lon); }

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
        await completarUbicacionesPendientes();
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
    // Desplegables compartidos (listas.js): lo que agrega uno lo ven todos.
    // Un contrato nuevo arranca en la campaña del último que se cargó (la más
    // nueva de la lista puede ser la que viene, no la que se está trabajando).
    const ultimo = leerEstructura().contratos.slice(-1)[0];
    poblarSelectLista(document.getElementById('mc-campania'), 'campania', undefined, c ? c.Campania || '' : ((ultimo && ultimo.Campania) || ''));
    poblarSelectLista(document.getElementById('mc-cultivo'), 'cultivo', undefined, c ? c.Cultivo || '' : '');
    pintarVariedadesContrato(c ? c.Variedad || '' : '');
    document.getElementById('mc-observaciones').value = c ? c.Observaciones || '' : '';
    document.getElementById('mc-socio-nuevo').value = '';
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

// Variedad depende del cultivo: con Garbanzo muestra solo las de garbanzo.
function pintarVariedadesContrato(valor) {
    poblarSelectLista(document.getElementById('mc-variedad'), 'variedad',
        document.getElementById('mc-cultivo').value, valor, { sinPadre: 'Elegí primero el cultivo' });
}

function cambioCultivoContrato(select) {
    if (cambioSelectLista(select, 'cultivo', undefined, 'cultivo')) pintarVariedadesContrato('');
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
        Campania: valorSelectLista('mc-campania'),
        Cultivo: valorSelectLista('mc-cultivo'),
        Variedad: valorSelectLista('mc-variedad'),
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

function valorSelectLista(id) {
    const v = document.getElementById(id).value.trim();
    return v === OPCION_AGREGAR ? '' : v;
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
    document.getElementById('mca-provincia').value = c ? c.Provincia || '' : '';
    document.getElementById('mca-localidad').value = c ? c.Localidad || '' : '';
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
            <button type="button" class="btn-inf-ubicar${tienePunto(l.Lat, l.Lon) ? ' ubicado' : ''}" onclick="ubicarLoteModalCampo(${i})"
                    title="${tienePunto(l.Lat, l.Lon) ? escInf(textoPunto(l.Lat, l.Lon)) : 'Marcar dónde está el lote'}">
                <i class="fas fa-location-dot"></i></button>
            <button type="button" class="btn-inf-borrar" onclick="quitarLoteModalCampo(${i})" title="Quitar lote"><i class="fas fa-trash"></i></button>
        </div>`).join('')
        : '<p class="inf-ayuda">Sin lotes. Si el informe va a ser siempre de todo el campo, no hace falta cargarlos.</p>';
    document.getElementById('mca-lotes-cab').classList.toggle('hidden', !lotes.length);
}

function agregarLoteModalCampo() {
    campoEnEdicion.Lotes = campoEnEdicion.Lotes || [];
    // La distancia entre líneas no va acá: se mide en el informe, al contar plantas.
    campoEnEdicion.Lotes.push({ Lote: '' });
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
    }).map(l => ({ Lote: String(l.Lote).trim(), Sup_ha: l.Sup_ha, Dist_cm: l.Dist_cm, Lat: l.Lat, Lon: l.Lon }));

    // El socio ya no se elige por campo (pedido del 29/12): los socios son del
    // contrato. Un campo viejo que tenía uno lo conserva.
    const campo = {
        Id_Campo: id,
        Id_Contrato: contrato.Id_Contrato,
        Codigo_Contrato: contrato.Codigo,
        Establecimiento: establecimiento,
        Socio: campoEnEdicion.Socio || '',
        Provincia: document.getElementById('mca-provincia').value.trim(),
        Localidad: document.getElementById('mca-localidad').value.trim(),
        Lotes: lotes,
        usuario_registro: campoEnEdicion.usuario_registro ||
            ((typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : ''),
        _synced: false
    };
    const i = e.campos.findIndex(c => c.Id_Campo === id);
    if (i === -1) e.campos.push(campo); else e.campos[i] = campo;
    guardarEstructura(e);
    cerrarModalCampo();
    if (i === -1) carpetaCampo = id;
    renderInformesCampo();
    sincronizarEstructura();
}

// Ubicación del lote: se marca en el mapa (o con el GPS, parado en el lote).
// Con el primer lote ubicado, Provincia y Localidad se completan solas si
// estaban vacías; si las escribió alguien a mano, no se pisan.
function ubicarLoteModalCampo(i) {
    const l = campoEnEdicion && campoEnEdicion.Lotes[i];
    if (!l) return;
    elegirPuntoEnMapa('Ubicación del lote ' + (l.Lote || ''), l.Lat, l.Lon, punto => {
        l.Lat = punto.lat;
        l.Lon = punto.lon;
        pintarLotesModalCampo();
        completarProvinciaLocalidad(punto);
    });
}

async function completarProvinciaLocalidad(punto) {
    const prov = document.getElementById('mca-provincia');
    const loc = document.getElementById('mca-localidad');
    if (prov.value.trim() && loc.value.trim()) return;
    const u = await ubicacionDePunto(punto.lat, punto.lon);
    if (!u) {
        if (!prov.value.trim()) prov.placeholder = navigator.onLine ? 'No se encontró: escribila' : 'Sin señal: escribila o se completa después';
        return;
    }
    if (!prov.value.trim()) prov.value = u.provincia;
    if (!loc.value.trim()) loc.value = u.localidad;
}

// Provincia y localidad de un punto, con Georef (API oficial de datos.gob.ar,
// gratis y sin clave). Fuera de un municipio (pasa en Córdoba) devuelve el
// departamento. null si no hay señal o el punto no es de Argentina.
async function ubicacionDePunto(lat, lon) {
    if (!navigator.onLine || !tienePunto(lat, lon)) return null;
    try {
        const res = await fetch(`https://apis.datos.gob.ar/georef/api/ubicacion?lat=${Number(lat)}&lon=${Number(lon)}`);
        const u = (await res.json()).ubicacion || {};
        const provincia = u.provincia && u.provincia.nombre;
        if (!provincia) return null;
        return { provincia, localidad: (u.municipio && u.municipio.nombre) || (u.departamento && u.departamento.nombre) || '' };
    } catch (err) {
        console.warn('[informes] No se pudo averiguar la localidad:', err);
        return null;
    }
}

// Un campo guardado sin señal con lotes ubicados pero sin provincia: se
// completa antes de subirlo, cuando vuelve la conexión.
async function completarUbicacionesPendientes() {
    const e = leerEstructura();
    for (const c of e.campos) {
        if (c.Provincia || c._error) continue;
        const l = (c.Lotes || []).find(x => tienePunto(x.Lat, x.Lon));
        if (!l) continue;
        const u = await ubicacionDePunto(l.Lat, l.Lon);
        if (!u) return; // sin señal o sin respuesta: se intenta la próxima vez
        const fresco = leerEstructura();
        const item = fresco.campos.find(x => x.Id_Campo === c.Id_Campo);
        if (!item || item.Provincia) continue;
        item.Provincia = u.provincia;
        item.Localidad = item.Localidad || u.localidad;
        item._synced = false;
        guardarEstructura(fresco);
    }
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
        if (typeof cargarListasDesdeGoogle === 'function') cargarListasDesdeGoogle();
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
            ${c.Localidad || c.Provincia ? `<div class="cal-carpeta-dato"><i class="fas fa-location-dot"></i> ${escInf([c.Localidad, c.Provincia].filter(Boolean).join(', '))}</div>` : ''}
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
        const extra = l.Sup_ha !== undefined && l.Sup_ha !== '' ? numAR(l.Sup_ha) + ' ha' : '';
        const pin = tienePunto(l.Lat, l.Lon)
            ? ` <a href="${urlMapa(l.Lat, l.Lon)}" target="_blank" rel="noopener" title="Ver en el mapa"><i class="fas fa-location-dot"></i></a>` : '';
        return `<span class="inf-lote-chip">${escInf(l.Lote)}${extra ? ` <small>${escInf(extra)}</small>` : ''}${pin}</span>`;
    }).join('');
    return `<div class="inf-ficha">
        <div class="inf-ficha-datos">
            ${c.Localidad || c.Provincia ? `<div><span>Ubicación</span><b>${escInf([c.Localidad, c.Provincia].filter(Boolean).join(', '))}</b></div>` : ''}
            ${c.Socio ? `<div><span>Socio</span><b>${escInf(c.Socio)}</b></div>` : ''}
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
        if ((t.extra || t.retirado) && !hecha) return '';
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
    nuevoInformeSel = { tipo: nuevoInformeSel.tipo || 'siembra', alcance: 'general', lotes: [] };
    if (nuevoInformeSel.tipo === 'gira' && (campo.Lotes || []).length) nuevoInformeSel.alcance = 'lotes';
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
    document.getElementById('ni-etapas').innerHTML = TIPOS_INFORME.filter(t => !t.retirado).map(t => `
        <button type="button" class="chip-tipo ${t.id === nuevoInformeSel.tipo ? 'activo' : ''}"
                onclick="elegirEtapaNuevoInforme('${t.id}')">${t.emoji} ${escInf(t.label)}</button>`).join('');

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

// La gira previa mide el agua útil lote por lote: arranca en "Por lote".
function elegirEtapaNuevoInforme(id) {
    nuevoInformeSel.tipo = id;
    const campo = campoPorId(carpetaCampo);
    if (id === 'gira' && campo && (campo.Lotes || []).length) nuevoInformeSel.alcance = 'lotes';
    pintarModalNuevoInforme();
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

async function empezarInforme() {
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
    if (nuevoInformeSel.tipo === 'posemergencia' || nuevoInformeSel.tipo === 'secado') {
        const previos = await obtenerInformesTodos();
        lotes.forEach(l => { const ref = poblacionAnterior(previos, campo.Id_Campo, l.Lote); if (ref) l.pob_anterior = ref; });
    }

    informeActual = {
        Id_Informe: 'IC-' + Date.now(),
        Id_Contrato: contrato.Id_Contrato || campo.Id_Contrato,
        Codigo: contrato.Codigo || campo.Codigo_Contrato || '',
        Campania: contrato.Campania || '',
        Cultivo: contrato.Cultivo || '',
        Variedad: contrato.Variedad || '',
        Id_Campo: campo.Id_Campo,
        Establecimiento: campo.Establecimiento,
        Provincia: campo.Provincia || '',
        Localidad: campo.Localidad || '',
        // Los socios son del contrato; un campo viejo puede traer el suyo.
        Socio: campo.Socio || (contrato.Socios || []).join(', '),
        Fecha: fecha,
        Tipo: nuevoInformeSel.tipo,
        Alcance: porLote ? 'lotes' : 'general',
        Responsable: document.getElementById('ni-responsable').value,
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
    if (def.tipo === 'surco') return surcoHtml(l, i, def.surco);
    if (def.tipo === 'agua_util') return aguaUtilHtml(l, i);
    if (def.tipo === 'estadio') return estadioHtml(l, i);
    if (def.tipo === 'componentes') return componentesHtml(l, i);
    if (def.tipo === 'madurez') return madurezHtml(l, i);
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
    if (campo === 'p100' || campo === 'rinde_est') valor = String(valor).trim() === '' ? '' : parseNumeroUsuario(valor);
    informeActual.Lotes[i][campo] = valor;
    // El estadio decide qué conteos se piden: se vuelve a pintar el lote.
    if (campo === 'estadio') { guardarInformeLocal(renderLotesInforme); return; }
    if (campo === 'p100') { recalcularLote(informeActual.Lotes[i]); pintarResultadosLote(i); }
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

// --- 7.2 Conteos en el surco: densidad (siembra) y población (post emergencia) ---
// Se cuentan semillas o plantas en varios puntos, en 1 m o en 3 m de surco, y
// con la distancia entre líneas se lleva a superficie:
//   por metro = promedio de los conteos ÷ metros contados
//   por m²    = por metro ÷ distancia entre líneas (m);   por ha = por m² × 10.000
const CONTEOS_SURCO = {
    poblacion: { label: 'Población lograda', que: 'plantas', corto: 'pl',
                 conteos: 'conteos', metros: 'metros_conteo', porM: 'plantas_m', porHa: 'plantas_ha' },
    densidad:  { label: 'Densidad de siembra lograda', que: 'semillas o plantas', corto: 'sem',
                 conteos: 'dens_conteos', metros: 'dens_metros', porM: 'sem_m', porHa: 'sem_ha' }
};

function calcularSurco(l, cfg) {
    const metros = Number(l[cfg.metros]) || 1;
    const conteos = (l[cfg.conteos] || []).map(Number).filter(n => !isNaN(n));
    if (!conteos.length) return { porM: '', porHa: '' };
    const porMetro = conteos.reduce((a, b) => a + b, 0) / conteos.length / metros;
    const dist = Number(l.dist_cm);
    return {
        porM: Math.round(porMetro * 10) / 10,
        porHa: dist > 0 ? Math.round(porMetro * 10000 / (dist / 100)) : ''
    };
}

function calcularPoblacion(l) {
    const r = calcularSurco(l, CONTEOS_SURCO.poblacion);
    return { plantas_m: r.porM, plantas_ha: r.porHa };
}

function aplicarPoblacion(l) { recalcularLote(l); }

function textoSurco(l, cfg) {
    const m = l[cfg.porM], ha = l[cfg.porHa];
    if (m === '' || m === undefined) return 'Cargá los conteos de cada punto.';
    return `${numAR(m)} ${cfg.corto}/m` + (ha !== '' && ha !== undefined
        ? ` · ${numAR(Math.round(ha / 1000) / 10)} ${cfg.corto}/m² · ${numAR(ha)} ${cfg.corto}/ha`
        : ' · falta la distancia entre líneas');
}

// Promedio con `dec` decimales, o '' si no hay valores.
function prom(valores, dec) {
    const v = (valores || []).map(Number).filter(n => !isNaN(n));
    if (!v.length) return '';
    const f = Math.pow(10, dec === undefined ? 1 : dec);
    return Math.round(v.reduce((a, b) => a + b, 0) / v.length * f) / f;
}

// Todo lo que se calcula en un lote, de una vez.
function recalcularLote(l) {
    // Sin lista de conteos no se toca: la densidad de los informes viejos se
    // cargaba a mano (sem_m) y tiene que seguir apareciendo.
    [CONTEOS_SURCO.poblacion, CONTEOS_SURCO.densidad].forEach(cfg => {
        if (!Array.isArray(l[cfg.conteos])) return;
        const r = calcularSurco(l, cfg);
        l[cfg.porM] = r.porM;
        l[cfg.porHa] = r.porHa;
    });
    if ((l.vainas_conteos || []).length) l.vainas_planta = prom(l.vainas_conteos, 1);
    if ((l.granos_conteos || []).length) l.granos_vaina = prom(l.granos_conteos, 2);
    l.rinde_calc = calcularRinde(l);
    if ((l.madurez || []).length) l.madurez_pct = calcularMadurez(l).pct;
}

// Lista de conteos que crece sola: al llenar el último aparece uno vacío.
function inputConteo(i, clave, valor) {
    return `<input type="text" inputmode="decimal" class="inf-pob-conteo" value="${escInf(valor === undefined ? '' : numAR(valor))}"
                   placeholder="${valor === undefined ? '+' : ''}" oninput="setConteos(${i},'${clave}')">`;
}

function listaConteosHtml(i, clave, valores) {
    return `<div class="inf-pob-conteos" id="cnt-${clave}-${i}">${(valores || []).map(v => inputConteo(i, clave, v)).join('')}${inputConteo(i, clave)}</div>`;
}

// Se actualiza en el lugar, sin volver a pintar: si no, el teclado se cierra
// cada vez que se pasa al conteo siguiente.
function setConteos(i, clave) {
    const l = informeActual && informeActual.Lotes[i];
    const caja = document.getElementById(`cnt-${clave}-${i}`);
    if (!l || !caja) return;
    const inputs = Array.from(caja.querySelectorAll('input'));
    l[clave] = inputs.map(x => x.value.trim()).filter(v => v !== '').map(parseNumeroUsuario);
    if (inputs[inputs.length - 1].value.trim() !== '') caja.insertAdjacentHTML('beforeend', inputConteo(i, clave));
    recalcularLote(l);
    pintarResultadosLote(i);
    guardarInformeLocal();
}

function pintarResultadosLote(i) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return;
    const poner = (id, texto) => { const el = document.getElementById(id); if (el) el.textContent = texto; };
    poner('res-poblacion-' + i, textoSurco(l, CONTEOS_SURCO.poblacion));
    poner('res-densidad-' + i, textoSurco(l, CONTEOS_SURCO.densidad));
    poner('res-componentes-' + i, textoComponentes(l));
    poner('res-madurez-' + i, textoMadurez(l));
    const rinde = document.getElementById('rinde-' + i);
    if (rinde) rinde.placeholder = l.rinde_calc !== '' ? numAR(l.rinde_calc) : '0';
}

function surcoHtml(l, i, tipo) {
    const cfg = CONTEOS_SURCO[tipo];
    const metros = Number(l[cfg.metros]) || 1;
    return `<div class="inf-poblacion">
        <label>${escInf(cfg.label)}</label>
        <div class="inf-pob-opciones">
            <span>Contando ${cfg.que} en</span>
            <div class="cal-vista-toggle">
                <button type="button" class="${metros === 1 ? 'activo' : ''}" onclick="setMetrosSurco(${i},'${tipo}',1)">1 m</button>
                <button type="button" class="${metros === 3 ? 'activo' : ''}" onclick="setMetrosSurco(${i},'${tipo}',3)">3 m</button>
            </div>
            <span>a</span>
            <input type="text" inputmode="decimal" class="inf-pob-dist" value="${escInf(l.dist_cm === undefined || l.dist_cm === '' ? '' : numAR(l.dist_cm))}"
                   placeholder="52" oninput="setDistLote(${i}, this.value)">
            <span>cm entre líneas</span>
        </div>
        ${listaConteosHtml(i, cfg.conteos, l[cfg.conteos])}
        <div class="inf-pob-resultado" id="res-${tipo}-${i}">${escInf(textoSurco(l, cfg))}</div>
    </div>`;
}

function setDistLote(i, valor) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return;
    l.dist_cm = String(valor).trim() === '' ? '' : parseNumeroUsuario(valor);
    recalcularLote(l);
    pintarResultadosLote(i);
    guardarInformeLocal();
}

function setMetrosSurco(i, tipo, metros) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return;
    l[CONTEOS_SURCO[tipo].metros] = metros;
    recalcularLote(l);
    guardarInformeLocal(renderLotesInforme);
}

// --- 7.2' Estado fenológico (escala según el cultivo) ---
function opcionesEstadio(cultivo) {
    return /garbanzo/i.test(cultivo || '') ? ESTADIOS_GARBANZO : ESTADIOS.map(c => [c, '']);
}

function textoEstadio(codigo, cultivo) {
    const e = opcionesEstadio(cultivo).find(x => x[0] === codigo);
    return e && e[1] ? `${codigo} — ${e[1]}` : String(codigo || '');
}

// R3 → 3; cualquier estadio vegetativo → 0.
function nivelReproductivo(codigo) {
    const m = /^R(\d)/.exec(String(codigo || ''));
    return m ? Number(m[1]) : 0;
}

function estadioHtml(l, i) {
    const cultivo = informeActual && informeActual.Cultivo;
    const opciones = opcionesEstadio(cultivo);
    const val = l.estadio || '';
    return `<div class="form-group">
        <label>Estado fenológico</label>
        <select onchange="setCampoLote(${i},'estadio',this.value)">
            <option value="">—</option>
            ${opciones.map(o => `<option value="${escInf(o[0])}" ${o[0] === val ? 'selected' : ''}>${escInf(textoEstadio(o[0], cultivo))}</option>`).join('')}
            ${val && !opciones.some(o => o[0] === val) ? `<option selected>${escInf(val)}</option>` : ''}
        </select>
        ${/garbanzo/i.test(cultivo || '') ? '<small class="inf-ayuda">Escala de garbanzo: los nudos se cuentan en el tallo principal.</small>' : ''}</div>`;
}

// --- 7.2'' Componentes del rinde (vainas, granos, peso de 100 granos) ---
// Rinde (kg/ha) = plantas/m² × vainas/planta × granos/vaina × peso de 100 granos (g) ÷ 100 × 10
// ("El cultivo de garbanzo en Argentina", pág. 106). La app lo propone y el
// agrónomo lo puede corregir a mano. Si en esta visita no se contaron plantas,
// se usa la última población medida en el lote (pob_anterior).
function poblacionParaRinde(l) {
    if (l.plantas_ha !== undefined && l.plantas_ha !== '') return { plantas_ha: Number(l.plantas_ha), fecha: '' };
    return l.pob_anterior && l.pob_anterior.plantas_ha ? l.pob_anterior : null;
}

function calcularRinde(l) {
    const pob = poblacionParaRinde(l);
    const vp = Number(l.vainas_planta), gv = Number(l.granos_vaina), p100 = Number(l.p100);
    if (!pob || !(vp > 0) || !(gv > 0) || !(p100 > 0)) return '';
    return Math.round(pob.plantas_ha * vp * gv * p100 / 100000 / 10) * 10;
}

function faltanParaRinde(l) {
    const f = [];
    if (!poblacionParaRinde(l)) f.push('la población');
    if (!(Number(l.vainas_planta) > 0)) f.push('vainas por planta');
    if (!(Number(l.granos_vaina) > 0)) f.push('granos por vaina');
    if (!(Number(l.p100) > 0)) f.push('el peso de 100 granos');
    return f;
}

function textoComponentes(l) {
    const partes = [];
    const nv = (l.vainas_conteos || []).length, ng = (l.granos_conteos || []).length;
    if (l.vainas_planta !== undefined && l.vainas_planta !== '') partes.push(`${numAR(l.vainas_planta)} vainas/planta${nv ? ` (${nv} planta${nv === 1 ? '' : 's'})` : ''}`);
    if (l.granos_vaina !== undefined && l.granos_vaina !== '') partes.push(`${numAR(l.granos_vaina)} granos/vaina${ng ? ` (${ng} vaina${ng === 1 ? '' : 's'})` : ''}`);
    if (l.rinde_calc !== undefined && l.rinde_calc !== '') {
        const pob = poblacionParaRinde(l);
        partes.push(`Rinde por componentes: ${numAR(l.rinde_calc)} kg/ha` + (pob && pob.fecha ? ` (con la población del ${fechaCortaAR(pob.fecha)})` : ''));
    } else {
        const f = faltanParaRinde(l);
        if (f.length < 4) partes.push('Para el rinde falta: ' + f.join(', '));
    }
    return partes.join(' · ') || 'Cargá los conteos.';
}

function componentesHtml(l, i) {
    const enSecado = informeActual && informeActual.Tipo === 'secado';
    const nivel = enSecado ? 9 : nivelReproductivo(l.estadio);
    if (nivel < 3) {
        return `<p class="inf-ayuda inf-componentes-ayuda"><i class="fas fa-circle-info"></i>
            Desde <b>R3</b> (inicio de formación de vainas) se habilita el conteo de vainas, y desde <b>R5</b> (formación de semilla)
            el de granos por vaina y el rinde estimado.</p>`;
    }
    const conGranos = nivel >= 5;
    return `<div class="inf-poblacion">
            <label>Vainas por planta</label>
            <small class="inf-ayuda">Un conteo por planta: contá varias plantas del lote.</small>
            ${listaConteosHtml(i, 'vainas_conteos', l.vainas_conteos)}
        </div>
        ${conGranos ? `<div class="inf-poblacion">
            <label>Granos por vaina</label>
            <small class="inf-ayuda">Un conteo por vaina abierta.</small>
            ${listaConteosHtml(i, 'granos_conteos', l.granos_conteos)}
        </div>
        <div class="form-group">
            <label>Peso de 100 granos (g)</label>
            <input type="text" inputmode="decimal" value="${escInf(l.p100 === undefined || l.p100 === '' ? '' : numAR(l.p100))}"
                   placeholder="Ej. 45" onchange="setCampoLote(${i},'p100',this.value)">
        </div>
        <div class="form-group">
            <label>Rinde estimado (kg/ha)</label>
            <input type="text" inputmode="decimal" id="rinde-${i}" value="${escInf(l.rinde_est === undefined || l.rinde_est === '' ? '' : numAR(l.rinde_est))}"
                   placeholder="${l.rinde_calc !== undefined && l.rinde_calc !== '' ? numAR(l.rinde_calc) : '0'}" onchange="setCampoLote(${i},'rinde_est',this.value)">
            <small class="inf-ayuda">Vacío = el calculado por componentes. Escribí otro si tu criterio dice otra cosa.</small>
        </div>` : ''}
        <div class="inf-pob-resultado inf-componentes-res" id="res-componentes-${i}">${escInf(textoComponentes(l))}</div>`;
}

// --- 7.2''' Conteo de madurez (secado) ---
// Por muestra: vainas verdes, maduras verdes y maduras secas.
//   % de madurez = (maduras verdes + maduras secas) ÷ vainas totales
function calcularMadurez(l) {
    const t = { v: 0, mv: 0, ms: 0 };
    (l.madurez || []).forEach(m => ['v', 'mv', 'ms'].forEach(c => { t[c] += Number(m[c]) || 0; }));
    const total = t.v + t.mv + t.ms;
    return Object.assign(t, { total, pct: total ? Math.round((t.mv + t.ms) / total * 100) : '' });
}

function textoMadurez(l) {
    const m = calcularMadurez(l);
    if (!m.total) return 'Cargá las vainas de cada muestra.';
    return `% de madurez: ${m.pct}% (${numAR(m.total)} vainas: ${numAR(m.v)} verdes · ${numAR(m.mv)} maduras verdes · ${numAR(m.ms)} maduras secas)`;
}

function madurezHtml(l, i) {
    const filas = (l.madurez && l.madurez.length) ? l.madurez : [{}];
    const celda = (m, j, c) => `<input type="text" inputmode="numeric" value="${escInf(m[c] === undefined || m[c] === '' ? '' : numAR(m[c]))}"
                   placeholder="0" oninput="setMadurez(${i},${j},'${c}',this.value)">`;
    return `<div class="inf-poblacion">
        <label>Conteo de madurez</label>
        <div class="inf-mad-fila inf-mad-cab"><span></span><span>Verdes</span><span>Maduras verdes</span><span>Maduras secas</span><span></span></div>
        ${filas.map((m, j) => `<div class="inf-mad-fila">
            <span class="inf-au-num">${j + 1}</span>${celda(m, j, 'v')}${celda(m, j, 'mv')}${celda(m, j, 'ms')}
            <button type="button" class="btn-inf-borrar" onclick="quitarMadurez(${i},${j})" title="Quitar muestra"><i class="fas fa-trash"></i></button>
        </div>`).join('')}
        <button type="button" class="btn-inf-agregar" onclick="agregarMadurez(${i})"><i class="fas fa-plus"></i> Muestra</button>
        <div class="inf-pob-resultado" id="res-madurez-${i}">${escInf(textoMadurez(l))}</div>
    </div>`;
}

function filasMadurez(i) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return null;
    l.madurez = l.madurez || [];
    if (!l.madurez.length) l.madurez.push({});
    return l;
}

function setMadurez(i, j, c, valor) {
    const l = filasMadurez(i);
    if (!l || !l.madurez[j]) return;
    l.madurez[j][c] = String(valor).trim() === '' ? '' : parseNumeroUsuario(valor);
    recalcularLote(l);
    pintarResultadosLote(i);
    guardarInformeLocal();
}

function agregarMadurez(i) {
    const l = filasMadurez(i);
    if (!l) return;
    l.madurez.push({});
    guardarInformeLocal(renderLotesInforme);
}

function quitarMadurez(i, j) {
    const l = filasMadurez(i);
    if (!l) return;
    l.madurez.splice(j, 1);
    recalcularLote(l);
    guardarInformeLocal(renderLotesInforme);
}

// Última población medida en ese lote (en un informe anterior del campo), para
// el rinde por componentes: en R6 nadie vuelve a contar plantas.
function poblacionAnterior(informes, idCampo, lote) {
    const delCampo = (informes || []).filter(x => x.Id_Campo === idCampo)
        .sort((a, b) => String(b.Fecha || '').localeCompare(String(a.Fecha || '')));
    for (const inf of delCampo) {
        const lotes = inf.Lotes || [];
        const l = lotes.find(x => x.Lote === lote) || (lotes.length === 1 && lotes[0].Lote === LOTE_GENERAL ? lotes[0] : null);
        if (l && Number(l.plantas_ha) > 0) return { plantas_ha: Number(l.plantas_ha), fecha: inf.Fecha || '' };
    }
    return null;
}

// --- 7.2 bis Agua útil (gira previa) ---
// Se mide en varios puntos del lote, en mm o en %, y cada punto puede llevar
// su ubicación. El informe dice el promedio y los valores de cada punto.
function calcularAguaUtil(l) {
    const vals = (l.au_puntos || []).map(p => p.v).filter(v => v !== '' && v !== undefined && !isNaN(Number(v))).map(Number);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : '';
}

function textoAguaUtil(l) {
    const n = (l.au_puntos || []).filter(p => p.v !== '' && p.v !== undefined).length;
    if (l.au_prom === '' || l.au_prom === undefined) return 'Cargá la medición de cada punto.';
    return `Promedio: ${conUnidad(numAR(l.au_prom), l.au_unidad || 'mm')} (${n} punto${n === 1 ? '' : 's'})`;
}

function filaPuntoAU(i, j, p, unidad) {
    const ubicado = tienePunto(p.lat, p.lon);
    return `<div class="inf-au-fila">
        <span class="inf-au-num">${j + 1}</span>
        <input type="text" inputmode="decimal" value="${escInf(p.v === undefined || p.v === '' ? '' : numAR(p.v))}"
               placeholder="${unidad}" oninput="setValorAU(${i},${j},this.value)">
        <button type="button" class="btn-inf-ubicar${ubicado ? ' ubicado' : ''}" onclick="ubicarPuntoAU(${i},${j})"
                title="${ubicado ? escInf(textoPunto(p.lat, p.lon)) : 'Marcar dónde se midió'}"><i class="fas fa-location-dot"></i></button>
        <button type="button" class="btn-inf-borrar" onclick="quitarPuntoAU(${i},${j})" title="Quitar punto"><i class="fas fa-trash"></i></button>
    </div>`;
}

function aguaUtilHtml(l, i) {
    const unidad = l.au_unidad || 'mm';
    // Siempre hay al menos una fila para cargar: el primer punto no pide tocar "+ Punto".
    const puntos = (l.au_puntos && l.au_puntos.length) ? l.au_puntos : [{ v: '' }];
    return `<div class="inf-poblacion">
        <label>Agua útil</label>
        <div class="inf-pob-opciones">
            <span>Medida en</span>
            <div class="cal-vista-toggle">
                <button type="button" class="${unidad === 'mm' ? 'activo' : ''}" onclick="setUnidadAU(${i},'mm')">mm</button>
                <button type="button" class="${unidad === '%' ? 'activo' : ''}" onclick="setUnidadAU(${i},'%')">%</button>
            </div>
        </div>
        <div class="inf-au-puntos">${puntos.map((p, j) => filaPuntoAU(i, j, p, unidad)).join('')}</div>
        <button type="button" class="btn-inf-agregar" onclick="agregarPuntoAU(${i})"><i class="fas fa-plus"></i> Punto</button>
        <div class="inf-pob-resultado" id="au-res-${i}">${escInf(textoAguaUtil(l))}</div>
    </div>`;
}

function puntosAU(i) {
    const l = informeActual && informeActual.Lotes[i];
    if (!l) return null;
    l.au_puntos = l.au_puntos || [];
    if (!l.au_puntos.length) l.au_puntos.push({ v: '' });
    return l;
}

// Sin re-render: el teclado no se cierra mientras se cargan los valores.
function setValorAU(i, j, valor) {
    const l = puntosAU(i);
    if (!l || !l.au_puntos[j]) return;
    l.au_puntos[j].v = String(valor).trim() === '' ? '' : parseNumeroUsuario(valor);
    l.au_prom = calcularAguaUtil(l);
    document.getElementById('au-res-' + i).textContent = textoAguaUtil(l);
    guardarInformeLocal();
}

function setUnidadAU(i, unidad) {
    const l = puntosAU(i);
    if (!l) return;
    l.au_unidad = unidad;
    guardarInformeLocal(renderLotesInforme);
}

function agregarPuntoAU(i) {
    const l = puntosAU(i);
    if (!l) return;
    l.au_puntos.push({ v: '' });
    guardarInformeLocal(() => {
        renderLotesInforme();
        const inputs = document.querySelectorAll('#ia-lotes .inf-lote-card')[i].querySelectorAll('.inf-au-fila input');
        if (inputs.length) inputs[inputs.length - 1].focus();
    });
}

function quitarPuntoAU(i, j) {
    const l = puntosAU(i);
    if (!l) return;
    l.au_puntos.splice(j, 1);
    l.au_prom = calcularAguaUtil(l);
    guardarInformeLocal(renderLotesInforme);
}

// El mapa arranca en el lote (si se ubicó al crear el campo): se mide adentro.
function ubicarPuntoAU(i, j) {
    const l = puntosAU(i);
    if (!l || !l.au_puntos[j]) return;
    const p = l.au_puntos[j];
    const c = campoPorId(informeActual.Id_Campo);
    const delCatalogo = ((c && c.Lotes) || []).find(x => x.Lote === l.Lote) || {};
    elegirPuntoEnMapa(`Punto ${j + 1}${l.Lote && l.Lote !== LOTE_GENERAL ? ' — lote ' + l.Lote : ''}`, p.lat, p.lon, punto => {
        p.lat = punto.lat;
        p.lon = punto.lon;
        guardarInformeLocal(renderLotesInforme);
    }, { lat: delCatalogo.Lat, lon: delCatalogo.Lon });
}

// --- 7.2 ter Marcar un punto en el mapa ---
// Un solo mapa para todo (lotes y puntos de medición). Sin señal no hay mapa
// (las imágenes satelitales vienen de internet), pero "Mi ubicación" anda
// igual: el GPS del celular no necesita señal.
const puntoMapa = { mapa: null, marcador: null, punto: null, alElegir: null };

function elegirPuntoEnMapa(titulo, lat, lon, alElegir, centro) {
    puntoMapa.alElegir = alElegir;
    puntoMapa.punto = tienePunto(lat, lon) ? { lat: Number(lat), lon: Number(lon) } : null;
    document.getElementById('pm-titulo').textContent = titulo || 'Marcar ubicación';
    document.getElementById('modal-punto-mapa').classList.add('active');
    const div = document.getElementById('pm-mapa');
    const hayMapa = typeof L !== 'undefined' && navigator.onLine;
    div.classList.toggle('hidden', !hayMapa);
    if (hayMapa) {
        if (!puntoMapa.mapa) {
            const satelite = L.tileLayer(typeof TILES_SATELITE !== 'undefined' ? TILES_SATELITE
                : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 });
            const capas = { 'Satélite': satelite };
            if (typeof TILES_CALLES !== 'undefined') capas['Calles'] = L.tileLayer(TILES_CALLES, { maxZoom: 19 });
            puntoMapa.mapa = L.map('pm-mapa', { center: [-28, -62], zoom: 5, layers: [satelite] });
            L.control.layers(capas, null, { position: 'topright' }).addTo(puntoMapa.mapa);
            puntoMapa.mapa.on('click', ev => marcarPuntoMapa(ev.latlng.lat, ev.latlng.lng));
        }
        // El div estaba oculto: Leaflet tiene que volver a medirlo.
        setTimeout(() => {
            puntoMapa.mapa.invalidateSize();
            const c = puntoMapa.punto || (centro && tienePunto(centro.lat, centro.lon) ? { lat: Number(centro.lat), lon: Number(centro.lon) } : null);
            if (c) puntoMapa.mapa.setView([c.lat, c.lon], 15); else puntoMapa.mapa.setView([-28, -62], 5);
        }, 60);
    }
    pintarPuntoMapa(hayMapa ? '' : 'Sin señal no se ve el mapa: parate en el lugar y tocá “Mi ubicación”.');
}

function marcarPuntoMapa(lat, lon, precision) {
    puntoMapa.punto = { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
    pintarPuntoMapa(precision ? `Precisión ±${Math.round(precision)} m` : '');
}

function pintarPuntoMapa(extra) {
    const p = puntoMapa.punto;
    if (puntoMapa.mapa) {
        if (p && !puntoMapa.marcador) puntoMapa.marcador = L.marker([p.lat, p.lon]).addTo(puntoMapa.mapa);
        else if (p) puntoMapa.marcador.setLatLng([p.lat, p.lon]);
        else if (puntoMapa.marcador) { puntoMapa.marcador.remove(); puntoMapa.marcador = null; }
    }
    document.getElementById('pm-coords').textContent =
        [p ? '📍 ' + textoPunto(p.lat, p.lon) : 'Sin punto marcado', extra].filter(Boolean).join(' · ');
    document.getElementById('pm-usar').disabled = !p;
}

function puntoMapaMiUbicacion() {
    if (!navigator.geolocation) { pintarPuntoMapa('Este dispositivo no tiene GPS'); return; }
    pintarPuntoMapa('Buscando tu ubicación…');
    navigator.geolocation.getCurrentPosition(pos => {
        marcarPuntoMapa(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        if (puntoMapa.mapa && navigator.onLine) puntoMapa.mapa.setView([puntoMapa.punto.lat, puntoMapa.punto.lon], 16);
    }, err => {
        pintarPuntoMapa(err && err.code === 1 ? 'Sin permiso de ubicación: habilitalo en el navegador' : 'No se pudo obtener la ubicación');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

function usarPuntoMapa() {
    const p = puntoMapa.punto;
    const alElegir = puntoMapa.alElegir;
    cerrarPuntoMapa();
    if (p && alElegir) alElegir(p);
}

function cerrarPuntoMapa() {
    document.getElementById('modal-punto-mapa').classList.remove('active');
    puntoMapa.alElegir = null;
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
                ${hayVoz ? `<button type="button" class="btn-inf-voz" data-bloque="${k}" onclick="dictarBloque('${k}', this)">
                    <i class="fas fa-microphone"></i></button>` : ''}
            </div>
            ${desplegable}
            ${chips ? `<div class="chips-frases">${chips}</div>` : ''}
            <textarea id="txt-bloque-${k}" class="inf-textarea" rows="2"
                      placeholder="Observaciones…"
                      onchange="setTextoBloque('${k}', this.value)">${escInf(estado.texto)}</textarea>
        </div>`;
    }).join('');
    actualizarBotonesVoz();
    marcarBotonDictado();
}

// Sin señal el dictado no puede andar (ver dictarBloque): el micrófono queda
// bloqueado y avisa por qué. Se actualiza solo cuando la señal va y viene.
function actualizarBotonesVoz() {
    const conSenal = navigator.onLine;
    document.querySelectorAll('.btn-inf-voz').forEach(b => {
        b.disabled = !conSenal;
        b.classList.toggle('sin-senal', !conSenal);
        b.title = conSenal ? 'Dictar' : 'Sin señal: el dictado no funciona. Escribilo o usá las frases.';
    });
}
window.addEventListener('online', actualizarBotonesVoz);
window.addEventListener('offline', actualizarBotonesVoz);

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
// navegador), así que es un extra: sin internet el botón queda bloqueado y
// siguen los chips y el teclado.
// Se toca una vez para empezar y otra para terminar. Antes cortaba en la
// primera pausa (prueba del 29/12): el navegador da por terminada la frase
// cuando uno se calla un segundo. Ahora, si se corta solo, vuelve a escuchar
// hasta que se toque el botón. En Android el modo continuo repite frases
// (falla conocida de Chrome): ahí se escucha de a una frase y se reanuda.
let dictadoActivo = null;   // { rec, k, texto, sigue }

function dictarBloque(k, boton) {
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Rec) return;
    if (dictadoActivo) {
        const mismo = dictadoActivo.k === k;
        detenerDictado();
        if (mismo) return;
    }
    if (!navigator.onLine) { actualizarBotonesVoz(); return; }
    const ta = document.getElementById('txt-bloque-' + k);
    const d = { k, texto: ta ? ta.value.trim() : '', sigue: true, rec: new Rec() };
    const continuo = !/Android/i.test(navigator.userAgent || '');
    d.rec.lang = 'es-AR';
    d.rec.interimResults = true;
    d.rec.continuous = continuo;
    dictadoActivo = d;
    marcarBotonDictado();

    d.rec.onresult = function (ev) {
        let enCurso = '';
        for (let r = ev.resultIndex; r < ev.results.length; r++) {
            const t = ev.results[r][0].transcript;
            if (ev.results[r].isFinal) d.texto = juntarDictado(d.texto, t);
            else enCurso += t;
        }
        const area = document.getElementById('txt-bloque-' + k);
        if (area) area.value = juntarDictado(d.texto, enCurso);
        setTextoBloque(k, d.texto);
    };
    d.rec.onerror = function (ev) {
        if (ev.error === 'no-speech' || ev.error === 'aborted') return; // silencio: sigue escuchando
        d.sigue = false;
        if (ev.error === 'network') {
            alert('📵 Se cortó la señal: el dictado necesita internet.\n\nEscribilo o usá las frases.');
            actualizarBotonesVoz();
        } else if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            alert('🎤 El navegador no deja usar el micrófono. Habilitalo en los permisos del sitio.');
        } else {
            alert('No se pudo escuchar. Probá de nuevo o escribilo.');
        }
    };
    d.rec.onend = function () {
        if (dictadoActivo === d && d.sigue && navigator.onLine) {
            try { d.rec.start(); return; } catch (e) { /* no se pudo reanudar: se termina */ }
        }
        if (dictadoActivo === d) dictadoActivo = null;
        const area = document.getElementById('txt-bloque-' + k);
        if (area) area.value = d.texto;
        marcarBotonDictado();
    };
    d.rec.start();
}

function detenerDictado() {
    const d = dictadoActivo;
    if (!d) return;
    d.sigue = false;
    dictadoActivo = null;
    try { d.rec.stop(); } catch (e) { /* ya estaba parado */ }
    marcarBotonDictado();
}

function juntarDictado(a, b) {
    b = String(b || '').trim();
    if (!b) return a;
    return a ? a.replace(/\s+$/, '') + ' ' + b : b;
}

// Los bloques se vuelven a pintar al tocar un chip: el botón se busca de nuevo.
function marcarBotonDictado() {
    document.querySelectorAll('.btn-inf-voz').forEach(b => {
        const activo = !!(dictadoActivo && b.dataset.bloque === dictadoActivo.k);
        b.classList.toggle('grabando', activo);
        if (navigator.onLine) b.title = activo ? 'Escuchando… tocá para terminar' : 'Dictar';
    });
}
window.addEventListener('offline', detenerDictado);
document.addEventListener('visibilitychange', () => { if (document.hidden) detenerDictado(); });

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
    if (inf.Localidad || inf.Provincia) L.push(`📍 ${[inf.Localidad, inf.Provincia].filter(Boolean).join(', ')}`);
    L.push(`📅 ${fechaCortaAR(inf.Fecha)}`);
    L.push('');
    L.push(`${t.emoji} ${t.titulo}${inf.Cultivo ? ' — ' + inf.Cultivo : ''}`);
    if (inf.Variedad) L.push(`🌱 Variedad: ${inf.Variedad}`);

    // Mediciones: una tarjeta por lote, o una sola si es de todo el campo
    (inf.Lotes || []).filter(l => l.Lote).forEach(l => {
        const lineas = [].concat(...t.camposLote.map(k => valorMedicion(k, l, inf))).filter(Boolean);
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

// "Etiqueta: valor" de una medición, o '' si no se cargó. Los componentes
// del rinde devuelven varias líneas.
function valorMedicion(k, l, inf) {
    const def = CAMPOS_LOTE[k];
    if (!def) return '';
    if (def.tipo === 'surco') {
        const cfg = CONTEOS_SURCO[def.surco];
        const m = l[cfg.porM], ha = l[cfg.porHa];
        if (m === undefined || m === '') return '';
        const n = (l[cfg.conteos] || []).length;
        const detalle = [n ? `${n} conteo${n === 1 ? '' : 's'} en ${Number(l[cfg.metros]) || 1} m` : '',
                         n && l.dist_cm !== undefined && l.dist_cm !== '' ? `a ${numAR(l.dist_cm)} cm` : ''].filter(Boolean).join(', ');
        const sup = ha !== undefined && ha !== '' ? ` · ${numAR(Math.round(ha / 1000) / 10)} ${cfg.corto}/m² · ${numAR(ha)} ${cfg.corto}/ha` : '';
        return `${def.label}: ${numAR(m)} ${cfg.corto}/m${sup}${detalle ? ` (${detalle})` : ''}`;
    }
    if (def.tipo === 'estadio') return l.estadio ? `${def.label}: ${textoEstadio(l.estadio, inf && inf.Cultivo)}` : '';
    if (def.tipo === 'componentes') {
        const L = [];
        const nv = (l.vainas_conteos || []).length, ng = (l.granos_conteos || []).length;
        if (l.vainas_planta !== undefined && l.vainas_planta !== '') L.push(`Vainas por planta: ${numAR(l.vainas_planta)}${nv > 1 ? ` (promedio de ${nv} plantas)` : ''}`);
        if (l.granos_vaina !== undefined && l.granos_vaina !== '') L.push(`Granos por vaina: ${numAR(l.granos_vaina)}${ng > 1 ? ` (promedio de ${ng} vainas)` : ''}`);
        if (l.p100 !== undefined && l.p100 !== '') L.push(`Peso de 100 granos: ${numAR(l.p100)} g`);
        const manual = l.rinde_est !== undefined && l.rinde_est !== '';
        const calc = l.rinde_calc !== undefined && l.rinde_calc !== '';
        if (manual && calc && Number(l.rinde_est) !== Number(l.rinde_calc)) L.push(`Rinde estimado: ${numAR(l.rinde_est)} kg/ha (por componentes daba ${numAR(l.rinde_calc)})`);
        else if (manual) L.push(`Rinde estimado: ${numAR(l.rinde_est)} kg/ha`);
        else if (calc) {
            const pob = poblacionParaRinde(l);
            L.push(`Rinde estimado: ${numAR(l.rinde_calc)} kg/ha (por componentes${pob && pob.fecha ? `, con la población del ${fechaCortaAR(pob.fecha)}` : ''})`);
        }
        return L;
    }
    if (def.tipo === 'madurez') {
        const m = calcularMadurez(l);
        return m.total ? `Madurez: ${m.pct}% (${numAR(m.total)} vainas: ${numAR(m.v)} verdes · ${numAR(m.mv)} maduras verdes · ${numAR(m.ms)} maduras secas)` : '';
    }
    if (def.tipo === 'agua_util') {
        if (l.au_prom === undefined || l.au_prom === '') return '';
        const u = l.au_unidad || 'mm';
        const vals = (l.au_puntos || []).filter(p => p.v !== '' && p.v !== undefined).map(p => numAR(p.v));
        return `${def.label}: ${conUnidad(numAR(l.au_prom), u)}` +
            (vals.length > 1 ? ` promedio (${vals.length} puntos: ${vals.join(' · ')})` : '');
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
    detenerDictado();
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
