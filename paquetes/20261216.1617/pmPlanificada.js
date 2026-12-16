'use strict';
/*
 * LA PM PLANIFICADA, RESALTADA EN EL PLANO (1-dic-2026, JC: «Si se planifica PM de equipos para un día concreto, esos
 * deben resaltar en el plano, de esta manera quedan enlazados con la planificación»).
 *
 * UNA sola regla para el plano de Cx del escritorio, la web y el móvil:
 *   - De la planificación de Commissioning (tabla sesionesPlanCx: fecha, tarea, items = ids de línea del control Cx) cuenta
 *     la tarea «Puesta en marcha» (la intervención: PM, balanceo y estanqueidad se guardan con esa tarea).
 *   - Lo que ya tiene PM y hojas hechas (verde de la regla de Cx) no se resalta (regla de JC del 16-nov: no se planifican
 *     equipos hechos).
 *   - El día por defecto: hoy si hay PM planificada; si no, el próximo día con PM planificada. Los días pasados no.
 *   - El resalte es un aro granate alrededor del símbolo: no tapa el color del estado ni el «!» de la incidencia.
 *   - Un conjunto (UE+UI) cuenta 1: se cuenta por línea.
 */
(function () {

const TAREA_PM = 'Puesta en marcha';
const COLOR = '#7B2232'; /* granate corporativo (--vd-granate); ningún estado de Cx lo usa */
const NOMBRE = 'PM planificada';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const lista = (v) => {
  if (Array.isArray(v)) return v;
  try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; }
};

/** Map lineaId → fechas (AAAA-MM-DD, ordenadas, sin repetir) con PM planificada. */
function fechasPorLinea(sesiones = []) {
  const m = new Map();
  for (const s of sesiones || []) {
    const f = String((s && s.fecha) || '').slice(0, 10);
    if (!s || s.tarea !== TAREA_PM || !FECHA.test(f)) continue;
    for (const id of lista(s.items)) {
      const k = String(id);
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(f);
    }
  }
  return new Map([...m].map(([k, v]) => [k, [...v].sort()]));
}

/** Las fechas de PM planificada de un equipo del plano (`e`: su línea de Cx con lineaId y color), o null si ya está hecho. */
function fechasDelEquipo(e, porLinea, id = null) {
  if (!e || e.color === 'verde') return null;
  const f = porLinea.get(String(e.lineaId || id || ''));
  return f && f.length ? f : null;
}

/** Hoy en la hora local, AAAA-MM-DD. */
function hoyLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Los días con PM planificada desde hoy (incluido), ordenados. `equipos`: los del plano con `pmPlan`. */
function dias(equipos = [], hoy = hoyLocal()) {
  const s = new Set();
  for (const x of equipos || []) for (const f of (x && x.pmPlan) || []) if (f >= hoy) s.add(f);
  return [...s].sort();
}

/** El día que se enseña: el elegido si sigue en la lista; si no, hoy o el próximo. */
function diaPorDefecto(listaDias = [], elegido = null) {
  if (elegido && listaDias.includes(elegido)) return elegido;
  return listaDias[0] || null;
}

const planificadoEn = (x, dia) => Boolean(dia && x && Array.isArray(x.pmPlan) && x.pmPlan.includes(dia));

/** Cuántos equipos con PM planificada ese día: un conjunto (UE+UI) cuenta 1. */
function recuento(equipos = [], dia) {
  const s = new Set();
  for (const x of equipos || []) if (planificadoEn(x, dia)) s.add(String(x.lineaId || x.conjunto || x.id));
  return s.size;
}

/** dd/mm */
const corta = (dia) => (FECHA.test(String(dia || '')) ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : '');
/** «PM planificada dd/mm» */
const etiqueta = (dia) => `${NOMBRE} ${corta(dia)}`.trim();

/** El aro del resalte: `sel` es el selector del símbolo del equipo marcado (posicionado). */
function css(sel) {
  return `${sel}::before{content:"";position:absolute;inset:-5px;border:2.5px solid ${COLOR};border-radius:50%;box-shadow:0 0 0 1.5px #fff;pointer-events:none;z-index:-1}`;
}

const API = { TAREA_PM, COLOR, NOMBRE, fechasPorLinea, fechasDelEquipo, hoyLocal, dias, diaPorDefecto, planificadoEn, recuento, corta, etiqueta, css };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.PM_PLANIFICADA = API;
})();
