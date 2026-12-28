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
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import { lanes } from "./lanes.ts"
import { list } from "./list.ts"
import type { Sequence } from "./model.ts"
import { isBlock, type Message, nameIn } from "./steps.ts"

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
