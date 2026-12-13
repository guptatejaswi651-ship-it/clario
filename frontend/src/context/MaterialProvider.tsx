import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { MaterialContext, type MaterialContextValue } from "./materialContext";
import {
  clearStoredMaterial,
  loadStoredMaterial,
  saveStoredMaterial,
} from "../services/materialStorage";
import { STORAGE_KEY } from "../types/material";
import type {
  ExtractedMaterial,
  ExtractedTopic,
  StoredMaterial,
  StudyContext,
} from "../types/material";

function toStored(
  material: ExtractedMaterial,
  topics: ExtractedTopic[],
  selectedTopicIds: string[],
  studyContext: StudyContext | null,
): StoredMaterial {
  return {
    version: 1,
    material,
    topics,
    selectedTopicIds,
    studyContext,
    savedAt: new Date().toISOString(),
  };
}

export function MaterialProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<StoredMaterial | null>(() => loadStoredMaterial());
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const persist = useCallback((next: StoredMaterial | null) => {
    setStored(next);
    if (!next) {
      clearStoredMaterial();
      setStorageWarning(null);
      return;
    }
    const outcome = saveStoredMaterial(next);
    setStorageWarning(outcome.warning);
  }, []);

  const setMaterial = useCallback<MaterialContextValue["setMaterial"]>(
    (material, topics, studyContext) => {
      persist(toStored(material, topics, topics.map((t) => t.id), studyContext));
    },
    [persist],
  );

  const update = useCallback(
    (next: StoredMaterial) => {
      setStored(next);
      setStorageWarning(saveStoredMaterial(next).warning);
    },
    [],
  );

  const setStudyContext = useCallback<MaterialContextValue["setStudyContext"]>(
    (studyContext) => {
      if (!stored) return;
      update({ ...stored, studyContext, savedAt: new Date().toISOString() });
    },
    [stored, update],
  );

  const toggleTopic = useCallback(
    (id: string) => {
      if (!stored) return;
      const selectedTopicIds = stored.selectedTopicIds.includes(id)
        ? stored.selectedTopicIds.filter((s) => s !== id)
        : [...stored.selectedTopicIds, id];
      update({ ...stored, selectedTopicIds, savedAt: new Date().toISOString() });
    },
    [stored, update],
  );

  const selectAllTopics = useCallback(() => {
    if (!stored) return;
    update({
      ...stored,
      selectedTopicIds: stored.topics.map((t) => t.id),
      savedAt: new Date().toISOString(),
    });
  }, [stored, update]);

  const selectNoTopics = useCallback(() => {
    if (!stored) return;
    update({ ...stored, selectedTopicIds: [], savedAt: new Date().toISOString() });
  }, [stored, update]);

  const clearMaterial = useCallback(() => persist(null), [persist]);

  // Keep other tabs in sync: adopt whatever another tab saved or cleared.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY) return;
      setStored(loadStoredMaterial());
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo<MaterialContextValue>(
    () => ({
      material: stored?.material ?? null,
      topics: stored?.topics ?? [],
      selectedTopicIds: stored?.selectedTopicIds ?? [],
      studyContext: stored?.studyContext ?? null,
      storageWarning,
      setMaterial,
      setStudyContext,
      toggleTopic,
      selectAllTopics,
      selectNoTopics,
      clearMaterial,
    }),
    [stored, storageWarning, setMaterial, setStudyContext, toggleTopic, selectAllTopics, selectNoTopics, clearMaterial],
  );

  return <MaterialContext.Provider value={value}>{children}</MaterialContext.Provider>;
}
