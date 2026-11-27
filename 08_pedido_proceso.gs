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
  "usuario_registro", "Fecha_Registro", "Correo", "Estado_Correo"];

// Lo que el pedido NO puede no tener (el resto es opcional).
var CAMPOS_OBLIGATORIOS_PEDIDO = {
  "Contrato_FM": "el Contrato de Flujo de Masa",
  "N_Proceso": "el N° de Proceso",
  "Planta": "la planta",
  "Kg_MP": "los kg de materia prima a procesar"
};

// La hoja se guarda como TEXTO: así "2026-11-27" no se convierte en fecha,
// "GI-127" no se interpreta, y lo que se lee es exactamente lo que se escribió.
function obtenerHojaPedidos() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(NOMBRE_HOJA_PEDIDOS);
  if (!hoja) {
    hoja = ss.insertSheet(NOMBRE_HOJA_PEDIDOS);
    hoja.getRange(1, 1, hoja.getMaxRows(), COLS_PEDIDO.length).setNumberFormat("@");
    hoja.getRange(1, 1, 1, COLS_PEDIDO.length).setValues([COLS_PEDIDO]);
    hoja.setFrozenRows(1);
    return hoja;
  }
  // Columnas agregadas a COLS_PEDIDO después de crear la hoja: van al final.
  var actuales = hoja.getRange(1, 1, 1, Math.max(hoja.getLastColumn(), 1)).getDisplayValues()[0]
    .map(function (h) { return String(h).trim(); });
  var faltan = COLS_PEDIDO.filter(function (c) { return actuales.indexOf(c) === -1; });
  if (faltan.length) {
    var desde = hoja.getLastColumn() + 1;
    hoja.getRange(1, desde, hoja.getMaxRows(), faltan.length).setNumberFormat("@");
    hoja.getRange(1, desde, 1, faltan.length).setValues([faltan]);
  }
  return hoja;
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
  if (!faltan.length) return "";
  return "Falta " + faltan.map(function (c) { return CAMPOS_OBLIGATORIOS_PEDIDO[c]; }).join(", ") + ".";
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
    // No appendRow: la fila nueva se marca como texto ANTES de escribirla, si
    // no Sheets convierte "2026-11-27" en fecha y "18,0" en número.
    var fila = filaDePedido(hoja, data);
    var nro = hoja.getLastRow() + 1;
    if (nro > hoja.getMaxRows()) hoja.insertRowsAfter(hoja.getMaxRows(), 50);
    var rango = hoja.getRange(nro, 1, 1, fila.length);
    rango.setNumberFormat("@");
    rango.setValues([fila]);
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
          nombre === "Correo" || nombre === "Estado_Correo") return actual[i];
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
function eliminarPedidoProceso(data) {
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
