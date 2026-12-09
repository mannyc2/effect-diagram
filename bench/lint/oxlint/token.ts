/**
 * Token tests. Vendored from effect-oxlint 0.4.0 (MIT, LICENSE beside this file), the part the repo's rules use.
 */
import type { Token } from "@oxlint/plugins"

/** Whether a token is the keyword `keyword`. */
export const isKeyword = (token: Token, keyword: string): boolean => token.type === "Keyword" && token.value === keyword

/** A token's text. */
export const value = (token: Token): string => token.value
