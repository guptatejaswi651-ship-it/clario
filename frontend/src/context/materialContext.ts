import { createContext } from "react";
import type {
  ExtractedMaterial,
  ExtractedTopic,
  StudyContext,
} from "../types/material";

export interface MaterialContextValue {
  material: ExtractedMaterial | null;
  topics: ExtractedTopic[];
  selectedTopicIds: string[];
  studyContext: StudyContext | null;
  storageWarning: string | null;
  setMaterial: (
    material: ExtractedMaterial,
    topics: ExtractedTopic[],
    studyContext: StudyContext | null,
  ) => void;
  setStudyContext: (studyContext: StudyContext | null) => void;
  toggleTopic: (id: string) => void;
  selectAllTopics: () => void;
  selectNoTopics: () => void;
  clearMaterial: () => void;
}

export const MaterialContext = createContext<MaterialContextValue | null>(null);
