/**
 * Detección de entorno (Celular / Android TV / App nativa) y navegación espacial
 * con control remoto (D-pad) para Alden.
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
  const player = document.querySelector('.player-backdrop');
  if (player) return player;
  const modal = document.querySelector('.modal-backdrop');
  if (modal) return modal;
  return document;
}

function isVisibleFocusable(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.disabled) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
    return false;
  }
  return true;
}

export function getFocusables(scope = getActiveScope()) {
  return Array.from(scope.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isVisibleFocusable);
}

export function focusFirstIn(scope) {
  if (!scope) return false;
  const first = getFocusables(scope)[0];
  if (!first) return false;
  first.focus({ preventScroll: false });
  try {
    first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    /* noop */
  }
  return true;
}

function pickNextDirectional(current, candidates, dir) {
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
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
    const alignPenalty = overlaps ? 0.35 : 2.3;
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

  const onKeyDown = (e) => {
    const key = e.key;
    const isArrow = key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';

    if (isArrow) {
      // Marcar modo foco por teclado/control remoto para activar los anillos ámbar.
      document.documentElement.classList.add('dpad-active');

      const active = document.activeElement;
      const tag = active?.tagName?.toLowerCase();

      // Respetar el cursor dentro de campos de texto en Left/Right y en selects nativos.
      if (tag === 'select') return;
      if (tag === 'textarea') return;
      if (tag === 'input' && active.type !== 'button' && active.type !== 'submit' && active.type !== 'checkbox') {
        if (key === 'ArrowLeft' || key === 'ArrowRight') return;
      }

      // Permitir que el reproductor de video consuma Left/Right cuando el foco está en el video.
      if (e.defaultPrevented) return;
      if (tag === 'video' && (key === 'ArrowLeft' || key === 'ArrowRight')) return;

      const scope = getActiveScope();
      const focusables = getFocusables(scope);
      if (!focusables.length) return;

      // Si no hay foco dentro del contenedor activo (ej. recién abierto modal o pantalla TV), enfocar el primero.
      if (!active || active === document.body || !scope.contains(active)) {
        e.preventDefault();
        focusFirstIn(scope);
        return;
      }

      const dir =
        key === 'ArrowRight' ? 'right' : key === 'ArrowLeft' ? 'left' : key === 'ArrowDown' ? 'down' : 'up';
      const next = pickNextDirectional(active, focusables, dir);
      if (next) {
        e.preventDefault();
        next.focus({ preventScroll: false });
        try {
          next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        } catch {
          next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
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
