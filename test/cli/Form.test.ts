// Forms by room (REWRITE.md at f57f40e5a, step 5, call 5): a form is a name, the rooms it holds in and a look it sets, and a room
// takes the first form that holds and whose drawing fits, both ways where the room has a height, else the first that
// fits across, else the narrowest that holds, and none where none holds, never the first quietly. The widths no form
// holds are a `forms-gap` warning. A type's draw takes its own forms so; a figure takes its look's, else its host's,
// else its type's, and draws each candidate with the form's look merged over its own. The flowchart's forms take the
// place of the ladder it climbed and of its rail's slot. test/Forms.test.ts is another file: it pins ids across the
// flowchart's rail.
import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, pipe, Result, Schema } from "effect"
import { Diff, Drawer, Figure, Form, Format, Look, type Mark, Motion, Part, Problem, Svg, Type } from "effect-diagram"
import { LabelsBank } from "effect-diagram/examples"
import { Served } from "effect-diagram/cli/mcp"
import { Mermaid } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { random } from "../../bench/graphs.ts"
import { BOX, boxOf, pictureOf } from "../flowchart-drawn.ts"
import { counterfeit, ship } from "../guide.ts"
import { corpus, ladder } from "../harness.ts"
import { CORPUS, examples, renderMermaid } from "../reading.ts"

const strict = { errors: "all", onExcessProperty: "error" } as const

/** A picture of the size given, with no marks: what a form's drawing is for the steps that choose one. */
const sized = (width: number, height: number): Mark.Picture => ({ width, height, marks: [] })

/** Three forms that hold in every room, drawn 700 by 500, 600 by 300 and 500 by 200. */
const SIZES: Readonly<Record<string, readonly [number, number]>> = { wide: [700, 500], middle: [600, 300], narrow: [500, 200] }
const THREE = [Form.make("wide"), Form.make("middle"), Form.make("narrow")]

/** The form a room takes of the forms given, and every form the steps drew to find it, in the order they drew them. */
const chosenIn = (forms: ReadonlyArray<Form.Form>, room: Parameters<typeof Form.choose>[1]) => {
  const drawn: Array<string> = []
  const chosen = Form.choose(forms, room, (form) => {
    drawn.push(form.name)
    const [width, height] = SIZES[form.name] ?? [100, 100]
    return sized(width, height)
  })
  return { chosen: Option.getOrUndefined(Option.map(chosen, ({ form }) => form.name)), drawn }
}

describe("a form", () => {
  it("holds from its `from` and below its `below`, and in a room shorter than its `shorter` where the room has a height", () => {
    expect([299, 300, 599, 600].map((room) => Form.holds({ from: 300, below: 600 }, room))).toEqual([false, true, true, false])
    expect(Form.holds({ shorter: 400 }, { width: 800, height: 399 })).toBe(true)
    expect(Form.holds({ shorter: 400 }, { width: 800, height: 400 })).toBe(false)
    expect(Form.holds({ shorter: 400 }, 800)).toBe(false)
    expect(Form.holds(undefined, 10)).toBe(true)
    // A room left out is as wide as can be, with no height.
    expect([Form.holds({ from: 600 }, undefined), Form.holds({ below: 600 }, undefined), Form.holds({ shorter: 400 }, undefined)]).toEqual([true, false, false])
  })

  it("is made with its name and look, and held from or below a width, data-first or in a pipe", () => {
    const phone = Form.make("phone", { guides: { legend: { shown: false } } })
    expect(phone).toEqual({ name: "phone", set: { guides: { legend: { shown: false } } } })
    expect(pipe(phone, Form.below(600))).toEqual(Form.below(phone, 600))
    expect(pipe(phone, Form.from(300), Form.below(600)).when).toEqual({ from: 300, below: 600 })
    expect(Form.make("plain")).toEqual({ name: "plain", set: {} })
  })
})

describe("Form.choose", () => {
  it("takes, where the room has a height, the first form that fits it both ways", () => {
    expect(chosenIn(THREE, { width: 800, height: 400 }).chosen).toBe("middle")
  })

  it("takes the first that fits across where none fits both ways, or the room has no height", () => {
    expect(chosenIn(THREE, { width: 800, height: 100 }).chosen).toBe("wide")
    expect(chosenIn(THREE, 650).chosen).toBe("middle")
  })

  it("takes the narrowest that holds where none fits, the first of two as narrow", () => {
    expect(chosenIn(THREE, 400).chosen).toBe("narrow")
    expect(chosenIn([Form.make("narrow"), Form.make("wide"), Form.make("narrow")], 400).chosen).toBe("narrow")
  })

  it("takes none where no form holds, never the first quietly", () => {
    const phones = [pipe(Form.make("wide"), Form.below(300)), pipe(Form.make("middle"), Form.below(300))]
    expect(chosenIn(phones, 400)).toEqual({ chosen: undefined, drawn: [] })
    expect(chosenIn([], 400)).toEqual({ chosen: undefined, drawn: [] })
  })

  it("passes over a form that doesn't hold, and in a room left out takes the first that holds", () => {
    expect(chosenIn([pipe(Form.make("narrow"), Form.below(600)), Form.make("wide")], 400).chosen).toBe("narrow")
    expect(chosenIn([pipe(Form.make("narrow"), Form.below(600)), Form.make("wide")], 800).chosen).toBe("wide")
    expect(chosenIn([pipe(Form.make("narrow"), Form.below(600)), Form.make("wide")], undefined)).toEqual({ chosen: "wide", drawn: ["wide"] })
  })

  it("draws each form once at most, and only as far as its steps need", () => {
    expect(chosenIn(THREE, 800).drawn).toEqual(["wide"])
    expect(chosenIn(THREE, { width: 800, height: 400 }).drawn).toEqual(["wide", "middle"])
    expect(chosenIn(THREE, 400).drawn).toEqual(["wide", "middle", "narrow"])
  })

  it("tests a form's fit by its own `fits` where a type gives one, in place of its size", () => {
    const never = { ...Form.make("wide"), fits: () => false }
    const always = { ...Form.make("narrow"), fits: () => true }
    expect(Option.map(Form.choose([never, Form.make("middle")], 800, () => sized(10, 10)), ({ form }) => form.name)).toEqual(Option.some("middle"))
    expect(Option.map(Form.choose([always], 10, () => sized(900, 900)), ({ form }) => form.name)).toEqual(Option.some("narrow"))
  })

  it("lets a form's own `fits` ask how another form that holds draws, by its name, drawn once", () => {
    // "tall" fits where it's no taller than "wide", 100 by 100 against 700 by 500, and "taller" where it's no shorter.
    const tall: Form.Own = { ...Form.make("tall"), fits: (picture, _, other) => picture.height <= (other("wide")?.height ?? 0) }
    const taller: Form.Own = { ...Form.make("taller"), fits: (picture, _, other) => picture.height >= (other("wide")?.height ?? 0) }
    const asked: Array<string | undefined> = []
    const short: Form.Own = {
      ...Form.make("short"),
      fits: (_, __, other) => {
        asked.push(other("never")?.title)
        return true
      }
    }
    expect(chosenIn([tall, Form.make("wide")], 800)).toEqual({ chosen: "tall", drawn: ["tall", "wide"] })
    expect(chosenIn([taller, Form.make("wide")], 800)).toEqual({ chosen: "wide", drawn: ["taller", "wide"] })
    // A form that doesn't hold, or that isn't there, draws as none.
    expect(chosenIn([short, pipe(Form.make("never"), Form.below(300))], 800).chosen).toBe("short")
    expect(asked).toEqual([undefined])
  })
})

describe("the widths forms hold in", () => {
  it("leave a gap from 600 up where every form holds below 600", () => {
    expect(Form.gaps([pipe(Form.make("phone"), Form.below(600))])).toEqual([[600, Infinity]])
  })

  it("leave a gap wherever no form holds, and none where a form with no `when` ends the list", () => {
    expect(Form.gaps([pipe(Form.make("wide"), Form.from(300))])).toEqual([[0, 300]])
    expect(Form.gaps([pipe(Form.make("phone"), Form.below(300)), pipe(Form.make("wide"), Form.from(600))])).toEqual([[300, 600]])
    expect(Form.gaps([pipe(Form.make("phone"), Form.below(600)), Form.make("wide")])).toEqual([])
    expect(Form.gaps([])).toEqual([[0, Infinity]])
    // A form that holds only in a short room holds in no room with no height.
    expect(Form.gaps([{ ...Form.make("frame"), when: { shorter: 400 } }])).toEqual([[0, Infinity]])
  })

  it("are each form's band, where it is the first that holds", () => {
    const forms = [pipe(Form.make("phone"), Form.below(600)), pipe(Form.make("tablet"), Form.below(900)), Form.make("wide"), Form.make("never")]
    expect(Form.bands(forms)).toEqual([
      { form: "phone", from: 0, below: 600 },
      { form: "tablet", from: 600, below: 900 },
      { form: "wide", from: 900, below: Infinity }
    ])
  })
})

describe("Form.check", () => {
  it("warns of each gap at the list's path, with the fix that closes it", () => {
    const [gap, ...rest] = Form.check([pipe(Form.make("phone"), Form.below(600))], "forms")
    expect(rest).toEqual([])
    expect(gap).toEqual(Problem.make({
      code: "forms-gap",
      severity: "warning",
      path: "forms",
      what: "No form holds from 600 wide",
      why: "In a room no form holds, the figure is drawn as written, with none of its forms' looks",
      fix: "End the list with a form that has no when"
    }))
  })

  it("says the widths of a gap below a width, between two, and in any room", () => {
    const whats = (forms: ReadonlyArray<Form.Form>) => Form.check(forms, "forms").map((problem) => problem.what)
    expect(whats([pipe(Form.make("wide"), Form.from(300))])).toEqual(["No form holds below 300 wide"])
    expect(whats([pipe(Form.make("phone"), Form.below(300)), pipe(Form.make("wide"), Form.from(1200))])).toEqual(["No form holds from 300 to 1,200 wide"])
    expect(whats([])).toEqual(["No form holds in any room"])
    expect(whats([Form.make("wide")])).toEqual([])
  })
})

describe("a look's forms", () => {
  const problemsOf = (schema: Schema.Codec<Look.Look, Look.Encoded>, value: unknown): ReadonlyArray<Problem.Problem> => {
    const decoded = Schema.decodeUnknownResult(schema)(value, strict)
    return Result.isSuccess(decoded) ? [] : Problem.fromIssue(decoded.failure.issue)
  }

  it("decode in any look, each form's `set` a look without forms", () => {
    const written = { forms: [{ name: "phone", when: { below: 600 }, set: { guides: { legend: false } } }, { name: "wide", set: {} }] }
    expect(Schema.decodeUnknownSync(Look.Look, strict)(written)).toEqual({ forms: [{ name: "phone", when: { below: 600 }, set: { guides: { legend: { shown: false } } } }, { name: "wide", set: {} }] })
    expect(problemsOf(Look.Look, { forms: [{ name: "phone", set: { layot: {} } }] })).toMatchObject([{ code: "unknown-key", path: "forms[0].set.layot" }])
    expect(problemsOf(Look.Look, { forms: [{ name: "phone", when: { belwo: 600 }, set: {} }] })).toMatchObject([{ code: "unknown-key", path: "forms[0].when.belwo" }])
    expect(problemsOf(Look.Look, { forms: [{ name: "phone", set: { forms: [] } }] })).toMatchObject([{ code: "unknown-key", path: "forms[0].set.forms" }])
    expect(problemsOf(Look.Look, { forms: [{ name: "phone", when: { below: -1 }, set: {} }] }).map((problem) => problem.path)).toEqual(["forms[0].when.below"])
    expect(problemsOf(Look.Look, { forms: [{ name: "", set: {} }] }).map((problem) => problem.path)).toEqual(["forms[0].name"])
  })

  it("decode over one type's parts and layout options in each form's `set`", () => {
    const pie = Look.schemaOf(Part.fromSchema(Types.Pie.Model), Schema.Struct({ ring: Schema.optionalKey(Schema.Finite) }))
    const written = { forms: [{ name: "phone", when: { below: 600 }, set: { layout: { ring: 0.5 }, rules: [{ select: { slice: "Bought" }, set: { fill: "accent" } }] } }] }
    expect(Schema.decodeUnknownSync(pie, strict)(written)).toEqual(written)
    expect(problemsOf(pie, { forms: [{ name: "phone", set: { layout: { rign: 0.5 } } }] })).toMatchObject([{ code: "unknown-key", path: "forms[0].set.layout.rign" }])
    expect(problemsOf(pie, { forms: [{ name: "phone", set: { rules: [{ select: { slise: "Bought" }, set: {} }] } }] })).toMatchObject([{ code: "unknown-key", path: "forms[0].set.rules[0].select.slise" }])
    const sized = { forms: [{ name: "phone", when: { below: 600 }, set: { layout: { size: 12 } } }] }
    expect(Schema.decodeUnknownSync(Figure.lookOf(Types.Pie), strict)(sized)).toEqual(sized)
    expect(problemsOf(Figure.lookOf(Types.Pie), { forms: [{ name: "phone", set: { layout: { sise: 12 } } }] })).toMatchObject([{ code: "unknown-key", path: "forms[0].set.layout.sise" }])
  })

  it("decode one at a time by `Form.Form`, and by `Form.schemaOf` over a type's own look", () => {
    expect(Schema.decodeUnknownSync(Form.Form, strict)({ name: "phone", set: { layout: { size: 12 } } })).toEqual({ name: "phone", set: { layout: { size: 12 } } })
    const set = Schema.Struct({ layout: Schema.optional(Schema.Struct({ ring: Schema.optionalKey(Schema.Finite) })) })
    expect(Result.isFailure(Schema.decodeUnknownResult(Form.schemaOf(set))({ name: "phone", set: { layout: { rign: 1 } } }, strict))).toBe(true)
  })

  it("are a host's for a type by its name, none by default", () => {
    expect(Form.Current.key).toBe("effect-diagram/draw/Forms")
    expect(Form.Current.defaultValue()).toEqual({})
  })
})

/**
 * A row of boxes, each as wide as the draw's layout says, 100 where it says none, with the form its draw was told
 * written as its description: a type with the forms given, by default narrow below 300 and wide in every room.
 */
const boxes = (forms: ReadonlyArray<Form.Own> | undefined): Type.Type<number> =>
  Type.make<number>({
    name: "boxes",
    title: () => "",
    check: () => [],
    draw: (count, drawing) => {
      const across = drawing?.layout?.["across"]
      return { width: (typeof across === "number" ? across : 100) * count, height: 40, marks: [], ...(drawing?.form === undefined ? {} : { description: drawing.form }) }
    },
    describe: (count) => `${count} boxes`,
    ...(forms === undefined ? {} : { forms: () => forms })
  })

const NARROW = pipe(Form.make("narrow", { layout: { across: 50 } }), Form.below(300))
const BOXES = boxes([NARROW, Form.make("wide")])

/** A row of three boxes that many across, told the form given, in it where `form` is true. */
const row = (across: number, told: string | undefined, form = true): Mark.Picture => ({
  width: across * 3,
  height: 40,
  marks: [],
  ...(told === undefined ? {} : { description: told }),
  ...(form && told !== undefined ? { form: { name: told } } : {})
})

describe("a type's own forms", () => {
  it("are drawn by its draw in the form the room takes, told the form's name and its layout, and named on the picture", () => {
    expect(BOXES.draw(3, { room: 200 })).toEqual(row(50, "narrow"))
    expect(BOXES.draw(3, { room: 800 })).toEqual(row(100, "wide"))
    // A room left out holds no form with `below`.
    expect(BOXES.draw(3)).toEqual(row(100, "wide"))
    expect(Type.still(BOXES, 3, { room: 200 }).form).toEqual({ name: "narrow" })
  })

  it("draw the form `at.form` names in any room, and as written where none has its name", () => {
    expect(BOXES.draw(3, { room: 800, form: "narrow" })).toEqual(row(50, "narrow"))
    expect(BOXES.draw(3, { room: 800, form: "rail" })).toEqual(row(100, "rail", false))
  })

  it("draw as written where no form holds, with no form on the picture", () => {
    expect(boxes([NARROW]).draw(3, { room: 800 })).toEqual(row(100, undefined))
    expect(boxes([]).draw(3, { room: 200 })).toEqual(row(100, undefined))
    expect(boxes(undefined).draw(3, { room: 200 })).toEqual(row(100, undefined))
  })

  it("hold by the room's height where the call gives one", () => {
    const framed = boxes([{ ...Form.make("frame", { layout: { across: 10 } }), when: { shorter: 100 } }, Form.make("wide")])
    expect(framed.draw(3, { room: 800, height: 50 })).toEqual(row(10, "frame"))
    expect(framed.draw(3, { room: 800 })).toEqual(row(100, "wide"))
  })

  it("say on the picture that a reader reads a form a type marks so", () => {
    expect(boxes([{ ...Form.make("rail"), reader: true }]).draw(3).form).toEqual({ name: "rail", reader: true })
  })

  it("give the form's words' size where the call gives none, as a look's layout does", () => {
    const sized = Type.make<number>({ ...BOXES, draw: (count, drawing) => ({ width: (drawing?.size ?? 1) * count, height: 40, marks: [] }), forms: () => [Form.make("big", { layout: { size: 20 } })] })
    expect([sized.draw(3).width, sized.draw(3, { size: 5 }).width]).toEqual([60, 15])
  })
})

describe("the forms a figure draws", () => {
  const pets = Types.Pie.make({ title: "Pets", slices: [{ label: "Dogs", value: 1 }, { label: "Cats", value: 2 }] })
  const pie = Figure.make(Types.Pie)
  const accent = [{ select: { slice: "Dogs" }, set: { fill: "accent" } }] as const
  const hidden = { legend: { shown: false } } as const
  const phone = pipe(Form.make("phone", { rules: accent, layout: { size: 10 }, guides: hidden }), Form.below(300))
  const legend = (picture: Mark.Picture) => picture.marks.filter((mark) => mark.role === "legend" || mark.role === "legend-swatch").map((mark) => mark.id)

  it("are its look's, else its host's, else its type's", () => {
    const host = Drawer.fromOptions({ forms: { boxes: [Form.make("host")] } })
    const look = Figure.make(BOXES, { forms: [Form.make("look")] })
    expect(Figure.draw(Figure.make(BOXES), 3, { room: 200 }).form).toEqual({ name: "narrow" })
    expect(host.draw(Figure.make(BOXES), 3, { room: 200 }).form).toEqual({ name: "host" })
    expect(host.draw(look, 3, { room: 200 }).form).toEqual({ name: "look" })
    expect(Figure.draw(look, 3, { room: 200 }).form).toEqual({ name: "look" })
    // A host's forms for another type don't reach this one.
    expect(Drawer.fromOptions({ forms: { pie: [Form.make("host")] } }).draw(Figure.make(BOXES), 3, { room: 200 }).form).toEqual({ name: "narrow" })
  })

  it("are its look's for a figure drawn as a type, over the host's its draw is given", () => {
    const type = Figure.toType(Figure.make(BOXES, { forms: [Form.make("look")] }))
    expect(type.draw(3, { room: 200, forms: [Form.make("host")] }).form).toEqual({ name: "look" })
    expect(Type.still(type, 3, { room: 200 }).form).toEqual({ name: "look" })
  })

  it("are each drawn with the form's look merged over the figure's, told its name, so the type's own forms aren't chosen again", () => {
    const figure = Figure.make(BOXES, { layout: { across: 10 }, forms: [pipe(Form.make("phone", { layout: { across: 20 } }), Form.below(300)), Form.make("wide")] })
    expect(Figure.draw(figure, 3, { room: 200 })).toEqual(row(20, "phone"))
    expect(Figure.draw(figure, 3, { room: 800 })).toEqual(row(10, "wide"))
    expect(Figure.draw(figure, 3, { room: 800, form: "phone" })).toEqual(row(20, "phone"))
  })

  it("draw an author's forms over a pie: the legend hidden, the phone's rules and its words' size below 300, and the look as written from there", () => {
    const figure = Figure.make(Types.Pie, { forms: [phone, Form.make("wide")] })
    const narrow = Figure.draw(figure, pets, { room: 200 })
    expect(narrow).toEqual({ ...Figure.draw(Figure.make(Types.Pie, { rules: accent, layout: { size: 10 }, guides: hidden }), pets, { room: 200 }), form: { name: "phone" } })
    const shown = ["legend:Dogs:swatch", "legend:Dogs", "legend:Cats:swatch", "legend:Cats"]
    expect([legend(narrow), legend(Figure.draw(figure, pets, { room: 299 })), legend(Figure.draw(figure, pets, { room: 300 }))]).toEqual([[], [], shown])
    expect(Figure.draw(figure, pets, { room: 800 })).toEqual({ ...Figure.draw(pie, pets, { room: 800 }), form: { name: "wide" } })
    expect(legend(Figure.draw(pie, pets, { room: 200 }))).toEqual(shown)
    const staged = Result.getOrThrow(Figure.stages(figure, pets, { room: 200 }))
    expect([staged.look.form, staged.paint.form]).toEqual([{ name: "phone" }, { name: "phone" }])
  })

  it("draw as written where none holds, with no form, and the figure's check says the gap", () => {
    const figure = Figure.make(Types.Pie, { forms: [phone] })
    expect(Figure.draw(figure, pets, { room: 800 })).toEqual({ ...Figure.draw(pie, pets, { room: 800 }), form: undefined })
    // Nor in the type's own: a look's forms are the figure's.
    expect(Figure.draw(Figure.make(BOXES, { forms: [pipe(Form.make("phone"), Form.below(300))] }), 3, { room: 800 })).toEqual(row(100, undefined))
    const [gap] = Form.check([phone], "forms")
    expect(Figure.check(figure, pets, { room: 800 })).toContainEqual(gap)
    expect(Figure.check(Figure.make(Types.Pie, { forms: [phone, Form.make("wide")] }), pets).map((problem) => problem.code)).not.toContain("forms-gap")
  })

  it("are banded by the drawer, and the one a room takes is named, none where none holds", () => {
    expect(Drawer.DEFAULT.forms(Figure.make(BOXES), 3)).toEqual([{ form: "narrow", from: 0, below: 300 }, { form: "wide", from: 300, below: Infinity }])
    expect(Drawer.DEFAULT.forms(Figure.make(BOXES, { forms: [Form.make("look")] }), 3)).toEqual([{ form: "look", from: 0, below: Infinity }])
    expect(Drawer.DEFAULT.forms(Figure.make(boxes(undefined)), 3)).toEqual([])
    expect(Drawer.fromOptions({ forms: { boxes: [Form.make("host")] } }).forms(Figure.make(BOXES), 3)).toEqual([{ form: "host", from: 0, below: Infinity }])
    expect(Drawer.DEFAULT.formAt(Figure.make(BOXES), 3, { room: 200 })).toEqual(Option.some("narrow"))
    expect(Drawer.DEFAULT.formAt(Figure.make(Types.Pie, { forms: [phone] }), pets, { room: 800 })).toEqual(Option.none())
    expect(Drawer.DEFAULT.formAt(Figure.make(boxes(undefined)), 3)).toEqual(Option.none())
  })

  it.effect("are a host's for a text rendered where it provides them", () =>
    Effect.gen(function*() {
      const text = `pie title Pets\n  "Dogs" : 1\n  "Cats" : 2`
      const plain = yield* Format.render({ text, format: "mermaid" }, { size: 30 })
      const formed = yield* Format.render({ text, format: "mermaid" }).pipe(Effect.provideService(Form.Current, { pie: [Form.make("big", { layout: { size: 30 } })] }))
      expect(formed.picture).toEqual({ ...plain.picture, form: { name: "big" } })
      expect(formed.svg).toBe(plain.svg)
    }).pipe(Effect.provide(Served)))
})

describe("every type's forms", () => {
  const gapped = [pipe(Form.make("phone"), Form.below(300))]

  it.each(CORPUS)("%s: its own leave no gap on any example, and a look with a gap draws as written, as a look with no forms does, and says forms-gap", (name) => {
    const [gap] = Form.check(gapped, "forms")
    for (const { at, module, model } of examples(name)) {
      expect(Form.gaps(module.type.forms?.(model) ?? [Form.make("as written")]), `${name} ${at}`).toEqual([])
      const figure = Figure.make(module, { forms: gapped })
      const written = Figure.draw(Figure.make(module, { forms: [] }), model, { room: 800 })
      expect(Figure.draw(figure, model, { room: 800 }), `${name} ${at}`).toEqual(written)
      // A type with none of its own draws so with no look.
      if (module.type.forms === undefined) expect(Figure.draw(Figure.make(module), model, { room: 800 }), `${name} ${at}`).toEqual(written)
      expect(Figure.check(figure, model, { room: 800 }), `${name} ${at}`).toContainEqual(gap)
    }
  })
})

/**
 * The flow drawn with boxes of the layout's own size, which its forms narrow from that size: the type sizes a box with
 * no size by its words otherwise, and these tests state where boxes of one size go.
 */
const boxed = (diagram: Types.Flowchart.Model): Types.Flowchart.Model => ({
  ...diagram,
  layout: { ...(diagram.layout?.type === "flow" ? diagram.layout : {}), type: "flow", node: BOX }
})

const read = (text: string): Types.Flowchart.Model => Result.getOrThrow(Mermaid.Flowchart.decode(text))

/** A flow of ten steps, one after another, written to read the way given, as Mermaid writes it, its boxes of one size. */
const chain = (direction: string): Types.Flowchart.Model =>
  boxed(read(`flowchart ${direction}\n${Array.from({ length: 9 }, (_, index) => `  n${index}[Step ${index}] --> n${index + 1}[Step ${index + 1}]`).join("\n")}`))

/** The options a room gives a draw: a width, or a width and a height. */
const roomed = (room: Type.Room | undefined): Pick<Type.At, "room" | "height"> =>
  room === undefined ? {} : typeof room === "number" ? { room } : { room: room.width, height: room.height }

/** The form the flowchart's draw takes in the room, of its own forms or those given. */
const formOf = (diagram: Types.Flowchart.Model, room?: Type.Room, forms?: ReadonlyArray<Form.Own>): string | undefined =>
  Types.Flowchart.type.draw(diagram, { ...roomed(room), ...(forms === undefined ? {} : { forms }) }).form?.name

/**
 * The scene the flow draws in the room, in the form its draw takes there among the ladder's (test/harness.ts), near
 * the picture before where there is one.
 */
const sceneIn = (diagram: Types.Flowchart.Model, room?: Type.Room, before?: Mark.Picture): Types.Flowchart.Drawing => {
  const at = { ...roomed(room), ...(before === undefined ? {} : { near: Types.Flowchart.near(before) }) }
  const form = Types.Flowchart.type.draw(diagram, { ...at, forms: ladder(diagram) }).form?.name
  return Result.getOrThrow(Types.Flowchart.drawing(diagram, { ...at, form }))
}

describe("the flowchart's forms", () => {
  const small = read("flowchart LR\n  a[Weigh it] --> b[Pay] --> c[Ship]")

  it("are its rail under 600, its drawings across, in rows, down and down with narrow boxes, and its rail where none fits", () => {
    expect(Types.Flowchart.forms(small).map((form) => [form.name, form.when, form.reader])).toEqual([
      ["rail", { below: 600 }, true],
      ["across", undefined, undefined],
      ["rows", undefined, undefined],
      ["down", undefined, undefined],
      ["narrow", undefined, undefined],
      ["rail", undefined, true]
    ])
    // One written down or up tries down first, and one of another layout its drawing as written.
    expect(Types.Flowchart.forms(chain("TD")).map((form) => form.name)).toEqual(["rail", "down", "across", "rows", "down", "narrow", "rail"])
    const columns: Types.Flowchart.Model = { ...small, layout: { type: "columns" } }
    expect(Types.Flowchart.forms(columns).map((form) => form.name)).toEqual(["rail", "drawn", "rail"])
  })

  it("take a room as a still and a board take it: the rail at 400, a drawing that fits a frame, the rail in a frame none fits, the first with no room, and a drawing where the rail leaps", () => {
    expect(formOf(small, 400)).toBe("rail")
    expect(formOf(small, { width: 400, height: 250 })).toBe("across")
    expect(formOf(ship, { width: 300, height: 300 })).toBe("rail")
    expect(formOf(small)).toBe("across")
    expect(Types.Flowchart.leaps(Types.Flowchart.rail(counterfeit))).toBe(true)
    expect(formOf(counterfeit, 400)).toBe("narrow")
    expect(Type.still(Types.Flowchart.type, small, { room: 400 }).form).toEqual({ name: "rail", reader: true })
  })

  it("fit a flow to a still's room as the board does, across in rows and then down", () => {
    const still = (room: number | undefined): string => Svg.render(Type.still(Types.Flowchart.type, boxed(ship), roomed(room)))
    const widthOf = (svg: string): number => Number(/^<svg [^>]*? width="([^"]+)"/.exec(svg)?.[1])
    expect(widthOf(still(undefined))).toBeGreaterThan(1180)
    expect(widthOf(still(1180))).toBeLessThanOrEqual(1180)
    expect(widthOf(still(700))).toBeLessThanOrEqual(700)
    expect([formOf(boxed(ship), 1180), sceneIn(boxed(ship), 1180).scene.rows]).toEqual(["rows", 2])
  })

  it("keep a flow written right to left running left, across and in rows, and one written bottom to top running up", () => {
    const at = (direction: string, room: number | undefined, id: string) => boxOf(sceneIn(chain(direction), room).scene, id)
    expect(at("RL", undefined, "n0").x).toBeGreaterThan(at("RL", undefined, "n1").x)
    expect(sceneIn(chain("RL"), 1200).scene.rows).toBe(3)
    expect(at("RL", 1200, "n0").x).toBeGreaterThan(at("RL", 1200, "n1").x)
    expect(at("BT", undefined, "n0").y).toBeGreaterThan(at("BT", undefined, "n1").y)
    expect(at("BT", 700, "n0").y).toBeGreaterThan(at("BT", 700, "n1").y)
  })

  it("draw a flow written top-down down where down is a narrow column of the room, while it is no taller than across", () => {
    // A fan of three written TD, with boxes 196 wide, is 684 wide and 208 tall down, and 488 wide and 264 tall across.
    // In a room of 1400, down is under half the room, so across is tried too, which fits; down stays, as the shorter.
    const fan = boxed(read("flowchart TD\n  a --> b\n  a --> c\n  a --> d"))
    const { scene } = sceneIn(fan, 1400)
    expect([formOf(fan, 1400), scene.width, scene.height]).toEqual(["down", 684, 208])
    expect([boxOf(scene, "b").y, boxOf(scene, "c").y]).toEqual([boxOf(scene, "a").y + 104, boxOf(scene, "a").y + 104])
  })

  it("take, in a room with a height, the drawing that fits it where the width alone takes one too tall, and the width's drawing where none fits", () => {
    const fanned = boxed(read("flowchart TD\n  a --> b\n  a --> c\n  a --> d\n  a --> e"))
    const sizeOf = ({ scene }: Types.Flowchart.Drawing) => ({ width: scene.width, height: scene.height })
    // At 800 pixels the fan written top-down runs across, 344 tall; given 300 down, it's drawn down, boxes narrowed.
    expect(sizeOf(sceneIn(fanned, 800)).height).toBeGreaterThan(300)
    const low = sizeOf(sceneIn(fanned, { width: 800, height: 300 }))
    expect(low.width).toBeLessThanOrEqual(800)
    expect(low.height).toBeLessThanOrEqual(300)
    const four = boxed(read("flowchart TD\n  a[Step A] --> b[Step B] --> c[Step C] --> d[Step D]"))
    expect(sizeOf(sceneIn(four, { width: 800, height: 300 })).height).toBeGreaterThan(300)
    expect(sceneIn(four, { width: 800, height: 300 })).toEqual(sceneIn(four, 800))
    expect(sceneIn(fanned, { width: 800, height: 900 })).toEqual(sceneIn(fanned, 800))
  })

  it("move fewer marks than afresh near the picture before when a node is added to a flow in a room of 700 pixels, and never more there or at 1180", () => {
    const moved = (before: Mark.Picture, after: Mark.Picture): number =>
      Diff.changes(Motion.plan(before, after, { duration: 0, easing: "linear" })).moved.length
    // The corpus's flowcharts that check as written, as bench/near.ts takes them with kace's flow and the bench's
    // random graphs of 20 and 30 nodes, where an order is chosen among many. A few of the corpus's end lines on a
    // subgraph, which bench/near.ts leaves out.
    const flows = [
      ...corpus("flowchart").flatMap((text) => {
        const rendered = renderMermaid(text)
        if (Result.isFailure(rendered) || rendered.success.type.name !== "flowchart") return []
        const diagram = rendered.success.model as Types.Flowchart.Model
        const groups = new Set((diagram.groups ?? []).map((group) => group.id))
        const isGroupEnded = diagram.edges.some((edge) => groups.has(edge.from) || groups.has(edge.to))
        return !isGroupEnded && diagram.nodes.length >= 2 ? [diagram] : []
      }),
      LabelsBank.flowing,
      random(20, 2),
      random(30, 0)
    ].map(boxed)
    expect(flows.length).toBeGreaterThan(40)
    // At 1180 a flow runs across or in rows. One drawn down near a picture that ran across takes no order from it,
    // and one in rows takes nothing: before, two corpus flows came out wider near and stayed down where afresh
    // they ran across, and the random graph of 20, in rows, moved more near.
    const totals = [700, 1180].map((room) => {
      let [fresh, near] = [0, 0]
      const more: Array<string> = []
      for (const flow of flows) {
        const before = pictureOf(sceneIn(flow, room))
        for (const node of flow.nodes.slice(0, 4)) {
          const next: Types.Flowchart.Model = { ...flow, nodes: [...flow.nodes, { id: "added", label: "Added" }], edges: [...flow.edges, { from: node.id, to: "added" }] }
          const [afresh, kept] = [moved(before, pictureOf(sceneIn(next, room))), moved(before, pictureOf(sceneIn(next, room, before)))]
          fresh += afresh
          near += kept
          if (kept > afresh) more.push(`${flow.title} from ${node.id} at ${room}`)
        }
      }
      expect(more).toEqual([])
      return { fresh, near }
    })
    expect(totals[0]?.near).toBeLessThan(totals[0]?.fresh ?? 0)
  })
})
