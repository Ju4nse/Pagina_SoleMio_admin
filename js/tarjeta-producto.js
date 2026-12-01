/* ================================================================
   tarjeta-producto.js — La tarjetita de producto, igual en todo el
   sitio: grilla del catálogo, "Más de <marca>" en producto.html y
   destacados de la landing.

   Siempre muestra el ID del producto (las clientas lo usan para
   consultar por WhatsApp) y el botón "Agregar al carrito". Se pueden
   rediseñar, pero no sacar.

   Es un <article> con un link "estirado" (ver .prod-link::after en
   catalogo.css) en vez de un <a> que envuelve todo: así el botón de
   agregar no queda metido adentro de un link, que es HTML inválido y
   confunde a los lectores de pantalla.
   ================================================================ */
import { ICON, hexDeColor, abrirModal, cerrarModal } from './theme.js';
import { sb } from './supabase-client.js';
import { agregarAlCarrito, combinarVariantesConTexto, variantesFallbackDesdeTexto } from './carrito.js';
import { esc } from './html.js';
import { nombreLegible, marcaLegible } from './texto.js';
import { resolverImagen, resumenTalles, precioCliente } from './producto-datos.js';

export { nombreLegible, marcaLegible, resolverImagen, resumenTalles };

const UNA_SEMANA_MS = 7 * 24 * 60 * 60 * 1000;

export function esProductoNuevo(p) {
  return !!p.creado_en && (Date.now() - new Date(p.creado_en).getTime()) < UNA_SEMANA_MS;
}

function fmtARS(n) {
  return '$ ' + Math.round(n).toLocaleString('es-AR');
}

/* Puntitos del color real de cada variante (hasta 5, después "+N").
   Los nombres completos van en texto para lectores de pantalla y como
   tooltip — el color solo nunca es la única forma de saberlo. */
export function puntosColor(color) {
  const lista = String(color || '').split(',').map(c => c.trim()).filter(Boolean);
  if (!lista.length) return '';
  const MAX = 5;
  const nombres = lista.map(c => nombreLegible(c)).join(', ');
  const puntos = lista.slice(0, MAX).map(c => {
    const hex = hexDeColor(c);
    return hex
      ? `<span class="prod-dot" style="background:${esc(hex)}"></span>`
      : `<span class="prod-dot color-dot-generic"></span>`;
  }).join('');
  const resto = lista.length > MAX ? `<span class="prod-dot-mas">+${lista.length - MAX}</span>` : '';
  return `<span class="prod-dots" title="${esc(nombres)}" aria-hidden="true">${puntos}${resto}</span>`
       + `<span class="sr-only">Colores: ${esc(nombres)}.</span>`;
}

/* Productos ya dibujados en la página, para que el onclick de
   "Agregar al carrito" encuentre el producto por su id. */
const registro = new Map();

/* "Agregar al carrito" de la tarjeta. Si el producto no tiene talles
   ni colores, se agrega directo. Si tiene, primero se abre un cuadro
   chico para elegirlos: en lencería el talle es lo primero, y antes
   se agregaba sin talle y había que elegirlo recién en el carrito. */
export async function agregarRapido(id) {
  const p = registro.get(id);
  if (!p) return;
  if (!p.talles && !p.color) {
    agregarAlCarrito({
      productoId:     p.id,
      nombre:         p.nombre,
      precioUnitario: precioCliente(p),
      imagen:         resolverImagen(p),
      talle:          '',
      color:          '',
      cantidad:       1,
    });
    return;
  }
  await abrirSelectorVariantes(p);
}
window.agregarAlCarritoRapidoUI = agregarRapido;

/* ================================================================
   SELECTOR DE TALLE / COLOR (cuadro que abre el botón de la tarjeta)
   Mismas fuentes que la ficha: producto_talles si tiene filas, si no
   el texto p.talles / p.color (ver combinarVariantesConTexto).
   ================================================================ */
const sel = { p: null, variantes: [], talle: null, color: null };

async function cargarVariantes(p) {
  try {
    const { data, error } = await sb
      .from('producto_talles')
      .select('talle, color, precio')
      .eq('producto_id', p.id)
      .eq('activo', true)
      .order('orden', { ascending: true });
    if (!error && data && data.length) {
      return combinarVariantesConTexto(
        data.map(d => ({ talle: d.talle, color: d.color || '', precio: d.precio ?? null })), p);
    }
  } catch (_) { /* sin conexión a la tabla: se usa el texto */ }
  return variantesFallbackDesdeTexto(p);
}

const tallesSel  = () => [...new Set(sel.variantes.map(v => v.talle).filter(Boolean))];
const coloresSel = () => [...new Set(
  sel.variantes.filter(v => !sel.talle || v.talle === sel.talle).map(v => v.color).filter(Boolean))];

/* Precio de lista de la combinación elegida (puede tener precio propio) */
function precioSel() {
  const v = sel.variantes.find(x => x.talle === (sel.talle || '') && x.color === (sel.color || ''));
  const base = v && v.precio != null ? v.precio : sel.p.precio;
  return Math.round((base || 0) * 1.5);
}

const attr = s => esc(s).replace(/'/g, '&#39;');

function htmlColores() {
  const colores = coloresSel();
  if (!colores.length) return '';
  return `
    <div class="attr-group" role="group" aria-labelledby="sv-color-label">
      <span class="attr-label" id="sv-color-label">Color${sel.color ? `: <strong>${esc(nombreLegible(sel.color))}</strong>` : ''}</span>
      ${colores.map(c => {
        const hex = hexDeColor(c);
        const on  = sel.color === c;
        return `
          <button type="button" class="color-tag selector-chip${on ? ' selected' : ''}" aria-pressed="${on}"
            data-color="${attr(c)}" onclick="elegirColorTarjetaUI(this.dataset.color)">
            <span class="color-dot${hex ? '' : ' color-dot-generic'}"${hex ? ` style="background:${esc(hex)}"` : ''}></span>${esc(nombreLegible(c))}
          </button>`;
      }).join('')}
    </div>`;
}

function htmlTalles() {
  const talles = tallesSel();
  if (!talles.length) return '';
  return `
    <div class="attr-group" role="group" aria-labelledby="sv-talle-label">
      <span class="attr-label" id="sv-talle-label">Talle${sel.talle ? `: <strong>${esc(sel.talle)}</strong>` : ''}</span>
      ${talles.map(t => `
        <button type="button" class="attr-tag selector-chip talle-chip${sel.talle === t ? ' selected' : ''}"
          aria-pressed="${sel.talle === t}" data-talle="${attr(t)}"
          onclick="elegirTalleTarjetaUI(this.dataset.talle)">${esc(t)}</button>`).join('')}
    </div>`;
}

async function abrirSelectorVariantes(p) {
  Object.assign(sel, { p, variantes: [], talle: null, color: null });
  sel.variantes = await cargarVariantes(p);

  // Una sola opción en algún eje: ya queda elegida
  const talles = tallesSel();
  if (talles.length === 1) sel.talle = talles[0];
  const colores = coloresSel();
  if (colores.length === 1) sel.color = colores[0];

  let slot = document.getElementById('selector-variantes-slot');
  if (!slot) {
    slot = document.createElement('div');
    slot.id = 'selector-variantes-slot';
    document.body.appendChild(slot);
  }

  const nombre = nombreLegible(p.nombre, p.marca);
  const img    = resolverImagen(p);
  slot.innerHTML = `
    <dialog class="modal-overlay" id="sv-dialog" aria-labelledby="sv-titulo"
      onclick="if(event.target.id==='sv-dialog') cerrarSelectorTarjetaUI()">
      <div class="modal selector-variantes">
        <div class="sv-cabecera">
          ${img ? `<img class="sv-foto" src="${esc(img)}" alt="">` : ''}
          <div>
            <div class="sv-titulo" id="sv-titulo">${esc(nombre)}</div>
            <div class="sv-sub">${p.marca ? `${esc(marcaLegible(p.marca))} · ` : ''}${esc(p.id)}</div>
            <div class="sv-precio" id="sv-precio">${fmtARS(precioSel())}</div>
          </div>
        </div>
        <div class="selector-compra">
          <div id="sv-talles">${htmlTalles()}</div>
          <div id="sv-colores">${htmlColores()}</div>
          <div id="sv-error" class="carrito-error" role="alert" style="display:none"></div>
        </div>
        <div class="modal-footer sv-botones">
          <a class="btn ghost" href="producto.html?id=${encodeURIComponent(p.id)}">Ver detalle</a>
          <button type="button" class="btn primary" onclick="confirmarSelectorTarjetaUI()">${ICON.cart} Agregar al carrito</button>
        </div>
      </div>
    </dialog>`;

  abrirModal(document.getElementById('sv-dialog'), () => { slot.innerHTML = ''; });
}

/* Al elegir talle se redibujan solo los colores (y el precio): los
   botones de talle no se tocan, así el foco sigue donde estaba. */
function refrescarSelector() {
  document.querySelectorAll('#sv-talles .talle-chip').forEach(b => {
    const on = b.dataset.talle === sel.talle;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-pressed', on);
  });
  const lbl = document.getElementById('sv-talle-label');
  if (lbl) lbl.innerHTML = `Talle${sel.talle ? `: <strong>${esc(sel.talle)}</strong>` : ''}`;
  const precio = document.getElementById('sv-precio');
  if (precio) precio.textContent = fmtARS(precioSel());
  const err = document.getElementById('sv-error');
  if (err) err.style.display = 'none';
}

window.elegirTalleTarjetaUI = talle => {
  sel.talle = talle;
  if (sel.color && !coloresSel().includes(sel.color)) sel.color = null;
  const colores = coloresSel();
  if (colores.length === 1) sel.color = colores[0];
  const cont = document.getElementById('sv-colores');
  if (cont) cont.innerHTML = htmlColores();
  refrescarSelector();
};

window.elegirColorTarjetaUI = color => {
  sel.color = color;
  document.querySelectorAll('#sv-colores .color-tag').forEach(b => {
    const on = b.dataset.color === color;
    b.classList.toggle('selected', on);
    b.setAttribute('aria-pressed', on);
  });
  const lbl = document.getElementById('sv-color-label');
  if (lbl) lbl.innerHTML = `Color: <strong>${esc(nombreLegible(color))}</strong>`;
  refrescarSelector();
};

window.cerrarSelectorTarjetaUI = () => cerrarModal('sv-dialog');

window.confirmarSelectorTarjetaUI = () => {
  const p = sel.p;
  if (!p) return;
  const error = msg => {
    const el = document.getElementById('sv-error');
    if (el) { el.textContent = msg; el.style.display = 'block'; }
  };
  if (tallesSel().length && !sel.talle)  return error('Elegí un talle');
  if (coloresSel().length && !sel.color) return error('Elegí un color');

  const datos = {
    productoId:     p.id,
    nombre:         p.nombre,
    precioUnitario: precioSel(),
    imagen:         resolverImagen(p),
    talle:          sel.talle || '',
    color:          sel.color || '',
    cantidad:       1,
  };
  cerrarModal('sv-dialog');
  agregarAlCarrito(datos);
};

/* opts.badges   — HTML extra de etiquetas (stock, destacado… solo admin)
   opts.acciones — HTML que reemplaza al botón de agregar (Editar/Disponible
                   del admin); sin esto va "Agregar al carrito" */
export function renderTarjetaProducto(p, opts = {}) {
  registro.set(p.id, p);

  const img    = resolverImagen(p);
  const nombre = nombreLegible(p.nombre, p.marca);
  const href   = `producto.html?id=${encodeURIComponent(p.id)}`;
  const talles = resumenTalles(p.talles);
  const dots   = puntosColor(p.color);
  const nuevo  = esProductoNuevo(p);

  return `
    <article class="prod-card${p.disponible === false ? ' no-disponible' : ''}">
      <div class="prod-media">
        ${img
          ? `<img class="prod-thumb" src="${esc(img)}" alt="${esc(nombre)}" loading="lazy"
                onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
          : ''}
        <div class="prod-thumb-ph" style="${img ? 'display:none' : ''}">${ICON.shoe}</div>
        ${nuevo ? `<span class="prod-nuevo">Nuevo</span>` : ''}
      </div>
      <div class="prod-body">
        <div class="prod-top">
          ${p.marca ? `<span class="prod-marca">${esc(marcaLegible(p.marca))}</span>` : ''}
          <span class="prod-id"><span class="sr-only">Código </span>${esc(p.id)}</span>
        </div>
        <h3 class="prod-name"><a class="prod-link" href="${href}">${esc(nombre)}</a></h3>
        ${dots || talles ? `<div class="prod-variantes">${dots}${talles ? `<span>${esc(talles)}</span>` : ''}</div>` : ''}
        <div class="prod-price">${fmtARS(precioCliente(p))}</div>
        ${opts.badges ? `<div class="prod-badges">${opts.badges}</div>` : ''}
        ${opts.acciones != null
          ? opts.acciones
          : `<div class="prod-quickadd">
              <button type="button" class="btn primary" ${p.disponible === false ? 'disabled' : ''}
                onclick="agregarAlCarritoRapidoUI('${esc(p.id)}')"
                aria-label="Agregar ${esc(nombre)} al carrito">
                ${ICON.cart}<span class="prod-quickadd-largo">Agregar al carrito</span><span class="prod-quickadd-corto">Agregar</span>
              </button>
            </div>`}
      </div>
    </article>`;
}
