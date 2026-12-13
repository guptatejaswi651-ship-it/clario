import { useContext } from "react";
import { MaterialContext, type MaterialContextValue } from "../context/materialContext";

export function useMaterial(): MaterialContextValue {
  const value = useContext(MaterialContext);
  if (!value) {
    throw new Error("useMaterial must be used within MaterialProvider");
  }
  return value;
}
