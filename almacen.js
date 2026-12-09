// Cada copia es una carpeta con sus archivos y un meta.json. Sin base de datos.
import { mkdir, readdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { capturar, huella } from './captura.js';

export const RAIZ = path.resolve(process.env.ARCHIVO_DIR || path.join(os.homedir(), 'ArchivoWeb'));
export const ARCHIVOS = ['captura.png', 'miniatura.jpg', 'pagina.html', 'texto.txt', 'original.txt'];
const ID = /^[A-Za-z0-9]{8}$/;

export function carpetaDe(id) {
  return ID.test(id) ? path.join(RAIZ, id) : null;
}

export async function leer(id) {
  const carpeta = carpetaDe(id);
  if (!carpeta) return null;
  try {
    return JSON.parse(await readFile(path.join(carpeta, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

export async function listar() {
  await mkdir(RAIZ, { recursive: true });
  const nombres = (await readdir(RAIZ)).filter((n) => ID.test(n));
  const metas = await Promise.all(nombres.map(leer));
  return metas.filter(Boolean).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export async function buscar(consulta) {
  const todas = await listar();
  const q = normalizar(consulta);
  if (!q) return todas;
  const encontradas = await Promise.all(todas.map(async (m) => {
    if (normalizar(`${m.titulo} ${m.url} ${m.urlFinal}`).includes(q)) return m;
    const texto = await readFile(path.join(RAIZ, m.id, 'texto.txt'), 'utf8').catch(() => '');
    return normalizar(texto).includes(q) ? m : null;
  }));
  return encontradas.filter(Boolean);
}

function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

export async function borrar(id) {
  const carpeta = carpetaDe(id);
  if (carpeta) await rm(carpeta, { recursive: true, force: true });
}

export async function archivar(url, avisar) {
  await mkdir(RAIZ, { recursive: true });
  const id = nuevoId();
  const temporal = path.join(RAIZ, `.tmp-${id}`);
  await mkdir(temporal);
  try {
    const datos = await capturar(url, temporal, avisar);
    const huellas = {};
    for (const nombre of ARCHIVOS) {
      const contenido = await readFile(path.join(temporal, nombre)).catch(() => null);
      if (contenido) huellas[nombre] = huella(contenido);
    }
    const meta = { id, url, fecha: new Date().toISOString(), ...datos, huellas };
    await writeFile(path.join(temporal, 'meta.json'), JSON.stringify(meta, null, 2));
    // Solo aparece en el archivo cuando está completa.
    await rename(temporal, path.join(RAIZ, id));
    return meta;
  } catch (error) {
    await rm(temporal, { recursive: true, force: true });
    throw error;
  }
}

function nuevoId() {
  const letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return [...randomBytes(8)].map((b) => letras[b % letras.length]).join('');
}
