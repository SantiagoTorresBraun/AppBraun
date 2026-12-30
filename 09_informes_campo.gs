// ============================================================================
//  PRODUCCIÓN → INFORMES DE CAMPO — persistencia en el Sheet
// ----------------------------------------------------------------------------
//  En la app el módulo se recorre como carpetas:
//
//    Contrato de producción  (hoja "Contratos_Produccion")
//      └── Campo / Establecimiento, con sus lotes  (hoja "Campos_Produccion")
//            └── Informes de cada visita  (hojas "Informes_Campo" +
//                                          "Informes_Campo_Lotes")
//
//  Contratos y campos los crea el operario desde el celular, muchas veces sin
//  señal: por eso guardar es "crear o pisar por Id" (la app reintenta el mismo
//  POST hasta que el servidor lo confirma) y el Id lo arma la app.
//
//  Todo se escribe y se lee POR NOMBRE de columna, como Pedido de Proceso
//  (08_pedido_proceso.gs, de donde se usan obtenerHojaTexto y agregarFilaTexto):
//  se pueden agregar columnas al final de cada lista sin romper lo guardado.
//
//  Informes_Campo_Lotes es para consultar y graficar (una fila por lote medido
//  en cada visita). La app vuelve a leer el informe desde la columna
//  Lotes_JSON, que guarda las mediciones tal cual (con los conteos de plantas).
//
//  LA MEDIA (fotos, audios y videos chicos) se sube a Drive desde el
//  30/12/2026, de a un archivo, cuando hay señal: ver "MEDIA" al final. Antes
//  se quedaba solo en el celular (DOCUMENTACION_PRODUCCION_V2.md §5 y §6).
//  Diseño de las carpetas y las etapas: DISEÑO_INFORMES_CAMPO.md
// ============================================================================

var NOMBRE_HOJA_CONTRATOS_PROD = "Contratos_Produccion";
var COLS_CONTRATOS_PROD = ["Id_Contrato", "Codigo", "Campania", "Cultivo", "Variedad",
  "Socios", "Observaciones", "usuario_registro", "Fecha_Registro", "Fecha_Modificacion"];

// Una fila por campo. Los lotes van en una celda (JSON): son pocos, se editan
// junto con el campo y nadie los carga a mano en el Sheet.
var NOMBRE_HOJA_CAMPOS_PROD = "Campos_Produccion";
var COLS_CAMPOS_PROD = ["Id_Campo", "Id_Contrato", "Codigo_Contrato", "Establecimiento",
  "Socio", "Lotes", "usuario_registro", "Fecha_Registro", "Fecha_Modificacion",
  "Provincia", "Localidad"];

// Las primeras 15 columnas son las de la v1 (sep-2026): las hojas ya existen
// con ese orden. Las nuevas se agregan solas al final.
var NOMBRE_HOJA_INFORMES = "Informes_Campo";
var COLS_INFORMES = ["Id_Informe", "Fecha", "Tipo", "Id_Contrato", "Codigo",
  "Descripcion", "Campania", "Cultivo", "Variedad", "Responsable", "Matricula",
  "Textos_Plano", "Mensaje", "Estado", "usuario_registro",
  "Id_Campo", "Establecimiento", "Socio", "Alcance", "Lotes_JSON", "Fecha_Registro",
  "Provincia", "Localidad", "Ubicacion"];

// Las columnas de medición son TODAS las posibles: cada etapa llena las suyas
// y deja el resto vacías. Una sola tabla se puede consultar y graficar.
var NOMBRE_HOJA_INFORMES_LOTES = "Informes_Campo_Lotes";
var COLS_INFORMES_LOTES = ["Id_Lote_Informe", "Id_Informe", "Orden", "Lote",
  "sem_m", "plantas_m", "prof_cm", "dano_pct", "kg",
  "distribucion", "humedad", "estadio", "nota",
  "Id_Campo", "Establecimiento", "Fecha", "Tipo",
  "conteos", "metros_conteo", "dist_cm", "plantas_ha", "vainas_planta", "rinde_est",
  "au_unidad", "au_prom", "au_puntos",
  "dens_conteos", "dens_metros", "sem_ha", "vainas_conteos", "granos_conteos", "granos_vaina",
  "p100", "rinde_calc", "madurez", "madurez_pct",
  "antecesor", "antecesor_estado", "perdida_pct"];

function errorInforme(mensaje) {
  return respuestaJsonCalidad({ status: "error", message: mensaje });
}

function ahoraTextoInforme() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
}

function textoInforme(v) {
  return String(v === undefined || v === null ? "" : v).trim();
}

// Arma la fila en el orden de los encabezados que tiene HOY la hoja.
function filaPorEncabezados(hoja, obj) {
  var encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0];
  return filaSegura(encabezados.map(function (h) {
    var v = obj[String(h).trim()];
    return (v === undefined || v === null) ? "" : String(v);
  }));
}

// Todas las filas de una hoja como objetos por nombre de columna.
function filasComoObjetos(nombreHoja) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombreHoja);
  if (!hoja || hoja.getLastRow() < 2) return [];
  var valores = hoja.getDataRange().getDisplayValues();
  var encabezados = valores[0].map(function (h) { return String(h).trim(); });
  var out = [];
  for (var f = 1; f < valores.length; f++) {
    var obj = {};
    encabezados.forEach(function (h, i) { if (h) obj[h] = valores[f][i]; });
    out.push(obj);
  }
  return out;
}

// Crea la fila o pisa la que tiene ese Id (columna A). Conserva Fecha_Registro
// y anota Fecha_Modificacion.
function upsertPorId(hoja, id, obj) {
  var fila = buscarFilaPorId(hoja, id);
  if (fila === -1) {
    obj.Fecha_Registro = ahoraTextoInforme();
    agregarFilaTexto(hoja, filaPorEncabezados(hoja, obj));
    return;
  }
  var col = indicePorNombre(hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0]);
  if (col["Fecha_Registro"] !== undefined) {
    obj.Fecha_Registro = hoja.getRange(fila, col["Fecha_Registro"] + 1).getDisplayValues()[0][0] || ahoraTextoInforme();
  }
  if (col["Fecha_Modificacion"] !== undefined) obj.Fecha_Modificacion = ahoraTextoInforme();
  var valores = filaPorEncabezados(hoja, obj);
  var rango = hoja.getRange(fila, 1, 1, valores.length);
  rango.setNumberFormat("@");
  rango.setValues([valores]);
}

function conLockInforme(fn) {
  var lock = LockService.getScriptLock();
  var conLock = false;
  try { conLock = lock.tryLock(20000); } catch (e) { conLock = false; }
  try { return fn(); } finally { if (conLock) lock.releaseLock(); }
}

// ----------------------------------------------------------------------------
// CONTRATOS (_accion: "guardar_contrato_produccion" / "eliminar_contrato_produccion")
// ----------------------------------------------------------------------------
function guardarContratoProduccion(data) {
  var codigo = textoInforme(data.Codigo);
  if (!data.Id_Contrato) return errorInforme("Falta el identificador del contrato.");
  if (!codigo) return errorInforme("Falta el código del contrato.");

  return conLockInforme(function () {
    var hoja = obtenerHojaTexto(NOMBRE_HOJA_CONTRATOS_PROD, COLS_CONTRATOS_PROD);
    var repetido = filasComoObjetos(NOMBRE_HOJA_CONTRATOS_PROD).some(function (c) {
      return c.Id_Contrato !== data.Id_Contrato && textoInforme(c.Codigo).toUpperCase() === codigo.toUpperCase();
    });
    if (repetido) return errorInforme("Ya hay un contrato de producción con el código " + codigo + ".");

    var socios = Array.isArray(data.Socios) ? data.Socios : String(data.Socios || "").split(";");
    upsertPorId(hoja, data.Id_Contrato, {
      Id_Contrato: data.Id_Contrato, Codigo: codigo,
      Campania: textoInforme(data.Campania), Cultivo: textoInforme(data.Cultivo),
      Variedad: textoInforme(data.Variedad),
      Socios: socios.map(textoInforme).filter(String).join("; "),
      Observaciones: textoInforme(data.Observaciones),
      usuario_registro: textoInforme(data.usuario_registro)
    });
    return respuestaOk();
  });
}

function eliminarContratoProduccion(data) {
  if (!data.Id_Contrato) return respuestaOk();
  var tieneCampos = filasComoObjetos(NOMBRE_HOJA_CAMPOS_PROD).some(function (c) {
    return c.Id_Contrato === data.Id_Contrato;
  });
  if (tieneCampos) return errorInforme("El contrato tiene campos cargados. Borrá primero los campos.");
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_CONTRATOS_PROD);
  if (hoja) {
    var fila = buscarFilaPorId(hoja, data.Id_Contrato);
    if (fila !== -1) hoja.deleteRow(fila);
  }
  return respuestaOk();
}

// ----------------------------------------------------------------------------
// CAMPOS (_accion: "guardar_campo_produccion" / "eliminar_campo_produccion")
// ----------------------------------------------------------------------------
function guardarCampoProduccion(data) {
  var establecimiento = textoInforme(data.Establecimiento);
  if (!data.Id_Campo) return errorInforme("Falta el identificador del campo.");
  if (!data.Id_Contrato) return errorInforme("Falta el contrato del campo.");
  if (!establecimiento) return errorInforme("Falta el nombre del campo.");

  return conLockInforme(function () {
    var hoja = obtenerHojaTexto(NOMBRE_HOJA_CAMPOS_PROD, COLS_CAMPOS_PROD);
    var repetido = filasComoObjetos(NOMBRE_HOJA_CAMPOS_PROD).some(function (c) {
      return c.Id_Campo !== data.Id_Campo && c.Id_Contrato === data.Id_Contrato &&
        textoInforme(c.Establecimiento).toUpperCase() === establecimiento.toUpperCase();
    });
    if (repetido) return errorInforme("El campo " + establecimiento + " ya está cargado en este contrato.");

    var lotes = (Array.isArray(data.Lotes) ? data.Lotes : []).filter(function (l) {
      return l && textoInforme(l.Lote);
    }).map(function (l) {
      return { Lote: textoInforme(l.Lote), Sup_ha: l.Sup_ha === undefined ? "" : l.Sup_ha,
               Dist_cm: l.Dist_cm === undefined ? "" : l.Dist_cm,
               Lat: l.Lat === undefined ? "" : l.Lat, Lon: l.Lon === undefined ? "" : l.Lon,
               // 30/12/2026 (Pablo): ubicación por lote y contorno del KMZ.
               Provincia: textoInforme(l.Provincia), Localidad: textoInforme(l.Localidad),
               Sup_kmz: l.Sup_kmz === undefined ? "" : l.Sup_kmz,
               Poligono: Array.isArray(l.Poligono) ? l.Poligono : [] };
    });
    upsertPorId(hoja, data.Id_Campo, {
      Id_Campo: data.Id_Campo, Id_Contrato: data.Id_Contrato,
      Codigo_Contrato: textoInforme(data.Codigo_Contrato),
      Establecimiento: establecimiento, Socio: textoInforme(data.Socio),
      Provincia: textoInforme(data.Provincia), Localidad: textoInforme(data.Localidad),
      Lotes: celdaLotes(lotes),
      usuario_registro: textoInforme(data.usuario_registro)
    });
    return respuestaOk();
  });
}

// Una celda del Sheet admite 50.000 caracteres: si los contornos no entran,
// se guardan los lotes sin contorno antes que perder el campo entero.
function celdaLotes(lotes) {
  var texto = JSON.stringify(lotes);
  if (texto.length <= 49000) return texto;
  return JSON.stringify(lotes.map(function (l) { var c = Object.assign({}, l); c.Poligono = []; return c; }));
}

function eliminarCampoProduccion(data) {
  if (!data.Id_Campo) return respuestaOk();
  var tieneInformes = filasComoObjetos(NOMBRE_HOJA_INFORMES).some(function (i) {
    return i.Id_Campo === data.Id_Campo;
  });
  if (tieneInformes) return errorInforme("El campo tiene informes cargados. Borrá primero los informes.");
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_CAMPOS_PROD);
  if (hoja) {
    var fila = buscarFilaPorId(hoja, data.Id_Campo);
    if (fila !== -1) hoja.deleteRow(fila);
  }
  return respuestaOk();
}

// --- LECTURA (?action=read_estructura_produccion) → { contratos, campos } ---
function leerEstructuraProduccion() {
  var contratos = filasComoObjetos(NOMBRE_HOJA_CONTRATOS_PROD)
    .filter(function (c) { return c.Id_Contrato; })
    .map(function (c) {
      c.Socios = String(c.Socios || "").split(";").map(textoInforme).filter(String);
      return c;
    });
  var campos = filasComoObjetos(NOMBRE_HOJA_CAMPOS_PROD)
    .filter(function (c) { return c.Id_Campo; })
    .map(function (c) {
      // Una celda rota (editada a mano) no tira abajo la lectura: el campo
      // queda sin lotes y se pueden volver a cargar.
      var lotes = [];
      try { if (c.Lotes) lotes = JSON.parse(c.Lotes); } catch (err) {
        Logger.log("Campo " + c.Id_Campo + ": Lotes no es JSON válido: " + err);
      }
      c.Lotes = Array.isArray(lotes) ? lotes : [];
      return c;
    });
  return respuestaJsonCalidad({ contratos: contratos, campos: campos });
}

// ----------------------------------------------------------------------------
// INFORMES (_accion: "guardar_informe" / "actualizar_informe" / "eliminar_informe")
// ----------------------------------------------------------------------------
// Guardar y actualizar hacen lo mismo: crear o pisar por Id_Informe. El informe
// se edita muchas veces mientras se recorre el campo, y la app manda siempre
// la versión entera.
function guardarInformeCampo(data) {
  if (!data.Id_Informe) return errorInforme("Falta el identificador del informe.");

  return conLockInforme(function () {
    var hojaI = obtenerHojaTexto(NOMBRE_HOJA_INFORMES, COLS_INFORMES);
    var hojaL = obtenerHojaTexto(NOMBRE_HOJA_INFORMES_LOTES, COLS_INFORMES_LOTES);
    var lotes = (Array.isArray(data.Lotes) ? data.Lotes : []).filter(function (l) {
      return l && textoInforme(l.Lote); // un lote sin nombre es una fila a medio cargar
    });

    var registro = {};
    COLS_INFORMES.forEach(function (c) { if (data[c] !== undefined && typeof data[c] !== "object") registro[c] = data[c]; });
    registro.Estado = data.Estado || "Borrador";
    registro.Lotes_JSON = JSON.stringify(lotes);
    upsertPorId(hojaI, data.Id_Informe, registro);

    var colL = indicePorNombre(hojaL.getRange(1, 1, 1, hojaL.getLastColumn()).getDisplayValues()[0]);
    borrarFilasPorColumna(hojaL, colL["Id_Informe"], data.Id_Informe);
    lotes.forEach(function (l, i) {
      var fila = { Id_Lote_Informe: data.Id_Informe + "-" + (i + 1), Id_Informe: data.Id_Informe,
                   Orden: i + 1, Id_Campo: data.Id_Campo, Establecimiento: data.Establecimiento,
                   Fecha: data.Fecha, Tipo: data.Tipo };
      COLS_INFORMES_LOTES.forEach(function (c) {
        if (fila[c] !== undefined || l[c] === undefined || l[c] === null) return;
        // Los conteos son números sueltos ("12 14 13"); los puntos de agua
        // útil son objetos (valor + ubicación) y van como JSON.
        var v = l[c];
        fila[c] = !Array.isArray(v) ? v
          : (v.length && typeof v[0] === "object") ? JSON.stringify(v) : v.join(" ");
      });
      agregarFilaTexto(hojaL, filaPorEncabezados(hojaL, fila));
    });
    return respuestaOk();
  });
}

function actualizarInformeCampo(data) {
  return guardarInformeCampo(data);
}

function eliminarInformeCampo(data) {
  var id = data.Id_Informe;
  if (!id) return respuestaOk();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hojaI = ss.getSheetByName(NOMBRE_HOJA_INFORMES);
  var hojaL = ss.getSheetByName(NOMBRE_HOJA_INFORMES_LOTES);
  if (hojaI) borrarFilasPorColumna(hojaI, 0, id);
  if (hojaL) {
    var colL = indicePorNombre(hojaL.getRange(1, 1, 1, hojaL.getLastColumn()).getDisplayValues()[0]);
    borrarFilasPorColumna(hojaL, colL["Id_Informe"], id);
  }
  // Sus fotos van a la papelera de Drive (se pueden recuperar 30 días).
  filasComoObjetos(NOMBRE_HOJA_INFORMES_MEDIA).forEach(function (m) {
    if (m.Id_Informe === id) eliminarMediaInforme({ Id_Media: m.Id_Media });
  });
  return respuestaOk();
}

// --- LECTURA (?action=read_informes) ---
function leerInformesCampo() {
  var out = filasComoObjetos(NOMBRE_HOJA_INFORMES)
    .filter(function (r) { return r.Id_Informe; })
    .map(function (r) {
      // Los JSON viajan en una celda. Si una quedó mal (editada a mano), NO se
      // cae la lectura entera: el informe sigue legible por su columna Mensaje.
      var textos = {}, lotes = [];
      try { if (r.Textos_Plano) textos = JSON.parse(r.Textos_Plano); } catch (err) {
        Logger.log("Informe " + r.Id_Informe + ": Textos_Plano no es JSON válido: " + err);
      }
      try { if (r.Lotes_JSON) lotes = JSON.parse(r.Lotes_JSON); } catch (err) {
        Logger.log("Informe " + r.Id_Informe + ": Lotes_JSON no es JSON válido: " + err);
      }
      r.Textos = textos;
      r.Lotes = Array.isArray(lotes) ? lotes : [];
      delete r.Textos_Plano;
      delete r.Lotes_JSON;
      return r;
    });
  return respuestaJsonCalidad(out.reverse()); // más recientes primero
}


// ----------------------------------------------------------------------------
// MEDIA (_accion: "subir_media_informe" / "eliminar_media_informe";
//        lectura ?action=read_media_informes)
// ----------------------------------------------------------------------------
// Pedido de Pablo (30/12/2026): ver las fotos del informe desde otro celular.
// El celular las sube de a una, en base64, cuando hay señal. Cada archivo
// tiene un Id_Media fijo (lo arma la app) y una Version: el mismo Id + misma
// Version es un reintento y no se duplica; otra Version (le cambiaron el texto
// a la foto) reemplaza el archivo y manda el viejo a la papelera.
//
// Mismo criterio que las fotos de Calidad y Carga: compartido "cualquiera con
// el link" y URL de lh3.googleusercontent.com, que se ve en un <img> y se puede
// bajar con fetch() para compartirla (ver 01_backend_principal.gs).
var NOMBRE_HOJA_INFORMES_MEDIA = "Informes_Campo_Media";
var COLS_INFORMES_MEDIA = ["Id_Media", "Id_Informe", "Tipo", "Nombre", "MimeType", "Descripcion",
  "Lote", "Etiqueta", "File_Id", "Url", "Tamanio", "Version", "usuario_registro", "Fecha_Registro",
  "Fecha_Modificacion"];
var ID_CARPETA_MEDIA_INFORMES = "";   // vacío: se crea sola dentro de APP_Braun_2026/Images
var CARPETA_MEDIA_INFORMES = "Informes de Campo_Media";
var MAX_MEDIA_INFORME_BYTES = 25 * 1024 * 1024;

function mediaPorId(idMedia) {
  var filas = filasComoObjetos(NOMBRE_HOJA_INFORMES_MEDIA);
  for (var i = 0; i < filas.length; i++) if (filas[i].Id_Media === idMedia) return filas[i];
  return null;
}

function subirMediaInforme(data) {
  var idMedia = textoInforme(data.Id_Media);
  if (!idMedia || !textoInforme(data.Id_Informe)) return errorInforme("Falta identificar el archivo o su informe.");
  var b64 = String(data.Base64 || "");
  var coma = b64.indexOf(",");
  if (coma !== -1) b64 = b64.slice(coma + 1);
  if (!b64) return errorInforme("El archivo llegó vacío.");
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length > MAX_MEDIA_INFORME_BYTES) return errorInforme("El archivo es muy grande para subirlo (máximo 25 MB).");

  return conLockInforme(function () {
    var hoja = obtenerHojaTexto(NOMBRE_HOJA_INFORMES_MEDIA, COLS_INFORMES_MEDIA);
    var previo = mediaPorId(idMedia);
    var version = textoInforme(data.Version);
    if (previo && previo.Url && previo.Version === version) {
      return respuestaJsonCalidad({ status: "success", Url: previo.Url, File_Id: previo.File_Id });
    }
    var mime = textoInforme(data.MimeType) || "application/octet-stream";
    var ext = EXTENSIONES_POR_MIME[mime] || (mime.split("/")[1] || "bin").replace(/[^\w]/g, "");
    var nombre = textoInforme(data.Id_Informe) + "_" + idMedia + "." + ext;
    var carpeta = obtenerCarpetaApp(ID_CARPETA_MEDIA_INFORMES, CARPETA_MEDIA_INFORMES, ID_SUBCARPETA_IMAGES);
    var archivo = carpeta.createFile(Utilities.newBlob(bytes, mime, nombre));
    try { archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
    catch (permErr) { Logger.log("No se pudo compartir " + nombre + ": " + permErr); }
    var id = archivo.getId();
    var url = mime.indexOf("image/") === 0
      ? "https://lh3.googleusercontent.com/d/" + id
      : "https://drive.google.com/file/d/" + id + "/view";
    if (previo && previo.File_Id) {
      try { DriveApp.getFileById(previo.File_Id).setTrashed(true); } catch (e) { Logger.log("No se pudo mandar a la papelera " + previo.File_Id + ": " + e); }
    }
    upsertPorId(hoja, idMedia, {
      Id_Media: idMedia, Id_Informe: textoInforme(data.Id_Informe), Tipo: textoInforme(data.Tipo),
      Nombre: textoInforme(data.Nombre), MimeType: mime, Descripcion: textoInforme(data.Descripcion),
      Lote: textoInforme(data.Lote), Etiqueta: textoInforme(data.Etiqueta), File_Id: id, Url: url,
      Tamanio: String(bytes.length), Version: version, usuario_registro: textoInforme(data.usuario_registro)
    });
    return respuestaJsonCalidad({ status: "success", Url: url, File_Id: id });
  });
}

// El archivo va a la papelera de Drive (30 días para recuperarlo), no se borra.
function eliminarMediaInforme(data) {
  var idMedia = textoInforme(data.Id_Media);
  if (!idMedia) return respuestaOk();
  var previo = mediaPorId(idMedia);
  if (previo && previo.File_Id) {
    try { DriveApp.getFileById(previo.File_Id).setTrashed(true); } catch (e) { Logger.log("No se pudo mandar a la papelera " + previo.File_Id + ": " + e); }
  }
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOMBRE_HOJA_INFORMES_MEDIA);
  if (hoja) {
    var fila = buscarFilaPorId(hoja, idMedia);
    if (fila !== -1) hoja.deleteRow(fila);
  }
  return respuestaOk();
}

function leerMediaInformes() {
  var out = filasComoObjetos(NOMBRE_HOJA_INFORMES_MEDIA)
    .filter(function (m) { return m.Id_Media && m.Url; })
    .map(function (m) {
      return { Id_Media: m.Id_Media, Id_Informe: m.Id_Informe, Tipo: m.Tipo, Nombre: m.Nombre,
               MimeType: m.MimeType, Descripcion: m.Descripcion, Lote: m.Lote, Etiqueta: m.Etiqueta,
               Url: m.Url, Tamanio: m.Tamanio, Version: m.Version };
    });
  return respuestaJsonCalidad(out);
}
