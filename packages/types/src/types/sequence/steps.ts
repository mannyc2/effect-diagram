/**
 * What a sequence's two drawings share: its steps, each in its block, the marks they are drawn with, and the heads of
 * its participants.
 */
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { type blockKinds, BLOCKS, STEPS } from "./kinds.ts"
import type { Sequence } from "./model.ts"

type Step = Sequence["steps"][number]
export type Kinded<T extends string> = Extract<Step, { readonly type: T }>
export type Message = Kinded<"message">
export type Block = Kinded<(typeof blockKinds)[number]>
export type Participant = Sequence["participants"][number]
export type Span = readonly [from: number, to: number]

/** A step, its id and its part's key, and the steps in it when it is a block. */
export interface Node<Q extends Step = Step> {
  readonly q: Q
  readonly i: number
  readonly id: string
  readonly key: string
  readonly inside: Array<Node>
}

// Sizes in px: a figure's height, a drum's bow, a stack's step, and a pill's height.
const FIGURE = 38
const BOW = 7
const STACK = 5
export const PILL = 20

export const collections = [{ key: "participants", id: "id" }, { key: "boxes", id: "id" }, STEPS]

export const isBlock = (q: Step): q is Block => BLOCKS.has(q.type)

/** The participants a step names, by field. */
export const refs = (q: Step): ReadonlyArray<readonly [field: string, id: string]> => {
  if (q.type === "message") return [["from", q.from], ["to", q.to]]
  if (q.type === "note") return q.and === undefined ? [["at", q.at]] : [["at", q.at], ["and", q.and]]
  return "participant" in q ? [["participant", q.participant]] : []
}

/** What a participant is called: its label, else its id. */
export const nameIn = (people: ReadonlyArray<Participant>) => (id: string): string =>
  Option.getOrUndefined(Array.findFirst(people, (p) => p.id === id))?.label ?? id

/** The participants drawn; those left out, those in no box there is, and boxes nobody stands in are said. */
export const peopleOf = (s: S.Sheet, { boxes = [], options, participants, steps }: Sequence) => {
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
export const stepsOf = (s: S.Sheet, { options, steps }: Sequence, people: ReadonlyArray<Participant>) => {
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
export const pen = (s: S.Sheet, { markers, light }: Look.Look, numbers: ReturnType<typeof stepsOf>["numbers"]) => {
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
        Array.forEach(Geometry.parsePath(head[0]), (sub, n) => {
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
          const at = [x + pill + 8, y] as const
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
      // In the author's colour, it is still a tint of the band's.
      const made = q.type === "rect" ? { made: { of: "accentTint" } } : {}
      s.under.rect(key, "", box, paint, { role: "group", radius: 10, ...made })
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

/** What a card's kind adds to its width and height. */
const MORE: { readonly [K in string]?: S.At } = {
  database: [0, 2 * BOW],
  queue: [2 * BOW, 0],
  collections: [STACK, STACK]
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
export const headed = (s: S.Sheet, key: string, kind: Participant["kind"], words: S.Words, pad: number) => {
  const { radius, stroke } = s.m
  const w = Math.max(48, words.width + 2 * pad)
  const h = words.height + PILL
  const figure = FIGURES[kind ?? ""]
  const [more, taller] = MORE[kind ?? ""] ?? [0, 0]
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
