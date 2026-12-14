// @vitest-environment happy-dom
/** The frames test (frames.ts) in reduced motion, on every other page from page 0. */
import { suite } from "./frames.ts"

suite("reduced", 0, 2)
