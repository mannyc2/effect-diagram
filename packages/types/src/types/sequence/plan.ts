/**
 * Sequence, the plan: what the layout gives the paint (columns, messages, notes, frames, bars and boxes, in scene
 * px), the sizes and type scale both use, and how steps are keyed and walked. Plain; type-only model imports.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { fontOf } from "@effect-diagram/core/kit/Draw"
import type { Measured } from "@effect-diagram/core/kit/Order"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Track from "@effect-diagram/layout/Track"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { BLOCKS } from "./kinds.ts"
import type { Sequence, Step } from "./model.ts"

export type Kinded<T extends string> = Extract<Step, { readonly type: T }>
export type Participant = Sequence["participants"][number]
export type Message = Kinded<"message">
export type Note = Kinded<"note">
export type Block = Kinded<"loop" | "alt" | "opt" | "par" | "critical" | "break" | "rect">
export type Branch = Kinded<"else" | "and" | "option">
export type Kind = NonNullable<Participant["kind"]>
export type Mode = "wide" | "narrow"
export type Ref = { readonly item: string; readonly dy: number }
export type At = { x: number; y: number; w: number; h: number }
export type BoxAt = (id: string) => Track.Solved["boxes"] extends ReadonlyMap<string, infer B> ? B | undefined : never

export { BLOCKS, STEPS } from "./kinds.ts"
/** Whether a step is a block: narrowing on `type` cannot tell, as a branch's and an activation's are unions too. */
export const isBlock = (s: Step): s is Block => BLOCKS.has(s.type)

/** Walks steps with an open block stack, popping blocks whose id differs from `s.in` and closing the rest at end. */
export const walkSteps = <F extends { readonly step: Block }>(
  steps: ReadonlyArray<Step>,
  keys: ReadonlyArray<string>,
  open: Array<F>,
  close: (f: F) => void,
  visit: (s: Step, i: number, key: string) => void
) => {
  const pop = () => {
    const f = open.pop()
    if (f !== undefined) close(f)
  }
  for (const [i, s] of steps.entries()) {
    while (open.length > 0 && open.at(-1)?.step.id !== s.in) pop()
    visit(s, i, `steps/${keys[i]}`)
  }
  while (open.length > 0) pop()
}

// Sizes in px, on the look's 4 px grid where they can be (r11's sequence mock). A block's or branch's first row
// (`OPEN`) runs past its tag and label: the frame starts 6 px up, the tag 10 px into it.
export const HEAD_PAD = 16
export const HEAD_BLOCK = 10
export const AFTER_HEADS = 22
export const LABEL_GAP = 7
export const ROW_GAP = 20
export const NO_LABEL = 8
export const START = 16
export const END = 28
export const BAR_STEP = 4
export const BAR_MIN = 14
export const NOTE_INLINE = 12
export const NOTE_GAP = 12
export const NOTE_OVER = 16
export const FRAME_PAD = 24
export const FRAME_NEST = 10
export const FRAME_TOP = 6
export const CLOSE_H = 14
export const OPEN = 18
export const BOX_PAD = 12
export const INSET = 22
export const CROSS_DROP = 12
export const GLYPH = 34
export const GLYPH_GAP = 4
export const STACK = 5
export const CAP = 7
export const SELF_W = 32
export const SELF_H = 20
export const BAR = 10
export const NOTE_PAD = 8
export const TAG_H = 20
export const TAG_PAD = 7
export const BADGE_H = 20
export const CENTRAL_R = 4

/** The type scale as sequence uses it (r11): heads 600, requests 500, replies 400, tags and numbers 12 px. */
export const fontsOf = (m: Look.Metrics) => ({
  head: fontOf(m, "label", { weight: 600 }),
  request: fontOf(m, "body", { weight: 500 }),
  reply: fontOf(m, "body", { weight: 400 }),
  note: fontOf(m, "body", { weight: 400 }),
  tag: fontOf(m, "caption", { weight: 600 }),
  frame: fontOf(m, "label", { weight: 500 }),
  number: fontOf(m, "caption", { weight: 600 }),
  title: fontOf(m, "title", { weight: 600 }),
  caption: fontOf(m, "caption", { weight: 500 })
})
export type Fonts = ReturnType<typeof fontsOf>

/** A column: its head (`w` and `h` its words' and figure's size, or a Size rule's; `left` its left edge), lifeline. */
export type Col =
  & { id: string; key: string; element: Participant; kind: Kind; label: Measured; box: string | undefined; w: number }
  & { h: number; x: number; left: number; top: number; lifeStart: number; lifeEnd: number }
  & { created: string | undefined; destroyed: string | undefined }

/**
 * A message: `numberedBy` is the autonumber step its digits come from (none under `options.numbered`); `crosses`,
 * that its words cross a lifeline or a bar, drawn in pieces around them.
 */
export type MessagePlan =
  & { key: string; step: Message; a: Col; b: Col; label: Measured | undefined; number: string | undefined }
  & { numberedBy: string | undefined; fromDepth: number; toDepth: number; lineDy: number; y: number }
  & { labelX: number; labelY: number; crosses: boolean }

export type NotePlan =
  & { key: string; step: Note; at: Col; and: Col | undefined; label: Measured; w: number; h: number }
  & { x: number; y: number; width: number }

export type Divider = { key: string; tag: Measured; label: Measured | undefined; y: number }

/** A block: `within` holds the messages inside and `inner` the blocks directly inside; it reaches over both. */
export type FramePlan =
  & { key: string; step: Block; depth: number; tag: Measured | undefined; label: Measured | undefined }
  & { dividers: Array<Divider>; within: Array<MessagePlan>; inner: Array<FramePlan>; min: Col | undefined }
  & { max: Col | undefined; pad: number; need: number }
  & At

/** A bar, with the step that opened it (an activate step, or a message with `+`) and the one that ended it. */
export type Bar =
  & { col: Col; level: number; by: string; start: Ref; end: Ref | undefined; endedBy: string | undefined }
  & { x: number; y0: number; y1: number }

export type BoxPlan =
  & { key: string; id: string; label: Measured | undefined; color: string | undefined; first: Col; last: Col }
  & At

/**
 * The layout's working state, shared by the steps that build it. `start` and `end` are the room before a message's
 * words and after them (a head's length), closer on the tight rung; `wraps`, narrow's second pass: words wrapped
 * to the room from where they start.
 */
export type Lay =
  & { model: Sequence; context: Diagram.DrawAttempt; mode: Mode; narrow: boolean; room: number; margin: number }
  & { fonts: Fonts; em: number; wrapEm: number; full: number; start: number; end: number; gapX: number }
  & { keys: ReadonlyArray<string>; wraps: ReadonlyMap<string, number>; problems: Array<Problem.Problem> }
  & { measure: (text: string, font: Text.Font, maxWidth?: number) => Measured; cols: Array<Col> }
  & { items: Array<Track.Item>; rows: Array<string>; boxes: Array<BoxPlan>; messages: Array<MessagePlan> }
  & { notes: Array<NotePlan>; frames: Array<FramePlan>; bars: Array<Bar>; crosses: Array<Ref & { col: Col }> }
  & { open: Array<FramePlan>; colOf: Map<string, Col>; createdBy: Map<string, string> }
  & { headSpan: Map<string, Track.Span>; active: Map<string, Array<Bar>>; nums: ReturnType<typeof numbering> }
  & { title: Measured | undefined; last: Ref | undefined; prev: Ref }

/** Everything the paint needs, in scene px. */
export type Plan =
  & Pick<Lay, "mode" | "margin" | "fonts" | "cols" | "messages" | "notes" | "frames" | "bars" | "boxes" | "problems">
  & { feet: boolean; footTop: number; width: number; height: number }
  & { title: { label: Measured; x: number; y: number } | undefined }

/**
 * Each message's number (by index) and the autonumber step it comes from. An autonumber step is drawn as the digits
 * it numbers; one that numbers nothing (or turns numbering off) is reported, since it has no mark of its own.
 */
export const numbering = (model: Sequence, keys: ReadonlyArray<string>) => {
  const of = new Map<number, { readonly number: string; readonly by: string | undefined }>()
  const problems: Array<Problem.Problem> = []
  type Num = { current: number; step: number; visible: boolean; by: string | undefined; used: boolean }
  let num: Num = { current: 1, step: 1, visible: false, by: undefined, used: true }
  const done = () => {
    if (num.used || num.by === undefined) return
    const message = `the autonumber step ${String.slice(num.by, 6)} numbers no message; it has no mark of its own`
    problems.push(Problem.make("omitted", `/${num.by}`, message))
  }
  Array.forEach(model.steps, (s, i) => {
    if (s.type === "autonumber") {
      done()
      const visible = s.off !== true
      num = { current: s.start ?? num.current, step: s.step ?? num.step, visible, by: `steps/${keys[i]}`, used: false }
    } else if (s.type === "message") {
      if (num.visible || model.options?.numbered === true) {
        of.set(i, { number: globalThis.String(num.current), by: num.visible ? num.by : undefined })
      }
      num = { ...num, current: Number.round(num.current + num.step, 2), used: num.used || num.visible }
    }
  })
  done()
  return { of, problems }
}

/** Who each step names. */
export const usedOf = (model: Sequence): ReadonlySet<string> => {
  const of = (s: Step) => (s.type === "message" ? [s.from, s.to] : "participant" in s ? [s.participant] : [])
  return new Set(Array.flatMap(model.steps, (s) => (s.type === "note" ? [s.at, s.and ?? s.at] : of(s))))
}

export const item = (id: string, x: Track.Span, y: Track.Span, width: number, height: number): Track.Item => ({
  id,
  x,
  y,
  width,
  height
})
export const first = (L: Lay) => L.cols[0]?.key ?? "participants"
export const yOnly = (L: Lay, id: string, height: number) =>
  item(id, { on: first(L) }, { on: id, side: "after", gap: 0 }, 0, height)

/** Boxes no drawn participant stands in: not drawn, and said. */
export const emptyBoxes = (model: Sequence, drawn: ReadonlyArray<Participant>) =>
  Array.flatMap(model.boxes ?? [], (b) =>
    Array.some(drawn, (p) => p.box === b.id)
      ? []
      : [
        Problem.make(
          "omitted",
          Part.pointer(["boxes", b.id]),
          `the box ${b.id} holds no participant drawn; it is not drawn`
        )
      ])

/** A number's pill: as wide as its digits, at least round. */
export const badgeWidth = (context: Diagram.DrawAttempt, font: Text.Font, number: string) =>
  Math.max(BADGE_H, context.measure({ text: number, font }).width + 10)
