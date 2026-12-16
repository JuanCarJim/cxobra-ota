'use strict';
/*
 * ALMACÉN CENTRAL EN EL MÓVIL (#almacenCentral, pestaña Compras; 3-dic, JC).
 * Lo que hay en el almacén de la casa, por material, para saber si hay antes
 * de pedir. Solo lectura y sin dinero: los traspasos se hacen en la oficina.
 */
(function almacenCentral() {
  const C = window.CX;
  const $app = document.getElementById('app');
  const { esc, cifra } = C;
  const activa = () => C.activa('almacenCentral');
  let filas = null;
  let texto = '';

  const num = (v) => cifra(v, Number.isInteger(Number(v)) ? 0 : 2);
  const llano = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const detalle = (f) => [f.referencia, f.ultima ? 'última entrada ' + f.ultima.split('-').reverse().join('/') : ''].filter(Boolean).join(' · ');

  function pintar() {
    if (!activa() || !filas) return;
    const q = llano(texto).trim();
    const vistas = q ? filas.filter((f) => llano(`${f.descripcion} ${f.referencia || ''}`).includes(q)) : filas;
    const { trozo, pie } = C.paginar('inv-central', vistas, { repintar: pintar });
    const lista = trozo.map((f) => `<div class="invc-fila mov">
        <span class="mat"><strong>${esc(f.descripcion || '—')}</strong><small>${esc(detalle(f))}</small></span>
        <b>${num(f.cantidad)} <small>${esc(f.unidad || '')}</small></b>
      </div>`).join('');
    const vacio = `<p class="vacio">${q ? 'Nada con ese filtro.' : 'El almacén central está vacío.'}</p>`;
    $app.innerHTML = `<input class="buscar" type="search" data-central-buscar placeholder="Buscar material o referencia" value="${esc(texto)}">
      ${vistas.length ? `<div class="invc"><div class="cab cab-mov"><span>Material</span><span>Hay</span></div>${lista}</div>${pie}` : vacio}`;
  }

  async function cargar() {
    if (!activa()) return;
    if (!filas) $app.innerHTML = '<p class="cargando">Cargando…</p>';
    try {
      const r = await C.pedir('api/inventario/central');
      if (!r.ok) throw new Error(r.error);
      filas = r.filas;
    } catch (e) {
      if (activa()) $app.innerHTML = `<div class="vacio mal"><p>${esc(e.message)}</p></div>`;
      return;
    }
    pintar();
  }

  $app.addEventListener('input', (e) => {
    if (!activa() || !e.target.matches('[data-central-buscar]')) return;
    texto = e.target.value;
    C.reiniciarPagina('inv-central');
    const pos = e.target.selectionStart;
    pintar();
    const i = $app.querySelector('[data-central-buscar]');
    if (i) { i.focus(); i.setSelectionRange(pos, pos); }
  });
  window.addEventListener('hashchange', () => { if (activa()) cargar(); });
  if (activa()) cargar();
})();
