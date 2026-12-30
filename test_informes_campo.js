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
global.Utilities = {
  formatDate: () => '2026-12-02 10:00',
  base64Decode: b => Array.from(Buffer.from(b, 'base64')),
  newBlob: (bytes, mime, nombre) => ({ bytes, mime, nombre })
};
// Drive simulado para las fotos de los informes.
const DRIVE = { creados: [], papelera: [] };
global.DriveApp = {
  Access: { ANYONE_WITH_LINK: 'link' }, Permission: { VIEW: 'view' },
  getFileById: id => ({ setTrashed: () => DRIVE.papelera.push(id) })
};
global.obtenerCarpetaApp = () => ({
  createFile: blob => {
    const id = 'F' + (DRIVE.creados.length + 1);
    DRIVE.creados.push({ id, nombre: blob.nombre, bytes: blob.bytes.length });
    return { getId: () => id, setSharing: () => { } };
  }
});
global.EXTENSIONES_POR_MIME = { 'image/jpeg': 'jpg' };
global.ID_SUBCARPETA_IMAGES = 'X';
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
guardarCampoProduccion(Object.assign({}, CAMPO, { Id_Campo: 'CA-5', Establecimiento: 'La Estancia',
  Provincia: 'Chaco', Localidad: 'Pampa del Infierno', Lotes: [{ Lote: 'A', Sup_ha: 50, Lat: -26.507, Lon: -61.174 }] }));
const campo5 = r(leerEstructuraProduccion()).campos.find(c => c.Id_Campo === 'CA-5');
ok(campo5.Provincia === 'Chaco' && campo5.Localidad === 'Pampa del Infierno', 'el campo guarda provincia y localidad');
ok(campo5.Lotes[0].Lat === -26.507 && campo5.Lotes[0].Lon === -61.174, 'el lote guarda su ubicación');
guardarCampoProduccion(Object.assign({}, CAMPO, { Id_Campo: 'CA-6', Establecimiento: 'Don José', Lotes: [
  { Lote: 'A', Sup_ha: 50, Provincia: 'Chaco', Localidad: 'Pampa del Infierno', Sup_kmz: 49.8, Poligono: [[-26.5, -61.1], [-26.5, -61.2], [-26.6, -61.2]] },
  { Lote: 'B', Provincia: 'Santa Fe', Localidad: 'Suardi' }] }));
const campo6 = r(leerEstructuraProduccion()).campos.find(c => c.Id_Campo === 'CA-6');
ok(campo6.Lotes[0].Provincia === 'Chaco' && campo6.Lotes[1].Localidad === 'Suardi', 'cada lote guarda su provincia y localidad');
ok(campo6.Lotes[0].Sup_kmz === 49.8 && campo6.Lotes[0].Poligono.length === 3, 'el lote guarda la superficie y el contorno del KMZ');
const enorme = Array.from({ length: 3000 }, (_, i) => [-26.5 - i / 1e5, -61.1 - i / 1e5]);
guardarCampoProduccion(Object.assign({}, CAMPO, { Id_Campo: 'CA-7', Establecimiento: 'Grande', Lotes: [{ Lote: 'X', Poligono: enorme }] }));
const campo7 = r(leerEstructuraProduccion()).campos.find(c => c.Id_Campo === 'CA-7');
ok(campo7 && campo7.Lotes[0].Lote === 'X' && campo7.Lotes[0].Poligono.length === 0, 'si los contornos no entran en la celda, el campo se guarda igual (sin contorno)');
r(eliminarCampoProduccion({ Id_Campo: 'CA-6' }));
r(eliminarCampoProduccion({ Id_Campo: 'CA-7' }));
r(eliminarCampoProduccion({ Id_Campo: 'CA-5' }));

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
ok(HOJAS['Informes_Campo'].filas[0].slice(15).join('|') === 'Id_Campo|Establecimiento|Socio|Alcance|Lotes_JSON|Fecha_Registro|Provincia|Localidad|Ubicacion',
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

r(actualizarInformeCampo({ Id_Informe: 'IC-AU', Id_Campo: 'CA-9', Tipo: 'gira', Lotes: [{ Lote: 'A', au_unidad: 'mm', au_prom: 85,
  au_puntos: [{ v: 80, lat: -26.5, lon: -61.1 }, { v: 90 }] }] }));
const loteAU = filas('Informes_Campo_Lotes').find(l => l.Id_Informe === 'IC-AU');
ok(loteAU.au_prom === '85' && loteAU.au_unidad === 'mm' && JSON.parse(loteAU.au_puntos)[0].lat === -26.5,
  'agua útil: promedio, unidad y los puntos (con ubicación) quedan en la hoja');
r(eliminarInformeCampo({ Id_Informe: 'IC-AU' }));

const conInformes = r(eliminarCampoProduccion({ Id_Campo: 'CA-1' }));
ok(conInformes.status === 'error' && /informes/.test(conInformes.message), 'no deja borrar un campo con informes');
ok(r(eliminarInformeCampo({ Id_Informe: 'IC-1' })).status === 'success' &&
  filas('Informes_Campo').length === 0 && filas('Informes_Campo_Lotes').length === 0, 'borrar el informe limpia las dos hojas');
ok(r(eliminarCampoProduccion({ Id_Campo: 'CA-1' })).status === 'success' && !filas('Campos_Produccion').some(c => c.Id_Campo === 'CA-1'),
  'sin informes, el campo se borra');
r(eliminarCampoProduccion({ Id_Campo: 'CA-3' }));
ok(r(eliminarContratoProduccion({ Id_Contrato: 'CP-1' })).status === 'success' && filas('Contratos_Produccion').length === 0,
  'sin campos, el contrato se borra');

console.log('\n3 bis. Fotos de los informes (Drive)');
const FOTO = { Id_Media: 'M-1', Id_Informe: 'IC-9', Tipo: 'foto', Nombre: 'a.jpg', MimeType: 'image/jpeg', Version: 'v1',
  Descripcion: 'R3', Base64: 'data:image/jpeg;base64,' + Buffer.from('foto de prueba').toString('base64') };
const sub1 = r(subirMediaInforme(Object.assign({}, FOTO)));
ok(sub1.status === 'success' && sub1.Url === 'https://lh3.googleusercontent.com/d/F1', 'sube la foto y devuelve la URL de lh3');
ok(DRIVE.creados[0].nombre === 'IC-9_M-1.jpg' && DRIVE.creados[0].bytes === 14, 'el archivo se llama informe_id y llega entero');
ok(r(subirMediaInforme(Object.assign({}, FOTO))).Url === sub1.Url && DRIVE.creados.length === 1, 'el reintento (misma versión) no duplica');
const sub2 = r(subirMediaInforme(Object.assign({}, FOTO, { Version: 'v2', Descripcion: 'Isoca medidora' })));
ok(sub2.Url.endsWith('/F2') && DRIVE.papelera.includes('F1'), 'con otro texto se reemplaza y la vieja va a la papelera');
ok(filas('Informes_Campo_Media').length === 1 && filas('Informes_Campo_Media')[0].Descripcion === 'Isoca medidora', 'una sola fila por foto, con el texto nuevo');
ok(r(subirMediaInforme(Object.assign({}, FOTO, { Id_Media: '' }))).status === 'error', 'sin identificador se rechaza');
ok(r(subirMediaInforme(Object.assign({}, FOTO, { Id_Media: 'M-2', Base64: '' }))).status === 'error', 'vacía se rechaza');
r(subirMediaInforme(Object.assign({}, FOTO, { Id_Media: 'M-3', Tipo: 'video', MimeType: 'video/mp4' })));
const leidas = r(leerMediaInformes());
ok(leidas.length === 2 && leidas.find(m => m.Id_Media === 'M-3').Url.startsWith('https://drive.google.com/file/d/'), 'un video se abre en Drive (lh3 es solo para imágenes)');
ok(leidas[0].usuario_registro === undefined, 'la lectura no devuelve quién la cargó');
r(eliminarMediaInforme({ Id_Media: 'M-3' }));
ok(filas('Informes_Campo_Media').length === 1 && DRIVE.papelera.includes('F3'), 'borrar una foto la manda a la papelera y saca la fila');
r(eliminarInformeCampo({ Id_Informe: 'IC-9' }));
ok(filas('Informes_Campo_Media').length === 0 && DRIVE.papelera.includes('F2'), 'borrar el informe manda sus fotos a la papelera');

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
  infJs.slice(infJs.indexOf('const ESTADIOS_GARBANZO'), infJs.indexOf('\n]);', infJs.indexOf('const ESTADIOS_GARBANZO')) + 4).replace('const ', 'var '),
  extraerConst(infJs, 'CONTEOS_SURCO'), 'var LOTE_GENERAL = "Todo el campo";',
  extraerConst(infJs, 'TIPOS_INFORME'), extraerConst(infJs, 'CAMPOS_LOTE'), extraerConst(infJs, 'BLOQUES_TEXTO'),
  extraerFuncion(appJs, 'parseNumeroAR'), extraerFuncion(appJs, 'parseNumeroUsuario'),
  extraerFuncion(infJs, 'tipoInforme'), extraerFuncion(infJs, 'numAR'), extraerFuncion(infJs, 'fechaCortaAR'),
  extraerFuncion(infJs, 'calcularPoblacion'), extraerFuncion(infJs, 'conUnidad'), extraerFuncion(infJs, 'unirFrases'),
  extraerFuncion(infJs, 'textoBloque'), extraerFuncion(infJs, 'valorMedicion'), extraerFuncion(infJs, 'generarMensajeInforme'),
  extraerFuncion(infJs, 'calcularAguaUtil'), extraerFuncion(infJs, 'tienePunto'),
  ...['ESTADIOS_SOJA', 'ESTADIOS_MAIZ'].map(n => infJs.slice(infJs.indexOf('const ' + n), infJs.indexOf('\n]);', infJs.indexOf('const ' + n)) + 4).replace('const ', 'var ')),
  'var RE_LEGUMBRE = ' + /const RE_LEGUMBRE = (.*);/.exec(infJs)[1] + ';',
  ...['textoPoblacionRinde', 'p100Sospechoso', 'textoUbicacionLote', 'resumenUbicacion', 'leerCoordenadasTexto'].map(n => extraerFuncion(infJs, n)),
  ...['calcularSurco', 'prom', 'recalcularLote', 'opcionesEstadio', 'textoEstadio', 'nivelReproductivo',
      'poblacionParaRinde', 'calcularRinde', 'calcularMadurez', 'poblacionAnterior'].map(n => extraerFuncion(infJs, n))
].join('\n'), ctx);

const pob = vm.runInContext('calcularPoblacion({ conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52 })', ctx);
ok(pob.plantas_m === 13 && pob.plantas_ha === 250000, '13 pl/m a 52 cm = 250.000 pl/ha');
const pob3 = vm.runInContext('calcularPoblacion({ conteos: [36, 42], metros_conteo: 3, dist_cm: 35 })', ctx);
ok(pob3.plantas_m === 13 && pob3.plantas_ha === 371429, 'conteos en 3 m se pasan a plantas por metro');
const pobSin = vm.runInContext('calcularPoblacion({ conteos: [12], metros_conteo: 1 })', ctx);
ok(pobSin.plantas_m === 12 && pobSin.plantas_ha === '', 'sin distancia entre líneas no inventa las plantas/ha');
ok(vm.runInContext('calcularPoblacion({ conteos: [] })', ctx).plantas_m === '', 'sin conteos no hay población');

const etapas = vm.runInContext('TIPOS_INFORME.map(t => t.id).join()', ctx);
ok(etapas === 'gira,semilla,siembra,posemergencia,secado,emergencia,posteriores', 'gira, semilla, siembra, post emergencia y secado (+ las dos retiradas al final)');
ok(vm.runInContext("TIPOS_INFORME.filter(t => t.retirado).map(t => t.id).join()", ctx) === 'emergencia,posteriores', 'emergencia y etapas posteriores quedan retiradas');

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

console.log('\n6. Gira previa: agua útil y ubicación');
ok(vm.runInContext("TIPOS_INFORME.find(t => t.id === 'gira').camposLote.includes('agua_util')", ctx), 'la gira previa mide agua útil');
ok(vm.runInContext("calcularAguaUtil({ au_puntos: [{ v: 80 }, { v: 90 }, { v: '' }, { v: 85 }] })", ctx) === 85, 'promedio de los puntos cargados');
ok(vm.runInContext("calcularAguaUtil({ au_puntos: [{ v: '' }] })", ctx) === '', 'sin valores no hay promedio');
ok(vm.runInContext("tienePunto(0, -61) && !tienePunto('', -61) && !tienePunto(undefined, undefined)", ctx), 'tienePunto: el 0 vale, vacío no');
const msgGira = vm.runInContext(`generarMensajeInforme({
  Codigo: 'CN27-000', Establecimiento: 'La Estancia', Provincia: 'Chaco', Localidad: 'Pampa del Infierno',
  Fecha: '2026-12-29', Tipo: 'gira', Alcance: 'lotes',
  Lotes: [{ Lote: 'A', au_unidad: 'mm', au_prom: 85, au_puntos: [{ v: 80 }, { v: 90 }, { v: 85 }] },
          { Lote: 'B', au_unidad: '%', au_prom: 60, au_puntos: [{ v: 60 }] }]
})`, ctx);
ok(/📍 Pampa del Infierno, Chaco/.test(msgGira), 'el encabezado lleva localidad y provincia');
ok(/Agua útil: 85 mm promedio \(3 puntos: 80 · 90 · 85\)/.test(msgGira), 'agua útil en mm con el detalle de los puntos');
ok(/Agua útil: 60%/.test(msgGira) && !/60% promedio/.test(msgGira), 'un solo punto en %: sin "promedio"');
ok(!/Mat\./.test(msgGira), 'sin matrícula');

console.log('\n7. Siembra, post emergencia y secado');
const run = c => vm.runInContext(c, ctx);
const dens = run("(() => { const l = { dens_conteos: [14, 12, 13], dens_metros: 1, dist_cm: 52 }; recalcularLote(l); return l; })()");
ok(dens.sem_m === 13 && dens.sem_ha === 250000, 'siembra: varios conteos de semillas → densidad real (sem/m y sem/ha)');
ok(run("(() => { const l = { sem_m: 14.3 }; recalcularLote(l); return l.sem_m; })()") === 14.3, 'una densidad vieja cargada a mano no se pierde');
ok(run("textoEstadio('R3', 'Garbanzo')") === 'R3 — Inicio de formación de vainas', 'garbanzo: escala propia con descripción');
ok(!run("opcionesEstadio('Garbanzo')").some(e => e[0] === 'VC') && run("opcionesEstadio('Poroto Mung')").some(e => e[0] === 'VC'),
  'el garbanzo no tiene VC; el mung sí (escala tipo soja)');
ok(run("nivelReproductivo('V6')") === 0 && run("nivelReproductivo('R5')") === 5, 'nivel reproductivo del estadio');
const comp = run(`(() => { const l = { conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52,
  vainas_conteos: [28, 32, 30], granos_conteos: [1, 1, 2, 1, 1], p100: 45 }; recalcularLote(l); return l; })()`);
ok(comp.vainas_planta === 30 && comp.granos_vaina === 1.2, 'promedio de vainas por planta y de granos por vaina');
ok(comp.rinde_calc === 4050, 'rinde = 25 pl/m² × 30 vainas × 1,2 granos × 45 g/100 → 4.050 kg/ha');
const sinPob = run("(() => { const l = { vainas_conteos: [30], granos_conteos: [1.2], p100: 45, pob_anterior: { plantas_ha: 250000, fecha: '2026-11-12' } }; recalcularLote(l); return l; })()");
ok(sinPob.rinde_calc === 4050, 'sin contar plantas en esta visita, usa la última población medida');
ok(run(`poblacionAnterior([{ Id_Campo: 'C1', Fecha: '2026-10-01', Lotes: [{ Lote: 'A', plantas_ha: 200000 }] },
  { Id_Campo: 'C1', Fecha: '2026-11-12', Lotes: [{ Lote: 'A', plantas_ha: 250000 }] },
  { Id_Campo: 'C2', Fecha: '2026-12-01', Lotes: [{ Lote: 'A', plantas_ha: 1 }] }], 'C1', 'A').plantas_ha`) === 250000,
  'la población anterior es la más nueva del mismo campo y lote');
const mad = run("calcularMadurez({ madurez: [{ v: 20, mv: 30, ms: 10 }, { v: 30, mv: 50, ms: 40 }] })");
ok(mad.total === 180 && mad.pct === 72, '% de madurez = (maduras verdes + secas) / totales');

const msgPos = run(`generarMensajeInforme({ Codigo: 'CN27-000', Fecha: '2026-12-29', Tipo: 'posemergencia', Cultivo: 'Garbanzo', Alcance: 'lotes',
  Lotes: [(() => { const l = { Lote: 'A', estadio: 'R6', conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52,
    vainas_conteos: [28, 32, 30], granos_conteos: [1, 1, 2, 1, 1], p100: 45 }; recalcularLote(l); return l; })()] })`);
ok(/Post emergencia — Garbanzo/.test(msgPos) && /Estado fenológico: R6 — Semillas llenan la vaina/.test(msgPos), 'post emergencia: estadio con su descripción');
ok(/25 pl\/m²/.test(msgPos) && /Vainas por planta: 30 \(promedio de 3 plantas\)/.test(msgPos) && /Granos por vaina: 1,2/.test(msgPos),
  'población por m² y componentes con sus promedios');
ok(/Rinde estimado: 4\.050 kg\/ha \(por componentes\)/.test(msgPos), 'el rinde sale por componentes');
const msgManual = run(`generarMensajeInforme({ Tipo: 'secado', Fecha: '2026-12-29', Lotes: [{ Lote: 'A', rinde_calc: 4050, rinde_est: 3500,
  madurez: [{ v: 20, mv: 30, ms: 10 }, { v: 30, mv: 50, ms: 40 }] }] })`);
ok(/Rinde estimado: 3\.500 kg\/ha \(por componentes daba 4\.050\)/.test(msgManual), 'si el agrónomo corrige el rinde, se dice cuánto daba');
ok(/Madurez: 72% \(180 vainas/.test(msgManual), 'secado: % de madurez en el mensaje');

console.log('\n8. Reunión con Pablo (30/12)');
ok(run("TIPOS_INFORME.find(t => t.id === 'gira').camposLote[0]") === 'antecesor', 'la gira previa arranca con el cultivo antecesor');
ok(run("TIPOS_INFORME.find(t => t.id === 'gira').bloques.includes('plagas') && !TIPOS_INFORME.find(t => t.id === 'gira').bloques.includes('enfermedades')"),
  'la gira previa tiene plagas y no enfermedades');
ok(run("BLOQUES_TEXTO.plagas.chips.includes('Bicho bolita')"), 'bicho bolita está entre las plagas');
ok(run("textoEstadio('R5', 'Soja')") === 'R5 — Inicio de llenado de granos' && run("textoEstadio('VT', 'Maíz')").startsWith('VT — Panojamiento'),
  'soja (Fehr y Caviness) y maíz (Ritchie y Hanway) con su escala');
ok(!run("opcionesEstadio('Maíz')").some(e => e[0] === 'R7') && run("RE_LEGUMBRE.test('Soja') && !RE_LEGUMBRE.test('Maíz')"), 'el maíz llega a R6 y no es legumbre (sin vainas)');
const perd = run(`(() => { const l = { vainas_conteos: [30], granos_conteos: [1.2], p100: 45, perdida_pct: 4,
  pob_anterior: { plantas_ha: 250000, fecha: '2026-11-12' } }; recalcularLote(l); return l; })()`);
ok(perd.rinde_calc === 3890, 'con 4 % de pérdida de plantas: 240.000 pl/ha → 3.890 kg/ha (sin pérdida daba 4.050)');
ok(run("textoPoblacionRinde(poblacionParaRinde({ perdida_pct: 4, pob_anterior: { plantas_ha: 250000, fecha: '2026-11-12' } }))") ===
  'población del 12/11/2026: 250.000 pl/ha, −4 % de pérdida → 240.000 pl/ha', 'el texto explica de dónde sale la población');
ok(run("p100Sospechoso({ p100: 400 }) && !p100Sospechoso({ p100: 45 })"), 'avisa si el peso de 100 granos parece el de 1000');
const msgAnt = run(`generarMensajeInforme({ Tipo: 'gira', Fecha: '2026-12-30', Ubicacion: 'Suardi, Santa Fe · Pampa del Infierno, Chaco',
  Lotes: [{ Lote: 'F', antecesor: 'Soja', antecesor_estado: 'En pie' }] })`);
ok(/Cultivo antecesor: Soja \(en pie\)/.test(msgAnt), 'el antecesor y su estado salen en el mensaje');
ok(/📍 Suardi, Santa Fe · Pampa del Infierno, Chaco/.test(msgAnt), 'la ubicación del informe junta las localidades de sus lotes');
const ub = run(`resumenUbicacion([{ Provincia: 'Santa Fe', Localidad: 'Suardi' }, { Provincia: 'Chaco', Localidad: 'Pampa del Infierno' }, { Provincia: 'Santa Fe', Localidad: 'Suardi' }, {}])`);
ok(ub.texto === 'Suardi, Santa Fe · Pampa del Infierno, Chaco' && ub.Provincia === 'Santa Fe / Chaco', 'resumen de ubicación sin repetir');
ok(JSON.stringify(run("leerCoordenadasTexto('-26.507, -61.174')")) === '{"lat":-26.507,"lon":-61.174}', 'coordenadas escritas con punto y coma');
ok(JSON.stringify(run("leerCoordenadasTexto('-26,507 -61,174')")) === '{"lat":-26.507,"lon":-61.174}', 'coordenadas escritas con coma decimal y espacio');
ok(run("leerCoordenadasTexto('hola') === null && leerCoordenadasTexto('-126, 20') === null"), 'coordenadas inválidas se rechazan');

console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
process.exit(fallas ? 1 : 0);
