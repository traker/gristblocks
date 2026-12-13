/**
 * GristBlocks — P7.32 : passerelle « navigation entre interfaces ».
 *
 * Les items du composant `navigation` peuvent cibler une **interface stockée**
 * (table `Gristblocks_Interfaces`) au lieu d'une page d'application.
 *
 * - le Studio enregistre la liste courante (`setInterfaceListProvider`) ;
 * - un item publie `gristblocks:open-interface` (événement DOM) ;
 * - le Studio écoute et déclenche la sélection protégée
 *   (`requestSelectInterface`, dialogue « Enregistrer / Abandonner »).
 */

export const OPEN_INTERFACE_EVENT = "gristblocks:open-interface";

export interface InterfaceChoice {
  readonly id: number;
  readonly nom: string;
}

type Provider = () => readonly InterfaceChoice[];

let provider: Provider | null = null;

export function setInterfaceListProvider(next: Provider | null): void {
  provider = next;
}

export function getInterfaceChoices(): readonly InterfaceChoice[] {
  try {
    return provider?.() ?? [];
  } catch {
    return [];
  }
}

/** Demande l'ouverture d'une interface (id stocké dans Grist). */
export function requestOpenInterface(id: string | number): void {
  const numeric = Number(id);
  if (!Number.isFinite(numeric) || numeric <= 0) return;
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(OPEN_INTERFACE_EVENT, { detail: { id: numeric } })
  );
}

export function subscribeOpenInterface(handler: (id: number) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const listener = (event: Event) => {
    const id = Number((event as CustomEvent<{ id?: number }>).detail?.id);
    if (Number.isFinite(id) && id > 0) handler(id);
  };
  window.addEventListener(OPEN_INTERFACE_EVENT, listener);
  return () => window.removeEventListener(OPEN_INTERFACE_EVENT, listener);
}