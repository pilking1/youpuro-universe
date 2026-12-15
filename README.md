# YouPuro Universe

PWA gratuita de fondos de pantalla con estética cinematográfica: negro profundo, violeta eléctrico y verde neón.

## Probar localmente

No abras `index.html` directamente. Ejecuta `python -m http.server 8000` en la carpeta del proyecto y visita http://localhost:8000.

## Publicar en Cloudflare Pages

1. Abre Workers & Pages → Create → Pages → Connect to Git.
2. Selecciona este repositorio.
3. Framework preset: None.
4. Build command: vacío.
5. Build output directory: `/` (raíz del proyecto).
6. Guarda y despliega.

Cada cambio publicado en la rama conectada se despliega automáticamente. Los nuevos fondos del catálogo remoto llegan a los usuarios sin publicar otra APK.

## Añadir fondos

Edita `data/wallpapers.json` y añade objetos al arreglo `wallpapers`:

```json
{
  "id": "weilis-034",
  "character": "weilis",
  "title": "Weilis — 34",
  "image": "https://ejemplo.com/imagen.jpg",
  "thumbnail": "https://ejemplo.com/miniatura-480.webp",
  "resolution": "1080 × 2400",
  "tags": ["weilis", "colección"]
}
```

- Cada `id` debe ser único.
- `character` debe coincidir con el ID de un personaje existente.
- `image` es la imagen principal; `thumbnail` es opcional y se utiliza en las tarjetas de la galería.
- Se aceptan direcciones HTTPS o rutas locales que comiencen por `/`.
- Los fondos deben ser propios o contar con permiso de distribución.

Actualmente el catálogo contiene 69 fondos: 33 de Weilis, 19 de Pyrapuro, 14 de Pexvell, 2 del Embajador del Multiverso y 1 de Interguene. También están definidos Zeltraunia Eztélion 7 y los demás espacios para ampliar el universo.

## Funcionamiento offline

El Service Worker intenta consultar primero la red y utiliza la caché como respaldo si la conexión falla o supera el tiempo límite. La caché del shell se renueva al cambiar la versión del Service Worker.

Las imágenes alojadas en otros dominios no se guardan actualmente para uso offline. La disponibilidad de esas imágenes depende de su proveedor.

## Estado actual

- Galería con filtros por personaje y búsqueda sin distinguir acentos.
- Favoritos almacenados localmente en el navegador.
- Vista previa y descarga de fondos.
- Catálogo JSON remoto con catálogo local de respaldo.
- PWA con Service Worker.
- Sin cuentas ni backend.

## Próximos pasos

- Incorporar iconos PNG de 192 × 192 y 512 × 512, además de un icono maskable y un Apple Touch Icon PNG.
- Probar instalación, funcionamiento offline y rendimiento en dispositivos Android.
- Preparar la verificación Digital Asset Links si se publica como Trusted Web Activity.
