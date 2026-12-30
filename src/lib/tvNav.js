/**
 * Detección de entorno (Celular / Android TV / App nativa) y navegación espacial
 * con control remoto (D-pad) optimizada para Alden en TV.
 */

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function getNativeBridge() {
  if (typeof window === 'undefined') return null;
  return window.AldenNative || null;
}

export function isNativeApp() {
  return Boolean(getNativeBridge());
}

export function isTvMode() {
  if (typeof window === 'undefined') return false;
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.isTv === 'function') {
    try {
      if (bridge.isTv()) return true;
    } catch {
      /* noop */
    }
  }
  const ua = navigator.userAgent || '';
  if (/AldenTV|Android\s*TV|AndroidTV|GoogleTV|SmartTV|AFT[A-Z0-9]+|BRAVIA|SHIELD|MiBOX|CrKey|Tizen|Web0S/i.test(ua)) {
    return true;
  }
  try {
    if (window.matchMedia('(hover: none) and (pointer: none)').matches) {
      return true;
    }
  } catch {
    /* noop */
  }
  return false;
}

function getActiveScope() {
  // Soporta tanto el reproductor actual (.nf-player) como el anterior (.player-backdrop)
  const player = document.querySelector('.nf-player, .player-backdrop');
  if (player) return player;
  const modal = document.querySelector('.modal-backdrop, .nf-sheet-backdrop');
  if (modal) return modal;
  return document;
}

function isVisibleFocusable(el) {
  if (!el || el.disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  // checkVisibility es mucho más rápido que getComputedStyle en navegadores modernos
  if (typeof el.checkVisibility === 'function') {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
      return false;
    }
  }
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  return true;
}

export function getFocusables(scope = getActiveScope()) {
  const nodes = scope.querySelectorAll(FOCUSABLE_SELECTOR);
  const out = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    if (isVisibleFocusable(el)) {
      out.push(el);
    }
  }
  return out;
}

function scrollToElementFast(el) {
  try {
    // En TV el scroll instantáneo ('auto') evita tirones y retrasos acumulados
    el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
  } catch {
    try {
      el.scrollIntoView(false);
    } catch {
      /* noop */
    }
  }
}

export function focusFirstIn(scope) {
  if (!scope) return false;
  const first = getFocusables(scope)[0];
  if (!first) return false;
  first.focus({ preventScroll: true });
  scrollToElementFast(first);
  return true;
}

function pickNextDirectional(current, candidates, dir) {
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best = null;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i];
    if (el === current) continue;
    const r = el.getBoundingClientRect();

    // Descarta elementos muy lejos verticalmente en búsquedas horizontales para acelerar
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;
    let overlaps = false;

    if (dir === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
      overlaps = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (dir === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
      overlaps = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (dir === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
      overlaps = r.right > cur.left + 4 && r.left < cur.right - 4;
    } else if (dir === 'up') {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
      overlaps = r.right > cur.left + 4 && r.left < cur.right - 4;
    }

    // Prioriza elementos alineados en la misma fila/columna (vital en grillas y carruseles de TV).
    const alignPenalty = overlaps ? 0.3 : 2.5;
    const score = primary + secondary * alignPenalty;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function initTvNavigation() {
  if (typeof window === 'undefined') return () => {};

  const tv = isTvMode();
  if (tv) {
    document.documentElement.classList.add('tv-mode');
  }

  let lastNavAt = 0;

  const onKeyDown = (e) => {
    const key = e.key;
    const isArrow =
      key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';

    if (!isArrow) return;

    // Marcar modo foco por teclado/control remoto para activar los anillos ámbar.
    document.documentElement.classList.add('dpad-active');

    const active = document.activeElement;
    const tag = active?.tagName?.toLowerCase();

    // Respetar el cursor dentro de campos de texto en Left/Right y en selects nativos.
    if (tag === 'select' || tag === 'textarea') return;
    if (
      tag === 'input' &&
      active.type !== 'button' &&
      active.type !== 'submit' &&
      active.type !== 'checkbox'
    ) {
      if (key === 'ArrowLeft' || key === 'ArrowRight') return;
    }

    // Permitir que el reproductor de video consuma Left/Right cuando el foco está en el video.
    if (e.defaultPrevented) return;
    if (tag === 'video' && (key === 'ArrowLeft' || key === 'ArrowRight')) return;

    // Evita saturar la TV cuando dejan presionada una flecha (repetición de tecla)
    const now = performance.now();
    if (e.repeat && now - lastNavAt < 75) {
      e.preventDefault();
      return;
    }
    lastNavAt = now;

    const scope = getActiveScope();
    const focusables = getFocusables(scope);
    if (!focusables.length) return;

    // Si no hay foco dentro del contenedor activo, enfocar el primero.
    if (!active || active === document.body || !scope.contains(active)) {
      e.preventDefault();
      focusFirstIn(scope);
      return;
    }

    const dir =
      key === 'ArrowRight'
        ? 'right'
        : key === 'ArrowLeft'
          ? 'left'
          : key === 'ArrowDown'
            ? 'down'
            : 'up';
    const next = pickNextDirectional(active, focusables, dir);
    if (next) {
      e.preventDefault();
      next.focus({ preventScroll: true });
      scrollToElementFast(next);
    }
  };

  const onPointerDown = () => {
    document.documentElement.classList.remove('dpad-active');
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerdown', onPointerDown, { passive: true });

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('pointerdown', onPointerDown);
  };
}
