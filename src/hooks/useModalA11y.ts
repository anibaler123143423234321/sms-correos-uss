import { useEffect } from 'react';

/**
 * Accesibilidad para modales:
 * - Cierra con tecla Escape.
 * - Bloquea el scroll del body mientras está abierto.
 * - Devuelve el foco al elemento previo al cerrarse.
 */
export function useModalA11y(onClose: () => void, active = true): void {
  useEffect(() => {
    if (!active) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [active, onClose]);
}
