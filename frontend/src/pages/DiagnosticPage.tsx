import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, ArrowRight, BookOpen, Check, RotateCcw } from "lucide-react";
import { useMaterial } from "../hooks/useMaterial";
import { questionGenerator } from "../services/diagnosticGenerator";
import { answerEvaluator } from "../services/diagnosticEvaluator";
import {
  clearDiagnosticSession,
  loadDiagnosticSession,
  saveDiagnosticSession,
} from "../services/diagnosticStorage";
import type {
  DiagnosticQuestion,
  DiagnosticSession,
  TopicDiagnosticStatus,
} from "../types/diagnostic";

function statusLabel(status: TopicDiagnosticStatus): string {
  if (status === "secure") return "Secure";
  if (status === "needs-practice") return "Needs practice";
  return "Insufficient evidence";
}

function statusClasses(status: TopicDiagnosticStatus): string {
  if (status === "secure") return "border-primary/40 bg-primary-light text-primary";
  if (status === "needs-practice") return "border-coral/60 bg-white text-slate";
  return "border-slate/25 bg-white text-slate/70";
}

function pageLabel(question: DiagnosticQuestion): string | null {
  if (question.pageNumber === null) return null;
  return question.pageEnd !== null && question.pageEnd !== question.pageNumber
    ? `pp. ${question.pageNumber}–${question.pageEnd}`
    : `p. ${question.pageNumber}`;
}

function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-white text-slate">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-6">
        <Link to="/" className="font-serif text-2xl font-semibold italic text-primary">
          Clario
        </Link>
        <Link
          to="/get-started"
          className="rounded-full border border-slate/20 px-4 py-2 text-sm font-semibold hover:bg-primary-light"
        >
          Back to topics
        </Link>
      </header>
      <main className="mx-auto w-full max-w-4xl px-6 pb-20">{children}</main>
    </div>
  );
}

function EmptyState({
  heading,
  body,
}: {
  heading: string;
  body: string;
}) {
  return (
    <PageShell>
      <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
        Diagnostic check
      </p>
      <h1 className="mt-3 font-serif text-4xl font-medium italic sm:text-5xl">{heading}</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate/70">{body}</p>
      <Link
        to="/get-started"
        className="mt-8 inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3 font-semibold text-white hover:bg-primary/90"
      >
        <BookOpen className="h-5 w-5" aria-hidden="true" />
        Go to your study material
      </Link>
    </PageShell>
  );
}

export default function DiagnosticPage() {
  const { material, topics, selectedTopicIds, storageWarning: materialStorageWarning } = useMaterial();
  const [session, setSession] = useState<DiagnosticSession | null>(() => loadDiagnosticSession());
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const submitConfirmRef = useRef<HTMLDivElement>(null);
  const discardConfirmRef = useRef<HTMLDivElement>(null);

  const selectedTopics = topics.filter((t) => selectedTopicIds.includes(t.id));
  const sessionMatchesMaterial =
    !!session &&
    !!material &&
    session.materialExtractedAt === material.extractedAt &&
    session.materialTitle === material.title;
  const activeSession = sessionMatchesMaterial ? session : null;
  const stage = activeSession?.stage;
  const currentIndex = activeSession?.currentIndex;

  // Discard a stored session that belongs to different (newer) material.
  // The mismatched session is already ignored via `activeSession`; this only
  // cleans up tab storage so a later visit starts fresh.
  useEffect(() => {
    if (session && material && !sessionMatchesMaterial) {
      clearDiagnosticSession();
    }
  }, [session, material, sessionMatchesMaterial]);

  // Move focus to the question/results heading when the stage or question changes.
  useEffect(() => {
    if (stage === "questions" || stage === "results") {
      headingRef.current?.focus();
    }
  }, [stage, currentIndex]);

  useEffect(() => {
    if (confirmingSubmit) {
      submitConfirmRef.current?.focus();
    }
  }, [confirmingSubmit]);

  useEffect(() => {
    if (confirmingDiscard) {
      discardConfirmRef.current?.focus();
    }
  }, [confirmingDiscard]);

  function persist(next: DiagnosticSession) {
    setSession(next);
    setSaveWarning(saveDiagnosticSession(next).warning);
  }

  if (!material) {
    return (
      <EmptyState
        heading="No study material yet"
        body="Add your study material and choose topics first — the diagnostic check is built from your own material, so there is nothing to assess yet."
      />
    );
  }

  if (!activeSession && selectedTopics.length === 0) {
    return (
      <EmptyState
        heading="Select topics first"
        body="Choose at least one topic from your material, then start the diagnostic check from there."
      />
    );
  }

  function handleStart() {
    const generation = questionGenerator.generate({ material: material!, topics, selectedTopicIds });
    if (generation.questions.length === 0) {
      setGenerationError(
        "Clario couldn't build reliable questions from the selected topics — there wasn't enough clear, readable content to test understanding without guessing. Try different topics or add more detailed material (for example, notes with explanations, not just headings).",
      );
      return;
    }
    setGenerationError(null);
    setConfirmingSubmit(false);
    setConfirmingDiscard(false);
    const now = new Date().toISOString();
    persist({
      version: 1,
      materialTitle: material!.title,
      materialExtractedAt: material!.extractedAt,
      sourceName: material!.sourceName,
      topicIds: [...selectedTopicIds],
      topicTitles: selectedTopics.map((t) => t.title),
      skippedTopicTitles: generation.skippedTopicTitles,
      questions: generation.questions,
      answers: generation.questions.map((q) => ({
        questionId: q.id,
        selectedOptionIndex: null,
        text: "",
      })),
      stage: "questions",
      currentIndex: 0,
      startedAt: now,
      submittedAt: null,
      evaluation: null,
    });
  }

  // ----- Intro stage -----
  if (!activeSession) {
    return (
      <PageShell>
        <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
          Diagnostic check
        </p>
        <h1 className="mt-3 font-serif text-4xl font-medium italic sm:text-5xl">
          What do you really understand?
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate/70">
          A short check of understanding based only on your material “{material.title}” —
          about 5 questions across your selected topics. There are no trick
          questions: every question comes from sentences in your material, and
          you'll see the source after you submit.
        </p>

        <section aria-labelledby="diag-topics-heading" className="mt-10">
          <h2 id="diag-topics-heading" className="font-serif text-2xl italic">
            Topics in this check
          </h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {selectedTopics.map((topic) => (
              <li
                key={topic.id}
                className="flex items-center gap-2 rounded-2xl border border-primary/25 bg-primary-light/50 px-4 py-3 font-medium"
              >
                <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                {topic.title}
                {material.inputMode === "pdf" && topic.pageNumber ? (
                  <span className="ml-auto rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-primary">
                    {topic.pageEnd && topic.pageEnd !== topic.pageNumber
                      ? `pp. ${topic.pageNumber}–${topic.pageEnd}`
                      : `p. ${topic.pageNumber}`}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-slate/60">
            Questions are built only from sentences in your material. Changing your
            topic selection later won't alter an assessment once it has started.
          </p>
        </section>

        {materialStorageWarning ? (
          <p role="status" className="mt-6 rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
            Heads up: your material is only kept for this session and won't survive
            a page refresh. The assessment itself is kept in this tab only.
          </p>
        ) : null}

        {saveWarning ? (
          <p role="status" className="mt-6 rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
            {saveWarning}
          </p>
        ) : null}

        {generationError ? (
          <p role="alert" className="mt-6 rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
            {generationError}
          </p>
        ) : null}

        <button
          type="button"
          onClick={handleStart}
          className="mt-8 inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3 font-semibold text-white hover:bg-primary/90"
        >
          Start assessment
          <ArrowRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </PageShell>
    );
  }

  const sessionNow = activeSession;

  function updateAnswer(questionId: string, patch: Partial<{ selectedOptionIndex: number | null; text: string }>) {
    const exists = sessionNow.answers.some((a) => a.questionId === questionId);
    persist({
      ...sessionNow,
      answers: exists
        ? sessionNow.answers.map((a) => (a.questionId === questionId ? { ...a, ...patch } : a))
        : [
            ...sessionNow.answers,
            { questionId, selectedOptionIndex: null, text: "", ...patch },
          ],
    });
    setConfirmingSubmit(false);
  }

  function goToQuestion(index: number) {
    const clamped = Math.max(0, Math.min(index, sessionNow.questions.length - 1));
    persist({ ...sessionNow, currentIndex: clamped });
    setConfirmingSubmit(false);
    setConfirmingDiscard(false);
  }

  function handleDiscard() {
    clearDiagnosticSession();
    setSession(null);
    setConfirmingDiscard(false);
    setConfirmingSubmit(false);
    setSaveWarning(null);
    setGenerationError(null);
  }

  function doSubmit() {
    const evaluation = answerEvaluator.evaluate(sessionNow.questions, sessionNow.answers);
    persist({
      ...sessionNow,
      stage: "results",
      submittedAt: new Date().toISOString(),
      evaluation,
    });
    setConfirmingSubmit(false);
    setConfirmingDiscard(false);
  }

  const unansweredCount = sessionNow.answers.filter(
    (a) => a.selectedOptionIndex === null && a.text.trim() === "",
  ).length;

  // ----- Results stage -----
  if (sessionNow.stage === "results" && sessionNow.evaluation) {
    const evaluation = sessionNow.evaluation;
    const evaluationById = new Map(evaluation.perQuestion.map((e) => [e.questionId, e]));
    const secureTopics = evaluation.topicResults.filter((t) => t.status === "secure");
    const practiceTopics = evaluation.topicResults.filter((t) => t.status === "needs-practice");

    return (
      <PageShell>
        <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
          Diagnostic results
        </p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="mt-3 font-serif text-4xl font-medium italic sm:text-5xl"
        >
          Your understanding so far
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate/70">
          You answered {evaluation.answeredCount} of {evaluation.totalQuestions} questions
          {evaluation.mcqTotal > 0
            ? `, with ${evaluation.mcqCorrect} of ${evaluation.mcqTotal} multiple-choice answered correctly.`
            : "."}{" "}
          Descriptive answers are checked provisionally (keyword coverage), so they
          inform the topic statuses below only cautiously — review the source
          sentences yourself.
        </p>

        {sessionNow.skippedTopicTitles.length > 0 ? (
          <p className="mt-4 max-w-2xl leading-relaxed text-slate/70">
            No reliable question could be built for:{" "}
            {sessionNow.skippedTopicTitles.join(", ")}. Those topics are not in this
            check — they are not judged either way.
          </p>
        ) : null}

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <section aria-labelledby="strengths-heading" className="rounded-3xl border border-primary/25 bg-primary-light/50 p-6">
            <h2 id="strengths-heading" className="font-serif text-2xl italic">Looking secure</h2>
            {secureTopics.length > 0 ? (
              <ul className="mt-3 list-disc space-y-1 pl-6 leading-relaxed text-slate/80">
                {secureTopics.map((t) => (
                  <li key={t.topicId}>{t.topicTitle}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 leading-relaxed text-slate/70">
                No topic is fully secure yet — that's useful information, not a failure.
              </p>
            )}
          </section>
          <section aria-labelledby="gaps-heading" className="rounded-3xl border border-coral/40 bg-white p-6">
            <h2 id="gaps-heading" className="font-serif text-2xl italic">Needs another pass</h2>
            {practiceTopics.length > 0 ? (
              <ul className="mt-3 list-disc space-y-1 pl-6 leading-relaxed text-slate/80">
                {practiceTopics.map((t) => (
                  <li key={t.topicId}>
                    {t.topicTitle}{" "}
                    <Link
                      to={`/tutor?topicId=${encodeURIComponent(t.topicId)}`}
                      className="font-semibold whitespace-nowrap text-primary underline underline-offset-4"
                      aria-label={`Learn ${t.topicTitle} with the offline tutor`}
                    >
                      Learn this topic
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 leading-relaxed text-slate/70">
                No topic showed a clear gap in the multiple-choice questions.
              </p>
            )}
          </section>
        </div>

        <section aria-labelledby="per-topic-heading" className="mt-8">
          <h2 id="per-topic-heading" className="font-serif text-2xl italic">By topic</h2>
          <ul className="mt-4 space-y-3">
            {evaluation.topicResults.map((result) => (
              <li
                key={result.topicId}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate/20 bg-white px-4 py-3"
              >
                <span className="font-semibold">{result.topicTitle}</span>
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusClasses(result.status)}`}>
                  {statusLabel(result.status)}
                  {result.status === "secure" && result.descriptiveCount > 0 ? " (provisional)" : ""}
                </span>
                <span className="ml-auto text-sm text-slate/65">
                  {result.mcqTotal > 0 ? `${result.mcqCorrect}/${result.mcqTotal} MCQ correct` : "descriptive only"}
                  {result.descriptiveCount > 0 ? ` · ${result.descriptiveCount} written` : ""}
                </span>
                {result.status !== "secure" ? (
                  <Link
                    to={`/tutor?topicId=${encodeURIComponent(result.topicId)}`}
                    className="shrink-0 rounded-full border border-primary/40 px-3.5 py-1.5 text-sm font-semibold text-primary hover:bg-primary-light"
                    aria-label={`Learn ${result.topicTitle} with the offline tutor`}
                  >
                    Learn this topic
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="review-heading" className="mt-10">
          <h2 id="review-heading" className="font-serif text-2xl italic">Review every question</h2>
          <ol className="mt-4 space-y-4">
            {sessionNow.questions.map((question, index) => {
              const evaluationEntry = evaluationById.get(question.id);
              const answer = sessionNow.answers.find((a) => a.questionId === question.id);
              const ref = pageLabel(question);
              return (
                <li key={question.id} className="rounded-3xl border border-slate/15 bg-white p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate/60">Question {index + 1}</span>
                    <span className="rounded-full bg-primary-light px-2.5 py-0.5 text-xs font-semibold text-primary">
                      {question.topicTitle}
                    </span>
                    <span className="rounded-full border border-slate/20 px-2.5 py-0.5 text-xs font-medium text-slate/65">
                      {question.type === "mcq" ? "Multiple choice" : "Short answer"}
                    </span>
                    {question.type === "mcq" ? (
                      <span className="ml-auto text-sm font-semibold text-slate">
                        {!evaluationEntry?.answered
                          ? "Not answered"
                          : evaluationEntry.isCorrect
                            ? "Correct"
                            : "Not correct"}
                      </span>
                    ) : (
                      <span className="ml-auto text-sm font-medium text-slate/65">
                        {evaluationEntry?.answered ? "See provisional feedback" : "Not answered"}
                      </span>
                    )}
                  </div>
                  <p className="mt-3 leading-relaxed font-medium">{question.prompt}</p>

                  {question.type === "mcq" ? (
                    <div className="mt-3 space-y-1 text-slate/80">
                      <p>
                        <strong>Your answer:</strong>{" "}
                        {answer?.selectedOptionIndex !== null && answer?.selectedOptionIndex !== undefined
                          ? question.options[answer.selectedOptionIndex]
                          : "Not answered"}
                      </p>
                      {!evaluationEntry?.isCorrect ? (
                        <p>
                          <strong>Correct answer:</strong>{" "}
                          {question.correctOptionIndex !== null ? question.options[question.correctOptionIndex] : ""}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <p className="leading-relaxed whitespace-pre-wrap text-slate/80">
                        <strong>Your answer:</strong> {answer?.text.trim() ? answer.text : "Not answered"}
                      </p>
                      {evaluationEntry ? (
                        <p className="leading-relaxed text-slate/70">{evaluationEntry.feedback}</p>
                      ) : null}
                    </div>
                  )}

                  <figure className="mt-4 rounded-2xl border border-primary/20 bg-primary-light/50 p-4">
                    <figcaption className="text-xs font-bold tracking-wide text-slate/60 uppercase">
                      From your material{ref ? ` · ${ref}` : ""}
                    </figcaption>
                    <blockquote className="mt-1 leading-relaxed text-slate/85">
                      “{question.sourceSentence}”
                    </blockquote>
                  </figure>
                </li>
              );
            })}
          </ol>
        </section>

        {saveWarning ? (
          <p role="status" className="mt-8 rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
            {saveWarning}
          </p>
        ) : null}

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() =>
              persist({
                ...sessionNow,
                stage: "questions",
                currentIndex: 0,
                submittedAt: null,
                evaluation: null,
                answers: sessionNow.questions.map((q) => ({
                  questionId: q.id,
                  selectedOptionIndex: null,
                  text: "",
                })),
              })
            }
            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90"
          >
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
            Retake assessment
          </button>
          <button
            type="button"
            onClick={() => {
              clearDiagnosticSession();
              setSession(null);
              setGenerationError(null);
              setSaveWarning(null);
            }}
            className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light"
          >
            New assessment
          </button>
          <Link
            to="/get-started"
            className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light"
          >
            <ArrowLeft className="h-5 w-5 text-primary" aria-hidden="true" />
            Back to topics
          </Link>
        </div>
      </PageShell>
    );
  }

  // ----- Questions stage -----
  const safeIndex = Math.max(
    0,
    Math.min(sessionNow.currentIndex, sessionNow.questions.length - 1),
  );
  const question = sessionNow.questions[safeIndex];
  if (!question) {
    return (
      <EmptyState
        heading="This assessment can't be shown"
        body="The saved assessment is incomplete. Start a new assessment from your topics — your material selection is unchanged."
      />
    );
  }
  const currentAnswer = sessionNow.answers.find((a) => a.questionId === question.id) ?? {
    questionId: question.id,
    selectedOptionIndex: null,
    text: "",
  };
  const total = sessionNow.questions.length;
  const answeredCount = sessionNow.answers.filter(
    (a) => a.selectedOptionIndex !== null || a.text.trim() !== "",
  ).length;
  const progressPercent = Math.round((answeredCount / total) * 100);

  return (
    <PageShell>
      <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
        Diagnostic check · {sessionNow.materialTitle}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <p className="font-semibold" aria-live="polite">
          Question {safeIndex + 1} of {total}
        </p>
        <span className="rounded-full bg-primary-light px-2.5 py-0.5 text-xs font-semibold text-primary">
          {question.topicTitle}
        </span>
        <span className="rounded-full border border-slate/20 px-2.5 py-0.5 text-xs font-medium text-slate/65">
          {question.type === "mcq" ? "Multiple choice" : "Short answer"}
        </span>
        <span className="ml-auto text-sm text-slate/60">
          {answeredCount} of {total} answered
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Assessment progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={answeredCount}
        className="mt-3 h-2 overflow-hidden rounded-full bg-primary-light"
      >
        <div className="h-full rounded-full bg-coral transition-all" style={{ width: `${progressPercent}%` }} />
      </div>

      {sessionNow.skippedTopicTitles.length > 0 && total < 5 ? (
        <p className="mt-4 text-sm leading-relaxed text-slate/65">
          Note: no reliable question could be built for {sessionNow.skippedTopicTitles.join(", ")}, so
          this check has {total} question{total === 1 ? "" : "s"} instead of 5.
        </p>
      ) : null}

      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-6 text-xl leading-relaxed font-semibold sm:text-2xl"
      >
        {question.prompt}
      </h1>

      {question.type === "mcq" ? (
        <div role="radiogroup" aria-label={`Question ${safeIndex + 1} options`} className="mt-6 space-y-3">
          {question.options.map((option, optionIndex) => (
            <label
              key={optionIndex}
              className={`flex cursor-pointer items-start gap-3 rounded-2xl border bg-white p-4 transition ${
                currentAnswer.selectedOptionIndex === optionIndex
                  ? "border-primary/60 bg-primary-light/60"
                  : "border-slate/20 hover:bg-primary-light/30"
              }`}
            >
              <input
                type="radio"
                name={`diagnostic-${question.id}`}
                checked={currentAnswer.selectedOptionIndex === optionIndex}
                onChange={() => updateAnswer(question.id, { selectedOptionIndex: optionIndex })}
                className="mt-1 h-5 w-5 shrink-0 accent-primary"
              />
              <span className="leading-relaxed">{option}</span>
            </label>
          ))}
        </div>
      ) : (
        <div className="mt-6">
          <label htmlFor={`answer-${question.id}`} className="font-semibold">
            Your answer
          </label>
          <textarea
            id={`answer-${question.id}`}
            value={currentAnswer.text}
            onChange={(event) => updateAnswer(question.id, { text: event.target.value })}
            rows={6}
            placeholder="Explain in your own words, using your material…"
            className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3 leading-relaxed"
          />
          <p className="mt-2 text-sm text-slate/60">
            After you submit, you'll compare your answer with the source sentence. Short
            answers are checked provisionally by key terms — not marked by AI.
          </p>
        </div>
      )}

      {saveWarning ? (
        <p role="status" className="mt-6 rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
          {saveWarning}
        </p>
      ) : null}

      {confirmingSubmit ? (
        <div ref={submitConfirmRef} tabIndex={-1} role="alert" className="mt-6 rounded-2xl border border-coral/60 bg-white p-5">
          <p className="font-semibold">
            {unansweredCount} question{unansweredCount === 1 ? " is" : "s are"} still unanswered.
          </p>
          <p className="mt-1 leading-relaxed text-slate/70">
            You can go back and answer them, or submit now — unanswered questions count as
            not yet demonstrated, and your answers so far are kept either way.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setConfirmingSubmit(false)}
              className="rounded-full border border-slate/25 bg-white px-5 py-2.5 font-semibold hover:bg-primary-light"
            >
              Keep answering
            </button>
            <button
              type="button"
              onClick={doSubmit}
              className="rounded-full bg-primary px-5 py-2.5 font-semibold text-white hover:bg-primary/90"
            >
              Submit anyway
            </button>
          </div>
        </div>
      ) : null}

      {confirmingDiscard ? (
        <div ref={discardConfirmRef} tabIndex={-1} role="alert" className="mt-6 rounded-2xl border border-coral/60 bg-white p-5">
          <p className="font-semibold">Discard this assessment?</p>
          <p className="mt-1 leading-relaxed text-slate/70">
            Your answers so far will be cleared and you'll return to the start screen,
            where you can choose topics again. Your study material is not changed.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setConfirmingDiscard(false)}
              className="rounded-full border border-slate/25 bg-white px-5 py-2.5 font-semibold hover:bg-primary-light"
            >
              Keep answering
            </button>
            <button
              type="button"
              onClick={handleDiscard}
              className="rounded-full bg-primary px-5 py-2.5 font-semibold text-white hover:bg-primary/90"
            >
              Discard assessment
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={safeIndex === 0}
          onClick={() => goToQuestion(safeIndex - 1)}
          className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ArrowLeft className="h-5 w-5 text-primary" aria-hidden="true" />
          Previous
        </button>
        {safeIndex < total - 1 ? (
          <button
            type="button"
            onClick={() => goToQuestion(safeIndex + 1)}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90"
          >
            Next
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => (unansweredCount > 0 ? setConfirmingSubmit(true) : doSubmit())}
          className="ml-auto inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90"
        >
          <Check className="h-5 w-5" aria-hidden="true" />
          Submit assessment
        </button>
      </div>

      <div className="mt-5">
        <button
          type="button"
          onClick={() => setConfirmingDiscard(true)}
          className="text-sm font-semibold text-slate/65 underline underline-offset-4 hover:text-slate"
        >
          Discard this assessment
        </button>
      </div>
    </PageShell>
  );
}
