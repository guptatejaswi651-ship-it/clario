import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMaterial } from "./useMaterial";
import { tutorProvider } from "../services/deterministicTutor";
import {
  buildTutorTopicContext,
  buildTutorTopicSummaries,
} from "../services/tutorContext";
import { loadDiagnosticSession } from "../services/diagnosticStorage";
import {
  clearTutorSession,
  loadTutorSession,
  saveTutorSession,
} from "../services/tutorStorage";
import type {
  TutorLanguage,
  TutorMessage,
  TutorMessageKind,
  TutorReply,
  TutorSession,
  TutorTopicContext,
  TutorTopicSummary,
} from "../types/tutor";
import type { ExtractedMaterial } from "../types/material";

function newMessageId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function toMessage(role: "tutor" | "student", kind: TutorMessageKind, text: string): TutorMessage {
  return { id: newMessageId(), role, kind, text, citations: [], coverage: null, missingTerms: [] };
}

function replyToMessage(reply: TutorReply, kind: TutorMessageKind): TutorMessage {
  return {
    id: newMessageId(),
    role: "tutor",
    kind,
    text: reply.text,
    citations: reply.citations,
    coverage: reply.coverage,
    missingTerms: reply.missingTerms,
  };
}

function freshSession(material: ExtractedMaterial, language: TutorLanguage): TutorSession {
  const now = new Date().toISOString();
  return {
    version: 1,
    materialTitle: material.title,
    materialExtractedAt: material.extractedAt,
    topicId: null,
    language,
    stage: "choose-topic",
    hintLevel: 0,
    messages: [],
    studentResponses: [],
    startedAt: now,
    updatedAt: now,
  };
}

/**
 * Tutor conversation state machine, separate from any provider:
 * choose-topic → understand (explanation + explain-in-own-words) →
 * practise (heuristic feedback + hint ladder + retry) → continue
 * (follow-up question, then closing note). Persists to sessionStorage.
 */
export function useTutor() {
  const { material, topics, selectedTopicIds, studyContext } = useMaterial();
  const [session, setSession] = useState<TutorSession | null>(() => loadTutorSession());
  const [diagnosticSession] = useState(() => loadDiagnosticSession());
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const sessionMatchesMaterial =
    !!session &&
    !!material &&
    session.materialExtractedAt === material.extractedAt &&
    session.materialTitle === material.title;
  const activeSession = sessionMatchesMaterial ? session : null;

  const diagnosticAvailable =
    !!diagnosticSession &&
    !!material &&
    diagnosticSession.materialExtractedAt === material.extractedAt &&
    diagnosticSession.materialTitle === material.title;

  // Discard a stored session belonging to different (newer) material.
  // The mismatched session is already ignored via `activeSession`; this only
  // cleans up tab storage (mirrors DiagnosticPage).
  useEffect(() => {
    if (session && material && !sessionMatchesMaterial) {
      clearTutorSession();
    }
  }, [session, material, sessionMatchesMaterial]);

  const summaries: TutorTopicSummary[] = useMemo(() => {
    if (!material) return [];
    return buildTutorTopicSummaries({
      material,
      topics,
      selectedTopicIds,
      diagnosticSession,
    });
  }, [material, topics, selectedTopicIds, diagnosticSession]);

  const context: TutorTopicContext | null = useMemo(() => {
    if (!material || !activeSession?.topicId) return null;
    const topic = topics.find((t) => t.id === activeSession.topicId);
    if (!topic) return null;
    return buildTutorTopicContext({
      material,
      topics,
      topic,
      diagnosticSession,
      studyContext,
    });
  }, [material, topics, activeSession, diagnosticSession, studyContext]);

  const persist = useCallback((next: TutorSession) => {
    setSession(next);
    setSaveWarning(saveTutorSession(next).warning);
  }, []);

  const run = useCallback(async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const selectTopic = useCallback(
    (topicId: string) =>
      run(async () => {
        if (!material) return;
        const topic = topics.find((t) => t.id === topicId);
        if (!topic) return;
        const ctx = buildTutorTopicContext({
          material,
          topics,
          topic,
          diagnosticSession,
          studyContext,
        });
        const reply = await tutorProvider.explain(ctx);
        const priorLanguage = activeSession?.language ?? "en";
        const base = activeSession ?? freshSession(material, priorLanguage);
        persist({
          ...base,
          materialTitle: material.title,
          materialExtractedAt: material.extractedAt,
          topicId,
          stage: "understand",
          hintLevel: 0,
          messages: [replyToMessage(reply, "explanation")],
          studentResponses: [],
          updatedAt: new Date().toISOString(),
        });
      }),
    [run, material, topics, diagnosticSession, studyContext, activeSession, persist],
  );

  const submitExplanation = useCallback(
    (text: string) =>
      run(async () => {
        if (!activeSession || !context) return;
        const trimmed = text.trim();
        if (trimmed === "") return;
        const studentMessage = toMessage("student", "student", trimmed);
        const feedbackReply = await tutorProvider.respond(context, trimmed);
        const messages = [
          ...activeSession.messages,
          studentMessage,
          replyToMessage(feedbackReply, "feedback"),
        ];
        const studentResponses = [...activeSession.studentResponses, trimmed];
        let stage = activeSession.stage;
        if (activeSession.stage === "continue") {
          const closingReply = await tutorProvider.closing(context);
          messages.push(replyToMessage(closingReply, "note"));
        } else {
          stage = "practise";
        }
        persist({
          ...activeSession,
          stage,
          hintLevel: 0,
          messages,
          studentResponses,
          updatedAt: new Date().toISOString(),
        });
      }),
    [run, activeSession, context, persist],
  );

  const requestHint = useCallback(
    () =>
      run(async () => {
        if (!activeSession || !context) return;
        const level = Math.min(3, activeSession.hintLevel + 1);
        if (level === activeSession.hintLevel) return;
        const lastStudent =
          activeSession.studentResponses[activeSession.studentResponses.length - 1] ?? "";
        const reply = await tutorProvider.hint(
          context,
          level as 1 | 2 | 3,
          lastStudent,
        );
        persist({
          ...activeSession,
          hintLevel: level,
          messages: [...activeSession.messages, replyToMessage(reply, "hint")],
          updatedAt: new Date().toISOString(),
        });
      }),
    [run, activeSession, context, persist],
  );

  const retry = useCallback(() => {
    if (!activeSession) return;
    persist({
      ...activeSession,
      stage: "understand",
      hintLevel: 0,
      messages: [
        ...activeSession.messages,
        toMessage(
          "tutor",
          "prompt",
          "Try again — explain it in your own words, using the hint if you got one. Keyword feedback is only a rough check, so compare your words with the source sentence.",
        ),
      ],
      updatedAt: new Date().toISOString(),
    });
  }, [activeSession, persist]);

  const askFollowUp = useCallback(
    () =>
      run(async () => {
        if (!activeSession || !context) return;
        const reply = await tutorProvider.followUp(context);
        persist({
          ...activeSession,
          stage: "continue",
          hintLevel: 0,
          messages: [...activeSession.messages, replyToMessage(reply, "followup")],
          updatedAt: new Date().toISOString(),
        });
      }),
    [run, activeSession, context, persist],
  );

  const chooseAnotherTopic = useCallback(() => {
    if (!activeSession) return;
    persist({
      ...activeSession,
      topicId: null,
      stage: "choose-topic",
      hintLevel: 0,
      messages: [],
      studentResponses: [],
      updatedAt: new Date().toISOString(),
    });
  }, [activeSession, persist]);

  const setLanguage = useCallback(
    (language: TutorLanguage) => {
      if (activeSession) {
        persist({
          ...activeSession,
          language,
          updatedAt: new Date().toISOString(),
        });
      } else if (material) {
        persist(freshSession(material, language));
      }
    },
    [activeSession, material, persist],
  );

  return {
    material,
    topics,
    summaries,
    session: activeSession,
    context,
    busy,
    saveWarning,
    diagnosticAvailable,
    language: (activeSession?.language ?? "en") as TutorLanguage,
    selectTopic,
    submitExplanation,
    requestHint,
    retry,
    askFollowUp,
    chooseAnotherTopic,
    setLanguage,
  };
}
