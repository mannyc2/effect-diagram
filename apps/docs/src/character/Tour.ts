/**
 * A tour's steps (r10 §5) as the character's facts (DESIGN-3 §5), in chapters: an edit ends one, and what follows
 * plays on the page as the edit leaves it. Each fact's id is its step's index, so its moments name the step. And what
 * the facts do to the page at their moments, which stays the app's: a pressed part's class and action, a traced
 * edge's pulse, a drawing building and each of its parts shown; the box a step shows, which the page scrolls to; the
 * mode a step puts the character in.
 */
import type * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { Step } from "./Script.ts"
import { Fact } from "./State.ts"

type Order = Readonly<Record<string, ReadonlyArray<string>>>

/** A drawn block built: its parts in reading order, within its budget. */
export const drew = (block: string, order: Order, id: string, budget = 8000): Fact => ({
  _tag: "Drew",
  block,
  parts: Array.map(order[block] ?? [], (p) => `${block}#${p}`),
  budget: Number.clamp(budget, { minimum: 1000, maximum: 8000 }),
  id
})

/** The facts a step names. */
const factsOf = (step: Step, i: number, order: Order): ReadonlyArray<Fact> => {
  const id = `${i}`
  const these = (...f: ReadonlyArray<Fact>): ReadonlyArray<Fact> => f
  const held = (f: Fact, ms = 900): ReadonlyArray<Fact> => [f, { _tag: "Waited", ms, id }]
  return Step.match(step, {
    go: (s) => these({ _tag: "Arrived", on: s.to, ...(s.by === undefined ? {} : { by: s.by }), id }),
    trace: (s) => these({ _tag: "Traced", part: s.path, id }),
    look: (s) => these({ _tag: "Posed", name: "look", ...(s.at === "reader" ? {} : { toward: s.at }), id }),
    point: (s) => held({ _tag: "Hovered", part: s.at, id }, s.hold),
    press: (s) => these({ _tag: "Pressed", part: s.at, id }),
    drag: (s) => these({ _tag: "Held", part: s.part, id }, { _tag: "Dropped", part: s.part, into: s.into, id }),
    become: (s) => held({ _tag: "Became", part: s.mark, id }, s.hold),
    split: (s) => these({ _tag: "Split", parts: s.to, id }),
    merge: (s) => these({ _tag: "Merged", ...(s.at === undefined ? {} : { on: s.at }), id }),
    say: (s) => these({ _tag: "Said", text: s.text, ...(s.mood === undefined ? {} : { mood: s.mood }), id }),
    pose: (s) => these({ _tag: "Posed", name: s.name, id }),
    draw: (s) => [drew(s.block, order, id)],
    edit: (s) => these({ _tag: "Edited", edit: s.edit, id }),
    wait: (s) => these({ _tag: "Waited", ms: s.ms, id }),
    react: (s) => these({ _tag: "Reacted", kind: s.kind, id })
  })
}

/** Whether a step plays an edit. */
const isEdit = /*#__PURE__*/ Step.isAnyOf(["edit"])
/** Whether a fact traces a path: it lights the path as it goes. */
const isTraced = /*#__PURE__*/ Fact.isAnyOf(["Traced"])
/** Whether a fact builds a drawn block. */
const isDrew = /*#__PURE__*/ Fact.isAnyOf(["Drew"])
/** Whether a fact splits the character into pieces, each to a part. */
const isSplit = /*#__PURE__*/ Fact.isAnyOf(["Split"])
/** Whether a fact is a line said. */
const isSaid = /*#__PURE__*/ Fact.isAnyOf(["Said"])
/** Whether a fact is a reaction: a cheer, a shrug, a nod or a bonk. */
const isReacted = /*#__PURE__*/ Fact.isAnyOf(["Reacted"])
/** Whether a contact is a press. */
const isPressed = /*#__PURE__*/ Script.ContactFact.isAnyOf(["Pressed"])

/** A run of facts, ended by an edit (which lands at its `apply` moment) or by the tour's end. */
export interface Chapter {
  readonly facts: ReadonlyArray<Fact>
  readonly edit?: { readonly edit: string; readonly show: "draw" | "swap" } | undefined
}

/** A tour's steps as chapters of facts. */
export const chaptersOf = (steps: ReadonlyArray<Step>, order: Order): ReadonlyArray<Chapter> => {
  const out: Array<Chapter> = []
  let facts: Array<Fact> = []
  Array.forEach(steps, (s, i) => {
    facts.push(...factsOf(s, i, order))
    if (!isEdit(s)) return
    out.push({ facts, edit: { edit: s.edit, show: s.show ?? "draw" } })
    facts = []
  })
  return facts.length === 0 && out.length > 0 ? out : [...out, { facts }]
}

/**
 * What plays once an edit lands: the blocks it added built first when it shows them, each within its share of the
 * time, then the chapter that follows; a shrug when it was refused.
 */
export const after = (
  ok: boolean,
  edit: NonNullable<Chapter["edit"]>,
  added: ReadonlyArray<string>,
  next: ReadonlyArray<Fact>,
  order: Order
): ReadonlyArray<Fact> =>
  ok
    ? [
      ...(edit.show === "draw" ? Array.map(added, (b) => drew(b, order, `draw:${b}`, 7600 / added.length)) : []),
      ...next
    ]
    : [{ _tag: "Reacted", kind: "shrug", id: "shrug" }]

/** What a fact does to the page: one class on an anchor's elements (the CSS animates it), and a control's action. */
export interface Touch {
  readonly anchor: string
  readonly cls: "ch-pressed" | "ch-pulse" | "ch-building" | "ch-shown"
  readonly action?: string | undefined
}

/** A press: the part pressed (pulsed in reduced motion), and a control's own action. */
export const pressed = (anchor: string, reduced: boolean): Touch => ({
  anchor,
  cls: reduced ? "ch-pulse" : "ch-pressed",
  ...(String.startsWith(anchor, "ui:") ? { action: String.slice(anchor, 3) } : {})
})

/** What a fact does to the page at a moment of its move, by the moment's name: a trace's pulse, a build's parts. */
export const touchOf = (fact: Fact, moment: string): Touch | undefined =>
  isTraced(fact) && moment === "lit"
    ? { anchor: fact.part, cls: "ch-pulse" }
    : !isDrew(fact)
    ? undefined
    : moment === "leave"
    ? { anchor: fact.block, cls: "ch-building" }
    : String.startsWith(moment, "shown ")
    ? { anchor: String.slice(moment, 6), cls: "ch-shown" }
    : undefined

/** What a contact does to the page: a press. */
export const contactTouch = (c: Script.Contact, reduced: boolean): Touch | undefined =>
  isPressed(c.fact) ? pressed(c.fact.part, reduced) : undefined

/** A touch at its time, in ms. */
export interface Timed {
  readonly at: number
  readonly touch: Touch
}

/** A planned line's touches in order of time: its presses and its moments'. */
export const touches = (
  line: { readonly moments: ReadonlyArray<Script.Moment>; readonly contacts: ReadonlyArray<Script.Contact> },
  facts: ReadonlyArray<Fact>,
  reduced: boolean
): ReadonlyArray<Timed> => {
  const timed = (time: Duration.Duration, touch: Touch | undefined): ReadonlyArray<Timed> =>
    touch === undefined ? [] : [{ at: Duration.toMillis(time), touch }]
  return Array.sort(
    [
      ...Array.flatMap(line.contacts, (c) => timed(c.time, contactTouch(c, reduced))),
      ...Array.flatMap(line.moments, (m) => {
        const fact = facts[m.fact]
        return timed(m.time, fact === undefined ? undefined : touchOf(fact, m.name))
      })
    ],
    Order.mapInput(Number.Order, (t: Timed) => t.at)
  )
}

/** The parts a fact goes to. */
const partsOf = (f: Fact): ReadonlyArray<string> =>
  isDrew(f)
    ? [f.block]
    : isSplit(f)
    ? f.parts
    : "part" in f
    ? [f.part]
    : "on" in f && f.on !== undefined
    ? [f.on]
    : []

/** The box a fact shows, which the page scrolls to when it is off screen. */
export const focusOf = (f: Fact, snapshot: Page.Snapshot): Page.Box | undefined => {
  const boxes = Array.flatMap(
    partsOf(f),
    (p) => Option.toArray(Option.map(HashMap.get(snapshot.parts, p), (s) => s.box))
  )
  return boxes.length === 0
    ? undefined
    : Scene.bounds(Array.map(boxes, (b, i) => ({ _tag: "Rect", id: `${i}`, role: "decoration", ...b })))
}

/** The kind of step a fact plays, as the character's modes read it. */
export const kindOf = (f: Fact): Step["_tag"] => (isSaid(f) ? "say" : isReacted(f) ? "react" : "go")
