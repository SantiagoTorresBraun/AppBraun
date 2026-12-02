// ============================================================================
//  PRUEBAS DE LOS BORRADORES  (borradores.js)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_borradores.js     (desde esta carpeta)
//
//  Por que existe: el 02/12/2026 se reportó que, en el campo, el teléfono se
//  bloquea a mitad de un control de calidad, el sistema cierra la app y al
//  volver el control está perdido. Acá se carga el borradores.js REAL con un
//  IndexedDB falso y se recorre cada situación: que se guarde, que se
//  recupere el correcto, que se borre cuando corresponde y que nunca se pise
//  un borrador por arrancar la app o por una sesión vencida.
//
//  NO es parte de la app: no va en el service worker ni lo carga index.html.
// ============================================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = __dirname;

let pasadas = 0, fallas = 0;
function ok(cond, texto) {
  if (cond) { pasadas++; console.log('  ✔ ' + texto); }
  else { fallas++; console.log('  ✘ ' + texto); }
}
const espera = ms => new Promise(r => setTimeout(r, ms));

// --- IndexedDB falso (lo que usa borradores.js) ---------------------------
// Guarda en `bases[nombre][store][clave]` y cuenta las escrituras por store.
function crearIndexedDB() {
  const bases = {};
  const escrituras = {};
  const copia = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  function abrirBase(nombre) {
    const stores = bases[nombre];
    return {
      objectStoreNames: { contains: n => !!stores[n] },
      createObjectStore: n => { stores[n] = stores[n] || {}; },
      transaction: () => {
        const tx = { error: null };
        const pedidos = [];
        const pedido = fn => { const req = {}; pedidos.push(() => { req.result = fn(); }); return req; };
        tx.objectStore = n => ({
          put: item => pedido(() => { stores[n][item.clave] = copia(item); escrituras[n] = (escrituras[n] || 0) + 1; }),
          delete: k => pedido(() => { delete stores[n][k]; }),
          get: k => pedido(() => copia(stores[n][k])),
          getAll: () => pedido(() => Object.values(stores[n]).map(copia))
        });
        setTimeout(() => { pedidos.forEach(p => p()); tx.oncomplete && tx.oncomplete(); }, 0);
        return tx;
      }
    };
  }
  return {
    bases, escrituras,
    open(nombre) {
      const req = {};
      setTimeout(() => {
        const nueva = !bases[nombre];
        if (nueva) bases[nombre] = {};
        const base = abrirBase(nombre);
        if (nueva && req.onupgradeneeded) req.onupgradeneeded({ target: { result: base } });
        req.onsuccess && req.onsuccess({ target: { result: base } });
      }, 0);
      return req;
    }
  };
}

// --- Una "página" con el borradores.js real --------------------------------
// Cada llamada es una app recién abierta: mismo IndexedDB (el del teléfono),
// memoria nueva. Así se simula que el sistema cerró la app y se volvió a abrir.
function abrirApp(idb, sesion) {
  const oyentes = {};
  const avisos = [];
  const c = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, Promise, JSON, Object, Array, Date, Math,
    indexedDB: idb,
    sesion: sesion,
    obtenerSesion: () => c.sesion,
    haySesionActiva: () => !!c.sesion,
    document: {
      visibilityState: 'visible',
      addEventListener: (ev, fn) => { (oyentes[ev] = oyentes[ev] || []).push(fn); },
      getElementById: () => null
    },
    window: { addEventListener: (ev, fn) => { (oyentes[ev] = oyentes[ev] || []).push(fn); } }
  };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'borradores.js'), 'utf8'), c);
  // El aviso toca el DOM: acá solo se anota qué dijo.
  vm.runInContext('mostrarAvisoBorrador = function (texto) { avisosMostrados.push(texto); };', Object.assign(c, { avisosMostrados: avisos }));
  c.avisos = avisos;
  c.disparar = ev => (oyentes[ev] || []).forEach(fn => fn());
  c.ejecutar = codigo => vm.runInContext(codigo, c);
  return c;
}

// Un módulo de prueba: lo que "hay en pantalla" es `pantalla`.
function registrarModulo(app, clave, opciones) {
  const mod = Object.assign({ pantalla: null, restaurados: [], resultado: 'Control de prueba' }, opciones || {});
  app.registrarBorrador(clave, {
    capturar: () => mod.pantalla ? JSON.parse(JSON.stringify(mod.pantalla)) : null,
    restaurar: (datos, adjuntos) => { mod.restaurados.push({ datos, adjuntos }); mod.pantalla = { datos, adjuntos }; return mod.resultado; }
  });
  return mod;
}

const USUARIO = { email: 'operario@braunrelacionescomerciales.com.ar' };
const OTRO = { email: 'otro@braunrelacionescomerciales.com.ar' };
const FOTO = 'data:image/jpeg;base64,' + 'A'.repeat(2000);

(async function () {
  console.log('\n1. Mientras no se intentó recuperar, no se guarda ni se borra nada');
  {
    const idb = crearIndexedDB();
    const app = abrirApp(idb, USUARIO);
    const cal = registrarModulo(app, 'calidad');
    cal.pantalla = { datos: { kg: '100' }, adjuntos: {} };
    app.borradorCambio('calidad');
    await app.ejecutar('borradorGuardarYa()');
    ok(!idb.bases.AppBraunBorradores, 'no se abrió ni escribió la base');
  }

  console.log('\n2. Se guarda al bloquear el teléfono y se recupera al volver a abrir');
  const idb = crearIndexedDB();
  {
    const app = abrirApp(idb, USUARIO);
    const cal = registrarModulo(app, 'calidad');
    await app.recuperarBorrador();
    cal.pantalla = { datos: { grano: 'GARBANZO', kg: '1.250' }, adjuntos: { 'imagen 1': FOTO, 'imagen 2': '' } };
    app.borradorCambio('calidad');
    app.document.visibilityState = 'hidden';
    app.disparar('visibilitychange');          // pantalla bloqueada: se guarda YA, sin esperar
    await app.ejecutar('borradorCadena');
    const guardado = idb.bases.AppBraunBorradores.borradores.calidad;
    ok(guardado && guardado.datos.kg === '1.250' && guardado.usuario === USUARIO.email, 'el borrador quedó en el teléfono con el usuario');
    ok(idb.bases.AppBraunBorradores.adjuntos.calidad.adjuntos['imagen 1'] === FOTO, 'la foto quedó guardada aparte');
  }
  {
    const app = abrirApp(idb, USUARIO);         // el sistema cerró la app; se vuelve a abrir
    const cal = registrarModulo(app, 'calidad');
    await app.recuperarBorrador();
    ok(cal.restaurados.length === 1 && cal.restaurados[0].datos.kg === '1.250', 'se restauró lo que estaba cargando');
    ok(cal.restaurados[0].adjuntos['imagen 1'] === FOTO, 'con la foto');
    ok(app.avisos.length === 1 && app.avisos[0] === 'Control de prueba', 'se mostró el aviso');
  }

  console.log('\n3. Escribir en el formulario no reescribe las fotos');
  {
    const app = abrirApp(idb, USUARIO);
    const cal = registrarModulo(app, 'calidad');
    await app.recuperarBorrador();
    await app.ejecutar('borradorCadena');
    await espera(900);                           // el re-guardado de después de recuperar
    const antes = idb.escrituras.adjuntos || 0;
    cal.pantalla.datos.kg = '2.000';
    app.borradorCambio('calidad');
    await espera(900);                           // pasa BORRADOR_ESPERA_MS
    await app.ejecutar('borradorCadena');
    ok(idb.bases.AppBraunBorradores.borradores.calidad.datos.kg === '2.000', 'el cambio se guardó solo, sin bloquear el teléfono');
    ok((idb.escrituras.adjuntos || 0) === antes, 'las fotos no se volvieron a escribir');
    cal.pantalla.adjuntos['imagen 2'] = FOTO;
    app.borradorCambio('calidad');
    await app.ejecutar('borradorGuardarYa()');
    ok(idb.escrituras.adjuntos === antes + 1, 'una foto nueva sí se escribe');
  }

  console.log('\n4. Guardar o cancelar el control borra el borrador');
  {
    const app = abrirApp(idb, USUARIO);
    const cal = registrarModulo(app, 'calidad');
    await app.recuperarBorrador();
    cal.pantalla = null;                         // formulario vacío
    app.borradorCambio('calidad');
    await app.ejecutar('borradorGuardarYa()');
    ok(!idb.bases.AppBraunBorradores.borradores.calidad && !idb.bases.AppBraunBorradores.adjuntos.calidad, 'no queda nada');
    const otra = abrirApp(idb, USUARIO);
    const cal2 = registrarModulo(otra, 'calidad');
    await otra.recuperarBorrador();
    ok(cal2.restaurados.length === 0 && otra.avisos.length === 0, 'al volver a abrir no se recupera nada ni hay aviso');
  }

  console.log('\n5. Sesión vencida: no se toca el borrador y se recupera al volver a entrar');
  {
    const idb5 = crearIndexedDB();
    const app = abrirApp(idb5, USUARIO);
    const cal = registrarModulo(app, 'calidad');
    await app.recuperarBorrador();
    cal.pantalla = { datos: { kg: '500' }, adjuntos: {} };
    app.borradorCambio('calidad');
    await app.ejecutar('borradorGuardarYa()');
    app.sesion = null;                           // venció la sesión: la app va al login
    cal.pantalla = null;                         // y el formulario ya no se ve
    app.borradorCambio('calidad');
    await app.ejecutar('borradorGuardarYa()');
    ok(idb5.bases.AppBraunBorradores.borradores.calidad.datos.kg === '500', 'pasar por el login no borró el borrador');
    app.sesion = USUARIO;                        // vuelve a entrar
    await app.recuperarBorrador();
    ok(cal.restaurados.length === 1 && cal.restaurados[0].datos.kg === '500', 'al iniciar sesión se recupera');

    const fria = abrirApp(idb5, null);            // app recién abierta, con la sesión vencida
    const calF = registrarModulo(fria, 'calidad');
    await fria.recuperarBorrador();
    ok(calF.restaurados.length === 0, 'sin sesión no se recupera (está el login)');
    fria.sesion = USUARIO;
    await fria.recuperarBorrador();
    ok(calF.restaurados.length === 1, 'después de iniciar sesión sí');
  }

  console.log('\n6. El de otro usuario no se recupera ni se borra');
  {
    const idb6 = crearIndexedDB();
    const a = abrirApp(idb6, OTRO);
    const calA = registrarModulo(a, 'calidad');
    await a.recuperarBorrador();
    calA.pantalla = { datos: { kg: '7' }, adjuntos: {} };
    a.borradorCambio('calidad');
    await a.ejecutar('borradorGuardarYa()');
    const b = abrirApp(idb6, USUARIO);
    const calB = registrarModulo(b, 'calidad');
    await b.recuperarBorrador();
    ok(calB.restaurados.length === 0, 'no se le abre el control de otro');
    ok(idb6.bases.AppBraunBorradores.borradores.calidad.usuario === OTRO.email, 'y queda guardado para su dueño');
  }

  console.log('\n7. Se recupera el más reciente; los vencidos se borran');
  {
    const idb7 = crearIndexedDB();
    const a = abrirApp(idb7, USUARIO);
    registrarModulo(a, 'calidad'); registrarModulo(a, 'muestreo');
    await a.recuperarBorrador();               // crea la base
    await a.ejecutar('borradorCadena');
    const st = idb7.bases.AppBraunBorradores;
    const hace = h => new Date(Date.now() - h * 3600000).toISOString();
    st.borradores.calidad = { clave: 'calidad', usuario: USUARIO.email, guardado: hace(2), datos: { cual: 'calidad' } };
    st.borradores.muestreo = { clave: 'muestreo', usuario: USUARIO.email, guardado: hace(1), datos: { cual: 'muestreo' } };
    st.borradores.viejo = { clave: 'viejo', usuario: USUARIO.email, guardado: hace(24 * 4), datos: {} };
    const b = abrirApp(idb7, USUARIO);
    const cal = registrarModulo(b, 'calidad');
    const mue = registrarModulo(b, 'muestreo');
    await b.recuperarBorrador();
    ok(mue.restaurados.length === 1 && cal.restaurados.length === 0, 'se abre el último que se estaba cargando');
    ok(!st.borradores.viejo, 'el de hace 4 días se borró');
  }

  console.log('\n8. Si no se puede restaurar, el borrador inservible se borra y no hay aviso');
  {
    const idb8 = crearIndexedDB();
    const a = abrirApp(idb8, USUARIO);
    const m = registrarModulo(a, 'muestreo');
    await a.recuperarBorrador();
    m.pantalla = { datos: { pantalla: 'activo' }, adjuntos: {} };
    a.borradorCambio('muestreo');
    await a.ejecutar('borradorGuardarYa()');
    const b = abrirApp(idb8, USUARIO);
    const m2 = registrarModulo(b, 'muestreo', { resultado: false });
    m2.pantalla = null;
    b.registrarBorrador('muestreo', {
      capturar: () => null,                      // no quedó nada en pantalla
      restaurar: () => false                     // el muestreo ya no existe en el teléfono
    });
    await b.recuperarBorrador();
    await espera(900);
    await b.ejecutar('borradorCadena');
    ok(b.avisos.length === 0, 'no se avisa nada');
    ok(!idb8.bases.AppBraunBorradores.borradores.muestreo, 'el borrador se borró');
  }

  console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
  process.exit(fallas ? 1 : 0);
})();
