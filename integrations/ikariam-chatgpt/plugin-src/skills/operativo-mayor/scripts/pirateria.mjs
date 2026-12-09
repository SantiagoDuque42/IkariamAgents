const INCURSION_PREDETERMINADA = Object.freeze({ destino: "Barco-espolón", segundos: 3600 });
const TITULO_FORTALEZA = "#pirateFortress #js_mainBoxHeaderTitle";
const LOBBY = "https://lobby.ikariam.gameforge.com";

function inspeccionarFortaleza({ origen, cuenta }) {
  const url = new URL(location.href);
  if (url.origin !== origen) return { estado: "pestana_incorrecta" };

  const visible = el => Boolean(el?.getClientRects().length) && getComputedStyle(el).visibility === "visible";
  const texto = el => visible(el) ? el.innerText.replace(/\s+/gu, " ").trim() : null;
  const enlacesPerfil = [...document.querySelectorAll('a[href*="view=optionsAccount"]')]
    .filter(a => visible(a) && [a.title, a.getAttribute("aria-label"), texto(a)].includes(cuenta));
  if (enlacesPerfil.length !== 1) return { estado: "identidad_no_verificada" };

  const mapa = document.querySelector("#worldmap #locations");
  const fortaleza = document.querySelector("#pirateFortress");
  const titulo = texto(fortaleza?.querySelector("#js_mainBoxHeaderTitle"));
  const abierta = titulo === "Fortaleza pirata";
  const intendencia = mapa?.querySelector("#js_CityPosition0Link[href]");
  const idMapa = visible(intendencia) ? new URL(intendencia.href).searchParams.get("cityId") : null;
  const idUrl = abierta && ["city", "pirateFortress"].includes(url.searchParams.get("view"))
    ? url.searchParams.get("cityId") : null;
  const id = idMapa ?? idUrl;
  if (!id || !/^\d+$/u.test(id) || (idMapa && idUrl && idMapa !== idUrl)) {
    return { estado: "requiere_vista_ciudad" };
  }

  const ciudadElegida = [...document.querySelectorAll("#changeCityForm #js_citySelectContainer a[title]")].find(visible);
  const nombre = ciudadElegida?.title.replace(/^\[\d+:\d+\]\s*/u, "").trim() || null;
  const enlacesFortaleza = [...(mapa?.querySelectorAll("a[href][title]") ?? [])]
    .filter(a => visible(a) && /^Fortaleza pirata(?:\s*\(\d+\))?$/u.test(a.title.trim()));
  const enlace = enlacesFortaleza.length === 1 ? enlacesFortaleza[0] : null;
  const nivel = enlace?.title.match(/\((\d+)\)\s*$/u)?.[1];
  const vista = {
    ciudad: { id, nombre }, abierta, enlace: enlace?.href ?? null, nivel: nivel ? Number(nivel) : null
  };
  if (!abierta) return vista;

  const encabezado = fortaleza.querySelector(".pirateHeader");
  const bonificacion = encabezado?.querySelector(".pirateCrew .pirateCrewBonus");
  const cuentaRanking = [...fortaleza.querySelectorAll("#pirateHighscore .userName")]
    .filter(n => visible(n) && [n.title, texto(n)].includes(cuenta));
  const filaRanking = cuentaRanking.length === 1 ? cuentaRanking[0].closest("li") : null;
  const tablero = fortaleza.querySelector("#pirateCaptureBox");
  const filas = [...(tablero?.querySelectorAll("table.table01 tbody tr") ?? [])].filter(fila => visible(fila) && fila.cells.length >= 5);
  const canje = fortaleza.querySelector("#tabCrew");
  const formatoReloj = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} (?:CET|CEST)$/u;
  const esReloj = el => visible(el) && formatoReloj.test(texto(el));
  const principal = document.querySelector("#servertime");
  const reloj = texto(esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj));

  return {
    ...vista,
    hora_juego: reloj,
    puntos: texto(encabezado?.querySelector(".capturePoints > .value")),
    brio: texto(encabezado?.querySelector(".pirateCrew > .value")),
    bonificacion: texto(bonificacion),
    bonificacion_activa: visible(bonificacion) ? bonificacion.classList.contains("active") : null,
    evaluacion: texto(encabezado?.querySelector("#piracyHighscoreTime")),
    ranking_puesto: texto(filaRanking?.querySelector(".place")),
    ranking_puntos: texto(filaRanking?.querySelector(".pirateBooty")),
    ranking_actualizacion: texto(fortaleza)?.match(/próxima actualización a las (\d{1,2}:\d{2}) h/iu)?.[1] ?? null,
    aviso_incursion: [...(tablero?.querySelector(".content")?.children ?? [])]
      .filter(el => el.tagName !== "TABLE").map(texto).filter(Boolean).join(" ") || null,
    texto_sin_tabla: filas.length ? null : texto(tablero?.querySelector(".content") ?? tablero),
    filas: filas.map(fila => {
      const acciones = [...fila.querySelectorAll(".action .capture")].filter(el => texto(el) === "Abordar");
      const boton = acciones.length === 1 ? acciones[0] : null;
      return {
        destino: texto(fila.cells[1]) || null,
        duracion: texto(fila.querySelector(".requirement li")),
        oro: texto(fila.querySelector(".reward .gold")),
        puntos: texto(fila.querySelector(".reward .capturePoints")),
        accion: texto(fila.querySelector(".action")),
        abordar_disponible: Boolean(boton && !boton.matches(":disabled") &&
          !boton.closest('.button_disabled, .disabled, [aria-disabled="true"], [inert]'))
      };
    }),
    bonificacion_regla: texto(canje?.querySelector("#CrewbonusExplanation p")),
    controles_canje: ["#CPToCrewSliderMin", "#CPToCrewSliderMax", "#CPToCrewInput", "#CPToCrewSubmit"]
      .map(selector => canje?.querySelector(selector)).filter(visible)
      .map(el => el.type === "text" ? "Cantidad" : el.title || texto(el)).filter(Boolean)
  };
}

function entero(texto) {
  if (!texto || !/^(?:\d+|\d{1,3}(?:[.\s]\d{3})+)$/u.test(texto)) return null;
  const valor = Number(texto.replace(/[.\s]/gu, ""));
  return Number.isSafeInteger(valor) ? valor : null;
}

function duracionSegundos(texto) {
  const tramos = texto?.match(/^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?$/u);
  if (!tramos?.slice(1).some(Boolean)) return null;
  const [, h = "0", m = "0", s = "0"] = tramos;
  const valor = Number(h) * 3600 + Number(m) * 60 + Number(s);
  return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

function prepararObservacion(vista, datos, nivelFortaleza) {
  const catalogo = vista.filas.map(fila => {
    const duracion = fila.duracion?.replace(/^Duración\s*:\s*/iu, "") ?? null;
    const bloqueo = fila.accion?.match(/^Disponible a partir del nivel (\d+)$/iu)?.[1];
    return {
      destino: fila.destino,
      duracion,
      segundos: duracionSegundos(duracion),
      oro: entero(fila.oro?.replace(/^Oro\s*:\s*/iu, "")),
      puntos_rapina: entero(fila.puntos?.replace(/^Puntos de rapiña\s*:\s*/iu, "")),
      nivel_necesario: bloqueo ? Number(bloqueo) : null,
      abordaje_disponible: fila.abordar_disponible,
      accion_visible: fila.accion || null
    };
  });
  const deUnaHora = catalogo.filter(mision => mision.segundos === INCURSION_PREDETERMINADA.segundos);
  const candidata = deUnaHora.length === 1 ? deUnaHora[0] : null;
  const aviso = vista.aviso_incursion || vista.texto_sin_tabla;
  const puntos = entero(vista.puntos);
  const verificada = puntos !== null && Boolean(vista.evaluacion);
  let estado = "sin_fila_verificada";
  if (candidata && candidata.nivel_necesario !== null) {
    estado = "bloqueada_por_nivel";
  } else if (candidata?.destino === INCURSION_PREDETERMINADA.destino) {
    const completa = candidata.oro !== null && candidata.puntos_rapina !== null;
    estado = candidata.abordaje_disponible && completa && verificada ? "disponible" : "sin_abordaje_verificado";
  } else if (!catalogo.length) {
    estado = "sin_catalogo_visible";
  }

  const fecha = vista.hora_juego?.match(/^(\d\d)\.(\d\d)\.(\d{4}) (\d{1,2}):(\d\d):(\d\d) (CET|CEST)$/u);
  const observadoEn = fecha
    ? `${fecha[3]}-${fecha[2]}-${fecha[1]}T${fecha[4].padStart(2, "0")}:${fecha[5]}:${fecha[6]}${fecha[7] === "CET" ? "+01:00" : "+02:00"}`
    : new Date().toISOString();
  const filaConfirmada = candidata?.destino === INCURSION_PREDETERMINADA.destino || estado === "bloqueada_por_nivel";

  return {
    ...datos,
    estado: verificada ? "verificada" : "parcial",
    ciudad: vista.ciudad,
    nivel_fortaleza: nivelFortaleza,
    observado_en: observadoEn,
    hora_juego: vista.hora_juego,
    puntos_rapina: puntos,
    tiempo_hasta_evaluacion: vista.evaluacion,
    clasificacion: {
      puesto: entero(vista.ranking_puesto?.replace(/\s*\.\s*$/u, "")),
      puntos_rapina: entero(vista.ranking_puntos),
      proxima_actualizacion: vista.ranking_actualizacion
    },
    tripulacion: {
      brio_sin_bonificacion: entero(vista.brio),
      bonificacion_visible: entero(vista.bonificacion?.replace(/^\+\s*/u, "")),
      bonificacion_activa: vista.bonificacion_activa,
      umbral_puntos: entero(vista.bonificacion_regla?.match(/al menos ([\d. ]+) puntos de rapiña/iu)?.[1]),
      bonificacion_en_umbral: entero(vista.bonificacion_regla?.match(/bonificación de ([\d. ]+) al brío/iu)?.[1]),
      controles_canje: vista.controles_canje
    },
    estado_incursion_visible: aviso,
    catalogo,
    pirateo_predeterminado: {
      ...INCURSION_PREDETERMINADA,
      estado,
      fila: filaConfirmada ? candidata : null,
      instruccion: estado === "disponible"
        ? "En Fortaleza pirata → Misiones de rapiña, pulsa Abordar en la fila Barco-espolón de 1 h."
        : null
    }
  };
}

function accesoFortaleza(enlace, origen, ciudad) {
  if (!enlace) return null;
  const url = new URL(enlace);
  const campos = ["view", "cityId", "position"];
  if (url.origin !== origen || url.pathname !== "/" || url.username || url.password || url.hash ||
      [...url.searchParams].length !== campos.length || !campos.every(campo => url.searchParams.has(campo)) ||
      url.searchParams.get("view") !== "pirateFortress" || url.searchParams.get("cityId") !== ciudad ||
      !/^\d+$/u.test(url.searchParams.get("position") ?? "")) return null;
  return url.href;
}

async function leerPirateria(tab, { cuenta, mundo, servidor, ciudadesPropias }) {
  if (!cuenta?.trim() || !mundo?.trim() || !/^s\d+-[a-z]{2,3}$/u.test(servidor ?? "") ||
      !Array.isArray(ciudadesPropias) || !ciudadesPropias.length || !ciudadesPropias.every(id => /^\d+$/u.test(String(id)))) {
    throw new TypeError("Indica la cuenta, el mundo, el servidor y los IDs de las ciudades propias.");
  }
  const origen = `https://${servidor}.ikariam.gameforge.com`;
  const datos = { cuenta, mundo, servidor, origen };
  const propias = new Set(ciudadesPropias.map(String));
  const origenActual = async () => {
    const actual = await tab.url().catch(() => null);
    return actual ? new URL(actual).origin : null;
  };
  const salida = (estado, ciudad = null) => ({ ...datos, estado, ciudad });
  const inspeccionar = () => tab.playwright.evaluate(inspeccionarFortaleza, { origen, cuenta });
  let ciudad = null;
  try {
    const inicial = await origenActual();
    if (inicial !== origen) return salida(inicial === LOBBY ? "sesion_requerida" : "pestana_incorrecta");
    let vista = await inspeccionar();
    if (vista.estado) return salida(vista.estado);
    ciudad = vista.ciudad;
    if (!propias.has(ciudad.id)) return salida("requiere_ciudad_propia", ciudad);
    const nivel = vista.nivel;

    if (!vista.abierta) {
      if (!vista.enlace) return salida("fortaleza_no_visible", ciudad);
      const enlace = accesoFortaleza(vista.enlace, origen, ciudad.id);
      if (!enlace) return salida("acceso_fortaleza_no_verificado", ciudad);
      await tab.goto(enlace);
      await tab.playwright.locator(TITULO_FORTALEZA).waitFor({ state: "visible", timeout: 6000 });
      vista = await inspeccionar();
      if (vista.estado) return salida(vista.estado, ciudad);
      if (!vista.abierta || vista.ciudad.id !== ciudad.id) return salida("vista_fortaleza_no_verificada", ciudad);
    }
    return prepararObservacion(vista, datos, nivel);
  } catch (error) {
    if (await origenActual() === LOBBY) return salida("sesion_requerida", ciudad);
    return { ...salida("vista_fortaleza_no_verificada", ciudad), error: error instanceof Error ? error.name : "Error" };
  }
}

export { leerPirateria };
