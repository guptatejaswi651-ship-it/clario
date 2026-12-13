import type {
  DiagnosticGenerationInput,
  DiagnosticGenerationResult,
  DiagnosticQuestion,
} from "../types/diagnostic";
import {
  buildDocIndex,
  capitalizedTermsIn,
  pageOfOffset,
  parseDefinition,
  sliceSections,
  splitSentences,
  stripLeadingHeading,
  verbForSubject,
  wordList,
  type Sentence,
} from "./materialSections";

/**
 * Replaceable question-generation boundary. A future AI implementation can
 * implement this same interface without changing callers.
 */
export interface QuestionGenerator {
  generate(input: DiagnosticGenerationInput): DiagnosticGenerationResult;
}

const DEFAULT_TARGET_COUNT = 5;

const NUMBER_TERM = /\d[\d,]*(?:\.\d+)?\s*(?:%|km|cm|mm|kg|g|ml|L|K|°C|metres|meters|years?|pages?)?/g;

function hashString(text: string): number {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Deterministically pick `count` distinct pool items not in `exclude`. */
function pickDistractors(pool: string[], excludeLower: Set<string>, count: number, seedText: string): string[] | null {
  const available = pool.filter((item) => item.trim() !== "" && !excludeLower.has(item.toLowerCase()));
  if (available.length < count) return null;
  const start = hashString(seedText) % available.length;
  const picked: string[] = [];
  for (let step = 0; picked.length < count && step < available.length; step += 1) {
    const candidate = available[(start + step) % available.length];
    if (!picked.includes(candidate)) picked.push(candidate);
  }
  return picked.length === count ? picked : null;
}

function insertCorrectOption(options: string[], correct: string, seedText: string): { options: string[]; correctIndex: number } {
  const correctIndex = hashString(seedText) % (options.length + 1);
  const merged = [...options];
  merged.splice(correctIndex, 0, correct);
  return { options: merged, correctIndex };
}

type DraftQuestion = Omit<DiagnosticQuestion, "id">;

export class DeterministicQuestionGenerator implements QuestionGenerator {
  generate(input: DiagnosticGenerationInput): DiagnosticGenerationResult {
    const targetCount = input.targetCount ?? DEFAULT_TARGET_COUNT;
    const doc = buildDocIndex(input.material);
    const sections = sliceSections(doc, input.topics);
    const selected = input.topics.filter((t) => input.selectedTopicIds.includes(t.id));

    // Material-wide pools (distractors always come from the student's own text).
    const strippedSections = new Map<string, { text: string; startOffset: number }>();
    for (const [id, section] of sections) {
      strippedSections.set(id, stripLeadingHeading(section));
    }
    const allSentences: Sentence[] = [];
    for (const stripped of strippedSections.values()) {
      allSentences.push(...splitSentences(stripped.text, stripped.startOffset));
    }
    const termPool = [...new Set(allSentences.flatMap((s) => capitalizedTermsIn(s.text)))];
    const numberPool = [...new Set(allSentences.flatMap((s) => [...s.text.matchAll(NUMBER_TERM)].map((m) => m[0].trim()).filter((n) => n.length >= 1 && n.length <= 24)))];
    const allDefinitions = allSentences.flatMap((s) => {
      const def = parseDefinition(s);
      return def ? [def] : [];
    });

    const queues = new Map<string, DraftQuestion[]>();
    const skippedTopicTitles: string[] = [];

    for (const topic of selected) {
      const section = sections.get(topic.id);
      const stripped = strippedSections.get(topic.id);
      const sentences = stripped ? splitSentences(stripped.text, stripped.startOffset) : [];
      const usedSentences = new Set<string>();
      const mcq: DraftQuestion[] = [];
      const descriptive: DraftQuestion[] = [];

      const baseFields = (sentence: Sentence) => ({
        topicId: topic.id,
        topicTitle: topic.title,
        sourceSentence: sentence.text,
        sourceExcerpt: sentence.text,
        pageNumber: pageOfOffset(doc, sentence.offset),
        pageEnd: section ? pageOfOffset(doc, Math.max(section.startOffset, section.endOffset - 1)) : null,
      });

      // Definitional sentences alternate between MCQ (even-indexed) and
      // descriptive (odd-indexed) candidates so a topic with only definition
      // sentences still produces a mix of both question types.
      const defIndexBySentence = new Map<string, number>();
      sentences.forEach((sentence) => {
        if (parseDefinition(sentence)) {
          defIndexBySentence.set(sentence.text, defIndexBySentence.size);
        }
      });

      // MCQ type C: definition matching.
      for (const sentence of sentences) {
        const defIndex = defIndexBySentence.get(sentence.text);
        if (defIndex === undefined || defIndex % 2 !== 0) continue;
        const def = parseDefinition(sentence);
        if (!def) continue;
        const correct = def.predicate.replace(/\.$/, "").trim();
        if (correct.length < 15 || correct.length > 150) continue;
        const distractorPool = allDefinitions
          .map((d) => d.predicate.replace(/\.$/, "").trim())
          .filter((p) => p.length >= 15 && p.length <= 150 && p !== correct);
        const distractors = pickDistractors(distractorPool, new Set([correct.toLowerCase()]), 3, sentence.text);
        if (!distractors) continue;
        const { options, correctIndex } = insertCorrectOption(distractors, correct, sentence.text);
        mcq.push({
          ...baseFields(sentence),
          type: "mcq",
          prompt: `According to your material, which of the following correctly defines “${def.subject}”?`,
          options,
          correctOptionIndex: correctIndex,
        });
        usedSentences.add(sentence.text);
      }

      // MCQ type A: cloze on a capitalised key term.
      for (const sentence of sentences) {
        if (usedSentences.has(sentence.text) || !sentence.text.endsWith(".")) continue;
        const words = wordList(sentence.text);
        if (words.length < 7 || words.length > 32) continue;
        const candidates = capitalizedTermsIn(sentence.text).sort((a, b) => b.length - a.length);
        const term = candidates.find((c) => countOccurrences(sentence.text, c) === 1);
        if (!term) continue;
        const sentenceLower = sentence.text.toLowerCase();
        const distractors = pickDistractors(
          termPool,
          new Set([term.toLowerCase(), ...termPool.filter((t) => sentenceLower.includes(t.toLowerCase())).map((t) => t.toLowerCase())]),
          3,
          sentence.text,
        );
        if (!distractors) continue;
        const { options, correctIndex } = insertCorrectOption(distractors, term, sentence.text);
        mcq.push({
          ...baseFields(sentence),
          type: "mcq",
          prompt: sentence.text.replace(term, "____"),
          options,
          correctOptionIndex: correctIndex,
        });
        usedSentences.add(sentence.text);
      }

      // MCQ type B: cloze on a number.
      for (const sentence of sentences) {
        if (usedSentences.has(sentence.text) || !sentence.text.endsWith(".")) continue;
        const words = wordList(sentence.text);
        if (words.length < 7 || words.length > 32) continue;
        const numbers = [...sentence.text.matchAll(NUMBER_TERM)].map((m) => m[0].trim());
        const term = numbers.find((n) => n !== "" && countOccurrences(sentence.text, n) === 1);
        if (!term) continue;
        const sentenceLower = sentence.text.toLowerCase();
        const distractors = pickDistractors(
          numberPool,
          new Set([term.toLowerCase(), ...numberPool.filter((t) => sentenceLower.includes(t.toLowerCase())).map((t) => t.toLowerCase())]),
          3,
          sentence.text,
        );
        if (!distractors) continue;
        const { options, correctIndex } = insertCorrectOption(distractors, term, sentence.text);
        mcq.push({
          ...baseFields(sentence),
          type: "mcq",
          prompt: sentence.text.replace(term, "____"),
          options,
          correctOptionIndex: correctIndex,
        });
        usedSentences.add(sentence.text);
      }

      // Descriptive type A: explain a defined concept (odd-indexed definitions).
      for (const sentence of sentences) {
        const defIndex = defIndexBySentence.get(sentence.text);
        if (defIndex === undefined || defIndex % 2 !== 1) continue;
        const def = parseDefinition(sentence);
        if (!def) continue;
        descriptive.push({
          ...baseFields(sentence),
          type: "descriptive",
          prompt: `Explain in your own words what ${def.subject} ${verbForSubject(def.subject)}, based on your material.`,
          options: [],
          correctOptionIndex: null,
        });
        usedSentences.add(sentence.text);
      }

      // Descriptive type B: summarise a substantial sentence.
      for (const sentence of sentences) {
        if (usedSentences.has(sentence.text)) continue;
        if (sentence.text.length < 80 || sentence.text.length > 320) continue;
        descriptive.push({
          ...baseFields(sentence),
          type: "descriptive",
          prompt: `Explain the main idea of this sentence from your material, in your own words: “${sentence.text}”`,
          options: [],
          correctOptionIndex: null,
        });
        usedSentences.add(sentence.text);
      }

      // Interleave types so round-robin draws a mix first.
      const merged: DraftQuestion[] = [];
      const maxLen = Math.max(mcq.length, descriptive.length);
      for (let k = 0; k < maxLen; k += 1) {
        if (mcq[k]) merged.push(mcq[k]);
        if (descriptive[k]) merged.push(descriptive[k]);
      }
      if (merged.length === 0) {
        skippedTopicTitles.push(topic.title);
      } else {
        queues.set(topic.id, merged);
      }
    }

    const drafts: DraftQuestion[] = [];
    let progressed = true;
    while (drafts.length < targetCount && progressed) {
      progressed = false;
      for (const topic of selected) {
        if (drafts.length >= targetCount) break;
        const queue = queues.get(topic.id);
        const next = queue?.shift();
        if (next) {
          drafts.push(next);
          progressed = true;
        }
      }
    }

    return {
      questions: drafts.map((draft, index) => ({ ...draft, id: `q${index + 1}` })),
      skippedTopicTitles,
    };
  }
}

export const questionGenerator: QuestionGenerator = new DeterministicQuestionGenerator();
