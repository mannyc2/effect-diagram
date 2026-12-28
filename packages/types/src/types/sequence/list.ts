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

/** One message per row: who sends to whom over its words, notes as cards, blocks as indented bands. */
export const list = (model: Sequence, attempt: Diagram.DrawAttempt): Effect.Effect<Scene.Scene> => {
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
  return s.done({ gap: 16, least: room })
}
