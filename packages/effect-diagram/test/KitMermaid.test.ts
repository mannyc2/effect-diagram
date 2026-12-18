/**
 * kit/Mermaid's front-matter fields (`num`, `bool`, `str`, `oneOf`): what each takes, the warning for a value it does
 * not take (the model keeps its default), its bounds, and its write back, read and written through `Mermaid`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Grammar from "effect-diagram/Grammar"
import * as Kernel from "effect-diagram/Kernel"
import * as R from "effect-diagram/kit/Mermaid"
import * as M from "effect-diagram/kit/Model"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import { Packet } from "effect-diagram/types/packet"
import { mermaid as packet } from "effect-diagram/types/packet/mermaid"
import { Sankey } from "effect-diagram/types/sankey"
import { Treemap } from "effect-diagram/types/treemap"
import * as Array from "effect/Array"
import * as Formatter from "effect/Formatter"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const Model = Schema.Struct({
  size: Schema.optionalKey(Schema.Finite),
  tenths: Schema.optionalKey(Schema.Finite),
  shown: Schema.optionalKey(Schema.Boolean),
  quiet: Schema.optionalKey(Schema.Boolean),
  name: Schema.optionalKey(Schema.String),
  side: Schema.optionalKey(Schema.Literals(["inside", "outside"])),
  align: Schema.optionalKey(Schema.Literals(["left", "right"]))
})
type Model = typeof Model.Type

/** A type that holds one field of each kind, and draws nothing. */
const Fields = Diagram.make(Model, {
  name: "fields",
  drawing: () => Kernel.done(Scene.empty(10, 10)),
  guide: { use: "Front-matter fields.", avoid: "Drawing.", example: {} }
})

const codec = Mermaid.make(
  Fields,
  Grammar.make<Model>({
    keyword: "fields",
    empty: () => ({}),
    header: R.header("fields"),
    patterns: [],
    front: {
      section: "fields",
      fields: {
        size: R.num("size", { min: 1, max: 10, round: "floor" }),
        tenths: R.num("tenths", { min: 0, max: 4, scale: 10, round: "round" }),
        shown: R.bool("shown"),
        quiet: R.bool("quiet", false),
        name: R.str("name"),
        side: R.oneOf("side", ["inside", "outside"] as const),
        align: R.oneOf("align", ["left", "right"] as const, "justify")
      }
    },
    write: (_, w) => w.line("fields")
  })
)

/** The text with `lines` under `config.fields` in its front matter, read. */
const read = (...lines: ReadonlyArray<string>) => {
  const r = Mermaid.read([codec])(
    `---\nconfig:\n  fields:\n${Array.join(Array.map(lines, (l) => `    ${l}\n`), "")}---\nfields`
  )
  if (Result.isFailure(r)) throw new Error(Formatter.format(r.failure.reason))
  return r.success
}
/** The front matter's span, from its first fence to its last, for `lines` lines under `config.fields`. */
const front = (lines: number) => ({ line: 1, column: 1, endLine: lines + 4, endColumn: 4 })
/** Each problem's code, severity, message and span. */
const said = (problems: ReadonlyArray<{ code: string; severity: string; message: string; span?: unknown }>) =>
  Array.map(problems, (p) => [p.code, p.severity, p.message, p.span])
/** The warning a value no field takes gets, at the front matter's span. */
const mistyped = (path: string, takes: string, found: string, lines = 1) => [
  "unsupported",
  "warning",
  `config.fields.${path} takes ${takes}, not ${found}: the default is kept`,
  front(lines)
]
const written = (model: Model) => Mermaid.write(codec)(model)

describe("kit/Mermaid's front-matter fields", () => {
  it("num: a finite number at least its min, capped at its max, scaled and rounded; written divided by its scale", () => {
    expect(read("size: 3.7")).toMatchObject({ model: { size: 3 }, problems: [] })
    // The bounds: its min is taken, a value past its max is capped there, and none is a problem.
    expect(read("size: 1").model).toEqual({ size: 1 })
    expect(read("size: 25", "tenths: 9").model).toEqual({ size: 10, tenths: 40 })
    expect(read("tenths: 2.345").model).toEqual({ tenths: 23 })
    // Under its min, or no number: a warning, and the model keeps its default.
    const under = read("size: 0.5")
    expect([under.model, said(under.problems)]).toEqual([{}, [mistyped("size", "a number of at least 1", "0.5")]])
    const word = read("size: big", "tenths: -1")
    expect([word.model, said(word.problems)]).toEqual([{}, [
      mistyped("size", "a number of at least 1", "\"big\"", 2),
      mistyped("tenths", "a number of at least 0", "-1", 2)
    ]])
    expect(said(read("size: .inf").problems)).toEqual([mistyped("size", "a number of at least 1", "Infinity")])
    // The write back: divided by the scale, read again as written.
    const back = written({ size: 3, tenths: 23 })
    expect([back.problems, back.text]).toEqual([
      [],
      "---\nconfig:\n  fields:\n    size: 3\n    tenths: 2.3\n---\nfields\n"
    ])
    expect(Mermaid.read([codec])(back.text)).toMatchObject({ success: { model: { size: 3, tenths: 23 } } })
  })

  it("bool: true or false; the value it omits leaves the model as it is", () => {
    expect(read("shown: false", "quiet: true")).toMatchObject({ model: { shown: false, quiet: true }, problems: [] })
    expect(read("quiet: false")).toMatchObject({ model: {}, problems: [] })
    const yes = read("shown: yes", "quiet: 0")
    expect([yes.model, said(yes.problems)]).toEqual([{}, [
      mistyped("shown", "true or false", "\"yes\"", 2),
      mistyped("quiet", "true or false", "0", 2)
    ]])
    expect(written({ shown: true, quiet: true }).text).toBe(
      "---\nconfig:\n  fields:\n    shown: true\n    quiet: true\n---\nfields\n"
    )
  })

  it("str: a string, and a long one shown cut", () => {
    expect(read("name: Ada")).toMatchObject({ model: { name: "Ada" }, problems: [] })
    const number = read("name: 5")
    expect([number.model, said(number.problems)]).toEqual([{}, [mistyped("name", "a string", "5")]])
    expect(said(read("name: [a, b]").problems)).toEqual([mistyped("name", "a string", "a list")])
    expect(said(read("name: {}").problems)).toEqual([mistyped("name", "a string", "a mapping")])
    expect(said(read("name: null").problems)).toEqual([mistyped("name", "a string", "null")])
    expect(written({ name: "Ada" }).text).toBe("---\nconfig:\n  fields:\n    name: Ada\n---\nfields\n")
  })

  it("oneOf: one of its values; its default leaves the model as it is, and the warning names them all", () => {
    expect(read("side: outside", "align: right")).toMatchObject({
      model: { side: "outside", align: "right" },
      problems: []
    })
    expect(read("align: justify")).toMatchObject({ model: {}, problems: [] })
    const off = read("side: middle", "align: 1")
    expect([off.model, said(off.problems)]).toEqual([{}, [
      mistyped("side", "one of inside, outside", "\"middle\"", 2),
      mistyped("align", "one of left, right, justify", "1", 2)
    ]])
    expect(written({ side: "inside" }).text).toBe("---\nconfig:\n  fields:\n    side: inside\n---\nfields\n")
  })

  it("a key no field knows is lossy, as before, and a directive's value is blamed on the directive", () => {
    expect(said(read("width: 5").problems)).toEqual([["lossy", "info", "front matter config is not kept", front(1)]])
    // A mistyped value is read (its warning said), so the key beside it is lossy on its own path.
    expect(said(read("size: big", "width: 5").problems)).toEqual([
      mistyped("size", "a number of at least 1", "\"big\"", 2),
      ["lossy", "info", "front matter config.fields.width is not kept", front(2)]
    ])
    const r = Mermaid.read([codec])("%%{init: {'fields': {'size': 'big'}}}%%\nfields")
    expect(Result.isSuccess(r) && [r.success.model, said(r.success.problems)]).toEqual([{}, [[
      "unsupported",
      "warning",
      "config.fields.size takes a number of at least 1, not \"big\": the default is kept",
      { line: 1, column: 1, endLine: 1, endColumn: 40 }
    ]]])
  })

  it("a real type: packet's bitsPerRow given a word is a warning, and the packet keeps its default row", () => {
    const text = "---\nconfig:\n  packet:\n    bitsPerRow: wide\n    showBits: true\n---\npacket\n0-15: \"Source Port\""
    const r = Mermaid.read([packet])(text)
    if (Result.isFailure(r)) throw new Error(Formatter.format(r.failure.reason))
    expect(r.success.model).toMatchObject({ showBits: true })
    expect(r.success.model).not.toHaveProperty("bitsPerRow")
    expect(said(r.success.problems)).toEqual([[
      "unsupported",
      "warning",
      "config.packet.bitsPerRow takes a number of at least 1, not \"wide\": the default is kept",
      { line: 1, column: 1, endLine: 6, endColumn: 4 }
    ]])
  })

  it("a real type's number takes its field's range from the model's Schema: under 1 a warning, past 4096 capped", () => {
    const read = (v: string) => {
      const r = packet.parseBody(`---\nconfig:\n  packet:\n    bitsPerRow: ${v}\n---\npacket\n0-15: "Source Port"`)
      if (Result.isFailure(r)) throw new Error(Formatter.format(r.failure.reason))
      return r.success
    }
    const rows = Array.map(["5000", "7.9", "1"], (v) => read(v).model.bitsPerRow)
    expect(rows).toEqual([4096, 7, 1])
    expect(said(read("0.5").problems)[0]?.[2]).toBe(
      "config.packet.bitsPerRow takes a number of at least 1, not 0.5: the default is kept"
    )
  })

  it("bounds reads a field's range off its model's Schema, divided by the scale it is written at", () => {
    expect(M.bounds(Packet, "bitsPerRow", { round: "floor" })).toEqual({ round: "floor", min: 1, max: 4096 })
    expect(M.bounds(Treemap, "width", { scale: 10, round: "round" })).toEqual({
      scale: 10,
      round: "round",
      min: 1,
      max: 400
    })
    expect(M.bounds(Sankey, "nodePadding")).toEqual({ min: 0 })
  })
})
