// Seguimiento de la captura en curso.
const progreso = document.querySelector('[data-trabajo]');
if (progreso) {
  const consultar = async () => {
    try {
      const estado = await (await fetch(`/estado/${progreso.dataset.trabajo}`)).json();
      if (estado.listo) return location.reload();
      document.getElementById('paso').textContent = estado.paso;
    } catch { /* se reintenta */ }
    setTimeout(consultar, 800);
  };
  consultar();
}

// Confirmación antes de borrar.
for (const f of document.querySelectorAll('form[data-confirmar]')) {
  f.addEventListener('submit', (e) => {
    if (!confirm(f.dataset.confirmar)) e.preventDefault();
  });
}
