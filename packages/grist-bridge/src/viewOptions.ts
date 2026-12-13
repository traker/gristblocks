/**
 * GristBlocks — P7.17 : OPTIONS DE WIDGET Grist (par vue).
 *
 * Grist stocke, pour chaque **instance de widget** (donc chaque vue/section),
 * un objet d'options accessible au widget :
 *
 *     grist.getOption(key) -> Promise<any>
 *     grist.setOption(key, value) -> Promise<void>
 *
 * On s'en sert pour mémoriser **l'interface à afficher dans cette vue**.
 * Aucune écriture n'est faite hors contexte widget : les helpers rendent
 * `null`/`false` sans SDK.
 */
export const VIEW_INTERFACE_KEY = "gbInterfaceId";

interface GristOptionsApi {
  getOption?: (key: string) => Promise<unknown>;
  setOption?: (key: string, value: unknown) => Promise<void>;
}

function optionsApi(): GristOptionsApi | undefined {
  if (typeof window === "undefined") return undefined;
  const grist = (window as unknown as { grist?: GristOptionsApi }).grist;
  return grist;
}

/** Vrai si le widget peut lire/écrire ses options (contexte Grist). */
export function isViewOptionsAvailable(): boolean {
  const api = optionsApi();
  return typeof api?.getOption === "function" && typeof api?.setOption === "function";
}

/** Interface mémorisée pour cette vue, ou `null`. */
export async function readViewInterfaceId(): Promise<number | null> {
  const api = optionsApi();
  if (typeof api?.getOption !== "function") return null;
  try {
    const raw = await api.getOption(VIEW_INTERFACE_KEY);
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** Mémorise l'interface pour cette vue. Rend `true` si l'écriture a réussi. */
export async function saveViewInterfaceId(id: number): Promise<boolean> {
  const api = optionsApi();
  if (typeof api?.setOption !== "function") return false;
  try {
    await api.setOption(VIEW_INTERFACE_KEY, id);
    return true;
  } catch {
    return false;
  }
}
