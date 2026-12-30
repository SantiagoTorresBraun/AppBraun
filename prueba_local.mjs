// ============================================================================
//  PROBAR LA APP EN LA COMPU, SIN TOCAR PRODUCCIÓN
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node prueba_local.mjs        (desde esta carpeta)
//  y se abre        http://localhost:8080
//
//  Levanta la app tal como está en esta carpeta (con los cambios sin publicar)
//  y le pone adelante un BACKEND SIMULADO: nada sale al Apps Script ni al
//  Sheet. Lo que se guarda (órdenes de carga y controles de transporte) queda
//  en el navegador, así que sobrevive a recargar la página.
//
//  - Arranca con la sesión de Santiago iniciada (no pide contraseña).
//  - Trae de ejemplo la OC 2056 con dos camiones, y el camión 1 ya controlado.
//  - Para volver a empezar de cero: http://localhost:8080/?reiniciar
//  - Arriba se ve una franja amarilla "MODO PRUEBA": si no está, NO es esto.
//
//  Lo que no se simula: Calidad, Muestreo, Ticketera, correo y agente
//  devuelven listas vacías u "ok". Sirve para Orden de Carga, Transporte y
//  Pedido de Proceso (Calidad › Flujo de Masa) e Informes de Campo.
//  NO es parte de la app: no va en el service worker ni lo carga index.html.
// ============================================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = Number(process.env.PUERTO) || 8080;
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf'
};

// Corre en el navegador ANTES que la app.
const BACKEND_SIMULADO = String.raw`
(function () {
  var CLAVE = '__prueba_backend';
  if (location.search.indexOf('reiniciar') !== -1) {
    localStorage.clear();
    indexedDB.deleteDatabase && ['BraunDB', 'braun_db', 'AppBraunDB'].forEach(function (n) { try { indexedDB.deleteDatabase(n); } catch (e) {} });
    if (indexedDB.databases) indexedDB.databases().then(function (l) { l.forEach(function (d) { indexedDB.deleteDatabase(d.name); }); });
    history.replaceState(null, '', '/');
  }

  // Sesión iniciada: se entra directo.
  if (!localStorage.getItem('braun_sesion_v1')) {
    localStorage.setItem('braun_sesion_v1', JSON.stringify({
      email: 'santiago.torres@braunrelacionescomerciales.com.ar', nombre: 'Santiago Torres', loginAt: new Date().toISOString()
    }));
  }
  // Sin service worker: en localhost dejaría la app vieja guardada entre pruebas.
  try { Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true }); } catch (e) {}

  function inicial() {
    var lote = function (brc, planta, bolsas, cal) { return { lote_brc: brc, lote_planta: planta, tipo: 'PT', bolsas: bolsas, kg_bolsa: 25, total_kg: bolsas * 25, calibre: cal }; };
    return {
      ordenes: [{
        Id_OC: 'OC-PRUEBA-2056', Nro_OC: 2056, Fecha: '2026-10-30', Destino: 'CAP. CORTES',
        Titular_CP: 'TITULAR DE PRUEBA', Total_Camiones: 2, Total_Bolsas: 3000, Total_Kg: 75000, Estado: 'Generada',
        Camiones: [
          { Id_Camion: 'CAM-PRUEBA-1', especie: 'Poroto Mung', cosecha: '25-26', transportista: 'Transporte A', chofer: 'Chofer A',
            dominio_camion: 'AA000AA', dominio_acoplado: 'AC000AA', flete: 'No', flete_pagador: 'Pagador SA',
            CartasPorte: [
              { productor: 'PRODUCTOR B', productor_cuit: '30-00000000-2', contrato_com: 'CN26-081 B', peso_neto: 26695, observaciones: 'OC 2056 (1069 BLS)',
                Lotes: [lote('4380', 'LT-556 A', 737, '3.5mm'), lote('4450', 'LT-573', 250, '4mm'), lote('4455', 'LT-578 R', 82, '3.5mm')] },
              { productor: 'PRODUCTOR C', productor_cuit: '30-00000000-3', contrato_com: 'CN26-081 C', peso_neto: 9785, observaciones: 'OC 2056 (391 BLS)',
                Lotes: [lote('4381', 'LT-556 B', 391, '3.5mm')] }] },
          { Id_Camion: 'CAM-PRUEBA-2', especie: 'Poroto Mung', cosecha: '25-26', transportista: 'Transporte B', chofer: 'Chofer B',
            dominio_camion: 'BB000BB', dominio_acoplado: 'BC000BB', flete: 'No', flete_pagador: 'Pagador SA',
            CartasPorte: [
              { productor: 'PRODUCTOR C', productor_cuit: '30-00000000-3', contrato_com: 'CN26-081 C', peso_neto: 14575, observaciones: 'OC 2056 (583 BLS)',
                Lotes: [lote('4381', 'LT-556 B', 336, '3.5mm'), lote('4450', 'LT-573', 247, '4mm')] },
              { productor: 'PRODUCTOR A', productor_cuit: '30-00000000-1', contrato_com: 'CN26-081 A', peso_neto: 23925, observaciones: 'OC 2056 (957 BLS)',
                Lotes: [lote('4380', 'LT-556 A', 645, '3.5mm'), lote('4469', 'LT-604 R', 312, '3.5mm')] }] }
        ]
      }],
      cargas: [{
        Id_Carga: 'BC-PRUEBA-1', Fecha: '2026-10-30', Tipo_Carga: 'PT', Nombre_Chofer: 'Chofer A', Patente_Chasis: 'AA000AA',
        Patente_Acoplado: 'AC000AA', ESTATUS: 'ACEPTADO', Kg_Cargados: 36475, Elaboro: 'Lucas Ramis',
        Id_OC: 'OC-PRUEBA-2056', Nro_OC: 2056, Id_Camion_OC: 'CAM-PRUEBA-1', Nro_Camion_OC: 1,
        Productos: [{ producto: 'Poroto Mung', calibre: '3.5mm', tipo: 'PT', lote: '4380', posicion: 'LT-556 A', envase: 'Bolsas', cantidad: 737, kg_envase: 25, total_kg: 18425 }],
        Contratos: [{ contrato_com: 'CN26-081 B', destino: 'CAP. CORTES', kg_cp: 26700, kg_descarga: 0, diferencia_carga: '0' }]
      }, {
        // Materia Prima: cada carta de porte es un camión, con su patente
        Id_Carga: 'BC-PRUEBA-MP', Fecha: '2026-12-05', Tipo_Carga: 'MP', Kg_Cargados: 78250, Elaboro: 'Lucas Ramis',
        Productos: [{ producto: 'Garbanzo', calibre: 'NATURAL', tipo: 'MP', lote: '1353', posicion: 'SB1', total_kg: 78250 }],
        Contratos: [
          { id_contrato: 'CC-PRUEBA-1', contrato_com: 'CN26-104 A', carta_porte: '10136616638', patente_chasis: 'AB123CD', destino: 'OSCAR PEMAN S.A', kg_cp: 40110, kg_descarga: 39980 },
          { id_contrato: 'CC-PRUEBA-2', contrato_com: 'CN26-104 A', carta_porte: '10136617037', patente_chasis: 'AE456FG', destino: 'OSCAR PEMAN S.A', kg_cp: 38140, kg_descarga: 0 }]
      }],
      // Informes de Campo: un contrato con dos campos y dos visitas a Don Manuel
      contratosProd: [{ Id_Contrato: 'CP-PRUEBA-1', Codigo: 'CP26-001', Campania: '2026/27', Cultivo: 'Garbanzo',
        Variedad: 'Norteño', Socios: ['Juan Pérez', 'Agro Las Lomas SA'], Observaciones: '' }],
      camposProd: [
        { Id_Campo: 'CA-PRUEBA-1', Id_Contrato: 'CP-PRUEBA-1', Codigo_Contrato: 'CP26-001', Establecimiento: 'Don Manuel',
          Socio: 'Juan Pérez', Lotes: [{ Lote: '9F', Sup_ha: 45, Dist_cm: 52 }, { Lote: 'M8', Sup_ha: 30, Dist_cm: 52 }, { Lote: 'M9', Sup_ha: 28, Dist_cm: 52 }] },
        { Id_Campo: 'CA-PRUEBA-2', Id_Contrato: 'CP-PRUEBA-1', Codigo_Contrato: 'CP26-001', Establecimiento: 'Ronchi',
          Socio: 'Agro Las Lomas SA', Lotes: [{ Lote: 'L1', Dist_cm: 35 }, { Lote: 'L2', Dist_cm: 35 }] }
      ],
      informes: [
        { Id_Informe: 'IC-PRUEBA-1', Id_Contrato: 'CP-PRUEBA-1', Codigo: 'CP26-001', Cultivo: 'Garbanzo', Variedad: 'Norteño',
          Id_Campo: 'CA-PRUEBA-1', Establecimiento: 'Don Manuel', Socio: 'Juan Pérez', Fecha: '2026-11-10', Tipo: 'siembra',
          Alcance: 'general', Responsable: 'Pablo Suárez', Lotes: [{ Lote: 'Todo el campo', humedad: 'Buena', prof_cm: 5, sem_m: 14.3 }],
          Textos: { inoculado: { valor: 'Muy buena', chips: ['Inoculado en planta'], texto: '' } }, Estado: 'Borrador' },
        { Id_Informe: 'IC-PRUEBA-2', Id_Contrato: 'CP-PRUEBA-1', Codigo: 'CP26-001', Cultivo: 'Garbanzo', Variedad: 'Norteño',
          Id_Campo: 'CA-PRUEBA-1', Establecimiento: 'Don Manuel', Socio: 'Juan Pérez', Fecha: '2026-11-28', Tipo: 'emergencia',
          Alcance: 'lotes', Responsable: 'Pablo Suárez',
          Lotes: [{ Lote: '9F', estadio: 'VC', conteos: [12, 14, 13], metros_conteo: 1, dist_cm: 52, plantas_m: 13, plantas_ha: 250000 },
                  { Lote: 'M8', estadio: 'V1', conteos: [11, 12], metros_conteo: 1, dist_cm: 52, plantas_m: 11.5, plantas_ha: 221154 }],
          Textos: { plagas: { chips: ['Sin plagas de importancia económica'], texto: '' } }, Estado: 'Borrador' }
      ]
    };
  }
  function leer() { try { return JSON.parse(localStorage.getItem(CLAVE)) || inicial(); } catch (e) { return inicial(); } }
  function guardar(e) { localStorage.setItem(CLAVE, JSON.stringify(e)); }
  // Las fotos y firmas no se guardan: no entrarían en el navegador.
  function sinAdjuntos(r) {
    var c = JSON.parse(JSON.stringify(r));
    Object.keys(c).forEach(function (k) { if (typeof c[k] === 'string' && c[k].indexOf('data:') === 0) c[k] = ''; });
    delete c._accion; delete c.id;
    return c;
  }
  if (!localStorage.getItem(CLAVE)) guardar(inicial());

  function responder(obj) {
    return Promise.resolve(new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  }

  var fetchReal = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    var u = String(url && url.url || url);
    // Segunda barrera: si algo igual intentara usar la API de Gmail, se corta.
    if (u.indexOf('gmail.googleapis.com') !== -1) return Promise.reject(new TypeError('Gmail bloqueado en modo prueba'));
    if (u.indexOf('script.google.com') === -1) return fetchReal(url, opts);
    var e = leer();

    if (opts && opts.method === 'POST') {
      var d = {}; try { d = JSON.parse(opts.body); } catch (err) {}
      var accion = d._accion || 'guardar';
      console.log('%c[backend simulado] ' + accion, 'color:#b8860b', d.Id_Carga || d.Id_OC || '');
      if (accion === 'guardar' || accion === 'actualizar' || accion === 'enviar_correo') {
        e.cargas = e.cargas.filter(function (c) { return c.Id_Carga !== d.Id_Carga; });
        e.cargas.unshift(sinAdjuntos(d));
      } else if (accion === 'eliminar') {
        e.cargas = e.cargas.filter(function (c) { return c.Id_Carga !== d.Id_Carga; });
      } else if (accion === 'guardar_oc' || accion === 'actualizar_oc') {
        e.ordenes = e.ordenes.filter(function (o) { return o.Id_OC !== d.Id_OC; });
        var o = sinAdjuntos(d);
        // Como el backend real: un camión sin clave recibe una
        (o.Camiones || []).forEach(function (c, i) { if (!c.Id_Camion) c.Id_Camion = 'uuid-' + Date.now() + '-' + i; });
        e.ordenes.unshift(o);
      } else if (accion === 'eliminar_oc') {
        e.ordenes = e.ordenes.filter(function (o) { return o.Id_OC !== d.Id_OC; });
      } else if (accion === 'guardar_pedido_proceso' || accion === 'actualizar_pedido_proceso') {
        e.pedidos = e.pedidos || [];
        var previo = e.pedidos.filter(function (p) { return p.Id_Pedido === d.Id_Pedido; })[0];
        if (accion === 'guardar_pedido_proceso' && previo) { guardar(e); return responder({ status: 'success' }); }
        var nuevo = sinAdjuntos(d);
        if (previo) { nuevo.Correo = previo.Correo || ''; nuevo.Estado_Correo = previo.Estado_Correo || ''; }
        e.pedidos = e.pedidos.filter(function (p) { return p.Id_Pedido !== d.Id_Pedido; }).concat([nuevo]);
      } else if (accion === 'guardar_contrato_produccion' || accion === 'guardar_campo_produccion' ||
                 accion === 'guardar_informe' || accion === 'actualizar_informe') {
        // Informes de Campo: crear o pisar por Id, como 09_informes_campo.gs
        var conf = accion === 'guardar_contrato_produccion' ? ['contratosProd', 'Id_Contrato']
          : accion === 'guardar_campo_produccion' ? ['camposProd', 'Id_Campo'] : ['informes', 'Id_Informe'];
        var reg = sinAdjuntos(d);
        if (conf[0] === 'informes') { delete reg.Textos_Plano; delete reg._synced; }
        e[conf[0]] = (e[conf[0]] || []).filter(function (x) { return x[conf[1]] !== d[conf[1]]; }).concat([reg]);
      } else if (accion === 'eliminar_contrato_produccion' || accion === 'eliminar_campo_produccion' || accion === 'eliminar_informe') {
        var confB = accion === 'eliminar_contrato_produccion' ? ['contratosProd', 'Id_Contrato']
          : accion === 'eliminar_campo_produccion' ? ['camposProd', 'Id_Campo'] : ['informes', 'Id_Informe'];
        e[confB[0]] = (e[confB[0]] || []).filter(function (x) { return x[confB[1]] !== d[confB[1]]; });
      } else if (accion === 'subir_media_informe') {
        // Fotos de informes: como 09_informes_campo.gs, pero la "URL" es el
        // mismo base64 (acá no hay Drive). Mismo Id + misma versión no duplica.
        e.media = (e.media || []).filter(function (m) { return m.Id_Media !== d.Id_Media; });
        e.media.push({ Id_Media: d.Id_Media, Id_Informe: d.Id_Informe, Tipo: d.Tipo, Nombre: d.Nombre, MimeType: d.MimeType,
          Descripcion: d.Descripcion, Lote: d.Lote, Etiqueta: d.Etiqueta, Version: d.Version, Url: d.Base64,
          Tamanio: Math.round(String(d.Base64 || '').length * 0.75) });
        guardar(e);
        return responder({ status: 'success', Url: d.Base64, File_Id: 'local-' + d.Id_Media });
      } else if (accion === 'eliminar_media_informe') {
        e.media = (e.media || []).filter(function (m) { return m.Id_Media !== d.Id_Media; });
      } else if (accion === 'agregar_opcion_lista') {
        // Listas compartidas: como 10_listas.gs, lo repetido no se duplica.
        e.listas = e.listas || [];
        var igual = function (x, y) { return String(x || '').toLowerCase() === String(y || '').toLowerCase(); };
        if (!e.listas.some(function (o) { return igual(o.Lista, d.Lista) && igual(o.Padre, d.Padre) && igual(o.Valor, d.Valor); }))
          e.listas.push({ Lista: d.Lista, Padre: d.Padre || '', Valor: d.Valor });
      } else if (accion === 'eliminar_pedido_proceso') {
        e.pedidos = (e.pedidos || []).filter(function (p) { return p.Id_Pedido !== d.Id_Pedido; });
      } else if (accion === 'guardar_carga_parcial' || accion === 'actualizar_carga_parcial') {
        e.seguimiento = (e.seguimiento || []).filter(function (c) { return c.Id_Carga_Parcial !== d.Id_Carga_Parcial; }).concat([sinAdjuntos(d)]);
      } else if (accion === 'eliminar_carga_parcial') {
        e.seguimiento = (e.seguimiento || []).filter(function (c) { return c.Id_Carga_Parcial !== d.Id_Carga_Parcial; });
      } else if (accion === 'estado_proceso_pedido') {
        var fecha = d.Estado_Proceso ? (d.Fecha_Finalizado || new Date().toISOString().slice(0, 10)) : '';
        (e.pedidos || []).forEach(function (p) { if (p.Id_Pedido === d.Id_Pedido) { p.Estado_Proceso = d.Estado_Proceso; p.Fecha_Finalizado = fecha; } });
        guardar(e);
        return responder({ status: 'success', Estado_Proceso: d.Estado_Proceso, Fecha_Finalizado: fecha });
      } else if (accion === 'enviar_correo_reporte' || accion.indexOf('actualizar_estado_correo') === 0) {
        // NO sale ningún correo: se anota como si hubiera salido.
        var estado = d.Estado_Correo || ('Enviado a ' + d.Correo + ' (simulado)');
        var esPedido = d.Tipo_Reporte === 'pedido' || accion === 'actualizar_estado_correo_pedido';
        var lista = esPedido ? (e.pedidos || []) : (d.Tipo_Reporte === 'oc' || accion === 'actualizar_estado_correo_oc' ? e.ordenes : e.cargas);
        var campo = esPedido ? 'Id_Pedido' : (lista === e.ordenes ? 'Id_OC' : 'Id_Carga');
        var id = d[campo] || d.Id_Carga;
        lista.forEach(function (r) { if (r[campo] === id) { r.Correo = d.Correo; r.Estado_Correo = estado; } });
        if (accion === 'enviar_correo_reporte') {
          e.correos = (e.correos || []).concat([{ para: d.Correo, cc: d.Correo_Cc, asunto: d.Correo_Asunto,
            adjunto: d.Pdf_Nombre, kb: Math.round(String(d.Pdf_Base64 || '').length * 0.75 / 1024), cuando: new Date().toISOString() }]);
          console.log('%c[correo simulado] NO se mandó nada. Para: ' + d.Correo + ' · ' + d.Correo_Asunto + ' · adjunto ' + d.Pdf_Nombre,
                      'color:#b8860b;font-weight:bold');
        }
      }
      guardar(e);
      return responder({ status: 'success', ok: true });
    }

    if (u.indexOf('action=read_oc') !== -1) return responder(e.ordenes);
    if (u.indexOf('action=read_pedidos_proceso') !== -1) return responder(e.pedidos || []);
    if (u.indexOf('action=read_seguimiento_proceso') !== -1) return responder(e.seguimiento || []);
    if (u.indexOf('action=read_estructura_produccion') !== -1) return responder({ contratos: e.contratosProd || [], campos: e.camposProd || [] });
    if (u.indexOf('action=read_informes') !== -1) return responder(e.informes || []);
    if (u.indexOf('action=read_listas') !== -1) return responder({ opciones: e.listas || [] });
    if (u.indexOf('action=read_media_informes') !== -1) return responder(e.media || []);
    if (/action=read(&|$)/.test(u)) return responder(e.cargas);
    return responder([]);
  };

  // Ningún correo real: tampoco desde el Gmail del usuario (ese camino no pasa
  // por el backend). Se fuerza el plan B, que acá es el backend simulado. Va en
  // DOMContentLoaded porque recién ahí correo.js ya definió la función.
  document.addEventListener('DOMContentLoaded', function () { window.gmailConfigurado = function () { return false; }; });

  // Que nunca se confunda con producción.
  document.addEventListener('DOMContentLoaded', function () {
    var f = document.createElement('div');
    f.textContent = 'MODO PRUEBA — backend simulado: nada llega al Sheet ni sale ningún correo  ·  empezar de cero: /?reiniciar';
    f.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:99999;background:#ffd54f;color:#3e2723;' +
      'font:600 12px system-ui,sans-serif;text-align:center;padding:4px 8px;pointer-events:none';
    document.body.appendChild(f);
  });
})();
`;

http.createServer((req, res) => {
  const ruta = decodeURIComponent(req.url.split('?')[0]);
  if (ruta === '/__backend_simulado.js') {
    res.writeHead(200, { 'Content-Type': TIPOS['.js'], 'Cache-Control': 'no-store' });
    res.end(BACKEND_SIMULADO);
    return;
  }
  const archivo = path.join(RAIZ, ruta === '/' ? 'index.html' : ruta);
  if (!archivo.startsWith(RAIZ)) { res.writeHead(403); res.end(); return; }
  fs.readFile(archivo, (err, datos) => {
    if (err) { res.writeHead(404); res.end('No existe: ' + ruta); return; }
    let cuerpo = datos;
    // El backend simulado va primero que todo lo demás.
    if (path.basename(archivo) === 'index.html') {
      cuerpo = String(datos).replace('<head>', '<head>\n    <script src="/__backend_simulado.js"></script>');
    }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(cuerpo);
  });
}).listen(PUERTO, () => {
  console.log('\n  App Braun en MODO PRUEBA (backend simulado, nada llega al Sheet)');
  console.log('  → http://localhost:' + PUERTO);
  console.log('  → para empezar de cero: http://localhost:' + PUERTO + '/?reiniciar');
  console.log('  (Ctrl+C para cortar)\n');
});
