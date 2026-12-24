import { isNonEmpty } from "./text";
/**
Deterministic Russian Snowball stemmer (identical algorithm to `pipeline/search_index/stemmer.py`).
Used for FTS5 `lemmas` query normalization without external dependencies.
*/

const VOWELS = /[аеиоуыэюя]/;
// The word is one token of a bounded query.
// eslint-disable-next-line sonarjs/super-linear-regex, regexp/no-super-linear-backtracking -- see above
const RVRE = /^(.*?[аеиоуыэюя])(.*)$/;

const PERFECTIVE_GERUND_1 = /([ая])(?:в|вши|вшись)$/;
const PERFECTIVE_GERUND_2 = /(?:ив|ивши|ившись|ыв|ывши|ывшись)$/;
const ADJECTIVE =
  // eslint-disable-next-line sonarjs/regex-complexity -- the Snowball suffix list, mirrored in stemmer.py
  /(?:ее|ие|ые|ое|ими|ыми|ей|ий|ый|ой|ем|им|ым|ом|его|ого|ему|ому|их|ых|ую|юю|ая|яя|ою|ею)$/;
const PARTICIPLE_1 = /([ая])(?:ем|нн|вш|ющ|щ)$/;
const PARTICIPLE_2 = /(?:ивш|ывш|ующ)$/;
const REFLEXIVE = /(?:ся|сь)$/;
const VERB_1 = /([ая])(?:ла|на|ете|йте|ли|[йлн]|ем|ло|но|ет|ют|ны|ть|ешь|нно)$/;
const VERB_2 =
  // eslint-disable-next-line sonarjs/regex-complexity -- the Snowball suffix list, mirrored in stemmer.py
  /(?:ила|ыла|ена|ейте|уйте|ите|или|ыли|ей|уй|ил|ыл|им|ым|ен|ило|ыло|ено|ят|ует|уют|ит|ыт|ены|ить|ыть|ишь|ую|ю)$/;
const NOUN =
  // eslint-disable-next-line sonarjs/regex-complexity -- the Snowball suffix list, mirrored in stemmer.py
  /(?:а|ев|ов|ие|ье|е|иями|ями|ами|еи|ии|[ий]|ией|ей|ой|ий|иям|ям|ием|ем|ам|ом|[оуыью]|ах|иях|ях|ию|ью|ия|ья|я)$/;
const SUPERLATIVE = /(?:ейш|ейше)$/;
const DERIVATIONAL = /(?:ост|ость)$/;
const I_ENDING = /и$/;
const SOFT_SIGN = /ь$/;

// Snowball defines R1/R2 on the whole word, so callers pass the full word.
function findR2(rv: string): number {
  let hasSeenVowel = false;
  let r1 = rv.length;
  for (const [i, letter] of rv.split("").entries()) {
    const isV = VOWELS.test(letter);
    if (isV) {
      hasSeenVowel = true;
    } else if (hasSeenVowel) {
      r1 = i + 1;
      break;
    }
  }
  hasSeenVowel = false;
  let r2 = rv.length;
  for (let i = r1; i < rv.length; i += 1) {
    const isV = VOWELS.test(rv.charAt(i));
    if (isV) {
      hasSeenVowel = true;
    } else if (hasSeenVowel) {
      r2 = i + 1;
      break;
    }
  }
  return r2;
}

export function stemRussianWord(raw: string): string {
  const word = raw.toLowerCase().replaceAll("ё", "е");
  if (word.length < 3 || !/[а-я]/.test(word)) {
    return word;
  }

  const match = RVRE.exec(word);
  if (match === null) {
    return word;
  }

  const [, head = "", tail = ""] = match;
  let rv = tail;
  if (!isNonEmpty(rv)) {
    return word;
  }

  const r2Start = Math.max(0, findR2(word) - head.length);

  // Step 1
  if (PERFECTIVE_GERUND_1.test(rv)) {
    rv = rv.replace(PERFECTIVE_GERUND_1, "$1");
  } else if (PERFECTIVE_GERUND_2.test(rv)) {
    rv = rv.replace(PERFECTIVE_GERUND_2, "");
  } else {
    rv = rv.replace(REFLEXIVE, "");
    if (ADJECTIVE.test(rv)) {
      rv = rv.replace(ADJECTIVE, "");
      if (PARTICIPLE_1.test(rv)) {
        rv = rv.replace(PARTICIPLE_1, "$1");
      } else if (PARTICIPLE_2.test(rv)) {
        rv = rv.replace(PARTICIPLE_2, "");
      }
    } else if (VERB_1.test(rv)) {
      rv = rv.replace(VERB_1, "$1");
    } else if (VERB_2.test(rv)) {
      rv = rv.replace(VERB_2, "");
    } else {
      rv = rv.replace(NOUN, "");
    }
  }

  // Step 2
  rv = rv.replace(I_ENDING, "");

  // Step 3 (derivational only in R2)
  if (r2Start < rv.length) {
    const r2Part = rv.slice(r2Start);
    if (DERIVATIONAL.test(r2Part)) {
      rv = rv.slice(0, r2Start) + r2Part.replace(DERIVATIONAL, "");
    }
  }

  // Step 4
  if (rv.endsWith("нн")) {
    rv = rv.slice(0, -1);
  } else {
    rv = rv.replace(SUPERLATIVE, "");
    rv = rv.endsWith("нн") ? rv.slice(0, -1) : rv.replace(SOFT_SIGN, "");
  }

  return head + rv;
}

export function tokenizeAndStem(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replaceAll("ё", "е")
    .match(/[a-zа-я0-9_]+/g);
  if (tokens === null) {
    return [];
  }
  const out: string[] = [];
  for (const tok of tokens) {
    if (tok.length < 2) {
      continue;
    }
    out.push(/[а-я]/.test(tok) ? stemRussianWord(tok) : tok);
  }
  return out;
}

export function buildFtsMatchQuery(rawQuery: string, operator: "AND" | "OR" = "AND"): string {
  const rawTokens = rawQuery
    .toLowerCase()
    .replaceAll("ё", "е")
    .match(/[a-zа-я0-9_]+/g);
  if (rawTokens === null || rawTokens.length === 0) {
    return "";
  }

  const clauses: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    if (tok.length < 2) {
      continue;
    }
    const stemmed = /[а-я]/.test(tok) ? stemRussianWord(tok) : tok;
    const key = `${tok}|${stemmed}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const escTok = tok.replaceAll('"', '""');
    const escStem = stemmed.replaceAll('"', '""');
    const hasOwnStem = escStem !== escTok && escStem.length >= 2;
    clauses.push(hasOwnStem ? `("${escTok}"* OR "${escStem}"*)` : `"${escTok}"*`);
    if (clauses.length >= 8) {
      break;
    }
  }
  return clauses.join(` ${operator} `);
}
