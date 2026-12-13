import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LowcoderAppView } from "./appView/LowcoderAppView";
import maintenanceControl from "./gristblocks-maintenance.json";
import type { AppViewInstance } from "./appView/AppViewInstance";
import { mapColumns } from "./gristblocks/columnMapping";
import { buildUpdateRecordAction } from "./gristblocks/recordActions";
import { resolveWriteFields } from "./gristblocks/writeBindings";
import { gristBlocksConfig } from "./gristblocks-maintenance.config";

type GristRecord = {
  id: number;
  [key: string]: unknown;
};

type GristColumnData = Record<string, unknown[]>;

declare global {
  interface Window {
    grist?: {
      ready: (options?: object) => void;
      docApi: {
        fetchTable: (tableId: string) => Promise<GristColumnData>;
        applyUserActions: (actions: unknown[]) => Promise<unknown>;
      };
      onRecords: (callback: (records: GristRecord[]) => void) => void;
    };
  }
}

function gristToRows(data: GristColumnData): GristRecord[] {
  const columns = Object.keys(data);
  const count = data.id?.length ?? 0;

  return Array.from(
    { length: count },
    (_, index) =>
      Object.fromEntries(
        columns.map((column) => [column, data[column]?.[index] ?? null]),
      ) as GristRecord,
  );
}

function mapProjectsToLowcoder(rows: GristRecord[]) {
  const binding = gristBlocksConfig.read.projects;

  return mapColumns(rows, binding.columns, binding.transforms);
}

function GristBlocksRuntime() {
  const [dsl, setDsl] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const runtimeRef = React.useRef<AppViewInstance | undefined>(undefined);
  const latestRowsRef = React.useRef<ReturnType<
    typeof mapProjectsToLowcoder
  > | null>(null);
  const [tableRows, setTableRows] = useState<ReturnType<
    typeof mapProjectsToLowcoder
  > | null>(null);

  useEffect(() => {
    const grist = window.grist;

    if (!grist) {
      setError("SDK Grist indisponible");
      return;
    }

    let active = true;
    let initialFetchApplied = false;
    let recordsReceived = false;

    function updateTable(rows: GristRecord[], source: string) {
      if (!active) return;

      const mappedRows = mapProjectsToLowcoder(rows);
      latestRowsRef.current = mappedRows;

      // Initialiser le DSL une seule fois.
      setDsl((previous: any) => {
        if (previous) return previous;

        const initialDsl = structuredClone(maintenanceControl.applicationDSL);

        initialDsl.ui.items.scheduleInspection.comp.onEvent = [
          {
            name: "click",
            handler: {
              compType: "triggerHostEvent",
              comp: {
                name: "scheduleInspection",
              },
            },
          },
        ];

        initialDsl.ui.items.maintenanceQueue.comp.data =
          JSON.stringify(mappedRows);
        initialDsl.ui.items.assetReference.comp.defaultValue =
          "{{maintenanceQueue.selectedRow.Asset}}";
        initialDsl.ui.items.requestOwner.comp.defaultValue =
          "{{maintenanceQueue.selectedRow.Owner}}";
        initialDsl.ui.items.requestPriority.comp.options.manual.manual = [
          { value: "Actif", label: "Actif" },
          { value: "Inactif", label: "Inactif" },
        ];

        initialDsl.ui.items.requestPriority.comp.defaultValue =
          "{{maintenanceQueue.selectedRow.Priority}}";

        console.log("[GristBlocks] DSL initialisé");

        return initialDsl;
      });

      // Les changements suivants passent par le bridge ciblé.
      setTableRows(mappedRows);

      console.log(`[GristBlocks] ${source} : ${mappedRows.length} projets`);
    }

    grist.ready({ requiredAccess: "full" });

    // Écoute les changements de la table liée au widget.
    grist.onRecords((records) => {
      console.log("[GristBlocks] EVENT onRecords", records.length, records[0]);

      recordsReceived = true;
      updateTable(records, "onRecords");
    });

    // Chargement initial de secours.
    grist.docApi
      .fetchTable(gristBlocksConfig.read.projects.table)
      .then((data) => {
        if (!active || recordsReceived || initialFetchApplied) {
          return;
        }

        initialFetchApplied = true;
        updateTable(gristToRows(data), "fetchTable");
      })
      .catch((err) => {
        if (active && !recordsReceived) {
          console.error("[GristBlocks] fetchTable :", err);
          setError(String(err));
        }
      });

    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (dsl) {
      console.log(
        "[GristBlocks] DSL React mis à jour",
        dsl.ui.items.maintenanceQueue.comp.data,
      );
    }
  }, [dsl]);

  useEffect(() => {
    if (!tableRows || !runtimeRef.current) return;

    const updated = runtimeRef.current.updateTableData(
      gristBlocksConfig.read.projects.component,
      tableRows,
    );

    console.log("[GristBlocks] Mise à jour ciblée appliquée :", updated);
  }, [tableRows]);

  if (error) {
    return <div>Erreur GristBlocks : {error}</div>;
  }

  if (!dsl) {
    return <div>Chargement des données Grist…</div>;
  }

  return (
    <LowcoderAppView
      ref={runtimeRef}
      appId="gristblocks-maintenance"
      appDsl={dsl}
      onModuleEventTriggered={(eventName) => {
        console.log("[GristBlocks] Événement reçu :", eventName);
        const eventBinding = gristBlocksConfig.events.find(
          (binding) => binding.event === eventName,
        );

        if (!eventBinding || eventBinding.action !== "updateRecord") {
          return;
        }

        const runtime = runtimeRef.current;
        if (!runtime) return;

        const selectedRow = runtime.getComponentExposedValue(
          "maintenanceQueue",
          "selectedRow",
        );

        const recordId = Number(selectedRow?.recordId);

        if (!Number.isSafeInteger(recordId) || recordId <= 0) {
          console.warn(
            "[GristBlocks] Identifiant Grist invalide :",
            selectedRow,
          );
          return;
        }
        const writeBinding = gristBlocksConfig.write[eventBinding.writeBinding];

        if (!writeBinding) {
          console.error(
            "[GristBlocks] Binding d'écriture introuvable :",
            eventBinding.writeBinding,
          );
          return;
        }
        const resolvedFields = resolveWriteFields(
          writeBinding,
          (component, property) => {
            if (property === "value") {
              return runtime.getComponentValue(component);
            }

            return runtime.getComponentExposedValue(component, property);
          },
        );

        const confirmed = window.confirm(
          `Modifier le projet #${recordId} ?\n\n` +
            `Nouveau ndevis : ${resolvedFields.ndevis}\n` +
            `Actif : ${String(resolvedFields.actif)}\n\n` +
            `Cette action modifiera réellement Grist.`,
        );
        if (!confirmed) return;

        const action = buildUpdateRecordAction(
          writeBinding.table,
          recordId,
          resolvedFields,
        );

        void window
          .grist!.docApi.applyUserActions([action])
          .then(() => {
            console.log("[GristBlocks] UpdateRecord réussi", {
              recordId,
              fields: resolvedFields,
            });
          })
          .catch((error) => {
            console.error("[GristBlocks] Échec UpdateRecord", error);
          });
      }}
      onReady={(instance) => {
        console.log("[GristBlocks] Runtime prêt");

        (window as any).gristblocksRuntime = instance;
        const rows = latestRowsRef.current;

        if (rows) {
          const updated = instance.updateTableData(
            gristBlocksConfig.read.projects.component,
            rows,
          );

          console.log("[GristBlocks] Synchronisation initiale :", updated);
        }
      }}
    />
  );
}

const root = document.getElementById("root");

if (!root) {
  throw new Error("Élément #root introuvable");
}

createRoot(root).render(<GristBlocksRuntime />);
