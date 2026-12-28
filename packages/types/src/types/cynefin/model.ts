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
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** One of the five domains. */
export const Name = /*#__PURE__*/ Schema.Literals(["complex", "complicated", "clear", "chaotic", "confusion"])

export const Domain = /*#__PURE__*/ (() => M.struct({ id: Part.Id, name: Name }, ["CynefinDomain", "A domain named"]))()

export const Item = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    domain: Part.ref("domains", { parent: true }),
    text: M.text("A short phrase for what belongs in the domain")
  }, "CynefinItem"))()

export const Move = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    ...M.ends("domains"),
    label: M.optStr("Why or how the move happens")
  }, ["CynefinMove", "A move from one domain to another, drawn as an arrow"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    domains: Part.collection(Domain, { role: "group", label: "name", order: true }),
    items: Part.collection(Item, { role: "item", label: "text", order: true }),
    moves: Part.collection(Move, { role: "edge", label: "label" }),
    seed: M.opt(Schema.Int.annotate(M.said("Seeds the boundaries' waves; 0 for the default"))),
    showDescriptions: M.optBool("Each domain's way of deciding; true if absent")
  }, { identifier: "Cynefin", title: "Cynefin framework" }))()

export interface Cynefin extends M.Of<typeof _Model> {}
export type Name = typeof Name.Type
export type Domain = typeof Domain.Type
export type Item = typeof Item.Type
export type Move = typeof Move.Type
export const Model: Schema.Codec<Cynefin, unknown> = _Model
