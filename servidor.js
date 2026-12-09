// Servidor local. Solo escucha en este ordenador (127.0.0.1).
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as almacen from './almacen.js';
import * as vistas from './vistas.js';

const PUERTO = Number(process.env.PORT || 4545);
// Dirección con la que se publica la web, usada en la vista previa al compartir.
const URL_PUBLICA = (process.env.URL_PUBLICA || `http://localhost:${PUERTO}`).replace(/\/+$/, '');
const PUBLICO = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TIPOS = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};
// La copia archivada se muestra aislada: sin scripts y sin conexiones externas.
const AISLADA = "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline' data:; font-src data:; form-action 'none'";

// Capturas en curso (una cada vez).
const trabajos = new Map();
let cola = Promise.resolve();

function encolar(url) {
  for (const t of trabajos.values()) if (t.url === url && !t.meta && !t.error) return t;
  const trabajo = { id: randomUUID(), url, paso: 'En cola…' };
  trabajos.set(trabajo.id, trabajo);
  cola = cola.then(async () => {
    try {
      trabajo.meta = await almacen.archivar(url, (paso) => { trabajo.paso = paso; });
    } catch (e) {
      console.error(`Error al archivar ${url}:`, e.message);
      trabajo.error = e.message.split('\n')[0];
    }
  });
  return trabajo;
}

function limpiarURL(texto) {
  let t = String(texto || '').trim();
  if (!t) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = `https://${t}`;
  try {
    const u = new URL(t);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

function responder(res, codigo, cuerpo, tipo = TIPOS['.html'], cabeceras = {}) {
  res.writeHead(codigo, {
    'Content-Type': tipo,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': 'no-store',
    ...cabeceras,
  });
  res.end(cuerpo);
}

const redirigir = (res, destino) => responder(res, 303, '', TIPOS['.txt'], { Location: destino });

async function enviarArchivo(res, ruta, cabeceras = {}) {
  const info = await stat(ruta).catch(() => null);
  if (!info?.isFile()) return responder(res, 404, vistas.error('No existe ese archivo.'));
  res.writeHead(200, {
    'Content-Type': TIPOS[path.extname(ruta)] || 'application/octet-stream',
    'Content-Length': info.size,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...cabeceras,
  });
  createReadStream(ruta).on('error', () => res.destroy()).pipe(res);
}

async function formulario(req) {
  let cuerpo = '';
  for await (const trozo of req) {
    cuerpo += trozo;
    if (cuerpo.length > 20000) throw new Error('Petición demasiado grande');
  }
  return new URLSearchParams(cuerpo);
}

async function atender(req, res) {
  // Impide que otras webs abiertas en el navegador usen o lean el archivo.
  const anfitriones = [`localhost:${PUERTO}`, `127.0.0.1:${PUERTO}`];
  if (!anfitriones.includes(req.headers.host)) {
    return responder(res, 403, 'Anfitrión no permitido', TIPOS['.txt']);
  }
  if (req.method === 'POST' && req.headers.origin !== `http://${req.headers.host}`) {
    return responder(res, 403, 'Origen no permitido', TIPOS['.txt']);
  }

  const u = new URL(req.url, `http://${req.headers.host}`);
  const ruta = u.pathname;

  if (req.method === 'POST' && ruta === '/guardar') {
    const escrito = (await formulario(req)).get('url');
    const url = limpiarURL(escrito);
    if (!url) return responder(res, 400, vistas.error(`«${escrito}» no es una dirección web válida (http o https).`));
    return redirigir(res, `/trabajo/${encolar(url).id}`);
  }

  const borrado = ruta.match(/^\/c\/(\w{8})\/borrar$/);
  if (req.method === 'POST' && borrado) {
    await almacen.borrar(borrado[1]);
    return redirigir(res, '/');
  }

  if (req.method !== 'GET') return responder(res, 405, 'Método no permitido', TIPOS['.txt']);

  if (ruta === '/') {
    const consulta = u.searchParams.get('q') || '';
    const marcador = `javascript:void(open('http://localhost:${PUERTO}/?url='+encodeURIComponent(location.href)))`;
    return responder(res, 200, vistas.inicio({
      copias: await almacen.buscar(consulta),
      consulta,
      urlPrevia: u.searchParams.get('url') || '',
      marcador,
      carpeta: almacen.RAIZ,
      base: URL_PUBLICA,
    }));
  }

  if (['/estilo.css', '/app.js', '/by-nc-nd.svg', '/compartir.png'].includes(ruta)) {
    return enviarArchivo(res, path.join(PUBLICO, ruta.slice(1)));
  }

  const trabajo = ruta.match(/^\/(trabajo|estado)\/([\w-]+)$/);
  if (trabajo) {
    const t = trabajos.get(trabajo[2]);
    if (!t) return redirigir(res, '/');
    if (trabajo[1] === 'estado') {
      return responder(res, 200, JSON.stringify({ paso: t.paso, listo: Boolean(t.meta || t.error) }), 'application/json');
    }
    if (t.meta) return redirigir(res, `/c/${t.meta.id}`);
    if (t.error) return responder(res, 200, vistas.error(t.error, t.url));
    return responder(res, 200, vistas.progreso(t));
  }

  const archivo = ruta.match(/^\/c\/(\w{8})\/([\w.]+)$/);
  if (archivo) {
    const [, id, nombre] = archivo;
    const carpeta = almacen.carpetaDe(id);
    if (!carpeta || !almacen.ARCHIVOS.includes(nombre)) return responder(res, 404, vistas.error('No existe.'));
    const cabeceras = {};
    if (nombre === 'pagina.html') cabeceras['Content-Security-Policy'] = AISLADA;
    if (u.searchParams.has('descargar')) cabeceras['Content-Disposition'] = `attachment; filename="${id}-${nombre}"`;
    return enviarArchivo(res, path.join(carpeta, nombre), cabeceras);
  }

  const pagina = ruta.match(/^\/c\/(\w{8})$/);
  if (pagina) {
    const meta = await almacen.leer(pagina[1]);
    if (!meta) return responder(res, 404, vistas.error('Esa copia no existe.'));
    const pedida = u.searchParams.get('vista');
    const vista = ['imagen', 'texto'].includes(pedida) ? pedida : 'pagina';
    const otras = (await almacen.listar()).filter((c) => c.url === meta.url && c.id !== meta.id);
    const texto = vista === 'texto'
      ? await readFile(path.join(almacen.carpetaDe(meta.id), 'texto.txt'), 'utf8').catch(() => '')
      : '';
    return responder(res, 200, vistas.copia({ meta, vista, otras, texto }));
  }

  responder(res, 404, vistas.error('Página no encontrada.'));
}

http
  .createServer((req, res) => {
    atender(req, res).catch((e) => {
      console.error(e);
      if (!res.headersSent) responder(res, 500, vistas.error('Error interno.'));
      else res.destroy();
    });
  })
  .on('error', (e) => {
    console.error(e.code === 'EADDRINUSE'
      ? `El puerto ${PUERTO} está ocupado (¿ya está abierto Archivo Web?). Prueba con PORT=4646 npm start`
      : e.message);
    process.exit(1);
  })
  .listen(PUERTO, '127.0.0.1', () => {
    console.log(`Archivo Web abierto en http://localhost:${PUERTO}`);
    console.log(`Las copias se guardan en ${almacen.RAIZ}`);
  });
