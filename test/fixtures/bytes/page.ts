// A page for test/bytes.test.ts to ask what fills it: it calls `named`, which reads `table`, and never calls `other`.
import { named } from "./a.ts"

export const shown = (key: string): string => named(key)
