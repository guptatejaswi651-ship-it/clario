import type { ExtractedMaterial, ExtractedTopic, StudyContext } from "../types/material";
import type {
  DiagnosticSession,
  TopicDiagnosticResult,
  TopicDiagnosticStatus,
} from "../types/diagnostic";
import type {
  GroundedSentence,
  TutorMissedQuestion,
  TutorTopicContext,
  TutorTopicSummary,
} from "../types/tutor";
import {
  buildDocIndex,
  capitalizedTermsIn,
  pageOfOffset,
  parseDefinition,
  sliceSections,
  splitSentences,
  stripLeadingHeading,
} from "./materialSections";

export function tutorStatusLabel(status: TopicDiagnosticStatus | null): string {
  if (status === "needs-practice") return "Needs practice";
  if (status === "secure") return "Secure";
  if (status === "insufficient-evidence") return "Insufficient evidence";
  return "Not assessed";
}

function statusRank(status: TopicDiagnosticStatus | null): number {
  if (status === "needs-practice") return 0;
  if (status === "insufficient-evidence") return 1;
  if (status === null) return 2;
  return 3;
}

function statusDetailFor(
  result: TopicDiagnosticResult | undefined,
  session: DiagnosticSession | null,
  topicId: string,
): string | null {
  if (!session || !result) return null;
  if (result.status === "needs-practice") {
    return result.mcqTotal > 0
      ? `Diagnostic: ${result.mcqCorrect} of ${result.mcqTotal} MCQ correct — this topic needs another pass.`
      : "Diagnostic: some answered questions were not correct — this topic needs another pass.";
  }
  if (result.status === "secure") {
    return result.descriptiveCount > 0
      ? "Diagnostic: MCQ answers were correct and written answers covered key terms (provisional check)."
      : "Diagnostic: MCQ answers were correct for this topic.";
  }
  // insufficient-evidence: work out which flavour from the per-question evidence.
  const evaluations = session.evaluation?.perQuestion.filter((e) => e.topicId === topicId) ?? [];
  const anyAnswered = evaluations.some((e) => e.answered);
  if (result.mcqTotal === 0) {
    return "Diagnostic: no multiple-choice evidence for this topic, so nothing is assumed — let's explore it together.";
  }
  if (!anyAnswered) {
    return "Diagnostic: these questions were left unanswered, which doesn't show a gap — let's build the evidence together.";
  }
  return "Diagnostic: the evidence for this topic is incomplete (written answers are only provisionally checked), so let's explore it together.";
}

function matchedSession(
  material: ExtractedMaterial,
  session: DiagnosticSession | null,
): DiagnosticSession | null {
  if (!session) return null;
  return session.materialExtractedAt === material.extractedAt &&
    session.materialTitle === material.title
    ? session
    : null;
}

/**
 * Topic list for Step A: the student's selected topics, prioritised by
 * diagnostic status (needs-practice first), with honest status labels.
 */
export function buildTutorTopicSummaries(input: {
  material: ExtractedMaterial;
  topics: ExtractedTopic[];
  selectedTopicIds: string[];
  diagnosticSession: DiagnosticSession | null;
}): TutorTopicSummary[] {
  const session = matchedSession(input.material, input.diagnosticSession);
  const resultByTopic = new Map(
    (session?.evaluation?.topicResults ?? []).map((r) => [r.topicId, r]),
  );
  const order = new Map(input.topics.map((t, i) => [t.id, i]));
  return input.topics
    .filter((t) => input.selectedTopicIds.includes(t.id))
    .map((topic) => {
      const result = resultByTopic.get(topic.id);
      const status = result?.status ?? null;
      return {
        topicId: topic.id,
        title: topic.title,
        status,
        statusDetail: statusDetailFor(result, session, topic.id),
        pageNumber: topic.pageNumber,
        pageEnd: topic.pageEnd,
        priority: statusRank(status),
      };
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        (order.get(a.topicId) ?? 0) - (order.get(b.topicId) ?? 0),
    );
}

/**
 * Build the grounded context for one topic: the topic's full section text
 * (heading-to-heading, with accurate page offsets), its definitions and key
 * terms, and what the diagnostic actually recorded for this topic.
 */
export function buildTutorTopicContext(input: {
  material: ExtractedMaterial;
  topics: ExtractedTopic[];
  topic: ExtractedTopic;
  diagnosticSession: DiagnosticSession | null;
  studyContext: StudyContext | null;
}): TutorTopicContext {
  const { material, topics, topic, studyContext } = input;
  const session = matchedSession(material, input.diagnosticSession);
  const result = session?.evaluation?.topicResults.find((r) => r.topicId === topic.id);

  const doc = buildDocIndex(material);
  const section = sliceSections(doc, topics).get(topic.id);
  const stripped = section ? stripLeadingHeading(section) : null;
  const rawSentences = stripped ? splitSentences(stripped.text, stripped.startOffset) : [];
  const sentences: GroundedSentence[] = rawSentences.map((s) => ({
    text: s.text,
    pageNumber: pageOfOffset(doc, s.offset),
  }));

  const definitions = rawSentences.flatMap((s) => {
    const def = parseDefinition(s);
    return def
      ? [
          {
            subject: def.subject,
            predicate: def.predicate,
            sentence: def.sentence.text,
            pageNumber: pageOfOffset(doc, def.sentence.offset),
          },
        ]
      : [];
  });

  const keyTerms: string[] = [];
  for (const sentence of sentences) {
    for (const term of capitalizedTermsIn(sentence.text)) {
      if (!keyTerms.includes(term)) keyTerms.push(term);
    }
  }

  const missedQuestions: TutorMissedQuestion[] = [];
  if (session?.evaluation) {
    const answerById = new Map(session.answers.map((a) => [a.questionId, a]));
    const questionById = new Map(session.questions.map((q) => [q.id, q]));
    for (const evaluation of session.evaluation.perQuestion) {
      if (evaluation.topicId !== topic.id) continue;
      const question = questionById.get(evaluation.questionId);
      if (!question) continue;
      const answer = answerById.get(question.id);
      const isGap =
        question.type === "mcq"
          ? evaluation.answered && !evaluation.isCorrect
          : evaluation.answered;
      const isBlank = !evaluation.answered;
      if (!isGap && !isBlank) continue;
      missedQuestions.push({
        questionId: question.id,
        type: question.type,
        prompt: question.prompt,
        yourAnswer:
          question.type === "mcq"
            ? answer?.selectedOptionIndex !== null &&
              answer?.selectedOptionIndex !== undefined
              ? (question.options[answer.selectedOptionIndex] ?? null)
              : null
            : answer?.text.trim()
              ? answer.text
              : null,
        correctAnswer:
          question.type === "mcq" && question.correctOptionIndex !== null
            ? (question.options[question.correctOptionIndex] ?? null)
            : null,
        sourceSentence: question.sourceSentence,
        pageNumber: question.pageNumber,
        wasAnswered: evaluation.answered,
      });
    }
  }

  return {
    topicId: topic.id,
    topicTitle: topic.title,
    status: result?.status ?? null,
    statusDetail: statusDetailFor(result, session, topic.id),
    sentences,
    definitions,
    keyTerms: keyTerms.slice(0, 8),
    missedQuestions,
    studyContext,
    hasMaterialCoverage: sentences.length > 0,
  };
}

/** "p. 3", "pp. 3–4", or "" when no page is known (paste/text material). */
export function formatPageRef(pageNumber: number | null, pageEnd?: number | null): string {
  if (pageNumber === null) return "";
  if (pageEnd !== undefined && pageEnd !== null && pageEnd !== pageNumber) {
    return `pp. ${pageNumber}–${pageEnd}`;
  }
  return `p. ${pageNumber}`;
}
