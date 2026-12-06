const PANEL = "#shrineOfOlympus_c";
const SANTUARIO = '#locations a[href*="view=shrineOfOlympus"]';
const VISTA_GENERAL = "js_tabOverview";
const VENERAR = "js_tabWorship";
const ESPERA = { timeout: 6_000 };
const FAVOR_POR_DONACION = 100;
const FAVOR_DONADO_MAXIMO = 1000;
const FAVOR_DONADO_PARA_RENOVAR = FAVOR_DONADO_MAXIMO - FAVOR_POR_DONACION;
const HORAS_DE_BENEVOLENCIA = 72;
const DIOSES = ["Pan", "Dioniso", "Tique", "Pluto", "Tea", "Hefesto"];
const PRIORIDAD_RENOVACION = {
  renovar_a_maximo: 0,
  vencida: 1,
  vence_pronto: 1,
  vigente: 1,
  revisar_contador: 1,
  esperar_descenso: 2,
  revisar_barra: 2
};

function entero(texto) {
  if (!/^(?:\d+|\d{1,3}(?:[.\s]\d{3})+)$/u.test(texto ?? "")) return null;
  const numero = Number(texto.replace(/[.\s]/gu, ""));
  return Number.isSafeInteger(numero) ? numero : null;
}

function leerProgreso(dios) {
  const [puntos, maximo] = (dios.progreso_original ?? "").split("/").map(n => entero(n.trim()));
  return {
    puntos_donados: dios.puntos_donados ?? puntos ?? null,
    maximo_puntos: dios.maximo_puntos ?? maximo ?? null
  };
}

function temporizadorBenevolencia(texto) {
  const valor = (texto ?? "").replace(/^Benevolencia:\s*/iu, "").trim();
  if (!/\d/u.test(valor)) return null;
  const partes = valor.match(/^(?:(\d+)\s*d\s*)?(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?$/iu);
  if (!partes) return null;
  const segundosPorUnidad = [86400, 3600, 60, 1];
  const unidades = partes.slice(1);
  const segundosRestantes = unidades.reduce((total, cantidad, i) =>
    total + Number(cantidad ?? 0) * segundosPorUnidad[i], 0);
  if (!Number.isSafeInteger(segundosRestantes)) return null;
  return {
    remaining_seconds: segundosRestantes,
    precision_seconds: segundosPorUnidad[unidades.findLastIndex(cantidad => cantidad !== undefined)]
  };
}

function fechaDelJuego(texto) {
  const fecha = texto?.match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) (CET|CEST)$/u);
  if (!fecha) return null;
  const [, dia, mes, anio, hora, minutos, segundos, zona] = fecha;
  return anio + "-" + mes + "-" + dia + "T" + hora.padStart(2, "0") + ":" + minutos + ":" + segundos
    + (zona === "CET" ? "+01:00" : "+02:00");
}

function detalleVeneracion(texto, dios) {
  const bendicion = texto.match(/Bendición actual:\s*([+\d.,]+)\s*%/iu)?.[1];
  return {
    dios,
    veneracion_desde: texto.match(/Veneración desde:\s*(.*?)(?=\s+Recursos por bendición:|$)/iu)?.[1] ?? null,
    recursos_por_bendicion: entero(texto.match(/Recursos por bendición:\s*([\d.\s]+)(?=\s+Bendición|$)/iu)?.[1]?.trim()),
    bendicion_actual_pct: bendicion ? Number(bendicion.replace(",", ".")) : null,
    texto_original: texto
  };
}

function estadoRenovacion(progreso, minutos, horasAviso) {
  const { puntos_donados: puntos, maximo_puntos: maximo } = progreso;
  if (!Number.isSafeInteger(puntos) || puntos < 0 || puntos > FAVOR_DONADO_MAXIMO
      || (maximo !== null && maximo !== FAVOR_DONADO_MAXIMO)) {
    return "revisar_barra";
  }
  if (puntos === FAVOR_DONADO_MAXIMO) return "esperar_descenso";
  if (puntos === FAVOR_DONADO_PARA_RENOVAR) return "renovar_a_maximo";
  if (minutos === null) return "revisar_contador";
  if (minutos === 0) return "vencida";
  return minutos <= horasAviso * 60 ? "vence_pronto" : "vigente";
}

function planificarRenovaciones(dioses, asignaciones, favorDisponible, horasAviso = 24) {
  const ciudadesPorDios = new Map();
  for (const { ciudad, dios } of asignaciones) {
    if (!dios) continue;
    if (!ciudadesPorDios.has(dios)) ciudadesPorDios.set(dios, []);
    ciudadesPorDios.get(dios).push(ciudad);
  }

  const renovaciones = dioses
    .filter(({ nombre }) => ciudadesPorDios.has(nombre))
    .map(dios => {
      const contador = temporizadorBenevolencia(dios.benevolencia_original);
      const minutos = contador ? contador.remaining_seconds / 60 : null;
      const progreso = leerProgreso(dios);
      const estado = estadoRenovacion(progreso, minutos, horasAviso);
      const favor = estado === "esperar_descenso" || estado === "revisar_barra" ? 0 : FAVOR_POR_DONACION;
      return {
        dios: dios.nombre,
        ciudades: ciudadesPorDios.get(dios.nombre),
        ...progreso,
        minutos_restantes_aproximados: minutos,
        estado,
        favor_para_renovar: favor,
        donar_disponible: dios.donar_disponible
      };
    })
    .sort((a, b) => PRIORIDAD_RENOVACION[a.estado] - PRIORIDAD_RENOVACION[b.estado]
      || (a.minutos_restantes_aproximados ?? Infinity) - (b.minutos_restantes_aproximados ?? Infinity)
      || b.ciudades.length - a.ciudades.length || a.dios.localeCompare(b.dios, "es"));

  const favorCiclo = renovaciones.reduce((total, fila) => total + fila.favor_para_renovar, 0);
  const estadosEnAviso = ["renovar_a_maximo", "vencida", "vence_pronto"];
  const favorUrgente = renovaciones.filter(fila => estadosEnAviso.includes(fila.estado))
    .reduce((total, fila) => total + fila.favor_para_renovar, 0);
  return {
    horas_benevolencia_por_donacion: HORAS_DE_BENEVOLENCIA,
    horas_aviso: horasAviso,
    favor_para_renovar_ciclo: favorCiclo,
    favor_para_vencimientos_en_aviso: favorUrgente,
    favor_que_falta_para_el_ciclo: Math.max(0, favorCiclo - favorDisponible),
    renovaciones
  };
}

async function seleccionarPestana(tab, id, subirPanel) {
  const elemento = PANEL + " #" + id;
  const activa = tab.playwright.locator(elemento + ".selected");
  if (await activa.isVisible()) return;
  const control = tab.playwright.locator(elemento);
  const pos = await control.evaluate(e => {
    const centro = r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    const elementoSuperior = document.elementFromPoint(...centro(e.getBoundingClientRect()));
    const area = e.closest(".mainContentScroll");
    return {
      accesible: Boolean(elementoSuperior && e.contains(elementoSuperior)),
      puntoPanel: area ? centro(area.getBoundingClientRect()) : null
    };
  });
  if (!pos.accesible && pos.puntoPanel && subirPanel) await subirPanel(pos.puntoPanel);
  await control.click(ESPERA);
  await activa.waitFor({ ...ESPERA, state: "visible" });
}

async function leerSantuario(tab, { cuenta, mundo, servidor, ciudad, ciudadesDetalle = [], horasAviso = 24, subirPanel }) {
  if (!cuenta?.trim() || !mundo?.trim() || !/^s\d+-[a-z]{2,3}$/u.test(servidor ?? "")
      || !/^[1-9]\d*$/u.test(String(ciudad?.id)) || !ciudad?.nombre?.trim()
      || !Array.isArray(ciudadesDetalle) || ciudadesDetalle.some(nombre => typeof nombre !== "string")
      || !Number.isFinite(horasAviso) || horasAviso < 0) {
    throw new TypeError("Indica cuenta, mundo, servidor, ciudad propia y margen de aviso válidos.");
  }

  const origen = "https://" + servidor + ".ikariam.gameforge.com";
  const lobby = "https://lobby.ikariam.gameforge.com";
  const idCiudad = String(ciudad.id);
  const origenActual = async () => {
    const url = await tab.url().catch(() => null);
    return url ? new URL(url).origin : null;
  };
  const verificarContexto = () => tab.playwright.evaluate(() => {
    const visible = e => Boolean(e?.getClientRects().length) && getComputedStyle(e).visibility !== "hidden";
    const perfil = [...document.querySelectorAll('a[href*="view=optionsAccount"]')].find(visible);
    const intendencia = document.querySelector('#locations a[href*="view=townHall"]');
    const santuario = document.querySelector('#locations a[href*="view=shrineOfOlympus"]');
    const selector = [...document.querySelectorAll("#changeCityForm a[title]")].find(e =>
      visible(e) && /^\[\d+:\d+\]/u.test(e.title));
    const enlace = intendencia?.getAttribute("href");
    return {
      cuenta: perfil?.title || perfil?.getAttribute("aria-label") || perfil?.innerText.trim() || null,
      ciudad_id: enlace ? new URL(enlace, location.href).searchParams.get("cityId") : null,
      ciudad: selector?.title.replace(/^\[\d+:\d+\]\s*/u, "").trim() ?? null,
      nivel: [santuario?.title, santuario?.getAttribute("aria-label"), santuario?.parentElement?.innerText]
        .join(" ").match(/Santuario de los Dioses\s*\(\s*(\d+)\s*\)/u)?.[1] ?? null
    };
  });

  const informe = { cuenta, mundo, servidor, ciudad: { id: idCiudad, nombre: ciudad.nombre } };
  const salida = (estado, motivo) => ({ ...informe, estado, motivo });
  let etapa = "identidad";
  try {
    const origenInicial = await origenActual();
    if (origenInicial !== origen) {
      return salida(origenInicial === lobby ? "sesion_requerida" : "pestana_incorrecta");
    }
    let contexto = await verificarContexto();
    if (contexto.cuenta !== cuenta) return salida("identidad_sin_verificar");

    if (contexto.ciudad_id !== idCiudad || contexto.ciudad !== ciudad.nombre) {
      etapa = "ciudad";
      const url = new URL(ciudad.url, origen);
      const rutaValida = url.origin === origen && url.pathname === "/" && !url.username && !url.password
        && !url.hash && url.searchParams.size === 2 && url.searchParams.get("view") === "city"
        && url.searchParams.get("cityId") === idCiudad;
      if (!rutaValida) return salida("requiere_ciudad", "Selecciona la ciudad propia donde está el Santuario.");
      await tab.goto(url.href);
      await tab.playwright.locator(SANTUARIO).waitFor({ ...ESPERA, state: "attached" });
      contexto = await verificarContexto();
      if (contexto.cuenta !== cuenta || contexto.ciudad_id !== idCiudad || contexto.ciudad !== ciudad.nombre) {
        return salida("ciudad_sin_verificar");
      }
    }

    etapa = "apertura";
    const encabezado = tab.playwright.locator(PANEL).getByRole("heading", { name: "Santuario de los Dioses", exact: true });
    const anuncio = tab.playwright.locator("#multiPopup").getByText("Cerrar", { exact: true });
    if (await anuncio.isVisible()) await anuncio.click(ESPERA);
    if (!(await encabezado.isVisible())) {
      const edificio = tab.playwright.locator(SANTUARIO);
      if (await edificio.count() !== 1) return salida("santuario_no_localizado");
      await edificio.click(ESPERA);
      await encabezado.waitFor({ ...ESPERA, state: "visible" });
    }

    etapa = "vista_general";
    await seleccionarPestana(tab, VISTA_GENERAL, subirPanel);
    const resumen = await tab.playwright.evaluate(panel => {
      const raiz = document.querySelector(panel);
      const texto = e => e?.innerText.replace(/\s+/gu, " ").trim() || null;
      const visible = e => Boolean(e?.getClientRects().length) && getComputedStyle(e).visibility !== "hidden";
      const formatoReloj = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} (?:CET|CEST)$/u;
      const esReloj = el => visible(el) && formatoReloj.test(texto(el));
      const principal = document.querySelector("#servertime");
      return {
        reloj: texto(esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj)),
        favor: texto(raiz.querySelector(".favour")),
        dioses: [...raiz.querySelectorAll(".godDescription")].filter(visible).map(fila => {
          const donar = fila.querySelector('input[value="Donar"]');
          const progreso = fila.querySelector(".progressbar");
          return {
            nombre: texto(fila.querySelector("b")),
            benevolencia_original: texto(fila.querySelector(".gracePeriodDiv")),
            bendicion_diaria_original: fila.innerText.split("\n").map(linea => linea.trim())
              .find(linea => /^Bendición (?:diaria|temporal):\s*\d/iu.test(linea)) ?? null,
            progreso_original: visible(progreso) ? texto(progreso) : null,
            vellocinos: [...fila.querySelectorAll(".gracePeriodExtension [title]")].filter(visible).map(e => e.title),
            donar_disponible: visible(donar) && !donar.disabled && donar.getAttribute("aria-disabled") !== "true"
          };
        })
      };
    }, PANEL);
    const favorDisponible = entero(resumen.favor?.replace(/^Favor:\s*/iu, ""));
    const dioses = resumen.dioses.map(dios => {
      const diaria = dios.bendicion_diaria_original;
      return {...dios, ...leerProgreso(dios), temporizador_benevolencia: temporizadorBenevolencia(dios.benevolencia_original),
        temporizador_bendicion_diaria: diaria ? temporizadorBenevolencia(diaria.replace(/^Bendición (?:diaria|temporal):\s*/iu, "")) : null};
    });
    Object.assign(informe, {
      observado_en: fechaDelJuego(resumen.reloj),
      nivel_santuario: entero(contexto.nivel),
      favor_disponible: favorDisponible,
      dioses
    });

    etapa = "venerar";
    await seleccionarPestana(tab, VENERAR, subirPanel);
    await tab.playwright.locator(PANEL + " select.js_citySelect").first().waitFor({ ...ESPERA, state: "attached" });
    const culto = await tab.playwright.evaluate(panel => {
      const raiz = document.querySelector(panel);
      const camposCiudad = [...raiz.querySelectorAll("select.js_citySelect")];
      const asignaciones = camposCiudad.flatMap(campo => {
        const elegida = campo.selectedOptions[0];
        if (!elegida || /^No has elegido ninguna ciudad/iu.test(elegida.textContent.trim())) return [];
        const dios = campo.closest("li")?.querySelector("select.js_godSelect")?.selectedOptions[0];
        return [{
          ciudad: elegida.textContent.trim(),
          dios: !dios || /^No has elegido ninguna deidad/iu.test(dios.textContent.trim()) ? null : dios.textContent.trim(),
          control: campo.parentElement.id
        }];
      });
      const formatoReloj = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} (?:CET|CEST)$/u;
      const esReloj = el => el?.getClientRects().length && formatoReloj.test(el.innerText.trim());
      const principal = document.querySelector("#servertime");
      const reloj = esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj);
      return {
        asignaciones,
        reloj: reloj?.innerText.trim() ?? null,
        favor: raiz.querySelector(".favour")?.innerText.trim() ?? null,
        camposEncontrados: camposCiudad.length > 0 && camposCiudad.length === raiz.querySelectorAll("select.js_godSelect").length
      };
    }, PANEL);
    const asignaciones = culto.asignaciones.map(({ ciudad, dios }) => ({ ciudad, dios }));
    informe.asignaciones = asignaciones;
    informe.venerar_observado_en = fechaDelJuego(culto.reloj);

    etapa = "detalle_ciudad";
    const solicitadas = new Set([ciudad.nombre, ...ciudadesDetalle]);
    informe.detalles_ciudades = [];
    informe.detalles_pendientes = [];
    for (const destino of culto.asignaciones.filter(fila => fila.dios && solicitadas.has(fila.ciudad))) {
      try {
        if (!/^js_worshipCities\d+Container$/u.test(destino.control)) throw new Error("Control de ciudad no verificado");
        const fila = tab.playwright.locator(PANEL + " li").filter({ has: tab.playwright.locator("#" + destino.control) });
        const detalle = fila.locator(".js_toggleBigContent");
        if (!(await detalle.isVisible())) await fila.locator(".js_toggleBig").click(ESPERA);
        await detalle.waitFor({ ...ESPERA, state: "visible" });
        const datos = await tab.playwright.evaluate(({ panel, control }) => {
          const fila = document.querySelector(panel)?.querySelector("#" + control)?.closest("li");
          const formatoReloj = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} (?:CET|CEST)$/u;
          const esReloj = el => el?.getClientRects().length && formatoReloj.test(el.innerText.trim());
          const principal = document.querySelector("#servertime");
          const reloj = esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj);
          return {
            texto: fila?.querySelector(".js_toggleBigContent")?.innerText.replace(/\s+/gu, " ").trim() ?? "",
            reloj: reloj?.innerText.trim() ?? null,
          };
        }, { panel: PANEL, control: destino.control });
        const observadoEn = fechaDelJuego(datos.reloj);
        if (!datos.texto || !observadoEn) throw new Error("Detalle o reloj de ciudad pendiente");
        const contenido = detalleVeneracion(datos.texto, destino.dios);
        const observacion = {ciudad: destino.ciudad, observado_en: observadoEn, ...contenido};
        informe.detalles_ciudades.push(observacion);
        if (destino.ciudad === ciudad.nombre) {
          informe.detalle_ciudad = contenido;
          informe.detalle_observado_en = observacion.observado_en;
        }
      } catch {
        informe.detalles_pendientes.push(destino.ciudad);
      }
    }

    etapa = "validacion";
    const comprobacion = await verificarContexto();
    if (await origenActual() !== origen || comprobacion.cuenta !== cuenta
        || comprobacion.ciudad_id !== idCiudad || comprobacion.ciudad !== ciudad.nombre) {
      return salida("ciudad_sin_verificar");
    }
    const lecturaCompleta = favorDisponible !== null && favorDisponible === entero(culto.favor?.replace(/^Favor:\s*/iu, ""))
      && culto.camposEncontrados && dioses.length === DIOSES.length
      && DIOSES.every(nombre => dioses.filter(dios => dios.nombre === nombre).length === 1)
      && new Set(asignaciones.map(fila => fila.ciudad)).size === asignaciones.length
      && asignaciones.every(fila => !fila.dios || DIOSES.includes(fila.dios));
    return {
      ...informe,
      estado: lecturaCompleta ? "verificada" : "parcial",
      plan: lecturaCompleta ? planificarRenovaciones(dioses, asignaciones, favorDisponible, horasAviso) : null
    };
  } catch (error) {
    if (await origenActual() === lobby) return salida("sesion_requerida", "La pestaña volvió al lobby.");
    const estado = Object.hasOwn(informe, "dioses") ? "parcial" : "vista_no_verificada";
    return { ...salida(estado, error instanceof Error ? error.name : "Error"), etapa };
  }
}

export { leerSantuario, planificarRenovaciones };
