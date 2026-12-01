/**
 * effect-diagram's oxlint rules, which a package loads through `jsPlugins` in its .oxlintrc.json:
 *   "jsPlugins": [{ "name": "effect-diagram", "specifier": "effect-diagram/lint" }]
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
import { Plugin } from "effect-oxlint"
import { checkMake } from "./checkMake.ts"

export default Plugin.define({
  name: "effect-diagram",
  rules: {
    "check-make": checkMake
  }
})
