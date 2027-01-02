/** Sequence as a list, for a room too narrow for lanes. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Sequence } from "./model.ts"
import {
  type Block,
  collections,
  isBlock,
  type Kinded,
  type Message,
  nameIn,
  type Node,
  pen,
  peopleOf,
  PILL,
  type Span,
  stepsOf
} from "./steps.ts"

/** What the list is drawn on: the sheet and its pen, what participants are called, and how far down it has come. */
const pageOf = (model: Sequence, attempt: Diagram.DrawAttempt) => {
  const s = S.sheet("sequence", model, attempt, {
    honors: "it is a list",
    engines: ["list", "lanes"],
    takes: ["spacing", "routes", "edgeLabels"],
    collections
  })
  const people = peopleOf(s, model)
  const { numbers, roots } = stepsOf(s, model, people)
  const p = pen(s, attempt.look, numbers)
  const room = s.room < Infinity ? s.room : 528
  const paper = { fill: "surface", stroke: "border", strokeWidth: s.m.stroke.border }
  /** What draws the blocks' bands, once what they hold is placed. */
  const bands: Array<() => void> = []
  return { s, model, people, numbers, roots, p, room, paper, bands, name: nameIn(people), y: 0 }
}
type Page = ReturnType<typeof pageOf>

const small = ({ s }: Page, text: string, width: number) =>
  s.words(text, "caption", { width: Math.max(40, width), fill: "text2" })
/** The next `height` down, and `gap` after it. */
const next = (page: Page, height: number, gap: number) => {
  const { y } = page
  page.y += height + gap
  return y
}

/** Who takes part, over the list: chips that wrap like words, a box's label before its chips. */
const chips = (page: Page) => {
  const { model, paper, people, room, s } = page
  const flow = D.flowWrap(0, 0, room, 8, 8)
  Array.forEach(people, ({ box, id, label = id }, i) => {
    const b = Option.getOrUndefined(Array.findFirst(model.boxes ?? [], (b) => b.id === box))
    if (b?.label && people[i - 1]?.box !== box) {
      const words = small(page, b.label, room)
      const [x, y] = flow.place(words.width, 28)
      const again = Array.some(Array.take(people, i), (p) => p.box === box)
      s.text(`boxes/${b.id}`, again ? `run${i}#label` : "label", words, [x, y + (28 - words.height) / 2])
    }
    const card = s.card([["label", s.words(label, "label", { weight: 600, width: room - 20 })]], [10, 4])
    const of = { part: `participants/${id}`, parts: b === undefined ? [] : [`boxes/${b.id}`] }
    card.draw(of, [...flow.place(card.width, card.height), card.width, card.height], paper, {
      radius: s.m.radius.node
    })
  })
  page.y = flow.bottom() + 20
}

/** Whom a message goes to, and what it starts or ends. */
const doings = ({ name }: Page, { activate, create, deactivate, destroy, from, to }: Message) => {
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
const drawMessage = (page: Page, node: Node<Message>, [left, wide]: Span) => {
  const { name, numbers, p, s, y } = page
  const { key, q } = node
  const badge = numbers.get(key)
  const from = small(page, name(q.from), wide)
  const self = q.from === q.to
  const cy = y + 10
  const x = left + (badge === undefined ? 0 : badge.width + 6)
  const a = x + from.width + 6
  const z = a + (self ? 20 : 28)
  const to = small(page, doings(page, q), Math.max(60, left + wide - z - 6))
  p.number(key, [left, cy])
  s.text(key, "sender", from, [x, y + 2])
  p.line(node, self ? [[a, cy - 4], [z, cy - 4], [z, cy + 4], [a, cy + 4]] : [[a, cy], [z, cy]], 4)
  s.text(key, "receiver", to, [z + 6, y + 2])
  next(page, Math.max(PILL, to.height + 4), 2)
  const words = s.words(q.text, "body", { weight: q.line === "dotted" ? 400 : 500, width: wide })
  s.text(key, "label", words, [left, next(page, words.height, 14)])
}

const drawNote = (page: Page, { key, q }: Node<Kinded<"note">>, [left, wide]: Span) => {
  const { name, paper, s } = page
  const over = `Note over ${name(q.at)}${q.and === undefined ? "" : `, ${name(q.and)}`}`
  const card = s.card([
    ["caption", small(page, q.side === "over" ? over : `Note ${q.side} of ${name(q.at)}`, wide - 24)],
    ["label", s.words(q.text, "body", { width: wide - 24 })]
  ], [12, 8])
  const box = [left, next(page, card.height, 14), wide, card.height] as const
  card.draw(key, box, { ...paper, fill: "subtle" }, { role: "note", radius: 4 })
}

/** A block: its tag, its steps further in, and a band behind them. */
const drawBlock = (page: Page, node: Node<Block>, [left, wide]: Span, depth: number) => {
  const { bands, p, y: top } = page
  if (node.q.type === "rect") next(page, 0, 12)
  else {
    const tag = p.tag(node, wide - 54)
    tag.draw([left + 12, next(page, 10 + tag.height, 14) + 10])
  }
  drawSteps(page, node.inside, depth + 1, wide)
  const box = [left, top, wide, next(page, -8, 20) - 8 - top] as const
  bands.push(() => p.band(node, depth, box))
}

/** A branch of a block `around` wide: the line across it, and the branch's tag. */
const drawBranch = (page: Page, node: Node, left: number, around: number) => {
  const tag = page.p.tag(node, around - 54)
  const top = next(page, 4 + tag.height, 14) - 6
  page.p.branch(node.key, [left - 12, left - 12 + around], top)
  tag.draw([left, top + 10])
}

const drawSteps = (page: Page, nodes: ReadonlyArray<Node>, depth: number, around: number): void =>
  Array.forEach(nodes, (node) => {
    const { name, room, s } = page
    const { id, key, q } = node
    const at: Span = [12 * depth, room - 24 * depth]
    if (q.type === "message") return drawMessage(page, { ...node, q }, at)
    if (q.type === "note") return drawNote(page, { ...node, q }, at)
    if ("participant" in q) {
      const words = small(page, `${q.type} ${name(q.participant)}`, at[1])
      return s.text(key, "label", words, [at[0], next(page, words.height, 10)])
    }
    if (q.type === "autonumber") return
    if (isBlock(q)) return drawBlock(page, { ...node, q }, at, depth)
    if (depth > 0) return drawBranch(page, node, at[0], around)
    s.say("omitted", Part.pointer(["steps", id]), `the ${q.type} ${id} is in no block; it is not drawn`)
  })

/** One message per row: who sends to whom over its words, notes as cards, blocks as indented bands. */
export const list = (model: Sequence, attempt: Diagram.DrawAttempt): Effect.Effect<Scene.Scene> => {
  const page = pageOf(model, attempt)
  const { bands, room, roots, s } = page
  chips(page)
  drawSteps(page, roots, 0, room)
  Array.forEach(Array.reverse(bands), (draw) => draw())

  if (Array.some(model.steps, (q) => q.type === "message" && q.connect !== undefined)) {
    s.say("omitted", "/steps", "the list form does not draw where a message meets the outside (central connections)")
  }
  if (model.options?.mirror === true) {
    s.say("omitted", "/options/mirror", "the list form does not repeat the heads at the foot")
  }
  return s.done({ gap: 16, least: room })
}
