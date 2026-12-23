/**
 * Mermaid `architecture-beta`: groups, services and junctions, edges from side to side, and `align` lines.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { ArchitectureDiagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(ArchitectureDiagram)

const ID = "[\\w][-\\w]*"
/** The names Mermaid reads as services. */
const NODE = /^(?!title|(?:LR|TB|TD|BT|RL|in|group|service|junction|align|L|R|T|B)$)\w(?:[\w-]*\w)?$/
const NAME: F.Names = { re: ID, read: (id) => ({ id }), write: globalThis.String }
const TITLE: F.As = {
  re: "\"[^\"]*\"|'[^']*'|[^[\\]]*",
  read: (raw) => String.trim(String.replace(raw, /^(["'])(.*)\1$/, "$2")),
  write: (s) => (/[[\]"]|^\s|\s$/.test(s) && !String.includes(s, "\"") ? `"${s}"` : s)
}
const ICON: F.As = { re: "[\\w:-]+", read: globalThis.String, write: globalThis.String }
const text = /*#__PURE__*/ (() => F.text("text", { ...ICON, re: "[^\"]*" }))()
const label = /*#__PURE__*/ (() => F.opt`[${F.text("label", TITLE)}]`)()

const SIDES = [["left", "L"], ["right", "R"], ["top", "T"], ["bottom", "B"]] as const
/** An edge's line: a head at either end, and a label amid it. */
const link: F.Piece<unknown> = /*#__PURE__*/ (() => ({
  re: `(<)?\\s*(?:--|-\\[(${TITLE.re})\\]-)\\s*(>)?`,
  read: (to, [into, said, out]) => {
    to["label"] = TITLE.read(said ?? "") || undefined
    to["arrow"] = into && out ? "both" : into ? "from" : out && "to"
  },
  write: ({ arrow, label }) =>
    `${arrow === "from" || arrow === "both" ? "<" : ""}${
      label === undefined ? "--" : `-[${TITLE.write(F.str(label))}]-`
    }${arrow === "to" || arrow === "both" ? ">" : ""}`
}))()
const group = <const K extends "fromGroup" | "toGroup">(field: K) => F.opt`{group}${F.is({ [field]: true })}`

/** An `align` line's rule: parts by plain ids, their tops in a row or their middles in a column. */
const alignOf = (r: Layout.Rule): string | undefined => {
  if (!Predicate.isTagged(r, "Align") || !("targets" in r) || !Array.isArray(r.targets)) return undefined
  const { at = "center", axis, targets } = r
  const ok = (axis === "y" ? at === "start" : at === "center") && targets.length > 1 &&
    Array.every(targets, (t) => /^\w[-\w]*$/.test(F.str(t)))
  return ok ? `align ${axis === "y" ? "row" : "column"} ${Array.join(Array.map(targets, F.str), " ")}` : undefined
}
const align: F.Statement = {
  line: { re: "align\\s+(row|column)\\s+(.+)" },
  read: ([way, ids = ""], cx) => {
    const targets = String.split(String.trim(ids), /\s+/)
    const how = way === "row" ? { axis: "y", at: "start" } : { axis: "x" }
    K.push(cx.model, "layout", "rules", { _tag: "Align", targets, ...how })
  },
  write: ({ line, model }) =>
    Array.forEach(K.layoutOf(model).rules ?? [], (r) => {
      const said = alignOf(r)
      if (said !== undefined) line(said)
    })
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "architecture-beta",
  expects: "a group, a service, a junction, an align, or an edge such as db:R --> L:server",
  lines: K.lines,
  ruled: (r) => alignOf(r) !== undefined,
  takes: {
    "services.id": NODE,
    "groups.id": NODE,
    "junctions.id": NODE,
    "services.icon": /^[\w:-]*$/,
    "groups.icon": /^[\w:-]*$/
  },
  statements: [
    K.meta("front"),
    lines.add(
      "groups",
      F.line`group ${F.name(NAME)}${F.opt`(${F.text("icon", ICON)})`}${label}${F.opt` in ${F.ref("parent", NAME)}`}`
    ),
    lines.add(
      "services",
      F.line`service ${F.name(NAME)}${F.opt`(${F.text("icon", ICON)})`}${F.opt`"${{
        ...text,
        write: (s, out) => (s["icon"] === undefined ? text.write(s, out) : undefined)
      }}"`}${label}${F.opt` in ${F.ref("group", NAME)}`}`
    ),
    lines.add("junctions", F.line`junction ${F.name(NAME)}${F.opt` in ${F.ref("group", NAME)}`}`),
    align,
    lines.add(
      "edges",
      F.line`${F.ref("from", NAME)}${group("fromGroup")}:${F.words("fromSide", SIDES)} ${link} ${
        F.words("toSide", SIDES)
      }:${F.ref("to", NAME)}${group("toGroup")}`
    )
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(ArchitectureDiagram, grammar)
