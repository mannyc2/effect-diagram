/**
 * A small diagram of each type with a label an author chooses, and the words a picture draws: what a test of
 * a rule Mermaid holds every type to is written with.
 */
import { Picture } from "effect-diagram"
import type { Mark } from "effect-diagram"

/**
 * Each type's diagram, by the type's name, with the label after the word `Name`. Three types are left out. Info has
 * no label. A railroad diagram draws a grammar's text as it is written, so a grammar of HTML can show `&amp;`. The
 * event model's reader stops at a code's `;`, which is its to mend.
 */
export const labelled = (label: string): ReadonlyArray<readonly [type: string, text: string]> => [
  ["agentflow", `agentflow-beta\n  a["Name ${label}"]\n`],
  ["architecture", `architecture-beta\n  service a(server)[Name ${label}]\n`],
  ["block", `block\n  a["Name ${label}"]\n`],
  ["c4", `C4Context\n  Person(a, "Name ${label}")\n  Person(b, "Other")\n  Rel(a, b, "Name ${label}")\n`],
  ["class", `classDiagram\n  class A["Name ${label}"]\n`],
  ["cynefin", `cynefin-beta\n  title Name ${label}\n  complex\n  complicated\n  clear\n  chaotic\n`],
  ["er", `erDiagram\n  A ||--o{ B : "Name ${label}"\n`],
  ["flowchart", `flowchart LR\n  a["Name ${label}"]\n`],
  ["gantt", `gantt\n  Name ${label} :a, 2017-07-20, 1w\n`],
  ["gitGraph", `gitGraph\n  commit id: "Name ${label}"\n`],
  ["ishikawa", `ishikawa-beta\n  Name ${label}\n  Process\n    Out of focus\n`],
  ["journey", `journey\n  Name ${label}: 5: Me\n`],
  ["kanban", `kanban\n  todo[Name ${label}]\n    task[Write]\n`],
  ["mindmap", `mindmap\n  root)Name ${label}(\n`],
  ["packet", `packet\ntitle Name ${label}\n+16: "Source Port"\n`],
  ["pie", `pie\n  "Name ${label}" : 3\n  "Other" : 2\n`],
  ["quadrantChart", `quadrantChart\n  x-axis Urgent --> Not Urgent\n  y-axis Low --> "Name ${label}"\n`],
  ["radar", `---\ntitle: "Name ${label}"\n---\nradar-beta\n  axis m["Math"], s["Science"], e["English"]\n  curve a["Alice"]{85, 90, 80}\n`],
  ["requirement", `requirementDiagram\n  requirement r {\n    id: 1\n    text: "Name ${label}"\n  }\n`],
  ["sankey", `sankey\n\nSource,Name ${label},26.8\n`],
  ["sequence", `sequenceDiagram\n  A->>B: Name ${label}\n`],
  ["state", `stateDiagram-v2\n  a : Name ${label}\n`],
  ["swimlane", `swimlane-beta\n  subgraph Sales\n    lead[Name ${label}]\n  end\n`],
  ["timeline", `timeline\n  title Name ${label}\n  2002 : LinkedIn\n`],
  ["treemap", `treemap-beta\n"Name ${label}"\n    "Item": 10\n`],
  ["treeView", `treeView-beta\n    "Name ${label}"\n        "src"\n`],
  ["usecase", `usecase-beta\nactor User\nLogin\nUser -- "Name ${label}" --> Login\n`],
  ["venn", `venn-beta\n  set A["Name ${label}"]\n  set B["Beta"]\n  union A,B["AB"]\n`],
  ["wardley", `wardley-beta\ntitle Name ${label}\nsize [800, 1000]\n`],
  ["xychart", `xychart\n  title "Name ${label}"\n  x-axis [Q1, Q2]\n  line [25, 45]\n`]
]

/** Each piece of words a picture draws, as one line of text. */
export const wordsOf = (picture: Mark.Picture): ReadonlyArray<string> =>
  picture.marks.flatMap((mark) => (mark.words === undefined ? [] : [mark.words.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")]))

/** A label's words as a drawing sets them, each line it draws a line, with no width to wrap them at. */
export const drawnWords = (label: string): string => Picture.words(label).lines.map((line) => line.runs.map((run) => run.text).join("")).join("\n")

/** The letters and digits of words: marks, tags, signs and spaces aside, which a reader and Pele may set apart differently. */
export const lettersOf = (words: string): string => words.replace(/<[^>]*>/g, "").replace(/[^\p{L}\p{N}]/gu, "")
