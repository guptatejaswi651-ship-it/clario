import type {
  DiagnosticAnswer,
  DiagnosticEvaluation,
  DiagnosticQuestion,
  QuestionEvaluation,
  TopicDiagnosticResult,
} from "../types/diagnostic";

/**
 * Replaceable evaluation boundary. A future AI implementation can implement
 * this same interface without changing callers. The deterministic
 * implementation below scores MCQs exactly and treats descriptive answers
 * with a transparent keyword-coverage heuristic only.
 */
export interface AnswerEvaluator {
  evaluate(questions: DiagnosticQuestion[], answers: DiagnosticAnswer[]): DiagnosticEvaluation;
}

const STOPWORDS = new Set([
  "the", "and", "are", "was", "were", "that", "this", "with", "from",
  "have", "has", "had", "for", "not", "but", "its", "it", "in", "on",
  "of", "to", "a", "an", "as", "by", "or", "at", "is", "be", "been",
  "which", "their", "they", "them", "these", "those", "there", "than",
  "then", "also", "when", "where", "while", "into", "over", "under",
]);

function contentWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w)),
  );
}

function keywordCoverage(sourceSentence: string, answerText: string): number {
  const sourceWords = contentWords(sourceSentence);
  if (sourceWords.size === 0) return 0;
  const answerWords = contentWords(answerText);
  let matched = 0;
  for (const word of sourceWords) {
    if (answerWords.has(word)) matched += 1;
  }
  return matched / sourceWords.size;
}

export class DeterministicAnswerEvaluator implements AnswerEvaluator {
  evaluate(questions: DiagnosticQuestion[], answers: DiagnosticAnswer[]): DiagnosticEvaluation {
    const answerById = new Map(answers.map((a) => [a.questionId, a]));

    const perQuestion: QuestionEvaluation[] = questions.map((question) => {
      const answer = answerById.get(question.id);
      if (question.type === "mcq") {
        const answered = answer?.selectedOptionIndex !== null && answer?.selectedOptionIndex !== undefined;
        const isCorrect = answered && answer.selectedOptionIndex === question.correctOptionIndex;
        return {
          questionId: question.id,
          topicId: question.topicId,
          type: question.type,
          answered,
          isCorrect,
          provisionalCoverage: null,
          feedback: !answered
            ? "Not answered."
            : isCorrect
              ? "Correct."
              : "Not quite — check the source sentence below.",
        };
      }
      const text = answer?.text.trim() ?? "";
      const answered = text !== "";
      const coverage = answered ? keywordCoverage(question.sourceSentence, text) : 0;
      const feedback = !answered
        ? "Not answered. Read the source excerpt below and try again on the retake."
        : coverage >= 0.5
          ? "Provisional check: your answer uses several key terms from the source sentence. Compare it with the excerpt below to confirm you explained the idea, not just listed terms. Keyword matching is not AI evaluation."
          : coverage >= 0.25
            ? "Provisional check: your answer covers some key terms from the source sentence. Compare it with the excerpt below and add the missing ideas in your own words. Keyword matching is not AI evaluation."
            : "Provisional check: your answer shares few key terms with the source sentence. Re-read the excerpt below and explain the idea in your own words. Keyword matching is not AI evaluation.";
      return {
        questionId: question.id,
        topicId: question.topicId,
        type: question.type,
        answered,
        isCorrect: null,
        provisionalCoverage: coverage,
        feedback,
      };
    });

    const evaluationById = new Map(perQuestion.map((e) => [e.questionId, e]));
    const topicIdsInOrder: string[] = [];
    for (const q of questions) {
      if (!topicIdsInOrder.includes(q.topicId)) topicIdsInOrder.push(q.topicId);
    }

    const topicResults: TopicDiagnosticResult[] = topicIdsInOrder.map((topicId) => {
      const topicQuestions = questions.filter((q) => q.topicId === topicId);
      const evaluations = topicQuestions.map((q) => evaluationById.get(q.id)!);
      const mcqEvaluations = evaluations.filter((e) => e.type === "mcq");
      const descriptiveEvaluations = evaluations.filter((e) => e.type === "descriptive");
      const mcqCorrect = mcqEvaluations.filter((e) => e.isCorrect).length;
      const mcqAnswered = mcqEvaluations.filter((e) => e.answered).length;
      const mcqIncorrectAnswered = mcqEvaluations.filter(
        (e) => e.answered && !e.isCorrect,
      ).length;

      let status: TopicDiagnosticResult["status"];
      if (mcqEvaluations.length === 0 || mcqAnswered === 0) {
        // No MCQ evidence at all (descriptive-only, blank, or missing answers):
        // a blank is not a knowledge gap, so this can never be judged secure
        // or needs-practice.
        status = "insufficient-evidence";
      } else if (mcqIncorrectAnswered > 0) {
        status = "needs-practice";
      } else if (mcqAnswered < mcqEvaluations.length) {
        // Answered MCQs were correct but some were left blank — evidence is
        // incomplete rather than wrong.
        status = "insufficient-evidence";
      } else if (
        descriptiveEvaluations.some(
          (e) => !e.answered || (e.provisionalCoverage ?? 0) < 0.25,
        )
      ) {
        status = "insufficient-evidence";
      } else {
        status = "secure";
      }

      return {
        topicId,
        topicTitle: topicQuestions[0].topicTitle,
        mcqCorrect,
        mcqTotal: mcqEvaluations.length,
        descriptiveCount: descriptiveEvaluations.length,
        status,
      };
    });

    return {
      perQuestion,
      topicResults,
      totalQuestions: questions.length,
      answeredCount: perQuestion.filter((e) => e.answered).length,
      mcqCorrect: perQuestion.filter((e) => e.type === "mcq" && e.isCorrect).length,
      mcqTotal: perQuestion.filter((e) => e.type === "mcq").length,
    };
  }
}

export const answerEvaluator: AnswerEvaluator = new DeterministicAnswerEvaluator();
