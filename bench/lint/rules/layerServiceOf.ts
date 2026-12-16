/**
 * `layer-service-of` (PAT-01): a Layer builds its service with `Tag.of(…)`, so the object is checked against the
 * service's shape where it is written. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as SourceCode from "../oxlint/sourceCode.ts"
import * as Visitor from "../oxlint/visitor.ts"
import { isEffectModule, staticCallee } from "./effectImport.ts"

const returnsObjectLiteral = (body: ESTree.Node | null | undefined): boolean =>
  body?.type === "BlockStatement" &&
  Array.some(
    body.body,
    (statement) => statement.type === "ReturnStatement" && statement.argument?.type === "ObjectExpression"
  )

const isEffectCall = (node: ESTree.CallExpression, member: string): boolean =>
  Option.exists(staticCallee(node), (callee) => callee.object === "Effect" && callee.member === member)

// A plain (non-generator) function whose result is an object literal.
const returnsObject = (node: ESTree.Node): boolean =>
  (node.type === "ArrowFunctionExpression" &&
    (node.body.type === "ObjectExpression" || returnsObjectLiteral(node.body))) ||
  (node.type === "FunctionExpression" && !node.generator && returnsObjectLiteral(node.body))

// An Effect that succeeds with an object literal: `Effect.gen` whose top-level `return` is one, `Effect.succeed({ … })`,
// `Effect.sync(() => ({ … }))` or `Effect.map(dep, (d) => ({ … }))`.
const succeedsWithObject = (node: ESTree.Node): boolean => {
  if (node.type !== "CallExpression") return false
  const [first, second] = node.arguments
  return (
    (isEffectCall(node, "gen") &&
      Array.some(
        node.arguments,
        (argument) =>
          argument.type === "FunctionExpression" && argument.generator && returnsObjectLiteral(argument.body)
      )) ||
    (isEffectCall(node, "succeed") && first?.type === "ObjectExpression") ||
    (isEffectCall(node, "sync") && first !== undefined && returnsObject(first)) ||
    (isEffectCall(node, "map") && second !== undefined && returnsObject(second))
  )
}

// The service written bare, per Layer constructor: `Layer.succeed` given an object literal, `Layer.sync` a function
// returning one, `Layer.effect` an Effect that succeeds with one.
const BARE_SERVICE: Record.ReadonlyRecord<string, (service: ESTree.Node) => boolean> = {
  succeed: (service) => service.type === "ObjectExpression",
  sync: returnsObject,
  effect: succeedsWithObject
}

interface LayerCall {
  readonly layer: string
  readonly isBare: (service: ESTree.Node) => boolean
  readonly tag: ESTree.Node
  readonly service: ESTree.Node
}

const layerCallee = (node: ESTree.CallExpression) =>
  Option.flatMap(
    staticCallee(node),
    ({ object, member }) => Option.map(Record.get(BARE_SERVICE, member), (isBare) => ({ layer: object, isBare }))
  )

// `Layer.<ctor>(Tag, service)` or the curried `Layer.<ctor>(Tag)(service)`.
const layerCall = (node: ESTree.CallExpression): Option.Option<LayerCall> => {
  const [first, second] = node.arguments
  if (node.arguments.length === 2 && first !== undefined && second !== undefined) {
    return Option.map(layerCallee(node), (callee) => ({ ...callee, tag: first, service: second }))
  }
  const inner = node.callee
  if (inner.type !== "CallExpression" || node.arguments.length !== 1 || first === undefined) return Option.none()
  const [tag] = inner.arguments
  return inner.arguments.length === 1 && tag !== undefined
    ? Option.map(layerCallee(inner), (callee) => ({ ...callee, tag, service: first }))
    : Option.none()
}

/** PAT-01: Layer.succeed, Layer.sync and Layer.effect build their service with `Tag.of({ … })`. */
export const layerServiceOf = Rule.define({
  name: "layer-service-of",
  meta: Rule.meta({
    type: "suggestion",
    description:
      "PAT-01: Require Layer.succeed, Layer.sync and Layer.effect to build their service with Tag.of({ … }).",
    messages: {
      serviceOf:
        "PAT-01: Wrap the service in `{{tag}}.of({ … })` (return `{{tag}}.of({ … })` from the Effect.gen or function), not a bare object literal, so it is checked against the service's shape where it is written. See docs/patterns.md (PAT-01)."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    return Visitor.on("CallExpression", (node) =>
      Effect.gen(function*() {
        const call = layerCall(node)
        if (Option.isNone(call) || !call.value.isBare(call.value.service)) return
        const scope = yield* SourceCode.getScope(node)
        if (!isEffectModule(scope, call.value.layer, "Layer")) return
        const tag = yield* SourceCode.getNodeText(call.value.tag)
        yield* ctx.report(Diagnostic.fromId({ node: call.value.service, messageId: "serviceOf", data: { tag } }))
      }), (node) => Option.exists(layerCall(node), (call) => call.isBare(call.service)))
  }
})
