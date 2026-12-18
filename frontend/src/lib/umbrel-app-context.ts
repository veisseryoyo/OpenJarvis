import { createContext, useContext } from 'react';
import type { useHomeAssistant } from './umbrel-home';
import type { Language, Phase } from './umbrel-voice';

export type UmbrelAppContext = {
  configured: boolean;
  checking: boolean;
  recall: boolean;
  setRecall: (on: boolean) => void;
  language: Language;
  setLanguage: (mode: Language) => void;
  refresh: (configured: boolean) => Promise<void>;
  error: string;
  home: ReturnType<typeof useHomeAssistant>;
  call: {
    active: boolean;
    phase: Phase;
    error: string;
    level: number;
    start: () => Promise<void>;
    end: () => void;
    finish: () => void;
    interrupt: () => void;
  };
};

export const UmbrelContext = createContext<UmbrelAppContext | null>(null);
export const useUmbrelContext = () => useContext(UmbrelContext);
