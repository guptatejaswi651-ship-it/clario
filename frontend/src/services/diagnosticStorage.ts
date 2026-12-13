import {
  DIAGNOSTIC_SESSION_KEY,
  MAX_DIAGNOSTIC_SERIALIZED_CHARS,
  type DiagnosticSession,
} from "../types/diagnostic";

export interface DiagnosticSaveOutcome {
  saved: boolean;
  warning: string | null;
}

const STAGES = new Set(["intro", "questions", "results"]);
const QUESTION_TYPES = new Set(["mcq", "descriptive"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidQuestion(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (
    !(
      isString(value.id) &&
      isString(value.topicId) &&
      isString(value.topicTitle) &&
      isString(value.type) &&
      QUESTION_TYPES.has(value.type) &&
      isString(value.prompt) &&
      Array.isArray(value.options) &&
      value.options.every(isString) &&
      (value.correctOptionIndex === null || isFiniteNumber(value.correctOptionIndex)) &&
      isString(value.sourceSentence) &&
      isString(value.sourceExcerpt) &&
      (value.pageNumber === null || isFiniteNumber(value.pageNumber)) &&
      (value.pageEnd === null || isFiniteNumber(value.pageEnd))
    )
  ) {
    return false;
  }
  if (
    isFiniteNumber(value.pageNumber) &&
    isFiniteNumber(value.pageEnd) &&
    (value.pageEnd as number) < (value.pageNumber as number)
  ) {
    return false;
  }
  if (value.type === "mcq") {
    const options = value.options as unknown[];
    return (
      options.length >= 2 &&
      isFiniteNumber(value.correctOptionIndex) &&
      Number.isInteger(value.correctOptionIndex) &&
      (value.correctOptionIndex as number) >= 0 &&
      (value.correctOptionIndex as number) < options.length
    );
  }
  // Descriptive questions carry no scored correct option.
  return value.correctOptionIndex === null;
}

function isValidAnswer(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.questionId) &&
    (value.selectedOptionIndex === null || isFiniteNumber(value.selectedOptionIndex)) &&
    isString(value.text)
  );
}

function isValidEvaluation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!Array.isArray(value.perQuestion) || !value.perQuestion.every((entry) =>
    isRecord(entry) &&
    isString(entry.questionId) &&
    isString(entry.topicId) &&
    isString(entry.type) &&
    typeof entry.answered === "boolean" &&
    (entry.isCorrect === null || typeof entry.isCorrect === "boolean") &&
    (entry.provisionalCoverage === null || isFiniteNumber(entry.provisionalCoverage)) &&
    isString(entry.feedback),
  )) {
    return false;
  }
  if (!Array.isArray(value.topicResults) || !value.topicResults.every((entry) =>
    isRecord(entry) &&
    isString(entry.topicId) &&
    isString(entry.topicTitle) &&
    isFiniteNumber(entry.mcqCorrect) &&
    isFiniteNumber(entry.mcqTotal) &&
    isFiniteNumber(entry.descriptiveCount) &&
    isString(entry.status),
  )) {
    return false;
  }
  return (
    isFiniteNumber(value.totalQuestions) &&
    isFiniteNumber(value.answeredCount) &&
    isFiniteNumber(value.mcqCorrect) &&
    isFiniteNumber(value.mcqTotal)
  );
}

function isValidSession(value: unknown): value is DiagnosticSession {
  if (!isRecord(value)) return false;
  if (
    !(
      Array.isArray(value.questions) &&
      value.questions.length > 0 &&
      value.questions.every(isValidQuestion)
    )
  ) {
    return false;
  }
  const questionIds = (value.questions as Array<Record<string, unknown>>).map((q) => q.id);
  if (new Set(questionIds).size !== questionIds.length) return false;
  if (
    !(
      Number.isInteger(value.currentIndex) &&
      (value.currentIndex as number) >= 0
    )
  ) {
    return false;
  }
  return (
    value.version === 1 &&
    isString(value.materialTitle) &&
    isString(value.materialExtractedAt) &&
    isString(value.sourceName) &&
    Array.isArray(value.topicIds) &&
    value.topicIds.every(isString) &&
    Array.isArray(value.topicTitles) &&
    value.topicTitles.every(isString) &&
    Array.isArray(value.skippedTopicTitles) &&
    value.skippedTopicTitles.every(isString) &&
    Array.isArray(value.answers) &&
    value.answers.every(isValidAnswer) &&
    isString(value.stage) &&
    STAGES.has(value.stage) &&
    isString(value.startedAt) &&
    (value.submittedAt === null || isString(value.submittedAt)) &&
    (value.evaluation === null || isValidEvaluation(value.evaluation))
  );
}

/**
 * Load the persisted diagnostic session for this tab. Malformed or
 * incompatible payloads are removed and treated as "no session".
 */
export function loadDiagnosticSession(): DiagnosticSession | null {
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(DIAGNOSTIC_SESSION_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearDiagnosticSession();
    return null;
  }
  if (!isValidSession(parsed)) {
    clearDiagnosticSession();
    return null;
  }
  // Heal shape-valid but inconsistent sessions instead of crashing callers:
  // clamp an out-of-range currentIndex and guarantee exactly one answer
  // record per question (missing records become blank answers; out-of-range
  // selections are reset). Persist the healed session when it changed.
  const healedAnswers = parsed.questions.map((question) => {
    const existing = parsed.answers.find((a) => a.questionId === question.id);
    if (!existing) {
      return { questionId: question.id, selectedOptionIndex: null, text: "" };
    }
    const selectionValid =
      existing.selectedOptionIndex === null ||
      (Number.isInteger(existing.selectedOptionIndex) &&
        existing.selectedOptionIndex >= 0 &&
        existing.selectedOptionIndex < question.options.length);
    return selectionValid
      ? existing
      : { questionId: question.id, selectedOptionIndex: null, text: existing.text };
  });
  const clampedIndex = Math.min(parsed.currentIndex, parsed.questions.length - 1);
  const changed =
    clampedIndex !== parsed.currentIndex ||
    healedAnswers.length !== parsed.answers.length ||
    healedAnswers.some(
      (answer, i) =>
        parsed.answers[i]?.questionId !== answer.questionId ||
        parsed.answers[i]?.selectedOptionIndex !== answer.selectedOptionIndex ||
        parsed.answers[i]?.text !== answer.text,
    );
  const healed: DiagnosticSession = {
    ...parsed,
    currentIndex: clampedIndex,
    answers: healedAnswers,
  };
  if (changed) {
    saveDiagnosticSession(healed);
  }
  return healed;
}

/**
 * Persist the diagnostic session (tab-scoped). Fails soft: callers keep the
 * session in memory and surface `warning` instead of crashing.
 */
export function saveDiagnosticSession(session: DiagnosticSession): DiagnosticSaveOutcome {
  const payload = JSON.stringify(session);
  if (payload.length > MAX_DIAGNOSTIC_SERIALIZED_CHARS) {
    return {
      saved: false,
      warning:
        "This assessment is too large to keep in this tab after a refresh. Answers stay available until you leave this tab.",
    };
  }
  try {
    window.sessionStorage.setItem(DIAGNOSTIC_SESSION_KEY, payload);
    return { saved: true, warning: null };
  } catch {
    return {
      saved: false,
      warning:
        "This tab's storage is unavailable or full, so progress won't survive a refresh. Answers stay available until you leave this tab.",
    };
  }
}

export function clearDiagnosticSession(): void {
  try {
    window.sessionStorage.removeItem(DIAGNOSTIC_SESSION_KEY);
  } catch {
    // Storage unavailable — nothing to clear.
  }
}
