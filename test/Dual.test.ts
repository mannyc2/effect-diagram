// Each combinator that takes a picture, a motion's plan or a drag's spec first reads data-first and data-last alike,
// as Effect's own Option and Result do, so it goes in a `pipe` (REDESIGN.md at f57f40e5a, "A module shaped like Effect's").
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import { pipe, Result } from "effect"
import { Diff, Limits, Mark, Motion, Paint, Picture, Rule, Svg, Type, View } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Drag } from "effect-diagram/drag"
import { Pie } from "effect-diagram/types"

const square = (id: string, x: number, of: Mark.Of = ["nodes", id]): Mark.Mark => ({ id, role: "node", of, shape: { type: "box", x, y: 0, width: 30, height: 30 }, press: true })

const picture = (...marks: ReadonlyArray<Mark.Mark>): Picture.Picture => ({ title: "Squares", width: 200, height: 30, marks })

const before = picture(square("a", 0), square("b", 50))
const after = picture(square("a", 60), square("c", 100))
const LINEAR: Motion.Transition = { duration: 100, easing: "linear" }

describe("Paint.lit", () => {
  it("lights a picture data-first and data-last alike, by the pin's rules or a page's own", () => {
    const lit: Paint.Lit = { pin: "a" }
    const rules: ReadonlyArray<Rule.Rule> = [{ select: "node", when: "pin", set: {}, else: { opacity: 0.5 } }]
    expect(Paint.lit(lit)(before)).toEqual(Paint.lit(before, lit))
    expect(pipe(before, Paint.lit(lit))).toEqual(Paint.lit(before, lit))
    expect(pipe(before, Paint.lit(lit, rules))).toEqual(Paint.lit(before, lit, rules))
    expectTypeOf(pipe(before, Paint.lit(lit))).toEqualTypeOf<Picture.Picture>()
  })

  it("walks a picture's steps data-first and data-last alike", () => {
    const steps = [[["nodes", "a"]], [["nodes", "b"]]]
    expect(Paint.walk(steps)(before)).toEqual(Paint.walk(before, steps))
    expect(pipe(before, Paint.walk(steps, []))).toEqual(Paint.walk(before, steps, []))
    expectTypeOf(pipe(before, Paint.walk(steps))).toEqualTypeOf<readonly [Picture.Picture, ...Array<Picture.Picture>]>()
  })
})

describe("Motion", () => {
  const plan = Motion.plan(before, after, LINEAR)

  it("plans a motion from a picture data-first and data-last alike", () => {
    expect(Motion.plan(after, LINEAR)(before)).toEqual(plan)
    expectTypeOf(pipe(before, Motion.plan(after, LINEAR))).toEqualTypeOf<Motion.Plan>()
  })

  it("frames a plan data-first and data-last alike, with and without the part held", () => {
    expect(Motion.frame(0.25)(plan)).toEqual(Motion.frame(plan, 0.25))
    expect(pipe(plan, Motion.frame(0.25, "a"))).toEqual(Motion.frame(plan, 0.25, "a"))
    expectTypeOf(pipe(plan, Motion.frame(0.25))).toEqualTypeOf<Picture.Picture>()
  })

  it("staggers a plan data-first and data-last alike, with and without an overlap", () => {
    expect(Motion.staggered(["a", "c"])(plan)).toEqual(Motion.staggered(plan, ["a", "c"]))
    expect(pipe(plan, Motion.staggered(["a", "c"], 0.5))).toEqual(Motion.staggered(plan, ["a", "c"], 0.5))
    expectTypeOf(pipe(plan, Motion.staggered(["a"]))).toEqualTypeOf<Motion.Plan>()
  })
})

describe("Picture", () => {
  it("finds a picture's marks data-first and data-last alike", () => {
    expect(Picture.find("b")(before)).toEqual(Picture.find(before, "b"))
    expect(Picture.marksOf(["nodes", "a"])(before)).toEqual(Picture.marksOf(before, ["nodes", "a"]))
    expect(Picture.withRole("node")(before)).toEqual(Picture.withRole(before, "node"))
    expect(pipe(before, Picture.find("a"))?.id).toBe("a")
    expectTypeOf(pipe(before, Picture.withRole("node"))).toEqualTypeOf<ReadonlyArray<Mark.Mark>>()
  })

  it("hits a picture data-first and data-last alike, with the test given or a press's", () => {
    const point = { x: 55, y: 10 }
    expect(Picture.hit(point)(before)?.id).toBe("b")
    expect(Picture.hit(point)(before)).toEqual(Picture.hit(before, point))
    const none = () => false
    expect(pipe(before, Picture.hit(point, none))).toEqual(Picture.hit(before, point, none))
    expect(Picture.hit(before, point, none)).toBeUndefined()
  })

  it("changes a picture data-first and data-last alike", () => {
    expect(Picture.lerp(after, 0.5)(before)).toEqual(Picture.lerp(before, after, 0.5))
    expect(Picture.move(5, 7)(before)).toEqual(Picture.move(before, 5, 7))
    const keep = (mark: Mark.Mark) => mark.id === "a"
    expect(pipe(before, Picture.filter(keep))).toEqual(Picture.filter(before, keep))
    expectTypeOf(pipe(before, Picture.move(1, 1), Picture.lerp(after, 0.5))).toEqualTypeOf<Picture.Picture>()
  })
})

describe("Drag", () => {
  const states = [{ x: 0 }, { x: 100 }]
  const spec = () => Drag.closest(states)

  it("takes a spec first or last in each combinator, and the two make the same spec", () => {
    const tether = (gap: number) => gap / 2
    const change = (state: { x: number }) => ({ x: state.x + 1 })
    expect(Drag.floating(spec(), { ghost: true, tether })).toEqual(spec().pipe(Drag.floating({ ghost: true, tether })))
    expect(Drag.floating(spec())).toEqual(spec().pipe(Drag.floating()))
    expect(Drag.snapRadius(spec(), 10, { chain: true })).toEqual(spec().pipe(Drag.snapRadius(10, { chain: true })))
    expect(Drag.snapRadius(spec(), 10)).toEqual(spec().pipe(Drag.snapRadius(10)))
    expect(Drag.chaining(spec(), { part: "dot" })).toEqual(spec().pipe(Drag.chaining({ part: "dot" })))
    expect(Drag.chaining(spec())).toEqual(spec().pipe(Drag.chaining()))
    expect(Drag.onDrop(spec(), { x: 50 })).toEqual(spec().pipe(Drag.onDrop({ x: 50 })))
    expect(Drag.during(spec(), change)).toEqual(spec().pipe(Drag.during(change)))
    expect(Drag.branchTransition(spec(), false)).toEqual(spec().pipe(Drag.branchTransition(false)))
    expect(Drag.dropTransition(spec(), true)).toEqual(spec().pipe(Drag.dropTransition(true)))
    expect(Drag.whenFar(spec(), { x: 50 }, { gap: 20 })).toEqual(spec().pipe(Drag.whenFar({ x: 50 }, { gap: 20 })))
    expect(Drag.whenFar(spec(), Drag.fixed({ x: 50 }), {})).toEqual(spec().pipe(Drag.whenFar(Drag.fixed({ x: 50 }))))
  })

  it("gives a spec made data-first the spec's type, and one made data-last a function of a spec", () => {
    expectTypeOf(Drag.floating(spec())).toEqualTypeOf<Drag.Piped<{ x: number }>>()
    expectTypeOf(pipe(spec(), Drag.floating(), Drag.onDrop({ x: 1 }))).toEqualTypeOf<Drag.Piped<{ x: number }>>()
  })

  it("reads a spec of the combinator's own kind, whose fields are the options', as the spec", () => {
    // A floating spec has `ghost` and `tether`, as floating's options do: it's the spec floated again.
    const floated = Drag.floating(spec(), { ghost: 0.3 })
    expect(Drag.floating(floated)._tag).toBe("Floating")
    expect(Drag.chaining(Drag.chaining(spec(), { part: "dot" }))._tag).toBe("Chaining")
  })
})

describe("Type.render", () => {
  const pie: Pie.Model = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1]] })

  it("draws a model data-first and data-last alike", () => {
    expect(Type.render(pie, { room: 300 })(Pie.type)).toEqual(Type.render(Pie.type, pie, { room: 300 }))
    expect(pipe(Pie.type, Type.render(pie))).toEqual(Type.render(Pie.type, pie))
    expect(Result.isSuccess(Type.render(Pie.type, pie))).toBe(true)
  })
})

describe("the core's functions of a mark, a picture, a view or a type", () => {
  const pie: Pie.Model = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1]] })
  const a = square("a", 0)
  const b = square("b", 50)

  it("moves, blends and fades a mark data-first and data-last alike", () => {
    const point = { x: 3, y: 4 }
    expect(Mark.place(point)(a)).toEqual(Mark.place(a, point))
    expect(pipe(a, Mark.lerp(b, 0.5))).toEqual(Mark.lerp(a, b, 0.5))
    expect(pipe(a, Mark.fade(0.5))).toEqual(Mark.fade(a, 0.5))
    expect(pipe(a, Mark.move(5, 7))).toEqual(Mark.move(a, 5, 7))
    expect(pipe(a, Mark.move(5, 7)).shape).toMatchObject({ x: 5, y: 7 })
  })

  it("frames a picture's view data-first and data-last alike, with and without the pad or the scale", () => {
    const room = { width: 400, height: 300 }
    expect(pipe(before, View.around(["a"]))).toEqual(View.around(before, ["a"]))
    expect(pipe(before, View.around(["a"], 0))).toEqual({ x: 0, y: 0, width: 30, height: 30 })
    const view = View.whole(before)
    expect(pipe(view, View.fit(room))).toBe(View.fit(view, room))
    expect(pipe(view, View.zoom(room))).toEqual(View.zoom(view, room))
    expect(pipe(view, View.zoom(room, 1))).toEqual(View.zoom(view, room, 1))
    expect(pipe(view, Board.zoomTo(room))).toEqual(Board.zoomTo(view, room))
  })

  it("paints, writes and limits a picture data-first and data-last alike, with and without options", () => {
    expect(pipe(before, Paint.marks())).toEqual(Paint.marks(before))
    expect(pipe(before, Svg.render({ theme: "dark" }))).toBe(Svg.render(before, { theme: "dark" }))
    expect(pipe(before, Svg.render())).toBe(Svg.render(before))
    expect(pipe(before, Limits.marks())).toBeUndefined()
    // A limit names `marks` as a picture does, and is still read as the limit.
    expect(pipe(before, Limits.marks({ marks: 1 }))).toEqual(Limits.marks(before, { marks: 1 }))
    expect(Limits.marks(before, { marks: 1 })).toBeDefined()
    expect(pipe(before, Diff.plan(after))).toEqual(Diff.plan(before, after))
  })

  it("tells a picture from a value that only names marks", () => {
    expect(Picture.isPicture(before)).toBe(true)
    expect(Picture.isPicture({ marks: 1 })).toBe(false)
    expect(Picture.isPicture(undefined)).toBe(false)
  })

  it("reads a board's marks of a picture data-first and data-last alike", () => {
    const board = { type: { draw: () => before }, state: undefined }
    expect(pipe(before, Board.pressable(board))).toEqual(Board.pressable(before, board))
    expect(pipe(before, Board.grabbable(board))).toEqual(Board.grabbable(before, board))
    expect(pipe(before, Board.readingOrder(new Set(["b", "a"])))).toEqual(["a", "b"])
    expect(pipe(before, Board.spoken("a"))).toBe(Board.spoken(before, "a"))
  })

  it("draws a type's still, and checks it, data-first and data-last alike", () => {
    expect(pipe(Pie.type, Type.still(pie))).toEqual(Type.still(Pie.type, pie))
    expect(pipe(Pie.type, Type.still(pie, { room: 300 }))).toEqual(Type.still(Pie.type, pie, { room: 300 }))
    expect(pipe(Pie.type, Type.checked(pie))).toEqual(Type.checked(Pie.type, pie))
    expect(pipe(Pie.type, Type.problems(pie))).toEqual(Type.problems(Pie.type, pie))
    expectTypeOf(pipe(Pie.type, Type.still(pie))).toEqualTypeOf<Picture.Picture>()
  })

  it("holds a mark at a point of its box, and finds that point again, data-first and data-last alike", () => {
    const anchor = { x: 0.5, y: 0.5 }
    expect(pipe(a, Drag.grabIn(anchor))).toEqual({ x: 15, y: 15 })
    expect(pipe(a, Drag.anchorOf({ x: 15, y: 15 }))).toEqual(Drag.anchorOf(a, { x: 15, y: 15 }))
    expect(pipe(before, Drag.sheet([]))).toEqual(Drag.sheet(before, []))
  })
})
