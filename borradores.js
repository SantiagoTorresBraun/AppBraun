// =============================================================================
// BORRADORES — lo que se está cargando sobrevive a que el teléfono cierre la app
// -----------------------------------------------------------------------------
// El problema (02/12/2026): en el campo, el operario está a mitad de un control
// de calidad, el teléfono se bloquea y a los minutos Android o el iPhone
// descartan la app para liberar memoria. Al desbloquear, la app arranca de cero
// en el menú principal y el control hay que cargarlo de nuevo. No es un error de
// la app: el sistema la cierra, y el formulario solo vivía en la memoria.
//
// Cómo se resuelve: cada pantalla que lo necesita se REGISTRA acá con dos
// funciones y avisa cuando algo cambia:
//
//   registrarBorrador('calidad', {
//       capturar:  () => ({ datos, adjuntos }) o null si no hay nada que guardar,
//       restaurar: (datos, adjuntos) => texto para el aviso, o false si no pudo
//   });
//   borradorCambio('calidad');   // en cada cambio del formulario
//
// El motor junta los avisos (espera BORRADOR_ESPERA_MS sin cambios), guarda en
// IndexedDB y, al ocultarse la página (bloqueo, cambio de app, cámara), guarda
// YA. Al arrancar, o al iniciar sesión, vuelve a abrir el borrador más reciente
// del usuario y lo avisa con un cartel.
//
// DECISIONES QUE NO SON DETALLE:
//
//   1. Base PROPIA ("AppBraunBorradores"), no un store más de AppBraunDB_v4.
//      Así no hay que subir la versión de la base de la cola offline (que es
//      donde vive lo que todavía no llegó al servidor) por algo accesorio.
//
//   2. Los adjuntos (fotos en base64, ~0,5-1 MB cada una) van en un store
//      aparte y se reescriben SOLO si cambiaron. Si fueran junto con los
//      datos, cada tecla escribiría 4 MB de fotos en el teléfono.
//
//   3. Hasta que se intenta recuperar, el motor no guarda ni borra nada: al
//      arrancar, la app pasa por el menú y eso no puede pisar el borrador.
//
//   4. Un solo trabajo en curso: si capturar() devuelve null (el usuario guardó,
//      canceló o salió de la pantalla), el borrador se borra. Por eso cada
//      cambio de vista avisa a todos los registrados (borradorCambioDeVista).
//
// Lo usan calidad.js y produccion.js. No depende de app.js salvo para saber
// quién tiene la sesión (obtenerSesion / haySesionActiva, de auth.js).
// =============================================================================

const BORRADOR_ESPERA_MS = 800;
// Un borrador de hace más de 3 días ya no es "lo que estaba cargando".
const BORRADOR_VIGENCIA_MS = 3 * 24 * 60 * 60 * 1000;
const BORRADOR_AVISO_MS = 7000;

const borradoresRegistrados = {};   // clave → { capturar, restaurar, pendiente, timer, ultimosAdjuntos }
let borradoresListos = false;       // ver decisión 3
let borradorRestaurando = false;
// Las escrituras van en fila: un borrado y una escritura de la misma clave
// nunca se cruzan.
let borradorCadena = Promise.resolve();

// ---------------------------------------------------------------------------
// 1. REGISTRO Y AVISOS DE CAMBIO
// ---------------------------------------------------------------------------
function registrarBorrador(clave, opciones) {
    borradoresRegistrados[clave] = {
        capturar: opciones.capturar,
        restaurar: opciones.restaurar,
        pendiente: false,
        timer: null,
        ultimosAdjuntos: null
    };
}

function borradorCambio(clave) {
    const reg = borradoresRegistrados[clave];
    if (!reg || !borradoresListos || borradorRestaurando) return;
    reg.pendiente = true;
    clearTimeout(reg.timer);
    reg.timer = setTimeout(function () { borradorVaciar(clave); }, BORRADOR_ESPERA_MS);
}

// La llama cambiarVista (app.js): salir de una pantalla también es un cambio.
function borradorCambioDeVista() {
    Object.keys(borradoresRegistrados).forEach(borradorCambio);
}

function borradorVaciar(clave) {
    const reg = borradoresRegistrados[clave];
    clearTimeout(reg.timer);
    if (!reg.pendiente) return borradorCadena;
    reg.pendiente = false;
    borradorCadena = borradorCadena
        .then(function () { return borradorEscribir(clave); })
        .catch(function (err) { console.warn('[borradores] No se pudo guardar el borrador de ' + clave + ':', err); });
    return borradorCadena;
}

// Guarda ya todo lo que esté esperando. Es lo que salva el trabajo cuando el
// teléfono se bloquea: después de este evento, la app puede no volver a correr.
function borradorGuardarYa() {
    Object.keys(borradoresRegistrados).forEach(borradorVaciar);
    return borradorCadena;
}

document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') borradorGuardarYa();
});
window.addEventListener('pagehide', borradorGuardarYa);
document.addEventListener('freeze', borradorGuardarYa);   // Chrome, antes de congelar

// ---------------------------------------------------------------------------
// 2. BASE LOCAL (IndexedDB)
// ---------------------------------------------------------------------------
let borradorDbPromesa = null;

function abrirDbBorradores() {
    if (borradorDbPromesa) return borradorDbPromesa;
    borradorDbPromesa = new Promise(function (resolve) {
        let req;
        try { req = indexedDB.open('AppBraunBorradores', 1); }
        catch (e) { resolve(null); return; }   // sin IndexedDB: la app anda igual, sin borradores
        req.onupgradeneeded = function (e) {
            const base = e.target.result;
            ['borradores', 'adjuntos'].forEach(function (nombre) {
                if (!base.objectStoreNames.contains(nombre)) base.createObjectStore(nombre, { keyPath: 'clave' });
            });
        };
        req.onsuccess = function (e) { resolve(e.target.result); };
        req.onerror = function () { resolve(null); };
    });
    return borradorDbPromesa;
}

// Corre `trabajo` dentro de una transacción y resuelve cuando quedó escrita.
function borradorTransaccion(base, modo, trabajo) {
    return new Promise(function (resolve, reject) {
        const tx = base.transaction(['borradores', 'adjuntos'], modo);
        const resultado = trabajo(tx);
        tx.oncomplete = function () { resolve(resultado && resultado.req ? resultado.req.result : undefined); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
    });
}

function emailSesionBorrador() {
    const sesion = (typeof obtenerSesion === 'function') ? obtenerSesion() : null;
    return (sesion && sesion.email) || '';
}

function mismosAdjuntos(a, b) {
    if (!a || !b) return false;
    const claves = Object.keys(b);
    if (claves.length !== Object.keys(a).length) return false;
    return claves.every(function (k) { return a[k] === b[k]; });
}

async function borradorEscribir(clave) {
    const reg = borradoresRegistrados[clave];
    if (typeof haySesionActiva === 'function' && !haySesionActiva()) {
        // La sesión venció (dura 24 h) o se cerró: no se toca nada. El borrador
        // queda como estaba y se recupera cuando el usuario vuelva a entrar.
        borradoresListos = false;
        borradorRecuperacion = null;
        return;
    }
    let foto = null;
    try { foto = reg.capturar(); }
    catch (e) { console.warn('[borradores] capturar() de ' + clave + ' falló:', e); return; }

    const base = await abrirDbBorradores();
    if (!base) return;

    if (!foto) {
        reg.ultimosAdjuntos = null;
        await borradorTransaccion(base, 'readwrite', function (tx) {
            tx.objectStore('borradores').delete(clave);
            tx.objectStore('adjuntos').delete(clave);
        });
        return;
    }

    const adjuntos = foto.adjuntos || {};
    const escribirAdjuntos = !mismosAdjuntos(reg.ultimosAdjuntos, adjuntos);
    await borradorTransaccion(base, 'readwrite', function (tx) {
        tx.objectStore('borradores').put({
            clave: clave,
            usuario: emailSesionBorrador(),
            guardado: new Date().toISOString(),
            datos: foto.datos
        });
        if (escribirAdjuntos) tx.objectStore('adjuntos').put({ clave: clave, adjuntos: adjuntos });
    });
    reg.ultimosAdjuntos = Object.assign({}, adjuntos);
}

// ---------------------------------------------------------------------------
// 3. RECUPERAR AL ARRANCAR
// ---------------------------------------------------------------------------
// Se llama al terminar de cargar la página y al iniciar sesión (app.js). Sin
// sesión no hace nada: se vuelve a intentar cuando el usuario entra.
let borradorRecuperacion = null;

function recuperarBorrador() {
    if (borradoresListos) return Promise.resolve();
    if (typeof haySesionActiva === 'function' && !haySesionActiva()) return Promise.resolve();
    if (!borradorRecuperacion) borradorRecuperacion = recuperarBorradorAhora();
    return borradorRecuperacion;
}

async function recuperarBorradorAhora() {
    let elegido = null, adjuntos = {};
    const base = await abrirDbBorradores();
    if (base) {
        try {
            const todos = await borradorTransaccion(base, 'readonly', function (tx) {
                return { req: tx.objectStore('borradores').getAll() };
            }) || [];
            const usuario = emailSesionBorrador();
            const ahora = Date.now();
            const vencidos = todos.filter(function (b) { return !(ahora - Date.parse(b.guardado) < BORRADOR_VIGENCIA_MS); });
            if (vencidos.length) {
                await borradorTransaccion(base, 'readwrite', function (tx) {
                    vencidos.forEach(function (b) {
                        tx.objectStore('borradores').delete(b.clave);
                        tx.objectStore('adjuntos').delete(b.clave);
                    });
                });
            }
            // El de OTRO usuario no se toca: es suyo y lo recupera cuando entre.
            todos.filter(function (b) {
                return vencidos.indexOf(b) === -1 && borradoresRegistrados[b.clave] && b.usuario === usuario;
            }).forEach(function (b) {
                if (!elegido || b.guardado > elegido.guardado) elegido = b;
            });
            if (elegido) {
                const reg = await borradorTransaccion(base, 'readonly', function (tx) {
                    return { req: tx.objectStore('adjuntos').get(elegido.clave) };
                });
                adjuntos = (reg && reg.adjuntos) || {};
            }
        } catch (e) {
            console.warn('[borradores] No se pudieron leer los borradores:', e);
            elegido = null;
        }
    }

    let texto = false;
    if (elegido) {
        const reg = borradoresRegistrados[elegido.clave];
        borradorRestaurando = true;
        try {
            texto = await reg.restaurar(elegido.datos, adjuntos);
            if (texto !== false) reg.ultimosAdjuntos = Object.assign({}, adjuntos);
        } catch (e) {
            console.error('[borradores] No se pudo restaurar el borrador de ' + elegido.clave + ':', e);
            texto = false;
        } finally {
            borradorRestaurando = false;
        }
    }

    borradoresListos = true;
    if (elegido) {
        // Se vuelve a guardar lo que quedó en pantalla; si no se pudo
        // restaurar, capturar() da null y el borrador inservible se borra.
        borradorCambio(elegido.clave);
        if (texto !== false) mostrarAvisoBorrador(texto, elegido.guardado);
    }
}

document.addEventListener('DOMContentLoaded', function () {
    // setTimeout: que corra DESPUÉS de los DOMContentLoaded de calidad.js y
    // produccion.js, que arman sus formularios.
    setTimeout(recuperarBorrador, 0);
});

// ---------------------------------------------------------------------------
// 4. AVISO
// ---------------------------------------------------------------------------
function mostrarAvisoBorrador(texto, guardadoIso) {
    try {
        const anterior = document.getElementById('aviso-borrador');
        if (anterior) anterior.remove();

        const caja = document.createElement('div');
        caja.id = 'aviso-borrador';
        caja.className = 'aviso-borrador';
        caja.setAttribute('role', 'status');

        const cuerpo = document.createElement('span');
        const titulo = document.createElement('b');
        titulo.textContent = 'Recuperamos lo que estabas cargando.';
        cuerpo.appendChild(titulo);
        const hora = new Date(guardadoIso);
        const detalle = [texto || '', isNaN(hora) ? '' : 'Guardado ' + hora.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })]
            .filter(Boolean).join(' · ');
        if (detalle) {
            cuerpo.appendChild(document.createElement('br'));
            cuerpo.appendChild(document.createTextNode(detalle));
        }

        const cerrar = document.createElement('button');
        cerrar.type = 'button';
        cerrar.className = 'aviso-borrador-cerrar';
        cerrar.innerHTML = '&times;';
        cerrar.setAttribute('aria-label', 'Cerrar aviso');
        cerrar.onclick = function () { caja.remove(); };

        caja.appendChild(cuerpo);
        caja.appendChild(cerrar);
        document.body.appendChild(caja);
        setTimeout(function () { caja.remove(); }, BORRADOR_AVISO_MS);
    } catch (e) {
        // Un aviso que falla no puede tumbar la recuperación.
    }
}

// ---------------------------------------------------------------------------
// 5. AYUDAS PARA LOS FORMULARIOS
// ---------------------------------------------------------------------------
// Foto de los campos de un formulario: { id: valor } y los radios marcados por
// name. Los inputs de archivo no van: las fotos viajan como adjuntos.
function camposDelFormulario(form) {
    const campos = {}, radios = {};
    if (!form) return { campos: campos, radios: radios };
    form.querySelectorAll('input[id], select[id], textarea[id]').forEach(function (el) {
        if (el.type === 'file' || el.type === 'radio') return;
        campos[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    form.querySelectorAll('input[type="radio"]:checked').forEach(function (el) {
        if (el.name) radios[el.name] = el.value;
    });
    return { campos: campos, radios: radios };
}

// La vuelta: deja cada campo como estaba. Si un desplegable no tiene la opción
// guardada (la lista cambió en el medio), se agrega para no perder el dato.
function aplicarCamposAlFormulario(form, foto) {
    if (!form || !foto) return;
    const campos = foto.campos || {}, radios = foto.radios || {};
    Object.keys(campos).forEach(function (id) {
        const el = document.getElementById(id);
        if (!el || !form.contains(el)) return;
        const valor = campos[id];
        if (el.type === 'checkbox') { el.checked = !!valor; return; }
        if (el.tagName === 'SELECT' && valor && !Array.from(el.options).some(function (o) { return o.value === valor; })) {
            if (el.dataset.enum && typeof poblarSelect === 'function') poblarSelect(el, el.dataset.enum, valor);
            else el.add(new Option(valor, valor));
        }
        el.value = valor;
    });
    Object.keys(radios).forEach(function (nombre) {
        form.querySelectorAll('input[type="radio"]').forEach(function (r) {
            if (r.name === nombre && r.value === radios[nombre]) r.checked = true;
        });
    });
}

window.registrarBorrador = registrarBorrador;
window.borradorCambio = borradorCambio;
window.borradorCambioDeVista = borradorCambioDeVista;
window.recuperarBorrador = recuperarBorrador;
