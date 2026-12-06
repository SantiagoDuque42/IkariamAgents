async function leerMisionesDiarias(tab, { cuenta, mundo, servidor, ciudadesPropias = [], clicEnPunto, arrastrarMapa }) {
  if (!cuenta?.trim() || !mundo?.trim() || !/^s\d+-[a-z]{2,3}$/u.test(servidor ?? "")) {
    throw new TypeError("Indica la cuenta, el mundo y el servidor verificados.");
  }
  const origen = `https://${servidor}.ikariam.gameforge.com`;
  const datos = { cuenta, mundo, servidor, origen };
  const icono = "#worldmap #cityDailyTasks";
  const panel = "#dailyTasks";
  const panelRecompensas = "#dailyTasksRewards";
  const timeoutMs = 6_000;
  const permitidas = new Set(ciudadesPropias.map(String));
  const lobby = "https://lobby.ikariam.gameforge.com";
  const origenActual = async () => {
    const url = await tab.url().catch(() => null);
    return url ? new URL(url).origin : null;
  };
  const salida = (estado, motivo, ciudad) => ({ ...datos, estado, motivo, ciudad: ciudad ?? null, misiones: [] });
  const origenInicial = await origenActual();
  if (origenInicial !== origen) {
    return salida(origenInicial === lobby ? "sesion_requerida" : "pestana_incorrecta");
  }

  const inspeccionar = () => tab.playwright.evaluate(({ icono, panel, panelRecompensas, cuenta }) => {
    const visible = el => Boolean(el?.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
    const perfil = [...document.querySelectorAll('a[href*="view=optionsAccount"]')].filter(visible)
      .filter(a => [a.title, a.getAttribute("aria-label"), a.innerText.trim()].includes(cuenta));
    const enlaceCiudad = document.querySelector("#locations #js_CityPosition0Link[href]");
    const id = enlaceCiudad ? new URL(enlaceCiudad.getAttribute("href"), location.href).searchParams.get("cityId") : null;
    const nombre = [...document.querySelectorAll("#changeCityForm #js_citySelectContainer a[title]")].find(visible)?.title?.trim()
      .replace(/^\[\d+:\d+\]\s*/u, "") ?? null;
    const ventana = document.querySelector(panel);
    const recompensas = visible(document.querySelector(panelRecompensas + " #js_tab_dailyTasksRewards.selected"));
    const boton = document.querySelector(icono);
    const resultado = {
      identidad: perfil.length === 1,
      ciudad: id && /^\d+$/u.test(id) ? { id, nombre } : null,
      abierto: visible(ventana) || recompensas,
      recompensas,
      icono: visible(boton),
      punto: null,
      centro: false,
      arrastre: null
    };
    if (resultado.abierto || !resultado.icono) return resultado;

    const r = boton.getBoundingClientRect();
    const centro = [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    const pertenece = ([x, y]) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const elemento = document.elementFromPoint(x, y);
      return Boolean(elemento && boton.contains(elemento));
    };
    if (r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && pertenece(centro)) {
      return { ...resultado, punto: centro, centro: true };
    }

    const izquierda = Math.max(r.left, 1);
    const derecha = Math.min(r.right, innerWidth - 2);
    const arriba = Math.max(r.top, 1);
    const abajo = Math.min(r.bottom, innerHeight - 2);
    if (derecha > izquierda && abajo > arriba) {
      for (const x of [0.5, 0.18, 0.82, 0.08, 0.92, 0.32, 0.66]) {
        for (const y of [0.5, 0.3, 0.7, 0.12, 0.88]) {
          const punto = [Math.round(izquierda + (derecha - izquierda) * x), Math.round(arriba + (abajo - arriba) * y)];
          if (pertenece(punto)) return { ...resultado, punto };
        }
      }
    }

    const mapa = document.querySelector("#worldmap");
    if (!mapa) return resultado;
    const delta = [
      Math.round(Math.min(innerWidth * 0.62, Math.max(-innerWidth * 0.62, innerWidth * 0.62 - centro[0]))),
      Math.round(Math.min(innerHeight * 0.46, Math.max(-innerHeight * 0.46, innerHeight * 0.59 - centro[1])))
    ];
    if (Math.abs(delta[0]) + Math.abs(delta[1]) < 15) return resultado;

    for (const x of [0.84, 0.74, 0.64, 0.54, 0.44, 0.34, 0.24, 0.16]) {
      for (const y of [0.69, 0.78, 0.59, 0.48, 0.39, 0.82, 0.31, 0.23]) {
        const inicio = [Math.round(innerWidth * x), Math.round(innerHeight * y)];
        const fin = [inicio[0] + delta[0], inicio[1] + delta[1]];
        if (fin[0] < 30 || fin[0] >= innerWidth - 30 || fin[1] < 130 || fin[1] >= innerHeight - 35) continue;
        const elemento = document.elementFromPoint(...inicio);
        if (elemento?.classList.contains("city_background") && mapa.contains(elemento)) {
          return { ...resultado, arrastre: [inicio, fin] };
        }
      }
    }
    return resultado;
  }, { icono, panel, panelRecompensas, cuenta });

  let vista;
  let etapa = "inspeccion";
  try {
    vista = await inspeccionar();
    function comprobarCiudad(lectura) {
      return lectura.identidad && lectura.ciudad && (!permitidas.size || permitidas.has(lectura.ciudad.id));
    }
    if (!vista.identidad) return salida("identidad_sin_verificar");
    if (!comprobarCiudad(vista)) return salida("requiere_ciudad_propia");

    if (!vista.abierto) {
      if (!vista.icono) return salida("icono_no_visible", "Abre la vista de una ciudad propia.", vista.ciudad);
      let mapaDesplazado = false;
      for (let i = 0; !vista.punto && vista.arrastre && arrastrarMapa && i < 2; i++) {
        etapa = "encuadre";
        await arrastrarMapa(...vista.arrastre);
        mapaDesplazado = true;
        vista = await inspeccionar();
        if (!comprobarCiudad(vista)) return salida("requiere_ciudad_propia");
      }
      etapa = "apertura";
      if (vista.punto && clicEnPunto && (mapaDesplazado || !vista.centro)) {
        await clicEnPunto(vista.punto);
      } else if (vista.centro) {
        await tab.playwright.locator(icono).click({ timeoutMs });
      } else {
        return salida("icono_cubierto", "Encuadra el icono de tareas en el mapa de la ciudad.", vista.ciudad);
      }
    }

    etapa = "pestana_tareas";
    if (vista.recompensas) {
      await tab.playwright.locator("#dailyTasksRewards #js_tab_dailyTasks").getByText("Tareas", { exact: true }).click({ timeoutMs });
    }
    await tab.playwright.locator("#dailyTasks #tasksSolvedHeader").waitFor({ state: "visible", timeoutMs });

    etapa = "lectura";
    const lectura = await tab.playwright.evaluate(({ panel }) => {
      const ventana = document.querySelector(panel);
      const visible = el => Boolean(el?.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
      const texto = el => (el?.innerText ?? "").replace(/\s+/gu, " ").trim();
      const cantidad = valor => {
        if (!/^(?:\d+|\d{1,3}(?:[.\s]\d{3})+)$/u.test(valor)) return null;
        const numero = Number(valor.replace(/\s|\./gu, ""));
        return Number.isSafeInteger(numero) ? numero : null;
      };
      const titular = ventana.querySelector("#tasksSolvedHeader");
      const contenedor = titular?.closest(".contentBox01h");
      const formatoReloj = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} [A-Z]{2,6}$/u;
      const esReloj = el => visible(el) && formatoReloj.test(texto(el));
      const principal = document.querySelector("#servertime");
      const fuenteReloj = esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj);
      const reloj = fuenteReloj ? texto(fuenteReloj) : null;
      const contador = texto(titular);
      const cantidades = contador.match(/:\s*(\d+)\s*\/\s*(\d+)$/u);
      let grupo = null;
      const misiones = [];
      for (const fila of (contenedor?.querySelectorAll("tr") ?? [])) {
        if (!visible(fila)) continue;
        const separador = fila.querySelector(".sectionHeader");
        if (visible(separador)) {
          grupo = texto(separador).replace(/Actualizar progreso$/u, "").trim() || null;
          continue;
        }
        const id = fila.id.match(/^task_row_(\d+)$/u)?.[1];
        const nombre = texto(fila.querySelector(".taskName"));
        if (!id || !nombre) continue;
        const progreso = fila.querySelector("#task_amount_" + id);
        const objetivo = fila.querySelector(".left.small.progress.details");
        const gastos = fila.querySelector(".progress.details img[alt]");
        const premio = [...fila.querySelectorAll(".favorWithButton,.favorWithoutButton")].find(visible);
        const etiquetaPremio = texto(premio);
        const puntos = etiquetaPremio.match(/^([\d\s.]+)(?=\s*\D|$)/u)?.[1];
        const cobrar = premio?.querySelector(".collectDailyFavor");
        const reclamable = visible(cobrar) && /\bRecoger\b/iu.test(texto(cobrar));
        const actual = visible(progreso) ? cantidad(texto(progreso)) : null;
        const meta = visible(objetivo) ? cantidad(texto(objetivo)) : null;
        const indicadores = [...fila.querySelectorAll(".noDetails [title], .noDetails img[alt], td:first-child img[alt]")]
          .filter(visible).map(el => el.title || el.getAttribute("alt")).filter(Boolean);
        const reclamado = /\b(?:recogid[oa]|reclamad[oa]|cobrad[oa])\b/iu.test([etiquetaPremio, ...indicadores].join(" "));
        const completadoVisible = /\bcompletad[oa]\b/iu.test(indicadores.join(" "));
        const estado = reclamable ? "cobrable" : reclamado ? "cobrada"
          : completadoVisible || (actual !== null && meta !== null && actual >= meta) ? "completada"
          : actual !== null && meta !== null ? "en_progreso" : "sin_estado_visible";
        misiones.push({
          id, grupo, nombre, progreso: actual, objetivo: meta,
          unidad: visible(gastos) ? gastos.getAttribute("alt") || gastos.title || null : null,
          favor: puntos ? cantidad(puntos.trim()) : null, estado, indicadores
        });
      }
      return {
        titulo: texto(ventana.querySelector("#js_mainBoxHeaderTitle")),
        hora_juego: reloj,
        tiempo_restante: texto(ventana.querySelector("#dailyTasksCountdown")) || null,
        favor_disponible: cantidad(texto(ventana.querySelector("#currentFavor"))),
        contador_original: contador,
        completadas: cantidades ? cantidad(cantidades[1]) : null,
        total: cantidades ? cantidad(cantidades[2]) : null,
        actualizar_progreso_visible: [...ventana.querySelectorAll(".sectionHeader a")].some(
          a => visible(a) && texto(a) === "Actualizar progreso"
        ),
        misiones
      };
    }, { panel });
    const correcta = lectura.titulo === "Tareas diarias" && lectura.total !== null && lectura.total === lectura.misiones.length
      && lectura.completadas !== null && lectura.completadas <= lectura.total
      && new Set(lectura.misiones.map(x => x.id)).size === lectura.misiones.length
      && lectura.misiones.every(mision => mision.grupo && mision.favor !== null)
      && lectura.tiempo_restante && lectura.favor_disponible !== null;
    const cobrables = lectura.misiones.filter(mision => mision.estado === "cobrable");
    const favorCobrable = correcta && cobrables.every(mision => mision.favor !== null)
      ? cobrables.reduce((total, mision) => total + mision.favor, 0) : null;
    const partes = lectura.hora_juego?.match(/^(\d\d)\.(\d\d)\.(\d{4}) (\d{1,2}):(\d\d):(\d\d) (CET|CEST)$/u);
    const fecha = partes
      ? `${partes[3]}-${partes[2]}-${partes[1]}T${partes[4].padStart(2, "0")}:${partes[5]}:${partes[6]}${partes[7] === "CET" ? "+01:00" : "+02:00"}`
      : new Date().toISOString();
    return {
      ...datos, estado: correcta ? "verificada" : "parcial",
      ciudad: vista.ciudad, observado_en: fecha, favor_cobrable: favorCobrable, ...lectura
    };
  } catch (error) {
    if (await origenActual() === lobby) return salida("sesion_requerida", "La pestaña volvió al lobby.");
    return { ...salida("vista_no_verificada", error instanceof Error ? error.name : "Error", vista?.ciudad), etapa };
  }
}

export { leerMisionesDiarias };
