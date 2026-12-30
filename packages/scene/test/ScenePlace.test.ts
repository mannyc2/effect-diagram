/**
 * A scene placed in another (`Scene.place`): whose defs win (`Scene.CombinerDefs`), what a guest is painted with, and
 * what a place under a name used before replaces. Every expected value is worked by hand in the comment above it.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import { measure } from "./fixtures.ts"

const sky: Scene.FillDef = { _tag: "LinearGradient", angle: 0, stops: [{ offset: 0, color: "#ff0000" }] }
const dusk: Scene.FillDef = { _tag: "LinearGradient", angle: 90, stops: [{ offset: 1, color: "#000080" }] }
const sun: Scene.FillDef = { _tag: "RadialGradient", stops: [{ offset: 0, color: "#ffff00" }] }
const dots: Scene.FillDef = { _tag: "Pattern", kind: "dots", size: 8, color: "text" }
const lift: Scene.EffectDef = { _tag: "Shadow", dx: 0, dy: 2, blur: 4, color: "#000000" }
const glow: Scene.EffectDef = { _tag: "Glow", blur: 6, color: "#ffffff" }

describe("Scene.CombinerDefs", () => {
  const { combine } = Scene.CombinerDefs
  const a: Scene.Defs = { fills: { sky, sun }, effects: { lift } }
  const b: Scene.Defs = { fills: { sky: dusk }, effects: { glow } }

  it("merges each family by name: the second's def of a name replaces the first's, and the rest of both stay", () => {
    // sky is in both: b's dusk over a's. sun is a's alone, glow b's alone.
    expect(combine(a, b)).toEqual({ fills: { sky: dusk, sun }, effects: { lift, glow } })
    // The other way round, a's sky is the later one.
    expect(combine(b, a)).toEqual({ fills: { sky, sun }, effects: { glow, lift } })
  })

  it("leaves out a family neither has, and {} changes nothing on either side", () => {
    expect(combine({}, a)).toEqual(a)
    expect(combine(a, {})).toEqual(a)
    expect(combine({}, {})).toStrictEqual({})
    // Fills only on both sides: no `effects` key appears (toStrictEqual tells a key from none). One family a side: both.
    expect(combine({ fills: { sky } }, { fills: { sun } })).toStrictEqual({ fills: { sky, sun } })
    expect(combine({ fills: { sky } }, { effects: { glow } })).toEqual({ fills: { sky }, effects: { glow } })
  })

  it("is associative, so a list of defs folds to one whichever way it is grouped", () => {
    const c: Scene.Defs = { fills: { sun: dots } }
    // sky: a's, then b's dusk. sun: a's, then c's dots. lift and glow each named once.
    const all = { fills: { sky: dusk, sun: dots }, effects: { lift, glow } }
    expect(combine(combine(a, b), c)).toEqual(all)
    expect(combine(a, combine(b, c))).toEqual(all)
    expect(Array.reduce([a, b, c], {}, combine)).toEqual(all)
  })

  it("is how place puts a host's defs over its guest's: the host's sky kept, the guest's sun added", () => {
    const host = { ...Scene.empty(100, 100), defs: { fills: { sky } } }
    const guest = { ...Scene.empty(10, 10), defs: { fills: { sky: dusk, sun } } }
    const placed = Scene.place(host, guest, { id: "prop" })
    expect(placed.defs).toEqual({ fills: { sky, sun } })
    // Neither names an effect, so the scene gets no empty table of them.
    expect(placed.defs).toStrictEqual({ fills: { sky, sun } })
  })
})

describe("what a guest is painted with", () => {
  const red: Scene.EffectDef = { _tag: "Shadow", dx: 0, dy: 1, blur: 1, color: "#ff0000" }
  /** A scene that names its gradient and its effect as every other does. */
  const drawing = (fill: Scene.FillDef, effect: Scene.EffectDef): Scene.Scene => ({
    ...Scene.empty(40, 40),
    defs: { fills: { "paint-0": fill }, effects: { "effect-0": effect } },
    groups: [{ id: "all", effect: "effect-0" }],
    marks: [{
      _tag: "Rect",
      id: "box",
      role: "node",
      group: "all",
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      paint: { fill: "paint-0", stroke: "paint-0", effect: ["effect-0"] }
    }]
  })
  /** What a drawing's box and group are painted with, wherever it was placed: what the names they give define. */
  const paintsOf = (scene: Scene.Scene, under = "") => {
    const { effect = [], fill = "", stroke = "" } = Array.findFirst(scene.marks, (m) => m.id === `${under}box`).pipe(
      Option.flatMap((m) => Option.fromUndefinedOr(m.paint)),
      Option.getOrElse((): Scene.Paint => ({}))
    )
    const group = Array.findFirst(scene.groups ?? [], (g) => g.id === `${under}all`)
    const effects = (names: string | ReadonlyArray<string> = []) =>
      Array.map(Array.ensure(names), (n) => scene.defs?.effects?.[n])
    return {
      fill: scene.defs?.fills?.[fill],
      stroke: scene.defs?.fills?.[stroke],
      effect: effects(effect),
      group: effects(Option.getOrUndefined(group)?.effect)
    }
  }
  const all = (fill: Scene.FillDef, effect: Scene.EffectDef) => ({
    fill,
    stroke: fill,
    effect: [effect],
    group: [effect]
  })

  it("is its own, though the host and another guest have others by the same names", () => {
    const placed = pipe(
      drawing(sky, lift),
      Scene.place(drawing(dusk, glow), { id: "a" }),
      Scene.place(drawing(sun, red), { id: "b" })
    )
    expect(paintsOf(placed)).toEqual(all(sky, lift))
    expect(paintsOf(placed, "a/")).toEqual(all(dusk, glow))
    expect(paintsOf(placed, "b/")).toEqual(all(sun, red))
  })

  it("is its own in the pieces of its words too", () => {
    const letter: Scene.Text = {
      _tag: "Text",
      id: "letter",
      role: "label",
      x: 0,
      y: 9,
      lines: ["a"],
      widths: [5],
      pieces: [[{ text: "a", width: 5, span: 0, fill: "paint-0" }]],
      font: { family: "Geist ED", size: 9 },
      anchor: "start"
    }
    const guest: Scene.Scene = { ...Scene.empty(10, 10), defs: { fills: { "paint-0": dusk } }, marks: [letter] }
    const placed = Scene.place(drawing(sky, lift), guest, { id: "a" })
    const inks = Array.flatMap(placed.marks, (m) => Scene.isText(m) ? Array.flatten(m.pieces ?? []) : [])
    expect(Array.map(inks, (p) => placed.defs?.fills?.[p.fill ?? ""])).toEqual([dusk])
    // Kept while a guest is placed under its name again, as what its letter names is its own.
    expect(Scene.place(placed, guest, { id: "a" })).toEqual(placed)
  })

  it("is shared with a drawing that has the same by the same name", () => {
    const { defs } = drawing(sky, lift)
    const placed = Scene.place(drawing(sky, lift), drawing({ ...sky }, { ...lift }), { id: "a" })
    expect(placed.defs).toEqual(defs)
  })

  it("is what it brings when it is placed again, and nothing is left of what it brought before", () => {
    const host = drawing(sky, lift)
    const once = Scene.place(host, drawing(dusk, glow), { id: "a" })
    expect(Scene.place(once, drawing(dusk, glow), { id: "a" })).toEqual(once)
    // As many placings as frames, each with other paints: the last is as if it were the only one.
    const often = Array.reduce(
      [dusk, sun, dots, sun],
      host,
      (scene, fill) => Scene.place(scene, drawing(fill, red), { id: "a" })
    )
    expect(often).toEqual(Scene.place(host, drawing(sun, red), { id: "a" }))
  })

  it("is its own beside a name of the host's that looks like one given to it", () => {
    // The host's own a/paint-0 is no guest's: nothing was placed under a.
    const host: Scene.Scene = { ...drawing(sky, lift), defs: { fills: { "paint-0": sky, "a/paint-0": dots } } }
    const placed = Scene.place(host, drawing(dusk, glow), { id: "a" })
    expect(paintsOf(placed, "a/").fill).toEqual(dusk)
    expect(placed.defs?.fills?.["a/paint-0"]).toEqual(dots)
  })

  it("is its own beside a token of the host's by its name, and the host's marks keep the token", () => {
    // The host's box is painted with its token paint-0; a gradient by that name would be drawn in its place.
    const host: Scene.Scene = { ...drawing(sky, lift), defs: {}, palette: { "paint-0": { light: "#3050d0" } } }
    const placed = Scene.place(host, drawing(dusk, glow), { id: "a" })
    expect(paintsOf(placed, "a/")).toEqual(all(dusk, glow))
    expect(placed.defs?.fills).toEqual({ "a/paint-0": dusk })
    expect(Scene.place(placed, drawing(dusk, glow), { id: "a" })).toEqual(placed)
    // One the guest does not name is not brought: nothing would be painted with it but the host's box.
    const unnamed = { ...drawing(dusk, glow), marks: [] }
    expect(Scene.place(host, unnamed, { id: "a" }).defs?.fills).toEqual({})
  })
})

describe("Scene.place under a name the host uses", () => {
  const rect = (id: string, group?: string): Scene.Rect => ({
    _tag: "Rect",
    id,
    role: "node",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    ...(group === undefined ? {} : { group })
  })

  it("preserves host groups/* and nodes/* groups, marks, and points when placing guests named groups or nodes", () => {
    const host: Scene.Scene = {
      ...Scene.empty(200, 100),
      groups: [{ id: "groups/g1" }, { id: "nodes/n1" }],
      marks: [rect("nodes/a", "groups/g1"), rect("nodes/b", "nodes/n1")],
      points: { "nodes/a": { x: 10, y: 20 }, "groups/g1": { x: 30, y: 40 } }
    }
    const guest: Scene.Scene = {
      ...Scene.empty(20, 20),
      marks: [rect("badge")],
      points: { pin: { x: 1, y: 2 } }
    }
    const withGroups = Scene.place(host, guest, { id: "groups" })
    expect(Array.map(withGroups.groups ?? [], (g) => g.id)).toEqual(["groups/g1", "nodes/n1", "groups"])
    expect(Array.map(withGroups.marks, (m) => m.id)).toEqual(["nodes/a", "nodes/b", "groups/badge"])
    expect(withGroups.points).toEqual({
      "nodes/a": { x: 10, y: 20 },
      "groups/g1": { x: 30, y: 40 },
      "groups/pin": { x: 1, y: 2 }
    })
    const withBoth = Scene.place(withGroups, guest, { id: "nodes" })
    expect(Array.map(withBoth.groups ?? [], (g) => g.id)).toEqual(["groups/g1", "nodes/n1", "groups", "nodes"])
    expect(Array.map(withBoth.marks, (m) => m.id)).toEqual(["nodes/a", "nodes/b", "groups/badge", "nodes/badge"])
    expect(withBoth.points["nodes/a"]).toEqual({ x: 10, y: 20 })
    expect(withBoth.points["nodes/pin"]).toEqual({ x: 1, y: 2 })
  })

  it("preserves sibling hero/hat when placing and re-placing hero, while replacing hero's own subgroups, marks and points", () => {
    const hat: Scene.Scene = {
      ...Scene.empty(20, 20),
      groups: [{ id: "feather" }],
      marks: [rect("brim"), rect("plume", "feather")],
      points: { tip: { x: 5, y: 1 } }
    }
    const hero1: Scene.Scene = {
      ...Scene.empty(40, 40),
      groups: [{ id: "arm" }, { id: "hand", parent: "arm" }],
      marks: [rect("body"), rect("glove", "hand")],
      points: { foot: { x: 2, y: 38 }, old: { x: 9, y: 9 } }
    }
    const hero2: Scene.Scene = {
      ...Scene.empty(40, 40),
      marks: [rect("cape")],
      points: { foot: { x: 4, y: 36 } }
    }
    const stage1 = Scene.place(Scene.empty(200, 100), hat, { id: "hero/hat" })
    const stage2 = Scene.place(stage1, hero1, { id: "hero" })
    expect(Array.map(stage2.groups ?? [], (g) => g.id)).toEqual([
      "hero/hat",
      "hero/hat/feather",
      "hero",
      "hero/arm",
      "hero/hand"
    ])
    expect(Array.map(stage2.marks, (m) => m.id)).toEqual([
      "hero/hat/brim",
      "hero/hat/plume",
      "hero/body",
      "hero/glove"
    ])
    expect(stage2.points).toEqual({
      "hero/hat/tip": { x: 5, y: 1 },
      "hero/foot": { x: 2, y: 38 },
      "hero/old": { x: 9, y: 9 }
    })
    const stage3 = Scene.place(stage2, hero2, { id: "hero" })
    expect(Array.map(stage3.groups ?? [], (g) => g.id)).toEqual(["hero/hat", "hero/hat/feather", "hero"])
    expect(Array.map(stage3.marks, (m) => m.id)).toEqual(["hero/hat/brim", "hero/hat/plume", "hero/cape"])
    expect(stage3.points).toEqual({
      "hero/hat/tip": { x: 5, y: 1 },
      "hero/foot": { x: 4, y: 36 }
    })
  })
})

describe("the ids of what is drawn into a scene", () => {
  const box = () => Visual.rect({ width: 20, height: 10 })
  const named = (id: string) => box().pipe(Visual.withId(id))
  const idsOf = (row: ReadonlyArray<Visual.Visual>) =>
    Effect.map(Visual.compile(Visual.row(row), { measure }), (scene) => Array.map(scene.marks, (m) => m.id))

  it.effect("join a number, and a role, to the id they stand under with a dot", () =>
    Effect.gen(function*() {
      const arrow = Visual.line({ x: 0, y: 0 }, { x: 20, y: 0 }, { head: "arrow" }).pipe(Visual.withId("e"))
      expect(yield* idsOf([box(), box(), arrow])).toEqual(["v.0", "v.1", "e", "e.head0"])
    }))

  it.effect("tell a later drawing of an id by # and the first number from 2 that is free", () =>
    Effect.gen(function*() {
      expect(yield* idsOf([named("a"), named("b"), named("a")])).toEqual(["a", "b", "a#2"])
      expect(yield* idsOf([named("a"), named("a#2"), named("a#3"), named("a")])).toEqual(["a", "a#2", "a#3", "a#4"])
    }))

  it("join the scope they are placed under with a slash, and it is read by its whole name", () => {
    const at = { x: 1, y: 1 }
    const guest = { ...Scene.empty(20, 20), points: { "nodes/a": at } }
    const once = Scene.place(Scene.empty(100, 100), guest, { id: "x" })
    expect(once.points).toEqual({ "x/nodes/a": at })
    // Placed again with no point: what is under x goes. The point x itself, and what is under xy, are not under x.
    const more = { ...once, points: { ...once.points, x: at, "xy/b": at } }
    expect(Scene.place(more, Scene.empty(20, 20), { id: "x" }).points).toEqual({ x: at, "xy/b": at })
  })
})
