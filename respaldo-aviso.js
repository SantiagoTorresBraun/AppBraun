// =============================================================================
// RESPALDO-AVISO.JS — Cartel si la copia de seguridad diaria dejó de salir
// -----------------------------------------------------------------------------
// El respaldo del Sheet corre solo todas las madrugadas (07_respaldo.gs). Si
// FALLA, Google manda un mail. Pero si el activador se borra, se desactiva o
// pierde los permisos, el respaldo directamente no corre y nadie se entera.
//
// Por eso, una vez por sesión, la app le pregunta al backend cómo está el último
// respaldo (?action=read_estado_respaldo). El backend solo le contesta al dueño
// del script; a cualquier otro usuario le dice { visible: false } y acá no se
// muestra nada. Si el último respaldo tiene más de 36 horas, pesa demasiado
// poco o no existe, aparece un cartel que se puede cerrar.
//
// Si el backend todavía no tiene esta acción, contesta el historial de cargas
// (una lista): eso se ignora en silencio.
// =============================================================================

const RESPALDO_REVISADO_KEY = 'braun_respaldo_revisado';

function revisarEstadoRespaldo(intento) {
    intento = intento || 0;
    try { if (sessionStorage.getItem(RESPALDO_REVISADO_KEY)) return; } catch (e) { /* sin storage: se revisa igual */ }
    if (!navigator.onLine || typeof urlBackend !== 'function') return;

    // Sin sesión todavía (pantalla de login): se vuelve a probar en un rato.
    const token = (typeof tokenSesionActual === 'function') ? tokenSesionActual() : '';
    if (!token) {
        if (intento < 20) setTimeout(() => revisarEstadoRespaldo(intento + 1), 30000);
        return;
    }

    fetch(urlBackend('read_estado_respaldo'))
        .then(res => res.json())
        .then(estado => {
            if (!estado || typeof estado !== 'object' || Array.isArray(estado)) return;
            try { sessionStorage.setItem(RESPALDO_REVISADO_KEY, '1'); } catch (e) { /* sin storage */ }
            if (estado.visible && estado.alerta) mostrarAvisoRespaldo(estado);
        })
        .catch(err => console.warn('[respaldo] No se pudo revisar el estado del respaldo:', err));
}

function mostrarAvisoRespaldo(estado) {
    if (document.getElementById('aviso-respaldo')) return;
    const escapar = (typeof escapeHtml === 'function') ? escapeHtml : (t => String(t || ''));
    let detalle = '';
    if (estado.ultimo && estado.ultimo.fecha) {
        const f = new Date(estado.ultimo.fecha);
        const fecha = f.toLocaleDateString('es-AR') + ' ' + f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
        detalle = `<small>Último respaldo: ${escapar(fecha)} · ${escapar(String(estado.ultimo.kb))} KB</small>`;
    }
    const aviso = document.createElement('div');
    aviso.id = 'aviso-respaldo';
    aviso.className = 'aviso-respaldo';
    aviso.setAttribute('role', 'alert');
    aviso.innerHTML = `
        <i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
        <div class="aviso-respaldo-texto">
            <b>Copia de seguridad del Sheet</b>
            <span>${escapar(estado.motivo || 'Revisá el respaldo diario.')}</span>
            ${detalle}
        </div>
        <button type="button" class="aviso-respaldo-cerrar" aria-label="Cerrar aviso" onclick="this.parentElement.remove()">
            <i class="fas fa-xmark" aria-hidden="true"></i>
        </button>`;
    document.body.appendChild(aviso);
}

document.addEventListener('DOMContentLoaded', () => setTimeout(revisarEstadoRespaldo, 4000));
