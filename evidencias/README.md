# Evidencias — Insignias del perfil oficial (PR #54)

Fecha de verificación local: 2026-12-25. Entorno: harness local con el SSR real
(`functions/perfil/[usuario].js` + `functions/perfil/index.js`) y BD en memoria,
Chromium (Playwright). **No se publicó nada en producción.**

## Causa real del texto plano

Producción (`main`, `https://youpuro-universe.pages.dev/perfil/YouPuro`) servía:

```html
<h1 data-username>@YouPuro Cuenta oficial verificada OWNER</h1>
```

La rama del PR ya corregía el SSR y `js/profile.js`, pero quedaban cabos:

1. `css/profile.css` tenía **tres reglas contradictorias** para `.yu-verified-badge`
   (roja → transparente de imagen → verde). La tercera anulaba el fondo circular.
2. `js/app.js` (buscador del inicio) seguía usando el `<img>` externo de Postimg
   (`NM5DSvRm`) para la verificación.
3. `css/style.css` definía `.account-search-verified` como imagen transparente
   sin fondo, así que el nuevo `<span>✓</span>` del inicio se vería como texto.
4. El SSR de `/perfil/<usuario>` no incluía los nodos que `profile.js` necesita
   (`#bio`, `#post`, controles de avatar…): al cargar lanzaba
   `TypeError: Cannot read properties of null (reading 'addEventListener')`
   en `profile.js:231` y la hidratación se cortaba.
5. El service worker (`v39`) cacheaba `/perfil/<usuario>`, pudiendo servir el
   HTML viejo con texto plano aunque se corrigiera el servidor.

## Corrección aplicada (esta rama, sin tocar permisos ni BD)

- `assets/icons/verificacion-oficial.svg`: insignia roja tipo sello
  festoneado con tilde blanca, recreada como vector propio (sin subir la
  imagen de referencia ni depender de servicios externos).
- `css/profile.css`: eliminadas las reglas contradictorias; la insignia se
  muestra como imagen del sello (30 px escritorio / 26 px móvil). Chips
  `OWNER`/`PERSONAJE` del buscador también en páginas de perfil.
- `css/style.css`: insignia del buscador como el mismo sello rojo local;
  `OWNER` dorado y `PERSONAJE` plateado como chips con borde.
- `js/app.js`: verificada local (`<span>✓</span>`) sin dependencia externa.
- `functions/perfil/[usuario].js`: SSR con insignias gráficas **y** con los
  nodos de hidratación ocultos (formularios, avatar-manager completo).
- `service-worker.js`: caché `v40` y exclusión de `/perfil/<usuario>` del caché.
- `tests/profile-ssr.test.mjs`: +4 pruebas de regresión (insignias gráficas en
  SSR, PERSONAJE plateado sin OWNER, explorador sin Postimg, nodos de
  hidratación presentes).

Reglas respetadas: `OWNER` sigue dependiendo de `access.role === 'owner'`
(rol real del servidor, no del nombre); la verificación conserva su lógica
oficial (`username === 'youpuro'`); PERSONAJE plateado intacto; diseño negro /
violeta eléctrico / verde neón; sin dependencias externas para las insignias.

## HTML generado (SSR real, curl local)

```html
<h1 data-username>@YouPuro<img class="yu-verified-badge" src="/assets/icons/verificacion-oficial.svg" alt="Cuenta oficial verificada" title="Cuenta oficial verificada" draggable="false"><span class="yu-owner-badge" aria-label="Propietario de YouPuro Universe" title="Propietario de YouPuro Universe">OWNER</span></h1>
```

Open Graph del enlace compartido (verificado en el HTML inicial):

```html
<meta property="og:title" content="@YouPuro | YouPuro Universe">
<meta property="og:description" content="@YouPuro en YouPuro Universe: Cuenta oficial de YouPuro Universe.">
<meta property="og:url" content="https://…/perfil/YouPuro">
```

## Pruebas

- Suite completa: **129/129** (`node --test tests/*.test.mjs`, Node 22 + Playwright/Chromium).
- `grep NM5DSvRm` en `js/ css/ functions/ perfil/ index.html`: **sin resultados**.
- Estilos computados en navegador: insignia `<img>` del sello rojo local,
  30×30 px escritorio / 26×26 px móvil; OWNER `display:flex`, color
  `rgb(240,199,94)`. Sin JS y con JS el resultado es idéntico y ya no hay
  `TypeError` al hidratar. A pedido del dueño se reemplazó el círculo verde
  anterior por este sello rojo festoneado con tilde blanca.

## Capturas

| Archivo | Vista |
|---|---|
| `00-insignia-roja-grande.png` | La insignia roja tipo sello en grande (vector local) |
| `01-perfil-oficial-escritorio-ssr-sin-js.png` | @YouPuro + sello rojo + chip OWNER dorado, escritorio, sin JS |
| `02-perfil-oficial-escritorio-con-js.png` | Ídem tras hidratar con `profile.js` |
| `03-perfil-oficial-movil-ssr-sin-js.png` | Ídem en móvil (390 px), sin JS |
| `04-perfil-oficial-movil-con-js.png` | Ídem en móvil tras hidratar |
| `05-personaje-guene-escritorio.png` | Cuenta PERSONAJE con chip plateado, sin OWNER ni verificada |
| `06-explorador-escritorio.png` | Explorador SSR: sello rojo + OWNER dorado / PERSONAJE plateado |
| `07-explorador-movil.png` | Explorador SSR en móvil |

Nota: en las capturas sin JS el avatar se ve vacío porque el harness local no
sirve el origen de producción del SVG por defecto; con JS se muestra el avatar
por defecto correctamente. Es un artefacto del entorno local, no del arreglo.
