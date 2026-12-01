/**
 * Time axis support, following d3-time and d3-time-format (English locale), which Mermaid uses: the `axisFormat`
 * specifiers, tick intervals with d3's `every` rule, and its choice of automatic ticks. Every date is in UTC. A
 * date is Effect's `DateTime.Utc`, and a date there is none of, past either end of JavaScript's time, is
 * `undefined`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/gantt/axis.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import { DateTime } from 'effect';
import { MONTHS, WEEKDAYS, dateAt } from './GanttDates.ts';


const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

export type TickUnit = 'millisecond' | 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

/** The day a week begins on, counted from Sunday as 0. */
type WeekStart = 0 | 1 | 2 | 3 | 4 | 5 | 6;

// A calendar's steps. `Found` is what a step gives: a date for Effect's own steps, and for a checked calendar a
// date or, where JavaScript has none, no date.
interface Calendar<Found = DateTime.Utc | undefined> {
  // The start of the unit a date is in.
  floor: (date: DateTime.Utc) => Found;
  // The date `step` units on.
  offset: (date: DateTime.Utc, step: number) => Found;
  // The value d3 tests against a step: a tick falls where it is a multiple of the step.
  field?: (date: DateTime.Utc) => number;
  // How many values `field` cycles through, which bounds how far apart filtered ticks can be.
  cycle: number;
  ms: number;
}

// Effect's steps check nothing: past either end of JavaScript's time they give a date whose time is NaN. A checked
// calendar gives no date there.
function checked(steps: Calendar<DateTime.Utc>): Calendar {
  const real = (date: DateTime.Utc): DateTime.Utc | undefined => (Number.isNaN(DateTime.toEpochMillis(date)) ? undefined : date);
  return { ...steps, floor: (date) => real(steps.floor(date)), offset: (date, step) => real(steps.offset(date, step)) };
}

// A date put through a step, and no date where there is none to put through it.
function through(date: DateTime.Utc | undefined, step: (date: DateTime.Utc) => DateTime.Utc | undefined): DateTime.Utc | undefined {
  return date === undefined ? undefined : step(date);
}

// The millisecond before a date.
function before(date: DateTime.Utc): DateTime.Utc | undefined {
  return dateAt(DateTime.toEpochMillis(date) - 1);
}

function weekCalendar(weekStartsOn: WeekStart): Calendar {
  return checked({
    floor: (date) => DateTime.startOf(date, 'week', { weekStartsOn }),
    offset: (date, step) => DateTime.add(date, { weeks: step }),
    cycle: Infinity,
    ms: WEEK,
  });
}

const CALENDARS: Record<Exclude<TickUnit, 'week'>, Calendar> = {
  millisecond: checked({ floor: (date) => date, offset: (date, step) => DateTime.add(date, { milliseconds: step }), cycle: Infinity, ms: 1 }),
  second: checked({
    floor: (date) => DateTime.startOf(date, 'second'),
    offset: (date, step) => DateTime.add(date, { seconds: step }),
    field: (date) => DateTime.getPartUtc(date, 'second'),
    cycle: 60,
    ms: SECOND,
  }),
  minute: checked({
    floor: (date) => DateTime.startOf(date, 'minute'),
    offset: (date, step) => DateTime.add(date, { minutes: step }),
    field: (date) => DateTime.getPartUtc(date, 'minute'),
    cycle: 60,
    ms: MINUTE,
  }),
  hour: checked({
    floor: (date) => DateTime.startOf(date, 'hour'),
    offset: (date, step) => DateTime.add(date, { hours: step }),
    field: (date) => DateTime.getPartUtc(date, 'hour'),
    cycle: 24,
    ms: HOUR,
  }),
  day: checked({
    floor: (date) => DateTime.startOf(date, 'day'),
    offset: (date, step) => DateTime.add(date, { days: step }),
    field: (date) => DateTime.getPartUtc(date, 'day') - 1,
    cycle: 31,
    ms: DAY,
  }),
  // A month on is the same day of the month after, as JavaScript sets it. Effect's own step of a month goes by the
  // month's last day, which the last month of JavaScript's time does not have.
  month: checked({
    floor: (date) => DateTime.startOf(date, 'month'),
    offset: (date, step) => DateTime.setPartsUtc(date, { month: DateTime.getPartUtc(date, 'month') + step }),
    field: (date) => DateTime.getPartUtc(date, 'month') - 1,
    cycle: 12,
    ms: MONTH,
  }),
  year: checked({
    floor: (date) => DateTime.startOf(date, 'year'),
    offset: (date, step) => DateTime.add(date, { years: step }),
    cycle: Infinity,
    ms: YEAR,
  }),
};

// The units from one start of a unit to another, and NaN where one of them is no date. The number is whole, since
// every date here is in UTC.
function span(start: DateTime.Utc | undefined, end: DateTime.Utc | undefined, unit: number): number {
  return start === undefined || end === undefined ? NaN : (DateTime.toEpochMillis(end) - DateTime.toEpochMillis(start)) / unit;
}

function mod(a: number, b: number): number {
  return ((a % b) + b) % b;
}

// The interval d3's `unit.every(step)` gives.
function every(unit: TickUnit, step: number, weekStart: WeekStart): Calendar {
  const base = unit === 'week' ? weekCalendar(weekStart) : CALENDARS[unit];
  if (step <= 1) return base;
  if (unit === 'millisecond') {
    return { ...base, floor: (date) => dateAt(Math.floor(DateTime.toEpochMillis(date) / step) * step), offset: (date, n) => base.offset(date, n * step) };
  }
  if (unit === 'year') {
    return {
      ...base,
      floor: (date) => base.floor(DateTime.setPartsUtc(date, { year: Math.floor(DateTime.getPartUtc(date, 'year') / step) * step })),
      offset: (date, n) => base.offset(date, n * step),
    };
  }
  if (unit === 'week') {
    const epoch = base.floor(DateTime.makeUnsafe(0));
    return {
      ...base,
      floor: (date) => through(base.floor(date), (week) => base.offset(week, -mod(span(epoch, week, WEEK), step))),
      offset: (date, n) => base.offset(date, n * step),
    };
  }
  const field = base.field;
  if (field === undefined) return base;
  const test = (date: DateTime.Utc): boolean => field(date) % step === 0;
  return {
    ...base,
    floor(date) {
      // The search back stops where JavaScript's time begins, with no date.
      let found = base.floor(date);
      while (found !== undefined && !test(found)) found = through(before(found), base.floor);
      return found;
    },
    offset(date, n) {
      let found: DateTime.Utc | undefined = date;
      for (let i = 0; i < n && found !== undefined; i++) {
        do found = base.offset(found, 1);
        while (found !== undefined && !test(found));
      }
      return found;
    },
  };
}

// Ticks from start to stop inclusive, or undefined when there would be more than `limit`.
function range(calendar: Calendar, start: number, stop: number, limit: number): number[] | undefined {
  // The first tick is the start of the unit after the one that holds the moment before `start`. A step on from
  // the start of a unit is the start of the next, since every date here is in UTC.
  let tick = through(through(dateAt(start - 1), calendar.floor), (unit) => calendar.offset(unit, 1));
  const out: number[] = [];
  while (tick !== undefined && DateTime.toEpochMillis(tick) <= stop) {
    if (out.length >= limit) return undefined;
    out.push(DateTime.toEpochMillis(tick));
    tick = calendar.offset(tick, 1);
  }
  return out;
}

function tickStep(start: number, stop: number, count: number): number {
  const step = (stop - start) / Math.max(0, count);
  const power = Math.floor(Math.log10(step));
  const error = step / Math.pow(10, power);
  const factor = error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.SQRT2 ? 2 : 1;
  return Math.pow(10, power) * factor;
}

const AUTO: [TickUnit, number, number][] = [
  ['second', 1, SECOND],
  ['second', 5, 5 * SECOND],
  ['second', 15, 15 * SECOND],
  ['second', 30, 30 * SECOND],
  ['minute', 1, MINUTE],
  ['minute', 5, 5 * MINUTE],
  ['minute', 15, 15 * MINUTE],
  ['minute', 30, 30 * MINUTE],
  ['hour', 1, HOUR],
  ['hour', 3, 3 * HOUR],
  ['hour', 6, 6 * HOUR],
  ['hour', 12, 12 * HOUR],
  ['day', 1, DAY],
  ['day', 2, 2 * DAY],
  ['week', 1, WEEK],
  ['month', 1, MONTH],
  ['month', 3, 3 * MONTH],
  ['year', 1, YEAR],
];

/**
 * About `count` ticks from one time through another, each at a round time, as d3's time scale chooses them for the axis.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function autoTicks(start: number, stop: number, count: number): number[] {
  const target = (stop - start) / count;
  let i = 0;
  while (i < AUTO.length && (AUTO[i]?.[2] ?? Infinity) <= target) i++;
  let calendar: Calendar;
  if (i === AUTO.length) {
    calendar = every('year', Math.max(1, tickStep(start / YEAR, stop / YEAR, count)), 0);
  } else if (i === 0) {
    calendar = every('millisecond', Math.max(tickStep(start, stop, count), 1), 0);
  } else {
    const before = AUTO[i - 1];
    const after = AUTO[i];
    if (before === undefined || after === undefined) return [];
    const [unit, step] = target / before[2] < after[2] / target ? before : after;
    calendar = every(unit, step, 0);
  }
  return range(calendar, start, stop, 4 * count + 8) ?? [];
}

const RE_INTERVAL = /^([1-9]\d*)(millisecond|second|minute|hour|day|week|month)$/;
const INTERVAL_UNITS: Readonly<Record<string, TickUnit>> = {
  millisecond: 'millisecond',
  second: 'second',
  minute: 'minute',
  hour: 'hour',
  day: 'day',
  week: 'week',
  month: 'month',
};
// The day a week begins on for each name a chart's `weekday` setting can have.
const WEEK_STARTS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 } satisfies Record<string, WeekStart>;

/**
 * The ticks a `tickInterval` such as `1week` gives from one time through another, a week's from the chart's
 * `weekday`, or nothing for text that is no interval or one that gives more ticks than `limit`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function intervalTicks(
  interval: string,
  weekday: keyof typeof WEEK_STARTS,
  start: number,
  stop: number,
  limit: number
): number[] | undefined {
  const m = RE_INTERVAL.exec(interval);
  if (m === null) return undefined;
  const step = parseInt(m[1] ?? '', 10);
  const unit = INTERVAL_UNITS[m[2] ?? ''];
  if (unit === undefined) return undefined;
  const calendar = every(unit, step, WEEK_STARTS[weekday]);
  if ((stop - start) / (Math.min(step, calendar.cycle) * calendar.ms) > limit) return undefined;
  return range(calendar, start, stop, limit);
}

const at = (list: ReadonlyArray<string>, index: number): string => list[index] ?? ''

function pad(value: number, fill: string, width: number): string {
  const sign = value < 0 ? '-' : '';
  const digits = String(Math.abs(value));
  return sign + (digits.length < width ? fill.repeat(width - digits.length) + digits : digits);
}

// A field of a date, and NaN for a date there is none of.
function part(date: DateTime.Utc | undefined, name: 'year' | 'weekDay'): number {
  return date === undefined ? NaN : DateTime.getPartUtc(date, name);
}

// Weeks since the last `weekStart` day before the year began, which is d3's %U and %W.
function weekOfYear(date: DateTime.Utc, weekStart: WeekStart): number {
  const week = weekCalendar(weekStart);
  const yearBefore = through(CALENDARS.year.floor(date), before);
  return span(through(yearBefore, week.floor), week.floor(date), WEEK);
}

// The Thursday that decides which ISO week and ISO year a date belongs to.
function isoThursday(date: DateTime.Utc): DateTime.Utc | undefined {
  const thursday = weekCalendar(4);
  const day = DateTime.getPartUtc(date, 'weekDay');
  if (day >= 4 || day === 0) return thursday.floor(date);
  return through(thursday.floor(date), (week) => thursday.offset(week, 1));
}

const PADS = new Map([
  ['-', ''],
  ['_', ' '],
  ['0', '0'],
]);

/**
 * A date written in d3's specifiers, such as `%Y-%m-%d`, as Mermaid writes the axis's ticks in the chart's `axisFormat`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function timeFormat(specifier: string, date: DateTime.Utc): string {
  let out = '';
  let from = 0;
  const n = specifier.length;
  for (let i = 0; i < n; i++) {
    if (specifier.charCodeAt(i) !== 37) continue;
    out += specifier.slice(from, i);
    let c = specifier.charAt(++i);
    let fill = PADS.get(c);
    if (fill !== undefined) c = specifier.charAt(++i);
    else fill = c === 'e' ? ' ' : '0';
    out += directive(c, date, fill);
    from = i + 1;
  }
  return out + specifier.slice(from);
}

function directive(c: string, date: DateTime.Utc, p: string): string {
  const { year, month, day, weekDay, hour, minute, second, millisecond } = DateTime.toPartsUtc(date);
  const time = DateTime.toEpochMillis(date);
  switch (c) {
    case 'a':
      return at(WEEKDAYS, weekDay).slice(0, 3);
    case 'A':
      return at(WEEKDAYS, weekDay);
    case 'b':
      return at(MONTHS, month - 1).slice(0, 3);
    case 'B':
      return at(MONTHS, month - 1);
    case 'c':
      return timeFormat('%x, %X', date);
    case 'd':
    case 'e':
      return pad(day, p, 2);
    case 'f':
      return pad(millisecond, p, 3) + '000';
    case 'g':
      return pad(part(isoThursday(date), 'year') % 100, p, 2);
    case 'G':
      return pad(part(isoThursday(date), 'year') % 10000, p, 4);
    case 'H':
      return pad(hour, p, 2);
    case 'I':
      return pad(hour % 12 || 12, p, 2);
    case 'j':
      return pad(1 + span(CALENDARS.year.floor(date), CALENDARS.day.floor(date), DAY), p, 3);
    case 'L':
      return pad(millisecond, p, 3);
    case 'm':
      return pad(month, p, 2);
    case 'M':
      return pad(minute, p, 2);
    case 'p':
      return hour >= 12 ? 'PM' : 'AM';
    case 'q':
      return String(1 + Math.floor((month - 1) / 3));
    case 'Q':
      return String(time);
    case 's':
      return String(Math.floor(time / 1000));
    case 'S':
      return pad(second, p, 2);
    case 'u':
      return String(weekDay || 7);
    case 'U':
      return pad(weekOfYear(date, 0), p, 2);
    case 'V': {
      const thursday = isoThursday(date);
      const yearStart = through(thursday, CALENDARS.year.floor);
      const first = through(yearStart, weekCalendar(4).floor);
      return pad(span(first, thursday, WEEK) + (part(yearStart, 'weekDay') === 4 ? 1 : 0), p, 2);
    }
    case 'w':
      return String(weekDay);
    case 'W':
      return pad(weekOfYear(date, 1), p, 2);
    case 'x':
      return timeFormat('%-m/%-d/%Y', date);
    case 'X':
      return timeFormat('%-I:%M:%S %p', date);
    case 'y':
      return pad(year % 100, p, 2);
    case 'Y':
      return pad(year % 10000, p, 4);
    case 'Z': {
      return '+0000';
    }
    case '%':
      return '%';
    default:
      return c;
  }
}
