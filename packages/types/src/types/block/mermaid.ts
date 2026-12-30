/**
 * Mermaid `block`: a grid of blocks, spaces and groups with grids of their own, and the edges between them.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"
import { BlockDiagram } from "./index.ts"
import { Way } from "./model.ts"

const NAME: F.Names = {
  re: "[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_.]|-(?=[\\p{L}\\p{N}_]))*",
  read: (id) => ({ id }),
  write: globalThis.String
}
/** A block: its id, a label in the brackets of its shape or in an arrow's with its ways, and the columns it spans. */
const NODE = /*#__PURE__*/ (() =>
  `(${NAME.re})(?:${
    Array.join(
      Array.map(K.BRACKETS, ([o, c]) => `${RegExp.escape(o)}\\s*("[^"]*"|[^"]*?)\\s*${RegExp.escape(c)}`),
      "|"
    )
  }|<\\[\\s*("[^"]*"|[^"]*?)\\s*\\]>\\(([\\w\\s,]*)\\))?(?::(\\S*))?`)()
const start = (re: string) => new RegExp.RegExp(`^${re}\\s*`, "u")
const nodeAt = /*#__PURE__*/ start(NODE)
const spaceAt = /*#__PURE__*/ start("space(?::(\\S+))?(?![\\p{L}\\p{N}_.-])")
/** An edge, its words between two dashes or in bars after its head; dashes with a head right after them open no words. */
const edgeAt = /*#__PURE__*/ start(
  "([<xo]?)(?:(?:(?:--|==)(?![=>]|[xo][\\s|])|-\\.)\\s*(\"[^\"]*\"|[^\\s\"-][^\"]*?)\\s*(-{2,}|={2,}|\\.+-)|(-{3,}|-{2}(?=[>xo])|={2,}|-?\\.+-))"
    + "([>xo]?)(?:\\s*\\|([^|]*)\\|)?"
)

const spanOf = (raw: string | undefined, cx: F.Reading): number | undefined => {
  if (raw === undefined) return undefined
  if (!/^\d+$/.test(raw) || !Number.between(globalThis.Number(raw), { minimum: 1, maximum: 1000 })) {
    return cx.fail(`expected a span of 1 to 1000, found ":${raw}"`)
  }
  return globalThis.Number(raw) === 1 ? undefined : globalThis.Number(raw)
}
/** A new block, space or group, in the group open here. */
const place = (cx: F.Reading, block: F.Fields): F.Fields => {
  cx.drop("blocks", (b) => b === block)
  delete block["parent"]
  return cx.add("blocks", F.merge(block, { parent: cx.inside()?.["id"] }))
}
/** What a block's own text says of it, `got` what `NODE` captured. */
const dress = (block: F.Fields, got: F.Got, cx: F.Reading): void => {
  const [ways, span] = got.slice(K.BRACKETS.length + 2)
  const texts = got.slice(1, K.BRACKETS.length + 2)
  const at = Array.findFirstIndex(texts, (t) => t !== undefined)
  if (Option.isSome(at)) {
    const label = K.cleanXml(texts[at.value] ?? "")
    if (label !== "" && label !== block["id"]) block["label"] = label
    const shape = K.BRACKETS[at.value]?.[2]
    if (shape === undefined || shape === "box") delete block["shape"]
    else block["shape"] = shape
  }
  if (ways !== undefined) {
    const said = Array.map(String.split(ways, ","), String.trim)
    block["points"] = Array.flatMap(said, (w) => Array.filter(Way.literals, (way) => way === w))
  }
  F.merge(block, { span: spanOf(span, cx) })
}

/** Blocks and spaces, each a cell, or blocks joined by edges: a block an edge names is placed by its own line. */
const readLine = (text: string, cx: F.Reading): void => {
  const placed = !/--|==|-\./.test(text)
  let rest = text
  const eat = (re: globalThis.RegExp): F.Got | undefined => {
    const got = re.exec(rest)
    rest = String.slice(rest, got?.[0].length ?? 0)
    return got?.slice(1)
  }
  let last: F.Fields | undefined = undefined
  let edge: F.Fields | undefined = undefined
  while (rest !== "") {
    const link: F.Got | undefined = last && !edge ? eat(edgeAt) : undefined
    const gap = link || edge ? undefined : eat(spaceAt)
    if (link) edge = edgeOf(link)
    else if (gap) {
      place(cx, { kind: "space", ...F.merge({}, { span: spanOf(gap[0], cx) }) })
      last = undefined
    } else {
      const got = eat(nodeAt)
      if (got === undefined) return cx.fail(`expected a block, found "${F.brief(rest)}"`)
      const known = cx.find("blocks", got[0] ?? "")
      const block: F.Fields = known ?? { id: got[0] }
      if (!known || (placed && known["early"])) place(cx, block)["early"] = !placed
      dress(block, got, cx)
      if (edge && last) cx.add("edges", { from: last["id"], to: block["id"], ...edge })
      last = block
      edge = undefined
    }
  }
  if (edge) cx.fail("expected a block after the edge")
}
const edgeOf = ([tail, amid, close, plain = "", head, piped = ""]: F.Got): F.Fields => {
  const line = close ?? plain
  const label = K.cleanXml(amid ?? piped)
  return F.merge({}, {
    label: label === "" ? undefined : label,
    line: String.includes(line, ".") ? "dotted" : String.includes(line, "=") ? "thick" : undefined,
    head: head ? undefined : "none",
    tail: tail ? "arrow" : undefined
  })
}

const quoted = (t: unknown) => String.replace(K.quote(F.str(t)), /&/g, "&amp;")
const textOf = ({ id, label, points, shape = "box", span }: F.Fields): string => {
  const [open = "[", close = "]"] = Array.filter(K.BRACKETS, ([, , name]) => name === shape)[0] ?? []
  const said = Array.isArray(points)
    ? `<[${quoted(label ?? id)}]>(${Array.join(Array.map(points, F.str), ", ")})`
    : label === undefined && shape === "box"
    ? ""
    : `${open}${quoted(label ?? id)}${close}`
  return `${F.str(id)}${said}${span === undefined ? "" : `:${F.str(span)}`}`
}
/** Writes the cells of a grid in order: the top one's, or a group's, which has them by its id; `opened`: the groups so far. */
const writeGrid = (out: F.Writing, grid: F.Fields, opened: Array<F.Fields>, group?: unknown): void => {
  const { line, model } = out
  const blocks = F.partsOf(model, "blocks")
  const groups = Array.map(Array.filter(blocks, (b) => b["kind"] === "group"), (g) => g["id"])
  if (grid["columns"] !== undefined) line(`columns ${F.str(grid["columns"])}`)
  for (const b of blocks) {
    if ((groups.includes(b["parent"]) ? b["parent"] : undefined) !== group) continue
    if (b["kind"] === "space") line(b["span"] === undefined ? "space" : `space:${F.str(b["span"])}`)
    else if (b["kind"] !== "group") line(textOf(b))
    else {
      opened.push(b)
      // A group the text does not name is read as this one; one with no id holds nothing, as no block can name it.
      const nameless = `group-${opened.length}`
      const taken = (id: string) => Array.some(blocks, (o) => o["id"] === id)
      const { id = nameless } = b
      const said = textOf({ ...b, id: b["id"] ?? F.unique(`group_${opened.length}`, taken, "_") })
      const plain = id === nameless && textOf({ ...b, id }) === nameless
      out.block(plain ? "block" : `block:${said}`, () => writeGrid(out, b, opened, id), "end")
    }
  }
}
const edgeText = ({ from, head, label, line, tail, to }: F.Fields): string => {
  const [open, close, plain] = line === "dotted"
    ? ["-.", ".-", "-.-"]
    : line === "thick"
    ? ["==", "==", head === "none" ? "===" : "=="]
    : ["--", "--", head === "none" ? "---" : "--"]
  const said = label === undefined ? plain : `${open} ${quoted(label)} ${close}`
  return `${F.str(from)} ${tail === "arrow" ? "<" : ""}${said}${head === "none" ? "" : ">"} ${F.str(to)}`
}

const STYLED: K.Styled = { colls: ["blocks"], names: NAME, apart: true }

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "block",
  aliases: ["block-beta"],
  expects: "blocks such as a[\"One\"] b:2 space, or an edge such as a --> b",
  lines: K.lines,
  plain: true,
  styled: STYLED,
  comments: true,
  // A group the text does not name is `group-1`, which no line has.
  takes: { "blocks.id": /^(?:group-\d+$|(?!(?:end|linkStyle|space|block|default)(?!\w))[^-]*$)/ },
  statements: [
    F.unwritten(K.meta()),
    {
      line: { re: "columns\\s+(\\S.*)" },
      read: ([raw], cx) => {
        const grid = cx.inside() ?? cx.model
        if (raw === "auto") delete grid["columns"]
        else grid["columns"] = spanOf(raw, cx) ?? 1
      }
    },
    {
      line: { re: `block(?::\\s*${NODE})?` },
      close: "end",
      read: (got, cx) => {
        const groups = Array.filter(cx.parts("blocks"), (b) => b["kind"] === "group").length
        const id = got[0] ?? F.unique(`group-${groups + 1}`, (id) => cx.find("blocks", id) !== undefined, "-")
        cx.drop("blocks", (b) => b["id"] === id)
        const group = place(cx, { id, kind: "group" })
        dress(group, got, cx)
        cx.enter(group, { coll: "blocks", close: "end" })
      }
    },
    {
      line: { re: "(.+)" },
      last: true,
      read: ([text = ""], cx) => readLine(text, cx),
      write: (out, group) => {
        if (group !== undefined) return
        writeGrid(out, out.model, [])
        Array.forEach(F.partsOf(out.model, "edges"), (e) => out.line(edgeText(e)))
      },
      done: (cx) => {
        for (const b of cx.parts("blocks")) delete b["early"]
      }
    },
    K.styles(STYLED)
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(BlockDiagram, grammar)
