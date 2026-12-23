/**
 * The `effect-diagram` oxlint plugin: the repo's rules that one file's syntax can check, ported from shopify-dvr's
 * `@dvr/lint` (the user's reference for Effect code) on a vendored part of effect-oxlint (`./oxlint`). `.oxlintrc.json`
 * loads this file through `jsPlugins` (Bun runs it as TypeScript, with no build), and turns each rule on there with the
 * files it covers. The bench is not published, so nothing here ships: docs/patterns.md names each rule under its
 * pattern.
 */
import type { Plugin } from "@oxlint/plugins"
import { boundedConcurrency } from "./rules/boundedConcurrency.ts"
import { hoistSchemaCodecs } from "./rules/hoistSchemaCodecs.ts"
import { layerServiceOf } from "./rules/layerServiceOf.ts"
import { noModuleLet } from "./rules/noModuleLet.ts"
import { noOptionTernary } from "./rules/noOptionTernary.ts"
import { noRawContextProvide } from "./rules/noRawContextProvide.ts"
import { noRawTagCheck } from "./rules/noRawTagCheck.ts"
import { noThrowInEffect } from "./rules/noThrowInEffect.ts"
import { noThrowingUrlGlobals } from "./rules/noThrowingUrlGlobals.ts"
import { noTuplePackDeclaration } from "./rules/noTuplePackDeclaration.ts"
import { noUnboundedModuleCollection } from "./rules/noUnboundedModuleCollection.ts"
import { scopedInnermost } from "./rules/scopedInnermost.ts"
import { taggedErrorMessage } from "./rules/taggedErrorMessage.ts"

/** The rules by name, each switched on, and scoped, in `.oxlintrc.json`. */
export const plugin = {
  meta: { name: "effect-diagram" },
  rules: {
    "bounded-concurrency": boundedConcurrency,
    "hoist-schema-codecs": hoistSchemaCodecs,
    "layer-service-of": layerServiceOf,
    "no-module-let": noModuleLet,
    "no-option-ternary": noOptionTernary,
    "no-raw-tag-check": noRawTagCheck,
    "no-raw-context-provide": noRawContextProvide,
    "no-throw-in-effect": noThrowInEffect,
    "no-throwing-url-globals": noThrowingUrlGlobals,
    "no-tuple-pack-declaration": noTuplePackDeclaration,
    "no-unbounded-module-collection": noUnboundedModuleCollection,
    "scoped-innermost": scopedInnermost,
    "tagged-error-message": taggedErrorMessage
  }
} satisfies Plugin

export default plugin
