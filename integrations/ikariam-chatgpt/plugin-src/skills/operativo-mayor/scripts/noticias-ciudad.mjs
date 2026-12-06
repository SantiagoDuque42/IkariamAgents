const espacio = /[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/gu;

async function claveNoticia(fila, { cuenta, servidor }) {
  const asunto = fila.asunto.normalize("NFC").replace(espacio, " ").trim();
  const identidadFila = [servidor, cuenta.toLowerCase(), fila.fecha, fila.ciudad_id ?? fila.lugar,
    [...fila.categorias].sort(), asunto];
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(identidadFila)));
  return Array.from(new Uint8Array(hash).slice(0, 10), b => b.toString(16).padStart(2, "0")).join("");
}

function parcelaDeObra(fila) {
  if (!/^¡Tu edificio .+ ha sido (?:construido|ampliado al nivel \d+)!/u.test(fila.asunto)) return null;
  const enlaces = fila.enlaces.filter(enlace => enlace.ciudad_id === fila.ciudad_id
    && enlace.edificio_id && Number.isInteger(enlace.posicion));
  return enlaces.length === 1 ? enlaces[0].posicion : null;
}

function parcelasArchivadas(log) {
  return new Map(log.slice(1).filter(f => /^[\da-f]{20}$/u.test(f[14] ?? '') && Number.isInteger(f[13]))
    .map(f => [f[14], f[13]]));
}

function distinguirParcelas(filas, archivadas = new Map()) {
  const grupos = new Map();
  for (const fila of filas) {
    const base = fila.clave_original ?? fila.clave;
    if (!grupos.has(base)) grupos.set(base, []);
    grupos.get(base).push(fila);
  }
  const pendientes = [];
  const alternativas = new Map();
  for (const [clave, grupo] of grupos) {
    const parcelas = grupo.map(parcelaDeObra);
    if (grupo.length === 1 && (parcelas[0] === null || !archivadas.has(clave))) continue;
    if (parcelas.includes(null) || new Set(parcelas).size !== parcelas.length) {
      pendientes.push(clave);
      continue;
    }
    const primera = archivadas.get(clave) ?? Math.min(...parcelas);
    for (const fila of grupo) {
      const parcela = parcelaDeObra(fila);
      const estable = parcela === primera ? clave : `${clave}-p${parcela}`;
      alternativas.set(fila, { ...fila, clave: estable, clave_original: clave });
    }
  }
  return { filas: filas.map(fila => alternativas.get(fila) ?? fila), pendientes };
}

// Compatible con el objeto Tab del navegador de ChatGPT Work.
async function leerNoticiasCiudad(tab, { cuenta, mundo, servidor, corte, iconosVerificados = {},
  maxPaginas = Infinity, logArchivado = [] }) {
  if (!cuenta?.trim() || !mundo?.trim() || !/^s\d+-[a-z]{2,3}$/u.test(servidor ?? "")) {
    throw new TypeError("Indica la cuenta, el mundo y el código de servidor verificados.");
  }

  if (maxPaginas !== Infinity && (!Number.isInteger(maxPaginas) || maxPaginas < 1)) {
    throw new TypeError("El número máximo de páginas debe ser positivo.");
  }
  const timeoutMs = 8_000;
  const minimoSolapamiento = 3;
  const origen = `https://${servidor}.ikariam.gameforge.com`;
  const identidad = { cuenta, mundo, servidor, origen };
  const pestana = await tab.url();
  const origenActual = pestana ? new URL(pestana).origin : null;
  if (origenActual !== origen) {
    const estado = origenActual === "https://lobby.ikariam.gameforge.com" ? "sesion_requerida" : "pestana_incorrecta";
    return { ...identidad, estado, filas: [], cursor_candidato: null };
  }
  const perfil = tab.playwright.getByRole("link", { name: cuenta, exact: true })
    .and(tab.playwright.locator('a[href*="view=optionsAccount"]'));
  if (await perfil.count() !== 1 || !await perfil.isVisible()) {
    return { ...identidad, estado: "identidad_sin_verificar", filas: [], cursor_candidato: null };
  }

  const asesor = tab.playwright.locator("#advCities #js_GlobalMenu_cities");
  const tabla = tab.playwright.locator("#inboxCity");
  const anterior = corte?.verified_cursor;
  const archivadas = parcelasArchivadas(logArchivado);
  const clavesGuardadas = anterior?.newest_keys;
  const puedeSerIncremental = ["complete", "checked_prefix"].includes(corte?.status)
    && Number.isInteger(corte.counter_seen) && corte.counter_seen >= 0
    && Array.isArray(clavesGuardadas) && clavesGuardadas.length >= minimoSolapamiento
    && clavesGuardadas.every(x => typeof x === "string" && x.length > 0)
    && new Set(clavesGuardadas).size === clavesGuardadas.length;
  const categoriasEsperadas = ["Milicia", "Mercancías", "Producción", "Espionaje", "Diplomacia", "Noticias", "Piratería"];
  async function capturarPagina() {
    const pagina = await tab.playwright.evaluate(() => {
      const panel = document.querySelector("#tab_tradeAdvisor");
      if (!panel || !panel.getClientRects().length) return null;

      const visible = (el) => el.getClientRects().length > 0;
      const texto = (el) => el?.innerText.trim() ?? "";
      const titulo = [...panel.querySelectorAll("h3")].find(el => visible(el) && /^Eventos actuales/u.test(texto(el)));
      const contador = texto(titulo).match(/^Eventos actuales\s*\(([\d\s.]+)\)$/u);
      if (!contador) return null;

      const fecha = /^\d{2}\.\d{2}\.\d{4}\s+\d{1,2}:\d{2}$/u;
      const reloj = /^\d{2}\.\d{2}\.\d{4}\s+\d{1,2}:\d{2}:\d{2}\s+[A-Z]{2,6}$/u;
      const relojPrincipal = document.querySelector("#servertime");
      const esReloj = el => el && visible(el) && reloj.test(texto(el));
      const hora = esReloj(relojPrincipal) ? relojPrincipal : [...document.querySelectorAll("#container a")].find(esReloj);
      const categorias = [...document.querySelectorAll("#filterForm .filterEntry")]
        .filter(el => visible(el) && el.querySelector(".checkbox.checked"))
        .map(el => texto(el.querySelector(".name")));

      function enlace(a) {
        if (!a?.hasAttribute("href")) return {};
        const url = new URL(a.getAttribute("href"), location.href);
        if (url.origin !== location.origin) return {};
        const ciudad = url.searchParams.get("cityId");
        const posicion = url.searchParams.get("position")?.trim();
        const vista = url.searchParams.get("dialog");
        return {
          ciudad_id: /^\d+$/u.test(ciudad ?? "") ? ciudad : null,
          posicion: /^\d+$/u.test(posicion ?? "") ? Number(posicion) : null,
          edificio_id: /^[a-z][a-zA-Z0-9]*$/u.test(vista ?? "") ? vista : null
        };
      }

      const tablaNoticias = document.querySelector("#inboxCity");
      const filasTabla = tablaNoticias && visible(tablaNoticias) ? [...tablaNoticias.rows].filter(visible) : [];
      const ultimo = filasTabla.at(-1);
      const esPie = ultimo?.cells.length === 4 && !fecha.test(texto(ultimo.cells[2]));
      const rango = esPie ? texto(ultimo).match(/(\d+)\s*[-–]\s*(\d+)/u) : null;
      const haySiguiente = esPie && [...ultimo.querySelectorAll("a")].some(el => (
        visible(el) && /^próximos\s+\d+/iu.test(
          el.getAttribute("aria-label")?.trim() || el.getAttribute("title")?.trim() || texto(el)
        )
      ));
      const filas = filasTabla.filter(r => r.cells.length === 4 && fecha.test(texto(r.cells[2])))
        .map(r => {
          const [tipos, lugar, horaEvento, asunto] = r.cells;
          return {
            lugar: texto(lugar),
            ciudad_id: enlace(lugar.querySelector("a")).ciudad_id ?? null,
            fecha: texto(horaEvento),
            categorias: [...tipos.querySelectorAll(".category[title]")].filter(visible).map(el => el.title.trim()),
            asunto: texto(asunto),
            enlaces: [...asunto.querySelectorAll("a")].filter(visible).map(a => ({ texto: texto(a), ...enlace(a) })),
            imagenes: [...asunto.querySelectorAll("img")].filter(visible).map(img => {
              const archivo = img.getAttribute("src")?.split("?")[0].split("/").at(-1);
              return {
                etiqueta: img.getAttribute("alt")?.trim() || img.getAttribute("title")?.trim() || null,
                archivo: /^[a-z0-9_.-]{1,128}\.(?:png|jpe?g|gif|svg|webp)$/iu.test(archivo ?? "") ? archivo : null,
                cantidad_visible: texto(img.closest("li")) || null
              };
            }),
            unidades: [...asunto.querySelectorAll(".armyListItem[title], .fleetListItem[title]")].filter(visible)
              .map(el => ({
                tipo: el.classList.contains("fleetListItem") ? "naval" : "terrestre",
                etiqueta: el.title.trim(),
                cantidad_visible: texto(el)
              }))
          };
        });
      return {
        contador: Number(contador[1].replace(/[^\d]/gu, "")),
        inicio: rango ? Number(rango[1]) : null,
        fin: rango ? Number(rango[2]) : null,
        siguiente: Boolean(haySiguiente),
        hora: texto(hora) || null,
        categorias,
        filas
      };
    });
    if (!pagina) throw Error("La vista de Noticias de la ciudad no está disponible.");
    return {
      ...pagina,
      filas: await Promise.all(pagina.filas.map(async fila => ({ ...fila, clave: await claveNoticia(fila, identidad) })))
    };
  }

  const todasLasCategorias = (pagina) => categoriasEsperadas.every(c => pagina.categorias.includes(c));
  const coincide = (filas, claves) => filas.length >= claves.length && claves.every((c, i) => {
    const fila = filas[i];
    return fila.clave === c || (parcelaDeObra(fila) !== null && `${fila.clave}-p${parcelaDeObra(fila)}` === c);
  });

  async function abrirPrimera(desdeOtraPagina = false) {
    await asesor.click({ timeoutMs });
    await tab.playwright.getByText("Noticias de la ciudad", { exact: true }).waitFor({ state: "visible", timeoutMs });
    await tab.playwright.getByRole("heading", { name: /^Eventos actuales/u }).waitFor({ state: "visible", timeoutMs });
    const esperarRango = () => tabla.getByText(/^\s*1\s*[-–]\s*\d+\s*$/u).waitFor({ state: "visible", timeoutMs });
    if (desdeOtraPagina) await esperarRango();
    let pagina = await capturarPagina();
    if (pagina.contador > 0 && !pagina.filas.length) {
      await tabla.waitFor({ state: "visible", timeoutMs });
      pagina = await capturarPagina();
    }
    if (pagina.inicio === null || pagina.inicio === 1) return pagina;
    await esperarRango();
    return capturarPagina();
  }

  function comprobarPagina(pagina, contador, inicio, ancho) {
    const esperadas = Math.min(ancho, Math.max(0, contador - inicio + 1));
    const finReal = inicio + esperadas - 1;
    const rangoValido = pagina.inicio === inicio && (pagina.fin === inicio + ancho - 1 || pagina.fin === finReal);
    const sinPaginador = pagina.inicio === null && inicio === 1 && contador <= ancho;
    if (pagina.contador !== contador || !todasLasCategorias(pagina)
      || !(rangoValido || sinPaginador) || pagina.filas.length !== esperadas
      || pagina.siguiente !== (finReal < contador)) {
      throw Error(`La página desde ${inicio} no coincide con el contador, las categorías o el rango esperado.`);
    }
  }

  function terminar(estado, primera, paginas, filas, extra = {}) {
    const etiquetas = new Map(Object.entries(iconosVerificados)
      .flatMap(([archivo, etiqueta]) => typeof etiqueta === "string" && etiqueta ? [[archivo, new Set([etiqueta])]] : []));
    for (const fila of [...paginas.flatMap(p => p.filas), ...filas]) {
      for (const { archivo, etiqueta } of fila.imagenes) {
        if (!archivo || !etiqueta) continue;
        if (!etiquetas.has(archivo)) etiquetas.set(archivo, new Set());
        etiquetas.get(archivo).add(etiqueta);
      }
    }
    const iconos_verificados = Object.fromEntries([...etiquetas]
      .filter(([, etiquetas]) => etiquetas.size === 1).map(([archivo, etiquetas]) => [archivo, [...etiquetas][0]]));
    return {
      ...identidad, estado, contador: primera?.contador ?? null, hora_lectura: primera?.hora ?? null,
      categorias: primera?.categorias ?? [],
      paginas: paginas.map(({ inicio, fin, filas }) => ({ inicio, fin, filas: filas.length })),
      filas: filas.map(fila => ({
        ...fila,
        imagenes: fila.imagenes.map(img => ({
          ...img, etiqueta: img.etiqueta ?? (Object.hasOwn(iconos_verificados, img.archivo) ? iconos_verificados[img.archivo] : null)
        }))
      })),
      iconos_verificados, cursor_candidato: null, ...extra
    };
  }

  // Un cambio durante una lectura de varias páginas admite una nueva lectura de cabecera.
  let primera;
  let paginas = [];
  let filasLeidas = [];
  let parcialAnterior;
  function quedarParcial(motivo, clase_error) {
    const actual = { primera, paginas, filasLeidas };
    const mejor = parcialAnterior?.filasLeidas.length > filasLeidas.length ? parcialAnterior : actual;
    return terminar("parcial", mejor.primera, mejor.paginas, mejor.filasLeidas, { motivo, clase_error });
  }
  try {
    for (let intento = 0; intento < 2; intento++) {
      primera = await abrirPrimera();
      paginas = [];
      filasLeidas = [];
      if (!todasLasCategorias(primera)) {
        return terminar("filtros_incompletos", primera, paginas, [], { motivo: "Activa las siete categorías en el Intendente para contrastar el historial general." });
      }
      const contador = primera.contador;
      const ancho = primera.inicio === 1 && primera.fin >= 1 ? primera.fin : primera.filas.length || 1;
      let pagina = primera;
      let nuevasAntesDelCorte = -1;
      try {
        for (let inicio = 1; ; inicio += ancho) {
          comprobarPagina(pagina, contador, inicio, ancho);
          paginas.push(pagina);
          filasLeidas.push(...pagina.filas.map(fila => ({ ...fila, pagina: paginas.length })));
          if (puedeSerIncremental) {
            const clavesDePaso = distinguirParcelas(filasLeidas, archivadas).filas;
            const inicioCorte = clavesDePaso.findIndex(fila => coincide([fila], clavesGuardadas.slice(0, 1)));
            // Old notices can expire while new ones arrive, with no predictable counter change.
            if (inicioCorte >= 0 && coincide(clavesDePaso.slice(inicioCorte), clavesGuardadas)) {
              nuevasAntesDelCorte = inicioCorte;
              break;
            }
          }
          if (!pagina.siguiente || paginas.length === maxPaginas) break;
          await tabla.getByRole("link", { name: /^próximos\s+\d+/iu }).click({ timeoutMs });
          await tabla.getByText(new RegExp(`^\\s*${inicio + ancho}\\s*[-–]\\s*\\d+\\s*$`, "u"))
            .waitFor({ state: "visible", timeoutMs });
          pagina = await capturarPagina();
        }
      } catch (error) {
        // Un contador que se mueve justifica una sola recarga. Un fallo de acceso deja un corte parcial.
        if (intento === 0 && pagina.contador !== contador) {
          parcialAnterior = { primera, paginas, filasLeidas };
          continue;
        }
        throw error;
      }

      let cabecera = primera;
      let sobrevenidas = [];
      if (paginas.length > 1) {
        cabecera = await abrirPrimera(true);
        const diferencia = cabecera.contador - contador;
        const conocidas = cabecera.filas.slice(Math.max(0, diferencia));
        const minimo = Math.min(minimoSolapamiento, primera.filas.length);
        const cabeceraValida = todasLasCategorias(cabecera) && cabecera.inicio === 1 && diferencia >= 0
          && conocidas.length >= minimo && coincide(conocidas, filasLeidas.slice(0, conocidas.length).map(f => f.clave));
        if (!cabeceraValida) {
          if (intento === 0) {
            parcialAnterior = { primera, paginas, filasLeidas };
            continue;
          }
          return quedarParcial("Cambió la cabecera y no se pudo verificar su solapamiento.");
        }
        sobrevenidas = cabecera.filas.slice(0, diferencia).map(fila => ({ ...fila, pagina: null }));
      }

      const { filas: observadas, pendientes } = distinguirParcelas([...sobrevenidas, ...filasLeidas], archivadas);
      if (pendientes.length) {
        return terminar("requiere_conciliacion", cabecera, paginas, observadas, { colisiones: pendientes });
      }
      const incremental = nuevasAntesDelCorte >= 0;
      const prefijo = !incremental && pagina.siguiente;
      const filas = incremental ? observadas.slice(0, sobrevenidas.length + nuevasAntesDelCorte) : observadas;
      return terminar(incremental ? "incremental" : prefijo ? "prefijo_verificado" : "completo", cabecera, paginas, filas, {
        continuidad: incremental ? "solapamiento" : prefijo ? "pendiente" : anterior ? "sin_solapamiento" : "ventana_visible",
        ultima_fila_verificada: observadas.at(-1)?.clave ?? null,
        contador_inicial: contador,
        avisos_durante_lectura: sobrevenidas.length,
        solapamiento: incremental ? clavesGuardadas.length : 0,
        cursor_candidato: {
          newest_keys: observadas.slice(0, 8).map(f => f.clave),
          oldest_key: incremental ? anterior.oldest_key ?? null : observadas.at(-1)?.clave ?? null
        }
      });
    }
  } catch (error) {
    const urlFinal = await tab.url().catch(() => null);
    if (urlFinal && new URL(urlFinal).origin === "https://lobby.ikariam.gameforge.com") {
      const motivo = "La pestaña volvió al lobby de Gameforge. Reabre la cuenta desde el lobby y verifica el mundo.";
      if (!filasLeidas.length && !parcialAnterior?.filasLeidas.length) {
        return { ...identidad, estado: "sesion_requerida", filas: [], cursor_candidato: null, motivo };
      }
      return quedarParcial(motivo, "sesion_requerida");
    }
    return quedarParcial(
      paginas.length || parcialAnterior?.paginas.length
        ? "La lectura se interrumpió tras las páginas indicadas. Conserva las filas obtenidas para conciliación."
        : "No se pudo abrir o verificar la primera página del Intendente.",
      error instanceof Error ? error.name : "Error"
    );
  }
}

export { leerNoticiasCiudad, claveNoticia, distinguirParcelas, parcelaDeObra, parcelasArchivadas };
