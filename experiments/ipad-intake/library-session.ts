import { LibraryVault } from "./library-vault";

/** The only live decrypted vault handle for this page. Nothing is published on window. */
export const libraryVault = new LibraryVault();
export function notifyLibraryChanged() {
  window.dispatchEvent(new Event("paperbridge-library-changed"));
}
export function lockLibrary() {
  libraryVault.lock();
  window.dispatchEvent(new Event("paperbridge-library-locked"));
}
