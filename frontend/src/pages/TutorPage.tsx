import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Lightbulb,
  RotateCcw,
} from "lucide-react";
import { useTutor } from "../hooks/useTutor";
import { formatPageRef, tutorStatusLabel } from "../services/tutorContext";
import type { TopicDiagnosticStatus } from "../types/diagnostic";
import type { TutorLanguage, TutorMessage, TutorStage } from "../types/tutor";

const STEPS: { id: TutorStage; label: string }[] = [
  { id: "choose-topic", label: "Choose a topic" },
  { id: "understand", label: "Understand" },
  { id: "practise", label: "Practise" },
  { id: "continue", label: "Continue" },
];

const LANGUAGES: { id: TutorLanguage; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "Hindi" },
  { id: "hinglish", label: "Hinglish" },
];

function statusClasses(status: TopicDiagnosticStatus | null): string {
  if (status === "secure") return "border-primary/40 bg-primary-light text-primary";
  if (status === "needs-practice") return "border-coral/60 bg-white text-slate";
  return "border-slate/25 bg-white text-slate/70";
}

function messageLabel(message: TutorMessage): string {
  if (message.role === "student") return "You";
  switch (message.kind) {
    case "explanation":
      return "Tutor — from your material";
    case "feedback":
      return "Provisional feedback";
    case "hint":
      return message.text.startsWith("Hint 3")
        ? "Hint 3 — source sentence"
        : message.text.startsWith("Hint 2")
          ? "Hint 2 — relevant concept"
          : "Hint 1 — small clue";
    case "followup":
      return "Follow-up question";
    case "note":
      return "Tutor";
    case "prompt":
      return "Tutor";
    default:
      return "Tutor";
  }
}

function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-white text-slate">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-6">
        <Link to="/" className="font-serif text-2xl font-semibold italic text-primary">
          Clario
        </Link>
        <Link
          to="/diagnostic"
          className="rounded-full border border-slate/20 px-4 py-2 text-sm font-semibold hover:bg-primary-light"
        >
          Back to diagnostic
        </Link>
      </header>
      <main className="mx-auto w-full max-w-4xl px-6 pb-20">{children}</main>
    </div>
  );
}

function EmptyState({ heading, body }: { heading: string; body: string }) {
  return (
    <PageShell>
      <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
        Offline tutor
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

export default function TutorPage() {
  const {
    material,
    summaries,
    session,
    context,
    busy,
    saveWarning,
    diagnosticAvailable,
    language,
    selectTopic,
    submitExplanation,
    requestHint,
    retry,
    askFollowUp,
    chooseAnotherTopic,
    setLanguage,
  } = useTutor();
  const [searchParams] = useSearchParams();
  const topicParam = searchParams.get("topicId");
  const [draft, setDraft] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preselectedRef = useRef(false);

  const stage: TutorStage = session?.stage ?? "choose-topic";
  const currentStepIndex = STEPS.findIndex((s) => s.id === stage);

  // Deep link from diagnostic results: /tutor?topicId=… opens that topic once.
  useEffect(() => {
    if (
      topicParam &&
      !preselectedRef.current &&
      summaries.some((s) => s.topicId === topicParam) &&
      session?.topicId !== topicParam
    ) {
      preselectedRef.current = true;
      void selectTopic(topicParam);
    }
  }, [topicParam, summaries, session?.topicId, selectTopic]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [stage, session?.topicId]);

  if (!material) {
    return (
      <EmptyState
        heading="No study material yet"
        body="Add your study material and choose topics first — the offline tutor explains concepts using only your uploaded material, so there is nothing to learn from yet."
      />
    );
  }

  if (summaries.length === 0) {
    return (
      <EmptyState
        heading="Select topics first"
        body="Choose at least one topic from your material, then come back here to learn it step by step."
      />
    );
  }

  const lastMessage = session?.messages[session.messages.length - 1];
  const roundClosed = stage === "continue" && lastMessage?.kind === "note";

  async function handleSubmit() {
    if (draft.trim() === "" || busy) return;
    await submitExplanation(draft);
    setDraft("");
    textareaRef.current?.focus();
  }

  return (
    <PageShell>
      <p className="text-sm font-bold tracking-[0.18em] text-slate/60 uppercase">
        Offline tutor
      </p>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-3 font-serif text-4xl font-medium italic sm:text-5xl"
      >
        Learn it properly, step by step
      </h1>

      <p
        role="status"
        className="mt-4 max-w-2xl rounded-2xl border border-primary/30 bg-primary-light/60 p-4 font-medium text-slate"
      >
        Offline tutor — explanations generated from your uploaded material, not AI.
      </p>

      {!diagnosticAvailable ? (
        <p role="status" className="mt-4 max-w-2xl leading-relaxed text-slate/70">
          No diagnostic results for this material yet. You can still learn any selected
          topic below — topics show as “Not assessed” until you run a{" "}
          <Link to="/diagnostic" className="font-semibold text-primary underline underline-offset-4">
            diagnostic check
          </Link>
          .
        </p>
      ) : null}

      <section aria-labelledby="tutor-language-heading" className="mt-8">
        <h2 id="tutor-language-heading" className="font-serif text-2xl italic">
          Tutor language
        </h2>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Tutor language">
          {LANGUAGES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={language === option.id}
              onClick={() => setLanguage(option.id)}
              className={`rounded-full px-5 py-2.5 font-semibold transition ${
                language === option.id
                  ? "bg-primary text-white hover:bg-primary/90"
                  : "border border-slate/25 bg-white hover:bg-primary-light"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {language !== "en" ? (
          <p role="status" className="mt-3 max-w-2xl rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
            Hindi/Hinglish AI tutoring is coming in the next phase. For now, explanations
            stay in English, taken directly from your material — Clario has not translated
            them. Your language choice is saved for when multilingual tutoring arrives.
          </p>
        ) : (
          <p className="mt-3 text-sm text-slate/60">
            Multilingual (Hindi/Hinglish) AI tutoring arrives in the next phase; this
            offline tutor currently explains in English.
          </p>
        )}
      </section>

      <ol aria-label="Learning steps" className="mt-8 flex flex-wrap gap-2">
        {STEPS.map((step, index) => {
          const isCurrent = index === currentStepIndex;
          const isDone = index < currentStepIndex;
          return (
            <li
              key={step.id}
              aria-current={isCurrent ? "step" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
                isCurrent
                  ? "border-primary/50 bg-primary-light text-primary"
                  : isDone
                    ? "border-slate/20 bg-white text-slate/70"
                    : "border-slate/15 bg-white text-slate/45"
              }`}
            >
              {isDone ? (
                <Check className="h-4 w-4 text-primary" aria-hidden="true" />
              ) : null}
              {index + 1}. {step.label}
            </li>
          );
        })}
      </ol>

      <section aria-labelledby="tutor-topics-heading" className="mt-10">
        <h2 id="tutor-topics-heading" className="font-serif text-2xl italic">
          Step A — Choose a topic
        </h2>
        <p className="mt-2 max-w-2xl leading-relaxed text-slate/70">
          Topics marked “Needs practice” come first. “Insufficient evidence” means the
          diagnostic couldn’t tell yet — the tutor will ask questions instead of assuming.
        </p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {summaries.map((summary) => {
            const isActive = session?.topicId === summary.topicId;
            const pageRef =
              material.inputMode === "pdf"
                ? formatPageRef(summary.pageNumber, summary.pageEnd)
                : "";
            return (
              <li key={summary.topicId}>
                <button
                  type="button"
                  disabled={busy}
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => void selectTopic(summary.topicId)}
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    isActive
                      ? "border-primary/60 bg-primary-light/70"
                      : "border-primary/25 bg-primary-light/40 hover:bg-primary-light/70"
                  }`}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{summary.title}</span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusClasses(summary.status)}`}
                    >
                      {tutorStatusLabel(summary.status)}
                    </span>
                    {pageRef ? (
                      <span className="ml-auto rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-primary">
                        {pageRef}
                      </span>
                    ) : null}
                  </span>
                  {summary.statusDetail ? (
                    <span className="mt-1 block text-sm leading-relaxed text-slate/65">
                      {summary.statusDetail}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {busy ? (
        <p role="status" className="mt-6 font-medium text-slate/70">
          Tutor is preparing…
        </p>
      ) : null}

      {session?.topicId && context ? (
        <section aria-labelledby="tutor-conversation-heading" className="mt-10">
          <h2 id="tutor-conversation-heading" className="font-serif text-2xl italic">
            Tutor conversation — {context.topicTitle}
          </h2>

          <ol className="mt-4 space-y-4">
            {session.messages.map((message) => (
              <li
                key={message.id}
                className={
                  message.role === "student"
                    ? "ml-auto max-w-2xl rounded-3xl border border-primary/30 bg-primary-light/70 p-5"
                    : "mr-auto max-w-3xl rounded-3xl border border-slate/15 bg-white p-5"
                }
              >
                <p className="text-sm font-bold tracking-wide text-slate/55 uppercase">
                  {messageLabel(message)}
                </p>
                <p className="mt-2 leading-relaxed whitespace-pre-wrap">{message.text}</p>

                {message.kind === "feedback" && message.coverage !== null ? (
                  <p className="mt-3 text-sm font-medium text-slate/70">
                    Key-term coverage (heuristic, not a grade):{" "}
                    {Math.round(message.coverage * 100)}%
                    {message.missingTerms.length > 0
                      ? ` · Key terms not yet mentioned: ${message.missingTerms.join(", ")}.`
                      : ""}
                  </p>
                ) : null}

                {message.citations.length > 0 ? (
                  <div className="mt-4 space-y-2">
                    {message.citations.map((citation, citationIndex) => {
                      const ref = formatPageRef(citation.pageNumber);
                      const isClozeHint =
                        message.kind === "hint" && message.text.startsWith("Hint 2");
                      return (
                        <figure
                          key={citationIndex}
                          className="rounded-2xl border border-primary/20 bg-primary-light/50 p-4"
                        >
                          <figcaption className="text-xs font-bold tracking-wide text-slate/60 uppercase">
                            {isClozeHint
                              ? `Hint cloze — adapted from your material, key term hidden${ref ? ` · ${ref}` : ""}`
                              : `From your material${ref ? ` · ${ref}` : ""}`}
                          </figcaption>
                          <blockquote className="mt-1 leading-relaxed text-slate/85">
                            “{citation.excerpt}”
                          </blockquote>
                        </figure>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            ))}
          </ol>

          {!roundClosed ? (
            <div className="mt-6">
              <label htmlFor="tutor-explanation" className="font-semibold">
                Explain in your own words
              </label>
              <textarea
                ref={textareaRef}
                id="tutor-explanation"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    void handleSubmit();
                  }
                }}
                rows={4}
                placeholder="Write your explanation here — short sentences are fine. (Ctrl+Enter to check)"
                className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3 leading-relaxed"
              />
              <p className="mt-2 text-sm text-slate/60">
                Your answer is checked provisionally by key terms from your material —
                not marked by AI. Compare it with the source sentences in the chat.
              </p>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy || draft.trim() === ""}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check className="h-5 w-5" aria-hidden="true" />
                  Check my explanation
                </button>

                {stage === "practise" && (session.hintLevel ?? 0) < 3 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void requestHint()}
                    className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Lightbulb className="h-5 w-5 text-primary" aria-hidden="true" />
                    {session.hintLevel === 0
                      ? "Give me a hint"
                      : `Show another hint (${session.hintLevel} of 3 used)`}
                  </button>
                ) : null}

                {stage === "practise" ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        retry();
                        textareaRef.current?.focus();
                      }}
                      className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RotateCcw className="h-5 w-5 text-primary" aria-hidden="true" />
                      Try explaining again
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void askFollowUp()}
                      className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Ask me a follow-up
                      <ArrowRight className="h-5 w-5 text-primary" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          ) : (
            <section
              aria-labelledby="tutor-next-heading"
              className="mt-6 rounded-3xl border border-primary/25 bg-primary-light/50 p-6"
            >
              <h3 id="tutor-next-heading" className="font-serif text-2xl italic">
                Step D — Keep going
              </h3>
              <p className="mt-2 leading-relaxed text-slate/70">
                Ready to check what stuck? Retake the diagnostic check to reassess, or
                pick another topic above — “Needs practice” topics are listed first.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  to="/diagnostic"
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white hover:bg-primary/90"
                >
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                  Back to diagnostic to reassess
                </Link>
                <button
                  type="button"
                  onClick={chooseAnotherTopic}
                  className="inline-flex items-center gap-2 rounded-full border border-slate/25 bg-white px-6 py-3 font-semibold hover:bg-primary-light"
                >
                  Choose another topic
                  <ArrowRight className="h-5 w-5 text-primary" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
        </section>
      ) : (
        <p className="mt-8 max-w-2xl leading-relaxed text-slate/70">
          Step B starts when you choose a topic above: the tutor will explain it simply
          from your material, then ask you to explain it back in your own words.
        </p>
      )}

      {saveWarning ? (
        <p role="status" className="mt-8 rounded-2xl border border-coral/60 bg-white p-4 font-medium text-slate">
          {saveWarning}
        </p>
      ) : null}
    </PageShell>
  );
}
