/**
 * Sequence, the rows: what each participant and step asks of the layout. First the participants drawn, their heads
 * (wrapped to their share of the room when narrow) and their boxes; then, a step at a time, its row, the items on it
 * and the rules that hold them: a message's words between its two lifelines, a note beside, over or across them, an
 * activation's bar, a block's frame past its outer lifelines. layout.ts places what these give. Plain; type-only model
 * imports.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { marginOf } from "@effect-diagram/core/kit/Draw"
import { type Measured, measurer } from "@effect-diagram/core/kit/Order"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Track from "@effect-diagram/layout/Track"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Sequence } from "./model.ts"
import {
  AFTER_HEADS,
  badgeWidth,
  BAR,
  type Bar,
  BAR_STEP,
  type Block,
  BOX_PAD,
  type Branch,
  CAP,
  CLOSE_H,
  type Col,
  CROSS_DROP,
  END,
  first,
  fontsOf,
  FRAME_NEST,
  FRAME_PAD,
  type FramePlan,
  GLYPH,
  GLYPH_GAP,
  HEAD_BLOCK,
  HEAD_PAD,
  INSET,
  item,
  type Kind,
  type Kinded,
  LABEL_GAP,
  type Lay,
  type Message,
  type MessagePlan,
  type Mode,
  NO_LABEL,
  type Note,
  NOTE_GAP,
  NOTE_INLINE,
  NOTE_OVER,
  NOTE_PAD,
  numbering,
  OPEN,
  type Participant,
  type Ref,
  ROW_GAP,
  SELF_H,
  SELF_W,
  STACK,
  START,
  STEPS,
  TAG_H,
  TAG_PAD,
  usedOf,
  yOnly
} from "./plan.ts"

/** A head's size for its kind: a box, a figure over its label, a drum, a stack of boxes. */
const headSize = (kind: Kind, label: Text.Box, pad: number): readonly [number, number] => {
  const w = Math.max(48, label.width + 2 * pad)
  const h = label.height + 2 * HEAD_BLOCK
  if (kind === "database") return [w, h + 2 * CAP]
  if (kind === "collections") return [w + STACK, h + STACK]
  if (kind === "queue") return [w + 2 * CAP, h]
  if (kind === "participant") return [w, h]
  return [Math.max(label.width, 44), GLYPH + GLYPH_GAP + label.height]
}

/** Wrap widths for heads sharing `room` px of text: never under a head's longest word. */
const headWraps = (L: Lay, texts: ReadonlyArray<string>, room: number): Array<number> => {
  const width = (t: string) => L.context.measure({ text: t, font: L.fonts.head }).width
  const word = Array.map(
    texts,
    (t) =>
      Math.max(0, Number.ReducerMax.combineAll(Array.map(Array.filter(String.split(t, /\s+/), (w) => w !== ""), width)))
  )
  const one = Array.map(texts, width)
  const extra = (i: number) => (one[i] ?? 0) - (word[i] ?? 0)
  const out = [...word]
  let spare = room - Number.sumAll(word)
  for (const i of Array.sortWith(Array.map(texts, (_, i) => i), extra, Number.Order)) {
    if (extra(i) > spare) continue
    out[i] = one[i] ?? 0
    spare -= extra(i)
  }
  const wrapping = Array.flatMap(out, (w, i) => (w < (one[i] ?? 0) ? [i] : []))
  for (const i of wrapping) out[i] = Math.min(one[i] ?? 0, (out[i] ?? 0) + Math.max(0, spare) / wrapping.length)
  return Array.map(out, (w) => w + 0.5)
}

/** The participants drawn: duplicates skipped, unused ones left out when asked, a box that is none reported. */
export const participants = (model: Sequence, problems: Array<Problem.Problem>): Array<Participant> => {
  const used = usedOf(model)
  const boxIds = new Set(Array.map(model.boxes ?? [], (b) => b.id))
  const seen = new Set<string>()
  return Array.filter(model.participants, (p) => {
    const at = Part.pointer(["participants", p.id])
    if (seen.has(p.id)) {
      problems.push(Problem.make("duplicate-id", at, `a second participant ${p.id} is not drawn`))
      return false
    }
    seen.add(p.id)
    if (model.options?.hideUnused === true && !used.has(p.id)) {
      problems.push(Problem.make("omitted", at, `${p.id} takes part in no step and is left out (hideUnused)`))
      return false
    }
    if (p.box !== undefined && !boxIds.has(p.box)) {
      const message = `${p.id} names no box ${p.box}; drawn outside any box`
      problems.push(Problem.make("dangling-ref", `${at}/box`, message))
    }
    return true
  })
}

export const begin = (
  model: Sequence,
  context: Diagram.DrawAttempt,
  mode: Mode,
  wraps: ReadonlyMap<string, number>
): Lay => {
  const m = context.look.metrics
  const fonts = fontsOf(m)
  const room = context.width ?? Infinity
  const narrow = mode === "narrow" && globalThis.Number.isFinite(room)
  // The tight rung: 12 px secondary text leaves no scale rung, so the lifelines close up to the words' need.
  const tight = !narrow && context.settings.spacing !== undefined
  const margin = marginOf(m, room, true)
  const em = fonts.request.size
  const keys = Part.keysOf(model.steps, STEPS)
  const node = context.settings.spacing?.node
  const raw = measurer(context.measure)
  const measure = (text: string, font: Text.Font, maxWidth = Infinity) =>
    raw(text, font, globalThis.Number.isFinite(maxWidth) ? maxWidth : undefined)
  const full = globalThis.Number.isFinite(room) ? Math.max(120, room - 2 * margin - 2 * START) : Infinity
  const gapX = Number.clamp(narrow || tight ? Math.min(8, node ?? 8) : node ?? 24, { minimum: 0, maximum: 240 })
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

/** Heads: narrow fits them across the room, each its longest word at least (a word is never broken). */
export const heads = (L: Lay, people: ReadonlyArray<Participant>) => {
  const { model, narrow, margin, fonts } = L
  const n = people.length
  const headPad = narrow ? 10 : HEAD_PAD
  const share = L.room - 2 * margin - (n - 1) * L.gapX - 2 * headPad * n
  const wraps = narrow ? headWraps(L, Array.map(people, (p) => p.label ?? p.id), share) : []
  const boxIds = new Set(Array.map(model.boxes ?? [], (b) => b.id))
  Array.forEach(people, (p, i) => {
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
  Array.forEach(model.steps, (s, i) => {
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

/** Participant boxes: runs of neighbouring columns in one box. */
export const boxes = (L: Lay) => {
  const { cols } = L
  // How far a head reaches past its line on one side: half its width, or for narrow's outer heads, set to one side of
  // their lines, the width less the inset on that side and the inset on the other.
  const reach = (c: Col, side: "before" | "after") => {
    const span = L.headSpan.get(c.key)
    const set = span !== undefined && "on" in span && span.side !== undefined && span.side !== "center"
    return !set ? c.w / 2 : span.side === side ? c.w - INSET : INSET
  }
  Array.forEach(cols, (c, i) => {
    if (c.box === undefined || cols[i - 1]?.box === c.box) return
    let j = i
    while (cols[j + 1]?.box === c.box) j++
    const b = Option.getOrUndefined(Array.findFirst(L.model.boxes ?? [], (x) => x.id === c.box))
    const last = cols[j]
    if (b === undefined || last === undefined) return
    const run = Array.countBy(L.boxes, (x) => x.id === b.id)
    const wrap = b.wrap === true ? L.wrapEm : L.narrow ? L.room - 2 * L.margin - 2 * BOX_PAD : Infinity
    const label = b.label === undefined || b.label === "" ? undefined : L.measure(b.label, L.fonts.head, wrap)
    const key = `boxes/${b.id}${run === 0 ? "" : `#${run + 1}`}`
    L.boxes.push({ key, id: b.id, label, color: b.color, first: c, last, x: 0, y: 0, w: 0, h: 0 })
    const l = reach(c, "before")
    const r = reach(last, "after")
    const width = Math.max(0, (label?.box.width ?? 0) + 2 * BOX_PAD - l - r)
    const h = label?.box.height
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

export const close = (L: Lay, f: FramePlan) => {
  L.open.at(-1)?.inner.push(f)
  const lo = f.min ?? L.cols[0]
  const hi = f.max ?? L.cols.at(-1)
  f.min = lo
  f.max = hi
  if (lo !== undefined && hi !== undefined) {
    const width = L.narrow ? 0 : Math.max(0, f.need - 2 * f.pad)
    const x: Track.Span = { from: lo.key, to: hi.key, align: "stretch" }
    const y: Track.Span = { on: f.key }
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
  L.problems.push(Problem.make("dangling-ref", Part.pointer(["steps", L.keys[i] ?? "", field]), message))
}

/**
 * A message's words, wrapped, and its row's height: the words over the line (`lineDy` down), a self-message's loop
 * under it, and the head of a participant it creates level with the line.
 */
const rowSize = (L: Lay, s: Message, key: string, [b, self]: readonly [Col, boolean]) => {
  const font = s.line === "dotted" ? L.fonts.reply : L.fonts.request
  const wrapAt = L.wraps.get(key) ?? Math.min(s.wrap === true ? L.wrapEm : Infinity, L.narrow ? L.full : Infinity)
  const label = s.text === undefined || s.text === "" ? undefined : L.measure(s.text, font, wrapAt)
  const creates = L.createdBy.get(b.id) === String.slice(key, 6)
  const top = label === undefined ? NO_LABEL : label.box.height + LABEL_GAP
  const lineDy = creates ? Math.max(top, b.h / 2 + 4) : top
  const height = lineDy + (self ? SELF_H + ROW_GAP : creates ? Math.max(ROW_GAP, b.h / 2 + 12) : ROW_GAP)
  return { label, creates, lineDy, height }
}

/** The receiver's activations right after a message (up to a step that is none): their bars start at its arrival. */
const startingOf = (L: Lay, s: Message, i: number) => {
  let starting = s.activate === true ? 1 : 0
  for (const t of L.model.steps.slice(i + 1)) {
    if (t.type === "activate" && t.participant === s.to) starting++
    else if (t.type !== "activate" && t.type !== "deactivate" && t.type !== "autonumber") break
  }
  return starting
}

/**
 * A message's row across: between its lifelines (a self-message's after its own), as far as its words and number
 * reach, a self-message's loop, and a created head's half.
 */
const across = (
  L: Lay,
  [a, b, self]: readonly [Col, Col, boolean],
  [label, number, starting, creates]: readonly [Measured | undefined, string | undefined, number, boolean]
): readonly [Track.Span, number] => {
  const badge = number === undefined ? 0 : badgeWidth(L.context, L.fonts.number, number)
  const labelW = L.narrow ? 0 : label?.box.width ?? 0
  const loop = BAR / 2 + (activeOf(L, a).length + starting) * BAR_STEP + SELF_W + 8 + badge / 2
  const span: Track.Span = self ? { on: a.key, side: "after" } : { from: a.key, to: b.key, align: "start" }
  const reach = self ? Math.max(L.narrow ? 0 : L.start + labelW + 8, loop) : L.start + labelW + badge
  return [span, self ? reach : reach + (creates ? b.w / 2 + 12 : L.end)]
}

/** The lifelines a message's `destroy` crosses out, each once, just under its line. */
const destroys = (L: Lay, s: Message, [a, b]: readonly [Col, Col], key: string, lineDy: number) => {
  for (const c of s.destroy === "both" ? [a, b] : s.destroy === "sender" ? [a] : s.destroy === "receiver" ? [b] : []) {
    if (c.destroyed !== undefined) continue
    c.destroyed = key
    L.crosses.push({ col: c, item: key, dy: lineDy + CROSS_DROP })
  }
}

export const message = (L: Lay, s: Message, i: number, key: string) => {
  const a = L.colOf.get(s.from)
  const b = L.colOf.get(s.to)
  if (a === undefined || b === undefined) return dangling(L, i, a ? "to" : "from", "message", a ? s.to : s.from)
  involve(L, a, b)
  const self = a === b
  const { label, creates, lineDy, height } = rowSize(L, s, key, [b, self])
  const { number, by: numberedBy } = L.nums.of.get(i) ?? { number: undefined, by: undefined }
  const starting = startingOf(L, s, i)
  const [span, width] = across(L, [a, b, self], [label, number, starting, creates])
  row(L, key, height, span, width)
  if (creates) b.created = key
  if (creates) L.items.push(item(b.key, { on: b.key }, { on: key, side: "after", gap: lineDy - b.h / 2 }, b.w, b.h))
  const depths = { fromDepth: activeOf(L, a).length, toDepth: activeOf(L, b).length + starting }
  const unplaced = { lineDy, y: 0, labelX: 0, labelY: 0, crosses: false }
  const plan: MessagePlan = { key, step: s, a, b, label, number, numberedBy, ...depths, ...unplaced }
  L.messages.push(plan)
  for (const f of L.open) f.within.push(plan)
  const arrival = self ? lineDy + SELF_H : lineDy
  const ended = s.deactivate === true ? activeOf(L, a).pop() : undefined
  if (ended !== undefined) ended.end = { item: key, dy: lineDy }
  if (s.activate === true) bar(L, b, key, { item: key, dy: arrival })
  destroys(L, s, [a, b], key, lineDy)
  L.last = { item: key, dy: arrival }
}

export const note = (L: Lay, s: Note, i: number, key: string) => {
  const at = L.colOf.get(s.at)
  const and = s.and === undefined ? undefined : L.colOf.get(s.and)
  if (at === undefined || (s.and !== undefined && and === undefined)) {
    return dangling(L, i, at ? "and" : "at", "note", at ? s.and ?? "" : s.at)
  }
  involve(L, at, and)
  const label = L.measure(s.text, L.fonts.note, Math.min(s.wrap ? L.wrapEm : Infinity, L.narrow ? L.full : Infinity))
  const w = label.box.width + 2 * NOTE_INLINE
  const h = label.box.height + 2 * NOTE_PAD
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

export const activation = (L: Lay, s: Kinded<"activate" | "deactivate">, i: number, key: string) => {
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
  L.problems.push(Problem.make("omitted", Part.pointer(["steps", L.keys[i] ?? ""]), message))
}

/** A block's or branch's first row: a tag with the kind and the label after it. */
const opening = (L: Lay, kind: string, text: string | undefined) => {
  const tag = L.measure(kind, L.fonts.tag)
  const wrap = L.narrow ? L.full - tag.box.width - 48 : Infinity
  const label = text === undefined || text === "" ? undefined : L.measure(text, L.fonts.frame, wrap)
  const need = 2 * START + tag.box.width + 2 * TAG_PAD + 8 + (label?.box.width ?? 0)
  return { tag, label, need, height: OPEN + Math.max(TAG_H, label?.box.height ?? 0) }
}

export const branch = (L: Lay, s: Branch, i: number, key: string) => {
  const f = L.open.at(-1)
  if (f === undefined) {
    const message = `the ${s.type} ${L.keys[i]} is in no block; it is not drawn`
    return void L.problems.push(Problem.make("omitted", Part.pointer(["steps", L.keys[i] ?? ""]), message))
  }
  const o = opening(L, s.type, s.label)
  f.dividers.push({ key, tag: o.tag, label: o.label, y: 0 })
  f.need = Math.max(f.need, o.need)
  row(L, key, o.height, { on: first(L) }, 0)
  L.last = undefined
}

export const block = (L: Lay, b: Block, key: string) => {
  const o = b.type === "rect" ? undefined : opening(L, b.type, b.label)
  const tag = o?.tag
  const label = o?.label
  const need = o?.need ?? 0
  const depth = L.open.length
  const empty = { dividers: [], within: [], inner: [], min: undefined, max: undefined, x: 0, y: 0, w: 0, h: 0 }
  const f: FramePlan = { key, step: b, depth, tag, label, pad: FRAME_PAD, need, ...empty }
  Array.forEach(L.open, (g, k) => {
    g.pad = Math.max(g.pad, FRAME_PAD + (depth - k) * FRAME_NEST)
  })
  L.frames.push(f)
  L.open.push(f)
  row(L, key, o?.height ?? 8, { on: first(L) }, 0)
  L.last = undefined
}
