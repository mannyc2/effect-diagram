/**
 * The motion tools: `cast` (who can play), `film_plan` (when each fact of a film's scripts lands, and what is wrong with
 * it, at its place) and `film_sheet` (a line's key states side by side). The film is a dot's: on the shelf at 500 ms,
 * happy 300 ms later, on the button at 1600 ms; every move of the dot takes 300 ms. At 30 frames a second those are the
 * frames 15, 24 and 48.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Png from "@effect-diagram/render/Png"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { Boxes, example, host } from "./boxes.ts"
import { Dot, line, page } from "./dot.ts"

const isCharacter = Data.taggedEnum<Agent.CastResult>().$is("Character")
const isSvg = Data.taggedEnum<Agent.FilmSheetResult>().$is("Svg")
const ms = Duration.millis
const film: Agent.FilmInput = { page, cast: [line], rate: 30 }
const types = host([Boxes, Dot])
const places = (problems: ReadonlyArray<Problem.Problem>) => Array.map(problems, (p) => [p.code, p.at])
/** The dot with other entries in its script. */
const script = (...entries: ReadonlyArray<{ readonly at?: number; readonly fact: unknown }>) => ({
  type: "dot",
  script: { entries }
})

layer(types)("cast", (it) => {
  const DOT = {
    type: "dot",
    use: "A dot that goes from part to part.",
    moving: true,
    facts: ["Arrived", "Posed", "Pressed"],
    poses: ["rest", "happy"]
  }
  const BOXES = {
    type: "boxes",
    use: "Boxes and the lines between them.",
    moving: false,
    facts: ["Patched"],
    poses: []
  }

  it.effect("lists every type served: whether it moves by a manner of its own, its facts and its poses", () =>
    Effect.gen(function*() {
      expect(yield* Agent.cast({})).toEqual({ _tag: "Cast", cast: [BOXES, DOT], advice: Agent.motionInstructions })
    }))

  it.effect("lists them where none has the name asked for", () =>
    Effect.gen(function*() {
      const advice = "No type here is named ghost: pick one."
      expect(yield* Agent.cast({ type: "ghost" })).toEqual({ _tag: "Cast", cast: [BOXES, DOT], advice })
    }))

  it.effect("gives one in full: a first state, its state's Schema and its script's", () =>
    Effect.gen(function*() {
      const { script, ...dot } = yield* Agent.cast({ type: "dot" }).pipe(
        Effect.map((c) => isCharacter(c) ? c : expect.fail("no character"))
      )
      expect(dot).toEqual({
        _tag: "Character",
        ...DOT,
        state: Diagram.toJsonSchema(Dot),
        first: { x: 20, y: 20, face: "rest" },
        advice: Agent.motionInstructions
      })
      expect(script.dialect).toBe("draft-2020-12")
      expect(script.schema["required"]).toEqual(["entries"])
    }))
})

layer(types)("film_plan", (it) => {
  it.effect("puts each fact's moment on its frame: a pinned one on its time, one with no time after the one before", () =>
    Effect.gen(function*() {
      const speed = expect.any(globalThis.Number)
      const moment = (fact: number, at: number, frame: number, pinned: boolean, x: number, y: number) => ({
        name: "land",
        fact,
        time: ms(at),
        frame,
        pinned,
        point: { x, y },
        speed
      })
      expect(yield* Agent.filmPlan({ film })).toEqual({
        problems: [],
        summary: "1 lines, 1.6 s at 30 fps (49 frames): no problems",
        film: { width: 400, height: 300, rate: "30", duration: ms(1600), frames: 49 },
        lines: [{
          name: "dot",
          type: "dot",
          at: "/cast/0",
          duration: ms(1600),
          moments: [
            { ...moment(0, 500, 15, true, 100, 40), id: "hop" },
            moment(1, 800, 24, false, 100, 40),
            moment(2, 1600, 48, true, 290, 200)
          ],
          contacts: [],
          spans: [
            { fact: 0, id: "hop", start: ms(200), end: ms(500), part: "shelf" },
            { fact: 1, start: ms(500), end: ms(800) },
            { fact: 2, start: ms(1300), end: ms(1600), part: "button" }
          ]
        }]
      })
    }))

  it.effect("tells a press where it lands, by the entry it is written at", () =>
    Effect.gen(function*() {
      const pressed = { _tag: "Pressed", part: "button" }
      const cast = [script(
        { at: 100, fact: { _tag: "Nothing" } },
        { at: 1000, fact: { _tag: "Arrived", on: "button" } },
        { at: 1200, fact: pressed }
      )]
      const { lines, problems } = yield* Agent.filmPlan({ film: { ...film, cast } })
      expect(Array.map(problems, (p) => String.startsWith(p.at, "/cast/0/script/entries/0"))).toEqual([true])
      expect(lines[0]?.contacts).toMatchObject([{ fact: pressed, index: 2, time: ms(1200), frame: 36 }])
      expect(Array.map(lines[0]?.moments ?? [], (m) => m.fact)).toEqual([1, 2])
      expect(Array.map(lines[0]?.spans ?? [], (s) => s.fact)).toContain(1)
    }))

  it.effect("moves what a line says of the page to where the line is put on it", () =>
    Effect.gen(function*() {
      const cast = [{ ...line, at: { x: 7, y: -3 } }]
      const { lines } = yield* Agent.filmPlan({ film: { ...film, cast } })
      expect(Array.map(lines[0]?.moments ?? [], (m) => m.point)).toEqual([
        { x: 107, y: 37 },
        { x: 107, y: 37 },
        { x: 297, y: 197 }
      ])
    }))

  const rates: ReadonlyArray<readonly [string, Agent.FilmInput["rate"], rate: string, frames: number]> = [
    ["60 a second unless told", undefined, "60", 97],
    ["a number of them", 10, "10", 17]
  ]
  for (const [name, rate, said, frames] of rates) {
    it.effect(`counts its frames, ${name}`, () =>
      Effect.gen(function*() {
        const planned = yield* Agent.filmPlan({ film: { page, cast: [line], ...(rate === undefined ? {} : { rate }) } })
        expect(planned.film).toMatchObject({ rate: said, frames })
      }))
  }

  const boxes = { type: "boxes", first: example }
  const sizes: ReadonlyArray<readonly [string, Omit<Agent.FilmInput, "rate">, readonly [number, number]]> = [
    ["its page's view", { page, cast: [line] }, [400, 300]],
    ["its own, with the page's where it gives one side", { page, cast: [line], width: 500 }, [500, 300]],
    ["its own alone", { page, cast: [line], width: 500, height: 200 }, [500, 200]],
    ["with no page, what its lines first draw where they are put", {
      cast: [{ ...boxes, at: { x: 10, y: 5 } }, { ...boxes, name: "low", at: { x: 0, y: 30 } }]
    }, [150, 50]],
    ["its own side over what its lines draw", { cast: [boxes], height: 90 }, [140, 90]]
  ]
  for (const [name, input, size] of sizes) {
    it.effect(`is as large as ${name}`, () =>
      Effect.gen(function*() {
        const planned = yield* Agent.filmPlan({ film: input })
        expect([planned.film?.width, planned.film?.height]).toEqual(size)
      }))
  }

  it.effect("names a line after its type, and one whose name is taken after it with a number", () =>
    Effect.gen(function*() {
      const cast = [line, line, { ...line, name: "dot" }, { ...line, name: "own" }]
      const { lines, problems } = yield* Agent.filmPlan({ film: { ...film, cast } })
      expect(Array.map(lines, (l) => l.name)).toEqual(["dot", "dot-2", "dot-3", "own"])
      // Only a name someone wrote is a mistake.
      expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["duplicate-id", "/cast/2/name", "another line is named dot: this one is dot-3"]
      ])
    }))

  it.effect("says each mistake at its place in the film, and plans the rest", () =>
    Effect.gen(function*() {
      const lost = { nodes: [{ id: "a" }, { id: "b" }], links: [{ from: "a", to: "b" }, { from: "a", to: "zz" }] }
      const cast = [
        script(
          { at: 500, fact: { _tag: "Arrived" } },
          { at: 900, fact: { _tag: "Posed", name: "angry" } },
          { at: 1200, fact: { _tag: "Arrived", on: "nowhere" } },
          { at: 1800, fact: { _tag: "Arrived", on: "button" } }
        ),
        { type: "ghost" },
        { type: "boxes", first: lost }
      ]
      const planned = yield* Agent.filmPlan({
        film: { ...film, cast, camera: { shots: { entries: [] }, watching: ["dot", "ghost"] } }
      })
      expect(places(planned.problems)).toEqual([
        ["missing-field", "/cast/0/script/entries/0/fact/on"],
        ["wrong-value", "/cast/0/script/entries/1/fact/name"],
        ["unsupported", "/cast/1/type"],
        ["dangling-ref", "/cast/2/first/links/a->zz/to"],
        ["script/unknown-part", "/cast/0/script/entries/2"],
        ["dangling-ref", "/camera/watching/1"]
      ])
      const said = (code: string) => Array.map(Array.filter(planned.problems, (p) => p.code === code), (p) => p.message)
      expect(said("unsupported")).toEqual(["no type here is named ghost; served: boxes, dot"])
      expect(Array.last(said("dangling-ref"))).toMatchObject({ value: "no line of the cast is named ghost" })
      expect(Array.map(planned.lines, (l) => [l.name, l.type, l.at])).toEqual([
        ["dot", "dot", "/cast/0"],
        ["boxes", "boxes", "/cast/2"],
        ["camera", "camera", "/camera"]
      ])
      expect(planned.lines[0]?.moments).toMatchObject([{ fact: 3, frame: 54, pinned: true }])
    }))

  it.effect("says that an empty cast draws nothing", () =>
    Effect.gen(function*() {
      const planned = yield* Agent.filmPlan({ film: { cast: [] } })
      expect(planned.problems).toEqual([{
        code: "missing-field",
        severity: "error",
        at: "/cast",
        message: "the cast is empty: a film draws its lines, and has none"
      }])
      expect(planned.lines).toEqual([])
      expect(planned.film).toMatchObject({ width: 1, height: 1 })
    }))

  it.effect("plans a page's scroll as a line of its own, after the cast's and before the camera's", () =>
    Effect.gen(function*() {
      const scroll = { script: { entries: [{ at: 1000, fact: { _tag: "Scrolled", to: "button" } }, { fact: {} }] } }
      const camera = { shots: { entries: [{ at: 900, fact: { _tag: "LookedAt", at: ["shelf"] } }] } }
      const planned = yield* Agent.filmPlan({ film: { ...film, scroll, camera } })
      expect(Array.map(planned.lines, (l) => [l.name, l.type, l.at])).toEqual([
        ["dot", "dot", "/cast/0"],
        ["scroll", "scroll", "/scroll"],
        ["camera", "camera", "/camera"]
      ])
      expect(Array.map(planned.problems, (p) => String.startsWith(p.at, "/scroll/script/entries/1"))).toEqual([true])
    }))

  it.effect("says what its frames cut, at the line that draws it, a plate under the lines not counted among them", () =>
    Effect.gen(function*() {
      // The boxes' label, 16 px about x 20, begins 8 px left of the frame.
      const cast = [line, { ...boxes, at: { x: -20, y: 0 } }]
      const planned = yield* Agent.filmPlan({ film: { ...film, cast, plate: { href: "page.png" } } })
      expect(places(planned.problems)).toEqual([["outside-safe-area", "/cast/1"]])
      expect(planned.summary).toMatch(
        /^2 lines, 1\.6 s at 30 fps \(49 frames\): 0 errors, 1 warning \(first: outside-safe/
      )
    }))
})

layer(types)("film", (it) => {
  const boundsAt = (planned: Agent.PlannedFilm, i: number, at: number) =>
    Effect.map(planned.film.cast[i]?.scene(at) ?? Effect.die("no line"), Scene.boundsOf)

  it.effect("draws each line where it is put, on its way at half its move", () =>
    Effect.gen(function*() {
      const planned = yield* Agent.film({ ...film, cast: [line, { ...line, name: "low", at: { x: 5, y: 50 } }] })
      expect(yield* boundsAt(planned, 0, 0)).toEqual({ x: 14, y: 8, width: 12, height: 12 })
      expect(yield* boundsAt(planned, 1, 0)).toEqual({ x: 19, y: 58, width: 12, height: 12 })
      expect(yield* boundsAt(planned, 1, 1600)).toEqual({ x: 289, y: 238, width: 12, height: 12 })
      const { x, y } = yield* boundsAt(planned, 0, 350)
      expect([x > 14 && x < 94, y > 8 && y < 28]).toEqual([true, true])
    }).pipe(Effect.scoped))

  it.effect("keeps each line's keys, its first state's not among them", () =>
    Effect.gen(function*() {
      const { lines } = yield* Agent.film(film)
      expect(Array.map(lines[0]?.keys ?? [], (k) => [Duration.toMillis(k.time), k.fact])).toEqual([
        [500, 0],
        [800, 1],
        [1600, 2]
      ])
    }))

  it.effect("puts its plate under the lines, over the page's view unless it says where", () =>
    Effect.gen(function*() {
      const box = { x: 1, y: 2, width: 30, height: 40 }
      const plated = (plate: Agent.FilmInput["plate"]) => Agent.film({ ...film, ...(plate && { plate }) })
      const whole = yield* plated({ href: "page.png" })
      expect(Array.map(whole.film.cast, (c) => c.name)).toEqual(["plate", "dot"])
      expect(yield* boundsAt(whole, 0, 0)).toEqual(page.view)
      expect(yield* boundsAt(yield* plated({ href: "page.png", box }), 0, 800)).toEqual(box)
      expect(whole.film.cast[0]?.fixed).toBe(false)
      expect((yield* plated({ href: "page.png", fixed: true })).film.cast[0]?.fixed).toBe(true)
    }).pipe(Effect.scoped))
})

/** An SVG's size and where it puts each still, by the last two numbers of its map. */
const sizeOf = (svg: string) => /viewBox="0 0 (\S+) (\S+)"/.exec(svg)?.slice(1)
const stillsOf = (svg: string) =>
  Array.map(
    [...String.matchAll(svg, /data-group="(still-\d+)"[^>]*transform="matrix\(1 0 0 1 (\S+) (\S+)\)"/g)],
    (m) => m.slice(1)
  )
const marksOf = (svg: string) => Array.map([...String.matchAll(svg, /data-mark="([^"]*)"/g)], (m) => m[1])

layer(types)("film_sheet", (it) => {
  const sheet = (more: Partial<Agent.FilmSheetParams> = {}) =>
    Effect.gen(function*() {
      const drawn = yield* Agent.filmSheet({ film, as: "svg", ...more })
      return isSvg(drawn) ? drawn : expect.fail(`no sheet: ${Problem.summary(drawn.problems)}`)
    })

  it.effect("shows where the line starts, then each key of its moves", () =>
    Effect.gen(function*() {
      const { line, problems, stills } = yield* sheet()
      expect([line, problems]).toEqual(["dot", []])
      expect(stills).toEqual([
        { time: ms(0), frame: 0 },
        { time: ms(500), frame: 15, name: "land", fact: 0 },
        { time: ms(800), frame: 24, name: "land", fact: 1 },
        { time: ms(1600), frame: 48, name: "land", fact: 2 }
      ])
    }))

  // The dot is drawn from (14, 8), where it starts, and its line names the shelf and the button, down to (320, 230): with
  // 16 px round them each still is 338 by 254, its corner at (-2, -8). There are 24 px from one to the next.
  type Pair = readonly [number, number]
  const columns: ReadonlyArray<readonly [string, number | undefined, Pair, ReadonlyArray<Pair>]> = [
    ["about as many rows as columns", undefined, [700, 532], [[2, 8], [364, 8], [2, 286], [364, 286]]],
    ["one under another where told one column", 1, [338, 1088], [[2, 8], [2, 286], [2, 564], [2, 842]]],
    ["with a row not full", 3, [1062, 532], [[2, 8], [364, 8], [726, 8], [2, 286]]],
    ["in no more columns than there are stills", 12, [1424, 254], [[2, 8], [364, 8], [726, 8], [1088, 8]]]
  ]
  for (const [name, count, size, at] of columns) {
    it.effect(`sets the stills ${name}`, () =>
      Effect.gen(function*() {
        const { svg } = yield* sheet(count === undefined ? {} : { columns: count })
        expect(sizeOf(svg)).toEqual([`${size[0]}`, `${size[1]}`])
        expect(stillsOf(svg)).toEqual(Array.map(at, ([x, y], i) => [`still-${i}`, `${x}`, `${y}`]))
      }))
  }

  it.effect("outlines in each still the page's parts that are in it, under the line", () =>
    Effect.gen(function*() {
      const { svg } = yield* sheet()
      expect(Array.sort(marksOf(svg), Order.String)).toEqual(
        Array.flatMap(Array.range(0, 3), (i) =>
          Array.map(["dot", "page/button", "page/shelf"], (id) => `still-${i}/${id}`))
      )
      expect(Array.map(Array.chunksOf(marksOf(svg), 3), (c) =>
        c[2])).toEqual(
          Array.makeBy(4, (i) => `still-${i}/dot`)
        )
    }))

  it.effect("draws the line named, the cast's first unless one is", () =>
    Effect.gen(function*() {
      const cast = [{ ...line, name: "first" }, { ...line, name: "second" }]
      const scroll = { script: { entries: [] } }
      expect((yield* sheet({ film: { ...film, cast, scroll } })).line).toBe("first")
      expect((yield* sheet({ film: { ...film, cast, scroll }, line: "second" })).line).toBe("second")
    }))

  it.effect("shows a line that never moves once", () =>
    Effect.gen(function*() {
      const { stills, svg } = yield* sheet({ film: { page, cast: [{ type: "dot" }] } })
      expect(stills).toEqual([{ time: ms(0), frame: 0 }])
      // The dot's 12 px and 16 round them.
      expect(sizeOf(svg)).toEqual(["44", "44"])
    }))

  it.effect("shows the first 32 stills of more, and says how many there are", () =>
    Effect.gen(function*() {
      const turns = (count: number) =>
        script(...Array.makeBy(count, (i) => ({ fact: { _tag: "Posed", name: i % 2 === 0 ? "happy" : "rest" } })))
      const all = yield* sheet({ film: { ...film, cast: [turns(31)] } })
      expect([all.stills.length, all.problems]).toEqual([32, []])
      const cut = yield* sheet({ film: { ...film, cast: [turns(40)] } })
      expect(cut.stills).toHaveLength(32)
      expect(Array.map(cut.problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["omitted", "/line", "the sheet shows the first 32 of 41 stills"]
      ])
    }))

  const refused: ReadonlyArray<readonly [string, Omit<Agent.FilmSheetParams, "as">, object]> = [
    ["a line the cast has not", { film, line: "ghost" }, {
      code: "dangling-ref",
      at: "/line",
      message: "no line of the cast is named ghost"
    }],
    ["a line of the film that draws nothing", {
      film: { ...film, scroll: { script: { entries: [] } } },
      line: "scroll"
    }, {
      code: "dangling-ref",
      at: "/line",
      message: "no line of the cast is named scroll"
    }],
    ["a film with no line", { film: { page, cast: [{ type: "ghost" }] } }, {
      code: "dangling-ref",
      at: "/film/cast",
      message: "the film has no line to draw"
    }]
  ]
  for (const [name, params, problem] of refused) {
    it.effect(`refuses ${name}`, () =>
      Effect.gen(function*() {
        const answer = yield* Agent.filmSheet(params)
        expect(answer).toMatchObject({ _tag: "Refused", words: expect.stringMatching(/^\d errors?, /) })
        expect(Option.getOrThrow(Array.last(answer.problems))).toMatchObject(problem)
      }))
  }

  it.effect("is a PNG unless asked otherwise where the host draws them, else the SVG with a word on it", () =>
    Effect.gen(function*() {
      const rasterizer = Png.Rasterizer.of({ rasterize: () => Effect.succeed(new Uint8Array([1, 2])) })
      expect(yield* Agent.filmSheet({ film }).pipe(Effect.provideService(Png.Rasterizer, rasterizer))).toMatchObject({
        _tag: "Png",
        line: "dot",
        problems: [],
        png: new Uint8Array([1, 2])
      })
      const plain = yield* Agent.filmSheet({ film })
      expect(plain).toMatchObject({ _tag: "Svg", problems: [{ code: "unsupported", severity: "warning" }] })
    }))

  it.effect("is refused where it cannot be written, with what the film's plan says first", () =>
    Effect.gen(function*() {
      const failing = Png.Rasterizer.of({ rasterize: () => Effect.fail(new Png.PngError({ reason: "no room" })) })
      const cast = [line, { type: "ghost" }]
      const answer = yield* Agent.filmSheet({ film: { ...film, cast } }).pipe(
        Effect.provideService(Png.Rasterizer, failing)
      )
      expect(answer).toMatchObject({
        _tag: "Refused",
        problems: [{ code: "unsupported", at: "/cast/1/type" }, { code: "unsupported", message: "no PNG: no room" }]
      })
    }))
})
