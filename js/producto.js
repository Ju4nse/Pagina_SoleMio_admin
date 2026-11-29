/* ================================================================
   producto.js — Página de detalle de un producto individual
   Requiere sesión válida (admin o invitado); si no existe, redirige
   de vuelta a login.html
   ================================================================ */
import { sb, esAdmin }        from './supabase-client.js';
import { ICON, initTheme, toggleTheme, hexDeColor, cargarColoresPersonalizados, guardarColorPersonalizado, abrirModal, cerrarModal } from './theme.js';
import { initCarritoUI, agregarAlCarrito, combinarVariantesConTexto } from './carrito.js';
import { renderTopbar }       from './topbar.js';
import { renderFooter }       from './footer.js';
import { initAlertasPedidos } from './pedidos-alertas.js';
import { subirFotoProducto }  from './subir-foto.js';
import { renderTarjetaProducto, nombreLegible, marcaLegible } from './tarjeta-producto.js';
import { datosSEOProducto, resolverImagen } from './producto-datos.js';

/* ================================================================
   CONTACTO / REDES
   ================================================================ */
const CONTACTO = {
  whatsapp:   'https://wa.me/5492494003595',
  instagram:  'https://instagram.com/solemio.tandil',
};

/* ================================================================
   STATE
   ================================================================ */
let currentRole    = null;   // 'admin' | 'guest'
let productoActual = null;   // producto que se está mostrando/editando

const UNA_SEMANA_MS = 7 * 24 * 60 * 60 * 1000;
function esProductoNuevo(p) {
  return !!p.creado_en && (Date.now() - new Date(p.creado_en).getTime()) < UNA_SEMANA_MS;
}

let fotosProducto    = [];    // urls de la galería (o [imagen única] de fallback)
let indiceFotoActual = 0;
let zoomAbierto       = false;
let touchStartX       = null;

function isAdmin() { return currentRole === 'admin'; }
function isGuest() { return currentRole === 'guest'; }


/* ================================================================
   HELPERS
   ================================================================ */
function fmtARS(n) {
  return '$\u202F' + Math.round(n).toLocaleString('es-AR');
}

function getProductoId() {
  return new URLSearchParams(location.search).get('id');
}

/* Un invitado no puede ver productos no disponibles (mismo criterio
   que el listado del catálogo en catalogo.js). */
function noVisibleParaGuest(p) {
  return isGuest() && !p.disponible;
}

/* hexDeColor(nombre) viene de theme.js — mapa de color compartido con catalogo.js */

/* ================================================================
   ROL (topbar)
   ================================================================ */
function applyRole() {
  const isG = isGuest();

  document.getElementById('app').dataset.role = isG ? 'guest' : 'admin';

  const badge = document.getElementById('role-badge');
  if (badge) {
    badge.textContent = isG ? 'Invitado' : 'Admin';
    badge.className   = 'role-badge ' + (isG ? 'guest' : 'admin');
  }
}


/* ================================================================
   SEO — Los datos (título, descripción, canonical, datos para Google)
   salen de datosSEOProducto() en producto-datos.js. En el sitio
   publicado el Worker de Cloudflare ya los pone en el HTML antes de
   mandarlo (así los ve también la vista previa de WhatsApp, que no
   ejecuta JS); acá se vuelven a aplicar igual, para la versión local y
   para cuando se navega sin recargar.
   ================================================================ */

/* Etiqueta <link>/<meta> del <head>: la actualiza si ya existe, si no la crea */
function tagHead(selector, crear) {
  let el = document.head.querySelector(selector);
  if (!el) { el = crear(); document.head.appendChild(el); }
  return el;
}

function actualizarMetaSEO(p) {
  const seo = datosSEOProducto(p);
  document.title = seo.titulo;

  const setMeta = (selector, contenido) => {
    const el = document.querySelector(selector);
    if (el) el.setAttribute('content', contenido);
  };
  setMeta('meta[name="description"]', seo.descripcion);
  setMeta('meta[property="og:title"]', seo.nombre);
  setMeta('meta[property="og:description"]', seo.descripcion);
  setMeta('meta[name="twitter:title"]', seo.nombre);
  setMeta('meta[name="twitter:description"]', seo.descripcion);
  setMeta('meta[property="og:url"]', seo.url);
  if (seo.imagen) {
    setMeta('meta[property="og:image"]', seo.imagen);
    setMeta('meta[name="twitter:image"]', seo.imagen);
  }

  // Por si antes se había marcado "no encontrado" (noindex) en esta carga
  document.head.querySelector('meta[name="robots"]')?.remove();

  // Cada ficha es su propia página para Google: /producto?id=<código>
  // (la dirección que sirve Cloudflare sin redirigir).
  tagHead('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' })).href = seo.url;

  tagHead('script#datos-producto', () => {
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.id = 'datos-producto';
    return el;
  }).textContent = JSON.stringify(seo.jsonLd);
}

/* ================================================================
   RENDER
   ================================================================ */
function renderNoEncontrado() {
  // Sin esto Google indexaría "Producto no encontrado" como una página
  // más (la respuesta es 200, porque el producto se busca con JS).
  tagHead('meta[name="robots"]', () => Object.assign(document.createElement('meta'), { name: 'robots' }))
    .setAttribute('content', 'noindex');
  document.getElementById('producto-content').innerHTML = `
    <div class="empty">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
      </svg>
      Producto no encontrado
      <div style="margin-top:1rem">
        <a class="btn ghost" href="catalogo.html">Volver al catálogo</a>
      </div>
    </div>`;
}

/* Link de WhatsApp con el mensaje ya escrito, código incluido: así la
   consulta llega con el producto identificado sin que la clienta tenga
   que copiarlo. */
function linkConsultaWhatsApp(p) {
  const texto = `Hola! Quería consultar por ${nombreLegible(p.nombre, p.marca)} (código ${p.id}).`;
  return `${CONTACTO.whatsapp}?text=${encodeURIComponent(texto)}`;
}

function renderProducto(p, prev, next, similares) {
  actualizarMetaSEO(p);

  const enStock  = p.stock === true || p.stock === 'in stock';
  const cantidad = p.num_stock ?? null;

  const badgeStock = isAdmin()
    ? (enStock ? (cantidad != null ? `En stock (${cantidad})` : 'En stock') : 'Sin stock')
    : null; // el stock es un dato interno: no se muestra a invitados

  document.getElementById('producto-content').innerHTML = `
    <nav class="breadcrumb">
      <a href="catalogo.html">Catálogo</a>
      ${p.marca ? `<span>/</span><a href="catalogo.html">${marcaLegible(p.marca)}</a>` : ''}
      <span>/</span><span class="breadcrumb-current">${nombreLegible(p.nombre, p.marca)}</span>
    </nav>

    <div class="product-box">

      <div class="product-media">
        <div id="galeria-container">${renderGaleria()}</div>
      </div>

      <div class="product-info">
        ${p.marca ? `<div class="view-marca">${marcaLegible(p.marca)}</div>` : ''}
        <h1 class="view-name">${nombreLegible(p.nombre, p.marca)}</h1>

        <div class="product-meta-row">
          <span class="meta-code">Código ${p.id}</span>
          ${esProductoNuevo(p) ? `<span class="badge nuevo">Nuevo</span>` : ''}
          ${badgeStock ? `<span class="badge ${enStock ? 'stock' : 'nostock'}">${badgeStock}</span>` : ''}
          ${!p.disponible && isAdmin() ? `<span class="badge nostock">No disponible</span>` : ''}
          ${p.imagen_custom && isAdmin() ? `<span class="badge info">Foto custom</span>` : ''}
        </div>

        <div class="view-price" id="view-price">${fmtARS(precioMostrado())}</div>

        <div id="selector-compra-container">${renderSelectorCompra()}</div>

        <div class="product-actions">
          <a class="btn" href="${linkConsultaWhatsApp(p)}" target="_blank" rel="noopener">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
            </svg>
            Consultar por WhatsApp
          </a>
          <a class="btn ghost" href="${CONTACTO.instagram}" target="_blank" rel="noopener">Ver en Instagram</a>
          ${isAdmin() ? `<button class="btn primary" onclick="openProdModal()">${ICON.edit} Editar</button>` : ''}
        </div>

        ${renderPrevNextStrip(prev, next)}
      </div>

    </div>

    ${renderSimilares(p.marca, similares)}
  `;
}

/* ================================================================
   GALERÍA DE FOTOS (carrusel) + ZOOM

   fotosProducto viene de producto_fotos si el admin cargó una
   galería; si no, es un array de un solo elemento con la foto única
   de siempre (imagen_custom/imagen_scraper/imagen), para no perder
   nada en productos que todavía no tienen galería cargada.
   ================================================================ */
/* Texto alternativo de las fotos: el nombre del producto (así aparecen
   en Google Imágenes y los lectores de pantalla dicen qué se ve). */
function altFotoProducto(i) {
  if (!productoActual) return '';
  const nombre = nombreLegible(productoActual.nombre, productoActual.marca).replace(/"/g, '&quot;');
  return fotosProducto.length > 1 ? `${nombre}, foto ${i + 1} de ${fotosProducto.length}` : nombre;
}

function renderGaleria() {
  if (!fotosProducto.length) {
    return `<div class="view-img-ph">${ICON.shoe}</div>`;
  }

  const url      = fotosProducto[indiceFotoActual];
  const multiple = fotosProducto.length > 1;

  return `
    <div class="product-photo-wrap">
      <!-- <button>, no <div>: se alcanza con Tab y abre con Enter/Espacio. -->
      <button type="button" class="product-photo" onclick="abrirZoomUI()" aria-label="Ver foto más grande"
           ontouchstart="onGaleriaTouchStartUI(event)" ontouchend="onGaleriaTouchEndUI(event)">
        <img src="${url}" alt="${altFotoProducto(indiceFotoActual)}"
             onerror="this.closest('.product-photo-wrap').style.display='none'; document.getElementById('galeria-fallback').style.display='flex'">
      </button>
      ${multiple ? `
        <button type="button" class="galeria-flecha galeria-flecha-izq" onclick="event.stopPropagation();moverGaleriaUI(-1)" aria-label="Foto anterior">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button type="button" class="galeria-flecha galeria-flecha-der" onclick="event.stopPropagation();moverGaleriaUI(1)" aria-label="Foto siguiente">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>` : ''}
    </div>
    <div class="view-img-ph" id="galeria-fallback" style="display:none">${ICON.shoe}</div>
    ${multiple ? `
      <div class="galeria-dots" role="group" aria-label="Elegir foto">
        ${fotosProducto.map((_, i) => `<button type="button" class="galeria-dot ${i === indiceFotoActual ? 'activo' : ''}" data-idx="${i}"
            onclick="irAFotoUI(${i})" aria-label="Foto ${i + 1} de ${fotosProducto.length}"${i === indiceFotoActual ? ' aria-current="true"' : ''}></button>`).join('')}
      </div>` : ''}
  `;
}

function actualizarGaleria() {
  const container = document.getElementById('galeria-container');
  if (container) {
    // La galería se vuelve a dibujar entera: si el foco estaba en una
    // flecha o en un puntito (usando el teclado), se devuelve al botón
    // equivalente del HTML nuevo — si no, se perdería en cada cambio.
    const enfocado = document.activeElement;
    let selector = null;
    if (enfocado && container.contains(enfocado)) {
      if (enfocado.classList.contains('galeria-flecha-izq'))      selector = '.galeria-flecha-izq';
      else if (enfocado.classList.contains('galeria-flecha-der')) selector = '.galeria-flecha-der';
      else if (enfocado.classList.contains('galeria-dot'))        selector = `.galeria-dot[data-idx="${indiceFotoActual}"]`;
    }
    container.innerHTML = renderGaleria();
    if (selector) container.querySelector(selector)?.focus();
  }
  if (zoomAbierto) renderZoomModal();
}

function moverGaleria(delta) {
  if (fotosProducto.length < 2) return;
  indiceFotoActual = (indiceFotoActual + delta + fotosProducto.length) % fotosProducto.length;
  actualizarGaleria();
}

function irAFoto(idx) {
  indiceFotoActual = idx;
  actualizarGaleria();
}

function onGaleriaTouchStart(event) {
  touchStartX = event.changedTouches[0].clientX;
}

function onGaleriaTouchEnd(event) {
  if (touchStartX === null) return;
  const delta = event.changedTouches[0].clientX - touchStartX;
  touchStartX = null;
  if (Math.abs(delta) > 40) moverGaleria(delta > 0 ? -1 : 1);
}

function abrirZoom() {
  if (!fotosProducto.length) return;
  zoomAbierto = true;
  renderZoomModal();
}

function cerrarZoom() {
  zoomAbierto = false;
  cerrarModal('zoo');
  const container = document.getElementById('modal-zoom');
  if (container) container.innerHTML = '';
}

function renderZoomModal() {
  const container = document.getElementById('modal-zoom');
  if (!container) return;

  const url      = fotosProducto[indiceFotoActual];
  const multiple = fotosProducto.length > 1;

  // El <dialog> se crea una sola vez al abrir; al pasar de foto solo
  // se reemplaza lo de adentro (si se recreara, se cerraría y volvería
  // a abrir el modal en cada flecha, perdiendo el foco).
  const contenido = `
      <button type="button" class="zoom-cerrar" onclick="cerrarZoomUI()" aria-label="Cerrar">✕</button>
      ${multiple ? `
        <button type="button" class="zoom-flecha zoom-flecha-izq" onclick="moverGaleriaUI(-1)" aria-label="Foto anterior">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>` : ''}
      <img src="${url}" class="zoom-img" alt="${altFotoProducto(indiceFotoActual)}"
           ontouchstart="onGaleriaTouchStartUI(event)" ontouchend="onGaleriaTouchEndUI(event)">
      ${multiple ? `
        <button type="button" class="zoom-flecha zoom-flecha-der" onclick="moverGaleriaUI(1)" aria-label="Foto siguiente">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
        <div class="zoom-contador">${indiceFotoActual + 1} / ${fotosProducto.length}</div>` : ''}
`;

  const existente = document.getElementById('zoo');
  if (existente) {
    // Si se pasó de foto con una flecha, el foco vuelve a esa flecha
    // (el botón viejo se reemplaza y si no el foco se perdería).
    const enfocado = document.activeElement;
    const flecha = enfocado?.classList.contains('zoom-flecha-izq') ? '.zoom-flecha-izq'
                 : enfocado?.classList.contains('zoom-flecha-der') ? '.zoom-flecha-der'
                 : null;
    existente.innerHTML = contenido;
    if (flecha) existente.querySelector(flecha)?.focus();
    return;
  }

  container.innerHTML = `
    <dialog class="zoom-overlay" id="zoo" aria-label="Foto ampliada" onclick="if(event.target.id==='zoo') cerrarZoomUI()">${contenido}</dialog>`;
  abrirModal(document.getElementById('zoo'), cerrarZoom);
}

document.addEventListener('keydown', (event) => {
  if (!zoomAbierto) return;
  // Esc lo maneja el <dialog> nativo (ver abrirModal en theme.js).
  if (event.key === 'ArrowLeft')  moverGaleria(-1);
  if (event.key === 'ArrowRight') moverGaleria(1);
});

/* ================================================================
   SELECTOR DE COMPRA (talle / color / cantidad → agregar al carrito)

   variantesProducto: [{talle, color}] combinaciones reales del
   producto. Si producto_talles tiene filas, esa es la fuente de
   verdad (aunque el stock en sí no se muestra ni se valida acá —
   ver nota en cargarVariantesProducto). Si no hay filas todavía,
   se arma un fallback no validado desde el texto p.talles/p.color.
   ================================================================ */
let variantesProducto = [];
let selTalle    = null;
let selColor    = null;
let cantidadSel = 1;

async function cargarVariantesProducto(productoId) {
  try {
    const { data, error } = await sb
      .from('producto_talles')
      .select('talle, color, precio')
      .eq('producto_id', productoId)
      .eq('activo', true)
      .order('orden', { ascending: true });
    if (!error && data && data.length) {
      return data.map(d => ({ talle: d.talle, color: d.color || '', precio: d.precio ?? null }));
    }
  } catch (_) {}
  return null;
}

function tallesDeVariantes() {
  return [...new Set(variantesProducto.map(v => v.talle).filter(Boolean))];
}

function coloresParaTalle(talle) {
  return [...new Set(
    variantesProducto.filter(v => !talle || v.talle === talle).map(v => v.color).filter(Boolean)
  )];
}

/* La combinación talle/color elegida puede tener su propio precio
   (ver "Stock por combinación" en el modal de edición — pensado para
   productos que en el fondo son la misma prenda pero un talle sale
   distinto, ej. "AG0108"/"AG0108B" del scraper). Si no hay una
   selección completa que matchee una fila con precio propio, se usa
   el precio general del producto como siempre. */
function varianteSeleccionada() {
  if (!variantesProducto.length) return null;
  return variantesProducto.find(v => v.talle === (selTalle || '') && v.color === (selColor || '')) || null;
}

function precioMostrado() {
  const v = varianteSeleccionada();
  const base = (v && v.precio != null) ? v.precio : (productoActual?.precio || 0);
  return Math.round(base * 1.5);
}

function renderSelectorCompra() {
  if (!variantesProducto.length) {
    return `<p style="font-size:0.85rem;color:var(--text-3);margin:1rem 0;">Cargando opciones…</p>`;
  }

  const talles  = tallesDeVariantes();
  const colores = coloresParaTalle(selTalle);

  return `
    <div class="selector-compra">
      ${talles.length ? `
        <div class="attr-group" role="group" aria-label="Talle">
          <span class="attr-label">Talle${selTalle ? `: <strong>${selTalle}</strong>` : ''}</span>
          ${talles.map(t => `
            <button type="button" class="attr-tag selector-chip talle-chip ${selTalle === t ? 'selected' : ''}"
              aria-pressed="${selTalle === t}"
              onclick="seleccionarTalleUI(&quot;${t.replace(/"/g, '&quot;')}&quot;)">${t}</button>
          `).join('')}
        </div>` : ''}
      ${colores.length ? `
        <div class="attr-group" role="group" aria-label="Color">
          <span class="attr-label">Color${selColor ? `: <strong>${nombreLegible(selColor)}</strong>` : ''}</span>
          ${colores.map(c => {
            const hex = hexDeColor(c);
            return `
              <button type="button" class="color-tag selector-chip ${selColor === c ? 'selected' : ''}"
                aria-pressed="${selColor === c}"
                onclick="seleccionarColorUI(&quot;${c.replace(/"/g, '&quot;')}&quot;)">
                <span class="color-dot ${hex ? '' : 'color-dot-generic'}" style="${hex ? `background:${hex}` : ''}"></span>${nombreLegible(c)}
              </button>`;
          }).join('')}
        </div>` : ''}
      <div class="selector-compra-actions">
        <div class="qty-stepper" role="group" aria-label="Cantidad">
          <button type="button" class="btn-qty" onclick="cambiarCantidadSelectorUI(-1)" aria-label="Uno menos">−</button>
          <span id="selector-cantidad" aria-live="polite">${cantidadSel}</span>
          <button type="button" class="btn-qty" onclick="cambiarCantidadSelectorUI(1)" aria-label="Uno más">+</button>
        </div>
        <button type="button" class="btn primary" onclick="agregarAlCarritoDesdeProductoUI()">Agregar al carrito</button>
      </div>
      <div id="selector-error" class="carrito-error" style="display:none"></div>
    </div>`;
}

function actualizarSelectorCompra() {
  const container = document.getElementById('selector-compra-container');
  if (container && productoActual) container.innerHTML = renderSelectorCompra();

  const precioEl = document.getElementById('view-price');
  if (precioEl && productoActual) precioEl.textContent = fmtARS(precioMostrado());
}

function seleccionarTalle(talle) {
  selTalle = talle;
  const disponibles = coloresParaTalle(talle);
  if (selColor && !disponibles.includes(selColor)) selColor = null;
  actualizarSelectorCompra();
}

function seleccionarColor(color) {
  selColor = color;
  actualizarSelectorCompra();
}

function cambiarCantidadSelector(delta) {
  cantidadSel = Math.max(1, cantidadSel + delta);
  const el = document.getElementById('selector-cantidad');
  if (el) el.textContent = cantidadSel;
}

function mostrarErrorSelector(msg) {
  const errorEl = document.getElementById('selector-error');
  if (errorEl) { errorEl.textContent = msg; errorEl.style.display = 'block'; }
}

function agregarAlCarritoDesdeProducto() {
  const p = productoActual;
  if (!p) return;

  const necesitaTalle = tallesDeVariantes().length > 0;
  const necesitaColor = coloresParaTalle(selTalle).length > 0;

  if (necesitaTalle && !selTalle) { mostrarErrorSelector('Elegí un talle'); return; }
  if (necesitaColor && !selColor) { mostrarErrorSelector('Elegí un color'); return; }

  agregarAlCarrito({
    productoId:     p.id,
    nombre:         p.nombre,
    precioUnitario: precioMostrado(),
    imagen:         resolverImagen(p),
    talle:          selTalle || '',
    color:          selColor || '',
    cantidad:       cantidadSel,
  });

  cantidadSel = 1;
}

function renderPrevNextStrip(prev, next) {
  if (!prev && !next) return '';
  return `
    <div class="prod-nav-strip">
      ${prev
        ? `<a class="prod-nav-link prod-nav-prev" href="producto.html?id=${encodeURIComponent(prev.id)}">
             <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
             <span>${nombreLegible(prev.nombre, prev.marca)}</span>
           </a>`
        : `<span></span>`}
      ${next
        ? `<a class="prod-nav-link prod-nav-next" href="producto.html?id=${encodeURIComponent(next.id)}">
             <span>${nombreLegible(next.nombre, next.marca)}</span>
             <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
           </a>`
        : `<span></span>`}
    </div>`;
}

function renderSimilares(marca, lista) {
  if (!marca || !lista || !lista.length) return '';

  return `
    <section class="similares-section">
      <h2 class="similares-title">Más de ${marcaLegible(marca)}</h2>
      <div class="prod-grid">
        ${lista.map(p => {
          if (!isAdmin()) return renderTarjetaProducto(p);
          const enStock = p.stock === true || p.stock === 'in stock';
          return renderTarjetaProducto(p, {
            badges: `<span class="badge ${enStock ? 'stock' : 'nostock'}">${enStock ? 'En stock' : 'Sin stock'}</span>`,
            acciones: '',
          });
        }).join('')}
      </div>
    </section>`;
}


/* ================================================================
   CARGAR PRODUCTO — Supabase (con caché local instantánea)
   ================================================================ */
async function cargarProducto() {
  const id = getProductoId();
  if (!id) { renderNoEncontrado(); return; }

  // Mostrar de inmediato desde caché local, si existe
  const local = localStorage.getItem('solemio-productos');
  let cache = null;
  if (local) {
    try {
      cache = JSON.parse(local);
      const pCache = cache.find(x => x.id === id);
      if (pCache && !noVisibleParaGuest(pCache)) {
        const { prev, next } = calcularVecinos(cache, id);
        const similares       = productosDeMarca(cache, pCache.marca, id);
        productoActual = { ...pCache, imagen: resolverImagen(pCache) };
        fotosProducto  = productoActual.imagen ? [productoActual.imagen] : [];
        indiceFotoActual = 0;
        renderProducto(productoActual, prev, next, similares);
      }
    } catch (_) {}
  }

  // Traer versión actualizada desde la base (en paralelo con los
  // colores personalizados, para que el selector no tenga que esperar
  // dos consultas seguidas para pintar los puntitos bien).
  const [{ data, error }] = await Promise.all([
    sb.from('productos').select('*').eq('id', id).eq('eliminado', false).maybeSingle(),
    cargarColoresPersonalizados(),
  ]);

  if (error) {
    console.warn('Error cargando producto:', error.message);
    return;
  }

  if (!data || noVisibleParaGuest(data)) {
    renderNoEncontrado();
    return;
  }

  productoActual = { ...data, imagen: resolverImagen(data) };
  fotosProducto  = productoActual.imagen ? [productoActual.imagen] : [];
  indiceFotoActual = 0;
  variantesProducto = [];
  selTalle    = null;
  selColor    = null;
  cantidadSel = 1;

  // Render inmediato con los datos que ya tenemos: ni la navegación
  // prev/next (que a veces implica traer TODO el catálogo) ni las
  // variantes de talle/color ni la galería frenan lo que ya se puede
  // mostrar (la foto única de fallback ya está lista, sin red).
  renderProducto(productoActual, null, null, []);

  cargarNavYSimilares(id, cache, data);
  cargarVariantesYActualizar(id, data);
  cargarFotosYActualizar(id);
}

async function cargarFotosYActualizar(id) {
  try {
    const { data: rows, error } = await sb
      .from('producto_fotos')
      .select('url')
      .eq('producto_id', id)
      .order('orden', { ascending: true });

    if (productoActual?.id !== id) return; // el usuario ya navegó a otro producto
    if (!error && rows && rows.length) {
      fotosProducto    = rows.map(r => r.url);
      indiceFotoActual = 0;
      actualizarGaleria();
    }
  } catch (_) {}
}

async function cargarNavYSimilares(id, cache, data) {
  const listaNav       = cache || await obtenerListaNav();
  if (productoActual?.id !== id) return; // el usuario ya navegó a otro producto

  const { prev, next } = calcularVecinos(listaNav, id);
  const similares       = productosDeMarca(listaNav, data.marca, id);
  renderProducto(productoActual, prev, next, similares);
}

async function cargarVariantesYActualizar(id, data) {
  const variantesDB = await cargarVariantesProducto(id);
  if (productoActual?.id !== id) return; // el usuario ya navegó a otro producto

  variantesProducto = combinarVariantesConTexto(variantesDB, data);
  actualizarSelectorCompra();
}

/* producto_talles puede tener filas que solo cubren el talle (color='')
   si se cargaron antes de que existiera la gestión de colores, o si el
   admin todavía no volvió a guardar el producto con la grilla nueva.
   En ese caso se cruzan los talles reales con los colores del campo
   de texto legado, en vez de perder el color por completo. */
async function obtenerListaNav() {
  const { data, error } = await sb
    .from('productos')
    .select('id,nombre,marca,precio,stock,num_stock,imagen_custom,imagen_scraper,disponible,creado_en')
    .eq('eliminado', false)
    .order('id', { ascending: true });
  if (error) { console.warn('Error cargando navegación:', error.message); return []; }
  return data || [];
}

function calcularVecinos(lista, id) {
  const filtrada = lista.filter(x => !noVisibleParaGuest(x));
  const idx       = filtrada.findIndex(x => x.id === id);
  if (idx === -1) return { prev: null, next: null };
  return {
    prev: idx > 0                     ? filtrada[idx - 1] : null,
    next: idx < filtrada.length - 1   ? filtrada[idx + 1] : null,
  };
}

function productosDeMarca(lista, marca, excludeId) {
  if (!marca) return [];
  return lista
    .filter(x => x.marca === marca && x.id !== excludeId && !noVisibleParaGuest(x))
    .slice(0, 8);
}


/* ================================================================
   MODAL DE EDICIÓN / GESTOR DE TALLES + COLORES + STOCK POR COMBINACIÓN

   El stock real vive por combinación talle×color (variantesStockState),
   sincronizado 1:1 con producto_talles(producto_id, talle, color, stock).
   Si el producto no tiene colores cargados, cada talle usa color=''.
   ================================================================ */
let tallesModalState     = [];  // nombres de talle, ej. ['S','M','L']
let coloresModalState    = [];  // nombres de color, ej. ['Negro','Rojo']
let variantesStockState  = {};  // `${talle}||${color}` -> stock (int)
let variantesPrecioState = {};  // `${talle}||${color}` -> precio base (null = usa el precio del producto)
let fotosModalState      = [];  // urls de producto_fotos, en orden
let categoriasModalState = [];  // claves de CATEGORIA_LABELS elegidas, ej. ['bombachas','conjuntos']

/* Mismas categorías que ofrece catalogo.js — un producto puede tener
   varias, se guardan separadas por coma en p.categoria. */
const CATEGORIA_LABELS = {
  conjuntos:   'Conjuntos',
  'corpiños':  'Corpiños',
  bombachas:   'Bombachas',
  pijamas:     'Pijamas & Homewear',
  maternal:    'Maternal & Lactancia',
  modeladora:  'Línea Modeladora & Fajas',
};

function claveVariante(talle, color) { return `${talle}||${color || ''}`; }

// Se llena una vez al abrir el modal (ver cargarCategoriasConocidas) —
// esta página no tiene la lista completa de productos en memoria como
// catalogo.js, así que se pide aparte con una consulta liviana (una
// sola columna) para poder ofrecer categorías creadas desde otro lado.
let categoriasConocidasCache = { ...CATEGORIA_LABELS };

async function cargarCategoriasConocidas() {
  const mapa = { ...CATEGORIA_LABELS };
  const { data, error } = await sb.from('productos').select('categoria').eq('eliminado', false);
  if (!error) {
    (data || []).forEach(p => {
      (p.categoria || '').split(',').map(c => c.trim()).filter(Boolean)
        .forEach(c => { if (!mapa[c]) mapa[c] = c; });
    });
  }
  categoriasConocidasCache = mapa;
}

function renderCategoriaChipsPicker() {
  const container = document.getElementById('categoria-chips-picker');
  if (!container) return;

  const conocidas = { ...categoriasConocidasCache };
  // Si el admin recién tipeó una categoría nueva que todavía no está
  // guardada en ningún producto, igual se muestra ya seleccionada.
  categoriasModalState.forEach(c => { if (!conocidas[c]) conocidas[c] = c; });

  container.innerHTML = Object.entries(conocidas)
    .sort(([, a], [, b]) => a.localeCompare(b, 'es'))
    .map(([valor, label]) => `
      <button type="button" class="attr-tag selector-chip${categoriasModalState.includes(valor) ? ' selected' : ''}"
        onclick="toggleCategoriaModalUI('${valor}')">${label}</button>
    `).join('');
}

function toggleCategoriaModal(valor) {
  const idx = categoriasModalState.indexOf(valor);
  if (idx >= 0) categoriasModalState.splice(idx, 1);
  else          categoriasModalState.push(valor);
  renderCategoriaChipsPicker();
}

function agregarCategoriaNueva() {
  const input = document.getElementById('nueva-categoria-nombre');
  if (!input) return;
  const nombre = input.value.trim();
  if (!nombre) { input.focus(); return; }

  const existente = Object.keys(categoriasConocidasCache).find(c => c.toLowerCase() === nombre.toLowerCase())
    || categoriasModalState.find(c => c.toLowerCase() === nombre.toLowerCase());

  const valor = existente || nombre;
  if (!categoriasModalState.includes(valor)) categoriasModalState.push(valor);
  renderCategoriaChipsPicker();
  input.value = '';
  input.focus();
}

function parsearTallesTexto(str) {
  if (!str) return [];
  return str.split(',')
    .map(t => t.trim())
    .filter(Boolean)
    .map(t => {
      const match = t.match(/^([^(]+)(?:\((\d+)\))?$/);
      if (match) {
        return {
          talle: match[1].trim(),
          stock: match[2] ? parseInt(match[2], 10) : 1
        };
      }
      return { talle: t, stock: 1 };
    });
}

function parsearColoresTexto(str) {
  if (!str) return [];
  return str.split(',').map(c => c.trim()).filter(Boolean);
}

/* Recalcula las claves de variantesStockState para que reflejen
   exactamente el producto cartesiano talles×colores actual,
   conservando el stock ya cargado en las combinaciones que sobreviven. */
function regenerarVariantesGrid() {
  const columnas = coloresModalState.length ? coloresModalState : [''];
  const nuevoStock  = {};
  const nuevoPrecio = {};
  tallesModalState.forEach(talle => {
    columnas.forEach(color => {
      const k = claveVariante(talle, color);
      nuevoStock[k]  = variantesStockState[k] ?? 0;
      nuevoPrecio[k] = variantesPrecioState[k] ?? null;
    });
  });
  variantesStockState  = nuevoStock;
  variantesPrecioState = nuevoPrecio;
}

function renderListaTallesModal() {
  const container = document.getElementById('lista-talles-container');
  if (!container) return;

  if (!tallesModalState.length) {
    container.innerHTML = `
      <div style="font-size:0.78rem; color:var(--text-3); padding:0.5rem; text-align:center; font-style:italic;">
        Sin talles cargados aún. Usá el campo de abajo para agregar talles.
      </div>`;
    return;
  }

  container.innerHTML = tallesModalState.map((t, idx) => `
    <div class="talle-item-row" data-talle="${t.replace(/"/g, '&quot;')}">
      <span class="drag-handle" draggable="true"
        ondragstart="iniciarDragReordenUI(event,'talle')" ondragend="terminarDragReordenUI(event,'talle')"
        title="Arrastrar para reordenar">⠿</span>
      <span class="talle-tag-badge">${t}</span>
      <button type="button" class="btn-quitar-talle" onclick="quitarTalleItem(${idx})" title="Quitar talle ${t}">
        ✕
      </button>
    </div>
  `).join('');
}

function agregarTalleItem() {
  const nombreInput = document.getElementById('nuevo-talle-nombre');
  if (!nombreInput) return;

  const nombre = nombreInput.value.trim();
  if (!nombre) { nombreInput.focus(); return; }

  if (!tallesModalState.some(t => t.toLowerCase() === nombre.toLowerCase())) {
    tallesModalState.push(nombre);
  }

  nombreInput.value = '';
  nombreInput.focus();

  renderListaTallesModal();
  renderVariantesGrid();
}

function quitarTalleItem(idx) {
  if (idx >= 0 && idx < tallesModalState.length) {
    tallesModalState.splice(idx, 1);
    renderListaTallesModal();
    renderVariantesGrid();
  }
}

function agregarTalleRapido(nombre) {
  if (!tallesModalState.some(t => t.toLowerCase() === nombre.toLowerCase())) {
    tallesModalState.push(nombre);
  }
  renderListaTallesModal();
  renderVariantesGrid();
}

function renderListaColoresModal() {
  const container = document.getElementById('lista-colores-container');
  if (!container) return;

  if (!coloresModalState.length) {
    container.innerHTML = `
      <div style="font-size:0.78rem; color:var(--text-3); padding:0.4rem; text-align:center; font-style:italic; width:100%;">
        Sin colores cargados aún. Usá el campo o sugerencias de abajo para agregar.
      </div>`;
    return;
  }

  container.innerHTML = coloresModalState.map((c, idx) => {
    const hex = hexDeColor(c) || '#999999';
    const nombreAttr = c.replace(/"/g, '&quot;');
    return `
      <div class="color-item-chip" data-color="${nombreAttr}">
        <span class="drag-handle" draggable="true"
          ondragstart="iniciarDragReordenUI(event,'color')" ondragend="terminarDragReordenUI(event,'color')"
          title="Arrastrar para reordenar">⠿</span>
        <span class="color-item-swatch-wrap" title="Elegir el color exacto de &quot;${nombreAttr}&quot;">
          <span class="color-item-swatch-dot" style="background:${hex}"></span>
          <input type="color" class="color-item-swatch-input" value="${hex}"
            onchange="cambiarHexColorUI(&quot;${nombreAttr}&quot;, this.value)">
        </span>
        <span class="color-item-name">${c}</span>
        <button type="button" class="btn-quitar-color" onclick="quitarColorItem(${idx})" title="Quitar color ${c}">✕</button>
      </div>`;
  }).join('');
}

async function cambiarHexColor(nombre, hex) {
  await guardarColorPersonalizado(nombre, hex);
  renderListaColoresModal();
}

/* Reordenar arrastrando (talles y colores del modal de edición): el
   handle (⠿) es lo único draggable, así no se dispara sin querer al
   clickear el swatch de color o el botón de quitar. Cambia también el
   orden en que se guarda producto_talles (ver sincronizarTallesDB).

   El nodo arrastrado se mueve de verdad dentro del DOM a medida que
   pasa por encima de los demás (en vez de solo reaccionar al soltar),
   para que el resto se corra en tiempo real dejando el lugar donde va
   a quedar. Nunca se destruye ese nodo mientras dura el arrastre —
   recrearlo con innerHTML cortaría el drag a mitad de camino. Recién
   al soltar se reconstruye el array leyendo el orden final del DOM. */
let dragReordenEl    = null; // nodo .talle-item-row / .color-item-chip que se está arrastrando
let dragReordenLista = null; // 'talle' | 'color'

function iniciarDragReorden(event, lista) {
  dragReordenEl    = event.target.closest('.talle-item-row, .color-item-chip');
  dragReordenLista = lista;
  if (!dragReordenEl) return;

  event.dataTransfer.effectAllowed = 'move';
  try { event.dataTransfer.setData('text/plain', ''); } catch (_) {} // Firefox lo exige para permitir el drag
  // Imagen de arrastre = el ítem completo (talle/color), no el ⠿ solo.
  event.dataTransfer.setDragImage(dragReordenEl, dragReordenEl.offsetWidth / 2, dragReordenEl.offsetHeight / 2);

  requestAnimationFrame(() => dragReordenEl?.classList.add('dragging'));
}

/* Ubica, de los ítems del contenedor, cuál está más cerca del cursor
   y devuelve el elemento antes del cual habría que insertar el que se
   está arrastrando (o null para ir al final). Funciona tanto en listas
   de una columna (talles) como en chips que arman varias filas por
   wrap (colores). */
function elementoDragMasCercano(container, lista, x, y) {
  const selector = lista === 'talle' ? '.talle-item-row' : '.color-item-chip';
  const items = [...container.querySelectorAll(selector)].filter(el => el !== dragReordenEl);
  if (!items.length) return null;

  let masCercano = null;
  let menorDist  = Infinity;
  items.forEach(el => {
    const box = el.getBoundingClientRect();
    const dist = Math.hypot(x - (box.left + box.width / 2), y - (box.top + box.height / 2));
    if (dist < menorDist) { menorDist = dist; masCercano = el; }
  });

  const box = masCercano.getBoundingClientRect();
  const antes = x < box.left + box.width / 2;
  return antes ? masCercano : masCercano.nextElementSibling;
}

function sobreContenedorDrag(event, lista) {
  event.preventDefault(); // habilita soltar acá
  if (!dragReordenEl || dragReordenLista !== lista) return;

  const container  = event.currentTarget;
  const referencia = elementoDragMasCercano(container, lista, event.clientX, event.clientY);
  if (referencia === dragReordenEl) return;

  if (referencia == null) container.appendChild(dragReordenEl);
  else                    container.insertBefore(dragReordenEl, referencia);
}

function terminarDragReorden(event, lista) {
  dragReordenEl?.classList.remove('dragging');

  const containerId = lista === 'talle' ? 'lista-talles-container' : 'lista-colores-container';
  const selector    = lista === 'talle' ? '.talle-item-row'        : '.color-item-chip';
  const atributo    = lista === 'talle' ? 'talle'                  : 'color';
  const container   = document.getElementById(containerId);

  if (container) {
    const nuevoOrden = [...container.querySelectorAll(selector)].map(el => el.dataset[atributo]);
    if (lista === 'talle') tallesModalState = nuevoOrden;
    else                   coloresModalState = nuevoOrden;
  }

  dragReordenEl    = null;
  dragReordenLista = null;

  // Reconstruye igual desde el estado (no solo el DOM ya movido) para
  // que los índices de los botones "quitar" queden correctos.
  if (lista === 'talle') renderListaTallesModal(); else renderListaColoresModal();
  renderVariantesGrid();
}

function agregarColorItem() {
  const input = document.getElementById('nuevo-color-nombre');
  if (!input) return;
  const nombre = input.value.trim();
  if (!nombre) { input.focus(); return; }

  if (!coloresModalState.some(c => c.toLowerCase() === nombre.toLowerCase())) {
    coloresModalState.push(nombre);
    renderListaColoresModal();
    renderVariantesGrid();
  }
  input.value = '';
  input.focus();
}

function quitarColorItem(idx) {
  if (idx >= 0 && idx < coloresModalState.length) {
    coloresModalState.splice(idx, 1);
    renderListaColoresModal();
    renderVariantesGrid();
  }
}

function agregarColorRapido(nombre) {
  if (!coloresModalState.some(c => c.toLowerCase() === nombre.toLowerCase())) {
    coloresModalState.push(nombre);
    renderListaColoresModal();
    renderVariantesGrid();
  }
}

/* Grilla de stock: filas = talles, columnas = colores (o una sola
   columna "Stock" si el producto no usa colores). */
function renderVariantesGrid() {
  const container = document.getElementById('variantes-grid-container');
  if (!container) return;

  regenerarVariantesGrid();

  if (!tallesModalState.length) {
    container.innerHTML = `
      <div style="font-size:0.78rem; color:var(--text-3); padding:0.5rem; text-align:center; font-style:italic;">
        Agregá al menos un talle para poder cargar el stock.
      </div>`;
    actualizarResumenVariantes();
    return;
  }

  const columnas = coloresModalState.length ? coloresModalState : [''];
  const precioBase = parseFloat(document.getElementById('p-precio')?.value) || 0;

  container.innerHTML = `
    <table class="variantes-grid-table">
      <thead>
        <tr>
          <th></th>
          ${columnas.map(c => `<th>${c || 'Stock'}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${tallesModalState.map(talle => `
          <tr>
            <th class="variantes-grid-rowhead">${talle}</th>
            ${columnas.map(color => {
              const k = claveVariante(talle, color);
              const talleAttr = talle.replace(/"/g, '&quot;');
              const colorAttr = color.replace(/"/g, '&quot;');
              const precioVariante = variantesPrecioState[k];
              return `<td>
                <input type="number" min="0" class="variante-stock-input"
                  value="${variantesStockState[k] ?? 0}"
                  title="Stock de ${talle}${color ? ` · ${color}` : ''}"
                  oninput="actualizarVarianteStock(this, &quot;${talleAttr}&quot;, &quot;${colorAttr}&quot;)">
                <input type="number" min="0" class="variante-precio-input"
                  value="${precioVariante ?? ''}"
                  placeholder="$${precioBase || 0}"
                  title="Precio especial para esta combinación — vacío usa el precio del producto ($${precioBase || 0})"
                  oninput="actualizarVariantePrecio(this, &quot;${talleAttr}&quot;, &quot;${colorAttr}&quot;)">
              </td>`;
            }).join('')}
          </tr>
        `).join('')}
      </tbody>
    </table>`;

  actualizarResumenVariantes();
}

function actualizarVarianteStock(input, talle, color) {
  variantesStockState[claveVariante(talle, color)] = Math.max(0, parseInt(input.value, 10) || 0);
  actualizarResumenVariantes();
}

function actualizarVariantePrecio(input, talle, color) {
  const valor = parseFloat(input.value);
  variantesPrecioState[claveVariante(talle, color)] = (input.value === '' || isNaN(valor)) ? null : valor;
}

function actualizarResumenVariantes() {
  const total = Object.values(variantesStockState).reduce((acc, v) => acc + (parseInt(v, 10) || 0), 0);

  const resumenEl = document.getElementById('talles-resumen-stock');
  if (resumenEl) {
    resumenEl.textContent = tallesModalState.length
      ? `${tallesModalState.length} talle${tallesModalState.length !== 1 ? 's' : ''}`
        + (coloresModalState.length ? ` × ${coloresModalState.length} color${coloresModalState.length !== 1 ? 'es' : ''}` : '')
        + ` · Total: ${total} u.`
      : 'Sin talles';
  }

  const numStockInput = document.getElementById('p-num-stock');
  if (numStockInput && tallesModalState.length > 0) {
    numStockInput.value = total;
    actualizarBadgeStock(total);
  }
}

/* Sincroniza producto_talles con el estado actual del modal
   (tallesModalState × coloresModalState × variantesStockState). */
async function sincronizarTallesDB(productoId) {
  if (!productoId) return;
  try {
    const columnas = coloresModalState.length ? coloresModalState : [''];
    const filas = [];
    let orden = 0;
    tallesModalState.forEach(talle => {
      columnas.forEach(color => {
        filas.push({
          producto_id: productoId,
          talle,
          color,
          stock: variantesStockState[claveVariante(talle, color)] ?? 0,
          precio: variantesPrecioState[claveVariante(talle, color)] ?? null,
          activo: true,
          orden: orden++
        });
      });
    });

    const { data: existentes, error: errSelect } = await sb
      .from('producto_talles')
      .select('id, talle, color')
      .eq('producto_id', productoId);

    if (errSelect) return;

    const clavesNuevas = new Set(filas.map(f => claveVariante(f.talle, f.color)));
    const idsAEliminar = (existentes || [])
      .filter(ex => !clavesNuevas.has(claveVariante(ex.talle, ex.color || '')))
      .map(ex => ex.id);

    if (idsAEliminar.length) {
      await sb.from('producto_talles').delete().in('id', idsAEliminar);
    }

    if (filas.length) {
      await sb.from('producto_talles').upsert(filas, { onConflict: 'producto_id,talle,color' });
    }
  } catch (err) {
    console.warn('Sincronización producto_talles opcional:', err);
  }
}

/* ================================================================
   GESTOR DE GALERÍA DE FOTOS (MODAL)

   Si el producto tiene fotos acá, la página de detalle muestra un
   carrusel con zoom en vez de la foto única (imagen_custom /
   imagen_scraper), que sigue funcionando como antes para productos
   sin galería todavía.
   ================================================================ */
function renderListaFotosModal() {
  const container = document.getElementById('lista-fotos-container');
  if (!container) return;

  if (!fotosModalState.length) {
    container.innerHTML = `
      <div style="font-size:0.78rem; color:var(--text-3); padding:0.5rem; text-align:center; font-style:italic;">
        Sin fotos en la galería todavía — se usa la foto única de más abajo.
      </div>`;
    renderPreviewFoto();
    return;
  }

  container.innerHTML = fotosModalState.map((url, idx) => `
    <div class="foto-item-row">
      <img src="${url}" class="foto-item-thumb" alt="Foto ${idx + 1}" onerror="this.style.opacity='0.25'">
      <span class="foto-item-url" title="${url}">${url}</span>
      <button type="button" class="btn-chip" onclick="moverFotoItem(${idx},-1)" ${idx === 0 ? 'disabled' : ''} title="Subir">↑</button>
      <button type="button" class="btn-chip" onclick="moverFotoItem(${idx},1)" ${idx === fotosModalState.length - 1 ? 'disabled' : ''} title="Bajar">↓</button>
      <button type="button" class="btn-quitar-talle" onclick="quitarFotoItem(${idx})" title="Quitar">✕</button>
    </div>
  `).join('');
  renderPreviewFoto();
}

/* ================================================================
   PREVIEW DE FOTO (panel lateral del modal) — muestra la galería si
   hay (fotosModalState) o si no la foto única (custom/scraper), para
   que el admin pueda ver el producto y usar el cuentagotas nativo del
   selector de color (input type=color) contra la imagen sin tener que
   ir y venir del catálogo. Carrusel simple si hay más de una foto.
   ================================================================ */
let previewFotoIdx = 0;

function previewFotosLista() {
  if (fotosModalState.length) return fotosModalState;
  const custom  = document.getElementById('p-imagen-custom')?.value.trim();
  const scraper = document.getElementById('p-imagen-scraper')?.value.trim();
  const url = custom || scraper;
  return url ? [url] : [];
}

function renderPreviewFoto() {
  const wrap = document.getElementById('prod-preview-photo');
  if (!wrap) return;

  const fotos = previewFotosLista();
  if (previewFotoIdx >= fotos.length) previewFotoIdx = 0;

  if (!fotos.length) {
    wrap.innerHTML = `<div class="prod-preview-ph">${ICON.shoe}</div>`;
  } else {
    const url      = fotos[previewFotoIdx];
    const multiple = fotos.length > 1;
    wrap.innerHTML = `
      <img src="${url}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">
      <div class="prod-preview-ph" style="display:none">${ICON.shoe}</div>
      ${multiple ? `
        <button type="button" class="prod-preview-flecha prod-preview-flecha-izq" onclick="moverPreviewFotoUI(-1)" aria-label="Foto anterior">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button type="button" class="prod-preview-flecha prod-preview-flecha-der" onclick="moverPreviewFotoUI(1)" aria-label="Foto siguiente">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>` : ''}
    `;
  }

  const dots = document.getElementById('prod-preview-dots');
  if (dots) {
    dots.innerHTML = fotos.length > 1
      ? fotos.map((_, i) => `<button type="button" class="prod-preview-dot ${i === previewFotoIdx ? 'activo' : ''}" onclick="irAPreviewFotoUI(${i})" aria-label="Foto ${i + 1}"></button>`).join('')
      : '';
  }
}

function moverPreviewFoto(delta) {
  const fotos = previewFotosLista();
  if (fotos.length < 2) return;
  previewFotoIdx = (previewFotoIdx + delta + fotos.length) % fotos.length;
  renderPreviewFoto();
}

function irAPreviewFoto(idx) {
  previewFotoIdx = idx;
  renderPreviewFoto();
}

/* Cuentagotas nativo del navegador (Chrome/Edge de escritorio; no
   soportado en Firefox/Safari) — deja tomar cualquier pixel de la
   pantalla, no solo de la foto, así que también sirve contra fotos
   ampliadas en otra pestaña. El resultado se muestra con un botón
   para aplicarlo directo a uno de los colores ya cargados. */
async function usarCuentagotas() {
  const resultadoEl = document.getElementById('prod-eyedropper-resultado');
  if (!('EyeDropper' in window)) {
    if (resultadoEl) {
      resultadoEl.innerHTML = `Tu navegador no soporta el cuentagotas (funciona en Chrome/Edge de escritorio).`;
    }
    return;
  }

  try {
    const { sRGBHex } = await new window.EyeDropper().open();
    if (!resultadoEl) return;

    resultadoEl.innerHTML = `
      <span class="prod-eyedropper-swatch" style="background:${sRGBHex}"></span>
      <span>${sRGBHex}</span>
      ${coloresModalState.length ? `
        <select id="prod-eyedropper-color" style="font-size:0.72rem;padding:0.15rem 0.3rem">
          ${coloresModalState.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('')}
        </select>
        <button type="button" class="btn-chip" onclick="aplicarCuentagotasUI('${sRGBHex}')">Usar</button>
      ` : ''}
    `;
  } catch (_) {
    // el admin canceló el cuentagotas (Escape / click afuera) — no hacer nada
  }
}

async function aplicarCuentagotas(hex) {
  const nombre = document.getElementById('prod-eyedropper-color')?.value;
  if (!nombre) return;
  await cambiarHexColor(nombre, hex);
}

function agregarFotoItem() {
  const input = document.getElementById('nueva-foto-url');
  if (!input) return;
  const url = input.value.trim();
  if (!url) { input.focus(); return; }
  if (!/^https?:\/\//.test(url)) { alert('La URL de la foto tiene que empezar con http:// o https://'); return; }

  fotosModalState.push(url);
  input.value = '';
  input.focus();
  renderListaFotosModal();
}

/* Sube a Supabase Storage las fotos elegidas y las agrega a la galería
   (se guardan en producto_fotos recién al apretar Guardar, como las URLs). */
async function subirFotosArchivo(input) {
  const archivos = [...(input.files || [])];
  input.value = '';   // para poder volver a elegir el mismo archivo
  if (!archivos.length) return;

  const boton  = document.getElementById('btn-subir-foto');
  const estado = document.getElementById('subir-foto-estado');
  if (boton) boton.disabled = true;

  const marca   = document.getElementById('p-marca')?.value.trim();
  const errores = [];
  for (const [i, file] of archivos.entries()) {
    if (estado) estado.textContent = `Subiendo ${i + 1} de ${archivos.length}…`;
    try {
      fotosModalState.push(await subirFotoProducto(file, marca));
      renderListaFotosModal();
    } catch (err) {
      console.error('[SUBIR FOTO]', err);
      errores.push(`${file.name}: ${err.message || err}`);
    }
  }

  if (boton) boton.disabled = false;
  if (estado) estado.textContent = errores.length ? '' : 'Listo — acordate de Guardar';
  if (errores.length) alert('No se pudieron subir algunas fotos:\n' + errores.join('\n'));
}

function quitarFotoItem(idx) {
  if (idx >= 0 && idx < fotosModalState.length) {
    fotosModalState.splice(idx, 1);
    renderListaFotosModal();
  }
}

function moverFotoItem(idx, delta) {
  const nuevoIdx = idx + delta;
  if (nuevoIdx < 0 || nuevoIdx >= fotosModalState.length) return;
  [fotosModalState[idx], fotosModalState[nuevoIdx]] = [fotosModalState[nuevoIdx], fotosModalState[idx]];
  renderListaFotosModal();
}

async function cargarFotosModal(productoId) {
  if (!productoId) return;
  try {
    const { data, error } = await sb
      .from('producto_fotos')
      .select('url')
      .eq('producto_id', productoId)
      .order('orden', { ascending: true });
    if (!error && data) {
      fotosModalState = data.map(d => d.url);
      renderListaFotosModal();
    }
  } catch (_) {}
}

/* Reemplaza toda la galería del producto por el estado actual del
   modal (más simple que un upsert con orden: es una lista corta). */
async function sincronizarFotosDB(productoId) {
  if (!productoId) return;
  try {
    await sb.from('producto_fotos').delete().eq('producto_id', productoId);
    if (fotosModalState.length) {
      const filas = fotosModalState.map((url, idx) => ({ producto_id: productoId, url, orden: idx }));
      await sb.from('producto_fotos').insert(filas);
    }
  } catch (err) {
    console.warn('Sincronización producto_fotos opcional:', err);
  }
}

/* ================================================================
   MODAL DE EDICIÓN
   ================================================================ */
async function openProdModal() {
  const p = productoActual;
  if (!p || !isAdmin()) return;

  await cargarColoresPersonalizados();
  await cargarCategoriasConocidas();

  const seedTalles   = parsearTallesTexto(p?.talles || '');
  tallesModalState   = seedTalles.map(t => t.talle);
  coloresModalState  = parsearColoresTexto(p?.color || '');
  variantesStockState = {};
  variantesPrecioState = {};
  seedTalles.forEach(t => { variantesStockState[claveVariante(t.talle, '')] = t.stock; });
  fotosModalState = [];
  previewFotoIdx = 0;
  categoriasModalState = (p?.categoria || '').split(',').map(c => c.trim()).filter(Boolean);

  document.getElementById('modal-prod').innerHTML = `
    <dialog class="modal-overlay" id="mpo" aria-labelledby="mpo-titulo" onclick="if(event.target.id==='mpo') closeProdModal()">
      <div class="modal prod-modal-grande">
        <div class="modal-title" id="mpo-titulo">${ICON.edit} Editar producto</div>
        <div class="prod-modal-body">
        <div class="prod-modal-form">

        <div class="field">
          <label for="p-nombre">Nombre</label>
          <input id="p-nombre" type="text" value="${p?.nombre || ''}">
        </div>
        <div class="field-row">
          <div class="field">
            <label for="p-marca">Marca</label>
            <input id="p-marca" type="text" value="${p?.marca || ''}">
          </div>
          <div class="field">
            <label for="p-precio">Precio ($)</label>
            <input id="p-precio" type="number" value="${p?.precio || ''}">
          </div>
        </div>
        <div class="field">
          <span class="field-label" id="p-categorias-titulo">Categorías
            <span style="font-size:.72rem;color:var(--text-3);font-weight:400"> — podés elegir más de una</span>
          </span>
          <div class="selector-compra" id="categoria-chips-picker" role="group" aria-labelledby="p-categorias-titulo" style="margin:0"></div>
          <div style="display:flex; gap:0.4rem; align-items:center; margin-top:0.5rem;">
            <input type="text" id="nueva-categoria-nombre" placeholder="Crear categoría nueva…" style="flex:1; min-width:120px;" onkeydown="if(event.key==='Enter'){event.preventDefault();agregarCategoriaNuevaUI();}">
            <button type="button" class="btn sm primary" onclick="agregarCategoriaNuevaUI()" style="flex-shrink:0;">
              + Crear
            </button>
          </div>
        </div>

        <!-- SECCIÓN GESTIÓN DE COLORES -->
        <div class="field colores-manager-section">
          <label style="margin:0 0 0.35rem; font-weight:600; font-size:0.85rem;">Colores disponibles</label>
          <p style="font-size:0.74rem; color:var(--text-2); margin-top:0; margin-bottom:0.6rem; line-height:1.4;">
            Agregá o quitá colores disponibles para este producto:
          </p>

          <div id="lista-colores-container" class="colores-chips-list" ondragover="sobreContenedorDragUI(event,'color')" ondrop="event.preventDefault()"></div>

          <div style="display:flex; gap:0.4rem; align-items:center; margin-top:0.65rem;">
            <input type="text" id="nuevo-color-nombre" placeholder="Ej: Negro, Blanco, Rosa…" style="flex:1; min-width:120px;" onkeydown="if(event.key==='Enter'){event.preventDefault();agregarColorItem();}">
            <button type="button" class="btn sm primary" onclick="agregarColorItem()" style="flex-shrink:0;">
              + Agregar
            </button>
          </div>

          <div style="display:flex; gap:0.3rem; flex-wrap:wrap; margin-top:0.5rem; align-items:center;">
            <span style="font-size:0.7rem; color:var(--text-3);">Sugerencias:</span>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Negro')"><span class="color-dot-sm" style="background:#1a1a1a"></span>Negro</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Blanco')"><span class="color-dot-sm" style="background:#ffffff"></span>Blanco</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Rojo')"><span class="color-dot-sm" style="background:#c0392b"></span>Rojo</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Rosa')"><span class="color-dot-sm" style="background:#e8a0bf"></span>Rosa</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Nude')"><span class="color-dot-sm" style="background:#e3c2a5"></span>Nude</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Beige')"><span class="color-dot-sm" style="background:#d8c3a5"></span>Beige</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Bordo')"><span class="color-dot-sm" style="background:#7b1e3a"></span>Bordó</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Azul')"><span class="color-dot-sm" style="background:#2b4c8c"></span>Azul</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Gris')"><span class="color-dot-sm" style="background:#9c9c9c"></span>Gris</button>
            <button type="button" class="btn-chip color-chip-btn" onclick="agregarColorRapido('Animal print')"><span class="color-dot-sm" style="background:#a67b5b"></span>Animal print</button>
          </div>
        </div>

        <!-- SECCIÓN GESTIÓN DE TALLES -->
        <div class="field talles-manager-section">
          <label style="margin:0 0 0.35rem; font-weight:600; font-size:0.85rem;">Talles disponibles</label>
          <p style="font-size:0.74rem; color:var(--text-2); margin-top:0; margin-bottom:0.6rem; line-height:1.4;">
            Agregá o quitá los talles que tiene este producto:
          </p>

          <div id="lista-talles-container" class="talles-grid-list" ondragover="sobreContenedorDragUI(event,'talle')" ondrop="event.preventDefault()"></div>

          <div style="display:flex; gap:0.4rem; align-items:center; margin-top:0.65rem;">
            <input type="text" id="nuevo-talle-nombre" placeholder="Ej: 90, M, S…" style="flex:1; min-width:80px;" onkeydown="if(event.key==='Enter'){event.preventDefault();agregarTalleItem();}">
            <button type="button" class="btn sm primary" onclick="agregarTalleItem()" style="flex-shrink:0;">
              + Agregar
            </button>
          </div>

          <div style="display:flex; gap:0.3rem; flex-wrap:wrap; margin-top:0.5rem; align-items:center;">
            <span style="font-size:0.7rem; color:var(--text-3);">Sugerencias:</span>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('85')">85</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('90')">90</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('95')">95</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('100')">100</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('105')">105</button>
            <span style="font-size:0.7rem; color:var(--text-3);">|</span>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('S')">S</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('M')">M</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('L')">L</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('XL')">XL</button>
            <button type="button" class="btn-chip" onclick="agregarTalleRapido('Único')">Único</button>
          </div>
        </div>

        <!-- SECCIÓN STOCK POR COMBINACIÓN -->
        <div class="field talles-manager-section">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
            <label style="margin:0; font-weight:600; font-size:0.85rem;">Stock por combinación</label>
            <span style="font-size:0.75rem; color:var(--text-3);" id="talles-resumen-stock">Cargando…</span>
          </div>
          <p style="font-size:0.74rem; color:var(--text-2); margin-top:0; margin-bottom:0.6rem; line-height:1.4;">
            Cargá la cantidad real disponible de cada talle (y color, si aplica):
          </p>
          <div id="variantes-grid-container" class="variantes-grid-wrap"></div>
        </div>

        <div class="field-row">
          <div class="field">
            <label for="p-num-stock">Cantidad total en stock</label>
            <input id="p-num-stock" type="number" min="0" placeholder="0"
              value="${p?.num_stock ?? ''}"
              oninput="actualizarBadgeStock(this.value)">
          </div>
          <div class="field">
            <span class="field-label">Estado</span>
            <div id="p-stock-badge" style="padding:.5rem .75rem;border:1px solid var(--border-md);border-radius:var(--radius);background:var(--bg);font-size:.85rem;display:flex;align-items:center;gap:.4rem">
              ${(p?.num_stock ?? 0) > 0
                ? `<span style="color:var(--green)">● En stock (${p?.num_stock})</span>`
                : `<span style="color:var(--red)">● Sin stock</span>`}
            </div>
          </div>
        </div>

        <!-- SECCIÓN GALERÍA DE FOTOS -->
        <div class="field talles-manager-section">
          <label style="margin:0 0 0.35rem; font-weight:600; font-size:0.85rem;">Galería de fotos</label>
          <p style="font-size:0.74rem; color:var(--text-2); margin-top:0; margin-bottom:0.6rem; line-height:1.4;">
            Si cargás fotos acá, en la página de detalle se muestran en un carrusel con zoom
            (en vez de la foto única de abajo). El orden de la lista es el orden del carrusel.
          </p>

          <div id="lista-fotos-container" class="fotos-grid-list"></div>

          <div style="display:flex; gap:0.4rem; align-items:center; margin-top:0.65rem;">
            <input type="url" id="nueva-foto-url" placeholder="https://…" style="flex:1;"
              onkeydown="if(event.key==='Enter'){event.preventDefault();agregarFotoItem();}">
            <button type="button" class="btn sm primary" onclick="agregarFotoItem()" style="flex-shrink:0;">
              + Agregar
            </button>
          </div>
          <div style="display:flex; gap:0.4rem; align-items:center; margin-top:0.4rem;">
            <input type="file" id="nueva-foto-archivo" accept="image/*" multiple hidden
              onchange="subirFotosArchivoUI(this)">
            <button type="button" id="btn-subir-foto" class="btn sm" style="flex-shrink:0;"
              onclick="document.getElementById('nueva-foto-archivo').click()">
              Subir foto desde la compu/celu
            </button>
            <span id="subir-foto-estado" style="font-size:0.74rem; color:var(--text-2);"></span>
          </div>
        </div>

        <div class="field">
          <label for="p-imagen-custom">Foto custom
            <span style="font-size:.72rem;color:var(--text-3);font-weight:400">
              — reemplaza la foto del scraper en el catálogo
            </span>
          </label>
          <input id="p-imagen-custom" type="url" placeholder="https://…" value="${p?.imagen_custom || ''}"
            oninput="renderPreviewFoto()">
          ${p?.imagen_custom
            ? `<img src="${p.imagen_custom}" style="margin-top:.4rem;max-height:80px;border-radius:6px;object-fit:cover" alt="preview custom">`
            : ''}
        </div>
        <div class="field">
          <label for="p-imagen-scraper">Foto del scraper
            <span style="font-size:.72rem;color:var(--text-3);font-weight:400">
              — la trae el script automáticamente
            </span>
          </label>
          <input id="p-imagen-scraper" type="url" placeholder="https://…" value="${p?.imagen_scraper || p?.imagen || ''}"
            oninput="renderPreviewFoto()">
        </div>

        <div class="field" style="display:flex;align-items:center;gap:.5rem">
          <input type="checkbox" id="p-destacado" ${p?.destacado ? 'checked' : ''}
            style="width:auto;accent-color:var(--text)">
          <label for="p-destacado" style="margin:0;cursor:pointer">
            Destacado (aparece en la sección "Destacados" del sitio)
          </label>
        </div>

        <div class="field" style="display:flex;align-items:center;gap:.5rem">
          <input type="checkbox" id="p-disponible" ${(p?.disponible ?? true) ? 'checked' : ''}
            style="width:auto;accent-color:var(--text)">
          <label for="p-disponible" style="margin:0;cursor:pointer">
            Disponible (visible y comprable para el cliente, aunque la cantidad cargada sea 0)
          </label>
        </div>

        </div><!-- /prod-modal-form -->

        <div class="prod-modal-preview">
          <div class="prod-preview-photo" id="prod-preview-photo"></div>
          <div class="prod-preview-dots" id="prod-preview-dots"></div>
          <button type="button" class="btn sm ghost" id="prod-eyedropper-btn" onclick="usarCuentagotasUI()">
            🎨 Cuentagotas
          </button>
          <div class="prod-eyedropper-resultado" id="prod-eyedropper-resultado"></div>
          <p class="prod-preview-hint">
            Así se ve la foto del producto — usalo de referencia para elegir
            los colores de arriba.
          </p>
        </div>
        </div><!-- /prod-modal-body -->

        <div class="modal-footer">
          <button class="btn ghost" onclick="closeProdModal()">Cancelar</button>
          <button class="btn primary" onclick="saveProd()">${ICON.check} Guardar</button>
        </div>
      </div>
    </dialog>`;

  renderCategoriaChipsPicker();
  renderListaColoresModal();
  renderListaTallesModal();
  renderVariantesGrid();
  renderListaFotosModal();
  abrirModal(document.getElementById('mpo'), closeProdModal);
  cargarFotosModal(p?.id);

  // Si hay filas cargadas en producto_talles, son la fuente de verdad
  // (reemplazan lo parseado del texto legado de p.talles/p.color)
  if (p?.id) {
    try {
      const { data, error } = await sb
        .from('producto_talles')
        .select('talle, color, stock, precio')
        .eq('producto_id', p.id)
        .eq('activo', true)
        .order('orden', { ascending: true });

      if (!error && data && data.length > 0) {
        const talles  = [];
        const colores = [];
        const stockPorTalle  = {};
        const precioPorTalle = {};
        variantesStockState  = {};
        variantesPrecioState = {};
        data.forEach(d => {
          if (!talles.includes(d.talle)) talles.push(d.talle);
          const color = d.color || '';
          if (color && !colores.includes(color)) colores.push(color);
          stockPorTalle[d.talle]  = d.stock ?? 0;
          precioPorTalle[d.talle] = d.precio ?? null;
          variantesStockState[claveVariante(d.talle, color)]  = d.stock ?? 0;
          variantesPrecioState[claveVariante(d.talle, color)] = d.precio ?? null;
        });
        tallesModalState = talles;

        if (colores.length) {
          coloresModalState = colores;
        } else if (coloresModalState.length) {
          // Las filas de producto_talles todavía no tienen color
          // cargado (vienen de antes de esa función), pero el texto
          // legado sí tiene colores: se cruzan para no perder el
          // stock/precio ya cargado (se copia a cada color, el admin
          // lo ajusta después si corresponde uno distinto por color).
          variantesStockState  = {};
          variantesPrecioState = {};
          talles.forEach(t => {
            coloresModalState.forEach(c => {
              variantesStockState[claveVariante(t, c)]  = stockPorTalle[t] ?? 0;
              variantesPrecioState[claveVariante(t, c)] = precioPorTalle[t] ?? null;
            });
          });
        }

        renderListaColoresModal();
        renderListaTallesModal();
        renderVariantesGrid();
      }
    } catch (_) {}
  }
}

function closeProdModal() {
  cerrarModal('mpo');
  document.getElementById('modal-prod').innerHTML = '';
}

function actualizarBadgeStock(val) {
  const n     = parseInt(val) || 0;
  const badge = document.getElementById('p-stock-badge');
  if (!badge) return;
  badge.innerHTML = n > 0
    ? `<span style="color:var(--green)">● En stock (${n})</span>`
    : `<span style="color:var(--red)">● Sin stock</span>`;
}

async function persistirProducto(p) {
  if (!isAdmin()) { console.warn('Acceso denegado'); return false; }

  p.nombre         = String(p.nombre         || '').slice(0, 200).trim();
  p.marca          = String(p.marca          || '').slice(0, 100).trim();
  p.color          = String(p.color          || '').slice(0, 100).trim();
  p.talles         = String(p.talles         || '').slice(0, 100).trim();
  p.precio         = Math.max(0, parseFloat(p.precio)  || 0);
  p.num_stock      = Math.max(0, parseInt(p.num_stock) || 0);
  p.imagen_custom  = (p.imagen_custom  || '').trim();
  p.imagen_scraper = (p.imagen_scraper || '').trim();
  if (p.imagen_custom  && !/^https?:\/\//.test(p.imagen_custom))  p.imagen_custom  = '';
  if (p.imagen_scraper && !/^https?:\/\//.test(p.imagen_scraper)) p.imagen_scraper = '';

  const { imagen: _img, ...fila } = p;

  const { error } = await sb
    .from('productos')
    .upsert(fila, { onConflict: 'id' });

  if (error) {
    console.warn('Error guardando producto:', error.message);
    alert(`No se pudo guardar el producto.\n(${error.message})`);
    return false;
  }

  // Mantener sincronizada la caché local que también usa catalogo.js
  try {
    const local = localStorage.getItem('solemio-productos');
    if (local) {
      const cache = JSON.parse(local);
      const idx   = cache.findIndex(x => x.id === fila.id);
      const conImagen = { ...fila, imagen: resolverImagen(fila) };
      if (idx >= 0) cache[idx] = conImagen; else cache.unshift(conImagen);
      localStorage.setItem('solemio-productos', JSON.stringify(cache));
    }
  } catch (_) {}

  return true;
}

async function saveProd() {
  const nombre = document.getElementById('p-nombre').value.trim();
  if (!nombre) { alert('El nombre es obligatorio'); return; }

  const strTalles = tallesModalState.join(', ');
  const strColor  = coloresModalState.join(', ');
  const num_stock = tallesModalState.length > 0
    ? Object.values(variantesStockState).reduce((acc, v) => acc + (parseInt(v, 10) || 0), 0)
    : (parseInt(document.getElementById('p-num-stock').value, 10) || 0);

  const p = {
    id:             productoActual.id,
    nombre,
    marca:          document.getElementById('p-marca').value.trim(),
    precio:         parseFloat(document.getElementById('p-precio').value) || 0,
    categoria:      categoriasModalState.join(',') || null,
    color:          strColor,
    talles:         strTalles,
    num_stock,
    stock:          num_stock > 0,
    imagen_custom:  document.getElementById('p-imagen-custom').value.trim(),
    imagen_scraper: document.getElementById('p-imagen-scraper').value.trim(),
    destacado:      document.getElementById('p-destacado')?.checked || false,
    disponible:     document.getElementById('p-disponible')?.checked ?? true,
  };

  // Si hay galería pero no foto única, la miniatura del catálogo usa
  // la primera foto de la galería (no todo el sitio sabe leer la galería).
  if (!p.imagen_custom && !p.imagen_scraper && fotosModalState.length) {
    p.imagen_scraper = fotosModalState[0];
  }

  const ok = await persistirProducto(p);
  if (!ok) return;

  // Sincronizar en tabla producto_talles si está disponible
  await sincronizarTallesDB(p.id);
  await sincronizarFotosDB(p.id);

  closeProdModal();
  await cargarProducto();   // refresca la página con los datos ya guardados
}

// Exponer funciones para los onclick del modal
window.toggleCategoriaModalUI  = toggleCategoriaModal;
window.agregarCategoriaNuevaUI = agregarCategoriaNueva;
window.agregarTalleItem        = agregarTalleItem;
window.quitarTalleItem         = quitarTalleItem;
window.agregarTalleRapido      = agregarTalleRapido;
window.agregarColorItem        = agregarColorItem;
window.quitarColorItem         = quitarColorItem;
window.agregarColorRapido      = agregarColorRapido;
window.actualizarVarianteStock = actualizarVarianteStock;
window.actualizarVariantePrecio = actualizarVariantePrecio;
window.renderPreviewFoto        = renderPreviewFoto;
window.moverPreviewFotoUI       = moverPreviewFoto;
window.irAPreviewFotoUI         = irAPreviewFoto;
window.usarCuentagotasUI        = usarCuentagotas;
window.aplicarCuentagotasUI     = aplicarCuentagotas;
window.agregarFotoItem         = agregarFotoItem;
window.subirFotosArchivoUI     = subirFotosArchivo;
window.quitarFotoItem          = quitarFotoItem;
window.moverFotoItem           = moverFotoItem;
window.cambiarHexColorUI       = cambiarHexColor;
window.iniciarDragReordenUI      = iniciarDragReorden;
window.sobreContenedorDragUI     = sobreContenedorDrag;
window.terminarDragReordenUI     = terminarDragReorden;
window.seleccionarTalleUI              = seleccionarTalle;
window.seleccionarColorUI              = seleccionarColor;
window.cambiarCantidadSelectorUI       = cambiarCantidadSelector;
window.agregarAlCarritoDesdeProductoUI = agregarAlCarritoDesdeProducto;
window.moverGaleriaUI            = moverGaleria;
window.irAFotoUI                 = irAFoto;
window.abrirZoomUI               = abrirZoom;
window.cerrarZoomUI              = cerrarZoom;
window.onGaleriaTouchStartUI     = onGaleriaTouchStart;
window.onGaleriaTouchEndUI       = onGaleriaTouchEnd;


/* ================================================================
   LOGOUT
   ================================================================ */
async function doLogout() {
  if (currentRole === 'admin') {
    const { error } = await sb.auth.signOut();
    if (error) console.error('[LOGOUT ERROR]', error);
  }

  currentRole = null;
  sessionStorage.removeItem('solemio-role');
  localStorage.removeItem('solemio-productos');

  window.location.href = 'login.html';
}


/* ================================================================
   INIT / GUARDIA DE AUTENTICACIÓN
   ================================================================ */
async function startApp() {
  document.getElementById('app').style.display = 'flex';

  renderTopbar('catalogo');
  renderFooter();
  initAlertasPedidos(currentRole);
  initTheme();
  applyRole();
  initCarritoUI();

  await cargarProducto();
}

async function init() {
  // Se chequea primero la sesión real de Supabase (no el flag de invitado
  // guardado en sessionStorage): si no, un admin que alguna vez entró como
  // invitado en la misma pestaña quedaría pegado en modo invitado aunque
  // después haga login.
  const { data: { session } } = await sb.auth.getSession();

  if (session?.user && await esAdmin(session.user.email)) {
    currentRole = 'admin';
    sessionStorage.removeItem('solemio-role');
    await startApp();

    sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        currentRole = null;
        window.location.href = 'login.html';
      }
    });
    return;
  }

  const rolGuardado = sessionStorage.getItem('solemio-role');
  if (rolGuardado === 'guest') {
    currentRole = 'guest';
    await startApp();
    return;
  }

  // Sin sesión de admin → entrar como invitado (acceso público)
  currentRole = 'guest';
  sessionStorage.setItem('solemio-role', 'guest');
  await startApp();
}

// ── Exponer funciones globales para los onclick del HTML ──────
window.toggleTheme          = toggleTheme;
window.doLogout             = doLogout;
window.openProdModal        = openProdModal;
window.closeProdModal       = closeProdModal;
window.saveProd             = saveProd;
window.actualizarBadgeStock = actualizarBadgeStock;

init();
