import { resolveImageKitKey, imagekitUnavailableResponse } from "../_lib/imagekit-key.js";

export async function onRequestGet(context) {
  const k = resolveImageKitKey(context.env);
  if (!k.ok) return imagekitUnavailableResponse(k);

  // Todas las imágenes de la colección están actualmente en esta carpeta.
  // Puede cambiarse desde Cloudflare sin modificar el código.
  const folderPath = context.env.IMAGEKIT_FOLDER_PATH || "/YouPuro Universe";
  const credentials = btoa(`${k.key}:`);
  const files = [];
  const pageSize = 1000;
  const maxPages = 5;

  try {
    for (let page = 0; page < maxPages; page++) {
      const params = new URLSearchParams({
        type: "file",
        fileType: "image",
        path: folderPath,
        limit: String(pageSize),
        skip: String(page * pageSize)
      });
      const response = await fetch(`https://api.imagekit.io/v1/files?${params}`, {
        headers: { Authorization: `Basic ${credentials}` }
      });
      const data = await response.json();
      if (!response.ok) {
        return Response.json(
          { error: "ImageKit rechazó la consulta" },
          { status: response.status }
        );
      }
      if (!Array.isArray(data)) {
        return Response.json(
          { error: "ImageKit devolvió un inventario con formato inesperado" },
          { status: 502 }
        );
      }
      files.push(...data);
      if (data.length < pageSize) break;
    }
    return Response.json(
      { files, total: files.length, path: folderPath },
      { headers: { "Cache-Control": "public, max-age=120, s-maxage=300, stale-while-revalidate=600" } }
    );
  } catch {
    return Response.json({ error: "Error al conectar con ImageKit" }, { status: 502 });
  }
}
