import React, { useEffect, useState } from 'react';
import { LogOut, PanelLeftClose, PanelLeftOpen, Settings2, X } from 'lucide-react';
import {
  MODULE_DEF,
  NAV_GROUPS,
  SUBMODULES,
  type ModuleKey,
  type SubmoduleKey,
} from '../lib/navigation';

function useSidebarShortcut(): string {
  const [shortcut, setShortcut] = useState('Ctrl+B');
  useEffect(() => {
    if (/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)) {
      setShortcut('⌘B');
    }
  }, []);
  return shortcut;
}

interface AdminSidebarProps {
  activeModule: ModuleKey;
  activeSubmodule: SubmoduleKey;
  onSelectModule: (moduleKey: ModuleKey) => void;
  onSelectSubmodule: (moduleKey: ModuleKey, subKey: SubmoduleKey) => void;
  isOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  specialistName: string;
  specialistRole: string;
  specialistEmail: string;
  specialistAvatarUrl?: string;
  studentCount: number;
  onOpenSignatureConfig: () => void;
  onLogout: () => void;
}

function getInitials(name: string): string {
  const parts = String(name || 'US')
    .replace(/^(Ing\.|Lic\.|Dr\.|Mg\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeModule,
  activeSubmodule,
  onSelectModule,
  onSelectSubmodule,
  isOpen,
  onClose,
  collapsed,
  onToggleCollapsed,
  specialistName,
  specialistRole,
  specialistEmail,
  specialistAvatarUrl,
  studentCount,
  onOpenSignatureConfig,
  onLogout,
}) => {
  const shortcut = useSidebarShortcut();

  return (
    <>
      {isOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        id="admin-sidebar"
        className={`admin-sidebar ${isOpen ? 'is-open' : ''} ${collapsed ? 'is-collapsed' : ''}`}
        aria-label="Navegación principal de módulos"
      >
        {/* Cabecera institucional */}
        <header className="sidebar-brand">
          <div className="sidebar-mark" aria-hidden="true">
            USS
          </div>
          <div className="sidebar-brand-copy">
            <strong>Centro de Informática</strong>
            <span>Panel administrativo</span>
          </div>

          <button
            type="button"
            className="sidebar-icon-btn sidebar-desktop-only"
            onClick={onToggleCollapsed}
            title={`Ocultar barra lateral (${shortcut})`}
            aria-label={`Ocultar barra lateral (${shortcut})`}
            aria-controls="admin-sidebar"
            aria-expanded={!collapsed}
          >
            <PanelLeftClose size={17} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="sidebar-icon-btn sidebar-mobile-only"
            onClick={onClose}
            aria-label="Cerrar menú lateral"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {/* Módulos y submódulos */}
        <nav className="sidebar-nav" aria-label="Módulos y submódulos">
          {NAV_GROUPS.map((group) => (
            <section className="sidebar-group" key={group.id} aria-labelledby={`nav-group-${group.id}`}>
              <h2 className="sidebar-group-label" id={`nav-group-${group.id}`}>
                {group.label}
              </h2>
              <ul className="sidebar-module-list">
                {group.modules.map((modKey) => {
                  const mod = MODULE_DEF[modKey];
                  const ModIcon = mod.icon;
                  const isModActive = activeModule === modKey;
                  const submodules = SUBMODULES[modKey] || [];

                  return (
                    <li key={modKey} className="sidebar-module-item">
                      <a
                        href={mod.href}
                        className={`sidebar-module-btn ${isModActive ? 'is-active' : ''}`}
                        onClick={(event) => {
                          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                            return;
                          }
                          event.preventDefault();
                          onSelectModule(modKey);
                        }}
                        aria-current={isModActive && submodules.length <= 1 ? 'page' : undefined}
                        aria-expanded={submodules.length > 0 ? isModActive : undefined}
                      >
                        <ModIcon size={17} className="sidebar-item-icon" aria-hidden="true" />
                        <span className="sidebar-item-text">{mod.label}</span>
                        {modKey === activeModule && studentCount > 0 && (
                          <span
                            className={`sidebar-count-badge ${isModActive ? 'is-active' : ''}`}
                            title={`${studentCount} estudiantes cargados`}
                          >
                            {studentCount}
                          </span>
                        )}
                      </a>

                      {isModActive && submodules.length > 0 && (
                        <ul className="sidebar-sub-list">
                          {submodules.map((sub) => {
                            const isSubActive = activeSubmodule === sub.key;
                            return (
                              <li key={sub.key}>
                                <a
                                  href={sub.href}
                                  className={`sidebar-sub-btn ${isSubActive ? 'is-active' : ''}`}
                                  onClick={(event) => {
                                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                                      return;
                                    }
                                    event.preventDefault();
                                    onSelectSubmodule(modKey, sub.key);
                                  }}
                                  aria-current={isSubActive ? 'page' : undefined}
                                >
                                  <span className="sidebar-sub-dot" aria-hidden="true" />
                                  <span className="sidebar-sub-label">{sub.label}</span>
                                </a>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>

        {/* Pie del sidebar: especialista autenticado */}
        <footer className="sidebar-footer">
          <div className="sidebar-user">
            <div className="sidebar-avatar" aria-hidden="true">
              {specialistAvatarUrl ? (
                <img src={specialistAvatarUrl} alt="" className="sidebar-avatar-img" />
              ) : (
                getInitials(specialistName)
              )}
            </div>
            <div className="sidebar-user-info">
              <strong title={specialistName}>{specialistName || 'Especialista CIS'}</strong>
              <span title={specialistRole}>{specialistRole || 'Centro de Informática'}</span>
              {specialistEmail && (
                <span className="sidebar-user-email" title={specialistEmail}>
                  {specialistEmail}
                </span>
              )}
            </div>
            <div className="sidebar-user-actions">
              <button
                type="button"
                className="sidebar-icon-btn"
                onClick={onOpenSignatureConfig}
                title="Configuración y firma"
                aria-label="Configuración y firma"
              >
                <Settings2 size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sidebar-icon-btn sidebar-logout-btn"
                onClick={onLogout}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
              >
                <LogOut size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        </footer>
      </aside>
    </>
  );
};

export const SidebarExpandButton: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  const shortcut = useSidebarShortcut();
  return (
    <button
      type="button"
      className="btn-quiet icon-btn header-sidebar-toggle"
      onClick={onClick}
      title={`Mostrar barra lateral (${shortcut})`}
      aria-label={`Mostrar barra lateral (${shortcut})`}
      aria-controls="admin-sidebar"
      aria-expanded={false}
    >
      <PanelLeftOpen size={17} aria-hidden="true" />
    </button>
  );
};
