// =============================================================================
// NOVEDADES — la campanita del encabezado
// -----------------------------------------------------------------------------
// Lo que cambió en cada versión, contado para los usuarios (no para nosotros).
// Para avisar algo nuevo: agregar una entrada ARRIBA DE TODO en NOVEDADES y
// subir VERSION en sw.js en el mismo commit.
//
//   id         → único y creciente; conviene usar la misma VERSION de sw.js.
//   importante → true: se abre sola una vez, al entrar, para cada usuario.
//                false: solo suma al contador de la campanita.
//
// Qué vio cada usuario se guarda en este dispositivo (localStorage), por email.
// =============================================================================

const NOVEDADES = [
    {
        id: 45,
        version: 'v45',
        fecha: '2026-12-30',
        titulo: 'Informes de Campo: lo que pidió Pablo después de probarlo',
        importante: false,
        items: [
            'Si salís de la app (por ejemplo a WhatsApp) y volvés, se abre el informe que estabas cargando.',
            'Fotos: botón "Sacar foto" para usar la cámara desde la app, y abajo de cada foto podés escribir un texto que queda sobre la imagen (por ejemplo "R3" o "isoca medidora").',
            'Las fotos se guardan también en el servidor cuando hay señal, así se ven desde otro celular o la compu.',
            'Lotes: cada lote tiene su propia provincia y localidad. Podés importar el contorno desde un KMZ o KML (Google Earth, Fields Area) y ver su superficie al lado de la que cargaste. Un KMZ con varios lotes los crea a todos.',
            'En el mapa también podés escribir las coordenadas a mano.',
            'Gira previa: cultivo antecesor (y si está cosechado, en pie o es cobertura) y plagas.',
            'Los informes arrancan por lote, y un lote ya elegido no se puede repetir.',
            'Rinde: si no recontás plantas, usa el conteo de post emergencia del lote y le descontás el % de pérdida de plantas.',
            'Las frases para tocar (malezas, plagas, etc.) se pueden ampliar con "➕ Agregar" y quedan para todos.',
            'Soja y maíz tienen su escala fenológica.'
        ]
    },
    {
        id: 44,
        version: 'v44',
        fecha: '2026-12-29',
        titulo: 'Informes de Campo y Pedido de Proceso: listas, ubicación, Post emergencia y cargas por acumulado',
        importante: false,
        items: [
            'Campaña, Cultivo y Variedad ahora se eligen de una lista. Si falta una opción, tocá "➕ Agregar…" y queda para todos.',
            'La Variedad muestra solo las del cultivo elegido: con Garbanzo aparecen Norteño, Kiara, Kabuli y las que vayan sumando.',
            'Al crear un campo ya no se pide el socio (los socios van en el contrato) ni la distancia entre líneas del lote: esa se mide adentro del informe, al contar plantas.',
            'Cada lote se puede ubicar en el mapa (o con tu ubicación, parado en el lote). Con el primero, la provincia y la localidad del campo se completan solas.',
            'Gira previa: se mide el agua útil de cada lote, en mm o en %, en todos los puntos que quieras, y cada punto puede llevar su ubicación. El mensaje dice el promedio.',
            'Ya no se pide la matrícula profesional.',
            'Siembra: la densidad se saca con varios conteos de semillas o plantas por metro lineal, como la población.',
            'Emergencia y Etapas posteriores ahora son un solo informe: Post emergencia. El estado fenológico del garbanzo usa su propia escala, con la descripción de cada estadio.',
            'Desde R3 se cuentan vainas por planta y desde R5 granos por vaina. Con el peso de 100 granos, la app calcula el rinde estimado (lo podés corregir).',
            'Secado: varios conteos de vainas y el conteo de madurez (verdes, maduras verdes y maduras secas) con el % de madurez.',
            'Seguimiento del proceso: si la planta te pasa el acumulado, elegí "El acumulado total" y la app resta sola lo que ya estaba cargado.',
            'Para finalizar un proceso el avance tiene que dar 100 %; si no, te dice cuántos kilos faltan o sobran. La fecha de cierre la elegís vos.',
            'Pedido de proceso: se suman Cliente y Silos. El PDF lleva arriba el contrato de Flujo de Masa, y la merma va junto a los calibres.',
            'El micrófono para dictar ya no se corta cuando hacés una pausa: tocalo una vez para empezar y otra para terminar.',
            'El micrófono para dictar necesita internet. Sin señal ahora queda en gris y te avisa; mientras tanto podés escribir o usar las frases. Cuando vuelve la señal se habilita solo.',
            'Las fotos, videos y audios que agregás al informe se siguen guardando en el celular aunque no haya señal.'
        ]
    },
    {
        id: 43,
        version: 'v43',
        fecha: '2026-12-18',
        titulo: 'Contratos: buscar por número de contrato',
        importante: false,
        items: [
            'En Contratos, si escribís solo el número (por ejemplo 102), la búsqueda rápida muestra ese contrato y no todas las cartas de porte que empiezan con esos números.'
        ]
    },
    {
        id: 42,
        version: 'v42',
        fecha: '2026-12-11',
        titulo: 'Materia Prima: descargas y patente de cada camión',
        importante: true,
        items: [
            'En los controles de Materia Prima, cada carta de porte ahora tiene Kg Descarga y la diferencia contra los Kg CP, igual que en Producto Terminado.',
            'Cada carta de porte de Materia Prima lleva la patente (chasis) de su camión. También sale en el PDF.',
            'En Contratos hay un filtro nuevo para ver solo Materia Prima o solo Producto Terminado, y columnas con el tipo y la patente. La búsqueda rápida también encuentra por patente.'
        ]
    },
    {
        id: 41,
        version: 'v41',
        fecha: '2026-12-07',
        titulo: 'Pedido de Proceso y Seguimiento: calibres con TD máx. y estimado al terminar',
        importante: true,
        items: [
            'En el pedido, cada calibre se agrega con "+ Agregar calibre" y lleva su TD máx. y una observación particular. El PDF los muestra en una tabla.',
            'Si un control de calidad del proceso da más daño que el TD máx. pedido para ese calibre, el pedido y la carpeta del proceso lo avisan.',
            'En la carga parcial podés sumar un calibre que no estaba en el pedido; en el seguimiento queda marcado "no pedido".',
            'El % de cada calibre y de cada descarte ahora es sobre todo lo procesado (producto terminado + descartes): sumados dan 100 %. Antes el de los calibres daba de más.',
            'Desde el 20 % de avance, cada calibre y descarte muestra cuántos kg daría al terminar si el proceso sigue saliendo igual.'
        ]
    },
    {
        id: 40,
        version: 'v40',
        fecha: '2026-12-02',
        titulo: 'Informes de Campo ordenados por contrato y campo',
        importante: true,
        items: [
            'Producción › Informes de Campo ahora se recorre por carpetas: Contrato de producción → Campo → Informes. El contrato y los campos los creás vos, también sin señal.',
            'Cada campo tiene sus lotes (con hectáreas y distancia entre líneas) y muestra en qué etapa va.',
            'Los informes siguen las etapas de Pablo: Siembra, Emergencia, Etapas posteriores y Secado (siguen Gira previa y Envío de semilla). Cada uno puede ser de todo el campo o por lote.',
            'En Emergencia cargás los conteos de plantas y la app calcula las plantas por hectárea.',
            'Socio y establecimiento salen solos del campo, y en Responsable ya aparecen todos los usuarios (Pablo incluido).'
        ]
    },
    {
        id: 39,
        version: 'v39',
        fecha: '2026-12-02',
        titulo: 'Lo que estás cargando ya no se pierde si se bloquea el teléfono',
        importante: true,
        items: [
            'Si el teléfono se bloquea o cambiás de app en medio de un control de Calidad (Cosecha o Flujo de Masa), al volver la app lo abre tal como lo dejaste, con las fotos.',
            'Lo mismo en Muestreo de Campo: vuelve al muestreo abierto y al punto que estabas cargando, con su foto y su GPS.',
            'Si la sesión venció, lo recupera después de que vuelvas a entrar.',
            'Al guardar o cancelar, la copia se borra sola.'
        ]
    },
    {
        id: 37,
        version: 'v37',
        fecha: '2026-11-27',
        titulo: 'Flujo de Masa: seguimiento de merma y avance',
        importante: false,
        items: [
            'En la carpeta de cada proceso con pedido, "Nueva carga parcial" registra el parte de la planta: PT por calibre y descartes.',
            'Se calcula solo el avance, la merma acumulada y la merma proyectada contra la pedida.',
            'Si la merma proyectada supera la pedida, el proceso lo avisa en su tarjeta.',
            '"Finalizar proceso" lo cierra con la merma final; se puede reabrir.'
        ]
    },
    {
        id: 36,
        version: 'v36',
        fecha: '2026-11-27',
        titulo: 'Flujo de Masa: Pedido de Proceso',
        importante: false,
        items: [
            'Nuevo botón "Nuevo Pedido" en Control de Calidad › Flujo de Masa.',
            'El pedido (kg, merma, calibres y calidad) se guarda en la carpeta del proceso y crea la carpeta si no existía.',
            'Desde la carpeta del proceso se ve el PDF del pedido y se manda por mail a la planta.',
            'Cada proceso muestra si tiene el pedido enviado, sin enviar o si todavía no tiene pedido.'
        ]
    },
    {
        id: 35,
        version: 'v35',
        fecha: '2026-11-27',
        titulo: 'Flujo de Masa: carpetas por proceso',
        importante: false,
        items: [
            'Dentro de cada Contrato FM, los controles ahora se agrupan en una carpeta por N° de Proceso.',
            'Cada carpeta muestra los calibres controlados (por ejemplo, 9mm · 8mm), la planta y las fechas.',
            '"Nuevo Control" adentro de un proceso ya trae completos el contrato y el N° de Proceso.',
            'En el historial de Flujo de Masa se ve el calibre de cada control.'
        ]
    },
    {
        id: 34,
        version: 'v34',
        fecha: '2026-11-11',
        titulo: 'Correcciones en fechas y números',
        importante: false,
        items: [
            'Después de las 21 h, la fecha que se completa sola ya es la de hoy y no la de mañana.',
            'En los Informes de campo, "14.3" se lee como 14,3 (antes salía 143).',
            'Un control de calidad viejo se puede volver a editar aunque la muestra dé 99,99 %.',
            'Los valores en 0 (por ejemplo, 0 % de daño) ya no se borran al guardar.',
            'Editar una Orden de Carga ya no le cambia la fecha de alta.'
        ]
    },
    {
        id: 33,
        version: 'v33',
        fecha: '2026-11-11',
        titulo: 'El asistente tiene cara nueva',
        importante: false,
        items: [
            'El Asistente Braun ahora es un gaucho, con su poncho y su mate.',
            'Tocalo abajo a la derecha para preguntarle cualquier dato de la app.'
        ]
    },
    {
        id: 32,
        version: 'v32',
        fecha: '2026-11-11',
        titulo: 'Módulos con el estilo nuevo',
        importante: false,
        items: [
            'Calidad, Transporte, Orden de Carga, Producción e Informes con la misma imagen que el inicio.',
            'Los filtros de búsqueda funcionan igual que antes, ahora más fáciles de leer.',
            'Las carpetas de contratos de Calidad, más claras.'
        ]
    },
    {
        id: 31,
        version: 'v31',
        fecha: '2026-11-11',
        titulo: 'Nueva imagen de la app',
        importante: true,
        items: [
            'Pantalla de inicio renovada y el logo de Braun en alta calidad.',
            'Nueva letra, más clara para leer en el celular.',
            'Esta campanita: acá vas a ver lo nuevo de cada versión.',
            'La app se actualiza sola en la pantalla de inicio. Si ya escribiste tu contraseña, se actualiza apenas entrás.'
        ]
    },
    {
        id: 30,
        version: 'v30',
        fecha: '2026-11-11',
        titulo: 'Más seguridad en los correos',
        importante: false,
        items: [
            'Los reportes que salen por el servidor llevan tu nombre como remitente.',
            'Al iniciar sesión, la app trae todo lo nuevo y sube lo que tenías pendiente.'
        ]
    },
    {
        id: 29,
        version: 'v29',
        fecha: '2026-11-11',
        titulo: 'Tus datos, más seguros con mala señal',
        importante: false,
        items: [
            'Si corregís un registro que todavía no terminó de subir, la corrección ya no se pierde.',
            'Las fotos de los muestreos se reintentan solas si Drive falla.',
            'Editar un control de calidad viejo ya no borra su PDF.'
        ]
    },
    {
        id: 28,
        version: 'v28',
        fecha: '2026-11-03',
        titulo: 'Copia de seguridad diaria',
        importante: false,
        items: [
            'Todos los días se guarda automáticamente una copia de los datos.',
            'El asistente de IA está disponible solo con la sesión iniciada.'
        ]
    }
];

const NOVEDADES_VISTAS_KEY = 'braun_novedades_vistas_v1';

function novedadesUltimaVista() {
    try {
        const vistas = JSON.parse(localStorage.getItem(NOVEDADES_VISTAS_KEY) || '{}');
        const email = (typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : '';
        return Number(vistas[email || '-']) || 0;
    } catch (e) { return 0; }
}

function novedadesMarcarVistas() {
    try {
        const vistas = JSON.parse(localStorage.getItem(NOVEDADES_VISTAS_KEY) || '{}');
        const email = (typeof usuarioRegistroActual === 'function') ? usuarioRegistroActual() : '';
        vistas[email || '-'] = NOVEDADES.length ? NOVEDADES[0].id : 0;
        localStorage.setItem(NOVEDADES_VISTAS_KEY, JSON.stringify(vistas));
    } catch (e) { /* sin localStorage: el contador vuelve a aparecer, nada más */ }
    actualizarContadorNovedades();
}

function novedadesSinVer() {
    const ultima = novedadesUltimaVista();
    return NOVEDADES.filter(n => n.id > ultima);
}

function actualizarContadorNovedades() {
    const contador = document.getElementById('novedades-contador');
    if (!contador) return;
    const n = novedadesSinVer().length;
    contador.textContent = n > 9 ? '9+' : String(n);
    contador.classList.toggle('hidden', n === 0);
}

function fechaNovedad(iso) {
    const [a, m, d] = String(iso).split('-').map(Number);
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return d + ' ' + meses[(m || 1) - 1] + ' ' + a;
}

function renderNovedades() {
    const lista = document.getElementById('novedades-lista');
    if (!lista) return;
    const ultima = novedadesUltimaVista();
    lista.innerHTML = NOVEDADES.map(n => `
        <article class="novedad${n.id > ultima ? ' novedad-nueva' : ''}">
            <div class="novedad-cabecera">
                <span class="novedad-version">${escapeHtml(n.version)}</span>
                <span class="novedad-fecha">${escapeHtml(fechaNovedad(n.fecha))}</span>
                ${n.id > ultima ? '<span class="novedad-pill">Nuevo</span>' : ''}
            </div>
            <h4 class="novedad-titulo">${escapeHtml(n.titulo)}</h4>
            <ul class="novedad-items">
                ${n.items.map(i => `<li>${escapeHtml(i)}</li>`).join('')}
            </ul>
        </article>`).join('');
}

function abrirNovedades() {
    renderNovedades();
    document.getElementById('modal-novedades').classList.add('active');
}

function cerrarNovedades() {
    document.getElementById('modal-novedades').classList.remove('active');
    novedadesMarcarVistas();
}

// Al entrar al menú: si hay una novedad importante sin ver, se muestra una vez.
function mostrarNovedadesImportantes() {
    actualizarContadorNovedades();
    if (typeof haySesionActiva === 'function' && !haySesionActiva()) return;
    if (novedadesSinVer().some(n => n.importante)) setTimeout(abrirNovedades, 600);
}

// Versión visible en la pantalla de login (la de la novedad más nueva).
function versionActualApp() {
    return NOVEDADES.length ? NOVEDADES[0].version : '';
}

document.addEventListener('DOMContentLoaded', function () {
    const v = document.getElementById('login-version');
    if (v) v.textContent = versionActualApp();
    actualizarContadorNovedades();
});

window.abrirNovedades = abrirNovedades;
window.cerrarNovedades = cerrarNovedades;
