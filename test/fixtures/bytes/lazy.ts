// A page that reads `page.ts` at once and loads `later.ts` when asked: a first load holds no `later.ts`. The
// table in `b.ts` is three imports away by the ones a first load follows, and two by way of `later.ts`.
import { shown } from "./page.ts"

export const read = (key: string): string => shown(key)

export const more = (): Promise<string> => import("./later.ts").then((module) => module.later)
