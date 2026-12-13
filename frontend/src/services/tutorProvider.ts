import type { TutorReply, TutorTopicContext } from "../types/tutor";

/**
 * Replaceable tutoring boundary. Phase 1 ships only the deterministic
 * implementation; a future AI implementation (served behind a same-origin
 * proxy so no key ever reaches the browser) can implement this same
 * interface without changing callers. All methods are async so an HTTP
 * implementation drops in without signature changes.
 */
export interface TutorProvider {
  /** Simple, grounded explanation of the topic, ending with an explain-in-your-own-words ask. */
  explain(context: TutorTopicContext): Promise<TutorReply>;
  /** Heuristic (keyword-coverage) feedback on a student's own-words explanation. */
  respond(
    context: TutorTopicContext,
    studentText: string,
  ): Promise<TutorReply>;
  /** Progressive hint: level 1 small clue, 2 relevant concept, 3 source sentence. */
  hint(
    context: TutorTopicContext,
    level: 1 | 2 | 3,
    studentText: string,
  ): Promise<TutorReply>;
  /** A follow-up question grounded in another part of the topic section. */
  followUp(context: TutorTopicContext): Promise<TutorReply>;
  /** Short closing message for the round. */
  closing(context: TutorTopicContext): Promise<TutorReply>;
}

export type { TutorReply, TutorTopicContext };
