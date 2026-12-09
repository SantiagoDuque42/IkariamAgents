function numero(texto) {
  const valor = texto?.replace(/\s/gu, "") ?? "";
  return /^\d+$/u.test(valor) && Number.isSafeInteger(Number(valor)) ? Number(valor) : null;
}

function fechaDeHoja(fecha) {
  const partes = fecha.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/u);
  if (!partes) throw TypeError("Fecha de Ikariam de formato desconocido.");
  const [, dia, mes, anio, hora, minuto] = partes.map(Number);
  const tiempo = new Date(Date.UTC(anio, mes - 1, dia, hora, minuto));
  if (tiempo.getUTCDate() !== dia || tiempo.getUTCMonth() !== mes - 1
    || tiempo.getUTCHours() !== hora || tiempo.getUTCMinutes() !== minuto) {
    throw TypeError("Fecha de Ikariam inválida.");
  }
  // Sheets guarda la hora local de la pantalla y aplica la zona de la hoja.
  return (tiempo - Date.UTC(1899, 11, 30)) / 86_400_000;
}

const cabeceraDetalle = [
  "Fecha del juego (CET)", "Operación", "Tipo", "Recurso o unidad", "Cantidad",
  "Ciudad origen", "Ciudad destino", "Lugar en el log", "Clave del evento",
  "N.º de detalle", "ID ciudad origen", "ID ciudad destino", "Fuente", "Alcance", "Categoría"
];

const materiales = new Set(["Madera", "Vino", "Mármol", "Cristal", "Azufre"]);

function operacion(asunto) {
  const texto = asunto.replace(/\s+/gu, " ");
  if (/^Tu flota mercante de .+ ha llegado a .+ y ha traído los siguientes bienes:/u.test(texto)
    || /^Tu flota mercante proveniente de .+ regresa a tu ciudad .+ y descarga/u.test(texto)
    || /^Tu flota que ha saqueado .+ ha regresado a .+ y ha traído:/u.test(texto)) return "Llegada";
  if (/^Tu flota mercante de .+ ha llegado a .+ y ha recibido los siguientes bienes:/u.test(texto)) return "Carga en puerto";
  if (/ocupan el puerto de|está ocupando/u.test(texto) && /barcos de|flota/u.test(texto)) {
    return texto.includes("ha trasladado") ? "Traslado" : "Ocupación";
  }
  if (/son trasladad[oa]s|ha trasladado/u.test(texto)) return "Traslado";
  if (/^En el siguiente edificio se ha completado la producción de unidades:/u.test(texto)) return "Producción";
  if (/^Tus piratas salieron a rapiñar/u.test(texto)) return "Rapiña";
  if (/^Tu ciudad ha recibido |bonificación di[aá]r[ií]a|ha fundado una nueva colonia/u.test(texto)) return "Bonificación";
  if (/^Los investigadores de tu amigo /u.test(texto)) return "Investigación";
  return "Otro aviso";
}

function cantidadArchivada(texto) {
  const valor = texto.trim();
  if (!/^(?:\d+|\d{1,3}(?:[.\s]\d{3})+)$/u.test(valor)) return null;
  return numero(valor.replace(/\./gu, ""));
}

function tipoDetalle(etiqueta, familia) {
  if (materiales.has(etiqueta)) return "Material";
  if (etiqueta === "Oro") return "Oro";
  if (etiqueta === "Puntos de investigación") return "Investigación";
  if (etiqueta === "Mercantes adicionales") return "Barco mercante";
  if (etiqueta === "Icono sin etiqueta") return "Sin identificar";
  if (/^barcos(?: de guerra)?$/iu.test(familia ?? "")) return "Unidad naval";
  if (/^unidades$/iu.test(familia ?? "")) return "Unidad terrestre";
  return "Otro elemento";
}

const clavesBotin = new Map([
  ["Madera", "wood"], ["Vino", "wine"], ["Mármol", "marble"],
  ["Cristal", "crystal"], ["Azufre", "sulfur"], ["Oro", "gold"]
]);

function retornoBarbaro(fila, idsPorNombre) {
  const cabecera = fila.asunto.replace(/\s+/gu, " ").trim().match(
    /^Tu flota que ha saqueado Pueblo de los Bárbaros\s*,?\s+ha regresado a (.+?) y ha traído\s*:/iu
  );
  if (!cabecera || !fila.clave) return null;
  const ciudad = cabecera[1];
  const visibles = new Set(fila.enlaces.filter(enlace => enlace.texto === ciudad && enlace.ciudad_id)
    .map(enlace => String(enlace.ciudad_id)));
  if (fila.lugar === ciudad && fila.ciudad_id) visibles.add(String(fila.ciudad_id));
  const propias = idsPorNombre.get(ciudad) ?? [];
  if (visibles.size > 1 || (visibles.size === 1 && propias.length && !propias.includes([...visibles][0]))) return null;
  const id = [...visibles][0] ?? (propias.length === 1 ? propias[0] : null);
  if (!id) return null;
  const cargo = {};
  const vistos = new Set();
  let completo = fila.imagenes.length > 0;
  for (const imagen of fila.imagenes) {
    const material = clavesBotin.get(imagen.etiqueta);
    const cantidad = cantidadArchivada(imagen.cantidad_visible ?? "");
    if (material == null || cantidad == null || vistos.has(material)) {
      if (material) delete cargo[material];
      completo = false;
    } else {
      cargo[material] = cantidad;
    }
    if (material) vistos.add(material);
  }
  return { event_id: fila.clave, city_id: id, game_minute: fila.fecha, cargo,
    cargo_complete: completo, source_ref: `Intendente · Noticias de la ciudad · ${fila.clave}` };
}

function desglosarNoticias(filas, ciudadesPropias = [], evidenciaPorClave = new Map(), rutaPorClave = new Map()) {
  const ids = new Map(ciudadesPropias.map(({ nombre, id }) => [nombre, String(id)]));
  return filas.flatMap(fila => {
    const [fecha, lugar, categoria, asunto, origen, destino, familia, total, , , detalle, fuente, idLugar, , clave] = fila;
    if (!clave || !asunto || typeof fecha !== "number") throw TypeError("La fila del log carece de clave, asunto o fecha.");
    const lineas = (detalle ?? "").split(/\n/u);
    const elementos = [...(evidenciaPorClave.get(clave) ?? [])];
    const movimiento = operacion(asunto);
    if (!elementos.length) {
      for (const linea of lineas) {
        const separador = linea.lastIndexOf(": ");
        if (separador < 1) continue;
        const cantidad = cantidadArchivada(linea.slice(separador + 2));
        if (cantidad === null) continue;
        const original = linea.slice(0, separador).trim();
        const etiqueta = /^(?:Cantidad con icono sin etiqueta|Icono sin etiqueta)$/iu.test(original) ? "Icono sin etiqueta" : original;
        elementos.push({ etiqueta, cantidad, alcance: etiqueta === "Icono sin etiqueta" ? "Identificación pendiente" : "Desglose" });
      }
    }
    if (!elementos.length && familia && Number.isSafeInteger(total) && total >= 0) {
      const esTotalMilitar = /^(?:unidades|barcos(?: de guerra)?)$/iu.test(familia);
      const alcance = esTotalMilitar ? "Total sin desglose" : familia === "Icono sin etiqueta" ? "Identificación pendiente" : "Cantidad indicada";
      elementos.push({ etiqueta: familia, cantidad: total, alcance });
    }
    const adicionales = lineas.find(linea => /^\d[\d.\s]* mercantes adicionales$/u.test(linea));
    if (adicionales) {
      const cantidad = cantidadArchivada(adicionales.replace(/ mercantes adicionales$/u, ""));
      if (cantidad !== null) elementos.push({ etiqueta: "Mercantes adicionales", cantidad, alcance: "Cantidad indicada" });
    }
    const destinoLocal = destino ?? (movimiento === "Bonificación" && /^Tu ciudad ha recibido /u.test(asunto) ? lugar : null);
    const ruta = rutaPorClave.get(clave);
    const resolver = nombre => nombre ? nombre === lugar && idLugar ? idLugar : ids.get(nombre) ?? null : null;
    const idOrigen = ruta?.origin_id ?? (ruta ? null : resolver(origen));
    const idDestino = ruta?.destination_id ?? (ruta ? null : resolver(destinoLocal));
    return elementos.map(({ etiqueta, cantidad, alcance, tipo }, i) => [
      fecha, movimiento, tipo ?? tipoDetalle(etiqueta, familia), etiqueta, cantidad, origen, destinoLocal, lugar,
      clave, i + 1, idOrigen, idDestino, fuente, alcance, categoria
    ]);
  });
}

function prepararFilasNoticias(lectura, ciudadesPropias = []) {
  if (!["incremental", "completo", "prefijo_verificado"].includes(lectura.estado)) {
    throw Error("Hace falta una lectura conciliada para preparar filas de escritura.");
  }
  const mejoras = [];
  const retornosBarbaros = [];
  const idsPorNombre = new Map();
  for (const { nombre, id } of ciudadesPropias) {
    const ids = idsPorNombre.get(nombre) ?? [];
    if (!ids.includes(String(id))) ids.push(String(id));
    idsPorNombre.set(nombre, ids);
  }
  const evidenciaPorClave = new Map();
  const rutaPorClave = new Map();
  const filas = lectura.filas.map(fila => {
    const retorno = retornoBarbaro(fila, idsPorNombre);
    if (retorno) retornosBarbaros.push(retorno);
    const linea = fila.asunto.split("\n")[0].replace(/\s+/gu, " ").trim();
    const aviso = linea.match(/^¡Tu edificio .+ ha sido ampliado al nivel (\d+)!$/u);
    const mencionaEdificio = aviso || /^¡Tu edificio .+ ha sido construido!$/u.test(linea)
      || linea.startsWith("En el siguiente edificio se ha completado la producción de unidades:");
    const edificio = mencionaEdificio && fila.ciudad_id
      ? fila.enlaces.find(enlace => enlace.edificio_id && enlace.ciudad_id === fila.ciudad_id)
      : null;
    const patrimonio = linea.startsWith("Los patrimonios culturales recién llegados de ");
    const nivel = aviso ? numero(aviso[1]) : null;
    const posicion = edificio?.posicion ?? null;
    const fecha = fechaDeHoja(fila.fecha);
    if (fila.ciudad_id && edificio && nivel !== null && posicion !== null) {
      mejoras.push({
        clave: fila.clave, ciudad_id: fila.ciudad_id, lugar: fila.lugar, fecha: fila.fecha,
        edificio_id: edificio.edificio_id, edificio: edificio.texto, posicion, nivel
      });
    }

    let enlaceOrigen = null;
    let enlaceDestino = null;
    const [primero, segundo, tercero] = fila.enlaces;
    const detalles = [];
    if (/^(?:Tu flota mercante (?:de|proveniente de)|Tu flota que ha saqueado|Tu flota de .+ ha logrado ocupar|[\d ]+ (?:(?:unidades|barcos de guerra) son trasladad[ao]s desde|barcos de .+ ocupan el puerto de))/u.test(linea)) {
      enlaceOrigen = primero;
      enlaceDestino = segundo;
    } else if (/ ha trasladado [\d ]+ barcos de guerra de .* al puerto de /u.test(linea)) {
      enlaceOrigen = segundo;
      enlaceDestino = tercero;
    } else if (patrimonio) {
      enlaceDestino = segundo;
      if (primero?.texto) detalles.push(`Patrimonio cultural de ${primero.texto}`);
    } else if (linea.startsWith("La orden para la ruta comercial con destino a ")) {
      enlaceDestino = primero;
    }

    const origen = enlaceOrigen?.texto ?? null;
    const destino = enlaceDestino?.texto ?? null;
    if (enlaceOrigen || enlaceDestino) {
      rutaPorClave.set(fila.clave, { origin_id: enlaceOrigen?.ciudad_id, destination_id: enlaceDestino?.ciudad_id });
    }
    const items = fila.imagenes.map(img => ({ etiqueta: img.etiqueta, cantidad: numero(img.cantidad_visible) }))
      .filter(img => img.cantidad !== null);
    if (!items.length && fila.imagenes.length) {
      const recompensa = linea.match(/^(?:Tu ciudad ha recibido |Tu amigo .+ ha fundado una nueva colonia\. Para celebrarlo, has recibido )([\d ]+?)(?= por\b|\.|$)/u);
      const oro = linea.match(/^Tu tesorero .+ bonificación diaria de oro por un valor de ([\d ]+?)\s*\./u);
      const rapiña = linea.match(/^Tus piratas .+ Se apropiaron de ([\d ]+?) y ([\d ]+?)\s*\./u);
      if (recompensa) items.push({ etiqueta: fila.imagenes[0].etiqueta, cantidad: numero(recompensa[1]) });
      if (oro) items.push({ etiqueta: "Oro", cantidad: numero(oro[1]) });
      if (rapiña && fila.imagenes.length === 2) {
        fila.imagenes.forEach((img, i) => items.push({ etiqueta: img.etiqueta, cantidad: numero(rapiña[i + 1]) }));
      }
      const mercantes = linea.match(/llegada de tus ([\d ]+) barcos mercantes adicionales/u);
      if (mercantes) detalles.push(`${numero(mercantes[1])} mercantes adicionales`);
    }
    const movimiento = linea.match(/^([\d ]+?) (unidades|barcos de guerra|barcos) (?:son trasladad[ao]s|de )/u)
      ?? linea.match(/ ha trasladado ([\d ]+?) (barcos de guerra) de /u);
    const bonificacion = fila.asunto.match(/(Producción de materiales de construcción|Bonus de Producción de Bienes de Lujo)/u);
    const recurso = items.length
      ? items.map(x => x.etiqueta ?? "Icono sin etiqueta").join(" + ")
      : movimiento?.[2] ?? bonificacion?.[1]
        ?? (fila.unidades.length ? (fila.unidades.some(x => x.tipo === "naval") ? "Barcos de guerra" : "Unidades") : null);
    const cantidad = items.length === 1 ? items[0].cantidad : movimiento ? numero(movimiento[1]) : null;
    if (items.length > 1 || items.some(x => !x.etiqueta)) {
      detalles.push(...items.map(x => `${x.etiqueta ?? "Icono sin etiqueta"}: ${x.cantidad.toLocaleString("es-ES")}`));
    }
    detalles.push(...fila.unidades.map(x => `${x.etiqueta}: ${x.cantidad_visible}`));
    if (movimiento && cantidad !== null && fila.unidades.length
      && fila.unidades.reduce((total, x) => total + (numero(x.cantidad_visible) ?? 0), 0) !== cantidad) {
      detalles.push("El total anunciado difiere de la suma de las etiquetas visibles.");
    }
    evidenciaPorClave.set(fila.clave, [
      ...items.map(x => ({
        etiqueta: x.etiqueta ?? "Icono sin etiqueta",
        cantidad: x.cantidad,
        alcance: x.etiqueta ? (items.length > 1 ? "Desglose" : "Cantidad indicada") : "Identificación pendiente"
      })),
      ...fila.unidades.map(x => ({
        etiqueta: x.etiqueta,
        cantidad: numero(x.cantidad_visible),
        tipo: x.tipo === "naval" ? "Unidad naval" : "Unidad terrestre",
        alcance: "Desglose"
      }))
    ].filter(x => x.cantidad !== null));
    const fuente = fila.pagina === null ? "Intendente · relectura" : `Intendente · pág. ${fila.pagina}`;
    return [
      fecha, fila.lugar || null, fila.categorias.join(" / ") || null, fila.asunto,
      origen, destino, recurso, cantidad, edificio?.texto ?? (patrimonio ? "Museo" : null),
      nivel, detalles.join("\n") || null, fuente, fila.ciudad_id, posicion, fila.clave
    ];
  });
  return { filas, mejoras, detalles: desglosarNoticias(filas, ciudadesPropias, evidenciaPorClave, rutaPorClave), retornosBarbaros };
}

export { cabeceraDetalle, desglosarNoticias, prepararFilasNoticias };
