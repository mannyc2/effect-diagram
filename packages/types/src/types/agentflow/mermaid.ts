/**
 * Mermaid `agentflow-beta`: steps joined by lines, in flows and the one `global`, with what `@{ … }` says of them.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { AgentFlow } from "./index.ts"
import { Kind } from "./model.ts"

const lines = /*#__PURE__*/ F.of(AgentFlow)

const NAME: F.Names = {
  re: "[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*(?:-[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*)*",
  read: (id) => ({ id }),
  write: globalThis.String
}
const isKind = /*#__PURE__*/ Schema.is(Kind)

/** `@{ shape: tool, params: "q" }`: a step's kind, a flow's view, a label, and the keys that are kept as they are. */
const props: F.Piece<{ readonly meta: unknown }> = {
  re: "@\\{([^}]*)\\}",
  read: (to, [raw = ""], cx) => {
    const isFlow = cx.coll === "flows"
    for (const [k, v] of R.metaOf(raw)) {
      if (k === "label") to["label"] = v
      else if (isFlow && k === "view" && v === "collapsed") to["collapsed"] = true
      else if (isFlow || k !== "shape") F.merge(to, { meta: { [k]: v } })
      else if (isKind(v)) to["kind"] = v
      else cx.report(K.lossy(`the shape ${v} of ${F.idOf(to)} is drawn as a task`))
    }
  },
  write: ({ collapsed, kind, meta }) => {
    const more = Record.map(Predicate.isObject(meta) ? meta : {}, F.str)
    const first = [
      ...(kind === undefined || kind === "connector" ? [] : [`shape: ${F.str(kind)}`]),
      ...(collapsed === true ? ["view: \"collapsed\""] : [])
    ]
    return first.length > 0 || !Record.isEmptyRecord(more) ? R.formatMeta(more, first) : undefined
  }
}
const label = /*#__PURE__*/ (() => F.opt`[${F.text("label", K.LABEL)}]`)()
/** The props and classes of a part whose line is written without them. */
const read: F.Piece<unknown> = /*#__PURE__*/ (() => {
  const { re, read } = F.line`${{ ...props, optional: true }}${F.opt`${K.classes}`}`
  return { re, read, write: () => "" }
})()
const node = /*#__PURE__*/ F.line`${F.name(NAME)}${label}${{ ...props, optional: true }}${F.opt`${K.classes}`}`
const named = /*#__PURE__*/ F.line`${F.name(NAME)}${label}${read}`
const flowProps = /*#__PURE__*/ (() => lines.on("flows", F.line`${F.name(NAME)}${props}`))()

/** `--> `, `-.-`, `--x`, with the line's own id before it and its label in bars or amid the dashes. */
const link: F.Piece<{ readonly id: string; readonly kind: string; readonly label: string }> = {
  re: "(?:(\\w+)@)?(?:--(?:\\s+|(?=[^-xo>\\s]))(\"[^\"]*\"|[^\"\\s][^\"]*?)\\s*)?"
    + "(-{2,}[>xo]?|-\\.+-[>xo]?|={2,}[>xo]?)(?:\\s*\\|(\"[^\"]*\"|[^|]*)\\|)?",
  read: (to, [id, amid, arrow = "", label = amid]) =>
    void Object.assign(to, {
      id,
      kind: String.endsWith(arrow, "x") ? "failure" : /[>o]$/.test(arrow) ? undefined : "reference",
      label: label === undefined ? undefined : K.LABEL.read(label)
    }),
  write: ({ id, kind, label }) =>
    (id === undefined ? "" : `${F.str(id)}@`) + (kind === "failure" ? "--x" : kind === "reference" ? "-.-" : "-->")
    + (label === undefined ? "" : `|${R.quote(F.str(label))}|`)
}
/** Every `global` block opens the one shared flow. */
const shared: F.Piece<{ readonly shared: boolean }> = {
  re: "global",
  read: (to, _, cx) => {
    const [one = { id: "global" }] = Array.filter(Array.fromIterable(cx.parts("flows")), (f) => f["shared"] === true)
    Object.assign(to, { id: one["id"], shared: true })
  },
  write: ({ shared }) => (shared === true ? "global" : undefined)
}

const STYLED: K.Styled = { colls: ["steps", "flows", "lines"], names: NAME }
const spacing = (key: string): K.Setting => ({
  read: (m, v) => {
    const layout = K.layoutOf(m)
    return Predicate.isNumber(v) ? { ...m, layout: { ...layout, spacing: { ...layout.spacing, [key]: v } } } : undefined
  },
  write: (m) => K.layoutOf(m).spacing?.[key === "node" ? "node" : "rank"]
})

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "agentflow-beta",
  header: K.heading("agentflow-beta"),
  expects: "a step such as plan[\"Plan the trip\"], a line such as plan --> book, a connector, a flow or global",
  lines: K.lines,
  directed: true,
  styled: STYLED,
  statements: [
    K.meta(),
    K.direction("flows", true),
    K.skip("((?:click|linkStyle)\\s.*)", ""),
    lines.part("steps", F.line`connector${F.is({ kind: "connector" })} ${named}`, { mention: F.idOf }),
    // A step's own line is read as a chain of one.
    F.unread(lines.part("steps", node, { mention: F.idOf })),
    F.unread(lines.on("steps", F.line`${F.is({ kind: "connector" })}${F.name(NAME)}${props}`)),
    lines.group("flows", F.line`${shared}`, { close: "end" }),
    lines.group("flows", F.line`flow ${named}`, { close: "end" }),
    {
      ...flowProps,
      read: (got, cx) => {
        const [id = "", said = ""] = got
        if (cx.find("flows", id)) return flowProps.read(got, cx)
        if (cx.find("steps", id) || !cx.find("lines", id)) return false
        cx.report(K.lossy(`${Array.join(R.metaOf(said).keys(), ", ")} on the line ${id} is not kept`))
      }
    },
    lines.chain("lines", { nodes: "steps", node, link, ends: ["from", "to"] }),
    K.styles(STYLED)
  ],
  config: { section: "agentflow", keys: { nodeSpacing: spacing("node"), rankSpacing: spacing("rank") } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(AgentFlow, grammar)
