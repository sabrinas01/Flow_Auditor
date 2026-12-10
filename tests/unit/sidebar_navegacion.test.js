/**
 * Cobertura estática para requisitos visuales/posicionales del sidebar que no
 * tenían test (SRS-FR-M3-310, SRS-FR-M3-312 — HU Notion Épica 2 #12).
 *
 * No usa jsdom ni un navegador real: parsea con regex el <nav> real de cada
 * página (mismo enfoque que tests/test_publicacion_gh_pages.py para el
 * workflow de gh-pages) y verifica el orden/destino de los links, no una
 * reimplementación de la lógica. El orden fijo esperado (SRS-FR-M3-312)
 * incluye por definición que "Recordatorios varios" enlace a
 * recordatorios-varios.html (SRS-FR-M3-310), así que un solo assert cubre
 * ambos requisitos.
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');

function extraerHrefsDelSidebar(archivo) {
  const html = fs.readFileSync(path.join(RAIZ, archivo), 'utf8');
  const navMatch = html.match(/<nav class="flex-1 space-y-2">([\s\S]*?)<\/nav>/);
  if (!navMatch) {
    throw new Error(`No se encontró el <nav> del sidebar en ${archivo}`);
  }
  return [...navMatch[1].matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
}

describe('Orden fijo del menú de navegación (SRS-FR-M3-312) y link a Recordatorios Varios (SRS-FR-M3-310)', () => {
  const ORDEN_ESPERADO = [
    'inicio.html', 'agenda-personal.html', 'planificador.html', 'recordatorios-diarios.html', 'recordatorios-varios.html', 'finanzas.html', 'salud.html', 'ocio.html', 'gestion-emocional.html', 'relaciones-y-limites.html', 'desarrollo-personal.html', 'habitos-y-disciplina.html', 'accesos-directos.html',
  ];

  test.each([
    'recordatorios-diarios.html',
    'recordatorios-varios.html',
    'agenda-personal.html',
    'inicio.html',
    'planificador.html',
    'finanzas.html',
    'salud.html',
    'ocio.html',
    'gestion-emocional.html',
    'relaciones-y-limites.html',
    'desarrollo-personal.html',
    'habitos-y-disciplina.html',
    'accesos-directos.html',
  ])('%s: menú con Planificador en el orden fijo', (pagina) => {
    expect(extraerHrefsDelSidebar(pagina)).toEqual(ORDEN_ESPERADO);
  });

  test('Time Blocking vive en Planificador y ya no se renderiza en Inicio', () => {
    const inicio = fs.readFileSync(path.join(RAIZ, 'inicio.html'), 'utf8');
    const planificador = fs.readFileSync(path.join(RAIZ, 'planificador.html'), 'utf8');

    expect(inicio).not.toContain('id="widget-time-blocking"');
    expect(planificador).toContain('id="widget-time-blocking"');
    expect(planificador).toContain('id="modal-tb-manual"');
    expect(planificador).toContain('id="modal-tb-solapamiento"');
    expect(planificador).toContain('src="./src/utils/time_blocking_page.js"');
  });
});
