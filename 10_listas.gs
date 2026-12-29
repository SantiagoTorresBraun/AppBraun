// ============================================================================
//  LISTAS COMPARTIDAS (desplegables que arma la gente) — hoja "Listas"
// ----------------------------------------------------------------------------
//  Las opciones de los desplegables que se van agregando desde la app
//  (campañas, cultivos, variedades...) y tienen que verlas TODOS los celulares.
//  Las listas viejas de ENUMS (app.js) quedan solo en cada celular: lo que un
//  operario agrega ahí no le llega a nadie más.
//
//  Una fila por opción:
//    Lista     → de qué desplegable es ("campania", "cultivo", "variedad"...)
//    Padre     → para las listas dependientes: la opción de la que cuelga
//                (la variedad "Norteño" tiene Padre "Garbanzo"). Vacío si no depende.
//    Valor     → lo que se ve en el desplegable
//
//  Las opciones de fábrica (Garbanzo, Norteño, 26-27...) viven en listas.js y
//  no se escriben acá: la hoja tiene solo lo que agregó la gente.
//
//  Se escribe y se lee por nombre de columna (obtenerHojaTexto, de
//  08_pedido_proceso.gs; filasComoObjetos y compañía, de 09_informes_campo.gs).
// ============================================================================

var NOMBRE_HOJA_LISTAS = "Listas";
var COLS_LISTAS = ["Lista", "Padre", "Valor", "usuario_registro", "Fecha_Registro"];

// --- _accion: "agregar_opcion_lista" → { Lista, Padre, Valor } ---
// Agregar algo que ya está (con otras mayúsculas, o porque la app reintentó)
// no es error ni duplica: contesta ok. Así la app puede reintentar sin miedo.
function agregarOpcionLista(data) {
  var lista = textoInforme(data.Lista);
  var padre = textoInforme(data.Padre);
  var valor = textoInforme(data.Valor);
  if (!lista) return errorInforme("Falta a qué lista va la opción.");
  if (!valor) return errorInforme("Falta la opción.");
  if (valor.length > 60) return errorInforme("La opción es muy larga (máximo 60 letras).");
  return conLockInforme(function () {
    var hoja = obtenerHojaTexto(NOMBRE_HOJA_LISTAS, COLS_LISTAS);
    var igual = function (a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); };
    var yaEsta = filasComoObjetos(NOMBRE_HOJA_LISTAS).some(function (o) {
      return igual(o.Lista, lista) && igual(o.Padre, padre) && igual(o.Valor, valor);
    });
    if (!yaEsta) {
      agregarFilaTexto(hoja, filaPorEncabezados(hoja, {
        Lista: lista, Padre: padre, Valor: valor,
        usuario_registro: textoInforme(data.usuario_registro),
        Fecha_Registro: ahoraTextoInforme()
      }));
    }
    return respuestaOk();
  });
}

// --- LECTURA (?action=read_listas) → { opciones: [{ Lista, Padre, Valor }] } ---
function leerListas() {
  var opciones = filasComoObjetos(NOMBRE_HOJA_LISTAS)
    .filter(function (o) { return textoInforme(o.Lista) && textoInforme(o.Valor); })
    .map(function (o) {
      return { Lista: textoInforme(o.Lista), Padre: textoInforme(o.Padre), Valor: textoInforme(o.Valor) };
    });
  return respuestaJsonCalidad({ opciones: opciones });
}
