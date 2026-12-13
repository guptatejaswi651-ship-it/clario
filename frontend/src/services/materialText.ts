import {
  MAX_PDF_BYTES,
  MAX_PASTED_CHARS,
  MAX_TEXT_BYTES,
  type ExtractedMaterial,
  type MaterialPage,
} from "../types/material";

export class MaterialExtractionError extends Error {}

export type ExtractionProgress = (currentPage: number, totalPages: number) => void;

function cleanLine(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(cleanLine)
    .filter((line, index, lines) => line !== "" || (index > 0 && lines[index - 1] !== ""))
    .join("\n")
    .trim();
}

function countWords(text: string): number {
  return text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
}

function baseTitle(sourceName: string): string {
  const withoutExt = sourceName.replace(/\.[^.]+$/, "").trim();
  return withoutExt === "" ? sourceName : withoutExt;
}

function toMaterial(
  title: string,
  sourceName: string,
  inputMode: ExtractedMaterial["inputMode"],
  pages: MaterialPage[],
): ExtractedMaterial {
  const cleanPages = pages.map((page) => ({
    pageNumber: page.pageNumber,
    text: normalizeText(page.text),
  }));
  const fullText = cleanPages
    .map((page) => `--- Page ${page.pageNumber} ---\n${page.text}`)
    .join("\n\n");
  return {
    title,
    sourceName,
    inputMode,
    pages: cleanPages,
    fullText,
    wordCount: countWords(fullText.replace(/--- Page \d+ ---/g, "")),
    charCount: fullText.length,
    extractedAt: new Date().toISOString(),
  };
}

const TEXT_EXTENSIONS = [".txt", ".md", ".markdown"];
const TEXT_MIME_TYPES = new Set(["text/plain", "text/markdown"]);

function formatMegabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function isTextFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext)) || TEXT_MIME_TYPES.has(file.type);
}

export async function extractFromTextFile(file: File): Promise<ExtractedMaterial> {
  if (!isTextFile(file)) {
    throw new MaterialExtractionError(
      "That file type is not supported here. Upload a .txt or .md file, a PDF, or paste your text.",
    );
  }
  if (file.size > MAX_TEXT_BYTES) {
    throw new MaterialExtractionError(
      `That text file is ${formatMegabytes(file.size)} MB. The limit is 2 MB — split it into smaller parts or paste the relevant section.`,
    );
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new MaterialExtractionError("Could not read that file. It may be corrupted — try another copy.");
  }
  if (text.trim() === "") {
    throw new MaterialExtractionError("That file is empty. Add your study material and try again.");
  }
  return toMaterial(baseTitle(file.name), file.name, "text-file", [{ pageNumber: 1, text }]);
}

export function extractFromPaste(pasted: string): ExtractedMaterial {
  if (pasted.trim() === "") {
    throw new MaterialExtractionError("Paste some study material first — the box above is empty.");
  }
  if (pasted.length > MAX_PASTED_CHARS) {
    throw new MaterialExtractionError(
      `That paste is too long (${pasted.length.toLocaleString()} characters; limit ${MAX_PASTED_CHARS.toLocaleString()}). Paste one chapter or section at a time.`,
    );
  }
  const firstLine = pasted.split("\n").map((l) => l.trim()).find((l) => l !== "") ?? "Pasted material";
  const title = firstLine.length > 60 ? `${firstLine.slice(0, 57)}…` : firstLine;
  return toMaterial(title, "Pasted text", "paste", [{ pageNumber: 1, text: pasted }]);
}

export async function extractFromPdf(
  file: File,
  onProgress?: ExtractionProgress,
): Promise<ExtractedMaterial> {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    throw new MaterialExtractionError("That doesn't look like a PDF. Choose a PDF file, or use the text/paste options.");
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new MaterialExtractionError(
      `That PDF is ${formatMegabytes(file.size)} MB. The limit is 10 MB — try a smaller file or a single chapter.`,
    );
  }
  if (file.size === 0) {
    throw new MaterialExtractionError("That PDF is empty (0 bytes). Choose another file.");
  }

  let pdfjs: typeof import("pdfjs-dist");
  let workerUrl: string;
  try {
    pdfjs = await import("pdfjs-dist");
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    workerUrl = worker.default;
  } catch {
    throw new MaterialExtractionError("The PDF reader could not start in this browser. Try the text or paste option instead.");
  }
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  let pages: MaterialPage[];
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    loadingTask = pdfjs.getDocument({ data });
    const doc = await loadingTask.promise;
    pages = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      onProgress?.(pageNum, doc.numPages);
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        text += item.str;
        if (item.hasEOL) text += "\n";
        else if (item.str !== "" && !item.str.endsWith(" ")) text += " ";
      }
      pages.push({ pageNumber: pageNum, text });
      page.cleanup();
    }
  } catch {
    throw new MaterialExtractionError(
      "Could not read that PDF — it may be corrupted, password-protected, or not a real PDF. Try another copy.",
    );
  } finally {
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // Document already released or never fully loaded — nothing to clean up.
      }
    }
  }

  const totalChars = pages.reduce((sum, p) => sum + p.text.trim().length, 0);
  if (totalChars === 0) {
    throw new MaterialExtractionError(
      "No readable text was found in that PDF. It may be scanned pages or photos of text, which Clario can't read yet — upload a text-based PDF, a .txt/.md file, or paste the text instead.",
    );
  }

  return toMaterial(baseTitle(file.name), file.name, "pdf", pages);
}
