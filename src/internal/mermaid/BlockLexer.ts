/**
 * The tokens of a block diagram's text and the lexer that reads them, state by state as Pele's does, so that
 * the two read the same texts.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/block/lexer.ts, tokens.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { isSpace, isWord } from "./Chars.ts"

export const T = {
  END: 0,
  ERROR: 1,
  KEY: 2,
  ID_BLOCK: 3,
  COLUMNS: 4,
  MD_STR: 5,
  STR: 6,
  SPACE_BLOCK: 7,
  DEFAULT: 8,
  LINKSTYLE: 9,
  INTERPOLATE: 10,
  CLASSDEF: 11,
  DEFAULT_CLASSDEF_ID: 12,
  CLASSDEF_ID: 13,
  CLASSDEF_STYLEOPTS: 14,
  CLASS: 15,
  CLASSENTITY_IDS: 16,
  STYLECLASS: 17,
  STYLE: 18,
  STYLE_ENTITY_IDS: 19,
  STYLE_DEFINITION_DATA: 20,
  acc_title: 21,
  acc_title_value: 22,
  acc_descr: 23,
  acc_descr_value: 24,
  acc_descr_multiline_value: 25,
  end: 26,
  NODE_DSTART: 27,
  NODE_DEND: 28,
  BLOCK_ARROW_START: 29,
  BLOCK_ARROW_END: 30,
  DIR: 31,
  NODE_ID: 32,
  LINK: 33,
  START_LINK: 34,
  LINK_LABEL: 35,
  SIZE: 36,
  EOF: 37,
} as const

/** What each token is called in the grammar, by its number. */
export const TOKEN_NAMES: ReadonlyArray<string> = ['$end', 'INVALID', 'BLOCK_DIAGRAM_KEY', 'id-block', 'COLUMNS', 'MD_STR', 'STR', 'SPACE_BLOCK', 'DEFAULT', 'LINKSTYLE', 'INTERPOLATE', 'classDef', 'DEFAULT_CLASSDEF_ID', 'CLASSDEF_ID', 'CLASSDEF_STYLEOPTS', 'class', 'CLASSENTITY_IDS', 'STYLECLASS', 'style', 'STYLE_ENTITY_IDS', 'STYLE_DEFINITION_DATA', 'acc_title', 'acc_title_value', 'acc_descr', 'acc_descr_value', 'acc_descr_multiline_value', 'end', 'NODE_DSTART', 'NODE_DEND', 'BLOCK_ARROW_START', 'BLOCK_ARROW_END', 'DIR', 'NODE_ID', 'LINK', 'START_LINK', 'LINK_LABEL', 'SIZE', 'EOF',]


export interface Tokens {
  types: number[];
  texts: string[];
  starts: number[];
}

const S = {
  INITIAL: 0,
  string: 1,
  md_string: 2,
  NODE: 3,
  BLOCK_ARROW: 4,
  ARROW_DIR: 5,
  LLABEL: 6,
  CLASSDEF: 7,
  CLASSDEFID: 8,
  CLASS: 9,
  CLASS_STYLE: 10,
  STYLE_STMNT: 11,
  STYLE_DEFINITION: 12,
  acc_title: 13,
  acc_descr: 14,
  acc_descr_multiline: 15,
} as const

const DIRECTIONS = ['right', 'left', 'x', 'y', 'up', 'down'];

// Characters that end a node id: ( ) [ { } < > - : = and whitespace.
const ID_STOP = new Uint8Array(128);
for (const c of [9, 10, 11, 12, 13, 32, 40, 41, 45, 58, 60, 61, 62, 91, 123, 125]) ID_STOP[c] = 1;

class BlockLexer {
  private readonly n: number;
  private readonly types: number[] = [];
  private readonly texts: string[] = [];
  private readonly starts: number[] = [];
  private readonly stack: number[] = [];
  private state: number = S.INITIAL;
  private p = 0;

  constructor(private readonly src: string) {
    this.n = src.length;
  }

  private put(type: number, text: string, end: number): true {
    this.types.push(type);
    this.texts.push(text);
    this.starts.push(this.p);
    this.p = end;
    return true;
  }

  private emit(type: number, end: number): true {
    return this.put(type, this.src.slice(this.p, end), end);
  }

  private push(s: number): void {
    this.stack.push(this.state);
    this.state = s;
  }

  private pop(): void {
    const prev = this.stack.pop();
    if (prev !== undefined) this.state = prev;
  }

  private ws(q: number): number {
    const { src, n } = this;
    while (q < n && isSpace(src.charCodeAt(q))) q++;
    return q;
  }

  private digits(q: number): number {
    const { src, n } = this;
    while (q < n) {
      const c = src.charCodeAt(q);
      if (c < 48 || c > 57) break;
      q++;
    }
    return q;
  }

  private word(q: number): number {
    const { src, n } = this;
    while (q < n && isWord(src.charCodeAt(q))) q++;
    return q;
  }

  private keyword(text: string): boolean {
    return this.src.startsWith(text, this.p) && !isWord(this.src.charCodeAt(this.p + text.length));
  }

  private quote(): true {
    if (this.src.charCodeAt(this.p + 1) === 96) {
      this.push(S.md_string);
      this.p += 2;
    } else {
      this.push(S.string);
      this.p++;
    }
    return true;
  }

  // End of `.+-[xo>]?` at q, or -1.
  private dotted(q: number): number {
    const { src } = this;
    if (src.charCodeAt(q) !== 46) return -1;
    do q++;
    while (src.charCodeAt(q) === 46);
    if (src.charCodeAt(q) !== 45) return -1;
    const c = src.charCodeAt(q + 1);
    return c === 120 || c === 111 || c === 62 ? q + 2 : q + 1;
  }

  // End of a complete link at q, before its trailing whitespace, or -1.
  private linkEnd(q: number): number {
    const { src } = this;
    const c = src.charCodeAt(q);
    if (c === 120 || c === 111 || c === 60) q++;
    const line = src.charCodeAt(q);
    if (line === 46) return this.dotted(q);
    if (line !== 45 && line !== 61) return -1;
    let k = q + 1;
    while (src.charCodeAt(k) === line) k++;
    if (k - q === 1) return line === 45 ? this.dotted(k) : -1;
    const head = src.charCodeAt(k);
    if (head === 120 || head === 111 || head === 62) return k + 1;
    return k - q >= 3 ? k : -1;
  }

  private link(): boolean {
    const { src, p } = this;
    const e = this.linkEnd(p);
    if (e >= 0) return this.emit(T.LINK, this.ws(e));
    const q = src.charCodeAt(p) === 60 ? p + 1 : p;
    const a = src.charCodeAt(q);
    const b = src.charCodeAt(q + 1);
    if ((a === 45 && (b === 45 || b === 46)) || (a === 61 && b === 61)) {
      this.push(S.LLABEL);
      return this.emit(T.START_LINK, this.ws(q + 2));
    }
    return false;
  }

  private lineState(type: number): true {
    let e = this.src.indexOf('\n', this.p);
    if (e === -1) e = this.n;
    this.pop();
    return this.emit(type, e);
  }

  // `\w+(,\s*\w+)*`
  private idList(type: number, next: number): boolean {
    const { src, p } = this;
    let k = this.word(p);
    if (k === p) return false;
    while (src.charCodeAt(k) === 44) {
      const from = this.ws(k + 1);
      const to = this.word(from);
      if (to === from) break;
      k = to;
    }
    this.state = next;
    return this.emit(type, k);
  }

  private initial(c: number): boolean {
    const { src, n, p } = this;
    if (isSpace(c)) {
      this.p = this.ws(p + 1);
      return true;
    }
    let q: number;
    switch (c) {
      case 98:
        if (src.startsWith('block', p)) {
          if (this.keyword('block-beta')) return this.emit(T.KEY, p + 10);
          if (src.charCodeAt(p + 5) === 58) return this.emit(T.ID_BLOCK, p + 6);
          if (!isWord(src.charCodeAt(p + 5))) return this.emit(T.KEY, p + 5);
        }
        break;
      case 99:
        if (src.startsWith('columns', p)) {
          q = this.ws(p + 7);
          if (q > p + 7) {
            if (src.startsWith('auto', q) && !isWord(src.charCodeAt(q + 4))) return this.put(T.COLUMNS, '-1', q + 4);
            const e = this.digits(q);
            if (e > q) return this.put(T.COLUMNS, src.slice(q, e), e);
          }
        } else if (src.startsWith('class', p)) {
          const def = src.startsWith('Def', p + 5);
          const from = def ? p + 8 : p + 5;
          q = this.ws(from);
          if (q > from) {
            this.push(def ? S.CLASSDEF : S.CLASS);
            return this.emit(def ? T.CLASSDEF : T.CLASS, q);
          }
        }
        break;
      case 34:
        return this.quote();
      case 115:
        if (src.startsWith('space', p)) {
          if (src.charCodeAt(p + 5) === 58) {
            const e = this.digits(p + 6);
            if (e > p + 6) return this.put(T.SPACE_BLOCK, src.slice(p + 6, e), e);
          }
          if (!isWord(src.charCodeAt(p + 5))) return this.put(T.SPACE_BLOCK, '1', p + 5);
        } else if (src.startsWith('style', p)) {
          q = this.ws(p + 5);
          if (q > p + 5) {
            this.push(S.STYLE_STMNT);
            return this.emit(T.STYLE, q);
          }
        }
        break;
      case 100:
        if (this.keyword('default')) return this.emit(T.DEFAULT, p + 7);
        break;
      case 108:
        if (this.keyword('linkStyle')) return this.emit(T.LINKSTYLE, p + 9);
        break;
      case 105:
        if (this.keyword('interpolate')) return this.emit(T.INTERPOLATE, p + 11);
        break;
      case 97:
        if (src.startsWith('accTitle', p)) {
          q = this.ws(p + 8);
          if (src.charCodeAt(q) === 58) {
            this.push(S.acc_title);
            return this.emit(T.acc_title, this.ws(q + 1));
          }
        } else if (src.startsWith('accDescr', p)) {
          q = this.ws(p + 8);
          const d = src.charCodeAt(q);
          if (d === 58) {
            this.push(S.acc_descr);
            return this.emit(T.acc_descr, this.ws(q + 1));
          }
          if (d === 123) {
            this.push(S.acc_descr_multiline);
            this.p = this.ws(q + 1);
            return true;
          }
        }
        break;
      case 101:
        if (this.keyword('end')) return this.emit(T.end, this.ws(p + 3));
        break;
      case 45:
        if (src.charCodeAt(p + 1) === 41) {
          this.push(S.NODE);
          return this.emit(T.NODE_DSTART, p + 2);
        }
        return this.link();
      case 61:
        return this.link();
      case 60:
        if (src.charCodeAt(p + 1) === 91) {
          this.push(S.BLOCK_ARROW);
          return this.emit(T.BLOCK_ARROW_START, p + 2);
        }
        return this.link();
      case 40: {
        const d = src.charCodeAt(p + 1);
        const len = d === 45 || d === 91 ? 2 : d === 40 ? (src.charCodeAt(p + 2) === 40 ? 3 : 2) : 1;
        this.push(S.NODE);
        return this.emit(T.NODE_DSTART, p + len);
      }
      case 41:
      case 123:
        this.push(S.NODE);
        return this.emit(T.NODE_DSTART, src.charCodeAt(p + 1) === c ? p + 2 : p + 1);
      case 62:
        this.push(S.NODE);
        return this.emit(T.NODE_DSTART, p + 1);
      case 91: {
        const d = src.charCodeAt(p + 1);
        this.push(S.NODE);
        return this.emit(T.NODE_DSTART, d === 91 || d === 124 || d === 40 || d === 92 || d === 47 ? p + 2 : p + 1);
      }
      case 58: {
        const e = this.digits(p + 1);
        if (e > p + 1) return this.put(T.SIZE, src.slice(p + 1, e), e);
        return false;
      }
    }

    q = p;
    while (q < n) {
      const ch = src.charCodeAt(q);
      if (ch < 128 ? ID_STOP[ch] === 1 : isSpace(ch)) break;
      q++;
    }
    return q > p && this.emit(T.NODE_ID, q);
  }

  private nodeEnd(c: number): boolean {
    const { src, p } = this;
    const d = src.charCodeAt(p + 1);
    let len = 0;
    switch (c) {
      case 34:
        return this.quote();
      case 40:
        len = d === 45 ? 2 : d === 40 ? (src.charCodeAt(p + 2) === 40 ? 3 : 2) : 1;
        break;
      case 41:
        len = d === 41 ? (src.charCodeAt(p + 2) === 41 ? 3 : 2) : d === 93 ? 2 : 1;
        break;
      case 125:
        len = d === 125 ? 2 : 1;
        break;
      case 45:
        len = d === 41 ? 2 : 0;
        break;
      case 93:
        len = d === 93 || d === 41 || d === 62 ? 2 : 1;
        break;
      case 92:
      case 47:
        len = d === 93 ? 2 : 0;
        break;
    }
    if (len === 0) return false;
    this.pop();
    return this.emit(T.NODE_DEND, p + len);
  }

  private arrowDir(c: number): boolean {
    const { src, p } = this;
    if (c === 41) {
      this.pop();
      this.pop();
      return this.put(T.BLOCK_ARROW_END, ']>', this.ws(p + 1));
    }
    const from = this.ws(c === 44 ? p + 1 : p);
    for (const dir of DIRECTIONS) {
      if (src.startsWith(dir, from)) {
        const e = this.ws(from + dir.length);
        return this.put(T.DIR, src.slice(c === 44 ? from : p, e), e);
      }
    }
    return false;
  }

  private finishEof(): void {
    let type = -1;
    switch (this.state) {
      case S.INITIAL:
        type = T.EOF;
        break;
      case S.string:
        type = T.STR;
        break;
      case S.CLASSDEFID:
        type = T.CLASSDEF_STYLEOPTS;
        break;
      case S.CLASS_STYLE:
        type = T.STYLECLASS;
        break;
      case S.STYLE_DEFINITION:
        type = T.STYLE_DEFINITION_DATA;
        break;
      case S.acc_title:
        type = T.acc_title_value;
        break;
      case S.acc_descr:
        type = T.acc_descr_value;
        break;
      case S.acc_descr_multiline:
        type = T.acc_descr_multiline_value;
        break;
    }
    this.p = this.n;
    if (type !== -1) this.put(type, '', this.n);
  }

  private step(c: number): boolean {
    const { src, n, p } = this;
    switch (this.state) {
      case S.INITIAL:
        return this.initial(c);
      case S.string:
        if (c === 34) {
          this.pop();
          this.p++;
        } else {
          const e = src.indexOf('"', p);
          this.emit(T.STR, e === -1 ? n : e);
        }
        return true;
      case S.md_string:
        if (c === 96) {
          if (src.charCodeAt(p + 1) !== 34) return false;
          this.pop();
          this.p += 2;
        } else if (c === 34) {
          return false;
        } else {
          let q = p + 1;
          while (q < n) {
            const ch = src.charCodeAt(q);
            if (ch === 96 || ch === 34) break;
            q++;
          }
          this.emit(T.MD_STR, q);
        }
        return true;
      case S.NODE:
        return this.nodeEnd(c);
      case S.BLOCK_ARROW:
        if (c === 34) {
          this.quote();
          return true;
        }
        if (c === 93 && src.charCodeAt(p + 1) === 62) {
          const q = this.ws(p + 2);
          if (src.charCodeAt(q) !== 40) return false;
          this.push(S.ARROW_DIR);
          this.p = q + 1;
          return true;
        }
        return false;
      case S.ARROW_DIR:
        return this.arrowDir(c);
      case S.LLABEL:
        if (c === 34) {
          if (src.charCodeAt(p + 1) === 96) {
            this.quote();
          } else {
            this.emit(T.LINK_LABEL, p + 1);
            this.push(S.string);
          }
          return true;
        }
        {
          const e = this.linkEnd(this.ws(p));
          if (e < 0) return false;
          this.pop();
          this.emit(T.LINK, this.ws(e));
          return true;
        }
      case S.CLASSDEF: {
        let type: number = T.DEFAULT_CLASSDEF_ID;
        let k = src.startsWith('DEFAULT', p) ? p + 7 : p;
        let q = this.ws(k);
        if (k === p || q === k) {
          type = T.CLASSDEF_ID;
          k = this.word(p);
          q = this.ws(k);
        }
        if (k <= p || q <= k) return false;
        this.state = S.CLASSDEFID;
        this.emit(type, q);
        return true;
      }
      case S.CLASSDEFID:
        return this.lineState(T.CLASSDEF_STYLEOPTS);
      case S.CLASS:
        return this.idList(T.CLASSENTITY_IDS, S.CLASS_STYLE);
      case S.CLASS_STYLE:
        return this.lineState(T.STYLECLASS);
      case S.STYLE_STMNT:
        return this.idList(T.STYLE_ENTITY_IDS, S.STYLE_DEFINITION);
      case S.STYLE_DEFINITION:
        return this.lineState(T.STYLE_DEFINITION_DATA);
      case S.acc_title:
        return this.lineState(T.acc_title_value);
      case S.acc_descr:
        return this.lineState(T.acc_descr_value);
      case S.acc_descr_multiline:
        if (c === 125) {
          this.pop();
          this.p++;
        } else {
          const e = src.indexOf('}', p);
          this.emit(T.acc_descr_multiline_value, e === -1 ? n : e);
        }
        return true;
      default:
        return true;
    }
  }

  run(): Tokens {
    while (true) {
      if (this.p >= this.n) {
        this.finishEof();
        break;
      }
      if (!this.step(this.src.charCodeAt(this.p))) {
        this.types.push(T.ERROR);
        this.texts.push('');
        this.starts.push(this.p);
        return { types: this.types, texts: this.texts, starts: this.starts };
      }
    }
    this.types.push(T.END);
    this.texts.push('');
    this.starts.push(this.n);
    return { types: this.types, texts: this.texts, starts: this.starts };
  }
}

export function tokenize(src: string): Tokens {
  return new BlockLexer(src).run();
}
