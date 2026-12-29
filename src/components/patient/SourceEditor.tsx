import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Box, chakra, Flex, HStack, Text, Textarea, VStack } from "@chakra-ui/react";
import { LuFileText } from "react-icons/lu";
import { PrimaryButton, SecondaryButton } from "../common/Buttons";
import ConfirmDialog from "../common/ConfirmDialog";

export interface SourceEditorProps {
  rawTranscription: string | null | undefined;
  onDraft?: (text: string | undefined) => void;
  onApply: (nextRawTranscription: string | null) => void;
}

const normalizeSourceText = (value: string | null | undefined): string | null =>
  value != null && value.trim().length > 0 ? value : null;

const SourceEditor = ({ rawTranscription, onApply, onDraft }: SourceEditorProps) => {
  const { t } = useTranslation();
  const editorId = useId();
  const textareaId = useId();

  const currentText = rawTranscription ?? "";
  const normalizedCurrent = normalizeSourceText(rawTranscription);
  const hasExistingSource = normalizedCurrent !== null;

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(currentText);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  const normalizedDraft = normalizeSourceText(draft);
  const canApply = normalizedDraft !== normalizedCurrent;

  const handleOpen = () => {
    setDraft(currentText);
    setIsConfirmOpen(false);
    setIsEditing(true);
  };

  const handleCancel = () => {
    onDraft?.(undefined);
    setDraft(currentText);
    setIsConfirmOpen(false);
    setIsEditing(false);
  };

  const commitApply = () => {
    onApply(normalizedDraft);
    setIsConfirmOpen(false);
    setIsEditing(false);
  };

  const handleApplyClick = () => {
    if (!canApply) return;
    if (hasExistingSource) {
      setIsConfirmOpen(true);
      return;
    }
    commitApply();
  };

  const handleCancelConfirm = () => {
    setIsConfirmOpen(false);
  };

  const triggerLabel = hasExistingSource
    ? t("patient.sourceEditor.edit")
    : t("patient.sourceEditor.add");

  return (
    <>
      <Box
        as="section"
        aria-label={t("patient.sourceEditor.regionLabel")}
        borderBottomWidth="1px"
        borderColor="folio.line"
        px={4}
        py={2.5}
      >
        <Flex align="center" justify="space-between" gap={2} wrap="wrap">
          <HStack gap={2} minW={0} flex="1">
            <Box as="span" color="folio.muted" flexShrink={0}>
              <LuFileText strokeWidth={1.6} />
            </Box>
            <Text
              fontSize="xs"
              fontWeight="600"
              color="folio.muted"
              textTransform="uppercase"
              letterSpacing="0.04em"
              flexShrink={0}
            >
              {t("patient.sourceEditor.heading")}
            </Text>
            {!isEditing && (
              <Text
                fontSize="xs"
                color="folio.faint"
                truncate
                dir="auto"
                minW={0}
              >
                {hasExistingSource ? currentText : t("patient.sourceEditor.emptyStatus")}
              </Text>
            )}
          </HStack>

          {!isEditing && (
            <SecondaryButton
              type="button"
              size="xs"
              onClick={handleOpen}
              aria-expanded={false}
              aria-controls={editorId}
            >
              {triggerLabel}
            </SecondaryButton>
          )}
        </Flex>

        {isEditing && (
          <VStack id={editorId} align="stretch" gap={2} mt={2}>
            <chakra.label
              htmlFor={textareaId}
              fontSize="xs"
              fontWeight="500"
              color="folio.ink"
            >
              {t("patient.sourceEditor.inputLabel")}
            </chakra.label>
            <Textarea
              id={textareaId}
              dir="auto"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); onDraft?.(e.target.value); }}
              placeholder={t("patient.sourceEditor.placeholder")}
              rows={5}
              size="sm"
              bg="folio.paper"
              borderColor="folio.line"
              color="folio.ink"
              resize="vertical"
            />
            <Flex justify="space-between" align="center" gap={2} wrap="wrap">
              <Text fontSize="xs" color="folio.faint">
                {t("patient.sourceEditor.hint")}
              </Text>
              <HStack gap={2}>
                <SecondaryButton
                  type="button"
                  size="xs"
                  onClick={handleCancel}
                >
                  {t("action.cancel")}
                </SecondaryButton>
                <PrimaryButton
                  type="button"
                  size="xs"
                  onClick={handleApplyClick}
                  disabled={!canApply}
                >
                  {t("patient.sourceEditor.apply")}
                </PrimaryButton>
              </HStack>
            </Flex>
          </VStack>
        )}
      </Box>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        onClose={handleCancelConfirm}
        onConfirm={commitApply}
        title={t("patient.sourceEditor.replaceTitle")}
        body={t("patient.sourceEditor.replaceBody")}
        confirmLabel={t("patient.sourceEditor.replaceConfirm")}
        cancelLabel={t("action.cancel")}
      />
    </>
  );
};

export default SourceEditor;
