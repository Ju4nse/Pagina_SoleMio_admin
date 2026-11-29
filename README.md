# SoleMio — Panel (estructura reorganizada)

Reorganización del proyecto original: **login** y **catálogo** ahora son
páginas independientes, cada una con su propio HTML, CSS y JS ("backend"
cliente que habla con Supabase).

## Estructura de archivos

Los `.html` viven en la raíz (son la URL pública real del sitio — el
hosting sirve el repo tal cual, ver `wrangler.jsonc`, y un cliente
puede tener guardado un link como `pedido-estado.html?id=...`, así que
no se mueven). El JS y el CSS están agrupados en `js/` y `css/`, las
imágenes en `img/`, y las migraciones SQL hand-run en `sql/`.

Cada página carga `css/shared.css` y casi todas también
`css/catalogo.css` (ahí viven los estilos de la topbar y el footer
compartidos), más su CSS propio.

### Páginas públicas (invitado o admin)

```
index.html            → redirige a landing.html (punto de entrada del hosting)

landing.html          → recibidor público: hero + productos destacados
css/landing.css       → estilos exclusivos de la landing
js/landing.js         → carga los destacados desde Supabase, acceso invitado

catalogo.html         → catálogo (única vista, sin pestañas). Invitado:
                        navega y agrega al carrito. Admin: además CRUD de
                        productos, stock, disponible/eliminado
css/catalogo.css      → estilos del catálogo + topbar/footer compartidos
js/catalogo.js        → lógica del catálogo (búsqueda, marcas, categorías,
                        CRUD, modal de cuenta con cambio de contraseña, logout)

producto.html         → ficha de un producto (?id=...): fotos, talles,
                        colores y precio por variante; el admin la puede
                        editar desde ahí mismo
css/producto.css      → estilos de la ficha (también los usa carrito.html)
js/producto.js        → carga el producto, variantes, agregar al carrito,
                        edición admin (fotos, talles/colores, orden)

carrito.html          → carrito completo: editar ítems, elegir talle/color,
                        explicación del proceso y confirmación del pedido
                        con nombre + WhatsApp (sin cuenta)
css/carrito.css       → estilos del carrito (también los usa pedido-estado.html)
js/carrito-page.js    → lógica de la página del carrito (no confundir con
                        js/carrito.js, que es el estado compartido)

pedido-estado.html    → consulta pública del estado de un pedido
                        (?id=<uuid>) + lista "Mis pedidos" del navegador
js/pedido-estado.js   → usa las RPC obtener_pedido_publico /
                        obtener_pedido_items_publico (un pedido por id
                        exacto, sin listado ni búsqueda)

contacto.html         → contacto (Instagram, WhatsApp, dirección/horarios, mapa)
css/contacto.css      → estilos exclusivos de contacto (también terminos.html)
js/contacto.js        → tema + acceso invitado desde contacto

terminos.html         → términos y uso de datos
css/legal.css         → estilos de páginas de texto legal (también 404.html)
js/terminos.js        → mismo patrón que contacto.js

404.html              → página "no encontrada" (Cloudflare la sirve para
                        cualquier ruta inexistente)
js/no-encontrado.js   → el ejemplo más corto del patrón de inicio de página

login.html            → pantalla de login
css/login.css         → estilos exclusivos del login
js/login.js           → lógica de autenticación (admin + invitado, rate limiting)
```

### Páginas solo admin

```
pedidos.html          → panel de pedidos entrantes: ver detalle, marcar
                        pagado/archivado, editar ítems, cargar pedidos a
                        mano. Sin sesión de admin redirige a login.html
css/pedidos.css       → estilos del panel (también pedido-estado.html)
js/pedidos.js         → lógica del panel de pedidos
```

### Módulos y estilos compartidos

```
js/supabase-client.js → cliente Supabase singleton + esAdmin() +
                        irAlCatalogo()/irACatalogo()
js/theme.js           → tema claro/oscuro, íconos SVG compartidos (ICON),
                        colores personalizados, bloqueo de scroll en modales
js/topbar.js          → renderTopbar(): barra superior de todas las páginas
                        (logo, nav, carrito, menú de ajustes)
js/footer.js          → renderFooter(): pie de página compartido
js/carrito.js         → estado del carrito (localStorage), drawer lateral,
                        toast de "agregado", envío del pedido a Supabase
js/pedidos-alertas.js → solo admin: campanita con contador y aviso en
                        tiempo real de pedidos nuevos (no hace nada para
                        invitados)
js/subir-foto.js      → achica y sube fotos de productos al bucket
                        "fotos-productos" de Supabase Storage
js/html.js            → esc(): escapar texto de clientes antes de meterlo
                        en innerHTML (evita XSS en el panel de admin)

css/shared.css        → tokens de color, reset, botones y campos de formulario
css/site.css          → header/footer de las páginas "de sitio" (landing,
                        contacto, términos, 404)
```

### Otros

```
img/                  → logo, wordmarks y foto del hero
sql/                  → migraciones manuales, con fecha, se corren en orden
                        en el SQL Editor de Supabase (nada registra cuáles
                        ya se aplicaron)
sitemap.xml, robots.txt → SEO
compras.json          → sin uso (revisar si se puede borrar)
```

## Cómo funciona la navegación entre páginas

Cada página es un HTML independiente (no hay una SPA), así que el rol de
la sesión se pasa entre ellas así:

- **Admin**: la sesión persiste vía Supabase Auth (`storageKey: 'solemio-auth'`
  en `localStorage`), y cada página la verifica al cargar sin volver a
  pedir usuario/contraseña. Ser admin = que el email esté en la tabla
  `admins` (`esAdmin()` en `supabase-client.js`).
- **Invitado**: no hay sesión real de Supabase; se guarda
  `sessionStorage.setItem('solemio-role', 'guest')`. Se borra al cerrar
  sesión.
- **Páginas públicas** (landing, catálogo, producto, carrito,
  pedido-estado, contacto, términos, 404): nunca redirigen. Primero
  chequean si hay una sesión de admin válida; si no, entran como
  invitado (aunque no haya rol guardado). Chequear la sesión real
  *antes* que el rol de invitado evita que un admin quede "pegado" en
  modo invitado después de loguearse en la misma pestaña.
- **`pedidos.html`** es la única página solo admin: sin sesión de admin
  redirige a `login.html` (con `?volver=` para regresar al pedido si se
  llegó desde el link del aviso de Telegram).
- Si `login.html` detecta una sesión de admin ya activa, redirige directo a
  `catalogo.html` (o al pedido de `?volver=`).
- Los links "Catálogo" del sitio usan `irAlCatalogo()` /
  `irACatalogo()` (`supabase-client.js`): si ya sos admin entrás como
  admin, si no como invitado.

La barra superior (`js/topbar.js`) es la misma en todas las páginas
salvo login: logo (lleva a `landing.html`), links de navegación (en
celular van en un menú hamburguesa), carrito, y un menú de ajustes
(engranaje) con tema, "Mi cuenta" y "Cerrar sesión". En `login.html` no
hay barra, solo el link "← Volver al sitio".

## Accesibilidad — convenciones a respetar

Ver `js/theme.js` para las funciones compartidas.

- **Modales**: siempre `<dialog>` abierto con `abrirModal(dialog,
  alCerrar)` y cerrado con `cerrarModal(id)` antes de vaciar el
  contenedor. El navegador se encarga de Esc, del foco y de dejar
  inerte la página de atrás. El carrito lateral también es un `<dialog>`
  (`asegurarDrawer` en `carrito.js`).
- **Nunca** `overflow: hidden` en `<body>`/`<html>` para frenar el
  scroll bajo un modal: rompe `position: sticky` y hace saltar la
  página. Se usa `overscroll-behavior: contain` en el `<dialog>` (ver
  `.modal-overlay` en `catalogo.css`).
- **Formularios**: cada `<label>` con `for` apuntando al `id` de su
  campo. Un título que no rotula un campo único (grupo de chips, texto
  de estado) va como `<span class="field-label">`.
- **Botones**: todo lo que se toca es `<button>` (no `<div>`/`<span>`
  con `onclick`), y los que son solo un ícono o un símbolo (✕, −, +)
  llevan `aria-label`.
- **Re-dibujar sin perder el foco**: si un `innerHTML` reemplaza botones
  que el usuario puede estar usando con teclado, darles `data-foco` y
  usar `redibujarConFoco()`.
- **Avisos (toasts)**: anunciarlos con `anunciar()`, cierre automático
  con `autoCerrarAviso()` (se pausa con el mouse o el foco encima) y
  sacarlos con `quitarAviso()` (no pierde el foco).
- **Foco visible**: no poner `outline: none` sin un `:focus-visible`
  que lo reemplace (ver `shared.css`).
- **Texto de clientes o productos en `innerHTML`**: siempre por `esc()`
  (`js/html.js`).

## Nuevo: íconos coloreados y mapa embebido en Contacto

- Los íconos de WhatsApp e Instagram en `contacto.html` ahora tienen
  color: WhatsApp usa el verde de la paleta (`--green`/`--green-bg`,
  ya existía), e Instagram usa un rosa nuevo (`--pink`/`--pink-bg`)
  que agregué a `shared.css` para que quede dentro de la misma
  paleta del sitio (con su variante para modo oscuro también).
- Se agregó un mini mapa de Google Maps embebido (`<iframe>`, sin
  necesidad de API key) con la ubicación de Tacuari 33, Tandil, y un
  link "Ver en Google Maps" debajo que abre la ubicación completa en
  una pestaña nueva.

## Arreglado: flash de tema claro al cambiar de página

Al navegar entre páginas se veía un "flashazo" blanco antes de que se
aplicara el tema oscuro guardado. Pasaba porque `data-theme` se
fijaba recién cuando corría el JavaScript (`initTheme()`), que carga
después de que el navegador ya pintó la página con el tema claro por
defecto.

Se agregó un script chiquito e inline al principio del `<head>` de
las 4 páginas (`login.html`, `catalogo.html`, `landing.html`,
`contacto.html`) que lee el tema guardado en `localStorage` y lo
aplica **antes** de que se pinte nada, así no hay salto de color al
navegar. El `initTheme()` de cada módulo JS sigue corriendo igual
(actualiza el ícono del botón de tema), solo que ya no es el que
define el color inicial.

## Rediseño: estética editorial/boutique (fina, aireada)

Se rediseñó todo el sitio (landing, contacto, login, catálogo) para
que se vea más fino y liviano, inspirado en un mockup de referencia,
**sin adoptar Tailwind** (se mantuvo el sistema de CSS propio para
conservar el modo oscuro y no depender de un CDN no apto para
producción). Cambios principales, todos centralizados en
`shared.css`:

- **Tipografía:** los títulos usan `Fraunces`. Antes fueron
  `DM Serif Display` y después `Bodoni Moda`, que se cambió porque se
  leía mal en tamaños chicos y en el celular. El texto de cuerpo sigue
  en `DM Sans`.
  Ambas están centralizadas en las variables `--font-serif` /
  `--font-sans`.
- **Paleta:** se agregó un acento cálido terracota
  (`--primary` / `--primary-dark` / `--primary-soft`) que reemplaza
  el negro puro en botones principales, precios, hovers y estados
  activos. El fondo pasó a un beige más cálido.
- **Esquinas más filosas:** `--radius` bajó de 10px a 2px y
  `--radius-lg` de 14px a 3px — look más editorial, menos "app".
- **Botones:** ahora en mayúsculas con tracking amplio, como en el
  mockup de referencia.
- Se agregó la clase `.frame` (marco fino tipo polaroid) para fotos,
  usada en el hero de la landing y en el mapa de contacto.

### Contenido de la landing — honestidad ante todo

El mockup de referencia mostraba secciones inventadas (multimarca
internacional, feed de Instagram con fotos de stock, newsletter). Se
adaptaron con contenido real de SoleMio en vez de copiarlas tal
cual:

- **Hero:** usa la foto del primer producto destacado como imagen
  (no una foto de stock ajena).
- **"Nuestra esencia":** texto genérico editable sobre la marca —
  revisalo y ajustalo a como realmente quieras presentar el local.
- **"Destacados":** la misma sección de antes, restyleada.
- **"Visitanos":** reemplaza el newsletter falso (no había backend
  para eso) por una CTA directa a WhatsApp/Instagram con la
  dirección y horarios reales.

## Cambio: "Novedades" ahora es "Destacados" (curado a mano)

Antes la sección mostraba los últimos 8 productos por `id`
(aproximación poco confiable de "lo más nuevo"). Ahora es 100%
manual: en el panel de admin, al editar un producto hay un checkbox
**"Destacado"**. Solo los productos marcados como destacado **y** que
además tengan stock (`stock = true`) aparecen en la sección
"Destacados" de `landing.html`.

### ⚠️ Acción requerida en Supabase

La tabla `productos` necesita una columna nueva `destacado` de tipo
`boolean` (default `false`). Si no existe, el checkbox del panel no
va a poder guardar el valor. Para agregarla:

```sql
alter table productos add column destacado boolean default false;
```

Corrélo una vez en el SQL Editor de Supabase.

## Nuevo: landing (recibidor) y página de contacto

- `landing.html` es ahora la puerta de entrada del sitio (`index.html`
  redirige ahí). Muestra un hero con el logo, un botón "Ver catálogo"
  (entra directo como invitado, sin pedir login) y una grilla de
  "Novedades" con los últimos 8 productos cargados en Supabase
  (ordenados por `id` descendente, se filtran los marcados como
  `oculto`).
- `contacto.html` tiene tarjetas de Instagram, WhatsApp y
  dirección/horarios.
- El acceso de administrador (`login.html`) ahora es un ícono de
  usuario 👤 en el header de `landing.html` y `contacto.html` (al lado
  del botón de tema), no un link de texto en el footer.
- `index.html` siempre redirige a `landing.html` sin condiciones (no
  depende de si hay una sesión activa ni de nada más), así que la
  landing es siempre el punto de entrada del sitio.

### ✓ Datos de contacto ya cargados

Los datos reales ya están puestos en `landing.html` y `contacto.html`:

| Dato | Valor |
|---|---|
| WhatsApp | `+54 9 249 400-3595` (link: `wa.me/5492494003595`) |
| Instagram | [@solemio.tandil](https://www.instagram.com/solemio.tandil/) |
| Dirección | Tacuari 33, Tandil, Buenos Aires |
| Horarios | Lunes a sábados: 10 a 13 hs y 17 a 20:30 hs |

Si el link de WhatsApp no abre bien un chat en tu celular al probarlo,
puede ser porque el número necesita el "9" que usa Argentina para
líneas móviles en el formato `wa.me` (`549` + código de área + número,
sin el 0 ni el 15). Probalo y avisame si hay que ajustarlo.

## Cambios recientes: se quitaron Compras y Sincronizar

Se eliminaron por completo las pestañas de "Compras" y "Sincronizar"
(historial de ventas, registro de compras, stats, y el runner de
GitHub Actions). Como quedaba una sola sección, también se sacó el
sistema de pestañas: `catalogo.html` ahora muestra el catálogo
directamente.

"Cambiar contraseña" se mantuvo, pero se movió a un modal propio
(ícono de cuenta 👤 en la barra superior, visible solo para admin)
en vez de estar dentro de la pestaña de Sincronizar.

Si en algún momento necesitás recuperar la lógica de compras o de
sincronización con GitHub Actions, están en la versión anterior del
proyecto (podés revisar el historial de commits del repo).

## Corrección incluida

El HTML original llamaba a `openViewModal()`, que apunta a un contenedor
`#modal-view`, pero ese `<div>` no existía en `index.html` (solo estaban
`#modal-prod` y `#modal-compra`). Se agregó `<div id="modal-view"></div>`
en `catalogo.html`.

## Pendiente / a revisar

- El token de GitHub Actions (`gh-token`) queda en el navegador
  (`sessionStorage`/`localStorage`); considerá si querés que además
  quede protegido por rol admin en la UI (ya lo está, solo lo ve un
  admin logueado).
- `compras.json` en el repo original está vacío/no se referencia desde
  el código — revisá si todavía lo necesitás.
