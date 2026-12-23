/**
 * Sequence: participants across, each a head over its lifeline, and a row down to each step. Wide, every label keeps
 * to one line and the lifelines stand as far apart as the words between them need; narrow, the lifelines share the
 * room and words wrap over their arrows; and a list, for a room too narrow for either: who sends to whom over each
 * message's words, notes as cards, blocks as bands. Columns and rows are tracks, so `Order`, `Size` (a head's) and
 * `Gap` place them; `Nudge` moves a participant, a message's words or a note. A lifeline or a bar that words cross is
 * drawn in pieces round them.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { type blockKinds, BLOCKS, STEPS } from "./kinds.ts"
import type { Sequence } from "./model.ts"

type Step = Sequence["steps"][number]
type Kinded<T extends string> = Extract<Step, { readonly type: T }>
type Message = Kinded<"message">
type Block = Kinded<(typeof blockKinds)[number]>
type Participant = Sequence["participants"][number]
type Drawn = Effect.Effect<Scene.Scene>
type Span = readonly [from: number, to: number]

/** A step, its id and its part's key, and the steps in it when it is a block. */
interface Node<Q extends Step = Step> {
  readonly q: Q
  readonly i: number
  readonly id: string
  readonly key: string
  readonly inside: Array<Node>
}

// Sizes in px: before a message's words, a head's reach on the near side of its line when it is set to one side, a
// bar's width and how far a bar on a bar steps out, a self-message's loop, a figure's height, a drum's bow, a stack's
// step, the room round a participant box, and a pill's height.
const START = 16
const INSET = 22
const BAR = 10
const BAR_STEP = 4
const LOOP = [32, 20] as const
const FIGURE = 38
const BOW = 7
const STACK = 5
const BOX_PAD = 12
const PILL = 20

const collections = [{ key: "participants", id: "id" }, { key: "boxes", id: "id" }, STEPS]

const isBlock = (q: Step): q is Block => BLOCKS.has(q.type)

/** The participants a step names, by field. */
const refs = (q: Step): ReadonlyArray<readonly [field: string, id: string]> => {
  if (q.type === "message") return [["from", q.from], ["to", q.to]]
  if (q.type === "note") return q.and === undefined ? [["at", q.at]] : [["at", q.at], ["and", q.and]]
  return "participant" in q ? [["participant", q.participant]] : []
}

/** What a participant is called: its label, else its id. */
const nameIn = (people: ReadonlyArray<Participant>) => (id: string): string =>
  Option.getOrUndefined(Array.findFirst(people, (p) => p.id === id))?.label ?? id

/** Alt text: the title, who takes part, how many messages and blocks, and the first messages, by name. */
export const describe = ({ participants, steps, title }: Sequence): string => {
  const name = nameIn(participants)
  const messages = Array.filter(steps, (q): q is Message => q.type === "message")
  const blocks = Array.countBy(steps, isBlock)
  return D.says({
    title,
    kind: "sequence",
    counts: [[participants.length, "participant", "participants"], [messages.length, "message", "messages"]],
    within: blocks > 0 ? [blocks, "block", "blocks"] : undefined,
    detail: participants.length === 0 ? "" : `, between ${D.listed(D.namesOf(participants))}`,
    items: Array.map(messages, (q) => `${name(q.from)} to ${name(q.to)}${q.text === undefined ? "" : `: ${q.text}`}`),
    most: 3
  })
}

/** The participants drawn; those left out, those in no box there is, and boxes nobody stands in are said. */
const peopleOf = (s: S.Sheet, { boxes = [], options, participants, steps }: Sequence) => {
  const used = new Set(Array.flatMap(steps, (q) => Array.map(refs(q), ([, id]) => id)))
  const people = Array.filter(participants, ({ box, id }, i) => {
    const at = Part.pointer(["participants", id])
    const again = Array.some(Array.take(participants, i), (p) => p.id === id)
    const idle = options?.hideUnused === true && !used.has(id)
    if (again) s.say("duplicate-id", at, `a second participant ${id} is not drawn`)
    else if (idle) s.say("omitted", at, `${id} takes part in no step and is left out (hideUnused)`)
    else if (box !== undefined && !Array.some(boxes, (b) => b.id === box)) {
      s.say("dangling-ref", `${at}/box`, `${id} names no box ${box}; drawn outside any box`)
    }
    return !again && !idle
  })
  Array.forEach(boxes, ({ id }) => {
    if (Array.some(people, (p) => p.box === id)) return
    s.say("omitted", Part.pointer(["boxes", id]), `the box ${id} holds no participant drawn; it is not drawn`)
  })
  return people
}

/** The steps, each in its block, each message's number with the step that gives it, and who a message creates. */
const stepsOf = (s: S.Sheet, { options, steps }: Sequence, people: ReadonlyArray<Participant>) => {
  const keys = Part.keysOf(steps, STEPS)
  const numbers = new Map<
    string,
    { readonly by: string | undefined; readonly words: S.Words; readonly width: number }
  >()
  const creates = new Map<string, string>()
  const roots: Array<Node> = []
  const open: Array<{ readonly id: string; readonly inside: Array<Node> }> = []
  let next: number = 1
  let every: number = 1
  let by: string | undefined = undefined
  Array.forEach(steps, (q, i) => {
    const node: Node = { q, i, id: keys[i] ?? "", key: `steps/${keys[i]}`, inside: [] }
    while (open.length > 0 && open.at(-1)?.id !== q.in) open.pop()
    const around = open.at(-1)?.inside ?? roots
    around.push(node)
    if (isBlock(q)) open.push({ id: q.id, inside: node.inside })
    if (q.type === "autonumber") {
      next = q.start ?? next
      every = q.step ?? every
      by = q.off === true ? undefined : node.key
    } else if (q.type === "message") {
      const words = s.words(`${next}`, "caption", { weight: 600, fill: "canvas" })
      const width = Math.max(PILL, words.width + 10)
      if (by !== undefined || options?.numbered === true) numbers.set(node.key, { by, words, width })
      next = Number.round(next + every, 2)
      const sent = q.create === true && Array.some(people, (p) => p.id === q.from)
      if (sent && !creates.has(q.to)) creates.set(q.to, node.key)
    }
  })
  // An autonumber step is drawn as the digits it gives; one that gives none is said.
  const giving = new Set(Array.map(Array.fromIterable(numbers.values()), (n) => n.by))
  Array.forEach(steps, ({ type }, i) => {
    if (type !== "autonumber" || giving.has(`steps/${keys[i]}`)) return
    const message = `the autonumber step ${keys[i]} numbers no message; it has no mark of its own`
    s.say("omitted", Part.pointer(["steps", keys[i] ?? ""]), message)
  })
  return { creates, numbers, roots }
}

/** A message's head: its path in a unit box, the tip in the middle of its right side; filled or not; its length in strokes. */
const headOf = ({ head = "arrow", side = "top" }: Message, { arrow, cross }: Look.Look["markers"]) => {
  const y = side === "top" ? 0 : 1
  const heads = {
    none: undefined,
    arrow: [arrow?.path ?? "M0 0L1 0.5L0 1Z", arrow?.filled !== false, arrow?.size ?? 6],
    cross: [cross?.path ?? "M0 0L1 1 M1 0L0 1", false, cross?.size ?? 5],
    async: ["M0 0L1 0.5L0 1", false, 6],
    half: [`M0 ${y}L1 0.5L0 0.5Z`, true, 6],
    stick: [`M0 ${y}L1 0.5`, false, 6]
  } as const
  return heads[head]
}

/** The marks both forms draw steps with. */
const pen = (s: S.Sheet, { markers, light }: Look.Look, numbers: ReturnType<typeof stepsOf>["numbers"]) => {
  const { stroke } = s.m
  const edge = { stroke: "edge", strokeWidth: stroke.edge }
  const ruled = { stroke: "accentLine", strokeWidth: stroke.border }
  const dash = Array.map(String.split(light.dash.reply, " "), globalThis.Number)
  return {
    /** A message's line through `points`, a head at each end that has one; a filled head covers the line's end. */
    line: ({ key, q }: Node<Message>, points: ReadonlyArray<S.At>, radius: number) => {
      const head = headOf(q, markers)
      const last = points.length - 1
      const run = [...points]
      const ends = [["head", last, last - 1, "sender"], ["tail", 0, 1, "receiver"]] as const
      for (const [name, i, next, not] of ends) {
        if (head === undefined || not === (q.ends ?? "receiver")) continue
        const [x, y] = points[i] ?? [0, 0]
        const [from] = points[next] ?? [0, 0]
        const way = x < from ? -1 : 1
        const long = head[2] * stroke.edge
        if (head[1]) run[i] = [x - way * 0.9 * long, y]
        Array.forEach(D.unitPath(head[0]), (sub, n) => {
          const at = Geometry.placeMarker(sub.points, x, y, way, 0, long)
          s.over.path(key, `${name}${n || ""}`, at, head[1] ? { fill: "edge" } : edge, { closed: sub.closed })
        })
      }
      s.over.path(key, "", S.rounded(run, radius), q.line === "dotted" ? { ...edge, dash } : edge)
    },
    /** A message's number in a pill, from `x` on: the pill is the message's, its digits the step's that gives them. */
    number: (key: string, [x, y]: S.At) => {
      const n = numbers.get(key)
      if (n === undefined) return
      s.over.rect(key, "number", [x, y - PILL / 2, n.width, PILL], { fill: "strong" }, { role: "label", radius: 10 })
      s.over.text({ part: n.by ?? key, id: key }, "number#label", n.words, [x + n.width / 2, y - n.words.height / 2], {
        anchor: "middle"
      })
    },
    /** A block's kind in a pill, or a branch's, its words right of it: its size, and what draws it. */
    tag: ({ key, q }: Node, width: number) => {
      const filled = isBlock(q)
      const set = { fill: "accentText" }
      const kind = s.words(q.type, "caption", { weight: 600, fill: filled ? "textOnAccent" : "accentText" })
      const words = s.words("label" in q ? q.label : "", "label", { ...set, width: width - kind.width })
      const pill = kind.width + 14
      return {
        words,
        width: pill + 8 + words.width,
        height: Math.max(PILL, words.height),
        /** Draws it from its top left, and gives its words' box. */
        draw: ([x, y]: S.At): S.Box => {
          const paint = filled ? { fill: "accent" } : { fill: "surface", ...ruled }
          s.over.rect(key, "tag", [x, y, pill, PILL], paint, { role: "label", radius: PILL / 2 })
          s.over.text(key, "tag#label", kind, [x + pill / 2, y + (PILL - kind.height) / 2], { anchor: "middle" })
          const at = [x + pill + 8, y + Math.min(0, (PILL - words.height) / 2)] as const
          s.over.text(key, "label", words, at)
          return [...at, words.width, words.height]
        }
      }
    },
    /** A block's band, in its colour or by its depth, and a branch's line across it. */
    band: ({ key, q }: Node<Block>, depth: number, box: S.Box) => {
      const own = q.type === "rect"
        ? s.tint(q.color, "accentTint", `/${key}/color`)
        : depth % 2
        ? "subtle"
        : "accentTint"
      const paint = q.type === "rect" ? { fill: own } : { fill: own, ...ruled }
      s.under.rect(key, "", box, paint, { role: "group", radius: 10 })
    },
    branch: (key: string, [from, to]: Span, y: number) =>
      s.path(key, "", D.poly([from, y, to, y]), { ...ruled, dash: [4, 3] }, { role: "group" })
  }
}

/** A figure over its words: its face (right of the middle, down, radius) and its strokes. */
const FIGURES: {
  readonly [K in string]?: readonly [face: readonly [...S.At, number], ...ReadonlyArray<ReadonlyArray<number>>]
} = {
  actor: [[0, 7, 6], [0, 13, 0, 24], [-10, 17, 10, 17], [-8, 34, 0, 24, 8, 34]],
  boundary: [[4, 17, 11], [-18, 6, -18, 28], [-18, 17, -7, 17]],
  control: [[0, 19, 11], [5, 3, -1, 8, 5, 13]],
  entity: [[0, 14, 11], [-12, 30, 12, 30]]
}

/** A drum's outline and its lid, standing or on its side. */
const drum = ([x, y, w, h]: S.Box, side: boolean) => {
  const [long, deep] = side ? [h, w] : [w, h]
  const at = (u: number, v: number): S.At => (side ? [x + w - v, y + u] : [x + u, y + v])
  const bow = (o: Array<number>, top: number, from: number, end: number) =>
    D.quarter(D.quarter(o, ...at(long / 2, top), side), ...at(end, from), !side)
  const body = bow(D.lines([...at(0, BOW)], ...at(0, deep - BOW)), deep, deep - BOW, long)
  return [bow(D.lines(body, ...at(long, BOW)), 0, BOW, 0), bow([...at(0, BOW)], 2 * BOW, BOW, long)] as const
}

/** A participant's head by its kind, a card, a drum, a stack of cards or a figure over its words: its size, its marks. */
const headed = (s: S.Sheet, key: string, kind: Participant["kind"], words: S.Words, pad: number) => {
  const { radius, stroke } = s.m
  const w = Math.max(48, words.width + 2 * pad)
  const h = words.height + PILL
  const figure = FIGURES[kind ?? ""]
  const [more, taller] = kind === "database"
    ? [0, 2 * BOW]
    : kind === "queue"
    ? [2 * BOW, 0]
    : kind === "collections"
    ? [STACK, STACK]
    : [0, 0]
  const size: S.At = figure === undefined ? [w + more, h + taller] : [Math.max(44, words.width), FIGURE + words.height]
  const card = { fill: "surface", stroke: "border", strokeWidth: stroke.border }
  const line = { stroke: "edge", strokeWidth: stroke.edge }
  const node = { role: "node" as const, radius: radius.node }
  /** Draws it in a box, at the top of its line or, with `foot#` before its marks' names, at the end. */
  const draw = ([x, y, w, h]: S.Box, foot: "" | "foot#" = "") => {
    const own = foot === "" ? "" : "foot"
    const label = (cx: number, cy: number) =>
      s.over.text(key, `${foot}label`, words, [cx, cy - words.height / 2], { anchor: "middle" })
    const cx = x + w / 2
    if (figure !== undefined) {
      const [[fx, fy, r], ...strokes] = figure
      s.over.rect(key, own, [x, y, w, h], { fill: "canvas", opacity: 0 })
      s.over.circle(key, `${foot}face`, [cx + fx, y + fy, r], { ...line, fill: "surface" })
      const runs = Array.map(strokes, (at) => D.poly(Array.map(at, (v, i) => v + (i % 2 === 0 ? cx : y))))
      s.over.paths(key, `${foot}figure`, runs, line, node)
      label(cx, y + FIGURE + words.height / 2)
    } else if (kind === "database" || kind === "queue") {
      const [body, lid] = drum([x, y, w, h], kind === "queue")
      s.over.path(key, own, body, card, { ...node, closed: true })
      s.over.path(key, `${foot}lid`, lid, card, node)
      label(kind === "queue" ? cx - BOW / 2 : cx, y + (kind === "queue" ? h : h + BOW) / 2)
    } else {
      const step = kind === "collections" ? STACK : 0
      const wide = w - step
      const tall = h - step
      if (step > 0) s.over.rect(key, `${foot}back`, [x + step, y, wide, tall], card, node)
      s.over.rect(key, own, [x, y + step, wide, tall], card, node)
      label(x + wide / 2, y + step + tall / 2)
    }
  }
  return { size, draw }
}

/**
 * Wrap widths for heads that share `room`, each `[its longest word, its whole line]`: a word at least, the whole line
 * to those that want least more, and what is left shared by the rest.
 */
const shares = (heads: ReadonlyArray<Span>, room: number): ReadonlyArray<number> => {
  const more = Array.map(heads, ([word, line], i) => ({ i, by: line - word }))
  let left = room - Number.sumAll(Array.map(heads, ([word]) => word))
  const whole = new Set<number>()
  for (const { by, i } of Array.sortWith(more, (h) => h.by, Number.Order)) {
    if (by > left) continue
    whole.add(i)
    left -= by
  }
  const each = Math.max(0, left) / Math.max(1, heads.length - whole.size)
  return Array.map(heads, ([word, line], i) => (whole.has(i) ? line : Math.min(line, word + each)) + 0.5)
}

/** A participant's column: its head over its line, the bars open on it, and its place once the tracks are solved. */
interface Column {
  readonly i: number
  readonly key: string
  readonly q: Participant
  readonly head: ReturnType<typeof headed>
  /** The message that creates it, and to which side of its line its head is set. */
  readonly made: string | undefined
  readonly side: "before" | "after" | undefined
  /** Its activations, and those of them still open. */
  readonly bars: Array<Bar>
  readonly open: Array<Bar>
  dies?: () => number
  x: number
  box: S.Box
}
/** An activation: how deep on its participant's line, the step that opens it, its ends, and the step that ended it. */
interface Bar {
  readonly level: number
  readonly by: string
  readonly from: () => number
  readonly parts: Array<string>
  to?: () => number
}
/** What a step takes: the columns it names, how far its bands reach past them, and its ends across once placed. */
interface Taken {
  readonly on: ReadonlyArray<Column>
  readonly pad: number
  readonly ends: () => Span
}

const NONE: Span = [Infinity, -Infinity]
const plain = (...on: ReadonlyArray<Column>): Taken => ({ on, pad: 0, ends: () => NONE })
const leftFirst = /*#__PURE__*/ Order.mapInput(Order.Number, (c: Column) => c.i)
/** How far a head reaches past its line to one side. */
const reach = ({ head: { size: [w] }, side }: Column, way: "before" | "after") =>
  side === undefined ? w / 2 : side === way ? w - INSET : INSET

/** What the lanes are drawn on: the sheet and its pen, a column to each participant, and the tracks so far. */
const stage = (model: Sequence, attempt: Diagram.DrawAttempt, wraps: ReadonlyMap<string, number>) => {
  const s = S.sheet("sequence", model, attempt, {
    honors: ["Order", "Size", "Gap"],
    engines: ["lanes", "list"],
    collections
  })
  const { m, room } = s
  const { edgeLabels, engine, spacing } = attempt.settings
  if (engine !== undefined && engine !== "lanes") {
    const fix = [{ op: "remove" as const, path: "/layout/engine" }]
    const message = `sequence has no arrangement ${engine}; drawn as lanes`
    s.say("unknown-engine", "/layout/engine", message, { expected: ["lanes", "list"], fix })
  }
  if (edgeLabels === "notes") {
    const fix = [{ op: "remove" as const, path: "/layout/edgeLabels" }]
    s.say("unhonored", "/layout/edgeLabels", "sequence sets each message's words over its arrow, never as notes", {
      fix
    })
  }
  const narrow = edgeLabels === "beside" && room < Infinity
  const tight = !narrow && spacing !== undefined
  const full = narrow ? Math.max(120, room - 2 * START) : Infinity
  const wrapEm = m.label.wrap * m.type.body.size
  const people = peopleOf(s, model)
  const { creates, numbers, roots } = stepsOf(s, model, people)

  /** Says that words wrap where nobody asked them to. */
  const wrapped = (words: S.Words, text: string | undefined, at: string, what: string) => {
    const lines = words.box.lines.length
    if (!narrow || lines <= String.split(text ?? "", "\n").length) return
    s.say("wrapped", at, `${what} wraps to ${lines} lines to fit ${attempt.width} px`)
  }
  /** A step's words, wrapped as it asks, or to the room when narrow. */
  const wordsOf = ({ id, key, q }: Node<Message | Kinded<"note">>, weight: number) => {
    const width = wraps.get(key) ?? Math.min(q.wrap === true ? wrapEm : Infinity, full)
    const words = s.words(q.text, "body", { weight, width })
    if (q.wrap !== true) wrapped(words, q.text, `/${key}/text`, `the ${q.type} ${id}`)
    return words
  }

  // The columns: each participant's head over its line. Narrow, the outer heads are set to one side of theirs.
  const pad = narrow ? 10 : START
  const width = (text: string) => s.words(text, "label", { weight: 600 }).width
  const names = Array.map(people, (q) => q.label ?? q.id)
  const gap = D.clamp(narrow || tight ? Math.min(8, spacing?.node ?? 8) : spacing?.node ?? 24, 0, 240)
  const own = shares(
    Array.map(names, (t) => [Math.max(0, ...Array.map(String.split(t, /\s+/), width)), width(t)]),
    room - (people.length - 1) * gap - 2 * pad * people.length
  )
  const cols = Array.map(people, (q, i): Column => {
    const key = `participants/${q.id}`
    const name = names[i]
    const made = creates.get(q.id)
    const width = Math.min(narrow ? own[i] ?? 0 : Infinity, q.wrap === true ? wrapEm : Infinity)
    const words = s.words(name, "label", { weight: 600, width })
    if (q.wrap !== true) wrapped(words, name, `/${key}/label`, `the head of ${q.id}`)
    const head = headed(s, key, q.kind, words, pad)
    const outer = narrow && made === undefined && people.length > 1 && head.size[0] > 2 * INSET
    const side = outer && i === 0 ? "after" : outer && i === people.length - 1 ? "before" : undefined
    return { i, key, q, head, made, side, bars: [], open: [], x: 0, box: [0, 0, 0, 0] }
  })

  // The tracks: what stands on them, and the rows so far. A head stands over its line but one a message creates.
  const items: Array<Track.Item> = []
  const rows: Array<string> = []
  const first = { on: cols[0]?.key ?? "" }
  let box = (_id: string): S.Box => [0, 0, 0, 0]
  const top = (key: string) => box(`${key}/row`)[1]
  /** Where the last step ends, once all is placed: what an activation starts or ends at. */
  const last = { foot: () => top("heads") + 22 }
  const put = (id: string, x: Track.Span, y: Track.Span, width = 0, height = 0) => {
    items.push({ id, x, y, width, height })
  }
  Array.forEach(cols, ({ head: { size: [w, h] }, key, made, side }) => {
    put(`${key}/line`, { on: key }, { on: "heads" })
    if (made !== undefined) return
    put(key, { on: key, side, gap: side && -INSET }, { on: "heads", side: "before" }, w, h)
    if (side) put(`${key}/inset`, { on: key, side: side === "after" ? "before" : "after" }, { on: "heads" }, INSET)
  })
  put("heads/row", first, { on: "heads", side: "after" }, 0, 22)

  const bottom = () => box("end")[1] - 6
  const mirrored = (c: Column) => model.options?.mirror === true && c.dies === undefined
  return {
    ...{
      s,
      p: pen(s, attempt.look, numbers),
      model,
      wraps,
      numbers,
      roots,
      cols,
      narrow,
      full,
      wrapEm,
      wrapped,
      wordsOf
    },
    /** What draws the steps once the tracks are solved, blocks after what they hold. */
    later: Array.empty<() => void>(),
    bands: Array.empty<() => void>(),
    /** The boxes of words that lifelines and bars are cut round, and the words that run out of a narrow room. */
    cuts: Array.empty<S.Box>(),
    again: new Map<string, number>(),
    /** A message's room before its words and after them, and how its line turns a corner. */
    start: tight ? 12 : START,
    end: tight ? 16 : 28,
    bend: attempt.settings.routes === "orthogonal" || attempt.settings.routes === "straight" ? 0 : 6,
    known: new Map(Array.map(cols, (c) => [c.q.id, c] as const)),
    last,
    put,
    top,
    /** The next row down, `height` tall, with something `width` wide on it. */
    row: (key: string, height: number, x: Track.Span = first, width = 0) => {
      rows.push(key)
      put(`${key}/row`, x, { on: key, side: "after" }, width, height)
      last.foot = () => top(key) + height
    },
    bottom,
    mirrored,
    /** Where the drawing ends: at its lines' feet, or at the heads repeated under them. */
    foot: () => bottom() + Math.max(0, ...Array.map(cols, (c) => (mirrored(c) ? c.box[3] : 0))),
    /** Solves the tracks and places the heads: how wide they are. Narrow, the room left is spread between the lines. */
    solve: () => {
      put("end", first, { on: "end" })
      const y = ["boxes", "heads", ...rows, "end"]
      box = s.solve({ x: Array.map(cols, (c) => c.key), y, gap: { x: gap, y: 0 } }, items, false)
      const taken = Math.max(0, ...Array.map(items, ({ id }) => box(id)[0] + box(id)[2]))
      const spare = narrow && cols.length > 1 ? Math.max(0, room - taken) / (cols.length - 1) : 0
      for (const c of cols) {
        const [left, y, w, h] = box(c.key)
        const line = box(`${c.key}/line`)[0]
        const [x, cy] = s.put(c.key, [line + spare * c.i, y + h / 2])
        c.x = x
        c.box = [left + x - line, cy - h / 2, w, h]
      }
      return taken
    }
  }
}
type Stage = ReturnType<typeof stage>

/** The boxes round participants who stand side by side: room for each on the tracks, and its frame. */
const boxes = ({ cols, foot, later, model, narrow, put, s, top, wrapEm }: Stage) =>
  Array.forEach(K.runs(Array.map(cols, (c) => c.q.box)), ({ at, line, section }) => {
    const found = Array.findFirst(model.boxes ?? [], (b) => b.id === section)
    const lo = cols[at[0] ?? 0]
    const hi = cols[at.at(-1) ?? 0]
    if (Option.isNone(found) || lo === undefined || hi === undefined) return
    const { color, label, wrap } = found.value
    const width = wrap === true ? wrapEm : narrow ? s.room - 24 : Infinity
    const words = s.words(label, "label", { weight: 600, width })
    const l = reach(lo, "before") + BOX_PAD
    const r = reach(hi, "after") + BOX_PAD
    const span = { from: lo.key, to: hi.key, align: "center" as const }
    put(`${line}/left`, { on: lo.key, side: "before" }, { on: "boxes" }, l)
    put(`${line}/right`, { on: hi.key, side: "after" }, { on: "boxes" }, r)
    const over = Math.max(0, words.width + 4 * BOX_PAD - l - r)
    put(`${line}/row`, span, { on: "boxes", side: "after" }, over, words.height + 12)
    later.push(() => {
      const left = lo.box[0]
      const right = hi.box[0] + hi.box[2]
      const wide = Math.max(right - left, words.width) + 2 * BOX_PAD
      const x = (left + right - wide) / 2
      const y = top(line)
      const fill = s.tint(color, "subtle", `/boxes/${section}/color`)
      const paint = { fill, stroke: "border", strokeWidth: s.m.stroke.border }
      const look = { role: "group", radius: s.m.radius.group } as const
      const run = line === `sections/${section}` ? "" : `run${at[0]}`
      s.under.rect(`boxes/${section}`, run, [x, y, wide, foot() + BOX_PAD - y], paint, look)
      s.under.text(`boxes/${section}`, run === "" ? "label" : `${run}#label`, words, [x + wide / 2, y + 8], {
        anchor: "middle"
      })
    })
  })

const begin = (on: Column, by: string, from: () => number) => {
  const bar: Bar = { level: on.open.length, by, from, parts: [] }
  on.open.push(bar)
  on.bars.push(bar)
}

/** What a message ends and starts at its arrow, `at` px under it: the bars it closes and opens, the lines it ends. */
const turns = (t: Stage, { key, q }: Node<Message>, a: Column, b: Column, at: (dy: number) => () => number) => {
  const { activate, deactivate, destroy } = q
  const ended = deactivate === true ? a.open.pop() : undefined
  if (ended !== undefined) ended.to = at(0)
  if (activate === true) begin(b, key, t.last.foot)
  const gone = destroy === "both" ? [a, b] : destroy === undefined ? [] : [destroy === "sender" ? a : b]
  for (const c of gone) c.dies ??= at(12)
}

const message = (t: Stage, node: Node<Message>, a: Column, b: Column): Taken => {
  const { again, cuts, last, model, narrow, numbers, p, put, row, s, start, top, wraps } = t
  const { i, key, q } = node
  const self = a === b
  const words = t.wordsOf(node, q.line === "dotted" ? 400 : 500)
  const [w, h] = b.head.size
  const made = !self && b.made === key
  const over = words.height === 0 ? 8 : words.height + 7
  const down = made ? Math.max(over, h / 2 + 4) : over
  const badge = numbers.get(key)?.width ?? 0
  // The receiver's activations right after it start at its arrival, so its line stops at their bars.
  const after = Array.takeWhile(Array.drop(model.steps, i + 1), (n) => "participant" in n || n.type === "autonumber")
  const starting = Array.countBy(after, (n) => n.type === "activate" && n.participant === q.to)
  const out = a.open.length
  const into = b.open.length + starting + (q.activate === true ? 1 : 0)
  const wide = start + (narrow ? 0 : words.width)
  const under = self ? LOOP[1] + 20 : made ? Math.max(20, h / 2 + 12) : 20
  if (self) {
    const loop = BAR / 2 + into * BAR_STEP + LOOP[0] + 8 + badge / 2
    row(key, down + under, { on: a.key, side: "after" }, narrow ? loop : Math.max(wide + 8, loop))
  } else {
    const span = { from: a.key, to: b.key, align: "start" as const }
    row(key, down + under, span, wide + badge + (made ? w / 2 + 12 : t.end))
  }
  if (made) put(b.key, { on: b.key }, { on: key, side: "after", gap: down - h / 2 }, w, h)
  const at = (dy: number) => () => top(key) + down + dy
  last.foot = at(self ? LOOP[1] : 0)
  turns(t, node, a, b, at)
  /** Where its words sit: from the left lifeline, or as `options.align` asks; narrow, within the room. */
  const place = (): S.At => {
    const align = self ? "left" : model.options?.align ?? "left"
    const l = Math.min(a.x, b.x) + start
    const r = Math.max(a.x, b.x) - start - words.width
    const x = align === "left" ? l : align === "center" ? (l + r) / 2 : r
    const [dx, dy] = s.nudge(key)
    return [(narrow ? D.clamp(x, 0, s.room - words.width) : x) + dx, at(-7 - words.height + dy)()]
  }
  t.later.push(() => {
    const y = at(0)()
    const dir = self || b.x >= a.x ? 1 : -1
    // Where a line meets a lifeline: at it, or at the side of its bar that faces `side`.
    const edge = (x: number, depth: number, side: number) =>
      depth <= 0 ? x : side < 0 ? x - BAR / 2 : x + BAR / 2 + (depth - 1) * BAR_STEP
    const back = self ? 1 : -dir
    const ringA = q.connect === "sender" || q.connect === "both"
    const ringB = q.connect === "receiver" || q.connect === "both"
    const x0 = ringA ? a.x + 4 * dir : edge(a.x, out, dir)
    const x1 = ringB ? b.x + 4 * back : made ? b.x + back * (b.box[2] / 2 + 1) : edge(b.x, into, back)
    const ring = { fill: "canvas", stroke: "edge", strokeWidth: s.m.stroke.edge }
    if (ringA) s.over.circle(key, "from", [a.x, y, 4], ring, { role: "edge" })
    if (ringB) s.over.circle(key, "to", [b.x, self ? y + LOOP[1] : y, 4], ring, { role: "edge" })
    p.number(key, [dir > 0 ? x0 : x0 - badge, y])
    const right = Math.max(x0, x1) + LOOP[0] + badge / 2
    const from: S.At = [x0 + dir * badge, y]
    p.line(node, self ? [from, [right, y], [right, y + LOOP[1]], [x1, y + LOOP[1]]] : [from, [x1, y]], t.bend)
    const [x, ty] = place()
    s.over.text(key, "label", words, [x, ty])
    cuts.push([x, ty, words.width, words.height])
    const left = s.room - Math.min(a.x, b.x) - START
    if (narrow && wraps.size === 0 && words.width > left + 0.5 && left >= 4 * s.m.type.body.size) again.set(key, left)
  })
  return { ...plain(a, b), ends: () => (words.width === 0 ? NONE : [Infinity, place()[0] + words.width + 8]) }
}

const note = (t: Stage, node: Node<Kinded<"note">>, a: Column, b: Column): Taken => {
  const { later, narrow, row, s, top } = t
  const { key, q } = node
  const words = t.wordsOf(node, 400)
  const w = words.width + 24
  const h = words.height + 16
  const [lo, hi] = a.i < b.i ? [a, b] : [b, a]
  const two = lo !== hi
  const side = ({ left: "before", right: "after", over: "center" } as const)[q.side]
  const x: Track.Span = two
    ? { from: lo.key, to: hi.key, align: "stretch" }
    : { on: lo.key, side, gap: q.side === "over" ? 0 : 12 }
  row(key, h + 20, x, narrow ? 0 : two ? Math.max(0, w - 32) : w)
  later.push(() => {
    const l = lo.x - 16
    const r = hi.x + 16
    const wide = two ? Math.max(w, r - l) : w
    const x = two || q.side === "over" ? (l + r - wide) / 2 : q.side === "left" ? l + 4 - w : r - 4
    const [dx, dy] = s.nudge(key)
    const nx = (narrow ? D.clamp(x, 0, s.room - wide) : x) + dx
    const ny = top(key) + 4 + dy
    const card = { fill: "subtle", stroke: "border", strokeWidth: s.m.stroke.border }
    s.over.rect(key, "", [nx, ny, wide, h], card, { role: "note", radius: 4 })
    s.over.text(key, "label", words, [nx + wide / 2, ny + 8], { anchor: "middle" })
  })
  return plain(a, b)
}

const block = (t: Stage, node: Node<Block>, depth: number): Taken => {
  const { bands, cols, cuts, narrow, p, put, row, s, top } = t
  const { id, key, q } = node
  const tags: Array<readonly [key: string, tag: ReturnType<typeof p.tag>]> = []
  /** A block's first row, or a branch's: its tag, 10 px into the band, which starts 6 px up. */
  const opened = (n: Node) => {
    const tag = p.tag(n, t.full - 48)
    tags.push([n.key, tag])
    row(n.key, 18 + tag.height)
    return tag
  }
  if (q.type === "rect") row(key, 8)
  else t.wrapped(opened(node).words, q.label, `/${key}/label`, `the label of ${id}`)
  const within = Array.map(node.inside, (n) => {
    if (n.q.type !== "else" && n.q.type !== "and" && n.q.type !== "option") return visit(t, n, depth + 1)
    opened(n)
    return plain()
  })
  row(`${key}/end`, 14)
  const inside = Array.flatMap(within, (n) => n.on)
  const on = inside.length === 0 ? cols : inside
  if (!Array.isReadonlyArrayNonEmpty(on)) {
    s.say("omitted", `/${key}`, `${id} frames no participant; it is not drawn`)
    return plain()
  }
  const lo = Array.min(on, leftFirst)
  const hi = Array.max(on, leftFirst)
  const pad = Math.max(24, ...Array.map(within, (n) => (n.pad > 0 ? n.pad + 10 : 0)))
  const need = Math.max(0, ...Array.map(tags, ([, tag]) => tag.width + 2 * START))
  const wide = narrow ? 0 : Math.max(0, need - 2 * pad)
  put(`${key}/across`, { from: lo.key, to: hi.key }, { on: key }, wide)
  put(`${key}/left`, { on: lo.key, side: "before" }, { on: key }, pad)
  put(`${key}/right`, { on: hi.key, side: "after" }, { on: key }, pad)
  // Past its outer lifelines, over its messages' words and the blocks inside; narrow, within the room.
  const ends = (): Span => {
    const from = lo.x - (lo === hi ? wide / 2 : 0)
    const past = Array.map(within, (n) => n.ends())
    const x0 = Math.min(from - pad, ...Array.map(past, ([x]) => x - 10))
    const right = Math.max(hi.x, from + wide) + pad
    const x1 = Math.max(right, narrow ? from - pad + need : 0, ...Array.map(past, ([, x]) => x))
    return narrow ? [Math.max(4 * depth, x0), Math.min(s.room - 4 * depth, x1)] : [x0, x1]
  }
  bands.push(() => {
    const [x0, x1] = ends()
    const y = top(key) - 6
    p.band(node, depth, [x0, y, x1 - x0, top(`${key}/end`) - 6 - y])
    for (const [k, tag] of tags) {
      if (k !== key) p.branch(k, [x0, x1], top(k) - 6)
      cuts.push(tag.draw([x0 + START, top(k) + 4]))
    }
  })
  return { on: inside, pad, ends: () => [ends()[0], ends()[1] + 10] }
}

/** Puts a step on the tracks and says what it takes; one that names nobody there is left out, and said. */
const visit = (t: Stage, node: Node, depth: number): Taken => {
  const { known, last, s } = t
  const { id, key, q } = node
  const omit = (why: string) => s.say("omitted", Part.pointer(["steps", id]), why)
  const lost = Array.findFirst(refs(q), ([, name]) => !known.has(name))
  if (Option.isSome(lost)) {
    const [field, name] = lost.value
    const message = `the ${q.type} ${id} names no participant ${name}; it is not drawn`
    s.say("dangling-ref", Part.pointer(["steps", id, field]), message)
    return plain()
  }
  if (isBlock(q)) return block(t, { ...node, q }, depth)
  const [a, b = a] = Array.map(refs(q), ([, name]) => known.get(name))
  if (a === undefined || b === undefined) {
    if (q.type !== "autonumber") omit(`the ${q.type} ${id} is in no block; it is not drawn`)
    return plain()
  }
  if (q.type === "message") return message(t, { ...node, q }, a, b)
  if (q.type === "note") return note(t, { ...node, q }, a, b)
  if (q.type === "activate") begin(a, key, last.foot)
  else if (q.type === "deactivate") {
    const bar = a.open.pop()
    if (bar === undefined) omit(`the deactivate step ${id} ends no activation of ${q.participant}; it draws nothing`)
    else {
      bar.to = last.foot
      bar.parts.push(key)
    }
  }
  return plain(a)
}

/** The lanes, wide or narrow. `wraps` has the words a first narrow draw found to run out of the room, and theirs. */
const lanes = (
  model: Sequence,
  attempt: Diagram.DrawAttempt,
  wraps: ReadonlyMap<string, number> = new Map()
): Drawn => {
  const t = stage(model, attempt, wraps)
  const { again, bands, bottom, cols, cuts, later, mirrored, roots, s } = t
  const { stroke } = s.m
  boxes(t)
  Array.forEach(roots, (node) => visit(t, node, 0))
  const taken = t.solve()
  Array.forEach([...later, ...Array.reverse(bands)], (draw) => draw())

  /** Where words cross something from `x0` to `x1`, down. */
  const across = (x0: number, x1: number) =>
    Array.flatMap(cuts, ([x, y, w, h]) => (x - 1 < x1 && x + w + 1 > x0 && h > 0 ? [[y, y + h] as const] : []))
  Array.forEach(cols, (c) => {
    const { box: [left, y, w, h], dies, head, key, x } = c
    const last = Math.min(bottom(), dies?.() ?? Infinity)
    const runs = Array.map(K.pieces(y + h, last, across(x, x)), ([a, b]) => D.poly([x, a, x, b]))
    s.paths(key, "line", runs, { stroke: "border", strokeWidth: stroke.edge }, { role: "lane" })
    const cross = [D.poly([x - 6, last - 6, x + 6, last + 6]), D.poly([x + 6, last - 6, x - 6, last + 6])]
    if (dies) s.over.paths(key, "end", cross, { stroke: "strong", strokeWidth: stroke.emphasis }, { role: "lane" })
    head.draw([left, y, w, h])
    if (mirrored(c)) head.draw([left, bottom(), w, h], "foot#")
    const rects = Array.flatMap(c.bars, ({ by, from, level, parts, to }) => {
      const left = x - BAR / 2 + level * BAR_STEP
      const y = from()
      const cut = K.pieces(y, Math.max(y + 14, to?.() ?? last), across(left, left + BAR))
      return Array.map(cut, ([a, b]) => ({ of: { part: by, id: key, parts }, at: [left, a, BAR, b - a] as const }))
    })
    const paint = { fill: "muted", stroke: "border", strokeWidth: stroke.border }
    Array.forEach(
      rects,
      ({ at, of }, n) => s.rect(of, `bar${n === 0 ? "" : n + 1}`, at, paint, { role: "lane", radius: 2 })
    )
  })
  return again.size > 0
    ? lanes(model, attempt, again)
    : s.done(describe(model), { gap: 16, least: t.narrow ? Math.max(s.room, taken) : 0 })
}

/** One message per row: who sends to whom over its words, notes as cards, blocks as indented bands. */
const list = (model: Sequence, attempt: Diagram.DrawAttempt): Drawn => {
  const s = S.sheet("sequence", model, attempt, { honors: "it is a list", engines: ["list", "lanes"], collections })
  const { m } = s
  const room = s.room < Infinity ? s.room : 528
  const people = peopleOf(s, model)
  const { numbers, roots } = stepsOf(s, model, people)
  const p = pen(s, attempt.look, numbers)
  const paper = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  const small = (text: string, width: number) => s.words(text, "caption", { width: Math.max(40, width), fill: "text2" })
  const name = nameIn(people)
  const bands: Array<() => void> = []

  // Who takes part: chips that wrap like words, a box's label before its chips.
  const flow = D.flowWrap(0, 0, room, 8, 8)
  Array.forEach(people, ({ box, id, label = id }, i) => {
    const b = Option.getOrUndefined(Array.findFirst(model.boxes ?? [], (b) => b.id === box))
    if (b?.label && people[i - 1]?.box !== box) {
      const words = small(b.label, room)
      const [x, y] = flow.place(words.width, 28)
      const again = Array.some(Array.take(people, i), (p) => p.box === box)
      s.text(`boxes/${b.id}`, again ? `run${i}#label` : "label", words, [x, y + (28 - words.height) / 2])
    }
    const card = s.card([["label", s.words(label, "label", { weight: 600, width: room - 20 })]], [10, 4])
    const of = { part: `participants/${id}`, parts: b === undefined ? [] : [`boxes/${b.id}`] }
    card.draw(of, [...flow.place(card.width, card.height), card.width, card.height], paper, { radius: m.radius.node })
  })
  let y = flow.bottom() + 20
  /** The next `height` down, and `gap` after it. */
  const next = (height: number, gap: number) => {
    y += height + gap
    return y - height - gap
  }

  /** What a message starts or ends, after whom it goes to. */
  const doings = ({ activate, create, deactivate, destroy, from, to }: Message) => {
    const both = `${name(from)} and ${name(to)}`
    const also = [
      create === true ? `creates ${name(to)}` : "",
      activate === true ? `activates ${name(to)}` : "",
      deactivate === true ? `deactivates ${name(from)}` : "",
      destroy === undefined ? "" : `destroys ${destroy === "both" ? both : name(destroy === "sender" ? from : to)}`
    ]
    const said = Array.join(Array.filter(also, String.isNonEmpty), ", ")
    return `${from === to ? "itself" : name(to)}${said === "" ? "" : ` · ${said}`}`
  }
  /** One message: its number, who sends, a short arrow, to whom (and what it starts or ends), then its words. */
  const message = (node: Node<Message>, [left, wide]: Span) => {
    const { key, q } = node
    const badge = numbers.get(key)
    const from = small(name(q.from), wide)
    const self = q.from === q.to
    const cy = y + 10
    const x = left + (badge === undefined ? 0 : badge.width + 6)
    const a = x + from.width + 6
    const z = a + (self ? 20 : 28)
    const to = small(doings(q), Math.max(60, left + wide - z - 6))
    p.number(key, [left, cy])
    s.text(key, "sender", from, [x, y + 2])
    p.line(node, self ? [[a, cy - 4], [z, cy - 4], [z, cy + 4], [a, cy + 4]] : [[a, cy], [z, cy]], 4)
    s.text(key, "receiver", to, [z + 6, y + 2])
    next(Math.max(PILL, to.height + 4), 2)
    const words = s.words(q.text, "body", { weight: q.line === "dotted" ? 400 : 500, width: wide })
    s.text(key, "label", words, [left, next(words.height, 14)])
  }
  const note = ({ key, q }: Node<Kinded<"note">>, [left, wide]: Span) => {
    const over = `Note over ${name(q.at)}${q.and === undefined ? "" : `, ${name(q.and)}`}`
    const card = s.card([
      ["caption", small(q.side === "over" ? over : `Note ${q.side} of ${name(q.at)}`, wide - 24)],
      ["label", s.words(q.text, "body", { width: wide - 24 })]
    ], [12, 8])
    const box = [left, next(card.height, 14), wide, card.height] as const
    card.draw(key, box, { ...paper, fill: "subtle" }, { role: "note", radius: 4 })
  }
  const rowsOf = (nodes: ReadonlyArray<Node>, depth: number, around: number): void =>
    Array.forEach(nodes, (node) => {
      const { id, key, q } = node
      const at: Span = [12 * depth, room - 24 * depth]
      if (q.type === "message") return message({ ...node, q }, at)
      if (q.type === "note") return note({ ...node, q }, at)
      if ("participant" in q) {
        const words = small(`${q.type} ${name(q.participant)}`, at[1])
        return s.text(key, "label", words, [at[0], next(words.height, 10)])
      }
      if (q.type === "autonumber") return
      if (isBlock(q)) {
        const top = y
        if (q.type === "rect") next(0, 12)
        else {
          const tag = p.tag(node, at[1] - 54)
          tag.draw([at[0] + 12, next(10 + tag.height, 14) + 10])
        }
        rowsOf(node.inside, depth + 1, at[1])
        const box = [at[0], top, at[1], next(-8, 20) - 8 - top] as const
        return void bands.push(() => p.band({ ...node, q }, depth, box))
      }
      if (depth === 0) {
        return s.say("omitted", Part.pointer(["steps", id]), `the ${q.type} ${id} is in no block; it is not drawn`)
      }
      const tag = p.tag(node, around - 54)
      const top = next(4 + tag.height, 14) - 6
      p.branch(key, [at[0] - 12, at[0] - 12 + around], top)
      tag.draw([at[0], top + 10])
    })
  rowsOf(roots, 0, room)
  Array.forEach(Array.reverse(bands), (draw) => draw())

  if (Array.some(model.steps, (q) => q.type === "message" && q.connect !== undefined)) {
    s.say("omitted", "/steps", "the list form does not draw where a message meets the outside (central connections)")
  }
  if (model.options?.mirror === true) {
    s.say("omitted", "/options/mirror", "the list form does not repeat the heads at the foot")
  }
  return s.done(describe(model), { gap: 16, least: room })
}

export const drawing: Diagram.Drawing<Sequence> = (model, attempt) =>
  attempt.settings.engine === "list" ? list(model, attempt) : lanes(model, attempt)

/** Wide, then narrow, then the list; the narrow form and the list have nothing to tighten. */
export const forms: ReadonlyArray<Fit.Form<Sequence>> = [
  { name: "wide", settings: () => ({ engine: "lanes", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ engine: "lanes", edgeLabels: "beside" }), tight: false },
  { name: "list", settings: () => ({ engine: "list" }), tight: false }
]

/** None: sequence lays out on tracks; `layout.engine` picks `lanes` or `list`. */
export const engines: ReadonlyArray<Layout.Engine> = []

export const drawable: Diagram.Drawable<Sequence> = { name: "sequence", describe, drawing, forms, engines }
