/**
 * Scripts, films and views, used badly: what each needs of the page and its host is in its type, a script is only for an
 * actor that knows its facts, and a line whose state is no number says where it puts what stands on it. Each
 * `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import * as Film from "@effect-diagram/motion/Film"
import type * as Host from "@effect-diagram/motion/Host"
import * as Mix from "@effect-diagram/motion/Mix"
import type * as Page from "@effect-diagram/motion/Page"
import * as Script from "@effect-diagram/motion/Script"
import * as View from "@effect-diagram/motion/View"
import { describe, expectTypeOf, it } from "@effect/vitest"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import { mixer, start, type State, through, to, walker } from "./walker.ts"

type Needs<E> = E extends Effect.Effect<unknown, unknown, infer R> ? R : never

const film: Film.Film = Film.make({ cast: [], width: 40, height: 20 })
const actor = walker(through([{ share: 1, length: 300 }]))
const look = Script.make([Script.at(0, View.LookedAt.make({ at: "page" }))])
const go = Script.make([Script.at(0, to("near"))])

describe("a film's type", () => {
  it("says which of a host's services playing it and recording it need", () => {
    expectTypeOf(Film.perform(film)).toEqualTypeOf<Effect.Effect<void, Host.HostError, Host.Screen>>()
    const recorded = () => Film.record(film)
    type Recorded = ReturnType<typeof recorded>
    expectTypeOf<Stream.Services<Recorded>>().toEqualTypeOf<Host.Screen | Host.PageClock | Host.Capture>()
    expectTypeOf<Stream.Error<Recorded>>().toEqualTypeOf<Host.HostError>()
  })
})

describe("a script's type", () => {
  it("lets it be planned for an actor that knows its facts, on a page", () => {
    const planned = () => Script.plan(go, actor, start)
    expectTypeOf<Needs<ReturnType<typeof planned>>>().toEqualTypeOf<Page.Page>()
    // @ts-expect-error TS2345 the walker looks at nothing: that is a camera's fact
    const looking = () => Script.plan(look, actor, start)
    // @ts-expect-error TS2345 a camera goes nowhere: that is an actor's fact
    const going = () => View.plan(go)
    expectTypeOf([looking, going]).toBeArray()
  })

  it("has a live line end with a scope", () => {
    const live = () => Script.live(actor, start)
    expectTypeOf<Needs<ReturnType<typeof live>>>().toEqualTypeOf<Page.Page | Scope.Scope>()
  })

  it("asks where a line puts what stands on it, unless its state is a number", () => {
    const on = (scroll: Script.Line<number>, raft: Script.Line<State>) => [
      Script.riding(actor, scroll),
      Script.riding(actor, raft, ({ x, y }) => ({ x, y })),
      // @ts-expect-error TS2740 a raft's state is no scroll
      Script.riding(actor, raft)
    ]
    expectTypeOf(on).returns.toBeArray()
  })
})

describe("a join's type", () => {
  it("has a length of its own where a spring is told how near is there", () => {
    expectTypeOf(Mix.spring(mixer, { within: 0.5 })).toEqualTypeOf<Mix.Timed<State>>()
    expectTypeOf(Mix.spring(mixer, { frequency: 2 })).toEqualTypeOf<Mix.Join<State>>()
  })
})
