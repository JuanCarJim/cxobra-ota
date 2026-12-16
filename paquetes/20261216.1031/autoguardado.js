'use strict';
/*
 * AUTOGUARDADO DEL MÓVIL (28-oct-2026, JC: un encargado subía fotos a una
 * incidencia, pulsó atrás y lo perdió todo. «Autoguardado automático»).
 *
 * Lo que se teclea o se fotografía en un formulario del móvil se queda en el
 * teléfono AL MOMENTO, sin pulsar nada:
 *   · los campos, en un borrador (localStorage, `cx.borrador.<clave>`), que
 *     sobrevive a atrás, al gesto, a cambiar de pestaña y a cerrar la app;
 *   · cada foto, en cuanto se elige, en IndexedDB (`cx-borradores`): aunque
 *     la subida falle o el ordenador olvide la foto en espera, se vuelve a
 *     subir desde aquí.
 * Al volver a la pantalla se recupera («Tienes … sin terminar»). Se borra
 * solo cuando el servidor confirma el alta.
 *
 * El indicador (marca) dice la verdad: «Guardado» solo cuando el servidor lo
 * ha confirmado; lo que solo está en el teléfono dice «Guardado en el móvil»;
 * sin red, «Sin conexión, se guardará».
 *
 * Sin IndexedDB (navegador privado, pruebas) las fotos quedan en memoria:
 * sobreviven a atrás, no a cerrar la app.
 */
(function autoguardado() {
  const PREF = 'cx.borrador.';
  const memoria = new Map();
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ── Los borradores (campos) */
  function guardar(clave, datos) {
    try { localStorage.setItem(PREF + clave, JSON.stringify({ ...datos, _en: Date.now() })); return true; } catch { return false; }
  }
  function leer(clave) {
    try { const t = localStorage.getItem(PREF + clave); return t ? JSON.parse(t) : null; } catch { return null; }
  }
  /* Borra el borrador y sus fotos guardadas en el teléfono. */
  function borrar(clave) {
    const b = leer(clave);
    try { localStorage.removeItem(PREF + clave); } catch { /* sin almacenamiento */ }
    if (b && Array.isArray(b.fotos)) for (const f of b.fotos) if (f && f.local) borrarFoto(f.local);
  }

  /* Quita solo el borrador (las fotos siguen en el teléfono). */
  function olvidar(clave) {
    try { localStorage.removeItem(PREF + clave); } catch { /* sin almacenamiento */ }
  }

  /* ── Las fotos (IndexedDB) */
  let base = null;
  function idb() {
    if (base) return base;
    base = new Promise((ok) => {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) { ok(null); return; }
        const r = indexedDB.open('cx-borradores', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('fotos');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ok(null);
        r.onblocked = () => ok(null);
      } catch { ok(null); }
    });
    return base;
  }
  function tx(modo, fn) {
    return idb().then((db) => new Promise((ok) => {
      if (!db) { ok(undefined); return; }
      try {
        const t = db.transaction('fotos', modo);
        const peticion = fn(t.objectStore('fotos'));
        t.oncomplete = () => ok(peticion ? peticion.result : true);
        t.onerror = () => ok(undefined);
        t.onabort = () => ok(undefined);
      } catch { ok(undefined); }
    }));
  }
  async function guardarFoto(blob) {
    const k = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    memoria.set(k, blob);
    const r = await tx('readwrite', (s) => s.put(blob, k));
    if (r !== undefined) memoria.delete(k);
    return k;
  }
  async function leerFoto(k) {
    if (!k) return null;
    if (memoria.has(k)) return memoria.get(k);
    return (await tx('readonly', (s) => s.get(k))) || null;
  }
  function borrarFoto(k) {
    memoria.delete(k);
    return tx('readwrite', (s) => s.delete(k));
  }
  /* Una foto recién elegida: ya guardada en el teléfono. */
  async function fotoNueva(archivo, extra = {}) {
    archivo = await reducirFoto(archivo);
    let url = '';
    try { url = URL.createObjectURL(archivo); } catch { /* sin vista */ }
    return { ...extra, local: await guardarFoto(archivo), url, archivo };
  }
  /* Las fotos de un borrador, otra vez con su archivo y su vista. */
  async function restaurarFotos(lista) {
    const fuera = [];
    for (const x of lista || []) {
      const archivo = await leerFoto(x.local);
      let url = '';
      if (archivo) { try { url = URL.createObjectURL(archivo); } catch { /* sin vista */ } }
      fuera.push({ ...x, archivo, url });
    }
    return fuera;
  }
  /* Lo que se guarda de cada foto en el borrador (sin el archivo ni la vista). */
  const fotosParaGuardar = (lista) => (lista || []).map(({ archivo, url, subiendo, ...resto }) => resto);

  /* Un id para un alta que se crea desde el teléfono (partes y NCR, 28-oct): el
     mismo en cada reintento, así el servidor nunca la duplica. */
  function nuevoId() {
    try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return `m${crypto.randomUUID().replace(/-/g, '')}`; } catch { /* sin crypto */ }
    return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 8)}`;
  }

  /* ── El indicador */
  const TEXTO = { guardando: 'Guardando…', guardado: 'Guardado', movil: 'Guardado en el móvil', sinRed: 'Sin conexión, se guardará', error: 'No se ha guardado', pendiente: 'Sin guardar' };
  const marca = (estado, texto) => `<span class="autoguardado ${esc(estado)}" role="status" aria-live="polite">${esc(texto || TEXTO[estado] || '')}</span>`;
  function pintarMarca(raiz, estado, texto) {
    const el = raiz && raiz.querySelector ? raiz.querySelector('.autoguardado') : null;
    if (!el) return;
    el.className = `autoguardado ${estado}`;
    el.textContent = texto || TEXTO[estado] || '';
  }
  /* ¿El fallo es de no llegar al servidor (y no un «no» del servidor)? */
  const sinRed = (e) => (typeof navigator !== 'undefined' && navigator && navigator.onLine === false)
    || Boolean(e && (e.name === 'TypeError' || /failed to fetch|load failed|network/i.test(String(e.message || ''))));

  /*
   * GUARDADO, ¿DÓNDE? (24-nov-2026, JC midiendo VE-S2.14: «Autoguardado
   * siempre ehhh»). En Vidaire Cx el «servidor» es el motor del propio
   * teléfono: que conteste bien quiere decir que está en el móvil, no en la
   * nube. Solo es «Guardado» cuando la sincronización está al día y no le
   * queda nada por subir; sin red, «Sin conexión»; si no, «Guardado en el
   * móvil». Con el ordenador o la web (sin motor en el teléfono), lo que el
   * servidor confirma ya está guardado.
   */
  const TEXTO_NUBE = { guardado: 'Guardado', movil: 'Guardado en el móvil', sinRed: 'Sin conexión · guardado en el móvil' };
  function estadoNube() {
    let s = null;
    try { s = globalThis.cxObra && globalThis.cxObra.sync; } catch { /* sin motor */ }
    if (!s || !s.activa || typeof s.estado !== 'function') return 'guardado';
    let e = {};
    try { e = s.estado() || {}; } catch { /* sin estado */ }
    if (e.estado === 'al-dia' && !e.pendientes) return 'guardado';
    if (e.estado === 'sin-red' || (typeof navigator !== 'undefined' && navigator && navigator.onLine === false)) return 'sinRed';
    return 'movil';
  }
  /* Pinta la marca de `raiz` con lo que dice la nube; si aún no es «Guardado», se queda esperando a la sincronización. */
  function pintarNube(raiz) {
    const el = raiz && raiz.querySelector ? raiz.querySelector('.autoguardado') : null;
    if (!el) return;
    const e = estadoNube();
    el.className = `autoguardado ${e}`;
    el.textContent = TEXTO_NUBE[e];
    try { if (e === 'guardado') el.removeAttribute('data-nube'); else el.setAttribute('data-nube', '1'); } catch { /* sin atributos */ }
  }
  /* Cuando la sincronización sube algo, las marcas que esperaban se ponen al día. */
  try {
    window.addEventListener('cxobra:sync', () => {
      if (typeof document === 'undefined' || !document || !document.querySelectorAll) return;
      for (const el of document.querySelectorAll('.autoguardado[data-nube]')) pintarNube({ querySelector: () => el });
    });
  } catch { /* sin ventana */ }

  /* Al irse de la app (gesto de inicio, bloquear, cerrar): una última vez. */
  function alSalir(fn) {
    try { window.addEventListener('pagehide', fn); } catch { /* nada */ }
    try {
      if (document && document.addEventListener) {
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') fn(); });
      }
    } catch { /* nada */ }
  }

  /*
   * ELEGIR FOTOS (28-oct, tarea 368b6690): de la galería, varias a la vez;
   * con la cámara, una. Devuelve la lista (vacía si se cancela).
   */
  function elegirFotos(camara = false, { documento = false } = {}) {
    return new Promise((ok) => {
      const i = document.createElement('input');
      i.type = 'file';
      i.accept = documento ? 'image/*,application/pdf' : 'image/*';
      if (camara) i.setAttribute('capture', 'environment');
      else i.multiple = true;
      i.hidden = true;
      cuandoCamara(ESPERA_CAMARA_MS);
      i.onchange = () => { cuandoCamara(ESPERA_TRAS_FOTO_MS); ok(Array.from(i.files || [])); i.remove(); };
      i.oncancel = () => { cuandoCamara(0); ok([]); i.remove(); };
      document.body.appendChild(i);
      i.click();
    });
  }

  /**
   * Recorre TODOS los ficheros, uno a uno, con la misma función que ya se usaba
   * para uno. Con más de uno enseña «Subiendo 3 de 7…»; si alguno falla sigue con
   * los demás y al final avisa de cuáles. Devuelve { hechas, falladas: [nombres] }.
   */
  async function porLotes(archivos, guardar, verbo = 'Subiendo') {
    const lista = Array.from(archivos || []).filter(Boolean);
    const falladas = [];
    let hechas = 0;
    let t = null;
    if (lista.length > 1) {
      t = document.createElement('div');
      t.className = 'toast bien progreso-fotos';
      document.body.appendChild(t);
    }
    for (let n = 0; n < lista.length; n++) {
      if (t) t.textContent = `${verbo} ${n + 1} de ${lista.length}…`;
      try { await guardar(lista[n], n); hechas++; } catch (e) { falladas.push(lista[n].name || `foto ${n + 1}`); }
    }
    if (t) t.remove();
    if (falladas.length) (window.CX && window.CX.aviso ? window.CX.aviso : () => {})(`No se han podido guardar ${falladas.length} de ${lista.length}: ${falladas.join(', ')}.`);
    return { hechas, falladas };
  }

  /*
   * VER UNA FOTO EN GRANDE (28-oct, JC): tocar una foto la abre a pantalla
   * completa. Si aún es del formulario (no está guardada en la ficha), con
   * «Hacer otra» / «Otra de la galería» se REEMPLAZA y con «Quitar» se quita;
   * quien llama guarda el cambio (autoguardado). Atrás o «Cerrar» la cierran.
   */
  let visor = null;
  function cerrarVisor() {
    if (!visor) return;
    try { visor.remove(); } catch { /* nada */ }
    visor = null;
  }
  function verFoto({ url, reemplazar = null, quitar = null } = {}) {
    if (!url && !reemplazar && !quitar) return;
    cerrarVisor();
    const d = document.createElement('div');
    d.className = 'visor-foto';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.setAttribute('aria-label', 'Foto');
    d.innerHTML = `${url ? `<img src="${esc(url)}" alt="Foto en grande">` : '<p style="color:var(--vd-sobre-imagen)">Esta foto no se puede enseñar en este teléfono.</p>'}
      <div class="visor-botones">
        ${reemplazar ? '<button type="button" data-visor="camara">Hacer otra</button><button type="button" data-visor="galeria">Otra de la galería</button>' : ''}
        ${quitar ? '<button type="button" data-visor="quitar">Quitar</button>' : ''}
        <button type="button" data-visor="cerrar">Cerrar</button>
      </div>`;
    d.addEventListener('click', async (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest('[data-visor]') : null;
      if (!b) { if (ev.target === d) cerrarVisor(); return; }
      const a = b.dataset.visor;
      if (a === 'cerrar') cerrarVisor();
      else if (a === 'quitar') { if (!(window.CX && window.CX.confirmar ? await window.CX.confirmar('¿Quitar esta foto?', '', 'Sí, quitar') : window.confirm('¿Quitar esta foto?'))) return; cerrarVisor(); quitar(); }
      else if (a === 'camara' || a === 'galeria') {
        const [archivo] = await elegirFotos(a === 'camara');
        if (!archivo) return;
        cerrarVisor();
        await reemplazar(archivo);
      }
    });
    document.body.appendChild(d);
    visor = d;
  }
  try { window.addEventListener('hashchange', cerrarVisor); } catch { /* nada */ }
  /* Las fotos ya guardadas en la ficha (incidencias): tocarlas las abre en grande. */
  try {
    if (document && document.addEventListener) {
      document.addEventListener('click', (ev) => {
        if (!/^#(partes|ncr|reparaciones)$/.test(String((typeof location !== 'undefined' && location.hash) || ''))) return;
        const img = ev.target && ev.target.closest ? ev.target.closest('img') : null;
        if (!img || !img.closest('.fotos') || img.closest('[data-pi],[data-ncr],[data-rp],.visor-foto')) return;
        verFoto({ url: img.currentSrc || img.src });
      });
    }
  } catch { /* nada */ }

  /* Los estilos, aquí para no tocar movil.css. */
  try {
    if (document && document.createElement && document.head) {
      const s = document.createElement('style');
      s.textContent = `
.autoguardado { display: inline-block; font-size: 12.5px; color: var(--textoTenue); margin: 2px 0 6px; }
.autoguardado:empty { display: none; }
.autoguardado.guardado { color: var(--bien); }
.autoguardado.guardando { color: var(--acento); }
.autoguardado.sinRed, .autoguardado.pendiente { color: var(--aviso); font-weight: 600; }
.autoguardado.error { color: var(--mal); font-weight: 600; }
.borrador-pendiente { border-left: 3px solid var(--aviso); background: var(--aviso-fondo); padding: 8px 12px; border-radius: 8px; margin: 8px 0 12px; width: fit-content; max-width: 100%; }
.borrador-pendiente p { margin: 0 0 6px; }
#app .borrador-pendiente .fila-botones { margin: 0; }
.visor-foto { position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,.92); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); }
.visor-foto img { max-width: 100%; max-height: calc(100% - 72px); object-fit: contain; border-radius: 6px; }
.visor-botones { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.visor-botones button { font: inherit; font-size: 15px; padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(255,255,255,.35); background: rgba(255,255,255,.12); color: var(--sobre-relleno); min-height: 44px; }
.fotos img, .fotos .foto-sin-vista { cursor: zoom-in; }
.foto-sin-vista { display: inline-flex; align-items: center; justify-content: center; width: 60px; height: 60px; border-radius: 6px; background: var(--panel3); color: var(--textoTenue); font-size: 11px; }`;
      document.head.appendChild(s);
    }
  } catch { /* sin documento (pruebas) */ }

  /*
   * La foto, hecha en el momento o de la galería, se reduce a 1600 px en JPEG
   * (una del iPhone pasa de 3-5 MB a unos 300 KB: sube antes por 4G y entra en
   * el PDF). Si el teléfono no sabe reducirla, va tal cual.
   */
  const LADO_FOTO = 1600;
  const CALIDAD_FOTO = 0.75;
  const reducidas = new WeakSet(); /* lo ya reducido no se vuelve a pasar por el lienzo */
  async function reducirFoto(archivo) {
    if (!archivo || reducidas.has(archivo) || /pdf/i.test(archivo.type || '') || /\.pdf$/i.test(archivo.name || '')) return archivo;
    let url = null; let lienzo = null;
    try {
      /* createImageBitmap decodifica fuera del hilo y respeta la orientación; Image, de reserva. */
      let img = null; let ancho; let alto;
      if (typeof createImageBitmap === 'function') {
        try { img = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); ancho = img.width; alto = img.height; } catch { img = null; }
      }
      if (!img) {
        url = URL.createObjectURL(archivo);
        img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
        ancho = img.naturalWidth; alto = img.naturalHeight;
      }
      const k = Math.min(1, LADO_FOTO / Math.max(ancho, alto));
      lienzo = document.createElement('canvas');
      lienzo.width = Math.round(ancho * k); lienzo.height = Math.round(alto * k);
      lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
      if (img.close) img.close();
      const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', CALIDAD_FOTO));
      if (!blob || (blob.size >= archivo.size && /jpe?g/i.test(archivo.type))) { reducidas.add(archivo); return archivo; }
      const f = new File([blob], `${String(archivo.name || 'foto').replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
      reducidas.add(f);
      return f;
    } catch { return archivo; } finally {
      if (url) URL.revokeObjectURL(url);
      if (lienzo) { lienzo.width = 0; lienzo.height = 0; } /* iOS no suelta la memoria del lienzo si no se vacía */
    }
  }

  /*
   * LA CÁMARA ABIERTA (1-dic-2026, JC: «Cx tarda demasiado en poner una foto…
   * se queda pillado»): al abrir la cámara la app pasa a segundo plano y se
   * rehacía la copia entera de la base (cxobra/arranque.js) justo con la foto
   * de 4-5 MB en memoria. Mientras la cámara está abierta y unos segundos
   * después, ese volcado espera.
   */
  const ESPERA_CAMARA_MS = 5 * 60 * 1000;
  const ESPERA_TRAS_FOTO_MS = 20 * 1000;
  const cuandoCamara = (ms) => { try { window.CX_CAMARA_HASTA = ms ? Date.now() + ms : 0; } catch { /* sin ventana */ } };

  window.AUTOGUARDADO = {
    reducirFoto, cuandoCamara, ESPERA_TRAS_FOTO_MS,
    guardar, leer, borrar, olvidar, guardarFoto, leerFoto, borrarFoto, fotoNueva, restaurarFotos, fotosParaGuardar,
    marca, pintarMarca, sinRed, alSalir, estadoNube, pintarNube, TEXTO_NUBE, TEXTO, elegirFotos, porLotes, verFoto, cerrarVisor, nuevoId,
  };
})();
