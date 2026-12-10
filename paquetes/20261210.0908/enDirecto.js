'use strict';
/*
 * IARVIS EN DIRECTO · la app sigue a Iarvis (29-nov-2026). JC: «cuando le pida a Jarvis que haga algo con la
 * aplicación, que directamente se vaya a la pantalla que corresponde y que ahí se vaya trabajando y yo lo vaya viendo
 * como si fuese yo el que está trabajando. Pero lo que hago es mandarle directamente las órdenes a Jarvis».
 *
 *   · Con un trabajo de Iarvis en marcha para esta persona, la app abierta (escritorio, web) va SOLA a la pantalla
 *     real que toca (hoy: la obra › Planificación › ese plan) y, paso a paso, la vuelve a leer y resalta la fila que
 *     acaba de entrar. Un paso cada RITMO como mínimo, para que se vea.
 *   · Arriba, una franja mínima: «Iarvis está trabajando · paso n», con «Soltar». Si la persona toca algo, se suelta
 *     sola: la app deja de seguir a Iarvis (la franja sigue contando y ofrece «Seguir»).
 *   · Donde no está esa pantalla (el móvil), solo la franja: el paso de ahora y, al acabar, «Ver en la app».
 *
 *   EnDirecto.montar({ fuente: (cursor) => Promise<{ eventos, cursor }>, pantallas, verEnLaApp, reposo })
 *   → { mirar() (el chat, al pulsar un «Sí»), parar() }
 * Protocolo y reductor: shared/ia/enDirecto.js (window.IarvisEnDirecto). Los eventos llegan ya filtrados por persona.
 */
(function () {
  const RAPIDO = 400;
  const REPOSO = 4000;
  const RITMO = 650; /* entre paso y paso en pantalla */
  const RECIEN = 2200; /* lo que dura resaltada la fila nueva */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Ir a la pantalla real de cada `pantalla` del protocolo con sus datos, y resaltar lo que cambió. */
  const PANTALLAS = {
    async planesConcretos(d) {
      const P = window.PANTALLA_PLANES_CONCRETOS;
      if (!P || !d || !d.obraId || typeof window.ir !== 'function') return false;
      const S = P.estado;
      const OT = window.OBRA_TRABAJO;
      if (OT && OT.id !== d.obraId) OT.poner(d.obraId, { avisar: false });
      const yaEsta = S.abierta && document.getElementById('pantallaPlanConcreto') && S.obraId === d.obraId && (!d.planId || S.planId === d.planId);
      S.obraId = d.obraId; if (d.planId) S.planId = d.planId; S.vista = 'gantt'; S.editando = null; S.editandoPlan = null; S.anadiendo = null;
      if (!yaEsta) await window.ir('planesConcretos');
      else { await P.recargar(); P.pintar(); }
      if (!d.cambio || !d.cambio.id) return true;
      for (let i = 0; i < 5; i += 1) { /* la web: la fila llega con el espejo de la nube, un momento después */
        const filas = [...document.querySelectorAll(`[data-pc-fila="${CSS.escape(d.cambio.id)}"], [data-pc-tarea="${CSS.escape(d.cambio.id)}"]`)];
        if (filas.length) {
          for (const f of filas) f.classList.add('ed-recien');
          if (filas[0].scrollIntoView) filas[0].scrollIntoView({ block: 'nearest' });
          setTimeout(() => filas.forEach((f) => f.classList.remove('ed-recien')), RECIEN);
          return true;
        }
        await espera(500);
        if (window.vidaireWeb && window.vidaireWeb.ciclo) { try { await window.vidaireWeb.ciclo(); } catch { /* a la siguiente */ } }
        await P.recargar(); P.pintar();
      }
      return true;
    },
  };

  function montar({ fuente, pantallas = PANTALLAS, verEnLaApp = null, raiz = document.body, reposo = REPOSO } = {}) {
    const E = window.IarvisEnDirecto;
    if (!E || typeof fuente !== 'function' || !raiz) return null;
    let estado = null; let cursor = {}; let reloj = null; let parado = false; let enCurso = false; let prisa = 0; let primera = true;
    let siguiendo = null; /* el encargo que la app sigue */
    let suelto = null; /* el encargo que la persona soltó */
    let cerrado = null; /* el encargo cuya franja se cerró */
    const cola = []; let andando = false;
    const franja = document.createElement('div');
    franja.className = 'ed-franja'; franja.hidden = true;
    franja.setAttribute('role', 'status'); franja.setAttribute('aria-live', 'polite');
    raiz.appendChild(franja);

    function pintarFranja() {
      const e = E.ultimo(estado);
      if (!e || cerrado === e.encargo) { franja.hidden = true; return; }
      const v = E.vista(e);
      const acabado = Boolean(v.resultado);
      const sigue = siguiendo === e.encargo && suelto !== e.encargo;
      franja.hidden = false;
      franja.classList.toggle('ed-acabado', acabado);
      franja.classList.toggle('ed-mal', acabado && !v.resultado.ok);
      const texto = acabado ? v.resultado.texto.split('\n')[0] : v.actual;
      const boton = acabado
        ? `${verEnLaApp ? `<a class="ed-ver" href="${esc(verEnLaApp)}" target="_blank" rel="noopener">Ver en la app</a>` : ''}<button type="button" data-ed="cerrar" aria-label="Cerrar">×</button>`
        : (pantallas[e.pantalla] && !verEnLaApp ? `<button type="button" data-ed="${sigue ? 'soltar' : 'seguir'}">${sigue ? 'Soltar' : 'Seguir'}</button>` : '');
      franja.innerHTML = `<span class="ed-punto" aria-hidden="true"></span>
        <strong>${acabado ? (v.resultado.ok ? 'Iarvis ha terminado' : 'Iarvis no ha podido con todo') : 'Iarvis está trabajando'}</strong>
        <span class="ed-paso">· ${esc(v.cuenta.toLowerCase())}</span>
        <span class="ed-texto">${esc(texto)}</span>${boton}`;
      const b = franja.querySelector('[data-ed]');
      if (b) b.onclick = () => {
        if (b.dataset.ed === 'cerrar') { cerrado = e.encargo; franja.hidden = true; return; }
        if (b.dataset.ed === 'soltar') suelto = e.encargo;
        else { suelto = null; siguiendo = e.encargo; if (e.datos) cola.push({ encargo: e.encargo, pantalla: e.pantalla, datos: e.datos }); andar(); }
        pintarFranja();
      };
    }

    /* Un paso detrás de otro, con su ritmo: así se ve entrar cada fila. */
    async function andar() {
      if (andando) return; andando = true;
      while (cola.length) {
        const ev = cola.shift();
        if (ev.encargo === siguiendo && suelto !== ev.encargo && pantallas[ev.pantalla]) {
          try { await pantallas[ev.pantalla](ev.datos || null); } catch { /* la pantalla no está: solo la franja */ }
          if (cola.length) await espera(RITMO);
        }
      }
      andando = false;
    }

    async function vuelta() {
      if (parado || enCurso) return;
      enCurso = true; clearTimeout(reloj);
      if (!document.hidden) {
        try {
          const r = await fuente(cursor);
          if (r && Array.isArray(r.eventos)) {
            for (const ev of r.eventos) {
              estado = E.reducir(estado, ev);
              /* Se sigue lo que empieza ahora; al abrir la app (o «Ver en la app»), también lo recién acabado. */
              if (!siguiendo || siguiendo !== ev.encargo) {
                const reciente = primera && ev.fin && Date.now() - Date.parse(ev.t || 0) < 90000;
                if (!ev.fin || reciente) { siguiendo = ev.encargo; cerrado = null; }
              }
              if (ev.encargo === siguiendo && ev.datos) cola.push(ev);
            }
            if (r.cursor) cursor = r.cursor;
            primera = false;
            if (r.eventos.length) { pintarFranja(); andar(); }
          }
        } catch { /* sin conexión: a la siguiente */ }
      }
      enCurso = false;
      if (!parado) reloj = setTimeout(vuelta, E.hayAbierto(estado) || Date.now() < prisa ? RAPIDO : reposo);
    }

    /* Si la persona toca algo (de verdad, no la app), deja de seguir a Iarvis. */
    const tocar = (ev) => {
      if (!ev.isTrusted || !siguiendo || suelto === siguiendo || franja.contains(ev.target)) return;
      const e = E.ultimo(estado);
      if (e && e.encargo === siguiendo && !e.fin) { suelto = siguiendo; cola.length = 0; pintarFranja(); }
    };
    document.addEventListener('pointerdown', tocar, true);
    document.addEventListener('keydown', tocar, true);
    vuelta();
    return {
      parar: () => { parado = true; clearTimeout(reloj); franja.remove(); document.removeEventListener('pointerdown', tocar, true); document.removeEventListener('keydown', tocar, true); },
      /** Con prisa un rato (el chat lo llama al pulsar un «Sí»: el trabajo empieza ya y no hay que esperar al reposo). */
      mirar: () => { prisa = Date.now() + 20000; setTimeout(vuelta, 150); },
      _estado: () => ({ estado, siguiendo, suelto }),
    };
  }

  window.EnDirecto = { montar, PANTALLAS };
})();

/* El montaje de cada cliente: el escritorio y la web por su puente (IPC iarvis:enDirecto: bus del motor + nube de la
   cuenta); el móvil por la wifi del Mac (GET api/iarvis/en-directo), solo con la franja y «Ver en la app». */
(function () {
  const arrancar = () => {
    if (window.EN_DIRECTO || !window.EnDirecto) return;
    const p = window.puente;
    if (p && p.iarvisEnDirecto) {
      window.EN_DIRECTO = window.EnDirecto.montar({
        fuente: (cursor) => p.iarvisEnDirecto(cursor),
        reposo: /^https?:$/.test(location.protocol) ? 4000 : 1500, /* la web lee la nube: más despacio en reposo */
      });
      return;
    }
    const C = window.CX;
    if (C && C.pedir) {
      window.EN_DIRECTO = window.EnDirecto.montar({
        fuente: (cursor) => C.pedir(`api/iarvis/en-directo?desde=${encodeURIComponent(JSON.stringify(cursor || {}))}`),
        pantallas: {},
        verEnLaApp: 'https://project360-web.vercel.app/', /* la web de Obras (shared/obra/qrObra.js › WEB): al abrirla, va sola al plan */
        reposo: 2000,
      });
    }
  };
  if (typeof document === 'undefined') return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
