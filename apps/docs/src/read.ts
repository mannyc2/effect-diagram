/**
 * Reading with all 33 types at hand, as the build and the tests read (reading.ts says how a text reads).
 */
import { reading } from "./reading.ts"
import { codecs, typeNames } from "./types.ts"

export type { Outcome, Read } from "./reading.ts"

export const { detect, keyOf, read } = reading(codecs, typeNames)
