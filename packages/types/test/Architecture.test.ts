import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { ArchitectureDiagram } from "@effect-diagram/types/types/architecture"
import { mermaid } from "@effect-diagram/types/types/architecture/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import docs from "../../effect-diagram/test/corpus/architecture-docs.json" with { type: "json" }
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const isInvalid = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>().$is("Invalid")

const td = new TestDiagram.Asserts(ArchitectureDiagram, mermaid)
const reading = td.reading()
const read = (text: string): ArchitectureDiagram => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: ArchitectureDiagram, width = 1440, layout?: ArchitectureDiagram["layout"]) =>
  td.drawing().succeedEffect({ ...model, ...(layout && { layout }) }, { width })
const laws = td.laws()
const centre = (scene: Scene.Scene, id: string) => {
  const b = Scene.bounds(Array.filter(scene.marks, (m) => m.id === id))
  return [b.x + b.width / 2, b.y + b.height / 2] as const
}
/** Each line that runs through a label other than its own. */
const crossings = (scene: Scene.Scene): Array<string> => {
  const texts = Array.filter(scene.marks, isText)
  return Array.flatMap(scene.marks, (l) => {
    if (!isPath(l) || l.role !== "edge" || String.includes(l.id, "#")) return []
    const at = globalThis.Array.from({ length: 97 }, (_, i) => Scene.pointAt(Scene.outline(l), { share: i / 96 }).point)
    return Array.flatMap(texts, (t) => {
      const b = Scene.bounds([t])
      const inside = Array.some(at, (p) => p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height)
      return t.part !== l.part && inside ? [`${l.id} x ${t.id}`] : []
    })
  })
}

const SAMPLE = `architecture-beta
  title Stack
  group api(cloud)[API]
  group inner[Inner] in api
  service db(database)[Database] in api
  service server(server)[Server] in inner
  service text "Hi" [Text]
  junction j
  junction k in api
  db:R -[reads]-> L:server
  server{group}:B <--> T:text{group}
  j:R -- L:k
  align row db text`

layer(Testing.TestTextMetrics.layer())("ArchitectureDiagram", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 6 examples", () => laws.verifyCorpusEffect(docs, "architecture", 6))

  it("reads groups, services, junctions, edges by their sides, and alignments", () => {
    const m = read(SAMPLE)
    expect(m.title).toBe("Stack")
    expect(m.groups).toEqual([{ id: "api", icon: "cloud", label: "API" }, {
      id: "inner",
      label: "Inner",
      parent: "api"
    }])
    expect(m.services).toEqual([
      { id: "db", icon: "database", label: "Database", group: "api" },
      { id: "server", icon: "server", label: "Server", group: "inner" },
      { id: "text", text: "Hi", label: "Text" }
    ])
    expect(m.junctions).toEqual([{ id: "j" }, { id: "k", group: "api" }])
    expect(m.edges).toEqual([
      { from: "db", fromSide: "right", to: "server", toSide: "left", label: "reads", arrow: "to" },
      { from: "server", fromSide: "bottom", to: "text", toSide: "top", arrow: "both", fromGroup: true, toGroup: true },
      { from: "j", fromSide: "right", to: "k", toSide: "left" }
    ])
    // A row lines up its parts' tops, so their icons sit in line.
    expect(m.layout).toEqual({ rules: [{ _tag: "Align", targets: ["db", "text"], axis: "y", at: "start" }] })
    // A part's group may come after it; what Mermaid refuses is refused.
    expect(read("architecture-beta\n  service a in g\n  group g\n").services).toEqual([{ id: "a", group: "g" }])
    const refused = [
      "architecture-beta\n  service a in nope",
      "architecture-beta\n  service a\n  service a",
      "architecture-beta\n  group g\n  a:L -- R:g",
      "architecture-beta\n  service a\n  service b\n  a:L{group} -- R:b",
      "architecture-beta\n  group"
    ]
    expect(Array.filter(refused, (text) => Result.isSuccess(Mermaid.read([mermaid])(text)))).toEqual([])
  })

  it("reports an align that names no part as a dangling reference, as check, problems and salvage do any", () => {
    const said = (problems: ReadonlyArray<{ code: string; severity: string; at: string }>) =>
      Array.map(problems, (p) => `${p.code} ${p.severity} ${p.at}`)
    const refused = (r: Result.Result<unknown, { readonly reason: Problem.DiagramError["reason"] }>) =>
      Result.isFailure(r) && isInvalid(r.failure.reason) ? said(r.failure.reason.problems) : []
    const text = "architecture-beta\n  service a(server)[A]\n  service b(database)[B]\n  a:R --> L:b\n  align row a zz"
    expect(refused(Mermaid.read([mermaid])(text))).toEqual(["dangling-ref error /layout/rules/0/targets/1"])
    const model = {
      services: [{ id: "a", icon: "server", label: "A" }, { id: "b", icon: "database", label: "B" }],
      edges: [{ from: "a", fromSide: "right", to: "b", toSide: "left", arrow: "to" }],
      layout: { rules: [{ _tag: "Align", targets: ["a", "zz"], axis: "y", at: "start" }] }
    }
    expect(refused(Diagram.check(ArchitectureDiagram, model))).toEqual(["dangling-ref error /layout/rules/0/targets/1"])
    const problems = Diagram.problems(ArchitectureDiagram, model)
    expect(said(problems)).toEqual(["dangling-ref error /layout/rules/0/targets/1"])
    // zz is two edits from a and from b, past its reach of one: no retarget, so its fix removes the align.
    expect(problems[0]?.fix).toEqual([
      { op: "remove", path: "/layout/rules/0", description: "removes the align of zz" }
    ])
    const near = { ...model, layout: { rules: [{ ...model.layout.rules[0], targets: ["a", "bb"] }] } }
    expect(Diagram.problems(ArchitectureDiagram, near)[0]?.fix).toEqual([
      { op: "replace", path: "/layout/rules/0/targets/1", value: "b", description: "retargets bb to b, the nearest id" }
    ])
    // Salvage drops the name and draws the rest; a part named by id or by key says nothing.
    const salvaged = Diagram.salvage(ArchitectureDiagram, model)
    expect(salvaged.model.layout).toEqual({ rules: [{ _tag: "Align", targets: ["a"], axis: "y", at: "start" }] })
    const named = { rules: [{ _tag: "Align" as const, targets: ["a", "services/b"], axis: "x" as const }] }
    expect(Diagram.problems(ArchitectureDiagram, { ...model, layout: named })).toEqual([])
    // With no part to retarget to, the fix removes the align.
    const alone = { services: [], edges: [], layout: { rules: [{ _tag: "Align", targets: ["x", "y"], axis: "x" }] } }
    expect(Array.map(Diagram.problems(ArchitectureDiagram, alone), (p) => p.fix?.[0]?.path)).toEqual([
      "/layout/rules/0",
      "/layout/rules/0"
    ])
  })

  it.effect("says a line that runs through a part it does not join, as an overlap", () =>
    Effect.gen(function*() {
      // On the stress engine, which puts each part at its pin and runs its lines straight (the grid routes round parts,
      // and the manual engine's lines go round them too).
      const at = (y: number) =>
        Array.zipWith(["a", "b", "c"], [40, 160, 280], (part, x) => ({ _tag: "Pin" as const, part, x, y }))
      const model = (b: number): ArchitectureDiagram => ({
        services: [
          { id: "a", icon: "server", label: "A" },
          { id: "b", icon: "database", label: "B" },
          { id: "c", icon: "disk", label: "C" }
        ],
        edges: [{ from: "a", fromSide: "right", to: "c", toSide: "left", arrow: "to" }],
        layout: {
          engine: "stress",
          rules: [...Array.filter(at(40), (r) => r.part !== "b"), ...Array.filter(at(b), (r) => r.part === "b")]
        }
      })
      const said = Array.map((yield* draw(model(40))).problems, (p) => [p.code, p.at, p.related])
      expect(said).toEqual([["overlap", "/edges/a->c", ["services/b"]]])
      // Out of the line's way, b is no stop on it, and nothing is said.
      expect((yield* draw(model(200))).problems).toEqual([])
    }))

  it.effect("says how far apart a rule's parts are drawn where it lines up their rooms and not what is seen", () =>
    Effect.gen(function*() {
      // A junction's dot is 10 px wide in the middle of a room of 48, an icon's: 19 px in from either side of it.
      const model: ArchitectureDiagram = {
        services: [{ id: "a", icon: "server" }, { id: "b", icon: "disk" }],
        junctions: [{ id: "j" }],
        edges: [{ from: "a", fromSide: "bottom", to: "j", toSide: "top" }]
      }
      const said = (targets: ReadonlyArray<string>, at?: "start" | "center" | "end") =>
        Effect.map(
          draw(model, 390, { rules: [{ _tag: "Align", targets, axis: "x", ...(at && { at }) }] }),
          ({ problems }) => Array.map(problems, (p) => [p.code, p.at, p.message, p.fix])
        )
      const apart = (ends: string) => [[
        "unmet",
        "/layout/rules/0",
        `the engine lined up the parts' rooms, but drawn their ${ends} are 19.0 px apart on x`,
        [{ op: "remove", path: "/layout/rules/0" }]
      ]]
      expect(yield* said(["a", "j"], "start")).toEqual(apart("starts"))
      expect(yield* said(["a", "j"], "end")).toEqual(apart("ends"))
      // Their middles are in line, as are the sides of two icons; and one part is in line with itself.
      expect(yield* said(["a", "j"], "center")).toEqual([])
      expect(yield* said(["a", "j"])).toEqual([])
      expect(yield* said(["a", "b"], "start")).toEqual([])
      expect(yield* said(["j"], "start")).toEqual([])
    }))

  it.effect("places parts by their edges' sides and groups whole, and its lines cross no labels at 390, 768 or 1440", () =>
    Effect.gen(function*() {
      // #0: db:L -- R:server puts the server left of the database, disk1:T -- B:server the disk under the server.
      const { scene } = yield* draw(read(docs[0] ?? ""))
      const [server, db, disk1] = Array.map(
        ["services/server", "services/db", "services/disk1"],
        (id) => centre(scene, id)
      )
      expect(server?.[0]).toBeLessThan(db?.[0] ?? NaN)
      expect(server?.[1]).toBeCloseTo(db?.[1] ?? NaN)
      expect(disk1?.[0]).toBeCloseTo(server?.[0] ?? NaN)
      expect(disk1?.[1]).toBeGreaterThan(server?.[1] ?? NaN)
      // #3: the columns line up across groups, as its `align column` lines across them ask.
      const three = (yield* draw(read(docs[3] ?? ""))).scene
      expect(centre(three, "services/src_b")[0]).toBeCloseTo(centre(three, "services/db_two")[0])
      expect(centre(three, "services/db_two")[0]).toBeCloseTo(centre(three, "services/brief")[0])
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [i, text] of docs.entries()) {
          const drawn = yield* draw(read(text), width)
          const said = Array.filter(drawn.problems, (p) => !["unknown-shape", "wrapped"].includes(p.code))
          found.push(
            ...Array.map([...crossings(drawn.scene), ...Array.map(said, (p) => p.code)], (s) => `#${i}@${width} ${s}`)
          )
        }
      }
      expect(found).toEqual([])
    }))

  it.effect("draws icons in squares, a pack's icon the look lacks as a card, reported, and junctions as dots", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw(read(docs[5] ?? ""))
      expect(Array.map(problems, (p) => [p.code, p.severity, p.at])).toEqual([
        ["unknown-shape", "warning", "/services/db/icon"],
        ["unknown-shape", "warning", "/services/disk1/icon"],
        ["unknown-shape", "warning", "/services/disk2/icon"],
        ["unknown-shape", "warning", "/services/server/icon"],
        ["unknown-shape", "warning", "/groups/api/icon"]
      ])
      expect(Array.some(scene.marks, (m) => m.id === "groups/api#icon0")).toBe(true)
      // #4: both lines through a junction meet at its dot, from opposite sides.
      const four = (yield* draw(read(docs[4] ?? ""))).scene
      const dot = centre(four, "junctions/junctionCenter")
      const ends = Array.map(["edges/left_disk->junctionCenter", "edges/junctionCenter->junctionRight"], (id) => {
        const m = Option.getOrUndefined(Array.findFirst(four.marks, (k) => k.id === id))
        const p = isPath(m) ? m.outline.contours[0]?.points ?? [] : []
        return String.endsWith(id, "junctionCenter") ? [p.at(-2), p.at(-1)] : [p[0], p[1]]
      })
      expect(Array.map(ends, ([x, y]) => [Math.abs((x ?? 0) - dot[0]) <= 6, Math.abs((y ?? 0) - dot[1]) < 0.5]))
        .toEqual([
          [true, true],
          [true, true]
        ])
    }))
})

layer(Testing.TestTextMetrics.layer())("ArchitectureDiagram", (it) => {
  it.effect("routes a line the square way would run through a part round it by the gaps, at 390 and 1440", () =>
    Effect.gen(function*() {
      // Each import enters its right side, and the grid puts one import right of another: Motion in Diagram's way.
      const model = read(`architecture-beta
  group ui(server)[ui]
  group public(cloud)[Public modules]
  group internal(disk)[internal]
  service view(server)[BoardView] in ui
  service diagram(server)[Diagram] in public
  service board(server)[board] in internal
  service iscene(server)[scene] in internal
  service motion(server)[Motion] in public
  service scene(server)[Scene] in public
  service text(server)[Text] in public
  view:L --> R:diagram
  view:L --> R:board
  view:L --> R:iscene
  view:L --> R:motion
  view:L --> R:scene
  view:L --> R:text`)
      for (const width of [390, 1440]) {
        const { problems, scene } = yield* draw(model, width)
        expect(Array.map(problems, (p) => p.code)).toEqual([])
        expect(crossings(scene)).toEqual([])
        // Into the right side of the part beside Motion, from the gap between them.
        const line = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === "edges/view->diagram"))
        const [motion, diagram] = Array.map(["services/motion", "services/diagram"], (id) => centre(scene, id))
        const q = isPath(line) ? line.outline.contours[0]?.points ?? [] : []
        expect(motion?.[0]).toBeGreaterThan(diagram?.[0] ?? NaN)
        expect(q.at(-2)).toBeLessThan(motion?.[0] ?? NaN)
      }
    }))

  it.effect(
    "draws the narrow form's lines down its flow, none back through a service it joins, those joined to nothing a rank each",
    () =>
      Effect.gen(function*() {
        // A row of left-to-right sides too long for 390 px, and three services joined to nothing.
        const model = read(`architecture-beta
  service a(internet)[Browser tab]
  service b(server)[Edge proxy]
  service c(server)[Web server]
  service d(database)[Primary store]
  service e(disk)[Object store]
  service f(cloud)[Backup region]
  service g(server)[Worker pool]
  service h(server)[Mail relay]
  service i(disk)[Audit log]
  service j(disk)[Cold archive]
  service k(server)[Status page]
  a:R --> L:b
  b:R --> L:c
  c:R --> L:d
  d:R --> L:e
  e:R --> L:f
  c:B --> T:g
  g:R --> L:h`)
        const { problems, scene } = yield* draw(model, 390)
        expect(scene.fit.form).toBe("narrow")
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
        expect(Array.map(Array.filter(problems, (p) => p.code !== "form-changed"), (p) => p.code)).toEqual([])
        // No line crosses a title, its ends' included, nor runs inside the icon of a service it joins.
        expect(crossings(scene)).toEqual([])
        const inside = Array.flatMap(scene.marks, (l) => {
          if (!isPath(l) || l.role !== "edge" || String.includes(l.id, "#")) return []
          const at = globalThis.Array.from({ length: 97 }, (_, i) =>
            Scene.pointAt(Scene.outline(l), { share: i / 96 }).point)
          return Array.flatMap(String.split(String.replace(l.part ?? "", "edges/", ""), "->"), (end) => {
            const b = Scene.bounds(Array.filter(scene.marks, (m) =>
              m.id === `services/${end}`))
            const hit = Array.some(at, (p) =>
              p.x > b.x + 2 && p.x < b.x + b.width - 2 && p.y > b.y + 2 && p.y < b.y + b.height - 2)
            return hit ? [`${l.id} in services/${end}`] : []
          })
        })
        expect(inside).toEqual([])
        // Joined to nothing, each in a rank of its own, not side by side in the first.
        const ys = Array.map(["i", "j", "k"], (id) =>
          Math.round(centre(scene, `services/${id}`)[1]))
        expect(new Set(ys).size).toBe(3)
      })
  )

  it.effect("leaves services joined to nothing in their ranks under a rule of lines or of a group, which names none", () =>
    Effect.gen(function*() {
      // A group of a service's id, and a selector that picks every part, for the lines of a port.
      const model: ArchitectureDiagram = {
        services: [{ id: "a", group: "c" }, { id: "b", group: "c" }, { id: "c" }, { id: "d" }],
        groups: [{ id: "c" }],
        edges: [{ from: "a", fromSide: "right", to: "b", toSide: "left" }]
      }
      const ranks = ({ scene }: { readonly scene: Scene.Scene }) =>
        Array.map(["c", "d"], (id) => centre(scene, `services/${id}`)[1])
      const free = ranks(yield* draw(model, 1440, { engine: "layered" }))
      expect(free[1]).toBeGreaterThan(free[0] ?? NaN)
      const port = yield* draw(model, 1440, {
        engine: "layered",
        rules: [{ _tag: "Port", lines: {}, end: "from", side: "after" }]
      })
      const group = yield* draw(model, 1440, {
        engine: "layered",
        rules: [{ _tag: "Group", group: "c", direction: "TB" }]
      })
      expect([ranks(port), ranks(group)]).toEqual([free, free])
    }))

  it.effect("says nothing of the order it gives services joined to nothing, where a group keeps one out of it", () =>
    Effect.gen(function*() {
      // b's rank is the group's too, so the three do not follow one another; and no rule was written.
      const model: ArchitectureDiagram = {
        services: [{ id: "a", group: "g" }, { id: "b" }, { id: "c" }],
        groups: [{ id: "g" }],
        edges: []
      }
      expect((yield* draw(model, 1440, { engine: "layered" })).problems).toEqual([])
    }))

  it.effect("draws with each of its engines, the sides handed only to those that read them", () =>
    Effect.gen(function*() {
      const model = read(docs[1] ?? "")
      const found: Array<readonly [string, number, Array<string>]> = []
      for (const engine of ["grid", "layered", "stress", "manual"]) {
        const { problems, scene } = yield* draw(model, 1440, Struct.assign(model.layout ?? {}, { engine }))
        const drawn = Array.filter(scene.marks, (m) => m.role === "node" && String.startsWith(m.id, "services/")).length
        found.push([engine, drawn, Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.message)])
      }
      // The `align column` line is the author's: an engine that does not honour Align says so.
      expect(found).toEqual([
        ["grid", 4, []],
        ["layered", 4, []],
        ["stress", 4, []],
        ["manual", 4, ["the manual engine does not honour Align"]]
      ])
    }))

  it("writes what it reads", () => {
    const m = read(SAMPLE)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
    const odd = { ...m, layout: { rules: [{ _tag: "Align", targets: ["db", "text"], axis: "y" }] } } as const
    expect(read(write(odd).text)).toEqual(odd)
  })

  it("matches qualified collection/id targets in Align rules without duplicating already-listed parts", () => {
    const base = {
      services: [{ id: "db" }, { id: "api" }],
      junctions: [{ id: "db" }],
      edges: []
    }
    const check = (targets: ReadonlyArray<string>) =>
      Diagram.problems(ArchitectureDiagram, {
        ...base,
        layout: { rules: [{ _tag: "Align", targets, axis: "x" }] }
      })[0]?.fix?.[0]
    expect(check(["db", "services/ap"])).toMatchObject({ op: "replace", value: "services/api" })
    expect(check(["services/db", "junctions/dc"])).toMatchObject({ op: "replace", value: "junctions/db" })
    expect(check(["services/db", "zz"])).toMatchObject({ op: "remove", path: "/layout/rules/0" })
    expect(check(["db", "services/zz"])).toMatchObject({ op: "remove", path: "/layout/rules/0" })
  })
})
