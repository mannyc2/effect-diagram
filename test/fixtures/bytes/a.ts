import { table } from "./b.ts"
import { spare } from "./unused.ts"

export const named = (key: string): string => table[key] ?? key

export const other = (key: string): string => spare[key] ?? key
