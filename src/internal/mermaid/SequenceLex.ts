/**
 * The words of a sequence diagram's text, as Mermaid's lexer cuts them: a list of tokens with their text and
 * where each starts. Unlike Mermaid's own, it reads the text once, with no regular expressions.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/sequence/lexer.ts, tokens.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { isDigit, isSpace, isWord } from "./Chars.ts"

/** The kinds of token, numbered. */
export const T = {
  "END": 0,
  "ERROR": 1,
  "INVALID": 2,
  "NEWLINE": 3,
  "SD": 4,
  "create": 5,
  "box": 6,
  "restOfLine": 7,
  "end": 8,
  "autonumber": 9,
  "NUM": 10,
  "off": 11,
  "activate": 12,
  "deactivate": 13,
  "title": 14,
  "legacy_title": 15,
  "acc_title": 16,
  "acc_title_value": 17,
  "acc_descr": 18,
  "acc_descr_value": 19,
  "acc_descr_multiline_value": 20,
  "loop": 21,
  "rect": 22,
  "opt": 23,
  "alt": 24,
  "par": 25,
  "par_over": 26,
  "critical": 27,
  "break": 28,
  "option": 29,
  "and": 30,
  "else": 31,
  "participant": 32,
  "AS": 33,
  "participant_actor": 34,
  "destroy": 35,
  "note": 36,
  "over": 37,
  "links": 38,
  "link": 39,
  "properties": 40,
  "details": 41,
  "COMMA": 42,
  "left_of": 43,
  "right_of": 44,
  "PLUS": 45,
  "MINUS": 46,
  "CENTRAL": 47,
  "ACTOR": 48,
  "CONFIG_START": 49,
  "CONFIG_CONTENT": 50,
  "CONFIG_END": 51,
  "TXT": 52,
  "SOLID_OPEN_ARROW": 53,
  "DOTTED_OPEN_ARROW": 54,
  "SOLID_ARROW": 55,
  "BIDIRECTIONAL_SOLID_ARROW": 56,
  "DOTTED_ARROW": 57,
  "BIDIRECTIONAL_DOTTED_ARROW": 58,
  "SOLID_CROSS": 59,
  "DOTTED_CROSS": 60,
  "SOLID_POINT": 61,
  "DOTTED_POINT": 62,
  "SOLID_ARROW_TOP": 63,
  "SOLID_ARROW_BOTTOM": 64,
  "STICK_ARROW_TOP": 65,
  "STICK_ARROW_BOTTOM": 66,
  "SOLID_ARROW_TOP_DOTTED": 67,
  "SOLID_ARROW_BOTTOM_DOTTED": 68,
  "STICK_ARROW_TOP_DOTTED": 69,
  "STICK_ARROW_BOTTOM_DOTTED": 70,
  "SOLID_ARROW_TOP_REVERSE": 71,
  "SOLID_ARROW_BOTTOM_REVERSE": 72,
  "STICK_ARROW_TOP_REVERSE": 73,
  "STICK_ARROW_BOTTOM_REVERSE": 74,
  "SOLID_ARROW_TOP_REVERSE_DOTTED": 75,
  "SOLID_ARROW_BOTTOM_REVERSE_DOTTED": 76,
  "STICK_ARROW_TOP_REVERSE_DOTTED": 77,
  "STICK_ARROW_BOTTOM_REVERSE_DOTTED": 78
} as const


export interface Tokens {
  types: number[];
  texts: string[];
  starts: number[];
}

const S = {
  INITIAL: 0,
  ID: 1,
  ALIAS: 2,
  LINE: 3,
  CONFIG: 4,
  acc_title: 5,
  acc_descr: 6,
  acc_descr_multiline: 7
} as const

const C = {
  ActorStart: 1,
  ActorRest: 2,
  Id: 4,
  IdWide: 8,
  Line: 16,
  Menu: 32
} as const

// Character classes of Mermaid's lexer rules, for ASCII. Other characters are tested by isSpace.
const CLASS = new Uint8Array(128);
for (let c = 0; c < 128; c++) {
  const ch = String.fromCharCode(c);
  const ws = c === 32 || (c >= 9 && c <= 13);
  let bits = 0;
  if (!'/\\+()<->:\n,;'.includes(ch)) bits |= C.ActorStart;
  if (!'+<->:\n,;'.includes(ch)) bits |= C.ActorRest;
  if (!'<>:\n,;@'.includes(ch)) bits |= C.IdWide | (ws ? 0 : C.Id);
  if (!'#\n;'.includes(ch)) bits |= C.Line;
  if (!'/\\+()<>:\n,;-'.includes(ch) && !ws) bits |= C.Menu;
  CLASS[c] = bits;
}

class SeqLexer {
  private readonly n: number;
  private readonly types: number[] = [];
  private readonly texts: string[] = [];
  private readonly starts: number[] = [];
  private readonly stack: number[] = [];
  private state: number = S.INITIAL;
  private p = 0;
  private nextNl = -1;

  constructor(private readonly src: string) {
    this.n = src.length;
  }

  private emit(type: number, s: number, e: number): void {
    this.types.push(type);
    this.texts.push(this.src.slice(s, e));
    this.starts.push(s);
    this.p = e;
  }

  private emitText(type: number, s: number, e: number, text: string): void {
    this.types.push(type);
    this.texts.push(text);
    this.starts.push(s);
    this.p = e;
  }

  private push(s: number): void {
    this.stack.push(this.state);
    this.state = s;
  }

  private pop(): void {
    const prev = this.stack.pop();
    if (prev !== undefined) this.state = prev;
  }

  private eol(q: number): number {
    if (this.nextNl < q) {
      this.nextNl = this.src.indexOf('\n', q);
      if (this.nextNl === -1) this.nextNl = this.n;
    }
    return this.nextNl;
  }

  private has(q: number, bit: number): boolean {
    const c = this.src.charCodeAt(q);
    if (c < 128) return ((CLASS[c] ?? 0) & bit) !== 0;
    return bit === C.Id || bit === C.Menu ? !isSpace(c) : true;
  }

  // Matches a lowercase literal without regard to the case of the source.
  private ci(q: number, word: string): boolean {
    const { src } = this;
    for (let k = 0; k < word.length; k++) {
      const w = word.charCodeAt(k);
      const c = src.charCodeAt(q + k);
      if (w >= 97 && w <= 122 ? (c | 32) !== w : c !== w) return false;
    }
    return true;
  }

  private word(lit: string): boolean {
    return this.ci(this.p, lit) && !isWord(this.src.charCodeAt(this.p + lit.length));
  }

  private skipWs(q: number): number {
    const { src, n } = this;
    while (q < n && isSpace(src.charCodeAt(q))) q++;
    return q;
  }

  private skipSameLine(): boolean {
    const { src, n, p } = this;
    let q = p;
    while (q < n) {
      const c = src.charCodeAt(q);
      if (c === 10 || !isSpace(c)) break;
      q++;
    }
    if (q === p) return false;
    this.p = q;
    return true;
  }

  private lineRun(q: number): number {
    while (q < this.n && this.has(q, C.Line)) q++;
    return q;
  }

  private begin(type: number, len: number, next: number): void {
    this.emit(type, this.p, this.p + len);
    this.push(next);
  }

  private keyword(lit: string, type: number, next = -1): boolean {
    if (!this.word(lit)) return false;
    this.emit(type, this.p, this.p + lit.length);
    if (next >= 0) this.push(next);
    return true;
  }

  // The actor menu keywords count only when spaces and the start of a name follow.
  private menu(lit: string, type: number): boolean {
    const { src, n, p } = this;
    if (!this.ci(p, lit)) return false;
    let q = p + lit.length;
    let c = src.charCodeAt(q);
    if (c !== 32 && c !== 9) return false;
    while (c === 32 || c === 9) c = src.charCodeAt(++q);
    if (q >= n || !this.has(q, C.Menu)) return false;
    this.emit(type, p, p + lit.length);
    return true;
  }

  private arrowAhead(q: number): boolean {
    const { src } = this;
    const c = src.charCodeAt(q);
    const d = src.charCodeAt(q + 1);
    if (c === 45) {
      if (d === 120 || d === 88 || d === 41 || d === 92 || d === 47 || d === 45) return true;
      const e = src.charCodeAt(q + 2);
      return d === 124 && (e === 92 || e === 47);
    }
    if (c === 47 || c === 92) return (d === 124 || d === c) && src.charCodeAt(q + 2) === 45;
    return c === 40 && d === 41;
  }

  private actor(): void {
    const { src, n, p } = this;
    let q = p + 1;
    while (q < n && this.has(q, C.ActorStart)) q++;
    while (q < n && !this.arrowAhead(q)) {
      let r = q;
      while (src.charCodeAt(r) === 45) r++;
      if (r >= n || !this.has(r, C.ActorRest)) break;
      r++;
      while (r < n && this.has(r, C.ActorRest)) r++;
      q = r;
    }
    this.emitText(T.ACTOR, p, q, src.slice(p, q).trim());
  }

  private number(): boolean {
    const { src, p } = this;
    let q = p;
    while (isDigit(src.charCodeAt(q))) q++;
    const whole = q > p;
    if (src.charCodeAt(q) === 46 && isDigit(src.charCodeAt(q + 1))) {
      const r = isDigit(src.charCodeAt(q + 2)) ? q + 3 : q + 2;
      const after = src.charCodeAt(r);
      if (after === 32 || after === 10) {
        this.emit(T.NUM, p, r);
        return true;
      }
    }
    const after = src.charCodeAt(q);
    if (whole && (after === 32 || after === 10)) {
      this.emit(T.NUM, p, q);
      return true;
    }
    return false;
  }

  private dash(): void {
    const { src, p } = this;
    const d = src.charCodeAt(p + 1);
    const e = src.charCodeAt(p + 2);
    if (d === 62) this.emit(e === 62 ? T.SOLID_ARROW : T.SOLID_OPEN_ARROW, p, p + (e === 62 ? 3 : 2));
    else if (d === 120 || d === 88) this.emit(T.SOLID_CROSS, p, p + 2);
    else if (d === 41) this.emit(T.SOLID_POINT, p, p + 2);
    else if (d === 124 && e === 92) this.emit(T.SOLID_ARROW_TOP, p, p + 3);
    else if (d === 124 && e === 47) this.emit(T.SOLID_ARROW_BOTTOM, p, p + 3);
    else if (d === 92 && e === 92) this.emit(T.STICK_ARROW_TOP, p, p + 3);
    else if (d === 47 && e === 47) this.emit(T.STICK_ARROW_BOTTOM, p, p + 3);
    else if (d === 45) {
      const f = src.charCodeAt(p + 3);
      if (e === 62) this.emit(f === 62 ? T.DOTTED_ARROW : T.DOTTED_OPEN_ARROW, p, p + (f === 62 ? 4 : 3));
      else if (e === 120 || e === 88) this.emit(T.DOTTED_CROSS, p, p + 3);
      else if (e === 41) this.emit(T.DOTTED_POINT, p, p + 3);
      else if (e === 124 && f === 92) this.emit(T.SOLID_ARROW_TOP_DOTTED, p, p + 4);
      else if (e === 124 && f === 47) this.emit(T.SOLID_ARROW_BOTTOM_DOTTED, p, p + 4);
      else if (e === 92 && f === 92) this.emit(T.STICK_ARROW_TOP_DOTTED, p, p + 4);
      else if (e === 47 && f === 47) this.emit(T.STICK_ARROW_BOTTOM_DOTTED, p, p + 4);
      else this.emit(T.MINUS, p, p + 1);
    } else this.emit(T.MINUS, p, p + 1);
  }

  private reverse(c: number): boolean {
    const { src, p } = this;
    const d = src.charCodeAt(p + 1);
    if ((d !== 124 && d !== c) || src.charCodeAt(p + 2) !== 45) return false;
    const dotted = src.charCodeAt(p + 3) === 45;
    const top = c === 47;
    let type: number;
    if (d === 124) {
      if (dotted) type = top ? T.SOLID_ARROW_TOP_REVERSE_DOTTED : T.SOLID_ARROW_BOTTOM_REVERSE_DOTTED;
      else type = top ? T.SOLID_ARROW_TOP_REVERSE : T.SOLID_ARROW_BOTTOM_REVERSE;
    } else if (dotted) type = top ? T.STICK_ARROW_TOP_REVERSE_DOTTED : T.STICK_ARROW_BOTTOM_REVERSE_DOTTED;
    else type = top ? T.STICK_ARROW_TOP_REVERSE : T.STICK_ARROW_BOTTOM_REVERSE;
    this.emit(type, p, p + (dotted ? 4 : 3));
    return true;
  }

  private title(): boolean {
    const { src, n, p } = this;
    if (!this.ci(p, 'title')) return false;
    let q = p + 5;
    const legacy = src.charCodeAt(q) === 58;
    if (legacy) q++;
    let e = q;
    while (e < n && src.charCodeAt(e) !== 10 && isSpace(src.charCodeAt(e))) e++;
    if (e === n || src.charCodeAt(e) === 10) {
      this.p = e;
      return true;
    }
    const sep = src.charCodeAt(q);
    if (!isSpace(sep) || sep === 13 || !this.has(q + 1, C.Line)) return false;
    this.emit(legacy ? T.legacy_title : T.title, p, this.lineRun(q + 1));
    return true;
  }

  private acc(): boolean {
    const { src, p } = this;
    const descr = this.ci(p, 'accdescr');
    if (!descr && !this.ci(p, 'acctitle')) return false;
    const q = this.skipWs(p + 8);
    const c = src.charCodeAt(q);
    if (c === 58) {
      this.emit(descr ? T.acc_descr : T.acc_title, p, this.skipWs(q + 1));
      this.push(descr ? S.acc_descr : S.acc_title);
      return true;
    }
    if (descr && c === 123) {
      this.p = this.skipWs(q + 1);
      this.push(S.acc_descr_multiline);
      return true;
    }
    return false;
  }

  private keywords(c: number): boolean {
    switch (c | 32) {
      case 97:
        return (
          this.keyword('actor', T.participant_actor, S.ID) ||
          this.keyword('alt', T.alt, S.LINE) ||
          this.keyword('and', T.and, S.LINE) ||
          this.keyword('activate', T.activate, S.ID) ||
          this.acc() ||
          this.keyword('autonumber', T.autonumber)
        );
      case 98:
        return this.keyword('box', T.box, S.LINE) || this.keyword('break', T.break, S.LINE);
      case 99:
        return this.keyword('create', T.create) || this.keyword('critical', T.critical, S.LINE);
      case 100:
        return (
          this.keyword('destroy', T.destroy, S.ID) || this.menu('details', T.details) || this.keyword('deactivate', T.deactivate, S.ID)
        );
      case 101:
        return this.keyword('else', T.else, S.LINE) || this.keyword('end', T.end);
      case 108:
        return (
          this.keyword('loop', T.loop, S.LINE) || this.keyword('left of', T.left_of) || this.menu('links', T.links) || this.menu('link', T.link)
        );
      case 110:
        return this.keyword('note', T.note);
      case 111:
        return (
          this.keyword('opt', T.opt, S.LINE) || this.keyword('option', T.option, S.LINE) || this.keyword('over', T.over) || this.keyword('off', T.off)
        );
      case 112:
        return (
          this.keyword('participant', T.participant, S.ID) ||
          this.keyword('par', T.par, S.LINE) ||
          this.keyword('par_over', T.par_over, S.LINE) ||
          this.menu('properties', T.properties)
        );
      case 114:
        return this.keyword('rect', T.rect, S.LINE) || this.keyword('right of', T.right_of);
      case 115:
        return this.keyword('sequencediagram', T.SD);
      case 116:
        return this.title();
      default:
        return false;
    }
  }

  private initial(): void {
    const { src, p } = this;
    const c = src.charCodeAt(p);
    if (c === 10) {
      let q = p + 1;
      while (src.charCodeAt(q) === 10) q++;
      this.emit(T.NEWLINE, p, q);
      return;
    }
    if (isSpace(c)) {
      this.p = this.skipWs(p + 1);
      return;
    }
    if (c === 35 || (c === 37 && src.charCodeAt(p + 1) !== 123)) {
      this.p = this.eol(p);
      return;
    }
    if ((isDigit(c) || c === 46) && this.number()) return;
    if (c < 128 && (c | 32) >= 97 && (c | 32) <= 122 && this.keywords(c)) return;
    if (c === 44) this.emit(T.COMMA, p, p + 1);
    else if (c === 59) this.emit(T.NEWLINE, p, p + 1);
    else if (this.has(p, C.ActorStart)) this.actor();
    else if (c === 45) this.dash();
    else if (c === 60 && src.startsWith('<<->>', p)) this.emit(T.BIDIRECTIONAL_SOLID_ARROW, p, p + 5);
    else if (c === 60 && src.startsWith('<<-->>', p)) this.emit(T.BIDIRECTIONAL_DOTTED_ARROW, p, p + 6);
    else if ((c === 47 || c === 92) && this.reverse(c)) return;
    else if (c === 58) this.emit(T.TXT, p, this.lineRun(p + 1));
    else if (c === 43) this.emit(T.PLUS, p, p + 1);
    else if (c === 40 && src.charCodeAt(p + 1) === 41) this.emit(T.CENTRAL, p, p + 2);
    else this.emit(T.INVALID, p, p + 1);
  }

  // A participant name, up to an alias, a config object, or the end of the statement.
  private id(): boolean {
    if (this.skipSameLine()) return true;
    const { src, n, p } = this;
    const c = src.charCodeAt(p);
    if (c === 35) {
      this.p = this.eol(p);
      return true;
    }
    if (c === 64 && src.charCodeAt(p + 1) === 123) {
      this.begin(T.CONFIG_START, 2, S.CONFIG);
      return true;
    }
    let a = p;
    while (a < n && this.has(a, C.Id)) a++;
    if (a > p) {
      const w = this.skipWs(a);
      if (src.charCodeAt(w) === 64 && src.charCodeAt(w + 1) === 123) {
        this.emit(T.ACTOR, p, a);
        return true;
      }
      if (w > a && this.ci(w, 'as') && isSpace(src.charCodeAt(w + 2))) {
        this.emit(T.ACTOR, p, a);
        this.push(S.ALIAS);
        return true;
      }
    }
    let b = a;
    while (b < n && this.has(b, C.IdWide)) b++;
    if (b > p) {
      const end = src.charCodeAt(b);
      // Before any other delimiter the name must be followed by a comment, so it ends at the last one.
      let cut = b;
      if (b < n && end !== 10 && end !== 59) {
        cut--;
        while (cut > p && src.charCodeAt(cut) !== 35) cut--;
      }
      if (cut > p) {
        this.emitText(T.ACTOR, p, cut, src.slice(p, cut).trim());
        this.pop();
        return true;
      }
    }
    if (src.charCodeAt(b) === 60) {
      this.emit(T.INVALID, p, this.eol(p));
      this.pop();
      return true;
    }
    if (c !== 10) {
      const e = this.eol(p);
      this.emitText(T.INVALID, p, e, src.slice(p, e).trim());
      this.pop();
      return true;
    }
    return false;
  }

  private step(): boolean {
    const { src, n, p } = this;
    switch (this.state) {
      case S.INITIAL:
        this.initial();
        return true;
      case S.ID:
        return this.id();
      case S.ALIAS:
        if (this.skipSameLine()) return true;
        if (src.charCodeAt(p) === 35) {
          this.p = this.eol(p);
          return true;
        }
        this.pop();
        this.pop();
        if (this.word('as')) this.begin(T.AS, 2, S.LINE);
        else this.emit(T.NEWLINE, p, p);
        return true;
      case S.LINE:
        if (this.skipSameLine()) return true;
        if (src.charCodeAt(p) === 35) {
          this.p = this.eol(p);
          return true;
        }
        this.emit(T.restOfLine, p, this.lineRun(p));
        this.pop();
        return true;
      case S.CONFIG:
        if (src.charCodeAt(p) !== 125) {
          let q = src.indexOf('}', p);
          if (q === -1) q = n;
          this.emit(T.CONFIG_CONTENT, p, q);
          return true;
        } else {
          const w = this.skipWs(p + 1);
          const alias = w > p + 1 && this.ci(w, 'as') && isSpace(src.charCodeAt(w + 2));
          this.emit(T.CONFIG_END, p, p + 1);
          this.pop();
          if (alias) this.push(S.ALIAS);
          else this.pop();
          return true;
        }
      case S.acc_title:
      case S.acc_descr:
        this.emit(this.state === S.acc_title ? T.acc_title_value : T.acc_descr_value, p, this.eol(p));
        this.pop();
        return true;
      default:
        if (src.charCodeAt(p) === 125) {
          this.p++;
          this.pop();
        } else {
          let q = src.indexOf('}', p);
          if (q === -1) q = n;
          this.emit(T.acc_descr_multiline_value, p, q);
        }
        return true;
    }
  }

  run(): Tokens {
    const { n } = this;
    while (this.p < n) {
      if (!this.step()) {
        this.types.push(T.ERROR);
        this.texts.push('');
        this.starts.push(this.p);
        return { types: this.types, texts: this.texts, starts: this.starts };
      }
    }
    // Mermaid's lexer tries its rules once more on the empty remainder before reporting the end.
    if (this.state === S.INITIAL || this.state === S.ALIAS) this.emit(T.NEWLINE, n, n);
    else if (this.state === S.LINE) this.emit(T.restOfLine, n, n);
    else if (this.state === S.acc_title) this.emit(T.acc_title_value, n, n);
    else if (this.state === S.acc_descr) this.emit(T.acc_descr_value, n, n);
    else if (this.state === S.acc_descr_multiline) this.emit(T.acc_descr_multiline_value, n, n);
    this.types.push(T.END);
    this.texts.push('');
    this.starts.push(n);
    return { types: this.types, texts: this.texts, starts: this.starts };
  }
}

export function tokenize(src: string): Tokens {
  return new SeqLexer(src).run();
}
