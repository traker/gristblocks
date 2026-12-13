/**
 * GristBlocks Studio — P5.7.3.B : frontière minimale avec l'hôte Grist.
 *
 * ## Rôle
 *
 * Détecter un **contexte widget Grist** et y appeler `grist.ready()`.
 * Rien d'autre : aucune donnée, aucune Query, aucun abonnement.
 *
 * ## ⚠️ Le SDK seul ne tranche pas
 *
 * Le SDK Grist est chargé par une balise `<script>` dans
 * `gristblocks-studio.html`. Or cette balise s'exécute **aussi en standalone**
 * : `window.grist` y est donc défini, sans qu'aucun hôte n'écoute.
 *
 * Appeler `ready()` dans ce cas enverrait un message à personne. La présence
 * du SDK est donc nécessaire, mais elle ne dit pas si un hôte écoute.
 *
 * ## Le critère retenu : le widget est le DÉFAUT (décision P5.7.5.C)
 *
 * Le contrat widget est le mode NORMAL du Studio : il suffit que le SDK soit
 * chargé, et la page appelle `ready()`. C'est `?demo=1` qui DÉCLARE le
 * standalone de démonstration — un mode d'essai explicite, où le Studio
 * n'attend aucun hôte.
 *
 * Les signaux ÉCARTÉS, avec leur raison :
 *
 *   | Signal                  | Pourquoi il ne suffit pas                    |
 *   |-------------------------|----------------------------------------------|
 *   | `?access=full`          | injecté par Grist, mais forgeable            |
 *   | `window.parent !== self`| vrai pour toute iframe, Grist ou non         |
 *   | timeout sur `ready()`   | laisserait une promesse en suspens           |
 *   | `window.grist`          | insuffisant SEUL à distinguer un hôte réel   |
 *   |                         | — d'où `?demo=1`, qui tranche dans l'autre   |
 *   |                         | sens (cf. ci-dessous)                        |
 *
 * ⚠️ Ce critère n'est PAS une frontière de sécurité : `?demo=1` ne protège
 * rien, il évite seulement d'appeler `ready()` dans une page d'essai.
 */

/**
 * Paramètre d'URL déclarant le standalone de DÉMONSTRATION (décision P5.7.5.C).
 *
 * Quand il vaut `1`, la page n'est PAS un widget : aucun `ready()` n'est émis.
 * C'est le SEUL discriminant — le widget étant le défaut.
 */
export const DEMO_FLAG = "demo";

/**
 * `gbWidget=1` — clé HISTORIQUE, conservée pour compatibilité.
 *
 * Elle n'a plus d'effet : le mode widget étant le défaut, la forcer revient à
 * ne rien faire. Elle reste exportée pour que les appels existants compilent.
 */
export const WIDGET_FLAG = "gbWidget";

/**
 * Marqueur global historique — plus utilisé par le critère (le widget est le
 * défaut), conservé pour compatibilité avec d'éventuelles pages hôtes.
 */
export const WIDGET_MARKER = "__GRISTBLOCKS_WIDGET__";

/** Signature minimale du SDK, réduite à ce qui est réellement utilisé. */
interface GristSdk {
  ready: (options?: {
    requiredAccess?: string;
    /** ⚠️ P7.18 — ajoute « Open configuration » (panneau + menu de section). */
    onEditOptions?: () => void;
  }) => void | Promise<void> | undefined;
  onOptions?: (callback: (options: unknown) => void) => void;
}

/**
 * Vrai si la page se déclare comme widget Grist.
 *
 * Le SDK doit être chargé — sans lui, aucun hôte n'est joignable. Le mode
 * widget est ensuite le DÉFAUT : seul `?demo=1` l'exclut explicitement.
 */
export function isGristWidgetContext(search?: string): boolean {
  if (typeof window === "undefined") return false;

  // 1. Le SDK doit être chargé — sans lui, rien n'est possible.
  const sdk = (window as unknown as { grist?: GristSdk }).grist;
  if (!sdk || typeof sdk.ready !== "function") return false;

  // 2. `?demo=1` déclare le standalone de démonstration : PAS un widget.
  const query =
    search ?? (typeof window !== "undefined" ? window.location.search : "");
  const demo = new URLSearchParams(query).get(DEMO_FLAG) === "1";
  if (demo) return false;

  // 3. Sinon, le contrat widget s'applique par défaut.
  return true;
}

/**
 * Initialise la frontière Grist — **une seule fois**.
 *
 * `grist.ready()` ne doit pas être appelé plusieurs fois : l'appel est
 * mémoïsé. Rend `true` si l'initialisation a bien eu lieu.
 *
 * Aucune exception n'est propagée : un Studio standalone, ou un hôte
 * silencieux, ne doit pas casser la page.
 */
let readyPromise: Promise<boolean> | null = null;

/**
 * ⚠️ P7.17 — DERNIÈRES OPTIONS DE WIDGET reçues de Grist.
 *
 * `onOptions` doit être branché AVANT `ready()` : Grist envoie les options
 * initiales dans la réponse au `ready`, et un abonnement tardif les manque.
 * On les mémorise ici pour que le Studio puisse les lire au démarrage.
 */
let latestOptions: unknown = null;

/**
 * ⚠️ P7.18 — « Open configuration » de Grist.
 *
 * `ready({ onEditOptions })` fait apparaître ce bouton dans le panneau et le
 * menu de la section. Le handler est enregistré par le Studio après montage :
 * `ready()` est appelé avant, donc on passe par une variable relue à l'appel.
 */
let editOptionsHandler: (() => void) | null = null;

export function setEditOptionsHandler(handler: (() => void) | null): void {
  editOptionsHandler = handler;
}

export function getLatestGristOptions(): unknown {
  return latestOptions;
}

export function initGristHost(search?: string): Promise<boolean> {
  if (readyPromise) return readyPromise;

  readyPromise = (async () => {
    if (!isGristWidgetContext(search)) return false;

    const sdk = (window as unknown as { grist?: GristSdk }).grist!;
    try {
      /*
        ⚠️ `ready()` NE RETOURNE PAS de promesse dans cette version du SDK :
        `await` sur `undefined` ne lève pas, il passe simplement. On ne peut
        donc RIEN conclure sur l'autorisation — seulement constater que
        l'appel a été émis.

        On ne promet donc pas « connexion établie » : le log dit uniquement
        que l'appel a été fait.
      */
      // ⚠️ AVANT `ready()` : sinon les options initiales sont perdues.
      const onOptions = (sdk as unknown as { onOptions?: (cb: (options: unknown) => void) => void }).onOptions;
      if (typeof onOptions === "function") {
        onOptions((options) => {
          latestOptions = options;
        });
      }

      const retour = sdk.ready({
        requiredAccess: "full",
        /*
          ⚠️ Le handler est enregistré plus tard par le Studio ; `ready` doit
          recevoir la fonction MAINTENANT, elle relit la variable à l'appel.
        */
        onEditOptions: () => {
          editOptionsHandler?.();
        },
      });

      /*
        Le SDK réel rend `undefined`. Mais un autre SDK, ou une version future,
        POURRAIT rendre une promesse. On la capte alors pour éviter une
        rejection NON GÉRÉE, qui ferait tomber le processus hôte.

        ⚠️ On ne conclut toujours RIEN sur l'autorisation : une promesse
        résolue ne prouve pas que l'accès a été accordé, et le SDK actuel
        n'en fournit aucune.
      */
      if (retour && typeof (retour as Promise<unknown>).then === "function") {
        (retour as Promise<unknown>).catch(() => {
          /* refus de l'hôte : sans effet sur le Studio */
        });
      }

      // eslint-disable-next-line no-console
      console.log("[GristBlocks] ready() appelé", {
        widget: true,
        retour: retour === undefined ? "undefined (pas de promesse)" : typeof retour,
      });
      return true;
    } catch (e) {
      // Un hôte absent ne doit PAS casser le Studio.
      // eslint-disable-next-line no-console
      console.log("[GristBlocks] ready() a LEVÉ", String(e));
      return false;
    }
  })();

  return readyPromise;
}

/** Réinitialise la mémoïsation — RÉSERVÉ AUX TESTS. */
export function __resetGristHostForTests(): void {
  readyPromise = null;
}
