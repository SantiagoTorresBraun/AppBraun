// ============================================================================
//  PRUEBAS DE LISTAS COMPARTIDAS  (10_listas.gs + listas.js)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_listas.js     (desde esta carpeta)
//
//  Backend: agregar opciones a la hoja "Listas" sin duplicar y leerlas.
//  Frontend: opciones de fábrica + las agregadas, listas dependientes
//  (variedades por cultivo), agregar sin señal y subir al volver.
//
//  NO toca el Sheet de verdad ni la red. NO es parte de la app.
// ============================================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = __dirname;

class Hoja {
  constructor(nombre) { this.nombre = nombre; this.filas = []; this.maxFilas = 1000; }
  getLastRow() { return this.filas.length; }
  getLastColumn() { return this.filas.length ? this.filas[0].length : 0; }
  getMaxRows() { return this.maxFilas; }
  insertRowsAfter(_, n) { this.maxFilas += n; }
  setFrozenRows() { }
  deleteRow(n) { this.filas.splice(n - 1, 1); }
  getDataRange() {
    const h = this;
    const vals = () => h.filas.map(r => r.map(v => String(v === undefined ? '' : v)));
    return { getDisplayValues: vals, getValues: vals };
  }
  getRange(fila, col, nFilas, nCols) {
    const h = this;
    return {
      setNumberFormat: () => { },
      getDisplayValues: () => {
        const out = [];
        for (let i = fila - 1; i < fila - 1 + (nFilas || 1); i++) {
          const r = h.filas[i] || [];
          out.push(r.slice(col - 1, col - 1 + (nCols || r.length)).map(v => String(v === undefined ? '' : v)));
        }
        return out;
      },
      setValues: (valores) => {
        valores.forEach((fv, i) => {
          const r = h.filas[fila - 1 + i] || (h.filas[fila - 1 + i] = []);
          fv.forEach((v, j) => { r[col - 1 + j] = v; });
        });
      }
    };
  }
}

const HOJAS = {};
global.SpreadsheetApp = {
  getActiveSpreadsheet: () => ({
    getSheetByName: n => HOJAS[n] || null,
    insertSheet: n => (HOJAS[n] = new Hoja(n))
  })
};
global.Utilities = { formatDate: () => '2026-12-02 10:00' };
global.Session = { getScriptTimeZone: () => 'UTC' };
global.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => { } }) };
global.Logger = { log: () => { } };
global.ContentService = {
  MimeType: { JSON: 'json' },
  createTextOutput: t => ({ _t: t, setMimeType: function () { return this; } })
};

// Helpers reales de los otros .gs (en Apps Script todo comparte el ámbito)
function cargarFuncion(archivo, nombre) {
  const gs = fs.readFileSync(path.join(RAIZ, archivo), 'utf8');
  const ini = gs.indexOf('function ' + nombre + '(');
  if (ini === -1) throw new Error('No encontré ' + nombre + ' en ' + archivo);
  eval(gs.slice(ini, gs.indexOf('\n}', ini) + 2).replace('function ' + nombre, 'global.' + nombre + ' = function'));
}
['celdaSegura', 'filaSegura', 'buscarFilaPorId', 'borrarFilasPorColumna', 'respuestaOk', 'respuestaJsonCalidad']
  .forEach(n => cargarFuncion('01_backend_principal.gs', n));
cargarFuncion('05_orden_carga.gs', 'indicePorNombre');
cargarFuncion('08_pedido_proceso.gs', 'obtenerHojaTexto');
cargarFuncion('08_pedido_proceso.gs', 'agregarFilaTexto');

eval(fs.readFileSync(path.join(RAIZ, '09_informes_campo.gs'), 'utf8'));
eval(fs.readFileSync(path.join(RAIZ, '10_listas.gs'), 'utf8'));

let fallas = 0, pasadas = 0;
function ok(cond, texto) {
  if (cond) { pasadas++; console.log('  ✔ ' + texto); }
  else { fallas++; console.log('  ✘ ' + texto); }
}
const r = salida => JSON.parse(salida._t);

(async function () {
// ============================================================================
console.log('\n1. Backend: hoja "Listas"');
ok(r(leerListas()).opciones.length === 0, 'sin hoja devuelve la lista vacía');
ok(!HOJAS['Listas'], 'leer no crea la hoja');
ok(r(agregarOpcionLista({ Lista: 'variedad', Padre: 'Garbanzo', Valor: ' Felipe ', usuario_registro: 'pablo' })).status === 'success', 'agrega una variedad');
ok(r(agregarOpcionLista({ Lista: 'variedad', Padre: 'garbanzo', Valor: 'FELIPE' })).status === 'success', 'repetirla con otras mayúsculas contesta ok');
ok(HOJAS['Listas'].filas.length === 2, '...pero no la duplica');
agregarOpcionLista({ Lista: 'variedad', Padre: 'Poroto Mung', Valor: 'Felipe' });
ok(HOJAS['Listas'].filas.length === 3, 'el mismo nombre con otro padre es otra opción');
ok(r(agregarOpcionLista({ Lista: 'variedad', Valor: '' })).status === 'error', 'sin valor: error');
ok(r(agregarOpcionLista({ Valor: 'X' })).status === 'error', 'sin lista: error');
ok(r(agregarOpcionLista({ Lista: 'cultivo', Valor: 'x'.repeat(61) })).status === 'error', 'más de 60 letras: error');
const leidas = r(leerListas()).opciones;
ok(leidas.length === 2 && leidas[0].Valor === 'Felipe' && leidas[0].Padre === 'Garbanzo', 'lee Lista, Padre y Valor limpios');
ok(leidas[0].usuario_registro === undefined, 'no devuelve quién la cargó');

// ============================================================================
console.log('\n2. Frontend: listas.js');
const almacen = {};
const enviados = [];
let respuestaServidor = () => ({ confirmado: true });
const ctx = {
  console: { log() {}, warn() {}, error() {} },
  localStorage: { getItem: k => (k in almacen ? almacen[k] : null), setItem: (k, v) => { almacen[k] = String(v); } },
  navigator: { onLine: false },
  window: { addEventListener() {} },
  enviarAlBackend: async p => { enviados.push(p); return respuestaServidor(p); },
  WEB_APP_URL: 'https://falso', urlBackend: a => 'https://falso?action=' + a,
  fetch: async () => ({ json: async () => ({ opciones: [{ Lista: 'variedad', Padre: 'Garbanzo', Valor: 'Felipe' }, { Lista: 'campania', Padre: '', Valor: '25-26' }] }) }),
  prompt: () => null,
  JSON, Object, Array, String, Promise, Math
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'listas.js'), 'utf8'), ctx);
const run = c => vm.runInContext(c, ctx);
const pendientes = () => JSON.parse(almacen.braun_listas_v1).pendientes.length;

ok(run("opcionesLista('variedad', 'Garbanzo')").join('|') === 'Norteño|Kiara|Kabuli', 'de fábrica: las variedades de garbanzo');
ok(run("opcionesLista('variedad', 'Poroto Mung')").length === 0, 'otro cultivo no ve las variedades de garbanzo');
ok(run("opcionesLista('campania')").join('|') === '27-28|26-27', 'campañas de la más nueva a la más vieja');

ok(run("agregarOpcionLista('variedad', ' Blanco Sel ', 'Garbanzo')") === 'Blanco Sel', 'agrega sin señal');
ok(run("opcionesLista('variedad', 'Garbanzo')").includes('Blanco Sel'), '...y aparece enseguida en la lista');
ok(enviados.length === 0, '...sin intentar mandarla');
ok(run("agregarOpcionLista('variedad', 'norteño', 'Garbanzo')") === 'Norteño', 'una que ya está devuelve la existente');
ok(pendientes() === 1, '...y no queda pendiente');

ctx.navigator.onLine = true;
await run('sincronizarListas()');
ok(enviados.length === 1 && enviados[0]._accion === 'agregar_opcion_lista' && enviados[0].Padre === 'Garbanzo', 'con señal sube la pendiente');
ok(pendientes() === 0, '...y deja de estar pendiente');
ok(run("opcionesLista('variedad', 'Garbanzo')").includes('Blanco Sel'), '...sin desaparecer de la lista');

respuestaServidor = () => ({ confirmado: false, sinConfirmar: true });
run("agregarOpcionLista('cultivo', 'Lenteja')");
await run('sincronizarListas()');
ok(pendientes() === 1, 'si el servidor no confirma, queda pendiente para reintentar');
await run('cargarListasDesdeGoogle()');
ok(run("opcionesLista('variedad', 'Garbanzo')").includes('Felipe'), 'trae las que agregaron otros');
ok(run("opcionesLista('cultivo')").includes('Lenteja'), 'leer del servidor no borra lo pendiente');

// --- el <select> ---
function selectFalso() {
  return { innerHTML: '', value: '', disabled: false, dataset: {},
    get opciones() { return [...this.innerHTML.matchAll(/value="([^"]*)"/g)].map(m => m[1]); } };
}
ctx.sel = selectFalso();
run("poblarSelectLista(sel, 'variedad', '', '')");
ok(ctx.sel.disabled === true, 'variedad sin cultivo elegido: desplegable bloqueado');
run("poblarSelectLista(sel, 'variedad', 'Garbanzo', 'Vieja')");
ok(ctx.sel.disabled === false && ctx.sel.opciones.includes('Kiara') && ctx.sel.opciones.at(-1) === '__agregar__', 'con cultivo: sus variedades y "Agregar" al final');
ok(ctx.sel.value === 'Vieja' && ctx.sel.opciones.includes('Vieja'), 'un valor viejo que no está en la lista se conserva');

ctx.prompt = () => 'Chañaritos';
ctx.sel.value = '__agregar__';
ok(run("cambioSelectLista(sel, 'variedad', 'Garbanzo', 'variedad')") === true, 'elegir "Agregar" y escribir un nombre cambia el valor');
ok(ctx.sel.value === 'Chañaritos' && run("opcionesLista('variedad', 'Garbanzo')").includes('Chañaritos'), '...queda elegido y en la lista');
ctx.prompt = () => null;
ctx.sel.value = '__agregar__';
ok(run("cambioSelectLista(sel, 'variedad', 'Garbanzo', 'variedad')") === false && ctx.sel.value === 'Chañaritos', 'cancelar deja lo que estaba');

console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
process.exit(fallas ? 1 : 0);
})();
