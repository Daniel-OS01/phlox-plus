import React, {
  useState,
  useRef,
  forwardRef,
  useImperativeHandle,
} from "react";
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Box, Flex, Text, Collapsible, HStack, NativeSelect, VStack, Center, Spinner, IconButton } from "@chakra-ui/react";
import { toaster } from "@/components/ui/toaster";
import { Tooltip } from '@/components/ui/tooltip';
import {
  EditIcon,
  CopyIcon,
  CheckIcon,
} from "../common/icons";
import { LuCheckCheck, LuCircleAlert, LuFileText, LuMailOpen, LuPin, LuSave } from "react-icons/lu";
import { SecondaryButton, PrimaryButton } from "../common/Buttons";
import { useTemplateSelection } from "../../utils/templates/templateContext";
import { useTemplateChange } from "../../utils/hooks/useTemplateChange";
import ConfirmDialog from "../common/ConfirmDialog";
import AgentEditDiffMarker from "./AgentEditDiffMarker";
import GroundedTextarea, { type TextDirection } from "./GroundedTextarea";
import SourceEditor from "./SourceEditor";
import { citationKey } from "../../utils/patient/citations";
import { isFullyUnverified, matchCitationsToLines } from "../../utils/patient/citationMatching";
import type { Patient } from "../../utils/patient/types";

interface SummaryProps {
  sourcePending?: boolean;
  onSourceApplied?: () => void;
  onSourceDraft?: (text: string | undefined) => void;
  isSummaryCollapsed: boolean;
  patient: Patient;
  setPatient: Dispatch<SetStateAction<Patient | null>>;
  handleGenerateLetterClick: (letterTemplateKey: string | null) => void;
  handleSavePatientData: (event?: React.FormEvent) => void | Promise<void>;
  saveLoading?: boolean;
  onWrapUp: () => void;
  wrapUpLoading?: boolean;
  setIsModified: (value: boolean) => void;
  onCopy: () => void;
  recentlyCopied?: boolean;
  isNewPatient?: boolean;
  isUngeneratedNote?: boolean;
  onGenerateNote?: () => void | Promise<void>;
  generateLoading?: boolean;
  selectTemplate: (templateKey: string) => void;
  isSearchedPatient?: boolean;
  isEncounterSaved?: boolean;
  liveUpdatedFields?: Record<string, number>;
  agentEdits?: Record<string, string>;
  agentBaselines?: Record<string, string>;
  onCiteLine?: (lineIndex: number) => void;
}

export interface SummaryHandle {
  resizeTextarea: () => void;
}

const Summary = forwardRef<SummaryHandle, SummaryProps>(
  (
    {
      isSummaryCollapsed,
      onSourceDraft,
      onSourceApplied,
      sourcePending,
      patient,
      setPatient,
      handleGenerateLetterClick,
      handleSavePatientData,
      saveLoading,
      onWrapUp,
      wrapUpLoading,
      setIsModified,
      onCopy,
      recentlyCopied,
      isNewPatient,
      isUngeneratedNote = false,
      onGenerateNote,
      generateLoading = false,
      selectTemplate,
      isSearchedPatient,
      isEncounterSaved = false,
      liveUpdatedFields = {},
      agentEdits = {},
      agentBaselines = {},
      onCiteLine,
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const {
      currentTemplate,
      templates,
      status: templateStatus,
    } = useTemplateSelection();

    const [direction, setDirection] = useState<TextDirection>(() => {
      try {
        const value = localStorage.getItem("phlox.note.direction");
        return value === "rtl" || value === "ltr" ? value : "auto";
      } catch {
        console.warn("note_direction_read_failed");
        return "auto";
      }
    });

    const textareasRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
    // Fields edited locally since mount — clears the agent-edit review marker.
    const [clinicianEdited, setClinicianEdited] = useState<Set<string>>(
      new Set(),
    );

    const {
        isChangeModalOpen: isTemplateChangeModalOpen,
        requestTemplateChange,
        cancelTemplateChange,
        confirmTemplateChange,
    } = useTemplateChange({ patient, setPatient, selectTemplate });

    const handleTemplateChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newTemplateKey = e.target.value;

      if (!isNewPatient && !isSearchedPatient && !isUngeneratedNote) {
        toaster.create({
          title: t("patient.templateLocked"),
          description: t("patient.templateLockedDescription"),
          type: "warning",
          duration: 3000,
        });
        return;
      }

      requestTemplateChange(newTemplateKey);
    };

    const handleTemplateDataChange = (fieldKey: string, value: string) => {
      setPatient((prev) => ({
        ...prev,
        template_data: {
          ...prev.template_data,
          [fieldKey]: value,
        },
      }));
      setIsModified(true);
      setClinicianEdited((prev) => {
        if (prev.has(fieldKey)) return prev;
        const next = new Set(prev);
        next.add(fieldKey);
        return next;
      });
    };

    const handleDismissCitation = (fieldKey: string, lineIndex: number) => {
      setPatient((prev) => {
        const citations = prev?.note_citations;
        if (!citations) return prev;
        const key = citationKey(fieldKey, lineIndex);
        if (citations.resolved.includes(key)) return prev;
        return {
          ...prev,
          note_citations: {
            ...citations,
            resolved: [...citations.resolved, key],
          },
        };
      });
    };

    const handleApplyManualSource = (nextRawTranscription: string | null) => {
      onSourceApplied?.();
      setPatient((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          raw_transcription: nextRawTranscription,
          template_data: { ...(prev.template_data ?? {}) },
          note_citations: null,
          transcription_duration: null,
          process_duration: null,
        };
      });
      setIsModified(true);
    };

    const encounterKey =
      patient.id != null
        ? `id:${patient.id}`
        : `new:${patient.ur_number ?? ""}:${patient.encounter_date ?? ""}`;

    const rawText = patient.raw_transcription ?? "";
    const citationsActive =
      patient.note_citations != null &&
      patient.note_citations.transcript_line_count === rawText.split("\n").length;

    const renderField = (field) => {
      const fieldValue = patient.template_data?.[field.field_key] || "";
      const fieldCitations = citationsActive
        ? patient.note_citations?.fields?.[field.field_key]
        : undefined;
      const fieldFullyUnverified = fieldCitations
        ? isFullyUnverified(matchCitationsToLines(fieldValue, fieldCitations))
        : false;
      const unverifiedMarker = fieldFullyUnverified ? (
        <Tooltip
          content={t("patient.fieldUnverifiedBanner")}
          showArrow
          positioning={{
            placement: "right"
          }}
        >
          <Box
            as="span"
            className="cohesive-agent-edit-marker"
            aria-label={t("patient.fieldUnverifiedBanner")}
          >
            <LuCircleAlert strokeWidth={1.6} />
          </Box>
        </Tooltip>
      ) : null;

      const persistentMarker = field.persistent ? (
        <Tooltip
          content={t("patient.persistsBetweenEncounters")}
          showArrow
          positioning={{
            placement: "right"
          }}
        >
          <Box as="span" className="cohesive-persistent-marker">
            <LuPin strokeWidth={1.6} />
          </Box>
        </Tooltip>
      ) : null;

      // Persistent field last written by the live agent and not re-edited
      // locally — flag it so the howler is reviewed before it persists
      // into future encounters.
      const agentEdited =
        field.persistent &&
        agentEdits[field.field_key] === "agent" &&
        !clinicianEdited.has(field.field_key);
      const agentEditMarker = agentEdited ? (
        <AgentEditDiffMarker
          fieldLabel={field.field_name}
          before={agentBaselines[field.field_key]}
          after={fieldValue}
        />
      ) : null;

      // Live agent update flash: re-mounts on each new timestamp so the
      // one-shot animation replays when the agent edits the field.
      const liveFlash = liveUpdatedFields[field.field_key];

      return (
        <Box
          key={`${field.field_key}-${liveFlash || "static"}`}
          className={`cohesive-field${liveFlash ? " live-field-updated" : ""}`}
        >
          <Text className="cohesive-field-label note-field-label">
            {field.field_name}:{persistentMarker}{agentEditMarker}{unverifiedMarker}
          </Text>
          <GroundedTextarea
            direction={direction}
            placeholder={t("patient.enterTextPlaceholder")}
            value={fieldValue}
            onChange={(e) => {
              handleTemplateDataChange(field.field_key, e.target.value);
            }}
            className="cohesive-textarea note-textarea"
            textareaRef={(el) => {
              textareasRefs.current[field.field_key] = el;
            }}
            fieldKey={field.field_key}
            citations={fieldCitations && !fieldFullyUnverified ? fieldCitations : undefined}
            rawTranscription={patient.raw_transcription}
            resolved={patient.note_citations?.resolved}
            onDismiss={handleDismissCitation}
            onCiteLine={onCiteLine}
          />
        </Box>
      );
    };

    useImperativeHandle(ref, () => ({
      resizeTextarea: () => {
        Object.values(textareasRefs.current).forEach((textarea) => {
          if (textarea) {
            textarea.style.height = "auto";
            textarea.style.height = `${textarea.scrollHeight}px`;
          }
        });
      },
    }));

    if (templateStatus === "loading") {
      return (
        <Box p="4" className="note-panel">
          <Center mt={4}>
            <Spinner size="sm" animationDuration="0.65s" />
            <Text ml={2}>{t("patient.loadingTemplate")}</Text>
          </Center>
        </Box>
      );
    }

    return (
      <>
        <Box className="note-panel">
          <Flex wrap="wrap" gap={2} className="note-header" align="center" justify="space-between">
            <Flex align="center">
              <HStack gap={2}>
                <EditIcon size="1.2em" color="folio.accent" />
                <Text as="h3" fontFamily="display" fontWeight="500">
                  {t("patient.noteHeading")}
                </Text>
              </HStack>
            </Flex>
            <Tooltip
              content={
                isNewPatient
                  ? t("patient.selectTemplate")
                  : t("patient.templateLockedDescription")
              }
              aria-label={t("patient.templateSelectorLabel")}
            >
              <Box>
                <Flex alignItems="center">
                  <Box as="span" marginRight="8px" color="folio.muted">
                    <LuFileText strokeWidth={1.6} />
                  </Box>
                  <NativeSelect.Root
                    size="sm"
                    disabled={!(isNewPatient || isUngeneratedNote)}
                  >
                    <NativeSelect.Field
                      placeholder={t("patient.selectTemplate")}
                      value={
                        currentTemplate?.template_key ||
                        patient?.template_key ||
                        ""
                      }
                      onChange={handleTemplateChange}
                      width={["100px", "150px", "200px"]}
                      className="input-style">
                      {/* Show "Historical Template" only for viewing historical encounters */}
                      {!isNewPatient &&
                        !isSearchedPatient &&
                        patient?.template_key &&
                        !templates?.some(
                          (tpl) => tpl.template_key === patient.template_key,
                        ) && (
                          <option value={patient.template_key}>
                            {t("patient.historicalTemplate")}
                          </option>
                        )}
                      {templates?.map((tpl) => (
                        <option key={tpl.template_key} value={tpl.template_key}>
                          {tpl.template_name}
                        </option>
                      ))}
                    </NativeSelect.Field>
                    <NativeSelect.Indicator />
                  </NativeSelect.Root>
                  {isUngeneratedNote && onGenerateNote && (
                    <PrimaryButton
                      size="sm"
                      loading={generateLoading}
                      onClick={onGenerateNote}
                      ml={2}
                    >
                      {t("patient.generateNote")}
                    </PrimaryButton>
                  )}
                </Flex>
              </Box>
            </Tooltip>
            <NativeSelect.Root size="sm" width="auto">
              <NativeSelect.Field
                aria-label={t("patient.textDirection")}
                value={direction}
                onChange={(event) => {
                  const next = event.target.value;
                  if (next !== "auto" && next !== "rtl" && next !== "ltr") {
                    throw new Error(`Unhandled case: ${next}`);
                  }
                  setDirection(next);
                  try {
                    localStorage.setItem("phlox.note.direction", next);
                  } catch {
                    console.warn("note_direction_write_failed");
                  }
                }}
              >
                <option value="auto">{t("patient.autoDirection")}</option>
                <option value="rtl">RTL</option>
                <option value="ltr">LTR</option>
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Flex>

          <Collapsible.Root open={!isSummaryCollapsed}>
            <Collapsible.Content>
              <SourceEditor
                key={encounterKey}
                rawTranscription={patient.raw_transcription}
                onDraft={onSourceDraft}
                onApply={handleApplyManualSource}
              />
              <Box className="note-fields-container">
                <VStack gap="0" align="stretch">
                  {currentTemplate?.fields?.map(renderField)}
                </VStack>
              </Box>
              <Flex className="note-footer" justifyContent="space-between" align="center">
                <Flex gap={2}>
                  <Tooltip
                    content={t("patient.copyNoteTooltip")}
                    positioning={{ placement: "top" }}
                  >
                    <Box>
                      <IconButton
                        onClick={onCopy}
                        aria-label={t("patient.copyNoteLabel")}
                        variant="outline"
                        borderColor="folio.line"
                        bg="transparent"
                        color="folio.muted"
                        borderRadius="full"
                        css={{
                          width: "35px !important",
                          height: "35px !important",
                          minWidth: "35px !important",
                          padding: "0 !important",
                        }}
                        _hover={{ bg: "folio.hover", color: "folio.ink" }}
                      >
                        {recentlyCopied ? (
                          <CheckIcon
                            className="anim-fade-scale"
                            css={{ animationDuration: "0.2s" }}
                          />
                        ) : (
                          <CopyIcon />
                        )}
                      </IconButton>
                    </Box>
                  </Tooltip>
                  <Tooltip
                    content={
                      isEncounterSaved
                        ? t("patient.generateLetterTooltip")
                        : t("patient.saveFirstLetterTooltip")
                    }
                    positioning={{ placement: "top" }}
                  >
                    <Box>
                      <IconButton
                        onClick={() => handleGenerateLetterClick(null)}
                        aria-label={t("patient.generateLetterLabel")}
                        variant="outline"
                        borderColor="folio.line"
                        bg="transparent"
                        color="folio.muted"
                        borderRadius="full"
                        css={{
                          width: "35px !important",
                          height: "35px !important",
                          minWidth: "35px !important",
                          padding: "0 !important",
                        }}
                        disabled={saveLoading || !isEncounterSaved}
                        _hover={{ bg: "folio.hover", color: "folio.ink" }}
                      >
                        <LuMailOpen strokeWidth={1.6} />
                      </IconButton>
                    </Box>
                  </Tooltip>
                </Flex>
                <Flex align="center">
                  <Tooltip
                    content={t("patient.saveEncounterTooltip")}
                    positioning={{ placement: "top" }}
                  >
                    <Box>
                      <SecondaryButton
                        disabled={sourcePending}
                        onClick={handleSavePatientData}
                        loading={saveLoading}
                        loadingText={t("patient.saving")}
                        mr="2"
                        leftIcon={saveLoading ? null : <LuSave strokeWidth={1.6} />}
                      >
                        {saveLoading ? t("patient.savingOngoing") : t("action.save")}
                      </SecondaryButton>
                    </Box>
                  </Tooltip>
                  <Tooltip
                    content={t("patient.wrapUpTooltip")}
                    positioning={{ placement: "top" }}
                  >
                    <Box>
                      <PrimaryButton
                        onClick={onWrapUp}
                        loading={wrapUpLoading}
                        loadingText={t("patient.wrapping")}
                        ml="2"
                        leftIcon={wrapUpLoading ? null : <LuCheckCheck strokeWidth={1.6} />}
                        disabled={saveLoading || sourcePending}
                      >
                        {wrapUpLoading ? t("patient.wrappingOngoing") : t("patient.wrapUp")}
                      </PrimaryButton>
                    </Box>
                  </Tooltip>
                </Flex>
              </Flex>
            </Collapsible.Content>
          </Collapsible.Root>
        </Box>
        <ConfirmDialog
          isOpen={isTemplateChangeModalOpen}
          onClose={cancelTemplateChange}
          onConfirm={confirmTemplateChange}
          title={t("patient.templateChangeTitle")}
          body={t("patient.templateChangeBody")}
          confirmLabel={t("patient.templateChangeConfirm")}
          cancelLabel={t("action.cancel")}
        />
      </>
    );
  },
);

export default Summary;
