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
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"

/** The most rows a packet takes: a drawing longer than that can't be shown. */
export const MAX_ROWS = 10_000
/** How many bits a row holds when `bitsPerRow` is absent. */
export const BITS_PER_ROW = 32
/** The most a bit is drawn wide, in px, when `bitWidth` is absent. */
export const BIT_WIDTH = 32
/** Whether bit numbers are written when `showBits` is absent. */
export const SHOW_BITS = true

/**
 * What generated models draw from, as headers are drawn: a field from 1 to 512 bits and a row from 1 to 128 bits,
 * their ends drawn often, so a long packet comes up now and then and most are a few dozen rows. A check every value
 * passes, so decoding still takes any width the field's range allows.
 */
const drawn = (maximum: number) => Schema.makeFilter((_: number) => true, { arbitraryConstraint: { maximum } })

export const Field = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.text("What the field holds, such as Source Port"),
    bits: M.intRange(1, 1_000_000, "How many bits it takes, from where the field before it ends").check(drawn(512))
  }, ["PacketField", "One field of the header, in order from bit 0"]))()

const rowLimit = /*#__PURE__*/ Schema.makeFilter((
  m: { readonly fields: ReadonlyArray<{ readonly bits: number }>; readonly bitsPerRow?: number }
) =>
  Number.sumAll(Array.map(m.fields, (f) => f.bits)) <= MAX_ROWS * (m.bitsPerRow ?? BITS_PER_ROW) ||
  `the packet takes more than ${MAX_ROWS} rows: make rows wider, or split it in two`
)

const _Model = /*#__PURE__*/ (() =>
  M.model({
    fields: Part.collection(Field, { role: "node", label: "label", order: true }),
    bitsPerRow: M.opt(
      M.intRange(1, 4096, `How many bits a row holds; ${BITS_PER_ROW} when absent`).check(drawn(128))
    ),
    bitWidth: M.px(
      1,
      1024,
      `The most a bit is drawn wide, in px; ${BIT_WIDTH} when absent. A narrower room draws it narrower`
    ),
    showBits: M.optBool(`Whether bit numbers are written; they are${SHOW_BITS ? "" : " not"} when absent`),
    bitOrder: M.optLit(["ascending", "descending"], "Whether a row's first bit is at its left or right")
  }, { identifier: "Packet", title: "Packet" }).check(rowLimit))()

export interface Packet extends M.Of<typeof _Model> {}
export type Field = typeof Field.Type
export const Model: Schema.Codec<Packet, unknown> = _Model
