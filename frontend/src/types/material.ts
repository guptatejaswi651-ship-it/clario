export type MaterialInputMode = "pdf" | "text-file" | "paste";

export interface MaterialPage {
  pageNumber: number;
  text: string;
}

export interface ExtractedMaterial {
  title: string;
  sourceName: string;
  inputMode: MaterialInputMode;
  pages: MaterialPage[];
  fullText: string;
  wordCount: number;
  charCount: number;
  extractedAt: string;
}

export interface ExtractedTopic {
  id: string;
  title: string;
  excerpt: string;
  pageNumber: number | null;
  pageEnd: number | null;
  /** How the title was found, kept for transparency/debugging. */
  source: "heading" | "numbered-heading" | "markdown-heading" | "fallback-section";
  confidence: "high" | "medium" | "low";
}

export interface TopicExtractionResult {
  topics: ExtractedTopic[];
  /** True when no reliable headings were found and topics were split heuristically. */
  unreliable: boolean;
  message: string;
  /** Total topics detected before any display cap was applied. */
  totalDetected: number;
  /** True when topics were cut down to the display cap. */
  truncated: boolean;
  /** True when headings were found but long heading-less stretches may hide missed topics. */
  partialCoverage: boolean;
}

export interface StudyContext {
  classLevel: string;
  subject: string;
}

export interface StoredMaterial {
  version: 1;
  material: ExtractedMaterial;
  topics: ExtractedTopic[];
  selectedTopicIds: string[];
  studyContext: StudyContext | null;
  savedAt: string;
}

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;
export const MAX_PASTED_CHARS = 200_000;
/** Versioned localStorage key; bump version on shape changes. */
export const STORAGE_KEY = "clario.material.v1";
/**
 * Cap on the actual serialized JSON payload kept in localStorage
 * (~2.5M chars ≈ 5 MB UTF-16), safely under typical per-origin quotas.
 */
export const MAX_STORED_SERIALIZED_CHARS = 2_500_000;
