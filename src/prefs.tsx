import { createContext, useContext } from "react";

/** Display preferences read by deeply nested components, so they don't have to be passed down. */
export interface Prefs {
  /** Show "#12" (the issue number) on todos. */
  showNumber: boolean;
}

export const PrefsContext = createContext<Prefs>({ showNumber: false });
export const usePrefs = () => useContext(PrefsContext);
