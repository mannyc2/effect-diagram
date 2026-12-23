/**
 * Mermaid `sequenceDiagram`: who takes part, in boxes or not, then what passes between them, in nested blocks.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Color from "@effect-diagram/scene/Color"
import * as Array from "effect/Array"
import * as Yaml from "effect/encoding/Yaml"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as RegExp from "effect/RegExp"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { Sequence } from "./index.ts"
import { kinds } from "./model.ts"

const lines = /*#__PURE__*/ F.of(Sequence)

// dprint-ignore: a table
const NAMED: Readonly<Record<string, string>> = {
  quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'", num: "#", semi: ";", colon: ":", infin: "∞",
  hearts: "♥", copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±", times: "×", divide: "÷", larr: "←", rarr: "→",
  uarr: "↑", darr: "↓", harr: "↔", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…", bull: "•", middot: "·",
  euro: "€", pound: "£", yen: "¥", cent: "¢", check: "✓", star: "☆"
}
const entities = (s: string): string =>
  K.replaceWith(s, /#(x[0-9a-f]+|\d+|[a-z]+);/gi, (all, code = "") =>
    /^x?\d/i.test(code) || /^x[0-9a-f]+$/i.test(code)
      ? K.safeCodePoint(Number(String.startsWith(String.toLowerCase(code), "x") ? `0${code}` : code), all)
      : Record.has(NAMED, code)
      ? (NAMED[code] ?? all)
      : all)
const words = (raw: string): { readonly text: string; readonly wrap: boolean | undefined } => {
  const [all = "", no] = /^\s*(no)?wrap:/i.exec(raw) ?? []
  const body = entities(String.replace(String.slice(raw, all.length), /<br\s*\/?>/gi, "\n"))
  return { text: String.trim(String.replace(body, /[^\S\n]*\n[^\S\n]*/g, "\n")), wrap: all === "" ? undefined : !no }
}
const escape = (s: string): string =>
  String.replace(
    String.replace(
      K.replaceWith(s, /[#;]/g, (c) => (c === "#" ? "#35;" : "#59;")),
      /<(?=br\s*\/?>)/gi,
      "#lt;"
    ),
    /\n/g,
    "<br/>"
  )

const RAW: F.As = { re: "\\S.*", read: String.trim, write: globalThis.String }
const WORDS: F.As = { re: ".*", read: (raw) => words(raw).text, write: escape }
/** A text that may say `wrap:` or `nowrap:` first; one that is the part's id already is no label. `needs`: "" is one. */
const said = <const K extends string>(
  field: K,
  empty?: string,
  needs = false
): F.Piece<{ readonly [k in K]: string | undefined } & { readonly wrap: boolean | undefined }> => ({
  re: "(.*)",
  read: (to, [raw = ""]) => {
    const { text, wrap } = words(raw)
    if ((needs || text !== "") && text !== to["id"]) to[field] = text
    if (wrap !== undefined) to["wrap"] = wrap
  },
  write: ({ [field]: text, id, wrap }) =>
    text === undefined && wrap === undefined
      ? empty
      : `${wrap === undefined ? "" : wrap ? "wrap:" : "nowrap:"}${escape(globalThis.String(text ?? id ?? ""))}`
})

const NAME: F.Names = {
  re: ".+?",
  read: (raw) => {
    const label = String.trim(raw)
    const id = String.replace(String.replace(label, /[^\p{L}\p{N}_.-]+/gu, "_"), /^-+/, "") || "_"
    return id === label ? { id } : { id, label }
  },
  write: globalThis.String
}
const who = <const K extends string>(field: K) => F.ref(field, NAME, "participants")

const object = (text: string, cx: F.Reading): F.Fields => {
  const r = Yaml.parse(text)
  if (Result.isSuccess(r) && Predicate.isObject(r.success)) return r.success
  cx.fail(`${String.slice(text, 0, 40)} is no object`)
  return {}
}
/** `@{ "type": "database" }` after a name: its kind and its label. */
const config: F.Piece<{ readonly kind: string | undefined }> = {
  re: "@(\\{.*?\\})",
  read: (to, [raw = ""], cx) => {
    const { alias, type, ...rest } = object(raw, cx)
    if (Array.some(kinds, (k) => k === type)) to["kind"] = type
    if (Predicate.isString(alias)) said("label").read(to, [alias], cx)
    for (const k of Record.keys(rest)) cx.report(K.lossy(`${k} on ${globalThis.String(to["id"])} is not kept`))
  },
  write: ({ kind }) =>
    kind === undefined || kind === "actor" || kind === "participant" ? undefined : `@{ "type": "${F.str(kind)}" }`
}

const isMade = (model: F.Fields, { id }: F.Fields) =>
  Array.some(F.partsOf(model, "steps"), (s) => s["create"] === true && s["to"] === id)
/** `create ` before a participant that the next message makes. */
const create: F.Piece<unknown> = {
  re: "(create\\s+)?",
  read: (to, [kw]) => void (to["create"] = kw && true),
  write: (p, { model }) => (isMade(model, p) ? "create " : "")
}
/** What a declared participant is besides its line: what the next message makes, and in one box at most. */
const declared: F.Piece<unknown> = {
  re: "",
  read: (to, _, cx) => {
    const id = globalThis.String(to["id"])
    if (to["create"]) cx.model["create"] = id
    delete to["create"]
    const was = cx.find("participants", id)?.["box"]
    const box = cx.find("boxes", globalThis.String(cx.inside()?.["id"]))?.["id"]
    if (was === undefined || box === undefined || was === box) return
    const message = `${id} is in a box already and can't be in another; declare each participant inside one box only`
    cx.report(Problem.make("sequence/participant-in-two-boxes", "", message, { severity: "error" }))
  },
  write: () => ""
}
const KINDS = /*#__PURE__*/ (() =>
  [
    [undefined, "participant"],
    ["actor", "actor"],
    ...Array.map(kinds, (k) => [k, "participant"] as const)
  ] as const)()
const participant = /*#__PURE__*/ (() =>
  lines.part(
    "participants",
    F.line`${create}${F.words("kind", KINDS)} ${F.name(NAME)}${F.opt`${config}`}${F.opt` as ${
      said("label")
    }`}${declared}`,
    { asRead: true }
  ))()

/** A box's colour, when its first word is one, and its label. */
const box: F.Piece<{ readonly color: string | undefined }> = {
  re: "(\\S.*)",
  read: (to, [rest = ""], cx) => {
    const first = /^(?:(?:rgba?|hsla?)\([^)]*\)|#[0-9a-f]{3,8}\b|[a-z]+)/i.exec(rest)?.[0] ?? ""
    const color = /[(#]/.test(first) || ["transparent", ...Color.names()].includes(String.toLowerCase(first))
      ? first
      : ""
    if (color !== "") to["color"] = color
    said("label").read(to, [String.slice(rest, color.length)], cx)
  },
  write: (b, out) => {
    const label = b["label"] === undefined ? undefined : said("label").write(b, out)
    return Array.join(Array.filter([b["color"], label], Predicate.isString), " ")
  }
}

/** A participant's addresses or properties, as an object. */
const record = <const K extends string>(field: K): F.Piece<{ readonly [k in K]: F.Fields | undefined }> => ({
  re: "(\\{.*)",
  read: (to, [raw = ""], cx) => void (to[field] = Record.map(object(entities(raw), cx), (v) => globalThis.String(v))),
  write: ({ [field]: r }) =>
    Predicate.isObject(r)
      ? escape(
        `{${Array.join(Array.map(Record.toEntries(r), ([k, v]) => `${Data.quote(k)}: ${Data.quote(F.str(v))}`), ", ")}}`
      )
      : undefined
})
/** One address, label @ url: the label is all before the last @. */
const link: F.Piece<unknown> = {
  re: "(.*)@(.*)",
  read: (to, [label = "", url = ""]) =>
    void (to["links"] = { [entities(String.trim(label))]: entities(String.trim(url)) }),
  write: () => undefined
}

// dprint-ignore: Mermaid's 26 arrows: line, head, side, ends
const ARROWS: ReadonlyArray<readonly [string, F.Fields]> = [
  ["->", { head: "none" }], ["-->", { line: "dotted", head: "none" }], ["->>", {}], ["-->>", { line: "dotted" }],
  ["<<->>", { ends: "both" }], ["<<-->>", { line: "dotted", ends: "both" }],
  ["-x", { head: "cross" }], ["--x", { line: "dotted", head: "cross" }],
  ["-)", { head: "async" }], ["--)", { line: "dotted", head: "async" }],
  ["-|\\", { head: "half" }], ["--|\\", { line: "dotted", head: "half" }],
  ["-|/", { head: "half", side: "bottom" }], ["--|/", { line: "dotted", head: "half", side: "bottom" }],
  ["-\\\\", { head: "stick" }], ["--\\\\", { line: "dotted", head: "stick" }],
  ["-//", { head: "stick", side: "bottom" }], ["--//", { line: "dotted", head: "stick", side: "bottom" }],
  ["/|-", { head: "half", ends: "sender" }], ["/|--", { line: "dotted", head: "half", ends: "sender" }],
  ["\\|-", { head: "half", side: "bottom", ends: "sender" }],
  ["\\|--", { line: "dotted", head: "half", side: "bottom", ends: "sender" }],
  ["//-", { head: "stick", ends: "sender" }], ["//--", { line: "dotted", head: "stick", ends: "sender" }],
  ["\\\\-", { head: "stick", side: "bottom", ends: "sender" }],
  ["\\\\--", { line: "dotted", head: "stick", side: "bottom", ends: "sender" }]
]
const tokens = /*#__PURE__*/ (() => Array.sort(Array.map(ARROWS, ([t]) => t), F.longestFirst))()
/** Which of a message's two ends. */
const party = (sender: boolean, receiver: boolean) =>
  sender && receiver ? "both" : sender ? "sender" : receiver ? "receiver" : undefined
/** What joins a message's ends: its arrow, a ring at either end, the activation it starts or ends. */
const arrow: F.Piece<unknown> = /*#__PURE__*/ (() => ({
  re: `(\\(\\))?(${Array.join(Array.map(tokens, RegExp.escape), "|")})(\\(\\)|[+-])?`,
  read: (to, [ring, token, mark]) => {
    const [, said] = Option.getOrElse(Array.findFirst(ARROWS, ([t]) => t === token), () => ["", {}] as const)
    const ends = { connect: party(ring !== undefined, mark === "()") }
    Object.assign(to, said, ends, mark === "+" ? { activate: true } : mark === "-" ? { deactivate: true } : {})
  },
  write: ({ activate, connect, deactivate, ends, head = "arrow", line = "solid", side = "top" }) => {
    const like = (at: unknown) =>
      Array.findFirst(
        ARROWS,
        ([, a]) =>
          (a["line"] ?? "solid") === line && (a["head"] ?? "arrow") === head && (a["side"] ?? "top") === side &&
          a["ends"] === at
      )
    const [token] = Option.getOrElse(Option.orElse(like(ends), () => like(undefined)), () => ["->>"] as const)
    const mark = connect === "receiver" || connect === "both" ? "()" : activate ? "+" : deactivate ? "-" : ""
    return `${connect === "sender" || connect === "both" ? "()" : ""}${token}${mark}`
  }
}))()
const sent = /*#__PURE__*/ (() =>
  lines.add(
    "steps",
    F.line`${F.is({ type: "message" })}${who("from")}${arrow}${who("to")}: ${said("text", "")}`
  ))()
/** The participants that `destroy` lines named since the last message. */
const doomed = (model: F.Fields) => Array.filter(Array.ensure(model["destroy"]), Predicate.isString)
/** A message; it makes the participant a `create` line before it named, and ends those `destroy` lines did. */
const message: F.Statement = /*#__PURE__*/ (() => ({
  ...sent,
  read: (got, cx) => {
    sent.read(got, cx)
    const step = Array.fromIterable(cx.parts("steps")).at(-1) ?? {}
    const { create } = cx.model
    const ended = doomed(cx.model)
    const [from, to] = Array.map([step["from"], step["to"]], (id) => Array.some(ended, (d) => d === id))
    if (create !== undefined && create !== step["to"]) {
      return cx.fail(`${globalThis.String(create)} is created, so a message must go to it`)
    }
    if (Array.some(ended, (id) => id !== step["from"] && id !== step["to"])) {
      return cx.fail(`${Array.join(ended, ", ")} is destroyed, so a message must come from or go to it`)
    }
    Object.assign(step, K.defined({ create: create && true, destroy: party(from === true, to === true) }))
    delete cx.model["create"]
    delete cx.model["destroy"]
  },
  part: (step, out) => {
    const made = Array.filter(
      F.partsOf(out.model, "participants"),
      (p) => step["create"] === true && p["id"] === step["to"]
    )
    Array.forEach(made, (p) => participant.part?.(p, out))
    for (const end of ["from", "to"]) {
      const as = end === "from" ? "sender" : "receiver"
      if (step["destroy"] === as || step["destroy"] === "both") out.line(`destroy ${globalThis.String(step[end])}`)
    }
    return sent.part?.(step, out) === true
  },
  done: (cx) => {
    const { create } = cx.model
    const ended = doomed(cx.model)
    if (create !== undefined) {
      cx.report(Problem.make("syntax", "", `${globalThis.String(create)} is created, and no message goes to it after`))
    }
    if (ended.length > 0) {
      const names = Array.join(ended, ", ")
      cx.report(Problem.make("syntax", "", `${names} is destroyed, and no message comes from or goes to it after`))
    }
    delete cx.model["create"]
    delete cx.model["destroy"]
  }
}))()
const destroy: F.Statement = {
  line: { re: "destroy\\s+(\\S.*)" },
  read: ([raw = ""], cx) => {
    cx.model["destroy"] = [...doomed(cx.model), cx.named("participants", NAME.read(raw))["id"]]
  }
}

const label = /*#__PURE__*/ (() => F.opt` ${/*#__PURE__*/ F.text("label", WORDS)}`)()
const BLOCK = {
  close: "end",
  id: (p: F.Fields, _: number, before: ReadonlyArray<F.Fields>) =>
    `${globalThis.String(p["type"])}${
      Array.filter(before, (b) => b["type"] === p["type"] && b["id"] !== undefined).length + 1
    }`
} as const
const NOTED: F.Names = /*#__PURE__*/ (() => ({ ...NAME, re: "[^,]+?" }))()

/** Statements end at a line's end or at a `;`, and a `#` starts a comment, unless it starts an entity (`#59;`). */
const split = (text: string): ReadonlyArray<F.Line> =>
  Array.flatMap(K.joinLines(text, K.opensDescr), (l) => {
    if (String.includes(l.text, "\n") || /^\s*%%/.test(l.text)) return [l]
    const [said] = String.split(l.text, /#(?!(?:x[0-9a-f]+|\d+|[a-z]+);)/i)
    let next = 1
    return Array.map(String.split(said, /(?<!#(?:x[0-9a-f]+|\d+|[a-z]+));/i), (text) => {
      const column = next
      next += text.length + 1
      return { ...l, column, text }
    })
  })

const optionsOf = ({ options }: F.Fields): F.Fields => (Predicate.isObject(options) ? options : {})
const flag = (name: string): K.Setting => ({
  read: (m, v) => v === true ? { ...m, options: { ...optionsOf(m), [name]: true } } : v === false ? m : undefined,
  write: (m) => optionsOf(m)[name] === true ? true : undefined
})
const said_ = (s: F.Fields) => (s["type"] === "message" || s["type"] === "note") && s["wrap"] === undefined

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "sequenceDiagram",
  ignoreCase: true,
  expects: "a participant, a message such as Ann->>Bob: Hi, a note or a block",
  lines: split,
  statements: [
    K.meta("front", (s) => words(s).text),
    // The message that makes one writes its line.
    { ...participant, part: (p, out) => isMade(out.model, p) || participant.part?.(p, out) === true },
    lines.group("boxes", F.line`box${F.opt` ${box}`}`, { close: "end", asRead: true, id: (_, n) => `box${n + 1}` }),
    destroy,
    lines.add("steps", F.line`${F.words("type", K.same("activate", "deactivate"))} ${who("participant")}`),
    lines.add(
      "steps",
      F.line`autonumber${F.is({ type: "autonumber" })}${F.opt` ${F.some(F.words("off", [[true, "off"]]))}`}${F.opt` ${
        F.num("start", "a start")
      }${F.opt` ${F.num("step", "a step")}`}`}`
    ),
    lines.add(
      "steps",
      F.line`Note ${F.is({ type: "note" })}${
        F.words("side", [["left", "left of"], ["right", "right of"], ["over", "over"]])
      } ${F.ref("at", NOTED, "participants")}${F.opt`,${F.ref("and", NOTED, "participants")}`}: ${
        said("text", "", true)
      }`
    ),
    F.unwritten(lines.on("participants", F.line`link ${F.name(NAME)}: ${link}`)),
    lines.on("participants", F.line`links ${F.name(NAME)}: ${record("links")}`),
    lines.on("participants", F.line`properties ${F.name(NAME)}: ${record("properties")}`),
    K.skip("details\\s+(.*)", "the details of "),
    lines.group("steps", F.line`par_over${F.is({ type: "par", over: true })}${label}`, BLOCK),
    lines.group("steps", F.line`rect${F.is({ type: "rect" })}${F.opt` ${F.text("color", RAW)}`}`, BLOCK),
    lines.group(
      "steps",
      F.line`${F.some(F.words("type", K.same("loop", "alt", "opt", "par", "critical", "break")))}${label}`,
      BLOCK
    ),
    lines.add("steps", F.line`${F.words("type", K.same("else", "and", "option"))}${label}`, {
      divides: true,
      outside: ([word]) => `${word} is outside the block that takes it`
    }),
    message
  ],
  config: {
    section: "sequence",
    keys: {
      mirrorActors: flag("mirror"),
      showSequenceNumbers: flag("numbered"),
      hideUnusedParticipants: flag("hideUnused"),
      messageAlign: {
        read: (m, v) =>
          v === "left" || v === "center" || v === "right"
            ? { ...m, options: { ...optionsOf(m), align: v } }
            : undefined,
        write: (m) => optionsOf(m)["align"]
      },
      rightAngles: {
        read: (m, v) =>
          v === true ? { ...m, layout: { ...K.layoutOf(m), routes: "orthogonal" } } : v === false ? m : undefined,
        write: (m) => K.layoutOf(m).routes === "orthogonal" ? true : undefined
      }
    },
    top: {
      wrap: {
        read: (m, v) =>
          v === true
            ? { ...m, steps: Array.map(F.partsOf(m, "steps"), (s) => (said_(s) ? { ...s, wrap: true } : s)) }
            : v === false
            ? m
            : undefined
      }
    }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Sequence, grammar)
