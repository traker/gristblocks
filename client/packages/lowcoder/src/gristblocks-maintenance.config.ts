import type { GristBlocksConfig } from "./gristblocks/gristblocksConfig";

export const gristBlocksConfig: GristBlocksConfig = {
  read: {
    projects: {
      table: "Projects",
      component: "maintenanceQueue",
      columns: {
        recordId: "id",
        Asset: "nom",
        Location: "section",
        Priority: "actif",
        Owner: "ndevis",
      },
      transforms: {
        Priority: {
          type: "booleanLabels",
          trueLabel: "Actif",
          falseLabel: "Inactif",
        },
      },
    },
  },

  write: {
    updateProject: {
      table: "Projects",
      fields: {
        ndevis: {
          component: "requestOwner",
          property: "value",
        },
        actif: {
          component: "requestPriority",
          property: "value",
          transform: {
            type: "booleanFromLabels",
            trueLabel: "Actif",
            falseLabel: "Inactif",
          },
        },
      },
    },
  },

  events: [
    {
      event: "scheduleInspection",
      action: "updateRecord",
      writeBinding: "updateProject",
    },
  ],
};
