import type { TutorProvider } from "./tutorProvider";
import type {
  GroundedSentence,
  TutorCitation,
  TutorReply,
  TutorTopicContext,
} from "../types/tutor";
import { formatPageRef } from "./tutorContext";
import { verbForSubject } from "./materialSections";

/**
 * Phase 1 tutor: fully deterministic, offline, grounded only in the
 * student's extracted material. Every explanation sentence is quoted
 * verbatim from the topic section; feedback is a transparent keyword
 * heuristic, never AI grading. A future AI provider implements the same
 * `TutorProvider` interface.
 */

const STOPWORDS = new Set([
  "the", "and", "are", "was", "were", "that", "this", "with", "from",
  "have", "has", "had", "for", "not", "but", "its", "it", "in", "on",
  "of", "to", "a", "an", "as", "by", "or", "at", "is", "be", "been",
  "which", "their", "they", "them", "these", "those", "there", "than",
  "then", "also", "when", "where", "while", "into", "over", "under",
]);

function isContentWord(word: string): boolean {
  return word.length >= 4 && !STOPWORDS.has(word);
}

/** Ordered, de-duplicated content words of a text (lowercased). */
function contentWordList(text: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const raw of text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)) {
    if (!isContentWord(raw) || seen.has(raw)) continue;
    seen.add(raw);
    words.push(raw);
  }
  return words;
}

function coverageAgainst(source: GroundedSentence, answerText: string): number {
  const sourceWords = contentWordList(source.text);
  if (sourceWords.length === 0) return 0;
  const answerWords = new Set(contentWordList(answerText));
  const matched = sourceWords.filter((w) => answerWords.has(w)).length;
  return matched / sourceWords.length;
}

function missingTermsAgainst(source: GroundedSentence, answerText: string): string[] {
  const answerWords = new Set(contentWordList(answerText));
  return contentWordList(source.text).filter((w) => !answerWords.has(w));
}

/** The sentence a student's answer should be compared with: definitions first, best coverage wins. */
function bestSentence(
  context: TutorTopicContext,
  studentText: string,
): { sentence: GroundedSentence; coverage: number } | null {
  const definitionSentences = new Set(context.definitions.map((d) => d.sentence));
  const ordered = [
    ...context.sentences.filter((s) => definitionSentences.has(s.text)),
    ...context.sentences.filter((s) => !definitionSentences.has(s.text)),
  ];
  let best: { sentence: GroundedSentence; coverage: number } | null = null;
  for (const sentence of ordered) {
    const coverage = coverageAgainst(sentence, studentText);
    if (!best || coverage > best.coverage) best = { sentence, coverage };
  }
  return best;
}

function citationOf(sentence: GroundedSentence): TutorCitation {
  return { excerpt: sentence.text, pageNumber: sentence.pageNumber };
}

function pageSuffix(pageNumber: number | null): string {
  const ref = formatPageRef(pageNumber);
  return ref ? ` (${ref})` : "";
}

function notCoveredReply(context: TutorTopicContext): TutorReply {
  return {
    text:
      `Your uploaded material doesn't seem to cover “${context.topicTitle}” in enough detail ` +
      `for me to explain it without guessing. Try another topic, or add material with ` +
      `explanations of this topic and come back.`,
    citations: [],
    coverage: null,
    missingTerms: [],
  };
}

function classSentenceBudget(context: TutorTopicContext): number {
  const level = Number.parseInt(context.studyContext?.classLevel ?? "", 10);
  return Number.isFinite(level) && level >= 11 ? 3 : 2;
}

function diagnosticFraming(context: TutorTopicContext): string | null {
  if (context.status === "needs-practice") {
    return `The diagnostic check suggested “${context.topicTitle}” needs another pass, so let's learn it from your material, step by step.`;
  }
  if (context.status === "insufficient-evidence") {
    return `The diagnostic check didn't give clear evidence about “${context.topicTitle}” yet — that doesn't mean you don't know it. Let's explore it using your material.`;
  }
  if (context.status === "secure") {
    return `You did well on “${context.topicTitle}” in the diagnostic check. Here's a quick refresher from your material.`;
  }
  return `Let's learn “${context.topicTitle}” from your material.`;
}

export class DeterministicTutorProvider implements TutorProvider {
  async explain(context: TutorTopicContext): Promise<TutorReply> {
    if (!context.hasMaterialCoverage) return notCoveredReply(context);

    const budget = classSentenceBudget(context);
    const chosen: GroundedSentence[] = [];
    const seen = new Set<string>();
    const take = (sentence: GroundedSentence) => {
      if (chosen.length >= budget || seen.has(sentence.text)) return;
      seen.add(sentence.text);
      chosen.push(sentence);
    };
    // Definitions first (verbatim), then other substantial sentences.
    for (const def of context.definitions) {
      take({ text: def.sentence, pageNumber: def.pageNumber });
    }
    for (const sentence of context.sentences) {
      if (sentence.text.length >= 80) take(sentence);
    }
    for (const sentence of context.sentences) take(sentence);
    if (chosen.length === 0) return notCoveredReply(context);

    const parts: string[] = [];
    const framing = diagnosticFraming(context);
    if (framing) parts.push(framing);
    parts.push("From your uploaded study material:");
    for (const sentence of chosen) parts.push(sentence.text);
    if (context.keyTerms.length > 0) {
      parts.push(`Key terms to remember: ${context.keyTerms.slice(0, 5).join(", ")}.`);
    }
    const firstDef = context.definitions[0];
    parts.push(
      firstDef
        ? `Now, in your own words: what ${firstDef.subject} ${verbForSubject(firstDef.subject)}, based on your material above?`
        : `Now, in your own words: explain the main idea of “${context.topicTitle}” using the sentences above.`,
    );

    return {
      text: parts.join("\n\n"),
      citations: chosen.map(citationOf),
      coverage: null,
      missingTerms: [],
    };
  }

  async respond(context: TutorTopicContext, studentText: string): Promise<TutorReply> {
    const trimmed = studentText.trim();
    if (!context.hasMaterialCoverage) return notCoveredReply(context);
    const best = bestSentence(context, trimmed);
    if (!best) return notCoveredReply(context);
    const missing = missingTermsAgainst(best.sentence, trimmed);
    const ref = pageSuffix(best.sentence.pageNumber);

    let text: string;
    if (trimmed === "") {
      text = `No answer yet — try explaining the idea in your own words first. If you're stuck, use “Give me a hint”.`;
    } else if (best.coverage >= 0.5) {
      text =
        `Provisional check${ref}: your explanation uses several key terms from your material. ` +
        `That's a good sign — but keyword matching is not AI marking, so compare your words with ` +
        `the source sentence below to make sure you explained the idea, not just listed terms.`;
    } else if (best.coverage >= 0.25) {
      text =
        `Provisional check${ref}: your explanation covers some key terms from your material. ` +
        `Add the missing ideas in your own words, or take a hint. (Keyword matching is a heuristic, not AI grading.)`;
    } else {
      text =
        `Provisional check${ref}: your explanation shares few key terms with your material ` +
        `(${Math.round(best.coverage * 100)}% of the source sentence's key terms). ` +
        `Re-read the source below and try again in your own words. (Keyword matching is a heuristic, not AI grading.)`;
    }

    return {
      text,
      citations: [citationOf(best.sentence)],
      coverage: best.coverage,
      missingTerms: missing.slice(0, 8),
    };
  }

  async hint(
    context: TutorTopicContext,
    level: 1 | 2 | 3,
    studentText: string,
  ): Promise<TutorReply> {
    if (!context.hasMaterialCoverage) return notCoveredReply(context);
    const best = bestSentence(context, studentText);
    if (!best) return notCoveredReply(context);
    const missing = missingTermsAgainst(best.sentence, studentText);
    const firstDef = context.definitions[0];

    if (level === 1) {
      const term = missing[0] ?? context.keyTerms[0] ?? firstDef?.subject ?? context.topicTitle;
      return {
        text:
          `Hint 1 — small clue: think about the term “${term}”. ` +
          `How does it connect with ${firstDef ? firstDef.subject : context.topicTitle}? ` +
          `Try one sentence using that term.`,
        citations: [],
        coverage: null,
        missingTerms: [],
      };
    }

    if (level === 2) {
      const term =
        context.keyTerms.find((t) => best.sentence.text.includes(t)) ??
        missingTermsAgainst(best.sentence, studentText)[0];
      const cloze = term
        ? best.sentence.text.replace(term, "____")
        : best.sentence.text;
      return {
        text:
          `Hint 2 — relevant concept: your material puts the key idea in this sentence, ` +
          `with the key term hidden: “${cloze}”${pageSuffix(best.sentence.pageNumber)}. ` +
          `What word belongs in the blank, and why?`,
        citations: [{ excerpt: cloze, pageNumber: best.sentence.pageNumber }],
        coverage: null,
        missingTerms: [],
      };
    }

    return {
      text:
        `Hint 3 — from your material${pageSuffix(best.sentence.pageNumber)}: ` +
        `“${best.sentence.text}” Now close the source and explain that idea in your own words.`,
      citations: [citationOf(best.sentence)],
      coverage: null,
      missingTerms: [],
    };
  }

  async followUp(context: TutorTopicContext): Promise<TutorReply> {
    if (!context.hasMaterialCoverage) return notCoveredReply(context);
    const secondDef = context.definitions[1];
    if (secondDef) {
      return {
        text:
          `Follow-up from your material${pageSuffix(secondDef.pageNumber)}: connected idea — ` +
          `explain in your own words what ${secondDef.subject} ${verbForSubject(secondDef.subject)}. ` +
          `Sentence in your material: “${secondDef.sentence}”`,
        citations: [{ excerpt: secondDef.sentence, pageNumber: secondDef.pageNumber }],
        coverage: null,
        missingTerms: [],
      };
    }
    const substantial = context.sentences.find(
      (s) => s.text.length >= 80 && s.text !== context.definitions[0]?.sentence,
    );
    if (substantial) {
      return {
        text:
          `Follow-up from your material${pageSuffix(substantial.pageNumber)}: explain the main idea ` +
          `of this sentence in your own words: “${substantial.text}”`,
        citations: [citationOf(substantial)],
        coverage: null,
        missingTerms: [],
      };
    }
    const firstDef = context.definitions[0];
    const firstSentence = context.sentences[0];
    if (!firstDef && !firstSentence) return notCoveredReply(context);
    const sentenceText = firstDef ? firstDef.sentence : (firstSentence?.text ?? "");
    const pageNumber = firstDef ? firstDef.pageNumber : (firstSentence?.pageNumber ?? null);
    return {
      text:
        `Follow-up: same idea, your words — can you explain this in one simple sentence of your own? ` +
        `“${sentenceText}”${pageSuffix(pageNumber)}`,
      citations: [{ excerpt: sentenceText, pageNumber }],
      coverage: null,
      missingTerms: [],
    };
  }

  async closing(context: TutorTopicContext): Promise<TutorReply> {
    return {
      text:
        `Good effort. You've worked through “${context.topicTitle}” using your own material. ` +
        `From here you can retry the explanation, choose another topic (the ones marked “Needs practice” come first), ` +
        `or retake the diagnostic check when you're ready to reassess.`,
      citations: [],
      coverage: null,
      missingTerms: [],
    };
  }
}

export const tutorProvider: TutorProvider = new DeterministicTutorProvider();
