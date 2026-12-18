// --- 1. CONFIGURACIÓN BASE DE DATOS LOCAL (IndexedDB) ---
let db;
// v5: se suma el store de Orden de Carga.
// v4: se suman los stores del submódulo "Informes de Campo".
// Subir el número de versión es lo que dispara onupgradeneeded en los celulares
// que ya tienen la base creada; sin eso, los stores nuevos no existirían ahí y
// el submódulo no podría guardar nada.
// El NOMBRE de la base no cambia (sigue "AppBraunDB_v4"): cambiarlo crearía una
// base vacía al lado y dejaría adentro de la vieja todo lo que todavía no subió.
const request = indexedDB.open("AppBraunDB_v4", 5);

request.onupgradeneeded = function(e) {
    db = e.target.result;
    if (!db.objectStoreNames.contains("controles_carga")) {
        db.createObjectStore("controles_carga", { keyPath: "id", autoIncrement: true });
    }
    // Crear store para la ticketera si no existe
    if (!db.objectStoreNames.contains("ticketera_tickets")) {
        db.createObjectStore("ticketera_tickets", { keyPath: "id", autoIncrement: true });
    }
    // Cola offline del módulo Control de Calidad
    if (!db.objectStoreNames.contains("controles_calidad")) {
        db.createObjectStore("controles_calidad", { keyPath: "id", autoIncrement: true });
    }
    // Cola offline del módulo Producción (muestreo de campo)
    if (!db.objectStoreNames.contains("muestreos")) {
        db.createObjectStore("muestreos", { keyPath: "id", autoIncrement: true });
    }
    // Cola offline de Orden de Carga. La orden la arma la oficina, donde casi
    // siempre hay señal, pero el camino es el mismo que el del resto de la app:
    // se escribe acá primero y se sincroniza después.
    if (!db.objectStoreNames.contains("ordenes_carga")) {
        db.createObjectStore("ordenes_carga", { keyPath: "id", autoIncrement: true });
    }
    // Producción → Informes de Campo. Son DOS stores a propósito:
    // el informe (texto, chico) va por un lado y la media (Blob, pesada) por
    // otro. Así listar 50 informes no carga ni un byte de video, que es
    // exactamente el error que hay que no repetir (ver DOCUMENTACION_PRODUCCION_V2.md §4).
    if (!db.objectStoreNames.contains("informes_campo")) {
        db.createObjectStore("informes_campo", { keyPath: "id", autoIncrement: true });
    }
    if (!db.objectStoreNames.contains("informes_media")) {
        const storeMedia = db.createObjectStore("informes_media", { keyPath: "id", autoIncrement: true });
        // Index por informe: sin esto habría que recorrer TODA la media del
        // dispositivo (gigabytes) para mostrar las fotos de un solo informe.
        storeMedia.createIndex("por_informe", "Id_Informe", { unique: false });
    }
};

request.onsuccess = function(e) {
    db = e.target.result;
    renderOfflineCount();
    // Reintento automático cada minuto y aviso de lo que quedó trabado.
    if (typeof arrancarLatidoCola === 'function') arrancarLatidoCola();
    if (typeof actualizarAvisoCola === 'function') actualizarAvisoCola();
    cargarYSincronizarTodo();
};

// Baja todo del servidor y sube lo pendiente. Solo con sesión: antes corría
// también en la pantalla de login, sin token (la sesión local dura 24 h, así
// que pasaba todos los días), y después de entrar no se volvía a leer nada.
// Con ACCESO_MODO "exigir" eso dejaba las listas con la copia vieja.
// Se llama al abrir la base local y al iniciar sesión.
function cargarYSincronizarTodo() {
    if (!db || !haySesionActiva()) return;
    cargarHistorialDesdeGoogle();
    if (typeof cargarHistorialCalidadDesdeGoogle === 'function') cargarHistorialCalidadDesdeGoogle();
    if (typeof sincronizarCalidadPendientes === 'function' && navigator.onLine) sincronizarCalidadPendientes();
    cargarTicketsDesdeGoogle();
    if (navigator.onLine) sincronizarTicketsPendientes();
    sincronizarUsuariosDesdeSheet();
    if (typeof cargarMuestreosDesdeGoogle === 'function') cargarMuestreosDesdeGoogle();
    if (typeof ocCargarOrdenesDesdeGoogle === 'function') ocCargarOrdenesDesdeGoogle();
    if (typeof sincronizarMuestreosPendientes === 'function' && navigator.onLine) sincronizarMuestreosPendientes();
    if (typeof sincronizarInformesPendientes === 'function' && navigator.onLine) sincronizarInformesPendientes();
    if (typeof sincronizarTodasLasColas === 'function' && navigator.onLine) sincronizarTodasLasColas();
}
request.onerror = function(e) { console.error("Error IndexedDB", e); };

// --- CONFIGURACIÓN DE CONEXIÓN Y VARIABLES GLOBALES ---
const WEB_APP_URL = "https://script.google.com/macros/s/AKfycbxER7E6CJhddVOrP7gaTDSM1albRvEAGUHnWcdBM7SoXzDJeklCvZDY_Aj0Cd1Xv6znyA/exec";

// --- ENVÍO AL BACKEND CON CONFIRMACIÓN REAL ---------------------------------
// Manda un POST al Apps Script y avisa SI EL GUARDADO SALIÓ BIEN.
//
// Antes todos los envíos usaban mode:"no-cors". Con esa opción el navegador no
// deja leer la respuesta, así que el .then() se cumplía SIEMPRE — incluso si el
// backend había fallado — y la app borraba el registro de su cola local igual.
// Así se perdieron fotos de Control de Calidad durante meses: Drive rechazaba
// la subida, el backend avisaba del error y nadie lo escuchaba.
//
// El truco para poder leer la respuesta es el Content-Type "text/plain": con
// "application/json" el navegador manda antes una petición OPTIONS (preflight)
// que Apps Script no sabe responder. Con text/plain no hay preflight y se puede
// usar CORS normal. El backend ya parsea el cuerpo como texto.
//
// Devuelve una promesa que:
//   - se resuelve  -> el backend confirmó el guardado
//   - se rechaza   -> hubo un error REAL y NO hay que borrar el registro local
//
// Si el navegador o la red impiden leer la respuesta, reintenta a la vieja
// usanza para no dejar al operario sin poder guardar: en ese caso devuelve
// { confirmado: false, sinConfirmar: true }.
//
// OJO: "sin confirmar" NO es "guardado". La cola (cola-sync.js) NO borra del
// celular lo que vuelve sin confirmar: lo deja y lo reenvía más tarde, cosa
// segura porque el backend es idempotente. Antes lo borraba, y así se podía
// perder un control cargado en campo con la señal entrecortada.
//
// SESIÓN: cada pedido lleva el token de la sesión (_token, ver 06_acceso.gs).
// Se agrega acá, al momento de mandar, y no al encolar: así un registro que
// quedó días en la cola sale con el token vigente y no con uno viejo.
function enviarAlBackend(payload) {
    const token = (typeof tokenSesionActual === "function") ? tokenSesionActual() : "";
    const cuerpo = JSON.stringify(Object.assign({}, payload, { _token: token }));
    const cabeceras = { "Content-Type": "text/plain;charset=utf-8" };

    return fetch(WEB_APP_URL, { method: "POST", headers: cabeceras, body: cuerpo })
        .then(res => res.text())
        .then(texto => {
            let data = null;
            try { data = JSON.parse(texto); } catch (e) { /* respuesta no-JSON */ }

            // Todas las acciones del backend contestan JSON. Si llega otra cosa
            // es la página de error de Google (Apps Script caído, se pasó de
            // tiempo, cuota agotada) o un portal de wifi: NO es una confirmación.
            // Antes esto se daba por bueno y la cola borraba el registro.
            if (data === null || typeof data !== "object") {
                console.warn("El backend contestó algo que no es JSON; se toma como NO confirmado:", String(texto).slice(0, 200));
                return { confirmado: false, sinConfirmar: true };
            }

            // El backend no pudo verificar la sesión (se cayó el Sheet, por
            // ejemplo): no es culpa del registro, se reintenta más tarde.
            if (data.reintentar) return { confirmado: false, sinConfirmar: true };

            // La sesión no está habilitada (modo "exigir"). Tampoco es culpa
            // del registro: NO gasta intentos de la cola y NO se borra nada.
            if (data.noAutorizado) {
                if (typeof avisarSesionNoAutorizada === "function") avisarSesionNoAutorizada();
                const err = new Error(data.message || "Sesión no habilitada en el servidor");
                err.noAutorizado = true;
                throw err;
            }

            if (data.status === "error" || data.ok === false) {
                const err = new Error(data.message || data.error || "El servidor rechazó el guardado");
                err.rechazadoPorBackend = true;
                throw err;
            }
            return { confirmado: true, respuesta: data };
        })
        .catch(err => {
            // El backend contestó y dijo que NO: se propaga para conservar el registro.
            if (err && (err.rechazadoPorBackend || err.noAutorizado)) throw err;

            // No se pudo leer la respuesta (CORS, red, navegador viejo).
            // Reintento sin confirmación: es exactamente lo que hacía antes.
            console.warn("No se pudo leer la respuesta del backend, reintentando sin confirmación:", err);
            return fetch(WEB_APP_URL, { method: "POST", mode: "no-cors", headers: cabeceras, body: cuerpo })
                .then(() => ({ confirmado: false, sinConfirmar: true }));
        });
}

// URL de una lectura del backend (?action=...), con el token de la sesión.
// Todas las lecturas pasan por acá para que ninguna quede sin token.
function urlBackend(accion, extra) {
    const token = (typeof tokenSesionActual === "function") ? tokenSesionActual() : "";
    let url = WEB_APP_URL + "?action=" + encodeURIComponent(accion);
    if (token) url += "&_token=" + encodeURIComponent(token);
    if (extra) url += "&" + extra;
    return url;
}
let historialGeneral = []; 
let tipoCargaActual = "PT"; 
let vistaHistorialNavegacion = []; 
let idRegistroEnEdicion = null; // Id_Carga del registro que se está editando (null = registro nuevo)

// --- 1-B. ENUMS EDITABLES (Producto, Calibre, Tipo, Envase, Elaboró, Destino) ---
const ENUM_STORAGE_KEY = "braun_enums_v1";
const ENUMS_DEFAULT = {
    producto: ["Garbanzo", "Lenteja", "Poroto Mung", "Poroto DRK", "Descarte Garbanzo", "Descarte Poroto Mung"],
    calibre: ["9mm", "8mm", "7mm", "3.5mm", "3.25mm", "3mm", "split"],
    tipoCarga: ["MP", "PT"],
    envase: ["Bolsas", "Big Bag", "Granel", "Silo Bolsa"],
    elaboro: ["Lucas Ramis", "Jonathan Rui", "Alejo Chamorro"],
    cliente: ["CAP. CORTES"],
    muestreo: ["Campo", "Planta", "Camión", "Big Bag", "Silo Bolsa", "Puerto"],
    // Plantas de proceso (Control de Calidad → Flujo de Masa)
    plantaCalidad: ["Viel", "4Pulse", "Tecnocampo", "Prosibi"],
    tipoGrano: ["Kabuli", "Desi"],
    destino: ["CAP. CORTES"],
    responsables: ["Soporte", "Operaciones", "Administración"],
    personal: ["Santiago Torres", "Melisa Braun", "Jonathan Rui", "Lucas Ramis", "Carla Candoni", "Alejo Chamorro"],
    // --- Producción (muestreo de campo) ---
    cultivoCampo: ["Soja", "Maíz", "Trigo", "Girasol", "Sorgo", "Cebada", "Maní", "Garbanzo", "Poroto Mung"],
    fenologia: ["VE - Emergencia", "V1-V3", "V4-V6", "Vn - Vegetativo", "VT/R1 - Floración", "R2", "R3", "R4", "R5 - Llenado", "R6", "Madurez"],
    conteoUnidad: ["plantas/m²", "malezas/m²", "orugas/m", "chinches/m", "cañas/m", "espigas/m²", "%"]
};

function cargarEnums() {
    try {
        const guardado = JSON.parse(localStorage.getItem(ENUM_STORAGE_KEY) || "{}");
        const resultado = {};
        Object.keys(ENUMS_DEFAULT).forEach(key => {
            resultado[key] = (Array.isArray(guardado[key]) && guardado[key].length > 0)
                ? guardado[key]
                : ENUMS_DEFAULT[key].slice();
        });
        return resultado;
    } catch (e) {
        const copia = {};
        Object.keys(ENUMS_DEFAULT).forEach(k => copia[k] = ENUMS_DEFAULT[k].slice());
        return copia;
    }
}

let ENUMS = cargarEnums();

// Opciones agregadas DESPUÉS de que los operarios ya tenían su lista guardada
// en el celular: cargarEnums() respeta la lista guardada, así que sin esto no
// les aparecerían nunca. Cada una se agrega UNA sola vez (si después alguien la
// quita a mano, no vuelve).
(function agregarOpcionesNuevasEnums() {
    const NUEVAS = [
        { id: "muestreo-campo-2026-10", enumKey: "muestreo", valor: "Campo" }
    ];
    try {
        const hechas = JSON.parse(localStorage.getItem("braun_enums_migraciones") || "[]");
        let cambio = false;
        NUEVAS.forEach(n => {
            if (hechas.includes(n.id)) return;
            if (!ENUMS[n.enumKey].includes(n.valor)) ENUMS[n.enumKey].unshift(n.valor);
            hechas.push(n.id);
            cambio = true;
        });
        if (cambio) {
            localStorage.setItem("braun_enums_migraciones", JSON.stringify(hechas));
            localStorage.setItem(ENUM_STORAGE_KEY, JSON.stringify(ENUMS));
        }
    } catch (e) { /* sin localStorage: quedan las listas por defecto */ }
})();

function guardarEnums() {
    localStorage.setItem(ENUM_STORAGE_KEY, JSON.stringify(ENUMS));
}

function poblarSelect(select, enumKey, valorSeleccionado) {
    if (!select || !ENUMS[enumKey]) return;
    select.innerHTML = "";
    const opciones = ENUMS[enumKey].slice();
    // Si el valor guardado no está en la lista (viene de un registro viejo o de Sheets), lo agregamos igual para no perderlo
    if (valorSeleccionado && !opciones.includes(valorSeleccionado)) {
        opciones.push(valorSeleccionado);
    }
    opciones.forEach(op => {
        const opt = document.createElement('option');
        opt.value = op;
        opt.textContent = op;
        if (op === valorSeleccionado) opt.selected = true;
        select.appendChild(opt);
    });
}

// --- FORMATO NUMÉRICO ES-AR: coma decimal, punto de miles (ej: 1.234,56) ---
// parseNumeroAR: lo que el usuario tipeó / lo que se ve en un campo enmascarado
// ("1.234,56") -> número JS, para calcular o para armar el payload que se manda al backend.
// formatNumeroAR: un número (o el string plano "1234.56" tal como llega guardado
// del Sheet/IndexedDB) -> texto es-AR, para mostrarlo en pantalla.
function parseNumeroAR(valor) {
    if (valor === null || valor === undefined) return 0;
    if (typeof valor === 'number') return valor;
    const limpio = String(valor).trim().replace(/\./g, '').replace(',', '.');
    const num = parseFloat(limpio);
    return isNaN(num) ? 0 : num;
}

// Para campos de texto libre donde la gente escribe "14,3" o "14.3" (en el
// celular el teclado numérico a veces solo trae punto). parseNumeroAR toma el
// punto como separador de miles y leía "14.3" como 143 (DAT-09 de la auditoría
// del 30/10). Acá: con coma, formato argentino; solo con puntos, es de miles
// únicamente si tiene la forma 1.234 o 1.234.567; si no, es decimal.
function parseNumeroUsuario(valor) {
    if (valor === null || valor === undefined || valor === '') return 0;
    if (typeof valor === 'number') return valor;
    const t = String(valor).trim();
    if (t.indexOf(',') !== -1 || /^-?\d{1,3}(\.\d{3})+$/.test(t)) return parseNumeroAR(t);
    const num = parseFloat(t);
    return isNaN(num) ? 0 : num;
}

// Fecha de hoy "AAAA-MM-DD" en la hora del celular. Asignar valueAsDate con la fecha actual
// usa la fecha UTC: desde las 21:00 (hora argentina) ponía la de mañana, y el
// turno noche cargaba con la fecha corrida (DAT-05 de la auditoría del 30/10).
function hoyLocalISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function formatNumeroAR(valor, maxDecimales) {
    const num = typeof valor === 'number' ? valor : (parseFloat(valor) || 0);
    return num.toLocaleString('es-AR', { maximumFractionDigits: maxDecimales === undefined ? 2 : maxDecimales });
}

// Versión "plana" (coma decimal, SIN punto de miles) de un valor guardado
// (plano, tal como llega del backend/IndexedDB), para poblar un campo
// enmascarado al editar un registro existente. Importante no usar acá el
// punto de miles: el disparo sintético de "input" que hace el recálculo de
// Total Kg / Diferencia pasaría por el saneador de arriba, que convierte
// cualquier "." en "," y arruinaría el valor recién puesto.
function valorPlanoParaEditar(valor) {
    if (valor === '' || valor === null || valor === undefined) return '';
    const num = typeof valor === 'number' ? valor : (parseFloat(valor) || 0);
    return String(num).replace('.', ',');
}

// --- CAMPOS NUMÉRICOS ENMASCARADOS (clase .campo-numero-ar) ---
// Mientras se edita se ve el número "plano" (dígitos + una coma decimal, sin
// punto de miles); recién al salir del campo (blur) se formatea con el punto
// de miles. Usa delegación de eventos sobre document, así funciona también en
// los inputs que se crean dinámicamente (productos, contratos, calibres y
// defectos de Control de Calidad) sin tener que conectar cada uno a mano.
document.addEventListener('input', function (e) {
    const el = e.target;
    if (!el.classList || !el.classList.contains('campo-numero-ar')) return;
    let v = el.value.replace(/\./g, ',');       // el teclado numérico de celular solo tiene ".", lo tratamos como coma
    v = v.replace(/[^0-9,]/g, '');               // solo dígitos y coma
    const primeraComa = v.indexOf(',');
    if (primeraComa !== -1) {
        v = v.slice(0, primeraComa + 1) + v.slice(primeraComa + 1).replace(/,/g, '');
    }
    if (v !== el.value) el.value = v;
}, true); // fase de captura: corre antes que los listeners de recálculo puestos directo en cada input

document.addEventListener('focusin', function (e) {
    const el = e.target;
    if (!el.classList || !el.classList.contains('campo-numero-ar') || el.readOnly) return;
    if (el.value.trim() === '') return;
    el.value = String(parseNumeroAR(el.value)).replace('.', ',');
});

document.addEventListener('focusout', function (e) {
    const el = e.target;
    if (!el.classList || !el.classList.contains('campo-numero-ar') || el.readOnly) return;
    if (el.value.trim() === '') return;
    el.value = formatNumeroAR(parseNumeroAR(el.value), 2);
});

function agregarOpcionEnum(select, enumKey) {
    const nueva = prompt("Escribí la nueva opción a agregar:");
    if (!nueva || !nueva.trim()) return;
    const valor = nueva.trim();
    if (!ENUMS[enumKey].includes(valor)) {
        ENUMS[enumKey].push(valor);
        guardarEnums();
    }
    poblarSelect(select, enumKey, valor);
}

function quitarOpcionEnum(select, enumKey) {
    const actual = select.value;
    if (!actual) return;
    const confirmado = confirm(`¿Quitar "${actual}" de la lista de opciones?\n(esto no borra los registros ya guardados que usan ese valor)`);
    if (!confirmado) return;
    ENUMS[enumKey] = ENUMS[enumKey].filter(v => v !== actual);
    guardarEnums();
    poblarSelect(select, enumKey, ENUMS[enumKey][0] || "");
}

// Wrappers para conectar los botones +/- del HTML con el select hermano
function agregarOpcionEnumUI(boton) {
    const select = boton.parentElement.querySelector('select.enum-select');
    if (select) agregarOpcionEnum(select, select.dataset.enum);
}
function quitarOpcionEnumUI(boton) {
    const select = boton.parentElement.querySelector('select.enum-select');
    if (select) quitarOpcionEnum(select, select.dataset.enum);
}

const fotosBase64 = {};
// Orden fijo de las 8 fotos (coincide con los ids usados en index.html)
const PHOTO_KEYS = [
    "Foto_Frente",
    "Foto_Culo",
    "Foto_Interior_Chasis",
    "Foto_Interior_Acoplado",
    "Foto_Proceso_Carga",
    "Foto_Etiqueta_Bolsa",
    "Foto_Camion_Cargado",
    "Foto_Ticket_Balanza"
];
const LOGO_BRAUN_BLANCO = "data:image/png;base64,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";

// --- 2. SISTEMA DE NAVEGACIÓN Y VISTAS ---
function cambiarVista(idDestino) {
    // GUARD DE RUTAS: toda la navegación pasa por acá, así que este único
    // control protege todos los módulos (Carga, Calidad, Ticketera, Contratos).
    if (idDestino !== 'view-login' && !haySesionActiva()) {
        idDestino = 'view-login';
    }

    // El asistente de IA solo existe con la sesión iniciada (style.css esconde
    // el botón y el panel sin la clase "con-sesion"). Al volver al login se
    // cierra el chat y se borra la conversación del usuario anterior.
    const conSesion = idDestino !== 'view-login';
    document.body.classList.toggle('con-sesion', conSesion);
    if (!conSesion) {
        // Primero limpiar (agenteLimpiarChat reabre el panel) y después cerrar.
        if (typeof agenteLimpiarChat === 'function') agenteLimpiarChat();
        if (typeof cerrarAgenteIA === 'function') cerrarAgenteIA();
    }

    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    const vistaDestino = document.getElementById(idDestino);
    vistaDestino.classList.remove('hidden');
    // diseno.css lo usa para mostrar el logo en el encabezado solo en el menú.
    document.body.dataset.vista = idDestino;
    // Salir de un formulario también cuenta para su borrador (borradores.js).
    if (typeof borradorCambioDeVista === 'function') borradorCambioDeVista();

    const header = document.getElementById('main-header');
    const btnBack = document.getElementById('btn-back');

    if (idDestino === 'view-login') {
        header.classList.add('hidden');
        vistaHistorialNavegacion = [];
    } else {
        header.classList.remove('hidden');
        if (idDestino === 'view-menu-principal') {
            document.getElementById('header-title').textContent = "Braun - Panel de Control";
            btnBack.classList.add('hidden');
            vistaHistorialNavegacion = ['view-menu-principal'];
            const welcome = document.querySelector('.welcome-text');
            const nombre = nombreUsuarioActual();
            if (welcome && nombre) welcome.textContent = `Hola, ${nombre.split(' ')[0]}`;
            if (typeof mostrarNovedadesImportantes === 'function') mostrarNovedadesImportantes();
        } else if (idDestino === 'view-orden-carga') {
            document.getElementById('header-title').textContent = "Orden de Carga";
        } else if (idDestino === 'view-submenu-carga') {
            document.getElementById('header-title').textContent = "Control de Transporte";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-modulo-carga') {
            document.getElementById('header-title').textContent = `Transporte ${tipoCargaActual}`;
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-submenu-calidad') {
            document.getElementById('header-title').textContent = "Control de Calidad";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-submenu-calidad-grano') {
            document.getElementById('header-title').textContent = "Control de Calidad";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-modulo-calidad') {
            document.getElementById('header-title').textContent = (typeof tituloModuloCalidad === 'function') ? tituloModuloCalidad() : "Control de Calidad";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-contratos') {
            document.getElementById('header-title').textContent = "Contratos";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-ticketera') {
            document.getElementById('header-title').textContent = "Ticketera";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-submenu-produccion') {
            document.getElementById('header-title').textContent = "Producción";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-informes-campo') {
            document.getElementById('header-title').textContent = "Informes de Campo";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-informe-activo') {
            document.getElementById('header-title').textContent = "Informe de Campo";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-modulo-produccion') {
            document.getElementById('header-title').textContent = "Muestreo de Campo";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-muestreo-activo') {
            document.getElementById('header-title').textContent = "Muestreo de Campo";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-punto-captura') {
            document.getElementById('header-title').textContent = "Nuevo Punto";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        } else if (idDestino === 'view-detalle-muestreo') {
            document.getElementById('header-title').textContent = "Detalle del Muestreo";
            btnBack.classList.remove('hidden');
            if(vistaHistorialNavegacion.slice(-1)[0] !== idDestino) vistaHistorialNavegacion.push(idDestino);
        }
    }
}

document.getElementById('btn-back').addEventListener('click', () => {
    // Informes de Campo: adentro de una carpeta, atrás sube de carpeta.
    if (typeof atrasEnInformesCampo === 'function' && atrasEnInformesCampo()) return;
    if (vistaHistorialNavegacion.length > 1) {
        vistaHistorialNavegacion.pop();
        const pantallaAnterior = vistaHistorialNavegacion[vistaHistorialNavegacion.length - 1];
        cambiarVista(pantallaAnterior);
    }
});

function switchTab(tabName) {
    // Ocultar todas las pestañas de contenido
    document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
    
    // Actualizar botones de pestaña si existen
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));

    if (tabName === 'nuevo') {
        const btnNuevo = document.getElementById('tab-btn-nuevo');
        if (btnNuevo) btnNuevo.classList.add('active');
        document.getElementById('tab-content-nuevo').classList.remove('hidden');
        // Recién ahora el tab es visible: si el canvas de firma se había
        // inicializado con ancho 0 (porque este tab estaba oculto), lo
        // redimensionamos. initCanvasFirma no duplica los listeners de dibujo
        // si ya estaban puestos.
        initCanvasFirma('canvas-firma-chofer');
        initCanvasFirma('canvas-firma-control');
    } else {
        const btnHistorial = document.getElementById('tab-btn-historial');
        if (btnHistorial) btnHistorial.classList.add('active');
        document.getElementById('tab-content-historial').classList.remove('hidden');
        filtrarYRenderizarTabla();
    }
}

// ¿La carga abierta es de Materia Prima? Lo consultan el formulario, el
// armado del registro y el PDF para saber qué corresponde y qué no.
function esCargaMP() {
    return tipoCargaActual === 'MP';
}

// Prende o apaga todo lo que es exclusivo de Producto Terminado.
//
// Esconder con CSS no alcanza: un input con `required` ESCONDIDO bloquea el
// submit y encima no muestra ningún mensaje —el navegador intenta enfocarlo,
// no puede, y el formulario simplemente no se envía—. Por eso acá se les saca
// el atributo, recordando cuáles lo tenían para devolvérselo al volver a PT.
function aplicarModoCarga(tipo) {
    const esMP = tipo === 'MP';
    document.body.classList.toggle('carga-mp', esMP);

    document.querySelectorAll('#form-carga .solo-pt').forEach(function (bloque) {
        const campos = bloque.matches('input, select, textarea')
            ? [bloque]
            : Array.from(bloque.querySelectorAll('input, select, textarea'));
        campos.forEach(function (campo) {
            if (esMP) {
                if (campo.required) { campo.dataset.eraRequerido = '1'; campo.required = false; }
            } else if (campo.dataset.eraRequerido === '1') {
                campo.required = true;
                delete campo.dataset.eraRequerido;
            }
        });
    });

    // Las tarjetas de producto y contrato ya creadas también cambian de forma
    // (Lote Cliente en vez de Posición Planta, sin envases, con Observaciones CP).
    document.querySelectorAll('#wrapper-productos-dinamicos .dynamic-item-card').forEach(aplicarModoTarjetaProducto);
    document.querySelectorAll('#wrapper-contratos-dinamicos .dynamic-item-card').forEach(aplicarModoTarjetaContrato);
}

// --- Tarjeta de PRODUCTO según el tipo de carga ---
// En MP la mercadería viene a granel: no hay envases que contar, así que
// "Cant. Envases" y "Kg Envase" desaparecen y los kilos se escriben a mano en
// "Total Kg" (en PT ese campo es calculado y de solo lectura).
// Y lo que en PT es la posición dentro de la planta, en MP es el lote del cliente.
function aplicarModoTarjetaProducto(card) {
    const esMP = esCargaMP();
    const etiqueta = card.querySelector('.lbl-posicion');
    const posicion = card.querySelector('[data-field="posicion"]');
    if (etiqueta) etiqueta.textContent = esMP ? 'Lote Cliente' : 'Posición Planta';
    if (posicion) posicion.placeholder = esMP ? 'Lote del cliente' : 'LT-3';

    const grupoCantidad = card.querySelector('.grupo-cantidad');
    const grupoKgEnvase = card.querySelector('.grupo-kgenvase');
    if (grupoCantidad) grupoCantidad.classList.toggle('hidden', esMP);
    if (grupoKgEnvase) grupoKgEnvase.classList.toggle('hidden', esMP);

    const total = card.querySelector('.campo-total-kg');
    if (total) {
        total.readOnly = !esMP;
        total.classList.toggle('campo-calculado', !esMP);
        if (esMP && !total.value) total.value = '0';
    }
}

// --- Tarjeta de CONTRATO según el tipo de carga ---
// En MP cada carta de porte es un camión distinto, así que la patente va acá
// y no arriba (en PT hay un solo camión por control y la patente queda en el
// bloque del chofer). Los kilos de descarga y la diferencia se cargan igual
// que en PT: Lucas confirmó (12/2026) que en MP también se controla lo que
// llegó a destino contra la carta de porte.
function aplicarModoTarjetaContrato(card) {
    const esMP = esCargaMP();
    const grupoPatente = card.querySelector('.grupo-patente-cp');
    if (grupoPatente) grupoPatente.classList.toggle('hidden', !esMP);
}

function abrirModuloCarga(tipo) {
    tipoCargaActual = tipo;
    document.getElementById('lbl-tipo-carga-actual').textContent = tipo;
    aplicarModoCarga(tipo);

    // Reset TOTAL del formulario para que el operario arranque limpio (punto 1 del pedido)
    document.getElementById('form-carga').reset();
    document.getElementById("fecha").value = hoyLocalISO();
    document.querySelectorAll(".preview").forEach(div => {
        div.innerHTML = "📸 Sin foto";
        div.style.backgroundImage = '';
        const box = div.closest('.photo-box'); if (box) box.classList.remove('has-photo');
    });
    Object.keys(fotosBase64).forEach(k => fotosBase64[k] = "");
    document.getElementById('estado-correo').value = "Sin enviar";

    document.getElementById('wrapper-productos-dinamicos').innerHTML = "";
    document.getElementById('wrapper-contratos-dinamicos').innerHTML = "";
    agregarFilaProducto();
    agregarFilaContrato();

    const selectElaboro = document.getElementById('elaboro');
    if (selectElaboro) poblarSelect(selectElaboro, 'elaboro', '');

    // Un control nuevo arranca sin orden de carga. La lista de órdenes solo
    // se ofrece en PT: MP es mercadería que entra, y la OC es de lo que sale.
    vinculoOCActual = null;
    if (tipo === 'PT') prepararVinculoOC();
    else pintarVinculoOC();

    switchTab('historial');
    cambiarVista('view-modulo-carga');

    setTimeout(() => {
        initCanvasFirma("canvas-firma-chofer");
        initCanvasFirma("canvas-firma-control");
    }, 150);
}

// =========================================================================
// --- VÍNCULO CON LA ORDEN DE CARGA ---------------------------------------
// =========================================================================
// Un Control de Transporte de PT puede salir de un camión de una Orden de
// Carga. Planta elige la orden y el camión, y el formulario se completa con lo
// que ya decidió la oficina (chofer, patentes, un producto por lote y un
// contrato por carta de porte). El armado de esos datos está en orden-carga.js
// (sección 9, ocDatosParaControl); acá está solo la pantalla.
//
// Lo que viene de la orden se puede corregir —puede llegar otro chofer u otra
// patente— y queda marcado en azul hasta que alguien lo toca. El control
// guarda Id_OC + Id_Camion_OC, que es lo que usa la orden para mostrar qué
// camiones ya tienen control y para no dejar hacer dos sobre el mismo.

// { Id_OC, Nro_OC, Id_Camion_OC, Nro_Camion_OC } del control que está en
// pantalla, o null si no viene de una orden.
let vinculoOCActual = null;
// Las órdenes que se ofrecen en la lista, y la que hay que dejar elegida
// cuando se llega desde el historial de órdenes.
let ordenesParaVincular = [];
let ordenOCPreseleccionada = null;

// Los controles que conoce este dispositivo: lo del Sheet más lo que todavía
// está en la cola. Lo pendiente manda, porque es lo último que se escribió.
async function controlesDeTransporteConocidos() {
    const locales = await obtenerRegistrosLocales();
    const ids = new Set(locales.map(r => r.Id_Carga));
    return locales.concat(historialGeneral.filter(r => !ids.has(r.Id_Carga)));
}

// Desde el historial de órdenes (botón del camión): abre un control nuevo con
// esa orden ya elegida.
function iniciarControlDesdeOC(idOC) {
    ordenOCPreseleccionada = idOC;
    abrirModuloCarga('PT');
    switchTab('nuevo');
}

// Muestra la lista de órdenes (o el vínculo, si el control ya tiene uno). Pinta
// primero con lo que hay —también sin señal, desde la copia— y si hay señal
// vuelve a pintar con lo último del Sheet.
async function prepararVinculoOC() {
    pintarVinculoOC();
    if (vinculoOCActual || typeof ocOrdenesConocidas !== 'function') return;
    await llenarOrdenesVinculoOC();
    if (navigator.onLine && typeof ocCargarOrdenesDesdeGoogle === 'function') {
        await ocCargarOrdenesDesdeGoogle();
        if (!vinculoOCActual) await llenarOrdenesVinculoOC();
    }
    // Ya quedó elegida: el próximo control nuevo arranca sin orden.
    ordenOCPreseleccionada = null;
}

function pintarVinculoOC() {
    const elegir = document.getElementById('vinculo-oc-elegir');
    const actual = document.getElementById('vinculo-oc-actual');
    if (!elegir || !actual) return;
    elegir.classList.toggle('hidden', !!vinculoOCActual);
    actual.classList.toggle('hidden', !vinculoOCActual);
    if (vinculoOCActual) document.getElementById('vinculo-oc-texto').textContent = textoVinculoOC(vinculoOCActual);
}

function textoVinculoOC(v) {
    return 'OC ' + (v.Nro_OC || '?') + ' · Camión ' + (v.Nro_Camion_OC || '?');
}

function atributoSeguro(valor) {
    return escapeHtml(String(valor === undefined || valor === null ? '' : valor)).replace(/"/g, '&quot;');
}

async function llenarOrdenesVinculoOC() {
    const sel = document.getElementById('vinculo-oc-orden');
    if (!sel) return;
    const elegida = ordenOCPreseleccionada || sel.value;
    ordenesParaVincular = await ocOrdenesConocidas();
    const controles = await controlesDeTransporteConocidos();

    const opciones = ['<option value="">Sin orden de carga</option>'];
    ordenesParaVincular.forEach(o => {
        const camiones = o.Camiones || [];
        const hechos = ocControlesPorCamion(o.Id_OC, controles);
        const faltan = camiones.filter(c => !hechos[String(c.Id_Camion || '')]).length;
        const fecha = o.Fecha ? String(o.Fecha).split('-').reverse().slice(0, 2).join('/') : '';
        // El avance va antes que el destino: en el celular el final se corta.
        const estado = !camiones.length ? ''
            : (faltan ? 'falta' + (faltan === 1 ? '' : 'n') + ' ' + faltan + ' de ' + camiones.length : 'todos controlados');
        const texto = ['OC ' + (o.Nro_OC || '?'), estado, fecha, o.Destino].filter(Boolean).join(' · ');
        opciones.push(`<option value="${atributoSeguro(o.Id_OC)}">${escapeHtml(texto)}</option>`);
    });
    sel.innerHTML = opciones.join('');
    sel.value = ordenesParaVincular.some(o => o.Id_OC === elegida) ? elegida : '';
    await pintarCamionesVinculoOC();
}

function elegirOrdenVinculoOC() {
    ordenOCPreseleccionada = null;   // la eligió a mano: ya no hay que forzar ninguna
    pintarCamionesVinculoOC();
}

// Los camiones de la orden elegida. Los que ya tienen control lo dicen, y queda
// elegido el primero que todavía no lo tiene.
async function pintarCamionesVinculoOC() {
    const selOrden = document.getElementById('vinculo-oc-orden');
    const selCamion = document.getElementById('vinculo-oc-camion');
    const boton = document.getElementById('btn-vinculo-oc-aplicar');
    if (!selOrden || !selCamion || !boton) return;

    const orden = ordenesParaVincular.find(o => o.Id_OC === selOrden.value);
    if (!orden) {
        selCamion.innerHTML = '<option value="">Elegí primero la orden</option>';
        selCamion.disabled = true;
        boton.disabled = true;
        return;
    }

    const hechos = ocControlesPorCamion(orden.Id_OC, await controlesDeTransporteConocidos());
    const camiones = orden.Camiones || [];
    selCamion.innerHTML = camiones.map((c, i) => {
        const control = hechos[String(c.Id_Camion || '')];
        const extra = control ? ' — ya tiene control (' + (control.ESTATUS || 'sin estatus') + ')' : '';
        // Una orden guardada sin señal antes de que los camiones tuvieran clave
        // propia no se puede vincular hasta que se vuelva a guardar.
        const sinClave = !c.Id_Camion ? ' disabled' : '';
        return `<option value="${atributoSeguro(c.Id_Camion)}"${sinClave}>${escapeHtml(ocTextoCamion(c, i + 1) + extra)}${sinClave ? ' (abrí y guardá la orden de nuevo)' : ''}</option>`;
    }).join('') || '<option value="">La orden no tiene camiones</option>';

    const primeroLibre = camiones.find(c => c.Id_Camion && !hechos[String(c.Id_Camion)]);
    if (primeroLibre) selCamion.value = primeroLibre.Id_Camion;
    selCamion.disabled = !camiones.length;
    boton.disabled = !camiones.length;
}

// ¿El operario ya escribió algo que completar con la orden borraría?
function formularioCargaTieneDatos() {
    const conValor = sel => Array.from(document.querySelectorAll(sel)).some(el => String(el.value || '').trim() !== '');
    return conValor('#chofer, #patente-chasis, #patente-acoplado')
        || conValor('#wrapper-productos-dinamicos [data-field="lote"]')
        || conValor('#wrapper-contratos-dinamicos [data-field="contrato_com"]');
}

async function aplicarOCAlControl() {
    const orden = ordenesParaVincular.find(o => o.Id_OC === document.getElementById('vinculo-oc-orden').value);
    const idCamion = document.getElementById('vinculo-oc-camion').value;
    const datos = ocDatosParaControl(orden, idCamion);
    if (!datos) { alert('Ese camión ya no está en la orden. Elegí de nuevo.'); llenarOrdenesVinculoOC(); return; }

    // Un camión, un control: si ya lo tiene, se abre ese en vez de hacer otro.
    const existente = ocControlesPorCamion(orden.Id_OC, await controlesDeTransporteConocidos())[String(idCamion)];
    if (existente) {
        if (confirm('El camión ' + datos.vinculo.Nro_Camion_OC + ' de la OC ' + datos.vinculo.Nro_OC +
                    ' ya tiene su control de transporte (' + (existente.Fecha || 'sin fecha') + ', ' +
                    (existente.ESTATUS || 'sin estatus') + ').\n\n¿Lo abrís para revisarlo o corregirlo?')) {
            cargarRegistroParaEditar(existente);
        }
        return;
    }

    if (formularioCargaTieneDatos() && !confirm('Ya hay datos escritos en este control. Si seguís, el chofer, las patentes, ' +
            'los productos y los contratos se reemplazan por los de la orden.\n\n¿Seguís?')) return;

    volcarOCEnFormulario(datos);
}

// Pasa al formulario lo que trae ocDatosParaControl() y marca en azul lo que
// vino de la orden.
function volcarOCEnFormulario(datos) {
    [['chofer', datos.chofer], ['patente-chasis', datos.patente_chasis], ['patente-acoplado', datos.patente_acoplado]]
        .forEach(([id, valor]) => {
            const el = document.getElementById(id);
            el.value = valor;
            el.classList.toggle('desde-oc', !!valor);
        });

    const wrapperProd = document.getElementById('wrapper-productos-dinamicos');
    wrapperProd.innerHTML = '';
    (datos.productos.length ? datos.productos : [{}]).forEach(p => {
        const valores = Object.assign({}, p, {
            tipo: p.tipo || 'PT',
            cantidad: valorPlanoParaEditar(p.cantidad),
            kg_envase: valorPlanoParaEditar(p.kg_envase)
        });
        marcarTarjetaDesdeOC(agregarFilaProducto({ valores: valores }), 'prod-item', valores);
    });
    if (datos.productos.length > 1) wrapperProd.querySelectorAll('.dynamic-item-card').forEach(colapsarTarjeta);

    const wrapperCont = document.getElementById('wrapper-contratos-dinamicos');
    wrapperCont.innerHTML = '';
    (datos.contratos.length ? datos.contratos : [{}]).forEach(c => {
        // Kg CP va vacío: es el de la balanza y lo carga planta. El declarado en
        // la orden se muestra abajo, de referencia.
        const valores = Object.assign({}, c, { kg_cp: '' });
        delete valores.kg_oc;
        const card = agregarFilaContrato({ valores: valores });
        marcarTarjetaDesdeOC(card, 'cont-item', valores);
        if (c.kg_oc) {
            const ref = document.createElement('small');
            ref.className = 'ref-oc';
            ref.textContent = 'En la orden: ' + formatNumeroAR(c.kg_oc, 0) + ' kg declarados';
            card.querySelector('.campo-kgcp').closest('.form-group').appendChild(ref);
        }
    });
    if (datos.contratos.length > 1) wrapperCont.querySelectorAll('.dynamic-item-card').forEach(colapsarTarjeta);

    vinculoOCActual = datos.vinculo;
    pintarVinculoOC();
}

function marcarTarjetaDesdeOC(card, claseItem, valores) {
    card.querySelectorAll('.' + claseItem).forEach(el => {
        const v = valores[el.dataset.field];
        if (v !== undefined && v !== null && String(v).trim() !== '' && el.type !== 'hidden') el.classList.add('desde-oc');
    });
}

function desvincularOC() {
    if (!vinculoOCActual) return;
    if (!confirm('¿Desvincular este control de la ' + textoVinculoOC(vinculoOCActual) + '?\n\n' +
                 'Lo que ya está cargado queda como está; solo deja de figurar como el control de ese camión.')) return;
    vinculoOCActual = null;
    document.querySelectorAll('#form-carga .desde-oc').forEach(el => el.classList.remove('desde-oc'));
    prepararVinculoOC();
}

// Antes de guardar: si OTRO control ya está atado a este mismo camión (otra
// persona, otro celular), se avisa. No se bloquea: puede ser que el primero
// esté mal y haya que rehacerlo.
async function confirmarCamionSinOtroControl(idCarga) {
    if (!vinculoOCActual) return true;
    const otro = (await controlesDeTransporteConocidos()).find(c => c.Id_Carga !== idCarga
        && String(c.Id_OC || '') === String(vinculoOCActual.Id_OC)
        && String(c.Id_Camion_OC || '') === String(vinculoOCActual.Id_Camion_OC));
    if (!otro) return true;
    return confirm('Ojo: la ' + textoVinculoOC(vinculoOCActual) + ' ya tiene otro control de transporte (' +
                   (otro.Fecha || 'sin fecha') + ', ' + (otro.ESTATUS || 'sin estatus') + ').\n\n' +
                   'Si guardás, ese camión va a quedar con dos controles. ¿Guardás igual?');
}

// Lo que el operario toca deja de estar marcado como "viene de la orden".
['input', 'change'].forEach(evento => document.getElementById('form-carga').addEventListener(evento, e => {
    if (e.target && e.target.classList) e.target.classList.remove('desde-oc');
}));

// =========================================================================
// --- 3. TARJETAS DINÁMICAS (PRODUCTOS Y CONTRATOS) -----------------------
// =========================================================================
// Esto se carga desde el celular, parado al lado del camión. Antes, para sumar
// un producto había que SUBIR hasta el botón del encabezado, tocarlo y volver a
// BAJAR pasando por toda la tarjeta recién completada. Con 3 o 4 productos eran
// varias pantallas de scroll de ida y vuelta por cada ítem.
//
// Ahora:
//   - El botón de agregar está ABAJO de la lista, que es donde queda el pulgar
//     al terminar de completar el último ítem.
//   - Al agregar, las tarjetas anteriores se colapsan a una línea de resumen
//     ("Poroto Mung · 3.5mm · Lote 4437 · 175 kg") y la nueva queda a la vista
//     con el foco puesto en su primer campo. La lista no crece a lo largo.
//   - Cada ítem se puede DUPLICAR: en la práctica se carga el mismo producto
//     varias veces cambiando solo el lote, así que copia todo y deja el lote y
//     la posición vacíos.
//   - Tocando el encabezado de una tarjeta se abre o se cierra, para revisar
//     lo cargado sin tener que recorrer todos los campos.

// El encabezado de la app es sticky: hay que descontarlo al hacer scroll.
const ALTO_HEADER_STICKY = 80;

function scrollATarjeta(card) {
    const y = card.getBoundingClientRect().top + window.scrollY - ALTO_HEADER_STICKY;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
}

function valorDeCampo(card, campo) {
    const el = card.querySelector(`[data-field="${campo}"]`);
    return el ? String(el.value || '').trim() : '';
}

// Línea de resumen que se muestra cuando la tarjeta está colapsada.
function resumenDeTarjeta(card) {
    const esProducto = !!card.querySelector('.prod-item');
    const lote = valorDeCampo(card, 'lote');
    const totalKg = valorDeCampo(card, 'total_kg');
    const cartaPorte = valorDeCampo(card, 'carta_porte');

    const partes = esProducto
        ? [valorDeCampo(card, 'producto'), valorDeCampo(card, 'calibre'),
           lote ? 'Lote ' + lote : '', totalKg ? totalKg + ' kg' : '']
        : [valorDeCampo(card, 'contrato_com'), cartaPorte ? 'CP ' + cartaPorte : '',
           esCargaMP() ? valorDeCampo(card, 'patente_chasis').toUpperCase() : '',
           valorDeCampo(card, 'destino')];

    return partes.filter(Boolean).join(' · ') || 'Sin completar';
}

function colapsarTarjeta(card) {
    if (!card) return;
    const resumen = card.querySelector('.card-resumen');
    if (resumen) resumen.textContent = resumenDeTarjeta(card);
    card.classList.add('colapsada');
}

function expandirTarjeta(card) {
    if (card) card.classList.remove('colapsada');
}

function alternarTarjeta(header) {
    const card = header.closest('.dynamic-item-card');
    if (card.classList.contains('colapsada')) expandirTarjeta(card);
    else colapsarTarjeta(card);
}

// Renumera los títulos (si se borra el #2, el #3 pasa a ser #2), actualiza el
// contador del encabezado y esconde el botón de borrar cuando queda uno solo.
function renumerarTarjetas(wrapper, etiqueta) {
    const cards = wrapper.querySelectorAll('.dynamic-item-card');
    cards.forEach((card, i) => {
        const titulo = card.querySelector('.card-titulo');
        if (titulo) titulo.textContent = `${etiqueta} #${i + 1}`;
        card.classList.toggle('unico', cards.length === 1);
    });
    const contador = document.getElementById(wrapper.dataset.contador || '');
    if (contador) contador.textContent = cards.length;
}

// Deja a la vista la tarjeta recién creada: colapsa las demás, la centra en
// pantalla y pone el foco donde hay que escribir.
function enfocarTarjetaNueva(wrapper, card, campoAEnfocar) {
    wrapper.querySelectorAll('.dynamic-item-card').forEach(otra => {
        if (otra !== card) colapsarTarjeta(otra);
    });
    setTimeout(() => {
        scrollATarjeta(card);
        const campo = (campoAEnfocar && campoAEnfocar !== true)
            ? card.querySelector(`[data-field="${campoAEnfocar}"]`)
            : card.querySelector('select, input:not([type="hidden"])');
        // preventScroll: el navegador ya no pelea contra nuestro scroll suave
        if (campo) { try { campo.focus({ preventScroll: true }); } catch (e) { campo.focus(); } }
    }, 60);
}

function eliminarItemDinamico(boton) {
    const card = boton.closest('.dynamic-item-card');
    const wrapper = card.parentElement;
    const esProducto = !!card.querySelector('.prod-item');
    if (wrapper.querySelectorAll('.dynamic-item-card').length <= 1) {
        alert('Tiene que quedar al menos un ítem. Si no lo necesitás, dejalo vacío.');
        return;
    }
    card.remove();
    renumerarTarjetas(wrapper, esProducto ? 'Item de Producto' : 'Contrato Comercial');
}

// Encabezado común de las tarjetas (título + resumen + acciones).
function encabezadoTarjetaHtml(etiqueta, indice, funcionDuplicar) {
    return `
        <div class="dynamic-card-header" onclick="alternarTarjeta(this)">
            <div class="card-header-texto">
                <span class="card-titulo">${etiqueta} #${indice}</span>
                <span class="card-resumen"></span>
            </div>
            <div class="card-header-acciones">
                <button type="button" class="btn-card-accion" title="Duplicar este ítem"
                        onclick="event.stopPropagation(); ${funcionDuplicar}(this)"><i class="fas fa-copy"></i></button>
                <button type="button" class="btn-card-accion borrar" title="Eliminar este ítem"
                        onclick="event.stopPropagation(); eliminarItemDinamico(this)"><i class="fas fa-trash-alt"></i></button>
                <i class="fas fa-chevron-up card-chevron"></i>
            </div>
        </div>`;
}

// Copia los valores de una tarjeta en un objeto { campo: valor }.
function valoresDeTarjeta(card, claseItem) {
    const valores = {};
    card.querySelectorAll('.' + claseItem).forEach(el => { valores[el.dataset.field] = el.value; });
    return valores;
}

// Vuelca un objeto de valores en una tarjeta recién creada.
function aplicarValoresATarjeta(card, claseItem, valores) {
    if (!valores) return;
    card.querySelectorAll('.' + claseItem).forEach(el => {
        const valor = valores[el.dataset.field];
        if (valor === undefined) return;
        if (el.tagName === 'SELECT') poblarSelect(el, el.dataset.enum, valor);
        else el.value = valor;
    });
}

// opciones: { valores, enfocar }
//   valores -> precarga los campos (lo usa "Duplicar")
//   enfocar -> true (primer campo) o el nombre de un data-field concreto
function agregarFilaProducto(opciones) {
    opciones = opciones || {};
    const wrapper = document.getElementById('wrapper-productos-dinamicos');
    const index = wrapper.children.length;

    const card = document.createElement('div');
    card.className = 'dynamic-item-card';
    card.innerHTML = `
        ${encabezadoTarjetaHtml('Item de Producto', index + 1, 'duplicarItemProducto')}
        <div class="dynamic-card-body">
        <div class="form-group-row">
            <div class="form-group">
                <label>Producto</label>
                <select class="prod-item enum-select" data-field="producto" data-enum="producto" required></select>
            </div>
            <div class="form-group">
                <label>Calibre</label>
                <select class="prod-item enum-select" data-field="calibre" data-enum="calibre"></select>
            </div>
        </div>
        <div class="form-group-row">
            <div class="form-group">
                <label>Tipo</label>
                <select class="prod-item enum-select" data-field="tipo" data-enum="tipoCarga"></select>
            </div>
            <div class="form-group"><label>N° Lote</label><input type="text" class="prod-item" data-field="lote" placeholder="4639" required></div>
        </div>
        <div class="form-group-row">
            <div class="form-group"><label class="lbl-posicion">Posición Planta</label><input type="text" class="prod-item" data-field="posicion" placeholder="LT-3"></div>
            <div class="form-group">
                <label>Tipo Envase</label>
                <select class="prod-item enum-select" data-field="envase" data-enum="envase"></select>
            </div>
        </div>
        <div class="form-group-row">
            <div class="form-group grupo-cantidad"><label>Cant. Envases</label><input type="text" inputmode="decimal" class="prod-item campo-cantidad campo-numero-ar" data-field="cantidad" value="1"></div>
            <div class="form-group grupo-kgenvase"><label>Kg Envase</label><input type="text" inputmode="decimal" class="prod-item campo-kgenvase campo-numero-ar" data-field="kg_envase" value="25"></div>
            <div class="form-group"><label>Total Kg</label><input type="text" class="prod-item campo-calculado campo-total-kg campo-numero-ar" data-field="total_kg" readonly></div>
        </div>
        </div>
    `;
    wrapper.appendChild(card);

    // Poblar los selects tipo enum recién creados
    card.querySelectorAll('.enum-select').forEach(sel => poblarSelect(sel, sel.dataset.enum, ''));
    aplicarValoresATarjeta(card, 'prod-item', opciones.valores);
    aplicarModoTarjetaProducto(card);

    // Cálculo automático de Total Kg = Cantidad x Kg Envase
    const inputCantidad = card.querySelector('.campo-cantidad');
    const inputKgEnvase = card.querySelector('.campo-kgenvase');
    const inputTotal = card.querySelector('.campo-total-kg');
    function recalcularTotalProducto() {
        const cant = parseNumeroAR(inputCantidad.value);
        const kgEnv = parseNumeroAR(inputKgEnvase.value);
        inputTotal.value = formatNumeroAR(cant * kgEnv, 2);
    }
    inputCantidad.addEventListener('input', recalcularTotalProducto);
    inputKgEnvase.addEventListener('input', recalcularTotalProducto);
    recalcularTotalProducto();

    renumerarTarjetas(wrapper, 'Item de Producto');
    if (opciones.enfocar) enfocarTarjetaNueva(wrapper, card, opciones.enfocar);
    return card;
}

// Casi siempre se carga el mismo producto varias veces cambiando solo el lote:
// se copia todo y se dejan vacíos el lote y la posición, que son propios de
// cada ítem, con el foco puesto directamente en el lote.
function duplicarItemProducto(boton) {
    const origen = boton.closest('.dynamic-item-card');
    const valores = valoresDeTarjeta(origen, 'prod-item');
    valores.lote = '';
    valores.posicion = '';
    agregarFilaProducto({ valores: valores, enfocar: 'lote' });
}

// --- GESTOR CENTRALIZADO DE OPCIONES (Productos, Calibres, Tipos de Carga, Envases) ---
let gestorEnumActivo = 'producto';

function abrirGestorOpciones() {
    cambiarTabGestor(gestorEnumActivo);
    document.getElementById('modal-gestor-opciones').classList.add('active');
}

// Igual que abrirGestorOpciones(), pero abre directo en la pestaña pedida
// (para los botones de engranaje que viven junto a un campo puntual, como
// "Destino de Mercadería" o "Elaboró", en vez del botón general de "Opciones").
function abrirGestorOpcionesEnTab(enumKey) {
    cambiarTabGestor(enumKey);
    document.getElementById('modal-gestor-opciones').classList.add('active');
}

function cerrarGestorOpciones() {
    document.getElementById('modal-gestor-opciones').classList.remove('active');
}

function cambiarTabGestor(enumKey) {
    gestorEnumActivo = enumKey;
    document.querySelectorAll('#modal-gestor-opciones .gestor-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.enum === enumKey);
    });
    document.getElementById('gestor-input-nueva').value = '';
    renderizarListaGestor();
}

function renderizarListaGestor() {
    const lista = document.getElementById('gestor-lista-opciones');
    lista.innerHTML = '';
    const opciones = ENUMS[gestorEnumActivo] || [];

    if (opciones.length === 0) {
        const li = document.createElement('li');
        li.className = 'gestor-vacio';
        li.textContent = 'No hay opciones. Agregá la primera abajo.';
        lista.appendChild(li);
        return;
    }

    opciones.forEach(valor => {
        const li = document.createElement('li');
        const span = document.createElement('span');
        span.textContent = valor;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gestor-btn-quitar';
        btn.title = `Quitar "${valor}"`;
        btn.innerHTML = '<i class="fas fa-trash-alt"></i>';
        btn.addEventListener('click', () => quitarOpcionGestor(valor));
        li.appendChild(span);
        li.appendChild(btn);
        lista.appendChild(li);
    });
}

function agregarOpcionGestor() {
    const input = document.getElementById('gestor-input-nueva');
    const valor = input.value.trim();
    if (!valor) { input.focus(); return; }
    if (ENUMS[gestorEnumActivo].some(v => v.toLowerCase() === valor.toLowerCase())) {
        alert(`"${valor}" ya existe en esta lista.`);
        input.select();
        return;
    }
    ENUMS[gestorEnumActivo].push(valor);
    guardarEnums();
    input.value = '';
    input.focus();
    renderizarListaGestor();
    refrescarSelectsEnum(gestorEnumActivo);
}

function quitarOpcionGestor(valor) {
    const confirmado = confirm(`¿Quitar "${valor}" de la lista de opciones?\n(esto no borra los registros ya guardados que usan ese valor)`);
    if (!confirmado) return;
    ENUMS[gestorEnumActivo] = ENUMS[gestorEnumActivo].filter(v => v !== valor);
    guardarEnums();
    renderizarListaGestor();
    refrescarSelectsEnum(gestorEnumActivo);
}

// Repuebla en vivo todos los selects del formulario que usan el enum modificado, conservando la selección actual
function refrescarSelectsEnum(enumKey) {
    document.querySelectorAll(`select.enum-select[data-enum="${enumKey}"]`).forEach(sel => {
        poblarSelect(sel, enumKey, sel.value);
    });
    // Los selects de responsable dentro del historial de tickets también usan la lista de personal
    if (enumKey === 'personal' && db && typeof renderTicketsTicketera === 'function') {
        renderTicketsTicketera();
    }
}

// Agregar con Enter y cerrar con Escape
document.addEventListener('DOMContentLoaded', function() {
    const inputNueva = document.getElementById('gestor-input-nueva');
    if (inputNueva) {
        inputNueva.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') { e.preventDefault(); agregarOpcionGestor(); }
        });
    }
    document.addEventListener('keydown', function(e) {
        const modal = document.getElementById('modal-gestor-opciones');
        if (e.key === 'Escape' && modal && modal.classList.contains('active')) cerrarGestorOpciones();
    });
});

// Abre el gestor de opciones directo en la pestaña Personal (usado desde la Ticketera)
function abrirGestorPersonal() {
    cambiarTabGestor('personal');
    document.getElementById('modal-gestor-opciones').classList.add('active');
}

// --- VISTA DE CONTRATOS (solo lectura sobre los datos de Control de Carga) ---
function abrirVistaContratos() {
    cambiarVista('view-contratos');
    renderizarTablaContratos();
}

// Filtros de la vista de Contratos: refrescan la tabla en vivo
document.getElementById('filter-cont-search').addEventListener('input',
    (typeof rebotar === 'function') ? rebotar(function () { renderizarTablaContratos(); }) : renderizarTablaContratos);
document.getElementById('filter-cont-fecha-desde').addEventListener('change', renderizarTablaContratos);
document.getElementById('filter-cont-fecha-hasta').addEventListener('change', renderizarTablaContratos);
document.getElementById('filter-cont-tipo').addEventListener('change', renderizarTablaContratos);

// Búsqueda rápida de Contratos. Un número corto ("102", "95") es un número de
// contrato: todas las cartas de porte empiezan con "1023...", así que buscarlo
// como texto suelto traía todas las filas. Se compara contra el número que va
// después del guion (CN26-102 B) o al principio, sin importar ceros adelante.
function coincideBusquedaContrato(f, txt) {
    const t = txt.trim().toLowerCase();
    if (!t) return true;
    if (/^\d{1,4}$/.test(t)) {
        const numero = new RegExp('(^|[-\\s])0*' + String(parseInt(t, 10)) + '(?!\\d)');
        return numero.test(String(f.contrato_com || '')) || numero.test(String(f.contrato_cli || ''));
    }
    const textoFila = `${f.contrato_com} ${f.contrato_cli} ${f.carta_porte} ${f.patente} ${f.observaciones}`.toLowerCase();
    return textoFila.includes(t);
}

async function renderizarTablaContratos() {
    const tbody = document.getElementById('tabla-contratos-body');
    const contador = document.getElementById('contratos-contador');
    if (!tbody) return;

    // Valores actuales de los filtros
    const txt = (document.getElementById('filter-cont-search').value || '').toLowerCase();
    const fechaDesde = document.getElementById('filter-cont-fecha-desde').value;
    const fechaHasta = document.getElementById('filter-cont-fecha-hasta').value;
    const tipo = document.getElementById('filter-cont-tipo').value;

    // Misma combinación de fuentes que el historial: locales pendientes + sincronizados con Sheets
    const registrosLocales = await obtenerRegistrosLocales();
    const idsLocales = new Set(registrosLocales.map(r => r.Id_Carga));
    const remotosNoDuplicados = historialGeneral.filter(r => !idsLocales.has(r.Id_Carga));
    const listaCombinada = registrosLocales.concat(remotosNoDuplicados);

    // Aplanamos: cada contrato de cada registro es una fila, heredando la fecha y observaciones del registro
    const filas = [];
    listaCombinada.forEach(registro => {
        let contratos = registro.Contratos || [];
        if (typeof contratos === 'string') { try { contratos = JSON.parse(contratos); } catch (e) { contratos = []; } }
        if (!Array.isArray(contratos)) return;
        contratos.forEach(c => {
            filas.push({
                // Para poder editar los Kg de descarga hace falta saber QUÉ
                // fila tocar. id_contrato es el UUID de la hoja "Contrato
                // Comercial"; los registros que todavía están en la cola
                // local no lo tienen todavía (lo asigna el backend).
                id_contrato: c.id_contrato || '',
                id_carga: registro.Id_Carga || '',
                pendiente: !!registro._pendienteSync,
                fecha: registro.Fecha || '-',
                tipo: registro.Tipo_Carga || 'PT',
                contrato_com: c.contrato_com || '-',
                contrato_cli: c.contrato_cli || '-',
                carta_porte: c.carta_porte || '-',
                // En MP la patente va por carta de porte; en PT es la del control.
                patente: c.patente_chasis || registro.Patente_Chasis || '-',
                kg_cp: parseFloat(c.kg_cp) || 0,
                kg_descarga: parseFloat(c.kg_descarga) || 0,
                observaciones: registro.Indicaciones_Descarga || '-',
                archivo_cp: c.archivo_cp || ''
            });
        });
    });

    // Filtrado por rango de fechas y búsqueda rápida (contrato comercial, cliente o carta de porte)
    const filtradas = filas.filter(f => {
        if (fechaDesde && f.fecha && f.fecha < fechaDesde) return false;
        if (fechaHasta && f.fecha && f.fecha > fechaHasta) return false;
        if (tipo && f.tipo !== tipo) return false;
        if (txt && !coincideBusquedaContrato(f, txt)) return false;
        return true;
    });

    // Más recientes primero
    filtradas.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

    if (contador) contador.textContent = `${filtradas.length} contrato${filtradas.length === 1 ? '' : 's'}`;

    if (filtradas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:20px; color:#999;">No hay contratos que coincidan con los filtros.</td></tr>`;
        return;
    }

    const fmt = n => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
    tbody.innerHTML = '';
    filtradas.forEach(f => {
        // Diferencia solicitada: Kg CP - Kg Descarga (calculada en vivo, no se toca el dato guardado)
        const diferencia = f.kg_cp - f.kg_descarga;
        const claseDif = diferencia < 0 ? 'dif-negativa' : (diferencia > 0 ? 'dif-positiva' : '');
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="Fecha">${escapeHtml(f.fecha)}</td>
            <td data-label="Tipo">${escapeHtml(f.tipo)}</td>
            <td data-label="Contrato Comercial">${escapeHtml(f.contrato_com)}</td>
            <td data-label="Contrato Cliente">${escapeHtml(f.contrato_cli)}</td>
            <td data-label="Carta de Porte">${escapeHtml(f.carta_porte)}</td>
            <td data-label="Patente">${escapeHtml(f.patente)}</td>
            <td data-label="Kg CP">${fmt(f.kg_cp)}</td>
            <td data-label="Kg Descarga" class="celda-kg-descarga">${celdaKgDescargaHtml(f)}</td>
            <td data-label="Diferencia KG" class="${claseDif}"><b>${fmt(diferencia)}</b></td>
            <td data-label="Observaciones CP">${escapeHtml(f.observaciones)}</td>
            <td data-label="Archivo">${archivoCpLinkHtml(f.archivo_cp)}</td>
        `;
        tbody.appendChild(tr);
    });
}

// ---------------------------------------------------------------------------
// EDITAR LOS KG DE DESCARGA DESDE CONTRATOS
// ---------------------------------------------------------------------------
// Antes, para corregir un número había que abrir la carga entera en Control
// de Carga y volver a guardarla. Acá se toca una sola celda del Sheet.

function celdaKgDescargaHtml(f) {
    const valor = formatNumeroAR(f.kg_descarga);

    // Un contrato que todavía no subió no tiene UUID: el backend se lo asigna
    // al guardarlo. Editarlo acá no tendría a qué fila apuntar.
    if (!f.id_contrato) {
        return '<span class="kg-no-editable" title="Este contrato todavía no se sincronizó. Se puede editar desde Control de Transporte.">' + valor + '</span>';
    }

    return '<button type="button" class="kg-editable" '
         +   'data-contrato="' + escapeHtml(f.id_contrato) + '" '
         +   'data-carga="' + escapeHtml(f.id_carga) + '" '
         +   'data-kgcp="' + escapeHtml(String(f.kg_cp)) + '" '
         +   'title="Tocá para editar los kg de descarga">'
         +   valor
         + '<i class="fas fa-pen"></i>'
         + '</button>';
}

// Un solo listener para toda la tabla, en vez de uno por fila: la tabla se
// vuelve a dibujar seguido y así no quedan listeners viejos dando vueltas.
document.addEventListener('click', function (ev) {
    const boton = ev.target && ev.target.closest ? ev.target.closest('.kg-editable') : null;
    if (!boton) return;
    abrirEdicionKgDescarga(boton);
});

function abrirEdicionKgDescarga(boton) {
    if (boton.dataset.editando === '1') return;
    boton.dataset.editando = '1';

    const celda = boton.parentNode;
    const idContrato = boton.dataset.contrato;
    const idCarga = boton.dataset.carga;
    const kgCp = parseFloat(boton.dataset.kgcp) || 0;
    const valorOriginal = parseNumeroAR(boton.textContent);

    const input = document.createElement('input');
    input.type = 'number';
    input.step = '0.01';
    input.min = '0';
    input.className = 'kg-input';
    input.value = valorOriginal || '';

    celda.innerHTML = '';
    celda.appendChild(input);
    input.focus();
    input.select();

    let cerrado = false;

    function cancelar() {
        if (cerrado) return;
        cerrado = true;
        renderizarTablaContratos();
    }

    async function guardar() {
        if (cerrado) return;
        const texto = String(input.value).trim();
        const nuevo = texto === '' ? '' : Number(texto);

        if (texto !== '' && (isNaN(nuevo) || nuevo < 0)) {
            alert('Los kg de descarga tienen que ser un número igual o mayor que cero.');
            input.focus();
            return;
        }
        if (nuevo === valorOriginal) { cancelar(); return; }

        // Un cero de más es el error típico. Se avisa, no se prohíbe.
        if (texto !== '' && kgCp > 0 && (nuevo > kgCp * 2 || nuevo > 1000000)) {
            const sigue = confirm('Los kg de descarga (' + formatNumeroAR(nuevo) + ') son muy distintos ' +
                'a los kg de la carta de porte (' + formatNumeroAR(kgCp) + ').\n\n¿Es correcto?');
            if (!sigue) { input.focus(); return; }
        }

        cerrado = true;
        celda.innerHTML = '<span class="kg-guardando">Guardando…</span>';

        try {
            await enviarAlBackend({
                _accion: 'actualizar_kg_descarga',
                id_contrato: idContrato,
                kg_descarga: nuevo
            });
            // Se actualiza también la copia en memoria: si no, la tabla se
            // vuelve a dibujar con el valor viejo y parece que no se guardó.
            actualizarKgEnMemoria(idCarga, idContrato, nuevo);
        } catch (err) {
            console.error('No se pudo guardar los kg de descarga:', err);
            alert('No se pudo guardar: ' + ((err && err.message) || 'sin conexión con el servidor') +
                  '\n\nEl valor quedó como estaba.');
        }
        renderizarTablaContratos();
    }

    input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); guardar(); }
        if (ev.key === 'Escape') { ev.preventDefault(); cancelar(); }
    });
    input.addEventListener('blur', guardar);
}

// Deja el valor nuevo en historialGeneral y en la copia guardada del celular.
function actualizarKgEnMemoria(idCarga, idContrato, kg) {
    let tocado = false;
    historialGeneral.forEach(function (registro) {
        if (registro.Id_Carga !== idCarga) return;
        let contratos = registro.Contratos;
        if (typeof contratos === 'string') { try { contratos = JSON.parse(contratos); } catch (e) { return; } }
        if (!Array.isArray(contratos)) return;
        contratos.forEach(function (c) {
            if (c.id_contrato === idContrato) { c.kg_descarga = kg; tocado = true; }
        });
        registro.Contratos = contratos;
    });
    // Si no se guarda la copia, al abrir la app sin señal volvería el valor viejo.
    if (tocado && typeof guardarHistorialLocal === 'function') {
        guardarHistorialLocal('cargas', historialGeneral);
    }
    return tocado;
}

window.celdaKgDescargaHtml = celdaKgDescargaHtml;
window.actualizarKgEnMemoria = actualizarKgEnMemoria;

function agregarFilaContrato(opciones) {
    opciones = opciones || {};
    const wrapper = document.getElementById('wrapper-contratos-dinamicos');
    const index = wrapper.children.length;

    const card = document.createElement('div');
    card.className = 'dynamic-item-card';
    card.innerHTML = `
        ${encabezadoTarjetaHtml('Contrato Comercial', index + 1, 'duplicarItemContrato')}
        <div class="dynamic-card-body">
        <div class="form-group-row">
            <div class="form-group"><label>Contrato Comercial</label><input type="text" class="cont-item" data-field="contrato_com" placeholder="CN26-057 B"></div>
            <div class="form-group"><label>Contrato Cliente</label><input type="text" class="cont-item" data-field="contrato_cli" placeholder="OC19147"></div>
        </div>
        <div class="form-group-row">
            <div class="form-group"><label>Carta de Porte</label><input type="text" class="cont-item" data-field="carta_porte" placeholder="10233036961"></div>
            <div class="form-group grupo-patente-cp hidden"><label>Patente Chasis</label><input type="text" class="cont-item campo-patente-cp" data-field="patente_chasis" placeholder="AA123BB" autocapitalize="characters"></div>
        </div>
        <div class="form-group">
            <label>Destino de Mercadería</label>
            <select class="cont-item enum-select" data-field="destino" data-enum="destino"></select>
        </div>
        <div class="form-group">
            <label>Carta de Porte (archivo adjunto)</label>
            <input type="file" class="cont-archivo-input" accept="image/*,.pdf,.doc,.docx" onchange="handleArchivoCP(this)">
            <input type="hidden" class="cont-item" data-field="archivo_cp">
            <div class="archivo-preview">Sin archivo</div>
        </div>
        <div class="form-group-row">
            <div class="form-group"><label>Kg CP</label><input type="text" inputmode="decimal" class="cont-item campo-kgcp campo-numero-ar" data-field="kg_cp" value="0"></div>
            <div class="form-group grupo-kgdescarga"><label>Kg Descarga</label><input type="text" inputmode="decimal" class="cont-item campo-kgdescarga campo-numero-ar" data-field="kg_descarga" value="0"></div>
            <div class="form-group grupo-diferencia"><label>Diferencia de Carga</label><input type="text" class="cont-item campo-calculado campo-diferencia campo-numero-ar" data-field="diferencia_carga" readonly></div>
        </div>
        <div class="form-group grupo-observaciones-cp">
            <label>Observaciones CP</label>
            <input type="text" class="cont-item" data-field="observaciones_cp" placeholder="Ej: carga parcial, rotura de precinto">
        </div>
        </div>
    `;
    wrapper.appendChild(card);

    card.querySelectorAll('.enum-select').forEach(sel => poblarSelect(sel, sel.dataset.enum, ''));
    aplicarValoresATarjeta(card, 'cont-item', opciones.valores);
    aplicarModoTarjetaContrato(card);

    // Cálculo automático de Diferencia de Carga = Kg Descarga - Kg CP
    const inputKgCP = card.querySelector('.campo-kgcp');
    const inputKgDescarga = card.querySelector('.campo-kgdescarga');
    const inputDiferencia = card.querySelector('.campo-diferencia');
    function recalcularDiferencia() {
        const kgCP = parseNumeroAR(inputKgCP.value);
        const kgDesc = parseNumeroAR(inputKgDescarga.value);
        inputDiferencia.value = formatNumeroAR(kgDesc - kgCP, 2);
    }
    inputKgCP.addEventListener('input', recalcularDiferencia);
    inputKgDescarga.addEventListener('input', recalcularDiferencia);
    recalcularDiferencia();

    renumerarTarjetas(wrapper, 'Contrato Comercial');
    if (opciones.enfocar) enfocarTarjetaNueva(wrapper, card, opciones.enfocar);
    return card;
}

// Varias cartas de porte del mismo contrato y destino: se copia el contrato y
// el destino, y se deja en blanco lo que cambia en cada viaje.
function duplicarItemContrato(boton) {
    const origen = boton.closest('.dynamic-item-card');
    const valores = valoresDeTarjeta(origen, 'cont-item');
    valores.carta_porte = '';
    valores.archivo_cp = '';
    valores.patente_chasis = '';
    valores.kg_descarga = 0;
    const card = agregarFilaContrato({ valores: valores, enfocar: 'carta_porte' });
    // El adjunto no se hereda: es un archivo distinto por cada carta de porte.
    const preview = card.querySelector('.archivo-preview');
    if (preview) preview.textContent = 'Sin archivo';
}

// --- 4. AUTENTICACIÓN (LOGIN) ---
// La validación real (lista blanca + hash de contraseña) vive en auth.js.
document.getElementById('form-login').addEventListener('submit', async function(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;
    const boton = document.getElementById('btn-login');
    const errorBox = document.getElementById('login-error');

    errorBox.classList.add('hidden');
    boton.disabled = true;
    boton.textContent = 'Verificando...';

    const resultado = await iniciarSesion(email, password);

    boton.disabled = false;
    boton.textContent = 'Iniciar Sesión';

    if (resultado.ok) {
        document.getElementById('form-login').reset();
        // Llegó una versión nueva mientras escribía la contraseña (offline.js):
        // se aplica ahora, que no hay nada a medio cargar. La sesión ya quedó
        // guardada, así que vuelve directo al menú con la versión nueva.
        if (window.braunVersionPendiente) { location.reload(); return; }
        // Ahora sí hay token: se baja todo y sale lo que quedó en cola.
        cargarYSincronizarTodo();
        // Si venía del link de un correo de la ticketera, retomamos ese destino
        if ((location.hash || '').startsWith('#/ticketera')) {
            abrirTicketera();
        } else {
            cambiarVista('view-menu-principal');
        }
        // Si quedó algo a medio cargar (la sesión venció con el formulario
        // abierto, o el teléfono cerró la app), se reabre (borradores.js).
        if (typeof recuperarBorrador === 'function') recuperarBorrador();
        // Entró con la contraseña genérica: se le ofrece crear la propia.
        // Va con un pequeño retraso para que primero se vea el menú y el cartel
        // no aparezca sobre la pantalla de login.
        if (resultado.debeDefinirClave) setTimeout(ofrecerDefinirPassword, 700);
    } else {
        errorBox.textContent = resultado.error;
        errorBox.classList.remove('hidden');
    }
});

function cerrarSesion() {
    cerrarSesionAuth();
    cambiarVista('view-login');
}

// =============================================================================
// CONTRASEÑAS: recuperar por correo y cambiar la propia
// -----------------------------------------------------------------------------
// La criptografía y las llamadas al backend están en auth.js. Acá va solo la
// pantalla: mostrar avisos, deshabilitar botones y encadenar los dos pasos.
// =============================================================================

function avisoAuth(id, texto, esError) {
    const caja = document.getElementById(id);
    if (!caja) return;
    if (!texto) { caja.classList.add('hidden'); return; }
    caja.textContent = texto;
    caja.classList.remove('hidden');
    caja.classList.toggle('login-ok', !esError);
}

// --- RECUPERAR (sin sesión, desde el login) ---------------------------------

function abrirRecuperarPassword() {
    volverAlPaso1();
    // Si ya escribió el correo en el login, se arrastra para no tipearlo de nuevo
    const delLogin = (document.getElementById('login-email').value || '').trim();
    if (delLogin) document.getElementById('rec-email').value = delLogin;
    document.getElementById('modal-recuperar').classList.add('active');
    setTimeout(() => document.getElementById('rec-email').focus(), 150);
}

function cerrarRecuperarPassword() {
    document.getElementById('modal-recuperar').classList.remove('active');
}

function volverAlPaso1() {
    document.getElementById('recuperar-paso-1').classList.remove('hidden');
    document.getElementById('recuperar-paso-2').classList.add('hidden');
    ['rec-codigo', 'rec-pass-1', 'rec-pass-2'].forEach(id => { document.getElementById(id).value = ''; });
    avisoAuth('rec-aviso-1', '');
    avisoAuth('rec-aviso-2', '');
}

async function pedirCodigoUI() {
    const email = (document.getElementById('rec-email').value || '').trim();
    if (!email || email.indexOf('@') === -1) {
        avisoAuth('rec-aviso-1', 'Escribí un correo válido.', true);
        return;
    }

    const boton = document.getElementById('btn-rec-pedir');
    boton.disabled = true;
    boton.textContent = 'Enviando...';
    avisoAuth('rec-aviso-1', '');

    try {
        const r = await pedirCodigoRecuperacion(email);
        if (!r.ok) { avisoAuth('rec-aviso-1', r.error, true); return; }

        document.getElementById('rec-destino').textContent = email;
        document.getElementById('recuperar-paso-1').classList.add('hidden');
        document.getElementById('recuperar-paso-2').classList.remove('hidden');
        avisoAuth('rec-aviso-2', 'Código enviado. Vence en ' + (r.minutos || 15) + ' minutos.', false);
        setTimeout(() => document.getElementById('rec-codigo').focus(), 150);
    } catch (err) {
        console.error('Error al pedir el código:', err);
        avisoAuth('rec-aviso-1', err.message || 'No se pudo pedir el código.', true);
    } finally {
        boton.disabled = false;
        boton.innerHTML = '<i class="fas fa-paper-plane"></i> Enviarme el código';
    }
}

async function confirmarRecuperacionUI() {
    const email = (document.getElementById('rec-email').value || '').trim();
    const codigo = (document.getElementById('rec-codigo').value || '').trim();
    const p1 = document.getElementById('rec-pass-1').value;
    const p2 = document.getElementById('rec-pass-2').value;

    if (!/^\d{6}$/.test(codigo)) {
        avisoAuth('rec-aviso-2', 'El código son 6 números.', true);
        return;
    }
    const problema = validarPasswordNueva(p1, p2);
    if (problema) { avisoAuth('rec-aviso-2', problema, true); return; }

    const boton = document.getElementById('btn-rec-confirmar');
    boton.disabled = true;
    boton.textContent = 'Guardando...';
    avisoAuth('rec-aviso-2', '');

    try {
        const r = await confirmarRecuperacion(email, codigo, p1);
        if (!r.ok) { avisoAuth('rec-aviso-2', r.error, true); return; }

        cerrarRecuperarPassword();
        // Con la sesión abierta es la primera contraseña de alguien que entró
        // con la genérica: sigue adentro, ya con su token (auth.js).
        if (haySesionActiva()) {
            alert('¡Listo! Tu contraseña personal quedó creada.\n\nLa próxima vez entrá con ella.');
            return;
        }
        document.getElementById('login-email').value = email;
        document.getElementById('login-password').value = '';
        document.getElementById('login-password').focus();
        alert('¡Listo! Tu contraseña quedó cambiada.\n\nYa podés entrar con la nueva.');
    } catch (err) {
        console.error('Error al confirmar la recuperación:', err);
        avisoAuth('rec-aviso-2', err.message || 'No se pudo cambiar la contraseña.', true);
    } finally {
        boton.disabled = false;
        boton.innerHTML = '<i class="fas fa-check"></i> Guardar la contraseña nueva';
    }
}

// --- CAMBIAR LA PROPIA (con sesión abierta) ---------------------------------

function abrirCambiarPassword() {
    const sesion = obtenerSesion();
    if (!sesion) { alert('Iniciá sesión para cambiar tu contraseña.'); return; }

    document.getElementById('cam-usuario').textContent = sesion.nombre + ' <' + sesion.email + '>';
    ['cam-actual', 'cam-nueva-1', 'cam-nueva-2'].forEach(id => { document.getElementById(id).value = ''; });
    avisoAuth('cam-aviso', '');
    document.getElementById('modal-cambiar-password').classList.add('active');
    setTimeout(() => document.getElementById('cam-actual').focus(), 150);
}

function cerrarCambiarPassword() {
    document.getElementById('modal-cambiar-password').classList.remove('active');
}

async function guardarPasswordNuevaUI() {
    const sesion = obtenerSesion();
    if (!sesion) { alert('Se cerró tu sesión. Volvé a entrar.'); return; }

    const actual = document.getElementById('cam-actual').value;
    const p1 = document.getElementById('cam-nueva-1').value;
    const p2 = document.getElementById('cam-nueva-2').value;

    if (!actual) { avisoAuth('cam-aviso', 'Escribí tu contraseña actual.', true); return; }
    const problema = validarPasswordNueva(p1, p2);
    if (problema) { avisoAuth('cam-aviso', problema, true); return; }
    if (p1 === actual) { avisoAuth('cam-aviso', 'La contraseña nueva tiene que ser distinta de la actual.', true); return; }

    const boton = document.getElementById('btn-cam-guardar');
    boton.disabled = true;
    boton.textContent = 'Guardando...';
    avisoAuth('cam-aviso', '');

    try {
        const r = await definirPasswordPropia(sesion.email, actual, p1);
        if (r.requiereCodigo) {
            cerrarCambiarPassword();
            abrirCrearPasswordConCodigo();
            return;
        }
        if (!r.ok) { avisoAuth('cam-aviso', r.error, true); return; }
        cerrarCambiarPassword();
        alert('¡Listo! Tu contraseña quedó cambiada.\n\nLa próxima vez entrá con la nueva.');
    } catch (err) {
        console.error('Error al cambiar la contraseña:', err);
        avisoAuth('cam-aviso', err.message || 'No se pudo cambiar la contraseña.', true);
    } finally {
        boton.disabled = false;
        boton.innerHTML = '<i class="fas fa-check"></i> Guardar';
    }
}

// Al entrar con la contraseña genérica, se le ofrece crear la propia. No se
// fuerza: si el operario está en medio de una carga, obligarlo a cambiarla lo
// deja trabado. Se le ofrece una vez por sesión.
function ofrecerDefinirPassword() {
    const sesion = obtenerSesion();
    if (!sesion) return;
    const quiere = confirm(
        'Estás usando la contraseña genérica, la misma que el resto del equipo.\n\n' +
        '¿Querés crear tu contraseña personal ahora?\n\n' +
        'Te mandamos un código a tu correo para confirmar que sos vos. ' +
        'También podés hacerlo más tarde desde "Mi contraseña" en el menú.'
    );
    if (quiere) abrirCrearPasswordConCodigo();
}

// La primera contraseña se crea con el código del correo (el backend ya no la
// acepta sin esa prueba). Es la misma pantalla de "Olvidé mi contraseña", con
// el correo de la sesión ya puesto.
function abrirCrearPasswordConCodigo() {
    const sesion = obtenerSesion();
    abrirRecuperarPassword();
    if (sesion) document.getElementById('rec-email').value = sesion.email;
}

// El botón flotante del Agente de IA ahora abre el chat real (agente.js).
// Se conserva este nombre por compatibilidad con versiones cacheadas del HTML.
function mostrarProximamenteAgenteIA() {
    if (typeof abrirAgenteIA === "function") { abrirAgenteIA(); return; }
    alert("🤖 El Agente de IA todavía no está disponible en esta versión.");
}

// --- 5. CONTROL DE CONEXIÓN ---
function updateOnlineStatus() {
    const badge = document.getElementById("status-badge");
    if (navigator.onLine) {
        badge.textContent = "Online";
        badge.className = "online";
        // Sin sesión no se pide nada al servidor (ver cargarYSincronizarTodo).
        if (!haySesionActiva()) return;
        sincronizarDatosPendientes();
        cargarHistorialDesdeGoogle();
        sincronizarTicketsPendientes();
        if (typeof sincronizarCalidadPendientes === 'function') sincronizarCalidadPendientes();
        // Volvió la señal: se refresca Calidad para que no quede el cartel de
        // "copia guardada" con datos viejos (lo que se vio el 27/10 en campo).
        if (typeof cargarHistorialCalidadDesdeGoogle === 'function') cargarHistorialCalidadDesdeGoogle();
        if (typeof sincronizarMuestreosPendientes === 'function') sincronizarMuestreosPendientes();
        if (typeof cargarMuestreosDesdeGoogle === 'function') cargarMuestreosDesdeGoogle();
    } else {
        badge.textContent = "Offline";
        badge.className = "offline";
    }
}
window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);

// --- BOTÓN "ACTUALIZAR" SIEMPRE VISIBLE EN EL HEADER ---
document.getElementById('btn-refrescar').addEventListener('click', actualizarManualmente);

function actualizarManualmente() {
    const boton = document.getElementById('btn-refrescar');
    const icono = boton ? boton.querySelector('i') : null;
    if (icono) icono.classList.add('fa-spin');

    renderOfflineCount();

    const terminar = () => {
        filtrarYRenderizarTabla();
        if (icono) icono.classList.remove('fa-spin');
    };

    if (navigator.onLine && !WEB_APP_URL.includes("AQUÍ_VA")) {
        sincronizarDatosPendientes();
        fetch(urlBackend("read"))
            .then(res => res.json())
            .then(data => { if (Array.isArray(data)) historialGeneral = data; })
            .catch(err => console.error("No se pudo actualizar desde el servidor:", err))
            .finally(terminar);
    } else {
        // Sin conexión: al menos refrescamos la vista con lo que haya en la cola local
        setTimeout(terminar, 300);
    }
}


// --- 6. MANEJO DE FIRMAS DIGITALES ---
function initCanvasFirma(id) {
    const canvas = document.getElementById(id);
    if(!canvas) return;
    // Si el tab "Nuevo" todavía está oculto (display:none), offsetWidth da 0:
    // fijar canvas.width = 0 en ese momento deja la firma inutilizable para
    // siempre, aunque el tab se muestre después. Mejor no tocar el tamaño
    // todavía; switchTab('nuevo') vuelve a llamar a esta función apenas el
    // tab es visible.
    if (canvas.offsetWidth === 0) return;

    const ctx = canvas.getContext("2d");
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight || 150;
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 3;

    // Los listeners de dibujo se ponen una sola vez por canvas: esta función
    // se vuelve a llamar cada vez que se abre/edita un registro (para
    // redimensionar), y no queremos ir acumulando handlers duplicados.
    if (canvas.dataset.firmaInit === '1') return;
    canvas.dataset.firmaInit = '1';

    let drawing = false;

    function getPos(e) {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return { x: clientX - rect.left, y: clientY - rect.top };
    }

    function startDraw(e) { drawing = true; ctx.beginPath(); const p = getPos(e); ctx.moveTo(p.x, p.y); }
    function draw(e) { if(!drawing) return; e.preventDefault(); const p = getPos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); }
    function stopDraw() { drawing = false; }

    canvas.addEventListener("mousedown", startDraw); canvas.addEventListener("mousemove", draw); window.addEventListener("mouseup", stopDraw);
    canvas.addEventListener("touchstart", startDraw); canvas.addEventListener("touchmove", draw); window.addEventListener("touchend", stopDraw);
}

function limpiarFirma(id) {
    const canvas = document.getElementById(id);
    if(canvas) canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

// --- 7. CONFIGURACIÓN Y COMPRESIÓN DE LAS FOTOS ---
let fotosEnProceso = 0;

function configurarFoto(inputId, previewId, keyName) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.addEventListener("change", function(e) {
        const file = e.target.files[0];
        if (file) {
            fotosEnProceso++;
            document.getElementById(previewId).innerHTML = "⏳ Procesando...";

            const reader = new FileReader();
            reader.onload = function(event) {
                const img = new Image();
                img.onload = function() {
                    try {
                        const canvas = document.createElement("canvas");
                        const max_width = 600;
                        let width = img.width;
                        let height = img.height;
                        if (width > max_width) {
                            height *= max_width / width;
                            width = max_width;
                        }
                        canvas.width = width;
                        canvas.height = height;
                        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
                        const compressed = canvas.toDataURL("image/jpeg", 0.5);
                        fotosBase64[keyName] = compressed;
                        const previewDiv = document.getElementById(previewId);
                        previewDiv.innerHTML = '';
                        previewDiv.style.backgroundImage = `url(${compressed})`;
                        previewDiv.style.backgroundSize = 'cover';
                        previewDiv.style.backgroundPosition = 'center center';
                        const box = previewDiv.closest('.photo-box'); if (box) box.classList.add('has-photo');
                        // Hacer clickable la preview para abrir modal ampliado
                        previewDiv.style.cursor = 'pointer';
                        previewDiv.onclick = function() { openImageSlider(keyName); };
                    } catch (err) {
                        console.error("Error al comprimir la foto:", keyName, err);
                        document.getElementById(previewId).innerHTML = "⚠️ Error, reintentá la foto";
                    } finally {
                        fotosEnProceso--;
                    }
                };
                img.onerror = function() {
                    console.error("La imagen no pudo cargarse:", keyName);
                    const previewDiv = document.getElementById(previewId);
                    previewDiv.innerHTML = "⚠️ Error, reintentá la foto";
                    previewDiv.style.backgroundImage = '';
                    const boxErr = previewDiv.closest('.photo-box'); if (boxErr) boxErr.classList.remove('has-photo');
                    fotosEnProceso--;
                };
                img.src = event.target.result;
            };
            reader.onerror = function() {
                console.error("No se pudo leer el archivo:", keyName);
                const previewDiv = document.getElementById(previewId);
                previewDiv.innerHTML = "⚠️ Error, reintentá la foto";
                previewDiv.style.backgroundImage = '';
                const boxErr2 = previewDiv.closest('.photo-box'); if (boxErr2) boxErr2.classList.remove('has-photo');
                fotosEnProceso--;
            };
            reader.readAsDataURL(file);
        }
    });
}

// --- 7-B. MODAL SIMPLE PARA VISTA AMPLIADA DE IMÁGENES ---
function createImageModal() {
    if (document.querySelector('.image-modal')) return;
    const modal = document.createElement('div');
    modal.className = 'image-modal';
    modal.innerHTML = `
        <div class="backdrop"></div>
        <div class="content">
            <div class="close-btn">&times;</div>
            <div class="nav-prev">&#10094;</div>
            <div class="img-inner"></div>
            <div class="nav-next">&#10095;</div>
            <div class="counter"></div>
            <div class="dots"></div>
        </div>
    `;
    document.body.appendChild(modal);

    const backdrop = modal.querySelector('.backdrop');
    const closeBtn = modal.querySelector('.close-btn');
    const navPrev = modal.querySelector('.nav-prev');
    const navNext = modal.querySelector('.nav-next');
    const imgInner = modal.querySelector('.img-inner');
    const counter = modal.querySelector('.counter');
    const dots = modal.querySelector('.dots');

    let currentIndex = 0;

    function showImageAtIndex(i) {
        currentIndex = (i + PHOTO_KEYS.length) % PHOTO_KEYS.length;
        const key = PHOTO_KEYS[currentIndex];
        const dataUrl = fotosBase64[key] || '';
        if (dataUrl) {
            imgInner.style.backgroundImage = `url(${dataUrl})`;
            imgInner.textContent = '';
        } else {
            imgInner.style.backgroundImage = '';
            imgInner.textContent = 'Sin foto disponible';
            imgInner.style.color = '#fff';
            imgInner.style.display = 'flex';
            imgInner.style.alignItems = 'center';
            imgInner.style.justifyContent = 'center';
        }
        counter.textContent = `${currentIndex + 1} / ${PHOTO_KEYS.length}`;
        // update dots
        dots.innerHTML = '';
        PHOTO_KEYS.forEach((k, idx) => {
            const d = document.createElement('div'); d.className = 'dot'; if (idx === currentIndex) d.classList.add('active'); dots.appendChild(d);
        });
    }

    function openAtIndex(i) {
        showImageAtIndex(i);
        modal.classList.add('active');
    }

    function close() {
        modal.classList.remove('active');
        imgInner.style.backgroundImage = '';
        imgInner.textContent = '';
    }

    navPrev.addEventListener('click', function(e){ e.stopPropagation(); showImageAtIndex(currentIndex - 1); });
    navNext.addEventListener('click', function(e){ e.stopPropagation(); showImageAtIndex(currentIndex + 1); });
    backdrop.addEventListener('click', close);
    closeBtn.addEventListener('click', close);

    // swipe support
    let startX = 0, endX = 0;
    imgInner.addEventListener('touchstart', function(e){ startX = e.touches[0].clientX; }, {passive:true});
    imgInner.addEventListener('touchmove', function(e){ endX = e.touches[0].clientX; }, {passive:true});
    imgInner.addEventListener('touchend', function(){ const dx = endX - startX; if (Math.abs(dx) > 40) { if (dx < 0) showImageAtIndex(currentIndex + 1); else showImageAtIndex(currentIndex - 1); } startX = endX = 0; });

    // keyboard navigation
    window.addEventListener('keydown', function(e){
        if (!modal.classList.contains('active')) return;
        if (e.key === 'Escape') close();
        if (e.key === 'ArrowLeft') showImageAtIndex(currentIndex - 1);
        if (e.key === 'ArrowRight') showImageAtIndex(currentIndex + 1);
    });

    // expose helper on modal element for external calls
    modal._openAtIndex = openAtIndex;
}

function openImageSlider(keyName) {
    createImageModal();
    const modal = document.querySelector('.image-modal');
    const idx = PHOTO_KEYS.indexOf(keyName);
    const startIndex = idx >= 0 ? idx : 0;
    if (modal && modal._openAtIndex) modal._openAtIndex(startIndex);
}

// Inicializar modal en carga del script
document.addEventListener('DOMContentLoaded', function() { createImageModal(); });

// =========================================================================
// --- APARTADO NUEVO: SISTEMA DE TICKETERA SIMPLE -------------------------
// =========================================================================

// Inicializar elementos de la ticketera
function abrirTicketera() {
    // Mostrar vista
    cambiarVista('view-ticketera');
    // Responsables: la lista de usuarios del login (así siempre tenemos su correo
    // para las notificaciones). value = email, texto visible = nombre.
    poblarSelectResponsables();
    // Limpiar formulario y autocompletar solicitante con el usuario logueado
    resetTicketForm();
    cargarTicketsDesdeGoogle();
    renderTicketsTicketera();
}

function poblarSelectResponsables(sel) {
    const select = sel || document.getElementById('ticket-responsable');
    if (!select) return;
    select.innerHTML = '<option value="">-- Elegir responsable --</option>' +
        obtenerUsuariosApp().map(u => `<option value="${escapeHtml(u.email)}">${escapeHtml(u.nombre)}</option>`).join('');
}

// Solicitante: también desplegable con todos los miembros de la empresa.
// value = email, texto = nombre; el correo se completa solo al elegir.
function poblarSelectSolicitante() {
    const select = document.getElementById('ticket-nombre');
    const correo = document.getElementById('ticket-correo');
    if (!select) return;
    select.innerHTML = obtenerUsuariosApp().map(u => `<option value="${escapeHtml(u.email)}">${escapeHtml(u.nombre)}</option>`).join('');
    const sesion = obtenerSesion();
    if (sesion) select.value = sesion.email;
    if (correo) correo.value = select.value || '';
    select.onchange = function() { if (correo) correo.value = this.value || ''; };
}

function resetTicketForm() {
    const form = document.getElementById('form-ticketera');
    if (form) form.reset();
    const preview = document.getElementById('ticket-preview');
    if (preview) preview.textContent = 'Sin archivo';
    // limpiar base64 temporal
    form && (form._archivoBase64 = '');
    // Solicitante: desplegable con los miembros, preseleccionado el usuario logueado
    poblarSelectSolicitante();
}

// Manejo del archivo adjunto: preview y guardado temporal en el form
document.addEventListener('change', function(e){
    if (e.target && e.target.id === 'ticket-archivo') {
        const input = e.target;
        const file = input.files[0];
        const preview = document.getElementById('ticket-preview');
        const form = document.getElementById('form-ticketera');
        if (!file) { if (preview) preview.textContent = 'Sin archivo'; if (form) form._archivoBase64 = ''; return; }
        const reader = new FileReader();
        reader.onload = function(ev){
            const data = ev.target.result;
            if (preview) {
                if (file.type.startsWith('image/')) {
                    preview.innerHTML = '';
                    preview.style.backgroundImage = `url(${data})`;
                    preview.style.backgroundSize = 'cover';
                    preview.style.height = '80px';
                    preview.style.borderRadius = '6px';
                } else {
                    preview.style.backgroundImage = '';
                    preview.textContent = `📎 ${file.name}`;
                }
            }
            if (form) form._archivoBase64 = data;
        };
        reader.readAsDataURL(file);
    }
});

// Guardar nuevo ticket: entra a la cola offline (IndexedDB) y la sincronización
// lo sube al Sheet con _accion "crear_ticket" — el backend guarda la fila Y
// le manda el correo de notificación al responsable. Funciona igual sin conexión:
// al volver internet se sube y recién ahí se notifica.
document.getElementById('form-ticketera').addEventListener('submit', function(e){
    e.preventDefault();
    const selSolicitante = document.getElementById('ticket-nombre');
    const correo = selSolicitante.value.trim();
    const nombre = selSolicitante.selectedIndex >= 0 ? selSolicitante.options[selSolicitante.selectedIndex].text : '';
    const selResponsable = document.getElementById('ticket-responsable');
    const correoResponsable = selResponsable.value;
    const nombreResponsable = selResponsable.selectedIndex > 0 ? selResponsable.options[selResponsable.selectedIndex].text : '';
    const prioridad = document.querySelector('input[name="ticket-prioridad"]:checked').value;
    const detalle = document.getElementById('ticket-detalle').value.trim();
    const form = document.getElementById('form-ticketera');
    const archivo = form && form._archivoBase64 ? form._archivoBase64 : '';

    if (!nombre || !correo) { alert('Completá nombre y correo del solicitante.'); return; }
    if (!correoResponsable) { alert('Elegí el responsable asignado: es quien recibe la notificación del ticket.'); return; }

    const ticket = {
        id_ticket: 'TK-' + Date.now(),
        usuario_registro: usuarioRegistroActual(),
        fecha_creacion: new Date().toISOString(),
        fecha_cierre: '',
        nombre_solicitante: nombre,
        correo_solicitante: correo,
        responsable_asignado: nombreResponsable,
        correo_responsable: correoResponsable,
        prioridad: prioridad,
        detalle_solicitud: detalle,
        archivo_adjunto: archivo,
        estado_ticket: 'Abierto',
        respuesta: '',
        fecha_respuesta: ''
    };

    const tx = db.transaction(['ticketera_tickets'], 'readwrite');
    const store = tx.objectStore('ticketera_tickets');
    const req = store.add(ticket);
    req.onsuccess = function() {
        resetTicketForm();
        renderTicketsTicketera();
        if (navigator.onLine) {
            sincronizarTicketsPendientes();
            alert(`Ticket creado. ${nombreResponsable} va a recibir la notificación por correo.`);
        } else {
            alert('Ticket guardado sin conexión. Cuando vuelva internet se enviará y se notificará al responsable.');
        }
    };
    req.onerror = function(e){ console.error('Error al guardar ticket:', e); alert('No se pudo guardar el ticket.'); };
});

// --- GESTOR DE USUARIOS DE LA EMPRESA (login + ticketera) ---
// La lista vive en la hoja "Usuarios" del Sheet (compartida entre dispositivos)
// con caché local en localStorage (ver auth.js). Los 8 usuarios base del código
// no se pueden eliminar desde acá.

function abrirGestorUsuarios() {
    renderizarListaUsuarios();
    document.getElementById('modal-gestor-usuarios').classList.add('active');
}

function cerrarGestorUsuarios() {
    document.getElementById('modal-gestor-usuarios').classList.remove('active');
}

function renderizarListaUsuarios() {
    const lista = document.getElementById('gestor-lista-usuarios');
    if (!lista) return;
    lista.innerHTML = '';
    obtenerUsuariosApp().forEach(u => {
        const li = document.createElement('li');
        const span = document.createElement('span');
        span.innerHTML = `${escapeHtml(u.nombre)}<br><small style="color:#888;">${escapeHtml(u.email)}</small>`;
        li.appendChild(span);
        if (u.esBase) {
            const candado = document.createElement('span');
            candado.innerHTML = '<i class="fas fa-lock" style="color:#bbb;" title="Usuario original: no se puede eliminar desde la app"></i>';
            li.appendChild(candado);
        } else {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gestor-btn-quitar';
            btn.title = `Quitar a ${u.nombre}`;
            btn.innerHTML = '<i class="fas fa-trash-alt"></i>';
            btn.onclick = () => quitarUsuarioUI(u.email, u.nombre);
            li.appendChild(btn);
        }
        lista.appendChild(li);
    });
}

function agregarUsuarioUI() {
    const inputNombre = document.getElementById('usuario-nuevo-nombre');
    const inputEmail = document.getElementById('usuario-nuevo-email');
    const nombre = (inputNombre.value || '').trim();
    const email = (inputEmail.value || '').trim().toLowerCase();

    if (!nombre) { alert('Escribí el nombre y apellido del usuario.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { alert('El correo no tiene un formato válido.'); return; }
    if (obtenerUsuariosApp().some(u => u.email === email)) { alert('Ese correo ya está en la lista de usuarios.'); return; }

    // Actualizar caché local (el usuario ya queda operativo en este dispositivo)
    const extras = obtenerUsuariosExtra();
    extras.push({ nombre: nombre, email: email });
    guardarUsuariosExtra(extras);

    // Persistir en la hoja "Usuarios" para el resto de los dispositivos
    if (navigator.onLine && !WEB_APP_URL.includes("AQUÍ_VA")) {
        enviarAlBackend({ _accion: 'agregar_usuario', nombre: nombre, email: email })
            .catch(err => {
                console.error('No se pudo guardar el usuario en el servidor:', err);
                if (err && err.rechazadoPorBackend) {
                    alert('⚠️ El usuario quedó solo en este dispositivo: el servidor lo rechazó.\n\nMotivo: ' + err.message);
                }
            });
    } else {
        alert('Sin conexión: el usuario quedó solo en este dispositivo. Volvé a agregarlo con internet para que lo vean todos.');
    }

    inputNombre.value = '';
    inputEmail.value = '';
    renderizarListaUsuarios();
    poblarSelectSolicitante();
    poblarSelectResponsables();
    renderTicketsTicketera();
}

function quitarUsuarioUI(email, nombre) {
    if (!confirm(`¿Quitar a ${nombre} (${email}) de la lista de usuarios?\nYa no podrá iniciar sesión ni recibir tickets.`)) return;

    guardarUsuariosExtra(obtenerUsuariosExtra().filter(u => String(u.email).toLowerCase() !== email));

    if (navigator.onLine && !WEB_APP_URL.includes("AQUÍ_VA")) {
        enviarAlBackend({ _accion: 'eliminar_usuario', email: email })
            .catch(err => {
                console.error('No se pudo eliminar el usuario en el servidor:', err);
                if (err && err.rechazadoPorBackend) {
                    alert('⚠️ El usuario se quitó de este dispositivo pero NO del servidor.\n\nMotivo: ' + err.message);
                }
            });
    }

    renderizarListaUsuarios();
    poblarSelectSolicitante();
    poblarSelectResponsables();
    renderTicketsTicketera();
}

// --- SINCRONIZACIÓN DE TICKETS (mismo patrón que Carga y Calidad) ---
let historialTickets = []; // tickets ya sincronizados (vienen de la hoja "Tickets")

function cargarTicketsDesdeGoogle() {
    if (!navigator.onLine || WEB_APP_URL.includes("AQUÍ_VA")) { restaurarTicketsGuardados(); return; }
    fetch(urlBackend("read_tickets"))
        .then(res => res.json())
        .then(data => {
            // Mismo cuidado que en Calidad (hallazgo 14): si se pierde el
            // ?action, el backend devuelve las CARGAS y el filtro da cero, que
            // es indistinguible de "no hay tickets". Solo se acepta la
            // respuesta si esta vacia de verdad o si trae al menos un ticket.
            const pareceTickets = Array.isArray(data) &&
                (data.length === 0 || data.some(t => t && t.id_ticket));
            if (!pareceTickets) {
                console.warn("[tickets] El servidor devolvió algo que no son tickets; se conserva lo que había.");
            } else {
                historialTickets = data.filter(t => t && t.id_ticket);
                guardarHistorialLocal("tickets", historialTickets);
                avisoHistorialGuardado("ticketera-body", null);
                renderTicketsTicketera();
            }
        })
        .catch(err => {
            console.error('Error cargando tickets:', err);
            restaurarTicketsGuardados();
        });
}

// Ídem cargas: sin señal se muestra la copia, y nunca pisa datos frescos.
function restaurarTicketsGuardados() {
    if (historialTickets.length > 0) return;
    const copia = (typeof leerHistorialLocal === "function") ? leerHistorialLocal("tickets") : null;
    if (!copia) return;
    historialTickets = copia.registros;
    avisoHistorialGuardado("ticketera-body", copia);
    renderTicketsTicketera();
}

function obtenerTicketsLocales() {
    return new Promise(resolve => {
        if (!db || !db.objectStoreNames.contains('ticketera_tickets')) { resolve([]); return; }
        try {
            const tx = db.transaction(['ticketera_tickets'], 'readonly');
            const req = tx.objectStore('ticketera_tickets').getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        } catch (e) { resolve([]); }
    });
}

// Sube los tickets en cola al backend (que guarda la fila y manda el correo)
// Ídem: la lógica está en cola-sync.js. Tenía el mismo bug de trabarse.
function sincronizarTicketsPendientes() {
    if (typeof sincronizarCola !== 'function') return;
    sincronizarCola(colaPorStore('ticketera_tickets'));
}

// Aplica un cambio a un ticket (estado, responsable, respuesta) y avisa al backend,
// que actualiza la hoja y manda la notificación que corresponda.
function aplicarCambioTicket(item, patch, accion) {
    if (item._pendienteSync) {
        // Todavía está en la cola local: se edita ahí y viajará ya corregido
        updateTicketFields(item.id, patch, renderTicketsTicketera);
        return;
    }
    const idx = historialTickets.findIndex(t => t.id_ticket === item.id_ticket);
    if (idx !== -1) Object.assign(historialTickets[idx], patch);
    if (navigator.onLine && !WEB_APP_URL.includes("AQUÍ_VA")) {
        enviarAlBackend(Object.assign({ _accion: accion || 'actualizar_ticket', id_ticket: item.id_ticket }, patch))
            .catch(err => {
                console.error('No se pudo actualizar el ticket en el servidor:', err);
                if (err && err.rechazadoPorBackend) {
                    alert('⚠️ El cambio del ticket NO se guardó en el servidor.\n\n' +
                          'Motivo: ' + err.message + '\n\nVolvé a intentarlo.');
                }
            });
    }
    renderTicketsTicketera();
}

// Responder un ticket: guarda la respuesta y el backend le manda el correo al solicitante
function responderTicket(item) {
    const texto = prompt(`Respuesta para ${item.nombre_solicitante} (se le enviará por correo):`, item.respuesta || '');
    if (texto === null || !texto.trim()) return;
    const patch = {
        respuesta: texto.trim(),
        fecha_respuesta: new Date().toISOString(),
        estado_ticket: (item.estado_ticket === 'Abierto') ? 'En Proceso' : (item.estado_ticket || 'En Proceso')
    };
    aplicarCambioTicket(item, patch, 'responder_ticket');
}

// Renderizar tickets: los sincronizados (hoja "Tickets", visibles para todo el
// equipo) + los que todavía están en la cola local de este dispositivo.
async function renderTicketsTicketera() {
    const tbody = document.getElementById('ticketera-body');
    if (!tbody) return;

    const locales = (await obtenerTicketsLocales()).map(t => Object.assign({}, t, { _pendienteSync: true }));
    const idsLocales = new Set(locales.map(t => t.id_ticket));
    let items = locales.concat(historialTickets.filter(t => !idsLocales.has(t.id_ticket)));

    // Filtros del historial (estado, prioridad y búsqueda rápida)
    const filtroEstado = (document.getElementById('filter-ticket-estado') || {}).value || '';
    const filtroPrioridad = (document.getElementById('filter-ticket-prioridad') || {}).value || '';
    const filtroTxt = ((document.getElementById('filter-ticket-search') || {}).value || '').toLowerCase();
    items = items.filter(item => {
        if (filtroEstado && (item.estado_ticket || 'Abierto') !== filtroEstado) return false;
        if (filtroPrioridad && (item.prioridad || 'Baja') !== filtroPrioridad) return false;
        if (filtroTxt) {
            const texto = `${item.nombre_solicitante || ''} ${item.correo_solicitante || ''} ${item.responsable_asignado || ''} ${item.detalle_solicitud || ''}`.toLowerCase();
            if (!texto.includes(filtroTxt)) return false;
        }
        return true;
    });

    if (items.length === 0) { tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#999;">No hay tickets que coincidan con los filtros.</td></tr>`; return; }
    // ordenar por fecha desc
    items.sort((a,b)=> (b.fecha_creacion||'').localeCompare(a.fecha_creacion||''));
    tbody.innerHTML = '';
    items.forEach(item => {
        const tr = document.createElement('tr');
        const fecha = new Date(item.fecha_creacion).toLocaleString();
        const prioridadClass = item.prioridad === 'Alta' ? 'alta' : (item.prioridad === 'Media' ? 'media' : 'baja');
        const marcaPendiente = item._pendienteSync
            ? `<br><span class="badge-pendiente" title="Todavía no se sincronizó con el servidor"><i class="fas fa-clock"></i> Pendiente</span>` : '';
        const marcaRespuesta = item.respuesta
            ? ` <i class="fas fa-comment-dots" title="Tiene respuesta" style="color:#2e7d32;"></i>` : '';
        tr.innerHTML = `
            <td data-label="Fecha" class="td-fecha-ticket">${escapeHtml(fecha)}${marcaPendiente}</td>
            <td data-label="Solicitante"><b>${escapeHtml(item.nombre_solicitante || '-')}</b>${marcaRespuesta}<br><small>${escapeHtml(item.correo_solicitante || '')}</small></td>
            <td data-label="Responsable">
                <select class="ticket-resp-select"></select>
            </td>
            <td data-label="Prioridad" class="td-prio-ticket"><span class="badge-prio ${prioridadClass}">${escapeHtml(item.prioridad || 'Baja')}</span></td>
            <td data-label="Estado">
                <select class="ticket-estado-select">
                    <option value="Abierto">Abierto</option>
                    <option value="En Proceso">En Proceso</option>
                    <option value="Cerrado">Cerrado</option>
                </select>
            </td>
            <td class="td-acciones-ticket">
                <button class="btn-table-action" title="Responder (le llega por correo al solicitante)"> <i class="fas fa-reply" style="color:#2e7d32;"></i> </button>
                <button class="btn-table-action" title="Ver detalle"> <i class="fas fa-eye"></i> </button>
                <button class="btn-table-action" title="Descargar adjunto"> <i class="fas fa-download"></i> </button>
            </td>
        `;

        // Responsables: todos los miembros de la empresa (value = email, texto = nombre)
        const respSelect = tr.querySelector('.ticket-resp-select');
        const usuariosEmpresa = obtenerUsuariosApp();
        respSelect.innerHTML = '<option value="">-- Ninguno --</option>' +
            usuariosEmpresa.map(u => `<option value="${escapeHtml(u.email)}">${escapeHtml(u.nombre)}</option>`).join('');
        respSelect.value = item.correo_responsable || '';
        if (!respSelect.value && item.responsable_asignado) {
            // compat: tickets viejos guardados solo con el nombre
            const u = usuariosEmpresa.find(x => x.nombre === item.responsable_asignado);
            if (u) respSelect.value = u.email;
        }

        // set estado
        const estadoSelect = tr.querySelector('.ticket-estado-select');
        estadoSelect.value = item.estado_ticket || 'Abierto';

        // acciones: responder / ver detalle / descargar
        const btns = tr.querySelectorAll('.btn-table-action');
        btns[0].addEventListener('click', ()=> responderTicket(item));
        btns[1].addEventListener('click', ()=> showTicketDetalle(item));
        btns[2].addEventListener('click', ()=> descargarAdjuntoTicket(item));

        // Reasignar responsable → el backend le manda el correo al nuevo responsable
        respSelect.addEventListener('change', function(){
            const email = this.value;
            const nombre = this.selectedIndex > 0 ? this.options[this.selectedIndex].text : '';
            aplicarCambioTicket(item, { responsable_asignado: nombre, correo_responsable: email }, 'actualizar_ticket');
        });

        // Cambiar estado → si se cierra, el backend le avisa al solicitante
        estadoSelect.addEventListener('change', function(){
            const patch = { estado_ticket: this.value };
            if (this.value === 'Cerrado') patch.fecha_cierre = new Date().toISOString();
            aplicarCambioTicket(item, patch, 'actualizar_ticket');
        });

        tbody.appendChild(tr);
    });
}

function showTicketDetalle(item) {
    let detalle = `Ticket: ${item.id_ticket || '-'}\nFecha: ${new Date(item.fecha_creacion).toLocaleString()}\nSolicitante: ${item.nombre_solicitante} <${item.correo_solicitante}>\nResponsable: ${item.responsable_asignado || '-'}\nPrioridad: ${item.prioridad}\nEstado: ${item.estado_ticket}\n\nDetalle:\n${item.detalle_solicitud}`;
    if (item.respuesta) {
        detalle += `\n\n— Respuesta (${item.fecha_respuesta ? new Date(item.fecha_respuesta).toLocaleString() : ''}):\n${item.respuesta}`;
    }
    alert(detalle);
}

function descargarAdjuntoTicket(item) {
    if (!item.archivo_adjunto) { alert('No hay archivo adjunto en este ticket.'); return; }
    const a = document.createElement('a');
    a.href = item.archivo_adjunto;
    a.download = `ticket-${item.id}-adjunto`;
    document.body.appendChild(a); a.click(); a.remove();
}

function updateTicketField(id, field, value, cb) {
    const tx = db.transaction(['ticketera_tickets'], 'readwrite');
    const store = tx.objectStore('ticketera_tickets');
    const req = store.get(id);
    req.onsuccess = function(){
        const rec = req.result; if (!rec) { if (cb) cb(); return; }
        rec[field] = value;
        const upd = store.put(rec);
        upd.onsuccess = function(){ if (cb) cb(); };
    };
}

function updateTicketFields(id, patch, cb) {
    const tx = db.transaction(['ticketera_tickets'], 'readwrite');
    const store = tx.objectStore('ticketera_tickets');
    const req = store.get(id);
    req.onsuccess = function(){
        const rec = req.result; if (!rec) { if (cb) cb(); return; }
        Object.keys(patch).forEach(k=> rec[k]=patch[k]);
        const upd = store.put(rec);
        upd.onsuccess = function(){ if (cb) cb(); };
    };
}

// Utilidad para escapar texto en HTML. Escapa también las comillas: sin eso no
// protegía los atributos (value="...", title="..."), y por ahí se podía meter
// código con un dato del Sheet (hallazgo 4 de AUDITORIA_2026-10-30.md).
// Ojo: un 0 o un false devuelven '' (así fue siempre y hay pantallas que lo
// usan para mostrar vacío).
function escapeHtml(str){
    if(!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
        .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// Un dato como ARGUMENTO de una función en un onclick="...":
//     `onclick="ocEditarOrden(${argJs(o.Id_OC)})"`      ← sin comillas alrededor
// escapeHtml solo NO alcanza ahí: el navegador decodifica &#39; antes de
// correr el código, y una comilla en el dato cerraría el string. Esto lo
// convierte primero en un string de JavaScript válido y después lo escapa
// para el atributo.
function argJs(valor){
    const texto = (valor === undefined || valor === null) ? '' : String(valor);
    return JSON.stringify(texto).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
        .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// Filtros del historial de tickets: refrescan la tabla en vivo
document.getElementById('filter-ticket-search').addEventListener('input',
    (typeof rebotar === 'function') ? rebotar(function () { renderTicketsTicketera(); }) : renderTicketsTicketera);
document.getElementById('filter-ticket-estado').addEventListener('change', renderTicketsTicketera);
document.getElementById('filter-ticket-prioridad').addEventListener('change', renderTicketsTicketera);

// Exponer abrirTicketera globalmente para poder llamarla desde la UI
window.abrirTicketera = abrirTicketera;

// Cargar tickets cuando la DB esté lista si la vista está activa
function tryInitTicketera() {
    // poblar selects de solicitante y responsable desde la lista de personal
    const selNombre = document.getElementById('ticket-nombre'); if (selNombre) poblarSelect(selNombre, 'personal', '');
    const sel = document.getElementById('ticket-responsable'); if (sel) poblarSelect(sel, 'personal', '');
    // renderizar tabla si la vista está visible
    if (!document.getElementById('view-ticketera')) return;
    renderTicketsTicketera();
}

// Ejecutar intento inicial tras carga
setTimeout(tryInitTicketera, 500);

// =========================================================================
// --- FIN APARTADO NUEVO: SISTEMA DE TICKETERA SIMPLE --------------------
// =========================================================================

// --- 8. PROCESADO Y GUARDADO DEL FORMULARIO (ALTA Y EDICIÓN) ---

// Si un campo obligatorio quedó dentro de una tarjeta colapsada, el navegador
// no lo puede mostrar ni enfocar: el formulario no se enviaría y el operario no
// vería ningún mensaje. Escuchamos "invalid" en fase de captura (se dispara en
// todos los campos inválidos ANTES de que el navegador muestre el cartel) y
// abrimos la tarjeta que lo contiene.
document.getElementById("form-carga").addEventListener("invalid", function(e) {
    const card = e.target.closest && e.target.closest('.dynamic-item-card');
    if (card && card.classList.contains('colapsada')) {
        expandirTarjeta(card);
        card.classList.add('con-error');
    }
}, true);

document.getElementById("form-carga").addEventListener("submit", async function(e) {
    e.preventDefault();

    if (fotosEnProceso > 0) {
        alert(`Esperá un instante: todavía se ${fotosEnProceso === 1 ? 'está procesando 1 foto' : 'están procesando ' + fotosEnProceso + ' fotos'}. Volvé a tocar "Guardar" en unos segundos.`);
        return;
    }

    const esEdicion = !!idRegistroEnEdicion;
    const idParaGuardar = idRegistroEnEdicion || ("BC-" + Date.now());
    if (!(await confirmarCamionSinOtroControl(idParaGuardar))) return;
    const registro = construirRegistroDesdeFormulario(idParaGuardar);

    if (esEdicion) {
        actualizarRegistroExistente(registro);
    } else {
        guardarRegistroNuevo(registro);
    }
});

// Arma el objeto "registro" a partir del estado actual del formulario.
// Se usa tanto al Guardar como al Enviar por Correo, para no repetir código.
function construirRegistroDesdeFormulario(idParaGuardar) {
    const listaProductos = [];
    document.querySelectorAll('#wrapper-productos-dinamicos .dynamic-item-card').forEach(card => {
        const item = {};
        card.querySelectorAll('.prod-item').forEach(input => {
            item[input.dataset.field] = input.classList.contains('campo-numero-ar') ? parseNumeroAR(input.value) : input.value;
        });
        listaProductos.push(item);
    });

    const listaContratos = [];
    document.querySelectorAll('#wrapper-contratos-dinamicos .dynamic-item-card').forEach(card => {
        const item = {};
        card.querySelectorAll('.cont-item').forEach(input => {
            item[input.dataset.field] = input.classList.contains('campo-numero-ar') ? parseNumeroAR(input.value) : input.value;
        });
        // La patente por carta de porte es solo de MP (en PT va en el bloque del chofer).
        item.patente_chasis = esCargaMP() ? String(item.patente_chasis || '').replace(/\s+/g, '').toUpperCase() : '';
        listaContratos.push(item);
    });

    return {
        Id_Carga: idParaGuardar,
        // Auditoría: email del operario logueado que crea/modifica el registro
        usuario_registro: usuarioRegistroActual(),
        Fecha: document.getElementById("fecha").value,
        Tipo_Carga: tipoCargaActual,
        // En MP estos campos ni se muestran, así que van vacíos a la planilla.
        // Se leen con soloPT() en vez de directo: los radios del checklist tienen
        // un valor por defecto marcado, pero si mañana alguien saca ese "checked"
        // el querySelector(':checked') devuelve null y esto reventaba entero.
        Nombre_Chofer: soloPT("chofer"),
        Patente_Chasis: soloPT("patente-chasis"),
        Patente_Acoplado: soloPT("patente-acoplado"),

        Productos: listaProductos,
        Contratos: listaContratos,

        // De qué camión de qué Orden de Carga es este control ("" si no viene
        // de ninguna). Ver "Vínculo con la Orden de Carga".
        Id_OC: vinculoOCActual ? vinculoOCActual.Id_OC : "",
        Nro_OC: vinculoOCActual ? vinculoOCActual.Nro_OC : "",
        Id_Camion_OC: vinculoOCActual ? vinculoOCActual.Id_Camion_OC : "",
        Nro_Camion_OC: vinculoOCActual ? vinculoOCActual.Nro_Camion_OC : "",

        Aplica_Etiqueta: soloPTRadio("aplica_etiqueta"),
        Lona_Protege: soloPTRadio("lona_protege"),
        Piso_Libre_Suciedad: soloPTRadio("piso_suciedad"),
        Libre_Oxido: soloPTRadio("libre_oxido"),
        Chasis_Secos_Insectos: soloPTRadio("secos_insectos"),
        Exentos_Hongos: soloPTRadio("exentos_hongos"),
        Aislante_Piso: soloPTRadio("aislante_piso"),

        ESTATUS: soloPTRadio("estatus"),
        Elaboro: document.getElementById("elaboro").value,
        Indicaciones_Descarga: document.getElementById("indicaciones").value,
        Kg_Cargados: parseNumeroAR(document.getElementById("kg-cargados").value),

        Correo: document.getElementById("correo-envio").value,
        Estado_Correo: document.getElementById("estado-correo").value,

        Firma_Chofer: soloPTFirma("canvas-firma-chofer"),
        Firma_Control: soloPTFirma("canvas-firma-control"),

        // Las cargas de MP son a granel: no se saca ninguna foto.
        Foto_Frente: soloPTFoto("Foto_Frente"),
        Foto_Culo: soloPTFoto("Foto_Culo"),
        Foto_Interior_Chasis: soloPTFoto("Foto_Interior_Chasis"),
        Foto_Interior_Acoplado: soloPTFoto("Foto_Interior_Acoplado"),
        Foto_Proceso_Carga: soloPTFoto("Foto_Proceso_Carga"),
        Foto_Etiqueta_Bolsa: soloPTFoto("Foto_Etiqueta_Bolsa"),
        Foto_Camion_Cargado: soloPTFoto("Foto_Camion_Cargado"),
        Foto_Ticket_Balanza: soloPTFoto("Foto_Ticket_Balanza")
    };
}

// --- Lectores de los campos que existen solo en Producto Terminado ---
// Devuelven "" cuando la carga es de Materia Prima o cuando el campo no está.
function soloPT(id) {
    if (esCargaMP()) return "";
    const campo = document.getElementById(id);
    return campo ? campo.value : "";
}

function soloPTRadio(nombre) {
    if (esCargaMP()) return "";
    const elegido = document.querySelector('input[name="' + nombre + '"]:checked');
    return elegido ? elegido.value : "";
}

function soloPTFirma(id) {
    if (esCargaMP()) return "";
    const canvas = document.getElementById(id);
    return canvas ? canvas.toDataURL() : "";
}

function soloPTFoto(clave) {
    return esCargaMP() ? "" : (fotosBase64[clave] || "");
}

// Genera el link "Ver / descargar" para un archivo de Carta de Porte ya guardado
// (URL de Drive que devuelve el backend, o un data:... recién elegido en el form).
function archivoCpLinkHtml(valor) {
    if (!valor) return 'Sin archivo';
    const url = urlSegura(valor);
    if (!url) return 'Sin archivo';
    const esDataUri = String(valor).indexOf('data:') === 0;
    const attrDescarga = esDataUri ? ' download="carta-de-porte"' : '';
    return `<a href="${url}" target="_blank" rel="noopener" class="archivo-link"${attrDescarga}><i class="fas fa-paperclip"></i> Ver / descargar archivo</a>`;
}

// Una URL que viene del Sheet, lista para un href="" o src="". Solo deja pasar
// http(s) y los data: de archivos: un "javascript:..." o un data:text/html
// guardado en una celda correría código al tocar el link (hallazgo 4).
// Devuelve '' si no es una URL aceptable.
function urlSegura(valor) {
    const texto = String(valor || '').trim();
    // "//otro-sitio.com/x" no tiene esquema pero el navegador lo abre como
    // https://otro-sitio.com: no es una ruta relativa.
    if (/^[\/\\]{2}/.test(texto)) return '';
    if (/^https?:\/\//i.test(texto)) return escapeHtml(texto);
    if (/^data:/i.test(texto) && !/^data:[^,;]*(html|svg|xml|javascript)/i.test(texto)) return escapeHtml(texto);
    // Ruta relativa (las de AppSheet): sin esquema no puede correr nada.
    if (texto && !/^[a-z][a-z0-9+.-]*:/i.test(texto)) return escapeHtml(texto);
    return '';
}

// --- 8-B. ARCHIVO ADJUNTO DE LA CARTA DE PORTE (reemplaza el viejo campo "Link CP") ---
function handleArchivoCP(inputEl) {
    const file = inputEl.files[0];
    const card = inputEl.closest('.dynamic-item-card');
    const hiddenInput = card.querySelector('input[data-field="archivo_cp"]');
    const preview = card.querySelector('.archivo-preview');
    if (!file) {
        hiddenInput.value = "";
        preview.textContent = "Sin archivo";
        return;
    }
    const reader = new FileReader();
    reader.onload = function(event) {
        hiddenInput.value = event.target.result;
        preview.textContent = `📎 ${file.name}`;
    };
    reader.readAsDataURL(file);
}

// --- 8-C. ENVÍO DEL REPORTE POR CORREO ---------------------------------------
// El envío en sí vive en correo.js (arma el PDF, lo adjunta y lo manda desde el
// Gmail del usuario logueado, con el backend como plan B). Acá solo se abre la
// ventana de revisión con los datos que están cargados en el formulario.
//
// Un control TODAVÍA NO GUARDADO no se puede enviar: su número de registro se
// asigna recién al guardar, y sin él el correo quedaría sin respaldo en la
// planilla. Para ese caso está el envío automático (se activa desde la misma
// ventana) o el botón del sobre en el historial.
function enviarPorCorreo() {
    if (typeof abrirModalCorreo !== 'function') {
        alert("El módulo de correo no se cargó. Recargá la app (Ctrl+F5) e intentá de nuevo.");
        return;
    }
    if (!idRegistroEnEdicion) {
        alert("Guardá primero el control y después enviá el reporte con el botón del sobre ✉ en el historial.\n\nSi querés que salga solo cada vez que guardás, activá \"Enviar automáticamente al guardar\" en la ventana de envío.");
        return;
    }

    const correo = document.getElementById("correo-envio").value.trim();
    if (correo && !correo.includes('@')) {
        alert("Revisá el correo del destinatario: no parece válido.");
        return;
    }

    abrirModalCorreo(construirRegistroDesdeFormulario(idRegistroEnEdicion));
}

// Mantiene sincronizado el campo "Estado del envío" del formulario cuando el
// correo se manda del registro que se está editando en ese momento.
function sincronizarEstadoCorreoFormulario(idCarga, correo, estado) {
    if (!idRegistroEnEdicion || idRegistroEnEdicion !== idCarga) return;
    const campoEstado = document.getElementById("estado-correo");
    const campoCorreo = document.getElementById("correo-envio");
    if (campoEstado) campoEstado.value = estado;
    if (campoCorreo && correo) campoCorreo.value = correo;
}

function guardarRegistroNuevo(registro) {
    const tx = db.transaction(["controles_carga"], "readwrite");
    const req = tx.objectStore("controles_carga").add(registro);

    req.onsuccess = function() {
        finalizarGuardadoUI("¡Control de transporte Braun guardado con éxito!", false);
        renderOfflineCount();
        if (navigator.onLine) { sincronizarDatosPendientes(); }
        // Envío automático del reporte por correo (solo si el usuario lo activó
        // y el registro trae destinatario). Nunca frena el guardado: si falla,
        // avisa y el reporte queda para reenviar desde el historial.
        if (typeof intentarEnvioAutomatico === 'function') intentarEnvioAutomatico(registro);
    };

    req.onerror = function(e) {
        console.error("Error al guardar en IndexedDB:", e.target.error);
        alert("⚠️ No se pudo guardar el registro en este dispositivo. Motivo: " + (e.target.error ? e.target.error.message : "desconocido") + "\n\nProbá liberar espacio o revisar las fotos cargadas.");
    };
}

function actualizarRegistroExistente(registro) {
    if (!db) { alert("La base de datos local todavía no está lista, esperá un instante e intentá de nuevo."); return; }

    const tx = db.transaction(["controles_carga"], "readwrite");
    const store = tx.objectStore("controles_carga");
    let encontradoEnColaLocal = false;

    tx.onerror = function(e) {
        console.error("Error de transacción al actualizar IndexedDB:", e.target.error);
        alert("⚠️ No se pudieron guardar los cambios en este dispositivo. Motivo: " + (e.target.error ? e.target.error.message : "desconocido"));
    };

    store.openCursor().onsuccess = function(e) {
        const cursor = e.target.result;
        if (cursor) {
            if (cursor.value.Id_Carga === registro.Id_Carga) {
                encontradoEnColaLocal = true;
                const registroActualizado = Object.assign({}, registro, { id: cursor.value.id });
                // Si lo que estaba en cola era una edición (o un alta que salió
                // sin confirmar), viaja como edición: como alta, el backend
                // diría "ya existe" y la corrección no llegaría.
                const accion = colaAccionAlEditar(cursor.value, "actualizar");
                if (accion) registroActualizado._accion = accion;
                cursor.update(registroActualizado);
            }
            cursor.continue();
        } else {
            // Terminó de recorrer la cola local
            if (encontradoEnColaLocal) {
                finalizarGuardadoUI("¡Cambios guardados! (el registro seguía en la cola offline y se sincronizará normalmente)", true);
                renderOfflineCount();
                if (navigator.onLine) { sincronizarDatosPendientes(); }
            } else {
                // No estaba en la cola: ya se había sincronizado antes con Google Sheets.
                // ANTES se mandaba directo al backend y, sin señal o con la red
                // cortada a mitad, la edición se perdía aunque la app dijera
                // "guardados". Ahora entra a la cola con _accion "actualizar"
                // (que borra y reinserta, así que reenviarla es seguro) y queda
                // en el celular hasta que el servidor la confirma.
                const idx = historialGeneral.findIndex(r => r.Id_Carga === registro.Id_Carga);
                if (idx !== -1) historialGeneral[idx] = registro;
                encolarEdicionCarga(registro);
            }
        }
    };
}

function encolarEdicionCarga(registro) {
    const tx = db.transaction(["controles_carga"], "readwrite");
    const req = tx.objectStore("controles_carga").add(Object.assign({}, registro, { _accion: "actualizar" }));
    req.onsuccess = function() {
        finalizarGuardadoUI("¡Cambios guardados en este celular! Se envían solos al servidor; mientras no lleguen, el control figura como \"Pendiente\".", true);
        renderOfflineCount();
        if (navigator.onLine) { sincronizarDatosPendientes(); }
    };
    req.onerror = function(e) {
        console.error("Error al encolar la edición de la carga:", e.target.error);
        alert("⚠️ No se pudieron guardar los cambios en este dispositivo. Motivo: " +
              (e.target.error ? e.target.error.message : "desconocido") + "\n\nNo salgas del formulario: volvé a tocar Guardar.");
    };
}

// Cargas que el servidor confirmó en esta sesión, por Id_Carga: no tienen que
// desaparecer de la lista si una lectura del Sheet llega sin ellas.
const cargasConfirmadasRecientes = new Map();

// La cola avisa que el servidor confirmó esta carga (alta o edición). Pasa a
// la lista de lo que ya está en el servidor: si no, al salir de la cola local
// desaparecía del historial hasta la próxima lectura.
function cargaConfirmadaPorServidor(item) {
    const limpio = Object.assign({}, item);
    ['id', '_accion', '_pendienteSync', '_intentos', '_ultimoError', '_ultimoIntento', '_proximoIntento',
     '_fallido', '_errorDeDatos', '_sinConfirmar', '_enviosSinConfirmar'].forEach(c => delete limpio[c]);
    if (!limpio.Id_Carga) return;
    cargasConfirmadasRecientes.set(limpio.Id_Carga, limpio);
    const idx = historialGeneral.findIndex(r => r.Id_Carga === limpio.Id_Carga);
    if (idx !== -1) historialGeneral[idx] = limpio;
    else historialGeneral.unshift(limpio);
}

function finalizarGuardadoUI(mensaje, volverAlHistorial) {
    alert(mensaje);
    document.getElementById("form-carga").reset();
    document.querySelectorAll(".preview").forEach(div => {
        div.innerHTML = "📸 Sin foto";
        div.style.backgroundImage = '';
        const box = div.closest('.photo-box'); if (box) box.classList.remove('has-photo');
    });
    limpiarFirma("canvas-firma-chofer");
    limpiarFirma("canvas-firma-control");
    Object.keys(fotosBase64).forEach(k => fotosBase64[k] = "");

    idRegistroEnEdicion = null;
    document.getElementById('btn-guardar-control').textContent = "Guardar Control Completo";
    document.getElementById('btn-cancelar-edicion').classList.add('hidden');

    abrirModuloCarga(tipoCargaActual);
    if (volverAlHistorial) {
        switchTab('historial');
    }
}



// --- 9. TRAER HISTORIAL E INYECTAR EN TABLA ---
function cargarHistorialDesdeGoogle() {
    if (!navigator.onLine || WEB_APP_URL.includes("AQUÍ_VA")) { restaurarHistorialGuardado(); return; }
    fetch(urlBackend("read"))
    .then(res => res.json())
    .then(data => {
        if(Array.isArray(data)) {
            historialGeneral = data;
            const idsServidor = new Set(data.map(r => r && r.Id_Carga).filter(Boolean));
            // Lo recién confirmado que todavía no vino en esta lectura se mantiene.
            cargasConfirmadasRecientes.forEach((item, id) => {
                if (idsServidor.has(id)) cargasConfirmadasRecientes.delete(id);
                else historialGeneral.unshift(item);
            });
            // Las cargas que quedaron "sin confirmar" en la cola y SÍ vinieron
            // del servidor llegaron bien: recién ahora salen del celular.
            if (typeof colaConfirmarPorServidor === "function") {
                colaConfirmarPorServidor("controles_carga", "Id_Carga", idsServidor)
                    .then(borrados => {
                        if (!borrados) return;
                        if (typeof renderOfflineCount === "function") renderOfflineCount();
                        filtrarYRenderizarTabla();
                    });
            }
            // Copia para poder verlo sin señal (sin fotos ni firmas).
            guardarHistorialLocal("cargas", historialGeneral);
            avisoHistorialGuardado("tabla-historial-body", null);
            avisoHistorialGuardado("tabla-contratos-body", null);
            filtrarYRenderizarTabla();
        }
    })
    .catch(err => {
        console.error("Error cargando historial:", err);
        // el backend no contestó: al menos mostrar lo guardado, o decir por qué no
        restaurarHistorialGuardado(err && err.message ? err.message : "error de red");
    });
}

// Sin señal, o si el backend no contestó: se muestra la copia guardada.
// El chequeo de length evita pisar datos frescos si la red llegó a contestar
// mientras tanto: lo viejo nunca gana sobre lo nuevo.
function restaurarHistorialGuardado(motivo) {
    if (historialGeneral.length > 0) return;
    const copia = (typeof leerHistorialLocal === "function") ? leerHistorialLocal("cargas") : null;

    if (!copia) {
        // Ídem calidad: "no hay registros" y "no los pude traer" son cosas
        // distintas, y confundirlas hace que alguien recargue algo que ya estaba.
        if (typeof avisoTablaSinDatos === "function") {
            avisoTablaSinDatos("tabla-historial-body", 6,
                "No se pudo cargar el historial" + (motivo ? " (" + motivo + ")" : "") +
                ". Las cargas NO se perdieron: revisá la conexión y volvé a entrar.");
        }
        return;
    }

    historialGeneral = copia.registros;
    avisoHistorialGuardado("tabla-historial-body", copia);
    avisoHistorialGuardado("tabla-contratos-body", copia);
    filtrarYRenderizarTabla();
    if (typeof renderizarTablaContratos === "function") renderizarTablaContratos();
}

// Lee todos los registros que todavía están en la cola local (IndexedDB), sin importar si están sincronizados o no
function obtenerRegistrosLocales() {
    return new Promise((resolve) => {
        if (!db) { resolve([]); return; }
        try {
            const tx = db.transaction(["controles_carga"], "readonly");
            const req = tx.objectStore("controles_carga").getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        } catch (err) {
            console.error("No se pudo leer la cola local:", err);
            resolve([]);
        }
    });
}

// Antes cada tecla rehacía el historial entero. Escribir "garbanzo" eran
// 8 renders completos. Ahora se espera a que el operario deje de escribir.
// Se llama en el nivel superior del archivo: si render-historial.js no cargara,
// un ReferenceError acá se lleva puesta TODA la app (login incluido). Con el
// respaldo, lo peor que pasa es que el historial filtre con cada tecla, como antes.
const filtrarHistorialConEspera = (typeof rebotar === 'function')
    ? rebotar(function () { filtrarYRenderizarTabla(); })
    : function () { filtrarYRenderizarTabla(); };
document.getElementById('filter-search').addEventListener('input', filtrarHistorialConEspera);
document.getElementById('filter-fecha-desde').addEventListener('change', filtrarYRenderizarTabla);
document.getElementById('filter-fecha-hasta').addEventListener('change', filtrarYRenderizarTabla);
document.getElementById('filter-status').addEventListener('change', filtrarYRenderizarTabla);
document.getElementById('filter-lote').addEventListener('input', filtrarHistorialConEspera);
document.getElementById('filter-posicion').addEventListener('input', filtrarHistorialConEspera);

// Formatea kilos con separador de miles es-AR (ej: 31380 -> "31.380")
function fmtKg(valor) {
    return formatNumeroAR(valor, 2);
}

// opciones.agregar = true -> es un "Ver más": se agregan filas abajo sin
// rehacer las que ya están en pantalla.
async function filtrarYRenderizarTabla(opciones) {
    const soloAgregar = !!(opciones && opciones.agregar);
    const txt = document.getElementById('filter-search').value.toLowerCase();
    const fechaDesde = document.getElementById('filter-fecha-desde').value;
    const fechaHasta = document.getElementById('filter-fecha-hasta').value;
    const status = document.getElementById('filter-status').value;
    const filtroLote = (document.getElementById('filter-lote').value || '').trim().toLowerCase();
    const filtroPosicion = (document.getElementById('filter-posicion').value || '').trim().toLowerCase();
    const tbody = document.getElementById('tabla-historial-body');
    if(!tbody) return;
 
    // --- Combinamos lo que ya sincronizó con Sheets + lo que todavía está solo en este celular ---
    const registrosLocales = await obtenerRegistrosLocales();
    const idsLocales = new Set(registrosLocales.map(r => r.Id_Carga));
    const registrosLocalesMarcados = registrosLocales.map(r => Object.assign({}, r, { _pendienteSync: true }));
    const remotosNoDuplicados = historialGeneral.filter(r => !idsLocales.has(r.Id_Carga));
    const listaCombinada = registrosLocalesMarcados.concat(remotosNoDuplicados);
 
    // En un render completo se tira todo y se vuelve a empezar. En un
    // "Ver más" NO: las filas que ya están en pantalla siguen apuntando a
    // sus claves de la libreta.
    if (!soloAgregar) {
        tbody.innerHTML = "";
        vaciarLibreta("carga");
        reiniciarPaginado("carga");
    }
 
    const filtrados = listaCombinada.filter(item => {
        if (item.Tipo_Carga !== tipoCargaActual) return false;
 
        const productos = Array.isArray(item.Productos) ? item.Productos : [];
        const contratos = Array.isArray(item.Contratos) ? item.Contratos : [];
 
        const textoProductos = productos.map(p => (p.producto || '')).join(' ').toLowerCase();
        const textoContratos = contratos.map(c => (c.contrato_com || '')).join(' ').toLowerCase();
 
        // "oc 2056" o "2056" encuentra los controles de esa orden de carga
        const textoOC = item.Nro_OC ? ('oc ' + item.Nro_OC) : '';

        if (txt && !textoProductos.includes(txt) && !textoContratos.includes(txt) && !textoOC.includes(txt)) return false;

        // Filtro por N° Lote y Posición Planta (campos de los productos de la carga:
        // la carga aparece si ALGÚN producto coincide)
        if (filtroLote && !productos.some(p => String(p.lote || '').toLowerCase().includes(filtroLote))) return false;
        if (filtroPosicion && !productos.some(p => String(p.posicion || '').toLowerCase().includes(filtroPosicion))) return false;

        // Filtrado por rango de fechas
        if (fechaDesde && item.Fecha && item.Fecha < fechaDesde) return false;
        if (fechaHasta && item.Fecha && item.Fecha > fechaHasta) return false;

        if (status && item.ESTATUS !== status) return false;
        return true;
    });
 
    // Más recientes primero (los locales recién guardados quedan arriba)
    filtrados.sort((a, b) => (b.Fecha || '').localeCompare(a.Fecha || ''));
 
    if (filtrados.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#999;">No hay controles registrados.</td></tr>`;
        pieDeTabla("tabla-historial-body", 0, 0, null);
        return;
    }
 
    // Solo se dibuja la página que toca. Con 253 cargas, 50 filas.
    const hasta = visiblesDe("carga");
    const desde = soloAgregar ? Math.max(0, hasta - FILAS_POR_PAGINA) : 0;
    const enPantalla = filtrados.slice(desde, hasta);
 
    // Un solo reflow: se arma todo aparte y se cuelga una vez sola.
    const fragmento = document.createDocumentFragment();
 
    enPantalla.forEach(item => {
        const tr = document.createElement('tr');
        // ACÁ ESTABA EL PROBLEMA. Antes esto era:
        //     btoa(unescape(encodeURIComponent(JSON.stringify(item))))
        // o sea el registro ENTERO —con las fotos en base64 adentro— pegado
        // nueve veces en el HTML de la fila. Una carga con fotos son 8 MB
        // en una sola fila. Ahora la fila lleva una clave de 3 letras y el
        // registro se queda en memoria.
        const dataString = anotarEnLibreta("carga", item);
        const etiquetaPendiente = item._pendienteSync
            ? `<br><span class="badge-pendiente" title="Todavía no se sincronizó con el servidor"><i class="fas fa-clock"></i> Pendiente de sincronizar</span>`
            : '';
 
        const listaProductos = (Array.isArray(item.Productos) && item.Productos.length > 0)
            ? item.Productos.map(p => escapeHtml(p.producto || '-')).join('<br>')
            : '-';
 
        const listaContratos = (Array.isArray(item.Contratos) && item.Contratos.length > 0)
            ? item.Contratos.map(c => escapeHtml(c.contrato_com || '-')).join('<br>')
            : '-';
 
        const numRegistroMovil = item.Id_Carga ? `<span class="reg-num-movil">#${escapeHtml(item.Id_Carga)}</span>` : '';
        tr.innerHTML = `
            <td data-label="Fecha" onclick="abrirDetalleCargaDesdeTabla('${dataString}')" class="celda-clickeable td-fecha">${escapeHtml(item.Fecha || '-')}${numRegistroMovil}</td>
            <td data-label="Producto" onclick="abrirDetalleCargaDesdeTabla('${dataString}')" class="celda-clickeable"><b>${listaProductos}</b>${etiquetaPendiente}</td>
            <td data-label="Contrato" onclick="abrirDetalleCargaDesdeTabla('${dataString}')" class="celda-clickeable">${listaContratos}</td>
            <td data-label="Estado" onclick="abrirDetalleCargaDesdeTabla('${dataString}')" class="celda-clickeable td-estado"><span class="badge ${item.ESTATUS ? escapeHtml(String(item.ESTATUS).toLowerCase()) : 'sin-dato'}">${escapeHtml(item.ESTATUS || '—')}</span></td>
            <td data-label="Peso" onclick="abrirDetalleCargaDesdeTabla('${dataString}')" class="celda-clickeable">${fmtKg(item.Kg_Cargados)} kg</td>
            <td class="td-acciones" onclick="event.stopPropagation();">
                <button class="btn-table-action" onclick="cargarRegistroParaEditar('${dataString}')" title="Editar registro">
                    <i class="fas fa-pen" style="color:#ef6c00; font-size: 1.1rem; cursor:pointer;"></i>
                </button>
                <button class="btn-table-action" onclick="eliminarRegistro('${dataString}')" title="Eliminar registro">
                    <i class="fas fa-trash" style="color:#c62828; font-size: 1.1rem; cursor:pointer;"></i>
                </button>
                <button class="btn-table-action" onclick="generarPDFReporte('${dataString}')" title="Descargar PDF">
                    <i class="fas fa-file-pdf" style="color:#b71c1c; font-size: 1.2rem; cursor:pointer;"></i>
                </button>
                ${typeof botonCorreoHistorialHtml === 'function' ? botonCorreoHistorialHtml(item, dataString) : ''}
                ${esDispositivoMovil() ? `
                <button class="btn-table-action" onclick="generarPDFReporte('${dataString}', 'compartir')" title="Compartir PDF (WhatsApp, correo...)">
                    <i class="fas fa-share-alt" style="color:#1967d2; font-size: 1.1rem; cursor:pointer;"></i>
                </button>` : ''}
            </td>
        `;
        fragmento.appendChild(tr);
    });
 
    tbody.appendChild(fragmento);
 
    pieDeTabla("tabla-historial-body", filtrados.length, Math.min(hasta, filtrados.length), function () {
        verMasFilas("carga");
        filtrarYRenderizarTabla({ agregar: true });
    });
}

// --- 9-B. EDITAR UN REGISTRO EXISTENTE (carga los datos en el formulario) ---
function cargarRegistroParaEditar(base64Data) {
    try {
        // Acepta la clave corta de la tabla, el registro entero, o el base64
        // de antes. Así no hubo que tocar a los que ya la llamaban.
        const item = resolverRegistro(base64Data);
        if (!item) throw new Error('No se encontró el registro');

        // Nos aseguramos de estar parados en el módulo/tipo correcto y con el form limpio
        tipoCargaActual = item.Tipo_Carga || tipoCargaActual;
        document.getElementById('lbl-tipo-carga-actual').textContent = tipoCargaActual;
        // Sin esto, abrir una carga MP desde el historial mostraba el formulario
        // en modo PT: pedía chofer, checklist y fotos que esa carga no tiene.
        aplicarModoCarga(tipoCargaActual);
        switchTab('nuevo');
        cambiarVista('view-modulo-carga');

        // --- Datos generales ---
        document.getElementById("fecha").value = item.Fecha || "";
        document.getElementById("chofer").value = item.Nombre_Chofer || "";
        document.getElementById("patente-chasis").value = item.Patente_Chasis || "";
        document.getElementById("patente-acoplado").value = item.Patente_Acoplado || "";
        poblarSelect(document.getElementById("elaboro"), "elaboro", item.Elaboro || "");
        document.getElementById("indicaciones").value = item.Indicaciones_Descarga || "";
        document.getElementById("kg-cargados").value = valorPlanoParaEditar(item.Kg_Cargados || 0);
        document.getElementById("correo-envio").value = item.Correo || "";
        document.getElementById("estado-correo").value = item.Estado_Correo || "Sin enviar";

        // --- Productos dinámicos ---
        let productos = item.Productos || [];
        if (typeof productos === 'string') { try { productos = JSON.parse(productos); } catch (e) { productos = []; } }
        if (!Array.isArray(productos) || productos.length === 0) productos = [{}];

        const wrapperProd = document.getElementById('wrapper-productos-dinamicos');
        wrapperProd.innerHTML = "";
        productos.forEach(() => agregarFilaProducto());
        document.querySelectorAll('#wrapper-productos-dinamicos .dynamic-item-card').forEach((card, i) => {
            const p = productos[i] || {};
            card.querySelectorAll('.prod-item').forEach(input => {
                const valorGuardado = p[input.dataset.field] || '';
                if (input.tagName === 'SELECT') {
                    poblarSelect(input, input.dataset.enum, valorGuardado);
                } else if (input.classList.contains('campo-numero-ar')) {
                    input.value = valorPlanoParaEditar(valorGuardado);
                } else {
                    input.value = valorGuardado;
                }
            });
            // Disparamos el recálculo del Total Kg con los valores ya cargados
            const evt = new Event('input');
            const inputCantidad = card.querySelector('.campo-cantidad');
            if (inputCantidad) inputCantidad.dispatchEvent(evt);
        });
        // Se muestran colapsadas: la lista entera entra en pantalla y se abre
        // solo la que haya que corregir.
        if (productos.length > 1) wrapperProd.querySelectorAll('.dynamic-item-card').forEach(colapsarTarjeta);
        renumerarTarjetas(wrapperProd, 'Item de Producto');

        // --- Contratos dinámicos ---
        let contratos = item.Contratos || [];
        if (typeof contratos === 'string') { try { contratos = JSON.parse(contratos); } catch (e) { contratos = []; } }
        if (!Array.isArray(contratos) || contratos.length === 0) contratos = [{}];

        const wrapperCont = document.getElementById('wrapper-contratos-dinamicos');
        wrapperCont.innerHTML = "";
        contratos.forEach(() => agregarFilaContrato());
        document.querySelectorAll('#wrapper-contratos-dinamicos .dynamic-item-card').forEach((card, i) => {
            const c = contratos[i] || {};
            card.querySelectorAll('.cont-item').forEach(input => {
                const valorGuardado = c[input.dataset.field] || '';
                if (input.tagName === 'SELECT') {
                    poblarSelect(input, input.dataset.enum, valorGuardado);
                } else if (input.classList.contains('campo-numero-ar')) {
                    input.value = valorPlanoParaEditar(valorGuardado);
                } else {
                    input.value = valorGuardado;
                }
            });
            // Vista previa del archivo de la Carta de Porte, si había uno cargado
            const previewArchivo = card.querySelector('.archivo-preview');
            if (previewArchivo) {
                previewArchivo.innerHTML = archivoCpLinkHtml(c.archivo_cp);
            }
            // Disparamos el recálculo de Diferencia de Carga con los valores ya cargados
            const evt = new Event('input');
            const inputKgCP = card.querySelector('.campo-kgcp');
            if (inputKgCP) inputKgCP.dispatchEvent(evt);
        });
        if (contratos.length > 1) wrapperCont.querySelectorAll('.dynamic-item-card').forEach(colapsarTarjeta);
        renumerarTarjetas(wrapperCont, 'Contrato Comercial');

        // --- Checklist y estatus ---
        setRadioValue('aplica_etiqueta', item.Aplica_Etiqueta);
        setRadioValue('lona_protege', item.Lona_Protege);
        setRadioValue('piso_suciedad', item.Piso_Libre_Suciedad);
        setRadioValue('libre_oxido', item.Libre_Oxido);
        setRadioValue('secos_insectos', item.Chasis_Secos_Insectos);
        setRadioValue('exentos_hongos', item.Exentos_Hongos);
        setRadioValue('aislante_piso', item.Aislante_Piso);
        setRadioValue('estatus', item.ESTATUS);

        // --- Fotos: restauramos las previsualizaciones y el objeto fotosBase64 ---
        const mapaFotos = {
            Foto_Frente: "p-frente", Foto_Culo: "p-culo",
            Foto_Interior_Chasis: "p-int-chasis", Foto_Interior_Acoplado: "p-int-acop",
            Foto_Proceso_Carga: "p-proceso", Foto_Etiqueta_Bolsa: "p-etiqueta",
            Foto_Camion_Cargado: "p-cargado", Foto_Ticket_Balanza: "p-balanza"
        };
        Object.keys(mapaFotos).forEach(key => {
            const valor = item[key] || "";
            fotosBase64[key] = valor;
            const previewEl = document.getElementById(mapaFotos[key]);
            if (previewEl) {
                previewEl.innerHTML = valor
                    ? `<img src="${urlSegura(valor)}" style="width:100%;height:100%;object-fit:cover;border-radius:4px;">`
                    : "📸 Sin foto";
            }
        });

        // --- Firmas: las redibujamos en el canvas para que se vean, no se pueden "reeditar" salvo que se vuelvan a firmar ---
        setTimeout(() => {
            initCanvasFirma("canvas-firma-chofer");
            initCanvasFirma("canvas-firma-control");
            restaurarFirmaEnCanvas("canvas-firma-chofer", item.Firma_Chofer);
            restaurarFirmaEnCanvas("canvas-firma-control", item.Firma_Control);
        }, 200);

        // --- Vínculo con la Orden de Carga ---
        vinculoOCActual = item.Id_OC ? {
            Id_OC: item.Id_OC,
            Nro_OC: item.Nro_OC || '',
            Id_Camion_OC: item.Id_Camion_OC || '',
            Nro_Camion_OC: item.Nro_Camion_OC || ''
        } : null;
        document.querySelectorAll('#form-carga .desde-oc').forEach(el => el.classList.remove('desde-oc'));
        if (tipoCargaActual === 'PT') prepararVinculoOC();
        else pintarVinculoOC();

        // --- Activar modo edición ---
        idRegistroEnEdicion = item.Id_Carga;
        document.getElementById('btn-guardar-control').textContent = "Guardar Cambios";
        document.getElementById('btn-cancelar-edicion').classList.remove('hidden');

        window.scrollTo({ top: 0, behavior: 'smooth' });

    } catch (error) {
        console.error("Error al cargar el registro para editar:", error);
        alert("No se pudo cargar este registro para editarlo.");
    }
}

function setRadioValue(name, valor) {
    const input = document.querySelector(`input[name="${name}"][value="${valor}"]`);
    if (input) input.checked = true;
}

function restaurarFirmaEnCanvas(canvasId, dataUrl) {
    if (!dataUrl || dataUrl.length < 100) return;
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = function() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = dataUrl;
}

function cancelarEdicion() {
    idRegistroEnEdicion = null;
    document.getElementById('btn-guardar-control').textContent = "Guardar Control Completo";
    document.getElementById('btn-cancelar-edicion').classList.add('hidden');
    abrirModuloCarga(tipoCargaActual);
}

// --- 9-C. ELIMINAR UN REGISTRO ---
function eliminarRegistro(base64Data) {
    try {
        const item = resolverRegistro(base64Data);
        if (!item) throw new Error('No se encontró el registro');

        const confirmado = confirm(`¿Seguro que querés eliminar el control de "${item.Nombre_Chofer || 'este registro'}" (${item.Fecha || ''})? Esta acción no se puede deshacer.`);
        if (!confirmado) return;

        // 1) Si todavía está en la cola offline (IndexedDB), lo borramos ahí
        if (db) {
            const tx = db.transaction(["controles_carga"], "readwrite");
            const store = tx.objectStore("controles_carga");
            store.openCursor().onsuccess = function(e) {
                const cursor = e.target.result;
                if (cursor) {
                    if (cursor.value.Id_Carga === item.Id_Carga) {
                        cursor.delete();
                    }
                    cursor.continue();
                }
            };
        }

        // 2) Lo sacamos de la vista/tabla en memoria (viene de Google Sheets)
        historialGeneral = historialGeneral.filter(r => r.Id_Carga !== item.Id_Carga);
        cargasConfirmadasRecientes.delete(item.Id_Carga);
        filtrarYRenderizarTabla();
        renderOfflineCount();

        // 3) Intentamos avisarle al backend de Google Apps Script (requiere que el
        //    script esté preparado para atender action=delete; si no lo está,
        //    el registro se borra acá pero puede seguir existiendo en la Hoja).
        if (navigator.onLine && !WEB_APP_URL.includes("AQUÍ_VA")) {
            enviarAlBackend({ _accion: "eliminar", Id_Carga: item.Id_Carga })
                .catch(err => {
                    console.error("No se pudo notificar el borrado al servidor:", err);
                    if (err && err.rechazadoPorBackend) {
                        alert("⚠️ El registro se borró de este dispositivo pero NO del servidor.\n\n" +
                              "Motivo: " + err.message + "\n\n" +
                              "Va a volver a aparecer la próxima vez que se recargue el historial.");
                    }
                });
        }

    } catch (error) {
        console.error("Error al eliminar el registro:", error);
        alert("No se pudo eliminar este registro.");
    }
}

// Detecta celular/tablet (usado para mostrar el botón de compartir solo en mobile)
function esDispositivoMovil() {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
        || (navigator.maxTouchPoints > 1 && window.matchMedia('(pointer: coarse)').matches);
}

// Comparte el PDF con el menú nativo del celular (Web Share API).
// Fallback: abre WhatsApp con un resumen del registro y descarga el PDF como respaldo.
async function compartirPDF(doc, nombreArchivo, item) {
    const blob = doc.output('blob');
    const archivo = new File([blob], nombreArchivo, { type: 'application/pdf' });

    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        try {
            await navigator.share({
                files: [archivo],
                title: 'Reporte de Carga - Braun',
                text: `Reporte de carga del ${item.Fecha || '-'} (${item.Kg_Cargados || '0'} kg)`
            });
            return;
        } catch (e) {
            // Si el usuario canceló el menú de compartir, no hacemos nada más
            if (e && e.name === 'AbortError') return;
            console.warn('navigator.share falló, usando fallback WhatsApp:', e);
        }
    }

    // Fallback: texto informativo por WhatsApp + descarga del PDF como respaldo
    const productos = (Array.isArray(item.Productos) ? item.Productos : [])
        .map(p => p.producto).filter(Boolean).join(', ') || '-';
    const texto = `*Reporte de Carga - Braun*\n`
        + `Fecha: ${item.Fecha || '-'}\n`
        + `Producto/s: ${productos}\n`
        + `Total Kg: ${item.Kg_Cargados || '0'}\n`
        + `Estado: ${item.ESTATUS || 'ACEPTADO'}\n`
        + `Chofer: ${item.Nombre_Chofer || '-'}\n\n`
        + `(El PDF se descargó en el dispositivo para adjuntarlo manualmente)`;
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`, '_blank');
    doc.save(nombreArchivo);
}

// --- === 10. GENERADOR DE REPORTE PDF CORPORATIVO (fiel al modelo de referencia) === ---
// modo: 'descargar' (default, comportamiento original) | 'compartir' (Web Share API en celulares)
async function generarPDFReporte(base64Data, modo) {
    try {
        const item = resolverRegistro(base64Data);
        if (!item) throw new Error('No se encontró el registro');
const camposImagen = [
    "Firma_Chofer", "Firma_Control",
    "Foto_Frente", "Foto_Culo", "Foto_Interior_Chasis", "Foto_Interior_Acoplado",
    "Foto_Proceso_Carga", "Foto_Etiqueta_Bolsa", "Foto_Camion_Cargado", "Foto_Ticket_Balanza"
];
for (const campo of camposImagen) {
    item[campo] = await obtenerImagenComoBase64(item[campo]);
}
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });

        const rojoBraun = [183, 28, 28];
        const grisTexto = [40, 40, 40];
        const anchoPagina = 210;
        const margenX = 14;
        const anchoContenido = 182; // 196 - 14

        // --- ENCABEZADO: banner rojo "Control de Transporte" + logo Braun (igual al modelo) ---
        doc.setFillColor(...rojoBraun);
        doc.rect(0, 0, anchoPagina, 32, "F");

        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(19);
        doc.text("Control de Transporte", margenX, 20);

        try {
            doc.addImage(LOGO_BRAUN_BLANCO, "PNG", 150, 4.5, 44, 23.6);
        } catch (logoErr) {
            console.error("No se pudo insertar el logo:", logoErr);
        }

        // --- Fecha y Total Kg (como en el modelo, sin cajas) ---
        let yCurrent = 44;
        doc.setTextColor(...grisTexto);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.text("Fecha:", margenX, yCurrent);
        doc.setFont("helvetica", "normal");
        doc.text(`${item.Fecha || '-'}`, margenX + 16, yCurrent);

        // Si el control salió de una Orden de Carga, el cliente y planta lo
        // identifican por ese número (antes iba tipeado en Observaciones CP).
        if (item.Id_OC) {
            doc.setFont("helvetica", "bold");
            doc.text("Orden de Carga:", 70, yCurrent);
            doc.setFont("helvetica", "normal");
            doc.text(textoVinculoOC(item), 100, yCurrent);
        }

        doc.setFont("helvetica", "bold");
        doc.text("Total Kg:", 150, yCurrent);
        doc.setFont("helvetica", "normal");
        doc.text(`${fmtKg(item.Kg_Cargados)}`, 172, yCurrent);

        // Una carga de Materia Prima entra a granel: no lleva chofer ni patentes,
        // ni checklist de higiene, ni ESTATUS, ni firmas, ni fotos. Todo lo que
        // sigue se ramifica con esta bandera.
        const esMP = (item.Tipo_Carga || 'PT') === 'MP';

        // --- Datos de la Carga (tabla de productos) ---
        yCurrent += 8;
        // Que el título no quede solo al pie con la tabla en la hoja siguiente:
        // se reserva lugar para el título + el encabezado + una fila.
        yCurrent = pdfNuevaPaginaSiNoEntra(doc, yCurrent, 24);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text("Datos de la Carga:", margenX, yCurrent);
        yCurrent += 3;

        let productos = item.Productos || [];
        if (typeof productos === 'string') {
            try { productos = JSON.parse(productos); } catch (parseErr) { productos = []; }
        }
        if (!Array.isArray(productos)) productos = [];

        // Los anchos tienen que sumar anchoContenido (182). En MP se sacan
        // "Cant. de Envases" y "Kg del Envase" —la mercadería viene a granel— y
        // esos 40 mm se reparten entre las columnas que quedan.
        const columnasProductos = esMP
            ? [
                { header: "Producto", width: 34 },
                { header: "Calibre", width: 20 },
                { header: "Tipo", width: 14 },
                { header: "N° de Lote", width: 26 },
                { header: "Lote Cliente", width: 32 },
                { header: "Tipo de envases", width: 28 },
                { header: "Total Kg", width: 28 }
            ]
            : [
                { header: "Producto", width: 28 },
                { header: "Calibre", width: 16 },
                { header: "Tipo", width: 12 },
                { header: "N° de Lote", width: 20 },
                { header: "Posición en Planta", width: 24 },
                { header: "Tipo de envases", width: 22 },
                { header: "Cant. de Envases", width: 20 },
                { header: "Kg del Envase", width: 20 },
                { header: "Total Kg", width: 20 }
            ];
        const filaProducto = p => esMP
            ? [p.producto, p.calibre, p.tipo || 'MP', p.lote, p.posicion, p.envase, fmtKg(p.total_kg)]
            : [p.producto, p.calibre, p.tipo || item.Tipo_Carga || 'PT', p.lote, p.posicion, p.envase, p.cantidad, fmtKg(p.kg_envase), fmtKg(p.total_kg)];
        const filasProductos = productos.length > 0
            ? productos.map(filaProducto)
            : [["Sin ítems cargados"].concat(new Array(columnasProductos.length - 1).fill(""))];

        yCurrent = dibujarTablaConBordes(doc, margenX, yCurrent, anchoContenido, columnasProductos, filasProductos, { fontSize: 6.8, alturaFila: 7 });

        // --- Nombre y Apellido del chofer / Patentes (solo PT) ---
        if (!esMP) {
            yCurrent += 6;
            yCurrent = pdfNuevaPaginaSiNoEntra(doc, yCurrent, 18);
            const columnasChofer = [
                { header: "Nombre y Apellido del chofer", width: 80 },
                { header: "Patente Chasis", width: 51 },
                { header: "Patente Acoplado", width: 51 }
            ];
            yCurrent = dibujarTablaConBordes(doc, margenX, yCurrent, anchoContenido, columnasChofer,
                [[item.Nombre_Chofer, item.Patente_Chasis, item.Patente_Acoplado]], { fontSize: 8, alturaFila: 7, mantenerJuntas: true });
        }

        // --- Contrato Comercial ---
        yCurrent += 6;
        yCurrent = pdfNuevaPaginaSiNoEntra(doc, yCurrent, 24);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text("Contrato Comercial", margenX, yCurrent);
        yCurrent += 3;

        let contratos = item.Contratos || [];
        if (typeof contratos === 'string') {
            try { contratos = JSON.parse(contratos); } catch (parseErr) { contratos = []; }
        }
        if (!Array.isArray(contratos)) contratos = [];

        // "Kg Descarga" y "Diferencia" NO van en el reporte: el control de carga
        // se emite cuando el camión sale, y la descarga se pesa en destino días
        // después. En el PDF salían siempre "Pendiente" y "-", o peor, una
        // diferencia de -90.000 que se leía como un faltante. Los datos siguen
        // cargándose y viéndose en la pantalla de Contratos; lo único que cambia
        // es que no se imprimen acá.
        //
        // Los anchos tienen que sumar anchoContenido (182): los 38 mm que
        // liberaron esas dos columnas se reparten entre las que quedan, y la
        // mayor parte va a "Destino de Mercadería", que es la que más se cortaba
        // (nombres como "DEP. MOREIRO HNOS S.R.L").
        // En MP se suma "Observaciones CP": es donde se anota lo que pasó con
        // esa carta de porte puntual (carga parcial, precinto roto, etc.).
        // En MP también va la patente: cada carta de porte es un camión distinto.
        const columnasContrato = esMP
            ? [
                { header: "Contrato Comercial", width: 24 },
                { header: "Contrato Cliente", width: 20 },
                { header: "Carta de Porte", width: 24 },
                { header: "Patente", width: 20 },
                { header: "Archivo CP", width: 18 },
                { header: "Destino de Mercadería", width: 30 },
                { header: "Kg CP", width: 18 },
                { header: "Observaciones CP", width: 28 }
            ]
            : [
                { header: "Contrato Comercial", width: 32 },
                { header: "Contrato Cliente", width: 26 },
                { header: "Carta de Porte", width: 30 },
                { header: "Archivo CP", width: 24 },
                { header: "Destino de Mercadería", width: 48 },
                { header: "Kg CP", width: 22 }
            ];
        const filasContrato = contratos.length > 0
            ? contratos.map(c => {
                // "Archivo CP" deja de ser un Sí/No inútil: si el archivo está en
                // Drive, la celda es un enlace clicable a la Carta de Porte.
                const link = linkArchivoCpParaPdf(c.archivo_cp);
                const celdaArchivo = link
                    ? { texto: "Ver archivo", url: link }
                    : (c.archivo_cp ? "Adjunto sin sincronizar" : "Sin archivo");

                if (esMP) {
                    return [
                        c.contrato_com, c.contrato_cli, c.carta_porte,
                        c.patente_chasis || "-",
                        celdaArchivo,
                        c.destino,
                        fmtKg(c.kg_cp),
                        c.observaciones_cp || ""
                    ];
                }
                return [
                    c.contrato_com, c.contrato_cli, c.carta_porte,
                    celdaArchivo,
                    c.destino,
                    fmtKg(c.kg_cp)
                ];
            })
            : [["Sin contratos asociados"].concat(new Array(columnasContrato.length - 1).fill(""))];

        yCurrent = dibujarTablaConBordes(doc, margenX, yCurrent, anchoContenido, columnasContrato, filasContrato, { fontSize: 6.8, alturaFila: 7 });

        // --- Checklist operativo (tabla de 2 columnas, igual al modelo) ---
        // En MP no hay checklist de higiene ni ESTATUS, pero SÍ se conservan las
        // indicaciones para la descarga, que es lo que necesita quien recibe.
        if (esMP) {
            yCurrent += 6;
            yCurrent = dibujarTablaConBordes(doc, margenX, yCurrent, anchoContenido,
                [{ header: "", width: 140 }, { header: "", width: 42 }],
                [["Indicaciones para la Descarga", item.Indicaciones_Descarga || '-']],
                { fontSize: 7.8, alturaFila: 7, conHeader: false, mantenerJuntas: true });
        } else {
        yCurrent += 6;
        yCurrent = pdfNuevaPaginaSiNoEntra(doc, yCurrent, 21);
        const columnasDoble = [
            { header: "", width: 140 },
            { header: "", width: 42 }
        ];
        const filasChecklist = [
            ["¿Aplica etiqueta?", item.Aplica_Etiqueta || 'SI'],
            ["Lona cubre y protege la carga", item.Lona_Protege || 'SI'],
            ["Piso chasis / acoplado libre de suciedad y otros granos", item.Piso_Libre_Suciedad || 'SI'],
            ["Piso y paredes chasis / acoplado libre de óxido", item.Libre_Oxido || 'SI'],
            ["Chasis y acoplados secos y exentos de insectos", item.Chasis_Secos_Insectos || 'SI'],
            ["Chasis y acoplados exentos de proliferación de hongos", item.Exentos_Hongos || 'SI'],
            ["Se instaló aislante en el piso para proteger la carga", item.Aislante_Piso || 'SI']
        ];
        yCurrent = dibujarTablaConBordes(doc, margenX, yCurrent, anchoContenido, columnasDoble, filasChecklist, { fontSize: 7.8, alturaFila: 7, conHeader: false, mantenerJuntas: true });

        // --- Estado e Indicaciones de descarga ---
        const filasEstado = [
            ["Estado", item.ESTATUS || 'ACEPTADO'],
            ["Indicaciones para la Descarga", item.Indicaciones_Descarga || '-']
        ];
        yCurrent = dibujarTablaConBordes(doc, margenX, yCurrent, anchoContenido, columnasDoble, filasEstado, { fontSize: 7.8, alturaFila: 7, conHeader: false, mantenerJuntas: true });
        }

        // --- Firmas (izquierda: quien elaboró el control; derecha: chofer) ---
        // El bloque entero (título + firmas + línea + nombres) mide unos 42 mm y
        // NO se puede partir. Antes se empujaba con un "+16" y un umbral fijo de
        // 250, así que cuando la carga traía muchos productos las dos firmas se
        // iban solas a una hoja nueva y quedaba una página prácticamente vacía.
        const ALTO_BLOQUE_FIRMAS = 42;
        if (!esMP) {
        yCurrent += 12;
        yCurrent = pdfNuevaPaginaSiNoEntra(doc, yCurrent, ALTO_BLOQUE_FIRMAS);

        doc.setTextColor(...grisTexto);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text("Firmas", margenX, yCurrent);
        yCurrent += 5;

        const altoFirma = 20;
        const xFirmaControl = 30;
        const xFirmaChofer = 125;
        const anchoFirma = 55;

        try {
            if (item.Firma_Control && item.Firma_Control.length > 100) {
                doc.addImage(item.Firma_Control, "PNG", xFirmaControl, yCurrent, anchoFirma, altoFirma);
            }
        } catch (firmaErr) { console.error("Firma de control inválida:", firmaErr); }
        try {
            if (item.Firma_Chofer && item.Firma_Chofer.length > 100) {
                doc.addImage(item.Firma_Chofer, "PNG", xFirmaChofer, yCurrent, anchoFirma, altoFirma);
            }
        } catch (firmaErr) { console.error("Firma del chofer inválida:", firmaErr); }

        // Línea de firma + nombre + de quién es cada una
        const yLineaFirma = yCurrent + altoFirma;
        doc.setDrawColor(140, 140, 140);
        doc.setLineWidth(0.3);
        doc.line(xFirmaControl, yLineaFirma, xFirmaControl + anchoFirma, yLineaFirma);
        doc.line(xFirmaChofer, yLineaFirma, xFirmaChofer + anchoFirma, yLineaFirma);

        const centroControl = xFirmaControl + anchoFirma / 2;
        const centroChofer = xFirmaChofer + anchoFirma / 2;

        doc.setTextColor(...grisTexto);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.text(item.Elaboro || '-', centroControl, yLineaFirma + 5, { align: "center" });
        doc.text(item.Nombre_Chofer || '-', centroChofer, yLineaFirma + 5, { align: "center" });

        doc.setTextColor(130, 130, 130);
        doc.setFontSize(7.5);
        doc.text("Responsable del control", centroControl, yLineaFirma + 9.5, { align: "center" });
        doc.text("Chofer", centroChofer, yLineaFirma + 9.5, { align: "center" });

        }

        // --- Páginas de registro fotográfico (grilla 2x2, igual estética al modelo) ---
        // En MP no se saca ninguna foto: la carga es a granel.
        if (!esMP) {
        agregarPaginaFotos(doc, "REGISTRO FOTOGRÁFICO - VEHÍCULO VACÍO", rojoBraun, item.Id_Carga, [
            { titulo: "Frente del Camión", img: item.Foto_Frente },
            { titulo: "Culo del camión", img: item.Foto_Culo },
            { titulo: "Interior del camión vacío (Chasis)", img: item.Foto_Interior_Chasis },
            { titulo: "Interior del camión vacío (Acoplado)", img: item.Foto_Interior_Acoplado }
        ]);

        agregarPaginaFotos(doc, "REGISTRO FOTOGRÁFICO - CARGA Y DOCUMENTACIÓN", rojoBraun, item.Id_Carga, [
            { titulo: "Proceso de Carga", img: item.Foto_Proceso_Carga },
            { titulo: "Etiqueta o Bolsa", img: item.Foto_Etiqueta_Bolsa },
            { titulo: "Camión Cargado", img: item.Foto_Camion_Cargado },
            { titulo: "Ticket Balanza", img: item.Foto_Ticket_Balanza }
        ]);
        }

        const totalPaginas = doc.internal.getNumberOfPages();
        for (let p = 1; p <= totalPaginas; p++) {
            doc.setPage(p);
            agregarPiePagina(doc);
        }
 
        const nombreArchivo = `Reporte_Carga_${item.Tipo_Carga || 'PT'}_${item.Id_Carga || 'Braun'}.pdf`;
        // modo 'blob': no descarga nada, devuelve el documento para que otro
        // módulo lo use (hoy: correo.js, que lo adjunta al mail del reporte).
        if (modo === 'blob') {
            return { doc: doc, nombreArchivo: nombreArchivo, item: item };
        }
        if (modo === 'compartir') {
            await compartirPDF(doc, nombreArchivo, item);
        } else {
            // Comportamiento original: descarga directa (escritorio)
            doc.save(nombreArchivo);
        }

    } catch (error) {
        console.error("Error al construir PDF:", error);
        // En modo 'blob' quien llama (correo.js) muestra su propio aviso: acá
        // solo propagamos el error para no encimar dos carteles.
        if (modo === 'blob') throw error;
        alert("Ocurrió un inconveniente al generar el PDF de este registro.");
    }
}

// --- 10-A. LÍMITES DE PÁGINA DEL REPORTE ---------------------------------
// Una hoja A4 mide 297 mm de alto y el pie de página (la línea roja con
// EXPORTADORES / PRODUCTORES / PROCESADORES) arranca en 283. Todo el contenido
// tiene que terminar antes de PDF_Y_LIMITE; si no, se abre una hoja nueva.
const PDF_Y_LIMITE = 272;        // última altura utilizable de una página
const PDF_Y_INICIO_PAGINA = 22;  // dónde arranca el contenido de una hoja nueva

// Devuelve la Y donde seguir escribiendo: la misma si el bloque entra en lo que
// queda de página, o el margen superior de una hoja nueva si no entra.
function pdfNuevaPaginaSiNoEntra(doc, y, altoNecesario) {
    if (y + altoNecesario <= PDF_Y_LIMITE) return y;
    doc.addPage();
    return PDF_Y_INICIO_PAGINA;
}

// Link para abrir el archivo de la Carta de Porte desde el PDF.
// El backend guarda una URL de descarga directa de Drive
// (uc?export=download&id=XXX); la pasamos a la de vista previa (file/d/XXX/view)
// para que al tocarla se abra el archivo en el navegador en vez de bajarse solo.
// Si el archivo todavía no se sincronizó (data:...) no hay link posible.
function linkArchivoCpParaPdf(valor) {
    if (!valor || typeof valor !== 'string') return null;
    if (valor.indexOf('data:') === 0) return null;
    const conId = valor.match(/[?&]id=([^&]+)/) || valor.match(/\/d\/([^/?]+)/);
    if (conId) return 'https://drive.google.com/file/d/' + conId[1] + '/view';
    return valor.indexOf('http') === 0 ? valor : null;
}

// --- 10-A-bis. HELPER: dibuja una tabla con bordes reales ------------------
// Dos cosas que antes no hacía y rompían el reporte:
//  1. La altura de fila era fija (7 mm). Un texto largo —"DEPÓSITO MOREIRO
//     HNOS"— se partía en varias líneas y se desbordaba sobre la fila de abajo.
//     Ahora cada fila crece según la celda que más líneas necesita.
//  2. No cortaba de página. Con muchos productos la tabla seguía dibujándose
//     encima del pie y hasta fuera de la hoja: esas filas no se imprimían.
//     Ahora corta y repite el encabezado en la hoja siguiente.
// Una celda puede ser un objeto { texto, url } y se dibuja como enlace clicable.
function dibujarTablaConBordes(doc, x, y, anchoTotal, columnas, filas, opciones = {}) {
    const alturaMinima = opciones.alturaFila || 7;
    const fontSize = opciones.fontSize || 8;
    const colorHeaderFill = opciones.colorHeaderFill || [183, 28, 28];
    const colorHeaderTexto = opciones.colorHeaderTexto || [255, 255, 255];
    const conHeader = opciones.conHeader !== false;
    const lineHeight = fontSize * 0.42;

    const textoDeCelda = (valor) => {
        if (valor && typeof valor === 'object') return valor.texto || '-';
        return (valor === undefined || valor === null || valor === '') ? '-' : String(valor);
    };

    // Se mide todo ANTES de dibujar, para saber cuánto ocupa cada fila.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(fontSize);
    const filasMedidas = filas.map(fila => {
        const celdas = columnas.map((col, i) => ({
            lineas: doc.splitTextToSize(textoDeCelda(fila[i]), col.width - 3),
            url: (fila[i] && typeof fila[i] === 'object') ? fila[i].url : null
        }));
        const maxLineas = Math.max(...celdas.map(c => c.lineas.length));
        return { celdas: celdas, alto: Math.max(alturaMinima, maxLineas * lineHeight + 3) };
    });

    // Medida del encabezado (se calcula una sola vez y se reusa en cada hoja)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(fontSize);
    const lineasPorColumna = columnas.map(col => col.header ? doc.splitTextToSize(col.header, col.width - 3) : [""]);
    const alturaHeader = conHeader
        ? Math.max(alturaMinima, Math.max(...lineasPorColumna.map(l => l.length)) * lineHeight + 2.5)
        : 0;

    const dibujarEncabezado = (yPos) => {
        let colX = x;
        columnas.forEach((col, i) => {
            doc.setFillColor(...colorHeaderFill);
            doc.rect(colX, yPos, col.width, alturaHeader, "FD");
            doc.setTextColor(...colorHeaderTexto);
            doc.setFont("helvetica", "bold");
            doc.setFontSize(fontSize);
            const lineas = lineasPorColumna[i];
            const offsetY = (alturaHeader - (lineas.length * lineHeight)) / 2 + lineHeight;
            lineas.forEach((linea, li) => {
                doc.text(linea, colX + col.width / 2, yPos + offsetY + (li * lineHeight), { align: "center" });
            });
            colX += col.width;
        });
        return alturaHeader;
    };

    doc.setDrawColor(190, 190, 190);
    doc.setLineWidth(0.15);

    let yPos = y;

    // Bloques cortos que no conviene partir (el checklist, el estado, la fila
    // del chofer): si no entran enteros en lo que queda de hoja, arrancan en la
    // siguiente. Las tablas largas (productos, contratos) NO usan esto: tienen
    // que poder cortar, si no volveríamos a perder filas.
    if (opciones.mantenerJuntas) {
        const altoTotal = filasMedidas.reduce((suma, f) => suma + f.alto, 0) + alturaHeader;
        yPos = pdfNuevaPaginaSiNoEntra(doc, yPos, altoTotal);
    }

    if (conHeader) yPos += dibujarEncabezado(yPos);

    filasMedidas.forEach((fila, filaIdx) => {
        if (yPos + fila.alto > PDF_Y_LIMITE) {
            doc.addPage();
            yPos = PDF_Y_INICIO_PAGINA;
            doc.setDrawColor(190, 190, 190);
            doc.setLineWidth(0.15);
            if (conHeader) yPos += dibujarEncabezado(yPos);
        }

        if (filaIdx % 2 === 1) {
            doc.setFillColor(248, 248, 248);
            doc.rect(x, yPos, anchoTotal, fila.alto, "F");
        }

        doc.setFont("helvetica", "normal");
        doc.setFontSize(fontSize);
        doc.setTextColor(50, 50, 50);

        let colX = x;
        columnas.forEach((col, i) => {
            const celda = fila.celdas[i];
            doc.rect(colX, yPos, col.width, fila.alto);
            const offsetY = (fila.alto - (celda.lineas.length * lineHeight)) / 2 + lineHeight * 0.9;
            celda.lineas.forEach((linea, li) => {
                const yLinea = yPos + offsetY + (li * lineHeight);
                if (celda.url) {
                    doc.setTextColor(25, 103, 210);
                    doc.textWithLink(linea, colX + 1.5, yLinea, { url: celda.url });
                    // Subrayado, para que se note que se puede tocar
                    const anchoTexto = doc.getTextWidth(linea);
                    doc.setDrawColor(25, 103, 210);
                    doc.setLineWidth(0.2);
                    doc.line(colX + 1.5, yLinea + 0.7, colX + 1.5 + anchoTexto, yLinea + 0.7);
                    doc.setDrawColor(190, 190, 190);
                    doc.setLineWidth(0.15);
                    doc.setTextColor(50, 50, 50);
                } else {
                    doc.text(linea, colX + 1.5, yLinea);
                }
            });
            colX += col.width;
        });
        yPos += fila.alto;
    });

    return yPos;
}
// Agregar esta función nueva en cualquier parte de app.js
// (pie de página con línea roja + texto institucional)

// ============================================================
// FUNCIONES PARA VISTA DE DETALLES DE CARGA (SOLO LECTURA)
// ============================================================

let registroDetalleActual = null; // Almacena el registro actual en vista de detalles

function abrirDetalleCargaDesdeTabla(dataString) {
    try {
        const registro = resolverRegistro(dataString);
        if (!registro) throw new Error('No se encontró el registro');
        abrirDetalleCarga(registro);
    } catch (e) {
        console.error("Error al decodificar registro:", e);
        alert("Error al abrir los detalles del registro");
    }
}

function abrirDetalleCarga(registro) {
    if (!registro) return;
    
    registroDetalleActual = registro;
    
    // Llenar información general
    document.getElementById('det-fecha').textContent = registro.Fecha || '-';
    document.getElementById('det-tipo').textContent = registro.Tipo_Carga || '-';
    document.getElementById('det-estado').innerHTML = `<span class="badge ${registro.ESTATUS ? escapeHtml(String(registro.ESTATUS).toLowerCase()) : 'sin-dato'}">${escapeHtml(registro.ESTATUS || '—')}</span>`;
    document.getElementById('det-kg').textContent = fmtKg(registro.Kg_Cargados) + ' kg';
    document.getElementById('det-oc').textContent = registro.Id_OC ? textoVinculoOC(registro) : '-';
    
    // Llenar productos
    const detProductos = document.getElementById('det-productos');
    if (Array.isArray(registro.Productos) && registro.Productos.length > 0) {
        detProductos.innerHTML = registro.Productos.map((p, i) => `
            <div class="detalle-item-lista">
                <strong>${escapeHtml(p.producto || '-')}</strong>
                <div class="detalle-item-sublista">
                    Calibre: ${escapeHtml(p.calibre || '-')} | Envase: ${escapeHtml(p.envase || '-')} | Cantidad: ${escapeHtml(p.cantidad || '-')}
                </div>
            </div>
        `).join('');
    }
    
    // Llenar datos del chofer
    document.getElementById('det-chofer').textContent = registro.Nombre_Chofer || '-';
    document.getElementById('det-chasis').textContent = registro.Patente_Chasis || '-';
    document.getElementById('det-acoplado').textContent = registro.Patente_Acoplado || '-';
    
    // Llenar contratos
    const detContratos = document.getElementById('det-contratos');
    if (Array.isArray(registro.Contratos) && registro.Contratos.length > 0) {
        detContratos.innerHTML = registro.Contratos.map((c, i) => `
            <div class="detalle-item-lista">
                <strong>${escapeHtml(c.contrato_com || '-')}</strong>
                <div class="detalle-item-sublista">
                    Carta de Porte: ${escapeHtml(c.carta_porte || '-')}${c.patente_chasis ? ' &nbsp;|&nbsp; Patente: ' + escapeHtml(c.patente_chasis) : ''} &nbsp;|&nbsp; ${archivoCpLinkHtml(c.archivo_cp)}
                </div>
            </div>
        `).join('');
    }
    
    // Llenar verificaciones COMPLETAS
    const detVerificaciones = document.getElementById('det-verificaciones');
    const verificaciones = [
        { label: '¿Aplica etiqueta?', valor: registro.Aplica_Etiqueta },
        { label: 'Lona cubre y protege', valor: registro.Lona_Protege },
        { label: 'Piso libre de suciedad', valor: registro.Piso_Suciedad },
        { label: 'Libre de óxido', valor: registro.Libre_Oxido },
        { label: 'Secos y sin insectos', valor: registro.Secos_Insectos },
        { label: 'Exento de hongos', valor: registro.Exentos_Hongos },
        { label: 'Aislante en piso', valor: registro.Aislante_Piso }
    ];
    
    const verificacionesValidas = verificaciones.filter(v => v.valor !== undefined && v.valor !== '');
    if (verificacionesValidas.length > 0) {
        detVerificaciones.innerHTML = verificacionesValidas.map(v => `
            <div class="detalle-verificacion">
                <span>${v.label}</span>
                <span class="valor">${v.valor === 'SI' ? '✓ Sí' : v.valor === 'NO' ? '✕ No' : escapeHtml(String(v.valor))}</span>
            </div>
        `).join('');
    }
    
    // Llenar fotos
    const detFotos = document.getElementById('det-fotos');
    const fotos = [
        { nombre: '1. Frente', campo: 'Foto_Frente' },
        { nombre: '2. Culo', campo: 'Foto_Culo' },
        { nombre: '3. Int. Chasis', campo: 'Foto_Interior_Chasis' },
        { nombre: '4. Int. Acoplado', campo: 'Foto_Interior_Acoplado' },
        { nombre: '5. Proceso Carga', campo: 'Foto_Proceso_Carga' },
        { nombre: '6. Etiqueta Bolsa', campo: 'Foto_Etiqueta_Bolsa' },
        { nombre: '7. Camión Cargado', campo: 'Foto_Camion_Cargado' },
        { nombre: '8. Ticket Balanza', campo: 'Foto_Ticket_Balanza' }
    ];
    
    const fotosValidas = fotos.filter(f => registro[f.campo]);
    if (fotosValidas.length > 0) {
        detFotos.innerHTML = fotosValidas.map(f => `
            <div class="detalle-foto-box">
                <img src="${urlSegura(registro[f.campo])}" alt="${f.nombre}" class="detalle-foto-img">
                <div class="detalle-foto-label">${f.nombre}</div>
            </div>
        `).join('');
    } else if (registro._sinFotos) {
        // Ojo: acá SÍ hay fotos, lo que pasa es que la copia guardada en el
        // celular no las incluye. Decir "no hay fotos" sería mentir.
        detFotos.innerHTML = '<p style="color: #999;">Las fotos no se guardan en el celular. Conectate a internet para verlas.</p>';
    } else {
        detFotos.innerHTML = '<p style="color: #999;">No hay fotos registradas</p>';
    }
    
    // Mostrar la vista de detalles
    cambiarVista('view-detalle-carga');
}

function cerrarDetalleCarga() {
    registroDetalleActual = null;
    cambiarVista('view-modulo-carga');
}

// Estas tres ya tienen el registro en la mano: pasarlo a base64 para que la
// otra función lo vuelva a decodificar era trabajo al pedo, y con una carga
// con fotos era casi un mega de ida y otro de vuelta.
function abrirEdicionDesdeDetalle() {
    if (registroDetalleActual) cargarRegistroParaEditar(registroDetalleActual);
}

function generarPDFDesdeDetalle() {
    if (registroDetalleActual) generarPDFReporte(registroDetalleActual);
}

function enviarCorreoDesdeDetalle() {
    if (!registroDetalleActual) return;
    if (typeof abrirModalCorreo !== 'function') {
        alert("El módulo de correo no se cargó. Recargá la app (Ctrl+F5) e intentá de nuevo.");
        return;
    }
    abrirModalCorreo(registroDetalleActual);
}

function eliminarDesdeDetalle() {
    if (registroDetalleActual) {
        if (confirm('¿Estás seguro de que deseas eliminar este registro? Esta acción no se puede deshacer.')) {
            eliminarRegistro(registroDetalleActual);
            cerrarDetalleCarga();
        }
    }
}
// --------------------------------------------------------
function agregarPiePagina(doc) {
    const altoPagina = 297;
    const yLinea = altoPagina - 14;
    const margenX = 14;
    const anchoContenido = 182; // 196 - 14
 
    doc.setDrawColor(183, 28, 28);
    doc.setLineWidth(0.8);
    doc.line(margenX, yLinea, margenX + anchoContenido, yLinea);
 
    doc.setTextColor(183, 28, 28);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
 
    // Dividimos el ancho disponible en 3 tercios iguales y centramos cada palabra en el suyo
    const anchoTercio = anchoContenido / 3;
    const centro1 = margenX + anchoTercio * 0.5;
    const centro2 = margenX + anchoTercio * 1.5;
    const centro3 = margenX + anchoTercio * 2.5;
 
    doc.text("EXPORTADORES", centro1, yLinea - 3, { align: "center" });
    doc.text("PRODUCTORES", centro2, yLinea - 3, { align: "center" });
    doc.text("PROCESADORES", centro3, yLinea - 3, { align: "center" });
}
 
// --- 10-B. HELPERS DEL REGISTRO FOTOGRÁFICO DEL PDF ---
function agregarPaginaFotos(doc, tituloPagina, colorBanner, idCarga, fotos) {
    doc.addPage();

    // Banner superior de la página de fotos
    doc.setFillColor(...colorBanner);
    doc.rect(0, 0, 210, 18, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(tituloPagina, 14, 11.5);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`ID Carga: ${idCarga || '-'}`, 196, 11.5, { align: "right" });

    // Grilla 2x2: 2 columnas x 2 filas
    const margenX = 14;
    const anchoTotal = 182; // 196 - 14
    const gapCol = 8;
    const colWidth = (anchoTotal - gapCol) / 2;
    const barraTitulo = 8;
    const filaAltura = 118;
    const gapFila = 10;

    const posiciones = [
        { x: margenX, y: 26 },
        { x: margenX + colWidth + gapCol, y: 26 },
        { x: margenX, y: 26 + filaAltura + gapFila },
        { x: margenX + colWidth + gapCol, y: 26 + filaAltura + gapFila }
    ];

    fotos.forEach((foto, i) => {
        dibujarFotoCard(doc, posiciones[i].x, posiciones[i].y, colWidth, filaAltura, barraTitulo, foto.titulo, foto.img);
    });
}

function dibujarFotoCard(doc, x, y, w, h, altoBarra, titulo, base64Img) {
    // Barra de título oscura (igual estética al reporte de referencia)
    doc.setFillColor(58, 47, 40);
    doc.rect(x, y, w, altoBarra, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(titulo, x + w / 2, y + altoBarra / 2 + 1.5, { align: "center" });

    // Marco del cuerpo de la foto
    const bodyY = y + altoBarra;
    const bodyH = h - altoBarra;
    doc.setDrawColor(200, 200, 200);
    doc.rect(x, bodyY, w, bodyH);

    const tieneFoto = base64Img && typeof base64Img === 'string' && base64Img.length > 100;

    if (tieneFoto) {
        try {
            const imgProps = doc.getImageProperties(base64Img);
            const ratio = imgProps.width / imgProps.height;
            let drawW = w - 4;
            let drawH = drawW / ratio;
            if (drawH > bodyH - 4) {
                drawH = bodyH - 4;
                drawW = drawH * ratio;
            }
            const offsetX = x + (w - drawW) / 2;
            const offsetY = bodyY + (bodyH - drawH) / 2;
            doc.addImage(base64Img, "JPEG", offsetX, offsetY, drawW, drawH);
        } catch (imgErr) {
            console.error(`No se pudo insertar la foto "${titulo}":`, imgErr);
            dibujarSinFoto(doc, x, bodyY, w, bodyH, "Imagen dañada o no disponible");
        }
    } else {
        dibujarSinFoto(doc, x, bodyY, w, bodyH, "Sin foto cargada");
    }
}

function dibujarSinFoto(doc, x, y, w, h, mensaje) {
    doc.setTextColor(160, 160, 160);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.text(mensaje, x + w / 2, y + h / 2, { align: "center" });
}
async function obtenerImagenComoBase64(urlOBase64) {
    if (!urlOBase64 || typeof urlOBase64 !== 'string') return "";
    if (urlOBase64.indexOf("data:") === 0) return urlOBase64;
    if (urlOBase64.indexOf("http") !== 0) return "";

    try {
        const respuesta = await fetch(urlOBase64);
        const blob = await respuesta.blob();
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch (err) {
        console.error("No se pudo descargar/convertir la imagen para el PDF:", urlOBase64, err);
        return "";
    }
}
// --- 11. SINCRONIZACIÓN DE COLA OFFLINE ---
// Muestra la cola de Control de Carga separando dos cosas que antes se
// contaban juntas: lo que espera señal (normal) y lo que el servidor rechazó
// y necesita que alguien lo mire (no es normal).
function renderOfflineCount() {
    if (!db) return;
    const store = db.transaction(["controles_carga"], "readonly").objectStore("controles_carga");
    const req = store.getAll();
    req.onsuccess = function() {
        const div = document.getElementById("offline-records");
        const list = document.getElementById("records-list");
        if (!div || !list) return;

        const todos = req.result || [];
        const fallidos = todos.filter(function (r) { return r._fallido; }).length;
        const esperando = todos.length - fallidos;

        if (!todos.length) { div.classList.add("hidden"); return; }
        div.classList.remove("hidden");

        list.innerHTML = "";
        if (esperando > 0) {
            const li = document.createElement("li");
            li.textContent = "Tenés " + esperando + " reporte(s) en cola esperando señal.";
            list.appendChild(li);
        }
        if (fallidos > 0) {
            const li = document.createElement("li");
            li.className = "cola-item-fallido";
            li.textContent = fallidos + " reporte(s) no se pudieron enviar y necesitan que los revises. ";
            const boton = document.createElement("button");
            boton.type = "button";
            boton.className = "cola-link-revisar";
            boton.textContent = "Revisar";
            boton.onclick = function () { if (typeof abrirRevisionCola === "function") abrirRevisionCola(); };
            li.appendChild(boton);
            list.appendChild(li);
        }
    };
}

// La cola de Control de Carga. Toda la lógica vive en cola-sync.js: acá se
// deja el nombre de siempre porque lo llaman muchos lugares.
//
// Antes esta función recorría la cola con un cursor y volvía a llamarse SOLO
// desde el .then(). Si un registro fallaba, el .catch() no seguía y la cola
// quedaba trabada para siempre: como openCursor() arranca desde el principio,
// el registro roto bloqueaba a todos los que venían atrás, sin ningún aviso.
// Era el Hallazgo 4 de la auditoría.
function sincronizarDatosPendientes() {
    if (typeof sincronizarCola !== 'function') return;   // cola-sync.js no cargó
    sincronizarCola(colaPorStore('controles_carga'));
}

// --- INICIALIZACIÓN ---
document.addEventListener("DOMContentLoaded", () => {
    if (haySesionActiva()) {
        // Si la app se abrió desde el link de un correo de la ticketera
        // (#/ticketera), vamos directo al módulo
        if ((location.hash || '').startsWith('#/ticketera')) {
            abrirTicketera();
        } else {
            cambiarVista('view-menu-principal');
        }
    } else {
        cambiarVista('view-login');
    }
    
    document.getElementById("fecha").value = hoyLocalISO();
    
    configurarFoto("f-frente", "p-frente", "Foto_Frente");
    configurarFoto("f-culo", "p-culo", "Foto_Culo");
    configurarFoto("f-int-chasis", "p-int-chasis", "Foto_Interior_Chasis");
    configurarFoto("f-int-acop", "p-int-acop", "Foto_Interior_Acoplado");
    configurarFoto("f-proceso", "p-proceso", "Foto_Proceso_Carga");
    configurarFoto("f-etiqueta", "p-etiqueta", "Foto_Etiqueta_Bolsa");
    configurarFoto("f-cargado", "p-cargado", "Foto_Camion_Cargado");
    configurarFoto("f-balanza", "p-balanza", "Foto_Ticket_Balanza");

    updateOnlineStatus();
});