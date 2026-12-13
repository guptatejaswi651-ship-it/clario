import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import {
  ArrowRight,
  BookOpen,
  Check,
  ClipboardPaste,
  FileText,
  LoaderCircle,
  RotateCcw,
  Type,
  Upload,
} from "lucide-react";
import { useMaterial } from "../hooks/useMaterial";
import {
  extractFromPdf,
  extractFromPaste,
  extractFromTextFile,
  MaterialExtractionError,
} from "../services/materialText";
import { topicExtractor } from "../services/topicExtractor";
import {
  MAX_PASTED_CHARS,
  type MaterialInputMode,
  type TopicExtractionResult,
} from "../types/material";

const CYCLE = [
  {
    title: "Upload",
    body: "Add your study material — notes, textbook pages or past-paper questions.",
  },
  {
    title: "Diagnose",
    body: "Clario checks what you genuinely understand and finds the gaps.",
  },
  {
    title: "Learn",
    body: "Concepts are explained simply, using your own material and examples.",
  },
  {
    title: "Practise",
    body: "Adaptive questions test your reasoning and correct misconceptions.",
  },
  {
    title: "Reassess",
    body: "Each topic is rechecked until you can explain and apply it yourself.",
  },
  {
    title: "Track progress",
    body: "See which concepts are secure and which need another pass.",
  },
];

const SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "English",
  "Social Science",
];

const MODES: { id: MaterialInputMode; label: string; hint: string }[] = [
  { id: "pdf", label: "Upload PDF", hint: "Text-based PDF, up to 10 MB" },
  { id: "text-file", label: "Upload text", hint: ".txt or .md file" },
  { id: "paste", label: "Paste text", hint: "Copy notes or a chapter here" },
];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function restoredMessage(result: TopicExtractionResult | null, topicCount: number): string | null {
  if (result) return result.message;
  if (topicCount === 0) return null;
  return `Found ${topicCount} topic${topicCount === 1 ? "" : "s"} in your saved material. Review the excerpts and select the ones you want to study.`;
}

function GetStartedPage() {
  const location = useLocation();
  const {
    material,
    topics,
    selectedTopicIds,
    studyContext,
    storageWarning,
    setMaterial,
    setStudyContext,
    toggleTopic,
    selectAllTopics,
    selectNoTopics,
    clearMaterial,
  } = useMaterial();

  const [classLevel, setClassLevel] = useState(studyContext?.classLevel ?? "10");
  const [subject, setSubject] = useState(studyContext?.subject ?? SUBJECTS[0]);
  const [mode, setMode] = useState<MaterialInputMode>("pdf");
  const [pastedText, setPastedText] = useState("");
  const [selectedFile, setSelectedFile] = useState<{ name: string; size: number } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<TopicExtractionResult | null>(null);
  const [showContinueSummary, setShowContinueSummary] = useState(false);
  const topicsRef = useRef<HTMLElement>(null);
  const pendingScrollRef = useRef(false);

  useEffect(() => {
    if (location.hash === "#how-it-works") {
      document
        .getElementById("how-it-works")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash]);

  // Scroll to the topics only after they have rendered (the section does
  // not exist in the DOM yet on the first extraction).
  useEffect(() => {
    if (pendingScrollRef.current && material && topics.length > 0) {
      pendingScrollRef.current = false;
      topicsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [material, topics]);

  const unreliable = extraction
    ? extraction.unreliable
    : topics.some((t) => t.source === "fallback-section");
  const partialCoverage = extraction?.partialCoverage ?? false;
  // Only announce as an alert when a fresh extraction just failed to find
  // headings; restored information on page load uses a polite status.
  const messageRole = extraction && unreliable ? "alert" : "status";
  const message = restoredMessage(extraction, topics.length);
  const selectedTopics = topics.filter((t) => selectedTopicIds.includes(t.id));

  async function runExtraction(produce: () => Promise<Parameters<typeof setMaterial>[0]>) {
    setExtracting(true);
    setError(null);
    setShowContinueSummary(false);
    setProgress(null);
    try {
      const materialResult = await produce();
      const result = topicExtractor.extract(materialResult);
      if (result.topics.length === 0) {
        setExtraction(result);
        setError(result.message);
        return;
      }
      setExtraction(result);
      pendingScrollRef.current = true;
      setMaterial(materialResult, result.topics, { classLevel, subject });
    } catch (err) {
      setError(
        err instanceof MaterialExtractionError
          ? err.message
          : "Something went wrong while reading your material. Please try again.",
      );
    } finally {
      setExtracting(false);
      setProgress(null);
    }
  }

  function handleFile(file: File | null) {
    if (!file) {
      setSelectedFile(null);
      return;
    }
    setSelectedFile({ name: file.name, size: file.size });
    if (mode === "pdf") {
      void runExtraction(() =>
        extractFromPdf(file, (current, total) => setProgress({ current, total })),
      );
    } else {
      void runExtraction(() => extractFromTextFile(file));
    }
  }

  function handlePasteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runExtraction(async () => extractFromPaste(pastedText));
  }

  function handleModeChange(next: MaterialInputMode) {
    setMode(next);
    setError(null);
    setSelectedFile(null);
    setShowContinueSummary(false);
  }

  function handleStartOver() {
    clearMaterial();
    setExtraction(null);
    setError(null);
    setPastedText("");
    setSelectedFile(null);
    setShowContinueSummary(false);
  }

  function handleContextChange(nextClass: string, nextSubject: string) {
    setClassLevel(nextClass);
    setSubject(nextSubject);
    if (material) setStudyContext({ classLevel: nextClass, subject: nextSubject });
  }

  const progressPercent =
    progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="min-h-svh bg-white text-slate">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-6">
        <Link to="/" className="font-serif text-2xl font-semibold italic text-primary">
          Clario
        </Link>
        <Link
          to="/"
          className="rounded-full border border-slate/20 px-4 py-2 text-sm font-semibold hover:bg-primary-light"
        >
          Back to landing page
        </Link>
      </header>

      <main className="mx-auto w-full max-w-4xl px-6 pb-20">
        <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
          For Classes 9–12
        </p>
        <h1 className="mt-3 font-serif text-5xl font-medium italic">
          Understand more. Memorise less.
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate/70">
          Turn your own study material into a personalised tutor that checks
          whether you truly understand a concept — instead of simply
          memorising answers.
        </p>

        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="mt-14 scroll-mt-8"
        >
          <h2 id="how-it-works-heading" className="font-serif text-3xl italic">
            How Clario works
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2">
            {CYCLE.map((step, index) => (
              <li
                key={step.title}
                className="rounded-2xl border border-primary/20 bg-primary-light/50 p-5"
              >
                <p className="text-sm font-bold text-slate/60">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h3 className="mt-1 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 leading-relaxed text-slate/70">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="start-heading" className="mt-14">
          <h2 id="start-heading" className="font-serif text-3xl italic">
            Add your study material
          </h2>
          <p className="mt-2 max-w-2xl leading-relaxed text-slate/70">
            Clario reads the text on this device — your file is not uploaded
            to a server. We find the topics in your material and you choose
            which ones to study.
          </p>

          <div className="mt-6 space-y-5 rounded-3xl border border-slate/15 p-6 sm:p-8">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="class-level" className="font-semibold">
                  Class <span className="font-normal text-slate/60">(optional context)</span>
                </label>
                <select
                  id="class-level"
                  value={classLevel}
                  onChange={(event) => handleContextChange(event.target.value, subject)}
                  className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3"
                >
                  {["9", "10", "11", "12"].map((level) => (
                    <option key={level} value={level}>
                      Class {level}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="subject" className="font-semibold">
                  Subject <span className="font-normal text-slate/60">(optional context)</span>
                </label>
                <select
                  id="subject"
                  value={subject}
                  onChange={(event) => handleContextChange(classLevel, event.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3"
                >
                  {SUBJECTS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="font-semibold" id="material-mode-label">
                How do you want to add it?
              </p>
              <div
                role="group"
                aria-labelledby="material-mode-label"
                className="mt-2 grid gap-2 sm:grid-cols-3"
              >
                {MODES.map((option) => {
                  const Icon =
                    option.id === "pdf" ? Upload : option.id === "text-file" ? FileText : ClipboardPaste;
                  const active = mode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      disabled={extracting}
                      onClick={() => handleModeChange(option.id)}
                      className={`rounded-2xl border px-4 py-3 text-left transition ${
                        active
                          ? "border-primary bg-primary-light/70"
                          : "border-slate/20 bg-white hover:bg-primary-light/40"
                      } ${extracting ? "opacity-60" : ""}`}
                    >
                      <span className="flex items-center gap-2 font-semibold">
                        <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                        {option.label}
                      </span>
                      <span className="mt-1 block text-sm text-slate/65">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {mode !== "paste" ? (
              <div>
                <label htmlFor="study-material" className="font-semibold">
                  {mode === "pdf" ? "Choose a PDF" : "Choose a text file"}
                </label>
                <input
                  id="study-material"
                  type="file"
                  disabled={extracting}
                  accept={
                    mode === "pdf"
                      ? ".pdf,application/pdf"
                      : ".txt,.md,.markdown,text/plain,text/markdown"
                  }
                  onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
                  className="mt-2 w-full rounded-xl border border-dashed border-primary/50 bg-primary-light/40 px-4 py-4 disabled:opacity-60"
                />
                {selectedFile ? (
                  <p className="mt-2 text-sm text-slate/70">
                    Selected: {selectedFile.name} ({formatSize(selectedFile.size)})
                  </p>
                ) : null}
                {mode === "pdf" ? (
                  <p className="mt-2 flex items-start gap-2 text-sm text-slate/60">
                    <Type className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    Scanned or photo-only PDFs have no readable text — Clario will tell you if that happens.
                  </p>
                ) : null}
              </div>
            ) : (
              <form onSubmit={handlePasteSubmit}>
                <label htmlFor="pasted-material" className="font-semibold">
                  Paste your study material
                </label>
                <textarea
                  id="pasted-material"
                  value={pastedText}
                  disabled={extracting}
                  onChange={(event) => setPastedText(event.target.value)}
                  rows={10}
                  placeholder={"Paste a chapter, notes, or an article…\n\nHeadings on their own lines help Clario find topics."}
                  className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3 leading-relaxed disabled:opacity-60"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate/60">
                    {pastedText.length.toLocaleString()} / {MAX_PASTED_CHARS.toLocaleString()} characters
                  </p>
                  <button
                    type="submit"
                    disabled={extracting || pastedText.trim() === ""}
                    className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {extracting ? (
                      <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
                    ) : (
                      <BookOpen className="h-5 w-5" aria-hidden="true" />
                    )}
                    Find topics in my text
                  </button>
                </div>
              </form>
            )}

            {extracting ? (
              <div role="status" className="rounded-2xl border border-primary/25 bg-primary-light/50 p-4">
                <p className="flex items-center gap-2 font-semibold text-primary">
                  <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
                  Reading your material…
                  {progress ? ` Page ${progress.current} of ${progress.total}` : ""}
                </p>
                {progress ? (
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={progress.total}
                    aria-valuenow={progress.current}
                    className="mt-3 h-2 overflow-hidden rounded-full bg-white"
                  >
                    <div
                      className="h-full rounded-full bg-coral transition-all"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {error ? (
              <p role="alert" className="rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
                {error}
              </p>
            ) : null}

            {storageWarning ? (
              <p role="status" className="rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
                {storageWarning}
              </p>
            ) : null}
          </div>

          {material && topics.length > 0 ? (
            <section
              ref={topicsRef}
              aria-labelledby="topics-heading"
              className="mt-8 scroll-mt-8 rounded-3xl border border-primary/25 bg-primary-light/40 p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 id="topics-heading" className="font-serif text-2xl italic">
                    Topics found in “{material.title}”
                  </h3>
                  <p className="mt-1 text-sm text-slate/70">
                    {material.pages.length} page{material.pages.length === 1 ? "" : "s"} ·{" "}
                    {material.wordCount.toLocaleString()} words ·{" "}
                    {material.inputMode === "pdf"
                      ? "from PDF"
                      : material.inputMode === "text-file"
                        ? "from text file"
                        : "from pasted text"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartOver}
                  className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-4 py-2 text-sm font-semibold hover:bg-primary-light"
                >
                  <RotateCcw className="h-4 w-4 text-primary" aria-hidden="true" />
                  Start over
                </button>
              </div>

              {message ? (
                <p
                  role={messageRole}
                  className={`mt-4 rounded-2xl border p-4 leading-relaxed ${
                    unreliable || partialCoverage
                      ? "border-coral/60 bg-white font-medium text-slate"
                      : "border-primary/25 bg-white text-slate/80"
                  }`}
                >
                  {message}
                </p>
              ) : null}

              {error && material ? (
                <p className="mt-4 rounded-2xl border border-coral/60 bg-white p-4 leading-relaxed text-slate">
                  These topics are from your <strong>previous material “{material.title}”</strong>. Your latest file couldn't be read (see the message above), so nothing was replaced.
                </p>
              ) : null}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <p className="font-semibold" aria-live="polite">
                  {selectedTopicIds.length} of {topics.length} selected
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={selectAllTopics}
                    className="rounded-full border border-primary/40 bg-white px-4 py-2 text-sm font-semibold text-primary hover:bg-primary-light"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={selectNoTopics}
                    className="rounded-full border border-slate/25 bg-white px-4 py-2 text-sm font-semibold hover:bg-primary-light"
                  >
                    Select none
                  </button>
                </div>
              </div>

              <ul className="mt-4 space-y-3">
                {topics.map((topic) => {
                  const checked = selectedTopicIds.includes(topic.id);
                  const pageLabel =
                    material.inputMode === "pdf" && topic.pageNumber
                      ? topic.pageEnd && topic.pageEnd !== topic.pageNumber
                        ? `pp. ${topic.pageNumber}–${topic.pageEnd}`
                        : `p. ${topic.pageNumber}`
                      : null;
                  return (
                    <li key={topic.id}>
                      <label
                        className={`flex cursor-pointer gap-3 rounded-2xl border bg-white p-4 transition ${
                          checked ? "border-primary/50" : "border-slate/20 opacity-75"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            toggleTopic(topic.id);
                            setShowContinueSummary(false);
                          }}
                          className="mt-1 h-5 w-5 shrink-0 accent-[#0284C7]"
                        />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{topic.title}</span>
                            {pageLabel ? (
                              <span className="rounded-full bg-primary-light px-2.5 py-0.5 text-xs font-semibold text-primary">
                                {pageLabel}
                              </span>
                            ) : null}
                            <span className="rounded-full border border-slate/20 px-2.5 py-0.5 text-xs font-medium text-slate/65">
                              {topic.source === "fallback-section" ? "Rough section" : "Heading"}
                            </span>
                          </span>
                          {topic.excerpt ? (
                            <span className="mt-1 block text-sm leading-relaxed text-slate/70">
                              {topic.excerpt}
                            </span>
                          ) : (
                            <span className="mt-1 block text-sm text-slate/60 italic">
                              No excerpt available for this heading.
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  disabled={selectedTopicIds.length === 0}
                  onClick={() => setShowContinueSummary(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3 font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check className="h-5 w-5" aria-hidden="true" />
                  Continue with {selectedTopicIds.length} topic
                  {selectedTopicIds.length === 1 ? "" : "s"}
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </button>
                {selectedTopicIds.length === 0 ? (
                  <p className="text-sm font-medium text-slate">
                    Select at least one topic to continue.
                  </p>
                ) : null}
              </div>

              {showContinueSummary && selectedTopics.length > 0 ? (
                <div
                  role="status"
                  className="mt-6 rounded-3xl border border-primary/30 bg-white p-6"
                >
                  <h3 className="text-lg font-semibold">
                    Ready when the tutor workspace arrives
                  </h3>
                  <p className="mt-2 leading-relaxed text-slate/75">
                    Class {classLevel} · {subject}. You selected {selectedTopics.length} of{" "}
                    {topics.length} topics from “{material.title}”:
                  </p>
                  <ul className="mt-3 list-disc space-y-1 pl-6 leading-relaxed text-slate/75">
                    {selectedTopics.map((topic) => (
                      <li key={topic.id}>{topic.title}</li>
                    ))}
                  </ul>
                  {storageWarning ? (
                    <p className="mt-3 leading-relaxed text-slate/70">
                      <strong>Not saved:</strong> your topics are available for this session
                      only and are not stored in this browser (see the storage notice above).
                      Keep your original file safe, and re-add the material next time you
                      return. The diagnostic workspace — checking what you understand,
                      concept by concept — is the next milestone.
                    </p>
                  ) : (
                    <p className="mt-3 leading-relaxed text-slate/70">
                      Your extracted text and selection are saved on this device
                      (no server upload). The diagnostic workspace — checking
                      what you understand, concept by concept — is the next
                      milestone.
                    </p>
                  )}
                </div>
              ) : null}
            </section>
          ) : null}
        </section>
      </main>
    </div>
  );
}

export default GetStartedPage;
