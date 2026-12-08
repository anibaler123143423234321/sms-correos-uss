import React from 'react';
import { ExcelAtributosPanel } from '../../components/ExcelAtributosPanel';
import { StudioShell } from '../studio/StudioShell';
import { useStudioWorkspace } from '../studio/useStudioWorkspace';

export const ExcelAttributesPage: React.FC = () => {
  const state = useStudioWorkspace({ workspace: 'masivos', autoConnectSheet: false });

  return (
    <StudioShell activeModule="excel-atributos" activeSubmodule="atributos" state={state}>
      <div className="tab-stage">
        <ExcelAtributosPanel
          onCopyText={state.handleCopyText}
          onToast={state.addToast}
          signature={state.signature}
          senderName={state.connection.senderName}
          senderEmail={state.signature.email || state.sessionEmail}
          connection={state.connection}
        />
      </div>
    </StudioShell>
  );
};
