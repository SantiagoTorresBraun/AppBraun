// ============================================================================
//  PRUEBAS DEL BACKEND DE PEDIDO DE PROCESO  (08_pedido_proceso.gs)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_pedido_proceso.js     (desde esta carpeta)
//
//  Simula lo justo del Sheet en memoria y hace el viaje completo: guardar,
//  reintentar el mismo POST, rechazar un segundo pedido del mismo proceso,
//  leer, editar, dejar constancia del mail y borrar. Además comprueba que el
//  módulo NO crea ni toca ninguna hoja que no sea la suya.
//
//  NO toca el Sheet de verdad ni la red. NO es parte de la app.
// ============================================================================
const fs = require('fs');
const path = require('path');
const RAIZ = __dirname;

class Hoja {
  constructor(nombre) { this.nombre = nombre; this.filas = []; this.maxFilas = 1000; this.formatos = 0; }
  getLastRow() { return this.filas.length; }
  getLastColumn() { return this.filas.length ? this.filas[0].length : 0; }
  getMaxRows() { return this.maxFilas; }
  insertRowsAfter(_, n) { this.maxFilas += n; }
  setFrozenRows() { }
  deleteRow(n) { this.filas.splice(n - 1, 1); }
  getDataRange() {
    const h = this;
    return { getDisplayValues: () => h.filas.map(r => r.map(v => String(v === undefined ? '' : v))) };
  }
  getRange(fila, col, nFilas, nCols) {
    const h = this;
    return {
      setNumberFormat: () => { h.formatos++; },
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
      },
      setValue: (v) => {
        const r = h.filas[fila - 1] || (h.filas[fila - 1] = []);
        r[col - 1] = v;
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
global.Utilities = { formatDate: () => '2026-11-27 10:00' };
global.Session = { getScriptTimeZone: () => 'UTC' };
global.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => { } }) };
global.Logger = { log: () => { } };
global.ContentService = {
  MimeType: { JSON: 'json' },
  createTextOutput: t => ({ _t: t, setMimeType: function () { return this; } })
};
global.respuestaOk = () => ({ _t: JSON.stringify({ status: 'success' }) });

// Helpers reales de los otros .gs (en Apps Script todo comparte el ámbito)
function cargarFuncion(archivo, nombre) {
  const gs = fs.readFileSync(path.join(RAIZ, archivo), 'utf8');
  const ini = gs.indexOf('function ' + nombre + '(');
  if (ini === -1) throw new Error('No encontré ' + nombre + ' en ' + archivo);
  eval(gs.slice(ini, gs.indexOf('\n}', ini) + 2).replace('function ' + nombre, 'global.' + nombre + ' = function'));
}
cargarFuncion('01_backend_principal.gs', 'celdaSegura');
cargarFuncion('01_backend_principal.gs', 'filaSegura');
cargarFuncion('01_backend_principal.gs', 'buscarFilaPorId');
cargarFuncion('05_orden_carga.gs', 'indicePorNombre');

eval(fs.readFileSync(path.join(RAIZ, '08_pedido_proceso.gs'), 'utf8'));

// --- mini framework --------------------------------------------------------
let fallas = 0, pasadas = 0;
function ok(cond, texto) {
  if (cond) { pasadas++; console.log('  ✔ ' + texto); }
  else { fallas++; console.log('  ✘ ' + texto); }
}
const r = salida => JSON.parse(salida._t);
const hoja = () => HOJAS['Pedido_Proceso'];
const filaComoObjeto = n => {
  const h = hoja().filas[0];
  return Object.fromEntries(h.map((c, i) => [c, hoja().filas[n][i]]));
};

const PEDIDO = {
  Id_Pedido: 'PED-1', Fecha: '2026-11-27', Grano: 'GARBANZO',
  Contrato_FM: 'CN25-106', Contrato_Produccion: 'CN25-090', Contrato_Comercial: '',
  N_Proceso: 'GI-127', Planta: 'Viel', Kg_MP: '180000', Merma_Solicitada: '18',
  Calibres: '9mm, 8mm', Calidad: 'BZ, SZ, TD', Observaciones: 'Priorizar 9 mm',
  usuario_registro: 'alguien@braun'
};

console.log('\nLeer sin hoja');
ok(Array.isArray(r(leerPedidosProceso())) && r(leerPedidosProceso()).length === 0, 'sin hoja devuelve [] y no la crea');
ok(!hoja(), 'leer no crea la hoja');

console.log('\nGuardar');
ok(r(guardarPedidoProceso(Object.assign({}, PEDIDO))).status === 'success', 'guarda un pedido válido');
ok(hoja() && hoja().filas.length === 2, 'la hoja se creó con encabezado + 1 fila');
ok(hoja().filas[0].join('|') === COLS_PEDIDO.join('|'), 'encabezados en el orden de COLS_PEDIDO');
ok(filaComoObjeto(1).Fecha === '2026-11-27', 'la fecha queda como texto');
ok(filaComoObjeto(1).Merma_Solicitada === '18', 'la merma queda como se mandó');
ok(filaComoObjeto(1).Fecha_Registro === '2026-11-27 10:00', 'el backend pone la fecha de registro');
ok(hoja().formatos >= 2, 'la hoja y la fila nueva se marcan como texto');

console.log('\nReintento del mismo POST');
ok(r(guardarPedidoProceso(Object.assign({}, PEDIDO))).status === 'success', 'el reintento contesta ok');
ok(hoja().filas.length === 2, 'y no duplica la fila');

console.log('\nUn proceso, un pedido');
const repetido = r(guardarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'PED-2', N_Proceso: 'gi 127' })));
ok(repetido.status === 'error' && /Ya hay un pedido/.test(repetido.message), '"gi 127" = "GI-127": rechaza el segundo pedido');
ok(hoja().filas.length === 2, 'no se escribió nada');
ok(r(guardarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'PED-3', Grano: 'POROTO_MUNG' }))).status === 'success',
  'el mismo proceso en otro grano sí se puede');
ok(r(guardarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'PED-4', N_Proceso: 'GI-128' }))).status === 'success',
  'otro proceso del mismo contrato sí se puede');

console.log('\nObligatorios');
const sinKg = r(guardarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'PED-5', N_Proceso: 'GI-200', Kg_MP: '' })));
ok(sinKg.status === 'error' && /kg/.test(sinKg.message), 'sin kg no guarda y dice qué falta');
const sinContrato = r(guardarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'PED-6', Contrato_FM: ' ' })));
ok(sinContrato.status === 'error' && /Contrato/.test(sinContrato.message), 'sin contrato no guarda');

console.log('\nConstancia del mail');
ok(marcarEstadoCorreoPedido('PED-1', 'planta@viel', 'Enviado 27/11/2026 10:05 a planta@viel'), 'marca el estado');
ok(filaComoObjeto(1).Correo === 'planta@viel' && /^Enviado/.test(filaComoObjeto(1).Estado_Correo), 'quedó en la fila del pedido');
ok(r(actualizarEstadoCorreoDePedido({ Id_Pedido: 'NO-EXISTE' })).status === 'error', 'un id inexistente avisa error');

console.log('\nEditar');
const edit = r(actualizarPedidoProceso(Object.assign({}, PEDIDO, { Kg_MP: '200000', Correo: '', Estado_Correo: '' })));
ok(edit.status === 'success', 'edita');
ok(filaComoObjeto(1).Kg_MP === '200000', 'cambió el kg');
ok(filaComoObjeto(1).Correo === 'planta@viel', 'editar NO borra la constancia del mail');
ok(filaComoObjeto(1).Fecha_Registro === '2026-11-27 10:00', 'ni la fecha de registro');
const choque = r(actualizarPedidoProceso(Object.assign({}, PEDIDO, { N_Proceso: 'GI-128' })));
ok(choque.status === 'error', 'no deja pasar el pedido a un proceso que ya tiene pedido');
ok(r(actualizarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'NO-EXISTE' }))).status === 'error', 'editar uno inexistente avisa');

console.log('\nLeer');
const leidos = r(leerPedidosProceso());
ok(leidos.length === 3, 'devuelve los 3 pedidos');
ok(leidos[0].Id_Pedido === 'PED-1' && leidos[0].N_Proceso === 'GI-127', 'como objetos por nombre de columna');

console.log('\nBorrar');
ok(r(eliminarPedidoProceso({ Id_Pedido: 'PED-4' })).status === 'success', 'borra');
ok(r(leerPedidosProceso()).length === 2, 'quedan 2');
ok(r(eliminarPedidoProceso({ Id_Pedido: 'NO-EXISTE' })).status === 'success', 'borrar algo que no está no rompe');

console.log('\nNo toca otras hojas');
ok(Object.keys(HOJAS).join() === 'Pedido_Proceso', 'la única hoja creada o tocada es Pedido_Proceso');

console.log('\nFórmulas');
guardarPedidoProceso(Object.assign({}, PEDIDO, { Id_Pedido: 'PED-7', N_Proceso: 'GI-300', Observaciones: '=IMPORTXML("x")' }));
ok(!String(filaComoObjeto(hoja().filas.length - 1).Observaciones).startsWith('='), 'un texto con = no queda como fórmula');

console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
process.exit(fallas ? 1 : 0);
