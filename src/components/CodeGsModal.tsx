import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import codeGsSource from '../../Code.gs?raw';
import { useModalA11y } from '../hooks/useModalA11y';

interface CodeGsModalProps {
  onClose: () => void;
  onCopied: () => void;
}

export const CodeGsModal: React.FC<CodeGsModalProps> = ({ onClose, onCopied }) => {
  const [copied, setCopied] = useState(false);
  useModalA11y(onClose);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeGsSource);
      setCopied(true);
      onCopied();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="code-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="code-modal">
        <header className="editor-modal-header">
          <div className="editor-modal-title">
            <span className="eyebrow">Google Apps Script · API v3 dinámica</span>
            <h2 id="code-modal-title">Code.gs actualizado</h2>
          </div>
          <div className="editor-modal-history">
            <button type="button" className="btn-small btn-primary" onClick={handleCopy}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copiado al portapapeles' : 'Copiar Code.gs'}</span>
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar ventana">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <ol className="code-modal-steps">
          <li>
            Abre tu hoja de Google → <em>Extensiones → Apps Script</em>.
          </li>
          <li>
            Reemplaza el contenido de <code>Code.gs</code> con este código y guarda.
          </li>
          <li>
            Pulsa <em>Implementar → Administrar implementaciones → Editar (Nueva versión)</em>.
          </li>
        </ol>

        <pre className="code-modal-pre">
          <code>{codeGsSource}</code>
        </pre>
      </div>
    </div>
  );
};
