'use strict';
/*
 * DOCUMENTACIÓN EN EL MÓVIL (23-nov-2026, JC: «Documentación como BASE, todos los roles»; rehecha sobre main el
 * 1-ene-2027).
 *
 * Cámara o archivos, VARIOS a la vez; cada fichero con el tipo que propone su nombre
 * (shared/documentacion/buzon.js › sugerir) y que se puede cambiar antes de subir. Va al buzón de documentos de la
 * obra (electron/movil/rutasDocumentacion.js).
 *
 * DESDE UN EQUIPO (Cx › equipo › Documentos › «Subir varios en Documentación»): la ficha técnica, el marcado CE y
 * el manual se cuelgan en ESE equipo por la ruta de siempre (api/equipo/documento, la del botón de cada tipo); lo
 * demás queda en el archivo de la obra. Sin equipo, todo al archivo de la obra.
 *
 * Sin listas infinitas: una tanda de hasta MAX_TANDA ficheros; lo subido sale resumido en una línea.
 */
(function documentacion() {
  const C = window.CX;
  const $app = document.getElementById('app');
  const { esc } = C;
  const B = () => window.BUZON_REGLAS;
  const activa = () => C.activa('documentacion');

  const MAX_TANDA = 20;
  /* El tipo del buzón que va a un documento de la ficha del equipo (api/equipo/documento › tipo). */
  const TIPO_EQUIPO = { fichaTecnica: 'fichaTecnica', certEquipo: 'marcadoCE', manualEquipo: 'manual' };
  const NOMBRE_EQUIPO = { fichaTecnica: 'Ficha técnica', certEquipo: 'Certificado CE', manualEquipo: 'Manual' };
  const ACEPTA = '.pdf,.xlsx,.xlsm,.xls,.csv,.docx,.doc,.jpg,.jpeg,.png,.heic,.webp,.tif,.tiff,.zip,image/*,application/pdf';

  let equipo = null; /* { id, tag, obraId } si se ha abierto desde un equipo */
  let filas = []; /* [{ id, fichero, tipo, estado: 'listo'|'subiendo'|'hecho'|'error', aviso }] */
  let subidos = 0;
  let ocupado = false;
  let n = 0;

  /** La abre Commissioning con el equipo de su ficha: el destino sale de él. */
  function desdeEquipo({ id, tag, obraId } = {}) {
    equipo = id ? { id: String(id), tag: tag ? String(tag) : '', obraId: obraId || C.obraId() } : null;
    filas = []; subidos = 0;
    if (location.hash !== '#documentacion') location.hash = 'documentacion';
    else pintar();
  }

  const alEquipo = (tipo) => Boolean(equipo && TIPO_EQUIPO[tipo]);

  function meter(lista) {
    const R = B();
    const sitio = Math.max(0, MAX_TANDA - filas.filter((f) => f.estado !== 'hecho').length);
    const nuevos = Array.from(lista || []).slice(0, sitio);
    for (const fichero of nuevos) {
      const c = R ? R.comprobar(fichero.name, fichero.size) : { ok: true };
      filas.push({ id: `d${++n}`, fichero, tipo: R ? R.sugerir(fichero.name).tipo : 'otro', estado: c.ok ? 'listo' : 'error', aviso: c.ok ? '' : c.error });
    }
    if ((lista || []).length > nuevos.length) C.aviso(`Caben ${MAX_TANDA} por tanda: sube estos y luego el resto.`);
    pintar();
  }

  function elegir(camara) {
    const i = document.createElement('input');
    i.type = 'file';
    i.multiple = true;
    i.accept = camara ? 'image/*' : ACEPTA;
    if (camara) i.setAttribute('capture', 'environment');
    i.style.display = 'none';
    i.onchange = () => { meter(i.files); i.remove(); };
    document.body.append(i);
    i.click();
  }

  async function subirUno(f) {
    if (alEquipo(f.tipo)) {
      const id = await C.subirFoto(f.fichero);
      const r = await C.postJson('api/equipo/documento', { equipoId: equipo.id, tipo: TIPO_EQUIPO[f.tipo], id });
      return r && r.ok ? { ok: true, aviso: `En la ficha de ${equipo.tag || 'el equipo'}.` } : r;
    }
    const obraId = (equipo && equipo.obraId) || C.obraId();
    const q = `obra=${encodeURIComponent(obraId)}&nombre=${encodeURIComponent(f.fichero.name)}&meta=${encodeURIComponent(JSON.stringify({ tipo: f.tipo }))}`;
    return C.pedir(`api/documentacion/subir?${q}`, { method: 'POST', headers: { 'Content-Type': f.fichero.type || 'application/octet-stream' }, body: f.fichero });
  }

  async function subirTodo() {
    if (ocupado) return;
    if (!((equipo && equipo.obraId) || C.obraId())) { C.aviso('Elige la obra arriba.'); return; }
    const pendientes = filas.filter(porSubir);
    if (!pendientes.length) return;
    /* La ficha del equipo guarda UN documento de cada tipo: dos iguales se pisarían. */
    const alMismo = pendientes.filter((f) => alEquipo(f.tipo)).map((f) => f.tipo);
    const repe = alMismo.find((t, i) => alMismo.indexOf(t) !== i);
    if (repe) { C.aviso(`Hay dos de «${NOMBRE_EQUIPO[repe]}» para ${equipo.tag || 'el equipo'} y su ficha guarda uno: cambia el tipo de uno o quítalo.`); return; }
    ocupado = true;
    for (const f of pendientes) {
      f.estado = 'subiendo'; f.aviso = ''; pintar();
      try {
        const r = await subirUno(f);
        if (!r || r.ok === false) throw new Error((r && r.error) || 'No se ha podido subir.');
        f.estado = 'hecho';
        subidos += 1;
      } catch (e) { f.estado = 'error'; f.reintentar = true; f.aviso = e.message || 'No se ha podido subir.'; }
    }
    ocupado = false;
    /* Lo subido sale de la tabla: queda la línea del resumen (sin listas que crecen). */
    filas = filas.filter((f) => f.estado !== 'hecho');
    pintar();
    if (!filas.length) C.aviso(`${subidos === 1 ? 'Subido 1 documento' : `Subidos ${subidos} documentos`} a Documentación.`, 'bien');
  }

  /* Lo que sale en «Subir»: lo listo y lo que falló al subir (no lo que no vale: tipo de fichero o tamaño). */
  const porSubir = (f) => f.estado === 'listo' || (f.estado === 'error' && f.reintentar);

  const ESTADO = { listo: ['neutra', 'Listo'], subiendo: ['info', 'Subiendo…'], hecho: ['bien', 'Subido'], error: ['mal', 'Error'] };

  function opcionesTipo(sel) {
    const R = B();
    return (R ? R.TIPOS : [{ id: 'otro', nombre: 'Otro' }]).map((t) => `<option value="${esc(t.id)}"${t.id === sel ? ' selected' : ''}>${esc(t.nombre)}</option>`).join('');
  }

  function pintar() {
    if (!activa()) return;
    const obra = C.obra();
    const R = B();
    const listos = filas.filter(porSubir).length;
    const cabeza = equipo
      ? `<p class="nota">Desde el equipo <strong>${esc(equipo.tag || '')}</strong>: la ficha técnica, el marcado CE y el manual se cuelgan en su ficha; lo demás, en el archivo de la obra. <button type="button" class="enlace" data-dc="sin-equipo">Subir sin equipo</button></p>`
      : `<p class="nota">Los papeles de ${obra ? `<strong>${esc(obra.codigo || obra.nombre || '')}</strong>` : 'la obra'}: van al archivo de la obra, con el tipo que propone su nombre.</p>`;
    const tabla = filas.length ? `<h3 class="banda">Para subir (${filas.length})</h3>
      <section class="hoja-tabla dc-tabla">
        ${filas.map((f) => {
          const [cl, txt] = ESTADO[f.estado] || ESTADO.listo;
          return `<div class="fd dc-fila" data-fila="${esc(f.id)}">
            <span class="et" title="${esc(f.fichero.name)}">${esc(f.fichero.name)} <span class="tenue">${esc(R ? R.tamanoLegible(f.fichero.size) : '')}</span></span>
            <span class="dc-ctl">
              <select data-dc="tipo" data-fila="${esc(f.id)}" aria-label="Tipo de ${esc(f.fichero.name)}"${f.estado === 'subiendo' ? ' disabled' : ''}>${opcionesTipo(f.tipo)}</select>
              <span class="jo-et ${cl}">${esc(txt)}</span>
              ${f.estado !== 'subiendo' ? `<button type="button" class="enlace" data-dc="quitar" data-fila="${esc(f.id)}" aria-label="Quitar ${esc(f.fichero.name)}">Quitar</button>` : ''}
            </span>
            ${alEquipo(f.tipo) ? `<span class="tenue dc-destino">→ ${esc(equipo.tag || 'Equipo')} · ${esc(NOMBRE_EQUIPO[f.tipo])}</span>` : ''}
            ${f.aviso ? `<span class="${f.estado === 'error' ? 'no' : 'tenue'} dc-aviso">${esc(f.aviso)}</span>` : ''}
          </div>`;
        }).join('')}
      </section>` : '';
    $app.innerHTML = `${cabeza}
      <div class="fila-botones dc-elegir">
        <button type="button" class="boton secundario" data-dc="camara"><i class="ic ic-camara"></i>Cámara</button>
        <button type="button" class="boton secundario" data-dc="archivos"><i class="ic ic-doc"></i>Archivos</button>
      </div>
      ${tabla}
      ${filas.length ? `<div class="fila-botones"><button type="button" class="boton grande" data-dc="subir"${ocupado || !listos ? ' disabled' : ''}>${ocupado ? 'Subiendo…' : `Subir ${listos === 1 ? '1 documento' : `${listos} documentos`}`}</button></div>` : ''}
      ${subidos ? `<p class="nota">${subidos === 1 ? '1 documento subido' : `${subidos} documentos subidos`} en esta tanda.</p>` : ''}
      ${equipo ? '<div class="fila-botones"><button type="button" class="enlace" data-dc="volver">← Volver al equipo</button></div>' : ''}`;
  }

  $app.addEventListener('click', (ev) => {
    if (!activa()) return;
    const b = ev.target.closest && ev.target.closest('[data-dc]');
    if (!b || b.tagName === 'SELECT') return;
    const que = b.dataset.dc;
    if (que === 'camara') elegir(true);
    else if (que === 'archivos') elegir(false);
    else if (que === 'subir') subirTodo();
    else if (que === 'quitar') { filas = filas.filter((f) => f.id !== b.dataset.fila); pintar(); }
    else if (que === 'sin-equipo') { equipo = null; pintar(); }
    else if (que === 'volver') { const e = equipo; location.hash = 'commissioning'; if (e && window.CX_COMMISSIONING_DOCS) setTimeout(() => window.CX_COMMISSIONING_DOCS(e.id), 60); }
  });
  $app.addEventListener('change', (ev) => {
    if (!activa() || !ev.target.matches || !ev.target.matches('select[data-dc="tipo"]')) return;
    const f = filas.find((x) => x.id === ev.target.dataset.fila);
    if (f) { f.tipo = ev.target.value; pintar(); }
  });

  window.CX_DOCUMENTACION = { desdeEquipo };
  window.addEventListener('hashchange', () => { if (activa()) pintar(); });
  if (activa()) pintar();
})();
