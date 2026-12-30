// =============================================================================
//  KMZ / KML — contornos de lotes (Google Earth, Fields Area)
// -----------------------------------------------------------------------------
//  Pedido de Pablo (30/12/2026): importar el contorno del lote y ver la
//  superficie del archivo al lado de la que se escribió a mano.
//
//  Todo corre en el celular, sin señal: el KMZ es un ZIP con un .kml adentro
//  (se descomprime con DecompressionStream, que ya trae el navegador) y el KML
//  es texto. No se usa ninguna librería.
//
//  Qué se guarda de cada lote: el contorno SIMPLIFICADO (hasta 100 puntos) y
//  la superficie calculada con el contorno completo. Los lotes van en una
//  sola celda del Sheet (máximo 50.000 caracteres por celda): un contorno de
//  Google Earth puede traer miles de puntos y no entraría.
//
//  Uso:
//    const lotes = await leerArchivoLotes(file)   // [{ nombre, poligono, ha }]
// =============================================================================

const KMZ_MAX_PUNTOS = 100;

// --- ZIP (solo lo necesario para leer un KMZ) --------------------------------
// Se lee el directorio central: los tamaños del encabezado local pueden venir
// en cero cuando el ZIP se escribió "en streaming".
async function archivosDelZip(buffer, inflar) {
    const v = new DataView(buffer);
    let fin = -1;
    for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
        if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    }
    if (fin === -1) throw new Error('El archivo no es un KMZ válido (no es un ZIP).');
    const cantidad = v.getUint16(fin + 10, true);
    let p = v.getUint32(fin + 16, true);
    const salida = [];
    for (let n = 0; n < cantidad; n++) {
        if (v.getUint32(p, true) !== 0x02014b50) break;
        const metodo = v.getUint16(p + 10, true);
        const tamComp = v.getUint32(p + 20, true);
        const largoNombre = v.getUint16(p + 28, true);
        const largoExtra = v.getUint16(p + 30, true);
        const largoComent = v.getUint16(p + 32, true);
        const local = v.getUint32(p + 42, true);
        const nombre = new TextDecoder().decode(new Uint8Array(buffer, p + 46, largoNombre));
        const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        salida.push({ nombre, metodo, datos: new Uint8Array(buffer, ini, tamComp) });
        p += 46 + largoNombre + largoExtra + largoComent;
    }
    for (const a of salida) {
        if (!/\.kml$/i.test(a.nombre)) continue;
        if (a.metodo === 0) a.texto = new TextDecoder().decode(a.datos);
        else if (a.metodo === 8) a.texto = new TextDecoder().decode(await (inflar || inflarDeflate)(a.datos));
    }
    return salida;
}

async function inflarDeflate(bytes) {
    const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(flujo).arrayBuffer());
}

// --- KML ---------------------------------------------------------------------
// Con expresiones regulares y no con DOMParser: así también corre en las
// pruebas (Node no tiene DOMParser) y un KML real es así de simple.
function textoDeEtiqueta(xml, etiqueta) {
    const m = new RegExp('<(?:\\w+:)?' + etiqueta + '\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?' + etiqueta + '>', 'i').exec(xml);
    return m ? m[1] : '';
}

function limpiarTextoKml(t) {
    return String(t || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();
}

// "lon,lat[,alt] lon,lat..." → [[lat, lon], ...]
function coordenadasKml(texto) {
    return String(texto || '').trim().split(/\s+/).map(par => par.split(',').map(Number))
        .filter(c => c.length >= 2 && isFinite(c[0]) && isFinite(c[1]))
        .map(c => [c[1], c[0]]);
}

// Todos los polígonos del KML, con el nombre de su Placemark.
function poligonosDelKml(kml) {
    const salida = [];
    const marcas = String(kml).match(/<(?:\w+:)?Placemark\b[\s\S]*?<\/(?:\w+:)?Placemark>/gi) || [];
    marcas.forEach((pm, i) => {
        const nombre = limpiarTextoKml(textoDeEtiqueta(pm, 'name')) || ('Lote ' + (i + 1));
        const poligonos = pm.match(/<(?:\w+:)?Polygon\b[\s\S]*?<\/(?:\w+:)?Polygon>/gi) || [];
        poligonos.forEach((pol, j) => {
            const exterior = textoDeEtiqueta(pol, 'outerBoundaryIs') || pol;
            const puntos = coordenadasKml(textoDeEtiqueta(exterior, 'coordinates'));
            if (puntos.length < 3) return;
            salida.push({ nombre: poligonos.length > 1 ? `${nombre} (${j + 1})` : nombre, puntosCompletos: puntos });
        });
    });
    return salida;
}

// --- Superficie y simplificación ----------------------------------------------
// Proyección local (equirectangular centrada en el lote) + fórmula del
// polígono. Para un lote de campo el error es menor al 0,5 %.
function superficieHa(puntos) {
    if (!puntos || puntos.length < 3) return 0;
    const R = 6371008.8;
    const lat0 = puntos.reduce((s, p) => s + p[0], 0) / puntos.length * Math.PI / 180;
    const xy = puntos.map(p => [R * p[1] * Math.PI / 180 * Math.cos(lat0), R * p[0] * Math.PI / 180]);
    let a = 0;
    for (let i = 0; i < xy.length; i++) {
        const [x1, y1] = xy[i], [x2, y2] = xy[(i + 1) % xy.length];
        a += x1 * y2 - x2 * y1;
    }
    return Math.abs(a) / 2 / 10000;
}

// Deja como mucho `max` puntos repartidos a lo largo del contorno, con 6
// decimales (unos 10 cm): alcanza para dibujarlo y no llena la celda.
function simplificarPoligono(puntos, max) {
    const tope = max || KMZ_MAX_PUNTOS;
    let pts = puntos.slice();
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length > tope) {
        const paso = pts.length / tope;
        pts = Array.from({ length: tope }, (_, i) => pts[Math.floor(i * paso)]);
    }
    return pts.map(p => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]);
}

function centroPoligono(puntos) {
    const n = puntos.length || 1;
    return {
        lat: Math.round(puntos.reduce((s, p) => s + p[0], 0) / n * 1e6) / 1e6,
        lon: Math.round(puntos.reduce((s, p) => s + p[1], 0) / n * 1e6) / 1e6
    };
}

// --- Entrada ------------------------------------------------------------------
// Acepta el File/Blob elegido (o un ArrayBuffer) y devuelve los lotes.
async function lotesDeKmz(buffer, esKml, inflar) {
    let textos;
    if (esKml) textos = [new TextDecoder().decode(new Uint8Array(buffer))];
    else textos = (await archivosDelZip(buffer, inflar)).filter(a => a.texto).map(a => a.texto);
    const lotes = [];
    textos.forEach(t => poligonosDelKml(t).forEach(p => {
        const poligono = simplificarPoligono(p.puntosCompletos);
        lotes.push({
            nombre: p.nombre,
            ha: Math.round(superficieHa(p.puntosCompletos) * 100) / 100,
            poligono,
            centro: centroPoligono(poligono)
        });
    }));
    return lotes;
}

async function leerArchivoLotes(file) {
    const buffer = await file.arrayBuffer();
    // Un KMZ es un ZIP: empieza con "PK". Cualquier otra cosa se lee como KML.
    const cabeza = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
    const esKml = !(cabeza[0] === 0x50 && cabeza[1] === 0x4b);
    const lotes = await lotesDeKmz(buffer, esKml);
    if (!lotes.length) throw new Error('El archivo no tiene ningún contorno (polígono) de lote.');
    return lotes;
}
