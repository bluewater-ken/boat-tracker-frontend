// Takes money out of typed text before it reaches the screen. BRD C4 and S8.
// Leans toward removing too much: a hidden weight is a nuisance, a shown price
// on an office wall is the thing Ken asked never to happen.

const MARK = '[amount]';
const N = String.raw`\d[\d,]*(?:\.\d+)?`;
// After a currency sign, "310 000" is one number too.
const C = String.raw`(?:\d{1,3}(?: \d{3})+(?!\d)|${N})`;
const BIG = String.raw`(?:k|mm?|mil|million|thousand|grand|hundred)`;
const WORD = String.raw`(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|half|quarter|couple|few)`;

const RULES: RegExp[] = [
  // $250-300k, $1.2M, US$ 40, €900
  new RegExp(String.raw`(?:US|CA)?[$€£]\s?${C}(?:\s?${BIG}\b)?(?:\s?(?:-|–|to|and)\s?[$€£]?\s?${C}(?:\s?${BIG}\b)?)?`, 'gi'),
  // 250k, 250-275k, between 200 and 250k, 2.5 mil, 40 grand
  new RegExp(String.raw`\b(?:${N}\s?(?:-|–|to|and)\s?)?${N}\s?(?:k|mil|million|thousand|grand)\b`, 'gi'),
  // 40 dollars, 1500 USD, USD 1500
  new RegExp(String.raw`\b${N}\s?(?:dollars?|bucks|usd)\b|\busd\s?${N}`, 'gi'),
  // two hundred fifty thousand, half a million, ten grand, fifty dollars
  new RegExp(String.raw`\b${WORD}(?:[\s-]+(?:and|a|of|${WORD}))*[\s-]+(?:thousand|million|grand|dollars|bucks)\b`, 'gi'),
  // 196,033 and 1,250.00
  /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g,
  // 245000, 85000: round figures. Hull numbers (36011) don't end in 00.
  /\b[1-9]\d{2,4}00(?:\.00)?\b/g,
  // 4500.00
  /\b\d{3,}\.\d{2}\b/g,
];
// "price is 2400", "deposit of 25150": a plain number right after a money word.
const AFTER = /\b(price[ds]?|costs?|offer(?:ed|ing)?|deposit|total|budget|asking|quote[ds]?|paid|pay|payment|invoiced?|owe[sd]?|balance|discount|worth)\b((?:\s+(?:is|was|of|at|for|around|about|to|me|us|him|her|them|under|over|a|the|it))*\s*[:=]?\s*)(\d{3,}(?:\.\d+)?)\b/gi;

export function noDollars(text: string): string {
  let s = text;
  for (const r of RULES) s = s.replace(r, MARK);
  s = s.replace(AFTER, (_m, word: string, gap: string) => `${word}${gap}${MARK}`);
  return s.replace(/\[amount\](?:\s*(?:-|–|to|and)?\s*\[amount\])+/g, MARK);
}
