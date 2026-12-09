export const BLOQUE_CARGA = 500;
export const CAMPOS = Object.freeze({
  madera: "wood",
  vino: "wine",
  marmol: "marble",
  cristal: "glass",
  azufre: "sulfur",
});
const RECURSOS_POR_CAMPO = Object.freeze({
  ...Object.fromEntries(Object.entries(CAMPOS).map(([recurso, campo]) => [campo, recurso])),
  crystal: "cristal",
});
export function normalizar(texto) {
  return String(texto ?? "").trim().replace(/\s+/g, " ").normalize("NFC");
}

export function enteroVisible(texto, etiqueta) {
  const valor = normalizar(texto);
  if (!/^(?:\d+|\d{1,3}(?:[ .]\d{3})+)$/.test(valor)) {
    throw new Error("Cifra no verificable para " + etiqueta + ": " + valor);
  }
  const numero = Number(valor.replace(/[ .]/g, ""));
  if (!Number.isSafeInteger(numero)) throw new Error("Cifra fuera de rango: " + etiqueta);
  return numero;
}

export function duracionEnSegundos(texto) {
  const valor = normalizar(texto).toLowerCase();
  if (/^\d+:[0-5]\d:[0-5]\d$/.test(valor)) {
    const [horas, minutos, segundos] = valor.split(":").map(Number);
    return horas * 3600 + minutos * 60 + segundos;
  }
  if (!/^(?:\d+\s*d\s*)?(?:\d+\s*h\s*)?(?:\d+\s*m\s*)?(?:\d+\s*s)?$/.test(valor) || !valor) {
    throw new Error("Duración no reconocida: " + valor);
  }
  const unidad = { d: 86400, h: 3600, m: 60, s: 1 };
  return [...valor.matchAll(/(\d+)\s*([dhms])/g)]
    .reduce((total, [, cantidad, sufijo]) => total + Number(cantidad) * unidad[sufijo], 0);
}
export function normalizarRecursos(valores, etiqueta, admitirFracciones = false) {
  if (!valores || typeof valores !== "object" || Array.isArray(valores)) {
    throw new Error("Indica las cantidades de " + etiqueta);
  }
  const cantidades = {};
  for (const [nombre, cantidad] of Object.entries(valores)) {
    const recurso = nombre === "mármol" ? "marmol"
      : (Object.hasOwn(RECURSOS_POR_CAMPO, nombre) ? RECURSOS_POR_CAMPO[nombre] : nombre);
    const unidades = admitirFracciones && typeof cantidad === "number" ? Math.floor(cantidad) : cantidad;
    if (!Object.hasOwn(CAMPOS, recurso) || Object.hasOwn(cantidades, recurso)
        || !Number.isSafeInteger(unidades) || unidades < 0) {
      throw new Error("Cantidad inválida de " + nombre + " en " + etiqueta);
    }
    cantidades[recurso] = unidades;
  }
  return cantidades;
}
export function segundosDeRuta(valor, etiqueta) {
  if (!Number.isSafeInteger(valor) || valor < 0) throw new Error("Indica " + etiqueta + " como entero no negativo");
  return valor;
}

export function instantePlanificado(valor, etiqueta) {
  const fecha = typeof valor === "string" && /T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(valor) ? Date.parse(valor) : NaN;
  if (!Number.isFinite(fecha)) throw new Error("Indica " + etiqueta + " en ISO 8601 con zona horaria");
  return fecha;
}
export function normalizarPrevision(prevision, recursos) {
  if (!prevision || typeof prevision.id !== "string" || !prevision.id.trim()
      || typeof prevision.destinoId !== "string" || !/^\d+$/.test(prevision.destinoId)) {
    throw new Error("Para el envío se necesita la previsión de SIMULADOR del destino exacto");
  }
  const espacio = normalizarRecursos(prevision.espacio, "espacio previsto de destino", true);
  for (const [recurso, cantidad] of Object.entries(recursos)) {
    if (cantidad > (espacio[recurso] ?? 0)) {
      throw new Error("El espacio previsto de destino no cubre la carga de " + recurso);
    }
  }
  return { ...prevision, espacio };
}

export function identificadorMercante(valor, etiqueta, numerico = false) {
  const id = normalizar(valor);
  if (!(numerico ? /^\d+$/ : /^[a-z0-9][a-z0-9_.-]*$/i).test(id)) {
    throw new Error("Indica el identificador de " + etiqueta);
  }
  return id;
}

export function mismoAmbito(a, b) {
  return a.cuentaId === b.cuentaId && a.mundo === b.mundo;
}
