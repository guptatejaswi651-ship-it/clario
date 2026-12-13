import type { ExtractedMaterial, ExtractedTopic } from "./material";

export type DiagnosticStage = "intro" | "questions" | "results";
export type DiagnosticQuestionType = "mcq" | "descriptive";
export type TopicDiagnosticStatus =
  | "secure"
  | "needs-practice"
  | "insufficient-evidence";

export interface DiagnosticQuestion {
  id: string;
  topicId: string;
  topicTitle: string;
  type: DiagnosticQuestionType;
  prompt: string;
  /** MCQ only; descriptive questions have no options. */
  options: string[];
  /** MCQ only; index into `options`. */
  correctOptionIndex: number | null;
  /** Verbatim source sentence the question is grounded in. */
  sourceSentence: string;
  /** Source excerpt shown during review. */
  sourceExcerpt: string;
  /** Page where the source sentence appears (null when unavailable). */
  pageNumber: number | null;
  /** Last page of the topic section (null when unavailable). */
  pageEnd: number | null;
}

export interface DiagnosticAnswer {
  questionId: string;
  selectedOptionIndex: number | null;
  text: string;
}

export interface QuestionEvaluation {
  questionId: string;
  topicId: string;
  type: DiagnosticQuestionType;
  answered: boolean;
  /** MCQ: true/false. Descriptive: null (never scored as correct/incorrect). */
  isCorrect: boolean | null;
  /** Descriptive only: share of source key terms present in the answer. */
  provisionalCoverage: number | null;
  feedback: string;
}

export interface TopicDiagnosticResult {
  topicId: string;
  topicTitle: string;
  mcqCorrect: number;
  mcqTotal: number;
  descriptiveCount: number;
  status: TopicDiagnosticStatus;
}

export interface DiagnosticEvaluation {
  perQuestion: QuestionEvaluation[];
  topicResults: TopicDiagnosticResult[];
  totalQuestions: number;
  answeredCount: number;
  mcqCorrect: number;
  mcqTotal: number;
}

/** Immutable snapshot of what the assessment was generated from. */
export interface DiagnosticSession {
  version: 1;
  materialTitle: string;
  materialExtractedAt: string;
  sourceName: string;
  topicIds: string[];
  topicTitles: string[];
  skippedTopicTitles: string[];
  questions: DiagnosticQuestion[];
  answers: DiagnosticAnswer[];
  stage: DiagnosticStage;
  currentIndex: number;
  startedAt: string;
  submittedAt: string | null;
  evaluation: DiagnosticEvaluation | null;
}

export interface DiagnosticGenerationInput {
  material: ExtractedMaterial;
  /** All extracted topics, in document order (used for section boundaries). */
  topics: ExtractedTopic[];
  /** Ids the student selected. */
  selectedTopicIds: string[];
  targetCount?: number;
}

export interface DiagnosticGenerationResult {
  questions: DiagnosticQuestion[];
  /** Selected topics that produced no reliable question. */
  skippedTopicTitles: string[];
}

/** Versioned sessionStorage key; bump version on shape changes. */
export const DIAGNOSTIC_SESSION_KEY = "clario.diagnostic.v1";
/** Serialized cap for the persisted diagnostic session (questions+answers are small). */
export const MAX_DIAGNOSTIC_SERIALIZED_CHARS = 500_000;
