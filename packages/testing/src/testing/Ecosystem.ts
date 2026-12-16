/**
 * `@effect-diagram/testing/testing/Ecosystem` (`effect-diagram/testing/Ecosystem`): `EcosystemLaws`, the laws of the opt-in
 * integrations (spec 07 §3), on a path of their own. They expose Effect modules Effect 4 marks unstable
 * (`effect/eventlog` in `eventLogHlcConvergenceLaw`'s parts, `effect/ai` in the AG-UI law), so they are kept off
 * `@effect-diagram/testing/testing`, which needs none of them:
 *
 * ```ts
 * import * as EcosystemLaws from "effect-diagram/testing/Ecosystem"
 * ```
 *
 * @stability unstable
 * @since 1.0.0
 */
export * from "./ecosystemLaws.ts"
