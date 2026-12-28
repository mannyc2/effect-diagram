/**
 * The camera and the page's scroll from outside (DESIGN-3 §14). A view is solved to fit what must show into the
 * frame's focus, within the zoom limits, and kept inside the picture when it is drawn: never past the page. The
 * camera's facts say what should be in view, and it arrives when their times say; the action is read from the lines
 * it watches; a press with force shakes it and nothing else does; the page's scroll is a line of its own, which the
 * actors on the page ride and a caption doesn't.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Film from "@effect-diagram/motion/Film"
import * as Page from "@effect-diagram/motion/Page"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Script from "@effect-diagram/motion/Script"
import * as Svg from "@effect-diagram/render/Svg"
import * as Transition from "@effect-diagram/morph/Transition"
import * as View from "@effect-diagram/motion/View"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import { dot, page, rest } from "./script-actor.ts"

const sceneJson = Schema.toCodecJson(Scene.Schema)
const toJson = Schema.encodeEffect(sceneJson)
const fromJson = Schema.decodeUnknownEffect(sceneJson)
const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))
const frame = { width: 1280, height: 720 }
const codes = <S, R>(line: Script.Line<S, R>) => Array.map(line.problems, (p) => p.code)
const between = (minimum: number, maximum: number) => Schema.Finite.check(Schema.isBetween({ minimum, maximum }))
const copy = { x: 600, y: 400, width: 40, height: 40 }
const play = { x: 900, y: 600, width: 50, height: 50 }
const boxOf = (part: string) => Option.getOrThrow(HashMap.get(page.parts, part)).box
const onHeadline = { ...rest, x: 300, y: 200 }

describe("View.solve and the crop", () => {
  it("fits a box into the frame as far in as the zoom limits allow, centred on it", () => {
    const view = View.solve(copy, frame, { zoom: { max: 4 / 3 } })
    expect(view.zoom).toBeCloseTo(4 / 3, 12)
    expect([view.x, view.y]).toEqual([620, 420])
    expect(View.shows(view, 0, frame, copy)).toBe(true)
    // With no limits given the camera only pans: nothing zooms.
    expect(View.solve(copy, frame).zoom).toBe(1)
  })

  it("fits a box into the focus: its middle on the focus's middle, as far in as fits", () => {
    const focus = { x: 640, y: 0, width: 640, height: 720 }
    const view = View.solve({ x: 600, y: 300, width: 200, height: 100 }, frame, { zoom: { max: 8 }, focus })
    expect(view.zoom).toBeCloseTo(3.2, 12)
    const m = View.matrix(view, 0, frame)
    // The box's middle (700, 350) shows at the focus's middle (960, 360).
    expect(m[0] * 700 + m[4]).toBeCloseTo(960, 9)
    expect(m[3] * 350 + m[5]).toBeCloseTo(360, 9)
    expect(View.shows(view, 0, frame, { x: 600, y: 300, width: 200, height: 100 }, focus)).toBe(true)
  })

  it.effect("shows any box of the picture whole, within the zoom limits, whatever the page has scrolled", () =>
    Effect.gen(function*() {
      const Case = Schema.Struct({
        x: between(0, 1200),
        y: between(0, 640),
        width: between(1, 600),
        height: between(1, 400),
        max: between(1, 4),
        scroll: between(0, 2000)
      })
      const result = yield* Arbitrary.checkEffect(Arbitrary.schema(Case), (c) => {
        const box = {
          x: c.x,
          y: c.y + c.scroll,
          width: Math.min(c.width, 1280 - c.x),
          height: Math.min(c.height, 720 - c.y)
        }
        const view = View.solve(box, frame, { zoom: { max: c.max } })
        const fits = box.width * view.zoom <= 1280 + 1e-9 && box.height * view.zoom <= 720 + 1e-9
        const within = Number.between(view.zoom, { minimum: 1, maximum: c.max + 1e-12 })
        return within && fits && View.shows(view, c.scroll, frame, box)
      }, { runs: 200, seed: 3 })
      expect(Arbitrary.formatCheckFailure(result)).toBeUndefined()
    }))

  it.effect("never crops past the page: the crop of any view is inside the picture, and the map fills the frame", () =>
    Effect.gen(function*() {
      const Case = Schema.Struct({
        x: between(-3000, 3000),
        y: between(-3000, 3000),
        zoom: between(1, 6),
        scroll: between(0, 3000)
      })
      const result = yield* Arbitrary.checkEffect(Arbitrary.schema(Case), (c) => {
        const view = { x: c.x, y: c.y, zoom: c.zoom }
        const crop = View.crop(view, c.scroll, frame)
        const m = View.matrix(view, c.scroll, frame)
        const inside = crop.x >= -1e-9 && crop.y >= -1e-9 && crop.x + crop.width <= 1280 + 1e-9 &&
          crop.y + crop.height <= 720 + 1e-9
        const fills = Math.abs(m[0] * crop.x + m[4]) < 1e-6 &&
          Math.abs(m[3] * (crop.y + crop.height) + m[5] - 720) < 1e-6
        return inside && fills
      }, { runs: 200, seed: 5 })
      expect(Arbitrary.formatCheckFailure(result)).toBeUndefined()
    }))
})

layer(Page.layerOf(page))("the camera", (it) => {
  const framing = { zoom: { max: 4 / 3 } }

  it.effect("arrives at each view when its fact says, on its frame, and holds it", () =>
    Effect.gen(function*() {
      const shots = Script.make([
        Script.at(1000, View.LookedAt.make({ at: ["copy"], id: "look-1" })),
        Script.at(3000, View.LookedAt.make({ at: "page" }))
      ])
      const line = yield* View.plan(shots, { ...framing, opening: ["headline"] })
      expect(codes(line)).toEqual([])
      const opening = yield* View.lookingAt(["headline"], framing)
      expect(yield* line.at(0)).toEqual(opening)
      expect(yield* line.at(1000)).toEqual(View.solve(copy, frame, framing))
      expect(yield* line.at(2000)).toEqual(View.solve(copy, frame, framing))
      // The whole page: zoom 1, the frame as the page was read.
      expect((yield* line.at(3000)).zoom).toBe(1)
      const ends = Array.filter(line.moments, (m) => m.pinned)
      expect(Array.map(ends, (m) => [m.fact, Duration.toMillis(m.time), m.frame])).toEqual([[0, 1000, 30], [
        1,
        3000,
        90
      ]])
      expect(ends[0]?.id).toBe("look-1")
      // It leaves as late as its move allows: still on the opening view a moment before.
      const move = Option.getOrThrow(Array.findFirst(line.spans, (s) => s.fact === 0))
      expect(Duration.toMillis(move.end)).toBe(1000)
      expect(yield* line.at(Duration.toMillis(move.start) - 1)).toEqual(opening)
    }).pipe(at30))

  it.effect("moves for longer the farther it goes, and cuts when asked", () =>
    Effect.gen(function*() {
      const near = yield* View.plan(Script.make([Script.at(2000, View.LookedAt.make({ at: ["command"] }))]), {
        ...framing,
        opening: ["copy"]
      })
      const far = yield* View.plan(Script.make([Script.at(2000, View.LookedAt.make({ at: ["play"] }))]), {
        ...framing,
        opening: ["headline"]
      })
      const length = (line: Script.Line<View.View>) =>
        Array.match(line.spans, {
          onEmpty: () => 0,
          onNonEmpty: ([s]) => Duration.toMillis(s.end) - Duration.toMillis(s.start)
        })
      expect(length(far)).toBeGreaterThan(length(near))
      const cut = yield* View.plan(Script.make([Script.at(2000, View.LookedAt.make({ at: ["play"], by: "cut" }))]), {
        ...framing,
        opening: ["headline"]
      })
      expect(yield* cut.at(1999)).toEqual(yield* View.lookingAt(["headline"], framing))
      expect(yield* cut.at(2000)).toEqual(View.solve(play, frame, framing))
      const odd = yield* View.plan(
        Script.make([Script.at(2000, View.LookedAt.make({ at: ["play"], by: "whip" }))]),
        framing
      )
      expect(codes(odd)).toEqual(["script/unknown-way"])
    }).pipe(at30))

  it.effect("reports a part the page doesn't have at the shot that names it", () =>
    Effect.gen(function*() {
      const line = yield* View.plan(
        Script.make([
          Script.at(1000, View.LookedAt.make({ at: "action" })),
          Script.at(2000, View.LookedAt.make({ at: ["nowhere"] }))
        ]),
        framing
      )
      expect(Array.map(line.problems, (p) => [p.code, p.at])).toEqual([["script/unknown-part", "/1"]])
    }).pipe(at30))

  it.effect("frames the action: the actor where it is, its next move and what that move acts on, a lag after each landing", () =>
    Effect.gen(function*() {
      const lead = yield* Script.plan(
        Script.make([
          Script.at(1000, Script.Arrived.make({ on: "command" })),
          Script.at(3000, Script.Pressed.make({ part: "copy" })),
          Script.at(5000, Script.Arrived.make({ on: "play" }))
        ]),
        dot,
        onHeadline
      )
      expect(codes(lead)).toEqual([])
      const lag = 300
      const camera = yield* View.plan(Script.make([Script.at(500, View.LookedAt.make({ at: "action" }))]), {
        zoom: { max: 2 },
        padding: 10,
        watching: [lead],
        lag
      })
      expect(codes(camera)).toEqual([])
      expect(Array.map(lead.spans, (s) => s.part)).toEqual(["command", "copy", "play"])
      // One view a landing, each settling `lag` after it: the actor where it landed, and the part it acts on next.
      for (const [i, span] of lead.spans.entries()) {
        const view = yield* camera.at(Duration.toMillis(span.end) + lag)
        expect(View.shows(view, 0, frame, Scene.boundsOf(yield* lead.scene(Duration.toMillis(span.end))))).toBe(true)
        const next = lead.spans[i + 1]?.part
        if (next !== undefined) expect(View.shows(view, 0, frame, boxOf(next))).toBe(true)
      }
      // The first view, at the shot's time, shows the actor and the command box it hops to next.
      const first = yield* camera.at(500)
      expect(View.shows(first, 0, frame, boxOf("command"))).toBe(true)
      expect(View.shows(first, 0, frame, Scene.boundsOf(yield* lead.scene(500)))).toBe(true)
      // After the press on the copy icon, the view holds the play button the actor goes to next.
      const pressed = Option.getOrThrow(Array.findFirst(lead.spans, (s) => s.part === "copy"))
      const afterPress = yield* camera.at(Duration.toMillis(pressed.end) + lag)
      expect(View.shows(afterPress, 0, frame, play)).toBe(true)
    }).pipe(at30))

  it.effect("shakes on a press with force, dying away, and on nothing else", () =>
    Effect.gen(function*() {
      const lead = yield* Script.plan(
        Script.make([
          Script.at(1000, Script.Arrived.make({ on: "command" })),
          Script.at(3000, Script.Pressed.make({ part: "copy" }))
        ]),
        dot,
        onHeadline
      )
      const contact = Option.getOrThrow(Array.head(lead.contacts))
      expect(contact.force).toBeGreaterThan(0)
      const shots = Script.make([Script.at(500, View.LookedAt.make({ at: "page" }))])
      const shake = { threshold: contact.force / 2, amount: 0.01, length: 400, frequency: 14 }
      const still = yield* View.plan(shots, { watching: [lead] })
      const shaken = yield* View.plan(shots, { watching: [lead], shake })
      const calm = yield* View.plan(shots, { watching: [lead], shake: { ...shake, threshold: contact.force * 2 } })
      const t = Duration.toMillis(contact.time)
      const moved = (a: View.View, b: View.View) => Math.hypot(a.x - b.x, a.y - b.y)
      // Before the contact, and once it has died away, the camera is where it would be.
      expect(moved(yield* shaken.at(t - 10), yield* still.at(t - 10))).toBe(0)
      expect(moved(yield* shaken.at(t + 400), yield* still.at(t + 400))).toBe(0)
      // On the contact it is kicked, by the amount for the force, and less as it dies away.
      const kick = moved(yield* shaken.at(t), yield* still.at(t))
      expect(kick).toBeCloseTo(Math.min(Infinity, 0.01 * contact.force), 6)
      expect(moved(yield* shaken.at(t + 300), yield* still.at(t + 300))).toBeLessThan(kick)
      // Under the threshold, nothing shakes.
      expect(moved(yield* calm.at(t), yield* still.at(t))).toBe(0)
    }).pipe(at30))
})

const tall = Page.snapshotOf({ demo: { x: 0, y: 1200, width: 1280, height: 400 }, copy }, { x: 0, y: 0, ...frame })

layer(Page.layerOf(tall))(
  "the page's scroll",
  (it) => {
    it.effect("scrolls to show a part, landing when its fact says, for longer the farther it goes", () =>
      Effect.gen(function*() {
        const far = yield* Script.plan(
          Script.make([Script.at(3000, Script.Scrolled.make({ to: "demo" }))]),
          View.scroller(),
          View.top
        )
        expect(codes(far)).toEqual([])
        expect(yield* far.at(0)).toBe(0)
        expect(yield* far.at(3000)).toBe(1200)
        const [contact] = far.contacts
        expect(contact?.frame).toBe(90)
        const centred = yield* Script.plan(
          Script.make([Script.at(3000, Script.Scrolled.make({ to: "demo" }))]),
          View.scroller({ align: "center", most: 1000 }),
          View.top
        )
        // Its middle (1400) at the frame's middle is 1040 down, held to the most the page scrolls.
        expect(yield* centred.at(3000)).toBe(1000)
        const length = (line: Script.Line<number>) =>
          Array.match(line.spans, {
            onEmpty: () => 0,
            onNonEmpty: ([s]) => Duration.toMillis(s.end) - Duration.toMillis(s.start)
          })
        const near = yield* Script.plan(
          Script.make([Script.at(3000, Script.Scrolled.make({ to: "copy" }))]),
          View.scroller(),
          View.top
        )
        expect(length(far)).toBeGreaterThan(length(near))
        const shown = yield* Script.plan(
          Script.make([Script.at(3000, Script.Scrolled.make({ to: "copy" }))]),
          View.scroller({ align: "nearest" }),
          View.top
        )
        // Already in view: it doesn't scroll at all.
        expect(yield* shown.at(3000)).toBe(0)
      }).pipe(at30))

    it.effect("the actors ride it and a caption doesn't; the camera crops the frame where the page has scrolled to", () =>
      Effect.gen(function*() {
        const scroll = yield* Script.plan(
          Script.make([Script.at(2000, Script.Scrolled.make({ to: "demo" }))]),
          View.scroller(),
          View.top
        )
        const lead = yield* Script.plan(Script.make([Script.at(500, Script.Arrived.make({ on: "copy" }))]), dot, rest)
        const caption = yield* Script.plan(
          Script.make([Script.at(500, Script.Arrived.make({ on: "copy" }))]),
          dot,
          rest
        )
        const camera = yield* View.plan(Script.make([Script.at(2500, View.LookedAt.make({ at: ["copy"] }))]), {
          zoom: { max: 2 },
          scroll
        })
        const film = Film.make({
          cast: [lead, Film.cast(caption, "caption", { fixed: true })],
          width: 1280,
          height: 720,
          scroll,
          camera
        })
        const shown = yield* Film.frame(film, 3000)
        expect(shown.scroll).toBe(1200)
        const dotOf = (name: string) =>
          Option.getOrThrow(Array.findFirst(shown.scene.marks, (m) => m.id === `${name}/dot`))
        const rideOf = (name: string) =>
          Option.getOrThrow(Array.findFirst(shown.scene.groups ?? [], (g) => g.id === name)).transform
        expect(dotOf("dot")._tag).toBe("Ellipse")
        expect(rideOf("dot")).toEqual([1, 0, 0, 1, 0, -1200])
        expect(rideOf("caption")).toEqual([1, 0, 0, 1, 0, 0])
        expect(shown.scene.camera).toEqual(View.matrix(yield* camera.at(3000), 1200, frame))
        // The camera's last move ends after the cast's and the scroll's: the film runs to its end.
        expect(Duration.toMillis(camera.duration)).toBeGreaterThan(Duration.toMillis(scroll.duration))
        expect(Duration.toMillis(film.duration)).toBe(Duration.toMillis(camera.duration))
      }).pipe(at30))
  }
)

describe("placing and standing", () => {
  it("places a drawing so that its named point lands where asked, turned and scaled about it", () => {
    const prop: Scene.Scene = { ...Scene.empty(40, 40), points: { grip: { x: 10, y: 30 } } }
    const at = { x: 500, y: 200, rotate: 90, scale: 2 }
    const placement = Scene.placementOf(prop, { at, by: "grip" })
    const grip = Camera.toSpace(placement, { x: 10, y: 30 })
    expect(grip.x).toBeCloseTo(500, 9)
    expect(grip.y).toBeCloseTo(200, 9)
    const m = Scene.matrixOf(placement)
    expect(m[0] * 10 + m[2] * 30 + m[4]).toBeCloseTo(500, 9)
    expect(Scene.placementOf(prop, { at })).toEqual({ ...at })
    const placed = Scene.place(Scene.empty(800, 600), prop, { id: "mitten", transform: m })
    expect(placed.points["mitten/grip"]?.x).toBeCloseTo(500, 9)
  })

  it("finds the floor under a point: the nearest surface at or below it, its height there", () => {
    const surfaces = [
      { part: "shelf", from: { x: 0, y: 100 }, to: { x: 200, y: 100 } },
      { part: "floor", from: { x: 0, y: 400 }, to: { x: 1000, y: 400 } },
      { part: "ramp", from: { x: 300, y: 300 }, to: { x: 500, y: 200 } }
    ]
    expect(Option.map(Scene.surfaceUnder(surfaces, { x: 100, y: 50 }), (s) => [s.part, s.y])).toEqual(
      Option.some(["shelf", 100])
    )
    expect(Option.map(Scene.surfaceUnder(surfaces, { x: 100, y: 150 }), (s) => [s.part, s.y])).toEqual(
      Option.some(["floor", 400])
    )
    expect(Option.map(Scene.surfaceUnder(surfaces, { x: 400, y: 0 }), (s) => [s.part, s.y])).toEqual(
      Option.some(["ramp", 250])
    )
    expect(Scene.surfaceUnder(surfaces, { x: 2000, y: 0 })).toEqual(Option.none())
    expect(Option.map(Scene.surfaceUnder({ x: 100, y: 99.5 })(surfaces), (s) => s.part)).toEqual(Option.some("shelf"))
  })

  it.effect("draws a dash from its offset with its caps, reads both back, and blends the offset: a marching line", () =>
    Effect.gen(function*() {
      const line = (dashOffset: number): Scene.Scene => ({
        ...Scene.empty(200, 100),
        marks: [{
          _tag: "Path",
          id: "halo",
          role: "decoration",
          outline: Scene.cubicOutline([{ points: [10, 50, 70, 50, 130, 50, 190, 50], closed: false }]),
          paint: { stroke: "#000", strokeWidth: 4, dash: [6, 4], dashOffset, cap: "round" }
        }]
      })
      const svg = Svg.write(line(3), { colorMode: "literal" })
      expect(svg).toContain(`stroke-dashoffset="3"`)
      expect(svg).toContain(`stroke-linecap="round"`)
      const decoded = yield* fromJson(yield* toJson(line(3)))
      expect(decoded.marks[0]?.paint).toEqual({
        stroke: "#000",
        strokeWidth: 4,
        dash: [6, 4],
        dashOffset: 3,
        cap: "round"
      })
      const half = Transition.between(line(0), line(10), { duration: 400 }).at(200)
      expect(half.marks.length).toBe(1)
      expect(half.marks[0]?.paint?.dashOffset).toBeCloseTo(5, 0)
      expect(half.marks[0]?.paint?.cap).toBe("round")
    }))
})
