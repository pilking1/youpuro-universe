# YouPuro Universe — Epic Edition 2.0

PWA instalable de fondos de pantalla con estética cinematográfica: negro profundo, violeta eléctrico y verde neón.

## Probar localmente
No abras index.html directamente. Ejecuta `python -m http.server 8000` en la carpeta del proyecto y visita http://localhost:8000.

## Publicar en Cloudflare Pages
1. En Cloudflare, abre Workers & Pages → Create → Pages → Connect to Git.
2. Selecciona este repositorio.
3. Framework preset: None.
4. Build command: vacío.
5. Build output directory: / (raíz del proyecto).
6. Save and Deploy.

## Añadir fondos
Edita data/wallpapers.json. Añade objetos al arreglo wallpapers:
```json
{
  "id": "weilis-neon-001",
  "character": "weilis",
  "title": "Neon Dreams",
  "image": "https://res.cloudinary.com/TU_CLOUD/image/upload/weilis/neon-dreams.jpg",
  "thumbnail": "https://res.cloudinary.com/TU_CLOUD/image/upload/c_fill,w_600,q_auto,f_auto/weilis/neon-dreams.jpg",
  "download": "https://res.cloudinary.com/TU_CLOUD/image/upload/fl_attachment/weilis/neon-dreams.jpg",
  "resolution": "1440 × 2560",
  "tags": ["weilis", "neon", "urbano"]
}
```
IDs únicos. El campo character debe coincidir con el ID de un personaje. image es la imagen completa; thumbnail es opcional; download es opcional.

Cloudinary y Postimg pueden alojar imágenes. Utiliza enlaces directos y comprueba CORS para descargas directas. Los fondos deben ser tuyos o contar con permiso de distribución.

## Estado inicial
- Búsqueda, filtros, favoritos locales, vista previa y descarga.
- Catálogo JSON remoto con respaldo local.
- PWA con caché del shell y catálogo.
- No hay cuentas ni backend. Favoritos se guardan en el navegador.
- El catálogo empieza vacío: agrega imágenes en wallpapers para poblar la galería.
