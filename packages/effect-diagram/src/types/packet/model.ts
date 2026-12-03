/**
 * Packet, part 1 of 4: the model Schema. A header's fields in order from bit 0, each a label and a width in bits, so
 * a field's place is wherever the fields before it end and no field can leave a gap or overlap another. Fields are
 * drawn in rows of `bitsPerRow` bits; one wider than the rest of its row goes on into the next, as RFCs draw them.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/model.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })
const int = (minimum: number, maximum: number) => Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum, maximum }))

/** The most rows a packet takes: a drawing longer than that can't be shown. */
export const MAX_ROWS = 10_000

export const Field = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.String.annotate(said("What the field holds, such as Source Port")),
    bits: int(1, 1_000_000).annotate(said("How many bits it takes, from where the field before it ends"))
  }).annotate({ identifier: "PacketField", description: "One field of the header, in order from bit 0" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    fields: Part.collection(Field, { role: "node", label: "label" }),
    bitsPerRow: Schema.optionalKey(int(1, 4096).annotate(said("How many bits a row holds; 32 when absent"))),
    bitWidth: Schema.optionalKey(
      Schema.Finite.check(/*#__PURE__*/ Schema.isBetween({ minimum: 1, maximum: 1024 })).annotate(
        said("The most a bit is drawn wide, in px; 32 when absent. A narrower room draws it narrower")
      )
    ),
    showBits: Schema.optionalKey(
      Schema.Boolean.annotate(said("Whether bit numbers are written; they are when absent"))
    ),
    bitOrder: Schema.optionalKey(
      Schema.Literals(["ascending", "descending"]).annotate(said("Whether a row's first bit is at its left or right"))
    )
  }).check(
    Schema.makeFilter((
      m: { readonly fields: ReadonlyArray<{ readonly bits: number }>; readonly bitsPerRow?: number }
    ) =>
      m.fields.reduce((s, f) => s + f.bits, 0) <= MAX_ROWS * (m.bitsPerRow ?? 32) ||
      `the packet takes more than ${MAX_ROWS} rows: make rows wider, or split it in two`
    )
  ).annotate({ identifier: "Packet", title: "Packet" }))()

export type Packet = typeof Model.Type
