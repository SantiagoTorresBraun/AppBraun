// ============================================================================
//  PRUEBAS DE LOS CÁLCULOS DEL SEGUIMIENTO  (seguimiento-proceso.js)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_seguimiento_calculos.js     (desde esta carpeta)
//
//  Por que existe: el 07/12/2026 Joni marcó que el % de cada calibre se
//  calculaba solo sobre el PT (8 mm 82,8 % + 7 mm 17,2 % = 100 %) y dejaba
//  afuera los descartes. Tiene que ser sobre todo lo procesado (PT +
//  descartes), así calibres y descartes juntos suman 100 %. Acá se carga el
//  seguimiento-proceso.js REAL y se pinta el panel con los números de su
//  captura. Desde el mismo día también cubre el estimado al terminar, los
//  calibres "no pedido" y el TD máx. de cada calibre contra los controles.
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

// Lo mínimo de app.js que usa el panel (mismas funciones, copiadas).
const ctx = {
  console,
  navigator: { onLine: true },
  formatNumeroAR: (v, d) => (typeof v === 'number' ? v : (parseFloat(v) || 0))
    .toLocaleString('es-AR', { maximumFractionDigits: d === undefined ? 2 : d }),
  escapeHtml: s => (s ? String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;') : ''),
  argJs: v => JSON.stringify(v == null ? '' : String(v)).replace(/"/g, '&quot;'),
  parseNumeroAR: v => typeof v === 'number' ? v : (parseFloat(String(v).trim().replace(/\./g, '').replace(',', '.')) || 0),
  // Lo de calidad.js que usa pedido-proceso.js
  CALIDAD_CONFIG: { GARBANZO: { calibres: ['10mm', '9mm', '8mm', '7mm', 'Bajo zaranda'] } },
  granoActual: 'GARBANZO',
  historialCalidad: [],
  contratoCalidadDe: i => String(i['Contrato FM'] || '').trim(),
  claveProcesoCalidad: i => String(i['N° Proceso'] || '').toUpperCase().replace(/[\s\-_.]/g, ''),
  tipoControlDe: i => i['Tipo de Control'] || 'FLUJO DE MASA'
};
ctx.parseNumeroUsuario = v => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  const t = String(v).trim();
  if (t.indexOf(',') !== -1 || /^-?\d{1,3}(\.\d{3})+$/.test(t)) return ctx.parseNumeroAR(t);
  return parseFloat(t) || 0;
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'pedido-proceso.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'seguimiento-proceso.js'), 'utf8'), ctx);

// Captura de Joni: 72.000 de 8 mm + 15.000 de 7 mm + 16.110 de descartes = 103.110 procesados.
const pedido = { Id_Pedido: 'P-1', Kg_MP: '166280', Merma_Solicitada: '13', Calibres: '8mm, 7mm' };
vm.runInContext(`cargasSeguimiento = [{
  Id_Carga_Parcial: 'CP-1', Id_Pedido: 'P-1', Fecha: '2026-12-01',
  PT_Calibres: JSON.stringify({ '8mm': 72000, '7mm': 15000 }), PT_Total: 87000,
  Desc_Bajo_Zaranda: 10000, Desc_Colorimetrica: 4000, Desc_Prelimpieza: 2110, Desc_Otros: 0
}];`, ctx);

console.log('\nResumen');
const r = ctx.resumenSeguimiento(pedido);
ok(r.procesados === 103110, 'procesados = PT + descartes = 103.110');
ok(Math.abs(r.avance - 62.01) < 0.01, 'avance 62 %');
ok(Math.abs(r.proyectada - 15.62) < 0.01, 'merma proyectada 15,6 %');

console.log('\nPanel: % sobre lo procesado');
const caja = { innerHTML: '' };
ctx.pintarSeguimientoProceso(caja, pedido);
const pctDe = nombre => {
  const m = caja.innerHTML.match(new RegExp('seg-fila-nombre">' + nombre + '</span>[\\s\\S]*?<small>([\\d.,]+) %</small>'));
  return m ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : null;
};
ok(pctDe('8mm') === 69.8, '8 mm = 72.000 / 103.110 = 69,8 % (antes 82,8 %)');
ok(pctDe('7mm') === 14.5, '7 mm = 15.000 / 103.110 = 14,5 % (antes 17,2 %)');
ok(pctDe('Bajo zaranda') === 9.7, 'bajo zaranda = 10.000 / 103.110 = 9,7 %');
const total = ['8mm', '7mm', 'Bajo zaranda', 'Colorimétrica', 'Prelimpieza', 'Otros']
  .reduce((s, n) => s + (pctDe(n) || 0), 0);
ok(Math.abs(total - 100) <= 0.3, 'calibres + descartes suman 100 % (da ' + total.toFixed(1) + ')');

console.log('\nEstimado al terminar (regla de tres sobre los kg del pedido)');
// 72.000 / 103.110 × 166.280 = 116.111 kg
ok(Math.round(r.alTerminar(72000)) === 116111, '8 mm ≈ 116.111 kg al terminar');
ok(/≈ 116\.111 kg al terminar/.test(caja.innerHTML), 'se muestra en el panel');
const pedidoTemprano = Object.assign({}, pedido, { Id_Pedido: 'P-2', Kg_MP: '600000' });   // 17 % de avance
vm.runInContext(`cargasSeguimiento.push(Object.assign({}, cargasSeguimiento[0], { Id_Carga_Parcial: 'CP-2', Id_Pedido: 'P-2' }));`, ctx);
const temprano = { innerHTML: '' };
ctx.pintarSeguimientoProceso(temprano, pedidoTemprano);
ok(!/al terminar<\/span>/.test(temprano.innerHTML) && /aparece desde el 20 %/.test(temprano.innerHTML), 'con 17 % de avance no proyecta y avisa desde cuándo');
const finalizado = { innerHTML: '' };
ctx.pintarSeguimientoProceso(finalizado, Object.assign({}, pedido, { Estado_Proceso: 'Finalizado' }));
ok(!/≈/.test(finalizado.innerHTML), 'finalizado: no hay estimado (ya es el real)');

console.log('\nCalibre no pedido');
const pedidoSin7 = Object.assign({}, pedido, { Id_Pedido: 'P-3', Calibres: '9mm, 8mm' });
vm.runInContext(`cargasSeguimiento.push(Object.assign({}, cargasSeguimiento[0], { Id_Carga_Parcial: 'CP-3', Id_Pedido: 'P-3' }));`, ctx);
const sin7 = { innerHTML: '' };
ctx.pintarSeguimientoProceso(sin7, pedidoSin7);
ok(/7mm <span class="seg-no-pedido">no pedido<\/span>/.test(sin7.innerHTML), '7 mm sale marcado "no pedido"');
ok(!/8mm <span class="seg-no-pedido">/.test(sin7.innerHTML), '8 mm (pedido) no lleva la marca');
ok(/9mm<\/span>/.test(sin7.innerHTML) && /9mm<\/span>[\s\S]*?0 kg/.test(sin7.innerHTML), '9 mm pedido sin PT todavía aparece en 0');

console.log('\nPedido: calibres con TD máx. contra los controles');
const pedidoTD = {
  Id_Pedido: 'P-4', Contrato_FM: 'CN26-106', N_Proceso: 'GI-127', Calibres: '9mm, 8mm',
  Calibres_Detalle: JSON.stringify([{ Calibre: '9mm', TD_Max: '7', Obs: '' }, { Calibre: '8mm', TD_Max: '6', Obs: '' }])
};
ctx.historialCalidad.push(
  { 'Contrato FM': 'CN26-106', 'N° Proceso': 'GI 127', 'Calibre': '8mm', 'Total de Daños': '7,5', 'Fecha Analisis': '2026-12-01' },
  { 'Contrato FM': 'CN26-106', 'N° Proceso': 'GI-127', 'Calibre': '8mm', 'Total de Daños': 5.2, 'Fecha Analisis': '2026-12-02' },
  { 'Contrato FM': 'CN26-106', 'N° Proceso': 'GI-127', 'Calibre': '9mm', 'Total de Daños': 6.9, 'Fecha Analisis': '2026-12-02' },
  { 'Contrato FM': 'CN26-106', 'N° Proceso': 'GI-128', 'Calibre': '9mm', 'Total de Daños': 20, 'Fecha Analisis': '2026-12-02' },
  { 'Contrato FM': 'CN26-106', 'N° Proceso': 'GI-127', 'Calibre': '9mm', 'Total de Daños': 9, 'Tipo de Control': 'COSECHA' }
);
const controles = ctx.controlesDelProcesoPedido('CN26-106', 'GI127');
ok(controles.length === 3, 'toma los 3 controles de FM del proceso (no los de otro proceso ni de cosecha)');
const [c9, c8] = ctx.calibresDetalleDe(pedidoTD);
ok(ctx.controlesContraTD(c8, controles).fuera.length === 1, '8 mm: el control de 7,5 % pasa el TD máx. de 6 %');
ok(ctx.controlesContraTD(c9, controles).fuera.length === 0, '9 mm: 6,9 % está dentro de 7 %');
ok(ctx.calibresFueraDeTD(pedidoTD, 'CN26-106', 'GI127') === 1, 'la tarjeta del proceso cuenta 1 calibre fuera');
ok(/1 de 2 controles pasa el TD máx\.: 7,5 %/.test(ctx.estadoTDHtml(c8, controles)), 'el aviso dice cuántos y cuánto dio');
const viejo = ctx.calibresDetalleDe({ Calibres: '9mm, 8mm' });
ok(viejo.length === 2 && viejo[0].TD_Max === '' && ctx.estadoTDHtml(viejo[0], controles) === '', 'pedido viejo (sin detalle): calibres sin TD y sin aviso');
ok(ctx.textoCalibresPedido(pedidoTD) === '9mm (TD máx. 7 %), 8mm (TD máx. 6 %)', 'texto para el mail');

console.log('\nCierre con control del 100 % y carga por acumulado (Joni, 29/12/2026)');
const r100 = av => ctx.controlCierre({ avance: av, kgMP: 565640, procesados: 565640 * av / 100 });
ok(r100(565638 / 565640 * 100).ok, '565.638 de 565.640 se ve 100 %: se puede cerrar');
ok(r100(340350 / 340340 * 100).ok, '340.350 de 340.340 (10 kg de balanza) se ve 100 %: se puede cerrar');
ok(!r100(99.9).ok && r100(99.9).diferencia > 0, '99,9 %: no se cierra y dice cuánto falta');
ok(!r100(100.2).ok && r100(100.2).diferencia < 0, '100,2 %: no se cierra (hay kilos de más)');
ok(!ctx.controlCierre({ avance: null, kgMP: 0, procesados: 0 }).ok, 'sin kg del pedido no se cierra');

// Ayer la planta pasó 9mm 20.000 / 8mm 30.000 / descarte 5.000 (cargado como primer parte).
vm.runInContext(`cargasSeguimiento = [{
  Id_Carga_Parcial: 'A-1', Id_Pedido: 'P-AC', Fecha: '2026-12-28',
  PT_Calibres: JSON.stringify({ '9mm': 20000, '8mm': 30000 }), PT_Total: 50000,
  Desc_Bajo_Zaranda: 5000, Desc_Colorimetrica: 0, Desc_Prelimpieza: 0, Desc_Otros: 0 }]`, ctx);
const previo = ctx.yaCargadoProceso('P-AC', null);
ok(previo.pt['9mm'] === 20000 && previo.pt['8mm'] === 30000 && previo.desc.Desc_Bajo_Zaranda === 5000, 'suma lo ya cargado por calibre y por descarte');
ok(ctx.yaCargadoProceso('P-AC', 'A-1').pt['9mm'] === undefined, 'al editar una carga, no se cuenta a sí misma');
// Hoy el acumulado es 32.000 / 40.000 / 7.000 → el parte es 12.000 / 10.000 / 2.000
ok(32000 - previo.pt['9mm'] === 12000 && 40000 - previo.pt['8mm'] === 10000 && 7000 - previo.desc.Desc_Bajo_Zaranda === 2000,
  'el ejemplo de Joni: del acumulado sale el parte del día');

console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
process.exit(fallas ? 1 : 0);
