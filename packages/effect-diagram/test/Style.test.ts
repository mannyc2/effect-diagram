/**
 * The look's rules, resolved once a draw for every type (`internal/look/style.ts`). A page with no Schema keys each
 * part as the type's catalog does, so a rule's `class` and `where` test the same element there as through the type;
 * every part a drawing names is one the model holds; and derived fields, knockout halos, shapes, icons, opacity,
 * colour precedence, `unhonored` attribution and layout-rule remove fixes all hold across types.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { ClassDiagram } from "effect-diagram/types/class"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Gantt } from "effect-diagram/types/gantt"
import { GitGraph } from "effect-diagram/types/gitgraph"
import { Info } from "effect-diagram/types/info"
import { Ishikawa } from "effect-diagram/types/ishikawa"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Packet } from "effect-diagram/types/packet"
import { Pie } from "effect-diagram/types/pie"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { Radar } from "effect-diagram/types/radar"
import { Sankey } from "effect-diagram/types/sankey"
import { Sequence } from "effect-diagram/types/sequence"
import { StateDiagram } from "effect-diagram/types/state"
import { Timeline } from "effect-diagram/types/timeline"
import { Treemap } from "effect-diagram/types/treemap"
import { UseCaseDiagram } from "effect-diagram/types/usecase"
import { Venn } from "effect-diagram/types/venn"
import { drawable as vennDrawable } from "effect-diagram/types/venn/draw"
import { Wardley } from "effect-diagram/types/wardley"
import { drawable as wardleyDrawable } from "effect-diagram/types/wardley/draw"
import { XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { listsOf } from "../../core/src/internal/run/pipeline.ts"
import { isText } from "./tags.ts"

/** A module under src/types, by its folder and file. */
const typeModule = (file: string) =>
  Effect.flatMap(
    Effect.fromResult(Url.fromString(`../src/types/${file}`, import.meta.url)),
    (url) => Effect.promise(() => import(url.href))
  )
const load = (dir: string) =>
  Effect.map(
    Effect.all([typeModule(`${dir}/draw.ts`), typeModule(`${dir}/index.ts`)], { concurrency: 2 }),
    ([free, full]) => ({
      drawable: free.drawable as Diagram.Drawable<unknown>,
      type: Option.getOrUndefined(Array.findFirst(Record.values(full), Diagram.isDiagram))!
    })
  )

const mark = (scene: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))

describe("Style", () => {
  it.effect("keys each part with no Schema as the catalog does, and every part a drawing names is the model's", () =>
    Effect.gen(function*() {
      for (const dir of Types.folders) {
        const { drawable, type } = yield* load(dir)
        const model = type.guide.example
        const free = drawable.collections ?? listsOf(model)
        const keys = new Set<string>()
        for (const c of type.collections) {
          const mine = Option.getOrUndefined(Array.findFirst(free, (k) => k.key === c.key))
          const elements = Part.elementsOf(model, c.key)
          if (elements.length === 0) continue
          expect(mine, `${type.name} keys ${c.key}`).toBeDefined()
          expect(Part.keysOf(elements, { ...c, ...mine, id: mine?.id ?? "id" }), `${type.name} ${c.key}`).toEqual(
            Part.keysOf(elements, c)
          )
          for (const k of Part.keysOf(elements, c)) keys.add(`${c.key}/${k}`)
        }
        const { scene } = yield* Diagram.draw(drawable, model, { width: 1440 })
        const strays = Array.flatMap(scene.marks, (m) => (m.part === undefined || keys.has(m.part) ? [] : [m.part]))
        expect([...new Set(strays)], `${type.name} draws parts the model does not hold`).toEqual([])
      }
      expect(
        vennDrawable.collections === undefined ? undefined : Array.map(vennDrawable.collections, (c) => c.key)
      ).toEqual(["sets", "overlaps", "texts"])
      expect(
        wardleyDrawable.collections === undefined ? undefined : Array.map(wardleyDrawable.collections, (c) => c.key)
      ).toEqual([
        "nodes",
        "links",
        "notes",
        "annotations",
        "forces"
      ])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("sees derived fields across mindmap, ishikawa, gitGraph, and inline Diagram.make", () =>
    Effect.gen(function*() {
      const mm = yield* Diagram.draw(Mindmap, {
        nodes: [{ id: "r" }, { id: "a", parent: "r" }, { id: "b", parent: "a" }],
        look: { rules: [{ when: { collection: "nodes", where: { depth: { is: 1 } } }, set: { fill: "danger" } }] }
      }, { width: 1440 })
      expect([
        mark(mm.scene, "nodes/r")?.paint?.fill,
        mark(mm.scene, "nodes/a")?.paint?.fill,
        mark(mm.scene, "nodes/b")?.paint?.fill
      ]).toEqual(["accentTint", "danger", "canvas"])

      const fishModel = {
        effect: "Slow",
        causes: [{ id: "cat" }, { id: "sub", parent: "cat" }],
        look: {
          rules: [{
            when: { collection: "causes", where: { category: { is: true } } },
            set: { fill: "danger", weight: 700 as const }
          }]
        }
      }
      const fish = yield* Diagram.draw(Ishikawa, fishModel, { width: 1440 })
      expect(mark(fish.scene, "causes/cat#box")?.paint?.fill).toBe("danger")
      expect(Array.some(fish.problems, (p) => p.code === "unhonored" && p.at === "/look/rules/0/set/weight")).toBe(true)

      const list = yield* Diagram.draw(Ishikawa, { ...fishModel, layout: { engine: "tree" } }, { width: 1440 })
      expect(mark(list.scene, "causes/cat")?.paint?.fill).toBe("danger")
      expect(mark(list.scene, "causes/sub")?.paint?.fill).toBe("canvas")
      expect(Array.filter(list.problems, (p) => p.code === "unhonored")).toEqual([])

      const git = yield* Diagram.draw(GitGraph, {
        branches: [{ id: "main" }],
        commits: [{ id: "c1", branch: "main" }, { id: "c2", branch: "hotfix" }],
        look: { rules: [{ when: { collection: "branches", ids: ["hotfix"] }, set: { weight: 700 } }] }
      }, { width: 1440 })
      expect(Array.some(git.problems, (p) => p.code === "unhonored" && p.at === "/look/rules/0/set/weight")).toBe(true)

      const CustomModel = Schema.Struct({
        items: Part.collection(Schema.Struct({ id: Schema.String }), { role: "node" }),
        ...Diagram.fields
      })
      const Custom = Diagram.make(CustomModel, {
        name: "custom",
        derive: (m) => ({ ...m, items: Array.map(m.items, (x, i) => (i === 0 ? { ...x, first: true } : x)) }),
        drawing: (m) =>
          Effect.succeed({
            ...Scene.empty(100, 40),
            type: "custom",
            marks: Array.map(m.items, (x, i) => ({
              _tag: "Rect" as const,
              id: `items/${x.id}`,
              part: `items/${x.id}`,
              role: "node" as const,
              x: i * 40,
              y: 0,
              width: 30,
              height: 30,
              paint: { fill: "surface" }
            }))
          }),
        guide: { use: "test", avoid: "test", example: { items: [{ id: "a" }] } }
      })
      const custom = yield* Diagram.draw(Custom, {
        items: [{ id: "a" }, { id: "b" }],
        look: { rules: [{ when: { where: { first: { is: true } } }, set: { fill: "danger" } }] }
      })
      expect([mark(custom.scene, "items/a")?.paint?.fill, mark(custom.scene, "items/b")?.paint?.fill]).toEqual([
        "danger",
        "surface"
      ])
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

describe("Style", () => {
  it.effect("draws rule shape and icon, clears actor figure on shape override, and guards prototype keys", () =>
    Effect.gen(function*() {
      const noneLook = Look.merge(Look.standard, { rules: [{ when: { ids: ["a"] }, set: { shape: "none" } }] })
      expect(Array.some(Look.audit(noneLook), (p) => p.code === "unknown-shape")).toBe(true)

      const badShape = yield* Diagram.draw(Flowchart, {
        nodes: [{ id: "a" }],
        edges: [],
        look: { rules: [{ when: { ids: ["a"] }, set: { shape: "none" } }] }
      })
      expect(Array.some(badShape.problems, (p) => p.code === "unknown-shape")).toBe(true)

      const uc = yield* Diagram.draw(UseCaseDiagram, {
        actors: [{ id: "u" }, { id: "v" }],
        useCases: [{ id: "c" }],
        relationships: [{ from: "u", to: "c" }],
        look: {
          rules: [
            { when: { ids: ["u"] }, set: { shape: "circle" } },
            { when: { ids: ["v"] }, set: { shape: "person" } }
          ]
        }
      })
      expect(mark(uc.scene, "actors/u")?._tag).toBe("Ellipse")
      expect(mark(uc.scene, "actors/v")?._tag).toBe("Path")

      const cls = yield* Diagram.draw(ClassDiagram, {
        classes: [{ id: "A", members: ["+int age"] }],
        relations: [],
        look: { rules: [{ when: { ids: ["A"] }, set: { shape: "circle" } }] }
      })
      expect(mark(cls.scene, "classes/A")?._tag).toBe("Rect")
      expect(Array.some(cls.problems, (p) => p.code === "unhonored" && p.at === "/classes/A")).toBe(true)

      const arch = yield* Diagram.draw(ArchitectureDiagram, {
        groups: [{ id: "g" }],
        services: [{ id: "api", icon: "server", group: "g" }, { id: "db" }],
        edges: [],
        look: {
          rules: [
            { when: { ids: ["api"] }, set: { icon: "missing" } },
            { when: { ids: ["db"] }, set: { icon: "toString" } },
            { when: { ids: ["g"] }, set: { icon: "nope" } }
          ]
        }
      })
      expect(Array.map(Array.filter(arch.problems, (p) => p.code === "unknown-shape"), (p) => p.at)).toEqual([
        "/services/api",
        "/services/db",
        "/groups/g"
      ])

      const archOk = yield* Diagram.draw(ArchitectureDiagram, {
        groups: [{ id: "g", label: "Net" }],
        services: [{ id: "db", label: "DB" }],
        edges: [],
        look: {
          rules: [
            { when: { ids: ["db"] }, set: { icon: "database" } },
            { when: { ids: ["g"] }, set: { icon: "cloud" } }
          ]
        }
      })
      expect(Array.filter(archOk.problems, (p) => p.code === "unknown-shape")).toEqual([])
      expect(mark(archOk.scene, "services/db")?._tag).toBe("Path")
      expect(Array.some(archOk.scene.marks, (m) => String.startsWith(m.id, "groups/g#icon"))).toBe(true)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("applies Drawable.styles under rules and omits bar fill on composite fork states", () =>
    Effect.gen(function*() {
      const drawn = yield* Diagram.draw(StateDiagram, {
        states: [
          { id: "leafFork", kind: "fork" },
          { id: "styledFork", kind: "fork" },
          { id: "compFork", kind: "fork" },
          { id: "child", parent: "compFork" }
        ],
        transitions: [],
        look: { rules: [{ when: { ids: ["styledFork"] }, set: { fill: "danger" } }] }
      })
      expect(mark(drawn.scene, "states/leafFork")?.paint?.fill).toBe("strong")
      expect(mark(drawn.scene, "states/styledFork")?.paint?.fill).toBe("danger")
      expect(mark(drawn.scene, "states/compFork")?.paint?.fill).not.toBe("strong")
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("uses stroke as bar colour fallback in pie, sankey (nodes and links), quadrant, and xychart", () =>
    Effect.gen(function*() {
      /** The paint of the mark `id`, when it is drawn and painted. */
      const paint = (scene: Scene.Scene, id: string) => mark(scene, id)?.paint
      const pie = yield* Diagram.draw(Pie, {
        slices: [{ label: "A", value: 10 }, { label: "B", value: 5 }],
        look: { rules: [{ when: { ids: ["A"] }, set: { stroke: "danger" } }] }
      })
      expect(paint(pie.scene, "slices/A")?.fill).toBe("danger")
      expect(paint(pie.scene, "slices/A")?.stroke).toBe("canvas")

      const sankey = yield* Diagram.draw(Sankey, {
        nodes: [{ name: "a" }, { name: "b" }],
        links: [{ source: "a", target: "b", value: 10 }],
        look: {
          rules: [
            { when: { collection: "nodes", ids: ["a"] }, set: { stroke: "danger" } },
            { when: { collection: "links" }, set: { stroke: "success" } }
          ]
        }
      })
      expect(paint(sankey.scene, "nodes/a")?.fill).toBe("danger")
      expect(paint(sankey.scene, "links/a->b")?.fill).toBe("success")

      const quad = yield* Diagram.draw(QuadrantChart, {
        points: [{ label: "P1", x: 0.5, y: 0.5 }],
        look: { rules: [{ when: { ids: ["P1"] }, set: { stroke: "danger" } }] }
      })
      expect(paint(quad.scene, "points/P1")?.fill).toBe("danger")

      const xy = yield* Diagram.draw(XyChart, {
        series: [{ id: "rev", kind: "bar" }, { id: "trend", kind: "line" }],
        rows: [{ label: "Q1", values: [10, 12] }, { label: "Q2", values: [20, 18] }],
        look: {
          rules: [
            { when: { ids: ["rev"] }, set: { stroke: "danger" } },
            { when: { ids: ["trend"] }, set: { stroke: "success" } },
            { when: { ids: ["Q1"] }, set: { stroke: "warning" } }
          ]
        }
      })
      expect(xy.problems).toEqual([])
      expect(paint(xy.scene, "rows/Q2#rev")?.fill).toBe("danger")
      expect(paint(xy.scene, "rows/Q1#rev")?.fill).toBe("warning")
      // Knockout canvas strokes on line casing and dots remain `"canvas"`.
      expect(paint(xy.scene, "series/trend#casing")?.stroke).toBe("canvas")
      expect(paint(xy.scene, "series/trend")?.stroke).toBe("success")
      expect(paint(xy.scene, "rows/Q1#trend")?.stroke).toBe("canvas")

      const rail = yield* Diagram.draw(Flowchart, {
        nodes: [{ id: "a" }, { id: "b" }],
        edges: [{ from: "a", to: "b" }],
        layout: { engine: "rail" },
        look: { rules: [{ when: { ids: ["a"] }, set: { stroke: "danger" } }] }
      })
      expect(paint(rail.scene, "nodes/a")?.stroke).toBe("canvas")
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("does not emit small-target on sequence, packet, or wardley sub-marks with 24 px press targets", () =>
    Effect.gen(function*() {
      const seq = yield* Diagram.draw(Sequence, {
        participants: [{ id: "u", kind: "actor" }, { id: "db", kind: "database" }],
        steps: [{ type: "message", from: "u", to: "db", text: "hi" }]
      }, { width: 1440 })
      const pkt = yield* Diagram.draw(Packet, Packet.guide.example, { width: 1440 })
      const war = yield* Diagram.draw(Wardley, Wardley.guide.example, { width: 1440 })
      for (const [name, scene] of [["sequence", seq.scene], ["packet", pkt.scene], ["wardley", war.scene]] as const) {
        expect(Array.filter(Scene.lint(scene), (p) => p.code === "small-target"), name).toEqual([])
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

describe("Style", () => {
  it.effect("attributes unhonored rules accurately across shared looks, external per-type looks, and chrome", () =>
    Effect.gen(function*() {
      const shared: Look.Rule = { when: { ids: ["A"] }, set: { weight: 700 } }
      const pie = yield* Diagram.draw(Pie, {
        slices: [{ label: "A", value: 1 }],
        look: { rules: [{ ...shared }] }
      }, { look: Look.merge(Look.standard, { rules: [shared] }) })
      expect(Array.map(Array.filter(pie.problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "",
        "/look/rules/0/set/weight"
      ])

      const extInfo = yield* Diagram.draw(Info, {}, {
        look: Look.merge(Look.standard, { types: { info: { rules: [{ when: {}, set: { color: "accent" } }] } } })
      })
      expect(Array.map(Array.filter(extInfo.problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([""])

      const chromeOk = yield* Diagram.draw(Info, {
        title: "About",
        look: { rules: [{ when: { role: "title" }, set: { color: "accent" } }] }
      })
      expect(Array.filter(chromeOk.problems, (p) => p.code === "unhonored")).toEqual([])
      expect(mark(chromeOk.scene, "title")?.paint?.fill).toBe("accent")

      const chromeBad = yield* Diagram.draw(Info, {
        title: "About",
        look: { rules: [{ when: { role: "title" }, set: { weight: 700 } }] }
      })
      expect(Array.map(Array.filter(chromeBad.problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/look/rules/0/set/weight"
      ])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("handles opacity cleanly on radar washes and venn fills (including fill-opacity: 0)", () =>
    Effect.gen(function*() {
      const radar = yield* Diagram.draw(Radar, {
        axes: [{ id: "a" }, { id: "b" }, { id: "c" }],
        curves: [{ id: "c1", values: [1, 2, 3] }],
        look: { rules: [{ when: { ids: ["c1"] }, set: { opacity: 0.5 } }] }
      })
      expect(mark(radar.scene, "curves/c1")?.paint?.opacity).toBeCloseTo(0.05)
      expect(mark(radar.scene, "curves/c1#outline")?.paint?.opacity).toBe(0.5)
      expect(mark(radar.scene, "curves/c1#swatch")?.paint?.opacity).toBe(0.5)

      const venn = yield* Diagram.draw(Venn, {
        sets: [{ id: "A", size: 10 }, { id: "B", size: 10 }],
        overlaps: [{ sets: ["A", "B"], size: 3 }],
        texts: [{ id: "t", in: ["A"], label: "note" }],
        styles: [{ on: ["A"], style: { "fill-opacity": "0" } }],
        look: {
          rules: [
            { when: { ids: ["A"] }, set: { fill: "danger", opacity: 0.5 } },
            { when: { collection: "overlaps" }, set: { fill: "warning", opacity: 0.4 } },
            { when: { ids: ["t"] }, set: { opacity: 0.6 } }
          ]
        }
      })
      expect(mark(venn.scene, "sets/A")?.paint).toMatchObject({ fill: "danger", opacity: 0.5 })
      expect(mark(venn.scene, "sets/A#outline")?.paint?.opacity).toBeUndefined()
      expect(mark(venn.scene, "sets/A#label")?.paint?.opacity).toBeUndefined()
      expect(mark(venn.scene, "overlaps/#0")?.paint).toMatchObject({ fill: "warning", opacity: 0.4 })
      expect(mark(venn.scene, "texts/t")?.paint?.opacity).toBe(0.6)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("uses role group for treemap sections", () =>
    Effect.gen(function*() {
      const tm = yield* Diagram.draw(Treemap, {
        nodes: [{ id: "sec", name: "Sec" }, { id: "leaf", name: "Leaf", parent: "sec", value: 10 }],
        look: { rules: [{ when: { role: "group" }, set: { weight: 700, fill: "danger" } }] }
      }, { width: 800 })
      expect(mark(tm.scene, "nodes/sec")?.paint?.fill).toBe("danger")
      expect(mark(tm.scene, "nodes/leaf")?.paint?.fill).not.toBe("danger")
      const secText = Option.getOrUndefined(
        Array.findFirst(tm.scene.marks, (m) => isText(m) && m.part === "nodes/sec")
      )
      const leafText = Option.getOrUndefined(
        Array.findFirst(tm.scene.marks, (m) => isText(m) && m.part === "nodes/leaf")
      )
      expect(isText(secText) ? secText.font.weight : undefined).toBe(700)
      expect(isText(leafText) ? leafText.font.weight : undefined).not.toBe(700)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("attaches remove fixes to unmet layout rules, resolves multi-run sections, and reports when.state", () =>
    Effect.gen(function*() {
      const dupRule = { _tag: "Nudge" as const, targets: ["missing"], dx: 1 }
      const pie = yield* Diagram.draw(Pie, {
        slices: [{ label: "a", value: 1 }],
        layout: { rules: [dupRule, dupRule, { _tag: "Pin", part: "a", x: 0 }] }
      })
      const own = Array.filter(pie.problems, (p) => String.startsWith(p.at, "/layout/rules/"))
      expect(Array.map(own, (p) => [p.code, p.at, p.fix])).toEqual([
        ["unmet", "/layout/rules/0", [{ op: "remove", path: "/layout/rules/0" }]],
        ["unmet", "/layout/rules/1", [{ op: "remove", path: "/layout/rules/1" }]],
        ["unhonored", "/layout/rules/2", [{ op: "remove", path: "/layout/rules/2" }]]
      ])

      const xyPlot = yield* Diagram.draw(XyChart, {
        series: [{ id: "s", kind: "bar" }],
        rows: [{ label: "A", values: [5] }],
        layout: { rules: [{ _tag: "Nudge", targets: ["plot"], dx: 1 }] }
      })
      expect(Array.map(xyPlot.problems, (p) => [p.code, p.at])).toEqual([["unmet", "/layout/rules/0"]])

      const tl = yield* Diagram.draw(Timeline, {
        sections: [{ id: "s1", name: "S1" }, { id: "s2", name: "S2" }],
        periods: [
          { id: "p1", name: "2020", section: "s1", events: ["e1"] },
          { id: "p2", name: "2021", section: "s2", events: ["e2"] },
          { id: "p3", name: "2022", section: "s1", events: ["e3"] }
        ],
        layout: { rules: [{ _tag: "Nudge", targets: ["s1"], dx: 1 }] }
      }, { width: 1440 })
      expect(Array.filter(tl.problems, (p) => p.code === "unmet")).toEqual([])

      const warUnmet = yield* Diagram.draw(Wardley, {
        nodes: [{ id: "a", visibility: 50, evolution: 50 }],
        links: [],
        layout: { rules: [{ _tag: "Nudge", targets: ["missing"], dx: 1 }] }
      })
      expect(Option.getOrUndefined(Array.findFirst(warUnmet.problems, (p) => p.code === "unmet"))?.fix).toEqual([{
        op: "remove",
        path: "/layout/rules/0"
      }])

      const grpNudge = yield* Diagram.draw(Flowchart, {
        groups: [{ id: "g" }],
        nodes: [{ id: "a", group: "g" }],
        edges: [],
        layout: { rules: [{ _tag: "Nudge", targets: ["g"], dx: 1 }] }
      })
      expect(Option.getOrUndefined(Array.findFirst(grpNudge.problems, (p) => p.code === "unmet"))?.fix).toEqual([{
        op: "remove",
        path: "/layout/rules/0"
      }])

      const gantt = yield* Diagram.draw(Gantt, {
        ...Gantt.guide.example,
        layout: { rules: [{ _tag: "Size", targets: ["missing"], width: 100 }] }
      })
      const ganttUnmet = Array.filter(gantt.problems, (p) => p.code === "unmet" && p.at === "/layout/rules/0")
      expect(ganttUnmet).toHaveLength(1)
      expect(ganttUnmet[0]?.fix).toEqual([{ op: "remove", path: "/layout/rules/0" }])

      const stateProblems = Diagram.problems(Flowchart, {
        nodes: [{ id: "a" }],
        edges: [],
        look: { rules: [{ when: { ids: ["a"], state: "focus" }, set: { fill: "danger" } }] }
      })
      expect(Array.some(stateProblems, (p) => p.code === "unknown-field" && String.endsWith(p.at, "/state"))).toBe(true)
    }).pipe(Effect.provide(Text.layerBuiltin)))
})
