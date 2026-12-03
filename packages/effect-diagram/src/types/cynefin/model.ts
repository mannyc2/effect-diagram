/**
 * Cynefin, part 1 of 4: the model Schema. The domains named (`domains`, of the five: complex, complicated, clear and
 * chaotic round the edge, confusion at the middle; all five are drawn, named or not), the things that belong in
 * each (`items`, in order, each in its domain), and the moves from one domain to another (`moves`).
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/cynefin/model.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const said = (description: string) => ({ description })

/** One of the five domains. */
export const Name = /*#__PURE__*/ Schema.Literals(["complex", "complicated", "clear", "chaotic", "confusion"])

export const Domain = /*#__PURE__*/ (() =>
  Schema.Struct({ id: Part.Id, name: Name }).annotate({
    identifier: "CynefinDomain",
    description: "A domain named"
  }))()

export const Item = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    domain: Part.ref("domains", { parent: true }),
    text: Schema.String.annotate(said("A short phrase for what belongs in the domain"))
  }).annotate({ identifier: "CynefinItem" }))()

export const Move = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    from: Part.ref("domains", { end: "from" }),
    to: Part.ref("domains", { end: "to" }),
    label: Schema.optionalKey(Schema.String.annotate(said("Why or how the move happens")))
  }).annotate({ identifier: "CynefinMove", description: "A move from one domain to another, drawn as an arrow" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    domains: Part.collection(Domain, { role: "group", label: "name", order: true }),
    items: Part.collection(Item, { role: "item", label: "text", order: true }),
    moves: Part.collection(Move, { role: "edge", label: "label" }),
    seed: Schema.optionalKey(Schema.Finite.annotate(said("Seeds the boundaries' waves; 0 for the default"))),
    showDescriptions: Schema.optionalKey(Schema.Boolean.annotate(said("Each domain's way of deciding; true if absent")))
  }).annotate({ identifier: "Cynefin", title: "Cynefin framework" }))()

export type Cynefin = typeof Model.Type
