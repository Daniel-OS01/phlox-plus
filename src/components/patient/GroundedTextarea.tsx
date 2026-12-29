import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Box, Popover, Text } from "@chakra-ui/react";
import TextareaAutosize from "react-textarea-autosize";
import { LuCheck } from "react-icons/lu";
import { Tooltip } from "@/components/ui/tooltip";
import { SpeakerDot, parseSpeakerLine } from "../transcript/SpeakerText";
import { activeCitations, matchCitationsToLines } from "../../utils/patient/citationMatching";
import type { LineCitation } from "../../utils/patient/types";

const MIRROR_STYLE: React.CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  visibility: "hidden",
  pointerEvents: "none",
  whiteSpace: "pre-wrap",
  overflowWrap: "break-word",
  fontSize: "1rem",
  lineHeight: 1.5,
  fontWeight: 400,
  fontFamily: "inherit",
};

const GUTTER_PX = 28;
const BADGE_SIZE_PX = 16;
// Gap between a line's last character and its badge.
const BADGE_GAP_PX = 6;

export type TextDirection = "auto" | "rtl" | "ltr";

// UAX #9 P2/P3: first strong letter or explicit LRM/RLM/ALM determines
// per-paragraph base direction when direction === "auto".
const FIRST_STRONG_RE = /[\p{L}\u200E\u200F\u061C]/u;
const RTL_STRONG_RE =
  /[\u05D0-\u05EA\u05EF-\u05F4\u061C\u0620-\u064A\u066E-\u06D3\u06FA-\u06FF\u0710-\u072F\u074D-\u07A5\u07C0-\u07EA\u0800-\u0815\u0840-\u0858\u08A0-\u08FF\u200F\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFC]/;

export const resolveParagraphDirection = (
  line: string,
  direction: TextDirection = "auto",
): "ltr" | "rtl" => {
  if (direction === "rtl" || direction === "ltr") return direction;
  const match = FIRST_STRONG_RE.exec(line);
  if (!match) return "ltr";
  return RTL_STRONG_RE.test(match[0]) ? "rtl" : "ltr";
};

// One dot language for all verdicts: filled success (supported — deliberately
// quiet), hollow warning (unverified — mirrors SpeakerDot's hollow S?
// convention), haloed danger (conflict). Shape differs so colour is never the
// only cue; rest opacity per verdict lives in the theme.
const VERDICT_COLORS: Record<LineCitation["verdict"], string> = {
  supported: "var(--chakra-colors-folio-success)",
  unverified: "var(--chakra-colors-folio-warning)",
  conflict: "var(--chakra-colors-folio-danger)",
};

const VerdictDot = ({ verdict }: { verdict: LineCitation["verdict"] }) => {
  const color = VERDICT_COLORS[verdict];
  return (
    <span
      style={{
        display: "inline-block",
        width: "6px",
        height: "6px",
        borderRadius: "9999px",
        backgroundColor: verdict === "unverified" ? "transparent" : color,
        border: verdict === "unverified" ? `1.5px solid ${color}` : "none",
        boxSizing: "border-box",
      }}
      data-verdict-dot={verdict}
    />
  );
};

interface GroundedTextareaProps {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  placeholder?: string;
  className?: string;
  direction?: TextDirection;
  textareaRef?: (element: HTMLTextAreaElement | null) => void;
  fieldKey: string;
  /** Present only when grounding is active for this field (guard passed by caller). */
  citations?: LineCitation[];
  rawTranscription?: string | null;
  resolved?: string[];
  onDismiss?: (fieldKey: string, lineIndex: number) => void;
  onCiteLine?: (lineIndex: number) => void;
}

interface AnchorPoint {
  top: number;
  left: number;
}

interface Anchors {
  [lineIndex: number]: AnchorPoint | undefined;
}

const sameAnchors = (a: Anchors, b: Anchors) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(
    ([key, value]) =>
      b[Number(key)]?.top === value?.top && b[Number(key)]?.left === value?.left,
  );

const UtteranceRow = ({
  text,
  line,
  onCiteLine,
}: {
  text: string;
  line: number;
  onCiteLine?: (lineIndex: number) => void;
}) => {
  const { t } = useTranslation();
  const { speaker, text: body } = parseSpeakerLine(text);
  return (
    <Text
      as="div"
      fontSize="sm"
      whiteSpace="pre-wrap"
      borderBottomWidth="1px"
      borderColor="folio.line"
      py={1}
      cursor={onCiteLine ? "pointer" : undefined}
      _hover={onCiteLine ? { bg: "folio.hover" } : undefined}
      onClick={() => onCiteLine?.(line)}
      title={onCiteLine ? t("patient.citationGoToLine") : undefined}
    >
      <Text as="span" color="folio.faint" fontSize="xs" mr={2}>
        [{line}]
      </Text>
      {speaker ? <SpeakerDot speaker={speaker} /> : null}
      {body}
    </Text>
  );
};

const GroundedTextarea = ({
  value,
  onChange,
  placeholder,
  className,
  direction = "auto",
  textareaRef,
  fieldKey,
  citations,
  rawTranscription,
  resolved = [],
  onDismiss,
  onCiteLine,
}: GroundedTextareaProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  // Measured in effects (ref reads are illegal during render): per-line
  // badge anchors plus the horizontal clamp for full-width lines.
  const [layout, setLayout] = useState<{ anchors: Anchors; maxLeft: number }>({
    anchors: {},
    maxLeft: 0,
  });

  const overlayActive = Boolean(citations && citations.length > 0);
  const lines = value.split("\n");
  const lineDirections = lines.map((line) =>
    resolveParagraphDirection(line, direction),
  );
  const hasLtr =
    direction === "ltr" ||
    (direction === "auto" && lineDirections.some((dir) => dir === "ltr"));
  const hasRtl =
    direction === "rtl" ||
    (direction === "auto" && lineDirections.some((dir) => dir === "rtl"));
  const leftGutterPx = overlayActive && hasRtl ? GUTTER_PX : 0;
  const rightGutterPx = overlayActive && hasLtr ? GUTTER_PX : 0;

  const measure = useCallback(() => {
    const mirror = mirrorRef.current;
    const root = rootRef.current;
    if (!mirror || !root) return;
    const next: Anchors = {};
    mirror.querySelectorAll<HTMLElement>("[data-line-end]").forEach((marker) => {
      next[Number(marker.dataset.lineEnd)] = {
        top: marker.offsetTop,
        left: marker.offsetLeft,
      };
    });
    const nextMaxLeft = Math.max(0, root.clientWidth - BADGE_SIZE_PX);
    setLayout((prev) =>
      sameAnchors(prev.anchors, next) && prev.maxLeft === nextMaxLeft
        ? prev
        : { anchors: next, maxLeft: nextMaxLeft },
    );
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [value, overlayActive, direction, measure]);

  useEffect(() => {
    const textarea = rootRef.current?.querySelector("textarea");
    if (!textarea || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [measure]);

  const matched = overlayActive
    ? matchCitationsToLines(value, activeCitations(fieldKey, citations ?? [], resolved))
    : [];

  return (
    <Box
      ref={rootRef}
      position="relative"
      pl={leftGutterPx ? `${leftGutterPx}px` : undefined}
      pr={rightGutterPx ? `${rightGutterPx}px` : undefined}
    >
      <TextareaAutosize
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        className={className}
        dir={direction}
        style={{
          width: "100%",
          ...(direction === "auto" ? { unicodeBidi: "plaintext" } : {}),
        }}
        ref={textareaRef}
      />
      {overlayActive && (
        <div
          ref={mirrorRef}
          aria-hidden="true"
          dir={direction}
          style={{
            ...MIRROR_STYLE,
            left: `${leftGutterPx}px`,
            right: `${rightGutterPx}px`,
            ...(direction === "auto" ? { unicodeBidi: "plaintext" } : {}),
          }}
        >
          {lines.map((line, index) => (
            <div
              key={index}
              data-line={index}
              dir={lineDirections[index]}
              style={{ minHeight: "1.5em" }}
            >
              {line}
              {/* Zero-size isolated marker lands at the paragraph's inline-end
                  on its final visual row (right for LTR, left for RTL). */}
              <span
                data-line-end={index}
                style={{ unicodeBidi: "isolate" }}
              />
            </div>
          ))}
        </div>
      )}
      {overlayActive &&
        matched.map(({ citation, anchorLineIndex }) => {
          // Tight to the text: badge sits just past the line's inline-end
          // character; full-width lines clamp into the inline-end gutter shelf.
          const anchor = layout.anchors[anchorLineIndex];
          const lineDir = lineDirections[anchorLineIndex] ?? "ltr";
          const anchorX = leftGutterPx + (anchor?.left ?? 0);
          const badgeLeft =
            lineDir === "rtl"
              ? Math.max(0, anchorX - BADGE_GAP_PX - BADGE_SIZE_PX)
              : Math.min(anchorX + BADGE_GAP_PX, layout.maxLeft);
          return (
            <CitationBadge
              key={`${fieldKey}-${citation.line_index}`}
              citation={citation}
              top={anchor?.top ?? 0}
              left={badgeLeft}
              lineDirection={lineDir}
              rawTranscription={rawTranscription}
              onCiteLine={onCiteLine}
              onDismiss={onDismiss}
              fieldKey={fieldKey}
            />
          );
        })}
    </Box>
  );
};

const CitationBadge = ({
  citation,
  top,
  left,
  lineDirection,
  rawTranscription,
  onCiteLine,
  onDismiss,
  fieldKey,
}: {
  citation: LineCitation;
  top: number;
  left: number;
  lineDirection: "ltr" | "rtl";
  rawTranscription?: string | null;
  onCiteLine?: (lineIndex: number) => void;
  onDismiss?: (fieldKey: string, lineIndex: number) => void;
  fieldKey: string;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const transcriptLines = (rawTranscription ?? "").split("\n");

  const utterances = (indices: number[]) =>
     indices.filter((index) => index >= 0 && index < transcriptLines.length);

  const label = t(
    citation.verdict === "supported"
      ? "patient.citationSupportedLabel"
      : citation.verdict === "conflict"
        ? "patient.citationConflict"
        : "patient.citationUnverified",
    citation.verdict === "supported"
      ? { count: citation.sources.length }
      : undefined,
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(details) => setOpen(details.open)}
      positioning={{ placement: lineDirection === "rtl" ? "right" : "left" }}
    >
      <Popover.Trigger asChild>
        <Box
          as="button"
          position="absolute"
          left={`${left}px`}
          top={`${top}px`}
          height={`${BADGE_SIZE_PX}px`}
          minWidth={`${BADGE_SIZE_PX}px`}
          display="inline-flex"
          alignItems="center"
          justifyContent="center"
          padding="0"
          className={`citation-badge${
            citation.verdict === "conflict" ? " citation-badge--conflict" : ""
          }`}
          data-verdict={citation.verdict}
          aria-label={label}
        >
          <Tooltip
            content={label}
            showArrow
            disabled={open}
            positioning={{ placement: "top" }}
          >
            <Box as="span" display="inline-flex" lineHeight="0">
              <VerdictDot verdict={citation.verdict} />
            </Box>
          </Tooltip>
        </Box>
      </Popover.Trigger>
      <Popover.Positioner>
        <Popover.Content maxW="380px" w="380px">
          <Popover.Arrow>
            <Popover.ArrowTip />
          </Popover.Arrow>
          <Popover.Header
            display="flex"
            alignItems="center"
            justifyContent="space-between"
            gap={2}
            fontSize="sm"
            fontWeight="600"
          >
            <Text as="span" truncate>
              {label}
            </Text>
          </Popover.Header>
          <Popover.Body>
            {citation.verdict === "unverified" && (
              <Text fontSize="sm" whiteSpace="pre-wrap" mb={1}>
                {citation.text}
              </Text>
            )}
            {citation.verdict === "supported" &&
              utterances(citation.sources).map((line) => (
                <UtteranceRow
                  key={line}
                  text={transcriptLines[line]}
                  line={line}
                  onCiteLine={onCiteLine}
                />
              ))}
            {citation.verdict === "conflict" && (
              <>
                <Text fontSize="xs" color="folio.faint" mb={1}>
                  {t("patient.citationContradictsLine")}
                </Text>
                {utterances(citation.contradicts).map((line) => (
                  <UtteranceRow
                    key={line}
                    text={transcriptLines[line]}
                    line={line}
                    onCiteLine={onCiteLine}
                  />
                ))}
              </>
            )}
            {citation.verdict !== "supported" && onDismiss && (
              <Box
                as="button"
                mt={2}
                display="inline-flex"
                alignItems="center"
                gap={1}
                fontSize="sm"
                color="folio.accent"
                background="none"
                border="none"
                cursor="pointer"
                onClick={() => {
                  setOpen(false);
                  onDismiss(fieldKey, citation.line_index);
                }}
              >
                <LuCheck size="10px" strokeWidth={1.6} />
                {t("patient.citationKeep")}
              </Box>
            )}
          </Popover.Body>
        </Popover.Content>
      </Popover.Positioner>
    </Popover.Root>
  );
};

export default GroundedTextarea;
