'use strict';
/*
 * COMMISSIONING EN EL MÓVIL (#commissioning).
 *
 *   1. LA LISTA: los equipos de la obra con lo que les falta para enviarse a
 *      la DF y cuántas bocas llevan medidas. Se busca por TAG o planta.
 *   2. LA FICHA del equipo: el total medido de cada circuito frente al caudal
 *      de proyecto, el checklist (FT, CE, manual, ficha PM, ensayo, balanceo)
 *      y las bocas una debajo de otra. En cada boca se teclea la velocidad
 *      leída en el anemómetro; el ordenador calcula Q = v · Ak y el % frente
 *      al caudal de proyecto de esa boca, y el foco salta a la siguiente:
 *      medir una planta entera con el pulgar, sin tocar nada más.
 *
 *   3. LAS FICHAS del equipo (15-oct-2026): el checklist, la hoja de
 *      puesta en marcha y el certificado de estanqueidad del circuito se
 *      rellenan aquí, con fotos hechas en el momento (con su pie y su hora),
 *      y cada una saca su informe en PDF, hecho en el propio teléfono, por la
 *      hoja de compartir. El balanceo boca a boca también tiene el suyo.
 *
 * Las cuentas son las del escritorio (shared/commissioning/difusores.js y
 * fichas.js, por electron/movil/rutasFichas.js): aquí solo se teclea y se
 * enseña.
 */
(function commissioning() {
  const C = window.CX;
  const $app = document.getElementById('app');
  const { esc, cifra } = C;
  const activa = () => C.activa('commissioning');

  let lista = null;
  let ficha = null;
  /* La ficha con bocas puestas al día a mano (ponerBocaEnFicha): id del equipo; se pide entera al salir del balanceo. */
  let fichaParcial = null;
  let pilaEquipos = []; /* las unidades por las que se ha pasado, para volver */
  /* Llegar desde el plano de equipos (29-oct, JC): al terminar se vuelve al plano, con su zoom y su sitio. */
  let origenPlano = false; /* se entró al equipo desde el plano */
  let directoPlano = false; /* … directo a una pantalla (datos, balanceo): su «atrás» es el plano */
  let listaCompleta = false; /* «Lista completa de equipos» (KPI, agrupar): lo de antes, un enlace al pie de la pantalla Cx */
  let planoCompleto = false; /* el plano de siempre (capas y materiales), no el de la pantalla Cx */
  let hojaDirecta = false; /* … directo a una hoja (checklist, estanqueidad, balanceo): al salir de ella, el plano */
  let yLista = 0;       /* dónde estaba la lista al abrir un equipo */
  let fichasEq = null; /* las fichas que necesita el equipo abierto */
  let hoja = null;     /* la ficha que se está rellenando */
  let abriendoHoja = 0; /* hojas pidiéndose al servidor (abrirHoja a medias) */
  /* La toma de datos de la primera pantalla: clave|plantilla → la misma forma que `hoja`. */
  const tomas = new Map();
  let filtro = '';
  /* El autoguardado común del móvil (autoguardado.js) y su cola sin conexión (colaGuardado.js). */
  const AG = window.AUTOGUARDADO || null;
  const COLA = window.COLA_GUARDADO || null;
  /* Las fichas con algo aún por mandar, abiertas o no: clave del borrador → ficha. */
  const vivas = new Map();

  const ENVIO = {
    completo: ['bien', 'Completo'], enviada: ['bien', 'Enviada'], lista: ['bien', 'Lista para enviar'],
    faltaDocumentacion: ['aviso', 'Falta documentación'], faltaEnsayo: ['aviso', 'Falta balanceo o estanqueidad'],
    /* Papeles completos y fichas por hacer: no es «completo» (15-oct-2026, JC). El rótulo era «Doc. completa» y
       engañaba con una ficha a medias (29-oct, JC): ahora dice lo que falta. */
    faltaFichas: ['aviso', 'Faltan fichas'],
    /* Aún fuera de commissioning: nadie ha verificado su instalación (22-oct). */
    sinVerificar: ['neutra', 'Sin verificar'],
  };
  /* «Falta ensayo» dicho por su nombre (16-oct): ensayoFalta = ['balanceo', 'estanqueidad']. */
  const nombreEnsayoFalta = (f) => (!f || !f.length ? null : f.length === 2 ? 'Falta balanceo y estanqueidad'
    : f[0] === 'estanqueidad' ? 'Falta estanqueidad' : 'Falta balanceo');
  /* Lo que dice «Falta: …» de la tarjeta: documentos y, de los equipos con datos, las firmas (29-oct, JC). */
  const faltasDe = (e) => [...(e.completo ? [] : (e.falta || [])), ...(e.faltaFirma || [])];
  const chipEnvio = (e, completo, ensayoFalta) => {
    let [clase, nombre] = completo ? ENVIO.completo : (ENVIO[e] || ['neutra', e || 'Pendiente']);
    if (!completo && e === 'faltaEnsayo') nombre = nombreEnsayoFalta(ensayoFalta) || nombre;
    return `<span class="chip ${clase}">${esc(nombre)}</span>`;
  };
  const ESTADO_BOCA = { aRevisar: ['aviso', 'A REVISAR'], dentro: ['bien', 'OK'], ok: ['bien', 'OK'], sinFactor: ['aviso', 'Falta el Ak'], medido: ['info', 'Medida'], alto: ['alto', 'Alto'], bajo: ['mal', 'Bajo'], sinMedir: ['neutra', 'Sin medir'], sinProyecto: ['neutra', 'Sin Q proyecto'], sinTolerancia: ['neutra', 'Medida'] };
  const INCIDENCIA = { sinSerie: 'Sin nº de serie', modeloSinAlta: 'Modelo sin dar de alta' };
  const pct = (q, d) => (q === null || q === undefined || !d ? null : Math.round((q / d) * 100));

  /* ═══════════════════════════════════ 1. La lista */

  let listaDe = null; /* la obra de `lista` */
  async function cargarLista() {
    guardarTodoYa();
    ultimoAbiertoLateral = null;
    ficha = null; hoja = null; pilaEquipos = [];
    origenPlano = false; directoPlano = false; hojaDirecta = false; planoCompleto = false;
    bocaAbierta = null; grandeId = null;
    document.body.classList.remove('sin-scroll');
    /* Desde una cifra del Inicio: la lista llega ya filtrada. */
    try { const v = sessionStorage.getItem('cx.segmento'); if (v) { segmento = v; sessionStorage.removeItem('cx.segmento'); AGRUPAR.forEach(([id]) => C.reiniciarLista(`cx-equipos-${id}`)); } } catch { /* nada */ }
    await C.obrasListas();
    if (!activa()) return;
    if (!C.obraId()) { $app.innerHTML = '<p class="vacio">No tienes ninguna obra abierta.</p>'; return; }
    /* AL MOMENTO (1-dic-2026, JC en obra: «al pulsar el botón Cx de la barra inferior tarda la vida en abrirlo»): tras
       cualquier cambio la lista se recalcula entera (segundos en el NCN) y hasta entonces solo se veía «Cargando…».
       Si ya hay una de esta obra en memoria se pinta YA y se refresca detrás, con el hilo «actualizando». */
    const obraLista = C.obraId();
    if (lista && lista.ok && listaDe === obraLista) {
      let ir0 = null;
      try { ir0 = sessionStorage.getItem('cx.abrir'); sessionStorage.removeItem('cx.abrir'); } catch { /* nada */ }
      pintarLista();
      if (ir0) { abrir(ir0); return; }
      refrescarListaDetras(obraLista);
      return;
    }
    $app.innerHTML = '<p class="cargando">Cargando…</p>';
    try {
      lista = await C.pedir(`api/commissioning?obra=${encodeURIComponent(obraLista)}`);
      if (!lista.ok) throw new Error(lista.error);
      listaDe = obraLista;
    } catch (e) {
      if (activa()) $app.innerHTML = `<div class="vacio mal"><p>${esc(e.message)}</p><button class="boton" data-cx="lista">Reintentar</button></div>`;
      return;
    }
    if (!activa() || ficha) return;
    /* Desde «Lo que me toca» del Inicio: se abre directamente ese equipo. */
    let ir = null;
    try { ir = sessionStorage.getItem('cx.abrir'); sessionStorage.removeItem('cx.abrir'); } catch { /* nada */ }
    pintarLista();
    if (ir) abrir(ir);
  }

  /* La lista ya pintada, puesta al día detrás: sin mover la pantalla y sin tocar el buscador mientras se escribe en él
     (se espera a que se suelte; los resultados sí se ponen al día). Si lo nuevo es igual, no se repinta nada. */
  let refrescoLista = 0;
  const hiloActualizando = (v) => { try { document.body.classList.toggle('cx-actualizando', v); } catch { /* nada */ } };
  async function refrescarListaDetras(obra) {
    const turno = ++refrescoLista;
    const vigente = () => turno === refrescoLista && activa() && !ficha && !hoja && C.obraId() === obra;
    hiloActualizando(true);
    let nueva = null;
    try { nueva = await C.pedir(`api/commissioning?obra=${encodeURIComponent(obra)}`); } catch { /* se queda la que había */ }
    if (turno === refrescoLista) hiloActualizando(false);
    if (!nueva || !nueva.ok || C.obraId() !== obra) return;
    const igual = JSON.stringify(nueva) === JSON.stringify(lista);
    if (listaDe === obra) lista = nueva;
    if (igual) return;
    const poner = () => {
      if (!vigente() || lista !== nueva) return;
      if (escribiendoEnApp()) {
        if ($app.querySelector('#cx-res')) repintarResultados();
        setTimeout(poner, 1000);
        return;
      }
      const y = window.scrollY;
      pintarLista();
      window.scrollTo(0, y);
    };
    poner();
  }

  /* Segmentos por estado: son las cifras de arriba, siempre a la vista; cada una filtra la lista. */
  const SEGMENTOS = [
    ['todos', 'Todos', () => true],
    /* 12-nov (JC): sin lo del fabricante (FT, CE, manual); la regla, control.js › faltaDocPropia. */
    ['faltaDoc', 'Falta doc.', (e) => e.envio !== 'enviada' && !(e.docPropia !== undefined ? e.docPropia : e.docCompleta)],
    ['faltaBalanceo', 'Falta balanceo', (e) => !e.completo && e.envio === 'faltaEnsayo' && (!e.ensayoFalta || e.ensayoFalta.includes('balanceo'))],
    /* 2-dic: la misma cuenta que «pruebas pendientes» del Inicio (control.js › faltaEstanqueidad, por familia), no solo los de ensayo escrito. */
    ['faltaEstanqueidad', 'Falta estanqueidad', (e) => (e.faltaEstanqueidad !== undefined ? e.faltaEstanqueidad : !e.completo && (e.ensayoFalta || []).includes('estanqueidad'))],
    /* Una sola regla: la de shared/commissioning/control.js (papeles + fichas + ensayo). */
    ['completos', 'Completos', (e) => e.completo],
    ['soloDoc', 'Papeles OK', (e) => e.docCompleta && !e.completo],
    /* 22-oct (JC): «puestos en marcha» y «falta ficha», las mismas cuentas que el
       inicio del escritorio (shared/commissioning/control.js · totalesDe). */
    /* 12-nov (JC): lo entregado a la DF cuenta como en marcha (control.js › pmEnMarcha). */
    ['enMarcha', 'En marcha', (e) => e.estadoPM === 'enMarcha' || e.envio === 'enviada'],
    ['listas', 'Listos para enviar', (e) => (e.listaDF !== undefined ? e.listaDF : e.envio === 'lista')],
    ['incidencias', 'Con incidencias', (e) => Boolean(e.conIncidencias)],
    ['faltaFichas', 'Falta ficha', (e) => e.envio === 'faltaFichas'],
    ['faltaEnsayo', 'Falta ensayo', (e) => e.envio === 'faltaEnsayo'],
    ['enviadas', 'Mandados a la DF', (e) => e.envio === 'enviada'],
    ['sinVerificar', 'Instalación sin verificar', (e) => e.envio === 'sinVerificar'],
    ['porConfirmar', 'Por confirmar', (e) => !!e.porConfirmar],
    /* 21-nov (nota 149df34f): validados por la DF y recepcionados por la propiedad (equipo o conjunto). */
    ['validadoDF', 'Validados DF', (e) => ['validado', 'recepcionado', 'noRecepcionado'].includes(faseRdf(e))],
    ['recepcionado', 'Recepcionados', (e) => faseRdf(e) === 'recepcionado'],
  ];
  function marcaRdf(e) {
    const m = lista && lista.marcasDF && lista.marcasDF.porEquipo;
    if (!m || !e) return null;
    for (const id of [e.id, ...((e.unidades || []).map((u) => u.id))]) if (m[id]) return m[id];
    return null;
  }
  function faseRdf(e) { const m = marcaRdf(e); return m ? m.fase : 'sinValidar'; }
  let segmento = 'todos';
  const porPlanta = (a, b) => /^Sin (planta|zona)$/.test(a) - /^Sin (planta|zona)$/.test(b) || a.localeCompare(b, 'es', { numeric: true });

  /* AGRUPAR por planta, por tipo de equipo o por marca (15-oct-2026, JC). El
     tipo sale de la familia de plantillas (PANASONIC_SPLIT → Split): la marca
     va delante y se quita. */
  const TIPOS = {
    SPLIT: 'Split', VRF: 'VRF', CRACS: 'CRAC', FANCOIL: 'Fan coil', UTA: 'UTA', HRU: 'Recuperador (HRU)',
    ROOFTOPS: 'Rooftop', CHILLERS: 'Enfriadora', PUMPS: 'Bomba', GP: 'Grupo de presión',
    VENTILACION: 'Ventilación', PARKING: 'Ventilación parking', PRESURIZACION: 'Presurización',
  };
  const tipoDe = (e) => {
    const f = String(e.familia || '').toUpperCase();
    const resto = f.includes('_') ? f.slice(f.indexOf('_') + 1) : f;
    if (TIPOS[resto]) return TIPOS[resto];
    if (resto) return resto.charAt(0) + resto.slice(1).toLowerCase().replace(/_/g, ' ');
    /* Sin familia: el grupo del equipo o, si no, el prefijo del TAG (UTA-N10-03 → UTA). */
    const pre = (/^([A-Za-z]{2,5})-/.exec(String(e.tag || '')) || [])[1];
    return e.grupo || (pre ? pre.toUpperCase() : 'Sin tipo');
  };
  const AGRUPAR = [
    ['planta', 'Planta', (e) => e.planta || 'Sin planta'],
    /* Por plantas o por zonas, según el dato que haya (28-oct-2026, JC). */
    ['zona', 'Zona', (e) => e.zona || 'Sin zona'],
    ['tipo', 'Tipo', tipoDe],
    ['marca', 'Marca', (e) => e.marca || 'Sin marca'],
  ];
  let agrupar = 'planta';
  try { agrupar = sessionStorage.getItem('cx.agrupar') || 'planta'; } catch { /* sin almacén */ }

  /* Un split (UE + UI) o un VRF (UE + sus UI) es UNA línea: su commissioning
     es conjunto (15-oct-2026, JC). Sin conjuntos (un servidor viejo), por unidades. */
  const porConjuntos = () => Array.isArray(lista.conjuntos);
  const NOMBRE_CLASE = { par: 'Split', sistema: 'VRF' };
  /* Campos sueltos (TAG, sala, código de sala…): la búsqueda por cifras compara cada código por separado (buscador.js). */
  const textosDe = (e) => [...(e.unidades || []).map((u) => u.tag), e.tag, e.nombre, e.local, e.codSala, ...(e.unidades || []).map((u) => u.codSala), e.planta, e.plantaEscrita, e.zona, e.marca, e.modelo, tipoDe(e)];
  function tagsFila(e) {
    const us = e.unidades || [];
    /* El split, UNA vez por su nombre (28-oct-2026, JC: «en lugar de UE y luego
       debajo UI, quiero el nombre del conjunto una vez»). Lo da el servidor
       (shared/commissioning/filaMovil.js) solo si los dos TAG dicen lo mismo:
       si no cuadran, las dos unidades como antes. */
    /* 15-nov (JC): la exterior y la interior, UNA fila con el nombre y «UI+UE» delante; también el VRF de una y una. */
    if (e.nombre && us.length === 2) {
      return `<strong class="cifra" title="${esc(us.map((u) => u.tag).join(' / '))}"><em class="fe-par">UI+UE</em>${esc(e.nombre)}</strong>`;
    }
    if (e.clase === 'par') {
      return `<div class="tags-par">${us.map((u) => `<strong class="cifra"><em>${esc(u.papel)}</em>${esc(u.tag)}</strong>`).join('')}</div>`;
    }
    if (e.clase === 'sistema') {
      const n = us.length - 1;
      return `<div class="tags-par"><strong class="cifra"><em>UE</em>${esc(us[0] ? us[0].tag : e.tag)}</strong><span class="sub">+ ${n} interior${n === 1 ? '' : 'es'}</span></div>`;
    }
    return `<strong class="cifra">${esc(e.tag)}</strong>`;
  }

  /* EL Nº DE SERIE (29-oct-2026, JC: «ponme los números de serie en los
     equipos en Vidaire Cx también»): el de cada unidad, «UE … · UI …»
     (shared/commissioning/filaMovil.js › seriesTexto; lo escribe la ruta,
     que ya lo trae limpio). Sin ninguno, nada. */
  function serieFila(e) {
    return e.serie ? `<div class="sub serie">Nº serie <span class="cifra">${esc(e.serie)}</span></div>` : '';
  }
  /* En la pantalla del equipo, cada unidad en su línea, también la que no lo tiene. */
  function htmlNumSerie(e, cj, puede) {
    const us = cj && cj.unidades && cj.unidades.length > 1 ? cj.unidades : [{ id: e.id, tag: e.tag, numSerie: e.numSerie, seriePlaca: e.seriePlaca, modelo: e.modelo }];
    return `<dl class="num-serie">${us.map((u) => `<dt>Nº serie${us.length > 1 ? ` <em>${esc(u.papel || '')}</em>` : ''}</dt>
      <dd class="${u.numSerie ? 'cifra' : 'aviso'}">${valorSerie(u, puede)}${us.length > 1 ? ` <small>${esc(u.tag)}</small>` : ''}${htmlSeriePlaca(u, puede)}</dd>
      <dt>Modelo</dt><dd class="${u.modelo ? 'cifra' : 'aviso'}">${valorModelo(u, puede)}</dd>`).join('')}</dl>`;
  }
  /* EL MODELO, DEBAJO DEL Nº DE SERIE (16-dic-2026, JC: «debajo del número de serie en cada equipo se ponga el
     modelo que se puede leer también de la placa del equipo en la misma foto»). Lo pone la misma lectura de la
     placa si el equipo no lo tiene (electron/data/lecturaPlaca.js) y se escribe con un toque, igual que el nº. */
  function valorModelo(u, puede) {
    const texto = u.modelo ? esc(u.modelo) : '<span class="sin-serie">Sin modelo</span>';
    if (!puede || !u.id) return texto;
    return `<button type="button" class="enlace serie-boton" data-cx="serie" data-campo="modelo" data-equipo="${esc(u.id)}" data-valor="${esc(u.modelo || '')}" aria-label="Escribir el modelo de ${esc(u.tag || '')}">${texto}</button>`;
  }
  async function guardarModelo(ins) {
    const equipoId = ins.dataset.equipo;
    const modelo = ins.value.replace(/\s+/g, ' ').trim();
    if (ficha && ficha.equipo && ficha.equipo.id === equipoId) ficha.equipo.modelo = modelo || null;
    for (const u of (ficha && ficha.conjunto && ficha.conjunto.unidades) || []) if (u.id === equipoId) u.modelo = modelo || null;
    ins.blur();
    repintarConScroll();
    try {
      const r = await C.postJson('api/equipo/modelo', { equipoId, modelo });
      if (!r.ok) throw new Error(r.error || 'No se ha guardado el modelo.');
      refrescarEnCalma();
    } catch (e) { C.aviso(e.message); }
  }
  /* EL Nº LEÍDO DE LA FOTO DE LA PLACA (29-oct-2026, JC: «si al hacer una foto
     a la placa de ese equipo no hay número de serie, automáticamente se lee de
     la placa y se pone»). La lee el propio teléfono, sin el Mac (JC: «que
     funcione sin mi Mac, autónomamente»): renderer/ocrPlaca.js, nada más subir
     la foto; el motor decide (electron/data/lecturaPlaca.js). Aquí se dice en
     qué va y, si hay duda, se confirma o se descarta con un toque. Las fotos
     que ya estaban subidas se leen con «Leer el nº de la placa». */
  const leyendoPlaca = new Set();
  const puedeLeerPlaca = () => Boolean(window.OCR_PLACA && window.OCR_PLACA.disponible());
  function htmlSeriePlaca(u, puede) {
    const p = u.seriePlaca;
    if (u.id && leyendoPlaca.has(u.id) && !u.numSerie) return '<div class="sub tenue serie-placa">Leyendo el nº de la foto de la placa…</div>';
    if (!p) return '';
    if (p.estado === 'porLeer') {
      const f = (p.fotos || [])[0];
      const boton = puede && u.id && f && puedeLeerPlaca()
        ? ` <button type="button" class="enlace" data-cx="placa-leer" data-equipo="${esc(u.id)}" data-foto="${esc(f.id)}">Leer el nº de la placa</button>` : '';
      return p.antes === 'sinLectura'
        ? `<div class="sub tenue serie-placa">La foto de la placa no se ha podido leer: escríbelo o repite la foto.${boton}</div>`
        : boton ? `<div class="sub tenue serie-placa">${boton.trim()}</div>` : '';
    }
    if (p.estado === 'sinLectura') return '<div class="sub tenue serie-placa">La foto de la placa no se ha podido leer: escríbelo o repite la foto.</div>';
    if (p.estado === 'aplicada' || p.estado === 'confirmada') return '<div class="sub tenue serie-placa">Leído de la foto de la placa</div>';
    if (p.estado !== 'propuesta') return '';
    return `<div class="sub serie-placa">Nº de serie leído de la placa: <strong class="cifra">${esc(p.valor || '')}</strong> — revisar${puede && u.id
      ? ` <button type="button" class="boton" data-cx="placa-confirmar" data-equipo="${esc(u.id)}">Confirmar</button> <button type="button" class="enlace" data-cx="placa-descartar" data-equipo="${esc(u.id)}">Descartar</button>` : ''}</div>`;
  }
  async function responderPlaca(b, accion) {
    b.disabled = true;
    try {
      const r = await C.postJson('api/equipo/placa', { equipoId: b.dataset.equipo, accion, vista: ficha.equipo.id });
      if (!r.ok) throw new Error(r.error || 'No se ha guardado.');
      if (r.equipo && ficha.equipo.id === r.equipo.id) ficha = r;
      repintarConScroll();
      if (fichasEq && ficha) refrescarEquipo(ficha.equipo.id);
    } catch (e) { b.disabled = false; C.aviso(e.message); }
  }
  /* Lo que dice la placa de una unidad (la abierta o una del conjunto). */
  function placaDeUnidad(f, equipoId) {
    if (!f || !f.equipo) return null;
    if (f.equipo.id === equipoId) return { p: f.equipo.seriePlaca, e: f.equipo };
    const u = ((f.conjunto && f.conjunto.unidades) || []).find((y) => y.id === equipoId);
    return u ? { p: u.seriePlaca, e: u } : null;
  }
  /* Nada más subir la foto: si el equipo no tiene nº y la foto puede ser la placa, se lee aquí. */
  function leerPlacaSiToca(f, equipoId, blob) {
    const x = placaDeUnidad(f, equipoId);
    if (!x || !x.p || x.p.estado !== 'porLeer' || x.e.numSerie || !blob) return;
    const fotoId = ((x.p.fotos || [])[0] || {}).id;
    if (fotoId) leerPlaca(equipoId, fotoId, blob).catch(() => {});
  }
  /* Lee la foto en el teléfono (Tesseract) y manda los renglones; sin nada claro, no se inventa nada. */
  async function leerPlaca(equipoId, fotoId, blob = null, boton = null) {
    if (!puedeLeerPlaca() || leyendoPlaca.has(equipoId)) return;
    const vista = ficha ? ficha.equipo.id : equipoId;
    const pintar = () => { if (activa() && ficha && ficha.equipo.id === vista && !hoja) repintarConScroll(); };
    leyendoPlaca.add(equipoId);
    if (boton) boton.disabled = true;
    pintar();
    try {
      const datos = (placaDeUnidad(ficha, equipoId) || {}).e || {};
      let b = blob;
      if (!b) {
        const res = await fetch(`api/equipo/foto?id=${encodeURIComponent(fotoId)}`);
        if (!res.ok) throw new Error('No se ha podido traer la foto.');
        b = await res.blob();
      }
      const { pasadas } = await window.OCR_PLACA.leer(b, { marca: datos.marca || '', modelo: datos.modelo || '' });
      const r = await C.postJson('api/equipo/placa', { equipoId, accion: 'lectura', fotoId, pasadas, vista });
      if (!r.ok) throw new Error(r.error || 'No se ha guardado la lectura.');
      if (ficha && r.equipo && ficha.equipo.id === r.equipo.id) ficha = r;
      if (window.CX_POSICION_PLANO && r.equipo) window.CX_POSICION_PLANO.contexto({ equipoId: r.equipo.id, tag: r.equipo.tag, planta: r.equipo.planta, origen: 'placa' });
      if (r.lectura === 'aplicada' && r.numSerie) C.aviso(`Nº de serie leído de la placa: ${r.numSerie}`);
    } catch (e) {
      if (boton) C.aviso(e.message || 'No se ha podido leer la foto.');
    } finally {
      leyendoPlaca.delete(equipoId);
      pintar();
      if (fichasEq && ficha && ficha.equipo.id === vista) refrescarEquipo(vista);
    }
  }
  /* ESCRIBIR EL Nº DE SERIE DESDE LA FICHA (29-oct-2026, JC: «desde ahí poder
     meter numeros de serie»): el valor (o «Sin nº de serie») se pulsa y sale un
     campo a 16 px (el iPhone no amplía). Se guarda en el equipo y en su toma
     (fichasPM.ponerNumSerie). Sin conexión queda en el móvil
     (`cx.borrador.serie.<equipo>`) y la cola lo manda sola. */
  function valorSerie(u, puede, prefijo = '') {
    const pendiente = AG && u.id ? AG.leer(`serie.${u.id}`) : null;
    const v = pendiente ? pendiente.numSerie : u.numSerie;
    const texto = v ? `${prefijo}${esc(v)}` : '<span class="sin-serie">Sin nº de serie</span>';
    if (!puede || !u.id) return texto;
    return `<button type="button" class="enlace serie-boton" data-cx="serie" data-equipo="${esc(u.id)}" data-valor="${esc(v || '')}" aria-label="Escribir el nº de serie de ${esc(u.tag || '')}">${texto}</button>${pendiente ? ` ${marcaAG('movil')}` : ''}`;
  }
  function abrirSerie(b) {
    const caja = document.createElement('span');
    caja.className = 'serie-edita';
    const rotulo = b.dataset.campo === 'modelo' ? 'Modelo' : 'Nº de serie';
    caja.innerHTML = `<input type="text" class="serie-campo" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="80" placeholder="${rotulo}" value="${esc(b.dataset.valor || '')}" data-equipo="${esc(b.dataset.equipo)}"${b.dataset.campo === 'modelo' ? ' data-campo="modelo"' : ''} aria-label="${rotulo}"><button type="button" class="boton serie-ok" data-cx="serie-guardar">Guardar</button><button type="button" class="enlace serie-no" data-cx="serie-cancelar">Cancelar</button>`;
    b.replaceWith(caja);
    const ins = caja.querySelector('input');
    ins.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); guardarSerie(caja); } else if (ev.key === 'Escape') { ev.preventDefault(); repintarConScroll(); }
    });
    ins.focus();
    try { ins.setSelectionRange(ins.value.length, ins.value.length); } catch { /* nada */ }
  }
  function repintarConScroll() { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
  /* El nº de serie nuevo, ya en lo que la pantalla tiene en memoria (sin esperar a la red). */
  function serieEnPantalla(equipoId, numSerie) {
    if (!ficha) return;
    if (ficha.equipo && ficha.equipo.id === equipoId) ficha.equipo.numSerie = numSerie || null;
    for (const u of (ficha.conjunto && ficha.conjunto.unidades) || []) if (u.id === equipoId) u.numSerie = numSerie || null;
  }
  /* El nº de serie se guarda ligero (1-dic-2026, JC en obra: tras cada número la pantalla se quedaba ~12 s parada y
     no dejaba escribir el de la otra unidad). La ficha entera se pide después, con 3 s sin ninguna casilla abierta. */
  let esperaCalma = null;
  function refrescarEnCalma() {
    clearTimeout(esperaCalma);
    esperaCalma = setTimeout(() => {
      if (!ficha) return;
      if (escribiendoEnApp() || document.querySelector('.serie-campo')) { refrescarEnCalma(); return; }
      refrescarEquipo(ficha.equipo.id);
    }, 3000);
  }
  async function mandarSerie(cuerpo) {
    const r = await C.postJson('api/equipo/serie', { ...cuerpo, ligero: true });
    if (!r.ok) { if (AG) AG.olvidar(`serie.${cuerpo.equipoId}`); throw new Error(r.error || 'No se ha guardado el nº de serie.'); }
    if (AG) AG.olvidar(`serie.${cuerpo.equipoId}`);
    return r;
  }
  async function guardarSerie(caja) {
    const ins = caja.querySelector('input');
    if (ins.dataset.campo === 'modelo') { guardarModelo(ins); return; }
    const equipoId = ins.dataset.equipo;
    const numSerie = ins.value.replace(/\s+/g, ' ').trim();
    const cuerpo = { equipoId, numSerie, volver: ficha ? ficha.equipo.id : equipoId };
    /* Primero en el móvil: si no hay red o se cierra la app, no se pierde. */
    if (AG) AG.guardar(`serie.${equipoId}`, cuerpo);
    serieEnPantalla(equipoId, numSerie);
    ins.blur();
    repintarConScroll();
    try {
      const r = await mandarSerie(cuerpo);
      if (r.ligero) {
        /* Se quita la marca «en el móvil», salvo que ya se esté escribiendo otro número (repintar se lo llevaría). */
        if (activa() && !hoja && !escribiendoEnApp() && !document.querySelector('.serie-campo')) repintarConScroll();
        refrescarEnCalma();
        return;
      }
      if (ficha && r.equipo && ficha.equipo.id === r.equipo.id) ficha = r;
      if (activa() && !hoja) repintarConScroll();
      if (fichasEq && ficha) refrescarEquipo(ficha.equipo.id);
    } catch (e) {
      if (AG && AG.sinRed(e)) { AG.guardar(`serie.${equipoId}`, cuerpo); C.aviso('Sin conexión: el nº de serie queda en el móvil y se mandará solo.'); if (COLA) COLA.masTarde(); repintarConScroll(); } else C.aviso(e.message);
    }
  }
  async function enviarSeriePendiente(clave, b) {
    if (!b || !b.equipoId) { if (AG) AG.olvidar(clave); return true; }
    try {
      const r = await mandarSerie({ equipoId: b.equipoId, numSerie: b.numSerie, volver: b.volver });
      if (r.ligero) { if (ficha && ficha.equipo.id === r.equipoId) { serieEnPantalla(b.equipoId, r.numSerie); refrescarEnCalma(); } return true; }
      if (ficha && r.equipo && ficha.equipo.id === r.equipo.id) {
        ficha = r;
        if (activa() && !hoja && !escribiendoEnApp()) repintarConScroll();
      }
      return true;
    } catch (e) {
      /* Un «no» del servidor (permiso, equipo borrado) ya se ha olvidado; sin red, se reintenta. */
      return !(AG && AG.sinRed(e));
    }
  }

  /* EL NÚMERO DE CADA GRUPO DICE LO HECHO (28-oct-2026, JC: «pon como estaban
     pero el número ese que aparece en el extremo como total lo pones como
     X/total»). La barra es la de siempre (título a la izquierda, número a la
     derecha); el número es «hechos/total». «Hecho» es `e.completo`, la misma
     regla de siempre (papeles + fichas + ensayo, shared/commissioning/control.js)
     que pinta el chip «Completo»: no hay otra. Los hechos van al final del grupo. */
  const hecho = (e) => !!e.completo;
  /* El total del grupo, como los KPI (6-nov-2026, JC): solo los confirmados; los
     por confirmar (de un plano o un pedido) van aparte, «+N». */
  const extraPC = (n) => (n ? ` <small class="tenue" aria-label="${n} por confirmar">+${cifra(n)}</small>` : '');
  /* 12-nov-2026 (JC: «0/30 +36» no se entiende): «30 equipos · 0 entregados» y, en pequeño y gris, «36 por confirmar».
     El nombre de la planta, entero («N20 · Sótano 1») cuando el servidor lo trae del censo (lista.nombresPlanta). */
  const nombrePlanta = (p) => (lista && lista.nombresPlanta && lista.nombresPlanta[p]) || p;
  const entregado = (e) => e.envio === 'enviada';
  /* UNA SOLA CUENTA (12-nov-2026, JC): con el censo (lista.censo.plantas), los equipos y los por confirmar de cada
     PLANTA son los del censo, «Sin planta» incluida, y suman el total de arriba; los que ya tienen ficha en la lista
     van debajo, rotulados «con ficha». Con un filtro o una búsqueda, o sin censo, se cuenta la lista. Al agrupar por
     tipo o marca la cifra es de la lista y se dice: «con ficha». */
  let filtrando = false;
  const plantasCenso = () => (lista && lista.censo && lista.censo.plantas) || null;
  const delCenso = (planta) => { const ps = plantasCenso(); return (ps && !filtrando && ps[planta === 'Sin planta' ? '' : planta]) || null; };
  function cuentaGrupo(fs, planta) {
    const cuentan = fs.filter((e) => !e.porConfirmar);
    const censo = planta ? delCenso(planta) : null;
    const pc = censo ? censo.porConfirmar : fs.length - cuentan.length;
    /* «N equipos · M en marcha» (13-nov): la misma regla que el KPI En marcha (control.js › pmEnMarcha). */
    const ent = cuentan.filter((e) => e.estadoPM === 'enMarcha' || entregado(e) || e.fechaEnvioDF).length;
    const entregados = `${cifra(ent)} en marcha`;
    if (censo) {
      const n = censo.equipos;
      return `<b class="contador">${cifra(n)} ${n === 1 ? 'equipo' : 'equipos'} · ${entregados}<small class="tenue por-confirmar-grupo">${
        [`${cifra(cuentan.length)} con ficha`, pc ? `${cifra(pc)} por confirmar` : ''].filter(Boolean).join(' · ')}</small></b>`;
    }
    const n = cuentan.length;
    const deLista = plantasCenso() && !filtrando ? `${cifra(n)} con ficha` : `${cifra(n)} ${n === 1 ? 'equipo' : 'equipos'}`;
    return `<b class="contador">${deLista} · ${entregados}${
      pc ? `<small class="tenue por-confirmar-grupo">${cifra(pc)} por confirmar</small>` : ''}</b>`;
  }
  /* La planta, arriba (al agrupar por planta): su cifra es la del censo. */
  function cabeceraPlanta(fs, p) { return `<span>${esc(nombrePlanta(p))}</span>${cuentaGrupo(fs, p)}`; }
  /* Un tipo, una marca o una planta DENTRO de un tipo: lo que hay en la lista. */
  function cabeceraGrupo(fs, g) { return `<span>${esc(nombrePlanta(g))}</span>${cuentaGrupo(fs)}`; }
  /* Las plantas del censo con equipos y sin ninguna ficha en la lista: salen también, para que las plantas sumen el total. */
  function plantasSinFicha(grupos) {
    const ps = plantasCenso();
    if (!ps || filtrando) return [];
    return Object.keys(ps).filter((k) => ps[k].equipos > 0).map((k) => k || 'Sin planta').filter((g) => !grupos.includes(g));
  }

  /* LOS KPI DE ARRIBA, COMO LOS DE VIDAIRE OBRAS (28-oct-2026, JC: «mejora la
     tarjeta de resumen… y dale el aspecto de los KPI de Vidaire Obras», los de
     Conflictos del escritorio): cada cifra en su caja clara con el filete de
     color arriba (teal hecho, azul lo que falta, gris neutro), etiqueta en
     mayúsculas, cifra grande tabular, una línea de contexto y, donde cabe, la
     barra fina de avance. Siguen siendo los filtros de la lista (data-cx-seg).
     «X de N con la instalación verificada» deja de ser una frase suelta: es el
     KPI «Verificados», que pulsado enseña los que faltan por verificar. */
  /* Validados DF / Recepcionados (21-nov): aparte y pequeñas, solo si ya hay marcas; las cinco de arriba no cambian. */
  function celdasRdf() {
    const c = lista && lista.marcasDF && lista.marcasDF.cifras;
    if (!c || (!c.validados && !c.noValidados)) return [];
    return [
      { id: 'validadoDF', et: 'Validados DF', n: c.validados, titulo: c.noValidados ? `${c.noValidados} no validados por la DF` : 'Validados por la dirección facultativa' },
      { id: 'recepcionado', et: 'Recepcionados', n: c.recepcionados, titulo: c.noRecepcionados ? `${c.noRecepcionados} no recepcionados` : 'Recepcionados por la propiedad: en mantenimiento' },
    ];
  }
  function kpisCx(t, conj) {
    const total = (conj ? t.conjuntos : t.equipos) || 0;
    const pct = (n) => (total ? Math.round(((n || 0) / total) * 100) : 0);
    /* 12-nov-2026 (JC: «hay que reducir muchos KPIs»): las mismas cinco cifras que el escritorio y, al final,
       las incidencias. Un split o un VRF con sus unidades es UN equipo. Lo demás sigue en los filtros de la lista. */
    /* Las cinco, en este orden y con su nombre entero (12-nov, JC); incidencias y por confirmar, aparte y pequeñas. */
    const celdas = [
      /* «Equipos»: la cifra de control.js › kpiEquipos (la del censo de equipos cuando lo hay), la del escritorio. */
      { id: 'todos', et: 'Equipos', n: conj && t.equiposKpi ? t.equiposKpi : total, tono: 'neutro',
        pie: conj && (t.unidadesKpi || t.unidades) && (t.unidadesKpi || t.unidades) !== (t.equiposKpi || t.conjuntos) ? `${cifra(t.unidadesKpi || t.unidades)} unidades` : 'en la obra' },
      { id: 'enMarcha', et: 'En marcha', n: t.enMarcha || 0, tono: 'bien', barra: pct(t.enMarcha), pie: `${pct(t.enMarcha)} % · con lo entregado` },
      { id: 'faltaDoc', et: 'Falta documentación', n: Math.min(t.faltaDocumentacion || 0, (conj && t.equiposKpi ? t.equiposKpi : total) || t.faltaDocumentacion || 0), tono: 'falta', pie: 'hoja PM o check list' },
      { id: 'listas', et: 'Listos para enviar', n: t.listas || 0, tono: 'neutro', pie: 'a la DF' },
      { id: 'enviadas', et: 'Entregados a la DF', n: t.enviadas || 0, tono: 'bien', barra: pct(t.enviadas), pie: '' },
    ];
    /* Los que salen de planos o pedidos sin nada que diga que existen: no cuentan arriba; aquí se ven y se miden.
       La cifra, la del censo de equipos cuando el servidor la trae (lista.censo), que ya ha cruzado planos y pedidos. */
    const nPC = lista.censo && lista.censo.porConfirmar !== undefined ? lista.censo.porConfirmar : lista.porConfirmar;
    const aparte = [
      t.conIncidencias !== undefined ? { id: 'incidencias', et: 'Incidencias', n: t.conIncidencias || 0, titulo: 'Equipos con datos que no cuadran' } : null,
      nPC ? { id: 'porConfirmar', et: 'Por confirmar', n: nPC, titulo: 'De planos o pedidos; no cuentan arriba' } : null,
      ...celdasRdf(),
    ].filter(Boolean);
    return `<div class="kpis-cx kpis-cx-cinco" role="tablist" aria-label="Resumen del commissioning">${celdas.map((c) => {
      const tono = c.tono === 'falta' && !c.n ? 'bien' : c.tono;
      const activa = segmento === c.id;
      return `<button role="tab" data-cx-seg="${c.id}" aria-selected="${activa}" class="kpi-cx ${tono}${activa ? ' activa' : ''}"${c.titulo ? ` title="${esc(c.titulo)}"` : ''}>
        <span class="et">${esc(c.et)}</span><b class="cifra">${cifra(c.n)}</b>
        ${c.barra !== undefined ? `<i class="barra" aria-hidden="true"><i style="width:${c.barra}%"></i></i>` : ''}
        <span class="pie">${c.pie}</span><span class="ir" aria-hidden="true">›</span></button>`;
    }).join('')}</div>${aparte.length ? `<p class="kpis-cx-aparte">${aparte.map((c) => `<button type="button" data-cx-seg="${c.id}" class="${segmento === c.id ? 'activa' : ''}" aria-pressed="${segmento === c.id}" title="${esc(c.titulo)}">${esc(c.et)} <b>${cifra(c.n)}</b></button>`).join('')}</p>` : ''}`;
  }

  /* LA COPIA DEL MÓVIL, DICHA (6-nov-2026, JC con «Sin conexión»: las familias
     no cuadraban con lo de la oficina). Si la última vuelta con la nube no
     acabó, las cifras son las que el teléfono tenía: se dice encima y desde
     cuándo, para que nadie las tome por las de la oficina. */
  function notaCopiaMovil() {
    const s = typeof window !== 'undefined' && window.cxObra && window.cxObra.sync && window.cxObra.sync.activa ? window.cxObra.sync : null;
    if (!s || typeof s.estado !== 'function') return '';
    const e = s.estado() || {};
    if (e.estado !== 'sin-red' && e.estado !== 'error') return '';
    const d = e.ultimaBajada ? new Date(e.ultimaBajada) : null;
    const cuando = d && !Number.isNaN(d.getTime())
      ? ` (última vez al día: ${new Date().toDateString() === d.toDateString() ? 'hoy' : d.toLocaleDateString('es-ES')} a las ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })})`
      : '';
    const porque = e.estado === 'sin-red' ? (e.lenta ? 'La nube no contesta a tiempo' : 'Sin conexión') : 'No se ha podido hablar con la oficina';
    return `<p class="nota aviso" data-cx-copia>${porque}: cifras de la copia de este móvil${esc(cuando)}; pueden no ser las de la oficina.</p>`;
  }

  /* Bajo los KPI ya no va «544 conjuntos con 778 unidades: … van en una línea
     con su exterior» (28-oct-2026, JC: «ese texto fuera»); la de la instalación
     verificada se queda, que lleva el enlace «Ver cuáles». */
  function pintarLista() {
    /* La ficha del equipo escondía el selector de arriba: vuelve. */
    const seg = document.getElementById('segmentos');
    if (seg) seg.hidden = seg.children.length < 2;
    if (!window.BUSCAR_CX || !window.CX_PLANO_EQUIPOS) { $app.innerHTML = htmlLista(); return; }
    /* «Lista»: la misma cabecera (franja, buscador y conmutador) y debajo la lista completa agrupada. */
    if (listaCompleta) { $app.innerHTML = `${notaCopiaMovil()}${cabeceraCx()}${htmlLista(false, true)}`; return; }
    pintarCx();
  }

  /* ═══ LA PANTALLA CX (13-nov-2026, JC): «un buscador y los planos interactivos».
     Arriba una franja fina de recuento y el buscador (TAG, tipo, sala, planta, conjunto); debajo, el plano de la planta con su
     desplegable. Tocar un resultado lleva a su planta y marca el bloque; tocar un bloque abre su hoja (estanqueidad, PM,
     documentos, fotos) y desde ella, la ficha. La lista completa (agrupar) va en «Lista» del conmutador. */
  function pasaSegmento() {
    const [, , pasaSeg] = SEGMENTOS.find(([id]) => id === segmento) || SEGMENTOS[0];
    return segmento === 'todos' || segmento === 'porConfirmar' ? pasaSeg : (e) => !e.porConfirmar && pasaSeg(e);
  }
  let resPlegados = false; /* tocado un resultado, la lista se pliega para dejar el plano a la vista */
  function resultadosHtml() {
    const q = filtro.trim();
    if (!q && segmento === 'todos') return ''; /* sin buscar, nada entre el buscador y el plano (13-nov, JC: menos filas) */
    const r = window.BUSCAR_CX.buscar((porConjuntos() ? lista.conjuntos : lista.equipos) || [], q, window.BUSCADOR_MOVIL.coincide, textosDe, { pasa: pasaSegmento() });
    if (!r.total) return '<p class="nota cx-ayuda">Ningún equipo con eso.</p>';
    if (resPlegados) return `<p class="nota cx-cuenta"><button class="enlace" data-cx-ver-res>Ver los ${cifra(r.total)} resultado${r.total === 1 ? '' : 's'}</button></p>`;
    const filas = r.filas.map((f) => `<li class="li-eq"><button class="fila-ios fila-eq" data-cx-res="${esc(f.id)}" data-ids="${esc(f.ids.join(','))}">
          <span class="fe-tag"><strong class="cifra">${esc(f.tags.join(' / ') || '—')}</strong></span>
          <span class="fe-sala">${esc([f.porConfirmar ? 'Por confirmar' : null, f.planta && f.sala !== f.planta ? f.planta.split(' · ')[0] : null, f.sala].filter(Boolean).join(' · '))}</span>
          <i class="fe-punto ${f.tono}" role="img" aria-label="${esc(f.estado)}" title="${esc(f.estado)}"></i>
          <span class="fe-n">${esc(f.estado)}</span><span class="fe-ir" aria-hidden="true">›</span></button></li>`).join('');
    return `<p class="nota cx-cuenta">${cifra(r.total)} equipo${r.total === 1 ? '' : 's'}${r.total > r.filas.length ? ` · se ven los ${r.filas.length} primeros` : ''}</p><ul class="lista-ios cx-res">${filas}</ul>`;
  }
  function repintarResultados() {
    const res = $app.querySelector('#cx-res');
    if (res) res.innerHTML = resultadosHtml();
    for (const b of $app.querySelectorAll('.cx-franja [data-cx-seg]')) { const a = b.dataset.cxSeg === segmento; b.classList.toggle('activa', a); b.setAttribute('aria-pressed', String(a)); }
    const chip = $app.querySelector('.cx-filtro');
    if (chip) chip.hidden = segmento === 'todos' || ['todos', 'enMarcha', 'faltaDoc', 'incidencias'].includes(segmento);
  }
  /* CABECERA DE CX (13-nov-2026, JC): fuera los enlaces «Lista completa de equipos» y «Plano completo»; bajo la franja de
     recuento, en la MISMA fila que el buscador, un conmutador «Plano | Lista». Plano es lo de entrada; el buscador vale en las dos. */
  function cabeceraCx() {
    const conj = porConjuntos();
    const t = conj ? { ...(lista.totales || {}), ...(lista.totalesConjuntos || {}) } : (lista.totales || {});
    const fr = window.BUSCAR_CX.franja(t);
    const nom = (SEGMENTOS.find(([id]) => id === segmento) || [])[1] || '';
    const vista = (id, et) => `<button type="button" data-cx="vista-${id}" aria-pressed="${(id === 'lista') === listaCompleta}" class="${(id === 'lista') === listaCompleta ? 'activa' : ''}">${et}</button>`;
    /* 1-dic (JC en obra: «agobia tanta cosa»): en el Plano, sin la franja de cifras; el plano manda. Las cifras, en «Lista». */
    return `${listaCompleta ? `<p class="cx-franja">${fr.map((c) => `<button type="button" data-cx-seg="${c.id}" aria-pressed="${segmento === c.id}" class="${segmento === c.id ? 'activa' : ''}">${esc(c.et)} <b>${cifra(c.n)}</b></button>`).join('')}<button type="button" class="cx-filtro" data-cx-seg="${esc(segmento)}" hidden>${esc(nom)} ×</button></p>` : ''}
      <div class="cx-busca-fila">${window.BUSCADOR_MOVIL.campo({ placeholder: 'TAG, tipo o sala', valor: filtro, atributo: 'data-cx-buscar' })}<div class="cx-vista" role="group" aria-label="Vista">${vista('plano', 'Plano')}${vista('lista', 'Lista')}</div></div>`;
  }
  function pintarCx(op = {}) {
    $app.innerHTML = `${notaCopiaMovil()}${cabeceraCx()}
      <div id="cx-res" aria-live="polite"></div>
      <div id="cx-plano" class="cx-plano"></div>`;
    repintarResultados();
    window.CX_PLANO_EQUIPOS.montar($app.querySelector('#cx-plano'), op);
  }
  /* Un resultado: el plano va a su planta y marca el bloque; si el plano no lo conoce, se abre su ficha. */
  async function irAResultado(id, ids) {
    const ok = window.CX_PLANO_EQUIPOS && await window.CX_PLANO_EQUIPOS.ir(id, ids);
    if (ok) { resPlegados = true; repintarResultados(); const c = $app.querySelector('#cx-plano'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    C.aviso('Ese equipo no está colocado en el plano: se abre su ficha.');
    abrir(id);
  }
  /* IPAD EN DOS PANELES (13-nov-2026, JC): a partir de 820 px, con una ficha abierta la lista sigue a la izquierda. */
  const dosPaneles = () => Boolean(window.matchMedia && window.matchMedia('(min-width: 820px)').matches);
  const repintarLista = () => { if (ficha && !hoja && dosPaneles()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); } else pintarLista(); };
  let ultimoAbiertoLateral = null;
  function htmlLista(lateral = false, bajoCabecera = false) {
    const conj = porConjuntos();
    const t = conj ? { ...(lista.totales || {}), ...(lista.totalesConjuntos || {}) } : (lista.totales || {});
    const q = filtro.trim().toLowerCase();
    const todos = (conj ? lista.conjuntos : lista.equipos) || [];
    const [, , pasaSeg] = SEGMENTOS.find(([id]) => id === segmento) || SEGMENTOS[0];
    /* Cada KPI filtra solo los confirmados, que son los que cuenta; «Todos» y «Por confirmar» enseñan los suyos. */
    const pasa = segmento === 'todos' || segmento === 'porConfirmar' ? pasaSeg : (e) => !e.porConfirmar && pasaSeg(e);
    /* Los hechos, al final de su grupo (orden estable: lo demás no se mueve). */
    const equipos = todos.filter(pasa).filter((e) => !q || window.BUSCADOR_MOVIL.coincide(q, textosDe(e)))
      .sort((a, b) => hecho(a) - hecho(b));
    /* Zona solo se ofrece si algún equipo la tiene; si ninguno trae planta pero
       sí zona, se agrupa por zona (y los desplegables por tipo, también). */
    const hayPlanta = todos.some((e) => e.planta);
    const hayZona = todos.some((e) => e.zona);
    const opciones = AGRUPAR.filter(([id]) => id !== 'zona' || hayZona);
    let modo = opciones.some(([id]) => id === agrupar) ? agrupar : 'planta';
    if (modo === 'planta' && !hayPlanta && hayZona) modo = 'zona';
    const [, , grupoDe] = AGRUPAR.find(([id]) => id === modo) || AGRUPAR[0];
    const sin = (g) => g.startsWith('Sin ');
    filtrando = Boolean(q) || segmento !== 'todos';
    const vacias = modo === 'planta' ? plantasSinFicha([...new Set(equipos.map(grupoDe))]) : [];
    const grupos = [...new Set([...equipos.map(grupoDe), ...vacias])].sort(modo === 'planta' || modo === 'zona' ? porPlanta
      : (a, b) => sin(a) - sin(b) || a.localeCompare(b, 'es', { numeric: true }));
    const subPor = !hayPlanta && hayZona ? 'zona' : 'planta';
    const abierto = lateral && ficha ? ficha.equipo.id : null;
    /* La ficha abierta, a la vista: su grupo (y su subgrupo) se abren y llegan hasta su fila. */
    if (abierto && ultimoAbiertoLateral !== abierto) {
      ultimoAbiertoLateral = abierto;
      const mio = equipos.find((e) => e.id === abierto || (e.unidades || []).some((u) => u.id === abierto));
      if (mio) {
        const g = grupoDe(mio);
        const sub = modo === 'planta' || modo === 'zona' ? '' : (subPor === 'zona' ? mio.zona || 'Sin zona' : mio.planta || 'Sin planta');
        const mismos = equipos.filter((e) => grupoDe(e) === g && (!sub || (subPor === 'zona' ? e.zona || 'Sin zona' : e.planta || 'Sin planta') === sub));
        const pos = mismos.indexOf(mio) + 1;
        C.abrirGrupoLista(`cx-equipos-${modo}`, g, pos);
        if (sub) C.abrirGrupoLista(`cx-equipos-${modo}`, `${g}\u0001${sub}`, pos);
      }
    }
    return `
      ${lateral || bajoCabecera ? '' : notaCopiaMovil()}
      ${lateral || bajoCabecera ? '' : kpisCx(t, conj)}
      ${bajoCabecera ? '' : window.BUSCADOR_MOVIL.campo({ placeholder: 'Buscar TAG, sala, planta, tipo o marca', valor: filtro, atributo: 'data-cx-buscar' })}
      <div class="agrupar" role="group" aria-label="Agrupar por"><span>Agrupar por</span>${opciones
        .map(([id, texto]) => `<button data-cx-agrupar="${id}" aria-pressed="${modo === id}" class="${modo === id ? 'activa' : ''}">${texto}</button>`).join('')}</div>
${window.CX_PLANO_EQUIPOS && !lateral && !bajoCabecera ? '<button class="enlace" data-cx="plano-equipos">Ver los equipos en el plano</button>' : ''}
      <div class="cx-densa">      ${equipos.length || vacias.length ? C.listaAgrupada(`cx-equipos-${modo}`, equipos, {
        grupo: grupoDe, orden: grupos, buscando: !!q, repintar: repintarLista, cabecera: modo === 'planta' ? cabeceraPlanta : cabeceraGrupo,
        gruposVacios: vacias, vacio: () => '<p class="nota grupo-vacio">Ningún equipo de esta planta tiene ficha todavía.</p>',
        /* «Por plantas pero en los desplegables de los equipos» (JC, 28-oct): al agrupar por tipo o marca, cada grupo sale por planta. */
        ...(modo === 'planta' || modo === 'zona' ? {} : { subgrupo: subPor === 'zona' ? (e) => e.zona || 'Sin zona' : (e) => e.planta || 'Sin planta', subOrden: porPlanta, subCabecera: cabeceraGrupo }),
        fila: (e) => {
        /* UNA FILA DE 44 px, sin tarjeta (13-nov, JC): TAG · sala · punto de estado · x/y fichas · ›. */
        const hecho = e.completo || entregado(e);
        const mal = Boolean(e.bloqueadoPor) || e.conIncidencias;
        const estado = e.bloqueadoPor ? 'Bloqueado' : mal ? 'Con incidencia' : hecho ? 'Listo' : (e.estadoPM === 'enMarcha' ? 'En marcha' : 'Pendiente');
        const tono = e.bloqueadoPor ? 'mal' : e.conIncidencias ? 'aviso' : hecho || e.estadoPM === 'enMarcha' ? 'bien' : 'neutra';
        const sala = [e.porConfirmar ? 'Por confirmar' : null, String(e.local || e.planta || '').split(' · ')[0]].filter(Boolean).join(' · ');
        const fi = e.fichas ? `${e.fichas.hechas}/${e.fichas.total} fichas` : '';
        return `
        <li class="li-eq${e.franja ? ` franja-${e.franja}` : ''}${abierto && (e.id === abierto || (e.unidades || []).some((u) => u.id === abierto)) ? ' abierto' : ''}"><button class="fila-ios fila-eq" data-cx="equipo" data-id="${esc(e.id)}">
          <span class="fe-tag">${tagsFila(e)}</span>
          <span class="fe-sala">${esc(sala)}${marcaRdf(e) && window.RECEPCION_DF ? ` ${window.RECEPCION_DF.pastilla(marcaRdf(e).fase)}` : ''}</span>
          <i class="fe-punto ${tono}" role="img" aria-label="${esc(estado)}" title="${esc(estado)}"></i>
          <span class="fe-n cifra">${esc(fi)}</span>
          <span class="fe-ir" aria-hidden="true">›</span>
        </button></li>`; } }) : `<p class="vacio">${q || segmento !== 'todos' ? 'Ningún equipo con ese filtro.' : 'Esta obra no tiene equipos dados de alta.'}</p>`}</div>`;
  }

  /* ═══════════════════════════════════ 2. La ficha */

  /* Vuelta al plano de equipos tal y como se dejó (planoEquipos.js guarda la vista). */
  function volverAlPlano() {
    origenPlano = false; directoPlano = false; hojaDirecta = false;
    ficha = null; hoja = null; fichasEq = null; pilaEquipos = [];
    document.body.classList.remove('sin-scroll');
    if (!window.CX_PLANO_EQUIPOS) cargarLista();
    else if (planoCompleto || !window.BUSCAR_CX) window.CX_PLANO_EQUIPOS.volver($app);
    else pintarCx({ volver: true });
  }

  /*
   * IR DESDE EL PLANO A LO QUE EL EQUIPO NECESITA (29-oct, JC). El plano dice
   * qué botones salen (shared/commissioning/planoEquipos.js, con las reglas de
   * siempre); aquí cada uno abre la pantalla que ya existía, sin formularios
   * nuevos: «datos» (la toma de datos de las fichas, con lo que falta a la
   * vista), «checklist» y «estanqueidad» (su hoja), «balanceo» (como el botón
   * del equipo) y «equipo» (la ficha completa).
   */
  async function irA(id, accion) {
    origenPlano = true; directoPlano = accion !== 'equipo'; hojaDirecta = false;
    ficha = null; fichasEq = null;
    await abrir(id);
    if (!ficha || ficha.equipo.id !== id || accion === 'equipo') return;
    await cargarFichas(id);
    if (!ficha || ficha.equipo.id !== id) return;
    const fs = (fichasEq && fichasEq.fichas) || [];
    const buscar = (clases) => fs.findIndex((x) => clases.includes(x.clase) && !x.conservada && x.plantilla);
    if (accion === 'balanceo') {
      const i = hojaUnicaBalanceo();
      if (i >= 0) { balDirecto = true; hojaDirecta = true; abrirHoja(i); return; }
      pestanaEq = 'balanceo'; pintarFicha(); window.scrollTo(0, 0);
    } else if (accion === 'checklist' || accion === 'estanqueidad') {
      const i = buscar(accion === 'checklist' ? ['checklist'] : ['estanqRefrigerante', 'estanqAgua']);
      if (i >= 0) { hojaDirecta = true; abrirHoja(i); return; }
      C.aviso(accion === 'checklist' ? 'Este equipo aún no tiene el checklist.' : 'Este equipo aún no tiene la ficha de estanqueidad.');
    } else if (accion === 'datos') {
      document.body.classList.remove('sin-scroll');
      pestanaEq = 'fichas'; pintarFicha(); window.scrollTo(0, 0);
      await cargarTomas(id);
      /* Al primer dato que falta. */
      setTimeout(() => {
        const campos = [...document.querySelectorAll('#toma-datos input, #toma-datos select, #toma-datos textarea')];
        const vacio = campos.find((c) => c.type !== 'hidden' && c.type !== 'checkbox' && !c.disabled && !String(c.value || '').trim());
        if (vacio) vacio.scrollIntoView({ block: 'center' });
      }, 120);
    }
  }
  window.CX_COMMISSIONING_IR = (id, accion) => irA(id, accion);
  /* 23-nov: volver de «Documentación» a la pestaña Documentos del equipo desde el que se abrió. */
  window.CX_COMMISSIONING_DOCS = async (id) => {
    origenPlano = false; directoPlano = false; hojaDirecta = false; ficha = null; fichasEq = null;
    await abrir(id);
    if (!ficha || ficha.equipo.id !== id) return;
    pestFicha = 'docs';
    pintarFicha();
    window.scrollTo(0, 0);
  };

  async function abrir(id, { quieto = false } = {}) {
    /* quieto: se repinta el mismo equipo (llegó algo de la oficina) sin moverse de donde estaba. */
    const y = window.scrollY;
    /* Al pulsar, ya mismo el TAG y su modelo de la lista (16-nov-2026, JC: «Ficha completa
       tarda muchísimo»); el resto, en cuanto llega. */
    if (!quieto) {
      const fl = lista && (lista.equipos || []).find((x) => x.id === id);
      const sub = fl ? [fl.planta, [fl.marca, fl.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : '';
      $app.innerHTML = `${fl ? tagFijo(fl.tag, sub, 'cargando-equipo') : ''}<p class="cargando">Cargando el equipo…</p>`;
    }
    try {
      /* Ligero (16-nov-2026, JC: «Ficha completa tarda muchísimo»): la ficha sale ya
         y el plano del equipo llega detrás (cargarPlanoEq). */
      const r = conservarPlano(await C.pedir(`api/equipo?id=${encodeURIComponent(id)}&ligero=1`));
      if (!r.ok) throw new Error(r.error);
      /*
       * EL REPINTADO EN SILENCIO NO CIERRA UNA HOJA (JC, 28-oct). Tras guardar la
       * toma de datos de un split, la nube trae algo, se repinta el equipo en
       * silencio y, si mientras se esperaba la respuesta se había abierto el
       * checklist, aquí se anulaba la hoja: lo marcado se perdía sin aviso y la
       * pantalla del equipo decía «Todo guardado». Con una hoja abierta (o
       * abriéndose) solo se refresca el equipo de fondo; la hoja sigue.
       */
      if (quieto && (hoja || abriendoHoja)) {
        if (ficha && ficha.equipo.id === r.equipo.id) ficha = r;
        return;
      }
      if (!ficha || ficha.equipo.id !== r.equipo.id) { pestanaEq = 'equipo'; pestFicha = 'pruebas'; circuitoBal = 'impulsion'; balDirecto = false; firmando = firmaAMedias(r.equipo.id); }
      ficha = r;
      hoja = null;
      fichasEq = null;
      /* 18-nov (JC; paso del Gestor): abrir un equipo dice dónde estás en el plano (renderer/movil/posicionPlanoCapa.js). */
      if (!quieto && window.CX_POSICION_PLANO) window.CX_POSICION_PLANO.contexto({ equipoId: r.equipo.id, tag: r.equipo.tag, planta: r.equipo.planta, origen: 'ficha' });
      /* Lo leído antes puede haber cambiado (llegó algo de la oficina): se vuelve
         a pedir. Lo tecleado y sin guardar se queda. */
      for (const [k, t] of tomas) if (!t.cambiada) tomas.delete(k);
      pintarFicha();
      window.scrollTo(0, quieto ? y : 0);
      /* Primero las fichas (para tomar datos); el plano, detrás: el servidor del móvil atiende de una en una. */
      cargarFichas(id).finally(() => { if (r.planoPendiente) cargarPlanoEq(id); });
      if (!quieto) incEq = null;
      cargarIncidenciasEq(r);
    } catch (e) { C.aviso(e.message); cargarLista(); }
  }

  /*
   * EL PLANO DEL EQUIPO, DETRÁS DE LA FICHA (16-nov-2026, JC: «Ficha completa tarda
   * muchísimo»). Era lo más lento de api/equipo: llega aparte por
   * api/equipo/localizacion. Al repintar el mismo equipo se queda el que ya había.
   */
  const CAMPOS_PLANO = ['localizacion', 'planoEquipo', 'localizacionPorConfirmar'];
  function conservarPlano(r) {
    if (r && r.ok && r.planoPendiente && ficha && r.equipo && ficha.equipo.id === r.equipo.id && !ficha.planoPendiente) {
      for (const k of CAMPOS_PLANO) r[k] = ficha[k];
      delete r.planoPendiente;
    }
    return r;
  }
  async function cargarPlanoEq(id) {
    let r = null;
    try { r = await C.pedir(`api/equipo/localizacion?id=${encodeURIComponent(id)}`); } catch { r = null; }
    if (!ficha || ficha.equipo.id !== id || !ficha.planoPendiente) return;
    if (r && r.ok) for (const k of CAMPOS_PLANO) ficha[k] = r[k];
    delete ficha.planoPendiente;
    if (!activa()) return;
    if (!hoja && !abriendoHoja && !firmando && !escribiendoEnApp()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); return; }
    /* Con una hoja abierta o escribiendo: solo el hueco del plano, sin tocar lo demás. */
    for (const el of $app.querySelectorAll('.plano-equipo-pendiente')) {
      const t = document.createElement('div');
      t.innerHTML = htmlPlanoEquipo(ficha, el.dataset.plegado === '1');
      el.replaceWith(...t.childNodes);
    }
    C.cargarImagenes($app);
  }

  /* El equipo otra vez del servidor, sin tocar lo demás (fichas, tomas, pestaña). */
  async function refrescarEquipo(id) {
    try {
      const r = await C.pedir(`api/equipo?id=${encodeURIComponent(id)}`);
      if (!r.ok || !ficha || ficha.equipo.id !== id) return;
      ficha = r;
      if (activa() && !hoja && !abriendoHoja && !firmando && !escribiendoEnApp()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    } catch { /* sin red: se queda lo que había y las fotos de la cola */ }
  }

  async function cargarFichas(id) {
    try {
      const r = await C.pedir(`api/fichas?equipo=${encodeURIComponent(id)}`);
      if (!r.ok) throw new Error(r.error);
      fichasEq = r;
    } catch (e) { fichasEq = { ok: false, error: e.message, fichas: [] }; }
    if (activa() && ficha && !hoja && !firmando && ficha.equipo.id === id && !escribiendoEnApp()) {
      const y = window.scrollY;
      pintarFicha();
      window.scrollTo(0, y);
    }
    cargarTomas(id);
  }

  function totalCircuito(c, nombre, tol) {
    if (!c) return '';
    const rev = c.aRevisar || 0;
    /* Todas las bocas «a revisar» (30-oct, HUB 02A: 44 de 45): no hay suma de
       bocas que juzgar, pero sí bocas que medir y el proyecto del equipo. */
    if (c.estado === 'sinPuntos' && !rev) return '';
    /* El total contra lo mismo que la hoja de balanceo (el resumen lo dice). */
    const diseno = c.disenoReferencia ?? c.disenoPuntos ?? c.disenoEquipo ?? null;
    const p = c.desviacion === null || c.desviacion === undefined ? null : pct(c.suma, diseno);
    const clase = (c.estado === 'ok' || c.estado === 'dentro') ? 'bien' : c.estado === 'alto' ? 'alto' : c.estado === 'bajo' ? 'mal' : 'neutra';
    /* Con bocas por medir no hay juicio del total (puede faltar caudal), salvo por arriba: si lo medido ya pasa
       el proyecto más su tolerancia, va morado aunque falten bocas (25-oct, JC: el total medido en color). */
    const tolT = tol && tol.total ? tol.total : 0.1;
    const yaPasa = c.estado === 'incompleto' && diseno && c.suma !== null && c.suma !== undefined && c.suma > diseno * (1 + tolT);
    const claseTotal = yaPasa ? 'alto' : clase;
    /* Con bocas «a revisar», la suma de las atribuidas es solo un trozo: el
       proyecto que se enseña es el del equipo y la suma va debajo, dicha. */
    const proyecto = rev && c.disenoEquipo !== null && c.disenoEquipo !== undefined ? c.disenoEquipo : diseno;
    const todas = (c.puntos || 0) + rev;
    return `<div class="total-circuito ${claseTotal}">
      <div class="fila-principal"><strong>${esc(nombre)}</strong><span class="chip ${claseTotal}">${p === null ? (todas ? `${c.medidos || 0}/${todas} medidas` : 'Sin bocas') : `${p} %`}</span></div>
      <div class="cifras-total">
        <div><span>Medido</span><b>${cifra(c.suma)}</b><em>m³/h</em></div>
        <div><span>${rev && proyecto === c.disenoEquipo ? 'Proyecto equipo' : 'Proyecto'}</span><b>${cifra(proyecto)}</b><em>m³/h</em></div>
        <div><span>Bocas</span><b>${cifra(c.medidos || 0)}/${cifra(todas)}</b></div>
      </div>
      ${rev ? `<div class="sub"><span class="marca-revisar">${rev} a revisar</span> fuera de la suma${c.disenoRevisar ? ` (${cifra(c.disenoRevisar)} m³/h de proyecto)` : ''}: no se pueden atribuir al equipo con seguridad. Suma de las atribuidas: ${cifra(c.disenoPuntos)} m³/h en ${c.puntos || 0}.</div>` : ''}
      ${c.faltan ? `<div class="sub">Faltan ${c.faltan} boca${c.faltan === 1 ? '' : 's'} atribuida${c.faltan === 1 ? '' : 's'} por medir.</div>` : ''}
      ${c.puntos && c.sinTemperaturas ? `<div class="sub">completas ${c.completas || 0}/${c.puntos} (caudal)</div>`
        : c.puntos ? `<div class="sub">Tª frío ${c.tFrio || 0}/${c.puntos} · Tª calor ${c.tCalor || 0}/${c.puntos} · completas ${c.completas || 0}/${c.puntos} (caudal y las dos Tª)</div>` : ''}
    </div>`;
  }

  /*
   * LA MEDICIÓN EN EL CONDUCTO PRINCIPAL (30-oct-2026, JC): sección (ancho ×
   * alto o Ø, mm), la velocidad de varios puntos (m/s) y Q = S × v̄ × 3600; o
   * el caudal que da el anemómetro, que manda. Es el caudal medido del equipo
   * de la hoja de balanceo (el mismo que lee la ficha de puesta en marcha).
   */
  /* Ventilador o extractor (24-nov-2026, JC): sin Tª frío ni calor. Lo decide el
     motor (shared/commissioning/balanceo.js › sinTemperaturas) y llega en el equipo. */
  function sinTemperaturasF(f) {
    return Boolean(f && ((f.equipo && f.equipo.sinTemperaturas) || f.sinTemperaturas));
  }

  function htmlConducto(f, red, nombre, puede) {
    const c = f.conducto && f.conducto[red];
    if (!c) return '';
    const dis = puede ? '' : 'disabled';
    const v = (x, d = 0) => (x === null || x === undefined ? '' : comaD(x, d));
    const circ = c.forma === 'circ';
    const apuntado = c.origen === 'apuntado';
    const campo = (k, rot, val, d = 0) => `<label>${rot}<input inputmode="decimal" ${k[0] === 't' ? 'data-menos' : ''} autocomplete="off" ${dis} data-cond="${k}" value="${v(val, d)}" aria-label="${esc(nombre)}: ${esc(rot)}"></label>`;
    return `<div class="conducto-principal" data-conducto="${red}">
      <div class="fila-principal"><strong>Conducto principal · ${esc(nombre)}</strong>
        ${c.etiquetas && c.etiquetas.length ? c.etiquetas.map((e) => `<span class="marca-revisar">${esc(e)}</span>`).join('') : ''}</div>
      <div class="segmentado" role="tablist" aria-label="Sección">${[['rect', 'Rectangular'], ['circ', 'Circular']].map(([id, n]) => `<button type="button" ${dis} data-cx="conducto-forma" data-red="${red}" data-forma="${id}" class="${(circ ? 'circ' : 'rect') === id ? 'activa' : ''}" aria-selected="${(circ ? 'circ' : 'rect') === id}">${n}</button>`).join('')}</div>
      <div class="campos-conducto">
        ${circ ? campo('diametro', 'Ø (mm)', c.diametro) : `${campo('ancho', 'Ancho (mm)', c.ancho)}${campo('alto', 'Alto (mm)', c.alto)}`}
        ${campo('velocidades', 'Velocidades (m/s, separadas por espacios)', null)}
        ${campo('caudal', 'Q del aparato (m³/h, manda)', apuntado ? c.caudalMedido : null)}
        ${sinTemperaturasF(f) ? '' : `${campo('tFrio', 'Tª frío (°C)', c.tFrio, 1)}${campo('tCalor', 'Tª calor (°C)', c.tCalor, 1)}`}
      </div>
      ${c.velocidades && c.velocidades.length ? `<div class="sub">Puntos: ${c.velocidades.map((x) => comaD(x, 1)).join(' · ')} → v̄ ${v(c.velocidad, 2)} m/s</div>` : ''}
      <div class="cifras-total">
        <div><span>S × v̄ × 3600</span><b>${cifra(c.caudal)}</b><em>m³/h</em></div>
        <div><span>Medido equipo</span><b>${cifra(c.caudalMedido)}</b><em>${c.origen === 'seccion' ? 'bruto, sin factor' : apuntado ? 'del aparato' : 'm³/h'}</em></div>
        <div><span>Nominal</span><b>${cifra(c.nominal)}</b><em>${c.origenNominal === 'fabrica' ? 'ficha técnica' : c.origenNominal === 'proyecto' ? 'proyecto' : 'sin dato'}</em></div>
        <div><span>Bocas (proyecto)</span><b>${cifra(c.sumaBocas)}</b><em>${c.veces ? `× ${comaD(c.veces, 1)}` : 'm³/h'}</em></div>
      </div>
      ${(c.avisos || []).map((a) => `<p class="nota ${a.gravedad === 'info' ? '' : 'aviso'}">${esc(a.texto)}</p>`).join('')}
      ${c.fecha || c.autor ? `<div class="sub">${esc([c.fecha, c.autor].filter(Boolean).join(' · '))}</div>` : ''}
      ${puede ? `<button type="button" class="boton secundario" data-cx="conducto-guardar" data-red="${red}">Guardar conducto principal</button>` : ''}
    </div>`;
  }

  /* Lo tecleado en la caja del conducto, como lo manda «Guardar conducto principal». */
  function cuerpoConducto(caja) {
    const cuerpo = {};
    for (const i of caja.querySelectorAll('input[data-cond]')) {
      const k = i.dataset.cond;
      const val = i.value.trim();
      if (k === 'velocidades') { if (val) cuerpo.velocidades = val.replace(/,/g, '.').split(/[\s;]+/).filter(Boolean); continue; }
      if (k === 'caudal') { if (val !== i.defaultValue.trim()) cuerpo.caudal = val.replace(/\./g, '').replace(',', '.'); continue; }
      if (val !== i.defaultValue.trim()) cuerpo[k] = val.replace(',', '.');
    }
    return cuerpo;
  }

  async function guardarConducto(b, extra = {}) {
    const red = b.dataset.red;
    const caja = $app.querySelector(`[data-conducto="${CSS.escape(red)}"]`);
    const cuerpo = { equipoId: ficha.equipo.id, red, ...(caja && !extra.forma ? cuerpoConducto(caja) : {}), ...extra };
    clearTimeout(relojConducto.get(claveBorradorConducto(cuerpo.equipoId, red)));
    b.disabled = true;
    try {
      const r = await C.postJson('api/equipo/conducto', { ...cuerpo, ligero: true });
      if (!r.ok) throw new Error(r.error);
      if (AG) AG.olvidar(claveBorradorConducto(cuerpo.equipoId, red));
      if (r.ligero) ponerBocaEnFicha(r); else ficha = r;
      if (activa()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    } catch (e) { C.aviso(e.message); b.disabled = false; }
  }

  /*
   * EL CONDUCTO PRINCIPAL SE GUARDA SOLO (19-nov-2026, JC: «¿se autoguardan?»):
   * antes lo tecleado solo llegaba al pulsar «Guardar conducto principal» y
   * se perdía al salir. Ahora cada tecla deja la caja en el teléfono
   * (`cx.borrador.conducto.<equipo>|<red>`), a ~1,2 s sin teclear se manda en
   * silencio y, al salir de la caja o de la pantalla, se manda ya. Si no
   * llega (sin red, app cerrada), al volver se repinta lo tecleado y la cola
   * lo manda sola. El botón sigue igual.
   */
  const claveBorradorConducto = (equipoId, red) => `conducto.${equipoId}|${red}`;
  const ESPERA_GUARDAR_CONDUCTO = 1200;
  const relojConducto = new Map();
  function apuntarConducto(caja) {
    if (!AG || !ficha) return;
    const red = caja.dataset.conducto;
    const clave = claveBorradorConducto(ficha.equipo.id, red);
    const cambiadoAlgo = [...caja.querySelectorAll('input[data-cond]')].some((i) => i.value.trim() !== i.defaultValue.trim());
    if (!cambiadoAlgo) { AG.olvidar(clave); return; }
    AG.guardar(clave, { equipoId: ficha.equipo.id, red, cuerpo: cuerpoConducto(caja),
      valores: Object.fromEntries([...caja.querySelectorAll('input[data-cond]')].map((i) => [i.dataset.cond, i.value])) });
  }
  function restaurarConductos() {
    if (!AG || !ficha) return;
    for (const caja of $app.querySelectorAll('[data-conducto]')) {
      const b = AG.leer(claveBorradorConducto(ficha.equipo.id, caja.dataset.conducto));
      if (!b || !b.valores) continue;
      caja.querySelectorAll('input[data-cond]').forEach((i) => { const v = b.valores[i.dataset.cond]; if (v !== undefined) i.value = v; });
    }
  }
  function guardarConductoPronto(caja) {
    if (!ficha) return;
    const clave = claveBorradorConducto(ficha.equipo.id, caja.dataset.conducto);
    clearTimeout(relojConducto.get(clave));
    relojConducto.set(clave, setTimeout(() => { relojConducto.delete(clave); mandarConducto(clave, { silencio: true }); }, ESPERA_GUARDAR_CONDUCTO));
  }
  /*
   * Manda un borrador del conducto. Va por la clave, no por la ficha abierta:
   * al volver al equipo la ficha se recarga y el envío no se puede perder.
   * En silencio no repinta mientras se escribe en la caja.
   */
  async function mandarConducto(clave, { silencio = false } = {}) {
    if (!AG) return;
    const b = AG.leer(clave);
    if (!b) return;
    try {
      const r = await C.postJson('api/equipo/conducto', { equipoId: b.equipoId, red: b.red, ...(b.cuerpo || {}), ligero: true });
      if (!r.ok) throw new Error(r.error);
      /* Si se ha seguido tecleando mientras iba, el borrador nuevo se queda para la próxima. */
      const ahora = AG.leer(clave);
      if (!ahora || JSON.stringify(ahora.valores) === JSON.stringify(b.valores)) AG.olvidar(clave);
      if (ficha && ficha.equipo.id === (r.ligero ? r.equipoId : r.equipo && r.equipo.id)) {
        if (r.ligero) ponerBocaEnFicha(r); else ficha = r;
        const foco = document.activeElement;
        const escribiendo = foco && foco.closest && foco.closest('[data-conducto]');
        if (activa() && !hoja && pestanaEq === 'balanceo' && !(silencio && escribiendo) && !(AG.leer(clave))) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
      }
    } catch (e) {
      if (!(AG.sinRed && AG.sinRed(e))) C.aviso(e.message);
    }
  }
  function guardarConductosYa() {
    const claves = new Set(relojConducto.keys());
    for (const t of relojConducto.values()) clearTimeout(t);
    relojConducto.clear();
    if (ficha) $app.querySelectorAll('[data-conducto]').forEach((c) => claves.add(claveBorradorConducto(ficha.equipo.id, c.dataset.conducto)));
    return Promise.all([...claves].map((k) => mandarConducto(k)));
  }
  async function enviarConductoPendiente(clave, b) {
    const foco = document.activeElement;
    if (foco && foco.closest && foco.closest(`[data-conducto="${CSS.escape(b.red || '')}"]`)) return false;
    const r = await C.postJson('api/equipo/conducto', { equipoId: b.equipoId, red: b.red, ...(b.cuerpo || {}), ligero: true });
    /* Un «no» del servidor (permiso, equipo que ya no existe) no se reintenta para siempre. */
    AG.olvidar(clave);
    if (r.ok && ficha && ficha.equipo.id === (r.ligero ? r.equipoId : r.equipo && r.equipo.id)) {
      if (r.ligero) ponerBocaEnFicha(r); else ficha = r;
      if (activa() && !hoja && pestanaEq === 'balanceo' && !escribiendoEnApp()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    }
    return true;
  }

  /*
   * EL TAG SIEMPRE A LA VISTA (15-oct-2026): una franja fina pegada debajo
   * de la cabecera con volver, el TAG y lo que se está viendo; se queda
   * arriba al bajar por la hoja. Toda la franja vuelve atrás, no solo la
   * flecha (JC, 16-oct): se pulsa el TAG y se sale a la pantalla anterior.
   */
  function tagFijo(tag, que, volver, extra = '', dosLineas = false) {
    requestAnimationFrame(altoBarra);
    /* En dos líneas (el balanceo): qué es arriba y el tag entero debajo, sin cortar. */
    return `<div class="tag-fijo${dosLineas ? ' dos' : ''}" data-cx="${esc(volver)}" role="button" aria-label="Volver">
      <span class="volver" aria-hidden="true">‹</span>
      ${dosLineas ? `<span class="titulo-dos"><span class="que">${esc(que || '')}</span><strong class="cifra">${esc(tag)}</strong></span>` : `<strong class="cifra">${esc(tag)}</strong>
      <span class="que">${esc(que || '')}</span>`}
      ${extra ? `<span class="extra">${extra}</span>` : ''}
    </div>`;
  }
  /* La franja se pega justo debajo de la cabecera de la app, mida lo que mida. */
  function altoBarra() {
    const b = document.querySelector('header.barra');
    if (b) document.documentElement.style.setProperty('--alto-barra', `${b.offsetHeight}px`);
  }

  /* Los estados llegan como códigos ('enMarcha', 'aptoSinBocas'): se dicen con palabras. */
  const NOMBRE_ESTADO = {
    pendiente: 'Pendiente', programada: 'Programada', enProceso: 'En proceso', enMarcha: 'En marcha', hecha: 'Hecha',
    conReservas: 'Con reservas', pendienteFichaPM: 'Pendiente de ficha PM', faltaHojaFabricante: 'Falta hoja del fabricante', apto: 'Apto', aptoSinBocas: 'Apto (sin bocas)', noApto: 'No apto', noAplica: 'No aplica',
  };
  const nombreEstado = (v) => NOMBRE_ESTADO[v] || v;

  /*
   * INCIDENCIAS DEL EQUIPO (29-oct, JC): con una incidencia abierta no se toman datos
   * (la regla manda el servidor; aquí solo se explica y se ocultan los controles),
   * al terminarla o cerrarla el equipo pide «Validado tras incidencia», y desde la ficha
   * se abre una incidencia nueva ya rellena.
   */
  const bloqueosDe = (f) => ((f && f.incidenciaEquipo && f.incidenciaEquipo.bloqueo) || []);
  const fechaCorta = (v) => esc(String(v || '').slice(0, 10).split('-').reverse().join('/'));
  function htmlIncidenciaEquipo(f) {
    const inc = f.incidenciaEquipo;
    if (!inc) return '';
    const bl = inc.bloqueo || [];
    const lineas = bl.map((b) => `<p class="nota inc-aviso bloqueo-inc">Bloqueado por <button type="button" class="enlace" data-cx="ir-incidencia" data-id="${esc(b.id)}">${esc(b.codigo)}${b.titulo ? ` · ${esc(b.titulo)}` : ''}</button><span class="bloqueo-texto">No se pueden tomar datos hasta que se termine o se cierre.</span></p>`);
    if (inc.revalidar) {
      lineas.push(`<p class="nota inc-aviso revalidar-inc">Revalidar tras ${esc(inc.revalidar.tras)}${inc.revalidar.desde ? ` <span class="tenue">· desde el ${fechaCorta(inc.revalidar.desde)}</span>` : ''}${inc.puedeValidar ? ` <button type="button" class="boton secundario" data-cx="validar-tras-inc">Marcar como validado</button>` : ''}</p>`);
    } else if (inc.ultimaValidacion) {
      const u = inc.ultimaValidacion;
      lineas.push(`<p class="nota tenue">Validado tras ${esc(u.tras)}${u.en ? ` el ${fechaCorta(u.en)}` : ''}${u.por ? ` · ${esc(u.por)}` : ''}</p>`);
    }
    if (inc.puedeCrear) lineas.push('<div class="fila-botones"><button type="button" class="boton secundario" data-cx="crear-incidencia">Crear incidencia</button></div>');
    return lineas.length ? `<section id="incidencias-equipo">${lineas.join('')}</section>` : '';
  }
  /* «Crear incidencia»: el alta de reparaciones, ya con el equipo, su conjunto, planta y sala. */
  function crearIncidencia() {
    const e = ficha && ficha.equipo;
    if (!e) return;
    const cj = ficha.conjunto;
    const sala = ((cj && cj.unidades) || []).map((u) => u.sala).find(Boolean) || e.sala || '';
    const prefill = {
      equipoId: e.id, tag: e.tag, planta: e.planta || '', zona: e.zona || '', ubicacion: sala || '',
      unidades: ((cj && cj.unidades) || []).map((u) => ({ id: u.id, tag: u.tag, papel: u.papel })),
      volverA: e.id,
    };
    try { sessionStorage.setItem('reparaciones.prefill', JSON.stringify(prefill)); } catch { /* sin almacén */ }
    if (C.hacer) C.hacer({ seccion: 'reparaciones', pasos: ['[data-rp="nueva"]'] });
    else location.hash = 'reparaciones';
  }
  async function validarTrasIncidencia(boton) {
    if (!ficha) return;
    boton.disabled = true;
    try {
      const r = await C.postJson('api/equipo/revalidar', { equipoId: ficha.equipo.id });
      if (!r.ok) throw new Error(r.error);
      C.aviso(`Validado tras ${r.tras}.`, 'bien');
      await abrir(ficha.equipo.id, { quieto: true });
    } catch (e) { C.aviso(e.message); boton.disabled = false; }
  }
  function irIncidencia(id) {
    try { sessionStorage.setItem('cx.abrir', id); } catch { /* sin almacén */ }
    location.hash = 'reparaciones';
  }

  /*
   * LA LÍNEA DE ESTADO Y LAS INCIDENCIAS DEL EQUIPO (5-nov-2026, JC, opción B):
   * el teléfono sigue con sus pantallas de campo (Equipo · Balanceo · Fichas)
   * y lleva, como la ficha del escritorio y la web, la misma línea de estado
   * («PM ✓ · Balanceo pendiente · Estanqueidad ✓ · Listo para la DF») y una
   * pantalla «Incidencias» con las reparaciones de este equipo y de su conjunto.
   * Las reglas son las de shared/commissioning/fichaEquipo.js.
   */
  const FE = () => window.FICHA_EQUIPO_CX || null;
  function estadoParaLinea(f) {
    const k = f.checklist;
    if (!k) return null;
    /* El balanceo sale como en «Documentación y estado»: sin plano que medir y sin empezar, no se dice pendiente. */
    let req = k.ensayoRequerido || 'ninguno';
    const med = f.medicion;
    if (med && !med.plano && (!k.balanceoEstado || k.balanceoEstado === 'pendiente')) req = req === 'ambos' ? 'estanqueidad' : req === 'balanceo' ? 'ninguno' : req;
    const cj = f.conjunto;
    return {
      estadoPM: (cj && cj.estadoPM) || k.estadoPM, ensayoRequerido: req,
      balanceoEstado: k.balanceoEstado, estanqueidadEstado: k.estanqueidadEstado,
      envio: cj ? cj.envio : k.envio, falta: (cj ? cj.falta : k.falta) || [],
      /* 19-nov: la pastilla «Cambiado respecto a proyecto» (shared/commissioning/fichaEquipo.js › cambioProyecto). */
      ...(f.equipo && f.equipo.modeloProyecto ? { modeloProyecto: f.equipo.modeloProyecto, marcaProyecto: f.equipo.marcaProyecto, marca: f.equipo.marca, modelo: f.equipo.modelo } : {}),
    };
  }
  /* LA FRANJA DEL EQUIPO (13-nov-2026, JC): «N de M pasos», un único botón lleno «Continuar: <siguiente ficha>» y «En plano».
     Sustituye a los chips PM / Balanceo / Estanq. que repetían lo que ya dice la lista de fichas. */
  /* LAS PRUEBAS DEL EQUIPO, UNA SOLA CUENTA: la pestaña «Pruebas n/m», «n de m pruebas» y «Continuar» salen de aquí. */
  function fichasDePruebas(f) {
    if (!fichasEq || fichasEq.ok === false) return [];
    return (fichasEq.fichas || []).map((x, i) => [x, i]).filter(([x]) => !x.conservada && x.papel !== 'UI' && x.plantilla && (pestanaDeFicha(x) === 'equipo' || tieneBalanceo(f)));
  }
  /* Ventiladores, splits y fan coils de agua no llevan hoja de PM del fabricante (sinHojaFabricante.js, JC 26/27/30-nov). */
  const sinHojaFab = (f) => Boolean(window.SIN_HOJA_FABRICANTE && f && f.equipo && window.SIN_HOJA_FABRICANTE.sinHojaFabricante(f.equipo));
  function htmlPestanasFicha(f) {
    const k = f.checklist || {};
    const fs = fichasDePruebas(f);
    const hechas = fs.filter(([x]) => ['completa', 'firmada'].includes(estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma))).length;
    const papeles = sinHojaFab(f) ? [k.ft, k.ce, k.manual] : [k.ft, k.ce, k.manual, k.fichaPM];
    const docs = papeles.filter(Boolean).length;
    const firmas = PAPELES_FIRMA.filter((r) => ((f.firmas || {})[r])).length;
    const nFotos = (f.fotos || []).length;
    const pest = [['pruebas', 'Pruebas', fs.length ? `${hechas}/${fs.length}` : ''], ['docs', 'Documentos', `${docs}/${papeles.length}`], ['plano', 'Plano · Fotos', nFotos ? String(nFotos) : ''], ['firmas', 'Firmas', `${firmas}/${PAPELES_FIRMA.length}`]];
    return `<div class="pest-ficha" role="tablist" aria-label="Partes de la ficha">${pest.map(([id, n, c]) => `<button type="button" role="tab" data-cx="pest-ficha" data-p="${id}" aria-selected="${pestFicha === id}" class="${pestFicha === id ? 'activa' : ''}">${n}${c ? ` <small class="cifra">${c}</small>` : ''}</button>`).join('')}</div>`;
  }
  function htmlFranjaEquipo(f) {
    if (!fichasEq || fichasEq.ok === false) return '';
    const todas = fichasDePruebas(f);
    const hecha = (x) => ['completa', 'firmada'].includes(estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma));
    const hechas = todas.filter(([x]) => hecha(x)).length;
    const sig = todas.find(([x]) => !hecha(x));
    const enPlano = window.CX_PLANO_EQUIPOS && f && f.equipo ? `<button type="button" class="boton secundario" data-cx="en-plano" data-eq="${esc(f.equipo.id)}">En plano</button>` : '';
    if (!todas.length && !enPlano) return '';
    /* El paso final (13-nov): con todo hecho y el equipo «listo», un solo botón entrega a la DF y a Mantenimiento. */
    const envio = (estadoParaLinea(f) || {}).envio;
    const entregado = envio === 'enviada';
    const finalOk = !sig && envio === 'lista' && fichasEq.puedeEditar !== false;
    const cont = sig ? `<button type="button" class="boton" data-cx="hoja" data-i="${sig[1]}">Continuar: ${esc(nombreFicha(sig[0]))}</button>`
      : finalOk ? `<button type="button" class="boton" data-cx="entregar">${f && f.mantenimiento ? 'Entregar a DF y a Mantenimiento' : 'Entregar a la DF'}</button>` : '';
    const nPasos = todas.length;
    const nHechos = hechas;
    return `<div class="franja-equipo">
      ${todas.length ? `<span class="pasos-n"><b class="cifra">${nHechos}</b> de <b class="cifra">${nPasos}</b> pruebas${entregado ? ' · entregado a la DF' : ''}</span>` : '<span class="pasos-n"></span>'}
      ${cont}${enPlano}</div>`;
  }
  function htmlLineaEstado(f) {
    const fe = FE();
    const datos = fe && estadoParaLinea(f);
    const trozos = datos ? fe.lineaEstado(datos, { nombrePM: nombreEstado }) : [];
    return trozos.length ? `<p class="linea-estado-eq">${trozos.map((t) => `<span class="chip ${esc(t.tono)}"${t.titulo ? ` title="${esc(t.titulo)}"` : ''}>${esc(t.texto)}</span>`).join('')}</p>` : '';
  }

  /* Las reparaciones de la obra se piden al abrir el equipo y se filtran aquí (las de sus unidades también). */
  let incEq = null; /* { equipoId, ok, filas, error } */
  /* EL PLANO EN LA FICHA (15-nov-2026, JC: «tiene que aparecer un pantallazo del plano con el equipo abierto»): bajo el
     nº de serie y el aviso de bloqueo, el recorte de su planta con el equipo resaltado (planoEquipos.js › miniatura).
     Tocarlo abre el plano entero en esa planta con el equipo elegido. Sin posición en el plano, el hueco se va. */
  const huecoMiniPlano = (f) => (window.CX_PLANO_EQUIPOS && window.CX_PLANO_EQUIPOS.miniatura && f && f.equipo ? '<div class="pe-mini-hueco" data-cx-mini-plano hidden></div>' : '');
  function pintarMiniPlano(f) {
    const h = $app.querySelector('[data-cx-mini-plano]');
    if (!h) return;
    window.CX_PLANO_EQUIPOS.miniatura(h, idsDelEquipo(f), f.equipo.planta || '').catch(() => { if (h.isConnected) h.remove(); });
  }
  const idsDelEquipo = (f) => [f.equipo.id, ...(((f.conjunto && f.conjunto.unidades) || []).map((u) => u.id))];
  async function cargarIncidenciasEq(f) {
    const id = f.equipo.id;
    if (incEq && incEq.equipoId === id && (incEq.ok || incEq.cargando)) return;
    incEq = { equipoId: id, cargando: true, filas: [] };
    let r;
    try { r = await C.pedir(`api/reparaciones?obra=${encodeURIComponent(C.obraId())}`); } catch (e) { r = { ok: false, error: e.message }; }
    if (!ficha || ficha.equipo.id !== id) return;
    const fe = FE();
    incEq = r && r.ok && fe
      ? { equipoId: id, ok: true, filas: fe.incidenciasDe(r.filas || [], idsDelEquipo(ficha), { activa: (i) => i.activa !== false }) }
      : { equipoId: id, ok: false, error: (r && r.error) || 'No se pueden ver las reparaciones.', filas: [] };
    if (!activa() || hoja || firmando || escribiendoEnApp()) return;
    if (pestanaEq === 'incidencias') { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); return; }
    const fila = document.getElementById('entrada-incidencias');
    if (fila && pestanaEq === 'equipo') fila.outerHTML = htmlEntradaIncidencias();
  }
  /* La fila que lleva a la pantalla Incidencias, en la del equipo. */
  function htmlEntradaIncidencias() {
    const listo = incEq && ficha && incEq.equipoId === ficha.equipo.id && !incEq.cargando;
    const filas = listo && incEq.ok ? incEq.filas : [];
    const abiertas = filas.filter((i) => i.activa !== false).length;
    const punto = listo && incEq.ok ? (abiertas ? 'mal' : filas.length ? 'bien' : '') : '';
    const cuenta = listo && incEq.ok && abiertas ? `${abiertas} abierta${abiertas === 1 ? '' : 's'} · ` : '';
    const sub = !listo ? 'Buscando sus reparaciones…'
      : !incEq.ok ? incEq.error
      : !filas.length ? 'Sin reparaciones: este equipo no tiene ninguna incidencia.'
      : filas.slice(0, 3).map((i) => i.codigo || i.titulo).filter(Boolean).join(' · ');
    return `<section id="entrada-incidencias">
      <ul class="lista-ios filas-ficha sin-tarjetas"><li class="fila-ficha"><button class="fila-ios" data-cx="ver-incidencias">
        <span class="fe-punto ${punto}"></span>
        <div class="fila-principal"><strong>Incidencias</strong><span class="sub">${esc(cuenta + sub)}</span></div>
        <span class="fe-ir" aria-hidden="true">›</span>
      </button></li></ul>
    </section>`;
  }
  /* La pantalla Incidencias: las abiertas primero; cada una abre su reparación. */
  function htmlPantallaIncidencias(f) {
    const listo = incEq && incEq.equipoId === f.equipo.id && !incEq.cargando;
    const varias = idsDelEquipo(f).length > 1;
    const lista = !listo ? '<p class="cargando">Buscando sus reparaciones…</p>'
      : !incEq.ok ? `<p class="nota aviso">${esc(incEq.error)}</p>`
      : !incEq.filas.length ? '<p class="vacio">Sin reparaciones: este equipo no tiene ninguna incidencia.</p>'
      : `<ul class="lista-ios">${incEq.filas.map((i) => `<li><button class="fila-ios" data-cx="ir-incidencia" data-id="${esc(i.id)}">
          <div class="fila-principal"><strong>${esc(i.codigo || '—')}${i.titulo ? ` · ${esc(i.titulo)}` : ''}</strong><span class="chip ${i.activa !== false ? (i.estado === 'terminada' ? 'aviso' : 'mal') : 'bien'}">${esc(i.estadoNombre || i.estado || '')}</span></div>
          <div class="sub">${[varias && i.equipo ? i.equipo.tag : '', i.fechaApertura ? fechaCorta(i.fechaApertura) : '', i.encargado || ''].filter(Boolean).map(esc).join(' · ')}</div>
        </button></li>`).join('')}</ul>`;
    const crear = f.incidenciaEquipo && f.incidenciaEquipo.puedeCrear
      ? '<div class="fila-botones"><button type="button" class="boton" data-cx="crear-incidencia">Crear incidencia de este equipo</button></div>' : '';
    /* Los bloqueos y el «Validado tras incidencia», sin su botón de crear (va abajo, con el nombre largo). */
    const avisos = htmlIncidenciaEquipo({ ...f, incidenciaEquipo: f.incidenciaEquipo ? { ...f.incidenciaEquipo, puedeCrear: false } : null });
    return `${avisos}${lista}${crear}`;
  }

  /* Dos papeles distintos (5-nov-2026, JC: «la toma de datos está hecha y dice
     que no está la ficha de puesta en marcha»): la FICHA PM es la de la app (la
     toma de datos; en un split, la de la UI), k.fichaPMHecha; la HOJA PM es la
     del fabricante en el SharePoint, k.fichaPM. Antes la fila «Ficha PM» pintaba
     la hoja y salía ✗ con la ficha hecha. */
  function fichaPMApp(k, si) {
    const e = k.fichaPMHecha;
    if (e === 'hecha') return si(true);
    if (e === 'noApta') return '<strong class="aviso">Con reservas</strong>';
    if (e === 'noAplica') return '<span class="tenue">No aplica</span>';
    return si(false);
  }
  function checklist(k, med, puede = false, parte = 'todo') {
    if (!k) return '';
    /* Sin fila «Ensayo» (16-oct, JC): el balanceo y la estanqueidad salen solo
       si el equipo los lleva. Un split o una enfriadora no llevan balanceo de bocas. */
    const req = k.ensayoRequerido || 'ninguno';
    /* Lo que se enseña: lo decidido o, con la toma de datos hecha, «En proceso» (5-nov). */
    const balVisto = k.balanceoVisto || k.balanceoEstado || 'pendiente';
    const sinBal = med && !med.plano && balVisto === 'pendiente';
    const pideBal = (req === 'balanceo' || req === 'ambos') && !sinBal;
    const pideEst = req === 'estanqueidad' || req === 'ambos' || Boolean(k.estanqueidad);
    const si0 = (v) => (v ? '<span class="ok">✓</span>' : '<span class="no">✗</span>');
    /* Tocar ✓ o ✗ de un documento abre la subida del documento (galería o archivos), con su nombre de pie. */
    const TIPO_DOC = { 'Ficha técnica': 'fichaTecnica', 'Certificado CE': 'marcadoCE', Manual: 'manual', 'Hoja PM fabricante': 'fichaPM' };
    const si = (v, doc) => (puede && doc && TIPO_DOC[doc] ? `<button type="button" class="doc-subir ${v ? 'ok' : 'no'}" data-cx="doc-equipo" data-tipo="${TIPO_DOC[doc]}" aria-label="${v ? 'Cambiar' : 'Subir'}: ${esc(doc)}">${v ? '✓' : '✗'}</button>` : si0(v));
    const est = k.estanqueidad
      ? (typeof k.estanqueidad === 'object' ? (k.estanqueidad.resultado || k.estanqueidad.estado || '✓') : k.estanqueidad)
      : (k.estanqueidadEstado || 'pendiente');
    const fila = (n, v) => `<div class="fd"><span class="et">${n}</span>${v}</div>`;
    const iconos = `<p class="docs-iconos" role="group" aria-label="Documentos del equipo">${[['Ficha técnica', k.ft], ['Certificado CE', k.ce], ['Manual', k.manual], ['Hoja PM fabricante', k.fichaPM]]
      .filter(([n]) => !(n === 'Hoja PM fabricante' && sinHojaFab(ficha))).map(([n, v]) => (puede
        ? `<button type="button" class="doc-ic ${v ? 'ok' : 'no'}" data-cx="doc-equipo" data-tipo="${TIPO_DOC[n]}"><b aria-hidden="true">${v ? '✓' : '✗'}</b> ${n}</button>`
        : `<span class="doc-ic ${v ? 'ok' : 'no'}"><b aria-hidden="true">${v ? '✓' : '✗'}</b> ${n}</span>`)).join('')}</p>`;
    if (parte === 'firmas') return `<section class="hoja-tabla rejilla-datos estado-eq">${htmlFirmas(puede)}</section>${firmando ? htmlLienzoFirma() : ''}`;
    /* 23-nov (JC): varios documentos de una vez, en la pantalla de Documentación, con este equipo de destino. */
    const varios = puede && window.CX_DOCUMENTACION ? '<div class="fila-botones"><button type="button" class="boton secundario" data-cx="doc-varios"><i class="ic ic-doc"></i>Subir varios en Documentación →</button></div>' : '';
    return `${parte === 'docs' ? iconos + varios : ''}<h3 class="banda">Documentación y estado</h3>
      <section class="hoja-tabla rejilla-datos estado-eq">
        ${fila('Instalación', k.instalada
          ? `<strong>Verificada</strong>${k.instalacionVerificadaEn ? ` <span class="tenue">${esc(String(k.instalacionVerificadaEn).slice(0, 10).split('-').reverse().join('/'))}${k.instalacionVerificadaPor ? ` · ${esc(k.instalacionVerificadaPor)}` : ''}</span>` : ''}`
          : (puede ? '<button class="enlace" data-cx="verificar-instalacion">Marcar verificada</button>' : '<span class="no">Sin verificar</span>'))}
        ${fila('Ficha técnica', si(k.ft, 'Ficha técnica'))}
        ${fila('Certificado CE', si(k.ce, 'Certificado CE'))}
        ${fila('Manual', si(k.manual, 'Manual'))}
        ${fila('Ficha PM', fichaPMApp(k, si))}
        ${fila('Hoja PM fabricante', si(k.fichaPM, 'Hoja PM fabricante'))}
        ${pideBal ? fila('Balanceo', `<strong>${esc(nombreEstado(balVisto))}</strong>`) : ''}
        ${pideEst ? fila('Estanqueidad', `<strong>${esc(nombreEstado(est))}</strong>`) : ''}
        ${filaPuestaEnMarcha(k, fila)}
        ${htmlFechasEquipo(k, puede, fila)}
        ${parte === 'todo' ? htmlFirmas(puede) : ''}
      </section>
      ${parte === 'todo' && firmando ? htmlLienzoFirma() : ''}
      ${htmlIncidenciasEquipo(k.incidencias || [])}`;
  }

  /* La misma regla que la planificación (2-nov, JC): ningún equipo «En marcha» si queda algo pendiente.
     Con la ficha en marcha y pruebas pendientes sale el estado de la planificación (Pte. Plan, Planificada, En curso);
     sin la hoja del fabricante, «Pendiente de entrega a DF». */
  const ESTADO_PLAN = { pte: 'Pte. Plan', planificada: 'Planificada', enCurso: 'En curso', pteDoc: 'Pendiente de entrega a DF', enMarcha: 'En marcha' };
  function filaPuestaEnMarcha(k, fila) {
    const ver = k.estadoPlan && (k.estadoPM === 'enMarcha' || k.estadoPM === 'faltaHojaFabricante' || k.estadoPM === 'hecha')
      ? ESTADO_PLAN[k.estadoPlan] : null;
    const tono = k.estadoPlan === 'enMarcha' ? 'ok' : (ver ? 'aviso' : (TONO_PM[k.estadoPM] || ''));
    return fila('Puesta en marcha', `<strong class="${tono}">${esc(ver || (k.estadoPM ? nombreEstado(k.estadoPM) : '—'))}</strong>`);
  }
  /* «En marcha» solo con la ficha PM hecha y la hoja del fabricante en el
     SharePoint (29-oct, JC); sin amarillo: el aviso, en azul. */
  const TONO_PM = { enMarcha: 'ok', faltaHojaFabricante: 'aviso', conReservas: 'aviso' };
  /* La fecha de puesta en marcha (para el mantenimiento) y la garantía, que
     cuenta desde la entrega a DF (29-oct, JC). Las corrige quien edita la ficha. */
  /* Desde el 29-oct también en la app del teléfono (Vidaire Cx, sin el Mac):
     la fecha y la garantía son campos de obra del equipo (paquete.js ›
     CAMPOS_VUELTA) y suben a la nube por cx_filas (migración 0014). */
  function htmlFechasEquipo(k, puedeFicha, fila) {
    const puede = puedeFicha;
    const fpm = k.fechaPuestaMarcha ? String(k.fechaPuestaMarcha).slice(0, 10) : '';
    const g = k.garantia || { texto: 'Garantía: sin empezar (pendiente de entrega a DF)' };
    const textoG = esc(String(g.texto || '').replace(/^Garantía:\s*/, ''));
    const anios = k.garantiaAnios ?? '';
    return `${fila('Fecha de puesta en marcha', puede
      ? `<input type="date" class="fecha-eq" data-cx-fechas="fechaPuestaMarcha" value="${esc(fpm)}" aria-label="Fecha de puesta en marcha">`
      : `<strong>${fpm ? fechaCorta(fpm) : '—'}</strong>`)}
      ${fila('Garantía', `<span class="garantia-eq"><span class="${g.estado === 'sinEmpezar' ? 'tenue' : g.estado === 'vencida' ? 'aviso' : ''}">${textoG}</span>${puede
        ? ` <input type="number" class="anios-eq" inputmode="decimal" min="0" max="50" step="0.5" data-cx-fechas="garantiaAnios" value="${esc(String(anios))}" placeholder="años" aria-label="Años de garantía"> <span class="tenue">años</span>`
        : (anios ? ` <span class="tenue">· ${esc(String(anios))} años</span>` : '')}${k.uso && k.uso.textoGarantia
        ? `<br><span class="uso-garantia">${esc(k.uso.textoGarantia)}</span>` : ''}</span>`)}
      ${htmlDiasUso(k, puede, fila)}`;
  }
  /* LOS DÍAS DE USO (30-oct-2026, JC): los que lleva funcionando el equipo, a
     mano. Sin apuntar y con fecha de puesta en marcha, se propone los días de
     esa fecha a hoy y solo se guarda al pulsar «Usar». Cuentan para el
     mantenimiento y se ven junto a la garantía (shared/commissioning/garantia.js › usoDe). */
  function htmlDiasUso(k, puede, fila) {
    const u = k.uso || {};
    const dias = u.dias ?? '';
    const propuesta = u.dias === null || u.dias === undefined ? u.sugerencia : null;
    const valor = puede
      ? `<span class="dias-uso-eq"><input type="number" class="anios-eq dias-eq" inputmode="numeric" min="0" max="36500" step="1" data-cx-fechas="diasUso" value="${esc(String(dias))}" placeholder="${propuesta !== null && propuesta !== undefined ? esc(String(propuesta)) : 'días'}" aria-label="Días de uso"> <span class="tenue">días</span>${propuesta !== null && propuesta !== undefined
        ? `<br><span class="tenue">Propuesta: ${esc(String(propuesta))} desde la puesta en marcha</span> <button type="button" class="enlace" data-cx-usar-dias="${esc(String(propuesta))}">Usar</button>` : ''}${u.fecha
        ? `<br><span class="tenue">apuntados el ${fechaCorta(u.fecha)}</span>` : ''}</span>`
      : `<strong class="${u.dias === null || u.dias === undefined ? 'tenue' : ''}">${u.dias === null || u.dias === undefined ? 'Sin dato' : esc(u.texto || `${u.dias} días`)}</strong>`;
    return fila('Días de uso', valor);
  }
  async function guardarFechasEquipo(campo, valor) {
    try {
      const r = await C.postJson('api/equipo/fechas', { equipoId: ficha.equipo.id, [campo]: valor === '' ? null : valor });
      if (!r.ok) throw new Error(r.error);
      await abrir(ficha.equipo.id, { quieto: true });
    } catch (e) { C.aviso(e.message); }
  }

  /*
   * LAS FIRMAS DEL EQUIPO (JC, 28-oct-2026): la del jefe de obra y la del
   * cliente, con el dedo, en el propio móvil. Se guardan con el equipo (en un
   * split o un VRF, para todo el conjunto) y salen en los PDF del checklist,
   * la ficha de PM, el balanceo y la estanqueidad. Volver a firmar sustituye.
   */
  /* Los campos de las dos firmas son la pieza común renderer/movil/firmaDoble.js:
     técnico responsable (quien ha entrado) y la otra con su cargo (Cliente, DF, DEO, otro). */
  const FD = window.CX_FIRMA || { /* sin la pieza (pruebas que cargan solo este fichero) */
    rotulo: (r) => (r === 'jefeObra' ? 'Técnico responsable' : 'Firma de conformidad'),
    textoHecha: (f) => (f ? [f.nombre, f.cargo].filter(Boolean).join(' · ') : ''),
    htmlCampos: () => '<input type="text" data-firma-nombre>', enlazar: () => {},
    leer: (r) => ({ nombre: (((r && r.querySelector('[data-firma-nombre]')) || {}).value || '').trim(), cargo: null }),
    falta: (rol, c) => (c.nombre ? null : 'Falta el nombre de quien firma.'),
  };
  const PAPELES_FIRMA = ['jefeObra', 'cliente', 'firmaCliente', 'mantenimiento']; /* las dos últimas: Cliente y Mantenimiento (30-oct) */
  const ROTULO_FIRMA = { jefeObra: FD.rotulo('jefeObra'), cliente: FD.rotulo('cliente'), firmaCliente: 'Cliente', mantenimiento: 'Mantenimiento' };
  let firmando = null; /* 'jefeObra' | 'cliente' mientras se firma */
  let trazado = false;
  let firmaSinPintar = null; /* la firma a medias recuperada, mientras se pinta en el lienzo */
  function htmlFirmas(puede) {
    const fs = (ficha && ficha.firmas) || {};
    return PAPELES_FIRMA.map((rol) => {
      const f = fs[rol];
      const fecha = f && f.fecha ? String(f.fecha).slice(0, 10).split('-').reverse().join('/') : '';
      const valor = f
        ? `<span class="firma-hecha"><img src="${esc(f.imagen)}" alt="Firma de ${esc(f.nombre)}"><span class="tenue">${esc(FD.textoHecha(f) || fecha)}</span></span>${puede ? ` <button class="enlace" data-cx="firmar" data-rol="${rol}">Volver a firmar</button>` : ''}`
        : (puede ? `<button class="enlace" data-cx="firmar" data-rol="${rol}">Firmar</button>` : '<span class="no">Sin firmar</span>');
      return `<div class="fd firma-fd"><span class="et">${ROTULO_FIRMA[rol]}</span><span class="firma-valor">${valor}</span></div>`;
    }).join('');
  }
  function htmlLienzoFirma() {
    const previa = ((ficha && ficha.firmas) || {})[firmando];
    const medias = AG && ficha ? AG.leer(claveFirma(ficha.equipo.id, firmando)) : null;
    return `<section class="firma-lienzo" data-firma="${firmando}">
      <h3 class="banda">${ROTULO_FIRMA[firmando]}</h3>
      ${FD.htmlCampos(firmando, { previa, medias })}
      <canvas width="600" height="200" data-firma-lienzo aria-label="Firme aquí con el dedo"></canvas>
      <p class="nota">Firme dentro del recuadro con el dedo. ${marcaAG(AG && ficha && AG.leer(claveFirma(ficha.equipo.id, firmando)) ? 'movil' : '')}</p>
      <div class="fila-botones">
        <button class="boton" data-cx="guardar-firma">Firmar</button>
        <button class="boton secundario" data-cx="limpiar-firma">Borrar trazo</button>
        <button class="boton secundario" data-cx="cancelar-firma">Cancelar</button>
        ${previa ? '<button class="enlace mal" data-cx="quitar-firma">Quitar la firma guardada</button>' : ''}
      </div>
    </section>`;
  }
  function prepararLienzo() {
    const cv = $app.querySelector('[data-firma-lienzo]');
    if (!cv) return;
    FD.enlazar($app.querySelector('.firma-lienzo'));
    const cx = cv.getContext('2d');
    cx.lineWidth = 3; cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.strokeStyle = (getComputedStyle(document.documentElement).getPropertyValue('--vd-trazo').trim() || 'black');
    trazado = false;
    let ultimo = null;
    const punto = (ev) => { const r = cv.getBoundingClientRect(); return { x: ((ev.clientX - r.left) / r.width) * cv.width, y: ((ev.clientY - r.top) / r.height) * cv.height }; };
    cv.addEventListener('pointerdown', (ev) => { ev.preventDefault(); if (cv.dataset.guardada) return; try { cv.setPointerCapture(ev.pointerId); } catch { /* sin captura */ } ultimo = punto(ev); cx.beginPath(); cx.arc(ultimo.x, ultimo.y, 1.5, 0, Math.PI * 2); cx.fillStyle = cx.strokeStyle; cx.fill(); trazado = true; });
    cv.addEventListener('pointermove', (ev) => {
      if (!ultimo) return;
      ev.preventDefault();
      const p = punto(ev);
      cx.beginPath(); cx.moveTo(ultimo.x, ultimo.y); cx.lineTo(p.x, p.y); cx.stroke();
      ultimo = p;
    });
    const fin = () => { if (ultimo) apuntarFirma(); ultimo = null; };
    /* Lo firmado a medias (atrás, otra pestaña, app cerrada) vuelve al lienzo. */
    const b = AG && ficha ? AG.leer(claveFirma(ficha.equipo.id, firmando)) : null;
    if (b && b.imagen && typeof Image !== 'undefined') {
      const img = new Image();
      firmaSinPintar = b.imagen;
      img.onload = () => { try { cx.drawImage(img, 0, 0, cv.width, cv.height); } catch { /* nada */ } firmaSinPintar = null; };
      img.src = b.imagen;
      trazado = true;
    }
    cv.addEventListener('pointerup', fin);
    cv.addEventListener('pointercancel', fin);
    cv.addEventListener('pointerleave', fin);
    /* Su firma ya hecha, puesta (solo el técnico responsable y si no hay nada a medias). */
    if (!(b && b.imagen)) FD.aplicar(cv, firmando, { pintado: () => trazado }).then((puesta) => { if (puesta) trazado = true; });
  }
  /*
   * LA FIRMA A MEDIAS NO SE PIERDE (JC, 28-oct): el nombre y el trazo se
   * apuntan en el teléfono al levantar el dedo o al escribir; al volver al
   * equipo, el lienzo sale abierto con lo que había. Guardarla sigue siendo
   * un gesto de quien firma («Guardar firma»): no se firma sola.
   */
  const claveFirma = (equipoId, rol) => `firma.${equipoId}.${rol}`;
  function firmaAMedias(equipoId) {
    if (!AG) return null;
    return PAPELES_FIRMA.find((rol) => AG.leer(claveFirma(equipoId, rol))) || null;
  }
  function apuntarFirma() {
    if (!AG || !ficha || !firmando) return;
    const cv = $app.querySelector('[data-firma-lienzo]');
    const { nombre, cargo } = FD.leer($app.querySelector('.firma-lienzo'));
    let imagen = null;
    try { imagen = firmaSinPintar || (trazado && cv ? cv.toDataURL('image/png') : null); } catch { /* sin lienzo */ }
    if (!imagen && !nombre.trim()) { AG.olvidar(claveFirma(ficha.equipo.id, firmando)); return; }
    AG.guardar(claveFirma(ficha.equipo.id, firmando), { nombre, cargo, imagen });
    const m = $app.querySelector('.firma-lienzo .autoguardado');
    if (m) { m.className = 'autoguardado movil'; m.textContent = TEXTO_AG.movil; }
  }
  function abrirFirma(rol) {
    firmando = rol;
    const y = window.scrollY;
    pintarFicha();
    window.scrollTo(0, y);
    const sec = $app.querySelector('.firma-lienzo');
    if (sec) sec.scrollIntoView({ block: 'center' });
  }
  function cerrarFirma({ olvidar = false } = {}) {
    if (olvidar && AG && ficha && firmando) AG.olvidar(claveFirma(ficha.equipo.id, firmando));
    firmando = null;
    const y = window.scrollY;
    pintarFicha();
    window.scrollTo(0, y);
  }
  async function guardarFirma(boton, quitar = false) {
    if (!ficha || !firmando) return;
    const campos = FD.leer($app.querySelector('.firma-lienzo'));
    const { nombre, cargo } = campos;
    const cv = $app.querySelector('[data-firma-lienzo]');
    if (!quitar) {
      const f = FD.falta(firmando, campos);
      if (f) { C.aviso(f); return; }
      if (!trazado || !cv) { C.aviso('Firme en el recuadro antes de guardar.'); return; }
    }
    const propia = quitar ? {} : FD.alFirmar(cv, nombre);
    if (propia.error) { C.aviso(propia.error); return; }
    boton.disabled = true;
    try {
      const r = await C.postJson('api/equipo/firma', quitar
        ? { equipoId: ficha.equipo.id, rol: firmando, quitar: true }
        : { equipoId: ficha.equipo.id, rol: firmando, nombre: nombre.trim(), cargo: firmando === 'cliente' ? cargo : undefined, ...(propia.usarGuardada ? { usarGuardada: true } : { imagen: cv.toDataURL('image/png') }) });
      if (!r.ok) throw new Error(r.error);
      ficha.firmas = r.firmas;
      C.aviso(quitar ? 'Firma quitada' : 'Firma guardada', 'bien');
      cerrarFirma({ olvidar: true });
    } catch (e) { C.aviso(e.message); boton.disabled = false; }
  }

  /*
   * «MODELO SIN DAR DE ALTA» CON ACCIÓN (revisión UX 18-oct, 4): el aviso
   * decía el problema y no quién lo arregla. Lo da de alta la oficina, en el
   * ordenador (Commissioning › «Dar de alta los modelos que faltan»); desde
   * aquí se le avisa con un parte de incidencia ya relleno con el equipo.
   */
  function htmlIncidenciasEquipo(inc) {
    if (!inc.length) return '';
    const resto = inc.filter((i) => i !== 'modeloSinAlta');
    return `${resto.length ? `<p class="nota aviso">${esc(resto.map((i) => INCIDENCIA[i] || i).join(' · '))}</p>` : ''}
      ${inc.includes('modeloSinAlta') ? `<p class="nota aviso">${INCIDENCIA.modeloSinAlta}: lo da de alta la oficina en el ordenador (Commissioning › «Dar de alta los modelos que faltan»). <button class="enlace" data-cx="avisar-modelo">Avisar con un parte</button></p>` : ''}`;
  }
  function avisarModelo() {
    const e = ficha && ficha.equipo;
    if (!e) return;
    const modelo = [e.marca, e.modelo].filter(Boolean).join(' ') || 'sin marca ni modelo en la lista';
    const prefill = {
      tipo: 'otros',
      titulo: `Dar de alta el modelo ${modelo}`.slice(0, 120),
      descripcion: `El equipo ${e.tag || ''}${e.planta ? ` (${e.planta})` : ''} es ${modelo} y ese modelo no está dado de alta en Commissioning: no se le puede enlazar la ficha técnica, el CE ni el manual. Hay que darlo de alta en el ordenador (Commissioning › «Dar de alta los modelos que faltan»).`,
      gravedad: 'baja',
    };
    try { sessionStorage.setItem('partes.prefill', JSON.stringify(prefill)); } catch { /* sin almacén */ }
    if (C.hacer) C.hacer({ seccion: 'partes', pasos: ['[data-pi="nuevo"]'] });
    else location.hash = 'partes';
  }

  /*
   * LA FICHA DEL EQUIPO, sin pestañas (15-oct-2026, JC: «Estanqueidad y
   * balanceo muévelas a fichas del equipo»). La estanqueidad es una ficha más
   * de la lista; el balanceo, una fila de esa lista que abre las bocas y su
   * hoja. Mientras se ve un equipo, el selector de arriba se esconde.
   */
  let pestanaEq = 'equipo';
  let pestFicha = 'pruebas'; /* las cuatro pestañas de la ficha (13-nov): pruebas · docs · plano · firmas */
  let circuitoBal = 'impulsion'; /* en el balanceo: 'impulsion' | 'retorno' */
  const esRetorno = (b) => b.circuito === 'retorno';
  const pestanaDeFicha = (x) => (x.clase === 'balanceo' ? 'balanceo' : 'equipo');
  let balDirecto = false; /* la hoja de balanceo se abrió directamente: al salir, al equipo */
  /* Hay bocas que medir en el teléfono: un plano subido sin bocas dibujadas no
     enseña nada en la pantalla del balanceo (ni plano ni lista), así que cuenta
     como sin plano. */
  const hayBocas = (f) => (f && f.planos ? f.planos : []).some((p) => (p.bocas || []).length);
  /* Índice de la única hoja de balanceo (con plantilla) si el equipo no tiene bocas que medir; si no, -1.
     Con bocas la pantalla del balanceo es trabajo de verdad (el plano y su lista de bocas),
     no un paso intermedio: se queda (JC, 29-oct). */
  /* Las bocas que nacieron al medir sobre la red del modelo (12-nov) se miden en la hoja, con su plano: no cuentan como plano de bocas aparte. */
  const bocaDelModelo = (b) => /(?:^|· )Del modelo · [A-Z]{1,2}\d{1,3}(?= ·|$)/.test((b && b.manual && b.manual.nota) || '');
  const hayBocasPropias = (f) => (f && f.planos ? f.planos : []).some((p) => (p.bocas || []).some((b) => !bocaDelModelo(b)));
  function hojaUnicaBalanceo() {
    if (!ficha || !fichasEq || fichasEq.ok === false || hayBocasPropias(ficha)) return -1;
    const hs = (fichasEq.fichas || []).map((x, i) => [x, i]).filter(([x]) => !x.conservada && x.clase === 'balanceo');
    return hs.length === 1 && hs[0][0].plantilla ? hs[0][1] : -1;
  }
  function tieneBalanceo(f) {
    /* Lo que se mide de su familia manda (15-oct-2026): un split no enseña un
       balanceo vacío y un fan coil de conductos sí lo enseña. Un plano que ya
       tenga bocas se enseña siempre. */
    if (f.planos.length) return true;
    if (f.medicion) return Boolean(f.medicion.plano);
    const fs = (fichasEq && fichasEq.fichas) || [];
    const req = f.checklist ? f.checklist.ensayoRequerido : null;
    return fs.some((x) => x.clase === 'balanceo') || f.planos.length > 0 || req === 'balanceo' || req === 'ambos';
  }

  /*
   * SIN PLANO EN EL TELÉFONO (15-oct-2026, JC: «Sí que hay plano de bocas»).
   * El plano se dibuja en el ordenador y llega por la nube: si este teléfono
   * aún no ha entrado o no tiene red, no se dice «no tiene plano», se dice
   * qué falta para que llegue.
   */
  /* La red del equipo según el modelo (12-nov-2026, JC): sus conductos y sus bocas numeradas, a la vista mientras se mide. */
  let redEq = null;   /* la red del modelo del equipo abierto: { id, red } */
  function redDeFicha(f) {
    if (redEq && redEq.id === f.equipo.id) return redEq.red;
    const yo = { id: f.equipo.id, red: null };
    redEq = yo;
    C.pedir(`api/red-modelo?equipo=${encodeURIComponent(yo.id)}&ancho=${anchoRed()}`).then((r) => {
      yo.red = r && r.ok && r.laminas && r.laminas.length ? r : null;
      if (yo.red && redEq === yo && activa() && !hoja && ficha && ficha.equipo.id === yo.id && pestanaEq === 'balanceo') { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    }).catch(() => { /* sin conexión: queda la lámina de la localización */ });
    return null;
  }
  function htmlRedModelo(f) {
    const rs = (f.localizacion || []).filter((x) => x.clase === 'balanceo');
    const red = rs.length ? redDeFicha(f) : null;
    if (red) return `<h2>Red del equipo en el modelo</h2>${htmlPlanoRed(red, 0, false)}`;
    return rs.length ? `<h2>Red del equipo en el modelo</h2>${rs.map((x) => `<figure class="red-modelo"><img data-src="${esc(x.url)}" alt="Red del equipo en el modelo"><figcaption>${esc(x.pie || '')}</figcaption></figure>`).join('')}` : '';
  }
  /*
   * EL PLANO DE CADA EQUIPO (13-nov-2026, JC): el recorte del modelo encuadrado en el equipo, con su
   * red, su planta y su sala. Va en la ficha y, plegado, en las hojas de prueba. Si el equipo no está
   * en el modelo se dice («Sin plano del modelo») y se enseña el plano antiguo si lo hay.
   */
  function htmlPlanoEquipo(f, plegado) {
    if (f && f.planoPendiente) {
      return plegado ? `<details class="ensayo-plegado plano-equipo-plegado plano-equipo-pendiente" data-plegado="1"><summary><span class="t">Plano del equipo</span><span class="tenue">Cargando…</span></summary></details>`
        : `<div class="plano-equipo-pendiente"><h2>Plano del equipo</h2><p class="cargando">Cargando el plano…</p></div>`;
    }
    const p = f && f.planoEquipo;
    if (!p) return '';
    const donde = p.ok ? [p.edificio, p.planta, p.sala].filter(Boolean).join(' · ') : '';
    let cuerpo;
    if (p.ok) {
      const id = encodeURIComponent(f.equipo.id);
      /* Una sola nota pequeña al pie del plano, no frases sueltas. */
      const notas = [p.conRed ? '' : 'El modelo no dibuja la red de este equipo.', p.segunFicha ? 'La sala es la de la ficha: por confirmar en el modelo.' : ''].filter(Boolean);
      cuerpo = `${p.laminas.map((l) => `<figure class="red-modelo plano-equipo"><img data-src="api/plano-equipo?id=${id}&n=${l.n}&ancho=${anchoRed()}" alt="Plano del equipo en el modelo">
          <figcaption>${esc(l.pie || l.planta || '')}</figcaption></figure>`).join('')}
        ${notas.length ? `<p class="plano-equipo-nota">${notas.join(' ')}</p>` : ''}`;
    } else {
      const ant = p.antiguo || [];
      cuerpo = `<p class="nota plano-equipo-vacio">${esc(p.motivo || 'Sin plano del modelo')}${ant.length ? ': se enseña el plano antiguo.' : '.'}</p>
        ${ant.map((x) => `<figure class="red-modelo plano-equipo"><img data-src="${esc(x.url)}" alt="Plano antiguo del equipo">
          <figcaption>${esc(['Plano antiguo (PDF)', String(x.pie || '').replace(/^Localización en plano( · )?/, '')].filter(Boolean).join(' · '))}</figcaption></figure>`).join('')}`;
    }
    if (plegado) {
      return `<details class="ensayo-plegado plano-equipo-plegado"><summary><span class="t">Plano del equipo</span><span class="tenue">${esc(donde || (p.ok ? '' : (p.motivo || 'Sin plano del modelo')))}</span></summary>${cuerpo}</details>`;
    }
    return `<h2>Plano del equipo</h2>${donde ? `<p class="plano-equipo-donde">${esc(donde)}</p>` : ''}${cuerpo}`;
  }
  /*
   * EL MANTENIMIENTO DEL EQUIPO (12-nov-2026, JC): lo que el mantenedor va a encontrarse, visto ya desde Cx.
   * Es la ficha de shared/mantenimiento/fichaEquipo.js tal cual llega: aquí no se cuenta nada.
   */
  function htmlMantenimientoEquipo(f) {
    const m = f && f.mantenimiento;
    if (!m) return '';
    const dia = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
    const ESTADO = { vencida: 'Vencida', pronto: 'Toca pronto', alDia: 'Al día' };
    const ops = m.plan.operaciones;
    const resumen = m.plan.proxima ? `Próxima: ${dia(m.plan.proxima)}` : ops.length ? 'Próxima: por confirmar' : 'Sin plan: falta el tipo';
    const c = m.gas.control;
    const faltan = m.porConfirmar || [];
    return `<details class="ensayo-plegado mant-equipo"><summary><span class="t">Mantenimiento</span><span class="tenue">${esc(resumen)}</span></summary>
      <p class="nota">${esc(m.entrega.texto)}.</p>
      <p class="nota">${esc(m.servicio.fecha ? `El plan cuenta desde el ${m.servicio.fechaTexto}. ${m.servicio.origen}.` : 'Sin fecha de puesta en marcha: el plan no tiene desde cuándo contar.')}</p>
      ${ops.length ? `<table class="mant-plan"><thead><tr><th>Operación</th><th>Cada</th><th>Próxima</th></tr></thead><tbody>${ops.map((o) => `<tr>
        <td>${esc(o.texto)}<span class="norma">${esc(o.norma || '')}</span></td><td>${esc(o.periodoNombre || '')}</td>
        <td>${o.proxima ? dia(o.proxima) : 'Por confirmar'}${ESTADO[o.estado] && o.estado !== 'alDia' ? `<span class="norma">${ESTADO[o.estado]}</span>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
      ${m.gas.aplica ? `<p class="nota"><strong>Gas:</strong> ${esc(m.gas.hay ? m.gas.texto : 'por confirmar')}${m.gas.tco2eTexto ? ` · ${esc(m.gas.tco2eTexto)}` : ''}${c && (c.resumen || c.explicacion) ? ` · ${esc(c.resumen || c.explicacion)}` : ''}</p>` : ''}
      ${faltan.length ? `<p class="nota"><strong>Por confirmar:</strong> ${esc(faltan.join(' · '))}</p>` : ''}
    </details>`;
  }
  function sinPlano() {
    const s = window.cxObra && window.cxObra.sync && window.cxObra.sync.activa ? window.cxObra.sync : null;
    const e = s ? s.estado() : null;
    if (e && (!e.entrado || e.estado === 'sin-sesion')) {
      /* Sin botón de entrar (15-oct-2026, JC: «siempre conectado»): el teléfono entra solo. */
      return `<p class="cargando">Conectando con la oficina para traer el plano…</p>
        <button class="boton secundario" data-cx="nube-ahora">Volver a intentarlo</button>`;
    }
    if (e && (e.estado === 'sin-red' || e.estado === 'error')) {
      return `<p class="nota aviso">${e.estado === 'sin-red' ? 'Sin conexión con la oficina' : 'No se ha podido hablar con la oficina'}: si el plano ya está dibujado en el ordenador, llegará en cuanto vuelva la red.</p>
        <button class="boton secundario" data-cx="nube-ahora">Volver a intentarlo</button>`;
    }
    if (e && e.estado === 'sincronizando') return '<p class="cargando">Trayendo los datos de la oficina…</p>';
    return `<p class="vacio">Este equipo todavía no tiene plano de bocas en la oficina: se dibuja en el ordenador (Commissioning › Balanceo) y aparece aquí solo.</p>
      ${s ? '<button class="boton secundario" data-cx="nube-ahora">Comprobar ahora</button>' : ''}`;
  }

  function pintarFicha() {
    const f = ficha;
    const e = f.equipo;
    const puede = f.puedeMedir;
    /* Con una incidencia abierta: se ven las hojas y se hacen fotos, pero no se toman datos. */
    const puedeToma = puede && !bloqueosDe(f).length;
    if (pestanaEq === 'balanceo' && !tieneBalanceo(f)) pestanaEq = 'equipo';
    if (firmando) pestFicha = 'firmas';
    const seg = document.getElementById('segmentos');
    if (seg) seg.hidden = true;
    const med = f.medicion || {};
    /* Impulsión | Retorno (16-oct-2026, JC): dos botones arriba y la lista
       de bocas solo del circuito elegido. Si el equipo solo tiene un
       circuito, no hay botones y sale todo. El plano, en cambio, enseña
       siempre todas (19-oct-2026, JC: «Faltan las rejas de retorno»): las
       del otro circuito, apagadas; tocar una cambia de circuito y la abre. */
    const todas = f.planos.flatMap((p) => p.bocas);
    const nRet = todas.filter(esRetorno).length;
    const hayDos = nRet > 0 && nRet < todas.length;
    const circ = hayDos ? circuitoBal : null;
    const delCircuito = (b) => !circ || (circ === 'retorno') === esRetorno(b);
    const nombreRet = med.retorno || 'Retorno';
    const cuenta = (ret) => { const bs = todas.filter((b) => esRetorno(b) === ret); return `${bs.filter((b) => b.caudal !== null && b.caudal !== undefined).length}/${bs.length}`; };
    const planosVistos = f.planos.map((p) => ({ ...p, todas: p.bocas, bocas: p.bocas.filter(delCircuito) })).filter((p) => p.bocas.length);
    const balanceo = () => `
      ${htmlPlanoArriba(f, planosVistos, circ ? delCircuito : null, f.tolerancias)}
      ${hayDos ? `<div class="segmentado circuito-bal" role="tablist" aria-label="Circuito">${[['impulsion', 'Impulsión', cuenta(false)], ['retorno', nombreRet, cuenta(true)]]
        .map(([id, n, c]) => `<button role="tab" data-cx="circuito-bal" data-circuito="${id}" aria-selected="${circ === id}" class="${circ === id ? 'activa' : ''}">${esc(n)} <small>${c}</small></button>`).join('')}</div>` : ''}
      <!-- 16-nov-2026, JC: el total medido/proyecto/bocas, encima del plano para tenerlo a mano. 24-nov-2026, JC: y con él la hoja de balanceo con lo que falta y el informe PDF, arriba del todo. -->
      ${circ !== 'retorno' ? totalCircuito(f.circuitos && f.circuitos.impulsion, 'Impulsión', f.tolerancias) : ''}
      ${circ !== 'impulsion' ? totalCircuito(f.circuitos && f.circuitos.retorno, nombreRet, f.tolerancias) : ''}
      ${htmlFichas('balanceo', 'Hoja de balanceo')}
      ${f.planos.length ? '<button class="boton secundario" data-cx="pdf-balanceo"><i class="ic ic-doc"></i>Informe del balanceo (PDF)</button>' : ''}
            ${med.velocidad ? `<p class="nota">Una medida por boca, con el equipo a velocidad ${esc(med.velocidad)}.</p>` : ''}
      ${f.planos.length ? planosVistos.map((p) => `
        <h2>${esc(p.nombre)} <span class="cuenta">${p.bocas.length} boca${p.bocas.length === 1 ? '' : 's'}${circ ? ` de ${circ === 'retorno' ? esc(nombreRet.toLowerCase()) : 'impulsión'}` : ''}</span></h2>
        <ul class="bocas">${p.bocas.map((b) => htmlBoca(p, b, puedeToma, f.tolerancias, sinTemperaturasF(f))).join('')}</ul>
        ${window.BOCA_MANUAL_MOVIL && window.BOCA_MANUAL_MOVIL.quitadas ? window.BOCA_MANUAL_MOVIL.quitadas(p, puedeToma) : ''}`).join('') : sinPlano()}
      ${window.BOCA_MANUAL_MOVIL ? window.BOCA_MANUAL_MOVIL.boton(f, circ, nombreRet, puedeToma) : ''}
      <details class="plegado-bal"><summary><span class="t">Cuadrilla y cronómetro</span><span class="tenue">quién mide y cuánto tarda</span></summary><div class="crono-bal">${htmlCrono()}</div></details>
      <details class="plegado-bal"><summary><span class="t">Conducto principal</span><span class="tenue">sección, velocidades y caudal</span></summary>
        ${circ !== 'retorno' ? htmlConducto(f, 'impulsion', 'Impulsión', puedeToma) : ''}
        ${circ !== 'impulsion' && (nRet || !todas.length) ? htmlConducto(f, 'retorno', nombreRet, puedeToma) : ''}
      </details>
      ${bloqueosDe(f).length ? htmlIncidenciaEquipo(f) : (puede || !f.planos.length ? '' : '<p class="nota">Tu rol puede ver las medidas, pero no tomarlas.</p>')}`;
    /*
     * LA PANTALLA DEL EQUIPO (JC, 28-oct-2026): solo «Fotos del equipo» y
     * «Documentación y estado», y la LISTA numerada de fichas del equipo
     * directamente (checklist, toma de datos, estanqueidad…): cada fila abre su ficha.
     * El conjunto (split, VRF) es un solo commissioning: no salen sus unidades.
     */
    const cuerpo = pestanaEq === 'balanceo' ? balanceo()
      : pestanaEq === 'incidencias' ? `${htmlLineaEstado(f)}${htmlPantallaIncidencias(f)}`
      : pestanaEq === 'fichas' ? `${htmlNotaConjunto(f.conjunto)}
      ${htmlIncidenciaEquipo(f)}
      ${htmlFichas('equipo', 'Fichas del equipo')}
      ${htmlTomaDatos()}
      ${htmlConservadas()}`
      : `${htmlFranjaEquipo(f)}
      ${f.marcasDF && window.RECEPCION_DF ? window.RECEPCION_DF.htmlPanel(f.marcasDF) : ''}
      ${htmlPestanasFicha(f)}
      ${pestFicha === 'docs' || pestFicha === 'plano' || pestFicha === 'firmas' ? '' : htmlFotosRapidasEquipo(f, puede)}
      ${pestFicha === 'docs' ? checklist(f.checklist, f.medicion, puede, 'docs')
        : pestFicha === 'plano' ? `${htmlPlanoEquipo(f)}${htmlFotosEquipo(f, puede)}`
        : pestFicha === 'firmas' ? checklist(f.checklist, f.medicion, puede, 'firmas')
        : `${htmlNotaConjunto(f.conjunto)}
      ${htmlMantenimientoEquipo(f)}
      ${window.CX_MEDIDAS_PARTE ? window.CX_MEDIDAS_PARTE.html(f.equipo && f.equipo.id) : ''}
      ${htmlNumSerie(e, f.conjunto, puede)}
      ${htmlIncidenciaEquipo(f)}
      ${huecoMiniPlano(f)}
      ${htmlFichas('equipo', 'Fichas del equipo')}
      ${htmlEntradaIncidencias()}
      ${htmlUnidadesInteriores(f, puede)}
      ${htmlPrepararArchivo(f)}`}`;
    const sub = [e.planta, [e.marca, e.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    $app.innerHTML = `
      ${pestanaEq === 'balanceo' ? tagFijo(e.tag, tituloMedicion(f), 'ficha-equipo')
        : pestanaEq === 'fichas' ? tagFijo(e.tag, 'Fichas del equipo', 'ficha-equipo')
        : pestanaEq === 'incidencias' ? tagFijo(e.tag, 'Incidencias', 'ficha-equipo')
        : tagFijo(e.tag, sub, 'atras')}
      <div class="densa">${cuerpo}</div>`;
    const fichaHtml = $app.innerHTML;
    if (dosPaneles() && lista && !hoja) {
      $app.innerHTML = `<div class="dos-paneles"><aside class="panel-lista" aria-label="Equipos de la obra">${htmlLista(true)}</aside><div class="panel-ficha">${fichaHtml}</div></div>`;
    }
    const ab = $app.querySelector('.panel-lista li.abierto');
    if (ab) { const d = ab.closest('details.grupo-lista'); if (d && !d.open) d.open = true; try { ab.scrollIntoView({ block: 'center' }); } catch { /* sin desplazamiento */ } }
    C.cargarImagenes($app);
    cargarFotosLocales($app);
    pintarMiniPlano(f);
    if (firmando) prepararLienzo();
    if (pestanaEq === 'balanceo') { restaurarBocas(); restaurarConductos(); restaurarPlano(); latirCrono(); }
    else { bocaAbierta = null; grandeId = null; document.body.classList.remove('sin-scroll'); }
  }

  /* «Balanceo de caudales», «Caudales de extracción»… según lo que se mide. */
  const tituloMedicion = (f) => (f.medicion && f.medicion.titulo) || 'Balanceo de caudales';
  /* 25-nov-2026 (JC: «esa reja tiene que salir dibujada con su color»): medida y sin caudal de proyecto con que
     compararla, en azul (como el escritorio, «Medido»), no en el gris de «Sin medir»; «A REVISAR», en ámbar. */
  const claseMarca = (estado) => (estado === 'dentro' || estado === 'ok' ? 'bien' : estado === 'alto' ? 'alto' : estado === 'bajo' ? 'mal'
    : estado === 'aRevisar' || estado === 'sinFactor' ? 'aviso' : estado === 'medido' || estado === 'sinProyecto' || estado === 'sinTolerancia' ? 'info' : 'neutra');
  /*
   * LA BOCA SIEMPRE EN SU COLOR (16-nov-2026, JC en la UTA-N10-PITCH 03: «No salen
   * bien los difusores con los colores que tienen que salir»). La I1 medía 53 de
   * 326 m³/h (−83,7 %) y salía gris: el servidor no la juzgaba porque no le llegaban
   * las tolerancias. La tolerancia por boca es la que manda el servidor; si no
   * llega, la del perfil de la edición (PERFIL_EDICION) y, sin perfil, ±10 %.
   */
  const tolBocaDe = (tol) => {
    const deEdicion = globalThis.PERFIL_EDICION && globalThis.PERFIL_EDICION.commissioning && globalThis.PERFIL_EDICION.commissioning.tolerancias;
    for (const v of [tol && tol.boca, deEdicion && deEdicion.boca]) { const n = Number(v); if (v !== null && v !== undefined && Number.isFinite(n) && n > 0 && n < 1) return n; }
    return 0.1;
  };
  /* El estado con el que se pinta: el del servidor si la juzga; si no (sin
     tolerancias), el de su desviación con la regla de todas las hojas (|d| ≤ tol). */
  function estadoPintado(b, tol) {
    if (['dentro', 'ok', 'alto', 'bajo', 'aRevisar', 'sinFactor'].includes(b.estado)) return b.estado;
    const q = Number(b.caudal), dis = Number(b.caudalDiseno);
    const d = typeof b.desviacion === 'number' && Number.isFinite(b.desviacion) ? b.desviacion
      : b.caudal !== null && b.caudal !== undefined && Number.isFinite(q) && dis > 0 ? q / dis - 1 : null;
    if (d === null) return b.estado;
    return Math.abs(d) <= tolBocaDe(tol) + 1e-9 ? 'ok' : d > 0 ? 'alto' : 'bajo';
  }

  /*
   * EL PLANO CON SUS BOCAS (15-oct-2026, JC: «la imagen del plano con las
   * bocas»): encima de la lista, una marca por boca donde está de verdad,
   * gris sin medir, verde dentro de tolerancia y roja fuera; cambia mientras
   * se teclea. Tocar una lleva a su boca y pone el foco en M1. «Ampliar» lo
   * abre a pantalla completa, con zoom de dos dedos.
   */
  /* La forma de su tipo de difusor o reja (shared/commissioning/simbolosBoca.js). */
  const simbolo = (b) => (window.SIMBOLOS_BOCA ? window.SIMBOLOS_BOCA.svg(b.tipoId, { titulo: b.tipo || '' }) : '');

  /*
   * UN SOLO PLANO, ARRIBA DEL TODO (3-dic-2026, JC: «no quiero dos planos, uno arriba y otro abajo»).
   * «IFC» es la red del equipo en el modelo (por defecto); «Proyecto» es el plano PDF de planosDifusores con
   * sus bocas. Con varias láminas de proyecto, un selector 1, 2… cambia de una a otra dentro del mismo bloque.
   */
  const planoPintable = (p) => Boolean(p.imagen && (p.todas || p.bocas).some((b) => b.x !== null && b.x !== undefined));
  let vistaPlano = { id: null, modo: 'ifc', lam: 0 };
  function htmlPlanoArriba(f, planosVistos, delCircuito, tol) {
    if (vistaPlano.id !== f.equipo.id) vistaPlano = { id: f.equipo.id, modo: 'ifc', lam: 0 };
    const proy = planosVistos.filter(planoPintable);
    const ifc = htmlRedModelo(f);
    if (!ifc && !proy.length) return '';
    let modo = vistaPlano.modo;
    if (modo === 'proyecto' && !proy.length) modo = 'ifc';
    if (modo === 'ifc' && !ifc) modo = 'proyecto';
    const lam = Math.min(vistaPlano.lam || 0, proy.length - 1);
    const boton = (id, n, off) => `<button role="tab" data-cx="plano-modo" data-modo="${id}" aria-selected="${modo === id}" class="${modo === id ? 'activa' : ''}"${off ? ' disabled' : ''}>${n}</button>`;
    return `<section class="plano-arriba">
      <div class="segmentado" role="tablist" aria-label="Plano">${boton('proyecto', 'Proyecto', !proy.length)}${boton('ifc', 'IFC', !ifc)}</div>
      ${proy.length ? '' : '<p class="nota">Este equipo no tiene plano de proyecto.</p>'}
      ${modo === 'ifc' ? ifc : `${proy.length > 1 ? `<div class="laminas-red">${proy.map((x, i) => `<button class="chip ${i === lam ? 'info' : 'neutra'}" data-cx="plano-lam" data-i="${i}">${i + 1}</button>`).join('')}</div>` : ''}
        <h2>${esc(proy[lam].nombre)}</h2>${htmlPlano(proy[lam], delCircuito, tol)}`}
    </section>`;
  }

  function htmlPlano(p, delCircuito, tol) {
    const conSitio = (p.todas || p.bocas).filter((b) => b.x !== null && b.x !== undefined && b.y !== null && b.y !== undefined);
    if (!planoPintable(p)) return '';
    return `<figure class="plano-bocas" data-plano-fig="${esc(p.id)}">
      <div class="plano-marco" data-paleta="vidaire"><div class="plano-lienzo">
        <img data-src="api/equipo/plano?id=${encodeURIComponent(p.id)}" alt="Plano ${esc(p.nombre)}">
        ${conSitio.map((b) => { const otro = delCircuito && !delCircuito(b); return `<button class="marca-boca ${claseMarca(estadoPintado(b, tol))}${esRetorno(b) ? ' ret' : ''}${otro ? ' otro-circuito' : ''}" style="left:${(b.x * 100).toFixed(2)}%;top:${(b.y * 100).toFixed(2)}%"
          data-cx="ir-boca" data-boca="${esc(claveBoca(p.id, b.id))}"${otro ? ` data-circuito="${esRetorno(b) ? 'retorno' : 'impulsion'}"` : ''} aria-label="Ir a la boca ${esc(b.nombre)}">${simbolo(b)}<span class="rotulo-boca">${esc(b.nombre)}</span></button>`; }).join('')}
        ${(p.ajenas || []).map((b) => `<span class="marca-boca ajena" aria-hidden="true" style="left:${(b.x * 100).toFixed(2)}%;top:${(b.y * 100).toFixed(2)}%">${simbolo({ tipoId: b.tipo })}<span class="rotulo-boca">${esc(b.nombre)}</span></span>`).join('')}
      </div></div>
      <figcaption><span class="leyenda"><i class="neutra"></i>Sin medir <i class="bien"></i>Dentro <i class="mal"></i>Por debajo <i class="alto"></i>Por encima <i class="info"></i>Sin Q proyecto</span>
        <span class="zoom-botones"><button class="enlace" data-cx="zoom-menos" aria-label="Alejar">−</button><button class="enlace" data-cx="zoom-mas" aria-label="Acercar">+</button>
        <button class="enlace" data-cx="plano-grande">Ampliar</button></span>
</figcaption>
    </figure>`;
  }

  /*
   * ZOOM DE PELLIZCO EN EL PLANO (16-oct-2026, JC: «el plano con zoom de
   * pellizco»). Dos dedos acercan y alejan sobre el punto que se pellizca; con
   * zoom, un dedo arrastra el plano (sin zoom, un dedo sigue moviendo la
   * página). Las marcas no crecen: se separan, y así se leen los rótulos que
   * antes se pisaban. El zoom de cada plano se conserva al guardar una boca.
   */
  const vistas = new Map();   /* planoId → { s, x, y } */
  let grandeId = null;        /* el plano abierto a pantalla completa */
  let bocaAbierta = null;     /* la boca cuya tarjeta está abierta abajo */
  const ZOOM_MAX = 8;

  function limitarVista(fig, v) {
    const marco = fig.querySelector('.plano-marco');
    const lz = fig.querySelector('.plano-lienzo');
    if (!marco || !lz) return v;
    const grande = fig.classList.contains('grande');
    v.s = Math.min(ZOOM_MAX, Math.max(1, v.s));
    const mw = marco.clientWidth, mh = marco.clientHeight;
    const w = lz.offsetWidth * v.s, h = lz.offsetHeight * v.s;
    v.x = w > mw ? Math.min(0, Math.max(mw - w, v.x)) : (mw - w) / 2;
    /* Más bajo que el marco, centrado (a pantalla completa y en el marco alto del teléfono). */
    v.y = h > mh ? Math.min(0, Math.max(mh - h, v.y)) : grande || mh > lz.offsetHeight + 1 ? (mh - h) / 2 : 0;
    return v;
  }

  /*
   * EL PLANO GRANDE EN EL TELÉFONO (25-nov-2026, JC con VE-S2.13.1: «Necesitaría que ese mapa se viese más
   * grandecito»). En el móvil el marco del plano ocupa ~58 % del alto de la pantalla (movil.css) y abre encuadrado en
   * las bocas del equipo; con «Solo R2», en esa boca y lo que la rodea. Solo cambia el encuadre (zoom y posición), no
   * las bocas. En pantallas anchas (iPad, web, escritorio) el plano sigue como estaba.
   */
  const ANCHO_TELEFONO = '(max-width: 699px)';
  const planoAlto = (fig) => Boolean(fig && !fig.classList.contains('red-cx') && !fig.classList.contains('grande')
    && window.matchMedia && window.matchMedia(ANCHO_TELEFONO).matches);
  const encuadrados = new Set(); /* planoId ya encuadrado al abrir: al repintar se respeta el zoom que haya */
  const altosMarco = new Map();  /* planoId → alto del marco (px) cuando el plano, ya acercado, no llena el de la hoja de estilos */
  const ALTO_MIN_MARCO = 360;
  function ponerAltoMarco(fig) {
    const marco = fig.querySelector('.plano-marco');
    const a = planoAlto(fig) ? altosMarco.get(fig.dataset.planoFig) : null;
    if (marco) marco.style.height = a ? `${a}px` : '';
  }
  function encuadrar(fig, clave = null) {
    if (!planoAlto(fig)) return false;
    const marco = fig.querySelector('.plano-marco');
    const lz = fig.querySelector('.plano-lienzo');
    const img = lz && lz.querySelector('img');
    if (!marco || !lz || (img && !(img.complete && img.naturalWidth))) return false; /* sin la imagen no hay alto */
    const id = fig.dataset.planoFig;
    if (!clave) { altosMarco.delete(id); marco.style.height = ''; }
    const W = lz.offsetWidth, H = lz.offsetHeight, mw = marco.clientWidth;
    let mh = marco.clientHeight;
    if (!W || !H || !mw || !mh) return false;
    const todas = [...fig.querySelectorAll('.marca-boca[data-boca]')];
    const suyas = todas.filter((m) => !m.classList.contains('otro-circuito'));
    const elegida = clave ? todas.find((m) => m.dataset.boca === clave) : null;
    const pts = (elegida ? [elegida] : suyas.length ? suyas : todas)
      .map((m) => [parseFloat(m.style.left) / 100 * W, parseFloat(m.style.top) / 100 * H]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    if (!pts.length) return false;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    /* Con aire alrededor (los rótulos van a la derecha de la marca); la boca sola, con un tercio del plano de entorno. */
    const minW = W * (elegida ? 0.25 : 0.15);
    const bw = Math.max(x1 - x0, minW) * 1.2 + 48, bh = Math.max(y1 - y0, minW * mh / mw) * 1.2 + 32;
    /* Un plano muy apaisado (un sótano entero) con las bocas de punta a punta cabría a escala 1 en una franja de
       100 px: se abre al menos lo bastante cerca para llenar el marco (hasta ×4) y el resto se ve arrastrando de lado;
       si aun así no llega, el marco se queda a su alto (mínimo 360 px) en vez de dejar bandas en blanco. */
    const sLegible = Math.min(4, 0.9 * mh / H);
    const s = Math.min(ZOOM_MAX, Math.max(1, sLegible, Math.min(mw / bw, mh / bh)));
    if (!clave && H * s < mh - 1) {
      mh = Math.max(ALTO_MIN_MARCO, Math.round(H * s));
      altosMarco.set(id, mh);
      marco.style.height = `${mh}px`;
    }
    const cx = (x0 + x1) / 2 + 12, cy = (y0 + y1) / 2;
    vistas.set(id, { s, x: mw / 2 - cx * s, y: mh / 2 - cy * s });
    aplicarVista(fig);
    return true;
  }
  /* El encuadre de la boca abierta (o de todas) en el plano donde está. */
  function encuadrarBoca(clave) {
    const m = clave && $app.querySelector(`.marca-boca[data-boca="${CSS.escape(clave)}"]`);
    const fig = m ? m.closest('.plano-bocas') : null;
    if (fig) encuadrar(fig, clave);
  }
  function aplicarVista(fig) {
    const id = fig.dataset.planoFig;
    const v = limitarVista(fig, vistas.get(id) || { s: 1, x: 0, y: 0 });
    vistas.set(id, v);
    const lz = fig.querySelector('.plano-lienzo');
    lz.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    lz.style.setProperty('--esc', String(v.s));
    fig.querySelector('.plano-marco').classList.toggle('con-zoom', v.s > 1.001);
  }
  /* Zoom a escala s, quieto el punto (cx, cy) del marco. */
  function zoomEn(fig, s, cx, cy) {
    const id = fig.dataset.planoFig;
    const v = vistas.get(id) || { s: 1, x: 0, y: 0 };
    const s2 = Math.min(ZOOM_MAX, Math.max(1, s));
    const px = (cx - v.x) / v.s, py = (cy - v.y) / v.s;
    vistas.set(id, { s: s2, x: cx - px * s2, y: cy - py * s2 });
    aplicarVista(fig);
  }
  function zoomBoton(boton, factor) {
    const fig = boton.closest('.plano-bocas');
    if (!fig) return;
    const m = fig.querySelector('.plano-marco');
    const v = vistas.get(fig.dataset.planoFig) || { s: 1 };
    zoomEn(fig, v.s * factor, m.clientWidth / 2, m.clientHeight / 2);
  }

  /* Los gestos: con eventos táctiles (en el iPhone, los de puntero los corta
     la página en cuanto empieza a desplazarse) y, en el ordenador, rueda y ratón. */
  let gesto = null;
  let movido = false;
  const relativo = (marco, x, y) => { const r = marco.getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  function empezarGesto(marco, toques) {
    const fig = marco.closest('.plano-bocas');
    const v = { ...(vistas.get(fig.dataset.planoFig) || { s: 1, x: 0, y: 0 }) };
    if (toques.length >= 2) {
      const [a, b] = toques;
      gesto = { fig, marco, tipo: 'pellizco', d0: dist(a, b) || 1, v0: v,
        c0: relativo(marco, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) };
    } else {
      gesto = { fig, marco, tipo: 'arrastre', x0: toques[0].clientX, y0: toques[0].clientY, v0: v };
    }
  }
  function moverGesto(toques) {
    const g = gesto;
    if (g.tipo === 'pellizco' && toques.length >= 2) {
      const [a, b] = toques;
      const s2 = Math.min(ZOOM_MAX, Math.max(1, g.v0.s * (dist(a, b) / g.d0)));
      const c = relativo(g.marco, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      const px = (g.c0.x - g.v0.x) / g.v0.s, py = (g.c0.y - g.v0.y) / g.v0.s;
      vistas.set(g.fig.dataset.planoFig, { s: s2, x: c.x - px * s2, y: c.y - py * s2 });
      movido = true;
      aplicarVista(g.fig);
      return true;
    }
    if (g.tipo === 'arrastre') {
      if (g.pagina) return false;
      const dx = toques[0].clientX - g.x0, dy = toques[0].clientY - g.y0;
      if (Math.abs(dx) + Math.abs(dy) > 6) movido = true;
      if (g.v0.s <= 1.001 && !g.fig.classList.contains('grande')) return false; /* sin zoom: se mueve la página */
      /* 25-nov (plano alto del teléfono): un dedo que va en vertical cuando el plano ya está en su borde mueve la
         página, no el plano: el dedo no se queda atrapado en el marco y la página sigue bajando. */
      if (!g.decidido && (dx || dy)) {
        g.decidido = true;
        if (planoAlto(g.fig) && Math.abs(dy) >= Math.abs(dx)) {
          const lim = limitarVista(g.fig, { s: g.v0.s, x: g.v0.x, y: g.v0.y + dy });
          if (Math.abs(lim.y - g.v0.y) < 0.5) { g.pagina = true; return false; }
        }
      }
      vistas.set(g.fig.dataset.planoFig, { s: g.v0.s, x: g.v0.x + dx, y: g.v0.y + dy });
      aplicarVista(g.fig);
      return true;
    }
    return false;
  }
  $app.addEventListener('touchstart', (ev) => {
    const marco = activa() && ev.target.closest && ev.target.closest('.plano-marco');
    if (!marco) return;
    if (ev.touches.length === 1) movido = false;
    empezarGesto(marco, [...ev.touches]);
  }, { passive: true });
  $app.addEventListener('touchmove', (ev) => {
    if (!gesto) return;
    if (moverGesto([...ev.touches]) && ev.cancelable) ev.preventDefault();
  }, { passive: false });
  const finToque = (ev) => {
    if (!gesto) return;
    if (ev.touches.length) empezarGesto(gesto.marco, [...ev.touches]); else { gesto = null; soltarGesto(); }
  };
  /* El clic que llega justo al soltar un gesto se ignora; el siguiente toque ya vale. */
  let ignorarClicHasta = 0;
  function soltarGesto() { if (movido) ignorarClicHasta = Date.now() + 350; movido = false; }
  $app.addEventListener('touchend', finToque);
  $app.addEventListener('touchcancel', finToque);
  $app.addEventListener('mousedown', (ev) => {
    const marco = activa() && ev.button === 0 && ev.target.closest('.plano-marco');
    if (!marco) return;
    movido = false;
    empezarGesto(marco, [ev]);
    const mover = (e) => { if (gesto) moverGesto([e]); };
    const soltar = () => { gesto = null; soltarGesto(); window.removeEventListener('mousemove', mover); window.removeEventListener('mouseup', soltar); };
    window.addEventListener('mousemove', mover);
    window.addEventListener('mouseup', soltar);
  });
  $app.addEventListener('wheel', (ev) => {
    const marco = activa() && ev.target.closest('.plano-marco');
    if (!marco) return;
    const fig = marco.closest('.plano-bocas');
    const v = vistas.get(fig.dataset.planoFig) || { s: 1 };
    if (!ev.ctrlKey && v.s <= 1.001 && !fig.classList.contains('grande')) return;
    ev.preventDefault();
    const c = relativo(marco, ev.clientX, ev.clientY);
    zoomEn(fig, v.s * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.002)), c.x, c.y);
  }, { passive: false });
  /* Tras arrastrar o pellizcar, soltar encima de una marca no la abre. */
  $app.addEventListener('click', (ev) => {
    if (Date.now() < ignorarClicHasta && ev.target.closest && ev.target.closest('.plano-marco')) { ev.stopPropagation(); ev.preventDefault(); }
    ignorarClicHasta = 0;
  }, true);

  /*
   * UNA SOLA BOCA EN EL LISTADO (23-oct-2026, JC: «si pulsas un difusor, que
   * salga solo ese en el listado»). Al pulsar una marca del plano el listado
   * se filtra a esa boca (la misma ficha de siempre, un único formulario, se
   * guarda igual) con una barra «Solo I17 · Anterior · Siguiente · Ver todas».
   */
  const bocaVisible = () => $app.querySelector('.densa li[data-boca]:not(.fuera-filtro)');
  function abrirHojaBoca(clave, { foco = false } = {}) {
    quitarFiltroBoca();
    const li = $app.querySelector(`.densa li[data-boca="${CSS.escape(clave)}"]`);
    if (!li) { bocaAbierta = null; return; }
    bocaAbierta = clave;
    const ul = li.closest('ul');
    for (const x of ul.querySelectorAll('li[data-boca]')) x.classList.toggle('fuera-filtro', x !== li);
    const nombre = (li.querySelector('.boca-cabeza strong') || {}).textContent || '';
    const barra = document.createElement('div');
    barra.className = 'filtro-boca';
    barra.innerHTML = `<span class="solo">Solo <b></b></span>
      <button class="enlace" data-cx="boca-anterior" aria-label="Boca anterior">‹</button>
      <button class="enlace" data-cx="boca-siguiente" aria-label="Boca siguiente">›</button>
      <button class="enlace" data-cx="cerrar-boca">Ver todas</button>`;
    barra.querySelector('b').textContent = nombre;
    ul.before(barra);
    for (const m of $app.querySelectorAll('.marca-boca.elegida')) m.classList.remove('elegida');
    const marca = $app.querySelector(`.marca-boca[data-boca="${CSS.escape(clave)}"]`);
    if (marca) marca.classList.add('elegida');
    if (foco) {
      const c = casillas(li)[0];
      if (c) { try { c.focus({ preventScroll: true }); } catch (e) { c.focus(); } }
      barra.scrollIntoView({ block: 'nearest' });
    }
  }
  function quitarFiltroBoca() {
    for (const f of $app.querySelectorAll('.filtro-boca')) f.remove();
    for (const x of $app.querySelectorAll('li.fuera-filtro')) x.classList.remove('fuera-filtro');
  }
  function cerrarHojaBoca({ seguir = false } = {}) {
    if (!seguir) bocaAbierta = null;
    /* Lo tecleado se guarda al salir: quitar el foco dispara el guardado. */
    const li = bocaVisible();
    if (li && li.contains(document.activeElement)) document.activeElement.blur();
    quitarFiltroBoca();
    for (const m of $app.querySelectorAll('.marca-boca.elegida')) m.classList.remove('elegida');
  }
  /* La boca de al lado, en el orden de la lista. */
  function bocaVecina(paso) {
    const claves = [...$app.querySelectorAll('.densa li[data-boca]')].map((x) => x.dataset.boca);
    const sig = claves[claves.indexOf(bocaAbierta) + paso];
    /* El foco pasa a la boca vecina solo si ya se estaba escribiendo (Intro); con ‹ › no se abre el teclado. */
    const escribiendo = Boolean(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.punto);
    if (sig) { abrirHojaBoca(sig, { foco: escribiendo }); encuadrarBoca(sig); }
  }

  /* Tocar una boca del plano la abre SIN foco: el teclado del iPhone solo sale
     cuando se toca una casilla (JC, 8-nov: el teclado tapaba el plano y la
     pantalla saltaba). El foco automático era la causa. */
  function irABoca(clave) {
    abrirHojaBoca(clave, { foco: false });
    encuadrarBoca(clave);
  }

  /* Tras repintar la ficha: el zoom de cada plano, la pantalla completa y la tarjeta abierta, como estaban. */
  function restaurarPlano() {
    for (const fig of $app.querySelectorAll('.plano-bocas[data-plano-fig]')) {
      if (fig.dataset.planoFig === grandeId) {
        fig.classList.add('grande');
        const b = fig.querySelector('[data-cx="plano-grande"]');
        if (b) b.textContent = 'Cerrar';
      }
      ponerAltoMarco(fig);
      aplicarVista(fig);
      /* El teléfono abre el plano encuadrado en sus bocas, una vez: luego manda el zoom que se deje. */
      const id = fig.dataset.planoFig;
      const encuadre = () => { if (!encuadrados.has(id) && encuadrar(fig)) { encuadrados.add(id); if (bocaAbierta) encuadrar(fig, bocaAbierta); } };
      encuadre();
      /* La imagen llega después: con su alto ya puesto, se vuelve a encajar. */
      const img = fig.querySelector('img');
      if (img) img.addEventListener('load', () => { aplicarVista(fig); encuadre(); }, { once: true });
    }
    if (!grandeId) document.body.classList.remove('sin-scroll');
    if (bocaAbierta) abrirHojaBoca(bocaAbierta);
  }

  function planoGrande(boton) {
    const fig = boton.closest('.plano-bocas');
    if (!fig) return;
    if (fig.classList.contains('grande')) { cerrarPlanoGrande(fig); return; }
    fig.classList.add('grande');
    ponerAltoMarco(fig); /* a pantalla completa, el marco sin el alto del teléfono */
    grandeId = fig.dataset.planoFig;
    boton.textContent = 'Cerrar';
    document.body.classList.add('sin-scroll');
    /* Se abre ya acercado (al 250 %, como antes), sobre el centro. */
    const m = fig.querySelector('.plano-marco');
    vistas.set(grandeId, { s: 1, x: 0, y: 0 });
    aplicarVista(fig);
    /* La red del modelo abre encajada entera: se acerca con el pellizco. */
    if (!fig.classList.contains('red-cx')) zoomEn(fig, 2.5, m.clientWidth / 2, m.clientHeight / 2);
  }
  function cerrarPlanoGrande(fig) {
    fig.classList.remove('grande');
    grandeId = null;
    const b = fig.querySelector('[data-cx="plano-grande"]');
    if (b) b.textContent = 'Ampliar';
    document.body.classList.remove('sin-scroll');
    ponerAltoMarco(fig);
    vistas.set(fig.dataset.planoFig, { s: 1, x: 0, y: 0 });
    aplicarVista(fig);
    if (encuadrar(fig) && bocaAbierta) encuadrar(fig, bocaAbierta);
  }

  /*
   * EL CONJUNTO (split, VRF) ES UN SOLO COMMISSIONING (JC, 28-oct-2026): sin
   * fichas de unidad exterior ni interior; en las fichas, una línea lo dice.
   */
  function htmlNotaConjunto(cj) {
    if (!cj || !cj.unidades || cj.unidades.length < 2) return '';
    const que = cj.clase === 'par' ? 'Split' : 'VRF';
    return `<p class="nota nota-conjunto">${que}: un solo commissioning para ${esc(cj.unidades.map((u) => u.tag).join(' + '))}. ${chipEnvio(cj.envio, cj.completo, cj.ensayoFalta)}</p>
      ${cj.falta && cj.falta.length && !cj.completo ? `<p class="nota aviso">Falta en el conjunto: ${esc(cj.falta.join(', '))}</p>` : ''}`;
  }

  /* La entrada a las fichas: lo que lleva el equipo y cuántas están hechas. */
  function htmlEntradaFichas() {
    const ok = fichasEq && fichasEq.ok !== false;
    const fs = ok ? (fichasEq.fichas || []).filter((x) => !x.conservada) : [];
    const bal = ficha && tieneBalanceo(ficha) && !fs.some((x) => x.clase === 'balanceo') ? [tituloMedicion(ficha)] : [];
    const nombres = [...fs.map((x) => x.nombre), ...bal];
    const hechas = fs.filter((x) => x.estado === 'completa' || x.estado === 'firmada').length;
    const chip = ok && fs.length ? `<span class="chip ${hechas === fs.length ? 'bien' : 'neutra'}">${hechas}/${fs.length}</span>` : '';
    const sub = !fichasEq ? 'Cargando las fichas…'
      : !ok ? fichasEq.error
      : nombres.length ? nombres.map((n) => n.charAt(0).toUpperCase() + n.slice(1).toLowerCase()).join(' · ')
      : 'Este equipo no tiene familia asignada: se le pone en el ordenador (Puesta en marcha).';
    return `<section id="fichas-equipo" data-plegable>
      <h2>Fichas del equipo <span class="cuenta">${ok ? nombres.length : ''}</span></h2>
      <ul class="lista-ios"><li><button class="fila-ios" data-cx="ver-fichas">
        <div class="fila-principal"><strong>${ok && fs.length ? `${hechas} de ${fs.length} hechas` : ok && nombres.length ? 'Sin empezar' : 'Abrir'}</strong><span>${chip}</span></div>
        <div class="sub">${esc(sub)}</div>
      </button></li></ul>
    </section>`;
  }

  /*
   * LAS FOTOS DEL EQUIPO: un toque en «Placa» o «Vista general» abre la
   * cámara y la foto se guarda ya, con ese pie y la hora. Sin pasos de más.
   */
  const PIES_FOTO = ['Placa', 'Vista general', 'Otra'];
  /*
   * TODAS LAS FOTOS DEL EQUIPO (29-oct-2026, JC: «acabo de hacer una foto del
   * equipo tras el checklist y al volver no aparece ninguna foto»). El servidor
   * manda las de todas las unidades del conjunto y las de sus fichas, cada una
   * con su origen; aquí se suman las que siguen en la cola del teléfono (foto
   * del equipo sin subir o foto de una ficha aún en su borrador), con su
   * miniatura sacada del propio teléfono.
   */
  const unidadesDe = (f) => (f.conjunto && f.conjunto.unidades && f.conjunto.unidades.length ? f.conjunto.unidades.map((u) => u.id) : [f.equipo.id]);
  function fotosEnCola(f) {
    if (!COLA || !AG || !f || !f.equipo) return [];
    const fuera = [];
    for (const id of unidadesDe(f)) {
      for (const k of COLA.claves(`fotoEquipo.${id}.`)) {
        const b = AG.leer(k);
        for (const x of (b && b.fotos) || []) if (x && x.local) fuera.push({ local: x.local, pie: x.pie || '', hora: x.hora || '', origen: 'equipo', ficha: null });
      }
    }
    for (const r of f.fichasConFotos || []) {
      const b = AG.leer(claveBorrador(r));
      for (const x of (b && b.fotos) || []) if (x && x.local) fuera.push({ local: x.local, pie: x.pie || '', hora: x.hora || '', origen: 'ficha', ficha: r.nombre });
    }
    return fuera;
  }
  /* De dónde viene cada foto: «Checklist split», «UE»… (nada si es de este mismo equipo). */
  const origenFoto = (x) => [x.ficha ? fichaCorta(x.ficha) : null, x.unidad].filter(Boolean).join(' · ');
  const fichaCorta = (n) => { const t = String(n || '').trim(); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); };
  /*
   * FOTOS AL ABRIR EL EQUIPO (16-nov-2026, JC en obra: «echo de menos los botones
   * para las fotos al abrir el equipo, de la galería y con la cámara»). En la vista
   * por defecto, bajo las pestañas: «Cámara» (foto al momento) y «Galería» (varias),
   * con el contador y las últimas miniaturas. Misma función y misma cola sin red
   * que los botones de la pestaña «Plano · Fotos» (data-cx="foto-equipo").
   */
  function htmlFotosRapidasEquipo(f, puede) {
    if (!puede) return '';
    const fotos = f.fotos || [];
    const enCola = fotosEnCola(f);
    const total = fotos.length + enCola.length;
    /* 10-dic (JC): al tocar una miniatura se ve en grande y, si es del equipo, se puede quitar. */
    const mini = [...enCola.map((x) => `<img data-local="${esc(x.local)}" data-cx="ver-mini-foto" alt="${esc(x.pie || 'Foto')}">`),
      ...fotos.slice(-4).reverse().map((x) => `<img data-src="${esc(x.url || `api/equipo/foto?id=${encodeURIComponent(x.id)}`)}" data-cx="ver-mini-foto" data-id="${esc(x.id)}"${(x.origen || 'equipo') === 'equipo' ? ' data-quitable="1"' : ''} alt="${esc(x.pie || 'Foto')}">`)].slice(0, 4);
    return `<div class="fotos-al-abrir" aria-label="Fotos del equipo">
      <button type="button" class="boton secundario" data-cx="foto-equipo" data-pie="" data-camara="1"><i class="ic ic-camara"></i>Cámara</button>
      <button type="button" class="boton secundario" data-cx="foto-equipo" data-pie="" data-galeria="1"><i class="ic ic-galeria"></i>Galería</button>
      <span class="cuenta-fotos"><b class="cifra">${total}</b> foto${total === 1 ? '' : 's'}${enCola.length ? ` · ${enCola.length} sin subir` : ''}</span>
      ${mini.length ? `<span class="mini-fotos">${mini.join('')}</span>` : ''}
    </div>`;
  }
  /* Dónde se hizo la foto, discreto: cerca / lejos del sitio del equipo en el plano calibrado; sin calibrar, solo las coordenadas. */
  function geoFoto(x, f) {
    if (x.lat == null || x.lon == null) return '';
    const pf = f.posicionFoto;
    const pre = x.precision != null ? ` ±${Math.round(x.precision)} m` : '';
    const coord = `${Number(x.lat).toFixed(5)}, ${Number(x.lon).toFixed(5)}${pre}`;
    if (pf && pf.fotoId === x.id && pf.distanciaM != null) {
      const cerca = pf.estado === 'coincide' || pf.estado === 'movido' || pf.distanciaM <= Math.max(10, Math.round(x.precision || 0));
      return `<span class="geo-foto ${cerca ? 'cerca' : 'lejos'}" title="${esc(coord)}">${cerca ? 'En su sitio' : `A ${pf.distanciaM} m del plano`}</span>`;
    }
    return `<span class="geo-foto" title="${esc(coord)}">${esc(coord)}</span>`;
  }
  /* El equipo según la foto: ya movido (se puede deshacer) o propuesto (se acepta o no). */
  function avisoPosicionFoto(f, puede) {
    const pf = f.posicionFoto;
    if (!pf || !puede) return '';
    if (pf.estado === 'movido') return `<p class="nota aviso-posicion-foto">Colocado en el plano según la foto (GPS). <button class="enlace" data-cx="foto-deshacer">Deshacer</button></p>`;
    if (pf.estado === 'propuesta' && pf.distanciaM != null) return `<p class="nota aviso-posicion-foto">Posición según la foto: a ${pf.distanciaM} m; ¿colocar aquí? <button class="enlace" data-cx="foto-colocar" data-foto="${esc(pf.fotoId)}">Colocar</button></p>`;
    return '';
  }
  function htmlFotosEquipo(f, puede) {
    const fotos = f.fotos || [];
    const enCola = fotosEnCola(f);
    const total = fotos.length + enCola.length;
    const pieDe = (x) => esc([x.pie, x.hora].filter(Boolean).join(' · ') || 'Foto');
    const marca = (x) => { const o = origenFoto(x); return o ? `<span class="origen-foto">${esc(o)}</span>` : ''; };
    /* La localización en plano (29-oct-2026, JC): el recorte del plano, delante de las fotos hechas. */
    const pe = f.planoEquipo;
    const loc = (f.localizacion || []).filter((x) => !pe || (pe.ok ? !x.clase : false)).map((x) => `<li class="localizacion-plano"><img data-src="${esc(x.url)}" alt="Localización en plano">
        <div class="pie"><span>${esc(x.pie || 'Localización en plano')}</span></div></li>`).join('');
    /* Sin símbolo en el dibujo, la marca está en el rótulo (5-nov-2026): no se pinta, se dice. */
    const pc = f.localizacionPorConfirmar || [];
    const porConfirmar = pc.length ? `<p class="nota localizacion-por-confirmar">Localización en plano por confirmar: ${esc(pc.map((u) => `${u.etiqueta}${u.planta ? ` (${u.planta})` : ''}`).join(', '))} — ${esc(pc[0].motivo)}.</p>` : '';
    return `<h2>Fotos del equipo <span class="cuenta">${total}</span></h2>
      ${avisoPosicionFoto(f, puede)}
      ${porConfirmar}
      ${enCola.length ? `<p class="nota">${marcaAG('sinRed')} ${enCola.length === 1 ? 'Una foto está' : `${enCola.length} fotos están`} solo en el móvil: se subirá${enCola.length === 1 ? '' : 'n'} sola${enCola.length === 1 ? '' : 's'} al volver la conexión.</p>` : ''}
      ${total || loc ? `<ul class="fotos-equipo">${loc}${fotos.map((x) => `<li><img data-src="${esc(x.url || `api/equipo/foto?id=${encodeURIComponent(x.id)}`)}" alt="${esc(x.pie || 'Foto')}">
        <div class="pie"><span>${pieDe(x)}</span>${marca(x)}${geoFoto(x, f)}${puede && (x.origen || 'equipo') === 'equipo' ? `<button class="enlace mal" data-cx="quitar-foto-equipo" data-id="${esc(x.id)}">Quitar</button>` : ''}</div></li>`).join('')}${enCola.map((x) => `<li class="en-movil"><img data-local="${esc(x.local)}" alt="${esc(x.pie || 'Foto')}">
        <div class="pie"><span>${pieDe(x)}</span>${marca(x)}<span class="origen-foto">En el móvil</span></div></li>`).join('')}</ul>` : ''}
      ${puede ? `<div class="fila-botones fotos-rapidas">
        ${PIES_FOTO.map((pie) => `<button class="boton secundario" data-cx="foto-equipo" data-pie="${esc(pie)}"><i class="ic ic-camara"></i>${esc(pie)}</button>`).join('')}
        <button class="boton secundario" data-cx="foto-equipo" data-pie="" data-galeria="1">De la galería</button>
      </div>` : ''}`;
  }
  /*
   * LAS UNIDADES INTERIORES DEL VRF (29-oct-2026, JC: «una tarjeta con las
   * unidades interiores ahí y poder asociarle toma de datos a cada una y foto.
   * La foto se coge al terminar de tomar datos y sale miniatura ahí, y la toma
   * de datos con un botón antes de la miniatura de la foto»). Entre «Fichas del
   * equipo» y «Fotos del equipo»: una fila por UI con su TAG corto, su sala, el
   * estado de su toma, el botón y, a la derecha, la miniatura de su foto (o el
   * hueco con la cámara). La foto es una foto del equipo de ESA UI (fotosEquipo
   * con su id), con la misma cola sin conexión que las demás.
   * Abierta una UI: solo su fila, y el enlace a su unidad exterior.
   */
  /* «Placa · UI 01»: el TAG corto de la UI en el pie (el largo ya lo lleva la unidad de la foto). */
  const rotuloUi = (tag) => { const m = /(?:^|[\s·-])UI\s*0*(\d+)\s*$/i.exec(String(tag || '')); return m ? `UI ${m[1].padStart(2, '0')}` : String(tag || ''); };
  const pieFotoUi = (tag) => ['Placa', rotuloUi(tag)].filter(Boolean).join(' · ');
  /* La foto de una UI: la que sigue en el teléfono sin subir (la más nueva) o la del servidor. */
  function fotoDeUi(f, equipoId) {
    if (COLA && AG) {
      const ks = COLA.claves(`fotoEquipo.${equipoId}.`).sort();
      for (let n = ks.length - 1; n >= 0; n--) {
        const b = AG.leer(ks[n]);
        const x = ((b && b.fotos) || []).find((y) => y && y.local);
        if (x) return { local: x.local, clave: ks[n], pie: x.pie || '' };
      }
    }
    const u = ((f && f.conjunto && f.conjunto.unidades) || []).find((y) => y.id === equipoId);
    return u && u.foto ? u.foto : null;
  }
  function htmlUnidadesInteriores(f, puede) {
    const cj = f.conjunto;
    if (!cj || !fichasEq || fichasEq.ok === false) return '';
    const todas = (fichasEq.fichas || []).map((x, i) => [x, i]).filter(([x]) => !x.conservada && x.papel === 'UI' && x.unidadId);
    if (!todas.length) return '';
    const abierta = todas.some(([x]) => x.unidadId === f.equipo.id);
    const filas = abierta ? todas.filter(([x]) => x.unidadId === f.equipo.id) : todas;
    const hecha = (x) => ['completa', 'firmada'].includes(estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma));
    const completas = todas.filter(([x]) => hecha(x)).length;
    const ue = (cj.unidades || []).find((u) => u.papel === 'UE');
    const corto = (x) => rotuloUi(x.unidadTag) || 'UI';
    return `<section id="unidades-interiores" data-plegable>
      <h2>Unidades interiores <span class="cuenta">${abierta ? (todas.length > 1 ? `${corto(filas[0][0])} de ${todas.length}` : corto(filas[0][0])) : `1 UE + ${todas.length} UI · ${completas} completas`}</span></h2>
      <ul class="lista-ios filas-ui">${filas.map(([x, i]) => {
        const foto = fotoDeUi(f, x.unidadId);
        const img = foto ? (foto.local ? `<img data-local="${esc(foto.local)}" alt="Foto ${esc(corto(x))}">` : `<img data-src="${esc(foto.url)}" alt="Foto ${esc(corto(x))}">`) : '';
        const mini = foto
          ? `<button type="button" class="miniatura-ui${foto.local ? ' en-movil' : ''}" data-cx="foto-ui-grande" data-equipo="${esc(x.unidadId)}" aria-label="Ver la foto de ${esc(corto(x))}">${img}</button>`
          : puede ? `<button type="button" class="miniatura-ui hueco" data-cx="foto-equipo" data-equipo="${esc(x.unidadId)}" data-pie="${esc(pieFotoUi(x.unidadTag))}" aria-label="Foto de la placa de ${esc(corto(x))}"><i class="ic ic-camara"></i><span>Foto placa</span></button>`
          : '<span class="miniatura-ui hueco apagada"></span>';
        return `<li class="fila-ui">
          <div class="ui-datos"><strong>${esc(corto(x))}</strong>${chipFicha(x.estado, x.resultado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma)}<span class="sub">${esc(x.unidadSala || 'Sin sala')} · ${valorSerie((cj.unidades || []).find((y) => y.id === x.unidadId) || { id: x.unidadId, tag: x.unidadTag }, puede, 'Nº serie ')}</span></div>
          <button type="button" class="boton secundario ui-toma" data-cx="hoja" data-i="${i}">${hecha(x) || bloqueosDe(f).length ? 'Ver datos' : 'Toma de datos'}</button>
          ${mini}
        </li>`;
      }).join('')}</ul>
      ${abierta && ue ? `<p class="nota">Ud. exterior asociada: <button type="button" class="enlace" data-cx="equipo" data-id="${esc(ue.id)}">${esc(ue.tag)}</button></p>` : ''}
      ${abierta ? '' : `<div class="ver-hoja"><button type="button" class="enlace" data-cx="pdf-uis">Ver hoja de la UE y las UIs</button><span class="chip ${completas === todas.length ? 'bien' : 'aviso'}">${completas === todas.length ? 'Definitiva' : 'Borrador'}</span></div>`}
    </section>`;
  }
  /* La foto de una UI en grande, con rehacer, otra foto y quitar. */
  function fotoUiGrande(equipoId) {
    const foto = fotoDeUi(ficha, equipoId);
    if (!foto) return;
    const fila = ((fichasEq && fichasEq.fichas) || []).find((x) => x.unidadId === equipoId && x.papel === 'UI');
    const tag = fila ? fila.unidadTag : '';
    cerrarFotoUi();
    const capa = document.createElement('div');
    capa.className = 'visor-foto-ui';
    capa.id = 'visor-foto-ui';
    capa.innerHTML = `<div class="visor-cabeza"><strong>${esc(tag || 'Foto')}</strong><button type="button" class="enlace" data-ui-visor="cerrar">Cerrar</button></div>
      ${foto.local ? `<img data-local="${esc(foto.local)}" alt="${esc(tag)}">` : `<img data-src="${esc(foto.url)}" alt="${esc(tag)}">`}
      ${foto.local ? '<p class="nota">Solo en el móvil: se subirá sola al volver la conexión.</p>' : ''}
      ${ficha && ficha.puedeMedir ? `<div class="fila-botones">
        <button type="button" class="boton secundario" data-ui-visor="rehacer"><i class="ic ic-camara"></i>Rehacer</button>
        <button type="button" class="boton secundario" data-ui-visor="otra"><i class="ic ic-camara"></i>Otra foto</button>
        <button type="button" class="boton secundario mal" data-ui-visor="quitar">Quitar</button>
      </div>` : ''}`;
    document.body.appendChild(capa);
    document.body.classList.add('sin-scroll');
    C.cargarImagenes(capa);
    cargarFotosLocales(capa);
    capa.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-ui-visor]');
      if (!b) return;
      const que = b.dataset.uiVisor;
      if (que === 'cerrar') { cerrarFotoUi(); return; }
      if (que === 'otra') {
        C.elegirFoto(true).then((a) => { if (a) guardarFotoEquipo(a, equipoId, ['Otra', rotuloUi(tag)].filter(Boolean).join(' · ')); });
        cerrarFotoUi();
        return;
      }
      if (que === 'rehacer') {
        /* La nueva primero; la vieja se quita solo cuando la nueva ya está a salvo. */
        C.elegirFoto(true).then((a) => {
          if (!a) return;
          if (foto.local) { quitarFotoUiLocal(foto); guardarFotoEquipo(a, equipoId, pieFotoUi(tag)); return; }
          guardarFotoEquipo(a, equipoId, pieFotoUi(tag), null, { despues: () => quitarFotoUiServidor(foto.id, true) });
        });
        cerrarFotoUi();
        return;
      }
      if (que === 'quitar') {
        if (!(await C.confirmar(`¿Quitar la foto de ${tag || 'esta unidad'}?`, '', 'Sí, quitar'))) return;
        cerrarFotoUi();
        if (foto.local) { quitarFotoUiLocal(foto); if (activa() && ficha && !hoja) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); } }
        else quitarFotoUiServidor(foto.id);
      }
    });
  }
  function cerrarFotoUi() {
    const v = document.getElementById('visor-foto-ui');
    if (v) { v.remove(); document.body.classList.remove('sin-scroll'); }
  }
  function quitarFotoUiLocal(foto) {
    if (!AG || !foto.clave || fotosEquipoEnCurso.has(foto.clave)) return;
    AG.borrar(foto.clave);
    if (foto.local) AG.borrarFoto(foto.local);
  }
  async function quitarFotoUiServidor(id, callado = false) {
    try {
      const r = await C.postJson('api/equipo/fotos/quitar', { id, vista: ficha ? ficha.equipo.id : '' });
      if (!r.ok) throw new Error(r.error);
      if (ficha && r.equipo && r.equipo.id === ficha.equipo.id) ficha = r;
      if (activa() && ficha && !hoja) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    } catch (e) { if (!callado) C.aviso(e.message); }
  }

  /* Las miniaturas de las fotos que siguen en el teléfono (IndexedDB). */
  function cargarFotosLocales(raiz) {
    if (!AG) return;
    for (const img of raiz.querySelectorAll('img[data-local]')) {
      const k = img.dataset.local;
      img.removeAttribute('data-local');
      img.classList.add('cargando');
      AG.leerFoto(k).then((b) => {
        img.classList.remove('cargando');
        if (b) { try { img.src = URL.createObjectURL(b); return; } catch { /* sin vista */ } }
        img.classList.add('sin-foto');
      }, () => { img.classList.remove('cargando'); img.classList.add('sin-foto'); });
    }
  }

  /*
   * LA FOTO DEL EQUIPO, EN EL TELÉFONO ANTES QUE NADA (JC, 28-oct): se guarda
   * en el móvil al hacerla (`cx.borrador.fotoEquipo.<equipo>.<n>` + IndexedDB)
   * y luego se sube. Sin red, se queda y la cola la sube sola al volver.
   */
  const fotosEquipoEnCurso = new Set();
  async function fotoEquipo(boton) {
    if (!ficha) return;
    const archivos = await AG.elegirFotos(!boton.dataset.galeria);
    if (!archivos.length || !ficha) return;
    /* data-equipo: la foto de una UI hecha desde la pantalla de su UE (VRF). */
    const equipoId = boton.dataset.equipo || ficha.equipo.id;
    const pie = boton.dataset.pie === 'Otra' ? '' : boton.dataset.pie;
    await AG.porLotes(archivos, (archivo) => guardarFotoEquipo(archivo, equipoId, pie, boton), 'Subiendo');
  }
  /* Tocar ✓/✗ de un documento: se elige el archivo (foto o PDF), se sube y se PONE como ese documento del equipo. */
  async function documentoEquipo(boton) {
    if (!ficha) return;
    const [archivo] = await AG.elegirFotos(false, { documento: true });
    if (!archivo || !ficha) return;
    const vista = ficha.equipo.id;
    boton.disabled = true;
    try {
      const id = await C.subirFoto(archivo);
      const r = await C.postJson('api/equipo/documento', { equipoId: vista, tipo: boton.dataset.tipo, id });
      if (!r.ok) throw new Error(r.error);
      if (ficha && ficha.equipo.id === vista) ficha = r;
      if (!activa() || !ficha || ficha.equipo.id !== vista || hoja) return;
      const y = window.scrollY;
      pintarFicha();
      window.scrollTo(0, y);
      C.aviso('Documento guardado.');
    } catch (e) { boton.disabled = false; C.aviso(e.message || 'No se ha podido subir el documento.'); }
  }
  /* Coordenadas de la foto: las del EXIF si las trae; si no, la posición del móvil (máx. 4 s). Nunca bloquea ni falla. */
  async function coordenadasDeFoto(archivo) {
    const FG = window.FOTO_GEO;
    if (!FG) return null;
    try {
      const buf = new Uint8Array(await archivo.slice(0, 131072).arrayBuffer());
      const ex = FG.leerExifGps(buf);
      if (ex) return { lat: ex.lat, lon: ex.lon, precision: null, tomadaEn: new Date().toISOString() };
    } catch { /* sin EXIF legible */ }
    if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
    return new Promise((ok) => {
      const fin = setTimeout(() => ok(null), 4000);
      try {
        navigator.geolocation.getCurrentPosition((p) => {
          clearTimeout(fin);
          const g = FG.normalizar({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy });
          ok(g ? { lat: g.lat, lon: g.lon, precision: g.precision, tomadaEn: new Date(p.timestamp || Date.now()).toISOString() } : null);
        }, () => { clearTimeout(fin); ok(null); }, { enableHighAccuracy: true, timeout: 3500, maximumAge: 15000 });
      } catch { clearTimeout(fin); ok(null); }
    });
  }
  /* Acepta la posición que propone la foto, o la deshace (solo se mueve el equipo fotografiado). */
  async function colocarPorFoto(boton, que) {
    boton.disabled = true;
    try {
      const r = await C.postJson(que === 'foto-colocar' ? 'api/equipo/foto-colocar' : 'api/equipo/foto-deshacer', { equipoId: ficha.equipo.id, fotoId: boton.dataset.foto || null });
      if (!r.ok) throw new Error(r.error);
      C.aviso(que === 'foto-colocar' ? 'Equipo colocado en el plano.' : 'Posición anterior recuperada.');
      await abrir(ficha.equipo.id, { quieto: true });
    } catch (e) { C.aviso(e.message || 'No se ha podido.'); boton.disabled = false; }
  }
  /* Guarda la foto en el teléfono, la sube y la une al equipo (o a la UI de un VRF). */
  async function guardarFotoEquipo(archivo, equipoId, pie, boton = null, { despues = null } = {}) {
    if (!ficha) return;
    const vista = ficha.equipo.id;
    const clave = `fotoEquipo.${equipoId}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    /* Dónde se hizo (19-nov, JC): EXIF o posición del móvil; sin permiso o sin señal, la foto se guarda igual sin coordenadas. */
    const geoP = coordenadasDeFoto(archivo); /* del original: la reducida ya no trae EXIF */
    const foto = AG ? await AG.fotoNueva(archivo, { id: null, pie, hora: ahoraEs() }) : { id: null, pie, hora: ahoraEs(), archivo };
    const apuntar = () => { if (AG) AG.guardar(clave, { equipoId, fotos: AG.fotosParaGuardar([foto]) }); };
    apuntar();
    fotosEquipoEnCurso.add(clave);
    if (boton) boton.disabled = true;
    /* Ya en el teléfono: la miniatura sale aunque no haya red. */
    /* Para todo equipo, no solo la UI de un VRF (29-oct, JC: «el contador se queda en 0»). */
    if (activa() && ficha && ficha.equipo.id === vista && !hoja) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    /* Las coordenadas (hasta 4 s si hay que pedir la posición) ya no hacen esperar a la miniatura: se unen antes de subir. */
    Object.assign(foto, (await geoP) || {});
    apuntar();
    try {
      const r = await mandarFotoEquipo(equipoId, foto, apuntar, vista);
      if (AG) AG.borrar(clave); else if (foto.url) URL.revokeObjectURL(foto.url);
      if (ficha && ficha.equipo.id === vista) ficha = r;
      leerPlacaSiToca(r, equipoId, foto.archivo);
      if (despues) await despues();
      if (!activa() || !ficha || ficha.equipo.id !== vista || hoja) return;
      const y = window.scrollY;
      pintarFicha();
      window.scrollTo(0, y);
    } catch (e) {
      if (boton) boton.disabled = false;
      if (AG && AG.sinRed(e)) {
        C.aviso('Sin conexión: la foto queda guardada en el móvil y se subirá sola.');
        if (COLA) COLA.masTarde();
        if (activa() && ficha && ficha.equipo.id === vista && !hoja) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
      } else C.aviso(e.message);
    } finally { fotosEquipoEnCurso.delete(clave); }
  }
  /* Sube la foto (desde el teléfono si hace falta) y la une al equipo. */
  async function mandarFotoEquipo(equipoId, foto, apuntar = () => {}, vista = null) {
    const subir = async () => {
      const blob = foto.archivo || (AG && foto.local ? await AG.leerFoto(foto.local) : null);
      if (!blob) throw new Error('La foto ya no está en el teléfono: vuelve a hacerla.');
      foto.archivo = blob;
      foto.id = await C.subirFoto(blob);
      apuntar();
    };
    if (!foto.id) await subir();
    const unir = () => C.postJson('api/equipo/fotos', { equipoId, ...(vista ? { vista } : {}), fotos: [{ id: foto.id, pie: foto.pie, hora: foto.hora, ...(foto.lat != null ? { lat: foto.lat, lon: foto.lon, precision: foto.precision, tomadaEn: foto.tomadaEn } : {}) }] });
    let r = await unir();
    /* El ordenador olvidó la foto en espera (app cerrada): se vuelve a subir desde el teléfono. */
    if (!r.ok && /ya no está/i.test(String(r.error || ''))) { foto.id = null; await subir(); r = await unir(); }
    if (!r.ok) throw new Error(r.error);
    return r;
  }
  async function enviarFotoEquipoPendiente(clave, b) {
    if (fotosEquipoEnCurso.has(clave)) return false;
    const [foto] = AG ? await AG.restaurarFotos((b && b.fotos) || []) : [];
    if (!foto || !foto.archivo || !b.equipoId) { if (AG) AG.borrar(clave); return true; }
    fotosEquipoEnCurso.add(clave);
    try {
      const r = await mandarFotoEquipo(b.equipoId, foto, () => AG.guardar(clave, { equipoId: b.equipoId, fotos: AG.fotosParaGuardar([foto]) }));
      AG.borrar(clave);
      if (foto.url) { try { URL.revokeObjectURL(foto.url); } catch { /* nada */ } }
      leerPlacaSiToca(r, b.equipoId, foto.archivo);
      if (ficha && ficha.equipo.id === b.equipoId) {
        ficha = r;
        if (activa() && !hoja && !escribiendoEnApp()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
      } else if (ficha && unidadesDe(ficha).includes(b.equipoId)) {
        /* Era de la otra unidad del split: se relee el equipo que está abierto. */
        refrescarEquipo(ficha.equipo.id);
      }
      return true;
    } catch { return false; } finally { fotosEquipoEnCurso.delete(clave); }
  }

  /* Hasta que alguien verifica la instalación, el equipo solo cuenta para la documentación (22-oct). */
  async function verificarInstalacion(boton) {
    boton.disabled = true;
    try {
      const r = await C.postJson('api/equipo/instalacion', { equipoId: ficha.equipo.id, verificada: true });
      if (!r.ok) throw new Error(r.error);
      await abrir(ficha.equipo.id, { quieto: true });
    } catch (e) { C.aviso(e.message); boton.disabled = false; }
  }

  async function quitarFotoEquipo(boton, yaConfirmado = false) {
    if (!yaConfirmado && !(await C.confirmar('¿Quitar esta foto del equipo?', '', 'Sí, quitar'))) return;
    try {
      const r = await C.postJson('api/equipo/fotos/quitar', { id: boton.dataset.id, vista: ficha ? ficha.equipo.id : '' });
      if (!r.ok) throw new Error(r.error);
      ficha = r;
      if (activa()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    } catch (e) { C.aviso(e.message); }
  }

  /*
   * EL EQUIPO DE MEDIDA (15-oct-2026, JC: «estas mediciones no han sido con
   * balómetro sino con anemómetro»). Se elige para todo el equipo de una vez,
   * arriba, y cada boca puede cambiarlo.
   *   · ANEMÓMETRO: de 1 a 4 lecturas (M1–M4, m/s); Q = v̄ × Ak × 3600. Si el
   *     aparato da su propio caudal, se apunta en «Q del aparato» y manda ese.
   *   · BALÓMETRO: se apunta el caudal, sin Ak.
   */
  const claveBoca = (plano, punto) => `${plano}|${punto}`;
  const comaD = (v, d = 2) => (v === null || v === undefined || v === '' ? '' : String(Math.round(Number(v) * 10 ** d) / 10 ** d).replace('.', ','));
  const equipoDeBoca = (b) => b.equipoMedida || 'anemometro';
  /* Con el anemómetro, qué se apunta en M1–M4 (JC: «el anemómetro da todos los datos y yo meto el que quiero»). */
  const lecturaDeBoca = (b) => b.lectura || 'velocidad';

  /*
   * CON QUÉ SE COGIERON LOS DATOS DE UNA BOCA (15-oct, JC: «quiero un botón
   * chiquitito en la esquina derecha de la tarjeta y si lo pulso escojo con lo
   * que cogí los datos»). Un desplegable nativo (<details>) con tres opciones;
   * cada una guarda como los segmentados de antes (cambiarEquipo).
   */
  const INSTRUMENTOS = [
    ['anemV', 'Anem. m/s', 'Anemómetro (m/s)', 'data-cx="lectura" data-lectura="velocidad"'],
    ['anemQ', 'Anem. m³/h', 'Anemómetro (m³/h)', 'data-cx="lectura" data-lectura="caudal"'],
    ['balometro', 'Balóm. m³/h', 'Balómetro (m³/h)', 'data-cx="equipo-medida" data-equipo="balometro"'],
  ];
  function botonInstrumento(p, b, actual, puede) {
    const [, corto] = INSTRUMENTOS.find(([id]) => id === actual) || INSTRUMENTOS[0];
    if (!puede) return `<span class="instr-boca solo">${esc(corto)}</span>`;
    return `<details class="instr-boca"><summary aria-label="Con qué se midió ${esc(b.nombre)}: ${esc(corto)}. Cambiar">${esc(corto)} ▾</summary>
      <div class="instr-menu segmento" role="radiogroup" aria-label="Con qué se midió ${esc(b.nombre)}">${INSTRUMENTOS.map(([id, , largo, datos]) => `<button type="button"
        role="radio" aria-checked="${actual === id}" class="${actual === id ? 'activa' : ''}" ${datos} data-eplano="${esc(p.id)}" data-epunto="${esc(b.id)}">${esc(largo)}</button>`).join('')}</div></details>`;
  }

  function htmlBoca(p, b, puede, tol, sinT = false) {
    const estado = estadoPintado(b, tol);
    const [clase, nombre] = ESTADO_BOCA[estado] || ['neutra', estado || ''];
    const porc = pct(b.caudal, b.caudalDiseno);
    const clave = claveBoca(p.id, b.id);
    const bal = equipoDeBoca(b) === 'balometro';
    const datos = `data-plano="${esc(p.id)}" data-punto="${esc(b.id)}"`;
    const dis = puede ? '' : 'disabled';
    const enQ = !bal && lecturaDeBoca(b) === 'caudal';
    const lect = enQ ? (b.lecturasCaudal && b.lecturasCaudal.length ? b.lecturasCaudal : (b.caudalMedido === null || b.caudalMedido === undefined ? [] : [b.caudalMedido]))
      : b.lecturas && b.lecturas.length ? b.lecturas : (b.velocidad === null || b.velocidad === undefined ? [] : [b.velocidad]);
    const unidadM = enQ ? 'm³/h' : 'm/s';
    const tolB = Math.round(tolBocaDe(tol) * 1000) / 10;
    const qLeido = b.caudalMedido !== null && b.caudalMedido !== undefined;
    let formula = '';
    if (!bal) {
      if (enQ) formula = qLeido ? `<div class="formula">Q̄ = media de lo apuntado = <b>${cifra(b.caudal)}</b> m³/h (sin Ak)</div>` : '';
      else if (b.velocidad === null || b.velocidad === undefined) formula = '';
      else if (!b.factor) formula = '<div class="formula aviso">Falta el Ak de este difusor (ficha del fabricante): sin él no hay caudal.</div>';
      else if (b.modoFactor === 'k') formula = `<div class="formula">v̄ ${comaD(b.velocidad)} m/s · Q = v̄ × k = ${comaD(b.velocidad)} × ${comaD(b.factor, 1)} = <b>${cifra(b.caudal)}</b> m³/h</div>`;
      else formula = `<div class="formula">v̄ ${comaD(b.velocidad)} m/s · Q = v̄ × Ak × 3600 = ${comaD(b.velocidad)} × ${comaD(b.factor, 4)} × 3600 = <b>${cifra(b.caudal)}</b> m³/h</div>`;
    }
    const fuera = (estado === 'alto' || estado === 'bajo') && porc !== null;
    /* Lo que necesita el cálculo en vivo (vivoBoca): mientras se teclea, la
       boca ya dice si va dentro o fuera, sin esperar a guardarla. */
    const vivo = `data-diseno="${b.caudalDiseno ?? ''}" data-factor="${b.factor ?? ''}" data-modo="${esc(b.modoFactor || '')}" data-tol="${tolB}" data-lectura="${enQ ? 'caudal' : 'velocidad'}"`;
    const casillaQ = (rotulo, clase2) => `<label class="q-balometro${clase2 ? ` ${clase2}` : ''}">${rotulo}
            <input inputmode="decimal" enterkeyhint="next" autocomplete="off" ${dis} ${datos} data-q="1"
              value="${qLeido ? comaD(b.caudalMedido, 1) : ''}" aria-label="${esc(rotulo)} en ${esc(b.nombre)}"></label>`;
    return `<li class="boca ${clase}" data-boca="${esc(clave)}" ${vivo}>
      <div class="boca-cabeza"><strong>${esc(b.nombre)}</strong><span class="sub">${esc(b.circuitoNombre || (b.circuito === 'retorno' ? 'Retorno' : 'Impulsión'))} · ${esc(b.tipo || '')}</span>${botonInstrumento(p, b, bal ? 'balometro' : enQ ? 'anemQ' : 'anemV', puede)}${window.BOCA_MANUAL_MOVIL && window.BOCA_MANUAL_MOVIL.botonQuitar ? window.BOCA_MANUAL_MOVIL.botonQuitar(p, b, puede) : ''}</div>
      ${b.manual || b.sinPosicion || b.sinAtribuir || b.desdeCaptura || b.caudalDudoso || b.discrepanciaAk ? `<div class="boca-marcas">${b.discrepanciaAk ? `<span class="marca-revisar">Ak a mano ${comaD(b.factor, 4)} m² · la tabla del fabricante da ${comaD(b.akTabla, 4)} m²: revisar</span>` : ''}${window.BOCA_MANUAL_MOVIL ? window.BOCA_MANUAL_MOVIL.marca(p, b, puede) : ''}${b.sinPosicion && !b.manual ? '<span class="marca-sin-posicion">sin posición: falta el PDF del plano</span>' : ''}${b.sinAtribuir ? `<span class="marca-revisar">a revisar · ${esc(b.sinAtribuir)}</span>` : ''}${b.desdeCaptura ? '<span class="marca-revisar">posición desde captura, a revisar</span>' : ''}${b.caudalDudoso ? `<span class="marca-revisar">${esc(b.caudalDudoso)}</span>` : ''}</div>` : ''}
      ${bal
        ? casillaQ('Q balómetro (m³/h)')
        : `<div class="lecturas">${[0, 1, 2, 3].map((i) => `<label>M${i + 1} <small class="unidad-m">${unidadM}</small>
            <input inputmode="decimal" enterkeyhint="next" autocomplete="off" ${dis} ${datos} data-m="${i}"
              value="${lect[i] === undefined ? '' : comaD(lect[i], enQ ? 1 : 2)}" aria-label="Lectura M${i + 1} en ${unidadM} en ${esc(b.nombre)}"></label>`).join('')}</div>`}
      ${sinT ? '' : `<div class="t-bocas">${[['tFrio', 'Tª frío'], ['tCalor', 'Tª calor']].map(([k, rot]) => `<label class="t-boca">${rot} (°C)
        <input inputmode="decimal" data-menos enterkeyhint="next" autocomplete="off" ${dis} ${datos} data-t="${k}"
          value="${b[k] === null || b[k] === undefined ? '' : comaD(b[k], 1)}" aria-label="${rot} en ${esc(b.nombre)}, en grados"></label>`).join('')}
        ${b.temperatura === null || b.temperatura === undefined ? '' : `<span class="t-sin-modo">Tª ${comaD(b.temperatura, 1)} °C · modo sin indicar</span>`}</div>`}
      ${AG ? `<div class="boca-guardado">${AG.marca(AG.leer(claveBorradorBoca(p.id, b.id)) || AG.leer(`bocaManual.medidas.${p.id}.${b.id}`) || AG.leer(`bocaManual.modelo.${p.id}.${b.id}`) ? 'movil' : '')}</div>` : ''}
      ${bal ? '' : `<div data-vivo="formula">${formula}</div>`}
      ${window.BOCA_MANUAL_MOVIL && window.BOCA_MANUAL_MOVIL.medidas ? window.BOCA_MANUAL_MOVIL.medidas(p, b, puede) : ''}
      <div class="boca-cifras">
        <div><span>Q medido</span><b data-vivo="q">${cifra(b.caudal)}</b></div>
        <div><span>Q proyecto</span><b>${cifra(b.caudalDiseno)}</b></div>
        <div><span>Desviación</span><b data-vivo="desv">${b.desviacion === null || b.desviacion === undefined ? '—' : `${b.desviacion > 0 ? '+' : ''}${comaD(b.desviacion * 100, 1)} %`}</b></div>
        <div class="porc"><span class="chip ${clase}" data-vivo="chip">${porc === null ? esc(nombre) : `${porc} %`}</span></div>
      </div>
      <p class="nota aviso" data-vivo="aviso" ${fuera ? '' : 'hidden'}>${fuera ? textoFuera(b.desviacion, tolB) : ''}</p>
      ${b.sinAk && b.metodo !== 'balometro' && b.metodo !== 'directo' ? '<p class="nota aviso">Sin Ak: apunta las velocidades (se guardan) o mide con balómetro; el caudal sale cuando se ponga el Ak.</p>' : ''}
      ${(b.factoresK || []).map((k) => `<p class="nota" title="${esc(k.fuente)}">${esc(k.texto)} · plenum ${esc(k.difusor)}, ${k.circuito === 'retorno' ? 'retorno' : 'impulsión'}</p>`).join('')}
      ${b.caudalDiseno ? '' : '<p class="nota">Esta boca no tiene caudal de proyecto: sin él no se puede saber si va bien. Se pone en el plano (ordenador › Commissioning › Balanceo).</p>'}
    </li>`;
  }

  function textoFuera(desv, tolB) {
    const d = `${desv > 0 ? '+' : ''}${comaD(desv * 100, 1)} %`;
    return `${desv > 0 ? 'Sopla de más' : 'Le falta caudal'} (${d}): fuera de ±${String(tolB).replace('.', ',')} %, hay que regular esta boca.`;
  }
  const numVivo = (t) => { const n = Number(String(t).trim().replace(',', '.')); return String(t).trim() === '' || !Number.isFinite(n) ? null : n; };

  /* Recalcula la boca con lo tecleado, sin guardar: Q, desviación, chip y aviso.
     Es la misma cuenta que hace el motor al guardar (media de M1–M4 × Ak × 3600,
     o × k; con balómetro, su caudal). */
  function vivoBoca(li) {
    const diseno = numVivo(li.dataset.diseno || '');
    const factor = numVivo(li.dataset.factor || '');
    const tolB = Number(li.dataset.tol) || 10;
    const qIn = li.querySelector('input[data-q]');
    const mIns = li.querySelectorAll('input[data-m]');
    let q = qIn ? numVivo(qIn.value) : null;
    if (q === null && mIns.length && li.dataset.lectura === 'caudal') {
      const v = [...mIns].map((x) => numVivo(x.value)).filter((n) => n !== null && n >= 0);
      q = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      const fo = li.querySelector('[data-vivo="formula"]');
      if (fo) fo.innerHTML = q === null ? '' : `<div class="formula">Q̄ = media de lo apuntado = <b>${cifra(Math.round(q))}</b> m³/h (sin Ak)</div>`;
    } else if (q === null && mIns.length) {
      const v = [...li.querySelectorAll('input[data-m]')].map((x) => numVivo(x.value)).filter((n) => n !== null && n >= 0);
      const media = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      if (media !== null && factor) q = li.dataset.modo === 'k' ? media * factor : media * factor * 3600;
      /* La cuenta, también al momento: si no, enseña la de lo guardado. */
      const fo = li.querySelector('[data-vivo="formula"]');
      if (fo) {
        const vm = comaD(Math.round(media * 100) / 100);
        fo.innerHTML = qIn && numVivo(qIn.value) !== null ? '<div class="formula">Manda el caudal que da el aparato.</div>'
          : media === null ? ''
          : !factor ? '<div class="formula aviso">Falta el Ak de este difusor (ficha del fabricante): sin él no hay caudal.</div>'
          : li.dataset.modo === 'k' ? `<div class="formula">v̄ ${vm} m/s · Q = v̄ × k = ${vm} × ${comaD(factor, 1)} = <b>${cifra(Math.round(q))}</b> m³/h</div>`
          : `<div class="formula">v̄ ${vm} m/s · Q = v̄ × Ak × 3600 = ${vm} × ${comaD(factor, 4)} × 3600 = <b>${cifra(Math.round(q))}</b> m³/h</div>`;
      }
    }
    const desv = q !== null && diseno ? q / diseno - 1 : null;
    const fuera = desv !== null && Math.abs(desv) * 100 > tolB;
    const clase = q === null ? 'neutra' : desv === null ? 'neutra' : fuera ? (desv > 0 ? 'alto' : 'mal') : 'bien';
    const pon = (k, t) => { const el = li.querySelector(`[data-vivo="${k}"]`); if (el) el.textContent = t; return el; };
    pon('q', q === null ? '—' : cifra(Math.round(q)));
    pon('desv', desv === null ? '—' : `${desv > 0 ? '+' : ''}${comaD(desv * 100, 1)} %`);
    const chip = pon('chip', q === null ? 'Sin medir' : diseno ? `${Math.round((q / diseno) * 100)} %` : 'Sin Q proyecto');
    if (chip) chip.className = `chip ${clase}`;
    li.classList.remove('bien', 'mal', 'alto', 'aviso', 'neutra');
    li.classList.add(clase);
    /* Su marca en el plano, del mismo color. */
    const marca = $app.querySelector(`.marca-boca[data-boca="${CSS.escape(li.dataset.boca)}"]`);
    if (marca) { marca.classList.remove('bien', 'mal', 'alto', 'neutra'); marca.classList.add(clase); }
    const av = li.querySelector('[data-vivo="aviso"]');
    if (av) { av.hidden = !fuera; av.textContent = fuera ? textoFuera(desv, tolB) : ''; }
  }

  /* Las casillas de una boca, en orden. */
  const casillas = (li) => [...li.querySelectorAll('input[data-punto]')];
  const cambiada = (li) => casillas(li).some((x) => x.value.trim() !== x.defaultValue.trim());

  /* Lo tecleado en una boca: el caudal leído y/o las lecturas M1–M4. */
  function cuerpoBoca(ins) {
    const c = {};
    const qIn = ins.find((x) => x.dataset.q);
    const mIns = ins.filter((x) => x.dataset.m !== undefined);
    if (qIn) c.caudalMedido = qIn.value.trim();
    if (mIns.length) c.lecturas = mIns.map((x) => x.value.trim()).filter((v) => v !== '');
    /* Tª frío y Tª calor (30-oct); la de antes («sin indicar») no se manda: se queda como está. */
    for (const tIn of ins.filter((x) => x.dataset.t)) c[tIn.dataset.t === '1' ? 'temperatura' : tIn.dataset.t] = tIn.value.trim();
    return c;
  }

  /* Guardar la boca entera al salir de ella. 1-dic-2026 (JC: «muy lento al escribir… todo instantáneo»): ya no se
     bloquean las casillas ni se espera al guardado para pasar de campo; el foco se mueve al momento y se guarda
     en segundo plano. Solo se repinta (totales, chips) si no queda ninguna casilla en uso, y sin quitar el foco. */
  async function medir(li, destino) {
    if (bocaAbierta && destino === 'siguiente') return medirEsperando(li, destino);
    if (destino === 'siguiente') {
      const bocas = [...$app.querySelectorAll('li[data-boca]')];
      const i = bocas.indexOf(li);
      const sig = bocas.slice(i + 1).find((x) => casillas(x).every((c) => c.value === '')) || bocas[i + 1];
      if (sig && casillas(sig)[0]) casillas(sig)[0].focus();
    }
    clearTimeout(temporizadores.get(li));
    bocasEsperando.delete(li);
    apuntarBoca(li);
    await guardarBocaEnSilencio(li, { ligero: true });
    if (!activa() || hoja || escribiendoEnApp() || li.isConnected === false) return;
    const y = window.scrollY;
    pintarFicha();
    window.scrollTo(0, y);
  }
  async function medirEsperando(li, destino) {
    const ins = casillas(li);
    if (!ins.length) return;
    const { plano, punto } = ins[0].dataset;
    const cuerpo = { planoId: plano, puntoId: punto, ligero: true };
    Object.assign(cuerpo, cuerpoBoca(ins));
    ins.forEach((x) => { x.disabled = true; });
    try {
      const r = await C.postJson('api/boca', cuerpo);
      if (!r.ok) throw new Error(r.error);
      ponerBocaEnFicha(r);
      if (AG) AG.olvidar(claveBorradorBoca(plano, punto));
      if (!activa()) return;
      const y = window.scrollY;
      pintarFicha();
      window.scrollTo(0, y);
      /* La boca recién guardada dice dónde está: «Guardado» (en la nube) o «Guardado en el móvil». */
      const nueva = AG && $app.querySelector ? $app.querySelector(`li[data-boca="${CSS.escape(claveBoca(plano, punto))}"]`) : null;
      if (nueva) AG.pintarNube(nueva);
      if (destino === 'siguiente' && bocaAbierta) {
        /* Con la tarjeta abierta desde el plano, Intro pasa a la boca siguiente en la misma tarjeta. */
        bocaVecina(1);
      } else if (destino === 'siguiente') {
        const bocas = [...$app.querySelectorAll('li[data-boca]')];
        const i = bocas.findIndex((x) => x.dataset.boca === claveBoca(plano, punto));
        const sig = bocas.slice(i + 1).find((x) => casillas(x).every((c) => c.value === '')) || bocas[i + 1];
        if (sig && casillas(sig)[0]) casillas(sig)[0].focus();
      } else if (destino) {
        const d = $app.querySelector(`input[data-plano="${CSS.escape(destino.plano)}"][data-punto="${CSS.escape(destino.punto)}"]${destino.m !== undefined ? `[data-m="${destino.m}"]` : '[data-q]'}`);
        if (d) d.focus();
      }
      if (AG) AG.olvidar(claveBorradorBoca(plano, punto));
    } catch (e) {
      /* Lo tecleado NO se borra (JC, 28-oct): se queda en la casilla y en el móvil. */
      ins.forEach((x) => { x.disabled = false; });
      apuntarBoca(li);
      if (AG) AG.pintarMarca(li, AG.sinRed(e) ? 'sinRed' : 'error', AG.sinRed(e) ? '' : `No se ha guardado: ${e.message}`);
      if (AG && AG.sinRed(e)) { C.aviso('Sin conexión: la medida queda guardada en el móvil y se mandará sola.'); if (COLA) COLA.masTarde(); } else C.aviso(e.message);
    }
  }

  /*
   * LA BOCA A MEDIAS, EN EL TELÉFONO (JC, 28-oct: «autoguardado en toda la
   * app»): cada tecla deja la boca en `cx.borrador.boca.<plano>|<punto>`; si
   * no llega al ordenador (sin red, app cerrada), al volver se repinta lo
   * tecleado y la cola la manda sola. Se borra cuando el servidor la guarda.
   */
  const claveBorradorBoca = (plano, punto) => `boca.${plano}|${punto}`;
  const claveCasilla = (x) => (x.dataset.q ? 'q' : x.dataset.t ? `t${x.dataset.t}` : `m${x.dataset.m}`);
  function apuntarBoca(li) {
    if (!AG) return;
    const ins = casillas(li);
    if (!ins.length) return;
    const { plano, punto } = ins[0].dataset;
    const clave = claveBorradorBoca(plano, punto);
    if (!cambiada(li)) { AG.olvidar(clave); return; }
    AG.guardar(clave, { planoId: plano, puntoId: punto, cuerpo: cuerpoBoca(ins), valores: Object.fromEntries(ins.map((x) => [claveCasilla(x), x.value])) });
    /* Lo tecleado ya está en el teléfono: el indicador lo dice (24-nov, «Autoguardado siempre»). */
    AG.pintarMarca(li, 'movil');
  }
  function restaurarBocas() {
    if (!AG) return;
    for (const li of $app.querySelectorAll('li[data-boca]')) {
      const ins = casillas(li);
      if (!ins.length) continue;
      const b = AG.leer(claveBorradorBoca(ins[0].dataset.plano, ins[0].dataset.punto));
      if (!b || !b.valores) continue;
      ins.forEach((x) => { const v = b.valores[claveCasilla(x)]; if (v !== undefined) x.value = v; });
      if (cambiada(li)) { li.dataset.borrador = '1'; AG.pintarMarca(li, 'movil'); try { vivoBoca(li); } catch { /* nada */ } }
    }
  }
  async function enviarBocaPendiente(clave, b) {
    const foco = document.activeElement;
    if (foco && foco.dataset && foco.dataset.plano === b.planoId && foco.dataset.punto === b.puntoId) return false;
    /* `ligero` (1-dic-2026, JC: «y no escribe»): la cola mandaba la boca pidiendo la ficha entera (~11 s con el
       motor en el hilo de la pantalla, medido en el NCN) mientras se tecleaba en otra boca. */
    const r = await C.postJson('api/boca', { planoId: b.planoId, puntoId: b.puntoId, ...(b.cuerpo || {}), ligero: true });
    /* Un «no» del servidor (permiso, boca que ya no existe) no se reintenta para siempre. */
    AG.olvidar(clave);
    if (r.ok && ficha && r.equipoId && ficha.equipo.id === r.equipoId) {
      ponerBocaEnFicha(r);
      if (activa() && !hoja && pestanaEq === 'balanceo' && !escribiendoEnApp()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
    }
    return true;
  }

  /*
   * GUARDAR MIENTRAS SE ESCRIBE (23-oct-2026, JC: «la sincronización con el
   * ordenador debe de ser instantánea»): antes la boca solo se guardaba al
   * salir de ella, así que lo último tecleado no llegaba a la oficina hasta
   * tocar otra boca. Ahora, a los ~0,8 s sin teclear, se guarda en silencio:
   * sin bloquear las casillas ni repintar (se sigue escribiendo). Al guardar,
   * la base cambia y la sincronización sube sola (cxobra/arranque.js › tras).
   * Al salir de la boca se hace el guardado de siempre, que repinta.
   */
  const ESPERA_GUARDAR_BOCA = 800;
  const temporizadores = new WeakMap();
  /* Las bocas con un guardado esperando: al salir (atrás, otra pantalla, la app al fondo) se mandan ya. */
  const bocasEsperando = new Set();
  function guardarBocaPronto(li) {
    clearTimeout(temporizadores.get(li));
    bocasEsperando.add(li);
    temporizadores.set(li, setTimeout(() => { bocasEsperando.delete(li); guardarBocaEnSilencio(li, { ligero: true }); }, ESPERA_GUARDAR_BOCA));
  }
  /*
   * 24-nov-2026 (JC, VE-S2.14 R10: «Autoguardado siempre ehhh»): antes, si a
   * los 0,8 s la boca ya no estaba en pantalla (se había cerrado la tarjeta o
   * vuelto atrás) no se mandaba: quedaba solo el borrador hasta que la cola
   * pasara. Ahora se manda igual: las casillas siguen teniendo lo tecleado.
   */
  /* `ligero` (1-dic-2026, JC: «se queda pillado al meter mediciones»): mientras se escribe, el servidor solo
     guarda la boca y no devuelve la ficha (rehacerla bloqueaba la pantalla); la ficha llega al salir de la boca. */
  async function guardarBocaEnSilencio(li, { ligero = false } = {}) {
    if (!cambiada(li)) return;
    const ins = casillas(li);
    if (!ins.length) return;
    const { plano, punto } = ins[0].dataset;
    const enviado = ins.map((x) => x.value);
    try {
      const r = await C.postJson('api/boca', { planoId: plano, puntoId: punto, ...cuerpoBoca(ins), ...(ligero ? { ligero: true } : {}) });
      /* Un «no» del servidor se dice en la boca (y otra vez al salir de ella); lo tecleado sigue en el móvil. */
      if (!r.ok) { if (AG) AG.pintarMarca(li, 'error', r.error ? `No se ha guardado: ${r.error}` : ''); return; }
      if (r.ligero) ponerBocaEnFicha(r);
      else if (!ficha || !r.equipo || ficha.equipo.id === r.equipo.id) ficha = r;
      /* Lo que no ha cambiado mientras viajaba ya está guardado; lo demás sigue pendiente. */
      ins.forEach((x, i) => { if (x.value === enviado[i]) x.defaultValue = x.value; });
      li.dataset.guardada = '1';
      apuntarBoca(li);
      if (AG && !cambiada(li)) AG.pintarNube(li);
    } catch (e) {
      /* Sin conexión: queda en el móvil (apuntarBoca) y la cola la manda. */
      if (AG) AG.pintarMarca(li, AG.sinRed(e) ? 'sinRed' : 'movil');
      if (COLA) COLA.masTarde();
    }
  }
  /* Todas las bocas a medio guardar, ya (sin esperar los 0,8 s). */
  function guardarBocasYa() {
    const lis = [...bocasEsperando];
    bocasEsperando.clear();
    return Promise.all(lis.map((li) => { clearTimeout(temporizadores.get(li)); apuntarBoca(li); return guardarBocaEnSilencio(li, { ligero: true }); }));
  }
  /*
   * LA BOCA Y LOS TOTALES, SIN LA FICHA ENTERA (1-dic-2026, JC en obra: «al salir de una boca tarda»): api/boca
   * `ligero` devuelve la boca como la da la ficha y los totales del equipo (rutasObra.js › bocaYTotales); se ponen
   * en la ficha que hay y se repinta al momento. La ficha entera (api/equipo, ~19 s en el NCN) se pide al salir del
   * balanceo (fichaAlDia), nunca entre bocas.
   */
  function ponerBocaEnFicha(r) {
    if (!r || !ficha || !ficha.equipo || ficha.equipo.id !== r.equipoId) return;
    /* «A todas las bocas», añadir, quitar o cambiar una boca (rutasObra.js › balanceoLigero): los planos con sus bocas. */
    if (r.planos) {
      ficha.planos = r.planos;
      ficha.circuitos = r.circuitos;
      ficha.tolerancias = r.tolerancias;
      if (r.conducto !== undefined) ficha.conducto = r.conducto;
      fichaParcial = ficha.equipo.id;
      return;
    }
    if (!r.boca) return;
    const p = (ficha.planos || []).find((x) => x.id === r.planoId);
    const i = p ? p.bocas.findIndex((b) => b.id === r.boca.id) : -1;
    if (i < 0) return;
    p.bocas[i] = r.boca;
    ficha.circuitos = r.circuitos;
    ficha.tolerancias = r.tolerancias;
    fichaParcial = ficha.equipo.id;
  }
  function fichaAlDia() {
    if (!ficha || fichaParcial !== ficha.equipo.id) return;
    fichaParcial = null;
    refrescarEquipo(ficha.equipo.id);
  }

  /* El equipo de medida de una boca, o de todas: se guarda ya. Lo medido no
     se borra (con el anemómetro, un caudal apuntado sale en «Q del aparato»). */
  async function cambiarEquipo(boton, todas) {
    if (!ficha || boton.classList.contains('activa')) return;
    const elegido = boton.dataset.lectura ? { equipoMedida: 'anemometro', lectura: boton.dataset.lectura } : { equipoMedida: boton.dataset.equipo };
    const cuerpo = todas ? { equipoId: ficha.equipo.id, ...elegido }
      : { planoId: boton.dataset.eplano, puntoId: boton.dataset.epunto, ...elegido };
    /* Lo tecleado y sin guardar de esa boca va en la misma petición: no se pierde al repintar. */
    const li = todas ? null : boton.closest('li[data-boca]');
    /* (al cambiar velocidad/caudal, M1–M4 cambian de unidad: lo tecleado no se manda) */
    if (li && cambiada(li) && !boton.dataset.lectura) Object.assign(cuerpo, cuerpoBoca(casillas(li)));
    /* 1-dic-2026 (JC: «muy lento al seleccionar caudal u otra medición»): una sola boca cambia en pantalla AL
       MOMENTO (marca, texto del botón, unidad de M1–M4) y el guardado va por detrás; la ficha entera solo se
       repinta al volver el servidor, y si no se está escribiendo. */
    if (!todas && li) ponerInstrumentoYa(li, boton);
    else boton.closest('.segmento').querySelectorAll('button').forEach((x) => { x.disabled = true; });
    try {
      /* `ligero` (1-dic-2026, JC en EX N35 ASE GS 03, R2: «tarda la vida en cambiar» y «no escribe»): el cambio de
         una boca pedía la ficha entera (11,4 s en el NCN con el motor en el hilo de la pantalla; 25 ms ligero) y,
         mientras, no entraba ninguna tecla. Vuelve solo la boca y los totales, como al medir. */
      const r = await C.postJson(todas ? 'api/equipo/medida' : 'api/boca', { ...cuerpo, ligero: true });
      if (!r.ok) throw new Error(r.error);
      if (r.ligero) ponerBocaEnFicha(r); else ficha = r;
      if (!activa()) return;
      if (!todas && escribiendoEnApp()) return;
      const y = window.scrollY;
      pintarFicha();
      window.scrollTo(0, y);
    } catch (e) { C.aviso(e.message); if (activa()) pintarFicha(); }
  }
  /* El cambio de «con qué se midió» pintado ya, sin esperar al servidor. */
  function ponerInstrumentoYa(li, boton) {
    const menu = boton.closest('.segmento');
    if (menu) menu.querySelectorAll('button').forEach((x) => { const es = x === boton; x.classList.toggle('activa', es); x.setAttribute('aria-checked', String(es)); });
    const det = boton.closest('details');
    const corto = (INSTRUMENTOS.find(([, , , datos]) => boton.dataset.lectura ? datos.includes(`data-lectura="${boton.dataset.lectura}"`) : datos.includes(`data-equipo="${boton.dataset.equipo}"`)) || [])[1];
    const sum = det && det.querySelector('summary');
    if (sum && corto) sum.textContent = `${corto} ▾`;
    if (det) det.removeAttribute('open');
    if (boton.dataset.lectura) {
      li.dataset.lectura = boton.dataset.lectura === 'caudal' ? 'caudal' : 'velocidad';
      for (const u of li.querySelectorAll('.unidad-m')) u.textContent = boton.dataset.lectura === 'caudal' ? 'm³/h' : 'm/s';
    }
  }

  /* ═══════════════════════════════════ 3. Las fichas del equipo */

  const ESTADO_FICHA = {
    sinFicha: ['neutra', 'Sin empezar'], sinEmpezar: ['neutra', 'Sin empezar'], pendiente: ['aviso', 'A medias'],
    completa: ['info', 'Completa'], firmada: ['bien', 'Firmada'],
  };
  const RESULTADO = { apto: ['bien', 'APTO'], aRevisar: ['aviso', 'A REVISAR'], noApto: ['mal', 'NO APTO'] };
  /* «A medias» sin un solo dato relleno se contradice (JC, 29-oct): sin datos, «Sin empezar». */
  /* Y al revés (JC, 29-oct): «2 de 2 datos» y «A medias» se contradicen: entera, «Completa». */
  /* La misma regla está en shared/commissioning/archivoPreparado.js, para «Preparar archivo» (y su ruta). */
  /* 19-nov (JC): una toma de datos sin fecha de ensayo ni firma (`sinFechaNiFirma`, lo calcula el servidor con
     shared/commissioning/fichas.js › fechaOFirma) no es «Completa» ni cuenta como puesta en marcha. */
  const estadoVisible = (typeof window !== 'undefined' && window.ARCHIVO_PREPARADO && window.ARCHIVO_PREPARADO.estadoVisible) || ((estado, medidos, bocasSinMedir, sinFechaNiFirma) => {
    if (sinFechaNiFirma && estado === 'completa') return 'pendiente';
    if (estado !== 'pendiente' || !medidos) return estado;
    if (!medidos.rellenos) return 'sinEmpezar';
    if (sinFechaNiFirma) return estado;
    return medidos.obligatorios && medidos.rellenos >= medidos.obligatorios && !(bocasSinMedir || []).length ? 'completa' : estado;
  });
  const chipFicha = (estado0, resultado, medidos, bocasSinMedir, sinFechaNiFirma) => {
    const estado = estadoVisible(estado0, medidos, bocasSinMedir, sinFechaNiFirma);
    const [c, n] = ESTADO_FICHA[estado] || ['neutra', estado || ''];
    const r = resultado && RESULTADO[resultado];
    return `<span class="chip ${c}">${esc(n)}</span>${r ? ` <span class="chip ${r[0]}">${esc(r[1])}</span>` : ''}`;
  };
  /* Punto de estado de una ficha (sin píldoras): verde hecha, ámbar a medias, gris sin empezar. */
  const TONO_PUNTO = { completa: 'bien', firmada: 'bien', enCurso: 'aviso', aMedias: 'aviso', borrador: 'aviso' };
  const estadoFichaTexto = (x) => { const e = estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma); const [, n] = ESTADO_FICHA[e] || ['', e || '']; return n; };
  function puntoFicha(x) {
    const e = estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma);
    const [c, n] = ESTADO_FICHA[e] || ['neutra', e || ''];
    const tono = TONO_PUNTO[e] || (c === 'bien' ? 'bien' : c === 'mal' ? 'mal' : c === 'aviso' ? 'aviso' : '');
    return `<i class="fe-punto ${tono}" role="img" aria-label="${esc(n)}" title="${esc(n)}"></i>`;
  }
  /* Nombres de ficha como los dice el técnico (13-nov): ni «CHECKLIST_UTA v1» ni «ESTANQ. AGUA». */
  const TITULO_FICHA = { checklist: 'Checklist de instalación', fichaPM: 'Puesta en marcha', estanqAgua: 'Estanqueidad', estanqRefrigerante: 'Estanqueidad', balanceo: 'Balanceo' };
  const nombreFicha = (x) => TITULO_FICHA[x.clase] || x.nombre;
  const CLASE_FICHA = { checklist: 'Checklist', fichaPM: 'Puesta en marcha', estanqAgua: 'Estanqueidad', estanqRefrigerante: 'Estanqueidad', balanceo: 'Balanceo' };

  /* Lo que falta de una ficha, dicho con nombre: en la de balanceo, qué filas
     de caudal no tienen medido (y si son el total de la UTA por circuito,
     que no son las bocas del plano); en las demás, la cuenta de datos. */
  function textoMedidos(x) {
    const sin = x.bocasSinMedir || [];
    if (x.clase === 'balanceo' && sin.length) {
      const totales = sin.every((b) => b.totalEquipo);
      return totales
        ? 'Falta el caudal medido total de la UTA. Va aparte de las bocas del plano'
        : `Falta el caudal medido de ${sin.length === 1 ? '1 boca' : `${sin.length} bocas`}`;
    }
    const n = x.medidos && x.medidos.obligatorios ? `${x.medidos.rellenos} de ${x.medidos.obligatorios} datos` : null;
    /* 2-dic: con todos los datos pero sin fecha de ensayo ni firma sale en ámbar (19-nov): la fila dice por qué. */
    return n && x.sinFechaNiFirma && x.medidos.rellenos >= x.medidos.obligatorios ? `${n} · falta la fecha de ensayo o la firma` : n;
  }

  /*
   * «VER HOJA» (JC, 29-oct: «poder ver los modelos con los datos definitivos
   * cuando se rellenen»): el modelo oficial del cliente tal como se imprime y se entrega —el
   * mismo PDF que saca el escritorio, con sus firmas—, a pantalla completa y
   * con Compartir. Mientras la ficha no esté completa es un BORRADOR y lo dice
   * aquí y en el nombre del PDF (la hoja no lleva marca de agua: JC, 15-oct).
   */
  const esDefinitiva = (x) => ['completa', 'firmada'].includes(estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma));
  function htmlVerHoja(x, i) {
    if (!x.plantilla || estadoVisible(x.estado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma) === 'sinFicha') return '';
    const def = esDefinitiva(x);
    return `<div class="ver-hoja"><button type="button" class="enlace" data-cx="ver-hoja" data-i="${i}">Ver hoja${def ? '' : ' (borrador)'}</button></div>`;
  }

  async function verHoja(b) {
    const x = fichasEq && (fichasEq.fichas || [])[Number(b.dataset.i)];
    if (!x || !x.plantilla) return;
    const obra = (fichasEq.equipo && fichasEq.equipo.obraId) || (ficha && ficha.equipo.obraId);
    const q = new URLSearchParams({ tipo: 'ficha', obra, clave: x.clave, plantilla: x.plantilla });
    const tag = ficha ? ficha.equipo.tag : '';
    await compartirPdf(`api/informe?${q}`, `${[tag, x.nombre].filter(Boolean).join(' - ')}${esDefinitiva(x) ? '' : ' (BORRADOR)'}.pdf`, b);
  }

  /*
   * «PREPARAR ARCHIVO» (5-nov-2026, JC): con todas las hojas listas (Definitiva),
   * un PDF con todas, en el orden de la lista, que el jefe de obra descarga en
   * el ordenador o la web (Commissioning › Entregas) para mandarlo. Aquí solo
   * se mira lo que ya está cargado: el PDF se hace al pulsar, nunca al abrir.
   * Si falta algo, no hay botón: una línea discreta con lo que falta.
   */
  function estadoArchivo(f) {
    if (!fichasEq || fichasEq.ok === false || !f || !window.ARCHIVO_PREPARADO) return null;
    const lista = (f.planos || []).flatMap((p) => p.bocas || []);
    const balanceo = tieneBalanceo(f);
    const bocas = lista.length ? { total: lista.length, medidas: lista.filter((b) => b.caudal !== null && b.caudal !== undefined).length, fuera: lista.filter((b) => b.estado === 'alto' || b.estado === 'bajo').length } : null;
    return { ...window.ARCHIVO_PREPARADO.listo(fichasEq.fichas || [], { balanceo, bocas }), balanceo, bocas };
  }
  function htmlPrepararArchivo(f) {
    const est = estadoArchivo(f);
    if (!est || !fichasEq.puedeEditar || !est.hojas.length) return '';
    const hecho = fichasEq.archivo;
    const yaHecho = hecho ? `<p class="nota archivo-hecho">Preparado el ${esc(C.fechaEs(hecho.creadoEn))}${hecho.creadoPorNombre ? ` por ${esc(hecho.creadoPorNombre)}` : ''} · ${hecho.hojas.length} hoja${hecho.hojas.length === 1 ? '' : 's'} · <button type="button" class="enlace" data-cx="ver-archivo" data-id="${esc(hecho.id)}">Ver</button></p>` : '';
    if (!est.listo) {
      /* Lo que falta ya lo dice la franja del equipo y la lista de fichas: aquí solo lo ya preparado. */
      return yaHecho ? `<section id="archivo-equipo">${yaHecho}</section>` : '';
    }
    return `<section id="archivo-equipo">
      <button class="boton${hecho ? ' secundario' : ''}" data-cx="preparar-archivo"><i class="ic ic-doc"></i>${hecho ? 'Volver a preparar archivo' : 'Preparar archivo'}</button>
      ${yaHecho || `<p class="nota">Las ${est.hojas.length} hojas en un PDF, en este orden, para descargarlo en el ordenador.</p>`}
    </section>`;
  }
  async function entregarEquipo(b) {
    if (!ficha || b.disabled) return;
    b.disabled = true;
    const texto = b.innerHTML;
    b.textContent = 'Entregando…';
    try {
      const r = await C.postJson('api/equipo/entregar', { equipoId: ficha.equipo.id });
      if (!r.ok) throw new Error(r.error);
      C.aviso(r.sinMantenimiento ? 'Entregado a la DF.' : r.mantenimiento ? 'Entregado a la DF y a Mantenimiento.' : `Entregado a la DF. Mantenimiento no se ha actualizado${r.motivoMantenimiento ? `: ${r.motivoMantenimiento}` : ''}`, r.sinMantenimiento || r.mantenimiento ? 'bien' : undefined);
      if (activa()) await refrescarEquipo(ficha.equipo.id);
    } catch (e) { C.aviso(e.message); b.disabled = false; b.innerHTML = texto; }
  }
  async function prepararArchivo(b) {
    const est = estadoArchivo(ficha);
    if (!est || !est.listo) return;
    b.disabled = true;
    const texto = b.innerHTML;
    b.textContent = 'Preparando…';
    try {
      const r = await C.postJson('api/equipo/preparar-archivo', { equipoId: ficha.equipo.id, balanceo: est.balanceo, bocas: est.bocas });
      if (!r.ok) throw new Error(r.error);
      fichasEq.archivo = r.archivo;
      C.aviso(`Archivo preparado (${r.archivo.hojas.length} hojas): sube con la sincronización y el jefe de obra lo descarga en el ordenador.`, 'bien');
      if (activa()) { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); }
      await compartirPdf(`api/equipo/archivo-preparado?id=${encodeURIComponent(r.archivo.id)}`, r.archivo.nombre);
    } catch (e) { C.aviso(e.message); b.disabled = false; b.innerHTML = texto; }
  }

  function htmlFichas(pestana = 'equipo', titulo = 'Fichas del equipo') {
    if (!fichasEq) return `<section id="fichas-equipo"><h2>${esc(titulo)}</h2><p class="cargando">Cargando las fichas…</p></section>`;
    if (fichasEq.ok === false) return `<section id="fichas-equipo"><h2>${esc(titulo)}</h2><p class="nota aviso">${esc(fichasEq.error)}</p></section>`;
    /* Se conserva el índice de cada ficha en la lista completa: data-i lo usa abrirHoja. */
    const fs = (fichasEq.fichas || []).map((x, i) => [x, i]).filter(([x]) => !x.conservada && x.papel !== 'UI' && pestanaDeFicha(x) === pestana);
    if (!fs.length && pestana === 'balanceo') return '';
    /* El balanceo, una fila más: abre las bocas del plano y la hoja. */
    const filaBal = pestana === 'equipo' && ficha && tieneBalanceo(ficha) ? htmlFilaBalanceo(ficha) : '';
    /* Los papeles del equipo (20-nov, JC), plegados en una fila «Documentación» al final de la lista. */
    const filaDocs = pestana === 'equipo' && ficha ? htmlFilaDocumentos(ficha) : '';
    /* Sin plano: qué se mide y dónde (un cassette, sus 3 velocidades; un split, la Tª de impulsión). */
    const med = pestana === 'equipo' && ficha && !filaBal && ficha.medicion && ficha.medicion.titulo ? ficha.medicion : null;
    const notaMed = med ? `<p class="nota">Medición de aire: ${esc(med.texto.charAt(0).toLowerCase() + med.texto.slice(1))}.</p>` : '';
    const vacio = pestana === 'equipo' && !(fichasEq.fichas || []).length
      ? 'Este equipo no tiene familia asignada: se le pone en el ordenador (Puesta en marcha).' : 'Sin fichas.';
    return `<section id="fichas-equipo" data-plegable>
      <h2>${esc(titulo)} <span class="cuenta">${fs.length + (filaBal ? 1 : 0)}</span></h2>
      ${fs.length || filaBal || filaDocs ? `<ul class="lista-ios filas-ficha sin-tarjetas">${fs.map(([x, i]) => (!x.plantilla ? `
        <li class="fila-ficha"><div class="fila-ios apagada">
          <i class="fe-punto" aria-hidden="true"></i>
          <div class="fila-principal"><strong>${esc(x.nombre)}</strong><span class="sub">${esc(x.motivo || 'Falta elegir la plantilla')}. Se elige en el ordenador (Puesta en marcha).</span></div>
        </div></li>` : `
        <li class="fila-ficha"><button class="fila-ios" data-cx="hoja" data-i="${i}">
          ${puntoFicha(x)}
          <div class="fila-principal"><strong>${esc(nombreFicha(x))}</strong><span class="sub">${esc([x.versionToma > 1 ? `v${x.versionToma}` : null, x.motivo, textoMedidos(x), x.fotos ? `${x.fotos} foto${x.fotos === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ') || estadoFichaTexto(x))}</span></div>
          ${x.resultado && RESULTADO[x.resultado] ? `<span class="chip ${RESULTADO[x.resultado][0]}">${esc(RESULTADO[x.resultado][1])}</span>` : ''}
          <span class="fe-ir" aria-hidden="true">›</span>
        </button>${htmlVerHoja(x, i)}${htmlVersionesFicha(x, i)}</li>`)).join('')}${filaBal}${filaDocs}</ul>` : `<p class="vacio">${esc(vacio)}</p>`}
      ${notaMed}
    </section>`;
  }

  /* 20-nov (JC): las versiones anteriores de una hoja que salió NO APTO, plegadas; se leen tal cual se cerraron. */
  function htmlVersionesFicha(x, i) {
    const vs = (x.versiones || []).filter((v) => !v.actual);
    if (!vs.length) return '';
    return `<details class="versiones-ficha"><summary>Versiones anteriores · ${vs.length}</summary><ul class="lista-ios filas-ficha sin-tarjetas">${vs.map((v) => `
        <li class="fila-ficha"><button class="fila-ios" data-cx="hoja-version" data-i="${i}" data-v="${v.n}">
          <i class="fe-punto ${v.resultado === 'noApto' ? 'mal' : v.resultado === 'apto' ? 'bien' : ''}" aria-hidden="true"></i>
          <div class="fila-principal"><strong>v${v.n}</strong><span class="sub">${esc([fechaCorta(v.fecha), v.autor, v.firmada ? 'firmada' : null, v.fotos ? `${v.fotos} foto${v.fotos === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ') || 'Sin fecha')}</span></div>
          ${v.resultado && RESULTADO[v.resultado] ? `<span class="chip ${RESULTADO[v.resultado][0]}">${esc(RESULTADO[v.resultado][1])}</span>` : ''}
          <span class="fe-ir" aria-hidden="true">›</span>
        </button></li>`).join('')}</ul></details>`;
  }

  /*
   * LA DOCUMENTACIÓN DEL EQUIPO EN SU FICHA (20-nov-2026, JC, sobre UTA-N10-PITCH 03: «aquí también tiene que estar la
   * ficha técnica del equipo, marcado CE, manual de instrucciones, puesta en marcha del fabricante si la hay»). Los datos
   * llegan con el equipo (api/equipo › documentos: la misma fuente que el panel del plano) y las filas salen de la pieza
   * compartida (panelEquipoPlano.filasDocumentosEquipo). Una fila «Documentación» plegable, con la misma fila, punto y
   * flecha que las fichas; dentro, una fila por papel que abre su PDF, o «Falta» si no está.
   */
  const filasDocsDe = (f) => {
    const P = window.PANEL_EQUIPO_PLANO;
    return P && P.filasDocumentosEquipo && Array.isArray(f.documentos) ? P.filasDocumentosEquipo(f.documentos, f.equipo || f) : null; /* el equipo trae la familia (sinHojaFabricante), la respuesta no (30-nov) */
  };
  function htmlFilaDocumentos(f) {
    const filas = filasDocsDe(f);
    if (!filas) return '';
    const faltan = filas.filter((x) => x.estado === 'falta').map((x) => x.titulo);
    const sub = faltan.length ? `Falta: ${faltan.join(', ')}` : filas.some((x) => x.clave === 'fichaPM') ? 'Ficha técnica, marcado CE, manual y puesta en marcha' : 'Ficha técnica, marcado CE y manual';
    let n = 0;
    const filaPapel = (x) => {
      if (x.estado !== 'doc') {
        return `<li class="fila-ficha"><div class="fila-ios apagada">
            <i class="fe-punto mal" aria-hidden="true"></i>
            <div class="fila-principal"><strong>${esc(x.titulo)}</strong><span class="sub">No está en la documentación del equipo.</span></div>
            <span class="chip mal">Falta</span><span></span>
          </div></li>`;
      }
      return x.archivos.map((a) => {
        const i = n++;
        const pie = [a.unidadTag, a.nombre, a.nivel === 'modelo' ? 'del modelo' : null].filter(Boolean).join(' · ');
        if (!a.url) {
          return `<li class="fila-ficha"><div class="fila-ios apagada">
            <i class="fe-punto aviso" aria-hidden="true"></i>
            <div class="fila-principal"><strong>${esc(x.titulo)}</strong><span class="sub">${esc(pie)} · está en el ordenador de la oficina</span></div>
            <span></span><span></span>
          </div></li>`;
        }
        return `<li class="fila-ficha"><button class="fila-ios" data-cx="ver-doc-equipo" data-clave="${esc(x.clave)}" data-n="${i}">
            <i class="fe-punto bien" aria-hidden="true"></i>
            <div class="fila-principal"><strong>${esc(x.titulo)}</strong><span class="sub">${esc(pie)}</span></div>
            <span></span>
            <span class="fe-ir" aria-hidden="true">›</span>
          </button></li>`;
      }).join('');
    };
    return `
        <li class="fila-ficha fila-docs"><details class="docs-equipo">
          <summary class="fila-ios">
            <i class="fe-punto ${faltan.length ? 'mal' : 'bien'}" aria-hidden="true"></i>
            <div class="fila-principal"><strong>Documentación</strong><span class="sub">${esc(sub)}</span></div>
            ${faltan.length ? `<span class="chip mal">${faltan.length === 1 ? 'Falta 1' : `Faltan ${faltan.length}`}</span>` : '<span></span>'}
            <span class="fe-ir" aria-hidden="true">›</span>
          </summary>
          <ul class="lista-ios filas-ficha sin-tarjetas docs-lista">${filas.map(filaPapel).join('')}</ul>
        </details></li>`;
  }
  /* Abrir un papel: el subido desde el teléfono, en la vista previa de la app; el enlace del SharePoint, en el navegador. */
  function verDocEquipo(b) {
    const filas = ficha && filasDocsDe(ficha);
    if (!filas) return;
    const a = filas.flatMap((x) => (x.estado === 'doc' ? x.archivos.map((y) => ({ ...y, titulo: x.titulo })) : []))[Number(b.dataset.n)];
    if (!a || !a.url) return;
    if (/^api\//.test(a.url)) { compartirPdf(a.url, `${[ficha.equipo.tag, a.titulo].filter(Boolean).join(' - ')}.pdf`, b); return; }
    window.open(a.url, '_blank', 'noopener');
  }

  /* Split y VRF: lo guardado antes en otra unidad del conjunto, para leerlo (no cuenta). */
  function htmlConservadas() {
    const cs = ((fichasEq && fichasEq.ok !== false && fichasEq.fichas) || []).map((x, i) => [x, i]).filter(([x]) => x.conservada);
    if (!cs.length) return '';
    return `<section id="fichas-conservadas" data-plegable>
      <h2>Guardadas antes en otra unidad <span class="cuenta">${cs.length}</span></h2>
      <p class="nota">Se hicieron antes de juntar el conjunto: se conservan y se pueden leer; no cuentan para «completo».</p>
      <ul class="lista-ios">${cs.map(([x, i]) => `
        <li><button class="fila-ios" data-cx="hoja" data-i="${i}">
          <div class="fila-principal"><strong>${esc(nombreFicha(x))}</strong><span>${chipFicha(x.estado, x.resultado, x.medidos, x.bocasSinMedir, x.sinFechaNiFirma)}</span></div>
          <div class="sub">${esc([x.unidadTag, CLASE_FICHA[x.clase] || x.clase, textoMedidos(x)].filter(Boolean).join(' · '))}</div>
        </button>${htmlVerHoja(x, i)}</li>`).join('')}</ul>
    </section>`;
  }

  /*
   * EL CHIP DE LA FILA DEL BALANCEO DICE LO MISMO QUE SU SUBTÍTULO (JC, 29-oct:
   * «que no pasen esas incoherencias»). La fila junta las bocas del plano y la
   * hoja: antes el chip era solo el de la hoja, y salía «Completa» con «3 de 10
   * bocas medidas» debajo o «Sin empezar» con todas medidas.
   */
  function chipFilaBalanceo(nBocas, medidas, fuera, hoja) {
    if (fuera) return `<span class="chip mal">${fuera} fuera</span>`;
    const est = hoja ? estadoVisible(hoja.estado, hoja.medidos, hoja.bocasSinMedir, hoja.sinFechaNiFirma) : null;
    const hojaSin = !hoja || est === 'sinEmpezar' || est === 'sinFicha';
    if (nBocas && medidas < nBocas) {
      return !medidas && hojaSin ? chipFicha('sinEmpezar') : chipFicha('pendiente');
    }
    if (hoja) return nBocas && hojaSin ? chipFicha('pendiente') : chipFicha(hoja.estado, hoja.resultado, hoja.medidos, hoja.bocasSinMedir, hoja.sinFechaNiFirma);
    return nBocas ? '<span class="chip bien">Medido</span>' : '';
  }

  /* El punto del balanceo toma el tono del chip que ya calcula chipFilaBalanceo. */
  const puntoBalanceo = (chip) => { const m = /class="chip (\w+)"/.exec(chip || ''); const t = m && ['bien', 'mal', 'aviso'].includes(m[1]) ? m[1] : ''; const n = (/>([^<]+)</.exec(chip || '') || [])[1] || ''; return `<i class="fe-punto ${t}" role="img" aria-label="${esc(n)}" title="${esc(n)}"></i>`; };
  function htmlFilaBalanceo(f) {
    const bocas = f.planos.flatMap((p) => p.bocas);
    const medidas = bocas.filter((b) => b.caudal !== null && b.caudal !== undefined).length;
    const fuera = bocas.filter((b) => b.estado === 'alto' || b.estado === 'bajo').length;
    const hoja = ((fichasEq && fichasEq.fichas) || []).find((x) => x.clase === 'balanceo' && !x.conservada);
    const chip = chipFilaBalanceo(bocas.length, medidas, fuera, hoja);
    /* Sin bocas, lo que dice la fila es lo de su hoja (que es lo que abre). */
    const sub = bocas.length ? `${medidas} de ${bocas.length} bocas medidas`
      : ['Sin plano de bocas', hoja ? textoMedidos(hoja) : null].filter(Boolean).join(' · ');
    const med = f.medicion || {};
    const extra = med.velocidad ? `a velocidad ${med.velocidad}` : (bocas.length ? null : (med.texto || null));
    return `
        <li class="fila-ficha"><button class="fila-ios" data-cx="ver-balanceo">
          ${puntoBalanceo(chip)}
          <div class="fila-principal"><strong>Balanceo</strong><span class="sub">${esc([sub, extra].filter(Boolean).join(' · '))}</span></div>
          <span class="fe-ir" aria-hidden="true">›</span>
        </button></li>`;
  }

  const ahoraEs = () => { const d = new Date(); const d2 = (n) => String(n).padStart(2, '0'); return `${d2(d.getDate())}/${d2(d.getMonth() + 1)}/${d.getFullYear()} ${d2(d.getHours())}:${d2(d.getMinutes())}`; };
  const hoyIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const coma = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
  const num = (t) => { const s = String(t ?? '').trim().replace(/\s/g, '').replace(',', '.'); return s === '' ? null : (Number.isFinite(Number(s)) ? Number(s) : NaN); };

  /* Una ficha leída del servidor, lista para teclear en ella (la hoja o la toma de datos). */
  const FECHA_SOLO_GARANTIA = /^2025-0[45789]-01/;
  function nuevaHoja(ref, nombre, r) {
    const h = { ref, nombre, f: r, valores: {}, cabecera: {}, observaciones: undefined, nuevas: [], quitar: new Set(), cambiada: false };
    /* Hoy y quien lleva el teléfono, de entrada (se pueden cambiar). */
    /* 23-nov-2026 (JC: «hay que ponerles fechas»): la fecha de garantía que trae el libro (día 1 de 2025,
       shared/commissioning/fechaPM.js › FECHAS_SOLO_GARANTIA) no es el día de la toma: también se cambia por hoy. */
    if (r.editable && (!r.cabecera.fechaEnsayo || FECHA_SOLO_GARANTIA.test(String(r.cabecera.fechaEnsayo)))) h.cabecera.fechaEnsayo = hoyIso();
    if (r.editable && !r.cabecera.realizadoPor) {
      let s = null;
      try { s = window.ACCESO_MOVIL && window.ACCESO_MOVIL.sesion(); } catch { /* sin sesión */ }
      if (s && s.nombre) h.cabecera.realizadoPor = s.nombre;
    }
    /* Estanqueidad: 24 h de duración por defecto (estándar de obra); la presión nunca se inventa. */
    if (r.editable && /^estanq/.test(r.plantilla.clase || '')) {
      for (const sec of r.secciones || []) for (const pt of sec.puntos || []) {
        if (pt.codigo === 'duracion_h' && (pt.valor === undefined || pt.valor === null || pt.valor === '')) h.valores.duracion_h = { v: 24 };
      }
    }
    return h;
  }

  /*
   * EL BALANCEO ABRE CON SU RED (12-nov-2026, JC: «cuando seleccionamos el
   * balanceo ya deben verse los conductos y los difusores y rejas»). La hoja
   * de caudales trae arriba el plano de la red según el modelo, con cada boca
   * numerada, y debajo la tabla de esas mismas bocas para medirlas aquí. Lo
   * medido va al balanceo del equipo; la boca se crea al apuntar algo de ella.
   */
  async function pedirRed(x) {
    if (!ficha || !x || x.clase !== 'balanceo') return null;
    try { const r = await C.pedir(`api/red-modelo?equipo=${encodeURIComponent(ficha.equipo.id)}&ancho=${anchoRed()}`); return r && r.ok && r.bocas && r.bocas.length ? r : null; } catch { return null; }
  }
  /* El ancho al que se verá el plano de la red (en el iPad, la mitad izquierda): el servidor dibuja letra y bocas a ese tamaño. */
  const anchoRed = () => { const w = Math.min(window.innerWidth || 390, 1040) - 40; return Math.round(window.innerWidth >= 760 ? w * 0.55 : w); };
  function ponerRed(h, red) {
    h.red = red || null;
    if (!red || !h.f.editable) return;
    /* La zona servida, de las salas de su red (se puede cambiar). */
    const sec = h.f.secciones.find((s) => s.tipo === 'datos');
    const z = sec && sec.puntos.find((p) => p.codigo === 'zona_servida');
    const ya = z && (h.valores.zona_servida && h.valores.zona_servida.v !== undefined ? h.valores.zona_servida.v : z.valor);
    if (z && !ya && red.salas && red.salas.length) h.valores.zona_servida = { ...(h.valores.zona_servida || {}), v: red.salas.join(', ') };
  }
  const redDe = (h) => (h && h.red && h.red.ok && h.f.plantilla.codigo === 'BALANCEO_CAUDALES' ? h.red : null);
  const NOMBRE_CIRCUITO = { impulsion: 'Impulsión', retorno: 'Retorno', extraccion: 'Extracción', aporte: 'Aporte de aire', sinCircuito: 'Sin circuito' };
  const tieneDato = (v) => v !== null && v !== undefined && v !== '';
  function htmlPlanoRed(red, cual, conLaminas = true) {
    const lam = Math.min(cual || 0, red.laminas.length - 1);
    const l = red.laminas[lam];
    const hay = new Set(red.bocas.map((b) => b.circuito));
    return `<figure class="plano-bocas red-cx" data-plano-fig="red-modelo">
      <div class="plano-marco" data-paleta="vidaire"><div class="plano-lienzo">${l.svg}</div></div>
      <figcaption><span class="leyenda">${(red.circuitos || []).filter((c) => hay.has(c.id)).map((c) => `<i style="background:${esc(c.color || '')}"></i>${esc(c.nombre)} `).join('')}<i class="bien"></i>Medida</span>
        <span class="zoom-botones"><button class="enlace" data-cx="zoom-menos" aria-label="Alejar">−</button><button class="enlace" data-cx="zoom-mas" aria-label="Acercar">+</button>
        <button class="enlace" data-cx="plano-grande">Ampliar</button></span>
        <span class="pie-red">${esc(l.pie || l.planta || '')}</span>
        ${conLaminas && red.laminas.length > 1 ? `<span class="laminas-red">${red.laminas.map((x, i) => `<button class="chip ${i === lam ? 'info' : 'neutra'}" data-cx="lamina-red" data-i="${i}">${esc(x.planta || `Lámina ${i + 1}`)}</button>`).join('')}</span>` : ''}
      </figcaption>
    </figure>`;
  }
  function htmlTablaRed(red, ed) {
    const grupos = [];
    for (const b of red.bocas) { let g = grupos.find((x) => x.c === b.circuito); if (!g) { g = { c: b.circuito, bocas: [] }; grupos.push(g); } g.bocas.push(b); }
    const campo = (b, k, v, ph, rot) => (b.medible && ed
      ? `<input inputmode="decimal" autocomplete="off" enterkeyhint="next" class="cifra" value="${esc(coma(v))}" data-red-k="${k}" placeholder="${ph}" aria-label="${esc(`${rot} de ${b.etiqueta}`)}">`
      : `<span class="cifra ${tieneDato(v) ? '' : 'tenue'}">${tieneDato(v) ? cifra(v, 0) : (k === 'caudalProyecto' ? 'por confirmar' : '—')}</span>`);
    return `<div class="tabla-red" data-tabla-red>
      <div class="cab-red"><span>N.º</span><span>Boca y sala</span><span>Proyecto <small>m³/h</small></span><span>Medido <small>m³/h</small></span></div>
      ${grupos.map((g) => `<h4 data-grupo-red="${esc(g.c)}"><i class="punto-red" style="background:${esc(((red.circuitos || []).find((c) => c.id === g.c) || {}).color || '')}"></i>${esc(NOMBRE_CIRCUITO[g.c] || g.c)} <span class="tenue" data-cuenta-red="${esc(g.c)}">${cuentaRed(g.bocas)}</span></h4>
      <ul>${g.bocas.map((b) => `<li data-fila-boca="${esc(b.etiqueta)}" class="${tieneDato(b.medido) ? 'medida' : ''}">
        <b class="n cifra">${esc(b.etiqueta)}</b>
        <span class="boca-quien"><strong>${esc([b.tipo, b.dim].filter(Boolean).join(' '))}</strong><small>${b.sala ? esc(b.sala) : 'Sala por confirmar'}</small></span>
        ${campo(b, 'caudalProyecto', b.proyecto, 'por confirmar', 'Caudal de proyecto')}
        ${campo(b, 'caudalMedido', b.medido, '', 'Caudal medido')}
      </li>`).join('')}</ul>`).join('')}
      <p class="nota">El modelo no trae el caudal de cada boca: el de proyecto se apunta aquí y, mientras falte, queda «por confirmar».</p>
    </div>`;
  }
  const cuentaRed = (bocas) => { const m = bocas.filter((b) => tieneDato(b.medido)).length; return `${bocas.length} boca${bocas.length === 1 ? '' : 's'} · ${m} medida${m === 1 ? '' : 's'}`; };
  function htmlRedHoja(red, ed) {
    return `<section class="bal-red"><div class="bal-red-plano">${htmlPlanoRed(red, hoja.lamina)}</div><div class="bal-red-bocas"><h3 class="banda">Bocas <span class="tenue" data-cuenta-red="todas">${cuentaRed(red.bocas)}</span></h3>${htmlTablaRed(red, ed)}</div></section>`;
  }
  /* Lo que falta de verdad en la red: bocas sin medir y bocas sin caudal de proyecto. */
  function faltaRed(red) {
    const med = red.bocas.filter((b) => b.medible);
    return { sinMedir: med.filter((b) => !tieneDato(b.medido)).length, sinProyecto: med.filter((b) => !tieneDato(b.proyecto)).length, de: med.length };
  }
  /* El color de cada boca del plano: medida o pendiente; y la que se ha tocado, resaltada. */
  function marcarRed() {
    const red = redDe(hoja);
    if (!red) return;
    const fig = $app.querySelector('.red-cx');
    for (const b of red.bocas) {
      const g = fig && fig.querySelector(`g[data-boca="${b.etiqueta}"]`);
      if (g) g.classList.toggle('medida', tieneDato(b.medido));
      const li = $app.querySelector(`[data-fila-boca="${b.etiqueta}"]`);
      if (li) li.classList.toggle('medida', tieneDato(b.medido));
    }
    $app.querySelectorAll('[data-cuenta-red]').forEach((x) => { const c = x.dataset.cuentaRed; x.textContent = cuentaRed(c === 'todas' ? red.bocas : red.bocas.filter((b) => b.circuito === c)); });
    const f = $app.querySelector('[data-falta-red]');
    if (f) f.innerHTML = htmlLoQueFalta(hoja.f, hoja.pasos, hoja.pasos ? 6 : 30);
  }
  function elegirBocaRed(et, irAFila) {
    $app.querySelectorAll('.red-cx g.elegida, [data-fila-boca].elegida').forEach((x) => x.classList.remove('elegida'));
    const li = $app.querySelector(`[data-fila-boca="${et}"]`);
    const g = $app.querySelector(`.red-cx g[data-boca="${et}"]`);
    if (g) g.classList.add('elegida');
    if (!li) return;
    li.classList.add('elegida');
    if (!irAFila) return;
    const fig = $app.querySelector('.red-cx.grande');
    if (fig) cerrarPlanoGrande(fig);
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const i = li.querySelector('input[data-red-k="caudalMedido"]');
    if (i) i.focus({ preventScroll: true });
  }
  async function medirRed(el) {
    const li = el.closest('[data-fila-boca]');
    const red = redDe(hoja);
    if (!li || !red || !ficha) return;
    const b = red.bocas.find((x) => x.etiqueta === li.dataset.filaBoca);
    const k = el.dataset.redK;
    const antes = b ? (k === 'caudalMedido' ? b.medido : b.proyecto) : null;
    const n = el.value.trim() === '' ? null : num(el.value);
    if (n !== null && (Number.isNaN(n) || n < 0 || n > 100000)) { el.classList.add('mal'); C.aviso('El caudal tiene que estar entre 0 y 100.000 m³/h.'); return; }
    el.classList.remove('mal');
    if (!b || n === antes) return;
    const h = hoja;
    try {
      const r = await C.postJson('api/red-modelo/medir', { equipoId: ficha.equipo.id, etiqueta: b.etiqueta, ancho: anchoRed(), [k]: n === null ? '' : n });
      if (!r.ok) throw new Error(r.error);
      if (r.red && r.red.ok) h.red = r.red;
      if (r.equipo && ficha && ficha.equipo.id === r.equipo.id) { const { red: _red, ...eq } = r; ficha = eq; }
      if (hoja === h && activa()) marcarRed();
    } catch (e) {
      el.value = coma(antes);
      C.aviso(e && e.message ? e.message : 'No se ha podido guardar la medida de la boca.');
    }
  }

  async function abrirHoja(i, version = null) {
    const x = fichasEq && fichasEq.fichas[i];
    if (!x) return;
    /* Lo tecleado en la toma de datos y sin guardar sigue en la hoja completa. */
    const t = version ? null : tomas.get(claveToma(x));
    /* 20-nov: con `version`, una anterior (solo lectura): sin borradores. */
    const ref = { obra: fichasEq.equipo.obraId, clave: x.clave, plantilla: x.plantilla, ...(version ? { version: String(version) } : {}) };
    /* La misma ficha aún guardándose (se salió hace un momento): se sigue con ella, no con una copia. */
    const viva = version ? null : (t && t.f && t.cambiada) ? t : vivas.get(claveBorrador(ref));
    if (viva && viva.f && viva.cambiada) {
      tomas.delete(claveToma(x));
      viva.nombre = nombreFicha(x);
      hoja = viva;
      hoja.fotoUi = x.papel === 'UI' && x.unidadId ? { equipoId: x.unidadId, tag: x.unidadTag || '' } : null;
      if (!hoja.red) ponerRed(hoja, await pedirRed(x));
      pintarHoja();
      window.scrollTo(0, 0);
      return;
    }
    $app.innerHTML = '<p class="cargando">Cargando la ficha…</p>';
    abriendoHoja += 1;
    try {
      /* La red del modelo se pide a la vez: la hoja de balanceo abre ya con su plano (JC, 12-nov). */
      const [r, red] = await Promise.all([C.pedir(`api/ficha?${new URLSearchParams(ref)}`), pedirRed(x)]);
      if (!r.ok) throw new Error(r.error);
      hoja = version ? nuevaHoja(ref, nombreFicha(x), r) : await recuperarBorrador(nuevaHoja(ref, nombreFicha(x), r));
      ponerRed(hoja, red);
      hoja.fotoUi = x.papel === 'UI' && x.unidadId ? { equipoId: x.unidadId, tag: x.unidadTag || '' } : null;
      pintarHoja();
      window.scrollTo(0, 0);
    } catch (e) {
      C.aviso(e.message);
      /* No se abrió: si venía directa del equipo, se queda en el equipo (no en el balanceo). */
      if (balDirecto) { balDirecto = false; pestanaEq = 'equipo'; }
      pintarFicha();
    } finally { abriendoHoja -= 1; }
  }

  /* Lo que se ve: lo tecleado ahora si lo hay; si no, lo guardado. */
  const valorDe = (p, k = 'v') => {
    const c = hoja.valores[p.codigo];
    if (c && c[k] !== undefined) return c[k];
    return k === 'v' ? p.valor : p[k];
  };
  const cabDe = (k) => (hoja.cabecera[k] !== undefined ? hoja.cabecera[k] : hoja.f.cabecera[k]);

  const BOTONES_RESP = { siNoNa: [['si', 'Sí'], ['no', 'No'], ['na', 'N/A']], siNo: [['si', 'Sí'], ['no', 'No']], okNoOk: [['ok', 'OK'], ['noOk', 'NO OK']] };
  /* El color del botón marcado: la misma regla que el PDF (reglasCx.tonoRespuesta,
     29-oct-2026). Rojo solo lo NO conforme: el «No» de un punto de chequeo, el
     «NO OK» y el «Sí» de una fuga. Un dato de la instalación («Asociado a red
     de conductos») es una respuesta, sin rojo ni verde. */
  const tonoResp = (p, k, tipoSeccion) => {
    if (k === 'noOk') return 'mal';
    if (k === 'ok') return 'bien';
    if (k === 'na') return 'neutra';
    if (p && p.tipo === 'siNo' && /fuga/i.test(String(p.codigo || ''))) return k === 'si' ? 'mal' : 'bien';
    const deChequeo = tipoSeccion ? tipoSeccion === 'checklist' : !(p && p.tipo === 'siNo');
    if (!deChequeo) return 'neutra';
    return k === 'no' ? 'mal' : 'bien';
  };
  const claseResp = (k, p, tipoSeccion) => `activa ${tonoResp(p, k, tipoSeccion)}`;

  /*
   * LA HOJA DENSA, como la hoja del PDF (15-oct-2026, JC: «no me gustan nada
   * esos listados tan largos con campos tan grandes para datos tan
   * pequeños»): etiqueta y campo en la misma fila, los parámetros en tabla
   * con Proyecto | Fabricante | Medido una sola vez arriba, Sí/No/N/A
   * pequeños dentro de la fila e impulsión y retorno lado a lado.
   */
  const obligatorioDe = (p) => (p.obligatorio ? ' <b class="obligatorio" aria-label="obligatorio">*</b>' : '');
  const unidadDe = (p) => (p.unidad ? ` <span class="tenue">${esc(p.unidad)}</span>` : '');

  /* Solo el campo, sin etiqueta: para las filas y las rejillas. */
  function inputPunto(p, ed, aria, tipoSeccion) {
    const dis = ed ? '' : 'disabled';
    const v = valorDe(p);
    const a = `aria-label="${esc(aria || p.etiqueta)}"`;
    if (BOTONES_RESP[p.tipo]) {
      return `<div class="respuestas mini">${BOTONES_RESP[p.tipo].map(([k, n]) => `<button type="button" ${dis} class="${v === k ? claseResp(k, p, tipoSeccion) : ''}" data-h-resp="${k}" data-h-punto="${esc(p.codigo)}">${n}</button>`).join('')}</div>`;
    }
    if (p.tipo === 'numero') return `<input class="cifra corto" inputmode="decimal" data-menos enterkeyhint="next" autocomplete="off" ${dis} ${a} value="${esc(coma(v))}" data-h-punto="${esc(p.codigo)}" data-h-k="v" data-h-num>`;
    if (p.tipo === 'fecha') return `<input type="date" ${dis} ${a} value="${esc(String(v || '').slice(0, 10))}" data-h-punto="${esc(p.codigo)}" data-h-k="v">`;
    if (p.tipo === 'lista') return `<select ${dis} ${a} data-h-punto="${esc(p.codigo)}" data-h-k="v"><option value="">—</option>${(p.opciones || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    return `<input autocomplete="off" enterkeyhint="next" ${dis} ${a} value="${esc(v ?? '')}" data-h-punto="${esc(p.codigo)}" data-h-k="v">`;
  }

  /* Checklists numerados como el PDF del libro (JC, 15-oct): secciones «01 ·»
     y puntos «01.01», desde el 01. Solo se ve así: el código guardado no cambia. */
  const numCheck = (n) => String(n || '').split('.').map((x) => (/^\d+$/.test(x) ? x.padStart(2, '0') : x)).join('.');
  /* Un título de sección de plantilla que viene TODO EN MAYÚSCULAS se enseña en frase («Prueba de estanqueidad»);
     las siglas cortas (PCI, UTA, BMS) se respetan. */
  const PALABRAS_CORTAS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'con', 'por', 'para', 'a', 'o', 'u', 'al', 'un', 'una', 'sin']);
  const enFrase = (t) => {
    const x = String(t || '');
    if (!/[A-Za-zÁÉÍÓÚÑ]{4,}/.test(x) || x !== x.toUpperCase()) return x;
    let primera = true;
    return x.replace(/[A-Za-zÁÉÍÓÚÜÑ]+/g, (w) => {
      const baja = w.toLowerCase();
      const sigla = w.length <= 3 && !PALABRAS_CORTAS.has(baja);
      const r = sigla ? w : (primera ? baja.charAt(0).toUpperCase() + baja.slice(1) : baja);
      primera = false;
      return r;
    });
  };
  const tituloSeccion = (s) => (s.tipo === 'checklist' && s.numero ? `${numCheck(s.numero)} · ${enFrase(s.titulo)}` : enFrase(s.titulo));

  /* Una fila: etiqueta a la izquierda, campo (o Sí/No/N/A) a la derecha. */
  function campoPunto(s, p, ed) {
    if (s.tipo === 'parametros') return filaParametro(p, ed);
    const num = s.tipo === 'checklist' ? `<span class="num">${esc(numCheck(p.numero || p.codigo))}</span>` : '';
    const clase = BOTONES_RESP[p.tipo] ? 'fd resp' : `fd${p.tipo === 'numero' ? ' n' : ''}`;
    return `<div class="${clase}"><span class="et">${num}${esc(p.etiqueta)}${obligatorioDe(p)}${unidadDe(p)}</span>${inputPunto(p, ed, null, s.tipo)}</div>`;
  }

  /* Lo calculado (la diferencia de presión de la escalera, 13-nov) se ve y no se teclea: lo pone el servidor. */
  const casillaParametro = (p, k, n, dis) => (p.calculado
    ? `<input class="cifra${k === 'm' ? ' medido' : ''}" disabled aria-label="${esc(`${p.etiqueta} · ${n} (se calcula sola)`)}" value="${k === 'f' ? '' : esc(coma(p[k]))}">`
    : `<input class="cifra${k === 'm' ? ' medido' : ''}" inputmode="decimal" data-menos enterkeyhint="next" autocomplete="off" ${dis}
      aria-label="${esc(`${p.etiqueta} · ${n}`)}" value="${esc(coma(valorDe(p, k)))}" data-h-punto="${esc(p.codigo)}" data-h-k="${k}">`);
  /* La desviación y el resultado de un parámetro, como los calcula el servidor. */
  function desvParametro(p) {
    const [cr, nr] = p.resultado && RESULTADO[p.resultado] ? RESULTADO[p.resultado] : ['neutra', ''];
    return p.desv !== null && p.desv !== undefined ? `<span class="desv ${cr}">${cifra(p.desv * 100, 1)} %${nr ? ` · ${esc(nr)}` : ''}</span>` : (nr ? `<span class="desv ${cr}">${esc(nr)}</span>` : '');
  }

  function filaParametro(p, ed) {
    const dis = ed ? '' : 'disabled';
    const casilla = (k, n) => casillaParametro(p, k, n, dis);
    const desv = desvParametro(p);
    /* Caudal de aire: de dónde sale el medido (lo tecleado ahora es del equipo). */
    const tecleado = hoja.valores[p.codigo] && hoja.valores[p.codigo].m !== undefined;
    const origen = p.origen ? ` <span class="tenue">· ${esc(tecleado ? 'medido en equipo' : p.origen)}</span>` : '';
    return `<div class="pp"><span class="et">${esc(p.etiqueta)}${obligatorioDe(p)}${unidadDe(p)}${origen}${desv}</span>${casilla('p', 'Proyecto')}${casilla('f', 'Fabricante')}${casilla('m', 'Medido')}</div>${notaFoto(p, ed, tecleado)}`;
  }
  /* LA Tª DEL TERMÓMETRO, TECLEADA POR EL TÉCNICO (5-nov-2026, JC eligió la D: el
     móvil no lee la pantalla de siete segmentos —Tesseract falla, docs/ocr-termometro-prueba-1105.md—).
     Bajo la fila: de qué foto sale lo medido, o lo que el vigía del escritorio
     leyó (propuesta) con un toque para usarlo; y, en las de un split sin medido,
     un aviso de que se teclea lo que marca el termómetro de la foto. */
  function notaFoto(p, ed, tecleado) {
    const cod = esc(p.codigo);
    if (p.propuestaFoto && p.propuestaFoto.m !== undefined && p.propuestaFoto.m !== null) {
      const l = p.propuestaFoto;
      return `<div class="sub tenue nota-foto">La foto de ${esc(l.fi || 'una incidencia')} da ${esc(coma(l.m))}${ed ? ` <button type="button" class="enlace" data-h-usar-foto="${cod}" data-valor="${esc(l.m)}">Usar ${esc(coma(l.m))}</button>` : ''}</div>`;
    }
    if (p.fuenteMedido && !tecleado) return `<div class="sub tenue nota-foto">Leído de la foto de ${esc(p.fuenteMedido)} · mira la foto y corrígelo si no coincide</div>`;
    if (ed && /^t_(salida|entrada)_frio$/.test(String(p.codigo)) && (valorDe(p, 'm') === null || valorDe(p, 'm') === undefined || valorDe(p, 'm') === '')) {
      return '<div class="sub tenue nota-foto">Teclea lo que marca el termómetro en la foto de la incidencia.</div>';
    }
    return '';
  }

  /* Una sección: banda fina con su título y las filas debajo. */
  function htmlSeccion(s, ed) {
    if (s.tipo === 'parametros') {
      return `<h3 class="banda">${esc(enFrase(s.titulo))}</h3>
        <section class="hoja-tabla param">
          <div class="pp cab"><span></span><span>Proyecto</span><span>Fabric.</span><span>Medido</span></div>
          ${s.puntos.map((p) => filaParametro(p, ed)).join('')}
        </section>`;
    }
    const resp = s.puntos.every((p) => BOTONES_RESP[p.tipo]);
    const hacia = ed && resp && hoja ? hoja.f.secciones.indexOf(s) : -1;
    const hayPte = hacia >= 0 && s.puntos.some((p) => BOTONES_RESP[p.tipo].some(([k]) => k === 'si') && valorDe(p) !== 'si');
    return `<h3 class="banda">${esc(tituloSeccion(s))}${hayPte ? ` <button type="button" class="enlace todo-si" data-cx="todo-si" data-sec="${hacia}">Marcar todo Sí en esta sección</button>` : ''}</h3>
      <section class="hoja-tabla ${resp ? 'lista-resp' : 'rejilla-datos'}">${s.puntos.map((p) => campoPunto(s, p, ed)).join('')}</section>`;
  }

  /* «FILTROS IMPULSIÓN» + «FILTROS RETORNO» (o «VENTILADOR DE …»), con los
     mismos datos: una tabla con Impulsión | Retorno en columnas. */
  const LADO_RE = /^(.*?)\s+(?:DE\s+)?(IMPULSI[ÓO]N|RETORNO)$/i;
  function parejaDe(a, b) {
    if (!a || !b || a.tipo !== 'datos' || b.tipo !== 'datos') return false;
    const ma = LADO_RE.exec(a.titulo || '');
    const mb = LADO_RE.exec(b.titulo || '');
    if (!ma || !mb || ma[1].toUpperCase() !== mb[1].toUpperCase()) return false;
    if (!/^IMPULSI/i.test(ma[2]) || !/^RETORNO/i.test(mb[2])) return false;
    return a.puntos.length === b.puntos.length && a.puntos.every((p, i) => p.etiqueta === b.puntos[i].etiqueta && p.tipo === b.puntos[i].tipo);
  }
  function htmlPareja(a, b, ed) {
    const base = LADO_RE.exec(a.titulo)[1];
    return `<h3 class="banda">${esc(base)} · impulsión y retorno</h3>
      <section class="hoja-tabla pareja">
        <div class="ir cab"><span></span><span>Impulsión</span><span>Retorno</span></div>
        ${a.puntos.map((p, i) => `<div class="ir"><span class="et">${esc(p.etiqueta.replace(/\s*\(clase\)$/i, ''))}${obligatorioDe(p)}${unidadDe(p)}</span>${inputPunto(p, ed, `${p.etiqueta} · impulsión`)}${inputPunto(b.puntos[i], ed, `${p.etiqueta} · retorno`)}</div>`).join('')}
      </section>`;
  }

  /*
   * LOS DATOS DEL SISTEMA DE LA FICHA DE BALANCEO, a la manera de su Excel
   * (15-oct-2026, JC: «muy feo este formulario»): el TAG de cabecera, lo de
   * proyecto en lectura, impulsión y retorno lado a lado, la unidad dentro
   * del campo, el método de medida con un toque y lo que mide el técnico
   * grande, abajo, a mano del pulgar.
   */
  const METODOS_BAL = ['Anemómetro', 'Balómetro', 'Tubo de Pitot'];
  function htmlDatosBalanceo(s, ed) {
    const dis = ed ? '' : 'disabled';
    const pt = (c) => s.puntos.find((p) => p.codigo === c) || null;
    const usados = new Set(['equipo', 'zona_servida', 'caudal_proyecto_impulsion', 'caudal_proyecto_retorno', 'metodo_medida',
      'frecuencia_final_impulsion', 'frecuencia_final_retorno', 'presion_estatica_impulsion', 'presion_estatica_retorno',
      'caudal_medido_impulsion', 'caudal_medido_retorno']);
    const tag = (pt('equipo') && valorDe(pt('equipo'))) || (ficha && ficha.equipo.tag) || '';
    const proyecto = (c) => {
      const p = pt(c);
      if (!p) return '<span class="tenue">—</span>';
      const v = valorDe(p);
      if (v !== null && v !== undefined && v !== '' && !(hoja.valores[c] && 'v' in hoja.valores[c])) return `<span class="bal-leido cifra">${cifra(v, 0)} <small>m³/h</small></span>`;
      return ed ? `<span class="con-unidad pequeno"><input inputmode="decimal" autocomplete="off" value="${esc(coma(v))}" data-h-punto="${esc(c)}" data-h-k="v" data-h-num placeholder="—"><i>m³/h</i></span>`
        : '<span class="tenue">—</span>';
    };
    const medida = (c, unidad) => {
      const p = pt(c);
      if (!p) return '<span></span>';
      return `<span class="con-unidad"><input inputmode="decimal" data-menos enterkeyhint="next" autocomplete="off" ${dis} value="${esc(coma(valorDe(p)))}"
        data-h-punto="${esc(c)}" data-h-k="v" data-h-num aria-label="${esc(p.etiqueta)}"><i>${esc(p.unidad || unidad)}</i></span>`;
    };
    const metodo = pt('metodo_medida');
    const vm = metodo ? valorDe(metodo) : null;
    const otros = s.puntos.filter((p) => !usados.has(p.codigo));
    return `<h2>Datos del sistema</h2>
      <section class="grupo bal-datos">
        <div class="bal-tag"><span>Equipo (TAG)</span><strong class="cifra">${esc(tag || '—')}</strong></div>
        ${pt('zona_servida') ? `<label class="bal-zona"><span>Zona servida</span><textarea rows="1" autocomplete="off" ${dis}
          data-h-punto="zona_servida" data-h-k="v" placeholder="Salas a las que da servicio">${esc(valorDe(pt('zona_servida')) ?? '')}</textarea></label>` : ''}
        <div class="bal-tabla">
          <div class="bal-cab"><span></span><span>Impulsión</span><span>Retorno</span></div>
          <div class="bal-fila proyecto"><span>Caudal proyecto</span>${proyecto('caudal_proyecto_impulsion')}${proyecto('caudal_proyecto_retorno')}</div>
          <div class="bal-sub">Lo mides tú</div>
          <div class="bal-fila"><span>Frecuencia final</span>${medida('frecuencia_final_impulsion', 'Hz')}${medida('frecuencia_final_retorno', 'Hz')}</div>
          <div class="bal-fila"><span>Presión estática</span>${medida('presion_estatica_impulsion', 'Pa')}${medida('presion_estatica_retorno', 'Pa')}</div>
          ${pt('caudal_medido_impulsion') ? `<div class="bal-fila"><span>Caudal total <small class="tenue">si procede</small></span>${medida('caudal_medido_impulsion', 'm³/h')}${medida('caudal_medido_retorno', 'm³/h')}</div>` : ''}
        </div>
        ${metodo ? `<div class="bal-metodo"><span>Método de medida</span>
          <div class="respuestas segmento">${METODOS_BAL.map((m) => `<button type="button" ${dis} class="${vm === m ? 'activa' : ''}" data-h-resp="${esc(m)}" data-h-punto="metodo_medida">${esc(m)}</button>`).join('')}</div>
          ${vm && !METODOS_BAL.includes(vm) ? `<div class="sub">Apuntado: ${esc(vm)}</div>` : ''}</div>` : ''}
        ${otros.map((p) => campoPunto(s, p, ed)).join('')}
      </section>`;
  }

  /*
   * LA HOJA POR APARTADOS (revisión UX, 18-oct): un checklist de 42 preguntas
   * era una sola página que no se acababa nunca, con «Guardar» al fondo. Si la
   * hoja es larga se parte en apartados, con una barra arriba que dice cuántos
   * obligatorios lleva cada uno (✓ si están todos) y «Siguiente» al final.
   * Las hojas cortas siguen en una página.
   */
  const PUNTOS_UNA_PAGINA = 15;
  const PUNTOS_POR_PASO = 8;
  const relleno = (s, p) => {
    const v = s.tipo === 'parametros' ? valorDe(p, 'm') : valorDe(p);
    return v !== null && v !== undefined && v !== '';
  };
  /* Los apartados: las secciones (con sus parejas), juntando las pequeñas seguidas. */
  function pasosHoja(f, ed) {
    const secs = f.secciones.filter((s) => s.tipo !== 'fotos' && (s.tipo === 'bocas' || s.puntos.length));
    const trozos = [];
    for (let i = 0; i < secs.length; i += 1) {
      const s = secs[i];
      if (s.tipo === 'bocas' && redDe(hoja)) continue;
      else if (s.tipo === 'bocas') trozos.push({ secs: [s], solo: true, html: `<h3 class="banda">${esc(enFrase(s.titulo))}</h3><p class="nota">Las bocas se miden en la ficha del equipo (boca a boca sobre su plano) y salen en el informe del balanceo.</p>` });
      else if (s.tipo === 'datos' && f.plantilla.codigo === 'BALANCEO_CAUDALES') trozos.push({ secs: [s], solo: true, html: htmlDatosBalanceo(s, ed) });
      else if (parejaDe(s, secs[i + 1])) { trozos.push({ secs: [s, secs[i + 1]], html: htmlPareja(s, secs[i + 1], ed) }); i += 1; }
      else trozos.push({ secs: [s], html: htmlSeccion(s, ed) });
    }
    const pasos = [];
    for (const t of trozos) {
      const n = t.secs.reduce((a, s) => a + s.puntos.length, 0);
      const ult = pasos[pasos.length - 1];
      if (ult && !t.solo && !ult.solo && ult.n + n <= PUNTOS_POR_PASO) { ult.secs.push(...t.secs); ult.html += t.html; ult.n += n; }
      else pasos.push({ ...t, secs: [...t.secs], n, titulo: t.secs[0].tipo === 'checklist' && t.secs[0].numero ? tituloSeccion(t.secs[0]) : (LADO_RE.exec(t.secs[0].titulo || '') || [null, t.secs[0].titulo])[1] });
    }
    return pasos;
  }
  /* Obligatorios rellenos de un apartado: [hechos, de]. */
  function cuentaPaso(paso) {
    let hechos = 0;
    let de = 0;
    for (const s of paso.secs) for (const p of s.puntos) if (p.obligatorio) { de += 1; if (relleno(s, p)) hechos += 1; }
    return [hechos, de];
  }
  const marcaPaso = (paso) => {
    const [hechos, de] = cuentaPaso(paso);
    return !de ? '' : hechos === de ? '<b class="ok" aria-label="completo">✓</b>' : `<small>${hechos}/${de}</small>`;
  };
  function refrescarPasos() {
    if (!hoja || !hoja.pasos) return;
    $app.querySelectorAll('[data-cx="paso-hoja"][data-paso]').forEach((b) => {
      const paso = hoja.pasos[Number(b.dataset.paso)];
      const m = b.querySelector('.marca');
      if (paso && m) m.innerHTML = marcaPaso(paso);
    });
  }
  /* 22-nov (revisión UI/UX): los apartados, en un desplegable «1/4 · Datos ▾» con los títulos enteros en lista; antes, una tira que se
     deslizaba de lado y cortaba «INSTALACIÓN DEL EQ…». El resumen dice en cuál estás y cuántos hay. */
  function resumenPaso(i, pasos) {
    const n = pasos.length + 1;
    const t = i >= pasos.length ? 'Cierre' : pasos[i].titulo;
    return `<span class="n">${i + 1}/${n}</span><span class="t">${esc(t)}</span><span class="marca">${i < pasos.length ? marcaPaso(pasos[i]) : ''}</span>`;
  }
  function irAPaso(i) {
    const n = $app.querySelectorAll('.paso-hoja').length;
    if (!n) return;
    hoja.paso = Math.max(0, Math.min(n - 1, i));
    $app.querySelectorAll('.paso-hoja').forEach((x, k) => { x.hidden = k !== hoja.paso; });
    $app.querySelectorAll('.pasos-hoja [data-paso]').forEach((b, k) => { b.setAttribute('aria-selected', String(k === hoja.paso)); b.classList.toggle('activa', k === hoja.paso); });
    const sel = $app.querySelector('[data-pasos-sel]');
    if (sel) {
      const res = sel.querySelector('[data-pasos-resumen]');
      if (res && hoja.pasos) res.innerHTML = resumenPaso(hoja.paso, hoja.pasos);
      sel.open = false;
    }
    window.scrollTo(0, 0);
  }
  /* El aviso discreto del autoguardado (sin botón Guardar que se pueda olvidar). */
  const TEXTO_AG = { guardando: 'Guardando…', guardado: 'Guardado', movil: 'Guardado en el móvil', sinRed: 'Sin conexión, se guardará', error: 'No se ha guardado', pendiente: 'Sin guardar' };
  const marcaAG = (estado) => `<span class="autoguardado ${esc(estado || '')}" role="status" aria-live="polite">${esc(TEXTO_AG[estado] || '')}</span>`;
  const estadoGuardar = (h) => marcaAG(h._estado || (h.cambiada ? 'movil' : ''));

  /*
   * «LO QUE FALTA» CON LA MISMA CUENTA QUE LA PASTILLA (revisión UX 18-oct, 5):
   * la pastilla de arriba dice «0/42» (medidas obligatorias) y esta lista decía
   * 44, porque metía la fecha y el «realizado por». Ahora se separan: primero
   * los datos (que se resuelven aquí mismo) y luego las medidas, que en una
   * hoja por apartados no se listan una a una («Respuesta 3.5» × 40) sino por
   * apartado, con un enlace que lleva a él.
   */
  function htmlLoQueFalta(f, pasos, vistos) {
    const red = hoja && hoja.f === f ? redDe(hoja) : null;
    if (red) return htmlFaltaRed(f, red);
    if (!f.faltan.length) return '';
    /* Fecha y «Realizado por» ya precargados en la hoja (hoy y quien lleva el móvil): no son faltas. */
    const yaPuesto = (x) => hoja && hoja.f === f && ((/^Fecha de ensayo/i.test(x) && cabDe('fechaEnsayo')) || (/^Realizado por/i.test(x) && cabDe('realizadoPor')));
    const datos = (f.faltanDatos || []).filter((x) => !yaPuesto(x));
    const medidasLista = f.faltan.filter((x) => !(f.faltanDatos || []).includes(x));
    const medidas = f.medidos ? Math.max(0, f.medidos.obligatorios - f.medidos.rellenos) : medidasLista.length;
    const partes = [];
    if (medidas) partes.push(`${medidas} medida${medidas === 1 ? '' : 's'}`);
    if (datos.length) partes.push(`${datos.length} dato${datos.length === 1 ? '' : 's'}`);
    if (!partes.length) return '';
    let liMedidas = '';
    const pendientes = pasos && medidas ? pasos.map((p, i) => [p, i, cuentaPaso(p)]).filter(([, , [h, de]]) => h < de) : [];
    if (pendientes.length) {
      liMedidas = pendientes.map(([p, i, [h, de]]) => `<li><button class="enlace" data-cx="paso-hoja" data-ir="${i}">${esc(p.titulo)}</button> <span class="tenue">${de - h} de ${de}</span></li>`).join('');
    } else if (medidas) {
      liMedidas = medidasLista.slice(0, vistos).map((x) => `<li>${esc(x)}</li>`).join('') + (medidasLista.length > vistos ? `<li class="tenue">y ${medidasLista.length - vistos} más</li>` : '');
    }
    return `<h3 class="banda">Lo que falta <span class="tenue">${partes.join(' · ')}</span></h3>
      <ul class="faltan-hoja">${datos.map((x) => `<li>${esc(x)}</li>`).join('')}${liMedidas}</ul>`;
  }

  /* Con la red del modelo a la vista, de las bocas se cuenta lo que de verdad falta (no «no hay ninguna boca»). */
  function htmlFaltaRed(f, red) {
    const deBocas = (x) => /\bbocas?\b/i.test(x);
    const datos = (f.faltanDatos || []).filter((x) => !deBocas(x));
    const otras = f.faltan.filter((x) => !(f.faltanDatos || []).includes(x) && !deBocas(x));
    const r = faltaRed(red);
    const li = [];
    if (r.sinMedir) li.push(`<li><button class="enlace" data-cx="ir-bocas-red">${r.sinMedir === r.de ? `Las ${r.de} bocas de la red, sin medir` : `${r.sinMedir} de ${r.de} bocas sin medir`}</button></li>`);
    if (r.sinProyecto) li.push(`<li>${r.sinProyecto === r.de ? `Las ${r.de} bocas, sin caudal de proyecto (por confirmar)` : `${r.sinProyecto} de ${r.de} bocas sin caudal de proyecto (por confirmar)`}</li>`);
    const total = datos.length + otras.length + li.length;
    if (!total) return '';
    return `<h3 class="banda">Lo que falta <span class="tenue">${total} pendiente${total === 1 ? '' : 's'}</span></h3>
      <ul class="faltan-hoja">${li.join('')}${datos.map((x) => `<li>${esc(x)}</li>`).join('')}${otras.slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join('')}${otras.length > 12 ? `<li class="tenue">y ${otras.length - 12} más</li>` : ''}</ul>`;
  }

  /* Las fotos de la hoja (pie y hora) y los botones para hacerlas. */
  function htmlFotosHoja(f, ed, fotosGuardadas, h, q, total, titulo = 'Fotos') {
    const mano = titulo === 'Foto del manómetro';
    const notaMano = `<p class="nota" data-lectura-manometro>${h.lecturaManometro ? esc(h.lecturaManometro) : /^refrigerante:/.test(h.ref.clave || '') ? 'La presión se lee de la foto: mínimo 41 bar y 24 h. Si no se ve, queda «por confirmar».' : 'La foto del manómetro sale en el informe con su hora.'}</p>`;
    return `<h3 class="banda">${titulo} <span class="tenue">${total}/8</span></h3>
      ${total ? `<ul class="fotos-ficha">
        ${fotosGuardadas.map((x) => `<li><img data-src="api/ficha/foto?${q}&i=${x.i}" alt="${esc(x.nombre)}"><div class="pie"><span>${esc(x.nombre)}</span>${ed ? `<button class="enlace mal" data-cx="quitar-foto" data-i="${x.i}">Quitar</button>` : ''}</div></li>`).join('')}
        ${h.nuevas.map((x, i) => `<li class="nueva">${x.url ? `<img src="${esc(x.url)}" alt="Foto nueva">` : '<span class="foto-sin-vista">Foto</span>'}
          <div class="pie"><input placeholder="¿Qué se ve? (p. ej. placa del equipo)" value="${esc(x.pie)}" data-h-pie="${esc(x.local || i)}"><span class="tenue">${esc(x.hora)} · guardada en el móvil</span>
          <button class="enlace mal" data-cx="quitar-nueva" data-i="${esc(x.local || i)}">Quitar</button></div></li>`).join('')}
      </ul>` : (mano ? '' : '<p class="nota">Las fotos que se hagan aquí salen en el informe, con su pie y su hora.</p>')}
      ${mano ? `${ed && total < 8 ? `<div class="fila-botones foto-manometro"><button class="boton grande" data-cx="foto-manometro"><i class="ic ic-camara"></i>Foto del manómetro</button><button class="enlace" data-cx="foto" data-camara="0">De la galería</button></div>` : ''}${notaMano}` : ''}
      ${!mano && ed && total < 8 ? `<div class="fila-botones">
        <button class="boton secundario" data-cx="foto" data-camara="1"><i class="ic ic-camara"></i>Hacer foto</button>
        <button class="boton secundario" data-cx="foto" data-camara="0">De la galería</button>
      </div>` : ''}`;
  }

  /*
   * ESTANQUEIDAD (13-nov, JC): la foto del manómetro arriba; luego la prueba (presión, 24 h por
   * defecto, fugas, resultado) y el resto en «Más datos». La presión sale de la foto o se queda
   * «por confirmar»: nunca se inventa.
   */
  function htmlCuerpoEstanq(f, ed, fotosGuardadas, h, q, total, ensayo) {
    const pruebaTodo = f.secciones.filter((s) => s.tipo === 'pruebaPresion');
    const prueba = pruebaTodo.map((s) => ({ ...s, puntos: s.puntos.filter((x) => x.obligatorio) }));
    const extraPrueba = pruebaTodo.map((s) => ({ ...s, titulo: 'Datos de la prueba (opcionales)', puntos: s.puntos.filter((x) => !x.obligatorio) })).filter((s) => s.puntos.length);
    const resto = f.secciones.filter((s) => s.tipo !== 'pruebaPresion' && s.tipo !== 'fotos' && s.puntos.length);
    const pres = prueba.flatMap((s) => s.puntos).find((x) => x.codigo === 'p_prueba');
    const sinPresion = pres && (valorDe(pres) === undefined || valorDe(pres) === null || valorDe(pres) === '');
    const faltanResto = resto.reduce((n, s) => n + s.puntos.filter((x) => x.obligatorio && !relleno(s, x)).length, 0);
    return `${htmlFotosHoja(f, ed, fotosGuardadas, h, q, total, 'Foto del manómetro')}
      ${prueba.map((s) => htmlSeccion(s, ed)).join('')}
      ${sinPresion ? '<p class="nota">Presión: <strong>por confirmar</strong>.</p>' : ''}
      <details class="mas-datos"><summary><span class="t">Más datos</span><span class="tenue">circuito, planta, instalador, comprobaciones${faltanResto ? ` · faltan ${faltanResto}` : ''}</span></summary>
        ${ensayo}${resto.map((s) => htmlSeccion(s, ed)).join('')}${extraPrueba.map((s) => htmlSeccion(s, ed)).join('')}
      </details>`;
  }

  function pintarHoja() {
    const h = hoja;
    const f = h.f;
    const ed = f.editable;
    const fotosGuardadas = f.fotos.filter((x) => !h.quitar.has(x.i));
    const total = fotosGuardadas.length + h.nuevas.length;
    const q = new URLSearchParams(h.ref);
    const pasos = pasosHoja(f, ed);
    const porPasos = pasos.length > 1 && pasos.reduce((a, p) => a + p.n, 0) > PUNTOS_UNA_PAGINA;
    h.pasos = porPasos ? pasos : null;
    const nPasos = pasos.length + 1;
    const actual = porPasos ? Math.min(h.paso || 0, nPasos - 1) : 0;
    h.paso = actual;
    const tituloPaso = (i) => (i < pasos.length ? pasos[i].titulo : 'Cierre');
    const abre = (i) => (porPasos ? `<div class="paso-hoja" ${i === actual ? '' : 'hidden'}>` : '');
    const cierra = (i) => (!porPasos ? '' : `<nav class="pasos-pie">
        ${i > 0 ? `<button class="boton secundario" data-cx="paso-hoja" data-ir="${i - 1}">‹ Anterior</button>` : '<span></span>'}
        ${i < nPasos - 1 ? `<button class="boton" data-cx="paso-hoja" data-ir="${i + 1}">Siguiente: ${esc(tituloPaso(i + 1))} ›</button>` : ''}
      </nav></div>`);
    const ensayo = `<h3 class="banda">El ensayo</h3>
      <section class="hoja-tabla rejilla-datos">
        <label class="fd"><span class="et">Fecha</span><input type="date" ${ed ? '' : 'disabled'} value="${esc(cabDe('fechaEnsayo') || '')}" data-h-cab="fechaEnsayo"></label>
        <label class="fd"><span class="et">Realizado por</span><input autocomplete="name" ${ed ? '' : 'disabled'} value="${esc(cabDe('realizadoPor') || '')}" data-h-cab="realizadoPor"></label>
      </section>`;
    const esEstanq = /^estanq/.test(f.plantilla.clase || '');
    const FALTAN_VISTOS = porPasos ? 6 : 30;
    const red = redDe(h);
    /* Con la red arriba, la fecha y quien mide van plegados en una línea, debajo del plano. */
    const ensayoRed = red ? `<details class="ensayo-plegado"><summary><span class="t">El ensayo</span><span class="tenue">${esc([fechaCorta(cabDe('fechaEnsayo')), cabDe('realizadoPor')].filter(Boolean).join(' · ') || 'fecha y quién lo hace')}</span></summary>${ensayo.replace(/^<h3[^]*?<\/h3>/, '')}</details>` : '';
    const elTag = h.fotoUi && h.fotoUi.tag ? h.fotoUi.tag : ficha ? ficha.equipo.tag : (f.titulo || 'Equipo');
    const chips = `${chipFicha(f.estado, f.resultado, f.medidos, f.bocasSinMedir, f.sinFechaNiFirma)}${f.medidos && f.medidos.obligatorios ? ` <span class="chip neutra">${f.medidos.rellenos}/${f.medidos.obligatorios}</span>` : ''}`;
    $app.innerHTML = `
      ${f.plantilla.codigo === 'BALANCEO_CAUDALES' ? tagFijo(elTag, 'Balanceo', 'volver-equipo', red ? '' : chips, true) : tagFijo(elTag, h.nombre || f.plantilla.nombre, 'volver-equipo', chips)}
      <div class="densa${red ? ' con-red' : ''}">
      ${red ? `${htmlRedHoja(red, ed && !f.bloqueo)}${ensayoRed}` : ''}
      ${red || f.plantilla.codigo === 'BALANCEO_CAUDALES' || !ficha ? '' : htmlPlanoEquipo(ficha, true)}
      ${f.plantilla.codigo === 'BALANCEO_CAUDALES' ? '' : barraMini(equipoDeFicha(h.ref), trabajoDeFicha(h.ref), ed && !(ficha && bloqueosDe(ficha).length))}
      ${f.soloLectura ? `<p class="nota version-anterior"><strong>Versión ${f.versionToma} de ${f.versionActual}</strong>, anterior: se conserva tal cual se cerró y solo se lee.</p>` : ''}
      ${ed || f.soloLectura ? '' : `<p class="nota aviso">${f.firmada ? 'La ficha está firmada: ya no se cambia.' : 'Tu rol puede ver la ficha, pero no rellenarla.'}</p>`}
      ${f.versionActual > 1 && !f.soloLectura ? `<p class="nota">Versión ${f.versionToma}: la que cuenta. Las anteriores se ven en la lista de fichas del equipo.</p>` : ''}
      ${f.puedeNuevaVersion ? `<div class="fila-botones"><button class="boton grande secundario" data-cx="nueva-version">Abrir nueva versión (v${f.versionToma + 1})</button></div><p class="nota">Salió NO APTO: la versión ${f.versionToma} se conserva con sus fotos y firmas, y la nueva empieza en blanco para medir tras el arreglo.</p>` : ''}
      ${f.marca ? `<p class="marca-mant" style="margin:6px 0;padding:3px 10px;border:2px solid var(--vd-info);color:var(--vd-info);font-weight:700;letter-spacing:.12em;display:inline-block;border-radius:4px">${esc(f.marca)}</p>` : ''}
      ${porPasos && !esEstanq ? `<details class="pasos-sel" data-pasos-sel><summary data-pasos-resumen>${resumenPaso(actual, pasos)}</summary><nav class="pasos-hoja" role="tablist" aria-label="Apartados de la hoja">
        ${pasos.map((p, i) => `<button role="tab" class="${i === actual ? 'activa' : ''}" aria-selected="${i === actual}" data-cx="paso-hoja" data-paso="${i}"><span class="t">${esc(p.titulo)}</span><span class="marca">${marcaPaso(p)}</span></button>`).join('')}
        <button role="tab" class="${actual === pasos.length ? 'activa' : ''}" aria-selected="${actual === pasos.length}" data-cx="paso-hoja" data-paso="${pasos.length}"><span class="t">Cierre</span><span class="marca"></span></button>
      </nav></details>` : ''}
      ${esEstanq ? htmlCuerpoEstanq(f, ed, fotosGuardadas, h, q, total, ensayo) : porPasos ? pasos.map((p, i) => `${abre(i)}${i === 0 && !red ? ensayo : ''}${p.html}${cierra(i)}`).join('') : `${red ? '' : ensayo}${pasos.map((p) => p.html).join('')}`}
      ${abre(nPasos - 1)}
      <h3 class="banda">Observaciones</h3>
      <textarea class="obs" rows="3" ${ed ? '' : 'disabled'} data-h-obs placeholder="Lo que haya que contar (obligatorio si algo sale «No»)">${esc(h.observaciones !== undefined ? h.observaciones : f.observaciones || '')}</textarea>
      ${esEstanq ? '' : htmlFotosHoja(f, ed, fotosGuardadas, h, q, total)}
      <div data-falta-red>${htmlLoQueFalta(f, porPasos ? pasos : null, FALTAN_VISTOS)}</div>
      ${f.bloqueo ? `<p class="nota inc-aviso bloqueo-inc">Bloqueado por <button type="button" class="enlace" data-cx="ir-incidencia" data-id="${esc(f.bloqueo.id)}">${esc(f.bloqueo.codigo)}${f.bloqueo.titulo ? ` · ${esc(f.bloqueo.titulo)}` : ''}</button><span class="bloqueo-texto">La hoja solo se puede ver.</span></p>` : ''}
      ${f.avisos.length ? `<p class="nota aviso">${esc(f.avisos.join(' · '))}</p>` : ''}
      <div class="barra-hoja">
        <button class="boton grande secundario" data-cx="pdf-hoja"><i class="ic ic-doc"></i>Informe PDF</button>
        <button class="boton grande secundario" data-cx="pdf-hoja-obra"><i class="ic ic-doc"></i>PDF para obra</button>
      </div>
      <p class="nota">«PDF para obra» lleva lo de proyecto y deja en blanco lo medido, para rellenarlo a mano.</p>
      ${ficha ? `<div class="fila-botones">
        <button class="boton grande" data-cx="terminar-hoja">${ed ? 'Terminar y volver al equipo' : 'Volver al equipo'}</button>
      </div>` : ''}
      ${cierra(nPasos - 1)}
      </div>
      ${ed ? `<div class="barra-guardar" data-hoja-abierta>${estadoGuardar(h)}</div>` : ''}`;
    C.cargarImagenes($app);
    if (red) { marcarRed(); restaurarPlano(); $app.querySelectorAll('.bal-zona textarea').forEach(altoTexto); }
  }
  const altoTexto = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };

  function marcarCambiada() {
    refrescarPasos();
    cambio(hoja);
  }

  function anotar(el) {
    if (anotarEn(hoja, el)) marcarCambiada();
  }
  /* Apunta en la ficha `h` lo tecleado en `el`; dice si había algo que apuntar. */
  function anotarEn(h, el) {
    if (!h || !el.dataset) return false;
    if (el.dataset.hCab) h.cabecera[el.dataset.hCab] = el.value;
    else if (el.hasAttribute('data-h-obs')) h.observaciones = el.value;
    else if (el.dataset.hPie !== undefined) { const x = fotoNuevaDe(h, el.dataset.hPie); if (x) x.pie = el.value; }
    else if (el.dataset.hPunto) {
      const k = el.dataset.hK;
      let v = el.value;
      if (k !== 'v' || el.hasAttribute('data-h-num')) {
        const n = num(v);
        if (Number.isNaN(n)) { el.classList.add('mal'); return false; }
        el.classList.remove('mal');
        v = n;
      } else if (v === '') v = null;
      h.valores[el.dataset.hPunto] = { ...(h.valores[el.dataset.hPunto] || {}), [k]: v };
    } else return false;
    return true;
  }

  /* Una foto nueva de la ficha por su clave en el teléfono (o, sin ella, por su posición). */
  const fotoNuevaDe = (h, k) => h.nuevas.find((x) => x.local && x.local === k) || (/^\d+$/.test(String(k)) ? h.nuevas[Number(k)] : null);

  /*
   * LA FOTO, EN EL TELÉFONO ANTES QUE NADA (JC, 28-oct): se guarda en el móvil
   * (IndexedDB) en cuanto se hace y luego se sube. Si no hay red, se queda en
   * el teléfono y se sube sola después; la ficha no la pierde.
   */
  async function fotoHoja(camara) {
    const archivos = await AG.elegirFotos(camara);
    if (!archivos.length || !hoja) return;
    const h = hoja;
    const nuevas = [];
    await AG.porLotes(archivos, async (archivo) => {
      const x = AG ? await AG.fotoNueva(archivo, { id: null, pie: '', hora: ahoraEs(), t: Date.now() })
        : { id: null, pie: '', hora: ahoraEs(), t: Date.now(), archivo, url: URL.createObjectURL(archivo) };
      h.nuevas.push(x);
      nuevas.push(x);
    }, 'Guardando');
    cambio(h);
    if (hoja === h && activa()) {
      const y = window.scrollY;
      pintarHoja();
      window.scrollTo(0, y);
      const pies = $app.querySelectorAll('[data-h-pie]');
      if (pies.length) pies[pies.length - 1].focus();
    }
    for (const x of nuevas) { try { await subirFotoNueva(x); } catch { /* se sube al guardar */ } }
    try { escribirBorrador(h); } catch { /* nada */ }
  }
  /* Foto del manómetro: la hace, guarda la ficha y pide la lectura. Lo que no se lee queda «por confirmar». */
  async function fotoManometro() {
    const h = hoja;
    if (!h) return;
    await fotoHoja(true);
    if (hoja !== h) return;
    const ok = await autoguardar(h, { forzar: true });
    h.lecturaManometro = 'Leyendo la presión de la foto…';
    pintarHoja();
    let msg;
    if (!/^refrigerante:/.test(h.ref.clave || '')) { h.lecturaManometro = ok ? 'Foto guardada. Esta prueba se anota a mano.' : 'La foto sigue en el móvil.'; if (hoja === h && activa()) pintarHoja(); return; }
    try {
      const r = await C.postJson('api/estanqueidad/leer', { obraId: h.ref.obra, clave: h.ref.clave });
      if (!r.ok) msg = `${r.error || 'No se ha podido leer.'} Presión: por confirmar.`;
      else if (r.presion !== null && r.presion !== undefined && !r.porConfirmar) msg = `Leído: ${r.presion} bar${r.minimo ? ` (mínimo ${r.minimo} bar, 24 h)` : ''}.`;
      else msg = `Presión por confirmar${r.motivo ? `: ${r.motivo}` : ''}. Mínimo ${r.minimo || 41} bar y 24 h.`;
      if (r.ok) { try { const n = await C.pedir(`api/ficha?${new URLSearchParams(h.ref)}`); if (n && n.ok !== false && hoja === h) h.f = n; } catch { /* se verá al volver */ } }
    } catch { msg = 'Sin conexión: la presión queda por confirmar.'; }
    if (!ok) msg += ' (La foto sigue en el móvil.)';
    h.lecturaManometro = msg;
    if (hoja === h && activa()) { const y = window.scrollY; pintarHoja(); window.scrollTo(0, y); }
  }
  async function subirFotoNueva(x) {
    if (x.id) return x.id;
    const blob = x.archivo || (AG && x.local ? await AG.leerFoto(x.local) : null);
    if (!blob) throw new Error('La foto ya no está en el teléfono: vuelve a hacerla.');
    x.archivo = blob;
    x.id = await C.subirFoto(blob);
    return x.id;
  }

  /* Lo que se manda al guardar una ficha: los datos sueltos con `v`; los de parámetros con p/f/m. */
  function cuerpoFicha(h, fotos = h.nuevas) {
    const valores = {};
    for (const [codigo, c] of Object.entries(h.valores)) {
      if ('v' in c) valores[codigo] = c.v === null || c.v === '' ? null : { v: c.v };
      else valores[codigo] = c;
    }
    return {
      obraId: h.ref.obra, clave: h.ref.clave, plantilla: h.ref.plantilla,
      cabecera: h.cabecera, valores, observaciones: h.observaciones,
      fotosNuevas: fotos.map((x) => ({ id: x.id, pie: x.pie, hora: x.hora })),
      quitarFotos: [...h.quitar],
    };
  }

  /*
   * «GUARDADA» SOLO SI SE HA GUARDADO DE VERDAD (JC, 28-oct: el checklist de un
   * split decía «Todo guardado» y al volver no estaba). El servidor contesta con
   * la ficha RELEÍDA de la base tras guardarla; se comprueba que trae lo que se
   * mandó (las respuestas y los datos sueltos, que el servidor no recalcula). Si
   * algo no está, no se da por guardado: se avisa y lo tecleado se queda.
   */
  function noReleido(cuerpo, r) {
    if (!r || !r.id) return ['la ficha'];
    const puntos = new Map((r.secciones || []).flatMap((s) => s.puntos || []).map((p) => [p.codigo, p]));
    const igual = (a, b) => {
      const n = (x) => (x === null || x === undefined ? '' : String(x).trim());
      if (n(a) === n(b)) return true;
      return n(a) !== '' && n(b) !== '' && Number.isFinite(Number(n(a))) && Number(n(a)) === Number(n(b));
    };
    const faltan = [];
    for (const [codigo, v] of Object.entries(cuerpo.valores || {})) {
      const p = puntos.get(codigo);
      if (!p) continue; /* fuera de la plantilla: el servidor lo descarta a propósito */
      if (v === null) { if (!igual(p.valor, null)) faltan.push(codigo); continue; }
      if ('v' in v && !igual(p.valor, v.v)) faltan.push(codigo);
    }
    return faltan;
  }
  async function postFicha(cuerpo) {
    const r = await C.postJson('api/ficha', cuerpo);
    if (!r.ok) throw new Error(r.error || 'No se ha podido guardar.');
    const faltan = noReleido(cuerpo, r);
    if (faltan.length) throw new Error(`No se ha guardado bien (${faltan.length === 1 ? faltan[0] : `${faltan.length} puntos`}): sigue en el móvil y se vuelve a intentar.`);
    return r;
  }

  /* ═══════════════════════════════════ El autoguardado de las fichas */

  /*
   * NADA SE PIERDE AL IR ATRÁS (JC, 28-oct-2026: «Autoguardado… en toda la
   * app»). Antes lo tecleado en una hoja (checklist, puesta en marcha,
   * estanqueidad del circuito, hoja de balanceo) o en la toma de datos vivía
   * en memoria hasta pulsar «Guardar»: atrás, otra pestaña, bloquear el móvil
   * o cerrar la app, y se perdía. Ahora no hay botón Guardar:
   *   · cada cambio se apunta AL MOMENTO en un borrador del teléfono
   *     (autoguardado.js: `cx.borrador.ficha.<obra>|<clave>|<plantilla>`), y
   *     las fotos se guardan en el teléfono (IndexedDB) antes de subirlas;
   *   · al ~1,2 s sin tocar nada, al salir de la hoja, al cambiar de pantalla
   *     y al irse de la app se manda al servidor por el camino de siempre
   *     (api/ficha, con su comprobación de lo releído);
   *   · sin conexión, el borrador espera en el teléfono y se manda solo al
   *     volver la red (colaGuardado.js), aunque la hoja ya no esté abierta;
   *   · al reabrir la ficha, lo que quedó en el teléfono se vuelve a poner.
   * El aviso discreto dice dónde está: Guardando… · Guardado · Guardado en el
   * móvil · Sin conexión, se guardará.
   */
  const ESPERA_AUTOGUARDADO = 1200;
  const claveBorrador = (ref) => `ficha.${ref.obra}|${ref.clave}|${ref.plantilla}`;
  const hayPendiente = (h) => Object.keys(h.valores).length > 0 || Object.keys(h.cabecera).length > 0
    || h.observaciones !== undefined || h.nuevas.length > 0 || h.quitar.size > 0;
  const comoJson = (v) => JSON.stringify(v === undefined ? null : v);

  function escribirBorrador(h) {
    if (!AG || !h || !h.ref) return;
    if (!h.cambiada) { AG.olvidar(claveBorrador(h.ref)); return; }
    AG.guardar(claveBorrador(h.ref), {
      ref: h.ref, nombre: h.nombre, valores: h.valores, cabecera: h.cabecera,
      observaciones: h.observaciones === undefined ? null : h.observaciones, hayObs: h.observaciones !== undefined,
      fotos: AG.fotosParaGuardar(h.nuevas), quitar: [...h.quitar],
    });
  }

  /* Lo que quedó en el teléfono, otra vez en la ficha leída del servidor. */
  async function recuperarBorrador(h) {
    if (!AG || !h || !h.f || !h.f.editable) return h;
    const b = AG.leer(claveBorrador(h.ref));
    if (!b) return h;
    Object.assign(h.valores, b.valores || {});
    Object.assign(h.cabecera, b.cabecera || {});
    if (b.hayObs) h.observaciones = b.observaciones || '';
    const ya = new Set(h.nuevas.map((x) => x.local));
    for (const x of await AG.restaurarFotos(b.fotos || [])) if (!ya.has(x.local)) h.nuevas.push(x);
    for (const i of b.quitar || []) h.quitar.add(Number(i));
    h.cambiada = hayPendiente(h);
    if (h.cambiada) { h._estado = 'movil'; vivas.set(claveBorrador(h.ref), h); programar(h, 300); }
    return h;
  }

  function cambio(h) {
    if (!h) return;
    h.cambiada = true;
    vivas.set(claveBorrador(h.ref), h);
    h._estado = 'movil';
    escribirBorrador(h);
    pintarEstado(h);
    programar(h);
  }
  function programar(h, ms = ESPERA_AUTOGUARDADO) {
    clearTimeout(h._reloj);
    h._reloj = setTimeout(() => { h._reloj = null; autoguardar(h); }, ms);
  }

  /* El aviso de la hoja abierta o, en la toma, el de todas sus fichas juntas. */
  function pintarEstado(h) {
    if (!$app.querySelector) return;
    /* «Guardado» solo cuando ya está en la nube; si no, «Guardado en el móvil» (24-nov). */
    const pinta = (el, e) => {
      if (!el) return;
      if (e === 'guardado' && AG && AG.pintarNube) { AG.pintarNube({ querySelector: () => el }); return; }
      if (el.removeAttribute) el.removeAttribute('data-nube');
      el.className = `autoguardado ${e || ''}`; el.textContent = TEXTO_AG[e] || '';
    };
    if (h === hoja) { pinta($app.querySelector('.barra-guardar .autoguardado'), h._estado); return; }
    pinta($app.querySelector('.barra-toma .autoguardado'), estadoTomas());
  }
  function estadoTomas() {
    const es = [...tomas.values()].map((t) => t._estado).filter(Boolean);
    return ['guardando', 'error', 'sinRed', 'movil', 'guardado'].find((e) => es.includes(e)) || '';
  }

  /* Una foto nueva va al servidor cuando ya tiene pie (o pasado un rato, o al salir), no mientras se escribe. */
  const fotoLista = (x, forzar) => {
    const foco = document.activeElement;
    const escribiendo = foco && foco.dataset && foco.dataset.hPie !== undefined && foco.dataset.hPie === String(x.local);
    return forzar || (!escribiendo && (String(x.pie || '').trim() !== '' || Date.now() - (x.t || 0) > 30000));
  };

  async function autoguardar(h, { forzar = false } = {}) {
    if (!h || !h.f || !h.f.editable) return true;
    clearTimeout(h._reloj);
    h._reloj = null;
    while (h._vuelo) { try { await h._vuelo; } catch { /* lo dice el aviso */ } }
    if (!h.cambiada) return true;
    h._vuelo = enviarFicha(h, forzar);
    try { return await h._vuelo; } finally { h._vuelo = null; }
  }

  async function enviarFicha(h, forzar) {
    h._estado = 'guardando';
    pintarEstado(h);
    try {
      const listas = h.nuevas.filter((x) => fotoLista(x, forzar));
      for (const x of listas) await subirFotoNueva(x);
      /* Lo que se manda, para saber después qué ha cambiado mientras viajaba. */
      const enviado = {
        valores: Object.fromEntries(Object.entries(h.valores).map(([k, v]) => [k, comoJson(v)])),
        cabecera: Object.fromEntries(Object.entries(h.cabecera).map(([k, v]) => [k, comoJson(v)])),
        observaciones: h.observaciones, quitar: [...h.quitar], fotos: listas,
      };
      let r;
      try { r = await postFicha(cuerpoFicha(h, listas)); } catch (e) {
        /* El ordenador olvidó la foto en espera (p. ej. al cerrar la app): se vuelve a subir desde el teléfono. */
        if (!listas.length || !/ya no está/i.test(e.message) || (AG && AG.sinRed(e))) throw e;
        for (const x of listas) { x.id = null; await subirFotoNueva(x); }
        r = await postFicha(cuerpoFicha(h, listas));
      }
      h.f = r;
      for (const [k, v] of Object.entries(enviado.valores)) if (comoJson(h.valores[k]) === v) delete h.valores[k];
      for (const [k, v] of Object.entries(enviado.cabecera)) if (comoJson(h.cabecera[k]) === v) delete h.cabecera[k];
      if (h.observaciones === enviado.observaciones) h.observaciones = undefined;
      for (const i of enviado.quitar) h.quitar.delete(i);
      for (const x of enviado.fotos) {
        const i = h.nuevas.indexOf(x);
        if (i >= 0) h.nuevas.splice(i, 1);
        if (x.url) { try { URL.revokeObjectURL(x.url); } catch { /* nada */ } }
        if (AG && x.local) AG.borrarFoto(x.local);
      }
      h.cambiada = hayPendiente(h);
      h._estado = h.cambiada ? 'movil' : 'guardado';
      h._error = null;
      if (!h.cambiada && vivas.get(claveBorrador(h.ref)) === h) vivas.delete(claveBorrador(h.ref));
      escribirBorrador(h);
      trasGuardar(h, r, forzar);
      if (h.cambiada && !h._reloj) programar(h, h.nuevas.length && !Object.keys(h.valores).length ? 15000 : ESPERA_AUTOGUARDADO);
      return !h.cambiada;
    } catch (e) {
      const sinRed = AG ? AG.sinRed(e) : false;
      h._estado = sinRed ? 'sinRed' : 'error';
      pintarEstado(h);
      if (!sinRed && !h._silencio && (forzar || h._error !== e.message)) C.aviso(e.message);
      h._error = e.message;
      if (COLA) COLA.masTarde();
      return false;
    }
  }

  /* Tras guardar: se avisa en silencio y se repinta solo si no se está escribiendo. */
  function trasGuardar(h, r, forzar) {
    const k = `${h.ref.clave}|${h.ref.plantilla}`;
    if (h === hoja) {
      tomas.delete(k);
      fichasEq = null;
      if (forzar) C.aviso(r.estado === 'completa' ? 'Guardada: la ficha está completa.' : 'Guardada.', 'bien');
      if (ficha) cargarFichas(ficha.equipo.id);
      if (!activa()) return;
      if (escribiendoEnApp()) { h._repintar = true; pintarEstado(h); refrescarPasos(); return; }
      const y = window.scrollY;
      pintarHoja();
      window.scrollTo(0, y);
      return;
    }
    if (tomas.get(k) === h) {
      for (const [, p] of puntosToma(h)) h.vistos.add(p.codigo);
      h._repintar = true;
      pintarEstado(h);
      if (activa() && ficha && !hoja && !escribiendoEnApp()) repintarTomas();
    }
  }
  const escribiendoEnApp = () => {
    const a = document.activeElement;
    return Boolean(a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(String(a.tagName || '')) && (!$app.contains || $app.contains(a)));
  };
  function repintarTomas() {
    for (const t of tomas.values()) t._repintar = false;
    const y = window.scrollY;
    pintarFicha();
    window.scrollTo(0, y);
    if (ficha) cargarFichas(ficha.equipo.id);
  }

  /* La cola: un borrador de ficha que quedó en el teléfono se manda aunque la ficha no esté abierta. */
  async function enviarBorradorFicha(clave, b) {
    const viva = vivas.get(clave);
    if (viva) return autoguardar(viva, { forzar: true });
    if (!b || !b.ref || !b.ref.obra || !b.ref.clave) { if (AG) AG.borrar(clave); return true; }
    const h = {
      ref: b.ref, nombre: b.nombre, f: { editable: true }, valores: b.valores || {}, cabecera: b.cabecera || {},
      observaciones: b.hayObs ? (b.observaciones || '') : undefined,
      nuevas: AG ? await AG.restaurarFotos(b.fotos || []) : [], quitar: new Set((b.quitar || []).map(Number)),
      cambiada: true, _silencio: true,
    };
    if (vivas.has(clave)) return autoguardar(vivas.get(clave), { forzar: true });
    vivas.set(clave, h);
    const ok = await autoguardar(h, { forzar: true });
    if (vivas.get(clave) === h && !h.cambiada) vivas.delete(clave);
    return ok;
  }

  /* Todo lo pendiente (la hoja abierta y la toma), ya: al salir de la hoja, de la pantalla o de la app. */
  function guardarTodoYa() {
    const hs = [hoja, ...tomas.values()].filter((h) => h && h.f && h.cambiada);
    for (const h of hs) escribirBorrador(h);
    return Promise.all([...hs.map((h) => autoguardar(h, { forzar: true })), guardarConductosYa(), guardarBocasYa()]);
  }

  /* Lo que se llama «Guardar» por dentro: guardar ya, y decir si ha ido bien. */
  async function guardarHoja() {
    const h = hoja;
    if (!h || !h.cambiada) return true;
    return autoguardar(h, { forzar: true });
  }

  async function terminarHoja() {
    /*
     * Terminar vuelve al equipo y NADA MÁS (29-oct-2026, JC: «al pulsar el
     * botón terminar y volver a equipo que no abra la cámara»). La foto de una
     * UI se hace solo desde el hueco con la cámara de su fila.
     */
    if (hoja.cambiada && hoja.f.editable && !(await guardarHoja())) {
      /* Sin red sí se sale: queda en el teléfono y se manda solo. */
      if (hoja._estado !== 'sinRed') return;
    }
    salirHoja();
    window.scrollTo(0, 0);
  }

  const compartirPdf = (...a) => C.compartirPdf(...a);

  /* sinMedidos: la hoja para rellenar a mano en obra (proyecto sí, medidos no). */
  /* 20-nov (JC): tras un NO APTO, la versión siguiente; la anterior queda congelada en el servidor. */
  async function nuevaVersionHoja(boton) {
    const h = hoja;
    if (!h || !h.f.puedeNuevaVersion) return;
    if (!window.confirm(`La versión ${h.f.versionToma} (NO APTO) se conserva tal cual y se abre la ${h.f.versionToma + 1} en blanco. ¿Seguir?`)) return;
    if (h.cambiada && h.f.editable && !(await guardarHoja())) return;
    boton.disabled = true;
    try {
      const r = await C.postJson('api/ficha/nueva-version', { obraId: h.ref.obra, clave: h.ref.clave, plantilla: h.ref.plantilla });
      if (!r || r.ok === false) throw new Error((r && r.error) || 'No se ha podido abrir la versión nueva.');
      hoja = nuevaHoja({ obra: h.ref.obra, clave: h.ref.clave, plantilla: h.ref.plantilla }, h.nombre, r);
      hoja.red = h.red; hoja.fotoUi = h.fotoUi;
      tomas.delete(`${h.ref.clave}|${h.ref.plantilla}`);
      if (ficha) cargarFichas(ficha.equipo.id);
      pintarHoja();
      window.scrollTo(0, 0);
      C.aviso(`Abierta la versión ${r.nueva}.`);
    } catch (e) { boton.disabled = false; C.aviso(e.message); }
  }

  async function pdfHoja(boton, sinMedidos = false) {
    if (hoja.cambiada && hoja.f.editable && !(await guardarHoja())) return;
    const tag = ficha ? ficha.equipo.tag : hoja.f.titulo;
    const q = new URLSearchParams({ tipo: 'ficha', ...hoja.ref, ...(sinMedidos ? { sinMedidos: '1' } : {}) });
    await compartirPdf(`api/informe?${q}`, `${tag} - ${hoja.nombre || hoja.f.plantilla.nombre}${sinMedidos ? ' - sin medidos' : ''}.pdf`, boton);
  }

  /* ═══════════════════════════════════ La toma de datos de la primera pantalla */

  /*
   * TOMA DE DATOS SIN ABRIR LAS FICHAS (27-oct-2026, JC): para medir había que
   * abrir cada ficha («SPLIT UD. EXTERIOR · 0 de 2 datos») y dentro ir por
   * apartados. Ahora, debajo del conjunto, salen juntos los datos que faltan de
   * las fichas del equipo: los obligatorios sin rellenar y las casillas
   * «Medido» vacías (temperaturas, presiones…), agrupados por ficha, con un
   * Guardar para todas. Es la MISMA ficha que la hoja completa (api/ficha), con
   * sus mismos campos, su misma validación y su mismo guardado: el servidor
   * calcula desviación y resultado igual que siempre. El checklist (Sí/No por
   * docenas) y el balanceo no entran: se rellenan en su hoja.
   */
  const claveToma = (x) => `${x.clave}|${x.plantilla}`;
  const CLASES_SIN_TOMA = new Set(['checklist', 'balanceo']);
  const fichasToma = () => (fichasEq && fichasEq.ok !== false ? (fichasEq.fichas || []) : [])
    .map((x, i) => [x, i])
    .filter(([x]) => x.plantilla && !x.conservada && pestanaDeFicha(x) === 'equipo' && !CLASES_SIN_TOMA.has(x.clase) && x.estado !== 'firmada'
      /* VRF (29-oct): cada unidad tiene su toma; aquí solo la de la unidad abierta. */
      && !(x.porUnidad && x.unidadId && ficha && x.unidadId !== ficha.equipo.id));

  /* Las funciones de la hoja leen `hoja`: se pinta cada ficha de la toma como si lo fuera. */
  function conHoja(h, fn) {
    const antes = hoja;
    hoja = h;
    try { return fn(); } finally { hoja = antes; }
  }

  /* Lo que sale en la toma: lo vacío según lo GUARDADO (no desaparece al teclear)
     y, tras guardar, lo que ya salía (para ver su desviación). */
  function puntosToma(t) {
    const r = [];
    for (const s of t.f.secciones || []) {
      if (s.tipo === 'fotos' || s.tipo === 'bocas') continue;
      for (const p of s.puntos || []) {
        /* La diferencia de presión de la escalera se calcula sola: no se toma. */
        if (p.calculado) continue;
        const v = s.tipo === 'parametros' ? p.m : p.valor;
        const vacio = v === null || v === undefined || v === '';
        /* Un medido que vino de un documento (el PDF del SharePoint) no está
           tomado en obra: sale también, con su valor, para confirmarlo o
           cambiarlo (30-oct, JC no encontraba las Tª del agua de la UTA HUB 01). */
        const deDoc = s.tipo === 'parametros' && p.deDocumento && !vacio;
        /* Las plantas de las presiones de la escalera, para nombrar cada fila al tomarla. */
        if (t.vistos.has(p.codigo) || deDoc || (vacio && (p.obligatorio || s.tipo === 'parametros' || s.formato === 'presionesPlantas'))) r.push([s, p]);
      }
    }
    return r;
  }
  function nuevaToma(ref, nombre, r, vistos = null) {
    const t = nuevaHoja(ref, nombre, r);
    t.vistos = new Set(vistos || []);
    for (const [, p] of puntosToma(t)) t.vistos.add(p.codigo);
    return t;
  }

  /* Pide en paralelo las fichas que aún no están (las demás, de la caché). */
  async function cargarTomas(id) {
    if (!fichasEq || fichasEq.ok === false || !fichasEq.equipo) return;
    const obra = fichasEq.equipo.obraId;
    const faltan = fichasToma().filter(([x]) => !tomas.has(claveToma(x)));
    if (!faltan.length) return;
    await Promise.all(faltan.map(async ([x]) => {
      const ref = { obra, clave: x.clave, plantilla: x.plantilla };
      try {
        const r = await C.pedir(`api/ficha?${new URLSearchParams(ref)}`);
        if (!r.ok) throw new Error(r.error);
        if (tomas.has(claveToma(x))) return;
        /* La ficha aún guardándose desde la hoja, o lo que quedó en el teléfono. */
        const viva = vivas.get(claveBorrador(ref));
        if (viva && viva.cambiada && viva !== hoja) { viva.vistos = viva.vistos || new Set(); for (const [, p] of puntosToma(viva)) viva.vistos.add(p.codigo); tomas.set(claveToma(x), viva); return; }
        const t = await recuperarBorrador(nuevaToma(ref, x.nombre, r));
        for (const [, p] of puntosToma(t)) t.vistos.add(p.codigo);
        if (!tomas.has(claveToma(x))) tomas.set(claveToma(x), t);
      } catch (e) {
        /* Sin red: no se guarda en la caché, la próxima vez se vuelve a pedir. */
        tomas.set(claveToma(x), { ref, nombre: x.nombre, error: e.message, cambiada: false, temporal: true });
      }
    }));
    if (activa() && ficha && !hoja && ficha.equipo.id === id && pestanaEq === 'fichas' && !escribiendoEnApp()) {
      const y = window.scrollY;
      pintarFicha();
      window.scrollTo(0, y);
    }
    for (const [k, t] of tomas) if (t.temporal) tomas.delete(k);
  }

  function filaToma(s, p, ed) {
    if (s.tipo !== 'parametros') return campoPunto(s, p, ed);
    /* Un parámetro: solo la casilla Medido; el de proyecto, a la vista para comparar. */
    const ref = valorDe(p, 'p');
    const proy = ref !== null && ref !== undefined && ref !== '' ? ` <span class="tenue">proy. ${esc(coma(ref))}</span>` : '';
    const doc = p.deDocumento && p.m !== null && p.m !== undefined ? ' <span class="tenue">· del PDF, confírmalo</span>' : '';
    return `<div class="fd n"><span class="et">${esc(p.etiqueta)}${obligatorioDe(p)}${unidadDe(p)}${proy}${doc}${desvParametro(p)}</span>${casillaParametro(p, 'm', 'Medido', ed ? '' : 'disabled')}</div>`;
  }

  function htmlTomaDatos() {
    const fs = fichasToma();
    if (!fs.length) return '';
    const grupos = fs.map(([x, i]) => [x, i, tomas.get(claveToma(x))]);
    const listas = grupos.filter(([, , t]) => t && t.f);
    const cargando = grupos.some(([, , t]) => !t);
    /* Sin permiso para rellenar ninguna: no sale (se ve todo en las fichas). */
    if (!cargando && listas.length && !listas.some(([, , t]) => t.f.editable)) return '';
    const cuerpos = grupos.map(([x, i, t]) => {
      if (!t) return '';
      const abrirla = `<button class="enlace" data-cx="hoja" data-i="${i}">Abrir la ficha completa</button>`;
      if (!t.f) return `<div class="toma-grupo"><h3 class="banda">${esc(nombreFicha(x))}</h3><p class="nota aviso">${esc(t.error || 'No se ha podido leer la ficha')}. ${abrirla}</p></div>`;
      const ps = puntosToma(t);
      if (!ps.length) return '';
      const ed = t.f.editable;
      const m = t.f.medidos;
      return `<div class="toma-grupo" data-toma="${esc(claveToma(x))}">
        <h3 class="banda">${esc(nombreFicha(x))}${m && m.obligatorios ? ` <span class="tenue">${m.rellenos} de ${m.obligatorios}</span>` : ''} ${abrirla}</h3>
        ${t.f.plantilla && t.f.plantilla.codigo === 'BALANCEO_CAUDALES' ? '' : barraMini(equipoDeFicha(x), trabajoDeFicha(x), ed && !(ficha && bloqueosDe(ficha).length))}
        ${ed ? '' : `<p class="nota">${t.f.firmada ? 'Firmada: ya no se cambia.' : 'Tu rol puede ver la ficha, pero no rellenarla.'}</p>`}
        <section class="hoja-tabla rejilla-datos toma-tabla">${conHoja(t, () => ps.map(([s, p]) => filaToma(s, p, ed)).join(''))}</section>
      </div>`;
    }).filter(Boolean);
    if (!cuerpos.length) return cargando ? '<section id="toma-datos"><h2>Toma de datos</h2><p class="cargando">Cargando lo que falta por medir…</p></section>' : '';
    const sucias = listas.filter(([, , t]) => t.cambiada).length;
    const puede = listas.some(([, , t]) => t.f.editable);
    return `<section id="toma-datos" data-plegable>
      <h2>Toma de datos <span class="cuenta">lo que falta, sin abrir las fichas</span></h2>
      ${cuerpos.join('')}
      ${cargando ? '<p class="cargando">Cargando el resto…</p>' : ''}
      ${puede ? `<div class="barra-toma" data-toma-guardado="${sucias}">${marcaAG(estadoTomas() || (sucias ? 'movil' : ''))}</div>` : ''}
    </section>`;
  }

  const tomaDe = (el) => {
    const g = el && el.closest ? el.closest('[data-toma]') : null;
    const t = g ? tomas.get(g.dataset.toma) : null;
    return t && t.f && t.f.editable ? t : null;
  };
  function anotarToma(el) {
    const t = tomaDe(el);
    if (!t) return false;
    if (anotarEn(t, el)) marcarToma(t);
    return true;
  }
  /* Cada ficha de la toma se guarda sola, como la hoja (autoguardado). */
  function marcarToma(t) { cambio(t); }

  /* Guardar ya todas las fichas tocadas de la toma (por dentro; ya no hay botón). */
  async function guardarTomas() {
    const claves = new Set(fichasToma().map(([x]) => claveToma(x)));
    const sucias = [...tomas.entries()].filter(([k, t]) => claves.has(k) && t.f && t.cambiada);
    await Promise.all(sucias.map(([, t]) => autoguardar(t, { forzar: true })));
    if (activa() && ficha && !hoja && sucias.length) repintarTomas();
  }

  /* Salir de la hoja no pide confirmar: lo pendiente ya está en el teléfono y se manda solo. */
  function salirHoja() {
    const guardando = hoja && hoja.cambiada ? autoguardar(hoja, { forzar: true }) : null;
    hoja = null;
    if (hojaDirecta && origenPlano) { volverAlPlano(); return; }
    /* Al volver al equipo, sus fotos al día: las hechas en la ficha salen ya
       (desde la cola del teléfono mientras no han subido; luego, del servidor). */
    if (ficha) { const id = ficha.equipo.id; Promise.resolve(guardando).catch(() => {}).then(() => refrescarEquipo(id)); }
    if (balDirecto) { balDirecto = false; pestanaEq = 'equipo'; }
    pintarFicha();
    if (!fichasEq && ficha) cargarFichas(ficha.equipo.id);
    else if (ficha) cargarTomas(ficha.equipo.id);
    window.scrollTo(0, 0);
  }

  /* ═══════════════════════════════════ El cronómetro de cuadrilla */

  /*
   * EL CRONÓMETRO DE CUADRILLA (23-oct-2026, JC: «contar las horas de los dos
   * para saber el tiempo y el dinero que cuesta medir cada equipo»). Empezar /
   * Pausar / Terminar guardan la HORA en la hoja de balanceo del equipo (no un
   * contador): cerrar la app no lo para. La cuadrilla es quien mide + 1
   * operario, editable. Las cuentas, en shared/commissioning/cronometro.js
   * (por electron/data/cronometroBalanceo.js); aquí solo se toca y se enseña.
   */
  let cuadrillaLocal = null; /* la cuadrilla mientras se edita: { equipoId, personas } */
  let relojCrono = null;
  const ROL_CRONO = { oficial: 'Técnico', operario: 'Operario' };
  const hms = (msT) => {
    const s = Math.max(0, Math.floor(msT / 1000));
    return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const comaCr = (n, d = 1) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-ES', { maximumFractionDigits: d }));
  const eurosCx = (n) => (n === null || n === undefined ? '—' : `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`);

  function estiloCrono() {
    if (document.getElementById('estilo-crono')) return;
    const st = document.createElement('style');
    st.id = 'estilo-crono';
    st.textContent = `
      .crono { margin: 4px 0 14px; padding: 0 2px; }
      .crono h2 { display: flex; align-items: baseline; gap: 8px; }
      .crono-reloj { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 2px 0 8px; }
      .crono-tiempo { font-size: 30px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--acento-fuerte); letter-spacing: .5px; }
      .crono-botones { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
      .crono-botones .boton { width: fit-content; min-width: 104px; border-radius: 999px; padding: 0 18px; }
      .crono-botones .boton.empezar { background: var(--bien); color: var(--sobre-estado); }
      .crono-botones .boton.terminar { background: var(--info); color: var(--sobre-relleno); }
      .crono table { border-collapse: collapse; width: 100%; font-size: 14px; margin: 4px 0 6px; }
      .crono th { text-align: left; font-weight: 600; color: var(--acento); background: none; border-bottom: 2px solid var(--acento); padding: 4px 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .3px; }
      .crono td { border-bottom: 1px solid var(--rejilla); padding: 4px 6px; vertical-align: middle; }
      .crono td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .crono td input, .crono td select { width: 100%; min-height: 36px; font-size: 15px; border: 1px solid var(--borde); border-radius: 8px; padding: 2px 6px; background: var(--panel); color: var(--texto); box-sizing: border-box; }
      .crono td .quitar { border: 0; background: none; color: var(--mal); font-size: 20px; min-width: 36px; min-height: 36px; }
      .crono-acciones { display: flex; gap: 8px; flex-wrap: wrap; margin: 6px 0 10px; }
      .crono-acciones .boton { width: fit-content; border-radius: 999px; padding: 0 16px; min-height: 40px; font-size: 15px; }
      .crono-cifras { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
      .crono-cifras span { width: fit-content; border-radius: 999px; padding: 3px 12px; background: var(--acento-suave); color: var(--acento-fuerte); font-size: 14px; font-variant-numeric: tabular-nums; }
      .crono-cifras span.azul { background: var(--info-fondo); color: var(--info); }
      .crono-cifras span.verde { background: var(--bien-fondo); color: var(--bien); }
      .crono-cifras span.falta { background: var(--aviso-fondo); color: var(--aviso); }
      .crono-bocas { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--textoSuave); margin: 4px 0; }
      .cm { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 2px 0 8px; font-size: 13px; }
      .cm-et { color: var(--acento); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .3px; }
      .cm-t { font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--acento-fuerte); min-width: 58px; }
      .cm-b { width: fit-content; border: 0; border-radius: 999px; padding: 0 14px; min-height: 32px; font-size: 13px; background: var(--acento-suave); color: var(--acento-fuerte); }
      .cm-b.verde { background: var(--bien); color: var(--sobre-estado); } .cm-b.azul { background: var(--info); color: var(--sobre-relleno); }
      .cm-fin, .cm-hp, .cm-op { color: var(--textoSuave); font-variant-numeric: tabular-nums; }
      .cm-op select { min-height: 30px; border: 1px solid var(--borde); border-radius: 8px; background: var(--panel); color: var(--texto); font-size: 13px; }
      .crono-bocas input { width: 80px; min-height: 36px; border: 1px solid var(--borde); border-radius: 8px; padding: 2px 6px; font-size: 15px; }`;
    document.head.appendChild(st);
  }

  const datosCrono = () => (ficha && ficha.cronometro && ficha.cronometro.ok ? ficha.cronometro : null);

  /* Quien lleva el teléfono: la cuadrilla arranca con su nombre. */
  function nombreSesion() { try { const x = window.ACCESO_MOVIL && window.ACCESO_MOVIL.sesion(); return x && x.nombre ? x.nombre : null; } catch { return null; } }
  function personasCrono() {
    const d = datosCrono();
    if (!d) return [];
    if (!cuadrillaLocal || cuadrillaLocal.equipoId !== ficha.equipo.id) {
      cuadrillaLocal = { equipoId: ficha.equipo.id, personas: (d.cronometro.cuadrilla && d.cronometro.cuadrilla.length ? d.cronometro.cuadrilla
        : [{ nombre: nombreSesion() || 'Yo', rol: 'oficial', empresa: null }, { nombre: 'Operario 1', rol: 'operario', empresa: null }]).map((p) => ({ ...p })), cambiada: false };
    }
    return cuadrillaLocal.personas;
  }

  function htmlCrono() {
    const d = datosCrono();
    if (!d) return '';
    estiloCrono();
    const c = d.cronometro;
    const ed = d.puede.medir && !bloqueosDe(ficha).length;
    const gente = personasCrono();
    const estado = c.enMarcha ? ['bien', 'En marcha'] : c.terminado ? ['info', 'Terminado'] : c.vacio ? ['neutra', 'Sin empezar'] : ['aviso', 'En pausa'];
    const vivo = c.enMarcha ? `data-crono-inicio="${esc(c.inicioTramo)}" data-crono-cerrados="${c.msCerrados}"` : '';
    const b = c.bocas;
    const dinero = c.veDinero && c.dinero;
    const filas = gente.map((p, i) => `<tr>
        <td>${ed ? `<input data-crono-campo="nombre" data-i="${i}" value="${esc(p.nombre)}" aria-label="Nombre">` : esc(p.nombre)}</td>
        <td>${ed ? `<select data-crono-campo="rol" data-i="${i}" aria-label="Rol">${Object.entries(ROL_CRONO).map(([k, n]) => `<option value="${k}" ${p.rol === k ? 'selected' : ''}>${n}</option>`).join('')}</select>` : esc(ROL_CRONO[p.rol] || p.rol)}</td>
        <td>${ed ? `<input data-crono-campo="empresa" data-i="${i}" value="${esc(p.empresa || '')}" list="crono-empresas" placeholder="Empresa" aria-label="Empresa">` : esc(p.empresa || '—')}</td>
        ${ed ? `<td><button class="quitar" data-cx="crono-quitar" data-i="${i}" aria-label="Quitar a ${esc(p.nombre)}" ${gente.length < 2 ? 'disabled' : ''}>×</button></td>` : ''}
      </tr>`).join('');
    const porPersona = c.personas.length ? `<table><thead><tr><th>Persona</th><th>Rol</th><th class="num">Horas</th>${dinero ? '<th class="num">Coste</th>' : ''}</tr></thead><tbody>
      ${c.personas.map((p) => `<tr><td>${esc(p.nombre)}</td><td>${esc(ROL_CRONO[p.rol] || p.rol)}</td><td class="num">${comaCr(p.horas, 2)} h</td>
        ${dinero ? `<td class="num">${p.coste === null ? '<span class="chip aviso">falta la tarifa</span>' : eurosCx(p.coste)}</td>` : ''}</tr>`).join('')}</tbody></table>` : '';
    return `<section class="crono" data-crono>
      <h2>Cronómetro de cuadrilla <span class="chip ${estado[0]}">${estado[1]}</span></h2>
      <div class="crono-reloj"><span class="crono-tiempo" ${vivo} data-crono-tiempo>${hms(c.duracionMs)}</span>
        <span class="cuenta">${c.tramos ? `${c.tramos} tramo${c.tramos === 1 ? '' : 's'}` : 'mide el tiempo de la cuadrilla en este equipo'}</span></div>
      ${ed ? `<div class="crono-botones">
        ${c.enMarcha ? '<button class="boton secundario" data-cx="crono" data-accion="pausar">Pausar</button>'
          : `<button class="boton empezar" data-cx="crono" data-accion="empezar">${c.vacio ? 'Empezar' : 'Seguir'}</button>`}
        ${!c.vacio && !c.terminado ? '<button class="boton terminar" data-cx="crono" data-accion="terminar">Terminar</button>' : ''}
      </div>` : ''}
      <table><thead><tr><th>Cuadrilla</th><th>Rol</th><th>Empresa</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>${filas}</tbody></table>
      <datalist id="crono-empresas">${(d.empresas || []).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${ed ? `<div class="crono-acciones"><button class="boton secundario" data-cx="crono-anadir">+ Persona</button>
        ${cuadrillaLocal && cuadrillaLocal.cambiada ? marcaAG(cuadrillaLocal.estado || 'guardando') : ''}</div>` : ''}
      ${c.vacio ? '' : `<div class="crono-cifras">
        <span>${comaCr(c.duracionH, 2)} h de reloj</span>
        <span>${comaCr(c.horasPersona, 2)} horas-persona</span>
        <span class="azul">${b.total} boca${b.total === 1 ? '' : 's'}${b.aMano !== null ? ' (a mano)' : ` · ${b.difusores} dif. · ${b.rejas} rejas`}</span>
        ${c.minPorBoca !== null ? `<span class="verde">${comaCr(c.minPorBoca)} min/boca</span>` : ''}
        ${c.bocasHora !== null ? `<span class="verde">${comaCr(c.bocasHora)} bocas/h</span>` : ''}
        ${dinero ? (dinero.coste !== null ? `<span>${eurosCx(dinero.coste)}${dinero.costePorBoca !== null ? ` · ${eurosCx(dinero.costePorBoca)}/boca` : ''}</span>`
          : `<span class="falta">Falta la tarifa: ${esc(dinero.sinTarifa.join(', '))}</span>`) : ''}
      </div>
      ${porPersona}
      ${ed ? `<label class="crono-bocas">Bocas medidas a mano <input inputmode="numeric" data-crono-bocas value="${b.aMano === null ? '' : b.aMano}" placeholder="${b.contadas}"> <span>vacío = las medidas en la app</span></label>` : ''}
      ${c.parteId ? `<p class="nota">Pasado al parte de trabajo <strong>${esc(c.parteCodigo || '')}</strong>.</p>`
        : !c.enMarcha && d.puede.parte ? '<div class="crono-acciones"><button class="boton secundario" data-cx="crono-parte">Pasar a parte de trabajo</button></div>' : ''}
      ${!c.enMarcha ? '<div class="crono-acciones"><button class="boton secundario" data-cx="crono-pdf" title="Interno: no es para el cliente">Informe interno (PDF)</button></div>' : ''}`}
    </section>`;
  }

  function repintarCrono() {
    const s = $app.querySelector('[data-crono]');
    if (!s) return;
    const t = document.createElement('div');
    t.innerHTML = htmlCrono();
    if (t.firstElementChild) s.replaceWith(t.firstElementChild);
    latirCrono();
  }

  /* El reloj cuenta solo en la pantalla con la hora guardada; no guarda nada. */
  function latirCrono() {
    clearInterval(relojCrono);
    const el = $app.querySelector('[data-crono-inicio]');
    if (!el) return;
    const inicio = Date.parse(el.dataset.cronoInicio);
    const cerrados = Number(el.dataset.cronoCerrados) || 0;
    const tic = () => {
      const x = $app.querySelector('[data-crono-inicio]');
      if (!x || !activa()) { clearInterval(relojCrono); return; }
      x.textContent = hms(cerrados + Date.now() - inicio);
    };
    tic();
    relojCrono = setInterval(tic, 1000);
  }

  function leerCuadrilla() {
    personasCrono();
    $app.querySelectorAll('[data-crono-campo]').forEach((el) => {
      const p = cuadrillaLocal.personas[Number(el.dataset.i)];
      if (p) p[el.dataset.cronoCampo] = el.value;
    });
    return cuadrillaLocal.personas;
  }

  /* La cuadrilla se guarda sola (JC, 28-oct): ~1 s después de tocarla, sin botón. */
  let relojCuadrilla = null;
  function cuadrillaPronto() {
    clearTimeout(relojCuadrilla);
    relojCuadrilla = setTimeout(() => { relojCuadrilla = null; if (ficha && cuadrillaLocal && cuadrillaLocal.cambiada) accionCrono(null, 'cuadrilla', {}, true); }, 1000);
  }
  async function accionCrono(boton, accion, extra = {}, silencio = false) {
    if (!ficha) return;
    if (boton) boton.disabled = true;
    try {
      const cuerpo = { equipoId: ficha.equipo.id, accion, ...extra };
      if (accion === 'empezar' || accion === 'cuadrilla' || (accion === 'pausar' && cuadrillaLocal && cuadrillaLocal.cambiada)) cuerpo.cuadrilla = leerCuadrilla();
      if (accion === 'terminar' && !window.confirm('¿Terminar el cronómetro de este equipo? Se congelan las bocas medidas en este tiempo.')) { if (boton) boton.disabled = false; return; }
      const r = await C.postJson('api/cronometro', cuerpo);
      if (!r.ok) throw new Error(r.error);
      ficha.cronometro.cronometro = r.cronometro;
      if (cuerpo.cuadrilla) { cuadrillaLocal = null; }
      repintarCrono();
      const txt = { empezar: 'Cronómetro en marcha', pausar: 'En pausa', terminar: `Terminado: ${hms(r.cronometro.duracionMs)}`, cuadrilla: 'Cuadrilla guardada', bocas: 'Bocas apuntadas' }[accion];
      if (txt && !silencio) C.aviso(txt, 'bien');
    } catch (e) {
      if (boton) boton.disabled = false;
      if (silencio && cuadrillaLocal) {
        cuadrillaLocal.estado = AG && AG.sinRed(e) ? 'sinRed' : 'error';
        if (cuadrillaLocal.estado === 'error') C.aviso(e.message);
        if (!escribiendoEnApp()) repintarCrono();
        setTimeout(cuadrillaPronto, 30000);
      } else C.aviso(e.message);
    }
  }

  async function parteCrono(boton) {
    if (!ficha) return;
    boton.disabled = true;
    try {
      const r = await C.postJson('api/cronometro/parte', { equipoId: ficha.equipo.id });
      if (!r.ok) throw new Error(r.error);
      const d = await C.pedir(`api/cronometro?equipo=${encodeURIComponent(ficha.equipo.id)}`);
      if (d.ok) ficha.cronometro = d;
      repintarCrono();
      C.aviso(r.yaEstaba ? `Ya estaba en el parte ${r.codigo}` : `Parte ${r.codigo} abierto con las horas`, 'bien');
    } catch (e) { C.aviso(e.message); boton.disabled = false; }
  }

  /* ═══════════ El cronómetro discreto de cada ficha (30-oct-2026)
   * JC: «el temporizador de la medición lo ponemos para todos los equipos».
   * Una barra de una línea en la cabecera de cada ficha (checklist, puesta en
   * marcha, estanqueidad…): reloj en teal, Empezar en verde, Terminar en azul.
   * Es el mismo cronómetro (shared/commissioning/cronometro.js) con otro
   * `trabajo`: f:<plantilla>:<clave>. Se guarda en la hoja del equipo, así que
   * sobrevive a cerrar la app y a quedarse sin red como el del balanceo. */
  const cronosMini = new Map(); /* trabajo → { cargando, d (lo que devuelve api/cronometro), operarios } */
  const trabajoDeFicha = (ref) => `f:${ref.plantilla}:${ref.clave}`;
  const equipoDeFicha = (ref) => { const m = ref && /^equipo:(.+)$/.exec(String(ref.clave || '')); return m ? m[1] : null; };
  const claveMini = (equipoId, trabajo) => `${equipoId}|${trabajo}`;

  function htmlCronoMini(equipoId, trabajo, editable) {
    if (!equipoId || !trabajo) return '';
    estiloCrono();
    const k = claveMini(equipoId, trabajo);
    let e = cronosMini.get(k);
    if (!e) { e = { cargando: true }; cronosMini.set(k, e); cargarCronoMini(equipoId, trabajo); }
    const d = e.d && e.d.ok ? e.d : null;
    if (!d) return `<div class="cm" data-crono-mini="${esc(k)}"><span class="cm-t">${e.error ? '—' : '…'}</span></div>`;
    const c = d.cronometro;
    const ed = editable && d.puede.medir;
    const vivo = c.enMarcha ? `data-crono-inicio-mini="${esc(c.inicioTramo)}" data-crono-cerrados="${c.msCerrados}"` : '';
    const ops = e.operarios !== undefined ? e.operarios : Math.max(0, (c.cuadrilla || []).filter((p) => p.rol === 'operario').length);
    /* Plegado en un reloj (13-nov): solo se ve la hora; la cuadrilla y los botones, al abrirlo. */
    const RELOJ = '<svg class="cm-reloj" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 3h5"/></svg>';
    return `<details class="cm${c.enMarcha ? ' en-marcha' : ''}" data-crono-mini="${esc(k)}">
      <summary aria-label="Cronómetro"><span class="cm-ic">${RELOJ}</span><span class="cm-t" ${vivo}>${hms(c.duracionMs)}</span>${c.terminado ? '<span class="cm-fin">terminado</span>' : ''}</summary>
      <div class="cm-cuerpo">
        ${ed ? (c.enMarcha ? '<button class="cm-b" data-cm="pausar">Pausar</button>'
          : `<button class="cm-b verde" data-cm="empezar">${c.vacio ? 'Empezar' : 'Seguir'}</button>`) : ''}
        ${ed && !c.vacio && !c.terminado ? '<button class="cm-b azul" data-cm="terminar">Terminar</button>' : ''}
        ${ed && c.vacio ? `<label class="cm-op">con <select data-cm-op aria-label="Operarios con quien mide">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${n === ops ? 'selected' : ''}>${n}</option>`).join('')}</select> operario${ops === 1 ? '' : 's'}</label>` : ''}
        ${!c.vacio ? `<span class="cm-hp">${comaCr(c.horasPersona, 2)} h-persona</span>` : ''}
      </div>
    </details>`;
  }

  async function cargarCronoMini(equipoId, trabajo) {
    const k = claveMini(equipoId, trabajo);
    const e = cronosMini.get(k) || {};
    try {
      const d = await C.pedir(`api/cronometro?equipo=${encodeURIComponent(equipoId)}&trabajo=${encodeURIComponent(trabajo)}`);
      cronosMini.set(k, { ...e, d, cargando: false, error: d && d.ok ? null : (d && d.error) || 'error' });
    } catch (err) { cronosMini.set(k, { ...e, cargando: false, error: err.message }); }
    repintarCronoMini(k);
  }

  function repintarCronoMini(k) {
    if (!activa()) return;
    const [equipoId, ...resto] = k.split('|');
    const trabajo = resto.join('|');
    $app.querySelectorAll('[data-crono-mini]').forEach((el) => {
      if (el.dataset.cronoMini !== k) return;
      const ed = el.dataset.cmEd === '1';
      const t = document.createElement('div');
      t.innerHTML = htmlCronoMini(equipoId, trabajo, ed);
      const nuevo = t.firstElementChild;
      if (nuevo) { nuevo.dataset.cmEd = el.dataset.cmEd || '0'; if (el.open) nuevo.open = true; el.replaceWith(nuevo); }
    });
  }

  /* El marcador de la barra: lleva si se puede tocar (la ficha editable y sin incidencia que bloquee). */
  function barraMini(equipoId, trabajo, editable) {
    return htmlCronoMini(equipoId, trabajo, editable).replace(/^<(div|details) class="cm/, (m) => `${m.replace('class="cm', `data-cm-ed="${editable ? 1 : 0}" class="cm`)}`);
  }

  async function accionMini(el, accion) {
    const barra = el.closest('[data-crono-mini]');
    if (!barra) return;
    const k = barra.dataset.cronoMini;
    const [equipoId, ...resto] = k.split('|');
    const trabajo = resto.join('|');
    const e = cronosMini.get(k) || {};
    if (accion === 'terminar' && !window.confirm('¿Terminar el cronómetro de este trabajo?')) return;
    el.disabled = true;
    try {
      const cuerpo = { equipoId, trabajo, accion };
      if (accion === 'empezar' && e.operarios !== undefined && e.d && e.d.ok) {
        const base = (e.d.cronometro.cuadrilla || []).filter((p) => p.rol !== 'operario');
        const ops = Array.from({ length: e.operarios }, (_, i) => ({ nombre: `Operario ${i + 1}`, rol: 'operario', empresa: null }));
        cuerpo.cuadrilla = [...(base.length ? base : [{ nombre: nombreSesion() || 'Yo', rol: 'oficial', empresa: null }]), ...ops];
      }
      const r = await C.postJson('api/cronometro', cuerpo);
      if (!r.ok) throw new Error(r.error);
      e.d.cronometro = r.cronometro;
      cronosMini.set(k, e);
      repintarCronoMini(k);
      C.aviso({ empezar: 'Cronómetro en marcha', pausar: 'En pausa', terminar: `Terminado: ${hms(r.cronometro.duracionMs)}` }[accion], 'bien');
    } catch (err) { el.disabled = false; C.aviso(err.message); }
  }

  $app.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-cm]');
    if (!b || !activa()) return;
    accionMini(b, b.dataset.cm);
  });
  $app.addEventListener('change', (ev) => {
    const sel = ev.target.closest && ev.target.closest('[data-cm-op]');
    if (!sel || !activa()) return;
    const barra = sel.closest('[data-crono-mini]');
    if (!barra) return;
    const e = cronosMini.get(barra.dataset.cronoMini);
    if (e) e.operarios = Number(sel.value);
  });
  /* El reloj de cada barra cuenta solo con la hora guardada; no guarda nada. */
  const relojMini = setInterval(() => {
    if (!activa()) return;
    $app.querySelectorAll('[data-crono-inicio-mini]').forEach((x) => {
      x.textContent = hms((Number(x.dataset.cronoCerrados) || 0) + Date.now() - Date.parse(x.dataset.cronoInicioMini));
    });
  }, 1000);
  if (relojMini && relojMini.unref) relojMini.unref(); /* en node (pruebas) no mantiene el proceso vivo */

  /* «Usar» la propuesta de días de uso: solo se guarda al pulsarlo (30-oct). */
  $app.addEventListener('click', (ev) => {
    if (!activa() || hoja || !ficha) return;
    const b = ev.target.closest && ev.target.closest('[data-cx-usar-dias]');
    if (!b) return;
    b.disabled = true;
    guardarFechasEquipo('diasUso', b.dataset.cxUsarDias);
  });

  $app.addEventListener('change', (ev) => {
    if (!activa() || hoja || !ficha) return;
    if (ev.target.hasAttribute('data-cx-fechas')) { guardarFechasEquipo(ev.target.dataset.cxFechas, ev.target.value.trim()); return; }
    if (ev.target.hasAttribute('data-crono-campo')) {
      leerCuadrilla();
      cuadrillaLocal.estado = 'guardando';
      if (!cuadrillaLocal.cambiada) { cuadrillaLocal.cambiada = true; repintarCrono(); }
      cuadrillaPronto();
    } else if (ev.target.hasAttribute('data-crono-bocas')) accionCrono(null, 'bocas', { bocasAMano: ev.target.value.trim() });
  });

  /* ═══════════════════════════════════ Eventos */

  $app.addEventListener('click', (ev) => {
    if (!activa()) return;
    const sg = ev.target.closest('[data-cx-seg]');
    /* Las cifras de arriba filtran; pulsar la que ya está elegida vuelve a todos. */
    if (sg) { resPlegados = false; segmento = sg.dataset.cxSeg === segmento ? 'todos' : sg.dataset.cxSeg; AGRUPAR.forEach(([id]) => C.reiniciarLista(`cx-equipos-${id}`)); if ($app.querySelector('#cx-res')) repintarResultados(); else repintarLista(); return; }
    if (ev.target.closest('[data-cx-ver-res]')) { resPlegados = false; repintarResultados(); return; }
    const rs = ev.target.closest('[data-cx-res]');
    if (rs) { irAResultado(rs.dataset.cxRes, (rs.dataset.ids || '').split(',').filter(Boolean)); return; }
    const ag = ev.target.closest('[data-cx-agrupar]');
    if (ag) {
      agrupar = ag.dataset.cxAgrupar;
      try { sessionStorage.setItem('cx.agrupar', agrupar); } catch { /* sin almacén */ }
      repintarLista(); return;
    }
    /* Validar (DF) / recepcionar (propiedad) desde la ficha del equipo (21-nov, nota 149df34f). */
    const rdf = ev.target.closest('[data-rdf-marcar],[data-rdf-deshacer]');
    if (rdf && ficha && ficha.equipo) {
      const caja = rdf.closest('.bloqueRdf');
      const obs = ((caja && caja.querySelector('[data-rdf-obs]')) || {}).value || '';
      const [tipo, valor] = (rdf.dataset.rdfMarcar || `${rdf.dataset.rdfDeshacer}:`).split(':');
      const id = ficha.equipo.id;
      C.postJson('api/equipo/marca', { equipoId: id, tipo, valor: valor || null, observacion: obs, deshacer: Boolean(rdf.dataset.rdfDeshacer) }).then((r) => {
        if (r && r.ok === false) { const p = document.createElement('p'); p.className = 'nota aviso'; p.textContent = r.error || 'No se ha guardado.'; if (caja) caja.appendChild(p); return; }
        abrir(id);
      }).catch(() => {});
      return;
    }
    const b = ev.target.closest('[data-cx]');
    if (!b) return;
    const que = b.dataset.cx;
    if (que === 'lista') cargarLista();
    else if (que === 'cx-inicio') { listaCompleta = false; cargarLista(); }
    else if (que === 'lista-completa') { listaCompleta = true; pintarLista(); window.scrollTo(0, 0); }
    else if (que === 'vista-lista') { if (!listaCompleta) { listaCompleta = true; pintarLista(); } }
    else if (que === 'vista-plano') { if (listaCompleta) { listaCompleta = false; resPlegados = false; pintarLista(); } }
    /* El plano de equipos por plantas con sus colores (planoEquipos.js, 28-oct). */
    else if (que === 'pest-ficha' && ficha) { pestFicha = b.dataset.p; pintarFicha(); window.scrollTo(0, 0); cargarFotosLocales($app); }
    else if (que === 'en-plano' && window.CX_PLANO_EQUIPOS) { const id = b.dataset.eq; ficha = null; hoja = null; fichasEq = null; planoCompleto = false; listaCompleta = false; if (window.BUSCAR_CX) pintarCx({ equipo: id }); else window.CX_PLANO_EQUIPOS.verEquipo($app, id); }
    else if (que === 'plano-equipos' && window.CX_PLANO_EQUIPOS) { ficha = null; planoCompleto = true; listaCompleta = false; window.CX_PLANO_EQUIPOS.abrir($app); }
    /* 16-oct (JC): la franja del TAG vuelve SIEMPRE a la pantalla anterior:
       si se llegó desde otra unidad del conjunto (UI → UE-DAS), a esa unidad. */
    else if (que === 'atras') { const prev = pilaEquipos.pop(); if (prev) abrir(prev, { atras: true }); else if (origenPlano) volverAlPlano(); else { const y = yLista; cargarLista().then(() => window.scrollTo(0, y)); } }
    else if (que === 'equipo') { if (!ficha) yLista = window.scrollY; if (ficha && ficha.equipo.id !== b.dataset.id) pilaEquipos.push(ficha.equipo.id); abrir(b.dataset.id); }
    else if (que === 'ver-balanceo' && ficha) {
      /* Una sola hoja de balanceo y sin plano de bocas: se abre la hoja directamente (JC, 29-oct: «¿por qué otra vez?»). */
      const i = hojaUnicaBalanceo();
      if (i >= 0) { balDirecto = true; abrirHoja(i); return; }
      pestanaEq = 'balanceo'; pintarFicha(); window.scrollTo(0, 0);
    }
    /* Ya no hay botón: la subpantalla (toma de datos y guardadas antes) queda para quien la invoque. */
    else if (que === 'ver-fichas' && ficha) { fichaAlDia(); document.body.classList.remove('sin-scroll'); pestanaEq = 'fichas'; pintarFicha(); window.scrollTo(0, 0); if (fichasEq) cargarTomas(ficha.equipo.id); }
    else if (que === 'ver-incidencias' && ficha) { fichaAlDia(); document.body.classList.remove('sin-scroll'); pestanaEq = 'incidencias'; pintarFicha(); window.scrollTo(0, 0); cargarIncidenciasEq(ficha); }
    else if (que === 'ficha-equipo' && ficha && directoPlano && origenPlano) { guardarConductosYa(); volverAlPlano(); }
    else if (que === 'ficha-equipo' && ficha) { guardarConductosYa(); fichaAlDia(); document.body.classList.remove('sin-scroll'); pestanaEq = 'equipo'; pintarFicha(); window.scrollTo(0, 0); }
    else if (que === 'hoja') abrirHoja(Number(b.dataset.i));
    else if (que === 'hoja-version') abrirHoja(Number(b.dataset.i), Number(b.dataset.v));
    else if (que === 'nueva-version') nuevaVersionHoja(b);
    else if (que === 'volver-equipo') salirHoja();
    /* Fin del checklist (JC, 28-oct): guarda lo pendiente y vuelve al equipo;
       si no se ha podido guardar, se queda en la hoja con el aviso del error. */
    else if (que === 'terminar-hoja' && hoja) terminarHoja(b);
    else if (que === 'todo-si' && hoja) marcarTodoSi(Number(b.dataset.sec));
    else if (que === 'paso-hoja' && hoja) irAPaso(Number(b.dataset.ir !== undefined ? b.dataset.ir : b.dataset.paso));
    else if (que === 'foto') fotoHoja(b.dataset.camara === '1');
    else if (que === 'foto-manometro') fotoManometro();
    else if (que === 'quitar-foto' && hoja) { hoja.quitar.add(Number(b.dataset.i)); cambio(hoja); pintarHoja(); }
    else if (que === 'quitar-nueva' && hoja) {
      const x = fotoNuevaDe(hoja, b.dataset.i);
      const i = hoja.nuevas.indexOf(x);
      if (i >= 0) hoja.nuevas.splice(i, 1);
      if (x && x.url) { try { URL.revokeObjectURL(x.url); } catch { /* nada */ } }
      if (x && x.local && AG) AG.borrarFoto(x.local);
      cambio(hoja);
      pintarHoja();
    }
    else if (que === 'guardar-hoja') guardarHoja();
    else if (que === 'guardar-toma' && ficha && !hoja) guardarTomas();
    else if (que === 'pdf-hoja') pdfHoja(b);
    else if (que === 'pdf-hoja-obra') pdfHoja(b, true);
    else if (que === 'equipo-medida' && ficha) cambiarEquipo(b, false);
    else if (que === 'equipo-medida-todo' && ficha) cambiarEquipo(b, true);
    else if (que === 'lectura' && ficha) cambiarEquipo(b, false);
    else if (que === 'lectura-todo' && ficha) cambiarEquipo(b, true);
    else if (que === 'ir-boca' && ficha) {
      /* Una boca del otro circuito: se cambia de circuito y se abre. */
      if (b.dataset.circuito && b.dataset.circuito !== circuitoBal) { cerrarHojaBoca(); circuitoBal = b.dataset.circuito; pintarFicha(); }
      irABoca(b.dataset.boca);
    }
    else if (que === 'plano-grande' && ficha) planoGrande(b);
    else if (que === 'plano-modo' && ficha) { vistaPlano.modo = b.dataset.modo; repintarConScroll(); }
    else if (que === 'plano-lam' && ficha) { vistaPlano.lam = Number(b.dataset.i) || 0; repintarConScroll(); }
    else if (que === 'lamina-red' && hoja) { hoja.lamina = Number(b.dataset.i) || 0; vistas.delete('red-modelo'); const y = window.scrollY; pintarHoja(); window.scrollTo(0, y); }
    else if (que === 'ir-bocas-red' && hoja) { const li = $app.querySelector('[data-fila-boca]:not(.medida)'); if (li) elegirBocaRed(li.dataset.filaBoca, true); }
    else if (que === 'conducto-guardar' && ficha) guardarConducto(b);
    else if (que === 'conducto-forma' && ficha) guardarConducto(b, { forma: b.dataset.forma });
    else if (que === 'circuito-bal' && ficha) {
      if (circuitoBal === b.dataset.circuito) return;
      cerrarHojaBoca();
      circuitoBal = b.dataset.circuito;
      pintarFicha();
      window.scrollTo(0, 0);
    }
    else if (que === 'zoom-mas' && ficha) zoomBoton(b, 1.6);
    else if (que === 'zoom-menos' && ficha) zoomBoton(b, 1 / 1.6);
    else if (que === 'cerrar-boca' && ficha) { const fig = $app.querySelector('.marca-boca.elegida') && $app.querySelector('.marca-boca.elegida').closest('.plano-bocas'); cerrarHojaBoca(); if (fig) encuadrar(fig); }
    else if (que === 'boca-siguiente' && ficha) bocaVecina(1);
    else if (que === 'boca-anterior' && ficha) bocaVecina(-1);
    else if (que === 'avisar-modelo') avisarModelo();
    else if (que === 'crear-incidencia') crearIncidencia();
    else if (que === 'validar-tras-inc' && ficha) validarTrasIncidencia(b);
    else if (que === 'ir-incidencia') irIncidencia(b.dataset.id);
    else if (que === 'verificar-instalacion' && ficha) verificarInstalacion(b);
    else if (que === 'foto-equipo') fotoEquipo(b);
    else if (que === 'doc-equipo') documentoEquipo(b);
    else if (que === 'doc-varios' && ficha && window.CX_DOCUMENTACION) window.CX_DOCUMENTACION.desdeEquipo({ id: ficha.equipo.id, tag: ficha.equipo.tag, obraId: ficha.equipo.obraId });
    else if (que === 'foto-ui-grande' && ficha) fotoUiGrande(b.dataset.equipo);
    else if (que === 'firmar' && ficha) abrirFirma(b.dataset.rol);
    else if (que === 'cancelar-firma' && ficha) cerrarFirma({ olvidar: true });
    else if (que === 'limpiar-firma' && ficha) { const cv = $app.querySelector('[data-firma-lienzo]'); if (cv) { cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); FD.soltar(cv); trazado = false; firmaSinPintar = null; apuntarFirma(); } }
    else if (que === 'guardar-firma' && ficha) guardarFirma(b);
    else if (que === 'quitar-firma' && ficha) C.confirmar('¿Quitar la firma guardada?', 'Tendrás que volver a firmar.', 'Sí, quitar').then((ok) => { if (ok) guardarFirma(b, true); });
    else if (que === 'quitar-foto-equipo') quitarFotoEquipo(b);
    else if (que === 'ver-mini-foto' && AG) AG.verFoto({ url: b.currentSrc || b.src || '', quitar: b.dataset.quitable ? () => quitarFotoEquipo({ dataset: { id: b.dataset.id } }, true) : null });
    else if (que === 'foto-colocar' || que === 'foto-deshacer') colocarPorFoto(b, que);
    else if (que === 'ver-hoja') verHoja(b);
    else if (que === 'ver-doc-equipo') verDocEquipo(b);
    else if (que === 'preparar-archivo' && ficha) prepararArchivo(b);
    else if (que === 'ver-archivo' && ficha) compartirPdf(`api/equipo/archivo-preparado?id=${encodeURIComponent(b.dataset.id)}`, (fichasEq && fichasEq.archivo && fichasEq.archivo.nombre) || 'Archivo.pdf', b);
    else if (que === 'nube-ahora' && window.cxObra && window.cxObra.sync) { b.disabled = true; window.cxObra.sync.ahora().finally(() => { if (ficha) abrir(ficha.equipo.id, { quieto: true }); }); }
    else if (que === 'crono' && ficha) accionCrono(b, b.dataset.accion);
    else if (que === 'crono-anadir' && ficha) { const g = leerCuadrilla(); g.push({ nombre: `Operario ${g.filter((p) => p.rol === 'operario').length + 1}`, rol: 'operario', empresa: (g[g.length - 1] || {}).empresa || null }); cuadrillaLocal.cambiada = true; cuadrillaLocal.estado = 'guardando'; repintarCrono(); cuadrillaPronto(); }
    else if (que === 'crono-quitar' && ficha) { const g = leerCuadrilla(); if (g.length > 1) { g.splice(Number(b.dataset.i), 1); cuadrillaLocal.cambiada = true; cuadrillaLocal.estado = 'guardando'; repintarCrono(); cuadrillaPronto(); } }
    else if (que === 'crono-parte' && ficha) parteCrono(b);
    else if (que === 'crono-pdf' && ficha) compartirPdf(`api/informe?tipo=cronometro&equipo=${encodeURIComponent(ficha.equipo.id)}`, `${ficha.equipo.tag} - tiempo de medida (interno).pdf`, b);
    else if (que === 'serie' && ficha) abrirSerie(b);
    else if (que === 'serie-guardar' && ficha) guardarSerie(b.closest('.serie-edita'));
    else if (que === 'serie-cancelar' && ficha) repintarConScroll();
    else if (que === 'placa-confirmar' && ficha) responderPlaca(b, 'confirmar');
    else if (que === 'placa-descartar' && ficha) responderPlaca(b, 'descartar');
    else if (que === 'entregar' && ficha) entregarEquipo(b);
    else if (que === 'placa-leer' && ficha) leerPlaca(b.dataset.equipo, b.dataset.foto, null, b);
    else if (que === 'pdf-uis' && ficha) compartirPdf(`api/informe?tipo=vrf&equipo=${encodeURIComponent(ficha.equipo.id)}`, `${ficha.equipo.tag} - tomas de datos UE y UIs.pdf`, b);
    else if (que === 'pdf-balanceo' && ficha) compartirPdf(`api/informe?tipo=balanceo&equipo=${encodeURIComponent(ficha.equipo.id)}`, `${ficha.equipo.tag} - balanceo.pdf`, b);
  });
  /* Sí / No / N/A: un toque marca, otro toque en la misma desmarca. */
  $app.addEventListener('click', (ev) => {
    if (!activa()) return;
    const u = ev.target.closest('[data-h-usar-foto]');
    if (u && hoja && !u.disabled) {
      const cod = u.dataset.hUsarFoto;
      hoja.valores[cod] = { ...(hoja.valores[cod] || {}), m: Number(u.dataset.valor) };
      marcarCambiada();
      pintarHoja();
      return;
    }
    const b = ev.target.closest('[data-h-resp]');
    if (!b || b.disabled) return;
    if (hoja) {
      const nuevo = tocarResp(hoja, b);
      marcarCambiada();
      if (nuevo) pasarSiCompleto();
      return;
    }
    const t = tomaDe(b);
    if (t) { tocarResp(t, b); marcarToma(t); }
  });
  /* «Marcar todo Sí en esta sección»: rellena con Sí lo que aún no tiene respuesta; lo que ya es No o N/A no se toca. */
  function marcarTodoSi(i) {
    const sec = hoja && hoja.f.secciones[i];
    if (!sec) return;
    let n = 0;
    for (const p of sec.puntos) {
      if (!BOTONES_RESP[p.tipo] || !BOTONES_RESP[p.tipo].some(([k]) => k === 'si')) continue;
      const v = valorDe(p);
      if (v === 'si' || v === 'no' || v === 'na') continue;
      hoja.valores[p.codigo] = { v: 'si' };
      n += 1;
    }
    if (!n) { C.aviso('Todo lo de esta sección ya tiene respuesta.'); return; }
    marcarCambiada();
    const y = window.scrollY;
    pintarHoja();
    window.scrollTo(0, y);
    C.aviso(`${n} marcad${n === 1 ? 'o' : 'os'} como Sí.`, 'bien');
    pasarSiCompleto();
  }
  /* Un toque en Sí / No / N/A de la ficha `h`: marca, o desmarca si ya lo estaba. */
  function tocarResp(h, b) {
    const p = b.dataset.hPunto;
    const sec = h.f.secciones.find((s) => (s.puntos || []).some((x) => x.codigo === p));
    const punto = sec ? sec.puntos.find((x) => x.codigo === p) : null;
    const guardado = (punto || {}).valor;
    const actual = h.valores[p] && 'v' in h.valores[p] ? h.valores[p].v : guardado;
    const nuevo = actual === b.dataset.hResp ? null : b.dataset.hResp;
    h.valores[p] = { v: nuevo };
    for (const x of b.parentElement.children) x.className = '';
    if (nuevo) b.className = b.parentElement.classList.contains('segmento') ? 'activa' : claseResp(nuevo, punto, sec && sec.tipo);
    return nuevo;
  }
  /*
   * AVANZAR SOLO AL COMPLETAR EL APARTADO (revisión UX 18-oct, 2): en una hoja
   * por apartados, cuando el toque que acaba de darse deja el apartado con
   * todos sus obligatorios, se pasa al siguiente tras un momento, con un aviso
   * que dice adónde. Solo con los toques Sí/No/N/A (no al escribir un número,
   * que se sigue escribiendo) y nunca desde el último apartado ni hacia atrás.
   */
  let avanceHoja = null;
  function pasarSiCompleto() {
    if (!hoja || !hoja.pasos) return;
    const i = hoja.paso || 0;
    const paso = hoja.pasos[i];
    if (!paso) return;
    const [hechos, de] = cuentaPaso(paso);
    if (!de || hechos < de) return;
    const siguiente = hoja.pasos[i + 1] || { titulo: 'Cierre' };
    clearTimeout(avanceHoja);
    const h = hoja;
    avanceHoja = setTimeout(() => {
      if (hoja !== h || h.paso !== i) return;
      irAPaso(i + 1);
      C.aviso(`${paso.titulo} completo · ${siguiente.titulo}`, 'bien');
    }, 450);
  }
  /* La red del balanceo: tocar una boca del plano lleva a su fila; entrar en una fila la señala en el plano. */
  $app.addEventListener('click', (ev) => {
    if (!activa() || !hoja || !ev.target.closest) return;
    const g = ev.target.closest('.red-cx g[data-boca]');
    if (g) elegirBocaRed(g.dataset.boca, true);
  });
  $app.addEventListener('focusin', (ev) => {
    const li = activa() && hoja && ev.target.closest && ev.target.closest('[data-fila-boca]');
    if (li) elegirBocaRed(li.dataset.filaBoca, false);
  });
  $app.addEventListener('change', (ev) => {
    if (activa() && hoja && ev.target.dataset && ev.target.dataset.redK) { medirRed(ev.target); return; }
    if (activa() && hoja) anotar(ev.target);
    else if (activa()) anotarToma(ev.target);
  });
  $app.addEventListener('input', (ev) => {
    if (activa() && hoja) { anotar(ev.target); if (ev.target.matches && ev.target.matches('.bal-zona textarea')) altoTexto(ev.target); return; }
    if (activa() && firmando && ev.target.hasAttribute && ev.target.hasAttribute('data-firma-nombre')) { apuntarFirma(); return; }
    if (activa() && anotarToma(ev.target)) return;
    if (activa() && !hoja && ev.target.dataset && ev.target.dataset.cond) { const caja = ev.target.closest('[data-conducto]'); if (caja) { apuntarConducto(caja); guardarConductoPronto(caja); } return; }
    if (activa() && ev.target.dataset && ev.target.dataset.punto) { const li = ev.target.closest('li[data-boca]'); if (li) { vivoBoca(li); apuntarBoca(li); guardarBocaPronto(li); } return; }
    if (!activa() || !ev.target.hasAttribute('data-cx-buscar')) return;
    filtro = ev.target.value;
    if ($app.querySelector('#cx-res')) { resPlegados = false; repintarResultados(); return; }
    const pos = ev.target.selectionStart;
    repintarLista();
    const i = $app.querySelector('[data-cx-buscar]');
    i.focus(); i.setSelectionRange(pos, pos);
  });
  /* Intro: de M1 a M2… y desde la última casilla, a la siguiente boca (guardando). */
  let saltando = false;
  $app.addEventListener('keydown', (ev) => {
    if (!activa() || !ev.target.dataset || !ev.target.dataset.punto || ev.key !== 'Enter') return;
    ev.preventDefault();
    const li = ev.target.closest('li[data-boca]');
    /* «Q del aparato» y la Tª son opcionales: Intro desde M4 salta a la boca siguiente. */
    const ins = casillas(li).filter((x) => x === ev.target || !x.closest('.q-aparato, .t-boca'));
    const i = ins.indexOf(ev.target);
    if (i < ins.length - 1) { ins[i + 1].focus(); return; }
    saltando = true;
    if (cambiada(li) || li.dataset.guardada) medir(li, 'siguiente');
    else if (bocaAbierta) {
      bocaVecina(1);
    } else {
      const bocas = [...$app.querySelectorAll('li[data-boca]')];
      const sig = bocas[bocas.indexOf(li) + 1];
      if (sig && casillas(sig)[0]) casillas(sig)[0].focus(); else ev.target.blur();
    }
    saltando = false;
  });
  /* El conducto principal se manda al salir de su caja (no al saltar entre sus casillas). */
  $app.addEventListener('focusout', (ev) => {
    if (!activa() || hoja || !ev.target.dataset || !ev.target.dataset.cond) return;
    const caja = ev.target.closest('[data-conducto]');
    if (!caja || (ev.relatedTarget && caja.contains(ev.relatedTarget))) return;
    if (!ficha) return;
    const clave = claveBorradorConducto(ficha.equipo.id, caja.dataset.conducto);
    clearTimeout(relojConducto.get(clave));
    relojConducto.delete(clave);
    mandarConducto(clave);
  });
  /* Se guarda al salir de la BOCA, no de cada casilla: saltar de M1 a M2 no guarda. */
  $app.addEventListener('focusout', (ev) => {
    if (!activa() || saltando || !ev.target.dataset || !ev.target.dataset.punto) return;
    const li = ev.target.closest('li[data-boca]');
    if (!li || (ev.relatedTarget && li.contains(ev.relatedTarget))) return;
    clearTimeout(temporizadores.get(li));
    /* Ya guardada en silencio: se repinta con lo guardado (totales, chips) como siempre. */
    if (!cambiada(li) && !li.dataset.guardada) return;
    const r = ev.relatedTarget && ev.relatedTarget.dataset && ev.relatedTarget.dataset.punto ? ev.relatedTarget.dataset : null;
    medir(li, r ? { plano: r.plano, punto: r.punto, m: r.m } : null);
  });

  window.addEventListener('movil:obra', () => { if (activa()) cargarLista(); });
  /* LO ÚLTIMO QUE SE VIO (16-nov-2026, JC: «la V tarda demasiado»): la lista salió al momento de lo guardado la
     última vez (cxobra/ultimaVista.js) y se recalcula aparte. Un hilo fino arriba dice «actualizando»; si lo
     nuevo es distinto, se repinta la lista en silencio (sin moverla). Solo lectura: la ficha de un equipo
     (api/equipo) y todo lo que se guarda va siempre a la base, nunca a esta copia. */
  window.addEventListener('cxobra:actualizando', (ev) => { try { document.body.classList.toggle('cx-actualizando', !!ev.detail); } catch { /* nada */ } });
  let repintandoVista = false;
  window.addEventListener('cxobra:datos', async (ev) => {
    if (!ev.detail || !Array.isArray(ev.detail) || !ev.detail.includes('ultimaVista')) return;
    if (repintandoVista || !activa() || !lista || ficha || hoja || abriendoHoja || escribiendoEnApp()) return;
    repintandoVista = true;
    try {
      const r = await C.pedir(`api/commissioning?obra=${encodeURIComponent(C.obraId())}`);
      if (!r || !r.ok || !activa() || ficha || hoja || abriendoHoja || escribiendoEnApp()) return;
      const y = window.scrollY;
      lista = r;
      pintarLista();
      window.scrollTo(0, y);
    } catch { /* se queda lo que había */ } finally { repintandoVista = false; }
  });
  window.addEventListener('hashchange', (ev) => {
    /* Se va a otra pantalla (atrás, otra pestaña): lo pendiente se manda ya. */
    if (!activa()) { guardarTodoYa(); return; }
    /* Ha llegado algo de la oficina con un equipo abierto: se repinta ese equipo, no la lista. */
    if (ev.cxDatos && ficha) {
      /* Con una boca a medio escribir no se repinta: se perdería lo tecleado (se guarda y repinta sola). */
      const foco = document.activeElement && document.activeElement.closest ? document.activeElement.closest('li[data-boca]') : null;
      if (foco && (cambiada(foco) || foco.dataset.guardada)) return;
      /* Tampoco con el dedo en la toma de datos: se perdería el foco a medio escribir. */
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-toma]')) return;
      /* Ni a media firma: se borraría el trazo. */
      if (firmando) return;
      if (!hoja && !abriendoHoja) abrir(ficha.equipo.id, { quieto: true });
      return;
    }
    cargarLista();
  });
  /* Al irse de la app (gesto de inicio, bloquear, cerrar): lo pendiente, una última vez. */
  if (AG) AG.alSalir(() => { guardarTodoYa(); });
  /* Lo que quedó en el teléfono sin mandar (sin red, app cerrada): la cola lo manda al volver. */
  /* «+ Boca» (bocaManual.js): la ficha abierta y cómo repintarla con lo guardado. */
  if (window.BOCA_MANUAL_MOVIL) {
    window.BOCA_MANUAL_MOVIL.enganchar({
      ficha: () => ficha,
      /* Lo guardado mientras se escribe: entra sin repintar (24-nov). */
      fijar: (r) => { if (r && r.ligero) ponerBocaEnFicha(r); else if (r && r.equipo && (!ficha || ficha.equipo.id === r.equipo.id)) ficha = r; },
      poner: (r) => { if (r && r.ligero) { if (!ficha || ficha.equipo.id !== r.equipoId) return; ponerBocaEnFicha(r); } else { if (!r || !r.equipo || (ficha && ficha.equipo.id !== r.equipo.id)) return; ficha = r; } if (activa() && pestanaEq === 'balanceo') { const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); } },
    });
  }
  if (COLA) {
    COLA.registrar('ficha.', enviarBorradorFicha);
    COLA.registrar('fotoEquipo.', enviarFotoEquipoPendiente);
    COLA.registrar('boca.', enviarBocaPendiente);
    COLA.registrar('conducto.', enviarConductoPendiente);
    COLA.registrar('serie.', enviarSeriePendiente);
  }
  if (activa()) cargarLista();
})();
