// Motor de captura: abre la página en Chrome y guarda imagen, HTML autónomo y texto.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_RECURSO = 8 * 1024 * 1024; // por archivo incrustado
const MAX_TOTAL = 80 * 1024 * 1024; // total incrustado en una copia
const MAX_ALTO = 16000; // límite práctico de Chrome para una captura de página completa

async function abrirNavegador() {
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch {
    // Sin Google Chrome: se usa el Chromium de Playwright, si está instalado.
    return await chromium.launch();
  }
}

export async function capturar(url, carpeta, avisar = () => {}) {
  const navegador = await abrirNavegador();
  try {
    const contexto = await navegador.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'es-ES',
      serviceWorkers: 'block',
    });
    const pagina = await contexto.newPage();

    // Se guardan las respuestas según llegan para no volver a descargarlas.
    const cache = new Map();
    pagina.on('response', (r) => {
      const tipo = r.request().resourceType();
      if (!['stylesheet', 'image', 'font'].includes(tipo) || !r.ok()) return;
      cache.set(
        r.url(),
        r.body()
          .then((cuerpo) => ({ cuerpo, mime: r.headers()['content-type'] || '' }))
          .catch(() => null),
      );
    });

    avisar('Abriendo la página…');
    const respuesta = await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await pagina.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
    await pagina.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

    const tipoDocumento = respuesta?.headers()['content-type'] || '';
    if (tipoDocumento && !/html|xml|text\/plain/i.test(tipoDocumento)) {
      throw new Error(`La URL no es una página web (es ${tipoDocumento.split(';')[0]}).`);
    }

    avisar('Cargando imágenes diferidas…');
    await recorrer(pagina);

    avisar('Guardando la imagen…');
    const alto = await pagina.evaluate(() => document.documentElement.scrollHeight);
    const recortada = alto > MAX_ALTO;
    await pagina.screenshot({
      path: path.join(carpeta, 'captura.png'),
      fullPage: true,
      animations: 'disabled',
      timeout: 60000,
      ...(recortada ? { clip: { x: 0, y: 0, width: 1280, height: MAX_ALTO } } : {}),
    });
    await pagina.screenshot({
      path: path.join(carpeta, 'miniatura.jpg'),
      type: 'jpeg',
      quality: 70,
      animations: 'disabled',
    });

    avisar('Guardando el texto…');
    const titulo = (await pagina.title()).trim();
    const texto = await pagina.evaluate(() => document.body?.innerText || '');
    await writeFile(path.join(carpeta, 'texto.txt'), texto);

    avisar('Creando la copia HTML…');
    const { html, omitidos } = await copiaAutonoma(pagina, contexto, cache);
    await writeFile(path.join(carpeta, 'pagina.html'), html);

    // El HTML original tal como lo envió el servidor, como prueba adicional.
    const original = await respuesta?.body().catch(() => null);
    if (original) await writeFile(path.join(carpeta, 'original.txt'), original);

    return {
      urlFinal: pagina.url(),
      titulo: titulo || pagina.url(),
      estado: respuesta?.status() ?? null,
      recortada,
      recursosOmitidos: omitidos,
    };
  } finally {
    await navegador.close();
  }
}

async function recorrer(pagina) {
  await pagina.evaluate(async () => {
    const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
    const limite = Date.now() + 15000;
    for (let y = 0; y < document.documentElement.scrollHeight && y < 30000; y += 600) {
      window.scrollTo(0, y);
      await pausa(120);
      if (Date.now() > limite) break;
    }
    window.scrollTo(0, 0);
    await pausa(300);
  });
  await pagina.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
}

// Convierte la página ya renderizada en un único HTML sin scripts ni dependencias externas.
async function copiaAutonoma(pagina, contexto, cache) {
  const { hojas, imagenes } = await pagina.evaluate(prepararDOM);

  let total = 0;
  let omitidos = 0;
  const pedidos = new Map();
  const plazo = Date.now() + 40000;
  const frenados = new Set();

  function obtener(url) {
    if (!pedidos.has(url)) {
      pedidos.set(url, (async () => {
        if (!/^https?:/i.test(url)) return null;
        let r = await cache.get(url);
        if (!r) {
          const res = await porTurnos(() => (Date.now() < plazo ? descargar(contexto, url, frenados) : null));
          if (res?.ok()) r = { cuerpo: await res.body(), mime: res.headers()['content-type'] || '' };
        }
        if (!r || r.cuerpo.length > MAX_RECURSO || total + r.cuerpo.length > MAX_TOTAL) {
          omitidos++;
          return null;
        }
        total += r.cuerpo.length;
        return r;
      })());
    }
    return pedidos.get(url);
  }

  async function comoData(url) {
    if (url.startsWith('data:')) return url;
    const r = await obtener(url);
    if (!r) return null;
    const mime = (r.mime.split(';')[0] || 'application/octet-stream').trim();
    return `data:${mime};base64,${r.cuerpo.toString('base64')}`;
  }

  async function incrustarCSS(css, base, profundidad = 0) {
    // @import primero: se sustituye por el contenido de la hoja importada.
    const importar = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*([^;]*);/g;
    css = await reemplazar(css, importar, async (m) => {
      const destino = absoluta(m[1], base);
      if (!destino || profundidad > 3) return '';
      const r = await obtener(destino);
      if (!r) return '';
      const interior = await incrustarCSS(r.cuerpo.toString('utf8'), destino, profundidad + 1);
      return m[2].trim() ? `@media ${m[2].trim()} {${interior}}` : interior;
    });

    const recurso = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']+))\s*\)/g;
    return reemplazar(css, recurso, async (m) => {
      const ref = (m[1] ?? m[2] ?? m[3]).trim();
      if (ref.startsWith('data:') || ref.startsWith('#')) return m[0];
      const destino = absoluta(ref, base);
      const data = destino && (await comoData(destino));
      return `url("${data || ''}")`;
    });
  }

  const css = {};
  for (const h of hojas) {
    let contenido = h.css;
    if (contenido === null) contenido = (await obtener(h.base))?.cuerpo.toString('utf8') ?? '';
    css[h.id] = await incrustarCSS(contenido, h.base);
  }

  const datos = {};
  await Promise.all(imagenes.map(async (u) => { datos[u] = await comoData(u); }));

  const html = await pagina.evaluate(aplicarDOM, { css, datos });
  return { html, omitidos };
}

// Pocas descargas a la vez: muchos servidores rechazan las ráfagas (error 429).
function limitar(maximo) {
  let activas = 0;
  const espera = [];
  return async (tarea) => {
    while (activas >= maximo) await new Promise((r) => espera.push(r));
    activas++;
    try {
      return await tarea();
    } finally {
      activas--;
      espera.shift()?.();
    }
  };
}
const porTurnos = limitar(4);

async function descargar(contexto, url, frenados) {
  const sitio = new URL(url).host;
  for (let intento = 0; ; intento++) {
    const res = await contexto.request.get(url, { timeout: 8000 }).catch(() => null);
    if (res?.status() !== 429 || frenados.has(sitio)) return res;
    if (intento === 2) {
      frenados.add(sitio);
      return res;
    }
    await new Promise((r) => setTimeout(r, (intento + 1) * 1000));
  }
}

function absoluta(ref, base) {
  try {
    return new URL(ref, base).href;
  } catch {
    return null;
  }
}

async function reemplazar(texto, patron, fn) {
  const coincidencias = [...texto.matchAll(patron)];
  const nuevos = await Promise.all(coincidencias.map(fn));
  let salida = '';
  let desde = 0;
  coincidencias.forEach((m, i) => {
    salida += texto.slice(desde, m.index) + nuevos[i];
    desde = m.index + m[0].length;
  });
  return salida + texto.slice(desde);
}

/* ---- Estas dos funciones se ejecutan dentro de la página capturada ---- */

function prepararDOM() {
  const raices = [document];
  for (let i = 0; i < raices.length; i++) {
    for (const el of raices[i].querySelectorAll('*')) if (el.shadowRoot) raices.push(el.shadowRoot);
  }

  const hojas = [];
  const imagenes = new Set();
  let n = 0;
  // Una regla con url() cuyo selector no coincide con nada no necesita su recurso.
  const seUsa = (selector, raiz) => {
    if (selector.includes(':host')) return true;
    const sinEstados = selector.replace(
      /::?(before|after|hover|focus-visible|focus-within|focus|active|visited|checked|placeholder|marker|selection|-webkit-[\w-]+|-moz-[\w-]+)/g,
      '',
    );
    try {
      return Boolean(raiz.querySelector(sinEstados));
    } catch {
      return true; // ante la duda se conserva
    }
  };
  const texto = (regla, raiz) => {
    if (!regla.cssText.includes('url(')) return regla.cssText;
    if (regla instanceof CSSStyleRule) {
      return regla.cssRules?.length || seUsa(regla.selectorText, raiz) ? regla.cssText : '';
    }
    if (regla instanceof CSSMediaRule || regla instanceof CSSSupportsRule) {
      const cabecera = regla.cssText.slice(0, regla.cssText.indexOf('{'));
      return `${cabecera}{\n${[...regla.cssRules].map((r) => texto(r, raiz)).join('\n')}\n}`;
    }
    return regla.cssText;
  };
  const reglas = (hoja, raiz) => {
    try {
      return [...hoja.cssRules].map((r) => texto(r, raiz)).join('\n');
    } catch {
      return null; // hoja de otro dominio: se descarga aparte
    }
  };
  const registrar = (el, contenido, base) => {
    const id = String(++n);
    el.setAttribute('data-aw-css', id);
    hojas.push({ id, css: contenido, base });
  };

  for (const raiz of raices) {
    for (const el of raiz.querySelectorAll('link[rel~="stylesheet" i], style')) {
      if (el.disabled) { el.remove(); continue; }
      const esLink = el.tagName === 'LINK';
      const base = (esLink && el.href) || document.baseURI;
      // En <style> se leen las reglas vivas (incluye las insertadas por JavaScript).
      const leido = el.sheet ? reglas(el.sheet, raiz) : null;
      const contenido = leido ?? (esLink ? null : el.textContent);
      const estilo = document.createElement('style');
      if (el.media) estilo.media = el.media;
      el.replaceWith(estilo);
      registrar(estilo, contenido, base);
    }

    for (const hoja of raiz.adoptedStyleSheets || []) {
      const estilo = document.createElement('style');
      (raiz === document ? document.head : raiz).appendChild(estilo);
      registrar(estilo, reglas(hoja, raiz) || '', document.baseURI);
    }

    for (const lienzo of raiz.querySelectorAll('canvas')) {
      try {
        const img = document.createElement('img');
        img.src = lienzo.toDataURL();
        img.className = lienzo.className;
        img.style.cssText = lienzo.style.cssText;
        img.width = lienzo.width;
        img.height = lienzo.height;
        lienzo.replaceWith(img);
      } catch { /* lienzo con contenido de otro dominio */ }
    }

    for (const img of raiz.querySelectorAll('img')) {
      const actual = img.currentSrc || img.src;
      for (const a of ['srcset', 'sizes', 'loading', 'crossorigin', 'integrity']) img.removeAttribute(a);
      if (actual) {
        img.setAttribute('src', actual);
        imagenes.add(actual);
      }
    }
    raiz.querySelectorAll('picture > source').forEach((s) => s.remove());

    for (const el of raiz.querySelectorAll('video[poster]')) imagenes.add(el.poster);
    for (const el of raiz.querySelectorAll('video, audio')) {
      el.removeAttribute('src');
      el.removeAttribute('autoplay');
      el.querySelectorAll('source, track').forEach((s) => s.remove());
    }

    for (const el of raiz.querySelectorAll('input, textarea, option')) {
      if (el.type === 'password' || el.type === 'file') continue;
      if (el.type === 'checkbox' || el.type === 'radio') el.toggleAttribute('checked', el.checked);
      else if (el.tagName === 'OPTION') el.toggleAttribute('selected', el.selected);
      else if (el.tagName === 'TEXTAREA') el.textContent = el.value;
      else if (el.type !== 'hidden') el.setAttribute('value', el.value);
    }

    for (const marco of raiz.querySelectorAll('iframe, frame')) {
      const caja = document.createElement('div');
      const r = marco.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        caja.style.cssText = `width:${r.width}px;max-width:100%;height:${r.height}px;display:flex;align-items:center;justify-content:center;border:1px dashed #999;font:13px sans-serif;overflow:hidden`;
        const enlace = document.createElement('a');
        enlace.href = marco.src || '';
        enlace.textContent = 'Contenido incrustado no archivado';
        caja.appendChild(enlace);
      }
      marco.replaceWith(caja);
    }

    raiz.querySelectorAll(
      'script, noscript, object, embed, applet, base, meta[http-equiv], link:not([rel~="stylesheet" i])',
    ).forEach((e) => e.remove());

    for (const el of raiz.querySelectorAll('*')) {
      for (const a of [...el.attributes]) {
        if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
      }
      if ((el.tagName === 'A' || el.tagName === 'AREA') && el.getAttribute('href')) {
        const crudo = el.getAttribute('href');
        if (!crudo.startsWith('#')) {
          el.setAttribute('href', el.href);
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noreferrer noopener');
        }
      }
      const estilo = el.getAttribute('style');
      if (estilo && estilo.includes('url(')) {
        const id = String(++n);
        el.setAttribute('data-aw-attr', id);
        hojas.push({ id, css: estilo, base: document.baseURI });
      }
    }
  }
  return { hojas, imagenes: [...imagenes] };
}

function aplicarDOM({ css, datos }) {
  const raices = [document];
  for (let i = 0; i < raices.length; i++) {
    for (const el of raices[i].querySelectorAll('*')) if (el.shadowRoot) raices.push(el.shadowRoot);
  }
  for (const raiz of raices) {
    for (const el of raiz.querySelectorAll('[data-aw-css]')) {
      el.textContent = css[el.getAttribute('data-aw-css')] || '';
      el.removeAttribute('data-aw-css');
    }
    for (const el of raiz.querySelectorAll('[data-aw-attr]')) {
      el.setAttribute('style', css[el.getAttribute('data-aw-attr')] || '');
      el.removeAttribute('data-aw-attr');
    }
    for (const img of raiz.querySelectorAll('img[src]')) {
      const d = datos[img.getAttribute('src')];
      if (d) img.setAttribute('src', d);
    }
    for (const v of raiz.querySelectorAll('video[poster]')) {
      const d = datos[v.poster];
      if (d) v.setAttribute('poster', d);
    }
  }

  const politica = document.createElement('meta');
  politica.httpEquiv = 'Content-Security-Policy';
  politica.content = "default-src 'none'; img-src data:; style-src 'unsafe-inline' data:; font-src data:; form-action 'none'";
  const juego = document.createElement('meta');
  juego.setAttribute('charset', 'utf-8');
  document.head.prepend(juego, politica);

  const raiz = document.documentElement;
  const atributos = [...raiz.attributes]
    .map((a) => ` ${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
    .join('');
  const interior = raiz.getHTML
    ? raiz.getHTML({ shadowRoots: raices.slice(1) })
    : raiz.innerHTML;
  return `<!DOCTYPE html>\n<html${atributos}>${interior}</html>`;
}

export function huella(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}
