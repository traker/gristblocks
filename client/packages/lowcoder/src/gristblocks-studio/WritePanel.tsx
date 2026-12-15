/**
 * GristBlocks — P8 / C2 : panneau « Écriture » du Studio.
 *
 * ## Rôle
 *
 * Déclarer ce qu'un **nom de règle** fait : table, opération, colonnes
 * écrites et composants sources. C'est le chaînon manquant entre le DSL (qui
 * n'émet qu'un nom) et Grist (qui reçoit l'écriture).
 *
 * ## ⚠️ Composant CONTRÔLÉ, et volontairement bête
 *
 * Il ne lit ni ne persiste rien :
 *
 *   - le brouillon vient de `props.draft`, les modifications remontent par
 *     `props.onChange` ;
 *   - il ne touche pas au DSL, ni à `docApi`, ni à la garde ;
 *   - l'enregistrement est celui de l'INTERFACE (bouton « Enregistrer »), donc
 *     un seul geste persiste le DSL et les règles ensemble.
 *
 * Cette séparation est ce qui le rend testable sans Studio, sans Grist et sans
 * moteur de composants.
 *
 * ## Validation
 *
 * À chaque modification, le brouillon est converti par `draftToConfig` — le
 * MÊME schéma que l'enregistrement. Le message affiché est donc celui qui
 * bloquerait réellement la sauvegarde, jamais un avis parallèle.
 */
import React from "react";
import { draftToConfig, draftWarning, emptyEventDraft, emptyFieldDraft, type EventDraft, type FieldDraft, type WriteDraft, declaredRuleNames, triggersOf, usagesWithoutRule, type HostEventUsage, columnTypeOf, columnsOf, type SchemaCatalog } from "@gristblocks/grist-bridge";
import type { WriteOperation } from "@gristblocks/grist-bridge";




export type WritePanelProps = {
  /** Brouillon courant (source de vérité de l'édition). */
  readonly draft: WriteDraft;
  /** Remonte chaque modification — le parent décide de la conserver. */
  readonly onChange: (next: WriteDraft) => void;
  /** Noms des composants saisissables de l'interface (porteurs d'un `value`). */
  readonly components: readonly string[];
  /**
   * Déclencheurs relevés dans le DSL (composant → nom émis).
   *
   * ⚠️ C'est ce qui rend le lien VISIBLE : sans lui, l'auteur doit se souvenir
   * qu'il a tapé « saveProject » dans l'action d'un bouton. Avec lui, le
   * panneau dit qui déclenche la règle — et signale une faute de frappe.
   */
  readonly usages?: readonly HostEventUsage[];
  /**
   * Catalogue des tables/colonnes du document (schéma Grist), pour proposer des
   * listes au lieu d'une saisie à l'aveugle.
   *
   * ⚠️ Les listes ne VERROUILLENT rien : ce sont des `datalist`. Une table ou
   * une colonne absente du catalogue reste saisissable (droits, schéma modifié
   * depuis le chargement) — on signale, on n'interdit pas.
   */
  readonly catalog?: SchemaCatalog | null;
  /**
   * Information d'environnement, affichée en tête (ex. « hors document Grist,
   * rien ne sera enregistré »).
   *
   * ⚠️ Ce n'est PAS un mode lecture seule : le brouillon est un état LOCAL, il
   * reste éditable sans Grist. Seul l'ENREGISTREMENT exige un document. On
   * n'empêche donc pas l'auteur de préparer ses règles en démonstration.
   */
  readonly notice?: string | null;
  /** Message de stockage (règles illisibles), affiché en tête si présent. */
  readonly problem?: string | null;
};

// ---------------------------------------------------------------------------
// Mises à jour immuables
// ---------------------------------------------------------------------------

function withEvent(draft: WriteDraft, index: number, patch: Partial<EventDraft>): WriteDraft {
  return {
    events: draft.events.map((event, i) => (i === index ? { ...event, ...patch } : event)),
  };
}

function withField(
  draft: WriteDraft,
  eventIndex: number,
  fieldIndex: number,
  patch: Partial<FieldDraft>
): WriteDraft {
  return {
    events: draft.events.map((event, i) =>
      i === eventIndex
        ? {
            ...event,
            fields: event.fields.map((field, j) =>
              j === fieldIndex ? { ...field, ...patch } : field
            ),
          }
        : event
    ),
  };
}

// ---------------------------------------------------------------------------
// Styles minimaux (aucune dépendance : le panneau reste autonome)
// ---------------------------------------------------------------------------

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  color: "#555",
  display: "block",
  marginBottom: 2,
};
const inputStyle: React.CSSProperties = {
  fontSize: 12,
  padding: "3px 6px",
  border: "1px solid #d9d9d9",
  borderRadius: 4,
  minWidth: 140,
};
const rowStyle: React.CSSProperties = {
  display: "flex",
  gap: 12,
  alignItems: "flex-end",
  flexWrap: "wrap",
  marginBottom: 10,
};
const buttonStyle: React.CSSProperties = {
  fontSize: 12,
  padding: "3px 10px",
  borderRadius: 4,
  border: "1px solid #d9d9d9",
  background: "#fff",
  cursor: "pointer",
};

// ---------------------------------------------------------------------------
// Panneau
// ---------------------------------------------------------------------------

export function WritePanel(props: WritePanelProps) {
  const { draft, onChange, components, notice, problem, usages = [], catalog = null } = props;
  const [selected, setSelected] = React.useState(0);

  const validation = draftToConfig(draft);

  /*
    ⚠️ Les deux diagnostics qui manquaient, calculés sur la configuration
    VALIDE du brouillon (un brouillon invalide n'a pas de noms à confronter) :

      - `orphelins` : le DSL émet un nom qu'aucune règle ne porte — la faute de
        frappe, qui produisait un bouton muet ;
      - `reglesMortes` : une règle que personne n'émet.

    Ce ne sont PAS des refus : on informe. Une règle peut précéder son bouton.
  */
  const declaredNames = declaredRuleNames(draft.events.map((candidate) => candidate.name));
  const orphelins = usagesWithoutRule(usages, declaredNames);

  /*
    ⚠️ Validation PAR RÈGLE, pas seulement globale.

    Défaut mesuré : une règle incomplète ailleurs (un ancien « projet » sans
    table) affichait « nom de table invalide » alors qu'on éditait une AUTRE
    règle — message exact, mais attribué au mauvais objet.

    On valide donc chaque règle séparément : le message affiché concerne celle
    qu'on édite, et l'incomplétude des autres est annoncée nommément.
  */
  const parRegle = draft.events.map((candidate) => draftToConfig({ events: [candidate] }));
  const nomsEnDouble = declaredNames.length < draft.events.filter((e) => e.name.trim() !== "").length;
  const index = Math.min(selected, Math.max(0, draft.events.length - 1));
  /*
    ⚠️ Calculées APRÈS `index` : un `const` n'est pas hissé, et l'utiliser avant
    sa déclaration lève (« cannot access before initialization »).
  */
  const erreursDesAutres = draft.events
    .map((candidate, i) => {
      if (i === index) return null;
      const resultat = parRegle[i];
      if (resultat.ok) return null;
      const nom = candidate.name.trim() || "(sans nom)";
      return `« ${nom} » : ${resultat.message}`;
    })
    .filter((message): message is string => message !== null);

  const event: EventDraft | undefined = draft.events[index];
  /** Déclencheurs de la règle affichée (relus dans le DSL à chaque rendu). */
  const declencheurs = event ? triggersOf(usages, event.name.trim()) : [];

  /** Colonnes proposables pour la table de la règle affichée. */
  const colonnesDisponibles = event ? columnsOf(catalog, event.table) : [];

  /** Table saisie absente du catalogue : signalée, jamais bloquée. */
  const tableInconnue =
    catalog !== null &&
    catalog.tables.length > 0 &&
    event !== undefined &&
    event.table.trim() !== "" &&
    !catalog.tables.includes(event.table.trim());

  /** Message affiché : celui de la règle ÉDITÉE d'abord, les autres ensuite. */
  const erreurCourante = event && !parRegle[index]?.ok ? parRegle[index] : null;
  const messageValidation = (() => {
    if (nomsEnDouble) return { ok: false, texte: "Deux règles portent le même nom." };
    if (erreurCourante && !erreurCourante.ok) {
      return { ok: false, texte: erreurCourante.message };
    }
    if (erreursDesAutres.length > 0) {
      return {
        ok: false,
        texte: `Règle incomplète — ${erreursDesAutres[0]}`,
      };
    }
    if (draft.events.length === 0) {
      return { ok: true, texte: "Aucune règle : ce déclencheur n'écrira rien." };
    }
    return { ok: true, texte: "Règles valides — elles seront enregistrées avec l'interface." };
  })();

  const ajouterEvenement = () => {
    const base = "evenement";
    let n = 1;
    while (draft.events.some((candidate) => candidate.name === `${base}${n}`)) n += 1;
    onChange({ events: [...draft.events, emptyEventDraft(`${base}${n}`)] });
    setSelected(draft.events.length);
  };

  const supprimerEvenement = () => {
    if (!event) return;
    onChange({ events: draft.events.filter((_, i) => i !== index) });
    setSelected(Math.max(0, index - 1));
  };

  return (
    <div
      data-testid="gristblocks-write-panel"
      style={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        padding: 12,
        fontFamily: "sans-serif",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ fontSize: 12, color: "#666" }}>
        Deux choses distinctes : l'<b>événement du composant</b> (« clic »,
        « changement »…) est le <i>déclencheur</i> ; la <b>règle</b> décrite ici
        est l'<i>effet</i>. Le lien est un <b>nom</b> : dans l'inspecteur du
        composant, choisissez l'action <b>« Trigger host event »</b> — la liste
        des règles déclarées s'y trouve.
      </div>

      {problem ? (
        <div
          data-testid="gristblocks-write-problem"
          style={{
            fontSize: 12,
            color: "#b3261e",
            background: "#fdecea",
            border: "1px solid #f5c2c0",
            borderRadius: 4,
            padding: "6px 8px",
          }}
        >
          Règles stockées illisibles — écriture désactivée : {problem}
        </div>
      ) : null}

      {orphelins.length > 0 ? (
        <div
          data-testid="gristblocks-write-orphans"
          style={{
            fontSize: 12,
            color: "#b3261e",
            background: "#fdecea",
            border: "1px solid #f5c2c0",
            borderRadius: 4,
            padding: "6px 8px",
          }}
        >
          Aucune règle ne porte ce nom :{" "}
          {orphelins.map((usage) => `« ${usage.rule} » (${usage.component} → ${usage.event})`).join(", ")}
          . Le déclencheur ne fera rien — vérifiez l'orthographe dans l'inspecteur du composant.
        </div>
      ) : null}

      {notice ? (
        <div data-testid="gristblocks-write-notice" style={{ fontSize: 12, color: "#8a6d3b" }}>
          {notice}
        </div>
      ) : null}

      {/*
        ⚠️ Validation EN TÊTE : c'est le message qui bloque l'enregistrement
        (celui du schéma). Placé en bas d'un panneau défilant, il serait
        invisible au moment où l'auteur tape — c'est-à-dire au pire moment.
      */}
      <div
        data-testid="gristblocks-write-validation"
        style={{
          fontSize: 12,
          color: messageValidation.ok ? "#2e7d32" : "#b3261e",
          /*
            ⚠️ COLLÉ en haut : le panneau défile (beaucoup de colonnes), et la
            saisie d'un champ fait défiler jusqu'à lui. Un message qui sort de
            l'écran pendant qu'on corrige ne sert à rien.
          */
          position: "sticky",
          top: 0,
          zIndex: 1,
          background: "#fff",
          padding: "4px 0",
        }}
      >
        {messageValidation.ok
          ? messageValidation.texte
          : `À corriger : ${messageValidation.texte}`}
      </div>

      {/* --- Sélection de la règle ----------------------------------- */}
      <div style={rowStyle}>
        <div>
          <label style={labelStyle} htmlFor="gb-write-event-select">
            Règle
          </label>
          <select
            id="gb-write-event-select"
            data-testid="gristblocks-write-event-select"
            style={inputStyle}
            value={event ? String(index) : ""}
            disabled={draft.events.length === 0}
            onChange={(e) => setSelected(Number(e.target.value))}
          >
            {draft.events.length === 0 ? <option value="">(aucune)</option> : null}
            {draft.events.map((candidate, i) => (
              <option key={i} value={String(i)}>
                {candidate.name || "(sans nom)"}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          data-testid="gristblocks-write-add-event"
          style={buttonStyle}
          onClick={ajouterEvenement}
        >
          + Règle
        </button>

        <button
          type="button"
          data-testid="gristblocks-write-remove-event"
          style={buttonStyle}
          disabled={!event}
          onClick={supprimerEvenement}
        >
          Supprimer
        </button>
      </div>

      {!event ? (
        <div style={{ fontSize: 12, color: "#888", padding: "8px 0" }}>
          Aucune règle. « + Règle » en crée une.
        </div>
      ) : (
        <>
          {draftWarning(event) ? (
            <div
              data-testid="gristblocks-write-warning"
              style={{ fontSize: 12, color: "#8a6d3b" }}
            >
              ⚠ {draftWarning(event)}
            </div>
          ) : null}

          {/* --- Identité de la règle -------------------------------- */}
          <div style={rowStyle}>
            <div>
              <label style={labelStyle} htmlFor="gb-write-name">
                Nom de la règle
              </label>
              <input
                id="gb-write-name"
                data-testid="gristblocks-write-name"
                style={inputStyle}
                value={event.name}
                onChange={(e) => onChange(withEvent(draft, index, { name: e.target.value }))}
              />
            </div>
            <div>
              <label style={labelStyle} htmlFor="gb-write-table">
                Table Grist
              </label>
              <input
                id="gb-write-table"
                data-testid="gristblocks-write-table"
                style={inputStyle}
                placeholder="Projects"
                value={event.table}
                list="gb-write-tables"
                onChange={(e) => onChange(withEvent(draft, index, { table: e.target.value }))}
              />
              {/* Liste de propositions : la valeur reste LIBRE (datalist). */}
              <datalist id="gb-write-tables" data-testid="gristblocks-write-tables">
                {catalog
                  ? catalog.tables.map((table) => <option key={table} value={table} />)
                  : null}
              </datalist>
              {tableInconnue ? (
                <div
                  data-testid="gristblocks-write-unknown-table"
                  style={{ fontSize: 11, color: "#8a6d3b" }}
                >
                  Table absente du document — vérifiez le nom.
                </div>
              ) : null}
            </div>
            <div>
              <label style={labelStyle} htmlFor="gb-write-operation">
                Opération
              </label>
              <select
                id="gb-write-operation"
                data-testid="gristblocks-write-operation"
                style={inputStyle}
                value={event.operation}
                onChange={(e) =>
                  onChange(
                    withEvent(draft, index, {
                      operation: e.target.value as WriteOperation,
                    })
                  )
                }
              >
                <option value="update">Mettre à jour une ligne</option>
                <option value="create">Créer une ligne</option>
              </select>
            </div>
          </div>

          {/*
            ⚠️ « Qui déclenche cette règle ? » — la question que l'auteur se
            pose en la nommant. Réponse immédiate, ou avertissement explicite.
          */}
          <div
            data-testid="gristblocks-write-triggers"
            style={{
              fontSize: 12,
              color: declencheurs.length > 0 ? "#2e7d32" : "#8a6d3b",
            }}
          >
            {declencheurs.length > 0
              ? `Déclencheurs : ${declencheurs
                  .map((usage) => `${usage.component} → ${usage.event}`)
                  .join(", ")}`
              : event.name.trim() === ""
                ? "Renseignez un nom pour voir ses déclencheurs."
                : "Aucun composant ne déclenche cette règle : ajoutez l'action « Trigger host event » dans l'inspecteur d'un bouton, puis choisissez cette règle."}
          </div>

          {event.operation === "update" ? (
            <div style={rowStyle}>
              <div>
                <label style={labelStyle} htmlFor="gb-write-record">
                  Ligne à écrire
                </label>
                <select
                  id="gb-write-record"
                  data-testid="gristblocks-write-record"
                  style={inputStyle}
                  value={event.recordKind}
                  onChange={(e) =>
                    onChange(
                      withEvent(draft, index, {
                        recordKind: e.target.value as EventDraft["recordKind"],
                      })
                    )
                  }
                >
                  <option value="selectedRecord">Ligne sélectionnée dans Grist</option>
                  <option value="row">Ligne courante d'une Query</option>
                </select>
              </div>
              {event.recordKind === "row" ? (
                <div>
                  <label style={labelStyle} htmlFor="gb-write-query">
                    Query
                  </label>
                  <input
                    id="gb-write-query"
                    data-testid="gristblocks-write-query"
                    style={inputStyle}
                    placeholder="q1"
                    value={event.query}
                    onChange={(e) =>
                      onChange(withEvent(draft, index, { query: e.target.value }))
                    }
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          <label style={{ fontSize: 12, color: "#555" }}>
            <input
              type="checkbox"
              data-testid="gristblocks-write-confirm"
              checked={event.confirm}
              onChange={(e) => onChange(withEvent(draft, index, { confirm: e.target.checked }))}
            />{" "}
            Demander confirmation avant d'écrire
          </label>

          {/* --- Colonnes ------------------------------------------- */}
          <div style={{ marginTop: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#333", marginBottom: 4 }}>
              Colonnes écrites
            </div>
            {components.length === 0 ? (
              <div
                data-testid="gristblocks-write-no-components"
                style={{ fontSize: 12, color: "#8a6d3b", marginBottom: 4 }}
              >
                Aucun composant ne porte de valeur dans cette interface : ajoutez
                un champ (Input, Select…) pour pouvoir le choisir.
              </div>
            ) : null}

            {event.fields.length === 0 ? (
              <div style={{ fontSize: 12, color: "#888" }}>Aucune colonne.</div>
            ) : null}

            {event.fields.map((field, fieldIndex) => (
              <div
                /*
                  ⚠️ Clé POSITIONNELLE, jamais la valeur saisie.

                  Défaut mesuré : `key={`${field.column}-${index}`}` remontait la
                  ligne à chaque frappe dans « Colonne Grist » — le champ perdait
                  le focus après UNE lettre. Une liste de lignes ne se réordonne
                  jamais ici : l'index est la bonne identité.
                */
                key={fieldIndex}
                data-testid={`gristblocks-write-field-${fieldIndex}`}
                style={{ ...rowStyle, marginBottom: 6 }}
              >
                <div>
                  <label style={labelStyle}>Colonne Grist</label>
                  <input
                    data-testid={`gristblocks-write-field-column-${fieldIndex}`}
                    style={inputStyle}
                    placeholder="ndevis"
                    value={field.column}
                    list={`gb-write-columns-${fieldIndex}`}
                    onChange={(e) =>
                      onChange(withField(draft, index, fieldIndex, { column: e.target.value }))
                    }
                  />
                  <datalist
                    id={`gb-write-columns-${fieldIndex}`}
                    data-testid={`gristblocks-write-columns-${fieldIndex}`}
                  >
                    {colonnesDisponibles.map((column) => (
                      <option key={column} value={column} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label style={labelStyle}>Composant</label>
                  <select
                    data-testid={`gristblocks-write-field-component-${fieldIndex}`}
                    style={inputStyle}
                    value={field.component}
                    onChange={(e) =>
                      onChange(withField(draft, index, fieldIndex, { component: e.target.value }))
                    }
                  >
                    <option value="">
                      {components.length === 0 ? "(aucun composant)" : "(choisir)"}
                    </option>
                    {components.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Transformation</label>
                  <select
                    data-testid={`gristblocks-write-field-transform-${fieldIndex}`}
                    style={inputStyle}
                    value={field.transform}
                    onChange={(e) =>
                      onChange(
                        withField(draft, index, fieldIndex, {
                          transform: e.target.value as FieldDraft["transform"],
                        })
                      )
                    }
                  >
                    <option value="none">Aucune</option>
                    <option value="booleanFromLabels">Libellés → booléen</option>
                  </select>
                </div>

                {/* Colonne booléenne SANS transformation : échouera à l'écriture. */}
                {field.transform === "none" &&
                columnTypeOf(catalog, event.table, field.column) === "Bool" ? (
                  <div
                    data-testid={`gristblocks-write-bool-hint-${fieldIndex}`}
                    style={{ fontSize: 11, color: "#8a6d3b", width: "100%" }}
                  >
                    Colonne booléenne : choisissez « Libellés → booléen », sinon la
                    valeur sera refusée à l'écriture.
                  </div>
                ) : null}

                {field.transform === "booleanFromLabels" ? (
                  <>
                    <div>
                      <label style={labelStyle}>Libellé « vrai »</label>
                      <input
                        data-testid={`gristblocks-write-field-true-${fieldIndex}`}
                        style={inputStyle}
                        value={field.trueLabel}
                        onChange={(e) =>
                          onChange(
                            withField(draft, index, fieldIndex, { trueLabel: e.target.value })
                          )
                        }
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Libellé « faux »</label>
                      <input
                        data-testid={`gristblocks-write-field-false-${fieldIndex}`}
                        style={inputStyle}
                        value={field.falseLabel}
                        onChange={(e) =>
                          onChange(
                            withField(draft, index, fieldIndex, { falseLabel: e.target.value })
                          )
                        }
                      />
                    </div>
                  </>
                ) : null}

                <button
                  type="button"
                  data-testid={`gristblocks-write-field-remove-${fieldIndex}`}
                  style={buttonStyle}
                  onClick={() =>
                    onChange(
                      withEvent(draft, index, {
                        fields: event.fields.filter((_, j) => j !== fieldIndex),
                      })
                    )
                  }
                >
                  −
                </button>
              </div>
            ))}

            <button
              type="button"
              data-testid="gristblocks-write-add-field"
              style={buttonStyle}
              onClick={() =>
                onChange(
                  withEvent(draft, index, { fields: [...event.fields, emptyFieldDraft()] })
                )
              }
            >
              + Colonne
            </button>
          </div>
        </>
      )}

    </div>
  );
}

export default WritePanel;
