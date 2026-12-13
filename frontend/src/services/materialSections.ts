import type { ExtractedMaterial, ExtractedTopic } from "../types/material";

/**
 * Shared material-section helpers: document indexing, heading-anchored
 * section slicing, sentence splitting, and definition parsing. Used by
 * the diagnostic generator and the tutor context builder so both ground
 * their output in exactly the same section boundaries and page offsets.
 */

const NON_TERM_WORDS = new Set([
  "the", "this", "that", "these", "those", "there", "here", "however",
  "figure", "table", "chapter", "section", "page", "example", "note",
  "introduction", "summary", "exercise", "question", "answer", "first",
  "second", "third", "finally", "also", "thus", "hence", "therefore",
]);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function wordList(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export interface DocIndex {
  text: string;
  pageStarts: number[];
  pages: ExtractedMaterial["pages"];
}

export function buildDocIndex(material: ExtractedMaterial): DocIndex {
  const pageStarts: number[] = [];
  let offset = 0;
  for (const page of material.pages) {
    pageStarts.push(offset);
    offset += page.text.length + 1;
  }
  return { text: material.pages.map((p) => p.text).join("\n"), pageStarts, pages: material.pages };
}

export function pageOfOffset(doc: DocIndex, offset: number): number | null {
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

export interface Section {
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
export function sliceSections(doc: DocIndex, topics: ExtractedTopic[]): Map<string, Section> {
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

export interface Sentence {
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
export function stripLeadingHeading(section: Section): { text: string; startOffset: number } {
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

export function splitSentences(text: string, baseOffset: number): Sentence[] {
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

export function capitalizedTermsIn(sentence: string): string[] {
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

export interface Definition {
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

export function verbForSubject(subject: string): string {
  const words = wordList(subject.replace(/[.,;:]+$/, ""));
  const last = (words[words.length - 1] ?? "").toLowerCase();
  const irregularPlurals = new Set(["children", "people", "men", "women", "teeth", "feet"]);
  if (irregularPlurals.has(last)) return "are";
  if (/s$/.test(last) && !/(ss|us|is)$/.test(last) && last.length > 2) return "are";
  return "is";
}

export function parseDefinition(sentence: Sentence): Definition | null {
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

