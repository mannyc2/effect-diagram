/**
 * Mermaid's `agentflow-beta` text as an agent flow, and back. A step is a name with a label in brackets and,
 * after it, a `@{ shape: tool }` block: the shape is the step's kind (task, tool, input, decision, refdoc or
 * action), and every other key of the block is kept as a note on the step. `connector id["Title"]` is a
 * step of kind connector. `flow id["Title"] ... end` is a frame around steps and other frames, with a
 * `direction` line inside it for the way its own steps read, and `id@{ view: "collapsed" }` draws it as one
 * box. `global ... end` holds what every flow may read; it is read as one flow, `global:true`, called
 * `global` (or `global-2` and so on if a flow already has that name), that holds what the blocks name.
 * Lines are `-->` (follows), `-.-` (reads) and `--x` (fails to), with a label as `-- text -->` or `|text|`.
 *
 * It reads exactly the texts Pele reads and fails on the ones Pele fails on. Where Mermaid draws a line or a
 * direction the model has no word for, the nearest one is taken: a line with no arrow reads, a line with an
 * arrow follows, a cross fails, and the direction BR (Mermaid's own slip) is down. Styles, classes, clicks and
 * the lines' own ids are accepted and left out, as the model has no place for them. A flow is listed after the
 * flows inside it, as it closes. The entity codes (`#35;`) stay as written in the labels.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/agentflow/db.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 */
import { Array, Option, Predicate, Result, Schema } from "effect"
import * as Limits from "../draw/Limits.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import * as Agentflow from "../types/Agentflow.ts"
import * as Shapes from "../internal/picture/Shapes.ts"
import { encodeEntities, writtenCodes } from "../internal/mermaid/Codes.ts"
import * as FlowchartGrammar from "../internal/mermaid/FlowchartGrammar.ts"
import type { Said } from "../internal/mermaid/FlowchartGrammar.ts"
import { parseYaml, type YamlValue } from "../internal/mermaid/Yaml.ts"
import { type Edit, inputOffset, placing } from "./Edits.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"
import { messageOf } from "../internal/Thrown.ts"

const DEFAULT_TITLE = "Agent flow"

/** The flowchart's section of the config, which an agent flow reads as Mermaid does. */
const FLOWCHART = /* @__PURE__ */ ConfigSection.make("flowchart", { inheritDir: Schema.Boolean })

/** The config's top level, whose `direction` a flow that gives none takes where `inheritDir` says so. */
const TOP = /* @__PURE__ */ ConfigSection.make("", { direction: Schema.String })

// ---------------------------------------------------------------------------------------------- before the parser

/** The text with its full-line comments back: the parser reads comments as tokens, so a comment in a block stays one. */
const withComments = (source: Source.Source): string => {
  const original = source.original.split("\n")
  return source.text
    .split("\n")
    .map((line, index) =>
      index + 1 >= source.firstLine && line.trim() === "" && /^[ \t]*%%(?!\{)/.test(original[index] ?? "")
        ? (original[index] ?? line)
        : line
    )
    .join("\n")
}

// ---------------------------------------------------------------------------------------------- front matter

const isBreak = (char: string | undefined): boolean => char === "\n" || char === "\r"

/** The `---` fenced block at the start of the text, found the way Mermaid's front matter pattern finds it. */
const frontMatter = (text: string): { indent: string; body: string } | undefined => {
  let cursor = 0
  while (cursor < text.length && /\s/.test(text.charAt(cursor)) && !isBreak(text[cursor])) cursor++
  const indent = text.slice(0, cursor)
  if (!text.startsWith("---", cursor)) return undefined
  const openingEnds: Array<number> = []
  for (let i = cursor + 3; i < text.length && /\s/.test(text.charAt(i)); i++) if (isBreak(text[i])) openingEnds.push(i)
  const first = openingEnds[0]
  if (first === undefined) return undefined
  const fence = `${indent}---`
  const closingEnd = (i: number): number => {
    if (!isBreak(text[i]) || !text.startsWith(fence, i + 1)) return -1
    let last = -1
    for (let j = i + 1 + fence.length; j < text.length && /\s/.test(text.charAt(j)); j++) if (isBreak(text[j])) last = j
    return last
  }
  const needle = `\n${fence}`
  let lastFence = -1
  for (let i = text.lastIndexOf(needle); i > first; i = text.lastIndexOf(needle, i - 1)) {
    if (closingEnd(i) !== -1) {
      lastFence = i
      break
    }
  }
  if (lastFence === -1) return undefined
  let openingEnd = first
  for (const candidate of openingEnds) if (candidate < lastFence) openingEnd = candidate
  const bodyStart = openingEnd + 1
  for (let i = text.indexOf(needle, bodyStart > 0 ? bodyStart - 1 : 0); i !== -1 && i <= lastFence; i = text.indexOf(needle, i + 1)) {
    if (i < bodyStart) continue
    if (closingEnd(i) !== -1) return { indent, body: text.slice(bodyStart, i) }
  }
  return undefined
}

/** The title the front matter gives, or why the front matter can't be read: Mermaid stops at YAML it can't read. */
const frontTitle = (text: string): Result.Result<string | undefined, Problem.Problem> => {
  if (!text.includes("---")) return Result.succeed(undefined)
  const front = frontMatter(text)
  if (front === undefined) return Result.succeed(undefined)
  const body = front.indent === "" ? front.body : front.body.split("\n").map((line) => (line.startsWith(front.indent) ? line.slice(front.indent.length) : line)).join("\n")
  return Result.match(parseYaml(body), {
    onSuccess: (parsed) => {
      const title = Predicate.isObject(parsed) ? parsed["title"] : undefined
      return Result.succeed(title !== undefined && title !== null && title !== false && title !== "" && title !== 0 ? String(title) : undefined)
    },
    onFailure: (error) =>
      Result.fail(Problem.make({
        code: "bad-front-matter",
        what: `The front matter at the top isn't valid YAML: ${messageOf(error)}`,
        why: "Mermaid reads the lines between the --- marks as YAML",
        fix: "Fix the YAML between the --- marks, or take the front matter out",
        at: { ...Problem.atLine(text, 1), column: 1 }
      }))
  })
}

// ---------------------------------------------------------------------------------------------- gathering

type Metadata = Record<string, YamlValue>

type RawNode = {
  readonly id: string
  text?: string | undefined
  type?: string | undefined
  metadata?: Metadata | undefined
  isConnector?: boolean | undefined
}

type RawEdge = {
  readonly start: string
  readonly end: string
  readonly type: string
  readonly stroke: string
  readonly text: string
  readonly edgeSemantic: Agentflow.Semantic | undefined
  readonly id: string
  metadata?: Metadata | undefined
}

type RawFlow = {
  readonly id: string
  nodes: Array<string>
  title: string
  dir: string | undefined
  metadata?: Metadata | undefined
}

type Gathering = {
  direction: string | undefined
  readonly nodes: Map<string, RawNode>
  readonly edges: Array<RawEdge>
  readonly subgraphs: Array<RawFlow>
  readonly connectors: Map<string, RawNode>
  readonly globalNodes: Set<string>
  accTitle: string | undefined
  readonly subgraphLookup: Map<string, RawFlow>
  readonly members: Set<string>
  readonly edgeById: Map<string, RawEdge>
  readonly pairCount: Map<string, number>
  readonly inheritDir: boolean
  readonly configDirection: string | undefined
  readonly maxEdges: number
}

/** Shapes Mermaid accepts by name without documenting them. */
const INTERNAL_SHAPES: ReadonlyArray<string> = [
  "state", "choice", "note", "composite", "rectWithTitle", "labelRect", "block_arrow", "collapsedGroup", "iconSquare",
  "iconCircle", "icon", "iconRounded", "imageSquare", "anchor", "kanbanItem", "mindmapCircle", "defaultMindmapNode",
  "classBox", "erBox", "requirementBox", "usecaseActor", "usecaseActorHollow", "usecaseActorAwesome", "usecaseActorIcon",
  "usecaseBusiness", "usecaseEllipse", "usecaseJsonTable", "constructor"
]

const VALID_SHAPES: ReadonlySet<string> = new Set([
  ...Shapes.NAMES.slice(0, Shapes.DOCUMENTED).flat().filter((name) => name !== "square" && name !== "round"),
  ...INTERNAL_SHAPES
])

/** The names an agent flow's author writes for the shapes that mean a kind of step. */
const SHAPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ["task", "roundedRect"],
  ["tool", "subroutine"],
  ["input", "lean-right"],
  ["decision", "diamond"],
  ["refdoc", "lin-doc"],
  ["action", "hexagon"],
  ["round", "rect"]
])

const resolveShapeAlias = (shape: string | undefined): string | undefined =>
  shape === undefined || shape === "" ? shape : (SHAPE_ALIASES.get(shape) ?? shape)

const TOOL_SHAPES: ReadonlySet<string> = new Set(["subroutine", "subprocess", "subproc", "framed-rectangle", "tool"])

/** The kind of step a node is, from the shape it is drawn in. */
const kindOf = (node: RawNode): Agentflow.Kind => {
  if (node.isConnector === true) return "connector"
  if (node.type !== undefined && TOOL_SHAPES.has(node.type)) return "tool"
  const shape = resolveShapeAlias(node.type)
  if (shape === "hexagon" || shape === "hex") return "action"
  if (shape === "lean-right" || shape === "lean_right") return "input"
  if (shape === "lin-doc" || shape === "lined-document") return "refdoc"
  if (shape === "diamond") return "decision"
  return "task"
}

const isRecord = (value: unknown): value is Metadata => Predicate.isObject(value)

const unquote = (text: string): string => (text.startsWith("\"") && text.endsWith("\"") ? text.slice(1, -1) : text)

/** Drops `__proto__`, `constructor` and `prototype` keys at every level. */
const stripPrototypeKeys = (value: YamlValue): YamlValue => {
  if (globalThis.Array.isArray(value)) return value.map(stripPrototypeKeys)
  if (!isRecord(value)) return value
  const out: Metadata = {}
  for (const key of Object.keys(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue
    out[key] = stripPrototypeKeys(value[key])
  }
  return out
}

/** Adds what a metadata block holds to an element's metadata; a list adds its indexes as keys and a string its characters, as Mermaid does. */
const mergeMeta = (into: Metadata | undefined, doc: YamlValue): Metadata => Object.assign(into ?? {}, doc)

const RE_BLOCK_SCALAR = /:\s*[>|][\d+-]*\s*$/
const RE_TRAILING_COMMA = /,([\t ]*)$/

/** Removes the comma that ends a line of a multi-line metadata body, which block YAML does not allow. */
const stripLineTrailingCommas = (body: string): string => {
  let inSingle = false
  let inDouble = false
  let flowDepth = 0
  let blockScalarIndent: number | undefined
  const out: Array<string> = []
  for (const line of body.split("\n")) {
    if (blockScalarIndent !== undefined) {
      const indent = line.length - line.trimStart().length
      if (line.trim() === "" || indent > blockScalarIndent) {
        out.push(line)
        continue
      }
      blockScalarIndent = undefined
    }
    let commentStart = -1
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (inDouble) {
        if (ch === "\\") i++
        else if (ch === "\"") inDouble = false
      } else if (inSingle) {
        if (ch === "'") inSingle = false
      } else if (ch === "\"") {
        inDouble = true
      } else if (ch === "'") {
        inSingle = true
      } else if (ch === "#" && (i === 0 || line[i - 1] === " " || line[i - 1] === "\t")) {
        commentStart = i
        break
      } else if (ch === "[" || ch === "{") {
        flowDepth++
      } else if (ch === "]" || ch === "}") {
        flowDepth = Math.max(0, flowDepth - 1)
      }
    }
    if (inSingle || inDouble || flowDepth > 0) {
      out.push(line)
      continue
    }
    const code = commentStart >= 0 ? line.slice(0, commentStart) : line
    const comment = commentStart >= 0 ? line.slice(commentStart) : ""
    if (RE_BLOCK_SCALAR.test(code)) {
      blockScalarIndent = line.length - line.trimStart().length
      out.push(line)
      continue
    }
    out.push(code.replace(RE_TRAILING_COMMA, "$1") + comment)
  }
  return out.join("\n")
}

const parseMetadata = (id: string, source: string, at: Grammar.Place): Result.Result<YamlValue, Grammar.Failure> => {
  const multiline = source.includes("\n")
  const first = Result.mapError(parseYaml(multiline ? `${source}\n` : `{\n${source}\n}`), messageOf)
  if (Result.isSuccess(first)) return Result.succeed(stripPrototypeKeys(first.success ?? {}))
  // Block YAML rejects the comma-separated style of the single-line form, so try once more without the commas.
  const stripped = multiline ? stripLineTrailingCommas(source) : source
  if (stripped !== source) {
    const retried = parseYaml(`${stripped}\n`)
    if (Result.isSuccess(retried)) return Result.succeed(stripPrototypeKeys(retried.success ?? {}))
  }
  return Result.fail({
    code: "meaning",
    at,
    what: `The { } block after "${id}" isn't valid YAML: ${first.failure}`,
    why: "A block holds key: value pairs, one per line or separated by commas",
    fix: "Write it as @{ shape: tool, value: \"...\" }, quoting any text that has a colon or a comma"
  })
}

const edgeSemantic = (type: string, stroke: string): Agentflow.Semantic | undefined => {
  if (type === "arrow_point" && stroke === "normal") return "sequence"
  if (type === "arrow_cross" && stroke === "normal") return "failure"
  if (type === "arrow_open" && stroke === "dotted") return "reference"
  return undefined
}

const ensureVertex = (gathering: Gathering, id: string): RawNode => {
  const existing = gathering.nodes.get(id)
  if (existing !== undefined) return existing
  const created: RawNode = { id, text: id }
  gathering.nodes.set(id, created)
  return created
}

const fail = (failure: Grammar.Failure): Result.Result<never, Grammar.Failure> => Result.fail(failure)

const applyData = (gathering: Gathering, { id, data: written, at }: Said<"data">): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    if (id.trim() === "") return
    const doc = yield* parseMetadata(id, written, at)
    let fields: Metadata | undefined
    let authoredShape: string | undefined
    if (isRecord(doc)) {
      fields = doc
      if (typeof doc["shape"] === "string") {
        authoredShape = doc["shape"]
        doc["shape"] = resolveShapeAlias(doc["shape"]) ?? doc["shape"]
      }
    }
    const subgraph = gathering.subgraphLookup.get(id)
    if (subgraph !== undefined && doc !== undefined && doc !== null) {
      subgraph.metadata = mergeMeta(subgraph.metadata, doc)
      return
    }
    const connector = gathering.connectors.get(id)
    if (connector !== undefined && doc !== undefined && doc !== null) {
      connector.metadata = mergeMeta(connector.metadata, doc)
      return
    }
    // Mermaid reserves this id and creates no node for it.
    if (id === "connectors") return
    const edge = gathering.edgeById.get(id)
    if (edge !== undefined) {
      if (doc !== undefined && doc !== null) edge.metadata = mergeMeta(edge.metadata, doc)
      return
    }
    const vertex = ensureVertex(gathering, id)
    if (doc === undefined || doc === null) return
    vertex.metadata = mergeMeta(vertex.metadata, doc)
    if (fields === undefined) return
    const rawShape = fields["shape"]
    if (rawShape !== undefined && rawShape !== null && rawShape !== false && rawShape !== "" && rawShape !== 0) {
      const authored = authoredShape ?? rawShape
      if (typeof authored !== "string") {
        return yield* fail({
          code: "meaning",
          at,
          what: `"${id}" has a shape that isn't a name: ${JSON.stringify(authored)}`,
          why: "A shape is one of the names Mermaid knows",
          fix: "Write shape: task, tool, input, decision, refdoc or action"
        })
      }
      if (authored !== authored.toLowerCase() || authored.includes("_")) {
        return yield* fail({
          code: "meaning",
          at,
          what: `"${id}" has the shape "${authored}", and shape names are lowercase without underscores`,
          why: "Mermaid doesn't know a shape by that spelling",
          fix: "Write shape: task, tool, input, decision, refdoc or action"
        })
      }
      const shape = typeof rawShape === "string" ? rawShape : String(rawShape)
      if (!VALID_SHAPES.has(shape)) {
        return yield* fail({
          code: "meaning",
          at,
          what: `"${id}" has the shape "${shape}", which Mermaid doesn't have`,
          why: "A step's kind comes from its shape",
          fix: "Write shape: task, tool, input, decision, refdoc or action"
        })
      }
      vertex.type = shape
    }
    const label = fields["label"]
    if (label !== undefined && label !== null && label !== false && label !== "" && label !== 0) vertex.text = String(label)
  })

const addEdge = (gathering: Gathering, start: string, end: string, { arrow, label, id: given }: Said<"edge">): Result.Result<void, Grammar.Failure> => {
  if (gathering.edges.length >= gathering.maxEdges) {
    const past = Limits.tooManyEdges(gathering.maxEdges)
    return Result.fail({ code: "too-many-edges", what: past.what, why: past.why, fix: past.fix })
  }
  const pair = `${start}\0${end}`
  const existing = gathering.pairCount.get(pair) ?? 0
  const id = given !== undefined && given !== "" && !gathering.edgeById.has(given)
    ? given
    : `L_${start}_${end}_${existing === 0 ? 0 : existing + 1}`
  const edge: RawEdge = {
    start,
    end,
    type: arrow.type,
    stroke: arrow.stroke,
    text: label === undefined ? "" : unquote(label.text.trim()),
    edgeSemantic: edgeSemantic(arrow.type, arrow.stroke),
    id
  }
  gathering.edges.push(edge)
  gathering.pairCount.set(pair, existing + 1)
  if (!gathering.edgeById.has(id)) gathering.edgeById.set(id, edge)
  return Result.void
}

const addSubgraph = (gathering: Gathering, statement: Said<"subgraph">): void => {
  const id = statement.id
  const title = statement.title?.text.trim() ?? ""
  const seen = new Set<string>()
  const nodeList: Array<string> = []
  for (const name of statement.names) {
    if (name.trim() !== "" && !seen.has(name)) {
      seen.add(name)
      nodeList.push(name)
    }
  }
  const dir = statement.direction ?? (gathering.inheritDir ? (gathering.direction ?? gathering.configDirection) : undefined)
  // A flow never contains itself, a globally scoped node, or a node another flow already holds.
  const nodes = nodeList.filter((nodeId) => nodeId !== id && !gathering.globalNodes.has(nodeId) && !gathering.members.has(nodeId))
  for (const nodeId of nodes) gathering.members.add(nodeId)
  const existing = gathering.subgraphLookup.get(id)
  if (existing !== undefined) {
    // A repeated id adds its members to the first flow; its title and direction win.
    for (const nodeId of nodes) existing.nodes.push(nodeId)
    if (title !== "") existing.title = title
    if (dir !== undefined) existing.dir = dir
    return
  }
  const subgraph: RawFlow = { id, nodes, title, dir }
  gathering.subgraphs.push(subgraph)
  gathering.subgraphLookup.set(id, subgraph)
}

/** Every node named inside a `global` block stays out of the flows that mention it. */
const addGlobal = (gathering: Gathering, names: ReadonlyArray<string>): void => {
  let release = false
  for (const raw of names) {
    const id = raw.trim()
    if (id === "") continue
    gathering.globalNodes.add(id)
    if (gathering.members.delete(id)) release = true
  }
  if (!release) return
  for (const subgraph of gathering.subgraphs) {
    subgraph.nodes = subgraph.nodes.filter((nodeId) => !gathering.globalNodes.has(nodeId))
  }
}

const gather = (gathering: Gathering): FlowchartGrammar.Say => (statement) => {
  switch (statement.is) {
    case "direction":
      gathering.direction = statement.way === "TD" ? "TB" : statement.way
      break
    case "vertex": {
      if (statement.id.trim() === "" || statement.id === "connectors" || gathering.edgeById.has(statement.id)) break
      const vertex = ensureVertex(gathering, statement.id)
      if (statement.label !== undefined) vertex.text = unquote(statement.label.text.trim())
      if (statement.shape !== undefined) vertex.type = statement.shape
      break
    }
    case "style":
      if (statement.id.trim() === "" || statement.id === "connectors" || gathering.edgeById.has(statement.id)) break
      ensureVertex(gathering, statement.id)
      break
    case "connector": {
      const id = statement.id.trim()
      if (id === "") break
      const title = statement.title?.text.trim() ?? ""
      const existing = gathering.connectors.get(id)
      if (existing === undefined) {
        const created: RawNode = { id, isConnector: true, text: title.length > 0 ? title : id }
        gathering.connectors.set(id, created)
        gathering.nodes.set(id, created)
      } else if (title.length > 0) {
        existing.text = title
      }
      break
    }
    case "data":
      return applyData(gathering, statement)
    case "edge":
      return Result.gen(function*() {
        const last = Array.lastNonEmpty(statement.from)
        const first = Array.headNonEmpty(statement.to)
        for (const start of statement.from) {
          for (const end of statement.to) {
            yield* addEdge(gathering, start, end, start === last && end === first ? statement : { ...statement, id: undefined })
          }
        }
      })
    case "linkStyle": {
      const past = statement.positions.find((pos) => pos !== "default" && gathering.edges[Number(pos)] === undefined)
      if (past !== undefined) {
        return Result.fail({
          code: "meaning",
          at: statement.at,
          what: `linkStyle names the line ${past}, and the lines are numbered 0 to ${gathering.edges.length - 1}`,
          why: "There is no line with that number yet",
          fix: "Name a line that is written above it"
        })
      }
      break
    }
    case "subgraph":
      addSubgraph(gathering, statement)
      break
    case "global":
      addGlobal(gathering, statement.names)
      break
    case "accTitle":
      gathering.accTitle = statement.text.replace(/^\s+/g, "")
      break
    case "classDef":
    case "class":
    case "click":
      break
  }
  return Result.void
}

// ---------------------------------------------------------------------------------------------- the model

const DIRECTIONS: Readonly<Record<string, Agentflow.Direction>> = {
  TB: "down",
  TD: "down",
  BR: "down",
  BT: "up",
  RL: "left",
  LR: "right"
}

/** What a metadata value says, as a string: as written for a scalar, JSON for a list or a map. */
const scalar = (value: unknown): string => {
  if (typeof value === "string") return value
  if (value === null || value === undefined) return ""
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

const notes = (metadata: Metadata | undefined, left: ReadonlySet<string>): Agentflow.Meta | undefined => {
  if (metadata === undefined) return undefined
  const out: Record<string, string> = {}
  for (const key of Object.keys(metadata)) if (!left.has(key)) out[writtenCodes(key)] = writtenCodes(scalar(metadata[key]))
  return Object.keys(out).length === 0 ? undefined : out
}

const STEP_LEFT_OUT: ReadonlySet<string> = new Set(["shape", "view", "label", "labelType"])
const FLOW_LEFT_OUT: ReadonlySet<string> = new Set(["shape", "view"])

const semanticOf = (type: string | undefined, semantic: Agentflow.Semantic | undefined): Agentflow.Semantic =>
  semantic ?? (type === "arrow_open" ? "reference" : type === "arrow_cross" ? "failure" : "sequence")

const modelOf = (gathering: Gathering, title: string): Agentflow.Model => {
  const flowIds = new Set(gathering.subgraphs.map((flow) => flow.id))
  const parent = new Map<string, string>()
  for (const flow of gathering.subgraphs) for (const id of flow.nodes) if (!parent.has(id)) parent.set(id, flow.id)
  const real = (node: RawNode): boolean => !flowIds.has(node.id)
  const ids = new Set<string>([...flowIds, ...[...gathering.nodes.values()].filter(real).map((node) => node.id)])
  let globalId = "global"
  for (let n = 2; ids.has(globalId); n++) globalId = `global-${n}`
  let anyGlobal = false
  for (const id of gathering.globalNodes) {
    if (!ids.has(id) || parent.has(id)) continue
    parent.set(id, globalId)
    anyGlobal = true
  }
  const steps: Array<Agentflow.Step> = [...gathering.nodes.values()].filter(real).map((node) => {
    const meta = notes(node.metadata, STEP_LEFT_OUT)
    const flow = parent.get(node.id)
    return {
      id: writtenCodes(node.id),
      label: writtenCodes(node.text ?? node.id),
      kind: kindOf(node),
      ...(flow === undefined ? {} : { flow: writtenCodes(flow) }),
      ...(meta === undefined ? {} : { meta })
    }
  })
  const flows: Array<Agentflow.Flow> = gathering.subgraphs.map((flow) => {
    const meta = notes(flow.metadata, FLOW_LEFT_OUT)
    const up = parent.get(flow.id)
    const direction = flow.dir === undefined ? undefined : DIRECTIONS[flow.dir]
    return {
      id: writtenCodes(flow.id),
      label: writtenCodes(flow.title),
      ...(up === undefined ? {} : { flow: writtenCodes(up) }),
      ...(direction === undefined ? {} : { direction }),
      ...(flow.metadata?.["view"] === "collapsed" ? { collapsed: true } : {}),
      ...(meta === undefined ? {} : { meta })
    }
  })
  if (anyGlobal) flows.push({ id: globalId, label: "global", global: true })
  const lines: Array<Agentflow.Line> = gathering.edges.map((edge) => ({
    from: writtenCodes(edge.start),
    to: writtenCodes(edge.end),
    ...(edge.text === "" ? {} : { label: writtenCodes(edge.text) }),
    semantic: semanticOf(edge.type, edge.edgeSemantic)
  }))
  return {
    title: writtenCodes(title),
    direction: DIRECTIONS[gathering.direction ?? "TB"] ?? "down",
    steps,
    flows,
    lines
  }
}

// ---------------------------------------------------------------------------------------------- decode

const problemOf = (source: Source.Source, failure: Grammar.Failure): Problem.Problem => {
  const code = failure.code ?? "syntax"
  return Problem.make({
    code,
    what: writtenCodes(failure.what).replace(/\s+/g, " "),
    why: failure.why ?? (code === "meaning" ? "What it says doesn't hold together" : Reader.UNREAD),
    fix: failure.fix ?? (code === "meaning" ? "Change what the message names" : "Fix the line it points at, as the message says"),
    at: failure.at === undefined
      ? Source.at(source, source.firstLine)
      : { ...Source.at(source, Math.max(1, failure.at.line)), column: Math.max(1, failure.at.column) }
  })
}

/** The text as a model, stopping at the most edges the options give, or the limits' own. */
export const decode = (text: string, options: Reader.DecodeOptions = {}): Result.Result<Agentflow.Model, Problem.InvalidDiagram> => {
  const source = Source.read(text)
  if (!Option.exists(Source.detect(text), (found) => found.type === "agentflow")) {
    return Reader.fail(Problem.make({
      code: "not-agentflow",
      what: "The text doesn't start with agentflow-beta",
      why: Reader.UNREAD,
      fix: "Start the first line with agentflow-beta, then a direction such as TB or LR",
      at: Source.at(source, source.firstLine)
    }))
  }
  const front = frontTitle(Source.tagsQuoted(source.original))
  if (Result.isFailure(front)) return Reader.fail(front.failure)
  const gathering: Gathering = {
    direction: undefined,
    nodes: new Map(),
    edges: [],
    subgraphs: [],
    connectors: new Map(),
    globalNodes: new Set(),
    accTitle: undefined,
    subgraphLookup: new Map(),
    members: new Set(),
    edgeById: new Map(),
    pairCount: new Map(),
    inheritDir: FLOWCHART(source.config).inheritDir === true,
    configDirection: TOP(source.config).direction,
    maxEdges: options.maxEdges ?? Limits.DEFAULT.edges
  }
  const prepared = Source.tagsQuoted(withComments(source))
  const steps: Array<Array<Edit>> = []
  const body = `${encodeEntities(prepared, steps)}\n`
  const place = placing(body, `${source.original}\n`, (at) => inputOffset(steps, at))
  return Limits.guarded(() =>
    Result.match(FlowchartGrammar.parse(body, place, gather(gathering), { mode: "agentflow" }), {
      onSuccess: () => Result.succeed(modelOf(gathering, front.success ?? gathering.accTitle ?? DEFAULT_TITLE)),
      onFailure: (failure) => Reader.fail(problemOf(source, failure))
    })
  )
}

// ---------------------------------------------------------------------------------------------- encode

/** A word in a double-quoted YAML scalar: nothing but the quote's own closing character is a quote, so the block reads as one string. */
const yamlString = (value: string): string => {
  let out = "\""
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (char === "\\") out += "\\\\"
    else if (char === "\"") out += "\\u0022"
    else if (char === "\n") out += "\\n"
    else if (char === "\r") out += "\\r"
    else if (char === "\t") out += "\\t"
    else if (code < 32 || code === 0x7f || code === 0x2028 || code === 0x2029) out += `\\u${code.toString(16).padStart(4, "0")}`
    else out += char
  }
  return `${out}"`
}

/** A label between quotes: a quote in it can't be written, so it goes out as Mermaid's `#quot;`. */
const label = (value: string): string => `"${value.replace(/"/g, "#quot;")}"`

const KEY = /^[A-Za-z_][\w-]*$/

const block = (shape: string | undefined, meta: Agentflow.Meta | undefined, view: boolean): string => {
  const pairs = [
    ...(shape === undefined ? [] : [`shape: ${shape}`]),
    ...(view ? ["view: \"collapsed\""] : []),
    ...Object.entries(meta ?? {}).map(([key, value]) => `${KEY.test(key) ? key : yamlString(key)}: ${yamlString(value)}`)
  ]
  return pairs.length === 0 ? "" : `@{ ${pairs.join(", ")} }`
}

const SHAPE: Readonly<Record<Agentflow.Kind, string | undefined>> = {
  task: undefined,
  tool: "tool",
  input: "input",
  decision: "decision",
  refdoc: "refdoc",
  action: "action",
  connector: undefined
}

const DIRECTION_WORD: Readonly<Record<Agentflow.Direction, string>> = { down: "TB", up: "BT", left: "RL", right: "LR" }

const OPERATOR: Readonly<Record<Agentflow.Semantic, string>> = { sequence: "-->", reference: "-.-", failure: "--x" }

export const encode = (model: Agentflow.Model): string => {
  const out: Array<string> = []
  const title = Source.titled(model.title, /^\s|\s$/)
  out.push(...title.front, `agentflow-beta ${DIRECTION_WORD[model.direction]}`)
  if (title.line !== undefined) out.push(`accTitle: ${title.line}`)
  const quote = (value: string): string => (value.trim() === "" ? "\" \"" : label(value))
  for (const step of model.steps) {
    const data = block(SHAPE[step.kind], step.meta, false)
    if (step.kind === "connector") out.push(`connector ${step.id}[${quote(step.label)}]${data}`)
    else out.push(step.label === step.id && data === "" ? step.id : `${step.id}[${quote(step.label)}]${data}`)
  }
  const known = new Set(model.flows.map((flow) => flow.id))
  const children = (id: string | undefined): ReadonlyArray<Agentflow.Flow> => model.flows.filter((flow) => flow.flow === id)
  const roots = model.flows.filter((flow) => flow.flow === undefined || !known.has(flow.flow))
  /** The flows in the order they close when each is written inside the one it sits in. */
  const closing = (flow: Agentflow.Flow): ReadonlyArray<string> => [...children(flow.id).flatMap(closing), flow.id]
  const nested = roots.flatMap(closing).join("\n") === model.flows.map((flow) => flow.id).join("\n")
  /** A flow is listed after the flows inside it, so a text can only nest them when that is the order they are in; otherwise each flow is written alone and names what it holds. */
  const frame = (flow: Agentflow.Flow, depth: number): void => {
    const pad = "  ".repeat(depth)
    if (flow.global === true) out.push(`${pad}global`)
    else {
      const data = block(undefined, flow.meta, flow.collapsed === true)
      out.push(`${pad}flow ${flow.id}${flow.label === "" ? "" : `[${quote(flow.label)}]`}${data}`)
    }
    if (flow.direction !== undefined) out.push(`${pad}  direction ${DIRECTION_WORD[flow.direction]}`)
    for (const step of model.steps) if (step.flow === flow.id) out.push(`${pad}  ${step.id}`)
    if (nested) for (const child of children(flow.id)) frame(child, depth + 1)
    else for (const child of children(flow.id)) out.push(`${pad}  ${child.id}`)
    out.push(`${pad}end`)
  }
  for (const flow of nested ? roots : model.flows) frame(flow, 0)
  for (const line of model.lines) {
    out.push(`${line.from} ${OPERATOR[line.semantic]}${line.label === undefined || line.label === "" ? "" : `|${quote(line.label)}|`} ${line.to}`)
  }
  return `${out.join("\n")}\n`
}

/**
 * Mermaid's `agentflow-beta`, read into the agent flow's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Agentflow.Model> = Grammar.make({ type: Agentflow.type, keywords: [["agentflow", /^\s*agentflow-beta\b/]], decode, encode: Reader.always(encode) })
