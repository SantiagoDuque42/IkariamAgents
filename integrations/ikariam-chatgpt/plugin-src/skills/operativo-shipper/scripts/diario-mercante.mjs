export async function crearDiarioLocal(carpeta) {
  const fs = await import("node:fs/promises");
  const { resolve } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const directorio = resolve(carpeta);
  await fs.mkdir(directorio, { recursive: true });
  const ruta = id => {
    if (!/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(id)) throw new Error("ID de orden no válido");
    return resolve(directorio, id.toLowerCase() + ".json");
  };
  const serializar = dato => JSON.stringify(dato, null, 2) + "\n";
  return {
    async leer(id) {
      try {
        return JSON.parse(await fs.readFile(ruta(id), "utf8"));
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async reservar(id, intento) {
      let archivo;
      try {
        archivo = await fs.open(ruta(id), "wx", 0o600);
      } catch (error) {
        if (error.code === "EEXIST") return false;
        throw error;
      }
      try {
        await archivo.writeFile(serializar(intento));
        await archivo.sync();
      } finally {
        await archivo.close();
      }
      return true;
    },
    async guardar(id, recibo) {
      const destino = ruta(id);
      const temporal = destino + "." + randomUUID() + ".tmp";
      try {
        await fs.writeFile(temporal, serializar(recibo), { flag: "wx", mode: 0o600 });
        await fs.rename(temporal, destino);
      } finally {
        await fs.rm(temporal, { force: true });
      }
    },
  };
}
