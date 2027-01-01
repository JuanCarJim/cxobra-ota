'use strict';
/*
 * LAS MEDIDAS POR PARTE EN EL CX MÓVIL (25-nov-2026, JC, bloc 3cac999f).
 *
 * Un plegable más en la ficha del equipo: lo que midieron la DF, Mantenimiento
 * y Obra, lado a lado, con la diferencia y si entra en la tolerancia de la
 * obra; las versiones con su firma (o «Firmar» si es de tu parte); y apuntar
 * una toma nueva. Se carga al abrirlo (api/medidas-parte): quién apunta y quién
 * firma lo decide la oficina (electron/obra/data/medidasPorParte.js), aquí no.
 * Sin listas largas: de cada parte, sus 4 últimas versiones.
 */
(function () {
  const C = window.CX;
  if (!C) return;
  const esc = C.esc;
  const cache = new Map(); /* equipoId → respuesta del contraste */
  const MAX_VERSIONES = 4;

  const num = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
  const dia = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
  const ESTADO = { dentro: 'Dentro', fuera: 'Fuera', porConfirmar: 'Por confirmar' };

  function resumen(r) {
    const s = r && r.contraste && r.contraste.resumen;
    if (!s || !s.campos) return 'DF · Mant. · Obra';
    return [s.fuera ? `${s.fuera} fuera` : '', s.dentro ? `${s.dentro} dentro` : '', s.porConfirmar ? `${s.porConfirmar} por confirmar` : ''].filter(Boolean).join(' · ');
  }

  function htmlContraste(r) {
    const c = r.contraste;
    const partes = c.partes;
    const campos = c.campos;
    const tol = Object.entries(r.magnitudes || {}).filter(([, m]) => m.modo).map(([k, m]) => `${m.nombre} ±${num(r.tolerancias[k])}${m.modo === 'relativa' ? ' %' : ` ${m.unidad}`}${r.fuenteTolerancias && r.fuenteTolerancias[k] === 'obra' ? ' (obra)' : ''}`).join(' · ');
    const tabla = campos.length ? `<table class="mant-plan mp-tabla"><thead><tr><th>Campo</th>${partes.map((p) => `<th>${esc(p.corto)}</th>`).join('')}<th>Dif.</th></tr></thead><tbody>${campos.map((f) => `<tr class="mp-${esc(f.estado)}">
        <td>${esc(f.campo)}<span class="norma">${esc(f.unidad || '')}</span></td>
        ${partes.map((p) => { const v = f.valores[p.id]; return `<td>${v ? `${esc(num(v.valor))}${v.firmada ? ' ✓' : ''}${v.automatica ? '<span class="norma">de la hoja</span>' : ''}` : '—'}</td>`; }).join('')}
        <td>${f.diferencia === null ? '' : esc(num(f.diferenciaPct !== null && f.modo === 'relativa' ? `${f.diferenciaPct} %` : f.diferencia))}<span class="norma">${esc(ESTADO[f.estado] || '')}</span></td></tr>`).join('')}</tbody></table>`
      : '<p class="nota">Ninguna parte ha medido este equipo todavía.</p>';
    const versiones = partes.flatMap((p) => p.versiones.slice(-MAX_VERSIONES).reverse().map((v) => ({ p, v })));
    const ocultas = partes.reduce((n, p) => n + Math.max(0, p.versiones.length - MAX_VERSIONES), 0);
    const htmlVersiones = versiones.length ? `<details class="plegado-bal"><summary><span class="t">Versiones y firmas</span><span class="tenue">${versiones.length}</span></summary>
      <table class="mant-plan"><thead><tr><th>Parte</th><th>Fecha</th><th>Firma</th></tr></thead><tbody>${versiones.map(({ p, v }) => `<tr>
        <td>${esc(p.corto)} v${esc(String(v.version || ''))}<span class="norma">${esc(v.automatica ? 'de la hoja' : (v.medidoPor || v.autorNombre || ''))}</span></td>
        <td>${esc(dia(v.fecha))}</td>
        <td>${v.firmadoEn ? `${esc(v.firmaNombre || '')}<span class="norma">${esc(dia(v.firmadoEn))}</span>`
          : r.parteFirma === p.id ? `<button class="boton secundario" data-mp="firmar" data-eq="${esc(r.equipo.id)}" data-id="${esc(v.id)}">Firmar</button>` : 'Sin firmar'}</td></tr>`).join('')}</tbody></table>
      ${ocultas ? `<p class="nota">Y ${ocultas} versiones anteriores, en el ordenador.</p>` : ''}</details>` : '';
    return `<p class="nota">Tolerancias de la obra: ${esc(tol || 'las de la app')}.</p>${tabla}${htmlVersiones}${htmlApuntar(r)}`;
  }

  function htmlApuntar(r) {
    if (!r.puedeApuntar) return '';
    const fija = r.puedeEditarTodo ? null : r.parteFirma;
    const partes = r.contraste.partes.filter((p) => !fija || p.id === fija);
    const campos = (r.sugeridos || []).slice(0, 12);
    if (!campos.length) return '';
    const hoy = new Date();
    const hoyIso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    return `<details class="plegado-bal mp-apuntar"><summary><span class="t">Apuntar una toma</span><span class="tenue">una versión nueva; no borra nada</span></summary>
      <div class="mp-form" data-mp-form="${esc(r.equipo.id)}">
        <label>Parte <select data-mp-campo="parte">${partes.map((p) => `<option value="${esc(p.id)}"${p.id === r.parteSugerida ? ' selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
        <label>Fecha <input type="date" data-mp-campo="fecha" value="${hoyIso}"></label>
        <label>Medido por <input type="text" data-mp-campo="medidoPor"></label>
        ${campos.map((x, i) => `<label>${esc(x.campo)} (${esc(x.unidad || '')}) <input type="text" inputmode="decimal" data-mp-valor="${i}" data-campo="${esc(x.campo)}" data-magnitud="${esc(x.magnitud || '')}" data-unidad="${esc(x.unidad || '')}"></label>`).join('')}
        ${r.parteFirma ? `<label class="mp-firmar"><input type="checkbox" data-mp-campo="firmar"> Firmarla al guardar (${esc(r.contraste.partes.find((p) => p.id === r.parteFirma).nombre)})</label>` : ''}
        <button class="boton" data-mp="apuntar" data-eq="${esc(r.equipo.id)}">Guardar la toma</button>
      </div></details>`;
  }

  function pintar(caja, r) {
    const cuerpo = caja.querySelector('.mp-cuerpo');
    const tenue = caja.querySelector('summary .tenue');
    if (!r || !r.ok) { cuerpo.innerHTML = `<p class="nota aviso">${esc((r && r.error) || 'No se han podido traer las medidas.')}</p>`; return; }
    cache.set(r.equipo.id, r);
    if (tenue) tenue.textContent = resumen(r);
    cuerpo.innerHTML = htmlContraste(r);
  }

  async function cargar(caja) {
    const id = caja.dataset.mpEquipo;
    let r;
    try { r = await C.pedir(`api/medidas-parte?equipo=${encodeURIComponent(id)}`); } catch (e) { r = { ok: false, error: e.message }; }
    pintar(caja, r);
  }

  /** El plegable, vacío hasta que se abre. */
  function html(equipoId) {
    if (!equipoId) return '';
    const r = cache.get(equipoId);
    return `<details class="ensayo-plegado mant-equipo mp-medidas" data-mp-equipo="${esc(equipoId)}"><summary><span class="t">Medidas por parte</span><span class="tenue">${esc(r ? resumen(r) : 'DF · Mant. · Obra')}</span></summary>
      <div class="mp-cuerpo"><p class="cargando">Cargando…</p></div></details>`;
  }

  document.addEventListener('toggle', (ev) => {
    const caja = ev.target;
    if (caja && caja.classList && caja.classList.contains('mp-medidas') && caja.open) cargar(caja);
  }, true);

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-mp]');
    if (!b) return;
    ev.preventDefault();
    const caja = b.closest('.mp-medidas');
    const equipoId = b.dataset.eq;
    b.disabled = true;
    try {
      let r;
      if (b.dataset.mp === 'firmar') {
        r = await C.postJson('api/medidas-parte/firmar', { equipoId, medicionId: b.dataset.id });
      } else {
        const f = caja.querySelector('[data-mp-form]');
        const leer = (k) => { const el = f.querySelector(`[data-mp-campo="${k}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value) : ''; };
        const valores = [...f.querySelectorAll('[data-mp-valor]')].filter((el) => el.value.trim() !== '')
          .map((el) => ({ campo: el.dataset.campo, magnitud: el.dataset.magnitud || undefined, unidad: el.dataset.unidad, valor: el.value.trim() }));
        if (!valores.length) { C.aviso('Escribe al menos un valor medido.'); b.disabled = false; return; }
        r = await C.postJson('api/medidas-parte', { equipoId, parte: leer('parte'), fecha: leer('fecha'), medidoPor: leer('medidoPor'), valores, firmar: leer('firmar') });
      }
      if (!r || !r.ok) throw new Error((r && r.error) || 'No se ha guardado.');
      C.aviso(b.dataset.mp === 'firmar' ? 'Firmada' : 'Toma guardada', 'bien');
      pintar(caja, r);
    } catch (e) { C.aviso(e.message); b.disabled = false; }
  });

  window.CX_MEDIDAS_PARTE = { html };
})();
