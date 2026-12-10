const ESPERA = { timeout: 6_000 };
const CONSEJERO = "#researchAdvisor_c";
const LISTA = "#js_researchAdvisorCurrResearchesArr";
const ACADEMIA = "#academy_c";
const ASIGNACION = ACADEMIA + " #setScientists";
const CERRAR_ANUNCIO = "#multiPopup";
const SELECTOR_CIUDAD = "#js_citySelectContainer .dropDownButton";
const CIUDADES_PROPIAS = "#dropDown_js_citySelectContainer li.ownCity a";
const EDIFICIO_ACADEMIA = '#locations a[title^="Academia ("][href*="view=academy"]';
const RAMAS = ["Navegación", "Economía", "Ciencia", "Milicia", "Mitología"];

function numero(valor) {
  const texto = String(valor ?? "").trim().replace(/\u2212/u, "-");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:[.\s]\d{3})+)(?:,\d+)?$/u.test(texto)) return null;
  return Number(texto.replace(/[.\s]/gu, "").replace(",", "."));
}

function nombreNormalizado(valor) {
  return String(valor ?? "").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/\(nivel\s+(\d+)\)/giu, "($1)").replace(/\s+/gu, " ").trim().toLowerCase();
}

function fechaDelJuego(valor) {
  const fecha = valor?.match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{1,2}:\d{2}:\d{2}) (CET|CEST)$/u);
  if (!fecha) return null;
  const [, dia, mes, anio, hora, zona] = fecha;
  return anio + "-" + mes + "-" + dia + "T" + hora.padStart(8, "0") + (zona === "CET" ? "+01:00" : "+02:00");
}

function resolverObjetivo(tecnologias, objetivo) {
  const clave = nombreNormalizado(objetivo && typeof objetivo === "object" ? objetivo.id ?? objetivo.nombre : objetivo);
  const opciones = tecnologias.filter(t => nombreNormalizado(t.nombre) === clave || String(t.id) === clave);
  return opciones.length === 1 ? opciones[0] : null;
}

async function abrirConsejero(tab) {
  const lista = tab.playwright.locator(CONSEJERO + " " + LISTA);
  if (!(await lista.isVisible())) await tab.playwright.locator("#js_GlobalMenu_research").click(ESPERA);
  await lista.waitFor({ ...ESPERA, state: "visible" });
}

async function abrirRama(tab, rama) {
  const encabezado = tab.playwright.locator(CONSEJERO).getByText("Area: " + rama, { exact: true });
  if (!(await encabezado.isVisible())) {
    await tab.playwright.locator("#js_researchAdvisorChangeResearchType" + RAMAS.indexOf(rama)).click(ESPERA);
    await encabezado.waitFor({ ...ESPERA, state: "visible" });
  }
}

async function leerRamas(tab) {
  const tecnologias = [];
  for (const rama of RAMAS) {
    await abrirRama(tab, rama);
    const filas = await tab.playwright.locator(CONSEJERO + " " + LISTA).evaluate(lista =>
      [...lista.querySelectorAll("li a")].map(a => ({
        id: new URL(a.href, location.href).searchParams.get("researchId"),
        nombre: a.innerText.trim(),
        investigada: a.parentElement.classList.contains("explored"),
        disponible: a.parentElement.classList.contains("explorable")
      }))
    );
    for (const fila of filas) {
      if (fila.nombre && /^\d+$/u.test(fila.id ?? "")) tecnologias.push({ rama, ...fila });
    }
  }
  return tecnologias;
}

async function leerTecnologia(tab, tecnologia) {
  await abrirRama(tab, tecnologia.rama);
  const lista = tab.playwright.locator(CONSEJERO + " " + LISTA);
  const enlace = lista.getByRole("link", { name: tecnologia.nombre, exact: true });
  const seleccionada = lista.locator("li.selected").getByRole("link", { name: tecnologia.nombre, exact: true });
  if (!(await seleccionada.isVisible())) {
    await enlace.click(ESPERA);
    await seleccionada.waitFor({ ...ESPERA, state: "visible" });
  }
  const detalle = await tab.playwright.locator(CONSEJERO).evaluate(panel => {
    const texto = selector => panel.querySelector(selector)?.innerText.trim() ?? null;
    const listaReq = panel.querySelector("#js_researchAdvisorCurrResearchPrecondArr");
    return {
      titulo: texto("#js_researchAdvisorCurrResearchName"),
      coste: texto("#js_researchAdvisorCurrResearchCosts"),
      descripcion: texto("#js_researchAdvisorCurrResearchDesc"),
      disponible_en: texto("#js_researchAdvisorCurrResearchTimeNeeded"),
      prerrequisitos: listaReq ? [...listaReq.querySelectorAll("li")].flatMap(fila => {
        const nombre = fila.innerText.trim();
        if (!nombre) return [];
        const enlace = fila.querySelector("a[href]");
        return [{
          id: enlace ? new URL(enlace.href, location.href).searchParams.get("researchId") : null,
          nombre,
          cumplido: Boolean(fila.querySelector(".arrow_ok"))
        }];
      }) : null
    };
  });
  if (nombreNormalizado(detalle.titulo) !== nombreNormalizado(tecnologia.nombre)) {
    throw new Error("La ficha seleccionada no coincide con la tecnología.");
  }
  return { ...detalle, puntos: numero(detalle.coste) };
}

async function leerSaldos(tab) {
  return tab.playwright.locator(CONSEJERO).evaluate(panel => {
    const texto = selector => panel.querySelector(selector)?.innerText.trim() ?? null;
    const formatoReloj = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} (?:CET|CEST)$/u;
    const esReloj = el => el?.getClientRects().length && formatoReloj.test(el.innerText.trim());
    const principal = document.querySelector("#servertime");
    const reloj = (esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj))?.innerText.trim();
    return {
      reloj: reloj ?? null,
      puntos: texto("#js_researchAdvisorPoints"),
      ritmo: texto("#js_researchAdvisorTime"),
      investigadores: texto("#js_researchAdvisorScientists")
    };
  });
}

async function abrirSelectorCiudades(tab) {
  const entradas = tab.playwright.locator(CIUDADES_PROPIAS);
  if (!(await entradas.first().isVisible())) await tab.playwright.locator(SELECTOR_CIUDAD).click(ESPERA);
  await entradas.first().waitFor({ ...ESPERA, state: "visible" });
  return entradas;
}

async function leerFinanzas(tab) {
  const panel = tab.playwright.locator("#finances_c");
  if (!(await panel.getByText("Balances", { exact: true }).isVisible())) {
    await tab.playwright.locator("#js_GlobalMenu_gold").click(ESPERA);
  }
  await panel.getByText("Balances", { exact: true }).waitFor({ ...ESPERA, state: "visible" });
  const datos = await panel.evaluate(raiz => {
    const tablas = [...raiz.querySelectorAll("table")];
    const celdas = fila => Array.from(fila?.cells ?? [], c => c.innerText.trim());
    const ciudades = tablas.find(t => celdas(t.rows[0]).includes("Investigadores"));
    const total = tablas.find(t => celdas(t.rows[0]).includes("Total"));
    return {
      ciudades: ciudades ? Array.from(ciudades.rows).slice(1).map(celdas) : [],
      saldo: total ? celdas(total.rows[total.rows.length - 1]).at(-1) : null
    };
  });
  return {
    saldo_oro_hora: numero(datos.saldo),
    ciudades: datos.ciudades.map(([nombre, ingresos, investigadores]) => ({
      nombre, ingresos_hora: numero(ingresos), investigadores_oro_hora: numero(investigadores)
    }))
  };
}

async function leerAcademia(tab, etiqueta, finanzas) {
  const enlace = "a[title=" + JSON.stringify(etiqueta) + "]";
  const ciudadActiva = tab.playwright.locator(SELECTOR_CIUDAD + ".ownCity")
    .locator(enlace);
  if (!(await ciudadActiva.isVisible())) {
    await abrirSelectorCiudades(tab);
    await tab.playwright.locator("#dropDown_js_citySelectContainer li.ownCity " + enlace).click(ESPERA);
    await ciudadActiva.waitFor({ ...ESPERA, state: "visible" });
  }
  await tab.playwright.locator("#js_cityLink a").click(ESPERA);
  await tab.playwright.locator(ASIGNACION).waitFor({ ...ESPERA, state: "hidden" });
  await tab.playwright.locator("#locations #js_CityPosition0Link").waitFor({ ...ESPERA, state: "visible" });
  const ciudad = etiqueta.replace(/^\[\d+:\d+\]\s*/u, "").trim();
  const edificio = tab.playwright.locator(EDIFICIO_ACADEMIA);
  if (await edificio.count() === 0) return { ciudad, estado: "sin_academia_observada" };
  const datosEdificio = await edificio.evaluate(a => ({
    titulo: a.title, ciudad_id: new URL(a.href, location.href).searchParams.get("cityId")
  }));
  const nivel = numero(datosEdificio.titulo.match(/\((\d+)\)/u)?.[1]);
  await edificio.click(ESPERA);
  await tab.playwright.locator(ASIGNACION).waitFor({ ...ESPERA, state: "visible" });
  if (!(await ciudadActiva.isVisible())) throw new Error("Cambió la ciudad durante la lectura.");
  const vista = await tab.playwright.locator(ACADEMIA).evaluate(panel => {
    const texto = selector => panel.querySelector(selector)?.innerText.trim() ?? null;
    const oferta = panel.querySelector("#accelerateResearch");
    const boton = oferta?.querySelector('input[value="Realizar experimento"]');
    return {
      investigadores: texto("#valueWorkers"),
      ciudadanos: texto("#valueCitizens"),
      ritmo: texto("#valueResearch"),
      ingresos: texto("#valueWorkCosts"),
      plazas: panel.querySelector("#setScientists #sliderbg")?.title ?? null,
      cristal: document.querySelector("#js_GlobalMenu_crystal")?.innerText.trim() ?? null,
      experimento: oferta?.innerText.replace(/\s+/gu, " ").trim() ?? null,
      pergamino: oferta?.querySelector(".discounted-cost")?.innerText.trim() ?? null,
      boton: Boolean(boton && !boton.disabled && boton.getClientRects().length)
    };
  });
  const puntos = numero(vista.experimento?.match(/crear\s+([\d.\s]+?)\s+puntos de investigación/iu)?.[1]);
  const coste = numero(vista.experimento?.match(/necesitan\s+([\d.\s]+?)\s+piezas de cristal/iu)?.[1]);
  const investigadores = numero(vista.investigadores);
  const ciudadanos = numero(vista.ciudadanos);
  const plazas = numero(vista.plazas);
  const ritmo = numero(vista.ritmo);
  const datosOro = finanzas?.ciudades.find(fila => fila.nombre === ciudad);
  const costeMarginal = ciudadanos > 0 && investigadores > 0 && Number.isFinite(datosOro?.ingresos_hora)
    && Number.isFinite(datosOro?.investigadores_oro_hora)
    ? datosOro.ingresos_hora / ciudadanos + Math.abs(datosOro.investigadores_oro_hora) / investigadores : null;
  return {
    ciudad, ciudad_id: datosEdificio.ciudad_id, nivel, investigadores,
    ciudadanos_libres: ciudadanos, capacidad: plazas, puntos_hora: ritmo,
    plazas_libres: [plazas, investigadores, ciudadanos].every(Number.isSafeInteger)
      ? Math.max(0, Math.min(plazas - investigadores, ciudadanos)) : null,
    puntos_hora_por_investigador_est: investigadores > 0 && ritmo !== null ? ritmo / investigadores : null,
    oro_neto_hora: numero(vista.ingresos),
    oro_hora_por_alta_est: costeMarginal,
    cristal_local: numero(vista.cristal),
    experimento: vista.experimento ? {
      puntos, coste_cristal: coste, disponible_en_interfaz: vista.boton,
      descanso_mostrado: vista.experimento.match(/necesitarán de\s+(.+?)\s+para ordenar/iu)?.[1] ?? null,
      coste_con_pergamino: numero(vista.pergamino), texto: vista.experimento
    } : null,
    estado: investigadores !== null && plazas !== null && nivel !== null ? "leida" : "parcial"
  };
}

async function leerAcademias(tab, ciudades) {
  const errores = [];
  let finanzas = null;
  try {
    finanzas = await leerFinanzas(tab);
  } catch (error) {
    errores.push({ etapa: "balances", motivo: error.message });
  }
  const entradas = await abrirSelectorCiudades(tab);
  const etiquetas = await entradas.evaluateAll(enlaces => enlaces.map(a => a.title).filter(Boolean));
  await tab.playwright.locator(SELECTOR_CIUDAD).click(ESPERA);
  const academias = [];
  for (const etiqueta of etiquetas) {
    const ciudad = etiqueta.replace(/^\[\d+:\d+\]\s*/u, "").trim();
    if (ciudades.length && !ciudades.includes(ciudad)) continue;
    try {
      academias.push(await leerAcademia(tab, etiqueta, finanzas));
    } catch (error) {
      errores.push({ etapa: "academia", ciudad, motivo: error.message });
    }
  }
  for (const ciudad of ciudades) {
    if (!etiquetas.some(e => e.replace(/^\[\d+:\d+\]\s*/u, "").trim() === ciudad)) {
      errores.push({ etapa: "academia", ciudad, motivo: "No aparece en el selector de ciudades propias." });
    }
  }
  return { academias, errores, saldo_oro_hora: finanzas?.saldo_oro_hora ?? null };
}

async function leerInvestigacion(tab, { cuenta, mundo, servidor, objetivos = [], ciudades = [], incluirAcademias = true }) {
  if (!cuenta?.trim() || !mundo?.trim() || !/^s\d+-[a-z]{2,3}$/u.test(servidor ?? "")
      || !Array.isArray(objetivos) || !Array.isArray(ciudades)) {
    throw new TypeError("Indica la cuenta, el mundo y el servidor verificados, con listas de objetivos y ciudades.");
  }
  const origen = "https://" + servidor + ".ikariam.gameforge.com";
  const salida = { cuenta, mundo, servidor, tecnologias: [], objetivos: [], academias: [], errores: [] };
  const origenVista = await tab.url();
  const origenInicial = origenVista ? new URL(origenVista).origin : null;
  if (origenInicial !== origen) {
    const estado = origenInicial === "https://lobby.ikariam.gameforge.com" ? "sesion_requerida" : "pestana_incorrecta";
    return { ...salida, estado };
  }
  const verificarCuenta = () => tab.playwright.evaluate(nombre => {
    const a = document.querySelector('a[href*="view=optionsAccount"]');
    return Boolean(a?.getClientRects().length && [a.title, a.getAttribute("aria-label"), a.innerText.trim()].includes(nombre));
  }, cuenta);
  if (!(await verificarCuenta())) return { ...salida, estado: "cuenta_sin_verificar" };

  const anuncio = tab.playwright.locator(CERRAR_ANUNCIO).getByText("Cerrar", { exact: true });
  if (await anuncio.isVisible()) await anuncio.click(ESPERA);
  if (incluirAcademias) {
    try {
      const vistas = await leerAcademias(tab, ciudades);
      Object.assign(salida, vistas);
    } catch (error) {
      salida.errores.push({ etapa: "academias", motivo: error.message });
    }
  }

  try {
    await abrirConsejero(tab);
    salida.tecnologias = await leerRamas(tab);
    salida.objetivos = objetivos.length ? objetivos : RAMAS.map(rama =>
      salida.tecnologias.find(t => t.rama === rama && !t.investigada)?.id).filter(Boolean);
    const porId = new Map(salida.tecnologias.map(t => [t.id, t]));
    const revisadas = new Set();
    const pendientes = salida.objetivos.map(obj => resolverObjetivo(salida.tecnologias, obj)).filter(Boolean);
    for (const tecnologia of pendientes) {
      if (tecnologia.investigada || revisadas.has(tecnologia.id)) continue;
      revisadas.add(tecnologia.id);
      try {
        Object.assign(tecnologia, await leerTecnologia(tab, tecnologia));
        for (const req of tecnologia.prerrequisitos ?? []) {
          const previa = porId.get(req.id);
          if (!req.cumplido && previa && !previa.investigada) pendientes.push(previa);
        }
      } catch (error) {
        salida.errores.push({ etapa: "tecnologia", tecnologia: tecnologia.nombre, motivo: error.message });
      }
    }
    const origenFinal = await tab.url();
    if (!origenFinal || new URL(origenFinal).origin !== origen || !(await verificarCuenta())) {
      return { cuenta, mundo, servidor, estado: "cuenta_sin_verificar", tecnologias: [], academias: [] };
    }
    const saldo = await leerSaldos(tab);
    const puntos = numero(saldo.puntos);
    const ritmo = numero(saldo.ritmo);
    return {
      ...salida, observado_en: fechaDelJuego(saldo.reloj), horario_original: saldo.reloj,
      puntos_disponibles: puntos, puntos_hora: ritmo,
      investigadores: numero(saldo.investigadores),
      estado: puntos !== null && ritmo !== null && !salida.errores.length ? "leida" : "parcial"
    };
  } catch (error) {
    salida.errores.push({ etapa: "consejero", motivo: error.message });
    return { ...salida, estado: "parcial" };
  }
}

function ordenarPrerrequisitos(tecnologias, metas) {
  const porId = new Map(tecnologias.map(t => [String(t.id), t]));
  const vistas = new Set();
  const enCurso = new Set();
  const pendientes = [];
  const faltantes = new Set();

  function visitar(tecnologia) {
    const id = String(tecnologia.id);
    if (tecnologia.investigada || vistas.has(id)) return;
    if (enCurso.has(id)) {
      faltantes.add("Dependencia circular en " + tecnologia.nombre);
      return;
    }
    enCurso.add(id);
    if (!Array.isArray(tecnologia.prerrequisitos)) faltantes.add("Prerrequisitos de " + tecnologia.nombre);
    for (const req of tecnologia.prerrequisitos ?? []) {
      if (req.cumplido) continue;
      const previa = porId.get(String(req.id));
      if (previa) visitar(previa);
      else faltantes.add("Prerrequisito " + req.nombre);
    }
    enCurso.delete(id);
    vistas.add(id);
    if (!Number.isSafeInteger(tecnologia.puntos) || tecnologia.puntos < 0) {
      faltantes.add("Coste en puntos de " + tecnologia.nombre);
    }
    pendientes.push(tecnologia);
  }

  for (const meta of metas) visitar(meta);
  return { pendientes, faltantes: [...faltantes] };
}

function minutosHasta(puntos, ritmo) {
  if (puntos <= 0) return 0;
  return ritmo > 0 ? Math.ceil(60 * puntos / ritmo) : null;
}

function refuerzoInvestigadores(academias, oroMaximo) {
  const elegibles = academias.filter(a => a.plazas_libres > 0 && a.puntos_hora_por_investigador_est > 0 && a.oro_hora_por_alta_est > 0);
  // Las tasas son estimaciones a partir de la dotación observada. Priorizamos rendimiento por oro.
  elegibles.sort((a, b) => b.puntos_hora_por_investigador_est / b.oro_hora_por_alta_est
    - a.puntos_hora_por_investigador_est / a.oro_hora_por_alta_est);
  const altas = [];
  let oro = 0;
  let ritmo = 0;
  for (const academia of elegibles) {
    const cantidad = Math.min(academia.plazas_libres, Math.floor((oroMaximo - oro) / academia.oro_hora_por_alta_est));
    if (cantidad <= 0) continue;
    altas.push({ ciudad: academia.ciudad, altas: cantidad, total: academia.investigadores + cantidad });
    oro += cantidad * academia.oro_hora_por_alta_est;
    ritmo += cantidad * academia.puntos_hora_por_investigador_est;
  }
  return { altas, oro, ritmo };
}

function escenariosRuta(lectura, faltan, oroMaximo, cristalMaximo) {
  const academias = (lectura.academias ?? []).filter(a => a.estado === "leida");
  const refuerzo = refuerzoInvestigadores(academias, oroMaximo);
  const escenarios = [];
  function registrar(tipo, altas, experimento) {
    const producido = altas?.ritmo ?? 0;
    const gastoOro = altas?.oro ?? 0;
    const ritmo = lectura.puntos_hora + producido;
    const eta = minutosHasta(Math.max(0, faltan - (experimento?.puntos ?? 0)), ritmo);
    escenarios.push({
      tipo, minutos: eta, puntos_hora: ritmo, oro_extra_hora_est: gastoOro,
      oro_extra_total_est: eta !== null ? gastoOro * eta / 60 : null,
      saldo_oro_hora_est: Number.isFinite(lectura.saldo_oro_hora) ? lectura.saldo_oro_hora - gastoOro : null,
      asignaciones: altas?.altas ?? [], experimento, cristal: experimento?.coste_cristal ?? 0
    });
  }
  registrar("ritmo_actual", null, null);
  if (faltan > 0 && refuerzo.altas.length) registrar("añadir_investigadores", refuerzo, null);
  for (const academia of academias) {
    const exp = academia.experimento;
    if (!(faltan > 0 && exp?.disponible_en_interfaz && exp.puntos > 0 && exp.coste_cristal > 0
        && exp.coste_cristal <= Math.min(cristalMaximo, academia.cristal_local ?? 0))) continue;
    const oferta = { ciudad: academia.ciudad, puntos: exp.puntos, coste_cristal: exp.coste_cristal };
    registrar("un_experimento", null, oferta);
    if (refuerzo.altas.length && exp.puntos < faltan) registrar("investigadores_y_experimento", refuerzo, oferta);
  }
  const base = escenarios[0].minutos;
  return escenarios.sort((a, b) => (a.minutos ?? Infinity) - (b.minutos ?? Infinity)
    || a.cristal - b.cristal || a.oro_extra_hora_est - b.oro_extra_hora_est)
    .map(e => ({ ...e, minutos_ahorrados: base !== null && e.minutos !== null ? base - e.minutos : null }));
}

function planificarInvestigacion(lectura, { objetivos = lectura.objetivos ?? [], maxOroHora = Infinity, maxCristal = Infinity } = {}) {
  if (!Array.isArray(objetivos) || typeof maxOroHora !== "number" || typeof maxCristal !== "number"
      || !(maxOroHora >= 0) || !(maxCristal >= 0)) {
    throw new TypeError("Indica objetivos y límites de oro por hora y cristal válidos.");
  }
  const tecnologias = lectura.tecnologias ?? [];
  function ruta(lista) {
    const metas = lista.map(obj => resolverObjetivo(tecnologias, obj));
    const { pendientes, faltantes } = ordenarPrerrequisitos(tecnologias, metas.filter(Boolean));
    for (const [i, meta] of metas.entries()) {
      if (!meta) faltantes.push("Objetivo sin identificar en el árbol: " + String(lista[i]));
    }
    if (!Number.isFinite(lectura.puntos_disponibles)) faltantes.push("Puntos disponibles");
    if (!Number.isFinite(lectura.puntos_hora)) faltantes.push("Puntos por hora");
    let acumulado = 0;
    const pasos = pendientes.map(t => {
      acumulado = acumulado !== null && Number.isSafeInteger(t.puntos) ? acumulado + t.puntos : null;
      return {
        id: t.id, nombre: t.nombre, rama: t.rama, puntos: t.puntos ?? null,
        puntos_acumulados: faltantes.length ? null : acumulado,
        minutos_ritmo_actual: faltantes.length ? null
          : minutosHasta(acumulado - lectura.puntos_disponibles, lectura.puntos_hora)
      };
    });
    const faltan = faltantes.length ? null : Math.max(0, acumulado - lectura.puntos_disponibles);
    return {
      objetivos: lista.map((obj, i) => metas[i]?.nombre ?? obj),
      pasos, datos_pendientes: faltantes, puntos_totales: faltantes.length ? null : acumulado, puntos_que_faltan: faltan,
      escenarios: faltan === null ? [] : escenariosRuta(lectura, faltan, maxOroHora, maxCristal)
    };
  }
  return {
    observado_en: lectura.observado_en ?? null,
    rutas: objetivos.map(obj => ruta([obj])),
    ruta_conjunta: objetivos.length > 1 ? ruta(objetivos) : null
  };
}

export { leerInvestigacion, planificarInvestigacion };
