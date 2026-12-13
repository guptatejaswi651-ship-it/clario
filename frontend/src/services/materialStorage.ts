import {
  MAX_STORED_SERIALIZED_CHARS,
  STORAGE_KEY,
  type ExtractedTopic,
  type StoredMaterial,
} from "../types/material";

export interface SaveOutcome {
  saved: boolean;
  warning: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

const INPUT_MODES = new Set(["pdf", "text-file", "paste"]);
const TOPIC_SOURCES = new Set(["heading", "numbered-heading", "markdown-heading", "fallback-section"]);
const CONFIDENCES = new Set(["high", "medium", "low"]);

function isValidTopic(value: unknown): value is ExtractedTopic {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    isString(value.title) &&
    isString(value.excerpt) &&
    (value.pageNumber === null || isFiniteNumber(value.pageNumber)) &&
    (value.pageEnd === null || isFiniteNumber(value.pageEnd)) &&
    isString(value.source) &&
    TOPIC_SOURCES.has(value.source) &&
    isString(value.confidence) &&
    CONFIDENCES.has(value.confidence)
  );
}

function isValidStoredMaterial(value: unknown): value is StoredMaterial {
  if (!isRecord(value)) return false;
  if (value.version !== 1) return false;
  if (!isRecord(value.material)) return false;
  const material = value.material;
  if (
    !isString(material.title) ||
    !isString(material.sourceName) ||
    !isString(material.inputMode) ||
    !INPUT_MODES.has(material.inputMode) ||
    !isString(material.fullText) ||
    !isFiniteNumber(material.wordCount) ||
    !isFiniteNumber(material.charCount) ||
    !isString(material.extractedAt) ||
    !Array.isArray(material.pages) ||
    !material.pages.every(
      (page) =>
        isRecord(page) && isFiniteNumber(page.pageNumber) && isString(page.text),
    )
  ) {
    return false;
  }
  if (!Array.isArray(value.topics) || !value.topics.every(isValidTopic)) return false;
  if (!Array.isArray(value.selectedTopicIds) || !value.selectedTopicIds.every(isString)) {
    return false;
  }
  if (
    value.studyContext !== null &&
    !(
      isRecord(value.studyContext) &&
      isString(value.studyContext.classLevel) &&
      isString(value.studyContext.subject)
    )
  ) {
    return false;
  }
  if (!isString(value.savedAt)) return false;
  return true;
}

/**
 * Load persisted material. Any malformed or incompatible payload is removed
 * and treated as "no saved material" — callers always get a valid shape or null.
 */
export function loadStoredMaterial(): StoredMaterial | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearStoredMaterial();
    return null;
  }
  if (!isValidStoredMaterial(parsed)) {
    clearStoredMaterial();
    return null;
  }
  // Drop selection ids that no longer reference a topic.
  const topicIds = new Set(parsed.topics.map((t) => t.id));
  return {
    ...parsed,
    selectedTopicIds: parsed.selectedTopicIds.filter((id) => topicIds.has(id)),
  };
}

/**
 * Persist small metadata + extracted text. Fails soft: callers keep the
 * material in memory and surface `warning` instead of silently losing it.
 * The size check measures the actual serialized payload.
 */
export function saveStoredMaterial(stored: StoredMaterial): SaveOutcome {
  const payload = JSON.stringify(stored);
  if (payload.length > MAX_STORED_SERIALIZED_CHARS) {
    return {
      saved: false,
      warning:
        "This material is very large, so it isn't saved in this browser. Your topics stay available for this session only — download or keep the original file safe.",
    };
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, payload);
    return { saved: true, warning: null };
  } catch {
    return {
      saved: false,
      warning:
        "This browser's storage is full, so the extracted text couldn't be saved. Your topics stay available for this session only.",
    };
  }
}

export function clearStoredMaterial(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable (private mode, quota) — nothing to clear.
  }
}
