import React, { useEffect, useState } from 'react';
import { CodeGsModal } from '../../components/CodeGsModal';
import { ConfigDrawer, type ConfigTab } from '../../components/ConfigDrawer';
import { workspaceOf, type ModuleKey, type SubmoduleKey } from '../../lib/navigation';
import { StudioShell } from '../studio/StudioShell';
import { useStudioWorkspace } from '../studio/useStudioWorkspace';

interface ConfigPageProps {
  moduleKey: ModuleKey;
  submoduleKey: SubmoduleKey;
}

const VALID_CONFIG_TABS = new Set<ConfigTab>(['signature', 'variables', 'connection']);

export const ConfigPage: React.FC<ConfigPageProps> = ({ moduleKey, submoduleKey }) => {
  const workspace = workspaceOf(moduleKey);
  const state = useStudioWorkspace({ workspace, autoConnectSheet: false });
  const [configTab, setConfigTab] = useState<ConfigTab>('signature');
  const [codeModalOpen, setCodeModalOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reqTab = params.get('tab') as ConfigTab | null;
    if (reqTab && VALID_CONFIG_TABS.has(reqTab)) {
      setConfigTab(reqTab);
    }
  }, []);

  return (
    <StudioShell activeModule={moduleKey} activeSubmodule={submoduleKey} state={state}>
      <div className="tab-stage">
        <ConfigDrawer
          mode={workspace}
          activeTab={configTab}
          onChangeTab={setConfigTab}
          connection={state.connection}
          onUpdateConnection={state.handleUpdateConnection}
          examVariables={state.examVariables}
          onUpdateVariable={state.handleUpdateVariable}
          onAddVariable={state.handleAddVariable}
          onRemoveVariable={state.handleRemoveVariable}
          onResetVariables={state.handleResetVariables}
          signature={state.signature}
          onUpdateSignature={state.handleUpdateSignature}
          onResetSignature={state.handleResetSignature}
          onOpenCodeModal={() => setCodeModalOpen(true)}
          sessionEmail={state.sessionEmail}
          gmailToken={state.gmailToken}
          gmailBusy={state.gmailBusy}
          envClientId={import.meta.env.PUBLIC_GOOGLE_CLIENT_ID || ''}
          sentToday={state.sentToday}
          onConnectGmail={state.handleConnectGmail}
          onDisconnectGmail={state.handleDisconnectGmail}
        />
      </div>

      {codeModalOpen && (
        <CodeGsModal
          onClose={() => setCodeModalOpen(false)}
          onCopied={() => state.addToast('Code.gs copiado al portapapeles.', 'success')}
        />
      )}
    </StudioShell>
  );
};
