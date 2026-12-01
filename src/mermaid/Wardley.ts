/**
 * Mermaid's Wardley map as a model, and back. `wardley-beta`, then a title, `size`, `evolution` stages,
 * `anchor` and `component` with `[visibility, evolution]`, `pipeline` blocks, links as `A -> B` with ports
 * (`+>`, `+<`, `+<>`) and labels, `evolve`, `note`, `annotations`, `annotation`, `accelerator` and
 * `deaccelerator`. A value up to 1 is a fraction and a larger one a percentage, as Mermaid reads it.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/parser.ts, builder.ts, model.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Annotation, Flow, Force, Link, Model, Node, Note, Pipeline, Sourcing, Stage, Trend } from "../types/Wardley.ts"
import { type as wardley } from "../types/Wardley.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as L from "../internal/mermaid/Tokenizer.ts"
import { PERCENT } from "../internal/types/Ranges.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The map's section of the config. */
const WARDLEY = /* @__PURE__ */ ConfigSection.make("wardley-beta", { showGrid: Schema.Boolean })

const enum T {
  lbracket,
  comma,
  rbracket,
  at,
  slash,
  lparen,
  rparen,
  minus,
  lbrace,
  rbrace,
  number,
  arrow,
  linkPort,
  linkArrow,
  linkLabel,
  strategy,
  wardley,
  size,
  evolution,
  anchor,
  component,
  label,
  inertia,
  evolve,
  pipeline,
  note,
  annotations,
  annotation,
  accelerator,
  deaccelerator,
  name,
  ws,
  accDescr,
  accTitle,
  title,
  int,
  string,
  id,
  newline
}

const digits = (src: string, from: number): number => {
  let i = from
  for (let c = src.charCodeAt(i); c >= 48 && c <= 57; c = src.charCodeAt(i)) i++
  return i
}

/** Answers as the number's pattern does, without reading a long run of digits again from each of them. */
const numberScanner = (): L.Scanner => {
  let from = 0
  let end = 0
  return (src, p) => {
    if (p < from || p >= end) {
      from = p
      end = digits(src, p)
    }
    if (end === p || src.charCodeAt(end) !== 46) return -1
    const stop = digits(src, end + 1)
    return stop > end + 1 ? stop : -1
  }
}

const ARROW: L.TokenType = { name: "ARROW", pattern: /->/y, first: "-" }
const LINK_ARROW: L.TokenType = { name: "LINK_ARROW", pattern: /-->|-\.->|>|\+'[^']*'<>|\+'[^']*'<|\+'[^']*'>/y, first: "->+" }
const word = (name: string, text: string): L.TokenType => ({ name, pattern: new RegExp(text, "y"), first: text[0] ?? "" })

const TOKENS: ReadonlyArray<L.TokenType> = [
  { name: "[", pattern: "[" },
  { name: ",", pattern: "," },
  { name: "]", pattern: "]" },
  { name: "@", pattern: "@" },
  { name: "/", pattern: "/" },
  { name: "(", pattern: "(" },
  { name: ")", pattern: ")" },
  { name: "-", pattern: "-", longer: [ARROW, LINK_ARROW, L.YAML] },
  { name: "{", pattern: "{" },
  { name: "}", pattern: "}" },
  { name: "WARDLEY_NUMBER", pattern: /[0-9]+\.[0-9]+/y, first: "0123456789", scanner: numberScanner },
  ARROW,
  { name: "LINK_PORT", pattern: /\+<>|\+>|\+</y, first: "+" },
  LINK_ARROW,
  { name: "LINK_LABEL", pattern: /;[^\n\r]+/y, first: ";" },
  { name: "STRATEGY", pattern: /build|buy|outsource|market/y, first: "bom" },
  word("KW_WARDLEY", "wardley-beta"),
  word("KW_SIZE", "size"),
  word("KW_EVOLUTION", "evolution"),
  word("KW_ANCHOR", "anchor"),
  word("KW_COMPONENT", "component"),
  word("KW_LABEL", "label"),
  word("KW_INERTIA", "inertia"),
  word("KW_EVOLVE", "evolve"),
  word("KW_PIPELINE", "pipeline"),
  word("KW_NOTE", "note"),
  word("KW_ANNOTATIONS", "annotations"),
  word("KW_ANNOTATION", "annotation"),
  word("KW_ACCELERATOR", "accelerator"),
  word("KW_DEACCELERATOR", "deaccelerator"),
  {
    name: "NAME_WITH_SPACES",
    pattern: /(?!title\s|accTitle|accDescr)[A-Za-z](?:[A-Za-z0-9_()&]|-(?!>))*(?:[ \t]+[A-Za-z(](?:[A-Za-z0-9_()&]|-(?!>))*)*/y,
    first: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
  },
  { name: "WS", pattern: /[ \t]+/y, hidden: true, first: "\t " },
  L.accDescr(),
  L.ACC_TITLE,
  L.TITLE,
  { name: "INT", pattern: /0|[1-9][0-9]*(?!\.)/y, first: "0123456789" },
  L.STRING,
  { name: "ID", pattern: /[\w]([-\w]*\w)?/y, first: "_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz" },
  L.NEWLINE,
  L.WHITESPACE,
  L.YAML,
  L.DIRECTIVE,
  L.SINGLE_LINE_COMMENT
]

type LabelAst = Readonly<{ negX: boolean; offsetX: number; negY: boolean; offsetY: number }>

/** The node Mermaid builds, before the model keeps what it says of it. */
type Built = {
  id: string
  label: string
  x?: number | undefined
  y?: number | undefined
  className?: Node["kind"] | undefined
  labelOffsetX?: number | undefined
  labelOffsetY?: number | undefined
  inertia?: boolean | undefined
  sourceStrategy?: Sourcing | undefined
}

const SOURCINGS: Readonly<Record<string, Sourcing>> = {
  build: "build",
  buy: "buy",
  outsource: "outsource",
  market: "market"
}

type Item<V> = V & { offset: number }

type ParsedWardley = Readonly<{
  title: string | undefined
  accTitle: string | undefined
  accDescr: string | undefined
  size: { width: number; height: number } | undefined
  stages: Array<{ name: string; boundary?: number; secondName?: string }> | undefined
  anchors: Array<Item<{ name: string; visibility: number; evolution: number }>>
  components: Array<Item<{ name: string; visibility: number; evolution: number; label?: LabelAst; strategy?: Sourcing; inertia: boolean }>>
  links: Array<{ from: string; fromPort?: string; arrow?: string; to: string; toPort?: string; linkLabel?: string }>
  evolves: Array<{ component: string; target: number; offset: number }>
  pipelines: Array<Item<{ parent: string; components: Array<{ name: string; evolution: number; label?: LabelAst; offset: number }> }>>
  notes: Array<Item<{ text: string; visibility: number; evolution: number }>>
  annotationBoxes: Array<Item<{ x: number; y: number }>>
  annotationList: Array<Item<{ number: number; x: number; y: number; text: string }>>
  accelerators: Array<Item<{ name: string; x: number; y: number }>>
  deaccelerators: Array<Item<{ name: string; x: number; y: number }>>
}>

const round4 = (value: number): number => Math.round(value * 1e4) / 1e4

const offsets = (label: LabelAst | undefined): readonly [number | undefined, number | undefined] =>
  label === undefined ? [undefined, undefined] : [(label.negX ? -1 : 1) * label.offsetX, (label.negY ? -1 : 1) * label.offsetY]

const flowFromPort = (port: string | undefined): Flow | undefined =>
  port === "+<>" ? "bidirectional" : port === "+<" ? "backward" : port === "+>" ? "forward" : undefined

const flowFromArrow = (arrow: string | undefined): Readonly<{ flow?: Flow; label?: string }> => {
  if (arrow === undefined || !arrow.startsWith("+")) return {}
  const end = arrow.indexOf("'", 2)
  const label = arrow[1] === "'" && end !== -1 ? arrow.slice(2, end) : undefined
  const flow: Flow | undefined = arrow.includes("<>") ? "bidirectional" : arrow.includes("<") ? "backward" : arrow.includes(">") ? "forward" : undefined
  return { ...(flow === undefined ? {} : { flow }), ...(label === undefined ? {} : { label }) }
}

class WardleyCursor {
  constructor(readonly r: L.Cursor, readonly src: string) {}
  at(kind: number): boolean {
    return this.r.kind === kind
  }
  here(): number {
    return this.r.tokens.starts[this.r.i] ?? this.src.length
  }
  isName(): boolean {
    return this.at(T.string) || this.at(T.id) || this.at(T.name)
  }
  name(): string {
    if (this.at(T.string)) return L.stringValue(this.r.take())
    if (this.at(T.id) || this.at(T.name)) return this.r.take()
    this.r.fail("a name")
    return ""
  }
  number(): number {
    return Number(this.r.expect(T.number))
  }
  int(): number {
    return parseInt(this.r.expect(T.int))
  }
  coordinate(): number {
    return this.at(T.number) ? Number(this.r.take()) : parseInt(this.r.expect(T.int))
  }
  endOfLine(): void {
    if (this.at(-1)) return
    if (!this.at(T.newline)) {
      this.r.fail("a line break or the end of the text")
      return
    }
    while (this.at(T.newline)) this.r.i++
  }
  pair(read: () => number): readonly [number, number] {
    this.r.expect(T.lbracket)
    const first = read()
    this.r.expect(T.comma)
    const second = read()
    this.r.expect(T.rbracket)
    return [first, second]
  }
  label(): LabelAst {
    this.r.expect(T.label)
    this.r.expect(T.lbracket)
    const negX = this.r.accept(T.minus)
    const offsetX = this.int()
    this.r.expect(T.comma)
    const negY = this.r.accept(T.minus)
    const offsetY = this.int()
    this.r.expect(T.rbracket)
    return { negX, offsetX, negY, offsetY }
  }
  stage(): { name: string; boundary?: number; secondName?: string } {
    const out: { name: string; boundary?: number; secondName?: string } = { name: this.name() }
    if (this.r.accept(T.at)) out.boundary = this.number()
    if (this.r.accept(T.slash)) out.secondName = this.name()
    return out
  }
  component(): Item<{ name: string; visibility: number; evolution: number; label?: LabelAst; strategy?: Sourcing; inertia: boolean }> {
    const offset = this.here()
    this.r.i++
    const component: Item<{ name: string; visibility: number; evolution: number; label?: LabelAst; strategy?: Sourcing; inertia: boolean }> = {
      name: this.name(), visibility: 0, evolution: 0, inertia: false, offset
    }
    ;[component.visibility, component.evolution] = this.pair(() => this.number())
    if (this.at(T.label)) component.label = this.label()
    if (this.at(T.lparen) && this.r.kinds[this.r.i + 1] === T.strategy) {
      this.r.i++
      const strategy = SOURCINGS[this.r.take()]
      if (strategy !== undefined) component.strategy = strategy
      this.r.expect(T.rparen)
    }
    if (this.r.accept(T.inertia)) component.inertia = true
    else if (this.r.accept(T.lparen)) {
      this.r.expect(T.inertia)
      this.r.expect(T.rparen)
      component.inertia = true
    }
    this.endOfLine()
    return component
  }
  pipeline(): Item<{ parent: string; components: Array<{ name: string; evolution: number; label?: LabelAst; offset: number }> }> {
    const offset = this.here()
    this.r.i++
    const parent = this.name()
    this.r.expect(T.lbrace)
    this.r.expect(T.newline)
    while (this.at(T.newline)) this.r.i++
    const list: Array<{ name: string; evolution: number; label?: LabelAst; offset: number }> = []
    do {
      this.r.expect(T.component)
      const partOffset = this.here()
      const component: { name: string; evolution: number; label?: LabelAst; offset: number } = { name: this.name(), evolution: 0, offset: partOffset }
      this.r.expect(T.lbracket)
      component.evolution = this.number()
      this.r.expect(T.rbracket)
      if (this.at(T.label)) component.label = this.label()
      this.endOfLine()
      list.push(component)
    } while (this.at(T.component))
    this.r.expect(T.rbrace)
    this.endOfLine()
    return { parent, components: list, offset }
  }
}

const parseWardley = (src: string): Result.Result<ParsedWardley, L.Unread> => {
  const tokens = L.tokenize(src, TOKENS, L.LANGIUM)
  if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
  const w = new WardleyCursor(new L.Cursor(tokens.success, TOKENS, L.LANGIUM), src)
  const { r } = w
  let title: string | undefined
  let accTitle: string | undefined
  let accDescr: string | undefined
  let size: { width: number; height: number } | undefined
  let stages: Array<{ name: string; boundary?: number; secondName?: string }> | undefined
  const anchors: Array<Item<{ name: string; visibility: number; evolution: number }>> = []
  const components: Array<Item<{ name: string; visibility: number; evolution: number; label?: LabelAst; strategy?: Sourcing; inertia: boolean }>> = []
  const links: Array<{ from: string; fromPort?: string; arrow?: string; to: string; toPort?: string; linkLabel?: string }> = []
  const evolves: Array<{ component: string; target: number; offset: number }> = []
  const pipelines: Array<Item<{ parent: string; components: Array<{ name: string; evolution: number; label?: LabelAst; offset: number }> }>> = []
  const notes: Array<Item<{ text: string; visibility: number; evolution: number }>> = []
  const annotationBoxes: Array<Item<{ x: number; y: number }>> = []
  const annotationList: Array<Item<{ number: number; x: number; y: number; text: string }>> = []
  const accelerators: Array<Item<{ name: string; x: number; y: number }>> = []
  const deaccelerators: Array<Item<{ name: string; x: number; y: number }>> = []

  while (w.at(T.newline)) r.i++
  r.expect(T.wardley)
  while (!w.at(-1)) {
    switch (r.kind) {
      case T.newline:
        r.i++
        break
      case T.accDescr:
        accDescr = L.accDescrValue(r.take())
        w.endOfLine()
        break
      case T.accTitle:
        accTitle = L.accTitleValue(r.take())
        w.endOfLine()
        break
      case T.title:
        title = L.titleValue(r.take())
        w.endOfLine()
        break
      case T.size: {
        r.i++
        const [width, height] = w.pair(() => w.int())
        w.endOfLine()
        size = { width, height }
        break
      }
      case T.evolution: {
        r.i++
        const list = [w.stage()]
        r.expect(T.arrow)
        list.push(w.stage())
        while (r.accept(T.arrow)) list.push(w.stage())
        w.endOfLine()
        stages = list
        break
      }
      case T.anchor: {
        const offset = w.here()
        r.i++
        const anchor = w.name()
        const [visibility, evolution] = w.pair(() => w.number())
        w.endOfLine()
        anchors.push({ name: anchor, visibility, evolution, offset })
        break
      }
      case T.component:
        components.push(w.component())
        break
      case T.evolve: {
        const offset = w.here()
        r.i++
        const component = w.name()
        const target = w.number()
        w.endOfLine()
        evolves.push({ component, target, offset })
        break
      }
      case T.pipeline:
        pipelines.push(w.pipeline())
        break
      case T.note: {
        const offset = w.here()
        r.i++
        const noteText = L.stringValue(r.expect(T.string))
        const [visibility, evolution] = w.pair(() => w.number())
        w.endOfLine()
        notes.push({ text: noteText, visibility, evolution, offset })
        break
      }
      case T.annotations: {
        const offset = w.here()
        r.i++
        const [x, y] = w.pair(() => w.coordinate())
        w.endOfLine()
        annotationBoxes.push({ x, y, offset })
        break
      }
      case T.annotation: {
        const offset = w.here()
        r.i++
        const n = w.int()
        r.expect(T.comma)
        const [x, y] = w.pair(() => w.coordinate())
        const annotationText = L.stringValue(r.expect(T.string))
        w.endOfLine()
        annotationList.push({ number: n, x, y, text: annotationText, offset })
        break
      }
      case T.accelerator:
      case T.deaccelerator: {
        const slow = r.kind === T.deaccelerator
        const offset = w.here()
        r.i++
        const force = w.name()
        const [x, y] = w.pair(() => w.number())
        w.endOfLine()
        if (slow) deaccelerators.push({ name: force, x, y, offset })
        else accelerators.push({ name: force, x, y, offset })
        break
      }
      default: {
        if (!w.isName()) {
          r.fail("a statement")
          break
        }
        const link: { from: string; fromPort?: string; arrow?: string; to: string; toPort?: string; linkLabel?: string } = { from: w.name(), to: "" }
        if (w.at(T.linkPort)) link.fromPort = r.take()
        if (w.at(T.linkArrow) || w.at(T.arrow)) link.arrow = r.take()
        link.to = w.name()
        if (w.at(T.linkPort)) link.toPort = r.take()
        if (w.at(T.linkLabel)) link.linkLabel = r.take().substring(1).trim()
        w.endOfLine()
        links.push(link)
      }
    }
  }
  if (r.error !== undefined) return Result.fail(r.error)
  return Result.succeed({ title, accTitle, accDescr, size, stages, anchors, components, links, evolves, pipelines, notes, annotationBoxes, annotationList, accelerators, deaccelerators })
}

const buildWardley = (parsed: ParsedWardley, source: Source.Source): Result.Result<Model, L.Unread> => {
  let failed: L.Unread | undefined
  const fail = (offset: number, what: string, fix: string): void => {
    failed ??= L.unread(offset, what, fix, "semantic")
  }
  const toPercent = (value: number, context: string, offset: number): number => {
    const normalized = value <= 1 ? value * 100 : value
    const { minimum, maximum } = PERCENT
    if (normalized < minimum || normalized > maximum) {
      fail(offset, `${context} must be between 0 and 1 as a fraction, or ${minimum} and ${maximum} as a percentage, and is ${value}`, `Give a fraction from 0 to 1, or a percentage from ${minimum} to ${maximum}`)
    }
    return normalized
  }
  const nodes = new Map<string, Built>()
  const addNode = (node: Built): void => {
    const existing: Built = nodes.get(node.id) ?? { id: node.id, label: node.label }
    nodes.set(node.id, {
      ...existing,
      ...node,
      className: node.className ?? existing.className,
      labelOffsetX: node.labelOffsetX ?? existing.labelOffsetX,
      labelOffsetY: node.labelOffsetY ?? existing.labelOffsetY
    })
  }
  for (const anchor of parsed.anchors) {
    addNode({
      id: anchor.name,
      label: anchor.name,
      x: toPercent(anchor.evolution, `Anchor "${anchor.name}" evolution`, anchor.offset),
      y: toPercent(anchor.visibility, `Anchor "${anchor.name}" visibility`, anchor.offset),
      className: "anchor"
    })
    if (failed !== undefined) return Result.fail(failed)
  }
  for (const component of parsed.components) {
    const [labelOffsetX, labelOffsetY] = offsets(component.label)
    addNode({
      id: component.name,
      label: component.name,
      x: toPercent(component.evolution, `Component "${component.name}" evolution`, component.offset),
      y: toPercent(component.visibility, `Component "${component.name}" visibility`, component.offset),
      className: "component",
      labelOffsetX,
      labelOffsetY,
      inertia: component.inertia,
      sourceStrategy: component.strategy
    })
    if (failed !== undefined) return Result.fail(failed)
  }
  const builtNotes: Array<Note> = parsed.notes.map((note) => ({
    text: note.text,
    evolution: round4(toPercent(note.evolution, `Note "${note.text}" evolution`, note.offset)),
    visibility: round4(toPercent(note.visibility, `Note "${note.text}" visibility`, note.offset))
  }))
  if (failed !== undefined) return Result.fail(failed)
  const builtPipelines = new Map<string, Pipeline>()
  for (const pipeline of parsed.pipelines) {
    const parent = nodes.get(pipeline.parent)
    if (parent === undefined || typeof parent.y !== "number") {
      fail(pipeline.offset, `Pipeline "${pipeline.parent}" must reference an existing component with coordinates`, "Write the pipeline's component first, with its place")
      if (failed !== undefined) return Result.fail(failed)
    }
    const y = parent?.y ?? 0
    const parts: Array<string> = []
    builtPipelines.set(pipeline.parent, { node: pipeline.parent, parts })
    for (const component of pipeline.components) {
      const id = `${pipeline.parent}_${component.name}`
      const [labelOffsetX, labelOffsetY] = offsets(component.label)
      addNode({
        id,
        label: component.name,
        x: toPercent(component.evolution, `Pipeline component "${component.name}" evolution`, component.offset),
        y,
        className: "pipeline-component",
        labelOffsetX,
        labelOffsetY,
        inertia: undefined,
        sourceStrategy: undefined
      })
      if (failed !== undefined) return Result.fail(failed)
      parts.push(id)
    }
  }
  const labels = new Map<string, string>()
  for (const [id, node] of nodes) if (!labels.has(node.label)) labels.set(node.label, id)
  const resolve = (nodeName: string): string => (nodes.has(nodeName) ? nodeName : (labels.get(nodeName) ?? nodeName))
  const builtLinks: Array<Link> = parsed.links.map((link) => {
    const dashed = link.arrow !== undefined && (link.arrow.includes("-.->") || link.arrow.includes(".-."))
    const fromArrow = flowFromArrow(link.arrow)
    const flow = flowFromPort(link.fromPort) ?? flowFromPort(link.toPort) ?? fromArrow.flow
    const linkLabel = fromArrow.label ?? link.linkLabel
    return {
      source: resolve(link.from),
      target: resolve(link.to),
      ...(dashed ? { dashed } : {}),
      ...(linkLabel === undefined ? {} : { label: linkLabel }),
      ...(flow === undefined ? {} : { flow })
    }
  })
  const trends = new Map<string, Trend>()
  for (const evolve of parsed.evolves) {
    trends.set(evolve.component, { node: evolve.component, evolution: round4(toPercent(evolve.target, `Evolve target for "${evolve.component}"`, evolve.offset)) })
    if (failed !== undefined) return Result.fail(failed)
  }
  const first = parsed.annotationBoxes[0]
  const annotationsAt = first === undefined
    ? undefined
    : { visibility: round4(toPercent(first.x, "Annotations box visibility", first.offset)), evolution: round4(toPercent(first.y, "Annotations box evolution", first.offset)) }
  const builtAnnotations: Array<Annotation> = parsed.annotationList.map((annotation) => ({
    number: annotation.number,
    visibility: round4(toPercent(annotation.x, `Annotation ${annotation.number} visibility`, annotation.offset)),
    evolution: round4(toPercent(annotation.y, `Annotation ${annotation.number} evolution`, annotation.offset)),
    text: annotation.text
  }))
  const force = (item: Item<{ name: string; x: number; y: number }>, what: string): Force => ({
    name: item.name,
    visibility: round4(toPercent(item.x, `${what} "${item.name}" visibility`, item.offset)),
    evolution: round4(toPercent(item.y, `${what} "${item.name}" evolution`, item.offset))
  })
  const builtAccelerators = parsed.accelerators.map((item) => force(item, "Accelerator"))
  const builtDeaccelerators = parsed.deaccelerators.map((item) => force(item, "Deaccelerator"))
  if (failed !== undefined) return Result.fail(failed)

  const named = parsed.title || source.title
  const modelNodes: ReadonlyArray<Node> = [...nodes.values()].map((node) => {
    const offsetOf = node.labelOffsetX !== undefined && node.labelOffsetY !== undefined ? { labelOffset: { x: node.labelOffsetX, y: node.labelOffsetY } } : {}
    return {
      id: node.id,
      label: node.label,
      kind: node.className ?? "component",
      evolution: round4(node.x ?? 0),
      visibility: round4(node.y ?? 0),
      ...offsetOf,
      ...(node.inertia === true ? { inertia: true } : {}),
      ...(node.sourceStrategy === undefined ? {} : { sourcing: node.sourceStrategy })
    }
  })
  const modelStages: ReadonlyArray<Stage> | undefined = parsed.stages?.map((item) => ({
    name: item.secondName === undefined || item.secondName === "" ? item.name.trim() : `${item.name.trim()} / ${item.secondName.trim()}`,
    ...(item.boundary === undefined ? {} : { boundary: item.boundary })
  }))
  return Result.succeed({
    ...(named === undefined || named === "" ? {} : { title: named }),
    ...(parsed.accTitle === undefined || parsed.accTitle === "" ? {} : { accTitle: parsed.accTitle.replace(/^\s+/g, "") }),
    ...(parsed.accDescr === undefined || parsed.accDescr === "" ? {} : { accDescr: parsed.accDescr.replace(/\n\s+/g, "\n") }),
    ...(parsed.size === undefined ? {} : { size: parsed.size }),
    ...(modelStages === undefined ? {} : { stages: modelStages }),
    nodes: modelNodes,
    links: builtLinks,
    trends: [...trends.values()],
    pipelines: [...builtPipelines.values()],
    annotations: builtAnnotations,
    ...(annotationsAt === undefined ? {} : { annotationsAt }),
    notes: builtNotes,
    accelerators: builtAccelerators,
    deaccelerators: builtDeaccelerators,
    ...(WARDLEY(source.config).showGrid === true ? { showGrid: true } : {})
  })
}

/**
 * Mermaid's `wardley-beta`, read into the Wardley map's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: wardley,
  keywords: [["wardley", /^\s*wardley-beta/i]],
  decode: (text) => L.read<Model>(text, (source, src) => Result.flatMap(parseWardley(src), (parsed) => buildWardley(parsed, source))),
  encode: Reader.always((model) => {
    const quote = Emit.quoteEscaped
    /** A fraction of 0 to 1 as a number Mermaid reads, which always has a decimal point. */
    const decimal = (value: number): string => {
      const text = String(Number(value.toFixed(8)))
      return text.includes(".") ? text : `${text}.0`
    }
    const pct = (percent: number): string => decimal(percent / 100)
    const title = Source.titled(model.title, Source.LANGIUM_TITLE)
    const lines: Array<string> = [...title.front]
    if (model.showGrid === true) lines.push(`%%{init: ${JSON.stringify({ "wardley-beta": { showGrid: true } })}}%%`)
    lines.push("wardley-beta")
    if (title.line !== undefined) lines.push(`  title ${title.line}`)
    lines.push(...Emit.accLines(model))
    if (model.size !== undefined) lines.push(`  size [${model.size.width}, ${model.size.height}]`)
    if (model.stages !== undefined && model.stages.length > 0) {
      lines.push(`  evolution ${model.stages.map((stage) => `${quote(stage.name)}${stage.boundary === undefined ? "" : `@${decimal(stage.boundary)}`}`).join(" -> ")}`)
    }
    lines.push("")
    const parts = new Set(model.pipelines.flatMap((pipeline) => pipeline.parts))
    const offsetOf = (node: Node): string => (node.labelOffset === undefined ? "" : ` label [${node.labelOffset.x}, ${node.labelOffset.y}]`)
    for (const node of model.nodes) {
      if (node.kind === "anchor") lines.push(`  anchor ${quote(node.id)} [${pct(node.visibility)}, ${pct(node.evolution)}]`)
    }
    for (const node of model.nodes) {
      if (node.kind === "component" && !parts.has(node.id)) {
        lines.push(`  component ${quote(node.id)} [${pct(node.visibility)}, ${pct(node.evolution)}]${offsetOf(node)}${node.sourcing === undefined ? "" : ` (${node.sourcing})`}${node.inertia === true ? " (inertia)" : ""}`)
      }
    }
    for (const pipeline of model.pipelines) {
      lines.push("", `  pipeline ${quote(pipeline.node)} {`)
      for (const id of pipeline.parts) {
        const part = model.nodes.find((node) => node.id === id)
        if (part !== undefined) lines.push(`    component ${quote(part.label)} [${pct(part.evolution)}]${offsetOf(part)}`)
      }
      lines.push("  }")
    }
    if (model.links.length > 0) lines.push("")
    const nameOf = (id: string): string => {
      const node = model.nodes.find((item) => item.id === id)
      return quote(node !== undefined && parts.has(id) ? node.label : id)
    }
    for (const link of model.links) {
      const port = link.flow === "forward" ? " +>" : link.flow === "backward" ? " +<" : link.flow === "bidirectional" ? " +<>" : ""
      lines.push(`  ${nameOf(link.source)}${port}${link.dashed === true ? " -.->" : port === "" ? " ->" : ""} ${nameOf(link.target)}${link.label === undefined ? "" : ` ;${link.label}`}`)
    }
    if (model.trends.length > 0) lines.push("")
    for (const trend of model.trends) lines.push(`  evolve ${quote(trend.node)} ${pct(trend.evolution)}`)
    if (model.notes.length > 0) lines.push("")
    for (const note of model.notes) lines.push(`  note ${quote(note.text)} [${pct(note.visibility)}, ${pct(note.evolution)}]`)
    if (model.annotations.length > 0 || model.annotationsAt !== undefined) lines.push("")
    if (model.annotationsAt !== undefined) lines.push(`  annotations [${pct(model.annotationsAt.visibility)}, ${pct(model.annotationsAt.evolution)}]`)
    for (const annotation of model.annotations) lines.push(`  annotation ${annotation.number},[${pct(annotation.visibility)}, ${pct(annotation.evolution)}] ${quote(annotation.text ?? "")}`)
    if (model.accelerators.length + model.deaccelerators.length > 0) lines.push("")
    for (const force of model.accelerators) lines.push(`  accelerator ${quote(force.name)} [${pct(force.visibility)}, ${pct(force.evolution)}]`)
    for (const force of model.deaccelerators) lines.push(`  deaccelerator ${quote(force.name)} [${pct(force.visibility)}, ${pct(force.evolution)}]`)
    return lines.join("\n") + "\n"
  })
})
