// ============================================================================
//  PRUEBAS DEL AVISO DE RESPALDO  (estadoRespaldo, 07_respaldo.gs)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_respaldo.js     (desde esta carpeta)
//
//  Simula Drive en memoria y prueba que el estado del respaldo:
//    - solo se le muestra al dueño del script,
//    - avisa si el último respaldo es viejo, si pesa demasiado poco o si no hay,
//    - no crea la carpeta al leer, y no se confunde con archivos ajenos.
//  NO toca Drive de verdad. NO es parte de la app.
// ============================================================================
const fs = require('fs');
const path = require('path');

const AHORA = Date.now();
const HORA = 3600000;
let archivos = [];
let hayCarpeta = true;
let creoCarpeta = false;

const iterador = lista => { let i = 0; return { hasNext: () => i < lista.length, next: () => lista[i++] }; };
const archivo = (nombre, horasAtras, kb) => ({
  getName: () => nombre,
  getDateCreated: () => new Date(AHORA - horasAtras * HORA),
  getSize: () => kb * 1024
});

// Como en producción: Session no da el mail (falta el permiso userinfo.email),
// el dueño sale de la carpeta de respaldos.
global.DriveApp = {
  getFolderById: () => ({
    getFoldersByName: () => iterador(hayCarpeta ? [{ getFiles: () => iterador(archivos), getOwner: () => ({ getEmail: () => 'Dueno@Empresa.com' }) }] : []),
    getOwner: () => ({ getEmail: () => 'dueno@empresa.com' }),
    createFolder: () => { creoCarpeta = true; }
  })
};
global.Session = { getEffectiveUser: () => ({ getEmail: () => '' }), getScriptTimeZone: () => 'UTC' };
global.ID_CARPETA_MADRE = 'madre';
global.respuestaJsonCalidad = obj => obj;

eval(fs.readFileSync(path.join(__dirname, '07_respaldo.gs'), 'utf8'));

let fallas = 0, pasadas = 0;
function ok(cond, texto) {
  if (cond) { pasadas++; console.log('  ✔ ' + texto); }
  else { fallas++; console.log('  ✘ ' + texto); }
}

console.log('\nQuién lo ve');
archivos = [archivo('BD_BRC_respaldo_2026-11-27_0442.xlsx', 5, 1800)];
ok(estadoRespaldo('').visible === false, 'sin sesión no ve nada');
ok(estadoRespaldo('otro@empresa.com').visible === false, 'otro usuario no ve nada');
ok(estadoRespaldo('dueno@empresa.com').visible === true, 'el dueño sí (sin importar mayúsculas)');

console.log('\nRespaldo al día');
let r = estadoRespaldo('dueno@empresa.com');
ok(r.alerta === false && r.ultimo.kb === 1800 && r.horas === 5, 'respaldo de hace 5 h: sin alerta');

console.log('\nToma el más nuevo, no el primero de la lista');
archivos = [archivo('BD_BRC_respaldo_vieja.xlsx', 60, 1700), archivo('BD_BRC_respaldo_nueva.xlsx', 3, 1750)];
r = estadoRespaldo('dueno@empresa.com');
ok(r.alerta === false && r.ultimo.nombre === 'BD_BRC_respaldo_nueva.xlsx', 'usa el más reciente');

console.log('\nAlertas');
archivos = [archivo('BD_BRC_respaldo_x.xlsx', 50, 1700)];
r = estadoRespaldo('dueno@empresa.com');
ok(r.alerta === true && /50 horas/.test(r.motivo), 'más de 36 h: alerta con las horas');
archivos = [archivo('BD_BRC_respaldo_x.xlsx', 2, 12)];
r = estadoRespaldo('dueno@empresa.com');
ok(r.alerta === true && /12 KB/.test(r.motivo), 'un respaldo de 12 KB: alerta');
archivos = [archivo('otra cosa.pdf', 1, 900)];
r = estadoRespaldo('dueno@empresa.com');
ok(r.alerta === true && /ningún respaldo/.test(r.motivo), 'solo archivos ajenos: cuenta como sin respaldo');
hayCarpeta = false; archivos = [];
r = estadoRespaldo('dueno@empresa.com');
ok(r.alerta === true && !creoCarpeta, 'sin carpeta: alerta, y no la crea');

console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
process.exit(fallas ? 1 : 0);
