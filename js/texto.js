/* ================================================================
   texto.js — Cómo se muestran nombres de productos y marcas.
   Sin dependencias, para que lo pueda importar cualquier página
   (tarjeta-producto.js, carrito.js…) sin cruces entre módulos.
   ================================================================ */

/* Muchos nombres vienen del proveedor en MAYÚSCULAS ("ANA GRANT CORP
   REDUCTOR"), que en la grilla se leen como un grito. Si el nombre es
   casi todo mayúsculas se muestra con mayúscula solo al principio;
   los que el admin ya escribió en minúscula normal quedan como están.
   Si el nombre incluye la marca, la marca queda como nombre propio
   ("Ana Grant corp reductor", no "Ana grant corp reductor").
   Es solo para mostrar: el dato guardado no cambia. */
function capitalizarPalabras(s) {
  return s.toLocaleLowerCase('es-AR').replace(/(^|[\s-])(\p{L})/gu, (_, sep, l) => sep + l.toLocaleUpperCase('es-AR'));
}

/* "ANA GRANT" → "Ana Grant". Siglas cortas ("DM", "LYB") quedan igual. */
export function marcaLegible(marca) {
  const m = String(marca || '').trim();
  const letras = m.replace(/[^\p{L}]/gu, '');
  if (letras.length <= 3 || letras !== letras.toLocaleUpperCase('es-AR')) return m;
  return capitalizarPalabras(m);
}

/* Abreviaturas del proveedor → palabra completa. Se aplican sobre el
   nombre ya en minúscula. El orden importa: "m/l" antes que "c/". */
const ABREVIATURAS = [
  [/&#0?38;|&amp;/g,                '&'],
  [/¥/g,                            'ñ'],
  [/\bm\/l\b|\bm\/larga\b/g,        'manga larga'],
  [/\bm\/c\b|\bm\/corta\b/g,        'manga corta'],
  [/(^|[\s(])c\/\s*/g,              '$1con '],
  [/(^|[\s(])s\/\s*/g,              '$1sin '],
  [/\bcorp\b\.?\s*/g,               'corpiño '],
  [/\bbomb\b\.?\s*/g,               'bombacha '],
  [/\bconj\b\.?\s*/g,               'conjunto '],
  [/\btriang\b\.?\s*/g,             'triángulo '],
  [/\balg\b\.?\s*/g,                'algodón '],
  [/\blyc\b\.?/g,                   'lycra'],
  [/\bmicrofib(r)?\b\.?/g,          'microfibra'],
  [/\bestamp\b\.?/g,                'estampado'],
  [/algodón\s*(\/|&|y)\s*lycra/g,    'algodón y lycra'],
  /* Tildes que el proveedor no pone */
  [/\bcamison\b/g,                  'camisón'],
  [/\bcamisolin\b/g,                'camisolín'],
  [/\balgodon\b/g,                  'algodón'],
  [/\btriangulo\b/g,                'triángulo'],
  [/\bpantalon\b/g,                 'pantalón'],
  [/\bremeron\b/g,                  'remerón'],
  [/\bestomago\b/g,                 'estómago'],
  [/\b(el|cl)asic(o|a)\b/g,         (_, a, b) => (a === 'el' ? 'elásic' : 'clásic') + b],
  [/\belastic(o|a)\b/g,             'elástic$1'],
  [/\b(liquidaci|regulaci)on\b/g,   '$1ón'],
  [/(\S)\(/g,                       '$1 ('],
  [/\s{2,}/g,                       ' '],
];

const ES = 'es-AR';
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* Las formas en que el proveedor escribe la marca al principio del
   nombre: "Ana Grant…", "A.grant…", "A grant…", "AG.…". */
function regexMarcaAlInicio(marca) {
  const palabras = marca.toLocaleLowerCase(ES).split(/[\s.-]+/).filter(Boolean);
  if (!palabras.length) return null;
  const sep = '[\\s.-]*';
  const formas = [palabras.map(escRe).join(sep)];
  if (palabras.length > 1) {
    formas.push(escRe(palabras[0][0]) + sep + palabras.slice(1).map(escRe).join(sep));
    formas.push(palabras.map(p => escRe(p[0])).join('\\.?'));
  }
  return new RegExp(`^(?:${formas.join('|')})(?=[\\s.]|$)[\\s.]*`, 'i');
}

/* Muchos nombres vienen del proveedor en MAYÚSCULAS, con la marca
   adelante ("ANA GRANT CORP REDUCTOR") o con abreviaturas ("c/arco",
   "m/l"). Se muestran en minúscula con mayúscula inicial, sin la marca
   (ya aparece arriba del nombre) y con las abreviaturas escritas:
   "Corpiño reductor". Si sacar la marca dejaría un nombre que no se
   entiende solo ("con arco y base", "5/6 con pierna"), la marca queda.
   Las siglas cortas que vienen en mayúscula dentro de un nombre en
   minúscula ("remera UV") se respetan.
   Es solo para mostrar: el dato guardado no cambia. */
export function nombreLegible(nombre, marca) {
  const s = String(nombre || '').trim();
  const letras = s.replace(/[^\p{L}]/gu, '');
  if (letras.length < 3) return s;
  const todoMayus = letras.replace(/[^\p{Lu}]/gu, '').length / letras.length >= 0.7;

  let bajo = s.replace(/\p{L}+/gu, w =>
    !todoMayus && w.length >= 2 && w.length <= 3 && w === w.toLocaleUpperCase(ES) ? w : w.toLocaleLowerCase(ES));
  for (const [re, por] of ABREVIATURAS) bajo = bajo.replace(re, por);
  bajo = bajo.trim();

  const m = String(marca || '').trim();
  const re = m && regexMarcaAlInicio(m);
  if (re) {
    const resto = bajo.replace(re, '');
    const quedaClaro = resto !== bajo
      && /^\p{L}{3,}/u.test(resto)
      && !/^(con|sin|de|varios)\b/.test(resto);
    if (quedaClaro) bajo = resto;
    else if (resto !== bajo) bajo = marcaLegible(m) + ' ' + resto;
  }

  return bajo.charAt(0).toLocaleUpperCase(ES) + bajo.slice(1);
}
