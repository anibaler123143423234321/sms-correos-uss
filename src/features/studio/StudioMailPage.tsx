import React, { useEffect, useRef, useState } from 'react';
import { Eye, Image as ImageIcon, Pencil, Users } from 'lucide-react';
import { EmailComposer } from '../../components/EmailComposer';
import { StudentPanel } from '../../components/StudentPanel';
import { getSubmoduleHref, workspaceOf, type ModuleKey, type SubmoduleKey } from '../../lib/navigation';
import { writeJsonStorage } from '../../lib/storage';
import { StudioShell } from './StudioShell';
import { useStudioWorkspace, type StudioTabKey } from './useStudioWorkspace';

interface StudioMailPageProps {
  moduleKey: ModuleKey;
  submoduleKey: SubmoduleKey;
}

const VALID_TABS = new Set<StudioTabKey>(['students', 'compose', 'media', 'preview']);

export const StudioMailPage: React.FC<StudioMailPageProps> = ({ moduleKey, submoduleKey }) => {
  const workspace = workspaceOf(moduleKey);
  const state = useStudioWorkspace({ workspace, autoConnectSheet: false });
  const [studioTab, setStudioTab] = useState<StudioTabKey>('students');
  const flyerNoticeShownRef = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reqTab = params.get('tab') as StudioTabKey | null;
    if (reqTab && VALID_TABS.has(reqTab)) {
      setStudioTab(reqTab);
    }

    if (!state.hydrated || flyerNoticeShownRef.current) return;
    const flyerStatus = params.get('flyer');
    if (!flyerStatus) return;

    flyerNoticeShownRef.current = true;
    const flyerTitle = params.get('title') || 'Flyer';
    if (flyerStatus === 'ok') {
      state.addToast(
        `${flyerTitle} agregado al mensaje. Escribe el asunto, carga los estudiantes y envía una prueba.`,
        'success',
        12_000
      );
      setStudioTab('compose');
    } else if (flyerStatus === 'error') {
      state.addToast(
        'No llegó la imagen del generador de flyers. Vuelve a pulsar «Enviar por correo a estudiantes».',
        'error',
        12_000
      );
    }
    params.delete('flyer');
    params.delete('title');
    const cleanQuery = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`);
  }, [state.hydrated, state.addToast]);

  return (
    <StudioShell activeModule={moduleKey} activeSubmodule={submoduleKey} state={state}>
      <div className="screen-tabs-bar" role="tablist" aria-label="Pestañas de estudio de correo">
        <button
          id="studio-tab-students"
          type="button"
          role="tab"
          aria-selected={studioTab === 'students'}
          aria-controls="studio-tabpanel"
          className={`screen-tab ${studioTab === 'students' ? 'is-active' : ''}`}
          onClick={() => setStudioTab('students')}
        >
          <Users size={15} aria-hidden="true" />
          <span>Destinatarios</span>
          <span className="tab-pill">{state.students.length}</span>
        </button>

        <button
          id="studio-tab-compose"
          type="button"
          role="tab"
          aria-selected={studioTab === 'compose'}
          aria-controls="studio-tabpanel"
          className={`screen-tab ${studioTab === 'compose' ? 'is-active' : ''}`}
          onClick={() => setStudioTab('compose')}
        >
          <Pencil size={15} aria-hidden="true" />
          <span>Redactar mensaje</span>
        </button>

        <button
          id="studio-tab-media"
          type="button"
          role="tab"
          aria-selected={studioTab === 'media'}
          aria-controls="studio-tabpanel"
          className={`screen-tab ${studioTab === 'media' ? 'is-active' : ''}`}
          onClick={() => setStudioTab('media')}
        >
          <ImageIcon size={15} aria-hidden="true" />
          <span>Imágenes y medios</span>
          <span className="tab-pill">{state.inlineCount + state.attachmentCount}</span>
        </button>

        <button
          id="studio-tab-preview"
          type="button"
          role="tab"
          aria-selected={studioTab === 'preview'}
          aria-controls="studio-tabpanel"
          className={`screen-tab ${studioTab === 'preview' ? 'is-active' : ''}`}
          onClick={() => setStudioTab('preview')}
        >
          <Eye size={15} aria-hidden="true" />
          <span>Vista previa y envío</span>
          {state.pendingSelectedCount > 0 && (
            <span className="tab-pill tab-pill-accent">{state.pendingSelectedCount}</span>
          )}
        </button>
      </div>

      <div
        id="studio-tabpanel"
        role="tabpanel"
        aria-labelledby={`studio-tab-${studioTab}`}
        className="tab-stage"
      >
        {studioTab === 'students' && (
          <StudentPanel
            allowSheet={!state.isEst}
            students={state.students}
            statuses={state.statuses}
            selected={state.selected}
            currentIndex={state.currentIndex}
            sheetTabs={state.sheetTabs}
            selectedSheetGid={state.selectedSheetGid}
            loadingSheet={state.loadingSheet}
            sending={state.sending}
            sourceTitle={state.sourceTitle}
            emptyMessage={state.emptyMessage}
            progressValue={state.progressValue}
            progressMax={state.progressMax}
            progressText={state.progressText}
            onSelectSheetGid={(gid) => {
              state.setSelectedSheetGid(gid);
              writeJsonStorage('sheetGid', gid);
              state.loadStudentsForGid(state.connection, gid, false);
            }}
            onLoadSheet={() => {
              if (state.sheetTabs.length === 0) {
                state.connectSheetOptions(state.connection, false);
              } else {
                state.loadStudentsForGid(state.connection, state.selectedSheetGid, false);
              }
            }}
            onUploadFile={state.handleUploadExcel}
            onLoadDemoStudents={state.handleLoadDemoStudents}
            onUseEmailColumn={state.handleUseEmailColumn}
            onExportCsv={state.exportCsv}
            onSelectCurrent={state.setCurrentIndex}
            onToggleSelect={(index) => {
              state.setSelected((prev) => {
                const next = new Set(prev);
                if (next.has(index)) next.delete(index);
                else next.add(index);
                return next;
              });
            }}
            onSelectMany={(indices, mode) => {
              state.setSelected((prev) => {
                const next = mode === 'replace' ? new Set<number>() : new Set(prev);
                indices.forEach((idx) => {
                  if (mode === 'remove') next.delete(idx);
                  else next.add(idx);
                });
                return next;
              });
            }}
            onClearSelection={() => {
              state.setSelected(new Set());
              state.addToast('Selección limpiada.');
            }}
            onSendOne={state.handleSendOne}
            onSendSelected={state.handleSendSelected}
            onStopSending={state.stopSending}
          />
        )}

        {(studioTab === 'compose' || studioTab === 'media' || studioTab === 'preview') && (
          <EmailComposer
            view={studioTab}
            subject={state.subject}
            bodyHtml={state.bodyHtml}
            customPlainText={state.customPlainText}
            examVariables={state.examVariables}
            assets={state.assets}
            totalEstimatedBytes={state.totalEstimatedBytes}
            students={state.students}
            currentIndex={state.currentIndex}
            pendingSelectedCount={state.pendingSelectedCount}
            sending={state.sending}
            progressValue={state.progressValue}
            progressMax={state.progressMax}
            progressText={state.progressText}
            sendLog={state.sendLog}
            previewStudent={state.previewStudent}
            hasLoadedStudents={state.students.length > 0}
            senderName={state.connection.senderName}
            rendered={state.renderedPreview}
            testEmail={state.testEmail}
            testStatus={state.testStatus}
            verifyingAssets={state.verifyingAssets}
            assetsVerified={state.assetsVerified}
            onSelectStudentIndex={state.setCurrentIndex}
            onRequestView={(v) => setStudioTab(v)}
            onChangeSubject={state.setSubject}
            onChangeBodyHtml={state.setBodyHtml}
            onChangeCustomPlainText={state.setCustomPlainText}
            onApplyTemplate={state.handleApplyTemplate}
            onResetTemplate={state.handleResetTemplateAndAssets}
            onEditAsset={(asset) => state.setEditingAssetId(asset.id)}
            onUpdateAsset={state.handleUpdateAsset}
            onRemoveAsset={state.handleRemoveAsset}
            onMoveAsset={state.handleMoveAsset}
            onUploadFiles={state.handleUploadAssetFiles}
            onReplaceAssetFile={state.handleReplaceAssetFile}
            onRestoreAssetOriginal={state.handleRestoreAssetOriginal}
            onAddPreset={state.handleAddPreset}
            onChangeTestEmail={state.setTestEmail}
            onSendTest={state.handleSendTest}
            onSendSelected={state.handleSendSelected}
            onStopSending={state.stopSending}
            onVerifyAssets={state.handleVerifyAssets}
            onCopyPlainText={state.handleCopyText}
            channel={state.channel}
            mode={workspace}
            gmailEmail={state.channel === 'gmail_api' ? state.gmailToken?.email || null : state.sendingAccount}
            channelProblem={state.channelProblem}
            onOpenChannelConfig={() => {
              const target = state.isEst
                ? `${getSubmoduleHref('correos-estudiantes', 'estudiantes-config')}?tab=connection`
                : `${getSubmoduleHref('correos-masivos', 'configuracion')}?tab=connection`;
              window.location.assign(target);
            }}
            batchSettings={state.batchSettings}
            onChangeBatchSettings={state.setBatchSettings}
            runState={state.runState}
            onPauseSending={state.pauseSending}
            onResumeSending={state.resumeSending}
            sentToday={state.sentToday}
            campaign={state.campaign}
            onChangeCampaign={state.setCampaign}
            replyStats={state.replyStats}
            checklist={state.checklist}
            verifyingReplies={state.verifyingReplies}
            onVerifyReplies={state.handleVerifyReplies}
          />
        )}
      </div>
    </StudioShell>
  );
};
