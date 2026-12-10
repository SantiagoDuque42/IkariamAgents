/**
 * DIPLOMAT · Lectura de la Embajada de la capital y de sus vistas de consulta.
 * La selección de la capital parte de la ficha vigente de MAYOR.
 */
const ESPERA_MS = 12_000;
const SELECTOR_CIUDAD = '#js_citySelectContainer a';
const CIUDADES_PROPIAS = '#dropDown_js_citySelectContainer li.ownCity[selectvalue]';
const LIMITE_NOTA = 16_000;
const VISTAS = [
  ['alianza', /^(?:mi alianza|alianza|informacion (?:de|sobre) (?:la|mi) alianza|datos de (?:la|mi) alianza|pagina (?:interna|externa|de alianza|de la alianza)(?: de la alianza)?)$/],
  ['miembros', /^(?:miembros(?: de (?:la|mi) alianza)?|lista de miembros(?: de la alianza)?|ver (?:los )?miembros)$/],
  ['cargos', /^(?:cargos(?: de la alianza)?|puestos(?: de la alianza)?|jerarquia(?: de la alianza)?|rangos(?: de la alianza)?)$/],
  ['alianzas', /^(?:buscar (?:una )?alianzas?|busqueda de alianzas|ver alianzas|lista de alianzas|clasificacion de alianzas)$/],
  ['relaciones', /^(?:relaciones diplomaticas|relaciones (?:de|entre) alianzas|acuerdos diplomaticos|diplomacia)$/],
  ['tratados', /^(?:tratados(?: (?:activos|vigentes|actuales|culturales|comerciales|de paz))?|permisos de guarnicion|acuerdos (?:vigentes|comerciales))$/],
  ['puntos', /^(?:puntos (?:de )?diplomacia|puntos diplomaticos|resumen de puntos diplomaticos)$/],
];
const GESTION = /^(?:transferir|traspasar|ceder|donar|fundar|crear|solicitar|invitar|enviar|aceptar|rechazar|cancelar|disolver|abandonar|dejar|editar|modificar|administrar|gestionar|asignar|retirar|expulsar|dimitir|mejorar|ampliar|renunciar|ingresar|unirse|aplicar|proponer|ofrecer)\b/;
const CONTROL_EMBAJADA = /^(?:embajada|embassy)(?:\s*[:–—-]?\s*(?:\(?nivel\s*)?\d+\)?)?$/i;

const texto = (value) => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
const clave = (value) => texto(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
const etiqueta = (value) => texto(value).slice(0, 120);
const fecha = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));

export function clasificarOpcionEmbajada(nombre) {
  const normal = clave(nombre);
  if (GESTION.test(normal)) return { kind: 'gestion', section: null };
  const vista = VISTAS.find(([, pattern]) => pattern.test(normal));
  return vista ? { kind: 'consulta', section: vista[0] } : { kind: 'pendiente', section: null };
}

function identidadEmbajada(cuenta) {
  const { account_id, world, jugador, capital } = cuenta ?? {};
  const servidor = URL.canParse(cuenta?.servidor) ? new URL(cuenta.servidor).origin : '';
  const match = servidor.match(/^https:\/\/(s\d+-[a-z0-9]+)\.ikariam\.gameforge\.com$/);
  if (!match || match[1] !== world || !etiqueta(account_id) || !etiqueta(jugador)
    || !/^\d+$/.test(capital?.id ?? '') || !etiqueta(capital?.nombre)) {
    throw new Error('Indica la cuenta, el mundo y la capital registrada por MAYOR');
  }
  return { account_id, world, servidor, jugador, capital: { id: String(capital.id), nombre: capital.nombre } };
}

async function verificarVista(vista, esperado, capital = false) {
  const activo = await vista.leerContexto();
  if (activo.servidor !== esperado.servidor || texto(activo.jugador) !== esperado.jugador
    || !activo.propias?.some((id) => String(id) === esperado.capital.id)) {
    throw new Error('La Embajada no corresponde a la cuenta y el mundo registrados');
  }
  if (capital && String(activo.ciudadId) !== esperado.capital.id) {
    throw new Error('La ciudad visible no es la capital registrada');
  }
  return activo;
}

function normalizarPanel(panel, nombre, observedAt) {
  if (!panel) throw new Error('Vista sin contenido comprobado');
  const fields = (panel.fields ?? []).flatMap(({ label, value }) =>
    etiqueta(label) && texto(value) ? [{ label: etiqueta(label), value: texto(value).slice(0, 200) }] : []);
  const tables = (panel.tables ?? []).flatMap(({ title, rows }) => {
    const visible = rows.map((row) => row.map((cell) => texto(cell).slice(0, 120))).filter((row) => row.some(Boolean));
    return visible.length ? [{ title: etiqueta(title), rows: visible }] : [];
  });
  const lines = [...new Set((panel.lines ?? []).map((line) => texto(line).slice(0, 240)).filter(Boolean))];
  if (!fields.length && !tables.length && !lines.length) throw new Error('Vista sin datos visibles');
  return { label: nombre, observed_at: observedAt, fields, tables, lines };
}

export function prepararRegistroEmbajada(lectura, revision) {
  const content = JSON.stringify(lectura);
  if (content.length > LIMITE_NOTA) throw new Error('La lectura de Embajada supera el límite de la nota privada');
  return {
    account_id: lectura.account_id, entry_id: 'ops-diplomat-embassy-v1', kind: 'note', expected_revision: revision,
    data: { title: 'DIPLOMAT · Embajada de ' + lectura.city_name, content, status: 'done',
      observed_at: lectura.observed_at, source: lectura.source },
  };
}

export async function leerEmbajada(vista, { cuenta, previa, revision = 0, registrar } = {}) {
  const identidad = identidadEmbajada(cuenta);
  const activo = await verificarVista(vista, identidad);
  if (String(activo.ciudadId) !== identidad.capital.id) await vista.seleccionarCiudad(identidad.capital.id);
  await verificarVista(vista, identidad, true);
  await vista.abrirEmbajada();
  await verificarVista(vista, identidad, true);

  const menu = await vista.leerMenu();
  if (!Array.isArray(menu) || !menu.length) throw new Error('No se pudo identificar el menú visible de la Embajada');
  const options = [...new Map(menu.flatMap((item) => {
    const label = etiqueta(item?.label);
    return label ? [[label, { label, ...clasificarOpcionEmbajada(label), enabled: item.enabled !== false }]] : [];
  })).values()];
  if (!options.length) throw new Error('El menú de la Embajada carece de etiquetas legibles');
  const observed_at = new Date().toISOString();
  const validPrevious = previa?.account_id === identidad.account_id && previa.world === identidad.world
    && previa.city_id === identidad.capital.id && fecha(previa.observed_at);
  if (validPrevious && Date.parse(previa.observed_at) > Date.parse(observed_at)) {
    throw new Error('El registro de la Embajada ya contiene una observación posterior');
  }
  const sections = new Map((validPrevious ? previa.sections ?? [] : []).map((panel) => [panel.label, panel]));
  const issues = [];

  async function observar(label, section, read) {
    try {
      const panel = normalizarPanel(await read(), label, new Date().toISOString());
      const previous = sections.get(label);
      if (previous && fecha(previous.observed_at) && Date.parse(previous.observed_at) > Date.parse(panel.observed_at)) return;
      sections.set(label, { ...panel, section });
    } catch (error) {
      issues.push({ label, reason: 'Lectura pendiente', detail: etiqueta(error?.message) });
    }
    await verificarVista(vista, identidad, true);
  }

  await observar('Resumen de la Embajada', 'resumen', () => vista.leerResumen());
  for (const option of options) {
    if (option.kind === 'consulta' && option.enabled) {
      await observar(option.label, option.section, () => vista.leerSeccion(option));
    }
  }
  const lectura = {
    schema_version: 1, account_id: identidad.account_id, world: identidad.world,
    city_id: identidad.capital.id, city_name: identidad.capital.nombre, observed_at,
    source: 'Ikariam · Embajada · ' + identidad.capital.nombre,
    options, sections: [...sections.values()], issues,
  };
  if (registrar) await registrar(prepararRegistroEmbajada(lectura, revision));
  return lectura;
}

/**
 * Los localizadores específicos del edificio, menú y panel de lectura se
 * resuelven desde lo que muestra la sesión de Ikariam. Solo se navega.
 */
export function crearVistaEmbajada(tab, controles) {
  const pagina = tab.playwright;
  async function unico(locator) {
    if (!locator) throw new Error('Falta el localizador del control observado');
    const visible = locator.filter({ visible: true });
    await visible.waitFor({ state: 'visible', timeout: ESPERA_MS });
    if (await visible.count() !== 1) throw new Error('El control de Embajada debe ser inequívoco');
    return visible;
  }
  const menu = async () => unico(await controles.menu(tab));
  async function leerPanel(tipo, option) {
    const panel = await unico(await controles.panel(tab, tipo, option?.label));
    return panel.evaluate((element) => {
      const visible = (el) => !!el?.getClientRects().length && getComputedStyle(el).visibility === 'visible';
      const fields = [...element.querySelectorAll('dt')].flatMap((node) =>
        visible(node) && node.nextElementSibling?.tagName === 'DD' && visible(node.nextElementSibling)
          ? [{ label: node.innerText, value: node.nextElementSibling.innerText }] : []);
      const tables = [...element.querySelectorAll('table')].filter(visible).map((table) => ({
        title: visible(table.caption) ? table.caption.innerText : '',
        rows: [...table.rows].filter(visible).map((row) => [...row.cells].filter(visible).map((cell) => cell.innerText)),
      }));
      const lines = [...element.querySelectorAll('p, li, h2, h3, h4')].filter((node) => visible(node)
        && !node.closest('table, dl, nav, [role="menu"], form')).map((node) => node.innerText);
      if (!fields.length && !tables.length && !lines.length && !element.querySelector('form')) {
        lines.push(element.innerText);
      }
      return { fields, tables, lines };
    });
  }
  return {
    async leerContexto() {
      const current = await pagina.evaluate(({ selector, propias }) => {
        const title = (node) => (node?.getAttribute('title') || node?.innerText || '').trim();
        const cities = [...document.querySelectorAll(propias)].map((node) => ({
          id: node.getAttribute('selectvalue'), title: title(node.querySelector('a')),
        }));
        const selected = cities.filter((city) => city.title === title(document.querySelector(selector)));
        return {
          jugador: title(document.querySelector('#avatarPictureSmall')?.parentElement?.querySelector('a[title]')),
          ciudadId: selected.length === 1 ? selected[0].id : null,
          propias: cities.map((city) => city.id),
        };
      }, { selector: SELECTOR_CIUDAD, propias: CIUDADES_PROPIAS });
      return { ...current, servidor: new URL(await tab.url()).origin };
    },
    async seleccionarCiudad(id) {
      if (!/^\d+$/.test(id)) throw new Error('Identificador de capital inválido');
      await (await unico(pagina.locator(SELECTOR_CIUDAD))).click();
      const enlace = await unico(pagina.locator(CIUDADES_PROPIAS + '[selectvalue="' + id + '"] a'));
      const nombre = texto(await enlace.innerText());
      if (!nombre) throw new Error('La opción de capital no tiene una etiqueta visible');
      await enlace.click();
      await unico(pagina.locator(SELECTOR_CIUDAD).filter({ hasText: nombre }));
    },
    async abrirEmbajada() {
      const ciudad = await controles.vistaCiudad?.(tab);
      if (ciudad) await (await unico(ciudad)).click();
      const edificio = await unico(await controles.edificio(tab));
      const labels = await edificio.evaluate((el) => [el.getAttribute('title'), el.getAttribute('aria-label'),
        el.innerText, ...[...el.querySelectorAll('img[alt], [title]')].map((node) => node.getAttribute('alt') ?? node.title)]);
      if (!labels.some((label) => CONTROL_EMBAJADA.test(texto(label)))) throw new Error('El edificio visible no está identificado como Embajada');
      await edificio.click();
      await menu();
    },
    async leerMenu() {
      return (await menu()).evaluate((element) => [...element.querySelectorAll('a, button, [role="link"], [role="button"]')]
        .filter((node) => node.getClientRects().length && getComputedStyle(node).visibility === 'visible')
        .map((node) => ({
          label: node.getAttribute('aria-label') || node.innerText.trim() || node.title,
          enabled: !node.matches(':disabled, [aria-disabled="true"]'),
        })));
    },
    leerResumen: () => leerPanel('resumen'),
    async leerSeccion(option) {
      const vista = clasificarOpcionEmbajada(option.label);
      if (vista.kind !== 'consulta' || vista.section !== option.section) throw new Error('La opción no corresponde a una vista de consulta');
      const root = await menu();
      const links = root.getByRole('link', { name: option.label, exact: true });
      const buttons = root.getByRole('button', { name: option.label, exact: true });
      const control = await unico(links.or(buttons));
      const readOnly = await control.evaluate((node) => !node.closest('form') && !node.hasAttribute('form')
        && !node.matches(':disabled, [aria-disabled="true"]'));
      if (!readOnly) throw new Error('El control visible requiere revisar su formulario o disponibilidad');
      await control.click();
      return leerPanel(vista.section, option);
    },
  };
}
