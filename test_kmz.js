// ============================================================================
//  PRUEBAS DE KMZ / KML  (kmz.js)
// ----------------------------------------------------------------------------
//  COMO SE CORRE:   node test_kmz.js     (desde esta carpeta)
//
//  Arma un KML y un KMZ de verdad (ZIP con deflate, como los de Google Earth)
//  con un lote cuadrado de 1.000 m × 1.000 m, y comprueba que se lean los
//  contornos, los nombres y la superficie (100 ha).
//
//  NO es parte de la app: no va en el service worker ni lo carga index.html.
// ============================================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

let pasadas = 0, fallas = 0;
function ok(cond, texto) {
  if (cond) { pasadas++; console.log('  ✔ ' + texto); }
  else { fallas++; console.log('  ✘ ' + texto); }
}

const ctx = { TextDecoder, Uint8Array, DataView, Blob, Response, DecompressionStream, Math, Number, String, Array, Error, RegExp, isFinite };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'kmz.js'), 'utf8'), ctx);

// Un cuadrado de 1 km de lado cerca de Pampa del Infierno (Chaco).
const R = 6371008.8, lat0 = -26.5, lon0 = -61.17;
const dLat = 1000 / R * 180 / Math.PI;
const dLon = 1000 / (R * Math.cos(lat0 * Math.PI / 180)) * 180 / Math.PI;
const cuadrado = [[lat0, lon0], [lat0, lon0 + dLon], [lat0 + dLat, lon0 + dLon], [lat0 + dLat, lon0], [lat0, lon0]];
const coords = pts => pts.map(p => `${p[1]},${p[0]},0`).join(' ');
// Un contorno con muchos puntos (como los de Google Earth): 600 vértices sobre un círculo.
const circulo = Array.from({ length: 600 }, (_, i) => {
  const a = i / 600 * 2 * Math.PI;
  return [lat0 + 0.05 + dLat * Math.sin(a), lon0 + dLon * Math.cos(a)];
});

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Don Ernesto</name>
<Placemark><name><![CDATA[Lote F]]></name><Polygon><outerBoundaryIs><LinearRing>
<coordinates>${coords(cuadrado)}</coordinates></LinearRing></outerBoundaryIs>
<innerBoundaryIs><LinearRing><coordinates>${coords([[lat0, lon0], [lat0, lon0 + 0.001], [lat0 + 0.001, lon0]])}</coordinates></LinearRing></innerBoundaryIs>
</Polygon></Placemark>
<Placemark><name>Lote B &amp; C</name><Polygon><outerBoundaryIs><LinearRing><coordinates>
${coords(circulo)}
</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark><name>Camino</name><LineString><coordinates>${coords(cuadrado)}</coordinates></LineString></Placemark>
</Document></kml>`;

// ZIP mínimo (un archivo, deflate) con encabezado local y directorio central.
function armarKmz(nombre, texto) {
  const datos = Buffer.from(texto, 'utf8');
  const comp = zlib.deflateRawSync(datos);
  const nom = Buffer.from(nombre);
  const crc = zlib.crc32 ? zlib.crc32(datos) : 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(datos.length, 22);
  local.writeUInt16LE(nom.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(datos.length, 24);
  central.writeUInt16LE(nom.length, 28); central.writeUInt32LE(0, 42);
  const inicioCentral = local.length + nom.length + comp.length;
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(1, 8); fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(central.length + nom.length, 12); fin.writeUInt32LE(inicioCentral, 16);
  const todo = Buffer.concat([local, nom, comp, central, nom, fin]);
  return todo.buffer.slice(todo.byteOffset, todo.byteOffset + todo.length);
}

(async function () {
  console.log('\nKML');
  const delKml = await ctx.lotesDeKmz(new TextEncoder().encode(KML).buffer, true);
  ok(delKml.length === 2, 'lee los 2 polígonos y deja afuera la línea (camino)');
  ok(delKml[0].nombre === 'Lote F' && delKml[1].nombre === 'Lote B & C', 'los nombres salen limpios (CDATA y &amp;)');
  ok(Math.abs(delKml[0].ha - 100) < 0.5, 'un cuadrado de 1 km × 1 km da 100 ha (dio ' + delKml[0].ha + ')');
  ok(delKml[0].poligono.length === 4, 'el contorno cerrado se guarda sin repetir el primer punto');
  ok(delKml[1].poligono.length === 100, 'un contorno de 600 puntos se simplifica a 100');
  const haCirculo = Math.PI * 1000 * 1000 / 10000;
  ok(Math.abs(delKml[1].ha - haCirculo) / haCirculo < 0.005, 'la superficie se calcula con el contorno completo (círculo de 1 km de radio ≈ 314 ha, dio ' + delKml[1].ha + ')');
  ok(Math.abs(delKml[0].centro.lat - (lat0 + dLat / 2)) < 1e-5 && Math.abs(delKml[0].centro.lon - (lon0 + dLon / 2)) < 1e-5, 'calcula un punto central para ubicar el lote');
  ok(JSON.stringify(delKml[1].poligono).length < 2600, 'el contorno simplificado entra cómodo en la celda (' + JSON.stringify(delKml[1].poligono).length + ' caracteres)');

  console.log('\nKMZ (ZIP)');
  const kmz = armarKmz('doc.kml', KML);
  const delKmz = await ctx.lotesDeKmz(kmz, false);
  ok(delKmz.length === 2 && Math.abs(delKmz[0].ha - 100) < 0.5, 'descomprime el KMZ y lee lo mismo que el KML');
  const archivo = { name: 'lotes.kmz', arrayBuffer: async () => kmz };
  ok((await ctx.leerArchivoLotes(archivo)).length === 2, 'leerArchivoLotes reconoce el KMZ por su contenido (PK)');
  const kmlSinExt = { name: 'export', arrayBuffer: async () => new TextEncoder().encode(KML).buffer };
  ok((await ctx.leerArchivoLotes(kmlSinExt)).length === 2, 'un KML sin extensión también se lee');
  let error = '';
  try { await ctx.leerArchivoLotes({ name: 'vacio.kml', arrayBuffer: async () => new TextEncoder().encode('<kml></kml>').buffer }); }
  catch (e) { error = e.message; }
  ok(/contorno/.test(error), 'un archivo sin polígonos avisa con un mensaje claro');

  console.log('\n' + pasadas + ' pasaron, ' + fallas + ' fallaron\n');
  process.exit(fallas ? 1 : 0);
})();
