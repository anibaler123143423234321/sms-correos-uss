import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Code2,
  Menu,
  Moon,
  Sun,
} from 'lucide-react';
import type { ThemeMode } from '../lib/types';
import { SidebarExpandButton } from './AdminSidebar';

interface TopBarProps {
  moduleLabel: string;
  submoduleLabel: string;
  sidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onOpenCodeModal: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  assetsVerified: boolean;
  inlineCount: number;
  attachmentCount: number;
  showMailActions: boolean;
  /** Code.gs solo sirve al módulo que envía por Apps Script. */
  showCodeGs?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  moduleLabel,
  submoduleLabel,
  sidebarCollapsed,
  onExpandSidebar,
  onOpenMobileSidebar,
  onOpenCodeModal,
  theme,
  onToggleTheme,
  assetsVerified,
  inlineCount,
  attachmentCount,
  showMailActions,
  showCodeGs = true,
}) => {
  return (
    <header className="workspace-topbar">
      <div className="workspace-topbar-inner">
        <div className="topbar-left">
          <button
            type="button"
            className="btn-quiet icon-btn mobile-menu-btn"
            onClick={onOpenMobileSidebar}
            aria-label="Abrir menú de módulos"
            aria-controls="admin-sidebar"
          >
            <Menu size={18} aria-hidden="true" />
          </button>

          {sidebarCollapsed && <SidebarExpandButton onClick={onExpandSidebar} />}

          <div className="topbar-title-block">
            <nav className="topbar-breadcrumb" aria-label="Ruta actual">
              <ol>
                <li><span>{moduleLabel}</span></li>
                <li aria-hidden="true" className="crumb-sep">
                  <ChevronRight size={13} />
                </li>
                <li aria-current="page" className="crumb-current">
                  {submoduleLabel}
                </li>
              </ol>
            </nav>
            <h1>{submoduleLabel}</h1>
          </div>
        </div>

        <div className="top-actions">
          {showMailActions && (
            <span
              className={`verify-pill ${assetsVerified ? 'is-ok' : 'is-pending'}`}
              title={
                assetsVerified
                  ? 'Imágenes y adjuntos verificados con Apps Script'
                  : 'Verifica las imágenes antes de enviar'
              }
            >
              {assetsVerified ? (
                <CheckCircle2 size={14} aria-hidden="true" />
              ) : (
                <AlertCircle size={14} aria-hidden="true" />
              )}
              <span className="pill-text">
                {inlineCount} en texto · {attachmentCount} adj.
              </span>
            </span>
          )}

          {showCodeGs && (
            <button
              type="button"
              className="btn-small btn-quiet"
              onClick={onOpenCodeModal}
              title="Ver y copiar Code.gs actualizado para Apps Script"
            >
              <Code2 size={14} aria-hidden="true" />
              <span className="top-btn-label">Code.gs</span>
            </button>
          )}

          <button
            type="button"
            className="btn-quiet icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          >
            {theme === 'dark' ? (
              <Sun size={16} aria-hidden="true" />
            ) : (
              <Moon size={16} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
