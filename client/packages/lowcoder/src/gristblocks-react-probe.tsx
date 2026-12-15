import React from "react";
import { createRoot } from "react-dom/client";

createRoot(document.getElementById("root")!).render(
  <div style={{ padding: 32, fontFamily: "sans-serif" }}>
    <h1>GristBlocks — React OK</h1>
    <p>React fonctionne avec le serveur Vite indépendant.</p>
  </div>
);
