// ============================================================================
//  PRUEBAS DE INFORMES DE CAMPO  (09_informes_campo.gs + produccion-informes.js)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_informes_campo.js     (desde esta carpeta)
//
//  Backend: simula el Sheet en memoria y hace el viaje completo de las tres
//  carpetas (contrato → campo → informe): guardar, reintentar, rechazar
//  repetidos, editar, leer y no dejar borrar lo que tiene algo adentro.
//  Frontend: el cálculo de población y el mensaje de WhatsApp por etapa.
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

// --- mini framework --------------------------------------------------------
let fallas = 0, pasadas = 0;
function ok(cond, texto) {
  if (cond) { pasadas++; console.log('  ✔ ' + texto); }
  else { fallas++; console.log('  ✘ ' + texto); }
}
const r = salida => JSON.parse(salida._t);
const filas = nombre => {
  const h = HOJAS[nombre];
  if (!h) return [];
  return h.filas.slice(1).map(f => Object.fromEntries(h.filas[0].map((c, i) => [c, f[i]])));
};

// ============================================================================
console.log('\n1. Contratos de producción');
ok(r(leerEstructuraProduccion()).contratos.length === 0, 'sin hojas devuelve listas vacías');
ok(Object.keys(HOJAS).length === 0, 'leer no crea hojas');

const CONTRATO = { Id_Contrato: 'CP-1', Codigo: 'PROD-26-01', Campania: '2026/27', Cultivo: 'Garbanzo',
  Variedad: 'Norteño', Socios: ['Juan Pérez', ' Agro SA ', ''], usuario_registro: 'pablo@braun' };
ok(r(guardarContratoProduccion(Object.assign({}, CONTRATO))).status === 'success', 'guarda un contrato');
ok(filas('Contratos_Produccion')[0].Socios === 'Juan Pérez; Agro SA', 'los socios quedan en una celda, sin vacíos');
ok(filas('Contratos_Produccion')[0].Fecha_Registro === '2026-12-02 10:00', 'el backend pone la fecha de registro');
ok(r(guardarContratoProduccion(Object.assign({}, CONTRATO))).status === 'success' && filas('Contratos_Produccion').length === 1,
  'el reintento del mismo POST no duplica');
ok(r(guardarContratoProduccion(Object.assign({}, CONTRATO, { Campania: '2027/28' }))).status === 'success' &&
  filas('Contratos_Produccion')[0].Campania === '2027/28', 'mismo Id = edición: pisa la fila');
ok(filas('Contratos_Produccion')[0].Fecha_Modificacion === '2026-12-02 10:00', '…y anota la modificación');
const rep = r(guardarContratoProduccion({ Id_Contrato: 'CP-2', Codigo: 'prod-26-01' }));
ok(rep.status === 'error' && /Ya hay/.test(rep.message), 'otro contrato con el mismo código (sin importar mayúsculas) se rechaza');
ok(r(guardarContratoProduccion({ Id_Contrato: 'CP-3', Codigo: '' })).status === 'error', 'sin código se rechaza');
const est0 = r(leerEstructuraProduccion());
ok(est0.contratos.length === 1 && est0.contratos[0].Socios.join('|') === 'Juan Pérez|Agro SA', 'al leer, Socios vuelve como lista');

// ============================================================================
console.log('\n2. Campos');
const CAMPO = { Id_Campo: 'CA-1', Id_Contrato: 'CP-1', Codigo_Contrato: 'PROD-26-01', Establecimiento: 'Don Manuel',
  Socio: 'Juan Pérez', Lotes: [{ Lote: '9F', Sup_ha: 45, Dist_cm: 52 }, { Lote: '' }, { Lote: 'M8', Dist_cm: 35 }] };
ok(r(guardarCampoProduccion(Object.assign({}, CAMPO))).status === 'success', 'guarda un campo');
ok(r(guardarCampoProduccion(Object.assign({}, CAMPO))).status === 'success' && filas('Campos_Produccion').length === 1,
  'el reintento no duplica');
const campoRep = r(guardarCampoProduccion(Object.assign({}, CAMPO, { Id_Campo: 'CA-2', Establecimiento: 'don manuel' })));
ok(campoRep.status === 'error' && /ya está cargado/.test(campoRep.message), 'el mismo campo dos veces en un contrato se rechaza');
ok(r(guardarCampoProduccion(Object.assign({}, CAMPO, { Id_Campo: 'CA-3', Id_Contrato: 'CP-9' }))).status === 'success',
  'el mismo nombre en OTRO contrato sí se puede');
ok(r(guardarCampoProduccion({ Id_Campo: 'CA-4', Id_Contrato: 'CP-1', Establecimiento: ' ' })).status === 'error', 'sin nombre se rechaza');
const est1 = r(leerEstructuraProduccion());
const campo1 = est1.campos.find(c => c.Id_Campo === 'CA-1');
ok(campo1.Lotes.length === 2 && campo1.Lotes[0].Lote === '9F' && campo1.Lotes[0].Dist_cm === 52, 'los lotes vuelven como lista, sin los vacíos');
HOJAS['Campos_Produccion'].filas[1][5] = '{roto';
ok(r(leerEstructuraProduccion()).campos.find(c => c.Id_Campo === 'CA-1').Lotes.length === 0, 'una celda de lotes rota no tira abajo la lectura');
guardarCampoProduccion(Object.assign({}, CAMPO));

const conCampos = r(eliminarContratoProduccion({ Id_Contrato: 'CP-1' }));
ok(conCampos.status === 'error' && /campos/.test(conCampos.message), 'no deja borrar un contrato con campos');

// ============================================================================
console.log('\n3. Informes');
// Las hojas de la v1 ya existen con 15 columnas: las nuevas se agregan al final.
HOJAS['Informes_Campo'] = new Hoja('Informes_Campo');
HOJAS['Informes_Campo'].filas.push(COLS_INFORMES.slice(0, 15));
const INFORME = {
  Id_Informe: 'IC-1', Fecha: '2026-12-01', Tipo: 'emergencia', Id_Contrato: 'CP-1', Codigo: 'PROD-26-01',
  Id_Campo: 'CA-1', Establecimiento: 'Don Manuel', Socio: 'Juan Pérez', Alcance: 'lotes',
  Responsable: 'Pablo Suárez', Textos_Plano: '{"plagas":{"chips":["Sin plagas"],"texto":""}}', Mensaje: 'hola',
  Lotes: [{ Lote: '9F', estadio: 'VC', conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52, plantas_m: 13, plantas_ha: 250000 },
          { Lote: '' }],
  Textos: { plagas: { chips: ['Sin plagas'], texto: '' } }
};
ok(r(actualizarInformeCampo(Object.assign({}, INFORME))).status === 'success', 'guarda un informe');
ok(HOJAS['Informes_Campo'].filas[0].slice(15).join('|') === 'Id_Campo|Establecimiento|Socio|Alcance|Lotes_JSON|Fecha_Registro',
  'a la hoja vieja se le agregan las columnas nuevas al final');
ok(filas('Informes_Campo')[0].Estado === 'Borrador' && filas('Informes_Campo')[0].Alcance === 'lotes', 'encabezado guardado por nombre');
const lotesHoja = filas('Informes_Campo_Lotes');
ok(lotesHoja.length === 1 && lotesHoja[0].Lote === '9F', 'una fila por lote con nombre');
ok(lotesHoja[0].conteos === '12 14 13' && lotesHoja[0].plantas_ha === '250000' && lotesHoja[0].Establecimiento === 'Don Manuel',
  'los conteos, la población y el campo quedan consultables');
ok(r(actualizarInformeCampo(Object.assign({}, INFORME, { Lotes: [INFORME.Lotes[0], { Lote: 'M8', estadio: 'V1' }] }))).status === 'success',
  'se vuelve a mandar con otro lote');
ok(filas('Informes_Campo').length === 1 && filas('Informes_Campo_Lotes').length === 2, 'no duplica el informe y reemplaza los lotes');
const leido = r(leerInformesCampo())[0];
ok(leido.Lotes.length === 2 && leido.Lotes[0].conteos.join() === '12,14,13', 'al leer, las mediciones vuelven tal cual (con los conteos)');
ok(leido.Textos.plagas.chips[0] === 'Sin plagas' && leido.Textos_Plano === undefined, 'los textos vuelven como objeto');

r(actualizarInformeCampo({ Id_Informe: 'IC-0', Id_Campo: 'CA-9', Lotes: [{ Lote: 'L1', prof_cm: 0, sem_m: 12.5 }] }));
const lote0 = filas('Informes_Campo_Lotes').find(l => l.Id_Informe === 'IC-0');
ok(lote0.prof_cm === '0' && lote0.sem_m === '12.5' && lote0.plantas_m === '', 'DAT-11: el 0 se guarda como 0; lo que no vino queda vacío');
r(eliminarInformeCampo({ Id_Informe: 'IC-0' }));

const conInformes = r(eliminarCampoProduccion({ Id_Campo: 'CA-1' }));
ok(conInformes.status === 'error' && /informes/.test(conInformes.message), 'no deja borrar un campo con informes');
ok(r(eliminarInformeCampo({ Id_Informe: 'IC-1' })).status === 'success' &&
  filas('Informes_Campo').length === 0 && filas('Informes_Campo_Lotes').length === 0, 'borrar el informe limpia las dos hojas');
ok(r(eliminarCampoProduccion({ Id_Campo: 'CA-1' })).status === 'success' && !filas('Campos_Produccion').some(c => c.Id_Campo === 'CA-1'),
  'sin informes, el campo se borra');
r(eliminarCampoProduccion({ Id_Campo: 'CA-3' }));
ok(r(eliminarContratoProduccion({ Id_Contrato: 'CP-1' })).status === 'success' && filas('Contratos_Produccion').length === 0,
  'sin campos, el contrato se borra');

console.log('\n4. Seguridad');
guardarContratoProduccion({ Id_Contrato: 'CP-X', Codigo: '=IMPORTDATA("x")' });
ok(HOJAS['Contratos_Produccion'].filas[1][1].charAt(0) === "'", 'un texto que empieza con "=" no se guarda como fórmula');

// ============================================================================
console.log('\n5. Frontend: población y mensaje');
const infJs = fs.readFileSync(path.join(RAIZ, 'produccion-informes.js'), 'utf8');
const appJs = fs.readFileSync(path.join(RAIZ, 'app.js'), 'utf8');
function extraerFuncion(src, nombre) {
  const ini = src.indexOf('function ' + nombre + '(');
  if (ini === -1) throw new Error('No encontré ' + nombre);
  return src.slice(ini, src.indexOf('\n}', ini) + 2);
}
function extraerConst(src, nombre) {
  const ini = src.indexOf('const ' + nombre + ' =');
  if (ini === -1) throw new Error('No encontré ' + nombre);
  const fin = Math.min(...['\n];', '\n};'].map(m => src.indexOf(m, ini)).filter(i => i !== -1));
  return src.slice(ini, fin + 3).replace('const ' + nombre, 'var ' + nombre);
}
const ctx = vm.createContext({ String, Number, Math, isNaN, parseFloat, Array, Object, JSON });
const iniEstadios = infJs.indexOf('const ESTADIOS =');
vm.runInContext([
  infJs.slice(iniEstadios, infJs.indexOf(';\n', iniEstadios) + 1).replace('const ', 'var '),
  extraerConst(infJs, 'TIPOS_INFORME'), extraerConst(infJs, 'CAMPOS_LOTE'), extraerConst(infJs, 'BLOQUES_TEXTO'),
  extraerFuncion(appJs, 'parseNumeroAR'), extraerFuncion(appJs, 'parseNumeroUsuario'),
  extraerFuncion(infJs, 'tipoInforme'), extraerFuncion(infJs, 'numAR'), extraerFuncion(infJs, 'fechaCortaAR'),
  extraerFuncion(infJs, 'calcularPoblacion'), extraerFuncion(infJs, 'conUnidad'), extraerFuncion(infJs, 'unirFrases'),
  extraerFuncion(infJs, 'textoBloque'), extraerFuncion(infJs, 'valorMedicion'), extraerFuncion(infJs, 'generarMensajeInforme')
].join('\n'), ctx);

const pob = vm.runInContext('calcularPoblacion({ conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52 })', ctx);
ok(pob.plantas_m === 13 && pob.plantas_ha === 250000, '13 pl/m a 52 cm = 250.000 pl/ha');
const pob3 = vm.runInContext('calcularPoblacion({ conteos: [36, 42], metros_conteo: 3, dist_cm: 35 })', ctx);
ok(pob3.plantas_m === 13 && pob3.plantas_ha === 371429, 'conteos en 3 m se pasan a plantas por metro');
const pobSin = vm.runInContext('calcularPoblacion({ conteos: [12], metros_conteo: 1 })', ctx);
ok(pobSin.plantas_m === 12 && pobSin.plantas_ha === '', 'sin distancia entre líneas no inventa las plantas/ha');
ok(vm.runInContext('calcularPoblacion({ conteos: [] })', ctx).plantas_m === '', 'sin conteos no hay población');

const etapas = vm.runInContext('TIPOS_INFORME.map(t => t.id).join()', ctx);
ok(etapas === 'gira,semilla,siembra,emergencia,posteriores,secado', 'las 4 etapas de Pablo + gira previa y envío de semilla');

const msg = vm.runInContext(`generarMensajeInforme({
  Codigo: 'PROD-26-01', Cultivo: 'Garbanzo', Variedad: 'Norteño', Socio: 'Juan Pérez', Establecimiento: 'Don Manuel',
  Fecha: '2026-12-01', Tipo: 'emergencia', Alcance: 'lotes', Responsable: 'Pablo Suárez',
  Lotes: [{ Lote: '9F', estadio: 'VC', conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52, plantas_m: 13, plantas_ha: 250000 }],
  Textos: { plagas: { chips: ['Sin plagas de importancia'], texto: '' }, enfermedades: { chips: [], texto: 'Algo de fusarium en cabecera' } }
})`, ctx);
ok(/Socio: Juan Pérez/.test(msg) && /Establecimiento: Don Manuel/.test(msg), 'el encabezado lleva socio y establecimiento');
ok(/Emergencia/.test(msg) && /🔹 9F/.test(msg), 'dice la etapa y el lote');
ok(/250\.000 pl\/ha/.test(msg), 'la población sale en plantas por hectárea');
ok(/Enfermedades: Algo de fusarium/.test(msg) && /Plagas: Sin plagas/.test(msg), 'plagas y enfermedades van separadas');

const msgSiembra = vm.runInContext(`generarMensajeInforme({
  Codigo: 'PROD-26-01', Establecimiento: 'Don Manuel', Fecha: '2026-11-10', Tipo: 'siembra', Alcance: 'general',
  Lotes: [{ Lote: 'Todo el campo', humedad: 'Buena', prof_cm: 5, sem_m: 14.3 }],
  Textos: { inoculado: { valor: 'Muy buena', chips: [], texto: 'Inoculado en planta' } }
})`, ctx);
ok(/Todo el campo/.test(msgSiembra) && /14,3/.test(msgSiembra), 'informe general: una sola medición, con coma decimal');
ok(/Calidad de inoculado: Muy buena\. Inoculado en planta/.test(msgSiembra), 'la lista desplegable y la observación van juntas');

console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
process.exit(fallas ? 1 : 0);
