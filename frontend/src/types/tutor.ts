import type { TopicDiagnosticStatus } from "./diagnostic";
import type { StudyContext } from "./material";

export type TutorLanguage = "en" | "hi" | "hinglish";

/** Learning flow: choose a topic → understand → practise → continue. */
export type TutorStage = "choose-topic" | "understand" | "practise" | "continue";

export type TutorMessageKind =
  | "explanation"
  | "student"
  | "feedback"
  | "hint"
  | "followup"
  | "prompt"
  | "note";

export interface TutorCitation {
  excerpt: string;
  pageNumber: number | null;
}

export interface TutorMessage {
  id: string;
  role: "tutor" | "student";
  kind: TutorMessageKind;
  text: string;
  citations: TutorCitation[];
  /** Feedback only: provisional keyword coverage 0..1 (never an AI grade). */
  coverage: number | null;
  /** Feedback only: source key terms the student's answer did not use. */
  missingTerms: string[];
}

export interface GroundedSentence {
  text: string;
  pageNumber: number | null;
}

export interface TutorDefinition {
  subject: string;
  predicate: string;
  sentence: string;
  pageNumber: number | null;
}

export interface TutorMissedQuestion {
  questionId: string;
  type: "mcq" | "descriptive";
  prompt: string;
  yourAnswer: string | null;
  correctAnswer: string | null;
  sourceSentence: string;
  pageNumber: number | null;
  wasAnswered: boolean;
}

/** Everything a tutor provider may use for one topic — all grounded in the student's material. */
export interface TutorTopicContext {
  topicId: string;
  topicTitle: string;
  /** Null when the topic was not covered by a matching diagnostic session. */
  status: TopicDiagnosticStatus | null;
  /** Human-readable, honest diagnostic summary (provisional where heuristic). */
  statusDetail: string | null;
  sentences: GroundedSentence[];
  definitions: TutorDefinition[];
  keyTerms: string[];
  missedQuestions: TutorMissedQuestion[];
  studyContext: StudyContext | null;
  /** False when the topic section yielded no usable sentences. */
  hasMaterialCoverage: boolean;
}

export interface TutorTopicSummary {
  topicId: string;
  title: string;
  status: TopicDiagnosticStatus | null;
  statusDetail: string | null;
  pageNumber: number | null;
  pageEnd: number | null;
  /** Lower sorts first: needs-practice, then insufficient-evidence, then not assessed, then secure. */
  priority: number;
}

export interface TutorReply {
  text: string;
  citations: TutorCitation[];
  coverage: number | null;
  missingTerms: string[];
}

/** Persisted conversation snapshot (tab-scoped, like the diagnostic session). */
export interface TutorSession {
  version: 1;
  materialTitle: string;
  materialExtractedAt: string;
  topicId: string | null;
  language: TutorLanguage;
  stage: TutorStage;
  /** Highest hint level used in the current round: 0 (none) .. 3 (source shown). */
  hintLevel: number;
  messages: TutorMessage[];
  studentResponses: string[];
  startedAt: string;
  updatedAt: string;
}

/** Versioned sessionStorage key; bump version on shape changes. */
export const TUTOR_SESSION_KEY = "clario.tutor.v1";
export const MAX_TUTOR_SERIALIZED_CHARS = 500_000;
