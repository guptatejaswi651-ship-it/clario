import type {
  ExtractedMaterial,
  ExtractedTopic,
  TopicExtractionResult,
} from "../types/material";

/**
 * Replaceable topic-extraction boundary. A future AI implementation can
 * implement this same interface without changing callers.
 */
export interface TopicExtractor {
  extract(material: ExtractedMaterial): TopicExtractionResult;
}

interface LineEntry {
  text: string;
  pageNumber: number | null;
}

interface HeadingMatch {
  title: string;
  source: ExtractedTopic["source"];
  score: number;
}

interface FoundHeading {
  index: number;
  bodyStart: number;
  title: string;
  source: ExtractedTopic["source"];
  score: number;
  pageNumber: number | null;
}

const EXCLUDED_TITLES = new Set([
  "contents",
  "table of contents",
  "index",
  "references",
  "bibliography",
  "page",
]);

const MAX_DISPLAYED_TOPICS = 60;
/** Sections longer than this without a detected heading may hide missed topics. */
const LONG_SECTION_CHARS = 8000;

function cleanTitle(raw: string): string {
  return raw.replace(/[:#\s]+$/, "").replace(/\s+/g, " ").trim();
}

function slug(text: string, index: number): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${base || "topic"}-${index + 1}`;
}

function isAllCaps(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, "");
  return letters.length >= 4 && letters === letters.toUpperCase();
}

function titleCaseRatio(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  const titled = words.filter(
    (w) => /^[A-Z0-9]/.test(w) || ["of", "the", "and", "in", "on", "to", "a", "an"].includes(w.toLowerCase().replace(/[^a-z]/g, "")),
  ).length;
  return titled / words.length;
}

function wordList(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Heading-like enough for a numbered/chapter title (keeps decimal prose out). */
function looksLikeTitle(title: string): boolean {
  const words = wordList(title);
  if (words.length === 0 || words.length > 10) return false;
  return isAllCaps(title) || titleCaseRatio(title) >= 0.6 || words.length <= 3;
}

function headingMatch(
  line: string,
  prev: string,
  next: string,
): HeadingMatch | null {
  const text = line.trim();
  if (text.length < 3 || text.length > 95) return null;
  if (/^[-•*]\s/.test(text)) return null;
  if (/https?:|www\./i.test(text)) return null;
  // Table-of-contents entries usually end in dot leaders + a page number.
  if (/\.{3,}\s*\d*\s*$/.test(text)) return null;
  if (/\s\d{1,4}$/.test(text) && /\.{2,}/.test(text)) return null;

  const markdown = text.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
  if (markdown) {
    return { title: cleanTitle(markdown[1]), source: "markdown-heading", score: 8 };
  }

  const chapter = text.match(/^chapter\s+(?:\d+|[ivx]+)\s*[:.-]?\s*(.{3,80})$/i);
  if (chapter && !text.endsWith(".") && looksLikeTitle(chapter[1])) {
    return { title: cleanTitle(text), source: "numbered-heading", score: 7 };
  }

  const numbered = text.match(/^\d+(?:\.\d+){0,3}\.?\s+([A-Za-z][A-Za-z0-9 ,&'/()-]{2,79})$/);
  if (numbered && !text.endsWith(".") && looksLikeTitle(numbered[1])) {
    return { title: cleanTitle(numbered[1]), source: "numbered-heading", score: 7 };
  }

  // Heuristic heading detection.
  const words = wordList(text);
  if (words.length > 12) return null;
  if (text.endsWith(".")) return null;
  const isQuestion = text.endsWith("?");
  if (isAllCaps(text) === false && titleCaseRatio(text) < 0.5 && words.length > 1 && !isQuestion) {
    return null;
  }
  // Lowercase questions still need to look like questions, not stray sentences.
  if (
    isQuestion &&
    titleCaseRatio(text) < 0.34 &&
    !/^(what|how|why|when|where|which|can|is|are|do|does)\b/i.test(text)
  ) {
    return null;
  }

  let score = 0;
  if (isAllCaps(text)) score += 3;
  if (titleCaseRatio(text) >= 0.6) score += 2;
  else if (words.length === 1 && /^[A-Z]/.test(text)) score += 1;
  if (text.endsWith(":")) score += 1;
  if (isQuestion) score += 1;
  if (prev === "" || prev === "__START__") score += 1;
  else if (/[.!?]$/.test(prev)) score += 1;
  if (next === "") score += 1;
  if (next.length > 80) score += 2;
  else if (next.length > 50) score += 1;
  // A short line in the middle of a running paragraph is not a heading.
  if (prev.length > 80 && !/[.!?]$/.test(prev)) score -= 3;

  if (score < 4) return null;
  return { title: cleanTitle(text), source: "heading", score };
}

/**
 * Detect a heading wrapped across two lines, e.g. PDF text where a long
 * title breaks mid-way: "Photosynthesis and" / "Cellular Respiration…".
 */
function wrappedHeadingAt(lines: LineEntry[], index: number): string | null {
  const first = lines[index].text;
  const secondEntry = lines[index + 1];
  if (!secondEntry || secondEntry.text === "") return null;
  const second = secondEntry.text;

  if (first.length < 3 || first.length > 70 || second.length < 3 || second.length > 80) {
    return null;
  }
  if (first.endsWith(".") || first.endsWith("?") || second.endsWith(".")) return null;
  if (/^#{1,6}\s/.test(first) || /^\d/.test(first)) return null;

  const firstWords = wordList(first);
  const secondWords = wordList(second);
  if (firstWords.length + secondWords.length > 14) return null;

  const endsWithConnector = /(and|or|of|the|in|on|to|for|with|its|a|an|&|-|—|\/)$/i.test(first);
  const firstHeadingish =
    isAllCaps(first) || (titleCaseRatio(first) >= 0.6 && firstWords.length <= 4);
  if (!endsWithConnector && !firstHeadingish) return null;

  const secondHeadingish =
    isAllCaps(second) || titleCaseRatio(second) >= 0.5 || secondWords.length <= 3;
  if (!secondHeadingish) return null;

  // What follows the pair should look like body text (or nothing), not
  // another short heading-like line.
  const after = lines.slice(index + 2).find((l) => l.text !== "")?.text ?? "";
  if (after !== "" && after.length <= 50) return null;

  return cleanTitle(`${first} ${second}`);
}

function truncateAtSentence(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  if (sentenceEnd > max * 0.5) return cut.slice(0, sentenceEnd + 1);
  const wordEnd = cut.lastIndexOf(" ");
  return `${(wordEnd > 0 ? cut.slice(0, wordEnd) : cut).trim()}…`;
}

function repeatedHeaderFooter(linesByPage: LineEntry[][]): Set<string> {
  const repeated = new Set<string>();
  if (linesByPage.length <= 3) return repeated;
  const counts = new Map<string, number>();
  for (const pageLines of linesByPage) {
    const nonEmpty = pageLines.map((l) => l.text).filter((t) => t !== "");
    for (const candidate of [nonEmpty[0], nonEmpty[nonEmpty.length - 1]]) {
      if (candidate) counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
    }
  }
  for (const [text, count] of counts) {
    if (count >= 3 && count >= linesByPage.length * 0.3) repeated.add(text);
  }
  return repeated;
}

const COVERAGE_CAVEAT =
  "Clario may have missed topics inside longer sections without detected headings. Check the excerpts below, and if a topic you expected is missing, try splitting very large files into smaller parts.";

export class DeterministicTopicExtractor implements TopicExtractor {
  extract(material: ExtractedMaterial): TopicExtractionResult {
    const linesByPage: LineEntry[][] = material.pages.map((page) =>
      page.text.split("\n").map((text) => ({ text: text.trim(), pageNumber: page.pageNumber })),
    );
    const repeated = repeatedHeaderFooter(linesByPage);

    const lines: LineEntry[] = [];
    for (const entry of linesByPage.flat()) {
      if (entry.text !== "" && repeated.has(entry.text)) continue;
      lines.push(entry);
    }

    const headings: FoundHeading[] = [];
    const titleCounts = new Map<string, number>();
    let i = 0;
    while (i < lines.length) {
      const text = lines[i].text;
      if (text === "") {
        i += 1;
        continue;
      }
      const prev = i === 0 ? "__START__" : lines[i - 1].text;
      const next = lines.slice(i + 1).find((l) => l.text !== "")?.text ?? "";
      const wrapped = wrappedHeadingAt(lines, i);
      const match: HeadingMatch | null = wrapped
        ? { title: wrapped, source: "heading", score: 6 }
        : headingMatch(text, prev, next);
      const consumed = wrapped ? 2 : 1;

      if (match) {
        const key = match.title.toLowerCase();
        if (key.length >= 3 && !EXCLUDED_TITLES.has(key)) {
          // Keep repeated titles as separate topics with distinguishable labels.
          const count = (titleCounts.get(key) ?? 0) + 1;
          titleCounts.set(key, count);
          headings.push({
            index: i,
            bodyStart: i + consumed,
            title: count > 1 ? `${match.title} (${count})` : match.title,
            source: match.source,
            score: match.score,
            pageNumber: lines[i].pageNumber,
          });
        }
        i += consumed;
      } else {
        i += 1;
      }
    }

    if (headings.length >= 2) {
      const totalDetected = headings.length;
      const truncated = totalDetected > MAX_DISPLAYED_TOPICS;
      const sectionChars = (from: number, to: number) =>
        lines.slice(from, to).reduce((sum, l) => sum + l.text.length + 1, 0);
      const prefixChars = sectionChars(0, headings[0].index);
      const longestSection = Math.max(
        ...headings.map((heading, position) =>
          sectionChars(
            heading.bodyStart,
            position + 1 < headings.length ? headings[position + 1].index : lines.length,
          ),
        ),
      );
      const partialCoverage =
        prefixChars > LONG_SECTION_CHARS || longestSection > LONG_SECTION_CHARS;

      const topics: ExtractedTopic[] = headings.slice(0, MAX_DISPLAYED_TOPICS).map((heading, position) => {
        const endIndex =
          position + 1 < headings.length ? headings[position + 1].index : lines.length;
        const body = lines
          .slice(heading.bodyStart, endIndex)
          .map((l) => l.text)
          .filter((t) => t !== "")
          .join(" ");
        const nextHeading = headings[position + 1];
        const confidence: ExtractedTopic["confidence"] =
          heading.score >= 7 ? "high" : heading.score >= 5 ? "medium" : "low";
        return {
          id: slug(heading.title, position),
          title: heading.title,
          excerpt: truncateAtSentence(body, 280),
          pageNumber: heading.pageNumber,
          pageEnd: nextHeading ? nextHeading.pageNumber : heading.pageNumber,
          source: heading.source,
          confidence,
        };
      }).filter((topic) => topic.title !== "");

      const baseMessage = truncated
        ? `Found ${totalDetected} topics from the headings in your material. Clario is showing the first ${MAX_DISPLAYED_TOPICS} — the remaining ${totalDetected - MAX_DISPLAYED_TOPICS} are not listed here.`
        : `Found ${topics.length} topic${topics.length === 1 ? "" : "s"} from the headings in your material. Review the excerpts and select the ones you want to study.`;
      return {
        topics,
        unreliable: false,
        message: partialCoverage ? `${baseMessage} ${COVERAGE_CAVEAT}` : baseMessage,
        totalDetected,
        truncated,
        partialCoverage,
      };
    }

    // Fallback: no reliable headings — split the text into readable sections
    // and say so plainly instead of pretending these are real headings.
    const fallback: ExtractedTopic[] = [];
    let buffer: LineEntry[] = [];
    let bufferChars = 0;
    const flush = () => {
      if (buffer.length === 0) return;
      const body = buffer.map((l) => l.text).join(" ");
      const firstLine = buffer[0].text;
      const words = wordList(firstLine);
      const titleWords = words.slice(0, 7).join(" ");
      fallback.push({
        id: slug(titleWords || "section", fallback.length),
        title: words.length > 7 ? `${titleWords}…` : titleWords,
        excerpt: truncateAtSentence(body, 280),
        pageNumber: buffer[0].pageNumber,
        pageEnd: buffer[buffer.length - 1].pageNumber,
        source: "fallback-section",
        confidence: "low",
      });
      buffer = [];
      bufferChars = 0;
    };
    for (const entry of lines) {
      if (entry.text === "") continue;
      buffer.push(entry);
      bufferChars += entry.text.length + 1;
      if (bufferChars >= 700) flush();
    }
    flush();

    if (fallback.length === 0) {
      return {
        topics: [],
        unreliable: true,
        message: "No readable text was found, so no topics could be extracted. Check the material and try again.",
        totalDetected: 0,
        truncated: false,
        partialCoverage: true,
      };
    }
    const shown = Math.min(fallback.length, MAX_DISPLAYED_TOPICS);
    const fallbackTruncated = fallback.length > MAX_DISPLAYED_TOPICS;
    return {
      topics: fallback.slice(0, MAX_DISPLAYED_TOPICS),
      unreliable: true,
      message:
        `We couldn't reliably detect headings in this material, so Clario split it into ${shown} rough section${shown === 1 ? "" : "s"} by length` +
        `${fallbackTruncated ? ` (showing the first ${MAX_DISPLAYED_TOPICS} of ${fallback.length})` : ""}. ` +
        "These are rough sections, not confirmed topic headings — please check the excerpts and adjust your selection.",
      totalDetected: fallback.length,
      truncated: fallbackTruncated,
      partialCoverage: true,
    };
  }
}

export const topicExtractor: TopicExtractor = new DeterministicTopicExtractor();
