// ============================================================================
//  PEDIDO DE PROCESO (Flujo de Masa) — persistencia en el Sheet
// ----------------------------------------------------------------------------
//  El pedido es la orden que la oficina le manda a la planta para procesar un
//  lote de un Contrato FM: kg de materia prima, merma solicitada, calibres y
//  parámetros de calidad. En la app vive adentro de la carpeta del proceso
//  (Control de Calidad › Flujo de Masa › Contrato FM › N° de Proceso), junto a
//  los controles de calidad de ese proceso.
//
//  UNA HOJA PROPIA, "Pedido_Proceso", que se crea sola la primera vez. Este
//  módulo NO lee ni escribe ninguna otra hoja: los controles de calidad, las
//  cargas y las órdenes de carga quedan exactamente como estaban.
//
//  Se escribe y se lee POR NOMBRE de columna (nunca por posición), así que se
//  pueden agregar columnas al final de COLS_PEDIDO sin romper lo guardado.
//
//  Un proceso tiene UN pedido: Contrato FM + N° de Proceso + Grano no se puede
//  repetir. El N° de Proceso se compara sin espacios, guiones ni mayúsculas
//  ("GI-127" = "gi127"), igual que las carpetas de la app (calidad.js 9-C).
// ============================================================================

var NOMBRE_HOJA_PEDIDOS = "Pedido_Proceso";

var COLS_PEDIDO = ["Id_Pedido", "Fecha", "Grano",
  "Contrato_FM", "Contrato_Produccion", "Contrato_Comercial",
  "N_Proceso", "Planta", "Kg_MP", "Merma_Solicitada",
  "Calibres", "Calidad", "Observaciones",
  "usuario_registro", "Fecha_Registro", "Correo", "Estado_Correo",
  // 27/11/2026: el cierre del proceso ("Finalizado" o vacío = en curso)
  "Estado_Proceso", "Fecha_Finalizado",
  // 07/12/2026: cada calibre con su TD máx. y su observación, como JSON
  // [{"Calibre":"9mm","TD_Max":"7","Obs":"..."}]. "Calibres" se sigue
  // llenando ("9mm, 8mm") para el seguimiento, el mail y los pedidos viejos.
  "Calibres_Detalle",
  // 29/12/2026 (Joni): para quién es el proceso y en qué silos está la MP
  "Cliente", "Silos"];

// SEGUIMIENTO: una fila por carga parcial que manda la planta (kg de producto
// terminado por calibre + kg de descarte por tipo). Cuelga del pedido por
// Id_Pedido. Kg procesados, avance y merma NO se guardan: se calculan.
var NOMBRE_HOJA_SEGUIMIENTO = "Seguimiento_Proceso";
var COLS_SEGUIMIENTO = ["Id_Carga_Parcial", "Id_Pedido", "Fecha",
  "PT_Calibres", "PT_Total",
  "Desc_Bajo_Zaranda", "Desc_Colorimetrica", "Desc_Prelimpieza", "Desc_Otros",
  "Observaciones", "usuario_registro", "Fecha_Registro"];
var COLS_KG_SEGUIMIENTO = ["PT_Total", "Desc_Bajo_Zaranda", "Desc_Colorimetrica", "Desc_Prelimpieza", "Desc_Otros"];

// Lo que el pedido NO puede no tener (el resto es opcional).
var CAMPOS_OBLIGATORIOS_PEDIDO = {
  "Contrato_FM": "el Contrato de Flujo de Masa",
  "N_Proceso": "el N° de Proceso",
  "Planta": "la planta",
  "Kg_MP": "los kg de materia prima a procesar"
};

// La hoja se guarda como TEXTO: así "2026-11-27" no se convierte en fecha,
// "GI-127" no se interpreta, y lo que se lee es exactamente lo que se escribió.
function obtenerHojaTexto(nombre, columnas) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(nombre);
  if (!hoja) {
    hoja = ss.insertSheet(nombre);
    hoja.getRange(1, 1, hoja.getMaxRows(), columnas.length).setNumberFormat("@");
    hoja.getRange(1, 1, 1, columnas.length).setValues([columnas]);
    hoja.setFrozenRows(1);
    return hoja;
  }
  // Columnas agregadas a la lista después de crear la hoja: van al final.
  var actuales = hoja.getRange(1, 1, 1, Math.max(hoja.getLastColumn(), 1)).getDisplayValues()[0]
    .map(function (h) { return String(h).trim(); });
  var faltan = columnas.filter(function (c) { return actuales.indexOf(c) === -1; });
  if (faltan.length) {
    var desde = hoja.getLastColumn() + 1;
    hoja.getRange(1, desde, hoja.getMaxRows(), faltan.length).setNumberFormat("@");
    hoja.getRange(1, desde, 1, faltan.length).setValues([faltan]);
  }
  return hoja;
}

function obtenerHojaPedidos() {
  return obtenerHojaTexto(NOMBRE_HOJA_PEDIDOS, COLS_PEDIDO);
}

function obtenerHojaSeguimiento() {
  return obtenerHojaTexto(NOMBRE_HOJA_SEGUIMIENTO, COLS_SEGUIMIENTO);
}

// Escribe una fila nueva marcada como texto ANTES de escribirla (no appendRow:
// Sheets convertiría "2026-11-27" en fecha y "18,0" en número).
function agregarFilaTexto(hoja, fila) {
  var nro = hoja.getLastRow() + 1;
  if (nro > hoja.getMaxRows()) hoja.insertRowsAfter(hoja.getMaxRows(), 50);
  var rango = hoja.getRange(nro, 1, 1, fila.length);
  rango.setNumberFormat("@");
  rango.setValues([fila]);
}

// Un pedido como objeto por nombre de columna (o null si no está).
function leerPedidoPorId(idPedido) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_PEDIDOS);
  if (!hoja || !idPedido) return null;
  var fila = buscarFilaPorId(hoja, idPedido);
  if (fila === -1) return null;
  var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
  var valores = hoja.getRange(fila, 1, 1, encabezados.length).getDisplayValues()[0];
  var obj = { _fila: fila, _hoja: hoja };
  encabezados.forEach(function (h, i) { obj[String(h).trim()] = valores[i]; });
  return obj;
}

function claveProcesoPedido(valor) {
  return String(valor || "").toUpperCase().replace(/[\s\-_.]/g, "");
}

function respuestaPedido(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function errorPedido(mensaje) {
  return respuestaPedido({ status: "error", message: mensaje });
}

function faltanteDelPedido(data) {
  var faltan = Object.keys(CAMPOS_OBLIGATORIOS_PEDIDO).filter(function (c) {
    return !String(data[c] === undefined || data[c] === null ? "" : data[c]).trim();
  });
  if (faltan.length) return "Falta " + faltan.map(function (c) { return CAMPOS_OBLIGATORIOS_PEDIDO[c]; }).join(", ") + ".";
  return problemaCalibresDetalle(data);
}

// Calibres_Detalle: una lista de {Calibre, TD_Max, Obs}, sin calibres repetidos
// y con TD máx. entre 0 y 100. Se deja como texto JSON normalizado.
function problemaCalibresDetalle(data) {
  var v = data.Calibres_Detalle;
  if (v === undefined || v === null || v === "") return "";
  var lista;
  try { lista = typeof v === "string" ? JSON.parse(v) : v; } catch (e) { return "El detalle de calibres no es válido."; }
  if (!Array.isArray(lista)) return "El detalle de calibres no es válido.";
  var vistos = {};
  var limpia = [];
  for (var i = 0; i < lista.length; i++) {
    var c = lista[i] || {};
    var calibre = String(c.Calibre || "").trim();
    if (!calibre) return "Hay un calibre sin elegir.";
    if (vistos[calibre]) return "El calibre " + calibre + " está repetido.";
    vistos[calibre] = true;
    var td = String(c.TD_Max === undefined || c.TD_Max === null ? "" : c.TD_Max).trim();
    if (td !== "" && (!isFinite(Number(td)) || Number(td) < 0 || Number(td) > 100)) {
      return "El TD máx. de " + calibre + " no es válido.";
    }
    limpia.push({ Calibre: calibre, TD_Max: td, Obs: String(c.Obs || "").trim() });
  }
  data.Calibres_Detalle = JSON.stringify(limpia);
  return "";
}

// Busca otro pedido del mismo proceso (mismo contrato, proceso y grano).
// idPropio: el pedido que se está editando, que no cuenta como repetido.
function pedidoRepetido(hoja, data, idPropio) {
  if (hoja.getLastRow() < 2) return null;
  var valores = hoja.getDataRange().getDisplayValues();
  var col = indicePorNombre(valores[0]);
  var contrato = String(data.Contrato_FM || "").trim().toUpperCase();
  var proceso = claveProcesoPedido(data.N_Proceso);
  var grano = String(data.Grano || "").trim().toUpperCase();
  for (var f = 1; f < valores.length; f++) {
    var fila = valores[f];
    if (idPropio && String(fila[col["Id_Pedido"]]).trim() === String(idPropio).trim()) continue;
    if (String(fila[col["Contrato_FM"]]).trim().toUpperCase() === contrato &&
        claveProcesoPedido(fila[col["N_Proceso"]]) === proceso &&
        String(fila[col["Grano"]]).trim().toUpperCase() === grano) {
      return String(fila[col["Id_Pedido"]]);
    }
  }
  return null;
}

// Arma la fila en el orden de los encabezados QUE TIENE LA HOJA (no de la lista).
function filaDePedido(hoja, data) {
  var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
  return filaSegura(encabezados.map(function (h) {
    var v = data[String(h).trim()];
    return (v === undefined || v === null) ? "" : String(v);
  }));
}

// --- GUARDAR (_accion: "guardar_pedido_proceso") ---------------------------
function guardarPedidoProceso(data) {
  var falta = faltanteDelPedido(data);
  if (falta) return errorPedido(falta);
  if (!data.Id_Pedido) return errorPedido("Falta el identificador del pedido.");

  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(20000); } catch (e) { conLock = false; }
  try {
    var hoja = obtenerHojaPedidos();
    // El mismo pedido que vuelve a llegar (reintento): ya está, no se duplica.
    if (buscarFilaPorId(hoja, data.Id_Pedido) !== -1) return respuestaOk();

    var repetido = pedidoRepetido(hoja, data, null);
    if (repetido) {
      return errorPedido("Ya hay un pedido para el proceso " + data.N_Proceso +
        " del contrato " + data.Contrato_FM + ". Abrilo y editalo en lugar de cargar otro.");
    }

    data.Fecha_Registro = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
    agregarFilaTexto(hoja, filaDePedido(hoja, data));
    return respuestaOk();
  } finally {
    if (conLock) lock.releaseLock();
  }
}

// --- EDITAR (_accion: "actualizar_pedido_proceso") -------------------------
// Pisa solo las columnas que manda la app. El estado del correo no se toca:
// editar un pedido no borra la constancia de que ya se mandó.
function actualizarPedidoProceso(data) {
  var falta = faltanteDelPedido(data);
  if (falta) return errorPedido(falta);

  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(20000); } catch (e) { conLock = false; }
  try {
    var hoja = obtenerHojaPedidos();
    var fila = buscarFilaPorId(hoja, data.Id_Pedido);
    if (fila === -1) return errorPedido("No encontré ese pedido. Puede que lo hayan borrado.");

    var repetido = pedidoRepetido(hoja, data, data.Id_Pedido);
    if (repetido) {
      return errorPedido("Ya hay otro pedido para el proceso " + data.N_Proceso +
        " del contrato " + data.Contrato_FM + ".");
    }

    var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
    var actual = hoja.getRange(fila, 1, 1, encabezados.length).getDisplayValues()[0];
    var nueva = encabezados.map(function (h, i) {
      var nombre = String(h).trim();
      if (nombre === "Id_Pedido" || nombre === "Fecha_Registro" ||
          nombre === "Correo" || nombre === "Estado_Correo" ||
          nombre === "Estado_Proceso" || nombre === "Fecha_Finalizado") return actual[i];
      var v = data[nombre];
      return (v === undefined || v === null) ? actual[i] : String(v);
    });
    hoja.getRange(fila, 1, 1, nueva.length).setValues([filaSegura(nueva)]);
    return respuestaOk();
  } finally {
    if (conLock) lock.releaseLock();
  }
}

// --- BORRAR (_accion: "eliminar_pedido_proceso") ---------------------------
// Un pedido con cargas parciales no se borra: las cargas quedarían sueltas.
function eliminarPedidoProceso(data) {
  if (cargasDelPedido(data.Id_Pedido).length) {
    return errorPedido("Este pedido tiene cargas de seguimiento. Borralas primero si de verdad querés eliminar el pedido.");
  }
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_PEDIDOS);
  if (hoja && data.Id_Pedido) {
    var fila = buscarFilaPorId(hoja, data.Id_Pedido);
    if (fila !== -1) hoja.deleteRow(fila);
  }
  return respuestaOk();
}

// --- LEER (?action=read_pedidos_proceso) -----------------------------------
function leerPedidosProceso() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_PEDIDOS);
  if (!hoja || hoja.getLastRow() < 2) return respuestaPedido([]);
  var valores = hoja.getDataRange().getDisplayValues();
  var encabezados = valores[0].map(function (h) { return String(h).trim(); });
  var pedidos = [];
  for (var f = 1; f < valores.length; f++) {
    var obj = {};
    encabezados.forEach(function (h, i) { if (h) obj[h] = valores[f][i]; });
    if (obj.Id_Pedido) pedidos.push(obj);
  }
  return respuestaPedido(pedidos);
}

// --- CONSTANCIA DEL CORREO ---------------------------------------------------
function marcarEstadoCorreoPedido(idPedido, correo, estado) {
  if (!idPedido) return false;
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_PEDIDOS);
  if (!hoja) return false;
  var fila = buscarFilaPorId(hoja, idPedido);
  if (fila === -1) return false;
  var col = indicePorNombre(hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]);
  if (correo && col["Correo"] !== undefined) hoja.getRange(fila, col["Correo"] + 1).setValue(correo);
  if (col["Estado_Correo"] !== undefined) hoja.getRange(fila, col["Estado_Correo"] + 1).setValue(estado || "Enviado");
  return true;
}

// _accion: "actualizar_estado_correo_pedido" — el correo salió desde el Gmail
// del usuario (no pasó por el backend): solo se deja constancia.
function actualizarEstadoCorreoDePedido(data) {
  try {
    if (!marcarEstadoCorreoPedido(data.Id_Pedido, data.Correo, data.Estado_Correo)) {
      return errorPedido("No se encontró el pedido " + (data.Id_Pedido || ""));
    }
    return respuestaOk();
  } catch (error) {
    Logger.log("No se pudo actualizar el estado del correo del pedido: " + error);
    return errorPedido(error.toString());
  }
}

// ============================================================================
//  SEGUIMIENTO DEL PROCESO (cargas parciales) y CIERRE
// ----------------------------------------------------------------------------
//  Cada carga parcial: fecha, kg de producto terminado por calibre (PT_Calibres,
//  un JSON {"9mm": 40000, "8mm": 26600}, y su suma en PT_Total) y kg de descarte
//  en cuatro tipos fijos. La app calcula con esto:
//      kg procesados    = PT + descartes
//      avance           = procesados / Kg_MP del pedido
//      merma acumulada  = descartes / Kg_MP          (% de la masa total)
//      merma proyectada = descartes / procesados     (contra la merma solicitada)
//  Se cargan desde la oficina, con conexión (no hay cola offline).
// ============================================================================

function cargasDelPedido(idPedido) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_SEGUIMIENTO);
  if (!hoja || !idPedido || hoja.getLastRow() < 2) return [];
  var valores = hoja.getDataRange().getDisplayValues();
  var col = indicePorNombre(valores[0]);
  return valores.slice(1).filter(function (f) {
    return String(f[col["Id_Pedido"]]).trim() === String(idPedido).trim();
  });
}

// Valida y normaliza los kg: números >= 0 como texto plano ("40000"), y que
// la carga tenga algo (no una fila toda en cero).
function normalizarCargaParcial(data) {
  if (!data.Id_Carga_Parcial) return "Falta el identificador de la carga.";
  if (!data.Id_Pedido) return "Falta el pedido al que pertenece la carga.";
  if (!String(data.Fecha || "").trim()) return "Falta la fecha de la carga.";

  var calibres = {};
  if (data.PT_Calibres) {
    try {
      calibres = typeof data.PT_Calibres === "string" ? JSON.parse(data.PT_Calibres) : data.PT_Calibres;
    } catch (e) { return "El detalle de PT por calibre no es válido."; }
  }
  var totalPT = 0;
  for (var c in calibres) {
    var kg = Number(calibres[c]);
    if (!isFinite(kg) || kg < 0) return "Los kg de PT de " + c + " no son válidos.";
    calibres[c] = kg;
    totalPT += kg;
  }
  data.PT_Calibres = JSON.stringify(calibres);
  data.PT_Total = String(totalPT);

  var hayAlgo = totalPT > 0;
  for (var i = 1; i < COLS_KG_SEGUIMIENTO.length; i++) {
    var nombre = COLS_KG_SEGUIMIENTO[i];
    var v = (data[nombre] === undefined || data[nombre] === null || data[nombre] === "") ? 0 : Number(data[nombre]);
    if (!isFinite(v) || v < 0) return "Los kg de " + nombre.replace("Desc_", "").replace(/_/g, " ") + " no son válidos.";
    data[nombre] = String(v);
    if (v > 0) hayAlgo = true;
  }
  if (!hayAlgo) return "La carga no tiene kilos: completá el PT o algún descarte.";
  return "";
}

// La carga solo se puede agregar o cambiar si el pedido existe y no está finalizado.
function problemaDelPedidoParaCargar(idPedido) {
  var pedido = leerPedidoPorId(idPedido);
  if (!pedido) return "No encontré el pedido de este proceso. Puede que lo hayan borrado.";
  if (String(pedido.Estado_Proceso || "").trim() === "Finalizado") {
    return "El proceso está finalizado. Reabrilo para cargar o corregir datos.";
  }
  return "";
}

// --- GUARDAR (_accion: "guardar_carga_parcial") ----------------------------
function guardarCargaParcial(data) {
  var problema = normalizarCargaParcial(data);
  if (problema) return errorPedido(problema);

  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(20000); } catch (e) { conLock = false; }
  try {
    var hoja = obtenerHojaSeguimiento();
    if (buscarFilaPorId(hoja, data.Id_Carga_Parcial) !== -1) return respuestaOk();   // reintento
    problema = problemaDelPedidoParaCargar(data.Id_Pedido);
    if (problema) return errorPedido(problema);
    data.Fecha_Registro = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
    agregarFilaTexto(hoja, filaDePedido(hoja, data));
    return respuestaOk();
  } finally {
    if (conLock) lock.releaseLock();
  }
}

// --- EDITAR (_accion: "actualizar_carga_parcial") --------------------------
function actualizarCargaParcial(data) {
  var problema = normalizarCargaParcial(data);
  if (problema) return errorPedido(problema);

  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(20000); } catch (e) { conLock = false; }
  try {
    var hoja = obtenerHojaSeguimiento();
    var fila = buscarFilaPorId(hoja, data.Id_Carga_Parcial);
    if (fila === -1) return errorPedido("No encontré esa carga. Puede que la hayan borrado.");
    var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
    var actual = hoja.getRange(fila, 1, 1, encabezados.length).getDisplayValues()[0];
    var col = indicePorNombre(encabezados);
    // El pedido de la carga es el que ya tenía: no se puede mudar de proceso.
    problema = problemaDelPedidoParaCargar(actual[col["Id_Pedido"]]);
    if (problema) return errorPedido(problema);
    var nueva = encabezados.map(function (h, i) {
      var nombre = String(h).trim();
      if (nombre === "Id_Carga_Parcial" || nombre === "Id_Pedido" || nombre === "Fecha_Registro") return actual[i];
      var v = data[nombre];
      return (v === undefined || v === null) ? actual[i] : String(v);
    });
    hoja.getRange(fila, 1, 1, nueva.length).setValues([filaSegura(nueva)]);
    return respuestaOk();
  } finally {
    if (conLock) lock.releaseLock();
  }
}

// --- BORRAR (_accion: "eliminar_carga_parcial") ----------------------------
// Con el proceso finalizado no se borra (hay que reabrirlo). Una carga cuyo
// pedido ya no existe sí se puede borrar, para poder limpiarla.
function eliminarCargaParcial(data) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_SEGUIMIENTO);
  if (!hoja || !data.Id_Carga_Parcial) return respuestaOk();
  var fila = buscarFilaPorId(hoja, data.Id_Carga_Parcial);
  if (fila === -1) return respuestaOk();
  var col = indicePorNombre(hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]);
  var idPedido = hoja.getRange(fila, col["Id_Pedido"] + 1, 1, 1).getDisplayValues()[0][0];
  if (leerPedidoPorId(idPedido)) {
    var problema = problemaDelPedidoParaCargar(idPedido);
    if (problema) return errorPedido(problema);
  }
  hoja.deleteRow(fila);
  return respuestaOk();
}

// --- LEER (?action=read_seguimiento_proceso) -------------------------------
function leerSeguimientoProceso() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_SEGUIMIENTO);
  if (!hoja || hoja.getLastRow() < 2) return respuestaPedido([]);
  var valores = hoja.getDataRange().getDisplayValues();
  var encabezados = valores[0].map(function (h) { return String(h).trim(); });
  var cargas = [];
  for (var f = 1; f < valores.length; f++) {
    var obj = {};
    encabezados.forEach(function (h, i) { if (h) obj[h] = valores[f][i]; });
    if (obj.Id_Carga_Parcial) cargas.push(obj);
  }
  return respuestaPedido(cargas);
}

// --- FINALIZAR / REABRIR (_accion: "estado_proceso_pedido") ----------------
// Estado_Proceso: "Finalizado" cierra; "" lo vuelve a dejar en curso.
function cambiarEstadoProceso(data) {
  var nuevo = String(data.Estado_Proceso || "").trim();
  if (nuevo !== "" && nuevo !== "Finalizado") return errorPedido("Estado de proceso desconocido: " + nuevo);
  var hoja = obtenerHojaPedidos();   // se asegura de que existan las columnas del cierre
  var pedido = leerPedidoPorId(data.Id_Pedido);
  if (!pedido) return errorPedido("No encontré el pedido de este proceso.");
  var col = indicePorNombre(hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]);
  // La fecha de cierre la elige la oficina (29/12/2026, Joni): el proceso
  // puede haber terminado antes del día en que se carga. Sin fecha, hoy.
  var hoy = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  var elegida = String(data.Fecha_Finalizado || "").trim();
  if (elegida && !/^\d{4}-\d{2}-\d{2}$/.test(elegida)) return errorPedido("La fecha de cierre no es válida.");
  if (elegida > hoy) return errorPedido("La fecha de cierre no puede ser posterior a hoy.");
  var fecha = nuevo ? (elegida || hoy) : "";
  [["Estado_Proceso", nuevo], ["Fecha_Finalizado", fecha]].forEach(function (par) {
    var celda = hoja.getRange(pedido._fila, col[par[0]] + 1, 1, 1);
    celda.setNumberFormat("@");
    celda.setValues([[par[1]]]);
  });
  return respuestaPedido({ status: "success", Estado_Proceso: nuevo, Fecha_Finalizado: fecha });
}
