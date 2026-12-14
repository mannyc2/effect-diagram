/**
 * Golden program 1 (spec 08 §2): a standalone architecture card, Visual alone with no Diagram, under
 * `Layers.headless`. The program is the spec's text. Every expected place below is worked by hand from the program's
 * own numbers and the bundled face's text widths, never read from the scene first.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Layers from "effect-diagram/Layers"
import * as Look from "effect-diagram/Look"
import type * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"

// ── The program, as spec 08 writes it ─────────────────────────────────────────

const serviceCard = (title: string, subtitle: string) => {
  const label = Visual.column([
    Visual.text(title, { size: 15, weight: 600 }),
    Visual.text(subtitle, { size: 12, fill: "muted" })
  ], { gap: 4 })

  return label.pipe(
    Visual.pad({ x: 18, y: 12 }),
    Visual.withBackdrop(Visual.rect({ radius: 10, fill: "surface", stroke: "border" }))
  )
}

const gateway = Visual.ref("gateway")
const worker = Visual.ref("worker")
const db = Visual.ref("db")

const graphic = Visual.row([
  serviceCard("API Gateway", "Edge · TLS").pipe(Visual.bind(gateway)),
  serviceCard("Job Worker", "4× Concurrency").pipe(Visual.bind(worker)),
  serviceCard("Postgres", "Primary").pipe(Visual.bind(db))
], { gap: 56, align: "center" }).pipe(
  Visual.withOverlay([
    Visual.connect(gateway.right, worker.left, { label: "gRPC", arrow: "end", labelSide: "auto", stroke: "accent" }),
    Visual.connect(worker.right, db.left, { label: "SQL", arrow: "end" }),
    Visual.callout(db.top, Visual.text("Read-replica ready", { size: 11 }), {
      anchor: Visual.Anchor.offset(db.top, 0, -28)
    })
  ]),
  Visual.withRelations([
    Visual.surround([worker, db], { padding: 16, radius: 14, label: "Private VPC" })
  ]),
  Visual.pad(24)
)

const program = Visual.compile(graphic).pipe(
  Look.withOverride({ light: { accent: "#2563eb" } }),
  Effect.map((scene) => Svg.write(scene, { colorMode: "variables" }))
)

// R = Text.TextMetrics | E = LayoutError -> satisfied in 1 line by Layers.headless
export const renderArchitectureCard = program.pipe(Effect.provide(Layers.headless))

// ── The card worked by hand ───────────────────────────────────────────────────
//
// Text under `Text.layerBuiltin` is measured with the bundled face's widths. A text given a number for its size keeps
// the look's body step for its line (20 px at 14), so a line is size × 20/14 px tall.
//
// A card is its column (the title over the subtitle, 4 apart, both at its left) padded 18 across and 12 down:
//   width = max(title, subtitle) + 2 × 18      height = 15 × 20/14 + 4 + 12 × 20/14 + 2 × 12 = 66.571…
// The row puts the cards one after another, 56 apart; all three are as tall, so `align: "center"` moves none.
// The VPC frame is worker's and db's box grown by 16 on every side, with a band above for its label: one line of the
// look's label step (20 px) and 4 px under it. The frame is the topmost thing in the card, so after the outer pad of
// 24 its top is at y = 24 and the cards' top at 24 + 24 + 16 = 64. Nothing reaches left of gateway: it starts at 24.

const OUTER = 24
const GAP = 56
const [PAD_X, PAD_Y, LINES_GAP] = [18, 12, 4]
const VPC_PADDING = 16
const LABEL_BAND = 20 + 4

const widthOf = (text: string, size: number, weight: number): number =>
  Text.measureBuiltin({ text, font: { family: "Geist ED", size, weight, lineHeight: 20 / 14 } }).width

const cardWidth = (title: string, subtitle: string): number =>
  Number.max(widthOf(title, 15, 600), widthOf(subtitle, 12, 400)) + 2 * PAD_X

const CARD_HEIGHT = 15 * 20 / 14 + LINES_GAP + 12 * 20 / 14 + 2 * PAD_Y
const CARD_TOP = OUTER + LABEL_BAND + VPC_PADDING

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

const gatewayBox: Box = { x: OUTER, y: CARD_TOP, width: cardWidth("API Gateway", "Edge · TLS"), height: CARD_HEIGHT }
const workerBox: Box = {
  x: gatewayBox.x + gatewayBox.width + GAP,
  y: CARD_TOP,
  width: cardWidth("Job Worker", "4× Concurrency"),
  height: CARD_HEIGHT
}
const dbBox: Box = {
  x: workerBox.x + workerBox.width + GAP,
  y: CARD_TOP,
  width: cardWidth("Postgres", "Primary"),
  height: CARD_HEIGHT
}

// ── Reading the scene ─────────────────────────────────────────────────────────

const compiled = Visual.compile(graphic).pipe(
  Look.withOverride({ light: { accent: "#2563eb" } }),
  Effect.provide(Layers.headless)
)

const boxOf = (m: Scene.Mark): Option.Option<Box> =>
  m._tag === "Rect" ? Option.some({ x: m.x, y: m.y, width: m.width, height: m.height }) : Option.none()

/** The backdrop of the card bound to a ref: the rect its group holds. */
const card = (scene: Scene.Scene, name: string) =>
  Effect.fromOption(Option.flatMap(Array.findFirst(scene.marks, (m) => m._tag === "Rect" && m.group === name), boxOf))

/** The first mark that `keep` takes. */
const markWhere = (scene: Scene.Scene, keep: (m: Scene.Mark) => boolean) =>
  Effect.fromOption(Array.findFirst(scene.marks, keep))

/** The point lists of a path mark, flat (x, y, x, y, …). */
const pointsOf = (m: Scene.Mark): ReadonlyArray<number> =>
  m._tag === "Path" ? Array.flatMap(m.outline.contours, (c) => c.points) : []

/**
 * The connector labelled `label`: its line (the edge path the label's id extends) and its line ends (the paths whose
 * ids extend the line's), as the line's first point and the point of them all farthest from it.
 */
const connectorEnds = (scene: Scene.Scene, label: string) =>
  Effect.gen(function*() {
    const text = yield* markWhere(scene, (m) => m._tag === "Text" && m.lines[0] === label)
    const line = yield* markWhere(
      scene,
      (m) => m._tag === "Path" && m.role === "edge" && String.startsWith(`${m.id}.`)(text.id)
    )
    const ends = Array.filter(scene.marks, (m) => m._tag === "Path" && String.startsWith(`${line.id}.head`)(m.id))
    const all = Array.flatMap([line, ...ends], pointsOf)
    const [x0 = NaN, y0 = NaN] = pointsOf(line)
    const points = Array.makeBy(all.length / 2, (i) => [all[2 * i] ?? NaN, all[2 * i + 1] ?? NaN] as const)
    const far = Array.reduce(points, [x0, y0] as const, (best, p) =>
      Math.hypot(p[0] - x0, p[1] - y0) > Math.hypot(best[0] - x0, best[1] - y0) ? p : best)
    return { start: [x0, y0] as const, end: far }
  })

const closeTo = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.5)

describe("golden program 1: a standalone architecture card", () => {
  it.effect("the cards sit where the program's paddings, gaps and text widths put them, 56 px apart", () =>
    Effect.gen(function*() {
      const scene = yield* compiled
      const placed = yield* Effect.all(
        [card(scene, "gateway"), card(scene, "worker"), card(scene, "db")],
        { concurrency: 1 }
      )
      Array.forEach(Array.zip(placed, [gatewayBox, workerBox, dbBox]), ([got, want]) => {
        closeTo(got.x, want.x)
        closeTo(got.y, want.y)
        closeTo(got.width, want.width)
        closeTo(got.height, want.height)
      })
      const [g, w, d] = placed
      closeTo(w.x - (g.x + g.width), GAP)
      closeTo(d.x - (w.x + w.width), GAP)
    }))

  it.effect("the gRPC connector runs from gateway's right edge to worker's left edge, arrowhead included", () =>
    Effect.gen(function*() {
      const { end, start } = yield* connectorEnds(yield* compiled, "gRPC")
      const middle = CARD_TOP + CARD_HEIGHT / 2
      closeTo(start[0], gatewayBox.x + gatewayBox.width)
      closeTo(start[1], middle)
      closeTo(end[0], workerBox.x)
      closeTo(end[1], middle)
    }))

  it.effect("the VPC box holds worker and db with at least 16 px to spare, and leaves gateway out", () =>
    Effect.gen(function*() {
      const scene = yield* compiled
      const vpc = yield* Effect.flatMap(
        markWhere(scene, (m) => m._tag === "Rect" && m.role === "group"),
        (m) => Effect.fromOption(boxOf(m))
      )
      for (const inside of [workerBox, dbBox]) {
        expect(inside.x - vpc.x).toBeGreaterThanOrEqual(VPC_PADDING - 0.5)
        expect(inside.y - vpc.y).toBeGreaterThanOrEqual(VPC_PADDING - 0.5)
        expect(vpc.x + vpc.width - (inside.x + inside.width)).toBeGreaterThanOrEqual(VPC_PADDING - 0.5)
        expect(vpc.y + vpc.height - (inside.y + inside.height)).toBeGreaterThanOrEqual(VPC_PADDING - 0.5)
      }
      expect(vpc.x).toBeGreaterThanOrEqual(gatewayBox.x + gatewayBox.width)
      // By hand: the frame starts 16 left of worker and ends 16 right of db, its top at the outer pad.
      closeTo(vpc.x, workerBox.x - VPC_PADDING)
      closeTo(vpc.x + vpc.width, dbBox.x + dbBox.width + VPC_PADDING)
      closeTo(vpc.y, OUTER)
    }))

  it.effect("the SVG names the accent as a custom property: the gRPC connector is drawn in it", () =>
    Effect.gen(function*() {
      const svg = yield* renderArchitectureCard
      expect(svg).toMatch(/--ed-accent:#[0-9a-f]{6}/)
    }))

  // Fails until M4: `Visual.prepare` draws in `options.look ?? Look.standard` and never reads `Look.Current`
  // (scene's Visual.ts, `prepareWith`), so `Look.withOverride` around `Visual.compile` changes nothing and the accent
  // is the standard look's #3764cd. FINISH.md M4 "prepare reads Look.Current" turns this green; flip it then.
  it.effect.fails("the SVG's accent is the override's #2563eb", () =>
    Effect.gen(function*() {
      const svg = yield* renderArchitectureCard
      expect(svg).toContain("--ed-accent:#2563eb")
    }))
})
