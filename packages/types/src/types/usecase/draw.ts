/**
 * Use case diagram. An actor is a figure over its label: a stick figure, a person outlined (`hollow`) or filled
 * (`awesome`), its head struck through for a business actor. A use case is an ellipse round its label, a rounded box
 * for `rect`, struck through for a business one; a stereotype goes in guillemets over the label. A boundary is a box
 * round what it holds, JSON data a box of its keys and values. An association is a solid line with its ends, an
 * include or an extend a dotted arrow labelled in guillemets, a generalization a solid line to a hollow triangle.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Kit from "@effect-diagram/core/kit/Graph"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { UseCaseDiagram } from "./model.ts"

// Figures in a 28 by 44 px box. The stick figure is its head, then one stroke for the legs, the body and the arms.
const HEAD = "M0.5 0C0.64 0 0.75 0.07 0.75 0.16C0.75 0.25 0.64 0.32 0.5 0.32C0.36 0.32 0.25 0.25 0.25 0.16" +
  "C0.25 0.07 0.36 0 0.5 0Z"
const STICK = `!${HEAD}M0.15 1L0.5 0.68L0.85 1L0.5 0.68L0.5 0.45L0.1 0.45L0.9 0.45L0.5 0.45L0.5 0.32`
const PERSON = "M0 1L0 0.64C0 0.5 0.18 0.43 0.36 0.42C0.27 0.38 0.22 0.3 0.22 0.21C0.22 0.09 0.35 0 0.5 0" +
  "C0.65 0 0.78 0.09 0.78 0.21C0.78 0.3 0.73 0.38 0.64 0.42C0.82 0.43 1 0.5 1 0.64L1 1Z"
const ELLIPSE = "M0.5 0C0.78 0 1 0.22 1 0.5C1 0.78 0.78 1 0.5 1C0.22 1 0 0.78 0 0.5C0 0.22 0.22 0 0.5 0Z"

/** A JSON value as text: a string as it is at the top, quoted inside. */
const show = (v: unknown, top = false): string =>
  Array.isArray(v)
    ? `[${Array.join(Array.map(v, (x) => show(x)), ", ")}]`
    : Predicate.isObject(v)
    ? `{ ${Array.join(Array.map(Record.toEntries(v), ([k, x]) => `"${k}": ${show(x)}`), ", ")} }`
    : typeof v === "string" && !top
    ? `"${v}"`
    : String(v)

/** A name under its stereotype. */
const named = (e: { readonly id: string; readonly label?: string; readonly stereotype?: string }) =>
  Array.join([...(e.stereotype === undefined ? [] : [`«${e.stereotype}»`]), e.label ?? e.id], "\n")

export const drawable: Diagram.Drawable<UseCaseDiagram> = /*#__PURE__*/ graph<UseCaseDiagram>({
  name: "usecase",
  kind: "use case diagram",
  counts: (m) => [
    [m.actors?.length ?? 0, "actor", "actors"],
    [m.useCases.length, "use case", "use cases"],
    [m.relationships.length, "relationship", "relationships"]
  ],
  names: (m) => m.useCases,
  parts: (m) => [
    ...parts("actors", m.actors, (a) => ({
      in: a.boundary,
      label: named(a),
      shape: a.kind ?? (a.business === true ? "business-actor" : "actor"),
      figure: [28, 44],
      style: a.kind === "awesome" ? { fill: "strong" } : undefined
    })),
    ...parts("useCases", m.useCases, (u) => ({
      in: u.boundary,
      label: named(u),
      shape: u.shape === "rect" ? "round" : u.business === true ? "business-ellipse" : "ellipse"
    })),
    ...parts("data", m.data, ({ json }) => {
      const rows = Array.map(Record.toEntries(json), ([k, v]) => [k, show(v, true)])
      return { sections: rows.length === 0 ? undefined : [rows] }
    }),
    ...parts("boundaries", m.boundaries, () => ({ holds: true }))
  ],
  lines: (m) =>
    lines("relationships", "relationship", m.relationships, ({ head = "arrow", label, tail, type }) => {
      const said = type === "include" || type === "extend"
      return {
        line: said ? "dotted" : "solid",
        head: type === "generalization" ? "triangle" : head,
        tail: tail ?? "none",
        label: said ? Array.join([`«${type}»`, ...(label ? [label] : [])], " ") : label
      }
    }),
  shapes: {
    actor: { path: STICK },
    "business-actor": { path: `${STICK}M0.3 0.3L0.7 0.02` },
    hollow: { path: `!${PERSON}` },
    awesome: { path: PERSON },
    ellipse: { path: ELLIPSE },
    "business-ellipse": { path: `${ELLIPSE}M0.1 0.75L0.3 0.12` }
  },
  markers: { triangle: Kit.TRIANGLE },
  // Wide first: Mermaid draws a use case diagram left to right.
  forms: /*#__PURE__*/ Array.flatMap([1, 0, 2, 3], (i) => Option.toArray(Array.get(Kit.forms, i)))
})
