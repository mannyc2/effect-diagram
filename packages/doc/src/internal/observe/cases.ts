/** `Event`'s cases told apart, for the observe modules: a host tells them apart by `Observe.Event`'s own guards. */
import * as Data from "effect/Data"
import * as Record from "effect/Record"
import { CATEGORY_OF, type Event } from "./types.ts"

/** A guard for each case the observe modules test, and the match over them all, taken from the proxy once, here. */
const { $is: isEventOf, $match: matchEvent } = /*#__PURE__*/ Data.taggedEnum<Event>()
export const isPassSnapshot = /*#__PURE__*/ isEventOf("PassSnapshot")
export const isMatchStat = /*#__PURE__*/ isEventOf("MatchStat")
export const isRuleEval = /*#__PURE__*/ isEventOf("RuleEval")
export const isCacheOp = /*#__PURE__*/ isEventOf("CacheOp")
export const isScopeEvent = /*#__PURE__*/ isEventOf("ScopeEvent")
export const isWideEvent = /*#__PURE__*/ isEventOf("WideEvent")

/** The category of an event's case (`CATEGORY_OF`'s). */
export const categoryOf: (event: Event) => number = /*#__PURE__*/ matchEvent(
  /*#__PURE__*/ Record.map(CATEGORY_OF, (category) => () => category)
)
