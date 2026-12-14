/**
 * GristBlocks — entrée du WIDGET (page statique, sans backend).
 *
 * ## Ce que fait cette page
 *
 * Elle lit l'interface **stockée dans le document Grist** (table
 * `Gristblocks_Interfaces`), la valide par la garde, puis la rend en lecture
 * seule. Aucun serveur Lowcoder n'intervient : tout le code vient du bundle
 * statique, les données et le DSL viennent du document.
 *
 *     Grist (docApi)  ──►  loadInterfaces  ──►  parseDslForStore  ──►  rendu
 *
 * ## ⚠️ Ce que cette page n'est PAS
 *
 * Ce n'est pas le Studio : elle ne modifie rien. Pas d'éditeur, pas de palette,
 * pas d'écriture (l'écriture métier viendra par l'action `triggerHostEvent`,
 * comme dans le Studio, mais ce n'est pas l'objet de cette première version).
 *
 * ## Hors Grist
 *
 * La page s'ouvre quand même et **dit** qu'elle attend un hôte Grist, plutôt
 * que de rester blanche : c'est ce qui rend le bundle vérifiable en local.
 */
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LowcoderAppView } from "./appView/LowcoderAppView";
import {
  deriveGuardCapabilities,
  describeInterfaceProblem,
  initGristHost,
  loadInterfaces,
  parseDslForStore,
  pickStartupInterface,
  type InterfacesDocApi,
} from "@gristblocks/grist-bridge";

type Etat =
  | { readonly statut: "chargement" }
  | { readonly statut: "pret"; readonly dsl: unknown; readonly nom: string }
  | { readonly statut: "message"; readonly texte: string };

/** `docApi` du SDK Grist, tel qu'exposé à un widget. */
function docApiCourant(): InterfacesDocApi | null {
  const sdk = (window as unknown as { grist?: { docApi?: unknown } }).grist;
  const docApi = sdk?.docApi;
  return docApi && typeof docApi === "object" ? (docApi as InterfacesDocApi) : null;
}

function Widget() {
  const [etat, setEtat] = useState<Etat>({ statut: "chargement" });

  useEffect(() => {
    let actif = true;

    void (async () => {
      const pret = await initGristHost();
      if (!actif) return;

      const docApi = docApiCourant();
      if (!pret || !docApi) {
        setEtat({
          statut: "message",
          texte:
            "Ce widget doit être ouvert dans Grist : sans document, il n'y a aucune interface à afficher.",
        });
        return;
      }

      const capacites = deriveGuardCapabilities();
      const lecture = await loadInterfaces(docApi, { guardOptions: capacites });
      if (!actif) return;

      if (lecture.status !== "ok") {
        const raisons: Record<string, string> = {
          "table-missing": "Aucune interface n'a encore été enregistrée dans ce document.",
          empty: "La table des interfaces existe mais ne contient aucune interface.",
          "access-error": "Accès refusé aux interfaces de ce document.",
        };
        /*
          ⚠️ « Unknown forward destination » est la façon dont le SDK dit
          « aucun hôte » : la page a été ouverte hors de Grist (ou sans le
          paramètre d'intégration). L'annoncer comme un refus d'accès serait
          trompeur — c'est une absence, pas un droit manquant.
        */
        const sansHote =
          lecture.status === "access-error" &&
          /forward destination|not connected|no host/i.test(lecture.detail);
        if (sansHote) {
          setEtat({
            statut: "message",
            texte:
              "Cette page doit être ouverte dans Grist : sans document, il n'y a aucune interface à afficher.",
          });
          return;
        }
        const detail =
          lecture.status === "access-error" ? ` (${lecture.detail})` : "";
        setEtat({
          statut: "message",
          texte: `${raisons[lecture.status] ?? "Interfaces illisibles."}${detail}`,
        });
        return;
      }

      if (lecture.problems.length > 0) {
        // Une interface refusée par la garde est SIGNALÉE, jamais rendue.
        console.warn(
          "[GristBlocks] interfaces refusées :",
          lecture.problems.map(describeInterfaceProblem)
        );
      }

      const choix = pickStartupInterface(lecture.interfaces);
      if (!choix) {
        setEtat({
          statut: "message",
          texte: "Aucune interface exploitable dans ce document.",
        });
        return;
      }

      const parse = parseDslForStore(choix.dsl, capacites);
      if (!parse.ok) {
        setEtat({
          statut: "message",
          texte: `Interface « ${choix.nom} » refusée : ${parse.message} (${parse.path})`,
        });
        return;
      }

      setEtat({ statut: "pret", dsl: parse.value, nom: choix.nom });
    })();

    return () => {
      actif = false;
    };
  }, []);

  if (etat.statut === "chargement") {
    return <div style={{ padding: 16, fontFamily: "sans-serif" }}>Chargement de l'interface…</div>;
  }

  if (etat.statut === "message") {
    return (
      <div
        data-testid="gristblocks-widget-message"
        style={{ padding: 16, fontFamily: "sans-serif", color: "#555" }}
      >
        {etat.texte}
      </div>
    );
  }

  return <LowcoderAppView appId={`gristblocks-widget-${etat.nom}`} appDsl={etat.dsl} />;
}

const racine = document.getElementById("root");
if (racine) createRoot(racine).render(<Widget />);
