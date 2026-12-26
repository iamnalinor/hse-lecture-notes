import { useState } from "react";

/**
False until the value first differs from the one the component mounted with, true ever after. What is already on
screen must not fade in, everything that replaces it does.
*/
export const useHasChanged = (value: string): boolean => {
  const [initial] = useState(value);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && value !== initial) {
    setHasChanged(true);
  }
  return hasChanged;
};
