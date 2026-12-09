#!/bin/zsh -l
# Doble clic para abrir Archivo Web. Cierra la ventana para apagarlo.
cd "${0:A:h}" || exit 1
[ -d node_modules ] || npm install || exit 1
(sleep 1; open "http://localhost:${PORT:-4545}") &
node servidor.js
