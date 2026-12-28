/**
 * Mermaid C4: elements, boundaries and relations as calls, `Person(id, "label", $tags="…")`.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { C4Diagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(C4Diagram)

/** The arguments' names in Mermaid that are not the model's. */
const NAMES: Readonly<Record<string, string>> = { descr: "description", techn: "technology", type: "technology" }
const KEYS: Readonly<Record<string, string>> = { description: "descr", technology: "techn" }
const PERSON = ["id", "label", "description", "sprite", "tags", "link"]
const CONTAINER = ["id", "label", "technology", "description", "sprite", "tags", "link"]
const FRAME = ["id", "label", "tags", "link"]
const PLAIN = ["id", "label", "technology", "tags", "link"]
const RELATION = ["from", "to", "label", "technology", "description"]

const quoted = (s: string) =>
  `"${String.replace(String.replace(String.slice(K.quote(s), 1, -1), /^`|`$/g, ""), /\n/g, "<br>")}"`
const argument = (name: string, v: unknown): string => {
  const s = globalThis.String(v ?? "")
  return /^(id|from|to)$/.test(name) && /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(s) ? s : quoted(s)
}
/**
 * The arguments of a call: by their places, or `$name="…"`, as those of `keyed` always are. An empty one is no value; one no
 * field has is lost, `call` saying whose it was.
 */
const args = (
  places: ReadonlyArray<string>,
  { call = "the ", keyed = [] }: { readonly call?: string; readonly keyed?: ReadonlyArray<string> } = {}
): F.Piece<unknown> => ({
  re: "\\((.*)\\)",
  read: (to, [raw = ""], cx) => {
    const all = String.matchAll(raw, /\s*(?:"([^"]*)"\s*|\$(\w+)\s*=\s*"([^"]*)"\s*|([^,]*))(?:,|$)/g)
    Array.forEach([...all], ([, text, key, named, bare], i) => {
      const name = key === undefined ? places[i] : Option.getOrElse(Record.get(NAMES, key), () => key)
      const value = K.clean(text ?? named ?? bare ?? "")
      if (value === "") return
      if (name !== undefined && name !== "sprite" && [...places, ...keyed].includes(name)) to[name] = value
      else cx.report(K.lossy(`${call}${name ?? "extra argument"} "${value}" is not kept`))
    })
  },
  write: (from) => {
    const [first, last] = Array.splitWhere(places, (name) => name === "sprite")
    const upTo = Option.getOrElse(Array.findLastIndex(first, (name) => from[name] !== undefined), () => 0)
    const named = Array.filter([...last, ...keyed], (name) => F.str(from[name]) !== "")
    return `(${
      Array.join([
        ...Array.map(Array.take(first, Math.max(2, upTo + 1)), (name) => argument(name, from[name])),
        ...Array.map(named, (name) => `$${KEYS[name] ?? name}=${argument(name, from[name])}`)
      ], ", ")
    })`
  }
})

/** An element's word: its kind, one of `kinds`, then `Db` or `Queue`, and `_Ext` for one outside. */
const element = (...kinds: ReadonlyArray<string>): F.Piece<unknown> => ({
  re: `(${Array.join(kinds, "|")})(Db|Queue)?(_Ext)?`,
  read: (to, [kind = "", variant, ext]) => {
    to["kind"] = String.toLowerCase(kind)
    to["variant"] = variant === "Db" ? "database" : variant && "queue"
    to["external"] = ext && true
  },
  write: ({ external, kind, variant }) => {
    const [word] = Array.filter(kinds, (k) => String.toLowerCase(k) === kind)
    const as = variant === "database" ? "Db" : variant === "queue" ? "Queue" : ""
    return word && `${word}${kind === "person" ? "" : as}${external ? "_Ext" : ""}`
  }
})

// dprint-ignore: tables
const LEVELS = [
  [undefined, "C4Context"], ["context", "C4Context"], ["container", "C4Container"], ["component", "C4Component"],
  ["dynamic", "C4Dynamic"], ["deployment", "C4Deployment"]
] as const
const FRAMES = [
  ["enterprise", "Enterprise_Boundary"],
  ["system", "System_Boundary"],
  ["container", "Container_Boundary"]
] as const
const NODES = [["node", "Deployment_Node", "Node"], ["node-left", "Node_L"], ["node-right", "Node_R"]] as const
const WAYS = [
  [undefined, "Rel", "RelIndex"],
  ["both", "BiRel"],
  ["up", "Rel_U", "Rel_Up"],
  ["down", "Rel_D", "Rel_Down"],
  ["left", "Rel_L", "Rel_Left"],
  ["right", "Rel_R", "Rel_Right"],
  ["back", "Rel_Back"]
] as const
const way = /*#__PURE__*/ F.words("way", WAYS)
const relation = /*#__PURE__*/ args(RELATION)

const PAINT = ["fill", "color", "stroke"] as const
const paintOf = (said: F.Fields, names: ReadonlyArray<string>) =>
  K.defined({ fill: said[names[0] ?? ""], color: said[names[1] ?? ""], stroke: said[names[2] ?? ""] })
const ELEMENT_PAINT = ["bgColor", "fontColor", "borderColor"]
const RELATION_PAINT = ["", "textColor", "lineColor"]
const elementStyle = /*#__PURE__*/ (() =>
  args(["id", ...ELEMENT_PAINT, "sprite", "technology"], {
    call: "UpdateElementStyle's "
  }))()
const relationStyle = /*#__PURE__*/ (() =>
  args(["from", "to", ...Array.drop(RELATION_PAINT, 1)], {
    call: "UpdateRelStyle's "
  }))()

/** `UpdateElementStyle` and `UpdateRelStyle` lines as look rules. */
const STYLED: K.Styled = {
  colls: ["elements", "boundaries", "relations"],
  names: { re: "", read: (id) => ({ id }), write: globalThis.String },
  only: true,
  more: ({ set, when }: Look.Rule, model) => {
    const [key = "", other] = when.ids ?? []
    const [coll, ...rest] = String.split(key, "/")
    const id = Array.join(rest, "/")
    const paints = Array.map(PAINT, (k) => set[k])
    const simple = Array.every(Struct.keys(set), (k) => Array.some(PAINT, (p) => p === k)) &&
      Array.every(paints, (p) => p === undefined || typeof p === "string") && Array.some(paints, (p) => p !== undefined)
    if (other !== undefined || Struct.keys(when).length !== 1 || !simple) return undefined
    const said = (names: ReadonlyArray<string>) =>
      Array.join(
        Array.flatMap(names, (n, i) => (paints[i] === undefined ? [] : [`, $${n}=${quoted(`${paints[i]}`)}`])),
        ""
      )
    const [r] = Array.filter(
      F.partsOf(model, "relations"),
      (r) => !r["id"] && `${F.str(r["from"])}->${F.str(r["to"])}` === id
    )
    if (coll === "relations") {
      return r && set.fill === undefined
        ? `UpdateRelStyle(${argument("from", r["from"])}, ${argument("to", r["to"])}${said(RELATION_PAINT)})`
        : undefined
    }
    const first = Array.findFirst(
      ["elements", "boundaries"],
      (c) => Array.some(F.partsOf(model, c), (p) => p["id"] === id)
    )
    return Option.contains(first, coll) ? `UpdateElementStyle(${argument("id", id)}${said(ELEMENT_PAINT)})` : undefined
  }
}
const style: F.Statement = {
  line: { re: "(UpdateElementStyle|UpdateRelStyle)(\\(.*\\))" },
  read: ([kw, raw = ""], cx) => {
    const said: F.Fields = {}
    const ofRelation = kw === "UpdateRelStyle"
    ;(ofRelation ? relationStyle : elementStyle).read(said, [String.slice(raw, 1, -1)], cx)
    const { from, technology, to } = said
    const id = F.str(said["id"])
    const [found = ""] = Array.filter(["elements", "boundaries"], (c) => cx.find(c, id) !== undefined)
    const ends = `${F.str(from)}->${F.str(to)}`
    const has = ofRelation ? cx.find("relations", ends) !== undefined : found !== ""
    const key = ofRelation ? `relations/${ends}` : `${found}/${id}`
    const set = paintOf(said, ofRelation ? RELATION_PAINT : ELEMENT_PAINT)
    if (has && technology !== undefined) Object.assign(cx.find(found, id) ?? {}, { technology })
    if (set === undefined) return
    if (has) K.push(cx.model, "look", "rules", { when: { ids: [key] }, set })
    else cx.report(K.lossy(`the style for ${key}, not yet named, is not kept`))
  },
  write: ({ line, model }, group) => {
    if (!group) Array.forEach(K.carry(K.lookOf(model), K.ruleLine(model, STYLED)).lines, (l) => line(l))
  }
}

/** A relation; one more between the same two ends says the first again. */
const relate: F.Statement = /*#__PURE__*/ (() => ({
  coll: "relations",
  line: { re: `${way.re}${relation.re}` },
  read: ([kw = "", raw = ""], cx) => {
    const said = F.taken(way, [kw], cx)
    args(RELATION, { call: `${kw}'s ` }).read(said, [kw === "RelIndex" ? String.replace(raw, /^[^,]*,/, "") : raw], cx)
    const { from, to } = said
    if (from === undefined || to === undefined || !/^(?:[^,]*,){2}/.test(raw)) {
      return cx.report(K.lossy(`a ${kw} without its two ends and words is not kept`))
    }
    const known = cx.find("relations", `${F.str(from)}->${F.str(to)}`)
    if (known) Object.assign(known, said)
    else cx.add("relations", said)
  },
  part: (r, out) => {
    out.line(`${way.write(r, out)}${relation.write({ ...r, label: r["label"] ?? "" }, out)}`)
    return true
  }
}))()

/** How many a row holds: `$c4ShapeInRow="3", $c4BoundaryInRow="1"`, or both by place. */
const rows: F.Piece<{ readonly elementsInRow: number; readonly boundariesInRow: number }> = {
  re: "\\((.*)\\)",
  read: (to, [raw = ""], cx) => {
    const said = F.taken(args(["elementsInRow", "boundariesInRow"]), [String.replace(raw, /\$\w+\s*=/g, "")], cx)
    for (const key of ["elementsInRow", "boundariesInRow"]) {
      const n = Math.min(Number.parseInt(globalThis.String(said[key]), 10) || 0, 1000)
      if (n > 0) to[key] = n
    }
  },
  write: ({ boundariesInRow: b, elementsInRow: a }) =>
    a === undefined && b === undefined
      ? undefined
      : `(${a === undefined ? "\"\"" : `$c4ShapeInRow="${F.str(a)}"`}${
        b === undefined ? "" : `, $c4BoundaryInRow="${F.str(b)}"`
      })`
}

/** A brace on a line of its own is the end of the line before it. */
const split = (text: string): ReadonlyArray<F.Line> =>
  Array.reduce(K.braced(text), Array.empty<F.Line>(), (out, l) => {
    const last = String.trim(l.text) === "{" ? out.pop() : undefined
    out.push(last ? { ...last, text: `${last.text} {` } : l)
    return out
  })

/** Mermaid's boundary holds a line or more: an empty one has a style that sets nothing. */
const filler: F.Body<unknown> = {
  line: { re: "(?!)", read: () => {}, write: () => undefined },
  read: () => {},
  write: (b, { held }) =>
    Array.some(["elements", "boundaries"], (c) => held(c, b).length > 0)
      ? []
      : [`UpdateElementStyle(${argument("id", b["id"])})`]
}
const BLOCK = { open: "{", close: "}", always: true, asRead: true, body: [filler] } as const
export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "C4Context",
  aliases: ["C4Container", "C4Component", "C4Dynamic", "C4Deployment"],
  header: F.words("level", LEVELS),
  expects: "a call such as Person(id, \"Label\"), Rel(from, to, \"Label\") or System_Boundary(id, \"Label\") {",
  lines: split,
  titled: true,
  styled: STYLED,
  statements: [
    K.meta("line", K.clean),
    lines.own(F.line`UpdateLayoutConfig${rows}`),
    lines.part("elements", F.line`${element("Person", "System")}${args(PERSON, { keyed: ["technology"] })}`, {
      asRead: true
    }),
    lines.part("elements", F.line`${element("Container", "Component")}${args(CONTAINER)}`, { asRead: true }),
    lines.group(
      "boundaries",
      F.line`${F.some(F.words("kind", FRAMES))}${args(FRAME, { keyed: ["description"] })}`,
      BLOCK
    ),
    lines.group("boundaries", F.line`${F.some(F.words("kind", NODES))}${args(CONTAINER)}`, BLOCK),
    lines.group("boundaries", F.line`Boundary${args(PLAIN, { keyed: ["description"] })}`, BLOCK),
    relate,
    style
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(C4Diagram, grammar)
