import React, { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '../../components/AdminSidebar';
import { CodeGsModal } from '../../components/CodeGsModal';
import { ImageEditorModal } from '../../components/ImageEditorModal';
import { LoginPage } from '../../components/LoginPage';
import { TopBar } from '../../components/TopBar';
import {
  getSubmoduleHref,
  isStudioSubmodule,
  MODULE_DEF,
  SUBMODULES,
  type ModuleKey,
  type SubmoduleKey,
} from '../../lib/navigation';
import { readJsonStorage, writeJsonStorage } from '../../lib/storage';
import type { StudioWorkspaceState } from './useStudioWorkspace';

interface StudioShellProps {
  activeModule: ModuleKey;
  activeSubmodule: SubmoduleKey;
  state: StudioWorkspaceState;
  children: React.ReactNode;
}

export const StudioShell: React.FC<StudioShellProps> = ({
  activeModule,
  activeSubmodule,
  state,
  children,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readJsonStorage<boolean>('sidebarCollapsed', false)
  );
  const [codeModalOpen, setCodeModalOpen] = useState(false);

  const {
    isEst,
    session,
    hydrated,
    theme,
    setTheme,
    signature,
    students,
    sending,
    assetsVerified,
    inlineCount,
    attachmentCount,
    editingAsset,
    setEditingAssetId,
    toasts,
    addToast,
    handleLoginSuccess,
    handleLogout,
    handleSaveEditedAsset,
  } = state;

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage('sidebarCollapsed', sidebarCollapsed);
  }, [hydrated, sidebarCollapsed]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  // ⌘B / Ctrl+B toggles sidebar without interfering with bold inside inputs or the Word editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'b') {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
        return;
      }
      e.preventDefault();
      if (window.matchMedia('(min-width: 1024px)').matches) {
        toggleSidebarCollapsed();
      } else {
        setSidebarOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebarCollapsed]);

  // Lock body scroll & close mobile drawer on Escape or resize to desktop
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    const desktopMq = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (desktopMq.matches) setSidebarOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    desktopMq.addEventListener('change', onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      desktopMq.removeEventListener('change', onResize);
    };
  }, [sidebarOpen]);

  const navigateTo = useCallback(
    (href: string) => {
      if (sending) {
        addToast('Hay un envío en curso. Deténlo antes de cambiar de página.', 'error');
        return;
      }
      setSidebarOpen(false);
      if (window.location.pathname === href && !href.includes('?')) return;
      window.location.assign(href);
    },
    [sending, addToast]
  );

  const handleSelectModule = (modKey: ModuleKey) => {
    const href = getSubmoduleHref(modKey, MODULE_DEF[modKey].defaultSubmodule);
    navigateTo(href);
  };

  const handleSelectSubmodule = (modKey: ModuleKey, subKey: SubmoduleKey) => {
    const href = getSubmoduleHref(modKey, subKey);
    navigateTo(href);
  };

  const activeModuleDef = MODULE_DEF[activeModule];
  const activeSubDef =
    (SUBMODULES[activeModule] || []).find((sub) => sub.key === activeSubmodule) ||
    SUBMODULES[activeModule][0];

  if (!session) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className={`admin-shell ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <AdminSidebar
        activeModule={activeModule}
        activeSubmodule={activeSubmodule}
        onSelectModule={handleSelectModule}
        onSelectSubmodule={handleSelectSubmodule}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebarCollapsed}
        specialistName={signature.name || session.user.name}
        specialistRole={signature.role || session.user.role}
        specialistEmail={signature.email || session.user.email}
        specialistAvatarUrl={session.user.avatarUrl}
        studentCount={students.length}
        onOpenSignatureConfig={() => {
          const href = isEst
            ? `${getSubmoduleHref('correos-estudiantes', 'estudiantes-config')}?tab=signature`
            : `${getSubmoduleHref('correos-masivos', 'configuracion')}?tab=signature`;
          navigateTo(href);
        }}
        onLogout={() => {
          setSidebarOpen(false);
          handleLogout();
        }}
      />

      <div className="admin-workspace">
        <TopBar
          moduleLabel={activeModuleDef.label}
          submoduleLabel={activeSubDef.label}
          sidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={toggleSidebarCollapsed}
          onOpenMobileSidebar={() => setSidebarOpen(true)}
          onOpenCodeModal={() => setCodeModalOpen(true)}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          assetsVerified={assetsVerified}
          inlineCount={inlineCount}
          attachmentCount={attachmentCount}
          showMailActions={isStudioSubmodule(activeSubmodule)}
          showCodeGs={!isEst}
        />

        <main id="main-content" className="app-main">
          {children}
        </main>
      </div>

      {editingAsset && (
        <ImageEditorModal
          asset={editingAsset}
          onClose={() => setEditingAssetId(null)}
          onSave={handleSaveEditedAsset}
        />
      )}

      {codeModalOpen && (
        <CodeGsModal
          onClose={() => setCodeModalOpen(false)}
          onCopied={() => addToast('Code.gs copiado al portapapeles.', 'success')}
        />
      )}

      <div className="toast-wrap" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast toast-${item.type}`}>
            {item.message}
          </div>
        ))}
      </div>
    </div>
  );
};
