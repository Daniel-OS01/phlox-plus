import { Box, VStack, useDisclosure, Spinner, Center } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { timings } from "../utils/localTimings";
import { useClipboard } from "../utils/hooks/useClipboard";
import { toaster } from "@/components/ui/toaster";
const toast = toaster.create;
import { useState, useEffect, useRef, useMemo } from "react";
import type {
    ComponentType,
    Dispatch,
    FormEvent,
    SetStateAction,
} from "react";
import { useNavigate, useLocation } from "react-router";
import { DraftRecovery, type DraftHandle } from "../components/patient/DraftRecovery";
import { RevisionDiff } from "../components/patient/RevisionDiff";
import { RevisionHistory } from "../components/patient/RevisionHistory";
import PatientInfoBar from "../components/patient/PatientInfoBar";
import NewNoteStartCard from "../components/patient/NewNoteStartCard";
import { useScribe } from "../components/patient/Scribe";
import Summary from "../components/patient/Summary";
import Chat from "../components/panels/chat/Chat";
import LetterBase from "../components/panels/letter/Letter";
import ReasoningPanelBase from "../components/panels/reasoning/ReasoningPanel";
import AgentPanel from "../components/panels/agent/AgentPanel";
import ScribePillBox from "../components/patient/ScribePillBox";
import FloatingActionMenu from "../components/common/FloatingActionMenu";
import TranscriptionPanel from "../components/panels/transcription/TranscriptionPanel";
import DocumentPanel from "../components/panels/document/DocumentPanel";
import PreviousVisitPanel from "../components/panels/previous-visit/PreviousVisitPanel";
import { usePatientEditor } from "../utils/hooks/usePatientEditor";
import { usePatientTemplate } from "../utils/hooks/usePatientTemplate";
import { useDocumentExtraction } from "../utils/hooks/useDocumentExtraction";
import { patientApi } from "../utils/api/patientApi";
import WrapUpModal from "../components/modals/WrapUpModal";
import DemographicsModal from "../components/modals/DemographicsModal";
import ConfirmDialog from "../components/common/ConfirmDialog";
import ScribeConsentModal from "../components/modals/ScribeConsentModal";
import { useCollapse } from "../utils/hooks/useCollapse";
import { useLetterOrchestration } from "../utils/hooks/useLetterOrchestration";
import { useActivePanel } from "../utils/hooks/useActivePanel";
import { useTranscriptionCapture } from "../utils/hooks/useTranscriptionCapture";
import { useModificationFlags } from "../utils/hooks/useModificationFlags";
import { useSearchFlow } from "../utils/hooks/useSearchFlow";
import { useScribeConsent } from "../utils/hooks/useScribeConsent";
import { useWrapUp } from "../utils/hooks/useWrapUp";
import { areRequiredDemographicsMet } from "../utils/helpers/validationHelpers";
import { useScribeMode } from "../utils/hooks/useScribeMode";
import { usePatientSwitching } from "../utils/hooks/usePatientSwitching";
import { useTranscriptionApply } from "../utils/hooks/useTranscriptionApply";
import { useTranscription } from "../utils/hooks/useTranscription";
import { useLiveAgentPanel } from "../utils/hooks/useLiveAgentPanel";
import type {
    Patient,
    ReasoningOutput,
} from "../utils/patient/types";

// loosen props until each is converted to .tsx
const Letter = LetterBase as unknown as ComponentType<any>;
const ReasoningPanel = ReasoningPanelBase as unknown as ComponentType<any>;

interface PatientDetailsProps {
    patient: Patient | null;
    setPatient: Dispatch<SetStateAction<Patient | null>>;
    selectedDate: string;
    refreshSidebar: () => void;
    setIsModified: (value: boolean) => void;
    onResetLetter?: () => void;
    onOpenNewNoteModal?: () => void;
}

const PatientDetails = ({
    patient: initialPatient,
    setPatient: setInitialPatient,
    selectedDate,
    refreshSidebar,
    setIsModified: setParentIsModified,
    onResetLetter,
    onOpenNewNoteModal,
}: PatientDetailsProps) => {
    const location = useLocation();
    const { t } = useTranslation();
    const isNewPatient = location.pathname === "/new-note";
    const { viaModal, cameFromSearch } = (location.state ?? {}) as {
        viaModal?: boolean;
        cameFromSearch?: boolean;
    };
    const summaryRef = useRef(null);
    const [, setLoading] = useState(false);

    const [highlightLine, setHighlightLine] = useState<number | null>(null);
    const navigate = useNavigate();
    const [saveLoading, setSaveLoading] = useState(false);
    const {
        open: isDemographicsOpen,
        onOpen: onOpenDemographics,
        onClose: onCloseDemographics,
    } = useDisclosure();

    const {
        hasTranscriptionOccurred,
        initialTranscriptionContent,
        capture: captureTranscription,
        reset: resetTranscription,
    } = useTranscriptionCapture();

    const { isLetterModified, setIsLetterModified, isSummaryModified, setIsSummaryModified } =
        useModificationFlags(initialPatient?.id, setParentIsModified);

    const [hasViewedPreviousVisit, setHasViewedPreviousVisit] = useState(false);

    const draftRef = useRef<DraftHandle>(null);
    const [sourceBuffer, setSourceBuffer] = useState<{ key: string; text: string }>();
    // Custom hooks
    const {
        patient,
        setPatient,
        savePatient,
        savePatientCore,
        loadCandidate,
    } = usePatientEditor(initialPatient, draftRef);
    const draftKey = patient?.id ? "note-" + patient.id : "new-" + (patient?.ur_number ?? "");
    const buffered = sourceBuffer?.key === draftKey ? sourceBuffer.text : undefined;

    const summary = useCollapse(false);

    const searchFlow = useSearchFlow({
        isNewPatient,
        viaModal,
        cameFromSearch,
        pathname: location.pathname,
        summarySetIsCollapsed: summary.setIsCollapsed,
    });

    const endEditor = useRef<() => void>(undefined);
    useEffect(() => {
        if (!searchFlow.showStartCard) endEditor.current = timings.start("editor_ready");
    }, [location.key, searchFlow.showStartCard]);
    useEffect(() => {
        if (!patient || searchFlow.showStartCard ||
            (!isNewPatient && location.pathname !== "/note/" + patient.id)) return;
        const frame = requestAnimationFrame(() => endEditor.current?.());
        return () => cancelAnimationFrame(frame);
    }, [patient, isNewPatient, location.pathname, location.key, searchFlow.showStartCard]);

    const { currentTemplate, templates, selectTemplate } = usePatientTemplate({
        patient,
        setPatient,
        isNewPatient,
        isSearchedPatient: searchFlow.isSearchedPatient,
        initialPatient,
        isSearchLoading: searchFlow.isSearchLoading,
    });

    useEffect(() => {
        if (!searchFlow.searchResult) return;
        const candidate = searchFlow.searchResult;
        const preservedTemplateData = candidate.template_data || {};

        setPatient((prev) => ({
            ...prev,
            ...candidate,
            template_data: { ...preservedTemplateData },
            isNewEncounter: true,
        }));

        if (candidate.template_key) {

            selectTemplate(candidate.template_key, { includeDeleted: true });
        }

        searchFlow.clearSearchResult();
    }, [searchFlow.searchResult, setPatient, selectTemplate, searchFlow]);

    const {
        extractedDocData,
        replacedFields,
        docFileName,
        setDocFileName,
        handleDocumentComplete,
        toggleDocumentField,
        resetDocumentState,
    } = useDocumentExtraction({ patient, setPatient, setIsModified: setIsSummaryModified });

    const requiredDemographicsMet = areRequiredDemographicsMet(patient);

    const { open, toggle, close, closeAll, isOpen } = useActivePanel();

    const letter = useLetterOrchestration({
        patient,
        setIsModified: setIsLetterModified,
        onResetLetter,
        openLetter: () => open("letter"),
    });

    // Wrap Up must be composed before the live agent: its open handler is
    // the agent's onRequestWrapUp callback.
    const wrapUp = useWrapUp({
        patient,
        savePatientCore,
        resetTranscription,
        setIsSummaryModified,
        resetSearchFlow: searchFlow.reset,
        onOpenNewNoteModal,
        refreshSidebar,
        selectedDate,
        toast,
        hasTranscriptionOccurred,
        initialTranscriptionContent,
    });

    const {
        handleTranscriptionComplete,
        replacementPending,
        proposal,
        cancelReplacement,
        confirmReplacement,
    } = useTranscriptionApply({
        patient,
        setPatient,
        hasTranscriptionOccurred,
        captureTranscription,
        setIsSummaryModified,
        setLoading,
        setIsSummaryCollapsed: summary.setIsCollapsed,
        summaryRef,
    });

    // Note generation for filed-but-ungenerated imports: run the LLM pass
    // with the selected template and wait for review before saving.
    const { reprocessTranscription } = useTranscription(
        (data, isReprocess) => handleTranscriptionComplete(data, isReprocess),
        setLoading,
    );
    const isUngeneratedNote =
        Boolean(patient?.id) &&
        Boolean(patient?.raw_transcription) &&
        Object.keys(patient?.template_data ?? {}).length === 0;
    const [generating, setGenerating] = useState(false);
    const handleGenerateNote = async () => {
        if (!patient?.raw_transcription) return;
        setGenerating(true);
        try {
            await reprocessTranscription(
                patient.raw_transcription,
                {
                    name: patient.name,
                    gender: patient.gender,
                    dob: patient.dob,
                    templateKey: currentTemplate?.template_key,
                    noteId: patient.id,
                },
                patient.transcription_duration,
                true,
            );
        } catch {
            // toast already raised by the transcription hook
        } finally {
            setGenerating(false);
        }
    };

    // Scribe hook for recording controls
    const scribeControls = useScribe({
        name: patient?.name,
        dob: patient?.dob,
        gender: patient?.gender,
        template: currentTemplate,
        noteId: patient?.id,
        handleTranscriptionComplete: (data) =>
            handleTranscriptionComplete(data),
        setLoading,
        onSendStart: () => close("transcription"),
    });

    const liveAgent = useLiveAgentPanel({
        patient,
        setPatient,
        currentTemplate,
        onRequestWrapUp: () => wrapUp.openWrapUp(),
        onLetterSaved: () => setIsLetterModified(false),
        onNoteContentChanged: () => setIsSummaryModified(true),
        letterContent: letter.finalCorrespondence,
        setLetterContent: letter.stageProposal,
        letterOpen: isOpen("letter"),
        openPanel: open,
    });

    const {
        scribeMode,
        isLiveExpanded,
        isModeMenuOpen,
        toggleLiveExpand,
        handleModeSelect,
        handleLiveStop,
        handleLiveResume,
        handleRecordStart,
        handleTranscriptOpenChange,
        handleModeMenuOpenChange,
    } = useScribeMode({
        scribeControls,
        liveAgent,
        openPanel: open,
        closePanel: close,
    });

    const { leaveModal, handleConfirmCandidate, cancelCandidateSwitch, confirmCandidateNavigation } =
        usePatientSwitching({
            searchFlow,
            loadCandidate,
            selectedDate,
            isSummaryModified,
            isLetterModified,
            setIsSummaryModified,
        });

    const textToCopy =
        patient && currentTemplate?.fields
            ? currentTemplate.fields
                  .map(
                      (field) =>
                          `${field.field_name}:\n${
                              patient.template_data?.[field.field_key] || ""
                          }`,
                  )
                  .join("\n\n")
            : "";

    const { onCopy: handleCopy, hasCopied: recentlyCopied } = useClipboard(
        textToCopy,
    );

    useEffect(() => {
        // Reset component states when patient changes.
        // (chat is self-reset by Chat.jsx via internal effect on patientData?.id)
        summary.setIsCollapsed(false);
        closeAll();
        resetDocumentState();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- summary/closeAll/resetDocumentState come from hooks that return fresh object literals each render; this effect intentionally fires only on patient/template/isNewPatient changes
    }, [patient?.id, currentTemplate, isNewPatient]);

    useEffect(() => {
        toaster.remove();
    }, []);

    const handleSavePatientData = async (e?: FormEvent) => {
        e?.preventDefault();
        setSaveLoading(true);
        try {
            if (location.pathname === "/new-note") {
                const savedPatient = await savePatient(
                    refreshSidebar,
                    selectedDate,
                    toast,
                    hasTranscriptionOccurred
                        ? initialTranscriptionContent
                        : null,
                );
                if (savedPatient?.id) {
                    setIsSummaryModified(false);
                    resetTranscription();
                    navigate(`/note/${savedPatient.id}`);
                }
            } else {
                const saved = await savePatient(
                    refreshSidebar,
                    selectedDate,
                    toast,
                    hasTranscriptionOccurred
                        ? initialTranscriptionContent
                        : null,
                );
                if (!saved?.id) return;
                setIsSummaryModified(false);
                resetTranscription();
            }
        } finally {
            setSaveLoading(false);
        }
    };

    const handleDemographicsSave = async (updatedPatient: Patient) => {
        if (!updatedPatient.id) {
            setInitialPatient(updatedPatient);
            return;
        }
        const receipt = await patientApi.savePatientData(
            { patientData: updatedPatient },
            toast,
            refreshSidebar,
        );
        setInitialPatient({ ...updatedPatient, revision_id: receipt.revision_id });
    };

    // Functions for the Floating Action Menu
    const handleOpenLetter = () => toggle("letter");
    const handleOpenChat = () => toggle("chat");
    const handleOpenReasoning = () => toggle("reasoning");
    const handleOpenDocument = () => toggle("document");

    // Must sit below scribeMode: consent grant resumes through it,
    // so the armed capture mode (incl. live agent) is honoured, and agent
    // mode is consent-gated like ambient since it records the consultation.
    const scribeConsent = useScribeConsent({
        urNumber: patient?.ur_number,
        recordsConsultation: scribeMode !== "dictate",
        requiresConsentConfig: scribeControls.requireConsent,
        requiredDemographicsMet,
        startRecording: handleRecordStart,
        onRequireDemographics: onOpenDemographics,
    });

    // Wrap Up: the modal finalises the live session before the encounter
    // is saved (confirm stops the session).
    const handleWrapUpClick = () => {
        wrapUp.openWrapUp();
    };

    const handleWrapUpConfirm = async (curatedJobs) => {
        if (liveAgent.isLiveActive) {
            await liveAgent.stopLive();
        }
        await wrapUp.confirmWrapUp(curatedJobs);
    };
    const handleOpenPreviousVisit = () => {
        if (!isOpen("previous-visit")) {
            setHasViewedPreviousVisit(true);
        }
        toggle("previous-visit");
    };

    // Handle when reasoning is generated - update patient state for red dot indicator
    const handleReasoningGenerated = (newReasoning: ReasoningOutput) => {
        setPatient((prev) => ({
            ...prev,
            reasoning_output: newReasoning,
        }));
    };

    // Check if reasoning has critical items
    const hasCriticalReasoning = useMemo(() => {
        if (!patient?.reasoning_output) return false;
        const r = patient.reasoning_output;
        const allItems = [
            ...(r.differentials || []),
            ...(r.investigations || []),
            ...(r.clinical_considerations || []),
        ];
        return allItems.some((item) => item.critical === true);
    }, [patient?.reasoning_output]);

    // Show red dot for previous visit if summary exists and hasn't been viewed
    const showPreviousVisitDot =
        Boolean(patient?.previous_visit_summary) && !hasViewedPreviousVisit;

    if (!patient) {
        return (
            <Center h="100dvh">
                <Spinner size="xl" />
            </Center>
        );
    }

    if (searchFlow.showStartCard) {
        return (
            <NewNoteStartCard
                onFind={searchFlow.handleSearch}
                onConfirmCandidate={handleConfirmCandidate}
                onStartText={searchFlow.dismissStartCard}
                onNewPatient={() => {
                    searchFlow.dismissStartCard();
                    onOpenDemographics();
                }}
                isSearchLoading={searchFlow.isSearchLoading}
            />
        );
    }

    return (
        <Box
            px={[2, 4, 5]}
            pt={[1, 2, 3]}
            pb={[1, 2, 3]}
            borderRadius="sm"
            w="100%"
        >
            <VStack gap={[3, 4, 5]} align="stretch">
                <PatientInfoBar patient={patient} onEdit={onOpenDemographics} />

                {patient.id && <RevisionHistory key={patient.id} patient={patient}
                    onRestore={(revision) => {
                        setPatient(revision);
                        setIsSummaryModified(true);
                    }} />}

                <DraftRecovery key={draftKey} ref={draftRef}
                    dirty={isSummaryModified || buffered !== undefined}
                    patient={buffered === undefined ? patient : { ...patient, raw_transcription: buffered }}
                    onRebase={(revision_id) => setPatient({ ...patient, revision_id })}
                    onRecover={(draft) => {
                        setSourceBuffer(undefined);
                        setPatient({ ...patient, ...draft, note_citations: null,
                            transcription_duration: null, process_duration: null });
                        setIsSummaryModified(true);
                    }} />
                <Summary
                    sourcePending={buffered !== undefined}
                    onSourceApplied={() => setSourceBuffer(undefined)}
                    onSourceDraft={(text) => {
                        if (text === undefined && !isSummaryModified) void draftRef.current?.clearSaved();
                        setSourceBuffer(text === undefined ? undefined : { key: draftKey, text });
                    }}
                    ref={summaryRef}
                    isSummaryCollapsed={summary.isCollapsed}
                    patient={patient}
                    setPatient={setPatient}
                    handleGenerateLetterClick={letter.handleGenerateLetterClick}
                    handleSavePatientData={handleSavePatientData}
                    onWrapUp={handleWrapUpClick}
                    saveLoading={saveLoading}
                    wrapUpLoading={wrapUp.wrapUpLoading}
                    setIsModified={setIsSummaryModified}
                    selectTemplate={selectTemplate}
                    isNewPatient={isNewPatient}
                    isUngeneratedNote={isUngeneratedNote}
                    onGenerateNote={handleGenerateNote}
                    generateLoading={generating}
                    isSearchedPatient={searchFlow.isSearchedPatient}
                    onCopy={handleCopy}
                    recentlyCopied={recentlyCopied}
                    isEncounterSaved={Boolean(patient?.id)}
                    liveUpdatedFields={liveAgent.fieldFlash}
                    agentEdits={liveAgent.agentEdits}
                    agentBaselines={liveAgent.agentBaselines}
                    onCiteLine={setHighlightLine}
                />

                <WrapUpModal
                    key={String(wrapUp.isWrapUpOpen)}
                    isOpen={wrapUp.isWrapUpOpen}
                    onClose={wrapUp.closeWrapUp}
                    onConfirm={handleWrapUpConfirm}
                    planText={patient?.template_data?.plan || ""}
                    submitting={wrapUp.wrapUpLoading}
                    stagedJobs={liveAgent.stagedJobs}
                    onExtracted={liveAgent.pushExtractedJobs}
                />

                <DemographicsModal
                    isOpen={isDemographicsOpen}
                    onClose={onCloseDemographics}
                    patient={patient}
                    setPatient={setPatient}
                    onSave={handleDemographicsSave}
                />

                <ScribeConsentModal
                    isOpen={scribeConsent.isConsentOpen}
                    onClose={scribeConsent.onCloseConsent}
                    onConsent={scribeConsent.handleConsentGranted}
                    onDecline={scribeConsent.handleConsentDeclined}
                    hasDeclined={scribeConsent.hasDeclined}
                    declinedDate={
                        scribeConsent.consent?.scribe_consent_declined_at
                    }
                    patientName={patient?.name}
                />

                <Letter
                    key={draftKey}
                    stageProposal={letter.stageProposal}
                    isOpen={isOpen("letter")}
                    onClose={() => close("letter")}
                    finalCorrespondence={letter.finalCorrespondence}
                    handleSaveLetter={letter.handleLetterSave}
                    setFinalCorrespondence={letter.setFinalCorrespondence}
                    handleRefineLetter={letter.handleRefineLetter}
                    loading={letter.loading || Boolean(letter.pendingProposal)}
                    handleGenerateLetterClick={letter.handleGenerateLetterClick}
                    setIsModified={letter.setIsModified}
                    patient={patient}
                    setLoading={setLoading}
                />

                <Chat
                    key={draftKey}
                    isOpen={isOpen("chat")}
                    onClose={() => close("chat")}
                    patientData={patient}
                    currentTemplate={currentTemplate}
                    rawTranscription={buffered ?? patient.raw_transcription}
                />

                <ReasoningPanel
                    isOpen={isOpen("reasoning")}
                    noteId={patient?.id}
                    initialReasoning={patient?.reasoning_output}
                    onReasoningGenerated={handleReasoningGenerated}
                />
            </VStack>
            {letter.pendingProposal && <ConfirmDialog
                isOpen
                title="Review unverified letter"
                body={<>
                    Check every addition against the source, including requests and negatives.
                    <br /><strong>Source</strong><br />
                    <span dir="auto" style={{ whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>
                        {[patient.raw_transcription, ...Object.values(patient.template_data ?? {}),
                            letter.pendingProposal.dictation].filter(Boolean).join("\n")}
                    </span>
                    <br /><strong>Proposed letter</strong><br />
                    <span dir="auto" style={{ whiteSpace: "pre-wrap", unicodeBidi: "plaintext" }}>
                        {letter.pendingProposal.text}
                    </span>
                    <br /><strong>Unverified changes</strong><br />
                    <RevisionDiff before={{ raw_transcription: null, template_data: { Letter: letter.finalCorrespondence } }}
                        after={{ raw_transcription: null, template_data: { Letter: letter.pendingProposal.text } }} />
                </>}
                confirmLabel="Accept for editing"
                cancelLabel="Discard"
                onClose={letter.discardProposal}
                onConfirm={letter.acceptProposal}
            />}
            <ConfirmDialog
                isOpen={replacementPending}
                onClose={cancelReplacement}
                onConfirm={confirmReplacement}
                title={t("patient.replaceContent")}
                body={<>{t("patient.replaceContentBody")}<br />
                    {proposal && <RevisionDiff before={patient} after={proposal} />}</>}
                confirmLabel={t("patient.replaceConfirm")}
            />
            {/* Unsaved-work confirmation for the in-page patient switch */}
            <ConfirmDialog
                isOpen={leaveModal.open}
                onClose={cancelCandidateSwitch}
                onConfirm={confirmCandidateNavigation}
                title={t("navigation.confirmTitle")}
                body={t("navigation.leaveWarning")}
                confirmLabel={t("navigation.leave")}
            />
            {/* Scribe Pill Box - centered at bottom */}
            <ScribePillBox
                isRecording={scribeControls.isRecording}
                isPaused={scribeControls.isPaused}
                onStart={handleRecordStart}
                onPause={scribeControls.pauseRecording}
                onResume={scribeControls.resumeRecording}
                onSend={scribeControls.stopAndSendRecording}
                onReset={scribeControls.resetRecording}
                isLoading={scribeControls.isLoading}
                mode={scribeMode}
                isModeMenuOpen={isModeMenuOpen}
                onModeMenuOpenChange={handleModeMenuOpenChange}
                onModeSelect={handleModeSelect}
                isLive={liveAgent.isLiveActive}
                isLiveBusy={
                    liveAgent.status === "connecting" ||
                    liveAgent.status === "stopping"
                }
                onLiveStop={handleLiveStop}
                onLiveResume={handleLiveResume}
                liveStatus={liveAgent.status}
                liveArtifactsCount={liveAgent.artifacts.length}
                isLivePanelExpanded={isLiveExpanded}
                onLiveExpand={toggleLiveExpand}
                onLiveRetry={liveAgent.retryLive}
                onLiveDismissReview={liveAgent.dismissReview}
                transcriptPanel={
                    <TranscriptionPanel
                        rawTranscription={patient.raw_transcription}
                        transcriptionDuration={patient.transcription_duration}
                        processDuration={patient.process_duration}
                        onReprocess={handleTranscriptionComplete}
                        isTranscribing={undefined}
                        isAmbient={scribeControls.isAmbient}
                        name={patient.name}
                        gender={patient.gender}
                        dob={patient.dob}
                        templateKey={currentTemplate?.template_key}
                        noteId={patient?.id}
                        highlightLine={highlightLine}
                        onHighlightLineConsumed={() => setHighlightLine(null)}
                    />
                }
                onTranscriptOpenChange={handleTranscriptOpenChange}
                isTranscriptionOpen={isOpen("transcription")}
                hasRawTranscription={!!patient.raw_transcription}
                onAudioDrop={scribeControls.handleAudioDrop}
                canRecord={scribeConsent.canRecord}
                onBlockedRecord={scribeConsent.handleBlockedRecord}
                sendError={scribeControls.sendError}
                onRetry={scribeControls.retrySend}
                onDownload={scribeControls.downloadLastRecording}
                onDismiss={scribeControls.dismissSendError}
            />
            {/* Floating Action Menu - always expanded on right side */}
            <FloatingActionMenu
                onOpenChat={handleOpenChat}
                onOpenLetter={handleOpenLetter}
                onOpenReasoning={handleOpenReasoning}
                onOpenDocument={handleOpenDocument}
                onOpenPreviousVisit={handleOpenPreviousVisit}
                isChatOpen={isOpen("chat")}
                isLetterOpen={isOpen("letter")}
                isReasoningOpen={isOpen("reasoning")}
                isDocumentOpen={isOpen("document")}
                isPreviousVisitOpen={isOpen("previous-visit")}
                hasCriticalReasoning={hasCriticalReasoning}
                hasPreviousVisit={Boolean(
                    patient?.previous_visit_summary ||
                        patient?.previous_visit_template_data ||
                        patient?.previous_visit_summary_pending,
                )}
                showPreviousVisitDot={showPreviousVisitDot}
                isEncounterSaved={Boolean(patient?.id)}
            />
            {/* Document Panel */}
            <DocumentPanel
                isOpen={isOpen("document")}
                _onClose={undefined}
                handleDocumentComplete={handleDocumentComplete}
                toggleDocumentField={toggleDocumentField}
                replacedFields={replacedFields}
                extractedDocData={extractedDocData}
                resetDocumentState={resetDocumentState}
                name={patient.name}
                dob={patient.dob}
                gender={patient.gender}
                setLoading={setLoading}
                template={currentTemplate}
                docFileName={docFileName}
                setDocFileName={setDocFileName}
            />
            {/* Previous Visit Panel */}
            <PreviousVisitPanel
                isOpen={isOpen("previous-visit")}
                _onClose={undefined}
                previousVisitSummary={patient.previous_visit_summary}
                previousVisitSummaryPending={
                    patient.previous_visit_summary_pending
                }
                previousVisitTemplateData={patient.previous_visit_template_data}
                previousVisitTemplateKey={patient.previous_visit_template_key}
                previousVisitEncounterDate={
                    patient.previous_visit_encounter_date
                }
                templates={templates}
            />
            {/* Live agent — corner card, expands in place */}
            <AgentPanel
                status={liveAgent.status}
                agentState={liveAgent.agentState}
                transcripts={liveAgent.transcripts}
                statuses={liveAgent.statuses}
                artifacts={liveAgent.artifacts}
                lastError={liveAgent.lastError}
                isExpanded={isLiveExpanded}
                onToggleExpand={toggleLiveExpand}
                onOpenLetter={liveAgent.onOpenLetter}
                onRetry={liveAgent.retryLive}
                onDismissReview={liveAgent.dismissReview}
            />
        </Box>
    );
};

export default PatientDetails;
