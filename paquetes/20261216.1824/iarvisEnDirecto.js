'use strict';
/*
 * IARVIS EN DIRECTO (29-nov-2026, JC: «desde el móvil, cuando le pida algo, que lo vaya haciendo y mientras lo hace
 * que se vean las pantallas, cómo va metiendo la info en tiempo real»; y luego: «si estoy en la web, que se vea en la
 * web en mi cuenta; con la app de escritorio, lo mismo; eso mismo para todas mis apps»).
 *
 * Nada de vídeo: la acción que trabaja EMITE eventos de progreso y cada cliente donde está la persona (móvil, web,
 * escritorio) pinta SU pantalla con esos datos. Puro y sin require (lo usan el motor y los tres navegadores).
 *
 * EL EVENTO (protocolo 1):
 *   { encargo, n, persona, espacio, titulo, pantalla, texto, datos, fin, ok, acciones, t }
 *     encargo   id del trabajo (uno por «Sí»); n = 1, 2, 3… dentro de él (encargo + n = clave única)
 *     persona   a quién se le enseña (su cuenta) · espacio = su empresa: nunca sale de ahí
 *     pantalla  a qué pantalla real va la app ('planesConcretos'…; PANTALLAS) · datos = dónde y qué cambió, ya
 *               recortado por el rol (lo pone la acción, que ya mira el permiso)
 *     fin       el último: con `ok`, el texto del resultado y sus `acciones` (p. ej. «Darla por válida»)
 *
 *   crearEmisor({ persona, espacio, titulo, pantalla, enviar, ritmo }) → { encargo, paso(texto, extra), fin(texto, extra) }
 *   crearBus({ max }) → { meter(ev), desde(persona, seq) }   (la cola en memoria del proceso que trabaja)
 *   reducir(estado, ev) → estado del panel   ·   ultimo(estado) → el encargo que se enseña   ·   vista(encargo) → qué se pinta
 */
(function (fabrica) {
  const API = fabrica();
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (typeof window !== 'undefined') window.IarvisEnDirecto = API;
})(() => {
  const PROTOCOLO = 1;
  const MAX_TEXTO = 300;
  const MAX_DATOS = 16000; /* el mismo tope que la tabla ia_en_directo */

  const uuid = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID()
    : `ed-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const corto = (s, n = MAX_TEXTO) => String(s == null ? '' : s).slice(0, n);
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  /** Los datos solo si caben (lo que no cabe no se manda: el paso sigue con su texto). */
  const datosQueCaben = (d) => {
    if (d == null) return null;
    try { const j = JSON.stringify(d); return j.length <= MAX_DATOS ? JSON.parse(j) : null; } catch { return null; }
  };

  /**
   * El que emite: la acción llama a `paso` cada vez que mete algo y a `fin` al acabar. `enviar(ev)` lo lleva al bus
   * (y a la nube si la hay). Nunca lanza: un fallo al avisar no para el trabajo. `ritmo` (ms) da tiempo a que se vea
   * cada paso y deja contestar a quien mira mientras tanto (0 en las pruebas).
   */
  function crearEmisor({ persona, espacio = 'principal', titulo = '', pantalla = null, enviar = () => {}, ritmo = 0, ahora = () => new Date().toISOString() } = {}) {
    const encargo = uuid();
    let n = 0;
    let acabado = false;
    const mandar = async (ev) => {
      try { await enviar(ev); } catch { /* sin aviso, el trabajo sigue */ }
      if (ritmo > 0) await espera(ritmo);
      return ev;
    };
    const evento = (texto, extra = {}, fin = false) => ({
      protocolo: PROTOCOLO, encargo, n: ++n, persona: corto(persona, 80), espacio: corto(espacio, 80), titulo: corto(titulo, 160),
      pantalla: corto(extra.pantalla || pantalla || '', 40) || null, texto: corto(texto), datos: datosQueCaben(extra.datos),
      fin, ok: fin ? extra.ok !== false : null, acciones: fin && Array.isArray(extra.acciones) ? extra.acciones.slice(0, 3) : [], t: ahora(),
    });
    return {
      encargo,
      paso: (texto, extra) => (acabado || !persona ? Promise.resolve(null) : mandar(evento(texto, extra))),
      fin: (texto, extra) => { if (acabado || !persona) return Promise.resolve(null); acabado = true; return mandar(evento(texto, extra, true)); },
    };
  }

  /** La cola del proceso que trabaja: los últimos `max` eventos, cada uno con su número de orden. */
  function crearBus({ max = 300 } = {}) {
    let seq = 0;
    const l = [];
    return {
      meter(ev) { if (!ev || !ev.persona) return null; const e = { ...ev, seq: ++seq }; l.push(e); if (l.length > max) l.splice(0, l.length - max); return e; },
      /** Lo de ESA persona desde `desde` (sin `desde`: lo de los últimos `reciente` ms, para quien acaba de abrir). */
      desde(persona, desde = null, { reciente = 120000, ahora = Date.now() } = {}) {
        const mios = l.filter((e) => e.persona === persona);
        if (desde == null) return mios.filter((e) => ahora - Date.parse(e.t) < reciente);
        return mios.filter((e) => e.seq > desde);
      },
      ultimo: () => seq,
    };
  }

  /** El estado del panel: { encargos: { id: { titulo, pasos[], pantalla, datos, fin, ok, texto, acciones } }, orden[] }. */
  function reducir(estado, ev) {
    const s = estado && estado.encargos ? estado : { encargos: {}, orden: [] };
    if (!ev || !ev.encargo || !(ev.n > 0)) return s;
    const viejo = s.encargos[ev.encargo] || { encargo: ev.encargo, titulo: ev.titulo, pasos: [], pantalla: null, datos: null, fin: false, ok: null, texto: '', acciones: [] };
    if (viejo.pasos.some((p) => p.n === ev.n)) return s; /* el mismo evento por el bus y por la nube: una vez */
    const pasos = [...viejo.pasos, { n: ev.n, texto: ev.texto, fin: ev.fin, t: ev.t }].sort((a, b) => a.n - b.n);
    const masNuevo = !viejo.pasos.length || ev.n > Math.max(...viejo.pasos.map((p) => p.n));
    const e = {
      ...viejo, titulo: viejo.titulo || ev.titulo, pasos,
      ...(masNuevo ? { texto: ev.texto, pantalla: ev.pantalla || viejo.pantalla, ...(ev.datos ? { datos: ev.datos } : {}) }
        : (!viejo.datos && ev.datos ? { datos: ev.datos, pantalla: viejo.pantalla || ev.pantalla } : {})), /* llegó tarde: solo si no había nada */
      ...(ev.fin ? { fin: true, ok: ev.ok, acciones: ev.acciones || [] } : {}),
    };
    const orden = s.orden.includes(ev.encargo) ? s.orden : [...s.orden, ev.encargo].slice(-10);
    const encargos = Object.fromEntries(orden.map((id) => [id, id === ev.encargo ? e : s.encargos[id]]));
    return { encargos, orden };
  }
  const ultimo = (estado) => (estado && estado.orden && estado.orden.length ? estado.encargos[estado.orden[estado.orden.length - 1]] : null);

  /**
   * Lo que ve la persona en una línea por paso: el actual resaltado y, plegados, los anteriores. Sin DOM (lo pinta
   * renderer/enDirecto.js); aquí solo QUÉ se enseña, para que los tres clientes digan lo mismo.
   */
  function vista(e, { visibles = 3 } = {}) {
    if (!e) return null;
    const pasos = e.pasos.filter((p) => !p.fin);
    return {
      titulo: e.titulo || 'Iarvis trabajando',
      cuenta: e.fin ? `${pasos.length} paso${pasos.length === 1 ? '' : 's'}` : `Paso ${pasos.length}`,
      actual: e.fin ? null : e.texto,
      hechos: (e.fin ? pasos : pasos.slice(0, -1)).slice(-visibles).reverse(),
      plegados: Math.max(0, (e.fin ? pasos.length : pasos.length - 1) - visibles),
      resultado: e.fin ? { ok: e.ok !== false, texto: e.texto } : null,
      principal: e.fin ? (e.acciones || [])[0] || null : null,
      pantalla: e.pantalla, datos: e.datos,
    };
  }

  /** Hay que mirar a menudo solo mientras un trabajo sigue abierto (para no gastar nube en reposo). */
  const hayAbierto = (estado) => Boolean(estado && estado.orden && estado.orden.some((id) => !estado.encargos[id].fin));

  return { PROTOCOLO, MAX_DATOS, crearEmisor, crearBus, reducir, ultimo, vista, hayAbierto };
});
