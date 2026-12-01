/**
 * A sequence drawn as marks: columns for the participants, a lifeline down each, messages across between them
 * in time order, activation bars on the lifelines, notes, and frames around blocks of messages.
 *
 * The layout is Pele's: every message and note says how far apart the columns it touches must stand, the columns
 * are spread by what they need, and rows are placed top to bottom. Ours puts each part in a mark with an id that
 * stays the same when the diagram changes around it:
 *
 * - participant:<id>, with its label, its foot (participant:<id>:foot) and its lifeline (lifeline:<id>);
 * - message:<from>><to>:<words> with its label (message:<key>:label), head (message:<key>:head) and number
 *   (number:<key>), and note:<words>;
 * - block:<kind> <label> with its tab, its label and its dividers (named by their conditions), and box:<label> for
 *   a group of participants;
 * - activation:<id>, a bar of that participant's lifeline, or activation:<id>:<key> for one a message's `+` starts.
 *
 * Each is a name, never a place, and two of one name are numbered `#2` and on in the order of the text.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/sequence/render.ts, actors.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import * as Parts from "../picture/Parts.ts"
import * as Sanitize from "../picture/Sanitize.ts"
import * as Label from "../../text/Label.ts"
import * as Mark from "../../model/Mark.ts"
import type { Mark as MarkType, Of, Segment, Words } from "../../model/Mark.ts"
import * as Measure from "../text/Measure.ts"
import * as Pictures from "../../picture/Picture.ts"
import type { Drawing } from "../../draw/Type.ts"
import * as Forming from "../draw/Forming.ts"
import type { Arrow, Item, Kind, Options, Participant, Sequence } from "../../types/Sequence.ts"

// ---------------------------------------------------------------------------------------------- the rows

/** The block an open, a divider and a close belong to. */
type FrameInfo = {
  ordinal: number
  /** The block's name in its marks' ids: its kind and its label. */
  key: string
  kind: string
  label: string | undefined
  color: string | undefined
  of: Of
}

/** One step of the diagram in time order, flattened out of its blocks: what Mermaid calls a message list. */
type Row =
  | Readonly<{
    type: "line"
    of: Of
    index: number
    /** The message's name in its marks' ids: its ends and its words. */
    key: string
    from: string
    to: string
    text: string
    wrap: boolean
    arrow: Arrow | undefined
    connect: "sender" | "receiver" | "both" | undefined
    creates: boolean
    destroys: "sender" | "receiver" | "both" | undefined
  }>
  | Readonly<{ type: "note"; of: Of; index: number; key: string; side: "left" | "right" | "over"; at: ReadonlyArray<string>; text: string; wrap: boolean }>
  | Readonly<{ type: "activate" | "deactivate"; of: Of; id: string; key: string }>
  | Readonly<{ type: "numbering"; start: number | undefined; step: number | undefined; visible: boolean }>
  | Readonly<{ type: "open"; frame: FrameInfo }>
  | Readonly<{ type: "divider"; frame: FrameInfo; label: string | undefined; of: Of; key: string }>
  | Readonly<{ type: "close"; frame: FrameInfo }>

/** The items in time order as rows, a block's open and close around what it holds. */
const rows = (model: Sequence): ReadonlyArray<Row> => {
  const out: Array<Row> = []
  let lines = 0
  let notes = 0
  let blocks = 0
  const go = (items: ReadonlyArray<Item>, path: Of): void => {
    items.forEach((item, index) => {
      const here: Of = [...path, index]
      switch (item.type) {
        case "message":
          out.push({
            type: "line",
            of: here,
            index: lines++,
            key: "",
            from: item.from,
            to: item.to,
            text: item.text ?? "",
            wrap: item.wrap === true,
            arrow: item.arrow,
            connect: item.connect,
            creates: item.creates === true,
            destroys: item.destroys
          })
          if (item.activates === true) out.push({ type: "activate", of: here, id: item.to, key: "" })
          if (item.deactivates === true) out.push({ type: "deactivate", of: here, id: item.from, key: "" })
          break
        case "note":
          out.push({ type: "note", of: here, index: notes++, key: "", side: item.side, at: item.at, text: item.text, wrap: item.wrap === true })
          break
        case "activate":
        case "deactivate":
          out.push({ type: item.type, of: here, id: item.participant, key: "" })
          break
        case "numbering":
          out.push({ type: "numbering", start: item.start, step: item.step, visible: item.off !== true })
          break
        case "highlight": {
          const frame: FrameInfo = { ordinal: blocks++, key: "", kind: "highlight", label: undefined, color: item.color, of: here }
          out.push({ type: "open", frame })
          go(item.items, [...here, "items"])
          out.push({ type: "close", frame })
          break
        }
        case "block": {
          const frame: FrameInfo = { ordinal: blocks++, key: "", kind: item.kind, label: item.label, color: undefined, of: here }
          out.push({ type: "open", frame })
          go(item.items, [...here, "items"])
          item.branches?.forEach((branch, at) => {
            out.push({ type: "divider", frame, label: branch.label, of: [...here, "branches", at], key: "" })
            go(branch.items, [...here, "branches", at, "items"])
          })
          out.push({ type: "close", frame })
          break
        }
      }
    })
  }
  go(model.items, ["items"])
  return named(out)
}

/**
 * The rows with each part's name for its marks' ids, never its place: a message by its ends and its words, a note by
 * its words, a block by its kind and its label as Mermaid writes them, an else by its condition within its block,
 * and an activation by its participant, with the message that starts it where a message's `+` does. Two of one name
 * are numbered in the order of the text.
 */
const named = (rows: ReadonlyArray<Row>): ReadonlyArray<Row> => {
  const lines = Parts.numbered(rows.flatMap((row) => (row.type === "line" ? [`${Parts.escaped(row.from)}>${Parts.escaped(row.to)}:${Parts.escaped(row.text)}`] : [])))
  const notes = Parts.named(rows.flatMap((row) => (row.type === "note" ? [row.text] : [])))
  const blocks = Parts.numbered(rows.flatMap((row) => (row.type === "open" ? [row.frame.label === undefined || row.frame.label === "" ? row.frame.kind : `${row.frame.kind} ${Parts.escaped(row.frame.label)}`] : [])))
  for (const row of rows) if (row.type === "open") row.frame.key = blocks[row.frame.ordinal] ?? ""
  let after: Readonly<{ of: Of; key: string }> | undefined
  const starts: Array<string> = []
  const elses = new Map<FrameInfo, Array<string>>()
  for (const row of rows) {
    if (row.type === "line") after = { of: row.of, key: lines[row.index] ?? "" }
    if (row.type === "activate") starts.push(after !== undefined && after.of === row.of ? `${Parts.escaped(row.id)}:${after.key}` : Parts.escaped(row.id))
    if (row.type === "divider") elses.set(row.frame, [...(elses.get(row.frame) ?? []), row.label ?? ""])
  }
  const activations = Parts.numbered(starts)
  const conditions = new Map([...elses].map(([frame, labels]) => [frame, Parts.named(labels)] as const))
  let activation = 0
  const seen = new Map<FrameInfo, number>()
  return rows.map((row): Row => {
    switch (row.type) {
      case "line":
        return { ...row, key: lines[row.index] ?? "" }
      case "note":
        return { ...row, key: notes[row.index] ?? "" }
      case "activate":
        return { ...row, key: activations[activation++] ?? "" }
      case "divider": {
        const at = seen.get(row.frame) ?? 0
        seen.set(row.frame, at + 1)
        return { ...row, key: conditions.get(row.frame)?.[at] ?? "" }
      }
      default:
        return row
    }
  })
}

/** The number each message line carries, whether or not it is shown, counted as Mermaid counts while it draws. */
const numbered = (
  list: ReadonlyArray<Row>,
  always: boolean
): Readonly<{ index: ReadonlyArray<number>; shown: ReadonlyArray<boolean> }> => {
  const index: Array<number> = []
  const shown: Array<boolean> = []
  let current = 1
  let step = 1
  let visible = false
  list.forEach((row, at) => {
    index[at] = Number.NaN
    shown[at] = false
    if (row.type === "numbering") {
      current = row.start || current
      step = row.step || step
      visible = row.visible
    } else if (row.type === "line") {
      index[at] = current
      shown[at] = visible || always
      current = Math.round((current + step) * 100) / 100
    }
  })
  return { index, shown }
}

/** What `numbered` gives: each row's number, and whether it is shown. */
type Numbering = ReturnType<typeof numbered>

// ---------------------------------------------------------------------------------------------- arrows

type Head = "arrow" | "none" | "cross" | "async" | "half" | "stick"

type Style = Readonly<{ dotted: boolean; head: Head; atSender: boolean; atReceiver: boolean; bottom: boolean }>

const styleOf = (arrow: Arrow | undefined): Style => {
  const ends = arrow?.ends ?? "receiver"
  return {
    dotted: arrow?.line === "dotted",
    head: arrow?.head ?? "arrow",
    atSender: ends !== "receiver",
    atReceiver: ends !== "sender",
    bottom: arrow?.side === "bottom"
  }
}

// ---------------------------------------------------------------------------------------------- the sizes

const PRESS = 24
const ARROW = 8
const MSG_PAD = 12
const SELF_W = 28
const SELF_H = 22
const ACT_W = 10
const ACT_STEP = 4
const ACT_MIN = 14
const NOTE_GAP = 10
const NOTE_OVER = 16
const FRAME_PAD = 20
const FRAME_NEST = 10
const TAB_H = 20
const FRAME_TEXT = 240
const BADGE_H = 16
const CENTRAL_R = 4
const ACTOR_MARGIN = 40
const MIN_W = 64
const WRAP_W = 160
const BOX_PAD = 10
const NOTE_PAD = 10
const PAD_X = 16
const PAD_Y = 10
const GLYPH = 34
const GLYPH_GAP = 4
const STACK = 5
const CAP = 6
const PAD = 12

/*
 * Three sizes of ours that differ from Pele's. The library no longer follows Pele, and on Nov 15, 2026 the user
 * kept each as it is.
 */

/**
 * How much larger than a participant's name the title is set, in bold: 16 pixels at the default 14. That makes it
 * the largest words in the drawing, over the names as a heading. Pele sets its title at the names' size.
 */
const TITLE_SCALE = 1.15

/**
 * The least width of a note, in pixels. A note is as wide as its words and `NOTE_PAD` at each side, and never
 * under this, so a note saying "a" is 40 across. Pele has no least width and draws that note 27 across.
 */
const NOTE_LEAST = 40

/**
 * The room a message with no words keeps for them, under the 8 every message has over its words, so its line is
 * 14 under the line before. Pele keeps the same 6 under its own 14 over a message, so its line is 20 under.
 */
const NO_WORDS = 6

const FIGURES: ReadonlySet<Kind> = new Set<Kind>(["actor", "boundary", "control", "entity", "database"])

const isFigure = (kind: Kind): boolean => FIGURES.has(kind)

// ---------------------------------------------------------------------------------------------- drawing

/**
 * A participant's column. `w` and `h` are its head's size, `x` is where its lifeline stands and `top` is its
 * head's top. `createAt` and `destroyAt` are the rows of the messages that create and destroy it, -1 for none. Its
 * lifeline runs from `lifeStart` to `lifeEnd`, which is -1 until a message destroys it. `activations` are its bars
 * still open.
 */
type Col = {
  id: string
  index: number
  participant: Participant
  kind: Kind
  label: Words
  w: number
  h: number
  x: number
  createAt: number
  destroyAt: number
  top: number
  lifeStart: number
  lifeEnd: number
  activations: Array<{ start: number; of: Of; key: string }>
}

/**
 * A block's frame. `x0` and `x1` are its sides and `top` is its top. `title` is its label, and `tabW` the width of
 * the tab its kind is written in. `dividers` are the rows that start its branches, the block's own row first. For
 * each else, in order, `dividerY` is where its line is drawn, `dividerLabels` its condition and `dividerOf` what it
 * names in the model.
 */
type Frame = {
  info: FrameInfo
  x0: number
  x1: number
  top: number
  title: Words
  tabW: number
  dividers: Array<number>
  dividerY: Array<number>
  dividerLabels: Array<Words>
  dividerOf: Array<Of>
  dividerKeys: Array<string>
}

/**
 * What a message or a note is drawn from: the columns of the two participants it joins or names, `a` and `b`, and
 * its words. A note also has where it starts across the page, `x`, and how wide it is, `w`.
 */
type View = { kind: "line" | "self" | "note"; a: number; b: number; label: Words; x: number; w: number }

/**
 * A stretch of neighbouring columns that one box is drawn around. A box whose members are not all neighbours has
 * several, and `nth` counts them. `grow` is how far past its columns the title pushes each side of the box.
 */
type Run = { box: number; first: number; last: number; title: Words; grow: number; nth: number }

/** A number kept to a tenth of a pixel. */
const ROUND = (value: number): number => Math.round(value * 10) / 10

/** Words alone, in a box of their own. */
const wordsBox = (id: string, role: string, of: Of, x: number, y: number, w: number, h: number, label: Words, extra: Partial<MarkType> = {}): MarkType => ({
  id,
  role,
  of,
  shape: { type: "text", x: ROUND(x), y: ROUND(y), width: ROUND(w), height: ROUND(h) },
  words: label,
  ...extra
})

/** A participant's head with its top at `top`, or its foot there: its shape for its kind, and its label. */
const participantMarks = (c: Col, top: number, foot: boolean): ReadonlyArray<MarkType> => {
  const id = `participant:${c.id}${foot ? ":foot" : ""}`
  const of: Of = ["participants", c.index]
  const cx = c.x
  const out: Array<MarkType> = []
  const at = (dy: number): number => ROUND(top + dy)
  const shape = { fill: "raised", stroke: "line" } as const
  const stroke = { stroke: "line" } as const
  const label = (cy: number, width = c.label.width): MarkType => wordsBox(`${id}:label`, "participant-label", of, cx - width / 2, cy - c.label.height / 2, width, c.label.height, c.label)
  const lines = (segments: ReadonlyArray<Segment>): MarkType => ({ id: `${id}:lines`, role: "participant", kind: c.kind, of, shape: { type: "path", segments }, ...stroke })
  switch (c.kind) {
    case "actor":
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "ellipse", cx, cy: at(7), rx: 6, ry: 6 }, ...shape })
      out.push(lines([["M", cx, at(13)], ["L", cx, at(24)], ["M", cx - 10, at(17)], ["L", cx + 10, at(17)], ["M", cx - 8, at(34)], ["L", cx, at(24)], ["L", cx + 8, at(34)]]))
      out.push(label(top + GLYPH + GLYPH_GAP + c.label.height / 2))
      break
    case "boundary":
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "ellipse", cx: cx + 3, cy: at(17), rx: 11, ry: 11 }, ...shape })
      out.push(lines([["M", cx - 19, at(6)], ["L", cx - 19, at(28)], ["M", cx - 19, at(17)], ["L", cx - 8, at(17)]]))
      out.push(label(top + GLYPH + GLYPH_GAP + c.label.height / 2))
      break
    case "control":
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "ellipse", cx, cy: at(21), rx: 11, ry: 11 }, ...shape })
      out.push(lines([["M", cx + 5, at(5)], ["L", cx - 1, at(10)], ["L", cx + 5, at(15)]]))
      out.push(label(top + GLYPH + GLYPH_GAP + c.label.height / 2))
      break
    case "entity":
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "ellipse", cx, cy: at(15), rx: 11, ry: 11 }, ...shape })
      out.push(lines([["M", cx - 11, at(30)], ["L", cx + 11, at(30)]]))
      out.push(label(top + GLYPH + GLYPH_GAP + c.label.height / 2))
      break
    case "database": {
      const l = cx - 14
      const r = cx + 14
      const body: Array<Segment> = [
        ["M", l, at(7)],
        ["L", l, at(27)],
        ...Mark.Path.arc(cx, at(27), 14, 270, 90, false, 5),
        ["L", r, at(7)],
        ...Mark.Path.arc(cx, at(7), 14, 90, -90, false, 5),
        ["Z"]
      ]
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "path", segments: body }, ...shape })
      out.push(lines(Mark.Path.arc(cx, at(7), 14, 270, 90, true, 5)))
      out.push(label(top + GLYPH + GLYPH_GAP + c.label.height / 2))
      break
    }
    case "collections": {
      const bw = c.w - STACK
      const bh = c.h - STACK
      const left = cx - c.w / 2
      out.push({ id: `${id}:back`, role: "participant", kind: c.kind, of, shape: { type: "box", x: ROUND(left + STACK), y: ROUND(top), width: ROUND(bw), height: ROUND(bh), radius: 6 }, ...shape })
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "box", x: ROUND(left), y: ROUND(top + STACK), width: ROUND(bw), height: ROUND(bh), radius: 6 }, ...shape, words: c.label })
      break
    }
    case "queue": {
      const left = cx - c.w / 2
      const l = left + CAP
      const r = left + c.w - CAP
      const ry = c.h / 2
      const body: Array<Segment> = [
        ["M", l, top],
        ["L", r, top],
        ...Mark.Path.arc(r, top + ry, CAP, 0, 180, false, ry),
        ["L", l, top + c.h],
        ...Mark.Path.arc(l, top + ry, CAP, 180, 360, false, ry),
        ["Z"]
      ]
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "path", segments: body }, ...shape })
      out.push(lines(Mark.Path.arc(r, top + ry, CAP, 0, -180, true, ry)))
      out.push(wordsBox(`${id}:label`, "participant-label", of, left + CAP, top, c.w - 2 * CAP, c.h, c.label))
      break
    }
    default:
      out.push({ id, role: "participant", kind: c.kind, of, shape: { type: "box", x: ROUND(cx - c.w / 2), y: ROUND(top), width: ROUND(c.w), height: ROUND(c.h), radius: 6 }, ...shape, words: c.label })
  }
  return out
}

/**
 * Where a message meets a participant from its left, and from its right: the lifeline, or the side of the bar when
 * the participant is active, or would be with `extra` more activations.
 */
const leftEdge = (c: Col, extra = 0): number => (c.activations.length + extra > 0 ? c.x - ACT_W / 2 : c.x)
const rightEdge = (c: Col, extra = 0): number => {
  const depth = c.activations.length + extra
  return depth > 0 ? c.x + ACT_W / 2 + (depth - 1) * ACT_STEP : c.x
}

/** Ends a participant's latest activation at `end`, puts its bar among the marks, and says where the bar ends. */
const endActivation = (c: Col, end: number, into: Array<MarkType>): number => {
  const open = c.activations.pop()
  if (open === undefined) return end
  const bottom = Math.max(end, open.start + ACT_MIN)
  const x = c.x - ACT_W / 2 + c.activations.length * ACT_STEP
  into.push({
    id: `activation:${open.key}`,
    role: "activation",
    of: open.of,
    shape: { type: "box", x: ROUND(x), y: ROUND(open.start), width: ACT_W, height: ROUND(bottom - open.start), radius: 2 },
    fill: "raised",
    stroke: "line"
  })
  return bottom
}

/**
 * Ends a participant's lifeline under the message at `lineY` that destroys it: a cross among the marks, and where
 * the cross ends.
 */
const destroy = (c: Col, lineY: number, into: Array<MarkType>): number => {
  const cy = lineY + 16
  c.lifeEnd = cy
  into.push({
    id: `participant:${c.id}:destroy`,
    role: "destroy",
    of: ["participants", c.index],
    shape: Mark.Path.line([{ x: c.x - 6, y: cy - 6 }, { x: c.x + 6, y: cy + 6 }]),
    stroke: "muted",
    strokeWidth: 1.5
  })
  into.push({
    id: `participant:${c.id}:destroy:2`,
    role: "destroy",
    of: ["participants", c.index],
    shape: Mark.Path.line([{ x: c.x + 6, y: cy - 6 }, { x: c.x - 6, y: cy + 6 }]),
    stroke: "muted",
    strokeWidth: 1.5
  })
  return cy + 6
}

/**
 * A message's head with its point at (x, y), lying back from the point against `dir`: its shapes, and whether each
 * is filled. `up` says which side of the line half a head is on.
 */
const heads = (style: Head, x: number, y: number, dir: number, up: number): ReadonlyArray<{ shape: MarkType["shape"]; filled: boolean }> => {
  switch (style) {
    case "arrow": {
      const half = ARROW * 0.42
      return [{ shape: Mark.Path.polygon([{ x, y }, { x: x - dir * ARROW, y: y + half }, { x: x - dir * ARROW, y: y - half }]), filled: true }]
    }
    case "cross": {
      const cx = x - dir * 4
      return [{ shape: { type: "path", segments: [["M", cx - 3.5, y - 3.5], ["L", cx + 3.5, y + 3.5], ["M", cx - 3.5, y + 3.5], ["L", cx + 3.5, y - 3.5]] }, filled: false }]
    }
    case "async":
      return [{ shape: Mark.Path.line([{ x: x - dir * ARROW, y: y - 4.5 }, { x, y }, { x: x - dir * ARROW, y: y + 4.5 }]), filled: false }]
    case "half":
      return [{ shape: Mark.Path.polygon([{ x, y }, { x: x - dir * ARROW, y: y + up * 4.5 }, { x: x - dir * ARROW, y }]), filled: true }]
    case "stick":
      return [{ shape: Mark.Path.line([{ x, y }, { x: x - dir * ARROW, y: y + up * 5 }]), filled: false }]
    case "none":
      return []
  }
}
/** How far short of its head's point a message's line stops, so that the line doesn't show past the point. */
const trim = (head: Head): number => (head === "arrow" ? ARROW - 1 : head === "cross" ? 4 : 0)

const LINE_TONE = "fg"

/** A head's shapes as marks of its message. */
const lineMarks = (id: string, of: Of, kind: string, items: ReadonlyArray<{ shape: MarkType["shape"]; filled: boolean }>, suffix: string): ReadonlyArray<MarkType> =>
  items.map((item, k) => ({
    id: `${id}:${suffix}${items.length > 1 ? `:${k}` : ""}`,
    role: "marker",
    of,
    kind,
    shape: item.shape,
    ...(item.filled ? { fill: LINE_TONE, stroke: LINE_TONE, strokeWidth: 0.5 } : { stroke: LINE_TONE, strokeWidth: 1.25 })
  }))

/**
 * How a sequence is spaced: at its natural width; tight, its lifelines closer and its words wrapped to fit between
 * them; or in rows, its lifelines spaced by their heads alone across the room and each message's words set across
 * the whole room over its arrow, so that a phone reads them at body size.
 */
type Spacing = "natural" | "tight" | "rows"

/** The sizes one drawing is made at, for its spacing and its words' size, with how its words are measured and laid out. */
type Sizes = Readonly<{
  inRows: boolean
  inner: number
  size: number
  actorMargin: number
  minW: number
  padX: number
  msgPad: number
  framePad: number
  wrapW: number
  frameText: number
  small: number
  tiny: number
  measure: Measure.Measure
  words: (raw: string | undefined, fontSize: number, wrap: boolean, width?: number, place?: "start" | "middle", weight?: number) => Words
}>

/** The sizes a model is drawn at, for one spacing and what the caller asked for. */
const sizesOf = (model: Sequence, options: Drawing, spacing: Spacing): Sizes => {
  const tight = spacing !== "natural"
  const inRows = spacing === "rows"
  const inner = (options.room ?? 320) - 2 * PAD
  const size = options.size ?? 14
  const actorMargin = tight ? 8 : ACTOR_MARGIN
  const minW = tight ? 48 : MIN_W
  const padX = tight ? 8 : PAD_X
  const msgPad = tight ? 6 : MSG_PAD
  const framePad = tight ? 12 : FRAME_PAD
  const wrapW = inRows ? Math.max(32, inner - 24) : tight ? Math.min(WRAP_W, Math.max(32, ((options.room ?? 320) - 2 * PAD) / Math.max(1, model.participants.length) - actorMargin - 24)) : WRAP_W
  const frameText = tight ? Math.min(FRAME_TEXT, wrapW) : FRAME_TEXT
  const small = Math.round(size * 0.9)
  const tiny = Math.max(9, Math.round(size * 0.78))
  const measure = options.measure ?? Measure.DEFAULT

  const words = (raw: string | undefined, fontSize: number, wrap: boolean, width = wrapW, place: "start" | "middle" = "middle", weight?: number): Words => {
    if (raw === undefined || raw === "") return { size: fontSize, lineHeight: 0, align: place, lines: [], width: 0, height: 0 }
    // A line breaks between words, and inside one only when it is wider than a line could ever be.
    const longest = raw.split(/\s+/).reduce((most, word) => Math.max(most, measure(Label.plain(word), { size: fontSize, ...(weight === undefined ? {} : { weight }) })), 0)
    const room = Math.max(width, Math.min(longest, 2 * WRAP_W))
    return Label.layout(raw, { size: fontSize, measure, icons: options.icons, math: options.math, maxWidth: wrap || tight ? room : Infinity, align: place, ...(weight === undefined ? {} : { weight }) })
  }
  return { inRows, inner, size, actorMargin, minW, padX, msgPad, framePad, wrapW, frameText, small, tiny, measure, words }
}

/**
 * The participants a sequence shows, as columns in the order of the model: each with its head's size and the rows
 * where a message creates it and destroys it. And the column each participant's id has.
 */
const columnsOf = (model: Sequence, list: ReadonlyArray<Row>, sizes: Sizes): Readonly<{ cols: ReadonlyArray<Col>; colOf: ReadonlyMap<string, number> }> => {
  const { size, minW, padX, words } = sizes
  const conf = model.options ?? {}
  const count = list.length

  const used = new Set<string>()
  if (conf.hideUnused === true) {
    for (const row of list) {
      if (row.type === "line") used.add(row.from).add(row.to)
      else if (row.type === "note") row.at.forEach((id) => used.add(id))
      else if (row.type === "activate" || row.type === "deactivate") used.add(row.id)
    }
  }

  const nextLine = Array.from({ length: count + 1 }, () => -1)
  for (let i = count - 1; i >= 0; i--) nextLine[i] = list[i]?.type === "line" ? i : (nextLine[i + 1] ?? -1)

  // Where a participant is created and destroyed, in rows: the creating row's message, and the destroying row's.
  const createdAt = new Map<string, number>()
  const destroyedAt = new Map<string, number>()
  list.forEach((row, at) => {
    if (row.type !== "line") return
    if (row.creates && !createdAt.has(row.to)) createdAt.set(row.to, at)
    if (row.destroys === "sender" || row.destroys === "both") destroyedAt.set(row.from, at)
    if (row.destroys === "receiver" || row.destroys === "both") destroyedAt.set(row.to, at)
  })

  const cols: Array<Col> = []
  const colOf = new Map<string, number>()
  model.participants.forEach((participant, index) => {
    if (conf.hideUnused === true && !used.has(participant.id)) return
    if (colOf.has(participant.id)) return
    const kind = participant.kind ?? "participant"
    const label = words(participant.label ?? participant.id, size, participant.wrap === true)
    const figure = isFigure(kind)
    const extra = kind === "collections" ? STACK : kind === "queue" ? 2 * CAP : 0
    colOf.set(participant.id, cols.length)
    const minH = Math.round(size * 1.5) + 20
    cols.push({
      id: participant.id,
      index,
      participant,
      kind,
      label,
      w: figure ? Math.max(40, label.width + 8) : Math.max(minW, label.width + 2 * padX) + extra,
      h: figure ? GLYPH + (label.height > 0 ? GLYPH_GAP + label.height : 0) : Math.max(minH, label.height + 2 * PAD_Y) + (kind === "collections" ? STACK : 0),
      x: 0,
      createAt: createdAt.get(participant.id) ?? -1,
      destroyAt: destroyedAt.get(participant.id) ?? -1,
      top: 0,
      lifeStart: 0,
      lifeEnd: -1,
      activations: [],
    })
  })
  // A creating or destroying row only counts at the message that really holds it.
  for (const col of cols) {
    const created = col.createAt
    const row = created < 0 ? undefined : list[created]
    if (row?.type !== "line" || row.to !== col.id || nextLine[created] !== created) col.createAt = -1
    const destroyed = col.destroyAt
    const gone = destroyed < 0 ? undefined : list[destroyed]
    if (gone?.type !== "line" || (gone.to !== col.id && gone.from !== col.id)) col.destroyAt = -1
  }
  return { cols, colOf }
}

/** How wide the badge of a row's number is, or nothing where the row shows no number. */
const badgeWidth = (i: number, numbering: Numbering, { measure, tiny }: Sizes): number => (numbering.shown[i] === true ? Math.max(BADGE_H, measure(String(numbering.index[i]), { size: tiny }) + 8) : 0)

/**
 * What each message and note is drawn from, by its row: its words and the two columns it joins. And how far apart
 * each needs two columns to stand: the most any of them asks of a pair, kept under the first column's place times
 * the count of columns, plus the second's.
 */
const viewsOf = (
  list: ReadonlyArray<Row>,
  numbering: Numbering,
  cols: ReadonlyArray<Col>,
  colOf: ReadonlyMap<string, number>,
  sizes: Sizes
): Readonly<{ views: ReadonlyArray<View | undefined>; needs: ReadonlyMap<number, number> }> => {
  const { inRows, msgPad, small, words } = sizes
  const count = list.length
  const last = cols.length - 1
  const needs = new Map<number, number>()
  const need = (lo: number, hi: number, width: number): void => {
    if (lo < 0 || hi > last) return
    const key = lo * cols.length + hi
    if ((needs.get(key) ?? 0) < width) needs.set(key, width)
  }
  const col = (id: string | undefined): number | undefined => (id === undefined ? undefined : colOf.get(id))

  const views = Array.from<View | undefined>({ length: count })
  for (let i = 0; i < count; i++) {
    const row = list[i]
    if (row === undefined) continue
    if (row.type === "note") {
      const a = col(row.at[0])
      const b = col(row.at[row.at.length - 1])
      if (a === undefined || b === undefined) continue
      const label = words(row.text, small, row.wrap)
      // A note that draws nothing, such as one of an icon the page has no drawing for, is no note and takes no room,
      // as a line's label of one draws no pill.
      if (Label.empty(label)) continue
      const w = Math.max(label.width + 2 * NOTE_PAD, NOTE_LEAST)
      if (inRows) {
        // In rows a note is set across the room, and its lifelines are spaced by their heads alone.
      } else if (row.side === "left") need(a - 1, a, w + 2 * NOTE_GAP + ACT_W)
      else if (row.side === "right") need(a, a + 1, w + 2 * NOTE_GAP + ACT_W)
      else if (a === b) {
        need(a - 1, a, w / 2 + NOTE_GAP)
        need(a, a + 1, w / 2 + NOTE_GAP)
      } else need(Math.min(a, b), Math.max(a, b), w - 2 * NOTE_OVER)
      views[i] = { kind: "note", a, b, label, x: 0, w }
    } else if (row.type === "line") {
      const a = col(row.from)
      const b = col(row.to)
      if (a === undefined || b === undefined) continue
      const label = words(row.text, small, row.wrap)
      const badge = badgeWidth(i, numbering, sizes)
      const wide = Math.max(label.width, label.width > 0 ? PRESS - 8 : 0)
      if (a === b) {
        if (!inRows) need(a, a + 1, SELF_W + 8 + wide + 16 + ACT_W + badge)
        views[i] = { kind: "self", a, b, label, x: 0, w: 0 }
      } else {
        const bCol = cols[b]
        const created = bCol?.createAt === i ? (bCol.w) / 2 : 0
        const central = row.connect === undefined ? 0 : 4 * CENTRAL_R
        need(Math.min(a, b), Math.max(a, b), inRows ? ACT_W + badge + created + central + 2 * msgPad : wide + 2 * msgPad + ACT_W + badge + created + central)
        views[i] = { kind: "line", a, b, label, x: 0, w: 0 }
      }
    }
  }
  return { views, needs }
}

/**
 * Stands the columns across the page, and says the stretches of them each box is drawn around. Two columns are as
 * far apart as their heads and what is said between them need. A message across several widens each gap it crosses
 * by an equal share of what is missing. In rows the columns share out the room. A box's stretch gets the room its
 * title needs.
 */
const spaceColumns = (model: Sequence, cols: ReadonlyArray<Col>, needs: ReadonlyMap<number, number>, sizes: Sizes): ReadonlyArray<Run> => {
  const { inRows, inner, actorMargin, small, words } = sizes
  const last = cols.length - 1
  const boxOfParticipant = new Map<string, number>()
  model.boxes?.forEach((box, index) => box.members.forEach((member) => boxOfParticipant.set(member, index)))

  const runs: Array<Run> = []
  const nth = new Map<number, number>()
  for (let i = 0; i <= last; i++) {
    const box = boxOfParticipant.get(cols[i]?.id ?? "")
    const run = runs[runs.length - 1]
    if (box !== undefined && run !== undefined && run.box === box && run.last === i - 1) run.last = i
    else if (box !== undefined) {
      const source = model.boxes?.[box]
      const at = nth.get(box) ?? 0
      nth.set(box, at + 1)
      runs.push({ box, first: i, last: i, title: words(source?.label, small, source?.wrap === true), grow: 0, nth: at })
    }
  }

  const gaps = Array.from({ length: Math.max(last, 0) }, () => 0)
  for (let i = 0; i < last; i++) {
    const left = cols[i]
    const right = cols[i + 1]
    if (left === undefined || right === undefined) continue
    const lb = boxOfParticipant.get(left.id)
    const rb = boxOfParticipant.get(right.id)
    const boxed = lb !== rb ? (lb !== undefined ? BOX_PAD : 0) + (rb !== undefined ? BOX_PAD : 0) : 0
    gaps[i] = Math.max(left.w / 2 + right.w / 2 + actorMargin + boxed, needs.get(i * cols.length + i + 1) ?? 0)
  }
  // A message across several lifelines widens each gap it crosses by an equal share of what is missing.
  const spans: Array<[number, number, number]> = []
  for (const [key, width] of needs) {
    const lo = Math.floor(key / cols.length)
    const hi = key % cols.length
    if (hi - lo > 1) spans.push([lo, hi, width])
  }
  spans.sort((p, q) => p[1] - p[0] - (q[1] - q[0]) || p[0] - q[0])
  for (const [lo, hi, width] of spans) {
    let total = 0
    for (let i = lo; i < hi; i++) total += gaps[i] ?? 0
    if (total >= width) continue
    const share = (width - total) / (hi - lo)
    for (let i = lo; i < hi; i++) gaps[i] = (gaps[i] ?? 0) + share
  }
  // In rows the lifelines share out the room, so the arrows run as far as they can.
  if (inRows && last > 0) {
    const span = inner - (cols[0]?.w ?? 0) / 2 - (cols[last]?.w ?? 0) / 2
    const total = gaps.reduce((sum, gap) => sum + gap, 0)
    if (total < span) for (let i = 0; i < last; i++) gaps[i] = (gaps[i] ?? 0) + (span - total) / last
  }
  const place = (): void => {
    for (let i = 1; i <= last; i++) {
      const before = cols[i - 1]
      const here = cols[i]
      if (before !== undefined && here !== undefined) here.x = before.x + (gaps[i - 1] ?? 0)
    }
  }
  place()
  for (const run of runs) {
    const first = cols[run.first]
    const end = cols[run.last]
    if (first === undefined || end === undefined) continue
    const inner = end.x + end.w / 2 - (first.x - first.w / 2)
    run.grow = Math.max(0, (run.title.width - inner) / 2)
    if (run.grow === 0) continue
    if (run.first > 0) gaps[run.first - 1] = (gaps[run.first - 1] ?? 0) + run.grow
    if (run.last < last) gaps[run.last] = (gaps[run.last] ?? 0) + run.grow
  }
  place()
  return runs
}

/** The left and right sides of the box around a stretch of columns. */
const boxEdges = (run: Run, cols: ReadonlyArray<Col>): [number, number] => {
  const first = cols[run.first]
  const end = cols[run.last]
  return [(first?.x ?? 0) - (first?.w ?? 0) / 2 - BOX_PAD - run.grow, (end?.x ?? 0) + (end?.w ?? 0) / 2 + BOX_PAD + run.grow]
}

/** Where a thing `w` wide starts, kept between the outer heads' edges in rows, as it is otherwise. */
const within = (x: number, w: number, cols: ReadonlyArray<Col>, inRows: boolean): number => {
  if (!inRows) return x
  const last = cols.length - 1
  const lo = (cols[0]?.x ?? 0) - (cols[0]?.w ?? 0) / 2
  const hi = (cols[last]?.x ?? 0) + (cols[last]?.w ?? 0) / 2
  return w >= hi - lo ? (lo + hi - w) / 2 : Math.min(Math.max(x, lo), hi - w)
}

/**
 * Each block's frame, by the block's number: how far across it reaches, around what it holds and wide enough for its
 * labels, with those labels laid out. On the way each note gets its place across the page, and a message or a note
 * that asked to wrap has its words laid out again at the room between its lifelines.
 */
const framesOf = (
  list: ReadonlyArray<Row>,
  numbering: Numbering,
  views: ReadonlyArray<View | undefined>,
  cols: ReadonlyArray<Col>,
  sizes: Sizes
): ReadonlyMap<number, Frame> => {
  const { inRows, msgPad, framePad, wrapW, frameText, small, tiny, measure, words } = sizes
  const count = list.length
  const last = cols.length - 1
  const frames = new Map<number, Frame>()
  const open: Array<Frame> = []
  const spanAll = (): [number, number] => (last < 0 ? [0, 120] : [(cols[0]?.x ?? 0) - framePad, (cols[last]?.x ?? 0) + framePad])
  const tabWidth = (kind: string): number => measure(kind, { size: tiny, weight: 600 }) + 14
  for (let i = 0; i < count; i++) {
    const row = list[i]
    if (row === undefined) continue
    const view = views[i]
    if (row.type === "open") {
      const frame: Frame = {
        info: row.frame,
        x0: Infinity,
        x1: -Infinity,
        top: 0,
        title: words(undefined, small, true),
        tabW: 0,
        dividers: [i],
        dividerY: [],
        dividerLabels: [],
        dividerOf: [],
        dividerKeys: []
      }
      frames.set(row.frame.ordinal, frame)
      open.push(frame)
    } else if (row.type === "divider") {
      open[open.length - 1]?.dividers.push(i)
    } else if (row.type === "close") {
      const frame = open.pop()
      if (frame === undefined) continue
      if (frame.x0 > frame.x1) [frame.x0, frame.x1] = spanAll()
      if (frame.info.kind !== "highlight") {
        frame.tabW = tabWidth(frame.info.kind)
        // A block grows to the right to give its texts up to FRAME_TEXT of width before they wrap.
        frame.dividers.forEach((at, k) => {
          const source = list[at]
          const raw = source?.type === "open" ? source.frame.label : source?.type === "divider" ? source.label : undefined
          const tab = k === 0 ? frame.tabW + 8 : 0
          const room = frame.x1 - frame.x0 - 16 - tab
          const label = raw === undefined || raw === "" ? words(undefined, small, true) : words(`[${raw}]`, small, true, Math.max(room, frameText), "start")
          if (label.width > room) frame.x1 += label.width - room
          if (k === 0) frame.title = label
          else {
            frame.dividerLabels.push(label)
            frame.dividerOf.push(source?.type === "divider" ? source.of : frame.info.of)
            frame.dividerKeys.push(source?.type === "divider" ? source.key : "")
          }
        })
      }
      const parent = open[open.length - 1]
      if (parent !== undefined) {
        parent.x0 = Math.min(parent.x0, frame.x0 - FRAME_NEST)
        parent.x1 = Math.max(parent.x1, frame.x1 + FRAME_NEST)
      }
    } else if (view !== undefined && (row.type === "line" || row.type === "note")) {
      const a = cols[view.a]
      const b = cols[view.b]
      if (a === undefined || b === undefined) continue
      let x0: number
      let x1: number
      if (view.kind === "note" && row.type === "note") {
        if (row.side === "left") view.x = a.x - NOTE_GAP - view.w
        else if (row.side === "right") view.x = a.x + NOTE_GAP
        else if (view.a === view.b) view.x = a.x - view.w / 2
        else {
          const lo = Math.min(a.x, b.x) - NOTE_OVER
          const hi = Math.max(a.x, b.x) + NOTE_OVER
          if (row.wrap) view.label = words(row.text, small, true, Math.max(wrapW, hi - lo - 2 * NOTE_PAD))
          view.w = Math.max(hi - lo, view.label.width + 2 * NOTE_PAD)
          view.x = (lo + hi - view.w) / 2
        }
        view.x = within(view.x, view.w, cols, inRows)
        x0 = view.x
        x1 = view.x + view.w
      } else if (view.kind === "self") {
        x0 = a.x
        x1 = a.x + ACT_W + SELF_W + 8 + Math.max(view.label.width, view.label.width > 0 ? PRESS - 8 : 0) + badgeWidth(i, numbering, sizes)
      } else {
        x0 = Math.min(a.x, b.x)
        x1 = Math.max(a.x, b.x)
        if (row.type === "line" && row.wrap) view.label = words(row.text, small, true, Math.max(wrapW, x1 - x0 - 2 * msgPad - ACT_W))
        if (b.createAt === i) {
          if (b.x > a.x) x1 += b.w / 2
          else x0 -= b.w / 2
        }
      }
      const frame = open[open.length - 1]
      if (frame !== undefined) {
        frame.x0 = Math.min(frame.x0, x0 - framePad)
        frame.x1 = Math.max(frame.x1, x1 + framePad)
      }
    }
  }
  return frames
}

/**
 * The lists a sequence's marks are gathered in as its rows are placed down the page. The picture is written list
 * after list, so each is a layer of it: a highlight under the lifelines, a frame over them, words over the lines.
 */
type Layers = Readonly<{
  rectsOut: Array<MarkType>
  activationsOut: Array<MarkType>
  framesOut: Array<MarkType>
  edgesOut: Array<MarkType>
  labelsOut: Array<MarkType>
  notesOut: Array<MarkType>
  crossesOut: Array<MarkType>
}>

/** Whether a lifeline runs between two x positions, where text would be struck through. */
const crosses = (cols: ReadonlyArray<Col>, x0: number, x1: number): boolean => cols.some((c) => c.x > x0 && c.x < x1)

/** Words centred at a point, on a plate when a lifeline runs through them. */
const backed = (cols: ReadonlyArray<Col>, id: string, role: string, of: Of, label: Words, cx: number, cy: number, into: Array<MarkType>, press = false, left?: number): void => {
  if (label.width === 0) return
  const w = press ? Math.max(PRESS, label.width + 8) : label.width
  const h = press ? Math.max(PRESS, label.height + 8) : label.height
  const x = left === undefined ? cx - w / 2 : left
  if (crosses(cols, x + (w - label.width) / 2, x + (w + label.width) / 2)) {
    into.push({
      id: `${id}:plate`,
      role: "label-plate",
      of,
      shape: { type: "box", x: ROUND(x + (w - label.width) / 2 - 3), y: ROUND(cy - label.height / 2 + 1), width: ROUND(label.width + 6), height: ROUND(label.height - 2), radius: 3 },
      fill: "bg"
    })
  }
  into.push(wordsBox(id, role, of, x, cy - h / 2, w, h, label, press ? { press: true } : role === "block-label" ? { ink: "muted" } : {}))
}

/**
 * The marks of a block that ends at `bottom`: a highlight's box, or a frame with its tab, its kind and its label,
 * and a line and a condition for each else.
 */
const blockMarks = (frame: Frame, bottom: number, cols: ReadonlyArray<Col>, sizes: Sizes, layers: Layers): void => {
  const { wrapW, tiny, words } = sizes
  const { rectsOut, framesOut } = layers
  const id = `block:${frame.info.key}`
  const box = { x: ROUND(frame.x0), y: ROUND(frame.top), width: ROUND(frame.x1 - frame.x0), height: ROUND(bottom - frame.top) }
  if (frame.info.kind === "highlight") {
    const styled = frame.info.color === undefined ? undefined : Sanitize.style(`fill:${frame.info.color}`)
    const painted = styled !== undefined && Object.keys(styled.style).length > 0
    rectsOut.push({
      id,
      role: "block",
      kind: "highlight",
      of: frame.info.of,
      shape: { type: "box", ...box, radius: 4 },
      fill: "frame-bg",
      ...(painted ? { style: { ...styled.style, "fill-opacity": "0.45" } } : { opacity: 0.6 })
    })
  } else {
    framesOut.push({ id, role: "block", kind: frame.info.kind, of: frame.info.of, shape: { type: "box", ...box, radius: 4 }, stroke: "line" })
    frame.dividerY.forEach((dy, k) => {
      const label = frame.dividerLabels[k]
      const of = frame.dividerOf[k] ?? frame.info.of
      framesOut.push({
        id: `${id}:divider:${frame.dividerKeys[k] ?? k}`,
        role: "divider",
        of,
        shape: Mark.Path.line([{ x: frame.x0, y: dy }, { x: frame.x1, y: dy }]),
        stroke: "line",
        dash: "dashed"
      })
      if (label !== undefined) backed(cols, `${id}:branch:${frame.dividerKeys[k] ?? k}`, "block-label", of, label, 0, dy + 2 + label.height / 2, framesOut, false, frame.x0 + 8)
    })
    framesOut.push({ id: `${id}:tab`, role: "block-tab", of: frame.info.of, shape: { type: "box", x: box.x, y: box.y, width: ROUND(frame.tabW), height: TAB_H, radius: 4 }, fill: "raised", stroke: "line" })
    framesOut.push(
      wordsBox(`${id}:kind`, "block-label", frame.info.of, frame.x0, frame.top, frame.tabW, TAB_H, { ...words(frame.info.kind, tiny, false, wrapW, "middle", 600) }, { ink: "muted" })
    )
    backed(cols, `${id}:label`, "block-label", frame.info.of, frame.title, 0, frame.top + Math.max(TAB_H, frame.title.height) / 2, framesOut, false, frame.x0 + frame.tabW + 8)
  }
}

/**
 * The marks of the message in row `i`, drawn under `start`: its line or its loop, its heads, its circles, its number
 * and its words. A head the message creates is placed beside it, and a participant it destroys gets its cross.
 * Says how far down the page the message reaches, which is where the next row starts.
 */
const messageMarks = (
  row: Extract<Row, { type: "line" }>,
  view: View,
  i: number,
  start: number,
  conf: Options,
  list: ReadonlyArray<Row>,
  numbering: Numbering,
  cols: ReadonlyArray<Col>,
  sizes: Sizes,
  layers: Layers
): number => {
  const { inRows, msgPad, tiny, words } = sizes
  const { edgesOut, labelsOut, crossesOut } = layers
  const rightAngles = conf.rightAngles === true
  const align = conf.align === "left" ? -1 : conf.align === "right" ? 1 : 0
  const count = list.length
  let y = start
  const badge = (i: number, of: Of, cx: number, cy: number, w: number): MarkType => ({
    id: `number:${row.key}`,
    role: "number",
    of,
    shape: { type: "box", x: ROUND(cx - w / 2), y: ROUND(cy - BADGE_H / 2), width: ROUND(w), height: BADGE_H, radius: BADGE_H / 2 },
    fill: LINE_TONE,
    ink: "bg",
    words: { ...words(String(numbering.index[i]), tiny, false), align: "middle" }
  })

  const st = styleOf(row.arrow)
  const a = cols[view.a]
  const b = cols[view.b]
  if (a === undefined || b === undefined) return y
  const label = view.label
  const bw = badgeWidth(i, numbering, sizes)
  // The activation a `+` starts belongs to this message, so the arrow stops at its edge.
  let starting = 0
  for (let k = i + 1; k < count; k++) {
    const t = list[k]
    if (t?.type === "activate") {
      if (t.id === row.to) starting++
    } else if (t?.type !== "deactivate") break
  }
  const up = st.bottom ? 1 : -1
  const connectTo = row.connect === "receiver" || row.connect === "both"
  const connectFrom = row.connect === "sender" || row.connect === "both"
  const id = `message:${row.key}`
  const tailAtEnd = st.atSender && !st.atReceiver
  const headTrim = trim(st.head)
  const kind = `${st.dotted ? "dotted" : "solid"}-${st.head}`
  const parts: Array<MarkType> = []
  const circle = (cx: number, cy: number, k: string): MarkType => ({
    id: `${id}:connect:${k}`,
    role: "marker",
    kind: "connect",
    of: row.of,
    shape: { type: "ellipse", cx: ROUND(cx), cy: ROUND(cy), rx: CENTRAL_R, ry: CENTRAL_R },
    fill: LINE_TONE
  })
  let lineY: number
  const lineMark = (shape: MarkType["shape"]): MarkType => ({
    id,
    role: "message",
    kind,
    of: row.of,
    shape,
    stroke: LINE_TONE,
    strokeWidth: 1.25,
    ...(st.dotted ? { dash: "dashed" as const } : {})
  })
  const lh = label.width > 0 ? Math.max(PRESS, label.height + 8) : 0

  if (view.kind === "self") {
    const top = y + 8 + Math.max(0, (lh - SELF_H) / 2)
    const bottom = top + SELF_H
    let x0 = connectFrom ? a.x + CENTRAL_R : rightEdge(a)
    let x1 = connectTo ? a.x + CENTRAL_R : rightEdge(a, starting)
    const out = Math.max(x0, x1) + SELF_W + bw / 2
    if (connectFrom) parts.push(circle(a.x, top, "sender"))
    if (connectTo) parts.push(circle(a.x, bottom, "receiver"))
    if (bw > 0) {
      parts.push(badge(i, row.of, tailAtEnd ? x1 : x0, tailAtEnd ? bottom : top, bw))
      if (tailAtEnd) x1 += bw / 2
      else x0 += bw / 2
    }
    const startHeads = st.atSender ? heads(st.head, x0, top, -1, up) : []
    const endHeads = st.atReceiver ? heads(st.head, x1, bottom, -1, -up) : []
    const from = x0 + (st.atSender ? headTrim : 0)
    const to = x1 + (st.atReceiver ? headTrim : 0)
    const segments: Array<Segment> = rightAngles
      ? [["M", from, top], ["L", out, top], ["L", out, bottom], ["L", to, bottom]]
      : [["M", from, top], ["L", out - 6, top], ["C", out - 2.7, top, out, top + 2.7, out, top + 6], ["L", out, bottom - 6], ["C", out, bottom - 2.7, out - 2.7, bottom, out - 6, bottom], ["L", to, bottom]]
    edgesOut.push(lineMark({ type: "path", segments }))
    edgesOut.push(...lineMarks(id, row.of, kind, startHeads, "tail"), ...lineMarks(id, row.of, kind, endHeads, "head"), ...parts)
    if (label.width > 0) {
      const w = Math.max(PRESS, label.width + 8)
      backed(cols, `${id}:label`, "message-label", row.of, label, within(out + 8 + Math.max(label.width, PRESS - 8) / 2 + 4 - w / 2, w, cols, inRows) + w / 2, (top + bottom) / 2, labelsOut, true)
    }
    lineY = Math.max(bottom, (top + bottom) / 2 + lh / 2)
  } else {
    const dir = b.x > a.x ? 1 : -1
    const creating = b.createAt === i
    lineY = y + 8 + Math.max(lh > 0 ? lh : NO_WORDS, creating ? b.h / 2 - 8 + 6 : 0)
    let x0 = dir > 0 ? rightEdge(a) : leftEdge(a)
    let x1 = dir > 0 ? leftEdge(b, starting) : rightEdge(b, starting)
    if (creating) {
      b.top = lineY - b.h / 2
      b.lifeStart = b.top + b.h
      x1 = b.x - dir * (isFigure(b.kind) ? 18 : b.w / 2 + 1)
    }
    if (connectFrom) {
      parts.push(circle(a.x, lineY, "sender"))
      x0 = a.x + dir * CENTRAL_R
    }
    if (connectTo) {
      parts.push(circle(b.x, lineY, "receiver"))
      x1 = b.x - dir * CENTRAL_R
    }
    if (bw > 0) {
      if (tailAtEnd) {
        const cx = connectTo ? x1 - dir * (bw / 2 + 2) : x1
        parts.push(badge(i, row.of, cx, lineY, bw))
        x1 = cx - (dir * bw) / 2
      } else {
        const cx = connectFrom ? x0 + dir * (bw / 2 + 2) : x0
        parts.push(badge(i, row.of, cx, lineY, bw))
        x0 = cx + (dir * bw) / 2
      }
    }
    const startHeads = st.atSender ? heads(st.head, x0, lineY, -dir, up * dir) : []
    const endHeads = st.atReceiver ? heads(st.head, x1, lineY, dir, up * dir) : []
    const from = x0 + (st.atSender ? dir * headTrim : 0)
    const to = x1 - (st.atReceiver ? dir * headTrim : 0)
    edgesOut.push(lineMark(Mark.Path.line([{ x: from, y: lineY }, { x: to, y: lineY }])))
    edgesOut.push(...lineMarks(id, row.of, kind, startHeads, "tail"), ...lineMarks(id, row.of, kind, endHeads, "head"), ...parts)
    if (label.width > 0) {
      const l = Math.min(x0, x1)
      const r = Math.max(x0, x1)
      const w = Math.max(PRESS, label.width + 8)
      const cx = within((align < 0 ? l + msgPad + w / 2 : align > 0 ? r - msgPad - w / 2 : (l + r) / 2) - w / 2, w, cols, inRows) + w / 2
      backed(cols, `${id}:label`, "message-label", row.of, label, cx, lineY - 2 - lh / 2 + 0, labelsOut, true)
    }
    if (creating) y = lineY + b.h / 2 - 6
  }
  y = Math.max(y, lineY)
  if (a.destroyAt === i) y = Math.max(y, destroy(a, lineY, crossesOut))
  if (b.destroyAt === i && b !== a) y = Math.max(y, destroy(b, lineY, crossesOut))
  return y
}

/**
 * The sequence drawn at one spacing. The sizes, the columns, what each row is drawn from, how far apart the columns
 * stand and how far across each block reaches are worked out first. Then the rows are walked once from the top, `y`
 * being where the next one starts, and each adds its marks to the layer they are painted in. The heads, the feet,
 * the lifelines and the boxes are drawn last, when the rows have said how tall the drawing is. The title goes over
 * the whole, which is moved to leave 12 pixels all round it.
 */
const drawWith = (model: Sequence, options: Drawing, spacing: Spacing): Mark.Picture => {
  const sizes = sizesOf(model, options, spacing)
  const { size, wrapW, words } = sizes
  const conf = model.options ?? {}
  const mirror = conf.mirror !== false
  const list = rows(model)
  const count = list.length
  const numbering = numbered(list, conf.numbered === true)
  const { cols, colOf } = columnsOf(model, list, sizes)

  // ------------------------------------------------------------------------------------ how far apart
  const { views, needs } = viewsOf(list, numbering, cols, colOf, sizes)
  const runs = spaceColumns(model, cols, needs, sizes)

  // ------------------------------------------------------------------------------------ the blocks
  const frames = framesOf(list, numbering, views, cols, sizes)

  // ------------------------------------------------------------------------------------ vertical
  let boxTitleH = 0
  for (const run of runs) boxTitleH = Math.max(boxTitleH, run.title.height)
  const boxTop = runs.length > 0 ? BOX_PAD + (boxTitleH > 0 ? boxTitleH + 4 : 0) : 0
  let rowH = 0
  for (const c of cols) if (c.createAt < 0) rowH = Math.max(rowH, c.h)
  const headBottom = boxTop + rowH
  for (const c of cols) {
    c.top = headBottom - c.h
    c.lifeStart = headBottom
  }

  const stack: Array<Frame> = []
  const layers: Layers = { rectsOut: [], activationsOut: [], framesOut: [], edgesOut: [], labelsOut: [], notesOut: [], crossesOut: [] }
  const { rectsOut, activationsOut, framesOut, edgesOut, labelsOut, notesOut, crossesOut } = layers

  let y = headBottom + 6
  for (let i = 0; i < count; i++) {
    const row = list[i]
    if (row === undefined) continue
    const view = views[i]
    if (row.type === "activate") {
      const c = cols[colOf.get(row.id) ?? -1]
      if (c !== undefined) c.activations.push({ start: y, of: row.of, key: row.key })
    } else if (row.type === "deactivate") {
      const c = cols[colOf.get(row.id) ?? -1]
      if (c !== undefined && c.activations.length > 0) y = Math.max(y, endActivation(c, y, activationsOut))
    } else if (row.type === "open") {
      const frame = frames.get(row.frame.ordinal)
      if (frame === undefined) continue
      stack.push(frame)
      if (frame.info.kind === "highlight") {
        frame.top = y + 8
        y = frame.top
      } else {
        frame.top = y + 12
        y = frame.top + Math.max(TAB_H, frame.title.height + 2)
      }
    } else if (row.type === "close") {
      const frame = frames.get(row.frame.ordinal)
      if (frame === undefined) continue
      stack.pop()
      const bottom = y + 12
      blockMarks(frame, bottom, cols, sizes, layers)
      y = bottom
    } else if (row.type === "divider") {
      const current = stack[stack.length - 1]
      if (current !== undefined) {
        const label = current.dividerLabels[current.dividerY.length]
        current.dividerY.push(y + 12)
        y += 12 + (label !== undefined && label.height > 0 ? label.height : 0)
      }
    } else if (row.type === "note" && view !== undefined) {
      const a = cols[view.a]
      if (a === undefined) continue
      const h = view.label.height + 2 * Math.max(4, NOTE_PAD - 4)
      const top = y + 10
      let x = view.x
      if (row.side === "right") x += rightEdge(a) - a.x
      else if (row.side === "left") x += leftEdge(a) - a.x
      notesOut.push({
        id: `note:${row.key}`,
        role: "note",
        of: row.of,
        shape: { type: "box", x: ROUND(x), y: ROUND(top), width: ROUND(view.w), height: ROUND(h), radius: 4 },
        fill: "raised",
        stroke: "line",
        words: view.label
      })
      y = top + h
    } else if (row.type === "line" && view !== undefined) {
      y = messageMarks(row, view, i, y, conf, list, numbering, cols, sizes, layers)
    }
  }

  y += 20
  for (const c of cols) while (c.activations.length > 0) endActivation(c, y, activationsOut)
  let bottom = y

  // ------------------------------------------------------------------------------------ participants
  const footMarks: Array<MarkType> = []
  if (mirror) {
    let footH = 0
    for (const c of cols) {
      if (c.lifeEnd >= 0) continue
      footH = Math.max(footH, c.h)
      footMarks.push(...participantMarks(c, y, true))
    }
    bottom = y + footH
  }
  const headMarks: Array<MarkType> = []
  const lifelines: Array<MarkType> = []
  for (const c of cols) {
    headMarks.push(...participantMarks(c, c.top, false))
    const end = c.lifeEnd >= 0 ? c.lifeEnd : y
    if (end > c.lifeStart) {
      lifelines.push({
        id: `lifeline:${c.id}`,
        role: "lifeline",
        of: ["participants", c.index],
        shape: Mark.Path.line([{ x: c.x, y: c.lifeStart }, { x: c.x, y: end }]),
        stroke: "line"
      })
    }
  }

  const boxMarks: Array<MarkType> = []
  // A box is named by its title, and a box that a participant outside it splits keeps its name with :1 and on.
  const boxKeys = Parts.named((model.boxes ?? []).map((box) => box.label ?? ""))
  for (const run of runs) {
    const [x0, x1] = boxEdges(run, cols)
    const source = model.boxes?.[run.box]
    const styled = source?.color === undefined ? undefined : Sanitize.style(`fill:${source.color}`)
    const painted = styled !== undefined && Object.keys(styled.style).length > 0 && source?.color !== "transparent"
    const id = `box:${boxKeys[run.box] ?? run.box}${run.nth === 0 ? "" : `:${run.nth}`}`
    const of: Of = ["boxes", run.box]
    boxMarks.push({
      id,
      role: "box",
      of,
      shape: { type: "box", x: ROUND(x0), y: 0, width: ROUND(x1 - x0), height: ROUND(bottom + BOX_PAD), radius: 6 },
      fill: "frame-bg",
      stroke: "frame-line",
      ...(painted ? { style: { ...styled.style, "fill-opacity": "0.45" } } : {})
    })
    if (run.title.width > 0) boxMarks.push(wordsBox(`${id}:label`, "box-label", of, x0, BOX_PAD / 2, x1 - x0, run.title.height + 4, run.title, { ink: painted ? "fg" : "muted" }))
  }
  if (runs.length > 0) bottom += BOX_PAD

  const body: ReadonlyArray<MarkType> = [
    ...boxMarks,
    ...rectsOut.reverse(),
    ...lifelines,
    ...activationsOut.reverse(),
    ...framesOut,
    ...edgesOut,
    ...crossesOut,
    ...labelsOut,
    ...notesOut,
    ...headMarks,
    ...footMarks
  ]
  const title = words(model.title, Math.round(size * TITLE_SCALE), false, wrapW, "middle", 600)
  const content = Pictures.bounds({ title: "", width: 0, height: 0, marks: body })
  const marks: Array<MarkType> = [...body]
  let top = Math.min(0, content.y)
  if (title.width > 0) {
    const cx = content.x + content.width / 2
    const boxW = Math.max(title.width, PRESS)
    marks.unshift(wordsBox("title", "title", ["title"], cx - boxW / 2, top - title.height - 12, boxW, title.height, title, { ink: "fg" }))
    top = top - title.height - 12
  }
  const left = Math.min(content.x, title.width > 0 ? content.x + content.width / 2 - title.width / 2 : content.x)
  const right = Math.max(content.x + content.width, title.width > 0 ? content.x + content.width / 2 + title.width / 2 : 0)
  const height = Math.ceil(Math.max(bottom, content.y + content.height) - top + 2 * PAD)
  const width = Math.ceil(right - left + 2 * PAD)
  const moved = marks.map((mark) => Mark.move(mark, PAD - left, PAD - top))
  return { title: Label.decode(model.accTitle ?? model.title ?? "Sequence diagram"), width, height, marks: moved, ...(model.accDescription === undefined ? {} : { description: Label.decode(model.accDescription) }) }
}

/** Below this many pixels for each lifeline's words, a room too narrow for the sequence draws it in rows. */
const ROWS_BELOW = 120

/**
 * The sequence's forms by room: natural; tight, in a room where each lifeline still has `ROWS_BELOW` pixels for its
 * words; and in rows, as on a phone, in any narrower room its natural drawing doesn't fit across.
 */
export const forms = (model: Sequence): ReadonlyArray<Forming.Form> => {
  // Each lifeline's share of the room is what's left of it past the padding, less 8 and 24 around its words.
  const below = 2 * PAD + Math.max(1, model.participants.length) * (ROWS_BELOW + 8 + 24)
  return [{ name: "natural", set: {} }, { name: "tight", when: { from: below }, set: {} }, Forming.fallback({ name: "rows", when: { below }, set: {} })]
}

/** The sequence drawn in the form its options name (`Type.At`'s `form`), and natural where they name none. */
export const draw = (model: Sequence, options: Drawing = {}): Mark.Picture => drawWith(model, options, options.form === "tight" ? "tight" : options.form === "rows" ? "rows" : "natural")
