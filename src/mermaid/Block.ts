/**
 * Mermaid's `block` and `block-beta` text as a block diagram, and back. A block is a name, with a label in
 * brackets after it when it has one: the bracket is its shape (`("x")` round, `(["x"])` stadium, `[["x"]]`
 * subroutine, `[("x")]` cylinder, `(("x"))` circle, `((("x")))` doublecircle, `>"x"]` asymmetric, `{"x"}`
 * diamond, `{{"x"}}` hexagon, `[/"x"/]` and `[\"x"\]` parallelograms, `[/"x"\]` and `[\"x"/]` trapezoids,
 * `["x"]` a plain box), and `:2` after it is how many columns it spans. `id<["x"]>(right, down)` is an arrow
 * block with the ways it points. `columns 3` sets the columns of the grid it is in, `space` or `space:3` leaves
 * cells empty, and `block:id:2 ... end` or just `block ... end` is a group, a grid of its own. A link is `-->`,
 * `---`, `-.->`, `==>` and the others, with a label as `A-- "x" -->B`. `classDef`, `class` and `style` set
 * styles, through the allow-list of src/internal/picture/Sanitize.ts.
 *
 * It reads exactly the texts Pele reads and fails on the ones Pele fails on. Where Mermaid says something the
 * model has no word for, the nearest one is taken: a cross or a circle where an arrowhead goes is an arrowhead,
 * and a link whose arrowhead is only at its start is read the other way round, as a link from its last block
 * to its first with the arrowhead at the end. A style is read as Mermaid reads it, and a part of it that Mermaid
 * draws nothing of, or the allow-list refuses, is left out; `read` says what it left out of the text, and where.
 * A group with no name is called `group-1`, `group-2` and so on, in the order they close. A block is where its
 * own statement is, before the links that name it or after them, and a block only links name is where the first
 * of them is. (Mermaid's database places a block where the first statement that names it is, a link's too, so a
 * group declared after its links comes out empty.) A block declared again keeps its place and span, and takes
 * the new label and shape; a group declared again holds what each of its statements holds.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/block/lexer.ts, tokens.ts, parser.ts, db.ts, types.ts),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import type { Arrow, Line, Style } from "../model/Diagram.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as Block from "../types/Block.ts"
import { BlockBuilder, parseBlock, type Raw } from "../internal/mermaid/BlockParser.ts"
import { writtenCodes } from "../internal/mermaid/Codes.ts"
import { inputOffset } from "./Edits.ts"
import { MAX_TEXT, type Prepared, prepare, problemAt, where } from "../internal/mermaid/PeleText.ts"
import * as Source from "./Source.ts"
import * as Grammar from "./Grammar.ts"

// ---------------------------------------------------------------------------------------------- the model

const SHAPES: Readonly<Record<string, Block.Shape>> = {
  square: "rect",
  round: "round",
  stadium: "stadium",
  subroutine: "subroutine",
  cylinder: "cylinder",
  circle: "circle",
  doublecircle: "doublecircle",
  rect_left_inv_arrow: "asymmetric",
  diamond: "diamond",
  hexagon: "hexagon",
  lean_right: "parallelogram",
  lean_left: "parallelogram-alt",
  trapezoid: "trapezoid",
  inv_trapezoid: "trapezoid-alt"
}

const WAYS: ReadonlySet<string> = new Set(["right", "left", "up", "down", "x", "y"])

// ---------------------------------------------------------------------------------------------- styles

/** A part of a style as Mermaid reads it, and where it is in the prepared text: from its first character to past its last. */
type Part = Readonly<{ text: string; from: number; to: number; cut: boolean }>

/**
 * A style's parts as Mermaid's block reader reads them: split at every comma, brackets or not, and each piece at its
 * `;`s. A classDef first takes out each piece's first `;`, as Pele's `addStyleClass` does, so the parts on either side
 * of it run together. Blanks at a part's ends are not its own, and a part with nothing else is none.
 */
const partsOf = (text: string, at: number, classDef: boolean): ReadonlyArray<Part> => {
  const parts: Array<Part> = []
  let start = at
  for (const piece of text.split(",")) {
    const cut = classDef ? piece.indexOf(";") : -1
    let from = 0
    for (let end = 0; end <= piece.length; end++) {
      if (end < piece.length && (piece[end] !== ";" || end === cut)) continue
      const written = piece.slice(from, end)
      const isCut = cut >= from && cut < end
      const read = (isCut ? piece.slice(from, cut) + piece.slice(cut + 1, end) : written).trim()
      if (read !== "") parts.push({ text: read, from: start + from + written.length - written.trimStart().length, to: start + end - (written.length - written.trimEnd().length), cut: isCut })
      from = end + 1
    }
    start += piece.length + 1
  }
  return parts
}

/** How many more brackets a part opens than it closes. */
const opened = (text: string): number => text.split("(").length - text.split(")").length

/** Parts that draw nothing, side by side: one part, or one with the parts after it that a comma in its brackets split off. */
type Left = Readonly<{ from: number; to: number; parts: ReadonlyArray<Part> }>

/** What a style's parts draw, a later part over an earlier one, and the runs of them that draw nothing. */
const drawnOf = (parts: ReadonlyArray<Part>): Readonly<{ style: Style; left: ReadonlyArray<Left> }> => {
  const style: Record<string, string> = {}
  const left: Array<Left> = []
  let open = 0
  for (const part of parts) {
    const kept = Sanitize.style([part.text]).style
    const last = left[left.length - 1]
    if (Object.keys(kept).length > 0) {
      Object.assign(style, kept)
      open = 0
    } else if (open > 0 && last !== undefined) {
      left[left.length - 1] = { from: last.from, to: part.to, parts: [...last.parts, part] }
      open += opened(part.text)
    } else {
      left.push({ from: part.from, to: part.to, parts: [part] })
      open = opened(part.text)
    }
  }
  return { style, left }
}

/** What a reading says it left out of a text: each note at the place in the author's text that it is about. */
type Notes = Readonly<{
  /** A note on the part of the model at `path`, at the place an offset into the prepared text is in the author's text. */
  add: (path: string, at: number, what: string, why: string, fix: string) => void
  /** What the author wrote from one offset into the prepared text to another. */
  written: (from: number, to: number) => string
  /** What Mermaid read there: the prepared text, with the semicolons it took out gone and each code hidden. */
  read: (from: number, to: number) => string
  /** The notes, in the order of their places in the text. */
  all: () => ReadonlyArray<Problem.Problem>
}>

const notesOf = (source: Source.Source, prepared: Prepared): Notes => {
  const notes: Array<Problem.Problem> = []
  const offset = (at: number): number => prepared.before.length + inputOffset(prepared.passes, at)
  return {
    add: (path, at, what, why, fix) => notes.push(Problem.make({ code: "left-out", severity: "warning", path, what, why, fix, at: where(source, prepared, at) })),
    written: (from, to) => source.original.slice(offset(from), offset(to - 1) + 1),
    read: (from, to) => prepared.parsed.slice(from, to),
    all: () => [...notes].sort((a, b) => (a.at?.line ?? 0) - (b.at?.line ?? 0) || (a.at?.column ?? 0) - (b.at?.column ?? 0))
  }
}

/** Why a run of parts draws nothing, and its fix, from what the author wrote of it and what Mermaid read. */
const whyLeft = (run: Left, written: string, read: string): readonly [string, string] => {
  const semicolons = (text: string): number => text.split(";").length - 1
  const taken = run.parts.some((part) => part.cut) ? `a classDef's first ";" between commas` : semicolons(written) > semicolons(writtenCodes(read)) ? `a line's last ";" after a colour` : ""
  if (taken !== "") return [`Mermaid takes out ${taken}, so its parts run together`, `Write a comma between its parts: "${written.replace(/;/g, ",")}"`]
  if (run.parts.length > 1) return ["Mermaid splits a style at every comma, inside brackets too", "Write the value with no comma, such as a colour as #ff0000"]
  if (!written.includes(":")) return ['It has no ":" between a property and its value', "Write it as property:value, such as fill:#f9f"]
  return ["The allow-list keeps a source's styles to fills, strokes, colours, widths, dashes and type", "Remove it, or style the block's class on the page"]
}

/** The style a statement gives, as Mermaid reads it, with a note for each run of its parts that draws nothing. */
const styled = (text: string, at: number, classDef: boolean, path: string, notes: Notes): Style => {
  const { style, left } = drawnOf(partsOf(text, at, classDef))
  for (const run of left) {
    const written = notes.written(run.from, run.to)
    const [why, fix] = whyLeft(run, written, notes.read(run.from, run.to))
    notes.add(path, run.from, `The style "${written}" is left out`, why, fix)
  }
  return style
}

const classOf = (raw: Raw): string | undefined => {
  const names = (raw.classes ?? []).map((name) => name.trim()).filter((name) => name !== "")
  return names.length === 0 ? undefined : writtenCodes(names.join(" "))
}

const spanOf = (raw: Raw): number | undefined => (raw.widthInColumns === undefined || raw.widthInColumns === 1 ? undefined : raw.widthInColumns)

/** A block or group at `path` in the model, the place of each block by its name in `placed`, and a note for what its style leaves out. */
const itemOf = (raw: Raw, path: string, notes: Notes, placed: Map<string, string>): Block.Item => {
  if (raw.type === "space") return { type: "space", ...(raw.width === 1 || raw.width === undefined ? {} : { span: raw.width }) }
  placed.set(raw.id ?? "", path)
  const id = writtenCodes(raw.id ?? "")
  const label = raw.label === undefined || raw.label === raw.id || raw.label === "" ? undefined : writtenCodes(raw.label)
  const span = spanOf(raw)
  const cls = classOf(raw)
  const drawn = raw.styles === undefined ? {} : styled(raw.styles, raw.stylesAt ?? 0, false, `${path}.style`, notes)
  const style = Object.keys(drawn).length === 0 ? undefined : drawn
  if (raw.type === "composite") {
    const columns = raw.columns === undefined || raw.columns === -1 ? undefined : raw.columns
    return {
      type: "group",
      id,
      ...(label === undefined ? {} : { label }),
      ...(columns === undefined ? {} : { columns }),
      ...(span === undefined ? {} : { span }),
      ...(cls === undefined ? {} : { class: cls }),
      ...(style === undefined ? {} : { style }),
      items: (raw.children ?? []).map((child, index) => itemOf(child, `${path}.items[${index}]`, notes, placed))
    }
  }
  // Brackets that don't pair (`["x"}`) leave a label with no shape Mermaid names, and it is drawn as a plain box.
  const shape = SHAPES[raw.type ?? ""] ?? (raw.type === "na" && label !== undefined ? "rect" : undefined)
  const points = raw.type === "block_arrow" ? (raw.directions ?? []).map((way) => way.trim()).filter((way): way is Block.Way => WAYS.has(way)) : undefined
  return {
    type: "block",
    id,
    ...(label === undefined ? {} : { label }),
    ...(shape === undefined ? {} : { shape }),
    ...(points === undefined ? {} : { points }),
    ...(span === undefined ? {} : { span }),
    ...(cls === undefined ? {} : { class: cls }),
    ...(style === undefined ? {} : { style })
  }
}

const linkOf = (raw: Raw): Block.Link => {
  const head = raw.arrowTypeEnd !== ""
  const tail = raw.arrowTypeStart !== "arrow_open"
  const line: Line | undefined = raw.thickness === "thick" ? "thick" : raw.pattern === "dotted" ? "dotted" : undefined
  const reversed = tail && !head
  const arrow: Arrow = head && tail ? "both" : head || tail ? "end" : "none"
  return {
    from: writtenCodes((reversed ? raw.end : raw.start) ?? ""),
    to: writtenCodes((reversed ? raw.start : raw.end) ?? ""),
    ...(raw.label === undefined || raw.label === "" ? {} : { label: writtenCodes(raw.label) }),
    ...(line === undefined ? {} : { line }),
    ...(arrow === "none" ? {} : { arrow })
  }
}

const GENERATED = /^group-\d+$/

/** The unnamed groups numbered from 1 in the order they open, so a text and the text written from its model name them alike. */
const numbered = (items: ReadonlyArray<Block.Item>, next: { n: number }): ReadonlyArray<Block.Item> =>
  items.map((item) => {
    if (item.type !== "group") return item
    const id = GENERATED.test(item.id) ? `group-${++next.n}` : item.id
    return { ...item, id, items: numbered(item.items, next) }
  })

/** The model the builder put together, with a note for each style, or part of one, that it draws nothing of. */
const modelOf = (db: BlockBuilder, title: string, notes: Notes): Block.Model => {
  const classes: Record<string, Style> = {}
  for (const [name, definitions] of db.classes) {
    const path = `classes.${writtenCodes(name)}`
    // A class none of whose parts draws is still a class, as Mermaid's is, and the blocks in it are drawn plain.
    classes[writtenCodes(name)] = Object.assign({}, ...definitions.map(({ css, at }) => styled(css, at, true, path, notes)))
  }
  const placed = new Map<string, string>()
  const items = (db.root.children ?? []).map((raw, index) => itemOf(raw, `items[${index}]`, notes, placed))
  for (const { id, css, at } of db.replaced) {
    const name = writtenCodes(id)
    const path = placed.get(id)
    notes.add(
      path === undefined ? "" : `${path}.style`,
      at,
      `The style "${notes.written(at, at + css.length)}" for "${name}" is left out`,
      `A later style statement for "${name}" replaces it`,
      `Write all of ${name}'s style in one statement`
    )
  }
  for (const raw of db.unplaced()) {
    const name = writtenCodes(raw.id ?? "")
    const what = raw.styles === undefined ? "class" : raw.classes === undefined ? "style" : "style and class"
    notes.add(
      "",
      raw.at ?? 0,
      `The ${what} for "${name}" ${what === "style and class" ? "are" : "is"} left out`,
      `No block is called "${name}"`,
      // A class statement reads names apart at their commas, and a style statement takes the whole as one name.
      name.includes(",") ? "Write a style statement for each block" : "Name a block the diagram has"
    )
  }
  const columns = db.root.columns === undefined || db.root.columns === -1 ? undefined : db.root.columns
  return {
    title,
    ...(columns === undefined ? {} : { columns }),
    items: numbered(items, { n: 0 }),
    links: db.edges.map(linkOf),
    classes
  }
}

// ---------------------------------------------------------------------------------------------- decode

/** What reading a text gives: its model, and what the reading left out of the text, each a note at its place there. */
export type Read = Reader.Read<Block.Model>

/**
 * The text as a block diagram, with what its reading left out of it; or the problem that keeps it from being read.
 * The grammar's `read`, as `Mermaid.Block.read`.
 */
export const read = (text: string): Result.Result<Read, Problem.InvalidDiagram> => {
  if (text.length > MAX_TEXT) {
    return Reader.fail(Problem.make({
      code: "too-long",
      what: `The text is ${text.length} characters long, and Mermaid reads at most ${MAX_TEXT}`,
      why: Reader.UNREAD,
      fix: "Split it into smaller diagrams"
    }))
  }
  const source = Source.read(text)
  if (!Option.exists(Source.detect(text), (found) => found.type === "block")) {
    return Reader.fail(Problem.make({
      code: "not-block",
      what: "The text doesn't start with block or block-beta",
      why: Reader.UNREAD,
      fix: "Start the first line with block, then put the blocks under it",
      at: Source.at(source, source.firstLine)
    }))
  }
  const prepared = prepare(source)
  const db = new BlockBuilder()
  return Result.match(parseBlock(prepared.parsed, db), {
    onSuccess: () => {
      const notes = notesOf(source, prepared)
      const model = modelOf(db, source.title ?? "", notes)
      return Result.succeed({ model, notes: notes.all() })
    },
    onFailure: (error) => Reader.fail(problemAt(source, prepared, error))
  })
}

/** The text as a block diagram, or the problem that keeps it from being read. */
export const decode = (text: string): Result.Result<Block.Model, Problem.InvalidDiagram> => Result.map(read(text), ({ model }) => model)

// ---------------------------------------------------------------------------------------------- encode

/** A label between quotes: a quote in it can't be written, so it goes out as Mermaid's `#quot;`. */
const quoted = (value: string): string => `"${value.replace(/"/g, "#quot;")}"`

const BRACKETS: Readonly<Record<Block.Shape, readonly [string, string]>> = {
  rect: ["[", "]"],
  round: ["(", ")"],
  stadium: ["([", "])"],
  subroutine: ["[[", "]]"],
  cylinder: ["[(", ")]"],
  circle: ["((", "))"],
  doublecircle: ["(((", ")))"],
  asymmetric: [">", "]"],
  diamond: ["{", "}"],
  hexagon: ["{{", "}}"],
  parallelogram: ["[/", "/]"],
  "parallelogram-alt": ["[\\", "\\]"],
  trapezoid: ["[/", "\\]"],
  "trapezoid-alt": ["[\\", "/]"]
}

const css = (style: Style): string => Object.entries(style).map(([key, value]) => `${key}:${value}`).join(",")

const encodeItem = (item: Block.Item, indent: string, out: Array<string>): void => {
  if (item.type === "space") {
    out.push(`${indent}${item.span === undefined ? "space" : `space:${item.span}`}`)
    return
  }
  if (item.type === "group") {
    const name = GENERATED.test(item.id) ? "" : `:${item.id}${item.label === undefined ? "" : `[${quoted(item.label)}]`}${item.span === undefined ? "" : `:${item.span}`}`
    out.push(`${indent}block${name}`)
    if (item.columns !== undefined) out.push(`${indent}  columns ${item.columns}`)
    for (const inner of item.items) encodeItem(inner, `${indent}  `, out)
    out.push(`${indent}end`)
    return
  }
  const span = item.span === undefined ? "" : `:${item.span}`
  const words = quoted(item.label ?? item.id)
  if (item.points !== undefined) {
    out.push(`${indent}${item.id}<[${words}]>(${(item.points.length === 0 ? ["right"] : item.points).join(", ")})${span}`)
  } else if (item.shape === undefined && item.label === undefined) {
    out.push(`${indent}${item.id}${span}`)
  } else {
    const [open, close] = BRACKETS[item.shape ?? "rect"]
    out.push(`${indent}${item.id}${open}${words}${close}${span}`)
  }
}

const decorations = (items: ReadonlyArray<Block.Item>, out: Array<string>): void => {
  for (const item of items) {
    if (item.type === "space") continue
    if (item.type === "group") decorations(item.items, out)
    if (GENERATED.test(item.id)) continue
    if (item.class !== undefined) out.push(`  class ${item.id} ${item.class}`)
    if (item.style !== undefined) out.push(`  style ${item.id} ${css(item.style)}`)
  }
}

/** The three lines a block's text draws a link with. It has one broken line, which reads as dotted, and none that isn't drawn. */
const LINKS: Readonly<Record<string, readonly [string, string, string]>> = {
  solid: ["--", "---", "-->"],
  dotted: ["-.", "-.-", "-.->"],
  thick: ["==", "===", "==>"]
}

/** A link's line of text, or nothing where the text has no line like the link's. */
const encodeLink = (link: Block.Link): string | undefined => {
  const marks = LINKS[link.line ?? "solid"]
  if (marks === undefined) return undefined
  const [start, plain, headed] = marks
  const mark = link.arrow === "both" ? `<${headed}` : link.arrow === "end" ? headed : plain
  if (link.label === undefined) return `  ${link.from} ${mark} ${link.to}`
  return `  ${link.from}${start} ${quoted(link.label)} ${mark} ${link.to}`
}

/** The model as a block's text, or why not: a link with a line the text has none like, by its path. */
export const encode = (model: Block.Model): Result.Result<string, Problem.InvalidDiagram> => {
  const unsaid = model.links.findIndex((link) => encodeLink(link) === undefined)
  if (unsaid >= 0) {
    return Result.fail(Reader.unwritten({
      path: `links[${unsaid}].line`,
      what: `A block's text draws no ${model.links[unsaid]?.line ?? ""} line`,
      fix: "Make the line solid, dotted or thick, or keep the diagram as JSON or YAML of its model, which says every line"
    }))
  }
  const links = model.links.flatMap((link) => encodeLink(link) ?? [])
  const out: Array<string> = []
  out.push(...Source.frontMatter(model.title))
  out.push("block")
  if (model.columns !== undefined) out.push(`  columns ${model.columns}`)
  for (const item of model.items) encodeItem(item, "  ", out)
  out.push(...links)
  // A class with no style is written as a lone `;`, which Mermaid takes out: a classDef with nothing after its name reads
  // the next line as its style.
  for (const [name, style] of Object.entries(model.classes)) out.push(`  classDef ${name} ${Object.keys(style).length === 0 ? ";" : css(style)}`)
  decorations(model.items, out)
  // Mermaid reads no diagram with nothing in it; `columns auto` is nothing.
  if (out[out.length - 1] === "block") out.push("  columns auto")
  return Result.succeed(`${out.join("\n")}\n`)
}

/**
 * Mermaid's `block` or `block-beta`, read into the block diagram's model, with what the read left out, and written
 * back where its text can say the model, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Reading<Block.Model> = Grammar.make({ type: Block.type, keywords: [["block", /^\s*block(-beta)?/]], decode, read, encode })
