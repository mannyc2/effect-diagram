/**
 * Diagnostics. Vendored from effect-oxlint 0.4.0 (MIT, LICENSE beside this file), the part the repo's rules use.
 */
import type { Diagnostic, DiagnosticData, Ranged } from "@oxlint/plugins"

/** A diagnostic on `node` with the message `messageId` of the rule's `meta.messages`, filled from `data`. */
export const fromId = (options: {
  readonly node: Ranged
  readonly messageId: string
  readonly data?: DiagnosticData
}): Diagnostic => ({ node: options.node, messageId: options.messageId, data: options.data })
