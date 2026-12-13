import type { ExtractedMaterial, ExtractedTopic } from "../types/material";
import type {
  DiagnosticGenerationInput,
  DiagnosticGenerationResult,
  DiagnosticQuestion,
} from "../types/diagnostic";

/**
 * Replaceable question-generation boundary. A future AI implementation can
 * implement this same interface without changing callers.
 */
export interface QuestionGenerator {
  generate(input: DiagnosticGenerationInput): DiagnosticGenerationResult;
}

const DEFAULT_TARGET_COUNT = 5;

const NON_TERM_WORDS = new Set([
  "the", "this", "that", "these", "those", "there", "here", "however",
  "figure", "table", "chapter", "section", "page", "example", "note",
  "introduction", "summary", "exercise", "question", "answer", "first",
  "second", "third", "finally", "also", "thus", "hence", "therefore",
]);

function hashString(text: string): number {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordList(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

interface DocIndex {
  text: string;
  pageStarts: number[];
  pages: ExtractedMaterial["pages"];
}

function buildDocIndex(material: ExtractedMaterial): DocIndex {
  const pageStarts: number[] = [];
  let offset = 0;
  for (const page of material.pages) {
    pageStarts.push(offset);
    offset += page.text.length + 1;
  }
  return { text: material.pages.map((p) => p.text).join("\n"), pageStarts, pages: material.pages };
}

function pageOfOffset(doc: DocIndex, offset: number): number | null {
  if (doc.pages.length === 0) return null;
  let pageIndex = 0;
  for (let i = 0; i < doc.pageStarts.length; i += 1) {
    if (doc.pageStarts[i] <= offset) pageIndex = i;
    else break;
  }
  return doc.pages[pageIndex].pageNumber;
}

/**
 * Locate a topic heading in the joined document text. Matches are anchored
 * to the topic's own page so table-of-contents entries on earlier pages do
 * not become false boundaries. Returns -1 when not found.
 */
function findHeadingOffset(doc: DocIndex, topic: ExtractedTopic, fromOffset: number): number {
  const searchable = topic.title
    .replace(/\s*\(\d+\)$/, "")
    .replace(/…$/, "")
    .trim();
  if (searchable === "") return -1;
  const pattern = new RegExp(searchable.split(/\s+/).map(escapeRegExp).join("\\s+"), "gi");
  pattern.lastIndex = fromOffset;
  let firstAnywhere = -1;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(doc.text)) !== null) {
    if (firstAnywhere === -1) firstAnywhere = match.index;
    if (topic.pageNumber === null || pageOfOffset(doc, match.index) === topic.pageNumber) {
      return match.index;
    }
    if (match.index > doc.text.length) break;
  }
  return firstAnywhere;
}

interface Section {
  topic: ExtractedTopic;
  text: string;
  startOffset: number;
  endOffset: number;
}

/**
 * Slice each topic's section heading-to-heading. This never includes the
 * next topic's heading or body, unlike a naive page-range slice (the stored
 * `pageEnd` is the next heading's page, whose earlier lines do belong to
 * this section but whose heading and following lines do not).
 */
function sliceSections(doc: DocIndex, topics: ExtractedTopic[]): Map<string, Section> {
  const positions: number[] = [];
  let cursor = 0;
  for (const topic of topics) {
    const found = findHeadingOffset(doc, topic, cursor);
    positions.push(found);
    if (found >= 0) cursor = found + 1;
  }
  const resolved = positions.map((pos, i) => {
    if (pos >= 0) return pos;
    const topic = topics[i];
    const pageIdx = topic.pageNumber === null ? -1 : doc.pageStarts.findIndex((_, idx) => doc.pages[idx].pageNumber === topic.pageNumber);
    return pageIdx >= 0 ? doc.pageStarts[pageIdx] : 0;
  });
  const sections = new Map<string, Section>();
  for (let i = 0; i < topics.length; i += 1) {
    const start = resolved[i];
    const end = i + 1 < resolved.length ? resolved[i + 1] : doc.text.length;
    const safeEnd = Math.max(start, end);
    sections.set(topics[i].id, {
      topic: topics[i],
      text: doc.text.slice(start, safeEnd),
      startOffset: start,
      endOffset: safeEnd,
    });
  }
  return sections;
}

interface Sentence {
  text: string;
  /** Offset in joined-document coordinates. */
  offset: number;
}

/**
 * Remove the topic's own heading line(s) from the start of a section slice
 * so they do not merge into the first body sentence. A leading line is only
 * dropped when its words are a prefix of the topic title (covers wrapped
 * two-line headings); fallback-section topics keep their first content line
 * because it is longer than the truncated title.
 */
function stripLeadingHeading(section: Section): { text: string; startOffset: number } {
  const titleWords = section.topic.title
    .replace(/\s*\(\d+\)$/, "")
    .replace(/…$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (titleWords.length === 0) return { text: section.text, startOffset: section.startOffset };

  const lines = section.text.split("\n");
  let consumedWords: string[] = [];
  let consumedLines = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "") {
      consumedLines += 1;
      continue;
    }
    const lineWords = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const candidate = [...consumedWords, ...lineWords];
    const isPrefix =
      candidate.length <= titleWords.length &&
      candidate.every((word, idx) => word === titleWords[idx]);
    if (!isPrefix) break;
    consumedWords = candidate;
    consumedLines += 1;
    if (consumedWords.length === titleWords.length) break;
  }
  if (consumedLines === 0) return { text: section.text, startOffset: section.startOffset };

  let droppedChars = 0;
  for (let k = 0; k < consumedLines; k += 1) {
    droppedChars += lines[k].length + 1;
  }
  return {
    text: section.text.slice(droppedChars),
    startOffset: section.startOffset + droppedChars,
  };
}

/**
 * Blank out Markdown heading lines (same length, so offsets are preserved).
 * Without this, a sentence like "…sentence.\n\n## Next heading\nNext sentence."
 * would absorb the heading (and the following sentence) into one sentence,
 * because `#` is not a sentence boundary.
 */
function blankMarkdownHeadings(text: string): string {
  return text.replace(/^[ \t]*#.*$/gm, (match) => " ".repeat(match.length));
}

function splitSentences(text: string, baseOffset: number): Sentence[] {
  const source = blankMarkdownHeadings(text);
  const sentences: Sentence[] = [];
  let start = 0;
  const push = (from: number, to: number) => {
    const raw = source.slice(from, to);
    const trimmed = raw.trim();
    if (trimmed.length < 25) return;
    const leading = raw.length - raw.trimStart().length;
    sentences.push({ text: trimmed, offset: baseOffset + from + leading });
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    const nextCh = source[i + 1] ?? "";
    if (nextCh !== "" && !/\s/.test(nextCh)) continue; // decimals, abbreviations, URLs
    let j = i + 1;
    while (j < source.length && /\s/.test(source[j])) j += 1;
    const after = source[j] ?? "";
    const isBoundary = i === source.length - 1 || j >= source.length || /[A-Z0-9"“(]/.test(after);
    if (!isBoundary) continue;
    push(start, i + 1);
    start = i + 1;
  }
  if (start < source.length) push(start, source.length);
  return sentences;
}

const CAPITALIZED_TERM = /[A-Z][a-z]{2,}(?:\s+(?:of|the|and)\s+[A-Z][a-z]{2,})?(?:\s+[A-Z][a-z]{2,})?/g;
const NUMBER_TERM = /\d[\d,]*(?:\.\d+)?\s*(?:%|km|cm|mm|kg|g|ml|L|K|°C|metres|meters|years?|pages?)?/g;

function capitalizedTermsIn(sentence: string): string[] {
  const terms: string[] = [];
  for (const match of sentence.matchAll(CAPITALIZED_TERM)) {
    if (match.index === 0) continue; // sentence-initial words are ambiguous
    const term = match[0].trim();
    const words = wordList(term);
    while (words.length > 1 && ["of", "the", "and"].includes(words[words.length - 1].toLowerCase())) {
      words.pop();
    }
    const cleaned = words.join(" ");
    if (cleaned.length < 4) continue;
    if (words.every((w) => NON_TERM_WORDS.has(w.toLowerCase()))) continue;
    if (!terms.includes(cleaned)) terms.push(cleaned);
  }
  return terms;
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

interface Definition {
  subject: string;
  predicate: string;
  sentence: Sentence;
}

const SUBJECT_BAD_ENDINGS = new Set([
  "and", "or", "but", "so", "to", "than", "of", "the", "a", "an", "in",
  "on", "for", "with", "by", "from", "as", "at", "into", "over", "under",
  "through", "during", "while", "when", "if", "because",
]);

const SUBJECT_VERB_WORDS = new Set([
  "has", "have", "had", "makes", "make", "made", "occurs", "occur",
  "occurred", "happens", "happen", "happened", "involves", "involve",
  "involved", "includes", "include", "included", "consists", "consist",
  "refers", "refer", "referred", "means", "mean", "meant", "describes",
  "describe", "described", "carries", "carry", "carried", "moves", "move",
  "moved", "travels", "travel", "travelled", "traveled", "contains",
  "contain", "contained", "produces", "produce", "produced", "uses",
  "use", "used", "forms", "form", "formed", "gives", "give", "given",
  "shows", "show", "shown", "becomes", "become", "became", "grows",
  "grow", "grew", "takes", "take", "taken", "goes", "go", "gone",
  "comes", "come", "causes", "cause", "caused", "can", "could", "will",
  "would", "shall", "should", "may", "might", "must", "being", "been",
  "transfers", "transfer", "transferred", "changes", "change", "changed",
]);

function verbForSubject(subject: string): string {
  const words = wordList(subject.replace(/[.,;:]+$/, ""));
  const last = (words[words.length - 1] ?? "").toLowerCase();
  const irregularPlurals = new Set(["children", "people", "men", "women", "teeth", "feet"]);
  if (irregularPlurals.has(last)) return "are";
  if (/s$/.test(last) && !/(ss|us|is)$/.test(last) && last.length > 2) return "are";
  return "is";
}

function parseDefinition(sentence: Sentence): Definition | null {
  const match = sentence.text.match(/^(.{3,70}?)\s+(?:is|are|was|were)\s+(.+)$/);
  if (!match || !sentence.text.endsWith(".")) return null;
  const subject = match[1].trim();
  const predicate = match[2].trim();
  const subjectWords = wordList(subject);
  if (subjectWords.length > 6) return null;
  if (subject.length > 50) return null;
  if (!/^[A-Z"“'(]/.test(subject)) return null;
  if (/[,;:]/.test(subject)) return null;
  const lastWord = (subjectWords[subjectWords.length - 1] ?? "")
    .toLowerCase()
    .replace(/[^a-z'-]/g, "");
  if (SUBJECT_BAD_ENDINGS.has(lastWord)) return null;
  if (
    subjectWords.some((w) =>
      SUBJECT_VERB_WORDS.has(w.toLowerCase().replace(/[^a-z'-]/g, "")),
    )
  ) {
    return null;
  }
  const predicateFirst = (wordList(predicate)[0] ?? "")
    .toLowerCase()
    .replace(/[^a-z'-]/g, "");
  if (["and", "or", "but", "so", "then", "because", "while", "when", "if"].includes(predicateFirst)) {
    return null;
  }
  if (predicate.length < 15 || predicate.length > 220) return null;
  return { subject, predicate, sentence };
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
