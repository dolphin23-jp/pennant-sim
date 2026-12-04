import { createContext, useContext } from 'react';

/** Opens the 用語集 (at one term, or at the top). */
export const OpenGlossaryContext = createContext<(termId?: string) => void>(() => {});

export const useOpenGlossary = () => useContext(OpenGlossaryContext);
