// ============================================================================
//  SERVICE WORKER - App Braun
// ----------------------------------------------------------------------------
//  Que hace: guarda una copia de la app (HTML, CSS, JS, logos y las librerias
//  de vendor/) adentro del navegador, para que la app abra aunque el celular
//  no tenga senal. Es lo que arregla el Hallazgo 3 de la auditoria.
//
//  Dos estrategias, segun el tipo de archivo:
//
//   - Archivos que NO cambian nunca (vendor/, imagenes, fuentes)
//     -> CACHE PRIMERO. Ni se molesta en pedirlos por red. Instantaneo.
//
//   - Archivos de la app que SI cambian en cada deploy (index.html, *.js, .css)
//     -> RED PRIMERO, con 3,5 segundos de paciencia. Si hay internet trae lo
//        ultimo (asi un deploy se ve al recargar, sin tener que tocar nada
//        aca). Si la red no contesta en 3,5 s o directamente falla, sirve la
//        copia guardada. Esto es a proposito: en un silo la senal no suele
//        estar "cortada", esta *lenta*, y esperar 30 s a que el navegador se
//        rinda es lo mismo que estar sin internet.
//
//  Lo que NUNCA toca:
//   - Los POST (guardar una carga, mandar un correo) pasan derecho a la red.
//   - Todo lo que sea de otro dominio (el backend de Apps Script, las fotos de
//     Drive, el login de Google) pasa derecho a la red. Cachear eso romperia
//     los datos y la sesion.
//
//  MANTENIMIENTO: si agregas o borras un archivo de RECURSOS, subile el numero
//  a VERSION. Eso tira la cache vieja y fuerza a bajar todo de nuevo.
// ============================================================================

// v45: Informes de Campo, reunión con Pablo (30/12): lotes con ubicación,
// provincia y localidad propias y contorno desde KMZ/KML (kmz.js nuevo);
// coordenadas a mano en el mapa; gira previa con antecesor y plagas; siempre
// por lote; pérdida de plantas para el rinde; frases que suma el agrónomo;
// escalas de soja y maíz; vuelve al informe abierto si el celular cerró la
// app; fotos con la cámara, texto sobre la foto y subida a Drive
// (09_informes_campo.gs). produccion-informes.js, listas.js, index.html, style.css.
// v44: Informes de Campo: sin señal el micrófono de dictado queda bloqueado
// con aviso (antes fallaba con un error genérico). Correcciones de la prueba
// en vivo del 29/12: Campaña, Cultivo y Variedad son desplegables compartidos
// (listas.js nuevo + hoja "Listas", 10_listas.gs; Variedad depende del
// Cultivo); el campo ya no pide Socio y el lote ya no pide distancia entre
// líneas (se mide en el informe). Gira previa: agua útil por lote en mm o %,
// varios puntos con ubicación; los lotes se ubican en un mapa y el campo toma
// Provincia/Localidad de Georef (datos.gob.ar); sin matrícula; el dictado ya
// no se corta en la primera pausa. Siembra: densidad por varios conteos.
// Emergencia + Etapas posteriores → Post emergencia, con la escala
// fenológica del garbanzo (libro INTA/UNC, Tabla 5.1) y, según el estadio,
// vainas/planta (R3+), granos/vaina y rinde por componentes (R5+). Secado:
// conteos de vainas y % de madurez. produccion-informes.js, index.html, style.css.
// Pedido de proceso y seguimiento (Joni): carga parcial por acumulado (la app
// resta lo ya cargado), no se cierra el proceso si el avance no da 100 %,
// fecha de cierre elegible, Cliente (lista compartida) y Silos en el pedido,
// PDF con el Contrato FM arriba y "Calibres y merma solicitados".
// seguimiento-proceso.js, pedido-proceso.js, listas.js.
// v43: búsqueda rápida de Contratos (reclamo de Carla): un número corto se
// busca como número de contrato; "102" traía todo porque las CP empiezan 1023.
// v42: descargas y patentes en Materia Prima (pedido de Carla y Lucas): en MP
// se cargan Kg Descarga y Diferencia por carta de porte, cada CP lleva su
// patente chasis (columna "Patente Chasis" en Contrato Comercial, por nombre),
// y Contratos suma filtro MP/PT y columnas Tipo y Patente (app.js, index.html,
// agente.js, novedades.js; 01_backend_principal.gs).
// v41: correcciones de Joni al Pedido de Proceso y al Seguimiento: % sobre lo
// procesado (PT + descartes), calibres del pedido con TD máx. y observación y
// alerta contra los controles, calibres no pedidos en la carga parcial y
// estimado en kg al terminar (pedido-proceso.js, seguimiento-proceso.js,
// correo.js, index.html, diseno.css, novedades.js; 08_pedido_proceso.gs).
// v40: Informes de Campo por carpetas Contrato → Campo → Informes, etapas
// del agrónomo y Pablo en Responsable (produccion-informes.js, index.html,
// style.css, app.js, novedades.js).
// v39: borradores (borradores.js nuevo; calidad.js, produccion.js, app.js,
// index.html, diseno.css, novedades.js): si el teléfono cierra la app con un
// control de Calidad o un muestreo a medio cargar, al volver se reabre tal cual.
// v34: fecha local por defecto, decimales en Informes, margen al editar
// Calidad, ceros en Informes; si el sitio responde con error se usa la copia.
// v33: el asistente es un gaucho (gaucho.svg) en el botón y en el chat
// (index.html, diseno.css, agente.js).
// v32: módulos con el estilo nuevo (franja roja lisa, filtros y carpetas de
// Calidad; diseno.css y novedades.js).
// v31: nueva imagen (diseno.css, fuente Inter en vendor/inter, logo sin
// fondo), campanita de novedades (novedades.js) y la versión nueva se aplica
// sola en la pantalla de login (offline.js).
// v30: sin sesión la app no le pide nada al servidor (antes leía y mandaba la
// cola desde la pantalla de login, sin token), y al entrar baja todo y sube lo
// pendiente (app.js y cola-sync.js). Preparación para ACCESO_MODO "exigir".
// v29: pérdidas silenciosas de la sincronización: una edición sobre un alta
// sin confirmar viaja como edición (app.js, calidad.js, cola-sync.js),
// Producción solo marca sincronizado lo confirmado (produccion*.js), editar
// Calidad no borra el PDF de AppSheet, y urlSegura rechaza "//otro-sitio".
// v26: seguridad (AUDITORIA_2026-10-30.md): token de sesión en cada pedido,
// la primera contraseña con código por correo y escape contra XSS (app.js,
// auth.js, agente.js, calidad.js, correo.js, orden-carga.js, produccion*.js).
// v25: la Orden de Carga se manda por correo como el reporte de Transporte
// (correo.js, orden-carga.js e index.html).
// v24: enganche Orden de Carga → Control de Transporte (app.js, orden-carga.js,
// index.html y style.css) y aviso de peso de la CP con margen del 1 %.
// v23: Control de Transporte: la edición de una carga ya subida entra a la
// cola (antes se perdía sin señal) y la confirmada no desaparece de la lista
// (app.js y cola-sync.js cambiaron).
// v22: la cola ya no borra del celular lo que el servidor no confirmó, las
// ediciones de Calidad sin señal entran a la cola y el control no desaparece
// de la lista al subir (app.js, cola-sync.js y calidad.js cambiaron).
// v21: Reporte de Calidad (calidad.js e index.html): sin "Muestra analizada",
// Fecha AC arriba, logo centrado, Olor y muestra obligada a cerrar en 100%.
// v15: sugerencias en la Orden de Carga (index.html y orden-carga.js).
// v14: el PDF de la Orden de Carga (orden-carga.js cambio).
// v13: la Orden de Carga se guarda en el Sheet (app.js, cola-sync.js y
// orden-carga.js cambiaron).
// v12: Orden de Carga con historial y guardado, como Control de Transporte.
// v11: modulo de Orden de Carga (orden-carga.js nuevo, index.html y style.css
// cambiaron) y renombre de Control de Carga a Control de Transporte.
// v10: registro de consultas al agente (agente.js + style.css cambiaron).
// Los dos se sirven CACHE PRIMERO: sin subir este numero, el navegador sigue
// usando los archivos viejos y el registro no se activa nunca.
const VERSION = 'v45';
const CACHE = 'braun-' + VERSION;

// Cuanto esperamos a la red antes de servir la copia guardada.
const TIEMPO_ESPERA_RED = 3500;

// Todo lo que la app necesita para arrancar sin internet.
// Las rutas son relativas al sw.js a proposito: la app vive en
// santiagotorresbraun.github.io/AppBraun/ (un subdirectorio, no la raiz).
const RECURSOS = [
    './',
    './index.html',
    './style.css',
    './diseno.css',
    './manifest.json',

    './offline.js',
    './render-historial.js',
    './historial-local.js',
    './cola-sync.js',
    './auth.js',
    './app.js',
    './borradores.js',
    './novedades.js',
    './orden-carga.js',
    './correo.js',
    './calidad.js',
    './pedido-proceso.js',
    './seguimiento-proceso.js',
    './respaldo-aviso.js',
    './visor-fotos.js',
    './produccion.js',
    './listas.js',
    './kmz.js',
    './produccion-informes.js',

    // Leaflet: el mapa del modulo de Muestreo. La LIBRERIA se cachea (la app
    // abre sin internet); los TILES no, porque son de otro dominio y cachear
    // fotos satelitales llenaria el celular. Sin señal, el mapa se cae al
    // scatter en canvas, que no necesita nada.
    './vendor/leaflet/leaflet.js',
    './vendor/leaflet/leaflet.css',
    './vendor/leaflet/images/marker-icon.png',
    './vendor/leaflet/images/marker-icon-2x.png',
    './vendor/leaflet/images/marker-shadow.png',
    './vendor/leaflet/images/layers.png',
    './vendor/leaflet/images/layers-2x.png',
    './agente.js',

    './logo-braun.png',
    './gaucho.svg',
    './logo-senasa.png',
    './fondo-login.jpg',

    './vendor/jspdf.umd.min.js',
    './vendor/fontawesome/css/all.min.css',
    './vendor/fontawesome/webfonts/fa-solid-900.woff2',
    './vendor/fontawesome/webfonts/fa-brands-400.woff2',
    './vendor/fontawesome/webfonts/fa-regular-400.woff2',
    './vendor/fontawesome/webfonts/fa-v4compatibility.woff2',
    './vendor/inter/inter-latin-wght-normal.woff2',
    './vendor/inter/inter-latin-ext-wght-normal.woff2'
];

// ---------------------------------------------------------------------------
// INSTALACION: bajar y guardar todo
// ---------------------------------------------------------------------------
// OJO: aca NO se usa cache.addAll(). addAll es todo-o-nada: si UN archivo de la
// lista da 404, tira todo abajo y el Service Worker no se instala nunca, en
// silencio. Se guarda uno por uno para que un archivo que falta no deje a la
// app entera sin modo offline.
self.addEventListener('install', evento => {
    evento.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        const fallaron = [];

        await Promise.all(RECURSOS.map(async ruta => {
            try {
                // cache:'reload' evita guardar una version vieja que el
                // navegador ya tuviera dando vueltas en su cache HTTP.
                const resp = await fetch(new Request(ruta, { cache: 'reload' }));
                if (!resp || !resp.ok) throw new Error('HTTP ' + (resp && resp.status));
                await cache.put(ruta, resp);
            } catch (e) {
                fallaron.push(ruta + ' (' + e.message + ')');
            }
        }));

        if (fallaron.length) {
            console.warn('[SW] No se pudieron guardar ' + fallaron.length + ' archivo(s):', fallaron);
        } else {
            console.log('[SW] ' + RECURSOS.length + ' archivos guardados. La app abre sin senal.');
        }

        // Que la version nueva tome el control sin esperar a que se cierren
        // todas las pestanas.
        await self.skipWaiting();
    })());
});

// ---------------------------------------------------------------------------
// ACTIVACION: borrar las caches de versiones anteriores
// ---------------------------------------------------------------------------
self.addEventListener('activate', evento => {
    evento.waitUntil((async () => {
        const nombres = await caches.keys();
        await Promise.all(
            nombres
                .filter(n => n.indexOf('braun-') === 0 && n !== CACHE)
                .map(n => caches.delete(n))
        );
        await self.clients.claim();
        console.log('[SW] Activo (' + CACHE + ')');
    })());
});

// ---------------------------------------------------------------------------
// FETCH: cada pedido que hace la app pasa por aca
// ---------------------------------------------------------------------------
self.addEventListener('fetch', evento => {
    const pedido = evento.request;

    // Guardar una carga, mandar un correo, consultarle al agente: todo eso es
    // POST y tiene que ir a la red si o si. Nunca se cachea.
    if (pedido.method !== 'GET') return;

    let url;
    try { url = new URL(pedido.url); } catch (e) { return; }

    // Backend de Apps Script, fotos de Drive, login de Google, la API de Groq:
    // otro dominio, pasa derecho. Cachear esto romperia datos y sesiones.
    if (url.origin !== self.location.origin) return;

    // Pedidos parciales de video/audio: mejor no meterse.
    if (pedido.headers.has('range')) return;

    if (esInmutable(url.pathname)) {
        evento.respondWith(cachePrimero(pedido, evento));
    } else {
        evento.respondWith(redPrimero(pedido, evento));
    }
});

// Archivos que no cambian: librerias de vendor/, imagenes y fuentes.
function esInmutable(ruta) {
    if (ruta.indexOf('/vendor/') !== -1) return true;
    return /\.(png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot)$/i.test(ruta);
}

// Guarda en la cache SIN que el navegador pueda matar al worker a mitad de
// camino. Sin el waitUntil, la escritura es "la mando y me olvido": el worker
// se puede apagar apenas responde y la copia nunca queda guardada.
function guardarEnCache(evento, pedido, resp) {
    const tarea = caches.open(CACHE)
        .then(cache => cache.put(pedido, resp))
        .catch(() => { });
    try { evento.waitUntil(tarea); } catch (e) { /* el evento ya se cerro */ }
    return tarea;
}

// ---------------------------------------------------------------------------
// Estrategia 1: CACHE PRIMERO
// ---------------------------------------------------------------------------
async function cachePrimero(pedido, evento) {
    const guardado = await caches.match(pedido, { ignoreSearch: true });
    if (guardado) return guardado;

    try {
        const resp = await fetch(pedido);
        if (resp && resp.ok) guardarEnCache(evento, pedido, resp.clone());
        return resp;
    } catch (e) {
        return respuestaSinRed(pedido);
    }
}

// ---------------------------------------------------------------------------
// Estrategia 2: RED PRIMERO, con limite de paciencia
// ---------------------------------------------------------------------------
async function redPrimero(pedido, evento) {
    return new Promise(resolve => {
        let yaRespondimos = false;
        const responder = r => {
            if (!yaRespondimos) { yaRespondimos = true; resolve(r); }
        };

        // Plan B: si la red tarda mas de TIEMPO_ESPERA_RED y tenemos copia,
        // se sirve la copia. La red sigue corriendo por atras y, cuando
        // llegue, igual actualiza la cache para la proxima vez.
        const reloj = setTimeout(async () => {
            const guardado = await caches.match(pedido, { ignoreSearch: true });
            if (guardado) responder(guardado);
        }, TIEMPO_ESPERA_RED);

        fetch(pedido).then(async resp => {
            clearTimeout(reloj);
            if (resp && resp.ok && resp.type === 'basic') {
                await guardarEnCache(evento, pedido, resp.clone());
            }
            // GitHub Pages caído o un archivo que no está (404/5xx): mejor la
            // copia guardada que una página de error (P3-09 de la auditoría).
            if (resp && !resp.ok && resp.type === 'basic') {
                const guardado = await caches.match(pedido, { ignoreSearch: true });
                if (guardado) { responder(guardado); return; }
            }
            responder(await sinRedireccion(resp, pedido));
        }).catch(async () => {
            clearTimeout(reloj);
            const guardado = await caches.match(pedido, { ignoreSearch: true });
            responder(guardado || await respuestaSinRed(pedido));
        });
    });
}

// Una respuesta redirigida no se le puede devolver a una navegacion: el
// navegador la rechaza con un error raro. Se la vuelve a armar sin la marca.
async function sinRedireccion(resp, pedido) {
    if (!resp || !resp.redirected || pedido.mode !== 'navigate') return resp;
    const cuerpo = await resp.blob();
    return new Response(cuerpo, {
        status: resp.status,
        statusText: resp.statusText,
        headers: resp.headers
    });
}

// ---------------------------------------------------------------------------
// Ultimo recurso: no hay red y tampoco hay copia guardada
// ---------------------------------------------------------------------------
async function respuestaSinRed(pedido) {
    // Si lo que se pidio es una pagina, se devuelve la app igual. Asi el
    // operario ve la app y no la pantalla de dinosaurio del navegador.
    if (pedido.mode === 'navigate') {
        const app = await caches.match('./index.html', { ignoreSearch: true });
        if (app) return app;
    }
    return new Response('Sin conexion y sin copia guardada de este recurso.', {
        status: 503,
        statusText: 'Sin conexion',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
}

// ---------------------------------------------------------------------------
// Mensajes desde la app (offline.js)
// ---------------------------------------------------------------------------
self.addEventListener('message', evento => {
    const dato = evento.data || {};

    if (dato.tipo === 'ACTUALIZAR_YA') {
        self.skipWaiting();
    }

    if (dato.tipo === 'VERSION') {
        evento.source && evento.source.postMessage({ tipo: 'VERSION', version: CACHE });
    }

    // Valvula de escape para soporte: borra todo y vuelve a bajar.
    if (dato.tipo === 'BORRAR_CACHE') {
        evento.waitUntil((async () => {
            const nombres = await caches.keys();
            await Promise.all(nombres.map(n => caches.delete(n)));
            evento.source && evento.source.postMessage({ tipo: 'CACHE_BORRADA' });
        })());
    }
});
