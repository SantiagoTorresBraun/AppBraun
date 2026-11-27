// ============================================================
// ESPEJO DEL BACKEND EN PRODUCCIÓN
// ============================================================
// Copia fiel del archivo "Código.gs" del proyecto de Apps Script
// "mIGRACION" (ID 18iIQlwh_9BT_HBnhdUgSUw2oGHqytkEI-7bv8UvwJ4dx4hbsZQPnD-vU),
// que está pegado adentro del Sheet BD_BRC.
//
// Sincronizado el 06/10/2026.
//
// La FUENTE DE VERDAD sigue siendo el editor de Apps Script: este archivo es
// una copia para poder leer y revisar el código sin entrar al editor. Si se
// modifica acá, hay que copiarlo al editor y volver a "Implementar → Nueva
// versión" para que la app en producción lo use.
//
// EL ESPEJO SE REEMPLAZA ENTERO, no por partes. Pegar solo los pedazos nuevos
// es como se desincroniza, y así nació el peor bug que tuvo este backend: una
// copia vieja y completa conviviendo con la buena (`Sin titulo 4.gs`). Como
// todos los .gs comparten un único espacio global, ganaba la vieja y anulaba
// las mejoras. Ver INVENTARIO_APPS_SCRIPT.md.
//
// Antes de pisar el editor, conviene copiar lo que hay ahí y compararlo contra
// este archivo: es lo único que detecta un cambio hecho directo en el editor.
//
// Reemplaza a "Codigo-COMPLETO-para-pegar.gs", que quedó desactualizado.
// ============================================================

// ========================================================
// CONFIGURACIÓN DE CARPETAS DE DRIVE  (ÚNICO LUGAR A TOCAR)
// ========================================================
// Todo vive dentro de "APP_Braun_2026" en el Drive de
// santiago.torres@braunrelacionescomerciales.com.ar
//
// Se identifican por ID y NO por nombre: el ID no cambia nunca, aunque la
// carpeta se renombre, se mueva o cambie de dueño. Antes se buscaban por
// nombre y cualquier renombre hacía que la app creara una carpeta nueva
// vacía en la raíz de Mi unidad.
// Para obtener un ID: abrir la carpeta en Drive y copiarlo de la barra de
// direcciones -> https://drive.google.com/drive/folders/ESTE_ES_EL_ID
var ID_CARPETA_MADRE            = "16KZ6y9waJ085okNZtAR9xopGWa392AVN"; // APP_Braun_2026
var ID_SUBCARPETA_FILE          = "19UR340CNxQzAh1HEghgAKR5KldvAcF4S"; // APP_Braun_2026/File
var ID_SUBCARPETA_IMAGES        = "1I1wrnxYh9Z4IUkiMVTl5Hy2b3t6oF-e-"; // APP_Braun_2026/Images

// Las tres carpetas donde la app GUARDA lo nuevo:
var ID_CARPETA_CALIDAD_IMAGES   = "1H7tnYi-9J4R-XpwHCTzUHN3Iq5mMJqVV"; // fotos de Control de Calidad
var ID_CARPETA_CONTRATO_FILES   = "1LqczuwlcwXYINxHYR61UEQ-DsWaEeV9t"; // archivos de Carta de Porte
var ID_CARPETA_PRODUCCION_FILES = ""; // fotos de muestreo — todavía no existe, se crea sola (ver abajo)

// Nombres de respaldo, por si algún ID queda vacío o falla.
var CARPETA_FOTOS_CALIDAD     = "Control de Calidad_Images";
var CARPETA_ARCHIVOS_CONTRATO = "Contrato Comercial_Files_";
var CARPETA_FOTOS_MUESTREO    = "Produccion_Files_";

// Devuelve la carpeta donde guardar, en este orden de preferencia:
//   1) por ID (lo normal y lo confiable)
//   2) si no hay ID o falla, la busca por nombre en todo el Drive
//   3) si tampoco existe, la CREA dentro de la carpeta padre indicada
//      (nunca en la raíz de Mi unidad, que era el problema anterior)
function obtenerCarpetaApp(idCarpeta, nombreRespaldo, idCarpetaPadre) {
  if (idCarpeta) {
    try {
      return DriveApp.getFolderById(idCarpeta);
    } catch (err) {
      Logger.log("El ID de la carpeta '" + nombreRespaldo + "' no sirve (" + idCarpeta + "): " + err +
                 " — se busca por nombre.");
    }
  }

  var encontradas = DriveApp.getFoldersByName(nombreRespaldo);
  if (encontradas.hasNext()) return encontradas.next();

  // No existe: la creamos DENTRO de la carpeta padre, no suelta en Mi unidad.
  var padre;
  try {
    padre = DriveApp.getFolderById(idCarpetaPadre);
  } catch (err) {
    Logger.log("No se pudo abrir la carpeta padre " + idCarpetaPadre + ": " + err);
    padre = DriveApp.getRootFolder();
  }
  var nueva = padre.createFolder(nombreRespaldo);
  Logger.log("Se creó la carpeta '" + nombreRespaldo + "' con ID " + nueva.getId() +
             " — conviene pegar ese ID en la configuración de arriba.");
  return nueva;
}

// ========================================================
// TEXTO QUE VIENE DE LA APP → CELDA
// ========================================================
// appendRow/setValue interpretan un texto que empieza con "=" como fórmula:
// un "Nombre_Chofer" =IMPORTDATA("https://...") se ejecutaría en el Sheet. El
// apóstrofo adelante lo deja como texto (no se ve y getValues lo devuelve sin
// él). Solo "=": "+" y "-" son números negativos o teléfonos y Sheets ya los
// guarda como corresponde.
function celdaSegura(v) {
  return (typeof v === "string" && v.charAt(0) === "=") ? "'" + v : v;
}
function filaSegura(fila) {
  return fila.map(celdaSegura);
}

// Un número que puede ser 0. "valor || ''" convertía el 0 en celda vacía: un
// "% de daño = 0" o una incidencia 0 se perdían al guardar (DAT-11 de la
// auditoría del 30/10).
function numeroOVacio(v) {
  return (v === undefined || v === null) ? "" : v;
}

// ========================================================
// CONFIGURACIÓN DE HOJAS
// ========================================================
var NOMBRE_HOJA_ORDEN = "Orden";
var NOMBRE_HOJA_PRODUCTO = "Producto";
var NOMBRE_HOJA_CONTRATO = "Contrato Comercial";
// NUEVO: módulo Control de Calidad — una hoja por grano.
// Se aceptan varios nombres posibles por si la hoja se llama distinto:
// se usa la primera que exista en el Sheet.
var HOJAS_CALIDAD_POR_GRANO = {
  "GARBANZO":    ["Control Calidad Garbanzo"],
  "POROTO_MUNG": ["Control de Calidad Mung", "Control Calidad Mung", "Control Calidad Poroto Mung"]
};

// ========================================================
// 1. GUARDAR / ACTUALIZAR / ELIMINAR / ENVIAR CORREO (POST)
// ========================================================
function doPost(e) {
  try {
    var rawContent = e.postData.contents;
    var data;
    try {
      data = JSON.parse(rawContent);
    } catch (jsonError) {
      var dec = decodeURIComponent(rawContent);
      if (dec.endsWith('=')) dec = dec.substring(0, dec.length - 1);
      data = JSON.parse(dec);
    }

    var accion = data._accion || "guardar";

    // ==================== CONTROL DE ACCESO (06_acceso.gs) ====================
    // Por defecto en modo "registrar": valida el token pero no rechaza a nadie.
    // Si 06_acceso.gs no está en el proyecto, se sigue como antes en vez de
    // romper todo el backend.
    var acceso = (typeof controlarAcceso === "function")
      ? controlarAcceso(accion, data._token, data.usuario_registro)
      : { email: "", rechazo: null };
    if (acceso.rechazo) return acceso.rechazo;
    delete data._token; // el token no se escribe nunca en ninguna hoja

    // ==================== NUEVO: CONTROL DE CALIDAD ====================
    // Editar los Kg de descarga desde el modulo de Contratos: toca UNA celda,
    // sin pasar por "actualizar" (que borra la carga entera y la reinserta).
    if (accion === "actualizar_kg_descarga") return actualizarKgDescarga(data);

    if (accion === "guardar_calidad")    return guardarCalidad(data);
    if (accion === "actualizar_calidad") return actualizarCalidad(data);
    if (accion === "eliminar_calidad")   return eliminarCalidad(data);
    // ===================================================================

    // ==================== NUEVO: TICKETERA ====================
    if (accion === "crear_ticket")          return crearTicket(data, acceso.email);
    if (accion === "actualizar_ticket")     return actualizarTicket(data, acceso.email);
    if (accion === "responder_ticket")      return responderTicket(data, acceso.email);
    if (accion === "notificar_responsable") return actualizarTicket(data.ticket || data, acceso.email); // compat versión vieja
    // ==================== NUEVO: USUARIOS ======================
    if (accion === "agregar_usuario")  return agregarUsuario(data);
    if (accion === "eliminar_usuario") return eliminarUsuario(data);
    // ==================== NUEVO: AGENTE DE IA ====================
    // El puente hacia Groq vive en 02_agente_ia.gs (ahí está la clave).
    if (accion === "agente_consulta") return consultarAgenteIA(data);
    // Registro de qué se le pregunta al asistente y qué contestó, para poder
    // revisarlo después. Vive en 04_agente_log.gs (hoja "Agente_Log").
    if (accion === "log_agente")   return registrarConsultaAgente(data);
    if (accion === "votar_agente") return votarConsultaAgente(data);
    // ==================== NUEVO: CONTRASEÑAS ====================
    // Login y recuperación por correo. Viven en 03_auth.gs.
    if (accion === "auth_login")           return authLogin(data);
    if (accion === "auth_definir")         return authDefinir(data);
    if (accion === "auth_reset_pedir")     return authResetPedir(data);
    if (accion === "auth_reset_confirmar") return authResetConfirmar(data);
    // ==================== NUEVO: PRODUCCIÓN (muestreo a campo) ====================
    if (accion === "guardar_muestreo")    return guardarMuestreo(data);
    if (accion === "actualizar_muestreo") return actualizarMuestreo(data);
    if (accion === "eliminar_muestreo")   return eliminarMuestreo(data);
    // ==================== PEDIDO DE PROCESO (08_pedido_proceso.gs) ====================
    // Hoja propia ("Pedido_Proceso"); no toca ninguna otra.
    if (accion === "guardar_pedido_proceso")          return guardarPedidoProceso(data);
    if (accion === "actualizar_pedido_proceso")       return actualizarPedidoProceso(data);
    if (accion === "eliminar_pedido_proceso")         return eliminarPedidoProceso(data);
    if (accion === "actualizar_estado_correo_pedido") return actualizarEstadoCorreoDePedido(data);
    // Seguimiento del proceso (cargas parciales) y su cierre, misma hoja aparte
    if (accion === "guardar_carga_parcial")    return guardarCargaParcial(data);
    if (accion === "actualizar_carga_parcial") return actualizarCargaParcial(data);
    if (accion === "eliminar_carga_parcial")   return eliminarCargaParcial(data);
    if (accion === "estado_proceso_pedido")    return cambiarEstadoProceso(data);
    // ==================== NUEVO: ORDEN DE CARGA ====================
    // El paso previo al Control de Transporte. Vive en 05_orden_carga.gs.
    if (accion === "guardar_oc")    return guardarOrdenCarga(data);
    if (accion === "actualizar_oc") return actualizarOrdenCarga(data);
    if (accion === "eliminar_oc")   return eliminarOrdenCarga(data);
    // ==================== NUEVO: PRODUCCIÓN (informes de campo) ====================
    // El otro submódulo de Producción: el informe por visita que hoy se manda
    // por WhatsApp. Ver DOCUMENTACION_PRODUCCION_V2.md
    if (accion === "guardar_informe")     return guardarInformeCampo(data);
    if (accion === "actualizar_informe")  return actualizarInformeCampo(data);
    if (accion === "eliminar_informe")    return eliminarInformeCampo(data);
    // ===========================================================

    if (accion === "eliminar") {
      eliminarPorIdCarga(data.Id_Carga);
      return respuestaOk();
    }

    if (accion === "actualizar") {
      eliminarPorIdCarga(data.Id_Carga); // borra fila vieja + productos/contratos viejos
      guardarRegistroCompleto(data);      // vuelve a insertar con los datos actuales
      return respuestaOk();
    }

    // (La acción vieja "enviar_correo" se borró el 30/10/2026: ningún .js la
    // usaba, y mandaba correos a cualquier lista de destinatarios sin el tope
    // ni la constancia de enviar_correo_reporte. SEC-03 de la segunda auditoría.)

    // ==================== ENVÍO DEL REPORTE CON PDF ADJUNTO ====================
    // Lo usa correo.js como plan B cuando no puede mandar el mail desde el Gmail
    // del usuario. NO vuelve a guardar el registro: solo manda el correo (con el
    // PDF que arma el navegador) y deja constancia en la columna Estado_Correo.
    if (accion === "enviar_correo_reporte") return enviarReportePorCorreo(data, acceso.email);

    // El correo salió desde el Gmail del usuario: solo hay que anotar el estado.
    if (accion === "actualizar_estado_correo") return actualizarEstadoCorreoDeCarga(data);
    if (accion === "actualizar_estado_correo_calidad") return actualizarEstadoCorreoDeCalidad(data);
    if (accion === "actualizar_estado_correo_oc") return actualizarEstadoCorreoDeOC(data);   // 05_orden_carga.gs
    // ==========================================================================

    // accion === "guardar" (caso normal, registro nuevo de Control de Carga).
    // IMPORTANTE: solo si la acción es exactamente "guardar" — antes cualquier
    // acción desconocida caía acá y escribía filas vacías en la hoja "Orden".
    if (accion === "guardar") {
      guardarRegistroCompleto(data);
      return respuestaOk();
    }

    return ContentService.createTextOutput(JSON.stringify({ "status": "error", "message": "Acción desconocida: " + accion }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    Logger.log("Error crítico: " + error.toString());
    return ContentService.createTextOutput(JSON.stringify({"status": "error", "message": error.toString()}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function respuestaOk() {
  return ContentService.createTextOutput(JSON.stringify({"status": "success"}))
    .setMimeType(ContentService.MimeType.JSON);
}

// --- Inserta la fila en "Orden" + filas relacionadas en "Producto" y "Contrato Comercial" ---
function guardarRegistroCompleto(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheetOrden = ss.getSheetByName(NOMBRE_HOJA_ORDEN);
  var sheetProducto = ss.getSheetByName(NOMBRE_HOJA_PRODUCTO);
  var sheetContrato = ss.getSheetByName(NOMBRE_HOJA_CONTRATO);

  // IDEMPOTENCIA: si ya existe una fila con este Id_Carga, no se inserta otra.
  // El mismo POST puede llegar dos veces (cola offline que reintenta, red
  // inestable, doble toque en Guardar, o el reintento del front cuando no pudo
  // leer la respuesta). Los módulos de Calidad, Producción y Ticketera ya tenían
  // este chequeo; Control de Carga era el único que podía duplicar la carga.
  // Ojo: la acción "actualizar" borra la fila vieja ANTES de llamar acá, así que
  // este chequeo no interfiere con las ediciones.
  //
  // EL CHEQUEO SOLO NO ALCANZA: Apps Script atiende varios POST a la vez, así que
  // dos pedidos con el mismo Id_Carga podían leer "no existe" ANTES de que
  // cualquiera de los dos escribiera, y terminaban insertando los dos.
  // Así se duplicó BC-1787247191230 (3 filas en "Orden", 9 productos y 3
  // contratos para una sola carga real). Por eso el chequeo y el appendRow van
  // adentro de un LOCK: el segundo pedido espera, vuelve a mirar, encuentra la
  // fila y se va sin escribir.
  // HALLAZGO 6: las fotos van a Drive y en la celda queda la URL.
  //
  // Va ANTES del lock a proposito: subir 10 imagenes tarda varios segundos y
  // no hay que tener a los demas pedidos esperando por eso.
  //
  // Pero primero se mira si la carga ya existe. Sin ese chequeo, un reintento
  // de la cola offline subiria las 10 fotos de nuevo antes de descubrir -ya
  // adentro del lock- que la fila estaba, y dejaria 10 archivos huerfanos en
  // Drive por cada reintento. El chequeo de adentro del lock sigue estando:
  // este de aca cubre el reintento (lo comun), el de alla cubre la carrera
  // real entre dos pedidos simultaneos (lo raro).
  if (!data.Id_Carga || buscarFilaPorId(sheetOrden, data.Id_Carga) === -1) {
    try {
      subirImagenesDeCarga(data);
    } catch (errFotos) {
      // Que falle Drive no puede impedir que se guarde la carga: las imagenes
      // quedan en base64 en la celda, como antes, y la carga se guarda igual.
      Logger.log("Fotos a Drive fallaron, se guardan en la celda: " + errFotos);
    }
  }

  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(30000); } catch (errLock) { conLock = false; }

  try {
    if (data.Id_Carga && buscarFilaPorId(sheetOrden, data.Id_Carga) !== -1) {
      return; // ya estaba: no se duplica (el finally libera el lock igual)
    }
    insertarFilaOrden(sheetOrden, data);
    escribirVinculoOC(sheetOrden, sheetOrden.getLastRow(), data);
    // Sin flush, la fila recién agregada puede no verla todavía el pedido que
    // entra atrás nuestro, y volveríamos a tener dos filas.
    SpreadsheetApp.flush();
  } finally {
    if (conLock) lock.releaseLock();
  }

  guardarProductosYContratos(sheetProducto, sheetContrato, data);
}

// ---- Fila principal en "Orden" ----
function insertarFilaOrden(sheetOrden, data) {
  // Mapeo EXACTO al orden real de columnas de tu hoja "Orden".
  // Archivo, PDF, CP1-CP5 y "Estado" no los envía el frontend hoy: quedan vacíos.
  // Tipo_Carga se agrega al FINAL (columna 37) — ver nota más abajo sobre agregarla en la hoja.
  sheetOrden.appendRow(filaSegura([
    data.Id_Carga || "",
    data.Fecha || "",
    "",                              // Archivo (no usado por el front actualmente)
    "",                              // PDF (no usado por el front actualmente)
    data.Nombre_Chofer || "",
    data.Patente_Chasis || "",
    data.Patente_Acoplado || "",
    data.Firma_Chofer || "",
    data.Aplica_Etiqueta || "",
    data.Lona_Protege || "",
    data.Piso_Libre_Suciedad || "",
    data.Libre_Oxido || "",
    data.Chasis_Secos_Insectos || "",
    data.Exentos_Hongos || "",
    data.Aislante_Piso || "",
    data.ESTATUS || "",
    data.Firma_Control || "",
    data.Elaboro || "",
    data.Indicaciones_Descarga || "",
    data.Foto_Frente || "",          // Foto1
    data.Foto_Culo || "",            // Foto2
    data.Foto_Interior_Chasis || "", // Foto3
    data.Foto_Interior_Acoplado || "",// Foto4
    data.Foto_Proceso_Carga || "",   // Foto5
    data.Foto_Etiqueta_Bolsa || "",  // Foto6
    data.Foto_Camion_Cargado || "",  // Foto7
    data.Foto_Ticket_Balanza || "",  // Foto8
    data.Kg_Cargados || 0,
    "",                              // Estado (columna separada de ESTATUS, no usada por el front hoy)
    "", "", "", "", "",              // CP1..CP5 (reemplazados por la hoja "Contrato Comercial")
    data.Correo || "",
    data.Estado_Correo || "",
    data.Tipo_Carga || ""            // Columna extra: agregarla al final de "Orden" (ver nota)
  ]));
}

// ---- Vínculo con la Orden de Carga ----
// El control de transporte que planta hace sobre un camión de una OC. Va en
// columnas propias al final de "Orden", y a diferencia de insertarFilaOrden()
// se escribe y se lee POR NOMBRE de encabezado (hallazgo 9): si la columna no
// existe la crea obtenerColumnaPorNombre(), así que no hay que tocar el Sheet a
// mano. Un control sin OC (los de siempre) no escribe nada.
//   Id_OC / Id_Camion_OC   → las claves técnicas (no cambian al editar la OC)
//   Nro_OC / Nro_Camion_OC → lo que lee la gente: "OC 2056 · camión 2"
var COLUMNAS_VINCULO_OC = ["Id_OC", "Nro_OC", "Id_Camion_OC", "Nro_Camion_OC"];

function escribirVinculoOC(sheetOrden, fila, data) {
  if (!data.Id_OC) return;
  COLUMNAS_VINCULO_OC.forEach(function (nombre) {
    var col = obtenerColumnaPorNombre(sheetOrden, nombre);
    sheetOrden.getRange(fila, col).setValue(data[nombre] || "");
  });
}

// Filas relacionadas. Van FUERA del lock: subir los archivos de Carta de Porte a
// Drive puede tardar varios segundos y no hay que bloquear a los demás pedidos.
// Solo llega acá el pedido que realmente insertó la fila en "Orden".
function guardarProductosYContratos(sheetProducto, sheetContrato, data) {
  // ---- Productos ----
  if (data.Productos && Array.isArray(data.Productos)) {
    data.Productos.forEach(function(p) {
      sheetProducto.appendRow(filaSegura([
        Utilities.getUuid(),
        data.Id_Carga || "",
        p.producto || "",
        p.calibre || "",
        p.tipo || "",
        p.lote || "",
        p.posicion || "",
        p.envase || "",
        p.cantidad || "",
        p.kg_envase || "",
        p.total_kg || ""
      ]));
    });
  }

  // ---- Contratos ----
  if (data.Contratos && Array.isArray(data.Contratos)) {
    data.Contratos.forEach(function(c) {
      var idContrato = Utilities.getUuid();
      // El front manda el campo "archivo_cp": o bien un data:...;base64 recién
      // elegido por el usuario (hay que subirlo a Drive), o bien la ruta/URL
      // que ya vino de un archivo existente (se conserva tal cual).
      var archivoCp = c.archivo_cp || "";
      if (archivoCp.indexOf("data:") === 0) {
        archivoCp = guardarArchivoContratoEnDrive(idContrato, archivoCp);
      }
      sheetContrato.appendRow(filaSegura([
        idContrato,
        data.Id_Carga || "",
        c.contrato_com || "",
        c.contrato_cli || "",
        c.carta_porte || "",
        c.destino || "",
        c.kg_cp || "",
        c.observaciones_cp || "", // Observaciones CP — se usa sobre todo en cargas MP
        c.kg_descarga || "",
        archivoCp                 // Columna "CP" real = archivo adjunto Carta de Porte (NO diferencia_carga)
      ]));
    });
  }
}

// --- Elimina todas las filas relacionadas a un Id_Carga en las 3 hojas ---
function eliminarPorIdCarga(idCarga) {
  if (!idCarga) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  borrarFilasPorColumna(ss.getSheetByName(NOMBRE_HOJA_ORDEN), 0, idCarga);
  borrarFilasPorColumna(ss.getSheetByName(NOMBRE_HOJA_PRODUCTO), 1, idCarga);
  borrarFilasPorColumna(ss.getSheetByName(NOMBRE_HOJA_CONTRATO), 1, idCarga);
}

function borrarFilasPorColumna(sheet, indiceColumna, valorBuscado) {
  var datos = sheet.getDataRange().getValues();
  // Recorremos de abajo hacia arriba para poder borrar sin romper los índices
  for (var i = datos.length - 1; i >= 1; i--) {
    if (datos[i][indiceColumna] == valorBuscado) {
      sheet.deleteRow(i + 1); // +1 porque las filas de sheet arrancan en 1, no en 0
    }
  }
}

// ============================================================================
// ENVÍO DEL REPORTE DE CARGA CON EL PDF ADJUNTO
// ----------------------------------------------------------------------------
// El PDF NO se arma acá: lo genera el navegador con jsPDF (la misma función del
// botón "Descargar PDF") y llega en data.Pdf_Base64. Así el adjunto es
// exactamente el reporte que ya conocen los operarios, sin duplicar el diseño.
//
// Este envío sale desde la cuenta que autorizó el script, así que se completan
// dos cosas para que el destinatario sepa quién lo mandó de verdad:
//   - name    : el nombre del usuario logueado en la app
//   - replyTo : su correo, para que "Responder" le llegue a él y no al script
// (El envío desde el Gmail propio del usuario lo hace correo.js en el frontend;
//  esta función es el plan B para cuando eso no se puede.)
// ============================================================================
// ----------------------------------------------------------------------------
// ANTIDUPLICADO DE CORREOS
// ----------------------------------------------------------------------------
// Mandar un mail NO es idempotente: si el mismo pedido llega dos veces, salen
// dos mails. Y llega dos veces más seguido de lo que parece:
//   - enviarAlBackend() de app.js reintenta a ciegas cuando no puede leer la
//     respuesta (pensado para guardar, que sí es idempotente);
//   - el envío automático al guardar y el botón del modal pueden pisarse;
//   - Apps Script atiende varios POST a la vez.
// Todas las demás acciones de escritura de este backend ya tenían su guarda
// (Id_Carga, Id_Calidad, id_ticket, Id_Muestreo); esta era la única sin nada.
//
// Se recuerda por unos minutos qué se mandó (registro + destinatario + asunto).
// Un reenvío deliberado más tarde sigue funcionando: la marca ya expiró.
var VENTANA_ANTIDUPLICADO_CORREO_SEG = 300;

function claveEnvioCorreo(data) {
  var partes = [
    data.Tipo_Reporte || "carga",
    data.Id_Carga || data.Id_Calidad || data.Id_OC || "",
    String(data.Correo || "").trim().toLowerCase(),
    String(data.Correo_Asunto || "")
  ].join("|");
  // La clave del caché no admite cualquier largo: se resume a un hash corto.
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, partes);
  var hash = bytes.reduce(function (t, b) { return t + ("0" + (b & 0xFF).toString(16)).slice(-2); }, "");
  return "mail_" + hash;
}

// emailAutenticado: el dueño del token de sesión (06_acceso.gs), o "" si el
// pedido llegó sin token válido (posible solo en modo "registrar").
function enviarReportePorCorreo(data, emailAutenticado) {
  // Se valida ANTES de tocar el antiduplicado: si falta el destinatario no hubo
  // envío, y no hay que dejar una marca que después bloquee el reintento bueno.
  if (!data.Correo) return respuestaErrorCorreo("Falta el correo del destinatario");
  if (typeof problemaDelCorreo === "function") {
    var problema = problemaDelCorreo(data);
    if (problema) return respuestaErrorCorreo(problema);
  }
  // Las respuestas van a quien mandó el reporte de verdad, no a lo que diga el
  // pedido. La app ya manda su propio correo acá; esto solo cierra el desvío.
  if (emailAutenticado) data.Correo_Reply_To = emailAutenticado;
  data._emailAutenticado = emailAutenticado || "";

  // Lo que el servidor decide y no el pedido (06_acceso.gs): remitente, HTML
  // permitido, adjunto PDF de verdad y tope diario.
  if (typeof sanearHtmlCorreo === "function") {
    data.Correo_Nombre_Remitente = nombreRemitenteCorreo(emailAutenticado);
    data.Correo_Cuerpo_Html = sanearHtmlCorreo(data.Correo_Cuerpo_Html);
    if (data.Pdf_Base64 && !esPdfBase64(data.Pdf_Base64)) {
      return respuestaErrorCorreo("El adjunto no es un PDF.");
    }
    if (emailAutenticado && correosEnviadosHoy(emailAutenticado) >= CORREO_MAX_POR_DIA) {
      return respuestaErrorCorreo("Llegaste al máximo de " + CORREO_MAX_POR_DIA +
        " correos por día enviados desde el servidor. Mandalo desde tu Gmail o probá mañana.");
    }
  }

  var cache = CacheService.getScriptCache();
  var clave = claveEnvioCorreo(data);

  // El chequeo y la marca van adentro de un lock: sin él, dos pedidos
  // simultáneos leen "no se mandó" antes de que cualquiera marque, y salen los dos.
  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(20000); } catch (errLock) { conLock = false; }

  try {
    if (cache.get(clave)) {
      Logger.log("Correo duplicado descartado: " + clave);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success", duplicado: true,
        message: "Ese reporte ya se envió hace instantes; no se mandó de nuevo."
      })).setMimeType(ContentService.MimeType.JSON);
    }
    // Se marca ANTES de mandar para que un pedido gemelo que entre ahora lo vea.
    // Si el envío falla, la marca se borra abajo y se puede reintentar.
    cache.put(clave, "1", VENTANA_ANTIDUPLICADO_CORREO_SEG);
  } finally {
    if (conLock) lock.releaseLock();
  }

  try {
    return enviarReportePorCorreoInterno(data);
  } catch (error) {
    try { cache.remove(clave); } catch (e) { }
    Logger.log("No se pudo enviar el reporte por correo: " + error);
    return respuestaErrorCorreo(error.toString());
  }
}

// Hace el envío de verdad. NO atrapa los errores a propósito: los deja subir a
// enviarReportePorCorreo(), que es quien tiene que borrar la marca del
// antiduplicado para que un reintento posterior pueda salir.
function enviarReportePorCorreoInterno(data) {
  {
    var asunto = data.Correo_Asunto || ("Control de Transporte - " + (data.Id_Carga || ""));
    var html = data.Correo_Cuerpo_Html || "";
    var opciones = { name: data.Correo_Nombre_Remitente || "Control de Transporte Braun" };

    if (html) {
      opciones.htmlBody = html;
    }
    if (data.Correo_Reply_To) opciones.replyTo = data.Correo_Reply_To;
    if (data.Correo_Cc) opciones.cc = data.Correo_Cc;

    if (data.Pdf_Base64) {
      var b64 = String(data.Pdf_Base64);
      if (b64.indexOf("data:") === 0) b64 = b64.substring(b64.indexOf(",") + 1);
      var nombrePdf = String(data.Pdf_Nombre || ("Reporte_Carga_" + (data.Id_Carga || "Braun")))
        .replace(/[\\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\.pdf$/i, "") + ".pdf";
      opciones.attachments = [Utilities.newBlob(Utilities.base64Decode(b64), "application/pdf", nombrePdf)];
    }

    var cuerpoTexto = html
      ? "Abrí este correo con un cliente que soporte HTML. El reporte completo va en el PDF adjunto."
      : ("Reporte de control de carga " + (data.Id_Carga || "") + ". El detalle completo va en el PDF adjunto.");

    MailApp.sendEmail(data.Correo, asunto, cuerpoTexto, opciones);

    // Constancia de quién lo mandó y a quién (06_acceso.gs). No lanza errores.
    if (typeof registrarCorreoEnviado === "function") registrarCorreoEnviado(data, data._emailAutenticado);

    // A PARTIR DE ACÁ EL CORREO YA SALIÓ Y NO SE PUEDE DESHACER.
    // Por eso dejar la constancia en la planilla va en su propio try: si falla
    // (la hoja no está, se cortó la red con el Sheet), NO puede propagarse el
    // error, porque el que llama borraría la marca del antiduplicado y el
    // reintento mandaría un SEGUNDO correo al destinatario. Perder la constancia
    // es molesto; mandar el reporte dos veces al cliente es peor.
    try {
      var estado = data.Estado_Correo || ("Enviado " + fechaHoraCorreo() + " a " + data.Correo + " (vía app)");
      if (data.Tipo_Reporte === "calidad") {
        marcarEstadoCorreoCalidad(data.Id_Calidad, data.Grano, data.Correo, estado);
      } else if (data.Tipo_Reporte === "oc") {
        marcarEstadoCorreoOC(data.Id_OC, data.Correo, estado);   // 05_orden_carga.gs
      } else if (data.Tipo_Reporte === "pedido") {
        marcarEstadoCorreoPedido(data.Id_Pedido, data.Correo, estado);   // 08_pedido_proceso.gs
      } else {
        marcarEstadoCorreo(data.Id_Carga, data.Correo, estado);
      }
    } catch (errEstado) {
      Logger.log("El correo salió pero no se pudo dejar constancia en la planilla: " + errEstado);
    }

    return respuestaOk();
  }
}

// El correo ya salió desde el Gmail del usuario: solo se deja constancia.
function actualizarEstadoCorreoDeCarga(data) {
  try {
    var encontrado = marcarEstadoCorreo(data.Id_Carga, data.Correo, data.Estado_Correo);
    if (!encontrado) return respuestaErrorCorreo("No se encontró el registro " + (data.Id_Carga || ""));
    return respuestaOk();
  } catch (error) {
    Logger.log("No se pudo actualizar el estado del correo: " + error);
    return respuestaErrorCorreo(error.toString());
  }
}

// Igual que la anterior, pero para un control de CALIDAD.
function actualizarEstadoCorreoDeCalidad(data) {
  try {
    var encontrado = marcarEstadoCorreoCalidad(data.Id_Calidad, data.Grano, data.Correo, data.Estado_Correo);
    if (!encontrado) return respuestaErrorCorreo("No se encontró el control de calidad " + (data.Id_Calidad || ""));
    return respuestaOk();
  } catch (error) {
    Logger.log("No se pudo actualizar el estado del correo de calidad: " + error);
    return respuestaErrorCorreo(error.toString());
  }
}

// Deja constancia del envío en la hoja de calidad del grano.
// A diferencia de "Orden", acá las columnas se ubican POR NOMBRE (así funciona
// todo el módulo de calidad). Si la hoja todavía no tiene "Correo" y
// "Estado_Correo", se agregan al final: son dos columnas nuevas, no se toca
// ninguna de las existentes.
function marcarEstadoCorreoCalidad(idCalidad, grano, correo, estado) {
  if (!idCalidad) return false;
  var hoja = obtenerHojaCalidad(grano || "GARBANZO");
  if (!hoja) return false;

  var fila = buscarFilaPorIdCalidad(hoja, idCalidad);
  if (fila === -1) return false;

  var colCorreo = obtenerColumnaPorNombre(hoja, "Correo");
  var colEstado = obtenerColumnaPorNombre(hoja, "Estado_Correo");

  if (correo) hoja.getRange(fila, colCorreo).setValue(correo);
  hoja.getRange(fila, colEstado).setValue(estado || "Enviado");
  return true;
}

// Devuelve el número de columna cuyo encabezado coincide; si no existe, la crea
// al final y devuelve la nueva posición.
function obtenerColumnaPorNombre(hoja, nombre) {
  var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
  for (var c = 0; c < encabezados.length; c++) {
    if (String(encabezados[c]).trim() === nombre) return c + 1;
  }
  var nueva = hoja.getLastColumn() + 1;
  hoja.getRange(1, nueva).setValue(nombre);
  return nueva;
}

// Escribe Correo (columna 35) y Estado_Correo (columna 36) de la hoja "Orden".
function marcarEstadoCorreo(idCarga, correo, estado) {
  if (!idCarga) return false;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_ORDEN);
  var fila = buscarFilaPorId(sheet, idCarga);
  if (fila === -1) return false;
  if (correo) sheet.getRange(fila, 35).setValue(correo);
  sheet.getRange(fila, 36).setValue(estado || "Enviado");
  return true;
}

function fechaHoraCorreo() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm");
}

function respuestaErrorCorreo(mensaje) {
  return ContentService.createTextOutput(JSON.stringify({ status: "error", message: mensaje }))
    .setMimeType(ContentService.MimeType.JSON);
}

// ========================================================
// 2. LEER HISTORIAL (GET) - hace el "join" de las 3 hojas
// ========================================================
function doGet(e) {
  try {
    // ==================== CONTROL DE ACCESO (06_acceso.gs) ====================
    // Igual que en doPost. Sin ?action es la lectura del historial de cargas.
    var parametros = (e && e.parameter) || {};
    var acceso = (typeof controlarAcceso === "function")
      ? controlarAcceso(parametros.action || "read", parametros._token, "")
      : { email: "", rechazo: null };
    if (acceso.rechazo) return acceso.rechazo;

    // ==================== NUEVO: CONTROL DE CALIDAD ====================
    // Si la app pide ?action=read_calidad, respondemos la hoja de calidad
    // y NO el historial de cargas.
    if (e && e.parameter && e.parameter.action === "read_calidad") {
      return leerCalidad();
    }
    // ==================== NUEVO: TICKETERA ====================
    if (e && e.parameter && e.parameter.action === "read_tickets") {
      return leerTickets();
    }
    // ==================== NUEVO: USUARIOS =====================
    if (e && e.parameter && e.parameter.action === "read_usuarios") {
      return leerUsuarios();
    }
    // ==================== NUEVO: CONTRASEÑAS ==================
    // Devuelve la sal del usuario, que el navegador necesita ANTES de poder
    // derivar el verificador. La sal es pública por diseño (ver 03_auth.gs).
    if (e && e.parameter && e.parameter.action === "auth_perfil") {
      return authPerfil(e.parameter.email);
    }
    // ==================== NUEVO: PRODUCCIÓN ====================
    if (e && e.parameter && e.parameter.action === "read_muestreos") {
      return leerMuestreos();
    }
    if (e && e.parameter && e.parameter.action === "read_informes") {
      return leerInformesCampo();
    }
    // ==================== NUEVO: ORDEN DE CARGA ====================
    if (e && e.parameter && e.parameter.action === "read_oc") {
      return leerOrdenesCarga();
    }
    // ==================== PEDIDO DE PROCESO ====================
    if (e && e.parameter && e.parameter.action === "read_pedidos_proceso") {
      return leerPedidosProceso();   // 08_pedido_proceso.gs
    }
    if (e && e.parameter && e.parameter.action === "read_seguimiento_proceso") {
      return leerSeguimientoProceso();   // 08_pedido_proceso.gs
    }
    // ==================== ESTADO DEL RESPALDO (07_respaldo.gs) ====================
    // Solo le responde al dueño del script; al resto, { visible: false }.
    if (e && e.parameter && e.parameter.action === "read_estado_respaldo") {
      return estadoRespaldo(acceso.email);
    }
    // ==========================================================

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetOrden = ss.getSheetByName(NOMBRE_HOJA_ORDEN);
    var sheetProducto = ss.getSheetByName(NOMBRE_HOJA_PRODUCTO);
    var sheetContrato = ss.getSheetByName(NOMBRE_HOJA_CONTRATO);

    var rowsOrden = sheetOrden.getDataRange().getValues();
    var rowsProducto = sheetProducto.getDataRange().getValues();
    var rowsContrato = sheetContrato.getDataRange().getValues();

    if (rowsOrden.length <= 1) {
      return ContentService.createTextOutput(JSON.stringify([]))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // ------------------------------------------------------------------
    // INDICE POR Id_Carga — se arma UNA sola vez
    // ------------------------------------------------------------------
    // Antes esto era un bucle ANIDADO: por CADA carga se recorrian TODOS los
    // productos y TODOS los contratos buscando los suyos. Con los datos reales
    // eran 253 x (629 + 391) = 258.060 comparaciones para armar 253 filas.
    //
    // Agrupando primero, son 1.020 pasadas para armar el indice y despues una
    // busqueda directa por carga: unas 1.273 operaciones en total, 200 veces
    // menos. Y deja de crecer al cuadrado: con el doble de cargas, el bucle
    // viejo se ponia CUATRO veces mas lento; este, solo el doble.
    //
    // Ojo con la comparacion: el codigo viejo usaba == (floja) entre el id de
    // la hoja y el de la carga, que empareja el numero 123 con el texto "123".
    // Se usa String() en las dos puntas para conservar exactamente eso, y se
    // saltean los ids vacios: un "" NO tiene que emparejar con un 0.
    var productosPorCarga = {};
    for (var p = 1; p < rowsProducto.length; p++) {
      var idP = String(rowsProducto[p][1] || "");
      if (!idP) continue;
      if (!productosPorCarga[idP]) productosPorCarga[idP] = [];
      productosPorCarga[idP].push({
        producto: rowsProducto[p][2],
        calibre: rowsProducto[p][3],
        tipo: rowsProducto[p][4],
        lote: rowsProducto[p][5],
        posicion: rowsProducto[p][6],
        envase: rowsProducto[p][7],
        cantidad: rowsProducto[p][8],
        kg_envase: rowsProducto[p][9],
        total_kg: rowsProducto[p][10]
      });
    }

    var contratosPorCarga = {};
    for (var c = 1; c < rowsContrato.length; c++) {
      var idC = String(rowsContrato[c][1] || "");
      if (!idC) continue;
      var kgCpValor = parseFloat(rowsContrato[c][6]) || 0;
      var kgDescargaValor = parseFloat(rowsContrato[c][8]) || 0;
      if (!contratosPorCarga[idC]) contratosPorCarga[idC] = [];
      contratosPorCarga[idC].push({
        // El UUID de la fila. Existia desde siempre pero no se devolvia:
        // sin el, el modulo de Contratos no puede decir QUE fila editar
        // (la carta de porte se repite entre cargas).
        id_contrato: rowsContrato[c][0],
        contrato_com: rowsContrato[c][2],
        contrato_cli: rowsContrato[c][3],
        carta_porte: rowsContrato[c][4],
        destino: rowsContrato[c][5],
        kg_cp: rowsContrato[c][6],
        // Columna 7 = "Observaciones CP". Existía en la hoja desde siempre
        // pero no se leía: quedaba escrita y la app nunca la volvía a ver.
        observaciones_cp: rowsContrato[c][7],
        kg_descarga: rowsContrato[c][8],
        // La diferencia NO se guarda en el Sheet, se calcula acá.
        // (La columna 9, "CP", es el archivo adjunto de la Carta de Porte, no una diferencia)
        diferencia_carga: (kgDescargaValor - kgCpValor).toFixed(2),
        archivo_cp: resolverArchivoDrive(rowsContrato[c][9] || "", ID_CARPETA_CONTRATO_FILES, CARPETA_ARCHIVOS_CONTRATO)
      });
    }

    var data = [];
    // Solo las columnas del vínculo con la OC se leen por nombre (ver
    // escribirVinculoOC): en una hoja que todavía no las tiene salen "".
    var colOrden = indicePorNombre(rowsOrden[0]);

    for (var i = 1; i < rowsOrden.length; i++) {
      var row = rowsOrden[i];
      var idCarga = row[0];
      var claveCarga = String(idCarga || "");

      var productos = productosPorCarga[claveCarga] || [];
      var contratos = contratosPorCarga[claveCarga] || [];

      data.push({
        Id_Carga: row[0],
        Fecha: row[1] ? Utilities.formatDate(new Date(row[1]), Session.getScriptTimeZone(), "yyyy-MM-dd") : "",
        Nombre_Chofer: row[4],
        Patente_Chasis: row[5],
        Patente_Acoplado: row[6],
        Firma_Chofer: row[7],
        Aplica_Etiqueta: row[8],
        Lona_Protege: row[9],
        Piso_Libre_Suciedad: row[10],
        Libre_Oxido: row[11],
        Chasis_Secos_Insectos: row[12],
        Exentos_Hongos: row[13],
        Aislante_Piso: row[14],
        ESTATUS: row[15],
        Firma_Control: row[16],
        Elaboro: row[17],
        Indicaciones_Descarga: row[18],
        Foto_Frente: row[19],
        Foto_Culo: row[20],
        Foto_Interior_Chasis: row[21],
        Foto_Interior_Acoplado: row[22],
        Foto_Proceso_Carga: row[23],
        Foto_Etiqueta_Bolsa: row[24],
        Foto_Camion_Cargado: row[25],
        Foto_Ticket_Balanza: row[26],
        Kg_Cargados: row[27],
        Correo: row[34],
        Estado_Correo: row[35],
        Tipo_Carga: row[36], // requiere la columna nueva al final de "Orden" (ver nota)
        Id_OC: valorPorNombre(row, colOrden, "Id_OC"),
        Nro_OC: valorPorNombre(row, colOrden, "Nro_OC"),
        Id_Camion_OC: valorPorNombre(row, colOrden, "Id_Camion_OC"),
        Nro_Camion_OC: valorPorNombre(row, colOrden, "Nro_Camion_OC"),
        Productos: productos,
        Contratos: contratos
      });
    }

    return ContentService.createTextOutput(JSON.stringify(data.reverse()))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({"error": error.toString()}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// ========================================================
// 3. NUEVO: MÓDULO CONTROL DE CALIDAD
//    (hoja "Control Calidad Garbanzo")
// ========================================================

// Columnas cuyo valor es un porcentaje en el Sheet (formato de celda %).
// Incluye los calibres/defectos de TODOS los granos (Garbanzo + Poroto Mung).
var COLUMNAS_PORCENTAJE_CALIDAD = [
  // Calibres Garbanzo
  "10mm", "9mm", "8mm", "7mm",
  // Calibres Poroto Mung
  "4mm", "3,5mm", "3,25mm", "3mm",
  // Compartido
  "Bajo zaranda",
  // Defectos Garbanzo
  "Verdes", "Lavados", "Blanqueados", "Tocados", "Pelados/Decorticados",
  // Defectos Poroto Mung
  "Descolorido", "Lev. Descoloridos", "Otro tipo", "Lev. Manchados",
  "Cascados", "Pelados/Descorticados", "Daño Mecanico", "Arrugados", "Helados",
  // Defectos compartidos
  "Partidos", "Roidos", "Picados", "Moho", "Brotados", "Ardidos y Chuzos",
  "Sucios", "Manchados",
  // Condición y totales
  "Humedad", "Materia Extraña",
  "Total Granos Buenos", "Total de Daños", "Total Muestra %"
];

var COLUMNAS_IMAGEN_CALIDAD = ["imagen 1", "imagen 2", "imagen 3", "imagen 4"];

function respuestaJsonCalidad(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Columnas que la app empezó a mandar DESPUÉS de que las hojas de calidad ya
// existían (vienen de AppSheet). Si a una hoja le falta alguna, se agrega sola
// al final antes de guardar: como se escribe por nombre de encabezado, sin la
// columna el dato se perdía sin avisar.
//   - Tipo de Control, Campo / Establecimiento, Rinde/ha, Planta: 16/10/2026
//     (Control de Cosecha / Flujo de Masa, ver DISEÑO_CALIDAD_COSECHA_FM.md)
//   - Peso Muestra (g): carga en gramos;  usuario_registro: auditoría
var COLUMNAS_AGREGADAS_CALIDAD = [
  "Tipo de Control", "Campo / Establecimiento", "Rinde/ha", "Planta",
  "Peso Muestra (g)", "usuario_registro"
];

function asegurarColumnasCalidad(hoja) {
  var ultima = hoja.getLastColumn();
  var actuales = ultima > 0
    ? hoja.getRange(1, 1, 1, ultima).getDisplayValues()[0].map(function (h) { return String(h).trim(); })
    : [];
  var faltan = COLUMNAS_AGREGADAS_CALIDAD.filter(function (c) { return actuales.indexOf(c) === -1; });
  if (faltan.length) {
    hoja.getRange(1, ultima + 1, 1, faltan.length).setValues([faltan]);
  }
}

// Devuelve la hoja de un grano (prueba los nombres candidatos en orden).
function obtenerHojaCalidad(grano) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var candidatas = HOJAS_CALIDAD_POR_GRANO[grano] || [];
  for (var i = 0; i < candidatas.length; i++) {
    var hoja = ss.getSheetByName(candidatas[i]);
    if (hoja) return hoja;
  }
  return null;
}

// --- LECTURA DEL HISTORIAL (?action=read_calidad) ---
// Recorre la hoja de CADA grano y devuelve todas las filas juntas como
// objetos { encabezado: valor }, cada una con su campo "Grano" para que la
// app filtre. Los valores van tal cual se ven en el Sheet ("8/10/2025",
// "25,20%"); la app los normaliza en calidad.js.
function leerCalidad() {
  var registros = [];

  Object.keys(HOJAS_CALIDAD_POR_GRANO).forEach(function (grano) {
    var hoja = obtenerHojaCalidad(grano);
    if (!hoja) return;

    var valores = hoja.getDataRange().getDisplayValues();
    if (valores.length < 2) return;

    var encabezados = valores[0].map(function (h) { return String(h).trim(); });

    for (var f = 1; f < valores.length; f++) {
      var fila = valores[f];
      if (!fila[0]) continue; // sin Id_Calidad → fila vacía

      var reg = { "Grano": grano };
      for (var c = 0; c < encabezados.length; c++) {
        reg[encabezados[c]] = fila[c];
      }

      // Rutas de AppSheet → URL de miniatura de Drive (con caché)
      for (var i = 0; i < COLUMNAS_IMAGEN_CALIDAD.length; i++) {
        var col = COLUMNAS_IMAGEN_CALIDAD[i];
        reg[col] = resolverImagenDrive(reg[col]);
      }

      registros.push(reg);
    }
  });

  return respuestaJsonCalidad(registros.reverse()); // más recientes primero
}

// Busca un archivo por nombre SOLO dentro de la carpeta de la app que le
// corresponde. Antes se buscaba con DriveApp.getFilesByName, que recorre TODO
// el Drive del dueño del script: con escribir "Sueldos 2026.xlsx" en una celda
// de foto, el backend encontraba ese archivo, lo dejaba público con el enlace y
// devolvía su URL. Acá no se crea la carpeta si falta (es una lectura).
function buscarArchivoEnCarpetaApp(nombreArchivo, idCarpeta, nombreCarpeta) {
  var carpeta = null;
  if (idCarpeta) {
    try { carpeta = DriveApp.getFolderById(idCarpeta); } catch (err) { }
  }
  if (!carpeta) {
    var encontradas = DriveApp.getFoldersByName(nombreCarpeta);
    if (!encontradas.hasNext()) return null;
    carpeta = encontradas.next();
  }
  var archivos = carpeta.getFilesByName(nombreArchivo);
  return archivos.hasNext() ? archivos.next() : null;
}

// Convierte "Control de Calidad_Images/xxx.jpg" en una URL visible.
// Si ya es una URL o base64 (registro creado desde la app), se devuelve igual.
function resolverImagenDrive(valor) {
  if (!valor) return "";
  var v = String(valor).trim();
  if (v.indexOf("http") === 0 || v.indexOf("data:image") === 0) return v;

  var nombreArchivo = v.split("/").pop();
  if (!nombreArchivo) return "";

  var cache = CacheService.getScriptCache();
  var clave = "img_" + nombreArchivo;
  var cacheado = cache.get(clave);
  if (cacheado) return cacheado === "NO_ENCONTRADO" ? "" : cacheado;

  try {
    var archivo = buscarArchivoEnCarpetaApp(nombreArchivo, ID_CARPETA_CALIDAD_IMAGES, CARPETA_FOTOS_CALIDAD);
    if (archivo) {
      // Nos aseguramos de que sea visible: las fotos subidas por AppSheet (o por
      // versiones viejas de esta app) pueden estar privadas y devolver 403.
      // Solo llega acá un archivo de la carpeta de fotos de la app.
      try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (permErr) { }
      var url = "https://drive.google.com/thumbnail?id=" + archivo.getId() + "&sz=w600";
      cache.put(clave, url, 21600); // 6 horas
      return url;
    }
  } catch (err) {
    Logger.log("No se pudo resolver la imagen " + nombreArchivo + ": " + err);
  }
  // Negativo con vida corta (10 min): una foto recién subida puede tardar en
  // aparecer en la búsqueda de Drive, y cachear el fallo 6 hs la dejaba
  // invisible el resto del día.
  cache.put(clave, "NO_ENCONTRADO", 600);
  return "";
}

// --- DIAGNÓSTICO (correr a mano desde el editor; solo lee, no cambia nada) ---
// Desde que las fotos y archivos se buscan solo dentro de la carpeta de la app
// (ver buscarArchivoEnCarpetaApp), una ruta vieja cuyo archivo esté en otro
// lugar del Drive deja de verse. Esto lista esas rutas para moverlas a mano.
// Si el log dice "0 rutas sin resolver", no hay nada que hacer.
function diagnosticoRutasDrive() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var faltantes = [];
  var revisadas = 0;
  // Nombres de cada carpeta, leídos una sola vez: buscar fila por fila en Drive
  // con miles de fotos pasaría el límite de 6 minutos.
  var nombresPorCarpeta = {};

  function nombresDe(idCarpeta, nombreCarpeta) {
    if (nombresPorCarpeta[nombreCarpeta]) return nombresPorCarpeta[nombreCarpeta];
    var nombres = {};
    var carpeta = null;
    if (idCarpeta) { try { carpeta = DriveApp.getFolderById(idCarpeta); } catch (err) { } }
    if (!carpeta) {
      var encontradas = DriveApp.getFoldersByName(nombreCarpeta);
      if (encontradas.hasNext()) carpeta = encontradas.next();
    }
    if (carpeta) {
      var archivos = carpeta.getFiles();
      while (archivos.hasNext()) nombres[archivos.next().getName()] = true;
    }
    nombresPorCarpeta[nombreCarpeta] = nombres;
    return nombres;
  }

  function revisar(donde, valor, idCarpeta, nombreCarpeta) {
    var v = String(valor || "").trim();
    if (!v || v.indexOf("http") === 0 || v.indexOf("data:") === 0) return;
    revisadas++;
    if (!nombresDe(idCarpeta, nombreCarpeta)[v.split("/").pop()]) faltantes.push(donde + ": " + v);
  }

  Object.keys(HOJAS_CALIDAD_POR_GRANO).forEach(function (grano) {
    var hoja = obtenerHojaCalidad(grano);
    if (!hoja) return;
    var valores = hoja.getDataRange().getDisplayValues();
    var encabezados = valores[0].map(function (h) { return String(h).trim(); });
    COLUMNAS_IMAGEN_CALIDAD.forEach(function (col) {
      var c = encabezados.indexOf(col);
      if (c === -1) return;
      for (var f = 1; f < valores.length; f++) {
        revisar(hoja.getName() + " fila " + (f + 1), valores[f][c], ID_CARPETA_CALIDAD_IMAGES, CARPETA_FOTOS_CALIDAD);
      }
    });
  });

  var hojaContrato = ss.getSheetByName(NOMBRE_HOJA_CONTRATO);
  if (hojaContrato) {
    var filasC = hojaContrato.getDataRange().getValues();
    for (var i = 1; i < filasC.length; i++) {
      revisar(NOMBRE_HOJA_CONTRATO + " fila " + (i + 1), filasC[i][9], ID_CARPETA_CONTRATO_FILES, CARPETA_ARCHIVOS_CONTRATO);
    }
  }

  var hojaPuntos = ss.getSheetByName(NOMBRE_HOJA_MUESTREO_PUNTOS);
  if (hojaPuntos) {
    var filasP = hojaPuntos.getDataRange().getValues();
    for (var j = 1; j < filasP.length; j++) {
      revisar(NOMBRE_HOJA_MUESTREO_PUNTOS + " fila " + (j + 1), filasP[j][16], ID_CARPETA_PRODUCCION_FILES, CARPETA_FOTOS_MUESTREO);
    }
  }

  Logger.log("Rutas revisadas: " + revisadas + " — " + faltantes.length + " rutas sin resolver dentro de la carpeta de la app.");
  if (faltantes.length) Logger.log(faltantes.join("\n"));
}

// --- MANTENIMIENTO (correr UNA vez a mano desde el editor de Apps Script) ---
// Comparte todas las fotos ya existentes en "Control de Calidad_Images" y limpia
// el caché de resoluciones fallidas. Sirve para recuperar las fotos que se
// subieron mientras faltaba el setSharing.
function repararFotosCalidad() {
  var carpeta = obtenerCarpetaApp(ID_CARPETA_CALIDAD_IMAGES, CARPETA_FOTOS_CALIDAD, ID_SUBCARPETA_IMAGES);
  var cache = CacheService.getScriptCache();
  var archivos = carpeta.getFiles();
  var compartidos = 0, fallidos = 0;
  while (archivos.hasNext()) {
    var archivo = archivos.next();
    try {
      archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      compartidos++;
    } catch (err) {
      fallidos++;
      Logger.log("No se pudo compartir " + archivo.getName() + ": " + err);
    }
    try { cache.remove("img_" + archivo.getName()); } catch (cacheErr) { }
  }
  Logger.log("Fotos de calidad compartidas: " + compartidos + " (fallidas: " + fallidos + ")");
}

// --- MANTENIMIENTO (correr UNA vez a mano desde el editor de Apps Script) ---
// Aplica el formato de porcentaje a TODAS las filas de las columnas de
// porcentaje, en la hoja de cada grano. Repara de una sola pasada las filas que
// la app insertó sin formato: el 0,88 que estaba guardado ya significaba 88%, y
// al ponerle el formato pasa a verse "88,00%" y se relee como 88.
//
// ⚠️ Las filas que además fueron EDITADAS después quedaron divididas dos veces
// (0,643 → 0,00643). Esas no se pueden reparar automáticamente porque no hay
// forma de saber cuántas veces se dividió cada valor: hay que corregirlas a mano.
function repararFormatoPorcentajesCalidad() {
  Object.keys(HOJAS_CALIDAD_POR_GRANO).forEach(function (grano) {
    var hoja = obtenerHojaCalidad(grano);
    if (!hoja) { Logger.log("Sin hoja para " + grano); return; }

    var ultimaFila = hoja.getLastRow();
    if (ultimaFila < 2) { Logger.log(grano + ": hoja sin datos"); return; }

    var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
      .map(function (h) { return String(h).trim(); });

    var a1s = [];
    for (var c = 0; c < encabezados.length; c++) {
      if (COLUMNAS_PORCENTAJE_CALIDAD.indexOf(encabezados[c]) === -1) continue;
      var letra = letraColumna(c + 1);
      a1s.push(letra + "2:" + letra + ultimaFila);
    }

    if (a1s.length === 0) { Logger.log(grano + ": no se encontraron columnas de porcentaje"); return; }
    hoja.getRangeList(a1s).setNumberFormat("0.00%");
    Logger.log(grano + ": formato % aplicado a " + a1s.length + " columnas (filas 2 a " + ultimaFila + ")");
  });
}

// --- GUARDADO (_accion: "guardar_calidad") ---
// La app manda un objeto plano cuyas claves coinciden con los encabezados de
// la hoja. Se mapea por nombre de encabezado: si mañana agregás una columna
// (ej. usuario_registro), alcanza con crearla en la hoja y el dato llega solo.
function guardarCalidad(body) {
  var grano = body["Grano"] || "GARBANZO";
  var hoja = obtenerHojaCalidad(grano);
  if (!hoja) return respuestaJsonCalidad({ ok: false, error: "No existe la hoja de calidad del grano " + grano });

  // IDEMPOTENCIA: la app puede reintentar el mismo POST (cola offline que se
  // sincroniza dos veces, red inestable, doble toque en Guardar). Sin este
  // chequeo cada reintento agregaba otra fila con el mismo Id_Calidad.
  //
  // Este primer chequeo va SIN lock y cubre el reintento (lo común): evita
  // volver a subir las 4 fotos a Drive si el control ya estaba. El de adentro
  // del lock, más abajo, cubre la carrera real: dos POST del mismo control a la
  // vez (con señal mala el celular corta, reenvía, y el primero sigue vivo en
  // el servidor). Es el mismo esquema que guardarRegistroCompleto de Cargas.
  if (body["Id_Calidad"] && buscarFilaPorIdCalidad(hoja, body["Id_Calidad"]) !== -1) {
    return respuestaJsonCalidad({ ok: true, nota: "ya existía" });
  }

  asegurarColumnasCalidad(hoja);
  var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
    .map(function (h) { return String(h).trim(); });

  var fila = encabezados.map(function (h) {
    var valor = body[h];
    if (valor === undefined || valor === null) return "";

    // Fotos base64 → archivo en Drive + ruta estilo AppSheet en la celda
    if (COLUMNAS_IMAGEN_CALIDAD.indexOf(h) !== -1 && String(valor).indexOf("data:image") === 0) {
      return guardarFotoCalidadEnDrive(body["Id_Calidad"], h, valor);
    }

    // Porcentajes: la app manda 25.2 y en la celda va 0.252, que con el formato
    // de porcentaje se ve "25,20%". El formato se aplica abajo, después de
    // insertar la fila (appendRow no lo hereda de las filas de arriba).
    if (COLUMNAS_PORCENTAJE_CALIDAD.indexOf(h) !== -1 && typeof valor === "number") {
      return valor / 100;
    }

    return valor;
  });

  // Las fotos ya se subieron (arriba, fuera del lock a propósito: tardan
  // varios segundos y no hay que tener a los demás pedidos esperando).
  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(30000); } catch (errLock) { conLock = false; }

  try {
    if (body["Id_Calidad"] && buscarFilaPorIdCalidad(hoja, body["Id_Calidad"]) !== -1) {
      // Otro pedido con el mismo control ganó la carrera mientras subíamos
      // las fotos. Las nuestras quedan huérfanas en Drive, pero la fila no se
      // duplica.
      return respuestaJsonCalidad({ ok: true, nota: "ya existía" });
    }
    hoja.appendRow(filaSegura(fila));
    aplicarFormatoPorcentajeCalidad(hoja, hoja.getLastRow(), encabezados, null);
    // Sin flush, la fila recién agregada puede no verla todavía el pedido que
    // entra atrás nuestro, y volveríamos a tener dos filas.
    SpreadsheetApp.flush();
  } finally {
    if (conLock) lock.releaseLock();
  }
  return respuestaJsonCalidad({ ok: true });
}

// --- ACTUALIZACIÓN (_accion: "actualizar_calidad") ---
function actualizarCalidad(body) {
  var ubicacion = buscarRegistroCalidad(body);
  // No está: era un alta que salió sin confirmar y nunca llegó, y el usuario la
  // corrigió antes de que se reenviara (colaAccionAlEditar en cola-sync.js).
  // Se guarda como alta con los datos ya corregidos. Antes respondía "no
  // encontrado" y el control quedaba trabado en la cola.
  if (!ubicacion) {
    if (!body["Id_Calidad"]) return respuestaJsonCalidad({ ok: false, error: "Id_Calidad no encontrado" });
    return guardarCalidad(body);
  }
  var hoja = ubicacion.hoja;
  var filaIdx = ubicacion.fila;

  asegurarColumnasCalidad(hoja);
  var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]
    .map(function (h) { return String(h).trim(); });

  var columnasEscritas = [];

  for (var c = 0; c < encabezados.length; c++) {
    var h = encabezados[c];
    var valor = body[h];
    if (valor === undefined) continue; // campo que la app no manda → no se pisa

    if (COLUMNAS_IMAGEN_CALIDAD.indexOf(h) !== -1) {
      if (String(valor).indexOf("data:image") === 0) {
        valor = guardarFotoCalidadEnDrive(body["Id_Calidad"], h, valor);
      } else {
        continue; // URL o ruta existente → se conserva la foto original
      }
    } else if (COLUMNAS_PORCENTAJE_CALIDAD.indexOf(h) !== -1 && typeof valor === "number") {
      valor = valor / 100;
    }

    hoja.getRange(filaIdx, c + 1).setValue(celdaSegura(valor));
    columnasEscritas.push(c);
  }

  // Las filas viejas (o las que quedaron mal formateadas) se normalizan acá:
  // sin el formato %, "0,88" se relee como 0,88 y la próxima edición volvería
  // a dividir por 100.
  aplicarFormatoPorcentajeCalidad(hoja, filaIdx, encabezados, columnasEscritas);

  return respuestaJsonCalidad({ ok: true });
}

// --- BORRADO (_accion: "eliminar_calidad") ---
function eliminarCalidad(body) {
  var ubicacion = buscarRegistroCalidad(body);
  if (!ubicacion) return respuestaJsonCalidad({ ok: false, error: "Id_Calidad no encontrado" });

  ubicacion.hoja.deleteRow(ubicacion.fila);
  return respuestaJsonCalidad({ ok: true });
}

// --- AUXILIARES CALIDAD ---

// Busca un Id_Calidad: primero en la hoja de su grano (si el body lo trae),
// y si no, en las hojas de todos los granos. Devuelve { hoja, fila } o null.
function buscarRegistroCalidad(body) {
  var granos = body["Grano"] ? [body["Grano"]] : Object.keys(HOJAS_CALIDAD_POR_GRANO);
  for (var i = 0; i < granos.length; i++) {
    var hoja = obtenerHojaCalidad(granos[i]);
    if (!hoja) continue;
    var fila = buscarFilaPorIdCalidad(hoja, body["Id_Calidad"]);
    if (fila !== -1) return { hoja: hoja, fila: fila };
  }
  // Si vino un Grano pero no se encontró ahí, probamos en el resto por las dudas
  if (body["Grano"]) {
    var restantes = Object.keys(HOJAS_CALIDAD_POR_GRANO).filter(function (g) { return g !== body["Grano"]; });
    for (var j = 0; j < restantes.length; j++) {
      var hoja2 = obtenerHojaCalidad(restantes[j]);
      if (!hoja2) continue;
      var fila2 = buscarFilaPorIdCalidad(hoja2, body["Id_Calidad"]);
      if (fila2 !== -1) return { hoja: hoja2, fila: fila2 };
    }
  }
  return null;
}
function buscarFilaPorIdCalidad(hoja, idCalidad) {
  if (!idCalidad) return -1;
  var ids = hoja.getRange(1, 1, hoja.getLastRow(), 1).getDisplayValues();
  for (var f = 1; f < ids.length; f++) { // arranca en 1: la fila 0 es el encabezado
    if (String(ids[f][0]).trim() === String(idCalidad).trim()) return f + 1;
  }
  return -1;
}

// --- ARCHIVO ADJUNTO DE LA CARTA DE PORTE (hoja "Contrato Comercial", columna "CP") ---
// Misma carpeta y convención de nombre de archivo que ya usa AppSheet
// ("Contrato Comercial_Files_/<id>.CP.<timestamp>.<ext>"), para que los
// archivos cargados desde la app web y desde AppSheet convivan sin choques.
// (El nombre y el ID de esta carpeta están arriba, en la CONFIGURACIÓN DE CARPETAS.)

var EXTENSIONES_POR_MIME = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx"
};

// Guarda el archivo (imagen, PDF, Word, etc.) elegido en el form y devuelve
// la ruta relativa que se guarda en la celda "CP".
function guardarArchivoContratoEnDrive(idContrato, base64) {
  try {
    var carpeta = obtenerCarpetaApp(ID_CARPETA_CONTRATO_FILES, CARPETA_ARCHIVOS_CONTRATO, ID_SUBCARPETA_FILE);

    var partes = base64.split(",");
    var tipo = (partes[0].match(/data:([^;]+)/) || [null, "application/octet-stream"])[1];
    var extension = EXTENSIONES_POR_MIME[tipo] || "bin";
    var nombre = (idContrato || Utilities.getUuid()) + ".CP." + new Date().getTime() + "." + extension;

    var blob = Utilities.newBlob(Utilities.base64Decode(partes[1]), tipo, nombre);
    var archivo = carpeta.createFile(blob);
    // Sin esto, el link que le damos al front no se puede abrir/descargar
    // (el archivo quedaría privado, solo visible para el dueño de la carpeta).
    archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return CARPETA_ARCHIVOS_CONTRATO + "/" + nombre;
  } catch (err) {
    Logger.log("No se pudo guardar el archivo de la Carta de Porte: " + err);
    return "";
  }
}

// Convierte la ruta guardada en la celda ("Contrato Comercial_Files_/xxx.pdf")
// en un link de descarga directa de Drive. Si ya es una URL o un data:
// (archivo recién elegido, todavía no guardado en el Sheet), se devuelve igual.
// idCarpeta/nombreCarpeta: la carpeta de la app donde se busca (Carta de Porte
// o fotos de muestreo); fuera de ella no se busca nada.
function resolverArchivoDrive(valor, idCarpeta, nombreCarpeta) {
  if (!valor) return "";
  var v = String(valor).trim();
  if (v.indexOf("http") === 0 || v.indexOf("data:") === 0) return v;

  var nombreArchivo = v.split("/").pop();
  if (!nombreArchivo) return "";

  var cache = CacheService.getScriptCache();
  var clave = "arch_" + nombreArchivo;
  var cacheado = cache.get(clave);
  if (cacheado) return cacheado === "NO_ENCONTRADO" ? "" : cacheado;

  try {
    var archivo = buscarArchivoEnCarpetaApp(nombreArchivo, idCarpeta, nombreCarpeta);
    if (archivo) {
      try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (permErr) {
        Logger.log("No se pudo compartir " + nombreArchivo + ": " + permErr);
      }
      var url = "https://drive.google.com/uc?export=download&id=" + archivo.getId();
      cache.put(clave, url, 21600); // 6 horas
      return url;
    }
  } catch (err) {
    Logger.log("No se pudo resolver el archivo " + nombreArchivo + ": " + err);
  }
  cache.put(clave, "NO_ENCONTRADO", 21600);
  return "";
}

// ========================================================
// SCRIPT DE MIGRACIÓN ÚNICA: CONVIERTE LAS RUTAS DE APPSHEET
// ("Contrato Comercial_Files_/xxx.pdf") DE LA COLUMNA "CP" EN
// LINKS ESTABLES DE DESCARGA DIRECTA DE DRIVE.
// ========================================================
// Mismo problema que con las fotos de "Orden": resolver el archivo por
// nombre contra Drive en CADA doGet() (una por cada uno de los ~458+
// contratos) es lento e innecesario si el link ya quedó fijo en la celda.
// Corré esta función UNA SOLA VEZ desde el editor de Apps Script
// (seleccionar "convertirArchivosCPAFormatoEstable" en el desplegable de
// funciones y tocar "Ejecutar"). Es segura de correr más de una vez: si una
// celda ya tiene un link http o está vacía, la salta.
//
// Después de correrla, resolverArchivoDrive() ya no necesita buscar nada en
// Drive para esas filas (el "if (v.indexOf('http') === 0) return v;" hace
// que las devuelva tal cual, sin gastar cuota de Drive) — solo sigue
// resolviendo por nombre los contratos nuevos que se suban desde ahora.
function convertirArchivosCPAFormatoEstable() {
  var COLUMNA_CP = 9; // índice 0-based de la columna "CP" en "Contrato Comercial"
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_CONTRATO);
  var datos = sheet.getDataRange().getValues();

  var celdasActualizadas = 0;
  var celdasSinMatch = [];

  for (var fila = 1; fila < datos.length; fila++) {
    var valorCelda = datos[fila][COLUMNA_CP];
    if (!valorCelda || typeof valorCelda !== "string") continue;

    // Ya es un link http (de una corrida anterior de esta migración, o
    // porque ya se subió desde la app web) o un data: (no debería pasar acá,
    // pero por las dudas) → no tocamos.
    if (valorCelda.indexOf("http") === 0) continue;
    if (valorCelda.indexOf("data:") === 0) continue;

    // La celda trae la ruta estilo AppSheet: "Contrato Comercial_Files_/xxx.pdf"
    var nombreArchivo = valorCelda.split("/").pop();
    if (!nombreArchivo) continue;

    try {
      var archivo = buscarArchivoEnCarpetaApp(nombreArchivo, ID_CARPETA_CONTRATO_FILES, CARPETA_ARCHIVOS_CONTRATO);
      if (archivo) {
        try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (permErr) {
          Logger.log("No se pudo compartir " + nombreArchivo + ": " + permErr);
        }
        var linkEstable = "https://drive.google.com/uc?export=download&id=" + archivo.getId();
        sheet.getRange(fila + 1, COLUMNA_CP + 1).setValue(linkEstable);
        celdasActualizadas++;
      } else {
        celdasSinMatch.push("Fila " + (fila + 1) + ": no se encontró en Drive el archivo \"" + nombreArchivo + "\" (valor original: " + valorCelda + ")");
      }
    } catch (err) {
      celdasSinMatch.push("Fila " + (fila + 1) + ": error buscando \"" + nombreArchivo + "\" → " + err);
    }
  }

  Logger.log("Celdas de CP convertidas a link estable: " + celdasActualizadas);
  Logger.log("Celdas con archivo que no se pudo resolver: " + celdasSinMatch.length);
  if (celdasSinMatch.length > 0) {
    Logger.log(celdasSinMatch.join("\n"));
  }
}

// ========================================================
// MÓDULO PRODUCCIÓN — MUESTREO DE CAMPO
//   Hojas: "Muestreo" (encabezado) + "Muestreo_Puntos" (observaciones).
//   Mismo patrón que Control de Carga (Orden → Producto/Contrato).
// ========================================================
var NOMBRE_HOJA_MUESTREO = "Muestreo";
var NOMBRE_HOJA_MUESTREO_PUNTOS = "Muestreo_Puntos";
// (El nombre y el ID de esta carpeta están arriba, en la CONFIGURACIÓN DE CARPETAS.)

var COLS_MUESTREO = ["Id_Muestreo", "Fecha", "Establecimiento", "Lote", "Campania",
  "Cultivo", "Variedad", "Responsable", "Matricula", "Observaciones",
  "usuario_registro", "Estado"];

var COLS_MUESTREO_PUNTOS = ["Id_Punto", "Id_Muestreo", "Orden", "Lat", "Long",
  "Precision_m", "Timestamp", "Cultivo", "Estado_Fenologico", "Tipo_Observacion",
  "Objetivo", "Severidad", "Incidencia_pct", "Conteo_Valor", "Conteo_Unidad",
  "Nota", "Foto"];

// Devuelve una hoja; si no existe la crea con sus encabezados.
function obtenerHojaConEncabezados(nombre, columnas) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(nombre);
  if (!hoja) {
    hoja = ss.insertSheet(nombre);
    hoja.appendRow(filaSegura(columnas));
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function buscarFilaPorId(hoja, idBuscado) {
  if (!idBuscado || hoja.getLastRow() < 2) return -1;
  var ids = hoja.getRange(1, 1, hoja.getLastRow(), 1).getDisplayValues();
  for (var f = 1; f < ids.length; f++) {
    if (String(ids[f][0]).trim() === String(idBuscado).trim()) return f + 1;
  }
  return -1;
}

// --- GUARDAR (_accion: "guardar_muestreo") ---
function guardarMuestreo(data) {
  var hojaM = obtenerHojaConEncabezados(NOMBRE_HOJA_MUESTREO, COLS_MUESTREO);
  var hojaP = obtenerHojaConEncabezados(NOMBRE_HOJA_MUESTREO_PUNTOS, COLS_MUESTREO_PUNTOS);

  // Evita duplicados si el dispositivo reintenta la sincronización.
  if (data.Id_Muestreo && buscarFilaPorId(hojaM, data.Id_Muestreo) !== -1) {
    return respuestaOk();
  }

  // Las fotos van a Drive ANTES de escribir nada: si una falla, el error corta
  // acá y en el Sheet no queda una cabecera sin puntos (que el reintento daría
  // por "ya existe").
  subirFotosDeMuestreo(data);

  hojaM.appendRow(filaSegura([
    data.Id_Muestreo || "", data.Fecha || "", data.Establecimiento || "", data.Lote || "",
    data.Campania || "", data.Cultivo || "", data.Variedad || "", data.Responsable || "",
    data.Matricula || "", data.Observaciones || "", data.usuario_registro || "",
    data.Estado || "Cerrado"
  ]));

  if (data.Puntos && Array.isArray(data.Puntos)) {
    data.Puntos.forEach(function (p, i) {
      var idPunto = p.Id_Punto || Utilities.getUuid();
      var foto = p.Foto || "";
      hojaP.appendRow(filaSegura([
        idPunto, data.Id_Muestreo || "", (p.Orden || (i + 1)), numeroOVacio(p.Lat), numeroOVacio(p.Long),
        numeroOVacio(p.Precision_m), p.Timestamp || "", p.Cultivo || "", p.Estado_Fenologico || "",
        p.Tipo_Observacion || "", p.Objetivo || "", numeroOVacio(p.Severidad), numeroOVacio(p.Incidencia_pct),
        numeroOVacio(p.Conteo_Valor), p.Conteo_Unidad || "", p.Nota || "", foto
      ]));
    });
  }
  return respuestaOk();
}

// Reemplaza en data.Puntos cada foto base64 por su ruta en Drive. Si una falla,
// guardarFotoMuestreoEnDrive lanza el error y no se toca el Sheet.
function subirFotosDeMuestreo(data) {
  if (!data.Puntos || !Array.isArray(data.Puntos)) return;
  data.Puntos = data.Puntos.map(function (p) {
    if (String(p.Foto || "").indexOf("data:") !== 0) return p;
    var copia = Object.assign({}, p);
    copia.Id_Punto = p.Id_Punto || Utilities.getUuid();
    copia.Foto = guardarFotoMuestreoEnDrive(copia.Id_Punto, p.Foto);
    return copia;
  });
}

function actualizarMuestreo(data) {
  // Antes del borrado: si Drive falla, el muestreo anterior queda entero.
  subirFotosDeMuestreo(data);
  eliminarMuestreoInterno(data.Id_Muestreo);
  return guardarMuestreo(data);
}

function eliminarMuestreo(data) {
  eliminarMuestreoInterno(data.Id_Muestreo);
  return respuestaOk();
}

function eliminarMuestreoInterno(id) {
  if (!id) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hojaM = ss.getSheetByName(NOMBRE_HOJA_MUESTREO);
  var hojaP = ss.getSheetByName(NOMBRE_HOJA_MUESTREO_PUNTOS);
  if (hojaM) borrarFilasPorColumna(hojaM, 0, id);
  if (hojaP) borrarFilasPorColumna(hojaP, 1, id);
}

// --- LECTURA (?action=read_muestreos) → join de las 2 hojas ---
function leerMuestreos() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hojaM = ss.getSheetByName(NOMBRE_HOJA_MUESTREO);
  var hojaP = ss.getSheetByName(NOMBRE_HOJA_MUESTREO_PUNTOS);
  if (!hojaM) return respuestaJsonCalidad([]);

  var rowsM = hojaM.getDataRange().getValues();
  var rowsP = hojaP ? hojaP.getDataRange().getValues() : [];
  if (rowsM.length <= 1) return respuestaJsonCalidad([]);

  var out = [];
  for (var i = 1; i < rowsM.length; i++) {
    var r = rowsM[i];
    if (!r[0]) continue;

    var puntos = [];
    for (var p = 1; p < rowsP.length; p++) {
      if (rowsP[p][1] == r[0]) {
        puntos.push({
          Id_Punto: rowsP[p][0], Orden: rowsP[p][2], Lat: rowsP[p][3], Long: rowsP[p][4],
          Precision_m: rowsP[p][5], Timestamp: rowsP[p][6], Cultivo: rowsP[p][7],
          Estado_Fenologico: rowsP[p][8], Tipo_Observacion: rowsP[p][9], Objetivo: rowsP[p][10],
          Severidad: rowsP[p][11], Incidencia_pct: rowsP[p][12], Conteo_Valor: rowsP[p][13],
          Conteo_Unidad: rowsP[p][14], Nota: rowsP[p][15], Foto: resolverArchivoDrive(rowsP[p][16] || "", ID_CARPETA_PRODUCCION_FILES, CARPETA_FOTOS_MUESTREO)
        });
      }
    }

    out.push({
      Id_Muestreo: r[0],
      Fecha: r[1] ? (r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), "yyyy-MM-dd") : String(r[1])) : "",
      Establecimiento: r[2], Lote: r[3], Campania: r[4], Cultivo: r[5], Variedad: r[6],
      Responsable: r[7], Matricula: r[8], Observaciones: r[9], usuario_registro: r[10],
      Estado: r[11], Puntos: puntos
    });
  }
  return respuestaJsonCalidad(out.reverse());
}

// Guarda una foto base64 del muestreo en Drive y devuelve la ruta relativa.
function guardarFotoMuestreoEnDrive(idPunto, base64) {
  try {
    // Si ID_CARPETA_PRODUCCION_FILES está vacío, la crea dentro de
    // APP_Braun_2026/File y deja el ID nuevo en el log para configurarlo.
    var carpeta = obtenerCarpetaApp(ID_CARPETA_PRODUCCION_FILES, CARPETA_FOTOS_MUESTREO, ID_SUBCARPETA_FILE);

    var partes = base64.split(",");
    var tipo = (partes[0].match(/data:([^;]+)/) || [null, "image/jpeg"])[1];
    var extension = EXTENSIONES_POR_MIME[tipo] || "jpg";
    var nombre = (idPunto || Utilities.getUuid()) + ".foto." + new Date().getTime() + "." + extension;

    var blob = Utilities.newBlob(Utilities.base64Decode(partes[1]), tipo, nombre);
    var archivo = carpeta.createFile(blob);
    archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return CARPETA_FOTOS_MUESTREO + "/" + nombre;
  } catch (err) {
    // Igual que en guardarFotoCalidadEnDrive: antes devolvía "" y el punto se
    // guardaba sin foto respondiendo "ok", así que el celular la daba por
    // sincronizada y se perdía. Con el error, la app la conserva y reintenta.
    Logger.log("No se pudo guardar la foto del muestreo: " + err);
    throw new Error("No se pudo guardar la foto del punto en Drive: " + err);
  }
}

// Guarda una foto base64 en la carpeta de imágenes (misma convención que
// AppSheet) y devuelve la ruta relativa para la celda.
function guardarFotoCalidadEnDrive(idCalidad, columna, base64) {
  try {
    var carpeta = obtenerCarpetaApp(ID_CARPETA_CALIDAD_IMAGES, CARPETA_FOTOS_CALIDAD, ID_SUBCARPETA_IMAGES);

    var partes = base64.split(",");
    var tipo = (partes[0].match(/data:(image\/\w+)/) || [null, "image/jpeg"])[1];
    var extension = tipo.split("/")[1] === "png" ? "png" : "jpg";
    var nombre = idCalidad + "." + columna + "." + new Date().getTime() + "." + extension;

    var blob = Utilities.newBlob(Utilities.base64Decode(partes[1]), tipo, nombre);
    var archivo = carpeta.createFile(blob);
    // Sin este permiso el archivo queda privado: la ruta se graba en la celda,
    // pero la app recibe 403 al pedir la imagen (lh3.googleusercontent.com) y
    // el operario ve "Sin foto" como si nunca se hubiera guardado.
    try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (permErr) {
      Logger.log("No se pudo compartir la foto " + nombre + ": " + permErr);
    }
    // La foto es nueva: si esta ruta quedó cacheada como "NO_ENCONTRADO" en un
    // intento anterior, la limpiamos para que se resuelva en la próxima lectura.
    try { CacheService.getScriptCache().remove("img_" + nombre); } catch (cacheErr) { }
    return "Control de Calidad_Images/" + nombre;
  } catch (err) {
    // NO devolvemos "" a propósito. Antes, si Drive fallaba (típico: el proyecto
    // autorizado sin el scope .../auth/drive, que deja leer pero no crear), la
    // fila se guardaba con las celdas de imagen VACÍAS y la app borraba el
    // registro de su cola: las fotos se perdían sin que nadie se enterara.
    // Propagando el error, doPost responde {status:"error"}, la app conserva el
    // registro (con las fotos en base64) y lo reintenta cuando se arregle.
    Logger.log("No se pudo guardar la foto en Drive: " + err);
    throw new Error("No se pudo guardar la foto '" + columna + "' en Drive: " + err +
      " — revisá que el proyecto esté autorizado con el scope https://www.googleapis.com/auth/drive");
  }
}

// Convierte un índice de columna (1 = A) en su letra de notación A1.
function letraColumna(indice) {
  var letra = "";
  while (indice > 0) {
    var resto = (indice - 1) % 26;
    letra = String.fromCharCode(65 + resto) + letra;
    indice = Math.floor((indice - 1) / 26);
  }
  return letra;
}

// Fuerza el formato de porcentaje en las celdas que lo necesitan.
// appendRow() NO hereda el formato de las filas de arriba: sin esto, la app
// mandaba 88, el backend escribía 0.88 y la celda lo mostraba como "0,88" en
// lugar de "88,00%". Al releer la hoja eso volvía como 0,88 y cada edición
// dividía otra vez por 100 (88 → 0,88 → 0,0088).
function aplicarFormatoPorcentajeCalidad(hoja, fila, encabezados, columnasEscritas) {
  var a1s = [];
  for (var c = 0; c < encabezados.length; c++) {
    if (COLUMNAS_PORCENTAJE_CALIDAD.indexOf(encabezados[c]) === -1) continue;
    if (columnasEscritas && columnasEscritas.indexOf(c) === -1) continue;
    a1s.push(letraColumna(c + 1) + fila);
  }
  if (a1s.length > 0) {
    try { hoja.getRangeList(a1s).setNumberFormat("0.00%"); }
    catch (err) { Logger.log("No se pudo aplicar el formato % en la fila " + fila + ": " + err); }
  }
}

// ========================================================
// 4. NUEVO: TICKETERA (hoja "Tickets" + notificaciones por correo)
//    Matriz de notificaciones:
//      crear ticket      → correo al RESPONSABLE
//      responder ticket  → correo al SOLICITANTE (con la respuesta)
//      reasignar         → correo al NUEVO RESPONSABLE
//      cerrar            → correo al SOLICITANTE
// ========================================================

var HOJA_TICKETS = "Tickets";
// URL donde está publicada la app (para el botón "Abrir Ticketera" del correo).
// Antes apuntaba a http://127.0.0.1:5500 — "esta computadora" — así que el botón
// no le funcionaba a ningún destinatario del correo.
var URL_APP_TICKETERA = "https://santiagotorresbraun.github.io/AppBraun/";

var COLUMNAS_TICKETS = [
  "id_ticket", "fecha_creacion", "fecha_cierre",
  "nombre_solicitante", "correo_solicitante",
  "responsable_asignado", "correo_responsable",
  "prioridad", "detalle_solicitud", "estado_ticket",
  "respuesta", "fecha_respuesta", "usuario_registro", "archivo_adjunto"
];

// Devuelve la hoja "Tickets"; si no existe la crea con sus encabezados.
function obtenerHojaTickets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(HOJA_TICKETS);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_TICKETS);
    hoja.appendRow(filaSegura(COLUMNAS_TICKETS));
    hoja.setFrozenRows(1);
  }
  return hoja;
}

// --- LECTURA (?action=read_tickets) ---
function leerTickets() {
  var hoja = obtenerHojaTickets();
  var valores = hoja.getDataRange().getDisplayValues();
  if (valores.length < 2) return respuestaJsonCalidad([]);
  var encabezados = valores[0];
  var tickets = [];
  for (var f = 1; f < valores.length; f++) {
    if (!valores[f][0]) continue;
    var t = {};
    for (var c = 0; c < encabezados.length; c++) t[encabezados[c]] = valores[f][c];
    tickets.push(t);
  }
  return respuestaJsonCalidad(tickets.reverse()); // más recientes primero
}

// --- CREAR (_accion: "crear_ticket") → guarda la fila y notifica al responsable ---
function crearTicket(body, emailAutenticado) {
  var hoja = obtenerHojaTickets();

  // Evitar duplicados si el dispositivo reintenta la sincronización
  if (body.id_ticket && buscarFilaTicket(hoja, body.id_ticket) !== -1) {
    return respuestaJsonCalidad({ ok: true, nota: "ya existía" });
  }

  var fila = COLUMNAS_TICKETS.map(function (col) {
    var v = body[col];
    if (v === undefined || v === null) return "";
    // El adjunto en base64 puede superar el límite de 50.000 caracteres por celda
    if (col === "archivo_adjunto" && String(v).length > 45000) return "(adjunto demasiado grande: viajó por correo)";
    return v;
  });
  hoja.appendRow(filaSegura(fila));

  // Notificación al responsable
  if (body.correo_responsable) {
    enviarMailTicket(
      body.correo_responsable,
      "Nuevo ticket de " + (body.nombre_solicitante || "un solicitante") + " [" + (body.prioridad || "Baja") + "]",
      "Nuevo Ticket Asignado",
      "<b>" + escaparHtmlCorreo(body.nombre_solicitante || "") + "</b> te asignó un ticket. Estos son los datos:",
      body,
      body.correo_solicitante,
      body.archivo_adjunto,
      emailAutenticado
    );
  }
  return respuestaJsonCalidad({ ok: true });
}

// --- ACTUALIZAR (_accion: "actualizar_ticket") → reasignación / cambio de estado ---
function actualizarTicket(body, emailAutenticado) {
  var hoja = obtenerHojaTickets();
  var filaIdx = buscarFilaTicket(hoja, body.id_ticket);
  if (filaIdx === -1) return respuestaJsonCalidad({ ok: false, error: "id_ticket no encontrado" });

  var anterior = leerFilaTicket(hoja, filaIdx);
  aplicarPatchTicket(hoja, filaIdx, body);
  var actual = leerFilaTicket(hoja, filaIdx);

  // Reasignación → correo al NUEVO responsable
  if (body.correo_responsable && body.correo_responsable !== anterior.correo_responsable) {
    enviarMailTicket(
      body.correo_responsable,
      "Te reasignaron un ticket de " + (actual.nombre_solicitante || "") + " [" + (actual.prioridad || "Baja") + "]",
      "Ticket Reasignado",
      "Te acaban de asignar este ticket:",
      actual,
      actual.correo_solicitante,
      null,
      emailAutenticado
    );
  }

  // Cierre → correo al solicitante
  if (body.estado_ticket === "Cerrado" && anterior.estado_ticket !== "Cerrado" && actual.correo_solicitante) {
    enviarMailTicket(
      actual.correo_solicitante,
      "Tu ticket fue cerrado — " + (actual.id_ticket || ""),
      "Ticket Cerrado",
      "Tu ticket fue marcado como <b>Cerrado</b> por el equipo:",
      actual,
      actual.correo_responsable,
      null,
      emailAutenticado
    );
  }
  return respuestaJsonCalidad({ ok: true });
}

// --- RESPONDER (_accion: "responder_ticket") → guarda la respuesta y avisa al solicitante ---
function responderTicket(body, emailAutenticado) {
  var hoja = obtenerHojaTickets();
  var filaIdx = buscarFilaTicket(hoja, body.id_ticket);
  if (filaIdx === -1) return respuestaJsonCalidad({ ok: false, error: "id_ticket no encontrado" });

  aplicarPatchTicket(hoja, filaIdx, body);
  var actual = leerFilaTicket(hoja, filaIdx);

  if (actual.correo_solicitante) {
    enviarMailTicket(
      actual.correo_solicitante,
      "Respuesta a tu ticket — " + (actual.id_ticket || ""),
      "Tu Ticket Tiene Respuesta",
      "<b>" + escaparHtmlCorreo(actual.responsable_asignado || "El responsable") + "</b> respondió tu ticket:",
      actual,
      actual.correo_responsable,
      null,
      emailAutenticado
    );
  }
  return respuestaJsonCalidad({ ok: true });
}

// --- AUXILIARES TICKETS ---
function buscarFilaTicket(hoja, idTicket) {
  if (!idTicket) return -1;
  var ids = hoja.getRange(1, 1, hoja.getLastRow(), 1).getDisplayValues();
  for (var f = 1; f < ids.length; f++) {
    if (String(ids[f][0]).trim() === String(idTicket).trim()) return f + 1;
  }
  return -1;
}

function leerFilaTicket(hoja, filaIdx) {
  var valores = hoja.getRange(filaIdx, 1, 1, COLUMNAS_TICKETS.length).getDisplayValues()[0];
  var t = {};
  COLUMNAS_TICKETS.forEach(function (col, i) { t[col] = valores[i]; });
  return t;
}

function aplicarPatchTicket(hoja, filaIdx, body) {
  COLUMNAS_TICKETS.forEach(function (col, i) {
    if (col === "id_ticket") return;
    if (body[col] !== undefined) hoja.getRange(filaIdx, i + 1).setValue(celdaSegura(body[col]));
  });
}

// ========================================================
// 5. NUEVO: USUARIOS DE LA EMPRESA (hoja "Usuarios")
//    Fuente compartida de la lista de miembros: la app la baja al iniciar
//    (?action=read_usuarios) y la cachea para el login offline.
// ========================================================

var HOJA_USUARIOS = "Usuarios";

// Los 8 usuarios originales: se siembran al crear la hoja por primera vez.
var USUARIOS_SEMILLA = [
  ["Melisa Braun",    "melisa.braun@braunrelacionescomerciales.com.ar"],
  ["Alejo Chamorro",  "alejo.chamorro@braunrelacionescomerciales.com.ar"],
  ["Lucas Ramis",     "lucas.ramis@braunrelacionescomerciales.com.ar"],
  ["Juan Cavallera",  "juan.cavallera@braunrelacionescomerciales.com.ar"],
  ["Pablo Suárez",    "pablo.suarez@braunrelacionescomerciales.com.ar"],
  ["Jonathan Rui",    "jonathan.rui@braunrelacionescomerciales.com.ar"],
  ["Carla Candoni",   "carla.candoni@braunrelacionescomerciales.com.ar"],
  ["Santiago Torres", "santiago.torres@braunrelacionescomerciales.com.ar"]
];

function obtenerHojaUsuarios() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(HOJA_USUARIOS);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_USUARIOS);
    hoja.appendRow(filaSegura(["nombre", "email"]));
    hoja.setFrozenRows(1);
    USUARIOS_SEMILLA.forEach(function (u) { hoja.appendRow(filaSegura(u)); });
  }
  return hoja;
}

function leerUsuarios() {
  var hoja = obtenerHojaUsuarios();
  var valores = hoja.getDataRange().getDisplayValues();
  var usuarios = [];
  for (var f = 1; f < valores.length; f++) {
    if (!valores[f][1]) continue;
    usuarios.push({ nombre: valores[f][0], email: String(valores[f][1]).trim().toLowerCase() });
  }
  return respuestaJsonCalidad(usuarios);
}

function agregarUsuario(body) {
  if (!body.email || !body.nombre) return respuestaJsonCalidad({ ok: false, error: "Faltan nombre o email" });
  var hoja = obtenerHojaUsuarios();
  var email = String(body.email).trim().toLowerCase();
  // Solo correos de la empresa (o las excepciones de 06_acceso.gs): con un
  // Gmail propio, el código de recuperación le daba una cuenta a cualquiera.
  if (typeof emailPermitido === "function" && !emailPermitido(email)) {
    return respuestaJsonCalidad({ ok: false, error: "Solo se pueden agregar correos de la empresa. Para una excepción, pedile al administrador que la sume en CORREOS_PERMITIDOS." });
  }
  var valores = hoja.getDataRange().getDisplayValues();
  for (var f = 1; f < valores.length; f++) {
    if (String(valores[f][1]).trim().toLowerCase() === email) {
      return respuestaJsonCalidad({ ok: true, nota: "ya existía" });
    }
  }
  hoja.appendRow(filaSegura([String(body.nombre).trim(), email]));
  return respuestaJsonCalidad({ ok: true });
}

function eliminarUsuario(body) {
  if (!body.email) return respuestaJsonCalidad({ ok: false, error: "Falta el email" });
  var hoja = obtenerHojaUsuarios();
  var email = String(body.email).trim().toLowerCase();
  // Los usuarios originales no se borran desde la app. La pantalla ya lo
  // impedía con un candado, pero el backend no, y el candado se saltea con
  // un POST a mano.
  var esSemilla = USUARIOS_SEMILLA.some(function (u) { return u[1].toLowerCase() === email; });
  if (esSemilla) return respuestaJsonCalidad({ ok: false, error: "Ese usuario es de los originales y no se puede quitar desde la app." });
  var valores = hoja.getDataRange().getDisplayValues();
  for (var f = valores.length - 1; f >= 1; f--) {
    if (String(valores[f][1]).trim().toLowerCase() === email) hoja.deleteRow(f + 1);
  }
  return respuestaJsonCalidad({ ok: true });
}

// Correo HTML institucional. replyTo apunta a la contraparte para que
// "Responder" del cliente de correo también funcione como canal directo.
// Los campos del ticket los escribe cualquiera que lo cree, y este correo sale
// desde la cuenta de Braun: sin escapar, se podía meter HTML (un link falso, un
// formulario) en un mail legítimo (hallazgo 4 de AUDITORIA_2026-10-30.md).
function escaparHtmlCorreo(texto) {
  return String(texto === undefined || texto === null ? "" : texto)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// La Ticketera es interna: el correo sale solo si el destinatario está en la
// hoja Usuarios. Antes iba a cualquier correo_responsable que mandara el
// pedido, con cualquier adjunto y sin constancia (SEC-03 de la segunda
// auditoría): servía para mandar un archivo a un tercero desde Braun.
function enviarMailTicket(destinatario, asunto, titulo, intro, t, replyTo, adjuntoBase64, emailAutenticado) {
  destinatario = String(destinatario || "").trim().toLowerCase();
  if (typeof esUsuarioDeLaApp === "function" && !esUsuarioDeLaApp(destinatario)) {
    Logger.log("Correo de ticket NO enviado: " + destinatario + " no está en la hoja Usuarios.");
    return;
  }
  if (replyTo && typeof esUsuarioDeLaApp === "function" && !esUsuarioDeLaApp(replyTo)) replyTo = "";
  try {
    var colorPrio = t.prioridad === "Alta" ? "#c62828" : (t.prioridad === "Media" ? "#ef6c00" : "#2e7d32");
    // val va escapado; valHtml es para las celdas que arma este mismo código.
    var filaHtml = function (et, val, valHtml) {
      var celda = valHtml !== undefined ? valHtml : escaparHtmlCorreo(val || "-");
      return '<tr><td style="padding:6px 10px;border-bottom:1px solid #eee;color:#777;white-space:nowrap">' + et + '</td>' +
             '<td style="padding:6px 10px;border-bottom:1px solid #eee;color:#333">' + celda + '</td></tr>';
    };
    var fechaLegible = "";
    try { fechaLegible = Utilities.formatDate(new Date(t.fecha_creacion), Session.getScriptTimeZone(), "dd/MM/yyyy HH:mm"); } catch (e) { fechaLegible = t.fecha_creacion || ""; }

    var html =
      '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden">' +
        '<div style="background:#a31e1e;color:#ffffff;padding:14px 20px;font-size:17px;font-weight:bold">Ticketera Braun — ' + titulo + '</div>' +
        '<div style="padding:18px 20px;color:#333333">' +
          '<p style="margin-top:0">' + intro + '</p>' +
          '<table style="border-collapse:collapse;width:100%;font-size:14px">' +
            filaHtml("Ticket", t.id_ticket) +
            filaHtml("Fecha", fechaLegible) +
            filaHtml("Solicitante", (t.nombre_solicitante || "") + " <" + (t.correo_solicitante || "") + ">") +
            filaHtml("Responsable", t.responsable_asignado) +
            filaHtml("Prioridad", "", '<span style="background:' + colorPrio + ';color:#fff;padding:2px 10px;border-radius:10px;font-size:12px;font-weight:bold">' + escaparHtmlCorreo(t.prioridad || "Baja") + '</span>') +
            filaHtml("Estado", t.estado_ticket) +
            filaHtml("Detalle", t.detalle_solicitud) +
          '</table>' +
          (t.respuesta ? '<div style="background:#f5f5f5;border-left:4px solid #a31e1e;padding:10px 14px;margin-top:14px"><b>Respuesta:</b><br>' + escaparHtmlCorreo(t.respuesta) + '</div>' : '') +
          '<p style="text-align:center;margin:24px 0 8px">' +
            '<a href="' + URL_APP_TICKETERA + '#/ticketera" style="background:#a31e1e;color:#ffffff;padding:11px 28px;border-radius:6px;text-decoration:none;font-weight:bold">Abrir Ticketera</a>' +
          '</p>' +
          '<p style="color:#999;font-size:12px;text-align:center">También podés responder directamente a este correo.</p>' +
        '</div>' +
      '</div>';

    var opciones = { htmlBody: html, name: "Ticketera Braun" };
    if (replyTo) opciones.replyTo = replyTo;

    // Adjunto (si el ticket se creó con archivo). Solo PDF, PNG o JPG y hasta
    // ADJUNTO_TICKET_MAX_BYTES (06_acceso.gs); otro tipo no se adjunta.
    if (adjuntoBase64 && String(adjuntoBase64).indexOf("data:") === 0) {
      try {
        var partes = String(adjuntoBase64).split(",");
        var mime = ((partes[0].match(/data:([^;]+)/) || [null, ""])[1]).toLowerCase();
        if (mime === "image/jpg") mime = "image/jpeg";
        var ext = (typeof TIPOS_ADJUNTO_TICKET === "object") ? TIPOS_ADJUNTO_TICKET[mime] : null;
        var bytes = Utilities.base64Decode(partes[1]);
        if (ext && bytes.length <= ADJUNTO_TICKET_MAX_BYTES) {
          opciones.attachments = [Utilities.newBlob(bytes, mime, "adjunto-" + (t.id_ticket || "ticket") + "." + ext)];
        } else {
          Logger.log("Adjunto del ticket descartado: tipo " + mime + ", " + bytes.length + " bytes.");
        }
      } catch (errAdj) { Logger.log("No se pudo adjuntar el archivo: " + errAdj); }
    }

    MailApp.sendEmail(destinatario, asunto, "Abrí este correo con un cliente que soporte HTML.", opciones);

    // Constancia en Correos_Enviados, igual que los reportes (06_acceso.gs).
    if (typeof registrarCorreoEnviado === "function") {
      registrarCorreoEnviado({ Correo: destinatario, Correo_Asunto: asunto, Tipo_Reporte: "ticket",
                               Id_Carga: t.id_ticket, usuario_registro: t.correo_solicitante },
                             emailAutenticado || "");
    }
  } catch (err) {
    Logger.log("No se pudo enviar el correo del ticket: " + err);
  }
}


// ============================================================================
//  HALLAZGO 6 — Las fotos de Control de Carga salen del Sheet y van a Drive
// ----------------------------------------------------------------------------
//  Medido el 10/09/2026 sobre los datos reales: en la hoja "Orden" hay 39 fotos
//  guardadas en base64 que pesan 3.865 KB, y 12 firmas que pesan 198 KB. Las
//  fotos son el 95% del peso. Una carga con fotos ocupa 644 KB de fotos.
//
//  Hoy solo 6 de 253 cargas llevan foto. El dia que todos las saquen como
//  corresponde, 200 cargas por año serian ~135 MB por año adentro del Sheet, y
//  ?action=read -que hoy ya tarda 8,6 segundos- se vuelve inusable.
//
//  Calidad, Produccion y los archivos de Carta de Porte YA suben a Drive. Esto
//  le pone a Control de Carga el mismo tratamiento.
//
//  POR QUE SE GUARDA LA URL lh3 Y NO LA RUTA RELATIVA
//  ---------------------------------------------------
//  Calidad guarda "Control de Calidad_Images/xxx.jpg" y despues resuelve esa
//  ruta a una URL, con cache, una por una. Para Carga eso no sirve: son 10
//  imagenes por fila y 253 filas; resolverlas en cada lectura seria eterno.
//
//  Aca se guarda directamente la URL final. Y se usa lh3.googleusercontent.com,
//  NO drive.google.com/uc, porque se verificaron las dos:
//
//      lh3.googleusercontent.com/d/<id>  ->  200 + Access-Control-Allow-Origin: *
//      drive.google.com/uc?id=<id>       ->  403 con Origin del sitio
//
//  Esa diferencia importa: con lh3 la foto se ve en un <img> Y se puede bajar
//  con fetch() para meterla en el PDF. Con /uc no: es exactamente por eso que
//  las fotos de Produccion no salian en el reporte de muestreo.
// ============================================================================

// Carpeta donde van las fotos de Control de Carga. Si queda vacio, se crea sola
// dentro de APP_Braun_2026/Images y deja el ID en el log para configurarlo.
var ID_CARPETA_CARGA_IMAGES = "";
var CARPETA_FOTOS_CARGA     = "Control de Carga_Images";

// Los 8 campos de foto de la hoja "Orden".
var CAMPOS_FOTO_CARGA = [
  "Foto_Frente", "Foto_Culo", "Foto_Interior_Chasis", "Foto_Interior_Acoplado",
  "Foto_Proceso_Carga", "Foto_Etiqueta_Bolsa", "Foto_Camion_Cargado", "Foto_Ticket_Balanza"
];

// LAS FIRMAS SE QUEDAN EN LA CELDA, a proposito.
//
// Se midio: las firmas son 198 KB de los 4.063 KB, o sea el 5% del peso
// (16 KB cada una). Las fotos son el 95%. Sacando solo las fotos, una carga
// pasa de 677 KB a 33 KB: el 95% del beneficio.
//
// Y moverlas rompe dos cosas del editor de cargas:
//   1. restaurarFirmaEnCanvas() descarta cualquier valor de menos de 100
//      caracteres. Una URL lh3 mide unos 50: la firma desapareceria al editar.
//   2. Dibujar una imagen de otro dominio en un canvas lo "contamina", y
//      soloPTFirma() hace canvas.toDataURL() al guardar -> SecurityError.
//      Se podria arreglar con crossOrigin="anonymous", pero son tres cambios
//      en un camino que hoy anda, por el 5% del problema.
//
// Si algun dia las firmas pesan de verdad, se agrega esta lista al concat de
// abajo y se arreglan esos dos puntos primero.
var CAMPOS_FIRMA_CARGA = ["Firma_Chofer", "Firma_Control"];

// OJO: en la HOJA las columnas NO se llaman como en la app.
// La app manda "Foto_Frente"; el encabezado de la hoja dice "Foto1".
// Vienen de la epoca de AppSheet. La migracion recorre la HOJA, asi que
// tiene que buscar por estos nombres, no por los de la app.
//
// La primera version de migrarImagenesDeCargaADrive() buscaba por los
// nombres de la app y no encontraba ninguna columna: no movio nada (por
// suerte) pero tampoco hizo nada.
var COLUMNAS_FOTO_EN_HOJA_ORDEN = ["Foto1", "Foto2", "Foto3", "Foto4", "Foto5", "Foto6", "Foto7", "Foto8"];


// ---------------------------------------------------------------------------
// Sube UNA imagen y devuelve su URL definitiva
// ---------------------------------------------------------------------------
function subirImagenCargaADrive(idCarga, campo, base64) {
  try {
    var carpeta = obtenerCarpetaApp(ID_CARPETA_CARGA_IMAGES, CARPETA_FOTOS_CARGA, ID_SUBCARPETA_IMAGES);

    var partes = base64.split(",");
    if (partes.length < 2) return "";

    var tipo = (partes[0].match(/data:(image\/\w+)/) || [null, "image/jpeg"])[1];
    var extension = EXTENSIONES_POR_MIME[tipo] || "jpg";
    var nombre = (idCarga || Utilities.getUuid()) + "." + campo + "." + new Date().getTime() + "." + extension;

    var blob = Utilities.newBlob(Utilities.base64Decode(partes[1]), tipo, nombre);
    var archivo = carpeta.createFile(blob);

    // Sin este permiso el archivo queda privado: la URL se graba igual pero la
    // app recibe 403 y el operario ve "Sin foto", como si nunca se hubiera
    // guardado. Ya paso con las fotos de Calidad.
    try {
      archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (permErr) {
      Logger.log("No se pudo compartir " + nombre + ": " + permErr);
    }

    return "https://lh3.googleusercontent.com/d/" + archivo.getId();

  } catch (err) {
    // NO se devuelve "" en silencio: si Drive falla (tipico: el proyecto
    // autorizado sin el scope .../auth/drive, que deja leer pero no crear), es
    // preferible que la foto quede en base64 adentro de la celda -fea pero
    // presente- a que se pierda. El que llama decide con esto.
    Logger.log("No se pudo subir " + campo + " de " + idCarga + ": " + err);
    throw err;
  }
}


// ---------------------------------------------------------------------------
// Reemplaza en `data` las imagenes base64 por sus URL de Drive
// ---------------------------------------------------------------------------
// Muta `data` a proposito: despues insertarFilaOrden escribe lo que quedo.
// Devuelve cuantas subio, para el log.
//
// Si una imagen falla, se la deja como estaba (base64) y se sigue con las
// demas. Vale mas una carga guardada con una foto pesada que una carga perdida.
function subirImagenesDeCarga(data) {
  if (!data) return 0;

  var campos = CAMPOS_FOTO_CARGA;   // las firmas NO: ver el comentario de arriba
  var subidas = 0;
  var fallaron = [];

  for (var i = 0; i < campos.length; i++) {
    var campo = campos[i];
    var valor = data[campo];

    // Solo se sube lo que es base64. Si ya es una URL (reintento de la cola
    // offline, o una edicion), se deja como esta: subirla de nuevo dejaria un
    // archivo huerfano en Drive por cada reintento.
    if (!valor || typeof valor !== "string" || valor.indexOf("data:image") !== 0) continue;

    try {
      var url = subirImagenCargaADrive(data.Id_Carga, campo, valor);
      if (url) { data[campo] = url; subidas++; }
    } catch (err) {
      fallaron.push(campo);   // queda el base64: se guarda igual
    }
  }

  if (fallaron.length) {
    Logger.log("Carga " + data.Id_Carga + ": " + fallaron.length +
               " imagen(es) quedaron en base64 porque Drive fallo: " + fallaron.join(", "));
  }
  return subidas;
}


// ---------------------------------------------------------------------------
// MIGRACION de lo que ya esta guardado — se corre UNA vez, a mano
// ---------------------------------------------------------------------------
// Recorre la hoja "Orden", sube a Drive cada imagen que hoy es base64 y deja la
// URL en su lugar. Se puede correr varias veces sin miedo: lo que ya es URL lo
// saltea.
//
// COMO SE USA:
//   1. Abrir el editor de Apps Script
//   2. Elegir "migrarImagenesDeCargaADrive" y darle a Ejecutar
//   3. Mirar el log (Ver > Registros)
//
// Antes de correrla conviene sacar una copia del Sheet (Archivo > Hacer una
// copia). Son 51 imagenes en 6 filas: tarda alrededor de un minuto.
function migrarImagenesDeCargaADrive() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_ORDEN);
  if (!hoja) { Logger.log("No encontre la hoja " + NOMBRE_HOJA_ORDEN); return; }

  var datos = hoja.getDataRange().getValues();
  var encabezados = datos[0];

  // Se buscan las columnas POR NOMBRE, no por posicion: la hoja "Orden" ya
  // tiene el problema de leerse por posicion (hallazgo 9) y no hay que
  // agregarle uno mas.
  var campos = COLUMNAS_FOTO_EN_HOJA_ORDEN;   // "Foto1".."Foto8", no los nombres de la app
  var columnas = {};
  for (var c = 0; c < encabezados.length; c++) {
    var nombre = String(encabezados[c]).trim();
    if (campos.indexOf(nombre) !== -1) columnas[nombre] = c;
  }

  var faltantes = campos.filter(function (x) { return !(x in columnas); });
  if (faltantes.length) {
    Logger.log("OJO: no encontre estas columnas: " + faltantes.join(", "));
    // Se listan los encabezados REALES para no tener que adivinar cual es
    // el nombre correcto.
    Logger.log("Los encabezados que SI tiene la hoja son: " + encabezados.join(" | "));
    if (faltantes.length === campos.length) {
      Logger.log("No se encontro NINGUNA columna de foto: no se toco nada.");
      return;
    }
  }

  var migradas = 0, salteadas = 0, errores = 0, filas = 0;

  for (var f = 1; f < datos.length; f++) {
    var idCarga = datos[f][0];
    var cambio = false;

    for (var k in columnas) {
      var col = columnas[k];
      var valor = String(datos[f][col] || "");
      if (valor.indexOf("data:image") !== 0) { if (valor) salteadas++; continue; }

      try {
        var url = subirImagenCargaADrive(idCarga, k, valor);
        if (url) {
          hoja.getRange(f + 1, col + 1).setValue(url);
          migradas++;
          cambio = true;
        }
      } catch (err) {
        errores++;
        Logger.log("Fila " + (f + 1) + " campo " + k + ": " + err);
      }
    }
    if (cambio) filas++;
  }

  Logger.log("=== MIGRACION TERMINADA ===");
  Logger.log("  imagenes movidas a Drive: " + migradas);
  Logger.log("  filas tocadas: " + filas);
  Logger.log("  ya estaban como URL (no se tocaron): " + salteadas);
  Logger.log("  errores: " + errores);
  if (errores) Logger.log("  -> las que fallaron siguen en base64: se puede volver a correr");
}


// ---------------------------------------------------------------------------
// Cuanto pesa hoy la hoja "Orden" — para medir antes y despues
// ---------------------------------------------------------------------------
function medirPesoDeLaHojaOrden() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_ORDEN);
  if (!hoja) { Logger.log("No encontre la hoja"); return; }

  var datos = hoja.getDataRange().getValues();
  var total = 0, enBase64 = 0, cuantas = 0;

  for (var f = 1; f < datos.length; f++) {
    for (var c = 0; c < datos[f].length; c++) {
      var v = String(datos[f][c] || "");
      total += v.length;
      if (v.indexOf("data:") === 0) { enBase64 += v.length; cuantas++; }
    }
  }

  Logger.log("Filas: " + (datos.length - 1));
  Logger.log("Peso total de la hoja: " + Math.round(total / 1024) + " KB");
  Logger.log("De eso, en base64: " + Math.round(enBase64 / 1024) + " KB en " + cuantas + " celdas (" +
             (total ? Math.round(enBase64 / total * 100) : 0) + "%)");
}


// ============================================================================
//  EDITAR LOS KG DE DESCARGA DESDE EL MÓDULO DE CONTRATOS
// ----------------------------------------------------------------------------
//  La vista de Contratos aplana los contratos de todas las cargas: cada fila es
//  un contrato. Los "Kg Descarga" se cargaban solo desde Control de Carga, y
//  para corregir uno había que abrir la carga entera y volver a guardarla.
//
//  Esta acción toca UNA celda. No pasa por "actualizar", que borra la fila de
//  la carga y la vuelve a insertar: para cambiar un número eso es desproporcionado
//  y arriesga el resto del registro.
//
//  La fila se busca por el UUID de la columna 1 de "Contrato Comercial", que ya
//  existía desde siempre pero no se le devolvía al front. Buscar por carta de
//  porte no serviría: se repite entre cargas.
// ============================================================================

function actualizarKgDescarga(data) {
  try {
    var idContrato = String(data.id_contrato || "").trim();
    if (!idContrato) return respuestaErrorKg("Falta el identificador del contrato");

    // Se acepta vacío para poder BORRAR el valor, pero si viene algo tiene que
    // ser un número que cierre.
    var crudo = data.kg_descarga;
    var kg = "";
    if (crudo !== "" && crudo !== null && crudo !== undefined) {
      kg = Number(crudo);
      if (isNaN(kg)) return respuestaErrorKg("Los kg de descarga tienen que ser un número");
      if (kg < 0)    return respuestaErrorKg("Los kg de descarga no pueden ser negativos");
      // Un camión no lleva un millón de kilos: casi siempre es un cero de más.
      if (kg > 1000000) return respuestaErrorKg("Los kg de descarga parecen equivocados (más de 1.000.000)");
    }

    var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_CONTRATO);
    if (!hoja) return respuestaErrorKg("No encontré la hoja " + NOMBRE_HOJA_CONTRATO);

    var valores = hoja.getDataRange().getValues();
    var fila = -1;
    for (var f = 1; f < valores.length; f++) {
      if (String(valores[f][0]).trim() === idContrato) { fila = f; break; }
    }
    if (fila === -1) return respuestaErrorKg("No encontré ese contrato. ¿Se borró la carga?");

    // Columna 9 (índice 8) = Kg Descarga. Ver guardarProductosYContratos().
    hoja.getRange(fila + 1, 9).setValue(kg);
    SpreadsheetApp.flush();

    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      id_contrato: idContrato,
      kg_descarga: kg,
      // Se devuelven los kg de la CP para que el front pueda recalcular la
      // diferencia con lo que quedó guardado de verdad, y no con lo que creía.
      kg_cp: parseFloat(valores[fila][6]) || 0
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    Logger.log("actualizarKgDescarga: " + error);
    return respuestaErrorKg(error.toString());
  }
}

function respuestaErrorKg(mensaje) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "error", message: mensaje
  })).setMimeType(ContentService.MimeType.JSON);
}


// ---------------------------------------------------------------------------
// Cuanto tarda ?action=read, medido DESDE ADENTRO de Apps Script
// ---------------------------------------------------------------------------
// Desde afuera solo se ve el total, que incluye la red y el arranque en frio.
// Esto separa lo que tarda cada parte, que es lo unico que dice si un cambio
// en el codigo sirvio o si el tiempo se va en otro lado.
//
// Se corre a mano desde el editor y NO escribe nada.
function medirLecturaDeCargas() {
  var t0 = new Date().getTime();

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var o = ss.getSheetByName(NOMBRE_HOJA_ORDEN).getDataRange().getValues();
  var p = ss.getSheetByName(NOMBRE_HOJA_PRODUCTO).getDataRange().getValues();
  var c = ss.getSheetByName(NOMBRE_HOJA_CONTRATO).getDataRange().getValues();
  var tLeer = new Date().getTime();

  var salida = doGet({ parameter: {} });
  var tTodo = new Date().getTime();

  var texto = salida.getContent ? salida.getContent() : String(salida);

  Logger.log("=== LECTURA DE CARGAS ===");
  Logger.log("  filas: Orden " + (o.length - 1) + " | Producto " + (p.length - 1) + " | Contrato " + (c.length - 1));
  Logger.log("  leer las 3 hojas del Sheet: " + (tLeer - t0) + " ms");
  Logger.log("  doGet completo:             " + (tTodo - tLeer) + " ms");
  Logger.log("  TOTAL en el servidor:       " + (tTodo - t0) + " ms");
  Logger.log("  tamaño de la respuesta:     " + Math.round(texto.length / 1024) + " KB");
  Logger.log("");
  Logger.log("  (lo que tarde de mas en el navegador es red + arranque en frio)");
}


// ============================================================================
//  PRODUCCIÓN → INFORMES DE CAMPO
// ----------------------------------------------------------------------------
//  Hojas: "Informes_Campo" (encabezado) + "Informes_Campo_Lotes" (una fila por
//  lote medido en esa visita). Mismo patrón que Muestreo → Muestreo_Puntos.
//
//  Por qué el detalle por lote va en su propia hoja y no en una celda: es el
//  dato que hace posible ver la evolución de un lote a lo largo de la campaña
//  (14,3 sem/m en la siembra → 11,9 pl/m en el nacimiento). Metido adentro de un
//  párrafo, como está hoy en WhatsApp, ese número no se puede consultar nunca.
//
//  LO QUE ESTA VERSIÓN NO HACE: la media (fotos y videos) NO llega acá. Se queda
//  en el celular y viaja por WhatsApp. El video no puede pasar por Apps Script
//  —tamaño, base64, el límite de 6 minutos y la cuota diaria, los cuatro a la
//  vez— así que va a subir directo del navegador a Drive en la Fase 3.
//  Ver DOCUMENTACION_PRODUCCION_V2.md §5 y §6.
// ============================================================================

var NOMBRE_HOJA_INFORMES = "Informes_Campo";
var NOMBRE_HOJA_INFORMES_LOTES = "Informes_Campo_Lotes";

var COLS_INFORMES = ["Id_Informe", "Fecha", "Tipo", "Id_Contrato", "Codigo",
  "Descripcion", "Campania", "Cultivo", "Variedad", "Responsable", "Matricula",
  "Textos_Plano", "Mensaje", "Estado", "usuario_registro"];

// Las columnas de medición son TODAS las posibles: cada tipo de informe llena
// las suyas y deja el resto vacías. Es a propósito — una sola tabla se puede
// consultar y graficar; una tabla por tipo, no.
var COLS_INFORMES_LOTES = ["Id_Lote_Informe", "Id_Informe", "Orden", "Lote",
  "sem_m", "plantas_m", "prof_cm", "dano_pct", "kg",
  "distribucion", "humedad", "estadio", "nota"];

// --- GUARDAR (_accion: "guardar_informe") ---
function guardarInformeCampo(data) {
  var hojaI = obtenerHojaConEncabezados(NOMBRE_HOJA_INFORMES, COLS_INFORMES);
  var hojaL = obtenerHojaConEncabezados(NOMBRE_HOJA_INFORMES_LOTES, COLS_INFORMES_LOTES);

  // Idempotencia: la app reintenta el mismo POST cuando no puede leer la
  // respuesta. Sin esto, cada reintento agregaría otra fila.
  if (data.Id_Informe && buscarFilaPorId(hojaI, data.Id_Informe) !== -1) {
    return respuestaOk();
  }

  hojaI.appendRow(filaSegura([
    data.Id_Informe || "", data.Fecha || "", data.Tipo || "", data.Id_Contrato || "",
    data.Codigo || "", data.Descripcion || "", data.Campania || "", data.Cultivo || "",
    data.Variedad || "", data.Responsable || "", data.Matricula || "",
    data.Textos_Plano || "", data.Mensaje || "", data.Estado || "Borrador",
    data.usuario_registro || ""
  ]));

  if (data.Lotes && Array.isArray(data.Lotes)) {
    data.Lotes.forEach(function (l, i) {
      if (!l || !l.Lote) return; // un lote sin nombre es una fila a medio cargar
      hojaL.appendRow(filaSegura([
        Utilities.getUuid(), data.Id_Informe || "", (i + 1), l.Lote || "",
        numeroOVacio(l.sem_m), numeroOVacio(l.plantas_m), numeroOVacio(l.prof_cm), numeroOVacio(l.dano_pct), numeroOVacio(l.kg),
        l.distribucion || "", numeroOVacio(l.humedad), l.estadio || "", l.nota || ""
      ]));
    });
  }
  return respuestaOk();
}

// --- ACTUALIZAR (_accion: "actualizar_informe") ---
// Borra y reinserta, igual que Muestreo. El informe se edita muchas veces
// mientras se recorre el lote, y reinsertar entero evita tener que resolver qué
// lote se agregó, cuál se borró y cuál cambió de número.
function actualizarInformeCampo(data) {
  eliminarInformeCampoInterno(data.Id_Informe);
  return guardarInformeCampo(data);
}

function eliminarInformeCampo(data) {
  eliminarInformeCampoInterno(data.Id_Informe);
  return respuestaOk();
}

function eliminarInformeCampoInterno(id) {
  if (!id) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hojaI = ss.getSheetByName(NOMBRE_HOJA_INFORMES);
  var hojaL = ss.getSheetByName(NOMBRE_HOJA_INFORMES_LOTES);
  if (hojaI) borrarFilasPorColumna(hojaI, 0, id);
  if (hojaL) borrarFilasPorColumna(hojaL, 1, id);
}

// --- LECTURA (?action=read_informes) → join de las 2 hojas ---
function leerInformesCampo() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hojaI = ss.getSheetByName(NOMBRE_HOJA_INFORMES);
  var hojaL = ss.getSheetByName(NOMBRE_HOJA_INFORMES_LOTES);
  if (!hojaI) return respuestaJsonCalidad([]);

  var rowsI = hojaI.getDataRange().getValues();
  var rowsL = hojaL ? hojaL.getDataRange().getValues() : [];
  if (rowsI.length <= 1) return respuestaJsonCalidad([]);

  // Índice por Id_Informe, armado UNA vez. El bucle anidado (por cada informe,
  // recorrer todos los lotes) crece al cuadrado: es el mismo error que ya se
  // corrigió en el historial de cargas.
  var lotesPorInforme = {};
  for (var f = 1; f < rowsL.length; f++) {
    var idL = String(rowsL[f][1] || "");
    if (!idL) continue;
    if (!lotesPorInforme[idL]) lotesPorInforme[idL] = [];
    lotesPorInforme[idL].push({
      Orden: rowsL[f][2], Lote: rowsL[f][3],
      sem_m: rowsL[f][4], plantas_m: rowsL[f][5], prof_cm: rowsL[f][6],
      dano_pct: rowsL[f][7], kg: rowsL[f][8],
      distribucion: rowsL[f][9], humedad: rowsL[f][10],
      estadio: rowsL[f][11], nota: rowsL[f][12]
    });
  }

  var out = [];
  for (var i = 1; i < rowsI.length; i++) {
    var r = rowsI[i];
    if (!r[0]) continue;

    // Los bloques narrados viajan como JSON en una celda. Si esa celda quedó
    // mal (una edición a mano en el Sheet), NO se cae la lectura entera: se
    // devuelve vacío y el informe sigue siendo legible por su columna Mensaje.
    var textos = {};
    try { if (r[11]) textos = JSON.parse(r[11]); } catch (err) {
      Logger.log("Informe " + r[0] + ": Textos_Plano no es JSON válido: " + err);
    }

    out.push({
      Id_Informe: r[0],
      Fecha: r[1] ? (r[1] instanceof Date
        ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), "yyyy-MM-dd")
        : String(r[1])) : "",
      Tipo: r[2], Id_Contrato: r[3], Codigo: r[4], Descripcion: r[5],
      Campania: r[6], Cultivo: r[7], Variedad: r[8], Responsable: r[9],
      Matricula: r[10], Textos: textos, Mensaje: r[12], Estado: r[13],
      usuario_registro: r[14],
      Lotes: lotesPorInforme[String(r[0])] || []
    });
  }
  return respuestaJsonCalidad(out.reverse()); // más recientes primero
}
