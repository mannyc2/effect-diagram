/**
 * Mermaid `stateDiagram`: states inside states, their concurrent regions, moves between them, notes and links. A scope
 * is the state or the region whose lines are being read: a state is in the last scope that names it, and each scope has
 * a start and an end of its own, both written `[*]`.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { StateDiagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(StateDiagram)

const ID = "\\[\\*\\]|[^:\\s{-]+"
const NAME: F.Names = { re: ID, read: (raw) => ({ id: String.trim(raw) }), write: globalThis.String }
const CLASS = "(?::::([\\w-]+))?"
const COMPOSITE: F.Block = { coll: "states", close: "}" }
const REGION: F.Block = { coll: "states" }
const inline = (t: unknown) => String.replace(F.str(t), /\n/g, "<br>")
const isRegion = (s: F.Fields | undefined) => s?.["kind"] === "region"
const isPoint = (s: F.Fields | undefined) => s?.["kind"] === "start" || s?.["kind"] === "end"

/** The state a line names, in the scope open here; while the text is read, `parent` is the scope's part itself. */
const named = (cx: F.Reading, id: string, names?: string, point = "start"): F.Fields => {
  const scope = cx.inside()
  if (id === "[*]") {
    const known = Array.findFirst(cx.parts("states"), (s) => s["kind"] === point && s["parent"] === scope)
    return Option.getOrElse(known, () => cx.add("states", { kind: point, parent: scope }))
  }
  const state = cx.named("states", { id })
  if (scope && scope !== state && !(isRegion(scope) && scope["parent"] === state)) state["parent"] = scope
  F.classify(state, names)
  return state
}
/** A state's label, then the lines under it. */
const describe = (state: F.Fields, text: string | undefined): void => {
  if (text === undefined || String.trim(text) === "") return
  F.merge(state, state["label"] === undefined ? { label: K.LABEL.read(text) } : { details: [K.LABEL.read(text)] })
}

/** `state "Label" as id:::class <<fork>>`, and with a brace the states inside it. */
const declared = (open: boolean): F.Statement => ({
  line: {
    re: `state\\s+(?:"([^"]*)"\\s+as\\s+)?([^:\\s{"]+)${CLASS}\\s*(?:<<(\\w+)>>|\\[\\[(\\w+)\\]\\])?${
      open ? "\\s*\\{" : ""
    }`
  },
  read: ([label, id = "", names, a, b], cx) => {
    const kind = String.toLowerCase(a ?? b ?? "")
    const known = cx.find("states", id)
    const state = named(cx, id, names)
    if (!known && /^(?:fork|join|choice)$/.test(kind)) state["kind"] = kind
    describe(state, label)
    if (!open) return
    state["way"] ??= "TB"
    cx.enter(state, COMPOSITE)
  }
})

const nextId = (cx: F.Reading) =>
  `divider-id-${Array.filter(cx.parts("states"), (s) => isRegion(s) && s["id"] !== undefined).length + 1}`
/** `--` ends a region: the first of a state takes what the state held so far. */
const divider: F.Statement = {
  line: { re: "--" },
  read: (_, cx) => {
    const scope = cx.inside()
    if (scope === undefined) return cx.fail("-- divides a state's block, and none is open")
    const state = isRegion(scope) && Predicate.isObject(scope["parent"]) ? scope["parent"] : scope
    const region = () => cx.add("states", { kind: "region", parent: state })
    if (state === scope) {
      const held = Array.filter(cx.parts("states"), (s) => s["parent"] === state)
      const id = nextId(cx)
      const first = Object.assign(region(), { id, way: state["way"] })
      state["way"] = "TB"
      for (const s of held) s["parent"] = first
    } else scope["id"] = nextId(cx)
    cx.until(REGION)
    cx.enter(region(), REGION)
  }
}

/** The scope a move is written in: its point's, or the one that holds both its ends; else the top. */
const scopeOf = (states: ReadonlyArray<F.Fields>) => {
  const byId = new Map(Array.map(states, (s) => [s["id"], s]))
  return ({ from, to }: F.Fields): unknown => {
    const a = byId.get(from)
    const b = byId.get(to)
    const parent = isPoint(a) ? a : isPoint(b) || a?.["parent"] === b?.["parent"] ? b : undefined
    return parent?.["parent"]
  }
}

/** Gives regions and points their ids, turns directions into layout rules, and puts states and moves in order. */
const settle = (cx: F.Reading): void => {
  const { model } = cx
  const all = F.partsOf(model, "states")
  const unnamed = Array.filter(all, (s) => isRegion(s) && s["id"] === undefined)
  const place = (s: F.Fields) => Array.findFirstIndex(all, (p) => p === s["parent"]).pipe(Option.getOrElse(() => 0))
  for (const region of Array.sortWith(unnamed, place, Order.Number)) {
    if (Array.some(all, (s) => s["parent"] === region)) region["id"] = nextId(cx)
  }
  const kids = new Map<unknown, Array<F.Fields>>()
  for (const s of all) {
    if (isRegion(s) && s["id"] === undefined) continue
    kids.set(s["parent"], [...(kids.get(s["parent"]) ?? []), s])
  }
  const ordered: Array<F.Fields> = []
  const top = K.layoutOf(model).direction ?? "TB"
  const rank = (s: F.Fields) => ["start", "end"].indexOf(F.str(s["kind"]))
  const walk = (scope: F.Fields | undefined, way: unknown): void => {
    for (const s of Array.sortWith(kids.get(scope) ?? [], rank, Order.Number)) {
      if (isPoint(s)) s["id"] = `${F.str(scope?.["id"] ?? "root")}_${F.str(s["kind"])}`
      const own = s["way"]
      if (own !== undefined && own !== (isRegion(s) ? "TB" : way)) {
        K.push(model, "layout", "rules", { _tag: "Group", group: s["id"], direction: own })
      }
      delete s["way"]
      if (scope) s["parent"] = scope["id"]
      else delete s["parent"]
      ordered.push(s)
      walk(s, own)
    }
  }
  walk(undefined, top)
  model["states"] = ordered
  for (const [coll, ...ends] of [["transitions", "from", "to"], ["notes", "for"]] as const) {
    for (const part of F.partsOf(model, coll)) {
      for (const end of ends) if (Predicate.isObject(part[end])) part[end] = part[end]["id"]
    }
  }
  const scope = scopeOf(ordered)
  const order = new Map(Array.map(ordered, (s, i) => [s["id"], i]))
  model["transitions"] = Array.sortWith(
    F.partsOf(model, "transitions"),
    (t) => order.get(scope(t)) ?? -1,
    Order.Number
  )
}

/** The names Mermaid reads as states. */
const TAKEN = /*#__PURE__*/ K.except("classDef|href|note|as|scale|state", "-")
/** Writes the states and moves of each scope, inside the state that holds it. */
const write = (out: F.Writing): void => {
  const { line, model } = out
  const states = F.partsOf(model, "states")
  const byId = new Map(Array.map(states, (s) => [s["id"], s]))
  const within = (scope: unknown) => Array.filter(states, (s) => byId.get(s["parent"])?.["id"] === scope)
  const { direction, rules = [] } = K.layoutOf(model)
  const wayOf = (id: unknown, way: string) =>
    Option.getOrElse(
      Option.flatMapNullishOr(
        Array.findLast(rules, (r) => Predicate.isTagged(r, "Group") && "group" in r && r.group === id),
        (r) => "direction" in r ? r.direction : undefined
      ),
      () => way
    )
  const scopes = scopeOf(states)
  const end = (id: unknown, kind: string) => (byId.get(id)?.["kind"] === kind ? "[*]" : F.str(id))
  const scope = (id: unknown, way: string): void => {
    const said = id === undefined ? direction : way === "TB" ? undefined : way
    if (said !== undefined) line(`direction ${said}`)
    for (const s of within(id)) if (!isPoint(s) && !isRegion(s)) state(s, way)
    for (const t of F.partsOf(model, "transitions")) {
      if (scopes(t) !== id) continue
      const label = t["label"] === undefined ? "" : ` : ${inline(t["label"])}`
      line(`${end(t["from"], "start")} --> ${end(t["to"], "end")}${label}`)
    }
  }
  const state = (s: F.Fields, way: string): void => {
    const { details, id, kind, label } = s
    if (!TAKEN.test(F.str(id))) out.report(K.unread(`id ${F.str(id)} in states`))
    const held = within(id)
    if (held.length === 0) {
      const said = Array.filter([label, ...(Array.isArray(details) ? details : [])], (t) => F.str(t) !== "")
      const bare = kind === undefined && said.length === 0 &&
        !/^(?:note|class|style|click|default|state)$/.test(F.str(id))
      line(`${bare ? "" : "state "}${F.str(id)}${kind === undefined ? "" : ` <<${F.str(kind)}>>`}`)
      return Array.forEach(said, (t) => line(`${F.str(id)} : ${inline(t)}`))
    }
    const own = wayOf(id, way)
    const regions = Array.filter(held, isRegion)
    out.block(`state ${label === undefined ? "" : `${K.quote(F.str(label))} as `}${F.str(id)} {`, () => {
      if (regions.length === 0) scope(id, own)
      Array.forEach(regions, (r, i) => {
        if (i > 0) line("--", 1)
        scope(r["id"], wayOf(r["id"], own))
      })
      if (regions.length === 1) line("--", 1)
    }, "}")
  }
  scope(undefined, direction ?? "TB")
}

/** The state a note is for. */
const noted: F.Piece<{ readonly for: string }> = {
  re: `(${ID})`,
  read: (to, [id = ""], cx) => void (to["for"] = named(cx, id)),
  write: ({ for: id }) => (id === undefined ? undefined : F.str(id))
}
const side = /*#__PURE__*/ F.words("side", [["right", "right"], ["left", "left"], [undefined, "right"]])
const SAID: F.As = /*#__PURE__*/ (() => ({ re: ".*", read: K.LABEL.read, write: globalThis.String }))()
/** A note's text on its own line; one of several lines is a block. */
const said: F.Piece<{ readonly text: string }> = /*#__PURE__*/ (() => ({
  ...F.text("text", SAID),
  write: ({ for: id, text }, { report }) => {
    if (text === "") report(K.unread(`note with no text, as ${F.str(id)}'s is`))
    return String.includes(F.str(text), "\n") ? undefined : F.str(text)
  }
}))()
const NOTE = { id: (_: F.Fields, n: number) => `note${n}` }

// A `class` or `style` line takes fewer names than the rest do.
const STYLED: K.Styled = /*#__PURE__*/ (() => ({
  colls: ["states"],
  names: { ...NAME, write: (id: string) => (/^\w+$/.test(id) ? id : `"${id}"`) },
  apart: true
}))()

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "stateDiagram",
  aliases: ["stateDiagram-v2"],
  header: F.words("", [[undefined, "stateDiagram-v2", "stateDiagram"]]),
  expects: "a move such as Still --> Moving : push, a state such as Still : It waits, or a note",
  lines: (text) => K.braced(text, true),
  directed: true,
  styled: STYLED,
  // What follows a colon is text.
  whole: /(?<!:):(?!:)/,
  statements: [
    K.meta(),
    {
      line: { re: "direction\\s+(TB|TD|BT|LR|RL)" },
      read: ([d = ""], cx) => {
        const way = d === "TD" ? "TB" : d
        const scope = cx.inside()
        if (scope) scope["way"] = way
        else cx.model["layout"] = { ...K.layoutOf(cx.model), direction: way }
      }
    },
    declared(true),
    declared(false),
    divider,
    lines.add("notes", F.line`note ${side} of ${noted} : ${said}`, NOTE),
    lines.add("notes", F.line`note ${side} of ${noted}`, {
      ...NOTE,
      close: "end note",
      body: [{
        line: said,
        whole: true,
        read: (note, [t = ""]) => void (note["text"] = note["text"] === undefined ? t : `${F.str(note["text"])}\n${t}`),
        write: ({ text }) => String.split(F.str(text), "\n")
      }]
    }),
    lines.add("notes", F.line`note ${F.text("text", { ...K.LABEL, re: "\".*\"|\\S+" })} as ${F.name(NAME)}`),
    {
      line: { re: `(${ID})${CLASS}\\s*-->\\s*(${ID})${CLASS}\\s*(?::(.*))?` },
      read: ([a = "", as, b = "", bs, label = ""], cx) => {
        const from = named(cx, a, as)
        const to = named(cx, b, bs, "end")
        cx.add("transitions", { from, to, ...(String.trim(label) === "" ? {} : { label: K.LABEL.read(label) }) })
      },
      write: (out, group) => (group === undefined ? write(out) : undefined),
      done: settle
    },
    {
      line: { re: "click\\s+(\\S+)\\s+(?:href\\s+)?(\"[^\"]*\")\\s*(.*)" },
      read: ([id = "", url = "", more], cx) => {
        if (more) cx.report(K.lossy("the click's tooltip or target is not kept"))
        cx.later(() => void Object.assign(cx.find("states", id) ?? {}, { link: K.LABEL.read(url) }))
      },
      write: ({ line, model }) => {
        for (const { id, link } of F.partsOf(model, "states")) {
          if (link !== undefined) line(`click ${F.str(id)} href ${K.quote(F.str(link))}`)
        }
      }
    },
    K.skip("click\\s+(.*)", "the callback on "),
    K.skip("((?:hide|scale)\\s.*)", ""),
    K.styles(STYLED),
    {
      line: { re: `(${ID})${CLASS}\\s*(?::(.*))?` },
      last: true,
      read: ([id = "", names, text], cx) => describe(named(cx, id, names), text)
    }
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(StateDiagram, grammar)
