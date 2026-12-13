/**
 * GristBlocks — P7.24 : modèle Gantt aligné sur `gantt-task-react`.
 */
import {
  buildGanttTasks,
  normalizeProgress,
  normalizeType,
  parseDependencies,
} from "./gbGantt";

const FIELDS = {
  task: "name",
  start: "start",
  end: "end",
  progress: "progress",
  id: "id",
  type: "type",
  project: "project",
  dependencies: "dependencies",
  hideChildren: "hideChildren",
  displayOrder: "displayOrder",
};

describe("normalisations", () => {
  test("progress 0-1 et 0-100", () => {
    expect(normalizeProgress(0.4)).toBe(40);
    expect(normalizeProgress(40)).toBe(40);
    expect(normalizeProgress(150)).toBe(100);
    expect(normalizeProgress("n/a")).toBe(0);
  });

  test("dépendances CSV / tableau", () => {
    expect(parseDependencies("1, 2;3")).toEqual(["1", "2", "3"]);
    expect(parseDependencies(["a", "b"])).toEqual(["a", "b"]);
    expect(parseDependencies("")).toEqual([]);
  });

  test("type natif", () => {
    expect(normalizeType("milestone")).toBe("milestone");
    expect(normalizeType("PROJECT")).toBe("project");
    expect(normalizeType("autre")).toBe("task");
  });
});

describe("buildGanttTasks", () => {
  test("tâche complète au modèle natif", () => {
    const result = buildGanttTasks(
      [
        {
          id: "a",
          name: "Conception",
          start: "2026-01-05",
          end: "2026-01-12",
          progress: 80,
          type: "task",
          project: "Phase 1",
          dependencies: "x,y",
          hideChildren: true,
          displayOrder: 3,
        },
      ],
      FIELDS
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const task = result.tasks[0];
    expect(task).toMatchObject({
      id: "a",
      name: "Conception",
      progress: 80,
      type: "task",
      project: "Phase 1",
      dependencies: ["x", "y"],
      hideChildren: true,
      displayOrder: 3,
    });
    expect(task.start).toBeInstanceOf(Date);
    expect(task.end.getTime()).toBeGreaterThan(task.start.getTime());
  });

  test("id de repli unique et ordre d'affichage", () => {
    const result = buildGanttTasks(
      [
        { name: "A", start: "2026-01-01" },
        { name: "B", start: "2026-01-02" },
      ],
      FIELDS
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tasks.map((task) => task.id)).toEqual(["t1", "t2"]);
    expect(result.tasks.map((task) => task.displayOrder)).toEqual([0, 1]);
  });

  test("fin absente = +1 jour ; secondes Grist", () => {
    const result = buildGanttTasks([{ name: "S", start: 1767225600 }], FIELDS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tasks[0].end.getTime() - result.tasks[0].start.getTime()).toBe(86400000);
  });

  test("aucune date valide → refus", () => {
    expect(buildGanttTasks([{ name: "X", start: "pas une date" }], FIELDS).ok).toBe(false);
  });
});
