import React from 'react';
import { CallScriptsPanel } from '../../components/CallScriptsPanel';
import { DEFAULT_CALL_SCRIPTS } from '../../lib/defaults';
import { StudioShell } from '../studio/StudioShell';
import { useStudioWorkspace } from '../studio/useStudioWorkspace';

export const CallScriptsPage: React.FC = () => {
  const state = useStudioWorkspace({ workspace: 'masivos', autoConnectSheet: true });

  return (
    <StudioShell activeModule="correos-masivos" activeSubmodule="guiones" state={state}>
      <div className="tab-stage">
        <CallScriptsPanel
          scripts={state.callScripts}
          student={state.previewStudent}
          hasLoadedStudents={state.students.length > 0}
          examVariables={state.examVariables}
          signature={state.signature}
          onUpdateScript={(id, body) =>
            state.setCallScripts((prev) =>
              prev.map((item) => (item.id === id ? { ...item, body } : item))
            )
          }
          onResetScripts={() => {
            state.setCallScripts(DEFAULT_CALL_SCRIPTS);
            state.addToast('Guiones de llamada restaurados.', 'success');
          }}
          onCopyText={state.handleCopyText}
        />
      </div>
    </StudioShell>
  );
};
