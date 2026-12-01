/**
 * Mermaid flowchart text as a diagram. `Mermaid.Flowchart` is the grammar from the text to a `Diagram`, so a page
 * or an agent writes the Mermaid it knows and gets a diagram the library checks, lays out and draws with the
 * page's own cards, and a diagram goes back out as Mermaid for anywhere that draws it.
 *
 * Reading is Mermaid's own grammar (FlowchartGrammar.ts), its statements gathered as Pele's database gathers
 * them: whatever Mermaid reads, this reads, and whatever Mermaid refuses, this refuses, with the line and column,
 * as Pele does where the two differ. A node keeps its label, its shape by its short name
 * (`diam`, `cyl`, `circle`...), its class as its kind, its subgraph as its group, a `click`'s link and tooltip,
 * and the styles `classDef`, `style` and `class` give it. A line keeps its label, its dash, thickness or
 * invisibility, its heads and its `x` and `o` ends, the steps its extra dashes ask for, its kind and its
 * `linkStyle`. A subgraph becomes a group, with its title, its parent, its own direction and whether it's
 * collapsed. Styles and links go through the allow-list, and `read` says what it left out, at the statement that
 * wrote it. `accTitle` or the front matter's title is the title, and the front matter's or `%%{init}%%`'s curve,
 * spacing and wrapping width set the layout: a step curve bends square (stepBefore as a line leaves a step,
 * stepAfter as it reaches the next), a linear one runs straight, and any other curves. A line's own curve bends
 * that line.
 * `@{ icon }` and `@{ img }` give a node its icon and its image, the image through the allow-list too.
 * Clicks that call a function are read and never run.
 *
 * Writing keeps what Mermaid holds: the title, the flow's direction, each node's label, shape, kind, style, link
 * and tooltip, each line's label, dash, thickness, ends, length, kind and style, and the groups with their
 * labels, kinds and styles, and a flow's direction, lines, spacing and wrapping width. A note, a sentence, a
 * source, the lanes, the steps and any layout but a flow are left out.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/flowchart/db.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import { Array, Predicate, Result, Schema } from "effect"
import * as Limits from "../draw/Limits.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import type { Diagram, Edge, End, Group, Lines, Node } from "../model/Diagram.ts"
import * as Label from "../text/Label.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as Shapes from "../internal/picture/Shapes.ts"
import { decodeEntities, written } from "../internal/mermaid/Codes.ts"
import * as FlowchartGrammar from "../internal/mermaid/FlowchartGrammar.ts"
import type { Arrow, LabelType, Said } from "../internal/mermaid/FlowchartGrammar.ts"
import { parseYaml } from "../internal/mermaid/Yaml.ts"
import * as Grammar from "./Grammar.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import { safeUrl } from "../internal/mermaid/Url.ts"
import { type as flowchart } from "../types/Flowchart.ts"
import { messageOf } from "../internal/Thrown.ts"

/** The flowchart's section of the config: a gap or a width is a finite number of 0 or more. */
const FLOWCHART = /* @__PURE__ */ ConfigSection.make("flowchart", {
  inheritDir: Schema.Boolean,
  curve: Schema.String,
  nodeSpacing: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  rankSpacing: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  wrappingWidth: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
})

type Close = readonly [string, string | undefined]

type Opener = Readonly<{ open: string; closes: ReadonlyArray<Close> }>

/** Each bracket shape and the shape a node drawn in it gets. A plain box has none. */
const OPENERS: ReadonlyArray<Opener> = [
  { open: "(((", closes: [[")))", "dbl-circ"]] },
  { open: "(-", closes: [["-)", "ellipse"]] },
  { open: "([", closes: [["])", "stadium"]] },
  { open: "((", closes: [["))", "circle"]] },
  { open: "(", closes: [[")", "rounded"]] },
  { open: "[[", closes: [["]]", "fr-rect"]] },
  { open: "[(", closes: [[")]", "cyl"]] },
  { open: "[/", closes: [["/]", "lean-r"], ["\\]", "trap-b"]] },
  { open: "[\\", closes: [["\\]", "lean-l"], ["/]", "trap-t"]] },
  { open: "[", closes: [["]", undefined]] },
  { open: "{{", closes: [["}}", "hex"]] },
  { open: "{", closes: [["}", "diam"]] },
  { open: ">", closes: [["]", "odd"]] }
]

/** The brackets that draw each shape, for writing. */
const BRACKETS: ReadonlyMap<string, readonly [string, string]> = new Map(
  OPENERS.flatMap(({ open, closes }) => closes.flatMap(([close, shape]) => (shape === undefined ? [] : [[shape, [open, close] as const]])))
)

/** A node as Pele's database keeps it: its label, Mermaid's name for its shape, and what its data and its lines' statements give it. */
type Vertex = {
  readonly id: string
  text: string
  labelType: LabelType
  type?: string | undefined
  readonly styles: Array<string>
  readonly classes: Array<string>
  /** The link as its click writes it, which Mermaid's check reads when the node is made. */
  link?: string | undefined
  linkTarget?: string | undefined
  icon?: string | undefined
  img?: string | undefined
  constraint?: string | undefined
  pos?: string | undefined
  assetWidth?: number | undefined
  assetHeight?: number | undefined
}

/** A line as Pele's database keeps it. Its curve is a name, or anything its data gives it. */
type FlowEdge = Arrow & {
  readonly start: string
  readonly end: string
  readonly id: string
  /** Whether the author named the line, `A e1@--> B`, where Mermaid made its id from its ends. */
  readonly isUserDefinedId: boolean
  readonly text: string
  readonly labelType: LabelType
  readonly classes: Array<string>
  style?: ReadonlyArray<string> | undefined
  interpolate: unknown
}

type FlowSubgraph = {
  readonly id: string
  readonly nodes: Array<string>
  readonly title: string
  readonly labelType: LabelType
  readonly classes: Array<string>
  readonly dir: string | undefined
  metadata: Readonly<Record<string, unknown>>
}

/** What a flowchart's text says, as Pele's database holds it. */
type Model = {
  readonly title: string | undefined
  direction: string | undefined
  readonly nodes: Map<string, Vertex>
  readonly edges: Array<FlowEdge>
  readonly subgraphs: Array<FlowSubgraph>
  /** Each class's styles. Pele keeps the colours of its text apart too, which are among them. */
  readonly classes: Map<string, Array<string>>
  readonly tooltips: Map<string, string>
  /** The nodes a click calls a function on, which is never run. */
  readonly calls: Set<string>
  defaultEdgeStyle: ReadonlyArray<string> | undefined
  defaultInterpolate: string | undefined
  accTitle: string | undefined
}

const isMapping = (value: unknown): value is Readonly<Record<string, unknown>> => Predicate.isObject(value)

/** A model as it is gathered, and what Pele's database looks a name up by as it gathers. */
type Gathering = Readonly<{
  model: Model
  /** Whether a subgraph that gives no direction takes the flow's. */
  inheritDir: boolean
  subgraphs: Map<string, FlowSubgraph>
  edges: Map<string, FlowEdge>
  /** How many lines run from one node to another, for the ids Mermaid makes them. */
  pairs: Map<string, number>
  /** The most lines the text may make, past which it stops, since `a & b --> c & d` multiplies them. */
  mostEdges: number
  /**
   * Where the statements are that say what the allow-list may leave out: `style:`, `classDef:` and `linkStyle:`
   * each with the styles it gives, `link:` the click that gives a node's link, `call:` its first that calls a
   * function, and `image:` the `@{` that gives its image. A part's later `style` or `classDef` adds to its styles,
   * and a later `linkStyle`, click or image takes the place of the one before, as each does in the model.
   */
  places: Map<string, Array<Placed>>
}>

/** Where a statement is, and the styles it gives, if any. */
type Placed = Readonly<{ at: Grammar.Place; styles: ReadonlyArray<string> }>

/** A statement's place, kept after those before it under its key, or in their place. */
const put = ({ places }: Gathering, key: string, placed: Placed, replaces = false): void => {
  const known = places.get(key)
  if (known === undefined || replaces) places.set(key, [placed])
  else known.push(placed)
}

const gatheringOf = (title: string | undefined, inheritDir: boolean, mostEdges: number): Gathering => ({
  model: {
    title,
    direction: undefined,
    nodes: new Map(),
    edges: [],
    subgraphs: [],
    classes: new Map(),
    tooltips: new Map(),
    calls: new Set(),
    defaultEdgeStyle: undefined,
    defaultInterpolate: undefined,
    accTitle: undefined
  },
  inheritDir,
  subgraphs: new Map(),
  edges: new Map(),
  pairs: new Map(),
  mostEdges,
  places: new Map()
})

const vertexOf = ({ model }: Gathering, id: string): Vertex => {
  const known = model.nodes.get(id)
  if (known !== undefined) return known
  const made: Vertex = { id, text: id, labelType: "text", styles: [], classes: [] }
  model.nodes.set(id, made)
  return made
}

/** Each of the ids, with commas between them, that names a node, a line or a subgraph, given the class. */
const classed = ({ model, edges, subgraphs }: Gathering, ids: string, name: string): void => {
  for (const id of ids.split(",")) {
    model.nodes.get(id)?.classes.push(name)
    edges.get(id)?.classes.push(name)
    subgraphs.get(id)?.classes.push(name)
  }
}

/** What a node's `@{ ... }` says: of a subgraph its view, of a line its curve, and of a node its shape, label, icon and image. */
const data = (gathering: Gathering, { id, data: written, at }: Said<"data">): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    const parsed = yield* Result.mapError(
      parseYaml(written.includes("\n") ? `${written}\n` : `{\n${written}\n}`),
      (error) => ({ what: `Metadata of "${id}" is not valid YAML. ${messageOf(error)}`, at })
    )
    // Data that isn't a mapping says nothing.
    const doc = isMapping(parsed) ? parsed : {}
    const subgraph = gathering.subgraphs.get(id)
    if (subgraph !== undefined) {
      subgraph.metadata = { ...subgraph.metadata, ...doc }
      return
    }
    const edge = gathering.edges.get(id)
    if (edge !== undefined) {
      if (doc["curve"] !== undefined) edge.interpolate = doc["curve"]
      return
    }
    const vertex = vertexOf(gathering, id)
    const present = (value: unknown): boolean => Boolean(value)
    if (present(doc["shape"])) {
      const shape = String(doc["shape"])
      if (shape !== shape.toLowerCase() || shape.includes("_")) {
        return yield* Result.fail({ what: `"${shape}" is no shape: Mermaid names its shapes in lower case, with - between words, such as lean-r or cyl`, at, code: "meaning" })
      }
      if (!Shapes.MERMAID.has(shape)) return yield* Result.fail({ what: `"${shape}" is no shape: write one of Mermaid's names for one, such as rect, diam, cyl or doc`, at, code: "meaning" })
      vertex.type = shape
    }
    const label = doc["label"]
    if (present(label)) {
      vertex.text = String(label)
      const type = doc["labelType"]
      vertex.labelType = type === "text" || type === "string" ? "text" : "markdown"
    }
    // An icon or an image takes the place of a label the data doesn't give.
    const unlabelled = typeof label !== "string" || label.trim() === ""
    if (present(doc["icon"])) {
      vertex.icon = String(doc["icon"])
      if (unlabelled && vertex.text === id) vertex.text = ""
    }
    if (present(doc["pos"])) vertex.pos = String(doc["pos"])
    if (present(doc["img"])) {
      vertex.img = String(doc["img"])
      put(gathering, `image:${id}`, { at, styles: [] }, true)
      if (unlabelled && vertex.text === id) vertex.text = ""
    }
    if (present(doc["constraint"])) vertex.constraint = String(doc["constraint"])
    if (present(doc["w"])) vertex.assetWidth = Number(doc["w"])
    if (present(doc["h"])) vertex.assetHeight = Number(doc["h"])
  })

/** A line, with the id it is given if no line has that id yet, or one Mermaid makes from its ends. */
const edge = (
  { model, edges, pairs, mostEdges }: Gathering,
  start: string,
  end: string,
  { arrow, label, id: given }: Said<"edge">
): Result.Result<void, Grammar.Failure> => {
  if (model.edges.length >= mostEdges) {
    // Pele's words, with the limit the text is read with, and the limits' own why and fix.
    const { why, fix } = Limits.tooManyEdges(mostEdges)
    return Result.fail({ code: "too-many-edges", what: `Edge limit exceeded. The limit is ${mostEdges}.`, why, fix })
  }
  const pair = `${start}\0${end}`
  const count = pairs.get(pair) ?? 0
  const isUserDefinedId = given !== undefined && !edges.has(given)
  const id = isUserDefinedId ? given : `L_${start}_${end}_${count === 0 ? 0 : count + 1}`
  const made: FlowEdge = {
    ...arrow,
    length: arrow.length === undefined ? undefined : Math.min(arrow.length, 10),
    start,
    end,
    id,
    isUserDefinedId,
    text: label?.text ?? "",
    labelType: label?.type ?? "text",
    classes: [],
    interpolate: model.defaultInterpolate
  }
  model.edges.push(made)
  pairs.set(pair, count + 1)
  if (!edges.has(id)) edges.set(id, made)
  return Result.void
}

/** The lines from each start to each end. The one from the last start to the first end takes the id the statement gives. */
const lines = (gathering: Gathering, statement: Said<"edge">): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    const last = Array.lastNonEmpty(statement.from)
    const first = Array.headNonEmpty(statement.to)
    for (const start of statement.from) {
      for (const end of statement.to) yield* edge(gathering, start, end, start === last && end === first ? statement : { ...statement, id: undefined })
    }
  })

const linkStyle = (gathering: Gathering, { positions, interpolate, styles, at }: Said<"linkStyle">): Result.Result<void, Grammar.Failure> => {
  const { model } = gathering
  const past = positions.find((position) => position !== "default" && model.edges[Number(position)] === undefined)
  if (past !== undefined) {
    return Result.fail({
      what: `The index ${past} for linkStyle is out of bounds. Valid indices for linkStyle are between 0 and ${
        model.edges.length - 1
      }. (Help: Ensure that the index is within the range of existing edges.)`,
      code: "meaning"
    })
  }
  // A line's styles are drawn with no fill unless they give one.
  const lined = styles === undefined || styles.some((style) => style.startsWith("fill")) ? styles : [...styles, "fill:none"]
  for (const position of positions) {
    if (styles !== undefined) put(gathering, `linkStyle:${position}`, { at, styles }, true)
    const line = model.edges[Number(position)]
    if (line === undefined) {
      model.defaultInterpolate = interpolate ?? model.defaultInterpolate
      model.defaultEdgeStyle = styles ?? model.defaultEdgeStyle
    } else {
      line.interpolate = interpolate ?? line.interpolate
      line.style = lined ?? line.style
    }
  }
  return Result.void
}

const classDef = (gathering: Gathering, statement: Said<"classDef">): void => {
  const { model } = gathering
  // Each style, split at each comma but one written `\,`.
  const styles = statement.styles.join().replace(/\\,/g, "§§§").replace(/,/g, ";").replace(/§§§/g, ",").split(";")
  for (const id of statement.ids.split(",")) {
    put(gathering, `classDef:${id}`, { at: statement.at, styles })
    const known = model.classes.get(id) ?? []
    model.classes.set(id, known)
    for (const style of styles) known.push(style)
  }
}

const click = (gathering: Gathering, statement: Said<"click">): void => {
  const { model } = gathering
  const ids = statement.ids.split(",")
  const url = statement.href?.trim()
  for (const id of ids) {
    const vertex = model.nodes.get(id)
    if (vertex === undefined) continue
    if (url !== undefined) {
      vertex.link = url === "" ? undefined : url
      vertex.linkTarget = statement.target
      put(gathering, `link:${id}`, { at: statement.at, styles: [] }, true)
    }
    if (statement.call && !model.calls.has(id)) {
      model.calls.add(id)
      put(gathering, `call:${id}`, { at: statement.at, styles: [] })
    }
  }
  classed(gathering, statement.ids, "clickable")
  const tooltip = statement.tooltip
  if (tooltip !== undefined) for (const id of ids) model.tooltips.set(id, tooltip)
}

/** A subgraph, or more names for one given before. A name more than one lists belongs to the first, as the diagram reads them. */
const subgraph = ({ model, inheritDir, subgraphs }: Gathering, statement: Said<"subgraph">): void => {
  const nodes = statement.names.filter((name) => name !== statement.id)
  const known = subgraphs.get(statement.id)
  if (known !== undefined) {
    known.nodes.push(...nodes)
    return
  }
  const made: FlowSubgraph = {
    id: statement.id,
    nodes,
    title: statement.title?.text ?? "",
    labelType: statement.title?.type ?? "markdown",
    classes: [],
    dir: statement.direction ?? (inheritDir ? model.direction : undefined),
    metadata: {}
  }
  model.subgraphs.push(made)
  subgraphs.set(made.id, made)
}

/**
 * The statements of a text, said to a model as its grammar reads them and gathered as Pele's database gathers
 * them. It refuses what Pele's database refuses, as it comes: a node's data that isn't YAML or names no shape, a
 * line `linkStyle` names past the last, and more lines than Pele allows.
 */
const gather = (gathering: Gathering): FlowchartGrammar.Say => (statement) => {
  const { model, edges } = gathering
  switch (statement.is) {
    case "direction":
      model.direction = statement.way
      break
    case "vertex": {
      // A name a line has taken as its id names that line, and no node.
      if (edges.has(statement.id)) break
      const vertex = vertexOf(gathering, statement.id)
      if (statement.label !== undefined) {
        vertex.text = statement.label.text.trim()
        vertex.labelType = statement.label.type
      }
      if (statement.shape !== undefined) vertex.type = statement.shape
      break
    }
    case "style":
      if (edges.has(statement.id)) break
      vertexOf(gathering, statement.id).styles.push(...statement.styles)
      put(gathering, `style:${statement.id}`, statement)
      break
    case "data":
      return data(gathering, statement)
    case "edge":
      return lines(gathering, statement)
    case "linkStyle":
      return linkStyle(gathering, statement)
    case "classDef":
      classDef(gathering, statement)
      break
    case "class":
      classed(gathering, statement.ids, statement.name)
      break
    case "click":
      click(gathering, statement)
      break
    case "subgraph":
      subgraph(gathering, statement)
      break
    case "accTitle":
      model.accTitle = statement.text
  }
  return Result.void
}

/**
 * What Mermaid's grammar read, before it's a diagram: the model Pele's database would hold, the text it came from,
 * and where the statements are that say what the allow-list may leave out.
 */
type Parsed = Readonly<{ model: Model; source: Source.Source; places: ReadonlyMap<string, ReadonlyArray<Placed>> }>

/** The text read by Mermaid's flowchart grammar, or the problem that stops it, at its line and column. */
const parse = (text: string, mostEdges: number = Limits.DEFAULT.edges): Result.Result<Parsed, Problem.InvalidDiagram> =>
  Grammar.read(text, "flowchart", (body, { title, source, place }) => {
    const gathering = gatheringOf(title, FLOWCHART(source.config).inheritDir === true, mostEdges)
    return Result.map(FlowchartGrammar.parse(body, place, gather(gathering)), () => ({ model: gathering.model, source, places: gathering.places }))
  })

/** Mermaid's codes and HTML's entities as the characters they stand for, each kept from reading as a mark. */
const CODE = /ﬂ°°?[^¶]*¶ß|&(?:#\d+|#[xX][0-9a-fA-F]+|\w+);/g
const MARKS = /[\\*_`~<#&]/g
const MARKDOWN = /[\\*_`~]/g

/** A `<br>` as a new line. */
const BREAK = /<br\s*\/?>/gi

/**
 * A label as the reader sees it: Mermaid's codes read once, a break as a new line, and anything a code stands
 * for kept as written. A label that isn't a Markdown string keeps its `*`, `_`, `` ` `` and `~` as written too;
 * its tags, such as `<b>`, still mark it. A backslash keeps a character as written only where it would mark.
 */
export const labelOf = (text: string | undefined, type: LabelType = "text"): string => {
  const words = (text ?? "").replace(BREAK, "\n").trim()
  const parts = words.split(CODE)
  const codes = (words.match(CODE) ?? []).map((code) => decodeEntities(code))
  const joined = (part: (text: string) => string, code: (text: string) => string): string =>
    parts.map((text, index) => part(text) + code(codes[index] ?? "")).join("")
  const kept = (text: string): string => text.replace(MARKS, "\\$&")
  const literal = (text: string): string => text.replace(MARKDOWN, "\\$&")
  const same = (text: string): string => text
  const exact = joined(type === "markdown" ? same : literal, kept)
  const runs = JSON.stringify(Label.parse(exact))
  if (!exact.includes("\\")) return exact
  // Each backslash the runs don't need, taken out again.
  let label = exact
  for (let index = label.length - 1; index >= 0; index--) {
    if (label[index] !== "\\" || label[index - 1] === "\\") continue
    const fewer = label.slice(0, index) + label.slice(index + 1)
    if (JSON.stringify(Label.parse(fewer)) === runs) label = fewer
  }
  return label
}

const CLASS_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

/** The last class Mermaid gives a thing, as its kind: a class's name, not one Mermaid gives itself. */
const kindOf = (classes: ReadonlyArray<string>): string | undefined =>
  classes.filter((name) => CLASS_NAME.test(name) && name !== "clickable" && name !== "default").at(-1)

const DIRECTIONS: Readonly<Record<string, NonNullable<Group["direction"]>>> = { TB: "down", TD: "down", BT: "up", LR: "right", RL: "left" }

/** Mermaid's curve for each way a line bends. */
const CURVES: Readonly<Record<Lines, string>> = { curved: "basis", square: "step", "square-start": "stepBefore", "square-end": "stepAfter", straight: "linear" }

/** Where Mermaid's click opens a link. */
const TARGETS = ["_blank", "_self", "_parent", "_top"] as const

/** A curve Mermaid bends at right angles. */
const SQUARE = /^step/i

type Notes = Array<Problem.Problem>

const note = (notes: Notes, path: string, what: string, why: string, fix: string, at: Problem.At | undefined): void => {
  notes.push(Problem.make({ code: "left-out", severity: "warning", path, what, why, fix, ...(at === undefined ? {} : { at }) }))
}

/**
 * An image's size, fit and place from its node's `@{ w, h, constraint, pos }`, as Pele reads them: a side from 1
 * to 4,000 pixels, constraint on or off, and pos t for the label over the image or b for it under.
 */
const imageFields = (
  vertex: Readonly<{ assetWidth?: number | undefined; assetHeight?: number | undefined; constraint?: string | undefined; pos?: string | undefined }>,
  path: string,
  notes: Notes,
  where: Problem.At | undefined
): Pick<Node, "imageWidth" | "imageHeight" | "imageFit" | "imageAt"> => {
  const side = (value: number | undefined, key: "w" | "h"): number | undefined => {
    if (value === undefined) return undefined
    if (Number.isFinite(value) && value > 0 && value <= 4000) return value
    note(notes, `${path}.image`, `The image's ${key} of ${value} is left out`, "An image's side is from 1 to 4,000 pixels", `Give ${key} a number of pixels, such as 80`, where)
    return undefined
  }
  const width = side(vertex.assetWidth, "w")
  const height = side(vertex.assetHeight, "h")
  const fit = vertex.constraint === "on" ? "contain" : vertex.constraint === "off" ? "fill" : undefined
  if (vertex.constraint !== undefined && fit === undefined) {
    note(notes, `${path}.image`, `The image's constraint "${vertex.constraint}" is left out`, "constraint is on, which keeps the image's shape, or off", "Write constraint: on or constraint: off", where)
  }
  const at = vertex.pos === "t" ? "bottom" : vertex.pos === "b" ? "top" : undefined
  if (vertex.pos !== undefined && at === undefined) {
    note(notes, `${path}.image`, `The label's pos "${vertex.pos}" is left out`, "pos is t, for the label over the image, or b, for it under", "Write pos: t or pos: b", where)
  }
  return {
    ...(width === undefined ? {} : { imageWidth: width }),
    ...(height === undefined ? {} : { imageHeight: height }),
    ...(fit === undefined ? {} : { imageFit: fit }),
    ...(at === undefined ? {} : { imageAt: at })
  }
}

/**
 * The diagram the grammar's statements say, and what the allow-list left out of it, each at the statement that
 * wrote it: a style at the first `classDef`, `linkStyle` or `style` of the part's whose styles it leaves one of, a
 * link at its click and an image at its `@{`.
 */
const diagramOf = (parsed: Parsed): Reader.Read<Diagram> => {
  const { model, source, places } = parsed
  const notes: Notes = []
  const atOf = (placed: Placed | undefined): Problem.At | undefined => (placed === undefined ? undefined : { ...Problem.atLine(source.original, placed.at.line), column: placed.at.column })
  const placeOf = (key: string): Problem.At | undefined => atOf(places.get(key)?.[0])
  const styled = (parts: ReadonlyArray<string>, path: string, keys: ReadonlyArray<string>): Readonly<{ style?: Readonly<Record<string, string>> }> => {
    const { style, dropped } = Sanitize.style(parts)
    if (dropped.length > 0) {
      const wrote = keys.flatMap((key) => places.get(key) ?? []).find((each) => Sanitize.style(each.styles).dropped.length > 0)
      note(notes, path, `The style ${dropped.map((part) => `"${part}"`).join(", ")} is left out`, "The allow-list keeps a source's styles to fills, strokes, colours, widths, dashes and type", "Remove it, or give the thing a kind and style the kind on the page", atOf(wrote))
    }
    return Object.keys(style).length === 0 ? {} : { style }
  }
  const compiled = (classes: ReadonlyArray<string>): ReadonlyArray<string> => classes.flatMap((name) => model.classes.get(name) ?? [])

  const subgraphs = new Map<string, FlowSubgraph>(model.subgraphs.map((subgraph) => [subgraph.id, subgraph]))
  const parentOf = new Map<string, string>()
  for (let index = model.subgraphs.length - 1; index >= 0; index--) {
    const subgraph = model.subgraphs[index]
    if (subgraph !== undefined) for (const id of subgraph.nodes) parentOf.set(id, subgraph.id)
  }

  const nodes = [...model.nodes.values()].filter((vertex) => !subgraphs.has(vertex.id)).map((vertex, index): Node => {
    const path = `nodes[${index}]`
    const named = vertex.type === undefined ? undefined : Shapes.nameOf(vertex.type)
    const shape = named === undefined || named === "rect" ? undefined : named
    const kind = kindOf(vertex.classes)
    const group = parentOf.get(vertex.id)
    const checked = vertex.link === undefined ? undefined : safeUrl(vertex.link)
    const link = checked === undefined ? undefined : Sanitize.href(decodeEntities(checked))
    if (vertex.link !== undefined && link === undefined) {
      // Mermaid's own check blanks a javascript:, data: or vbscript: link before the allow-list sees it, and the note doesn't say it again.
      const written = checked === undefined ? `on ${vertex.id}` : `"${checked}"`
      note(notes, `${path}.link`, `The link ${written} is left out`, `The allow-list passes links that are relative or use ${Sanitize.LINK_SCHEMES.join(", ")}`, "Link to a page by its address", placeOf(`link:${vertex.id}`))
    }
    const target = link === undefined ? undefined : TARGETS.find((each) => each === vertex.linkTarget)
    if (model.calls.has(vertex.id)) {
      note(notes, `${path}.link`, `The click on ${vertex.id} calls a function, which is left out`, "A diagram's text never runs code on the page that draws it", "Link to a page by its address with click and href", placeOf(`call:${vertex.id}`))
    }
    const tooltip = model.tooltips.get(vertex.id)
    const image = vertex.img === undefined ? undefined : Sanitize.href(decodeEntities(vertex.img), Sanitize.IMAGE_SCHEMES)
    const pictureAt = placeOf(`image:${vertex.id}`)
    if (vertex.img !== undefined && image === undefined) {
      note(notes, `${path}.image`, `The image "${vertex.img}" is left out`, `The allow-list passes images that are relative or use ${Sanitize.IMAGE_SCHEMES.join(", ")}`, "Point to the image by an https address", pictureAt)
    }
    const pictured = image === undefined ? {} : imageFields(vertex, path, notes, pictureAt)
    return {
      id: vertex.id,
      label: labelOf(vertex.text, vertex.labelType),
      ...(shape === undefined ? {} : { shape }),
      ...(kind === undefined ? {} : { kind }),
      ...(group === undefined ? {} : { group }),
      ...(vertex.icon === undefined ? {} : { icon: decodeEntities(vertex.icon) }),
      ...(image === undefined ? {} : { image }),
      ...pictured,
      ...(link === undefined ? {} : { link }),
      ...(target === undefined ? {} : { target }),
      ...(tooltip === undefined ? {} : { tooltip: decodeEntities(tooltip) }),
      ...styled([...compiled(["default", "node", ...vertex.classes]), ...vertex.styles], `${path}.style`, [
        ...["default", "node", ...vertex.classes].map((name) => `classDef:${name}`),
        `style:${vertex.id}`
      ])
    }
  })

  // Groups in the order their subgraphs open, each after its parent.
  const childrenOf = new Map<string, Array<FlowSubgraph>>()
  const roots: Array<FlowSubgraph> = []
  model.subgraphs.forEach((subgraph) => {
    const parent = parentOf.get(subgraph.id)
    if (parent === undefined) roots.push(subgraph)
    else childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), subgraph])
  })
  const ordered: Array<FlowSubgraph> = []
  const visit = (subgraph: FlowSubgraph): void => {
    if (ordered.includes(subgraph)) return
    ordered.push(subgraph)
    ;(childrenOf.get(subgraph.id) ?? []).forEach(visit)
  }
  roots.forEach(visit)
  model.subgraphs.forEach(visit)
  const groups = ordered.map((subgraph, index): Group => {
    const vertex = model.nodes.get(subgraph.id)
    const classes = [...subgraph.classes, ...(vertex?.classes ?? [])]
    const kind = kindOf(classes)
    const parent = parentOf.get(subgraph.id)
    const direction = subgraph.dir === undefined ? undefined : DIRECTIONS[subgraph.dir]
    const label = labelOf(subgraph.title, subgraph.labelType)
    return {
      id: subgraph.id,
      ...(label.trim() === "" ? {} : { label }),
      ...(kind === undefined ? {} : { kind }),
      ...(parent === undefined ? {} : { group: parent }),
      ...(direction === undefined ? {} : { direction }),
      ...(subgraph.metadata["view"] === "collapsed" ? { collapsed: true } : {}),
      ...styled([...compiled(classes), ...(vertex?.styles ?? [])], `groups[${index}].style`, [...classes.map((name) => `classDef:${name}`), `style:${subgraph.id}`])
    }
  })

  const options = FLOWCHART(source.config)
  const curve = options.curve ?? model.defaultInterpolate
  // A line's data may give it a curve that isn't a name, which reads as the name it is written as.
  const linesOf = (curve: unknown): Lines | undefined => {
    if (curve === undefined) return undefined
    const name = String(curve)
    return name === "stepBefore" ? "square-start" : name === "stepAfter" ? "square-end" : SQUARE.test(name) ? "square" : name === "linear" ? "straight" : "curved"
  }
  const flowLines = linesOf(curve) ?? "curved"
  const edges = model.edges.map((raw, index): Edge => {
    // A line's own curve, or linkStyle default's, or the config's, as Mermaid takes them; kept where it isn't the flow's.
    const own = linesOf(raw.interpolate || model.defaultInterpolate || options.curve)
    const invisible = raw.stroke === "invisible"
    const type = raw.type ?? "arrow_point"
    const double = type.startsWith("double_")
    const head = type.replace("double_", "")
    const end: End | undefined = head === "arrow_circle" ? "circle" : head === "arrow_cross" ? "cross" : undefined
    const arrow = invisible || type === "arrow_open" || end !== undefined ? "none" : double ? "both" : undefined
    const ends = invisible || end === undefined ? undefined : double ? { start: end, end } : { end }
    const line = raw.stroke === "thick" ? "thick" : raw.stroke === "dotted" ? "dashed" : invisible ? "invisible" : undefined
    const label = labelOf(raw.text, raw.labelType)
    const kind = kindOf(raw.classes)
    return {
      ...(raw.isUserDefinedId ? { id: raw.id } : {}),
      from: raw.start,
      to: raw.end,
      ...(label === "" ? {} : { label }),
      ...(kind === undefined ? {} : { kind }),
      ...(line === undefined ? {} : { line }),
      ...(arrow === undefined ? {} : { arrow }),
      ...(ends === undefined ? {} : { ends }),
      ...(raw.length !== undefined && raw.length > 1 ? { length: raw.length } : {}),
      ...(own === undefined || own === flowLines ? {} : { lines: own }),
      ...styled([...(model.defaultEdgeStyle ?? []), ...(raw.style ?? []), ...compiled(raw.classes)], `edges[${index}].style`, [
        "linkStyle:default",
        `linkStyle:${index}`,
        ...raw.classes.map((name) => `classDef:${name}`)
      ])
    }
  })

  const lines = flowLines === "curved" ? undefined : flowLines
  const direction = model.direction === undefined ? "down" : (DIRECTIONS[model.direction] ?? "down")
  return {
    model: {
      title: model.title ?? model.accTitle ?? "",
      nodes,
      edges,
      ...(groups.length === 0 ? {} : { groups }),
      layout: {
        type: "flow",
        direction,
        ...(lines === undefined ? {} : { lines }),
        ...(options.nodeSpacing === undefined ? {} : { gap: options.nodeSpacing }),
        ...(options.rankSpacing === undefined ? {} : { rankGap: options.rankSpacing }),
        ...(options.wrappingWidth === undefined || options.wrappingWidth === 0 ? {} : { words: options.wrappingWidth })
      }
    },
    notes
  }
}

/**
 * The text as a diagram, with what the allow-list left out of it; or the problem that keeps it from being read. It
 * stops at the most edges the options give, or the limits' own. The grammar's `read`, as `Mermaid.Flowchart.read`.
 */
export const read = (text: string, options: Reader.DecodeOptions = {}): Result.Result<Reader.Read<Diagram>, Problem.InvalidDiagram> =>
  Result.map(parse(text, options.maxEdges ?? Limits.DEFAULT.edges), (parsed) => written(diagramOf(parsed)))

/** Characters a quoted label writes as Mermaid's codes, so they read as written. */
const coded = (text: string): string =>
  text
    .replace(/#/g, "#35;")
    .replace(/"/g, "#quot;")
    .replace(/</g, "#lt;")
    .replace(/>/g, "#gt;")
    .replace(/\|/g, "#124;")
    .replace(/`/g, "#96;")

const TAGS: ReadonlyArray<readonly ["bold" | "italic" | "code" | "strike", string]> = [["bold", "b"], ["italic", "i"], ["strike", "s"], ["code", "code"]]

/**
 * A label as a quoted Mermaid string: its marks as the tags Mermaid draws, and a new line as a break. A label that
 * draws no words, blank or such as a lone backtick, which opens code around nothing, is a blank: Mermaid reads no
 * empty string.
 */
const quoted = (text: string): string => {
  const runs = Label.parse(text)
  return text.trim() === "" || runs.length === 0 ? `" "` : `"${
    runs
      .map((run) => {
        if (run.text === "\n") return "<br>"
        const tags = TAGS.filter(([mark]) => run[mark] === true).map(([, tag]) => tag)
        return `${tags.map((tag) => `<${tag}>`).join("")}${coded(run.text)}${[...tags].reverse().map((tag) => `</${tag}>`).join("")}`
      })
      .join("")
  }"`
}

const HEADS: Readonly<Record<string, string>> = { circle: "o", cross: "x" }

/** Each way a flow reads, as Mermaid writes it. */
const WRITTEN: Readonly<Record<string, string>> = { right: "LR", down: "TD", left: "RL", up: "BT" }

/** A line as Mermaid writes it: its dash, its length in steps, and what each end is. Ends Mermaid can't pair keep the far one. */
const arrowOf = (edge: Edge): string => {
  if (edge.line === "invisible") return "~~~"
  const steps = edge.length ?? 1
  const end = edge.arrow === "none" ? (HEADS[edge.ends?.end ?? ""] ?? "") : ">"
  const paired = edge.arrow === "both" ? "<" : end === "" ? "" : (HEADS[edge.ends?.start ?? ""] ?? "")
  const start = paired === "" || (paired === "<" ? end === ">" : paired === end) ? paired : ""
  const dash = edge.line === "thick" ? "=" : "-"
  const body = edge.line === "dashed" || edge.line === "dotted" ? `-${".".repeat(steps)}-` : dash.repeat(steps + 1)
  return `${start}${body}${end === "" && edge.line !== "dashed" && edge.line !== "dotted" ? dash : end}`
}

/** A style as Mermaid's `style` and `linkStyle` write it. */
const styleOf = (style: Readonly<Record<string, string>>): string =>
  Object.entries(style).map(([key, value]) => `${key}:${value.replace(/[,;]/g, " ")}`).join(",")

/**
 * Whether Mermaid's grammar reads the id as one node's name in the two places where what stands around it
 * changes how it is read: at a line's start before a bracket, where `%%` starts a comment, and before white
 * space, where `href` and `call` are words of `click`. One line holds both with an arrow between, so the
 * grammar has to read one arrow, from the id to the id. The colon that starts the next line is what `accTitle`
 * and `accDescr` read on to, across a line's end.
 */
const isNamable = (id: string): boolean =>
  Result.match(parse(`flowchart LR\n${id}["a"] --> ${id}\n:`), {
    onFailure: () => false,
    onSuccess: ({ model }) => model.edges.length === 1 && model.edges.every((edge) => edge.start === id && edge.end === id)
  })

/** Whether a line's own id reads back as written, `a e1@--> b`: Mermaid takes the first `@` out of one, and reads some words at its start as its own. */
const isLineName = (id: string): boolean =>
  Result.match(parse(`flowchart LR\na ${id}@--> b`), {
    onFailure: () => false,
    onSuccess: ({ model }) => model.edges.length === 1 && model.edges.every((edge) => edge.isUserDefinedId && edge.id === id)
  })

/**
 * The id Mermaid gives each line as it reads them in order: the line's own, where no line before it has that id,
 * or one it makes from its ends, `L_a_b_0`, counting a second line between the same two as 2. `class` reaches a
 * line by either.
 */
const lineIds = (edges: ReadonlyArray<Edge>): ReadonlyArray<string> => {
  const pairs = new Map<string, number>()
  const held = new Set<string>()
  return edges.map((edge) => {
    const pair = `${edge.from}\0${edge.to}`
    const count = pairs.get(pair) ?? 0
    pairs.set(pair, count + 1)
    const id = edge.id !== undefined && !held.has(edge.id) ? edge.id : `L_${edge.from}_${edge.to}_${count === 0 ? 0 : count + 1}`
    held.add(id)
    return id
  })
}

/** Whether `class` reads the id Mermaid makes from a line's ends as one name, and so reaches the line. */
const isClassed = (edge: Edge): boolean =>
  Result.match(parse(`flowchart LR\n${edge.from} --> ${edge.to}\nclass L_${edge.from}_${edge.to}_0 k`), {
    onFailure: () => false,
    onSuccess: ({ model }) => model.edges[0]?.classes.includes("k") === true
  })

/** Whether a subgraph's first line reads the id too. It takes fewer words than a node's line: no comma, and not `default`. */
const isGroupName = (id: string): boolean => Result.isSuccess(parse(`flowchart LR\nsubgraph ${id}["a"]\nend`))

/** The diagram as Mermaid flowchart text, or the first thing in it that Mermaid's text can't say, by its path. */
export const encode = (diagram: Diagram): Result.Result<string, Problem.InvalidDiagram> => {
  const groups = diagram.groups ?? []
  const ids = [...diagram.nodes.map((node) => node.id), ...groups.map((group) => group.id)]
  const idAt = (index: number): string => (index < diagram.nodes.length ? `nodes[${index}].id` : `groups[${index - diagram.nodes.length}].id`)
  const unnamed = ids.findIndex((id) => !isNamable(id))
  const unnamable = unnamed >= 0 ? unnamed : ids.findIndex((id, index) => index >= diagram.nodes.length && !isGroupName(id))
  if (unnamable >= 0) {
    return Result.fail(Reader.unwritten({
      path: idAt(unnamable),
      what: `Mermaid can't name "${ids[unnamable] ?? ""}": its grammar doesn't read that as one name`,
      fix: "Rename it to an id Mermaid reads as one name, such as a word of letters that isn't one of its keywords"
    }))
  }
  // `:::`, `class` and `click` each take a list of ids with commas between, so none of them reaches an id that holds one.
  const split = diagram.nodes.findIndex((node) => node.id.includes(",") && (node.kind !== undefined || node.link !== undefined))
  if (split >= 0) {
    return Result.fail(Reader.unwritten({
      path: idAt(split),
      what: `Mermaid can't give "${ids[split] ?? ""}" a kind or a link: it reads a comma there as the end of an id`,
      fix: "Rename it without the comma, or leave out its kind and its link"
    }))
  }
  const twice = ids.findIndex((id, index) => ids.indexOf(id) !== index)
  if (twice >= 0) {
    return Result.fail(Reader.unwritten({
      path: idAt(twice),
      what: `"${ids[twice] ?? ""}" names two things, and Mermaid gives nodes and subgraphs one set of ids`,
      fix: "Give one of the two another id"
    }))
  }
  // A line's own id goes before its arrow, `a e1@--> b`, and must read back as one name that no line before it,
  // node or group has, since `class` and `style` reach a line by its id as they reach a node or a group. A line's
  // kind is given by `class` and the line's id, its own or the one Mermaid makes from its ends, which must name no
  // line before it, node or group either.
  const lines = lineIds(diagram.edges)
  const unsaid = diagram.edges.map((edge, index): Readonly<{ path: string; what: string; fix: string }> | undefined => {
    const id = lines[index] ?? ""
    const renamed = "Rename it to an id of letters, digits, - and _ that no other line has"
    if (edge.id !== undefined && !isLineName(edge.id)) return { path: `edges[${index}].id`, what: `Mermaid can't name a line "${edge.id}": its grammar doesn't read that as one name`, fix: renamed }
    if (edge.id !== undefined && id !== edge.id) return { path: `edges[${index}].id`, what: `"${edge.id}" names a line before this one, and Mermaid names this one from its ends`, fix: renamed }
    if (edge.id !== undefined && ids.includes(edge.id)) return { path: `edges[${index}].id`, what: `Mermaid can't name a line "${edge.id}" as a node or group is named: \`class\` and \`style\` would reach both`, fix: renamed }
    if (edge.kind === undefined) return undefined
    const named = "Give the line an id of its own"
    if (lines.indexOf(id) !== index) return { path: `edges[${index}].kind`, what: `Mermaid can't give this line a kind: "${id}", the id it makes from the line's ends, names a line before it`, fix: named }
    if (ids.includes(id)) return { path: `edges[${index}].kind`, what: `Mermaid can't give this line a kind: "${id}", the id it makes from the line's ends, names a node or group too`, fix: named }
    if (edge.id === undefined && !isClassed(edge)) return { path: `edges[${index}].kind`, what: `Mermaid can't give this line a kind: its grammar doesn't read "${id}", the id it makes from the line's ends, as one name`, fix: named }
    return undefined
  })
  const unwritable = unsaid.find((problem) => problem !== undefined)
  if (unwritable !== undefined) return Result.fail(Reader.unwritten(unwritable))
  const grouped = new Set(groups.map((group) => group.id))
  const parentOf = (id: string | undefined): string | undefined => (id !== undefined && grouped.has(id) ? id : undefined)
  const written = new Set<string>()
  const inside = (parent: string | undefined, depth: number): ReadonlyArray<string> => {
    const pad = "  ".repeat(depth)
    return [
      ...diagram.nodes.filter((node) => parent !== undefined && parentOf(node.group) === parent).map((node) => `${pad}${node.id}`),
      ...groups.filter((group) => parentOf(group.group) === parent && !written.has(group.id)).flatMap((group) => {
        written.add(group.id)
        const direction = group.direction === undefined ? [] : [`${pad}  direction ${WRITTEN[group.direction]}`]
        return [`${pad}subgraph ${group.id}[${quoted(group.label ?? group.id)}]`, ...direction, ...inside(group.id, depth + 1), `${pad}end`]
      })
    ]
  }
  const subgraphs = inside(undefined, 1)
  const lost = groups.find((group) => !written.has(group.id))
  if (lost !== undefined) {
    return Result.fail(Reader.unwritten({
      path: `groups[${groups.indexOf(lost)}].group`,
      what: `The group "${lost.id}" sits inside itself, through the groups it's in`,
      fix: "Put it in a group that isn't inside it, or in none"
    }))
  }
  const nodeLine = (node: Node): string => {
    const shape = node.shape === undefined ? undefined : Shapes.nameOf(node.shape)
    const brackets = shape === undefined ? undefined : BRACKETS.get(shape)
    const [open, close] = brackets ?? ["[", "]"]
    // What brackets can't say goes in the node's @{ }: a shape with no brackets of its own, its icon and its image.
    const fields = [
      ...(shape !== undefined && shape !== "rect" && brackets === undefined ? [`shape: ${shape}`] : []),
      ...(node.icon === undefined ? [] : [`icon: "${coded(node.icon)}"`]),
      ...(node.image === undefined ? [] : [`img: "${coded(node.image)}"`]),
      ...(node.image === undefined || node.imageWidth === undefined ? [] : [`w: ${node.imageWidth}`]),
      ...(node.image === undefined || node.imageHeight === undefined ? [] : [`h: ${node.imageHeight}`]),
      ...(node.image === undefined || node.imageFit === undefined ? [] : [`constraint: ${node.imageFit === "contain" ? "on" : "off"}`]),
      ...(node.image === undefined || node.imageAt === undefined ? [] : [`pos: ${node.imageAt === "bottom" ? "t" : "b"}`])
    ]
    const named = fields.length === 0 ? "" : `@{ ${fields.join(", ")} }`
    return `  ${node.id}${open}${quoted(node.label)}${close}${node.kind === undefined ? "" : `:::${node.kind}`}${named}`
  }
  const edgeLine = (edge: Edge): string => {
    const label = edge.label === undefined || edge.label === "" ? "" : `|${quoted(edge.label)}|`
    return `  ${edge.from} ${edge.id === undefined ? "" : `${edge.id}@`}${arrowOf(edge)}${label} ${edge.to}`
  }
  const flow = diagram.layout?.type === "flow" ? diagram.layout : undefined
  const config = [
    ...(flow?.lines === undefined || flow.lines === "curved" ? [] : [`    curve: ${CURVES[flow.lines]}`]),
    ...(flow?.gap === undefined ? [] : [`    nodeSpacing: ${flow.gap}`]),
    ...(flow?.rankGap === undefined ? [] : [`    rankSpacing: ${flow.rankGap}`]),
    ...(flow?.words === undefined ? [] : [`    wrappingWidth: ${flow.words}`])
  ]
  const title = Source.titled(diagram.title, /^\s|\s$/, config.length === 0 ? [] : ["config:", "  flowchart:", ...config])
  return Result.succeed([
    ...title.front,
    `flowchart ${WRITTEN[flow?.direction ?? "right"]}`,
    ...(title.line === undefined ? [] : [`  accTitle: ${title.line}`]),
    ...diagram.nodes.map(nodeLine),
    ...subgraphs,
    // Mermaid reads a subgraph's view only after the subgraph itself.
    ...groups.flatMap((group) => (group.collapsed === true ? [`  ${group.id}@{ view: collapsed }`] : [])),
    ...diagram.edges.map(edgeLine),
    ...diagram.edges.flatMap((edge, index) => (edge.kind === undefined ? [] : [`  class ${lines[index] ?? ""} ${edge.kind}`])),
    ...groups.flatMap((group) => (group.kind === undefined ? [] : [`  class ${group.id} ${group.kind}`])),
    ...[...diagram.nodes, ...groups].flatMap((part) => (part.style === undefined || Object.keys(part.style).length === 0 ? [] : [`  style ${part.id} ${styleOf(part.style)}`])),
    ...diagram.edges.flatMap((edge, index) => (edge.style === undefined || Object.keys(edge.style).length === 0 ? [] : [`  linkStyle ${index} ${styleOf(edge.style)}`])),
    ...diagram.edges.flatMap((edge, index) => (edge.lines === undefined ? [] : [`  linkStyle ${index} interpolate ${CURVES[edge.lines]}`])),
    // A tooltip with no link goes on a link that is one space, which Mermaid drops. Its other spelling names a function to call.
    ...diagram.nodes.flatMap((node) =>
      node.link === undefined && node.tooltip === undefined
        ? []
        : [`  click ${node.id} href "${node.link === undefined ? " " : coded(node.link)}"${node.tooltip === undefined ? "" : ` "${coded(node.tooltip)}"`}${node.target === undefined ? "" : ` ${node.target}`}`]
    )
  ].join("\n"))
}

/**
 * The flowchart's grammar, which every type's tests hold to the corpus and to Pele: Mermaid's text to a diagram and back.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Reading<Diagram> = /* @__PURE__ */ Grammar.make({
  type: flowchart,
  keywords: [["flowchart-elk", /^\s*flowchart-elk/], ["flowchart-v2", /^\s*(graph|flowchart)/]],
  decode: (text, options) => Result.map(read(text, options), ({ model }) => model),
  read,
  encode
})
