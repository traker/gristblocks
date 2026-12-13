/**
 * GristBlocks — P7.18 : barre Runtime épurée.
 *
 * En widget Grist, l'accès au Studio passe par « Open configuration » : le
 * bouton ne doit PAS apparaître. Hors widget (dev), il reste disponible.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import * as React from "react";
import { render, cleanup } from "@testing-library/react";
import RuntimeBar from "./runtimeBar";

afterEach(cleanup);

test("affiche le nom de l'interface", () => {
  const { getByTestId } = render(
    <RuntimeBar interfaceName="Interface 3" onOpenStudio={() => {}} />
  );
  expect(getByTestId("gristblocks-runtime-bar").textContent).toContain("Interface 3");
});

test("⚠️ pas de bouton Studio quand showStudioButton = false", () => {
  const { queryByTestId, getByTestId } = render(
    <RuntimeBar interfaceName="Interface 3" onOpenStudio={() => {}} showStudioButton={false} />
  );
  expect(getByTestId("gristblocks-runtime-bar")).toBeTruthy();
  expect(queryByTestId("gristblocks-open-studio")).toBeNull();
});

test("bouton Studio conservé hors widget", () => {
  const { getByTestId } = render(
    <RuntimeBar interfaceName={null} onOpenStudio={() => {}} showStudioButton />
  );
  expect(getByTestId("gristblocks-open-studio")).toBeTruthy();
});
