/**
 * Cynefin. Complex, complicated, chaotic and clear are the quarters of the picture, tinted and split by wavy
 * boundaries (seeded, so a model draws the same each time) and the cliff, a steep S between clear and chaotic;
 * confusion is the oval at the middle. A domain writes its name, its way of deciding and its kind of practice (unless
 * `showDescriptions` is false), then its items as boxes. Confusion shows three items and counts the rest on a "+N
 * more", which is said; each counted one is drawn there as a box of no paint, its place for the keys and a drop. A move
 * is an arrow bowing away from the middle, its words on a pill. In a room a quarter is at most half of it, and grows
 * taller, not wider, to keep its words off the oval. `Nudge` moves an item, or a domain's or a move's words; the
 * regions and the moves' lines stay.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/render.ts, boundaries.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import type * as Part from "@effect-diagram/doc/Part"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Cynefin } from "./model.ts"

type Name = Cynefin["domains"][number]["name"]
type Points = ReadonlyArray<number>

const collections: ReadonlyArray<Part.Keying> = [
  { key: "domains", id: "id" },
  { key: "items", id: "id" },
  { key: "moves", id: "id" }
]
/** A domain's title, then what is written under it. */
const META: Readonly<Record<Name, readonly [string, ...Array<string>]>> = {
  complex: ["Complex", "Probe → Sense → Respond", "Emergent practices"],
  complicated: ["Complicated", "Sense → Analyse → Respond", "Good practices"],
  clear: ["Clear", "Sense → Categorise → Respond", "Best practices"],
  chaotic: ["Chaotic", "Act → Sense → Respond", "Novel practices"],
  confusion: ["Confusion", "Disorder"]
}
const NAMES: ReadonlyArray<Name> = ["complex", "complicated", "chaotic", "clear", "confusion"]
const TONE: Readonly<Record<Name, number>> = { complex: 0, complicated: 1, clear: 2, chaotic: 3, confusion: 4 }
const CLIFF = [[0, 0], [1, 0.2], [-1.5, 0.55], [0.5, 0.75], [-1, 0.85], [0.3, 0.95], [0, 1]] as const
const MOST = 3
const PADX = 10
const PADY = 4
const GAP = 6
const MARGIN = 20
const CLEAR = 10
const AMP = 8

/** A domain's name by its id: confusion, the middle, when no domain has the id. */
const nameOf = ({ domains }: Cynefin, id: string): Name =>
  Option.match(Array.findFirst(domains, (d) => d.id === id), { onNone: () => "confusion", onSome: (d) => d.name })

/** Alt text: each domain named with its items, then the moves. */
const describe = (model: Cynefin): string => {
  const said = (id: string) => META[nameOf(model, id)][0]
  const items = (id: string) => Array.join(Array.flatMap(model.items, (i) => (i.domain === id ? [i.text] : [])), "; ")
  return D.says({
    title: model.title,
    kind: "Cynefin framework",
    counts: [
      [model.domains.length, "domain", "domains"],
      [model.items.length, "item", "items"],
      [model.moves.length, "move", "moves"]
    ],
    lines: [
      ...Array.map(model.domains, (d) => `- ${META[d.name][0]}: ${items(d.id) || "nothing listed"}`),
      ...Array.map(model.moves, (v) => `- ${said(v.from)} moves to ${said(v.to)}${v.label ? `: ${v.label}` : ""}`)
    ]
  })
}

const rnd = (seed: number): number => {
  let t = (seed + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A wavy line from `a` to `b` along one axis, about `c` across it, in four cubic pieces; point `pin` stays on `c`. */
const wave = (seed: number, [a, b, c, pin]: S.Box, vertical: boolean, [ps, cs, sh]: readonly [...S.At, number]) => {
  const step = (b - a) / 4
  const across = Array.map([0, 1, 2, 3, 4], (i) => (i === pin ? c : c + rnd(seed + i * ps) * AMP * 2 - AMP))
  const at = (u: number, v: number) => (vertical ? [v, u] : [u, v])
  const out = at(a, across[0] ?? c)
  for (let i = 0; i < 4; i++) {
    const u = a + (i + 1) * step
    const v0 = across[i] ?? c
    const v1 = across[i + 1] ?? c
    const off = AMP * 1.5 * (i % 2 === 0 ? 1 : -1) * rnd(seed + i * cs + sh)
    out.push(...at(u - step / 2, v0 + off), ...at(u - step / 2, v1 - off), ...at(u, v1))
  }
  return out
}

/** Pieces joined into one outline, a straight line from each one's end to the next one's start. */
const joined = ([first = [], ...rest]: ReadonlyArray<Points>): Points =>
  Array.reduce(rest, [...first], (out, p) => {
    Geometry.lineTo(out, p[0] ?? 0, p[1] ?? 0)
    out.push(...p.slice(2))
    return out
  })

/** Each domain's words and items measured, and where they go: the quarters' size and the oval's. */
const plan = (s: S.Sheet, model: Cynefin) => {
  const most = Math.max(100, s.room) / 2
  const wrap = Math.max(120, most - 2 * MARGIN)
  const card = (said: string, fill = "text") => {
    const words = s.words(said, "body", { keep: "words", width: Math.min(200, wrap - 2 * PADX), fill })
    return { words, width: words.width + 2 * PADX, height: Math.max(words.height, words.font.size * 1.5) + 2 * PADY }
  }
  const block = (name: Name) => {
    const [part, ...parts] = Array.flatMap(model.domains, (d) => (d.name === name ? [`domains/${d.id}`] : []))
    const items = Array.filter(
      s.keyed("items", model.items),
      ([, i]) => Array.some(model.domains, (d) => d.id === i.domain && d.name === name)
    )
    const [shown, counted] = Array.splitAt(items, name === "confusion" ? MOST : items.length)
    const [title, ...notes] = META[name]
    const head = [
      { id: `label.${name}`, words: s.words(title, "heading", { weight: 600 }) },
      ...Array.map(model.showDescriptions === false ? [] : notes, (note, i) => ({
        id: `note.${name}.${i}`,
        words: s.words(note, "caption", { keep: "words", italic: true, width: wrap, fill: "text2" })
      }))
    ]
    const cards = Array.map(shown, ([part, i]) => ({ part, ...card(i.text) }))
    const more = counted.length > 0 ? card(`+${counted.length} more`, "text2") : undefined
    const list = more === undefined ? cards : [...cards, more]
    return {
      own: part === undefined ? {} : { part },
      parts,
      head,
      cards,
      more,
      counted: Array.map(counted, ([part]) => part),
      width: Math.max(...Array.map(head, (h) => h.words.width), ...Array.map(list, (i) => i.width)),
      height: Number.sumAll(Array.map(head, (h) => h.words.height)) +
        Number.sumAll(Array.map(list, (i) => GAP + i.height)) + (list.length > 0 ? 10 - GAP : 0)
    }
  }
  const blocks = {
    complex: block("complex"),
    complicated: block("complicated"),
    chaotic: block("chaotic"),
    clear: block("clear"),
    confusion: block("confusion")
  }
  const { confusion, ...quarters } = blocks
  const rx = Math.max(88, confusion.width * 0.71 + 8)
  const ry = Math.max(64, confusion.height * 0.71 + 6)
  const four = Record.values(quarters)
  let cx = Math.max(Math.min(320, most), ...Array.map(four, (b) => b.width + 2 * MARGIN))
  let cy = Math.max(220, ...Array.map(four, (b) => b.height + 2 * MARGIN))
  // A block sits in the middle of its quarter, so its inner corner has to stay clear of the oval.
  for (const { height, width } of four) {
    if (((cx - width) / 2 / (rx + CLEAR)) ** 2 + ((cy - height) / 2 / (ry + CLEAR)) ** 2 >= 1) continue
    const wider = width + 2 * (rx + CLEAR)
    const taller = height + 2 * (ry + CLEAR)
    if (wider <= most && wider * cy <= cx * taller) cx = Math.max(cx, wider)
    else cy = Math.max(cy, taller)
  }
  const middles: Readonly<Record<Name, S.At>> = {
    complex: [cx / 2, cy / 2],
    complicated: [1.5 * cx, cy / 2],
    chaotic: [cx / 2, 1.5 * cy],
    clear: [1.5 * cx, 1.5 * cy],
    confusion: [cx, cy]
  }
  return { blocks, middles, cx, cy, rx, ry }
}
type Plan = ReturnType<typeof plan>

/** The quarters, their boundaries and the cliff, then the oval: each tinted, of its domain where one is named. */
const ground = (s: S.Sheet, { blocks, cx, cy, rx, ry }: Plan, seed: number) => {
  const { stroke } = s.m
  const w = 2 * cx
  const h = 2 * cy
  const fold = wave(seed, [0, cy, cx, 4], true, [17, 31, 7])
  const west = wave(seed + 100, [0, cx, cy, 4], false, [23, 37, 11])
  const east = wave(seed + 200, [cx, w, cy, 0], false, [23, 37, 11])
  const cliff = Array.flatMap(CLIFF, ([d, k]) => [cx + d * w * 0.03, cy + cy * k])
  const look = (name: Name) => {
    const paint = { fill: `categorical.${TONE[name]}`, opacity: name === "confusion" ? 0.18 : 0.14 }
    return [paint, { role: "group", closed: true, label: META[name][0] }] as const
  }
  const tag = (name: Name) => ({ ...blocks[name].own, parts: blocks[name].parts, id: `region.${name}` })
  const region = (name: Name, ...pieces: ReadonlyArray<Points>) => s.path(tag(name), "", joined(pieces), ...look(name))
  region("complex", [0, 0], fold, Geometry.reversed(west))
  region("complicated", fold.slice(0, 2), [w, 0], Geometry.reversed(east), Geometry.reversed(fold))
  region("chaotic", west, cliff, [0, h])
  region("clear", east, [w, h], Geometry.reversed(cliff))
  const dashed = { stroke: "edge", strokeWidth: stroke.border, dash: [6, 4] }
  const role = { role: "decoration" } as const
  s.path(undefined, "boundary.fold", fold, dashed, role)
  s.path(undefined, "boundary.west", west, dashed, role)
  s.path(undefined, "boundary.east", east, dashed, role)
  s.path(undefined, "boundary.cliff", cliff, { stroke: "text2", strokeWidth: stroke.emphasis }, role)
  const paint = { ...dashed, fill: "canvas" }
  s.circle(undefined, "ground.confusion", [cx, cy, rx, ry], paint, role)
  s.circle(tag("confusion"), "", [cx, cy, rx, ry], ...look("confusion"))
}

/** A domain's name, notes and items, centred on its place. Returns the boxes they take. */
const write = (s: S.Sheet, name: Name, { blocks, middles }: Plan): Array<S.Box> => {
  const { cards, counted, head, height, more, own } = blocks[name]
  const [cx, cy] = middles[name]
  const edge = { fill: "canvas", stroke: "edge", strokeWidth: s.m.stroke.border }
  const taken: Array<S.Box> = []
  const [dx, dy] = own.part === undefined ? [0, 0] : s.nudge(own.part)
  let y = cy - height / 2
  for (const { id, words } of head) {
    s.text({ ...own, id }, "", words, [cx + dx, y + dy], { anchor: "middle" })
    taken.push([cx - words.width / 2, y, words.width, words.height])
    y += words.height
  }
  y += 10
  const box = ({ height, width }: { readonly width: number; readonly height: number }): S.Box => {
    const at = [cx - width / 2, y, width, height] as const
    taken.push(at)
    y += height + GAP
    return at
  }
  const middle = ([, top, , tall]: S.Box, words: S.Words) => top + (tall - words.height) / 2
  for (const card of cards) {
    const at = box(card)
    const [dx, dy] = s.nudge(card.part)
    s.rect(card.part, "", [at[0] + dx, at[1] + dy, at[2], at[3]], edge, { radius: 6 })
    s.text(card.part, "text", card.words, [cx + dx, middle(at, card.words) + dy], { anchor: "middle" })
  }
  if (more !== undefined) {
    const at = box(more)
    const note = { role: "note", radius: 6 } as const
    s.rect(undefined, `more.${name}`, at, { ...edge, dash: [4, 3] }, note)
    s.text(undefined, `more.${name}#text`, more.words, [cx, middle(at, more.words)], { anchor: "middle" })
    for (const part of counted) s.rect(part, "", at, { fill: "none" }, note)
  }
  return taken
}

/**
 * A move's curve, bowing away from the middle, cut where it leaves and reaches its domains' words; a diagonal, through
 * the middle, bows far enough to pass the oval, and each more between the same two further. None in one domain.
 */
const route = ({ blocks, cx, cy, middles, rx, ry }: Plan, from: Name, to: Name, repeat: number) => {
  const inside = (name: Name, { x, y }: { readonly x: number; readonly y: number }) =>
    name === "confusion"
      ? ((x - cx) / (rx + 4)) ** 2 + ((y - cy) / (ry + 4)) ** 2 <= 1
      : Math.abs(x - middles[name][0]) <= blocks[name].width / 2 + 8 &&
        Math.abs(y - middles[name][1]) <= blocks[name].height / 2 + 8
  const [ax, ay] = middles[from]
  const [bx, by] = middles[to]
  const len = Math.hypot(bx - ax, by - ay) || 1
  const mx = (ax + bx) / 2
  const my = (ay + by) / 2
  const away = (ay - by) * (mx - cx) + (bx - ax) * (my - cy) >= 0 ? 1 : -1
  const nx = ((ay - by) / len) * away
  const ny = ((bx - ax) / len) * away
  const diagonal = from !== "confusion" && to !== "confusion" && ax !== bx && ay !== by
  const bow = (diagonal ? 2 * (Math.hypot(rx * nx, ry * ny) + 16) : len * 0.15) + repeat * 56
  const handle = (x: number, y: number): S.At => [x + (2 / 3) * (mx + nx * bow - x), y + (2 / 3) * (my + ny * bow - y)]
  const curve = [ax, ay, ...handle(ax, ay), ...handle(bx, by), bx, by]
  /** The first place past `start` where the curve is in a domain's words, or out of them: by 48 steps, then halving. */
  const cross = (start: number, name: Name, within: boolean) => {
    const met = (t: number) => inside(name, Geometry.evalAt(curve, 0, t)) === within
    let step = Math.ceil(start * 48)
    while (step <= 48 && !met(step / 48)) step++
    if (step > 48) return undefined
    let lo = (step - 1) / 48
    let hi = step / 48
    for (let n = 0; n < 16; n++) {
      const mid = (lo + hi) / 2
      if (met(mid)) hi = mid
      else lo = mid
    }
    return hi
  }
  const leaves = from === to ? undefined : cross(1 / 48, from, false)
  if (leaves === undefined) return undefined
  const reaches = cross(leaves, to, true) ?? 1
  const [, cut] = Geometry.split(Geometry.split(curve, reaches)[0], leaves / reaches)
  return { cut, nx, ny }
}

/** The moves' curves, then their words late, on pills, each where it is over no other words. */
const moves = (s: S.Sheet, model: Cynefin, p: Plan, taken: ReadonlyArray<S.Box>) => {
  const seen = new Map<string, number>()
  const labels = Array.flatMap(s.keyed("moves", model.moves), ([part, v]) => {
    const from = nameOf(model, v.from)
    const to = nameOf(model, v.to)
    const pair = from < to ? `${from} ${to}` : `${to} ${from}`
    const repeat = seen.get(pair) ?? 0
    seen.set(pair, repeat + 1)
    const way = route(p, from, to, repeat)
    if (way === undefined) {
      s.say("omitted", `/${part}`, `The move ${v.id} has no line: it starts and ends in one domain`)
      return []
    }
    const { cut, nx, ny } = way
    s.arrow(part, "", Array.map(Array.chunksOf(cut, 2), ([x, y = 0]): S.At => [x, y]), {
      curve: true,
      paint: { stroke: "text2" }
    })
    if (!v.label) return []
    const words = s.words(v.label, "caption", { keep: "words", width: 200 })
    const w = words.width + 16
    const h = words.height + 8
    const spots = Array.map(Array.cartesian([0, 16, 32, 48, 64], [0.5, 0.4, 0.6, 0.3, 0.7]), ([push, t]): S.Box => {
      const { x, y } = Geometry.evalAt(cut, 0, t)
      const off = (Math.abs(nx) * w + Math.abs(ny) * h) / 2 + 2 + push
      return [x + nx * off - w / 2, y + ny * off - h / 2, w, h]
    })
    return [{ id: v.id, part, words, spots }]
  })
  const placed = S.dodge(Array.map(labels, (l) => l.spots), [0, 0, 2 * p.cx, 2 * p.cy], { marks: taken })
  Array.forEach(Array.zip(labels, placed), ([{ id, part, words }, [[x, y, w, h], over]]) => {
    if (over > 0) s.say("overlap", `/${part}/label`, `The words of the move ${id} lie over other words`)
    const [dx, dy] = s.nudge(part)
    const edge = { fill: "canvas", stroke: "edge", strokeWidth: s.m.stroke.border }
    s.rect(part, "back", [x + dx, y + dy, w, h], edge, { role: "label", radius: h / 2 })
    s.text(part, "label", words, [x + w / 2 + dx, y + 4 + dy], { anchor: "middle" })
  })
}

export const drawable: Diagram.Drawable<Cynefin> = {
  name: "cynefin",
  describe,
  drawing: (model, attempt) => {
    const s = S.sheet("cynefin", model, attempt, { collections, compact: true })
    const p = plan(s, model)
    ground(s, p, model.seed || 7919)
    const taken = Array.flatMap(NAMES, (name) => write(s, name, p))
    const { counted, cards } = p.blocks.confusion
    for (const part of counted) {
      const said = `Confusion shows ${MOST} of its ${cards.length + counted.length} items`
      s.say("omitted", `/${part}`, `${said}: ${String.slice(part, 6)} is counted, not written`)
    }
    moves(s, model, p, taken)
    return s.done(describe(model), { gap: 4 * s.g, plot: [0, 0, 2 * p.cx, 2 * p.cy] })
  },
  // A quarter takes at most half the room and grows taller instead, so it is laid out once.
  forms: [{ name: "quarters", settings: () => ({}), tight: false }],
  engines: []
}
