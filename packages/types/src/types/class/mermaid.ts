/**
 * Mermaid `classDiagram`: classes with their members, relations and lollipops, namespaces, notes and links.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { ClassDiagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(ClassDiagram)

const WORD = "[\\p{L}\\p{N}_]+(?:-[\\p{L}\\p{N}_]+)*"
const PLAIN = /*#__PURE__*/ new RegExp(`^${WORD}$`, "u")
/** A class's name, plain or in backticks, and with `~T~` the type a generic one takes. */
const NAME: F.Names = {
  re: `(?:\`[^\`]+\`|${WORD})(?:~[^\\s{[:"]*~)?`,
  read: (raw) => {
    const [, text = "", generic] = /^`?([^`~]*)`?(?:~(.*)~)?$/.exec(raw) ?? []
    const id = String.replace(String.replace(text, /[^\p{L}\p{N}_.-]+/gu, "_"), /^[_.-]+|_+$/g, "") || "class"
    const quoted = String.startsWith(raw, "`")
    return { id: quoted ? id : text, generic, label: quoted && id !== text ? text : undefined }
  },
  write: (id) => (PLAIN.test(id) && !/^(?:class|style|classDef|call|namespace|o)$/.test(id) ? id : `\`${id}\``)
}
const ANY: F.As = { re: ".*?", read: globalThis.String, write: globalThis.String }
const COUNT: F.As = /*#__PURE__*/ (() => ({ ...K.LABEL, re: "\"[^\"]*\"" }))()
const SAID: F.As = /*#__PURE__*/ (() => ({ ...K.LABEL, write: (s) => String.replace(s, /\n/g, "<br>") }))()

/** A relation's label. */
const LABEL = /*#__PURE__*/ (() => F.opt` : ${F.text("label", SAID)}`)()

// dprint-ignore: an end, its mark at `from` and its mark at `to`
const ENDS = [
  [undefined, "", ""], ["none", "", ""], ["arrow", "<", ">"], ["triangle", "<|", "|>"], ["diamond", "o", "o"],
  ["filled-diamond", "*", "*"]
] as const
const LINE = [[undefined, "--"], ["dashed", ".."], ["solid", "--"]] as const
const ARROW =
  /*#__PURE__*/ (() => F.line`${F.words("tail", ENDS)}${F.words("line", LINE)}${F.words("head", ENDS, 1)}`)()

const isCircle = (c: F.Fields): boolean => c["kind"] === "lollipop"
/** A relation's end that is an interface's circle: a class of its own each time, named by its label. */
const circle = <const K extends string>(field: K): F.Piece<{ readonly [k in K]: string }> => ({
  re: `(${NAME.re})`,
  read: (to, [raw = ""], cx) => {
    const { id, label = id } = NAME.read(raw)
    const n = Array.filter(cx.parts("classes"), isCircle).length
    to[field] = cx.add("classes", { id: `interface${n}`, label, kind: "lollipop" })["id"]
  },
  write: (from, { model }) => {
    const [end] = Array.filter(F.partsOf(model, "classes"), (c) => isCircle(c) && c["id"] === from[field])
    return end && NAME.write(globalThis.String(end["label"] ?? end["id"]))
  }
})
/** Nothing, for a class that a relation writes. */
const boxed: F.Piece<{ readonly kind?: string | undefined }> = {
  re: "",
  read: () => {},
  write: (c) => (isCircle(c) ? undefined : "")
}

/** A namespace's path from the one it is in, each step a namespace of its own. */
const path: F.Piece<{ readonly id: string; readonly label?: string | undefined }> = {
  re: "([^\\s[\\]{]+)",
  read: (to, [raw = ""], cx) => {
    let parent = cx.inside()?.["id"]
    for (const label of String.split(raw, ".")) {
      const id = parent === undefined ? label : `${globalThis.String(parent)}.${label}`
      cx.named("namespaces", parent === undefined ? { id } : { id, label, parent })
      to["id"] = parent = id
    }
  },
  write: ({ id, parent }) => String.replace(globalThis.String(id), `${globalThis.String(parent)}.`, "")
}

/** A namespace's label, when its line does not say it as the last of its path. */
const named: F.Piece<{ readonly label: string | undefined }> = /*#__PURE__*/ (() => {
  const label = F.text("label", K.LABEL)
  return {
    ...label,
    write: (n, out) => (n["parent"] && n["label"] === path.write(n, out) ? undefined : label.write(n, out))
  }
})()
/** A member, which Mermaid ends at a brace. */
const member: F.Piece<{ readonly "": string }> = /*#__PURE__*/ (() => ({
  ...F.text("", ANY),
  write: ({ "": said }, { report }) => {
    if (/[{}]/.test(F.str(said))) report(K.unread(`brace in a member: ${F.str(said)}`))
    return F.str(said)
  }
}))()

const STYLED: K.Styled = { colls: ["classes"], names: NAME, word: "cssClass", quoted: true }

/** A click's address; a tooltip or a window after it is dropped. */
const TARGET =
  /*#__PURE__*/ (() =>
    F.line`${F.text("link", COUNT)}${F.opt` ${K.dropped("the link's tooltip or target is not kept")}`}`)()

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "classDiagram",
  expects: "a class, a member such as Duck : +swim(), or a relation such as Animal <|-- Duck",
  aliases: ["classDiagram-v2"],
  lines: K.braced,
  directed: true,
  styled: STYLED,
  takes: {
    "classes.id": /^(?!(?:click|href|note|link|callback|cssClass)$)/,
    "namespaces.id": /^(?!.*--)/
  },
  statements: [
    K.meta(),
    K.direction(),
    lines.part(
      "classes",
      F.line`${boxed}class ${F.name(NAME)}${F.opt`~${F.text("generic", ANY)}~`}${F.opt`[${
        F.text("label", K.LABEL)
      }]`}${F.opt`${K.classes}`}${F.opt`<<${F.item("annotations", ANY)}>>`}`,
      {
        open: "{",
        close: "}",
        body: [F.each("annotations", F.line`<<${F.text("", ANY)}>>`), { ...F.each("members", member), whole: true }]
      }
    ),
    lines.group("namespaces", F.line`namespace ${path}${F.opt`[${named}]`}`, {
      open: "{",
      close: "}",
      fresh: true
    }),
    lines.add("relations", F.line`${circle("from")} ()-- ${F.ref("to", NAME, "classes")}${LABEL}`),
    lines.add("relations", F.line`${F.ref("from", NAME, "classes")} --() ${circle("to")}${LABEL}`),
    lines.add(
      "relations",
      F.line`${F.ref("from", NAME, "classes")}${F.opt` ${F.text("fromLabel", COUNT)}`} ${ARROW}${F.opt` ${
        F.text("toLabel", COUNT)
      }`} ${F.ref("to", NAME, "classes")}${LABEL}`
    ),
    lines.add("notes", F.line`note${F.opt` for ${F.ref("for", NAME, "classes")}`} ${F.text("text", K.LABEL)}`, {
      id: (_, n) => `note${n}`
    }),
    lines.on("classes", F.line`click ${F.name(NAME)} href ${TARGET}`),
    F.unwritten(lines.on("classes", F.line`link ${F.name(NAME)} ${TARGET}`)),
    K.skip("(?:click|link|callback)\\s+(.*)", "the callback on "),
    // Lollipops last, as the relations that write them are.
    {
      ...K.styles(STYLED),
      done: ({ model }) => {
        const all = F.partsOf(model, "classes")
        model["classes"] = [...Array.filter(all, (c) => !isCircle(c)), ...Array.filter(all, isCircle)]
      }
    },
    lines.on("classes", F.line`<<${F.item("annotations", ANY)}>> ${F.name(NAME)}`),
    lines.on("classes", F.line`${F.name(NAME)} : <<${F.item("annotations", ANY)}>>`),
    { ...lines.on("classes", F.line`${F.name(NAME)} : ${F.item("members", ANY)}`), whole: true }
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(ClassDiagram, grammar)
