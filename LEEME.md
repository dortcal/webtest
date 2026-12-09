# Archivo Web

Copias permanentes de páginas web, para uso personal.

## Arrancar

Doble clic en `Iniciar.command`, o desde la terminal:

```bash
npm install
npm start
```

Después abre http://localhost:4545

Necesitas Node 20 o posterior y Google Chrome.

## Qué guarda cada copia

| Archivo | Contenido |
| --- | --- |
| `captura.png` | Imagen de la página completa |
| `pagina.html` | Copia autónoma (estilos, imágenes y fuentes incluidos, sin scripts) |
| `texto.txt` | Texto visible, usado por el buscador |
| `original.txt` | Código tal como lo envió el servidor |
| `meta.json` | Dirección, fecha, título y huellas SHA-256 |

## Dónde están las copias

En `~/ArchivoWeb`, una carpeta por copia. Para hacer copia de seguridad basta con copiar esa carpeta.
Para usar otro sitio: `ARCHIVO_DIR=/ruta npm start`.

## Vista previa al compartir

La portada incluye título, descripción e imagen (`public/compartir.png`) para WhatsApp y otras redes.
WhatsApp solo puede leerlos si la web está publicada en internet; `localhost` no es accesible desde fuera.
Al publicarla, arranca con `URL_PUBLICA=https://tu-dominio`.

## Límites

- Las páginas con inicio de sesión o muro de pago se capturan como las ve un visitante anónimo.
- Algunos sitios bloquean navegadores automatizados y muestran un aviso o un captcha.
- No se archivan vídeos, audio ni contenido incrustado (iframes).
- Las huellas SHA-256 permiten detectar cambios en los archivos, pero al estar en tu propio ordenador
  no prueban ante terceros cuándo se hizo la copia.

## Autoría y licencia

Página diseñada por David OZC, solamente para uso educativo y con fines de investigación.
© David OZC 2026 · [CC BY-NC-ND 4.0](LICENSE.md)
