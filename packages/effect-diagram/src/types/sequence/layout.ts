/**
 * Sequence, the layout: participants are lines across, steps are rows down, and one `Track.solve` places both, so
 * `Order`, `Size` and `Gap` rules work here as in every track type; `Nudge` moves a column, a message's words or a
 * note after placement. Plain; type-only model imports.
 *
 * Each label is measured once. Across, a head sits on its lifeline, a message's words need room between its two
 * lifelines, a note sits beside, over or across, and a block reaches past its outer lifelines. Down, each step is a
 * row as tall as it needs; a block opens and closes with rows of its own, a branch draws its divider in a row.
 *
 * Two modes. `wide` keeps every label on one line (unless it asks to wrap) and stops at its content's width; on the
 * tight rung (`layout.spacing` set) the lifelines close up to what the words need. `narrow` spreads the lifelines
 * over the room, wraps heads to their share of it, and sets each message's words over its arrow, wrapped, from the
 * sender where the room allows: the lifelines no longer have to make room for words.
 */
import type * as Diagram from "../../Diagram.ts"
import { keysOf, pointer } from "../../internal/keys.ts"
import { fontOf, marginOf, type Measured, measurer, namer, problem, solve } from "../../internal/order.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Text from "../../Text.ts"
import type * as Track from "../../Track.ts"
import type { Sequence, Step } from "./model.ts"

type Kinded<T extends string> = Extract<Step, { readonly type: T }>
export type Participant = Sequence["participants"][number]
export type Message = Kinded<"message">
export type Note = Kinded<"note">
export type Block = Kinded<"loop" | "alt" | "opt" | "par" | "critical" | "break" | "rect">
type Branch = Kinded<"else" | "and" | "option">
export type Kind = NonNullable<Participant["kind"]>
export type Mode = "wide" | "narrow"
type Ref = { readonly item: string; readonly dy: number }
type At = { x: number; y: number; w: number; h: number }
type BoxAt = (id: string) => Track.Solved["boxes"] extends ReadonlyMap<string, infer B> ? B | undefined : never

/** How steps are keyed, as the catalog keys them: an id, else `from->to`, else `#index`. */
export const STEPS = { key: "steps", id: "id", ends: ["from", "to"] as const }
export const BLOCKS = /*#__PURE__*/ new Set<string>(["loop", "alt", "opt", "par", "critical", "break", "rect"])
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
const HEAD_PAD = 16, HEAD_BLOCK = 10, AFTER_HEADS = 22, LABEL_GAP = 7, ROW_GAP = 20, NO_LABEL = 8, START = 16, END = 28
const BAR_STEP = 4, BAR_MIN = 14, NOTE_INLINE = 12, NOTE_GAP = 12, NOTE_OVER = 16, FRAME_PAD = 24, FRAME_NEST = 10
const FRAME_TOP = 6, CLOSE_H = 14, OPEN = 18, BOX_PAD = 12, INSET = 22, CROSS_DROP = 12
export const GLYPH = 34, GLYPH_GAP = 4, STACK = 5, CAP = 7, SELF_W = 32, SELF_H = 20, BAR = 10, NOTE_PAD = 8
export const TAG_H = 20, TAG_PAD = 7, BADGE_H = 20, CENTRAL_R = 4

/** The type scale as sequence uses it (r11): heads 600, requests 500, replies 400, tags and numbers 12 px. */
export const fontsOf = (m: Look.Metrics) => ({
  head: fontOf(m, "label", 600),
  request: fontOf(m, "body", 500),
  reply: fontOf(m, "body", 400),
  note: fontOf(m, "body", 400),
  tag: fontOf(m, "caption", 600),
  frame: fontOf(m, "label", 500),
  number: fontOf(m, "caption", 600),
  title: fontOf(m, "title", 600),
  caption: fontOf(m, "caption", 500)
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
type Lay =
  & { model: Sequence; context: Diagram.Context; mode: Mode; narrow: boolean; room: number; margin: number }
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

/** A head's size for its kind: a box, a figure over its label, a drum, a stack of boxes. */
const headSize = (kind: Kind, label: Text.Box, pad: number): readonly [number, number] => {
  const [w, h] = [Math.max(48, label.width + 2 * pad), label.height + 2 * HEAD_BLOCK]
  if (kind === "database") return [w, h + 2 * CAP]
  if (kind === "collections") return [w + STACK, h + STACK]
  if (kind === "queue") return [w + 2 * CAP, h]
  if (kind === "participant") return [w, h]
  return [Math.max(label.width, 44), GLYPH + GLYPH_GAP + label.height]
}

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
    const message = `the autonumber step ${num.by.slice(6)} numbers no message; it has no mark of its own`
    problems.push(problem("omitted", "warning", `/${num.by}`, message))
  }
  model.steps.forEach((s, i) => {
    if (s.type === "autonumber") {
      done()
      const visible = s.off !== true
      num = { current: s.start ?? num.current, step: s.step ?? num.step, visible, by: `steps/${keys[i]}`, used: false }
    } else if (s.type === "message") {
      if (num.visible || model.options?.numbered === true) {
        of.set(i, { number: String(num.current), by: num.visible ? num.by : undefined })
      }
      num = { ...num, current: Math.round((num.current + num.step) * 100) / 100, used: num.used || num.visible }
    }
  })
  done()
  return { of, problems }
}

/** Who each step names. */
export const usedOf = (model: Sequence): ReadonlySet<string> => {
  const of = (s: Step) => (s.type === "message" ? [s.from, s.to] : "participant" in s ? [s.participant] : [])
  return new Set(model.steps.flatMap((s) => (s.type === "note" ? [s.at, s.and ?? s.at] : of(s))))
}

/** Wrap widths for heads sharing `room` px of text: never under a head's longest word. */
const headWraps = (L: Lay, texts: ReadonlyArray<string>, room: number): Array<number> => {
  const width = (t: string) => L.context.measure({ text: t, font: L.fonts.head }).width
  const word = texts.map((t) => Math.max(0, ...t.split(/\s+/).filter((w) => w !== "").map(width)))
  const one = texts.map(width)
  const extra = (i: number) => (one[i] ?? 0) - (word[i] ?? 0)
  const out = [...word]
  let spare = room - word.reduce((a, b) => a + b, 0)
  for (const i of texts.map((_, i) => i).sort((a, b) => extra(a) - extra(b))) {
    if (extra(i) > spare) continue
    out[i] = one[i] ?? 0
    spare -= extra(i)
  }
  const wrapping = out.flatMap((w, i) => (w < (one[i] ?? 0) ? [i] : []))
  for (const i of wrapping) out[i] = Math.min(one[i] ?? 0, (out[i] ?? 0) + Math.max(0, spare) / wrapping.length)
  return out.map((w) => w + 0.5)
}

/** The participants drawn: duplicates skipped, unused ones left out when asked, a box that is none reported. */
const participants = (model: Sequence, problems: Array<Problem.Problem>): Array<Participant> => {
  const used = usedOf(model)
  const boxIds = new Set((model.boxes ?? []).map((b) => b.id))
  const seen = new Set<string>()
  return model.participants.filter((p) => {
    const at = pointer(["participants", p.id])
    if (seen.has(p.id)) {
      problems.push(problem("duplicate-id", "error", at, `a second participant ${p.id} is not drawn`))
      return false
    }
    seen.add(p.id)
    if (model.options?.hideUnused === true && !used.has(p.id)) {
      problems.push(problem("omitted", "warning", at, `${p.id} takes part in no step and is left out (hideUnused)`))
      return false
    }
    if (p.box !== undefined && !boxIds.has(p.box)) {
      const message = `${p.id} names no box ${p.box}; drawn outside any box`
      problems.push(problem("dangling-ref", "error", `${at}/box`, message))
    }
    return true
  })
}

const begin = (model: Sequence, context: Diagram.Context, mode: Mode, wraps: ReadonlyMap<string, number>): Lay => {
  const m = context.look.metrics
  const fonts = fontsOf(m)
  const room = context.width ?? Infinity
  const narrow = mode === "narrow" && Number.isFinite(room)
  // The tight rung: 12 px secondary text leaves no scale rung, so the lifelines close up to the words' need.
  const tight = !narrow && context.settings.spacing !== undefined
  const margin = marginOf(m, room)
  const [em, keys, node] = [fonts.request.size, keysOf(model.steps, STEPS), context.settings.spacing?.node]
  const raw = measurer(context.measure)
  const measure = (text: string, font: Text.Font, maxWidth = Infinity) =>
    raw(text, font, Number.isFinite(maxWidth) ? maxWidth : undefined)
  const full = Number.isFinite(room) ? Math.max(120, room - 2 * margin - 2 * START) : Infinity
  const gapX = Math.min(240, Math.max(0, narrow || tight ? Math.min(8, node ?? 8) : node ?? 24))
  const base = { model, context, mode, narrow, room, margin, fonts, em, full, keys, wraps, measure, gapX }
  const lists = {
    problems: [],
    cols: [],
    items: [],
    rows: [],
    boxes: [],
    messages: [],
    notes: [],
    frames: [],
    bars: []
  }
  const maps = { crosses: [], open: [], colOf: new Map(), createdBy: new Map(), headSpan: new Map(), active: new Map() }
  const more = { wrapEm: m.label.wrap * em, start: tight ? 12 : START, end: tight ? 16 : END, title: undefined }
  return {
    ...base,
    ...lists,
    ...maps,
    ...more,
    nums: numbering(model, keys),
    last: undefined,
    prev: { item: "lifelines", dy: AFTER_HEADS }
  }
}

const item = (id: string, x: Track.Span, y: Track.Span, width: number, height: number): Track.Item => ({
  id,
  x,
  y,
  width,
  height
})
const first = (L: Lay) => L.cols[0]?.key ?? "participants"
const yOnly = (L: Lay, id: string, height: number) =>
  item(id, { on: first(L) }, { on: id, side: "after", gap: 0 }, 0, height)

/** Heads: narrow fits them across the room, each its longest word at least (a word is never broken). */
const heads = (L: Lay, people: ReadonlyArray<Participant>) => {
  const { model, narrow, margin, fonts } = L
  const n = people.length
  const headPad = narrow ? 10 : HEAD_PAD
  const share = L.room - 2 * margin - (n - 1) * L.gapX - 2 * headPad * n
  const wraps = narrow ? headWraps(L, people.map((p) => p.label ?? p.id), share) : []
  const boxIds = new Set((model.boxes ?? []).map((b) => b.id))
  people.forEach((p, i) => {
    const kind: Kind = p.kind ?? "participant"
    const label = L.measure(p.label ?? p.id, fonts.head, Math.min(wraps[i] ?? Infinity, p.wrap ? L.wrapEm : Infinity))
    const [w, h] = headSize(kind, label.box, headPad)
    const box = p.box !== undefined && boxIds.has(p.box) ? p.box : undefined
    const col = { id: p.id, key: `participants/${p.id}`, element: p, kind, label, w, h, box, x: 0, left: 0, top: 0 }
    L.cols.push({ ...col, lifeStart: 0, lifeEnd: 0, created: undefined, destroyed: undefined })
  })
  for (const c of L.cols) L.colOf.set(c.id, c)
  // The title above the heads; created participants get their heads where they are created, not at the top.
  if (model.title !== undefined && model.title !== "") {
    L.title = L.measure(model.title, fonts.title, L.room - 2 * margin)
  }
  if (L.title !== undefined) L.items.push(yOnly(L, "title", L.title.box.height + 16))
  model.steps.forEach((s, i) => {
    if (s.type !== "message" || s.create !== true || !L.colOf.has(s.to) || L.createdBy.has(s.to)) return
    L.createdBy.set(s.to, L.keys[i] ?? "")
  })
  const [head, tail] = narrow && n > 1 ? [L.cols[0], L.cols.at(-1)] : []
  for (const c of L.cols) {
    if (L.createdBy.has(c.id)) continue
    const end = c.w <= 2 * INSET ? undefined : c === head ? "after" : c === tail ? "before" : undefined
    const x: Track.Span = end === undefined ? { on: c.key } : { on: c.key, side: end, gap: -INSET }
    L.headSpan.set(c.key, x)
    L.items.push(item(c.key, x, { on: "lifelines", side: "before" }, c.w, c.h))
    const side = end === "after" ? "before" : "after"
    if (end !== undefined) L.items.push(item(`${c.key}.inset`, { on: c.key, side }, { on: "lifelines" }, INSET, 0))
  }
  L.items.push(yOnly(L, "lifelines", AFTER_HEADS))
}

/** Boxes no drawn participant stands in: not drawn, and said. */
export const emptyBoxes = (model: Sequence, drawn: ReadonlyArray<Participant>) =>
  (model.boxes ?? []).flatMap((b) =>
    drawn.some((p) => p.box === b.id)
      ? []
      : [
        problem(
          "omitted",
          "warning",
          pointer(["boxes", b.id]),
          `the box ${b.id} holds no participant drawn; it is not drawn`
        )
      ]
  )

/** Participant boxes: runs of neighbouring columns in one box. */
const boxes = (L: Lay) => {
  const { cols } = L
  // How far a head reaches past its line on one side: half its width, or for narrow's outer heads, set to one side of
  // their lines, the width less the inset on that side and the inset on the other.
  const reach = (c: Col, side: "before" | "after") => {
    const span = L.headSpan.get(c.key)
    const set = span !== undefined && "on" in span && span.side !== undefined && span.side !== "center"
    return !set ? c.w / 2 : span.side === side ? c.w - INSET : INSET
  }
  cols.forEach((c, i) => {
    if (c.box === undefined || cols[i - 1]?.box === c.box) return
    let j = i
    while (cols[j + 1]?.box === c.box) j++
    const b = L.model.boxes?.find((x) => x.id === c.box)
    const last = cols[j]
    if (b === undefined || last === undefined) return
    const run = L.boxes.filter((x) => x.id === b.id).length
    const wrap = b.wrap === true ? L.wrapEm : L.narrow ? L.room - 2 * L.margin - 2 * BOX_PAD : Infinity
    const label = b.label === undefined || b.label === "" ? undefined : L.measure(b.label, L.fonts.head, wrap)
    const key = `boxes/${b.id}${run === 0 ? "" : `#${run + 1}`}`
    L.boxes.push({ key, id: b.id, label, color: b.color, first: c, last, x: 0, y: 0, w: 0, h: 0 })
    const [l, r] = [reach(c, "before"), reach(last, "after")]
    const [width, h] = [Math.max(0, (label?.box.width ?? 0) + 2 * BOX_PAD - l - r), label?.box.height]
    L.items.push(
      item(`${key}.l`, { on: c.key, side: "before" }, { on: "boxes" }, l + BOX_PAD, 0),
      item(`${key}.r`, { on: last.key, side: "after" }, { on: "boxes" }, r + BOX_PAD, 0),
      item(key, { from: c.key, to: last.key, align: "center" }, { on: "boxes", side: "after" }, width, (h ?? -4) + 12)
    )
  })
}

const row = (L: Lay, key: string, height: number, x: Track.Span, width: number) => {
  L.rows.push(key)
  L.items.push(item(key, x, { on: key, side: "after" }, width, height))
  L.prev = { item: key, dy: height }
}

const involve = (L: Lay, ...cs: ReadonlyArray<Col | undefined>) => {
  const at = (c: Col) => L.cols.indexOf(c)
  for (const f of L.open) {
    for (const c of cs) {
      if (c === undefined) continue
      if (f.min === undefined || at(c) < at(f.min)) f.min = c
      if (f.max === undefined || at(c) > at(f.max)) f.max = c
    }
  }
}

const activeOf = (L: Lay, c: Col): Array<Bar> => {
  const list = L.active.get(c.id) ?? []
  L.active.set(c.id, list)
  return list
}

const bar = (L: Lay, col: Col, by: string, start: Ref) => {
  const list = activeOf(L, col)
  const b: Bar = { col, level: list.length, by, start, end: undefined, endedBy: undefined, x: 0, y0: 0, y1: 0 }
  list.push(b)
  L.bars.push(b)
}

const close = (L: Lay, f: FramePlan) => {
  L.open.at(-1)?.inner.push(f)
  const [lo, hi] = [f.min ?? L.cols[0], f.max ?? L.cols.at(-1)]
  f.min = lo
  f.max = hi
  if (lo !== undefined && hi !== undefined) {
    const width = L.narrow ? 0 : Math.max(0, f.need - 2 * f.pad)
    const [x, y]: [Track.Span, Track.Span] = [{ from: lo.key, to: hi.key, align: "stretch" }, { on: f.key }]
    L.items.push(
      item(f.key, x, { from: f.key, to: `${f.key}.end`, align: "stretch" }, width, 0),
      item(`${f.key}.l`, { on: lo.key, side: "before" }, y, f.pad, 0),
      item(`${f.key}.r`, { on: hi.key, side: "after" }, y, f.pad, 0)
    )
  }
  row(L, `${f.key}.end`, CLOSE_H, { on: first(L) }, 0)
  L.last = undefined
}

const dangling = (L: Lay, i: number, field: string, what: string, name: string) => {
  const message = `the ${what} ${L.keys[i]} names no participant ${name}; it is not drawn`
  L.problems.push(problem("dangling-ref", "error", pointer(["steps", L.keys[i] ?? "", field]), message))
}

const message = (L: Lay, s: Message, i: number, key: string) => {
  const [a, b] = [L.colOf.get(s.from), L.colOf.get(s.to)]
  if (a === undefined || b === undefined) return dangling(L, i, a ? "to" : "from", "message", a ? s.to : s.from)
  involve(L, a, b)
  const self = a === b
  const font = s.line === "dotted" ? L.fonts.reply : L.fonts.request
  const wrapAt = L.wraps.get(key) ?? Math.min(s.wrap === true ? L.wrapEm : Infinity, L.narrow ? L.full : Infinity)
  const label = s.text === undefined || s.text === "" ? undefined : L.measure(s.text, font, wrapAt)
  const creates = L.createdBy.get(b.id) === key.slice(6)
  const top = label === undefined ? NO_LABEL : label.box.height + LABEL_GAP
  const lineDy = creates ? Math.max(top, b.h / 2 + 4) : top
  const height = lineDy + (self ? SELF_H + ROW_GAP : creates ? Math.max(ROW_GAP, b.h / 2 + 12) : ROW_GAP)
  const { number, by: numberedBy } = L.nums.of.get(i) ?? { number: undefined, by: undefined }
  let starting = s.activate === true ? 1 : 0
  for (const t of L.model.steps.slice(i + 1)) {
    if (t.type === "activate" && t.participant === s.to) starting++
    else if (t.type !== "activate" && t.type !== "deactivate" && t.type !== "autonumber") break
  }
  const badge = number === undefined ? 0 : badgeWidth(L.context, L.fonts.number, number)
  const labelW = L.narrow ? 0 : label?.box.width ?? 0
  const loop = BAR / 2 + (activeOf(L, a).length + starting) * BAR_STEP + SELF_W + 8 + badge / 2
  const span: Track.Span = self ? { on: a.key, side: "after" } : { from: a.key, to: b.key, align: "start" }
  const reach = self ? Math.max(L.narrow ? 0 : L.start + labelW + 8, loop) : L.start + labelW + badge
  row(L, key, height, span, self ? reach : reach + (creates ? b.w / 2 + 12 : L.end))
  if (creates) b.created = key
  if (creates) L.items.push(item(b.key, { on: b.key }, { on: key, side: "after", gap: lineDy - b.h / 2 }, b.w, b.h))
  const depths = { fromDepth: activeOf(L, a).length, toDepth: activeOf(L, b).length + starting }
  const unplaced = { lineDy, y: 0, labelX: 0, labelY: 0, crosses: false }
  const plan: MessagePlan = { key, step: s, a, b, label, number, numberedBy, ...depths, ...unplaced }
  L.messages.push(plan)
  for (const f of L.open) f.within.push(plan)
  const arrival = self ? lineDy + SELF_H : lineDy
  if (s.activate === true) bar(L, b, key, { item: key, dy: arrival })
  const ended = s.deactivate === true ? activeOf(L, a).pop() : undefined
  if (ended !== undefined) ended.end = { item: key, dy: lineDy }
  for (const c of s.destroy === "both" ? [a, b] : s.destroy === "sender" ? [a] : s.destroy === "receiver" ? [b] : []) {
    if (c.destroyed !== undefined) continue
    c.destroyed = key
    L.crosses.push({ col: c, item: key, dy: lineDy + CROSS_DROP })
  }
  L.last = { item: key, dy: arrival }
}

const note = (L: Lay, s: Note, i: number, key: string) => {
  const [at, and] = [L.colOf.get(s.at), s.and === undefined ? undefined : L.colOf.get(s.and)]
  if (at === undefined || (s.and !== undefined && and === undefined)) {
    return dangling(L, i, at ? "and" : "at", "note", at ? s.and ?? "" : s.at)
  }
  involve(L, at, and)
  const label = L.measure(s.text, L.fonts.note, Math.min(s.wrap ? L.wrapEm : Infinity, L.narrow ? L.full : Infinity))
  const [w, h] = [label.box.width + 2 * NOTE_INLINE, label.box.height + 2 * NOTE_PAD]
  const width = L.narrow ? 0 : w
  const two = and !== undefined && and !== at
  const [lo, hi] = two && L.cols.indexOf(and) < L.cols.indexOf(at) ? [and, at] : [at, and ?? at]
  const beside: Track.Span = { on: at.key, side: s.side === "left" ? "before" : "after", gap: NOTE_GAP }
  const x: Track.Span = two
    ? { from: lo.key, to: hi.key, align: "stretch" }
    : s.side === "over"
    ? { on: at.key }
    : beside
  row(L, key, 4 + h + 16, x, two ? Math.max(0, width - 2 * NOTE_OVER) : width)
  L.notes.push({ key, step: s, at: lo, and: two ? hi : undefined, label, w, h, x: 0, y: 0, width: w })
  L.last = undefined
}

const activation = (L: Lay, s: Kinded<"activate" | "deactivate">, i: number, key: string) => {
  const c = L.colOf.get(s.participant)
  if (c === undefined) return dangling(L, i, "participant", `${s.type} step`, s.participant)
  involve(L, c)
  const at = L.last ?? L.prev
  if (s.type === "activate") return bar(L, c, key, at)
  const ended = activeOf(L, c).pop()
  if (ended !== undefined) {
    ended.end = at
    ended.endedBy = key
    return
  }
  const message = `the deactivate step ${L.keys[i]} ends no activation of ${s.participant}; it draws nothing`
  L.problems.push(problem("omitted", "warning", pointer(["steps", L.keys[i] ?? ""]), message))
}

/** A block's or branch's first row: a tag with the kind and the label after it. */
const opening = (L: Lay, kind: string, text: string | undefined) => {
  const tag = L.measure(kind, L.fonts.tag)
  const wrap = L.narrow ? L.full - tag.box.width - 48 : Infinity
  const label = text === undefined || text === "" ? undefined : L.measure(text, L.fonts.frame, wrap)
  const need = 2 * START + tag.box.width + 2 * TAG_PAD + 8 + (label?.box.width ?? 0)
  return { tag, label, need, height: OPEN + Math.max(TAG_H, label?.box.height ?? 0) }
}

const branch = (L: Lay, s: Branch, i: number, key: string) => {
  const f = L.open.at(-1)
  if (f === undefined) {
    const message = `the ${s.type} ${L.keys[i]} is in no block; it is not drawn`
    return void L.problems.push(problem("omitted", "warning", pointer(["steps", L.keys[i] ?? ""]), message))
  }
  const o = opening(L, s.type, s.label)
  f.dividers.push({ key, tag: o.tag, label: o.label, y: 0 })
  f.need = Math.max(f.need, o.need)
  row(L, key, o.height, { on: first(L) }, 0)
  L.last = undefined
}

const block = (L: Lay, b: Block, key: string) => {
  const o = b.type === "rect" ? undefined : opening(L, b.type, b.label)
  const [tag, label, need, depth] = [o?.tag, o?.label, o?.need ?? 0, L.open.length]
  const empty = { dividers: [], within: [], inner: [], min: undefined, max: undefined, x: 0, y: 0, w: 0, h: 0 }
  const f: FramePlan = { key, step: b, depth, tag, label, pad: FRAME_PAD, need, ...empty }
  L.open.forEach((g, k) => {
    g.pad = Math.max(g.pad, FRAME_PAD + (depth - k) * FRAME_NEST)
  })
  L.frames.push(f)
  L.open.push(f)
  row(L, key, o?.height ?? 8, { on: first(L) }, 0)
  L.last = undefined
}

/** A number's pill: as wide as its digits, at least round. */
export const badgeWidth = (context: Diagram.Context, font: Text.Font, number: string) =>
  Math.max(BADGE_H, context.measure({ text: number, font }).width + 10)

/** The author's rules: `Nudge` here (in em, after placement), the rest to the tracks with their targets named. */
const rules = (L: Lay) => {
  const { model, colOf, keys } = L
  const ids = (id: string): ReadonlyArray<string> => {
    const c = colOf.get(id)
    if (c !== undefined) return [c.key]
    const k = keys.indexOf(id)
    return k >= 0 ? [`steps/${keys[k]}`] : id.startsWith("participants/") || id.startsWith("steps/") ? [id] : []
  }
  const heads = model.participants.flatMap((
    p
  ) => (colOf.has(p.id) ? [["participants", p.id, p, `participants/${p.id}`] as const] : []))
  const names = namer("sequence", ids, [
    ...heads,
    ...model.steps.map((s, i) => ["steps", keys[i] ?? "", s, `steps/${keys[i]}`] as const)
  ])
  const nudges = new Map<string, { readonly dx: number; readonly dy: number }>()
  const movable = new Set([...L.cols.map((c) => c.key), ...L.messages.map((p) => p.key), ...L.notes.map((p) => p.key)])
  const [kept, index]: [Array<Layout.Rule>, Array<number>] = [[], []]
  for (const [i, r] of (L.context.settings.rules ?? []).entries()) {
    if (r._tag !== "Nudge") {
      kept.push(
        r._tag === "Size" ? { ...r, targets: names(r.targets).filter((n) => n.startsWith("participants/")) } : r
      )
      index.push(i)
      continue
    }
    const hit = names(r.targets).filter((n) => movable.has(n))
    const at = `/layout/rules/${i}`
    if (hit.length === 0) {
      const message = "the Nudge rule is not met: it names no participant, message or note"
      L.problems.push(problem("unmet", "warning", at, message, { fix: [{ op: "remove", path: at }] }))
    }
    for (const n of hit) {
      const o = nudges.get(n) ?? { dx: 0, dy: 0 }
      nudges.set(n, { dx: o.dx + (r.dx ?? 0) * L.em, dy: o.dy + (r.dy ?? 0) * L.em })
    }
  }
  return { kept, index, names, nudges }
}

/** Solves the tracks and turns lines and boxes into scene positions. */
const place = (L: Lay): Plan => {
  const { cols, margin, narrow, model } = L
  const n = cols.length
  const feet = model.options?.mirror === true
  for (const c of feet ? cols : []) {
    const y: Track.Span = { on: "end", side: "after", gap: -FRAME_TOP }
    if (c.destroyed === undefined) {
      L.items.push(item(`${c.key}.foot`, L.headSpan.get(c.key) ?? { on: c.key }, y, c.w, c.h))
    }
  }
  if (n === 0) L.items.push(item("empty", { on: first(L) }, { on: "lifelines" }, 0, 0))
  const r = rules(L)
  const tracks = {
    x: cols.map((c) => c.key),
    y: ["title", "boxes", "lifelines", ...L.rows, "end"],
    gap: { x: L.gapX, y: 0 }
  }
  const at = (k: number) => r.index[k] ?? -1
  const { solved, problems } = solve(tracks, L.items, r.kept, { names: r.names, em: L.em, type: "sequence", at })
  L.problems.push(...problems)
  // Positions: margins, and in narrow the room's spare width spread between the lifelines.
  const spare = narrow && n > 1 ? Math.max(0, L.room - 2 * margin - solved.width) : 0
  const shiftOf = (key: string) => {
    const i = cols.findIndex((c) => c.key === key)
    return (i < 0 || n < 2 ? 0 : (spare * i) / (n - 1)) + (r.nudges.get(key)?.dx ?? 0)
  }
  const boxAt = (id: string) => solved.boxes.get(id)
  const yAt = (ref: Ref) => margin + (boxAt(ref.item)?.y ?? 0) + ref.dy
  const lineY = (name: string) => margin + (solved.lines.y.get(name) ?? 0)
  const endY = lineY("end") - FRAME_TOP
  for (const c of cols) {
    c.x = margin + (solved.lines.x.get(c.key) ?? 0) + shiftOf(c.key)
    const head = boxAt(c.key)
    // A Size rule gives a head its size; the head's words stay centred in it.
    c.w = head?.width ?? c.w
    c.h = head?.height ?? c.h
    c.left = head === undefined ? c.x - c.w / 2 : margin + head.x + shiftOf(c.key)
    c.top = (head === undefined ? lineY("lifelines") - c.h : margin + head.y) + (r.nudges.get(c.key)?.dy ?? 0)
    c.lifeStart = c.top + c.h
    c.lifeEnd = endY
  }
  for (const x of L.crosses) x.col.lifeEnd = Math.min(x.col.lifeEnd, yAt(x))
  for (const b of L.bars) {
    b.x = b.col.x - BAR / 2 + b.level * BAR_STEP
    b.y0 = yAt(b.start)
    b.y1 = Math.max(b.y0 + BAR_MIN, b.end === undefined ? b.col.lifeEnd : yAt(b.end))
  }
  const W = narrow ? Math.max(L.room, solved.width + 2 * margin) : solved.width + 2 * margin
  placeWords(L, W, boxAt, r.nudges)
  placeFrames(L, W, lineY, (c) => shiftOf(c.key), boxAt)
  for (const key of L.frames.flatMap((f) => (f.w > 0 ? [] : [f.key, ...f.dividers.map((d) => d.key)]))) {
    L.problems.push(problem("omitted", "warning", `/${key}`, `${key.slice(6)} frames no participant; it is not drawn`))
  }
  const bottom = feet ? Math.max(endY, ...cols.map((c) => (c.destroyed === undefined ? endY + c.h : 0))) : endY
  for (const b of L.boxes) {
    // Round the heads as drawn: narrow sets its outer heads to one side of their lines.
    b.x = b.first.left - BOX_PAD
    b.w = b.last.left + b.last.w + BOX_PAD - b.x
    const need = b.label === undefined ? 0 : b.label.box.width + 2 * BOX_PAD
    b.x -= Math.max(0, need - b.w) / 2
    b.w = Math.max(b.w, need)
    b.y = lineY("boxes")
    b.h = bottom + BOX_PAD - b.y
  }
  const H = Math.max(bottom, ...L.frames.map((f) => f.y + f.h), ...L.notes.map((p) => p.y + p.h)) + margin
  const title = L.title === undefined ? undefined : { label: L.title, x: margin, y: margin }
  const width = Math.ceil(Math.max(W, L.title === undefined ? 0 : L.title.box.width + 2 * margin))
  return { ...L, feet, footTop: endY, title, width, height: Math.ceil(H) }
}

/**
 * Where each message's and note's words sit. Wide: from the left lifeline (or as `options.align` asks). Narrow:
 * from the sender where the words fit the room from there, else as far toward it as they fit.
 */
const placeWords = (L: Lay, W: number, boxAt: BoxAt, nudges: ReadonlyMap<string, { dx: number; dy: number }>) => {
  const { margin, narrow, cols } = L
  const align = L.model.options?.align ?? "left"
  const cutsAt = (lx: number, w: number, y0: number, y1: number) =>
    cols.some((c) => c.x > lx - 1 && c.x < lx + w + 1) ||
    L.bars.some((b) => b.x < lx + w + 1 && b.x + BAR > lx - 1 && b.y0 < y1 && b.y1 > y0)
  for (const p of L.messages) {
    p.y = margin + (boxAt(p.key)?.y ?? 0) + p.lineDy
    const [xa, xb] = [p.a.x, p.b.x]
    const self = p.a === p.b
    const lw = p.label?.box.width ?? 0
    const [lo, hi] = self ? [xa, xa + SELF_W + 2 * L.start + lw] : [Math.min(xa, xb), Math.max(xa, xb)]
    let lx = self || align === "left" ? lo + L.start : align === "center" ? (lo + hi - lw) / 2 : hi - L.start - lw
    if (narrow) lx = Math.max(margin, Math.min(lx, W - margin - lw))
    const nudge = nudges.get(p.key)
    p.labelX = lx + (nudge?.dx ?? 0)
    p.labelY = p.y - LABEL_GAP - (p.label?.box.height ?? 0) + (nudge?.dy ?? 0)
    p.crosses = p.label !== undefined && cutsAt(p.labelX, lw, p.labelY, p.labelY + p.label.box.height)
  }
  for (const p of L.notes) {
    p.y = margin + (boxAt(p.key)?.y ?? 0) + 4
    const [l, r] = [p.at.x - NOTE_OVER, (p.and ?? p.at).x + NOTE_OVER]
    p.width = p.and === undefined ? p.w : Math.max(p.w, r - l)
    const beside = { left: p.at.x - NOTE_GAP - p.w, right: p.at.x + NOTE_GAP, over: p.at.x - p.w / 2 }[p.step.side]
    p.x = p.and === undefined ? beside : (l + r - p.width) / 2
    if (narrow) p.x = Math.max(margin, Math.min(p.x, W - margin - p.width))
    const nudge = nudges.get(p.key)
    p.x += nudge?.dx ?? 0
    p.y += nudge?.dy ?? 0
  }
}

/** Frames reach past their outer lifelines, over their messages' words and the frames inside; narrow keeps them in. */
const placeFrames = (L: Lay, W: number, lineY: (name: string) => number, shiftOf: (c: Col) => number, boxAt: BoxAt) => {
  const { margin, narrow } = L
  for (const f of L.frames) {
    const box = boxAt(f.key)
    const [lo, hi] = [f.min, f.max]
    if (box === undefined || lo === undefined || hi === undefined) continue
    // The frame item spans its outer lifelines (centred on one when it holds one); pads reach past them.
    const x0 = Math.min(lo.x, margin + box.x + shiftOf(lo)) - f.pad
    let x1 = Math.max(hi.x, margin + box.x + box.width + shiftOf(lo)) + f.pad
    if (narrow && x1 - x0 < f.need) x1 = x0 + f.need
    // Words of the messages inside stay inside (a self message's words reach right of its lifeline).
    for (const p of f.within) if (p.label !== undefined) x1 = Math.max(x1, p.labelX + p.label.box.width + START / 2)
    f.x = x0
    f.w = x1 - x0
    f.y = lineY(f.key) - FRAME_TOP
    f.h = lineY(`${f.key}.end`) - FRAME_TOP - f.y
    for (const d of f.dividers) d.y = lineY(d.key) - FRAME_TOP
  }
  for (const f of [...L.frames].sort((a, b) => b.depth - a.depth)) {
    for (const g of f.inner) {
      if (g.w <= 0 || f.w <= 0) continue
      const [x0, x1] = [Math.min(f.x, g.x - FRAME_NEST), Math.max(f.x + f.w, g.x + g.w + FRAME_NEST)]
      f.x = x0
      f.w = x1 - x0
    }
  }
  for (const f of narrow ? L.frames : []) {
    const [x0, x1] = [Math.max(margin / 2 + 4 * f.depth, f.x), Math.min(W - margin / 2 - 4 * f.depth, f.x + f.w)]
    f.x = x0
    f.w = x1 - x0
  }
}

const pass = (model: Sequence, context: Diagram.Context, mode: Mode, wraps: ReadonlyMap<string, number>): Plan => {
  const L = begin(model, context, mode, wraps)
  const people = participants(model, L.problems)
  L.problems.push(...emptyBoxes(model, people))
  heads(L, people)
  boxes(L)
  walkSteps(model.steps, L.keys, L.open, (f) => close(L, f), (s, i, key) => {
    if (s.type === "message") message(L, s, i, key)
    else if (s.type === "note") note(L, s, i, key)
    else if ("participant" in s) activation(L, s, i, key)
    else if (isBlock(s)) block(L, s, key)
    else if (s.type !== "autonumber") branch(L, s, i, key)
  })
  L.problems.push(...L.nums.problems)
  return place(L)
}

/**
 * Lays out a sequence in one mode. Total: references to nothing are skipped and reported. Narrow lays out twice when
 * it must: words that would start left of where their message starts are wrapped to the room from there.
 */
export const layout = (model: Sequence, context: Diagram.Context, mode: Mode): Plan => {
  const plan = pass(model, context, mode, new Map())
  if (plan.mode !== "narrow" || context.width === undefined) return plan
  const wraps = new Map<string, number>()
  const em = plan.fonts.request.size
  for (const p of plan.messages) {
    const room = plan.width - plan.margin - (Math.min(p.a.x, p.b.x) + START)
    if (p.label !== undefined && p.label.box.width > room + 0.5 && room >= 4 * em) wraps.set(p.key, room)
  }
  return wraps.size === 0 ? plan : pass(model, context, mode, wraps)
}
