/**
 * The parts of dayjs 1.11 that Mermaid's gantt code relies on, with the plugins it loads (custom parse format,
 * advanced format, ISO week) and the English locale: strict parsing against a format, formatting, and calendar
 * arithmetic. Quirks are kept, because a date is accepted only when formatting the parsed result gives back the
 * input.
 *
 * Every date is read and written in UTC, so the same text gives the same dates in every time zone, and nothing
 * here reads the clock. A date is Effect's `DateTime.Utc`, and a date there is none of, past the end of JavaScript's
 * time or made from no number, is `undefined`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/gantt/dates.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */

import { DateTime, Option } from 'effect';

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAY = 86400000;
const WEEK = 7 * DAY;

export type Unit = 'ms' | 's' | 'm' | 'h' | 'd' | 'w' | 'M' | 'y';

/** The date at a time in milliseconds since 1970 began, where JavaScript has one. */
export function dateAt(time: number): DateTime.Utc | undefined {
  return Option.getOrUndefined(DateTime.make(time));
}

const at = (list: ReadonlyArray<string>, index: number): string => list[index] ?? ''

function pad(value: number, length: number): string {
  const s = String(value);
  return s.length >= length ? s : '0'.repeat(length - s.length) + s;
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0] || 'th');
}

function utcOffset(_date: DateTime.Utc): number {
  return 0;
}

function zone(date: DateTime.Utc): string {
  const offset = utcOffset(date);
  const minutes = Math.abs(offset);
  return (offset >= 0 ? '+' : '-') + pad(Math.floor(minutes / 60), 2) + ':' + pad(minutes % 60, 2);
}

export function isoWeekday(date: DateTime.Utc): number {
  return DateTime.getPartUtc(date, 'weekDay') || 7;
}

// What a change to a date's JavaScript fields leaves: the date, or none where the change ran past the end of time.
function moved(date: DateTime.Utc, change: (d: Date) => void): DateTime.Utc | undefined {
  const next = DateTime.mutateUtc(date, change);
  return Number.isNaN(DateTime.toEpochMillis(next)) ? undefined : next;
}

export function addDays(date: DateTime.Utc, days: number): DateTime.Utc | undefined {
  return moved(date, (next) => next.setUTCDate(next.getUTCDate() + days));
}

/**
 * A date moved by an amount of a unit as dayjs moves it, or nothing past either end of time. Months and years are
 * Effect's `DateTime.add`, which keeps the day where the month has it and gives the month's last day where it hasn't.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function add(date: DateTime.Utc, amount: number, unit: Unit): DateTime.Utc | undefined {
  switch (unit) {
    case 'M':
      return dateAt(DateTime.toEpochMillis(DateTime.add(date, { months: amount })));
    case 'y':
      return dateAt(DateTime.toEpochMillis(DateTime.add(date, { years: amount })));
    case 'd':
      return addDays(date, Math.round(amount));
    case 'w':
      return addDays(date, Math.round(7 * amount));
    case 'h':
      return dateAt(DateTime.toEpochMillis(date) + amount * 3600000);
    case 'm':
      return dateAt(DateTime.toEpochMillis(date) + amount * 60000);
    case 's':
      return dateAt(DateTime.toEpochMillis(date) + amount * 1000);
    default:
      return dateAt(DateTime.toEpochMillis(date) + amount);
  }
}

// The Thursday of a date's ISO week. JavaScript's time begins on a Tuesday and ends on a Saturday, so it holds the
// Thursday of every week it holds a day of.
function weekThursday(date: DateTime.Utc): DateTime.Utc {
  return DateTime.add(date, { days: 4 - isoWeekday(date) });
}

// NaN where the first day of the week's year is before JavaScript's time begins, as it is for a date in year -271821.
function isoWeek(date: DateTime.Utc): number {
  const thursday = weekThursday(date);
  const jan1 = dateAt(Date.UTC(DateTime.getPartUtc(thursday, 'year'), 0, 1));
  if (jan1 === undefined) return NaN;
  const weekday = isoWeekday(jan1);
  // A year's first Thursday is one of its first seven days.
  const first = DateTime.add(jan1, { days: 4 - weekday + (weekday > 4 ? 7 : 0) });
  const zoneDelta = (utcOffset(first) - utcOffset(thursday)) * 60000;
  const weeks = (DateTime.toEpochMillis(thursday) - DateTime.toEpochMillis(first) - zoneDelta) / WEEK;
  // dayjs counts whole weeks, towards zero.
  return Math.trunc(weeks) + 1;
}

const RE_ADVANCED = /\[([^\]]+)]|Q|wo|ww|w|WW|W|zzz|z|gggg|GGGG|Do|X|x|k{1,2}|S/g;
const RE_FORMAT = /\[([^\]]+)]|YYYY|YY|M{1,4}|D{1,2}|d{1,4}|H{1,2}|h{1,2}|a|A|m{1,2}|s{1,2}|Z{1,2}|SSS/g;
const DEFAULT_FORMAT = 'YYYY-MM-DDTHH:mm:ssZ';

/**
 * A date written in dayjs's tokens as Mermaid writes one, or nothing for a token that needs a plugin Mermaid doesn't
 * load: the week of the year and the time zone's name.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function format(date: DateTime.Utc, template: string): string | undefined {
  const str = template || DEFAULT_FORMAT;
  if (str === 'YYYY-MM-DD') return isoDate(date);
  const { year, month, day, weekDay, hour: hours, minute, second, millisecond } = DateTime.toPartsUtc(date);
  const time = DateTime.toEpochMillis(date);
  let unsupported = false;
  const advanced = str.replace(RE_ADVANCED, (match) => {
    switch (match) {
      case 'Q':
        return String(Math.ceil(month / 3));
      case 'Do':
        return '[' + ordinal(day) + ']';
      case 'GGGG':
        return String(DateTime.getPartUtc(weekThursday(date), 'year'));
      case 'W':
        return String(isoWeek(date));
      case 'WW':
        return pad(isoWeek(date), 2);
      case 'k':
        return String(hours || 24);
      case 'kk':
        return pad(hours || 24, 2);
      case 'X':
        return String(Math.floor(time / 1000));
      case 'x':
        return String(time);
      case 'gggg':
      case 'wo':
      case 'w':
      case 'ww':
      case 'z':
      case 'zzz':
        unsupported = true;
        return match;
      default:
        return match;
    }
  });
  if (unsupported) return undefined;
  return advanced.replace(RE_FORMAT, (match, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (match) {
      case 'YY':
        return String(year).slice(-2);
      case 'YYYY':
        return pad(year, 4);
      case 'M':
        return String(month);
      case 'MM':
        return pad(month, 2);
      case 'MMM':
        return at(MONTHS, month - 1).slice(0, 3);
      case 'MMMM':
        return at(MONTHS, month - 1);
      case 'D':
        return String(day);
      case 'DD':
        return pad(day, 2);
      case 'd':
        return String(weekDay);
      case 'dd':
        return at(WEEKDAYS, weekDay).slice(0, 2);
      case 'ddd':
        return at(WEEKDAYS, weekDay).slice(0, 3);
      case 'dddd':
        return at(WEEKDAYS, weekDay);
      case 'H':
        return String(hours);
      case 'HH':
        return pad(hours, 2);
      case 'h':
        return String(hours % 12 || 12);
      case 'hh':
        return pad(hours % 12 || 12, 2);
      case 'a':
        return hours < 12 ? 'am' : 'pm';
      case 'A':
        return hours < 12 ? 'AM' : 'PM';
      case 'm':
        return String(minute);
      case 'mm':
        return pad(minute, 2);
      case 's':
        return String(second);
      case 'ss':
        return pad(second, 2);
      case 'SSS':
        return pad(millisecond, 3);
      case 'Z':
        return zone(date);
      default:
        return zone(date).replace(':', '');
    }
  });
}

export function isoDate(date: DateTime.Utc): string {
  const { year, month, day } = DateTime.toPartsUtc(date);
  return (year >= 1000 && year <= 9999 ? year : pad(year, 4)) + (month < 10 ? '-0' : '-') + month + (day < 10 ? '-0' : '-') + day;
}

interface Fields {
  year?: number;
  month?: number;
  day?: number;
  dayGiven?: boolean;
  hours?: number;
  minutes?: number;
  seconds?: number;
  milliseconds?: number;
  week?: number;
  offset?: number;
  afternoon?: boolean;
}

type Reader = (fields: Fields, input: string) => boolean;
type Step = string | { re: RegExp; read: Reader };

const RE_TOKENS =
  /(\[[^[]*\])|([-_:/.,()\s]+)|(A|a|Q|YYYY|YY?|ww?|MM?M?M?|Do|DD?|hh?|HH?|mm?|ss?|S{1,3}|z|ZZ?)/g;
const RE_LITERAL = /\[[^\]]+]/g;
const MATCH_1 = /\d/;
const MATCH_2 = /\d\d/;
const MATCH_3 = /\d{3}/;
const MATCH_4 = /\d{4}/;
const MATCH_1_TO_2 = /\d\d?/;
const MATCH_SIGNED = /[+-]?\d+/;
const MATCH_OFFSET = /[+-]\d\d:?(\d\d)?|Z/;
const MATCH_WORD = /\d*[^-_:/,()\s\d]+/;

function field(name: 'seconds' | 'minutes' | 'hours' | 'day' | 'week' | 'month' | 'year'): Reader {
  return (fields, input) => {
    fields[name] = +input;
    return true;
  };
}

const readOffset: Reader = (fields, input) => {
  if (input === 'Z') {
    fields.offset = 0;
    return true;
  }
  const parts = input.match(/([+-]|\d\d)/g) ?? [];
  const minutes = +(parts[1] ?? 0) * 60 + (+(parts[2] ?? 0) || 0);
  fields.offset = minutes === 0 ? 0 : parts[0] === '+' ? -minutes : minutes;
  return true;
};

function monthName(names: string[]): Reader {
  return (fields, input) => {
    const index = names.indexOf(input) + 1;
    if (index < 1) return false;
    fields.month = index % 12 || index;
    return true;
  };
}

const READERS = new Map<string, { re: RegExp; read: Reader }>([
  ['A', { re: MATCH_WORD, read: (f, input) => ((f.afternoon = input === 'PM'), true) }],
  ['a', { re: MATCH_WORD, read: (f, input) => ((f.afternoon = input === 'pm'), true) }],
  ['Q', { re: MATCH_1, read: (f, input) => ((f.month = (+input - 1) * 3 + 1), true) }],
  ['S', { re: MATCH_1, read: (f, input) => ((f.milliseconds = +input * 100), true) }],
  ['SS', { re: MATCH_2, read: (f, input) => ((f.milliseconds = +input * 10), true) }],
  ['SSS', { re: MATCH_3, read: (f, input) => ((f.milliseconds = +input), true) }],
  ['s', { re: MATCH_1_TO_2, read: field('seconds') }],
  ['ss', { re: MATCH_1_TO_2, read: field('seconds') }],
  ['m', { re: MATCH_1_TO_2, read: field('minutes') }],
  ['mm', { re: MATCH_1_TO_2, read: field('minutes') }],
  ['H', { re: MATCH_1_TO_2, read: field('hours') }],
  ['h', { re: MATCH_1_TO_2, read: field('hours') }],
  ['HH', { re: MATCH_1_TO_2, read: field('hours') }],
  ['hh', { re: MATCH_1_TO_2, read: field('hours') }],
  ['D', { re: MATCH_1_TO_2, read: field('day') }],
  ['DD', { re: MATCH_2, read: field('day') }],
  [
    'Do',
    {
      re: MATCH_WORD,
      read: (f, input) => {
        const digits = input.match(/\d+/);
        if (digits === null) return false;
        // dayjs keeps the digits as a string here, so even "0" counts as a day having been given.
        f.day = +digits[0];
        f.dayGiven = true;
        for (let i = 1; i <= 31; i++) if (ordinal(i) === input) f.day = i;
        return true;
      },
    },
  ],
  ['w', { re: MATCH_1_TO_2, read: field('week') }],
  ['ww', { re: MATCH_2, read: field('week') }],
  ['M', { re: MATCH_1_TO_2, read: field('month') }],
  ['MM', { re: MATCH_2, read: field('month') }],
  ['MMM', { re: MATCH_WORD, read: monthName(MONTHS.map((m) => m.slice(0, 3))) }],
  ['MMMM', { re: MATCH_WORD, read: monthName(MONTHS) }],
  ['Y', { re: MATCH_SIGNED, read: field('year') }],
  ['YY', { re: MATCH_2, read: (f, input) => ((f.year = +input + (+input > 68 ? 1900 : 2000)), true) }],
  ['YYYY', { re: MATCH_4, read: field('year') }],
  ['Z', { re: MATCH_OFFSET, read: readOffset }],
  ['ZZ', { re: MATCH_OFFSET, read: readOffset }],
]);

function compile(template: string): Step[] | null {
  // dayjs expands localized tokens through a locale table the English locale does not have, and fails.
  if (/[Ll]/.test(template.replace(RE_LITERAL, ''))) return null;
  const tokens = template.match(RE_TOKENS);
  if (tokens === null) return null;
  return tokens.map((token) => READERS.get(token) ?? token.replace(/^\[|\]$/g, ''));
}

function loose(input: string, template: string, now: DateTime.Utc): DateTime.Utc | undefined {
  if (template === 'x' || template === 'X') return dateAt((template === 'X' ? 1000 : 1) * Number(input));
  const steps = compile(template);
  if (steps === null) return undefined;
  const f: Fields = {};
  let rest = input;
  let start = 0;
  for (const step of steps) {
    if (typeof step === 'string') {
      start += step.length;
      continue;
    }
    const match = step.re.exec(rest.slice(start));
    if (match === null || !step.read(f, match[0])) return undefined;
    // dayjs drops the first occurrence of the matched text, wherever it is, and does not move `start`.
    rest = rest.replace(match[0], '');
  }
  if (f.afternoon !== undefined && f.hours !== undefined) {
    if (f.afternoon) {
      if (f.hours < 12) f.hours += 12;
    } else if (f.hours === 12) {
      f.hours = 0;
    }
  }
  // dayjs asks of a field only whether it is truthy, so a year, a month, a day or a week read as 0 is one left out.
  const noYear = f.year === undefined || f.year === 0;
  const noMonth = f.month === undefined || f.month === 0;
  const today = DateTime.toPartsUtc(now);
  const day = f.day !== undefined && (f.dayGiven === true || f.day !== 0) ? f.day : noYear && noMonth ? today.day : 1;
  const year = f.year || today.year;
  let month = 0;
  if (noYear || !noMonth) month = f.month !== undefined && f.month > 0 ? f.month - 1 : today.month - 1;
  const hours = f.hours || 0;
  const minutes = f.minutes || 0;
  const seconds = f.seconds || 0;
  const ms = f.milliseconds || 0;
  if (f.offset !== undefined) return dateAt(Date.UTC(year, month, day, hours, minutes, seconds, ms + f.offset * 60000));
  // Applying a week number needs a dayjs plugin Mermaid does not load.
  if (f.week !== undefined && f.week !== 0) return undefined;
  return dateAt(Date.UTC(year, month, day, hours, minutes, seconds, ms));
}

/**
 * A date read from text in dayjs's tokens as Mermaid reads a task's date, strictly, as `dayjs(input, format, true)`
 * does: text the format doesn't write back the same is no date. `now` gives the year, the month and the day the
 * format leaves out, and no time of day.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function parseStrict(input: string, template: string, now: DateTime.Utc): DateTime.Utc | undefined {
  const date = loose(input, template, now);
  return date !== undefined && format(date, template) === input ? date : undefined;
}
