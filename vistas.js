// Páginas HTML de la aplicación.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const fecha = (iso) => new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

// Vista previa al compartir (WhatsApp y otras redes). La dirección de la imagen debe ser completa.
const DESCRIPCION = 'Copias permanentes de páginas web en imagen, HTML y texto. Uso educativo y de investigación. Diseñada por David OZC.';

const etiquetasCompartir = (base) => `
<meta name="description" content="${esc(DESCRIPCION)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="Archivo Web">
<meta property="og:description" content="${esc(DESCRIPCION)}">
<meta property="og:url" content="${esc(base)}/">
<meta property="og:image" content="${esc(base)}/compartir.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`;

function marco(titulo, cuerpo, cabecera = '') {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>${cabecera}
<link rel="stylesheet" href="/estilo.css">
</head>
<body>
<header><a href="/" class="marca">Archivo Web</a></header>
<main>${cuerpo}</main>
<script src="/app.js"></script>
</body>
</html>`;
}

export function inicio({ copias, consulta, urlPrevia, marcador, carpeta, base }) {
  const lista = copias.map((c) => `
    <li>
      <a href="/c/${c.id}" class="mini"><img src="/c/${c.id}/miniatura.jpg" alt="" loading="lazy"></a>
      <div>
        <a href="/c/${c.id}" class="titulo">${esc(c.titulo)}</a>
        <div class="url">${esc(c.url)}</div>
        <div class="fecha">${esc(fecha(c.fecha))}</div>
      </div>
    </li>`).join('');

  const vacio = consulta
    ? `<p class="vacio">Ninguna copia contiene «${esc(consulta)}».</p>`
    : '<p class="vacio">Todavía no hay copias. Pega una dirección arriba.</p>';

  return marco('Archivo Web', `
    <form method="post" action="/guardar" class="principal">
      <label for="url">Guardar una página</label>
      <div class="fila">
        <input id="url" name="url" type="text" inputmode="url" placeholder="https://ejemplo.com/articulo" value="${esc(urlPrevia)}" required autofocus>
        <button>Archivar</button>
      </div>
    </form>

    <form method="get" action="/" class="fila buscar">
      <input name="q" type="search" placeholder="Buscar por título, dirección o texto" value="${esc(consulta)}" aria-label="Buscar en el archivo">
      <button class="secundario">Buscar</button>
    </form>

    <h2>${consulta ? 'Resultados' : 'Copias guardadas'} <span class="cuenta">${copias.length}</span></h2>
    ${copias.length ? `<ul class="copias">${lista}</ul>` : vacio}

    <footer>
      <p>Arrastra este botón a la barra de marcadores para archivar la página que estés viendo:
        <a class="marcador" href="${esc(marcador)}">Archivar esto</a></p>
      <p>Las copias se guardan en <code>${esc(carpeta)}</code></p>
      <div class="licencia">
        <p><strong>Página diseñada por David OZC.</strong> Destinada solamente para uso educativo y con fines de investigación.</p>
        <p><a href="https://creativecommons.org/licenses/by-nc-nd/4.0/deed.es" target="_blank" rel="license noopener noreferrer"><img src="/by-nc-nd.svg" width="120" height="42" alt="Licencia Creative Commons BY-NC-ND"></a></p>
        <p>© David OZC 2026 · Licencia <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/deed.es" target="_blank" rel="license noopener noreferrer">CC BY-NC-ND 4.0</a> (Reconocimiento - NoComercial - SinObraDerivada). La licencia se aplica a esta aplicación, no a las páginas archivadas, que pertenecen a sus autores.</p>
      </div>
    </footer>`, etiquetasCompartir(base));
}

export function progreso(trabajo) {
  return marco('Archivando…', `
    <section class="progreso" data-trabajo="${esc(trabajo.id)}">
      <div class="giro" aria-hidden="true"></div>
      <h1>Archivando</h1>
      <p class="url">${esc(trabajo.url)}</p>
      <p id="paso" role="status">${esc(trabajo.paso)}</p>
      <p><a href="/">Volver al inicio</a> (la captura continúa)</p>
    </section>`);
}

export function copia({ meta, vista, otras, texto }) {
  const pestana = (v, nombre) => `<a href="/c/${meta.id}?vista=${v}"${vista === v ? ' aria-current="page"' : ''}>${nombre}</a>`;

  let contenido;
  if (vista === 'imagen') {
    contenido = `<div class="visor imagen"><img src="/c/${meta.id}/captura.png" alt="Captura de ${esc(meta.titulo)}"></div>`;
  } else if (vista === 'texto') {
    contenido = `<pre class="visor texto">${esc(texto)}</pre>`;
  } else {
    contenido = `<iframe class="visor" src="/c/${meta.id}/pagina.html" sandbox="allow-popups allow-popups-to-escape-sandbox" title="Copia de la página"></iframe>`;
  }

  const avisos = [
    meta.estado >= 400 ? `El sitio respondió con el error ${meta.estado} al capturar.` : '',
    meta.recortada ? 'La página es muy larga: la imagen está recortada. La copia HTML está completa.' : '',
    meta.recursosOmitidos ? `${meta.recursosOmitidos} recursos no se pudieron incluir en la copia HTML.` : '',
  ].filter(Boolean).map((a) => `<p class="aviso">${esc(a)}</p>`).join('');

  return marco(meta.titulo, `
    <h1>${esc(meta.titulo)}</h1>
    <p class="url">Original: <a href="${esc(meta.url)}" target="_blank" rel="noreferrer noopener">${esc(meta.url)}</a></p>
    ${meta.urlFinal !== meta.url ? `<p class="url">Redirigió a: ${esc(meta.urlFinal)}</p>` : ''}
    <p class="fecha">Archivada el ${esc(fecha(meta.fecha))}</p>
    ${avisos}

    <nav class="pestanas">
      ${pestana('pagina', 'Página')}${pestana('imagen', 'Imagen')}${pestana('texto', 'Texto')}
    </nav>
    ${contenido}

    <div class="acciones">
      <span>Descargar:</span>
      <a href="/c/${meta.id}/captura.png?descargar">Imagen (PNG)</a>
      <a href="/c/${meta.id}/pagina.html?descargar">Página (HTML)</a>
      <a href="/c/${meta.id}/texto.txt?descargar">Texto</a>
      ${meta.huellas['original.txt'] ? `<a href="/c/${meta.id}/original.txt?descargar">Código original</a>` : ''}
    </div>

    ${otras.length ? `<h2>Otras copias de esta dirección</h2>
    <ul>${otras.map((o) => `<li><a href="/c/${o.id}">${esc(fecha(o.fecha))}</a></li>`).join('')}</ul>` : ''}

    <details>
      <summary>Huellas de integridad (SHA-256)</summary>
      <ul class="huellas">${Object.entries(meta.huellas).map(([n, h]) => `<li>${esc(n)}<br><code>${esc(h)}</code></li>`).join('')}</ul>
    </details>

    <form method="post" action="/guardar" class="enlinea">
      <input type="hidden" name="url" value="${esc(meta.url)}">
      <button class="secundario">Archivar de nuevo</button>
    </form>
    <form method="post" action="/c/${meta.id}/borrar" class="enlinea" data-confirmar="¿Borrar esta copia para siempre?">
      <button class="peligro">Borrar copia</button>
    </form>`);
}

export function error(mensaje, url = '') {
  return marco('Error', `
    <h1>No se pudo completar</h1>
    <p class="aviso">${esc(mensaje)}</p>
    ${url ? `<p class="url">${esc(url)}</p>
    <form method="post" action="/guardar" class="enlinea">
      <input type="hidden" name="url" value="${esc(url)}"><button>Reintentar</button>
    </form>` : ''}
    <p><a href="/">Volver al inicio</a></p>`);
}
