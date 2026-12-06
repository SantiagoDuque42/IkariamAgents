const ESPERA = { timeout: 6_000 };
const SELECTOR = "#js_citySelectContainer .dropDownButton";
const OPCIONES = "#dropDown_js_citySelectContainer li.ownCity a";
const EDIFICIO = '#locations a[title^="Taller de invenciones ("][href*="view=workshop"]';
const PANEL = "#workshop_c";
const PESTANAS = [
  { boton: "#js_tabUnits", contenido: "#tabUnits", nombre: "Unidades" },
  { boton: "#js_tabShips", contenido: "#tabShips", nombre: "Barcos" }
];

function entero(valor) {
  const texto = (valor ?? "").trim().replace(/\u2212/gu, "-");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:[.\s]\d{3})+)$/u.test(texto)) return null;
  const cifra = Number(texto.replace(/[.\s]/gu, ""));
  return Number.isSafeInteger(cifra) ? cifra : null;
}

function normalizar(valor) {
  return (valor ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

function fechaJuego(texto) {
  const fecha = texto?.match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{1,2}:\d{2}:\d{2}) (CET|CEST)$/u);
  if (!fecha) return null;
  const [, dia, mes, anio, hora, zona] = fecha;
  return anio + "-" + mes + "-" + dia + "T" + hora.padStart(8, "0") + (zona === "CET" ? "+01:00" : "+02:00");
}

function nombreCiudad(titulo) {
  return titulo.replace(/^\[\d+:\d+\]\s*/u, "").trim();
}

async function desplegarCiudades(tab) {
  const entradas = tab.playwright.locator(OPCIONES);
  if (!(await entradas.first().isVisible())) await tab.playwright.locator(SELECTOR).click(ESPERA);
  await entradas.first().waitFor({ ...ESPERA, state: "visible" });
  return entradas;
}

function interpretarTarjeta(tarjeta) {
  const cambio = tarjeta.efecto?.match(/^(Daño|Armadura|Espacio de carga)\s+([+\-−]?\s*[\d.\s]+?)\s*[⇒→]\s*([+\-−]?\s*[\d.\s]+)$/iu);
  const tipo = cambio ? normalizar(cambio[1]).replace("espacio de ", "") : null;
  const actual = entero(cambio?.[2]);
  const siguiente = entero(cambio?.[3]);
  const nivel = tarjeta.nombre?.match(/\((\d+)\)$/u)?.[1];
  return {
    unidad: tarjeta.unidad, tipo, nombre: tarjeta.nombre, nivel_objetivo: entero(nivel),
    efecto: tarjeta.efecto, bono_actual: actual, bono_siguiente: siguiente,
    incremento: actual !== null && siguiente !== null ? siguiente - actual : null,
    oro: entero(tarjeta.oro), cristal: entero(tarjeta.cristal), duracion: tarjeta.duracion,
    estado: tarjeta.aviso ? "bloqueada" : tarjeta.control ? "control_visible" : "sin_control_visible",
    aviso: tarjeta.aviso
  };
}

async function leerPestana(tab, pestana) {
  const boton = tab.playwright.locator(PANEL + " " + pestana.boton);
  const seleccionado = tab.playwright.locator(PANEL + " " + pestana.boton + ".selected");
  if (!(await seleccionado.isVisible())) {
    await boton.click(ESPERA);
    await seleccionado.waitFor({ ...ESPERA, state: "visible" });
  }
  const contenido = tab.playwright.locator(PANEL + " " + pestana.contenido);
  await contenido.getByRole("heading", { name: pestana.nombre, exact: true }).waitFor({ ...ESPERA, state: "visible" });
  const tarjetas = await contenido.evaluate(raiz => {
    const texto = e => e?.innerText.replace(/\s+/gu, " ").trim() || null;
    const visible = e => Boolean(e?.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
    return [...raiz.querySelectorAll(".units")].filter(visible).flatMap(fila => {
      const unidad = fila.querySelector(".unitDisplay[title]")?.title;
      if (!unidad) return [];
      return [...fila.querySelectorAll(".highlightbox")].filter(visible).map(caja => {
        const descripcion = caja.querySelector(".upgrade_desc");
        const efecto = texto(descripcion?.querySelector("p.smallFont"));
        const titulo = texto(descripcion);
        const advertencia = caja.querySelector("p.actionButton");
        const enlace = caja.querySelector("div.actionButton a");
        return {
          unidad, efecto,
          nombre: titulo?.replace(/^próximo nivel:\s*/iu, "").slice(0, efecto ? -efecto.length : undefined).trim() || null,
          oro: texto(caja.querySelector(".resources .gold")),
          cristal: texto(caja.querySelector(".resources .glass")),
          duracion: texto(caja.querySelector(".resources .time")),
          control: visible(enlace) && enlace.getAttribute("aria-disabled") !== "true",
          aviso: visible(advertencia) ? texto(advertencia) : null
        };
      });
    });
  });
  return tarjetas.map(t => ({ seccion: pestana.nombre, ...interpretarTarjeta(t) }));
}

async function leerTallerCiudad(tab, titulo) {
  const enlace = "a[title=" + JSON.stringify(titulo) + "]";
  const propia = tab.playwright.locator(SELECTOR + ".ownCity").locator(enlace);
  if (!(await propia.isVisible())) {
    await desplegarCiudades(tab);
    await tab.playwright.locator("#dropDown_js_citySelectContainer li.ownCity " + enlace).click(ESPERA);
    await propia.waitFor({ ...ESPERA, state: "visible" });
  }

  const taller = tab.playwright.locator(PANEL).getByRole("heading", { name: "Taller de invenciones", exact: true });
  await tab.playwright.locator("#js_cityLink a").click(ESPERA);
  await taller.waitFor({ ...ESPERA, state: "hidden" });
  const intendencia = tab.playwright.locator("#locations #js_CityPosition0Link");
  await intendencia.waitFor({ ...ESPERA, state: "visible" });
  const ciudad_id = await intendencia.evaluate(a => new URL(a.href, location.href).searchParams.get("cityId"));
  if (!/^\d+$/u.test(ciudad_id ?? "") || !(await propia.isVisible())) {
    throw new Error("La vista no confirma la ciudad propia seleccionada.");
  }
  const ciudad = nombreCiudad(titulo);
  const edificio = tab.playwright.locator(EDIFICIO);
  if (!(await edificio.count())) return { ciudad, ciudad_id, estado: "sin_taller_observado", mejoras: [] };

  const datos = await edificio.evaluate(a => {
    const url = new URL(a.href, location.href);
    return { ciudad_id: url.searchParams.get("cityId"), posicion: url.searchParams.get("position"), titulo: a.title };
  });
  if (datos.ciudad_id !== ciudad_id) throw new Error("El taller visible no coincide con la ciudad.");
  await edificio.click(ESPERA);
  await taller.waitFor({ ...ESPERA, state: "visible" });

  const mejoras = [];
  for (const pestana of PESTANAS) mejoras.push(...await leerPestana(tab, pestana));
  if (!(await propia.isVisible())) throw new Error("La ciudad cambió durante la lectura del taller.");
  const recursos = await tab.playwright.evaluate(() => ({
    cristal: document.querySelector("#js_GlobalMenu_crystal")?.innerText.trim() ?? null,
    oro: document.querySelector("#js_GlobalMenu_gold")?.innerText.trim() ?? null
  }));
  return {
    ciudad, ciudad_id, coordenadas: titulo.match(/^\[(\d+:\d+)\]/u)?.[1] ?? null,
    posicion: entero(datos.posicion), nivel: entero(datos.titulo.match(/\((\d+)\)/u)?.[1]),
    cristal_local: entero(recursos.cristal), oro_mostrado: recursos.oro,
    estado: "leido", mejoras
  };
}

async function leerTalleres(tab, { cuenta, mundo, servidor, ciudades = [] }) {
  if (!cuenta?.trim() || !mundo?.trim() || !/^s\d+-[a-z]{2,3}$/u.test(servidor ?? "") || !Array.isArray(ciudades)) {
    throw new TypeError("Indica la cuenta, el mundo y el servidor verificados.");
  }
  const resultado = { cuenta, mundo, servidor, ciudades: [], errores: [] };
  const origen = "https://" + servidor + ".ikariam.gameforge.com";
  const url = await tab.url();
  const origenVista = url ? new URL(url).origin : null;
  if (origenVista !== origen) {
    const estado = origenVista === "https://lobby.ikariam.gameforge.com" ? "sesion_requerida" : "pestana_incorrecta";
    return { ...resultado, estado };
  }
  const coincideCuenta = () => tab.playwright.evaluate(alias => {
    const enlace = document.querySelector('a[href*="view=optionsAccount"]');
    return Boolean(enlace?.getClientRects().length
      && [enlace.title, enlace.getAttribute("aria-label"), enlace.innerText.trim()].includes(alias));
  }, cuenta);
  if (!(await coincideCuenta())) return { ...resultado, estado: "cuenta_sin_verificar" };

  try {
    const anuncio = tab.playwright.locator("#multiPopup").getByText("Cerrar", { exact: true });
    if (await anuncio.isVisible()) await anuncio.click(ESPERA);
    const entradas = await desplegarCiudades(tab);
    const etiquetas = await entradas.evaluateAll(a => a.map(e => e.title).filter(Boolean));
    await tab.playwright.locator(SELECTOR).click(ESPERA);
    const seleccion = etiquetas.filter(titulo => !ciudades.length || ciudades.includes(nombreCiudad(titulo)));
    for (const ciudad of ciudades) {
      if (!seleccion.some(titulo => nombreCiudad(titulo) === ciudad)) {
        resultado.errores.push({ ciudad, motivo: "Ciudad ausente del selector de ciudades propias." });
      }
    }
    for (const titulo of seleccion) {
      try {
        resultado.ciudades.push(await leerTallerCiudad(tab, titulo));
      } catch (error) {
        resultado.errores.push({ ciudad: nombreCiudad(titulo), motivo: error.message });
      }
    }
    if (!(await coincideCuenta())) return { ...resultado, ciudades: [], estado: "cuenta_sin_verificar" };
    const reloj = await tab.playwright.evaluate(() => {
      const formato = /^\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}:\d{2} (?:CET|CEST)$/u;
      const esReloj = el => el?.getClientRects().length && formato.test(el.innerText.trim());
      const principal = document.querySelector("#servertime");
      const elemento = esReloj(principal) ? principal : [...document.querySelectorAll("#container a")].find(esReloj);
      return elemento?.innerText.trim() ?? null;
    });
    return { ...resultado, observado_en: fechaJuego(reloj), estado: resultado.errores.length ? "parcial" : "leido" };
  } catch (error) {
    resultado.errores.push({ motivo: error.message });
    return { ...resultado, estado: "parcial" };
  }
}

function buscarMejoras(lectura, { unidad, tipo } = {}) {
  const nombre = normalizar(unidad);
  const atributo = normalizar(tipo);
  return lectura.ciudades.flatMap(taller => taller.mejoras
    .filter(m => (!nombre || normalizar(m.unidad) === nombre) && (!atributo || normalizar(m.tipo) === atributo))
    .map(m => ({
      ...m, ciudad: taller.ciudad, nivel_taller: taller.nivel,
      cristal_local: taller.cristal_local,
      cristal_faltante: Number.isSafeInteger(m.cristal) && Number.isSafeInteger(taller.cristal_local)
        ? Math.max(0, m.cristal - taller.cristal_local) : null
    })))
    .sort((a, b) => Number(b.estado === "control_visible") - Number(a.estado === "control_visible")
      || (a.cristal_faltante ?? Infinity) - (b.cristal_faltante ?? Infinity)
      || (a.cristal ?? Infinity) - (b.cristal ?? Infinity)
      || a.ciudad.localeCompare(b.ciudad, "es"));
}

export { leerTalleres, buscarMejoras };
