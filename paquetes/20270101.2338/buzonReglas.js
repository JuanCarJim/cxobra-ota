'use strict';
/*
 * EL BUZÓN DE DOCUMENTOS: WEB → NUBE (DE PASO) → TOSHIBA (13-nov-2026, JC: «Permite que te pase los pdfs y los excels
 * por la web en documentación y te meto todo, te meto los certificados, te meto los ipcs, boqs, certificaciones... Y los
 * descargas en el toshiba»).
 *
 * Lógica pura (ni disco, ni base, ni red), la misma en la web, el escritorio y las pruebas:
 *   · TIPOS y sugerir(): qué es cada fichero, por su nombre y, si se tiene, por el principio de su texto; y el mes, la
 *     obra y el industrial si se deducen. La pantalla lo enseña y la persona lo cambia antes de mandarlo.
 *   · comprobar(): extensiones admitidas y tope por fichero.
 *   · carpetaDestino(): <raíz>/<obra>/<tipo>/<aaaa-mm>/<industrial>/ en el TOSHIBA.
 *   · ESTADOS: en la nube → en el TOSHIBA → leído por la app (o en cola / con error).
 *
 * Los ficheros viajan por shared/sync/buzonNube.js (cubo privado buzon-docs, 0070) y los recoge
 * electron/data/buzonDocumentos.js. Nada de aquí escribe en presupuesto ni en certificaciones.
 */
(function () {

const TIPOS = [
  { id: 'certificado', nombre: 'Certificado', carpeta: 'certificados', titulo: 'Certificados de equipos, materiales, instalación o garantías' },
  { id: 'ipc', nombre: 'IPC (cliente)', carpeta: 'ipc-cliente', titulo: 'Certificación al cliente (IPC, relación valorada)' },
  { id: 'boq', nombre: 'BOQ / presupuesto', carpeta: 'boq-presupuestos', titulo: 'BOQ, presupuesto, mediciones u oferta' },
  { id: 'certSubcontrata', nombre: 'Certificación de subcontrata', carpeta: 'certificaciones-subcontrata', titulo: 'La certificación mensual de un industrial' },
  { id: 'factura', nombre: 'Factura', carpeta: 'facturas', titulo: 'Facturas y proformas' },
  { id: 'albaran', nombre: 'Albarán / parte de horas', carpeta: 'albaranes-partes', titulo: 'Albaranes, partes de trabajo y de horas' },
  /* Papeles de un equipo (commissioning): se cuelgan en su ficha por TAG (shared/documentacion/buzonCx.js). */
  { id: 'fichaTecnica', nombre: 'Ficha técnica (equipo)', carpeta: 'cx-fichas-tecnicas', titulo: 'Ficha técnica del fabricante: va a la ficha del equipo y al índice de la DF', cx: true },
  { id: 'certEquipo', nombre: 'Certificado CE (equipo)', carpeta: 'cx-marcado-ce', titulo: 'Declaración CE / de conformidad del equipo', cx: true },
  { id: 'manualEquipo', nombre: 'Manual (equipo)', carpeta: 'cx-manuales', titulo: 'Manual de instalación, uso o mantenimiento del equipo', cx: true },
  { id: 'fichaPM', nombre: 'Ficha de puesta en marcha', carpeta: 'cx-puesta-en-marcha', titulo: 'Hoja de puesta en marcha del equipo (su fecha no es la de puesta en marcha)', cx: true },
  { id: 'estanqueidad', nombre: 'Estanqueidad', carpeta: 'cx-estanqueidad', titulo: 'Prueba de estanqueidad: foto del manómetro, 41 bar y 24 h', cx: true },
  { id: 'pruebaEquipo', nombre: 'Prueba / balanceo (equipo)', carpeta: 'cx-pruebas-balanceo', titulo: 'Balanceo, ensayo o prueba de un equipo', cx: true },
  { id: 'otro', nombre: 'Otro', carpeta: 'otros', titulo: 'Cualquier otro documento' },
];
const TIPOS_CX = TIPOS.filter((t) => t.cx).map((t) => t.id);
const esTipoCx = (t) => TIPOS_CX.includes(t);
const NOMBRE_TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t.nombre]));
const CARPETA_TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t.carpeta]));
const esTipo = (t) => Object.prototype.hasOwnProperty.call(NOMBRE_TIPO, t);
/* Lo de dinero: solo lo mete quien tiene documentos.crear y certificaciones.ver. Una lista para el Mac y la app Cx. */
const TIPOS_DINERO = ['ipc', 'boq', 'certSubcontrata', 'factura'];
/** `puede` = shared/roles.js › puede (se pasa: este fichero también va suelto al navegador). */
const rolMeteTipo = (puede, rol, tipo) => Boolean(rol) && (!TIPOS_DINERO.includes(tipo) || (puede(rol, 'documentos', 'crear') && puede(rol, 'certificaciones', 'ver')));

const ESTADOS = [
  { id: 'nube', nombre: 'En la nube', titulo: 'Subido: espera a que el Mac lo copie al TOSHIBA' },
  { id: 'cola', nombre: 'En cola', titulo: 'Guardado en el Mac: espera a que el TOSHIBA esté conectado' },
  { id: 'toshiba', nombre: 'En el TOSHIBA', titulo: 'Copiado y comprobado en el TOSHIBA; ya no está en la nube' },
  { id: 'leido', nombre: 'Leído por la app', titulo: 'La app lo ha leído; lo de dinero queda pendiente de revisar' },
  { id: 'error', nombre: 'Con error', titulo: 'No se ha podido copiar o leer: ver el aviso' },
];
const NOMBRE_ESTADO = Object.fromEntries(ESTADOS.map((e) => [e.id, e.nombre]));

/* PDF, Excel, CSV, Word, imágenes y ZIP. Nada ejecutable. */
const EXTENSIONES = ['pdf', 'xlsx', 'xlsm', 'xls', 'csv', 'docx', 'doc', 'jpg', 'jpeg', 'png', 'heic', 'webp', 'tif', 'tiff', 'zip'];
/* El cubo admite objetos de 50 MB (se trocea a 45 MB); el tope por fichero es el hueco de la nube: 300 MB. */
const MAX_BYTES = 300 * 1024 * 1024;

const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const extension = (nombre) => { const m = /\.([a-z0-9]{1,5})$/i.exec(String(nombre || '')); return m ? m[1].toLowerCase() : ''; };

function tamanoLegible(b) {
  const n = Number(b) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',')} MB`;
}

/** ¿Se puede mandar? { ok } · { ok: false, error }. */
function comprobar(nombre, bytes) {
  const ext = extension(nombre);
  if (!ext || !EXTENSIONES.includes(ext)) return { ok: false, error: `«${nombre}»: solo PDF, Excel, CSV, Word, imágenes o ZIP.` };
  if (!(Number(bytes) > 0)) return { ok: false, error: `«${nombre}» está vacío.` };
  if (Number(bytes) > MAX_BYTES) return { ok: false, error: `«${nombre}» pasa de ${tamanoLegible(MAX_BYTES)}: pásalo por partes o déjalo en el SharePoint.` };
  return { ok: true };
}

/* El orden importa: la primera regla que casa decide. «Certificación» al cliente antes que la de subcontrata. */
const REGLAS = [
  ['ipc', /\bipc\b|\bipc[\s_.-]*\d|relacion valorada|certificacion (al |del )?cliente|certificacion n[ºo°]?\s*\d+ .*(cliente|propiedad)|cert[\s_.-]*cliente/],
  ['certSubcontrata', /certificacion|\bcertif\b|\bcert[\s_.-]*(n[ºo°]?[\s_.-]*)?\d|\bcert\b/],
  ['factura', /factura|invoice|proforma|\bfra[\s_.-]*\d|\bfra\b/],
  ['albaran', /albaran|delivery note|parte(s)? de (horas|trabajo)|partes? horas|timesheet|\bhoras\b/],
  ['boq', /\bboq\b|presupuesto|mediciones|\boferta\b|bill of quantities|costs? ?plan|\bppto\b|\bbc3\b/],
  ['estanqueidad', /estanqu?eidad|leak test|prueba de (presion|estanqu?eidad)|pressure test/],
  ['fichaPM', /puesta en marcha|\bpm[\s_.-]|checklist|check list|start ?up/],
  ['certEquipo', /declaracion (ce|ue|de conformidad)|marcado ce|declaration of conformity|\bddc\b/],
  ['manualEquipo', /\bmanual\b|instrucciones|\biom\b/],
  ['fichaTecnica', /ficha tecnica|data ?sheet|technical data/],
  ['pruebaEquipo', /balanceo|equilibrado/],
  ['certificado', /certificado|\bcertificate\b|declaracion (ce|de conformidad)|marcado ce|garantia|\bensayo\b|prueba de presion/],
];

const MESES = { enero: 1, ene: 1, jan: 1, january: 1, febrero: 2, feb: 2, february: 2, marzo: 3, mar: 3, march: 3, abril: 4, abr: 4, apr: 4, april: 4,
  mayo: 5, may: 5, junio: 6, jun: 6, june: 6, julio: 7, jul: 7, july: 7, agosto: 8, ago: 8, aug: 8, august: 8,
  septiembre: 9, setiembre: 9, sep: 9, sept: 9, september: 9, octubre: 10, oct: 10, october: 10, noviembre: 11, nov: 11, november: 11,
  diciembre: 12, dic: 12, dec: 12, december: 12 };
const dos = (n) => String(n).padStart(2, '0');
const anioBueno = (a) => a >= 2000 && a <= 2099;

/** El mes (aaaa-mm) que dice un texto: 2026-10, 10-2026, 10/2026, 202610, «octubre 2026», «oct26». */
function buscarMes(texto) {
  const t = sinTildes(texto).replace(/_/g, ' ');
  let m = /\b(20\d\d)[\s.\-/]?(0[1-9]|1[0-2])\b/.exec(t);
  if (m) return `${m[1]}-${m[2]}`;
  m = /\b(0?[1-9]|1[0-2])[\s.\-/](20\d\d)\b/.exec(t);
  if (m) return `${m[2]}-${dos(Number(m[1]))}`;
  m = /\b([a-z]{3,10})[\s.\-/']*(20\d\d|\d\d)\b/.exec(t);
  while (m) {
    if (MESES[m[1]]) {
      const a = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
      if (anioBueno(a)) return `${a}-${dos(MESES[m[1]])}`;
    }
    const resto = t.slice(m.index + m[0].length);
    const sig = /\b([a-z]{3,10})[\s.\-/']*(20\d\d|\d\d)\b/.exec(resto);
    if (!sig) break;
    sig.index += t.length - resto.length; m = sig;
  }
  return null;
}

const palabras = (t) => sinTildes(t).replace(/[^a-z0-9]+/g, ' ').trim();
const RUIDO = new Set(['sl', 'sa', 'slu', 'sau', 'grupo', 'instalaciones', 'servicios', 'ingenieria', 'obras', 'empresa', 'sociedad', 'limitada']);
function nucleo(nombre) {
  return palabras(nombre).split(' ').filter((p) => p.length >= 3 && !RUIDO.has(p));
}

/** El industrial cuyo nombre (o una palabra distintiva de 4+ letras) sale en el texto. */
function buscarIndustrial(texto, proveedores = []) {
  const t = ` ${palabras(texto)} `;
  let mejor = null;
  for (const p of proveedores || []) {
    for (const campo of [p.nombre, p.razonSocial]) {
      if (!campo) continue;
      const entero = palabras(campo);
      if (entero.length >= 4 && t.includes(` ${entero} `)) { if (!mejor || entero.length > mejor.peso) mejor = { p, peso: entero.length + 100 }; continue; }
      for (const w of nucleo(campo)) {
        if (w.length >= 4 && t.includes(` ${w} `) && (!mejor || w.length > mejor.peso)) mejor = { p, peso: w.length };
      }
    }
  }
  return mejor ? { id: mejor.p.id || null, nombre: mejor.p.nombre || mejor.p.razonSocial } : null;
}

/** La obra cuyo código sale en el nombre (si no, null: la pantalla deja la de trabajo). */
function buscarObra(texto, obras = []) {
  const t = ` ${palabras(texto)} `;
  for (const o of obras || []) {
    const c = palabras(o.codigo);
    if (c.length >= 3 && t.includes(` ${c} `)) return o.id;
  }
  return null;
}

function tipoDeTexto(texto) {
  const t = palabras(texto);
  for (const [tipo, rx] of REGLAS) if (rx.test(t)) return tipo;
  return null;
}

/**
 * Lo que se le propone a la persona para un fichero: { tipo, porContenido, mes, industrial, proveedorId, obraId }.
 * `texto`: el principio del fichero si se ha podido leer (CSV, texto de un PDF…); el nombre manda si ya dice algo.
 */
function sugerir(nombre, { texto = '', proveedores = [], obras = [] } = {}) {
  const base = String(nombre || '').replace(/\.[a-z0-9]{1,5}$/i, '');
  let tipo = tipoDeTexto(base); let porContenido = false;
  if (!tipo && texto) { tipo = tipoDeTexto(String(texto).slice(0, 4000)); porContenido = Boolean(tipo); }
  if (!tipo) tipo = 'otro';
  const mes = buscarMes(base) || (texto ? buscarMes(String(texto).slice(0, 4000)) : null);
  const ind = tipo === 'ipc' ? null : (buscarIndustrial(base, proveedores) || (texto ? buscarIndustrial(String(texto).slice(0, 4000), proveedores) : null));
  return { tipo, porContenido, mes, industrial: ind ? ind.nombre : null, proveedorId: ind ? ind.id : null, obraId: buscarObra(base, obras) };
}

/* Un trozo de ruta que vale en macOS y no se sale de su carpeta. */
function trozo(t, porDefecto) {
  const s = String(t || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s || porDefecto;
}
const esMes = (m) => /^20\d\d-(0[1-9]|1[0-2])$/.test(String(m || ''));

/** Las carpetas bajo la raíz: [obra, tipo, aaaa-mm, industrial]. */
function carpetaDestino({ obra, tipo, mes, industrial }) {
  const o = obra && typeof obra === 'object' ? [obra.codigo, obra.nombre].filter(Boolean).join(' ') || obra.id : obra;
  return [trozo(o, 'sin-obra'), CARPETA_TIPO[tipo] || CARPETA_TIPO.otro, esMes(mes) ? mes : 'sin-mes', trozo(industrial, tipo === 'ipc' ? 'cliente' : 'sin-industrial')];
}
const nombreFichero = (nombre) => trozo(String(nombre || '').split(/[\\/]/).pop(), 'documento');

const txt = (v, n) => (v === null || v === undefined || v === '' ? null : String(v).slice(0, n));
const lista = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
const SEGURIDAD = ['alta', 'media', 'baja'];

/** La propuesta de commissioning que viaja con el fichero (shared/documentacion/buzonCx.js › propuesta), limpia. */
function propuestaLimpia(p) {
  if (!p || typeof p !== 'object' || !p.cx) return null;
  return {
    cx: true,
    tipoCx: esTipoCx(p.tipoCx) ? p.tipoCx : null,
    seguridad: SEGURIDAD.includes(p.seguridad) ? p.seguridad : 'baja',
    tags: lista(p.tags, 200).filter((t) => t && t.equipoId).map((t) => ({ equipoId: txt(t.equipoId, 40), tag: txt(t.tag, 80), seguridad: SEGURIDAD.includes(t.seguridad) ? t.seguridad : 'baja', por: txt(t.por, 120) })),
    porConfirmar: lista(p.porConfirmar, 20).map((t) => txt(t, 80)).filter(Boolean),
    dudas: lista(p.dudas, 5).map((d) => ({ id: txt(d && d.id, 20), pregunta: txt(d && d.pregunta, 300),
      opciones: lista(d && d.opciones, 12).map((o) => ({ valor: txt(o && o.valor, 4000), texto: txt(o && o.texto, 160) })) })),
    avisos: lista(p.avisos, 10).map((a) => txt(a, 300)).filter(Boolean),
    por: txt(p.por, 20),
    iarvis: p.iarvis ? { motivo: txt(p.iarvis.motivo, 400), modelo: txt(p.iarvis.modelo, 60) } : null,
  };
}

/** Lo que la persona confirmó desde la web antes de que el Mac lo recoja: { tipo, equipoIds, foto, por, en }. */
function confirmadoLimpio(c) {
  if (!c || typeof c !== 'object') return null;
  const tipo = c.tipo === 'otro' || esTipoCx(c.tipo) ? c.tipo : null;
  const ids = (Array.isArray(c.equipoIds) ? c.equipoIds : String(c.equipoIds || '').split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 200);
  return { tipo, equipoIds: ids.map((x) => x.slice(0, 40)), foto: ['si', 'no'].includes(c.foto) ? c.foto : null, por: txt(c.por, 80), en: txt(c.en, 30) };
}

/** Los metadatos que acompañan al fichero (los escribe un navegador: se limpian al leerlos). */
function metaLimpia(m = {}) {
  const out = {
    tipo: esTipo(m.tipo) ? m.tipo : 'otro',
    mes: esMes(m.mes) ? m.mes : null,
    industrial: m.industrial ? String(m.industrial).slice(0, 120) : null,
    proveedorId: m.proveedorId ? String(m.proveedorId).slice(0, 80) : null,
  };
  const p = propuestaLimpia(m.propuesta);
  if (p) out.propuesta = p;
  const c = confirmadoLimpio(m.confirmado);
  if (c) out.confirmado = c;
  return out;
}

const API = {
  TIPOS, TIPOS_CX, TIPOS_DINERO, rolMeteTipo, NOMBRE_TIPO, CARPETA_TIPO, ESTADOS, NOMBRE_ESTADO, EXTENSIONES, MAX_BYTES,
  esTipo, esTipoCx, propuestaLimpia, confirmadoLimpio, esMes, extension, tamanoLegible, comprobar, buscarMes, buscarIndustrial, buscarObra, sugerir,
  carpetaDestino, nombreFichero, metaLimpia,
};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.BUZON_REGLAS = API;

})();
