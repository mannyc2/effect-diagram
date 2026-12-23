/**
 * Class diagram. A class is a box: its annotations in guillemets and its name (generics as `<T>`), then a compartment
 * of attributes and one of methods (a member with `(` is a method). A lollipop is an open ring with its name under it.
 * Relations end in the class's own marks, hollow triangles and diamonds and a filled diamond, beside the look's arrow,
 * with their counts beside the ends.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Kit from "@effect-diagram/core/kit/Graph"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { ClassDiagram } from "./model.ts"

const DIAMOND = "M0 0.5L0.5 0.2L1 0.5L0.5 0.8Z"

/** `List~int~` as `List<int>`: a `~` before a name opens, any other closes. */
const generic = (s: string): string => String.replace(String.replace(s, /~(?=[\p{L}\p{N}_])/gu, "<"), /~/g, ">")

export const drawable: Diagram.Drawable<ClassDiagram> = /*#__PURE__*/ graph<ClassDiagram>({
  name: "class",
  kind: "class diagram",
  counts: (m) => [[m.classes.length, "class", "classes"], [m.relations.length, "relation", "relations"]],
  names: (m) => m.classes,
  parts: (m) => [
    ...parts("classes", m.classes, (c) => {
      const { annotations = [], generic: of, id, kind, label: name = id, members = [], namespace } = c
      if (kind === "lollipop") return { in: namespace, shape: "sm-circ", style: { fill: "surface" } }
      const rows = (methods: boolean) =>
        Array.map(Array.filter(members, (m) => String.includes(m, "(") === methods), (m) => [generic(m)])
      const words = [...Array.map(annotations, (a) => `«${a}»`), generic(of === undefined ? name : `${name}~${of}~`)]
      return {
        in: namespace,
        label: Array.join(words, "\n"),
        sections: [rows(false), rows(true)]
      }
    }),
    ...parts("namespaces", m.namespaces, () => ({ holds: true }))
  ],
  lines: (m) =>
    lines("relations", "relation", m.relations, ({ fromLabel, head = "none", line, tail = "none", toLabel }) => ({
      line: line === "dashed" ? "dotted" : "solid",
      head,
      tail,
      fromLabel,
      toLabel
    })),
  markers: {
    triangle: Kit.TRIANGLE,
    diamond: { path: DIAMOND, size: 13, filled: false },
    "filled-diamond": { path: DIAMOND, size: 13, filled: true }
  }
})
