import {
  MAX_TUTOR_SERIALIZED_CHARS,
  TUTOR_SESSION_KEY,
  type TutorSession,
} from "../types/tutor";

export interface TutorSaveOutcome {
  saved: boolean;
  warning: string | null;
}

const STAGES = new Set(["choose-topic", "understand", "practise", "continue"]);
const LANGUAGES = new Set(["en", "hi", "hinglish"]);
const MESSAGE_KINDS = new Set([
  "explanation", "student", "feedback", "hint", "followup", "prompt", "note",
]);
const MESSAGE_ROLES = new Set(["tutor", "student"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidCitation(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.excerpt) &&
    (value.pageNumber === null || isFiniteNumber(value.pageNumber))
  );
}

function isValidMessage(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.role) &&
    MESSAGE_ROLES.has(value.role) &&
    isString(value.kind) &&
    MESSAGE_KINDS.has(value.kind) &&
    isString(value.text) &&
    Array.isArray(value.citations) &&
    value.citations.every(isValidCitation) &&
    (value.coverage === null || isFiniteNumber(value.coverage)) &&
    Array.isArray(value.missingTerms) &&
    value.missingTerms.every(isString)
  );
}

function isValidSession(value: unknown): value is TutorSession {
  if (!isRecord(value)) return false;
  return (
    value.version === 1 &&
    isString(value.materialTitle) &&
    isString(value.materialExtractedAt) &&
    (value.topicId === null || isString(value.topicId)) &&
    isString(value.language) &&
    LANGUAGES.has(value.language) &&
    isString(value.stage) &&
    STAGES.has(value.stage) &&
    isFiniteNumber(value.hintLevel) &&
    Number.isInteger(value.hintLevel) &&
    Array.isArray(value.messages) &&
    value.messages.every(isValidMessage) &&
    Array.isArray(value.studentResponses) &&
    value.studentResponses.every(isString) &&
    isString(value.startedAt) &&
    isString(value.updatedAt)
  );
}

/**
 * Load the persisted tutor session for this tab. Malformed payloads are
 * removed and treated as "no session"; shape-valid inconsistencies
 * (out-of-range hint level, stage/topic mismatch) are healed and re-saved.
 */
export function loadTutorSession(): TutorSession | null {
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(TUTOR_SESSION_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearTutorSession();
    return null;
  }
  if (!isValidSession(parsed)) {
    clearTutorSession();
    return null;
  }
  const hintLevel = Math.max(0, Math.min(3, parsed.hintLevel));
  const stage =
    parsed.topicId === null ? "choose-topic" : parsed.stage === "choose-topic" ? "understand" : parsed.stage;
  const healed: TutorSession = { ...parsed, hintLevel, stage };
  if (healed.hintLevel !== parsed.hintLevel || healed.stage !== parsed.stage) {
    saveTutorSession(healed);
  }
  return healed;
}

/**
 * Persist the tutor session (tab-scoped). Fails soft: callers keep the
 * session in memory and surface `warning` instead of crashing.
 */
export function saveTutorSession(session: TutorSession): TutorSaveOutcome {
  const payload = JSON.stringify(session);
  if (payload.length > MAX_TUTOR_SERIALIZED_CHARS) {
    return {
      saved: false,
      warning:
        "This tutoring conversation is too large to keep in this tab after a refresh. It stays available until you leave this tab.",
    };
  }
  try {
    window.sessionStorage.setItem(TUTOR_SESSION_KEY, payload);
    return { saved: true, warning: null };
  } catch {
    return {
      saved: false,
      warning:
        "This tab's storage is unavailable or full, so the tutoring conversation won't survive a refresh. It stays available until you leave this tab.",
    };
  }
}

export function clearTutorSession(): void {
  try {
    window.sessionStorage.removeItem(TUTOR_SESSION_KEY);
  } catch {
    // Storage unavailable — nothing to clear.
  }
}
