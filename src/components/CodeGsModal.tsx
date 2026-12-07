import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import codeGsSource from '../../Code.gs?raw';

interface CodeGsModalProps {
  onClose: () => void;
  onCopied: () => void;
}

export const CodeGsModal: React.FC<CodeGsModalProps> = ({ onClose, onCopied }) => {
  const [copied, setCopied] = useState(false);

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
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Código actualizado de Apps Script">
      <div className="code-modal">
        <header className="editor-modal-header">
          <div className="editor-modal-title">
            <span className="eyebrow">Google Apps Script · API v3 dinámica</span>
            <h2>Code.gs actualizado</h2>
          </div>
          <div className="editor-modal-history">
            <button type="button" className="btn-small btn-primary" onClick={handleCopy}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copiado al portapapeles' : 'Copiar Code.gs'}</span>
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="code-modal-steps">
          <span>
            <strong>1.</strong> Abre tu hoja de Google → <em>Extensiones → Apps Script</em>.
          </span>
          <span>
            <strong>2.</strong> Reemplaza el contenido de <code>Code.gs</code> con este código y guarda.
          </span>
          <span>
            <strong>3.</strong> Pulsa <em>Implementar → Administrar implementaciones → Editar (Nueva versión)</em>.
          </span>
        </div>

        <pre className="code-modal-pre">{codeGsSource}</pre>
      </div>
    </div>
  );
};
