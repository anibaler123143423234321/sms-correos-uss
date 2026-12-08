import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

interface ConfirmOptions {
  title?: string;
  okLabel?: string;
  cancelLabel?: string;
}

interface ConfirmBoxProps extends Required<ConfirmOptions> {
  message: string;
  onClose: (ok: boolean) => void;
}

const ConfirmBox: React.FC<ConfirmBoxProps> = ({ title, message, okLabel, cancelLabel, onClose }) => {
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    okRef.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(false);
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(false);
      }}
    >
      <div className="confirm-modal">
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-message">{message}</p>
        <div className="confirm-actions">
          <button type="button" className="btn-small btn-quiet" onClick={() => onClose(false)}>
            {cancelLabel}
          </button>
          <button ref={okRef} type="button" className="btn-small btn-primary" onClick={() => onClose(true)}>
            {okLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Confirmación dentro de la página, en lugar de window.confirm: funciona también
 * en navegadores integrados que no muestran los cuadros del sistema.
 */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = (ok: boolean) => {
      root.unmount();
      host.remove();
      resolve(ok);
    };
    root.render(
      <ConfirmBox
        title={options.title || 'Confirma antes de seguir'}
        message={message}
        okLabel={options.okLabel || 'Aceptar'}
        cancelLabel={options.cancelLabel || 'Cancelar'}
        onClose={close}
      />
    );
  });
}
