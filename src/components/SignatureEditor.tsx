import React, { useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { renderSignatureHtml } from '../lib/emailEngine';
import { readFileAsDataUrl } from '../lib/imageUtils';
import type { SignatureConfig, SocialLinkItem } from '../lib/types';

interface SignatureEditorProps {
  signature: SignatureConfig;
  onChange: (patch: Partial<SignatureConfig>) => void;
  onReset: () => void;
}

export const SignatureEditor: React.FC<SignatureEditorProps> = ({
  signature,
  onChange,
  onReset,
}) => {
  const logoFileRef = useRef<HTMLInputElement>(null);
  const [newSocialLabel, setNewSocialLabel] = useState('');
  const [newSocialUrl, setNewSocialUrl] = useState('');
  const [newSocialIcon, setNewSocialIcon] = useState('');

  const previewHtml = useMemo(() => renderSignatureHtml(signature, true), [signature]);

  const handleUploadLogo = async (file: File) => {
    try {
      const dataUrl = await readFileAsDataUrl(file);
      onChange({ logoDataUrl: dataUrl, showLogo: true });
    } catch {
      // Ignore unreadable file
    }
  };

  const updateSocial = (id: string, patch: Partial<SocialLinkItem>) => {
    const next = (signature.socials || []).map((item) =>
      item.id === id ? { ...item, ...patch } : item
    );
    onChange({ socials: next });
  };

  const removeSocial = (id: string) => {
    onChange({ socials: (signature.socials || []).filter((item) => item.id !== id) });
  };

  const handleAddSocial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSocialLabel.trim() || !newSocialUrl.trim()) return;
    const item: SocialLinkItem = {
      id: `soc_${Date.now()}`,
      label: newSocialLabel.trim(),
      url: newSocialUrl.trim(),
      iconUrl: newSocialIcon.trim(),
      enabled: true,
    };
    onChange({ socials: [...(signature.socials || []), item], showSocials: true });
    setNewSocialLabel('');
    setNewSocialUrl('');
    setNewSocialIcon('');
  };

  return (
    <div className="sig-studio">
      <div className="sig-editor-col">
        <div className="sig-group">
          <div className="sig-group-head">
            <h3>Datos personales e institucionales</h3>
            <button type="button" className="btn-xs btn-quiet" onClick={onReset}>
              <RotateCcw size={12} aria-hidden="true" />
              <span>Restaurar firma USS</span>
            </button>
          </div>

          <div className="sig-fields-grid">
            <div className="field">
              <label htmlFor="sigInst">Institución (línea superior)</label>
              <input
                id="sigInst"
                type="text"
                value={signature.institution}
                onChange={(e) => onChange({ institution: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sigName">Nombre completo</label>
              <input
                id="sigName"
                type="text"
                value={signature.name}
                onChange={(e) => onChange({ name: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sigRole">Cargo / Especialidad</label>
              <input
                id="sigRole"
                type="text"
                value={signature.role}
                onChange={(e) => onChange({ role: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sigDept">Área / Departamento</label>
              <input
                id="sigDept"
                type="text"
                value={signature.department}
                onChange={(e) => onChange({ department: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sigPhoneLabel">Etiqueta de teléfono</label>
              <input
                id="sigPhoneLabel"
                type="text"
                value={signature.phoneLabel}
                onChange={(e) => onChange({ phoneLabel: e.target.value })}
                placeholder="Cel: / WhatsApp: / Teléf.:"
              />
            </div>
            <div className="field">
              <label htmlFor="sigPhone">Número de teléfono</label>
              <input
                id="sigPhone"
                type="text"
                value={signature.phone}
                onChange={(e) => onChange({ phone: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sigEmail">Correo de contacto</label>
              <input
                id="sigEmail"
                type="email"
                value={signature.email}
                onChange={(e) => onChange({ email: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="sigWeb">Sitio web (enlace del logo y texto)</label>
              <input
                id="sigWeb"
                type="url"
                value={signature.website}
                onChange={(e) => onChange({ website: e.target.value })}
                placeholder="https://www.uss.edu.pe/"
              />
            </div>
            <div className="field field-wide">
              <label htmlFor="sigExtra">Línea adicional opcional (dirección, horario, anexo)</label>
              <input
                id="sigExtra"
                type="text"
                value={signature.extraLine}
                onChange={(e) => onChange({ extraLine: e.target.value })}
                placeholder="Ej. Atención de lunes a viernes · 8:00 a. m. a 5:00 p. m."
              />
            </div>
          </div>
        </div>

        <div className="sig-group">
          <div className="sig-group-head">
            <h3>Logo y estilo visual</h3>
          </div>

          <div className="sig-fields-grid">
            <div className="field field-wide">
              <label htmlFor="sigLogoUrl">URL del logo (o sube uno local)</label>
              <div className="sig-logo-row">
                <input
                  id="sigLogoUrl"
                  type="url"
                  value={signature.logoUrl}
                  onChange={(e) => onChange({ logoUrl: e.target.value, logoDataUrl: undefined })}
                  placeholder="https://transformatumundo.pe/firmauss/logo-firma.png"
                />
                <button
                  type="button"
                  className="btn-small btn-secondary"
                  onClick={() => logoFileRef.current?.click()}
                >
                  <Upload size={13} aria-hidden="true" />
                  <span>Subir logo</span>
                </button>
                {signature.logoDataUrl && (
                  <button
                    type="button"
                    className="btn-small btn-quiet"
                    onClick={() => onChange({ logoDataUrl: undefined })}
                    title="Volver al logo por URL"
                  >
                    <ImageIcon size={13} aria-hidden="true" />
                    <span>Usar URL</span>
                  </button>
                )}
                <input
                  ref={logoFileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleUploadLogo(file);
                    e.target.value = '';
                  }}
                />
              </div>
              {signature.logoDataUrl && (
                <span className="text-muted">
                  Logo local cargado: se enviará incrustado automáticamente (cid:firma_logo).
                </span>
              )}
            </div>

            <div className="field">
              <label htmlFor="sigLogoSize">
                Tamaño del logo: <strong>{signature.logoSize}px</strong>
              </label>
              <input
                id="sigLogoSize"
                type="range"
                min={56}
                max={160}
                step={4}
                value={signature.logoSize}
                onChange={(e) => onChange({ logoSize: Number(e.target.value) })}
              />
            </div>

            <div className="field">
              <label htmlFor="sigNameSize">
                Tamaño del nombre: <strong>{signature.nameSize}px</strong>
              </label>
              <input
                id="sigNameSize"
                type="range"
                min={18}
                max={32}
                step={1}
                value={signature.nameSize}
                onChange={(e) => onChange({ nameSize: Number(e.target.value) })}
              />
            </div>

            <div className="field">
              <label htmlFor="sigNameFont">Tipografía del nombre</label>
              <select
                id="sigNameFont"
                value={signature.nameFont}
                onChange={(e) => onChange({ nameFont: e.target.value as 'serif' | 'sans' })}
              >
                <option value="serif">Clásica institucional (Georgia Serif)</option>
                <option value="sans">Moderna limpia (Arial Sans)</option>
              </select>
            </div>

            <div className="field">
              <label>Colores de la firma</label>
              <div className="sig-color-pair">
                <label className="color-chip-label">
                  <input
                    type="color"
                    className="color-native"
                    value={signature.accentColor}
                    onChange={(e) => onChange({ accentColor: e.target.value })}
                  />
                  <span>Acento / Cargo</span>
                </label>
                <label className="color-chip-label">
                  <input
                    type="color"
                    className="color-native"
                    value={signature.nameColor}
                    onChange={(e) => onChange({ nameColor: e.target.value })}
                  />
                  <span>Nombre</span>
                </label>
              </div>
            </div>
          </div>

          <div className="sig-toggles">
            <label className="check-pill">
              <input
                type="checkbox"
                checked={signature.showLogo}
                onChange={(e) => onChange({ showLogo: e.target.checked })}
              />
              <span>Mostrar logo</span>
            </label>
            <label className="check-pill">
              <input
                type="checkbox"
                checked={signature.showDivider}
                onChange={(e) => onChange({ showDivider: e.target.checked })}
              />
              <span>Línea divisoria superior</span>
            </label>
            <label className="check-pill">
              <input
                type="checkbox"
                checked={signature.showWebsiteLine}
                onChange={(e) => onChange({ showWebsiteLine: e.target.checked })}
              />
              <span>Mostrar enlace web en texto</span>
            </label>
            <label className="check-pill">
              <input
                type="checkbox"
                checked={signature.showSocials}
                onChange={(e) => onChange({ showSocials: e.target.checked })}
              />
              <span>Mostrar redes sociales</span>
            </label>
            <label className="check-pill">
              <input
                type="checkbox"
                checked={signature.showLegalNotice}
                onChange={(e) => onChange({ showLegalNotice: e.target.checked })}
              />
              <span>Incluir aviso legal</span>
            </label>
          </div>
        </div>

        <div className="sig-group">
          <div className="sig-group-head">
            <h3>Redes sociales y enlaces</h3>
          </div>

          <div className="social-edit-list">
            {(signature.socials || []).map((item) => (
              <div className="social-edit-row" key={item.id}>
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={(e) => updateSocial(item.id, { enabled: e.target.checked })}
                  aria-label={`Activar ${item.label}`}
                />
                <input
                  type="text"
                  value={item.label}
                  onChange={(e) => updateSocial(item.id, { label: e.target.value })}
                  placeholder="Nombre"
                  aria-label="Nombre de red social"
                />
                <input
                  type="url"
                  value={item.url}
                  onChange={(e) => updateSocial(item.id, { url: e.target.value })}
                  placeholder="https://..."
                  aria-label="URL de red social"
                />
                <input
                  type="url"
                  value={item.iconUrl}
                  onChange={(e) => updateSocial(item.id, { iconUrl: e.target.value })}
                  placeholder="URL de ícono (opcional)"
                  aria-label="URL del ícono"
                />
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  onClick={() => removeSocial(item.id)}
                  aria-label={`Eliminar ${item.label}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>

          <form className="social-add-row" onSubmit={handleAddSocial}>
            <input
              type="text"
              value={newSocialLabel}
              onChange={(e) => setNewSocialLabel(e.target.value)}
              placeholder="Nueva red (ej. WhatsApp)"
              aria-label="Nombre de nueva red"
            />
            <input
              type="url"
              value={newSocialUrl}
              onChange={(e) => setNewSocialUrl(e.target.value)}
              placeholder="URL (https://wa.me/...)"
              aria-label="Enlace de nueva red"
            />
            <input
              type="url"
              value={newSocialIcon}
              onChange={(e) => setNewSocialIcon(e.target.value)}
              placeholder="URL de ícono (vacío = botón)"
              aria-label="Ícono opcional"
            />
            <button type="submit" className="btn-small btn-primary">
              <Plus size={13} aria-hidden="true" />
              <span>Agregar</span>
            </button>
          </form>
        </div>

        {signature.showLegalNotice && (
          <div className="sig-group">
            <div className="sig-group-head">
              <h3>Aviso legal editable (Español / Inglés)</h3>
            </div>
            <div className="sig-fields-grid">
              <div className="field field-wide">
                <label htmlFor="sigLegalEs">AVISO LEGAL (Español)</label>
                <textarea
                  id="sigLegalEs"
                  rows={3}
                  value={signature.legalTextEs}
                  onChange={(e) => onChange({ legalTextEs: e.target.value })}
                />
              </div>
              <div className="field field-wide">
                <label htmlFor="sigLegalEn">DISCLAIMER (Inglés — déjalo vacío si no lo necesitas)</label>
                <textarea
                  id="sigLegalEn"
                  rows={3}
                  value={signature.legalTextEn}
                  onChange={(e) => onChange({ legalTextEn: e.target.value })}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <aside className="sig-preview-col">
        <div className="sig-preview-sticky">
          <span className="eyebrow">Vista previa en tiempo real</span>
          <div className="sig-preview-paper">
            <div className="sig-preview-greeting">Saludos,</div>
            <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        </div>
      </aside>
    </div>
  );
};
