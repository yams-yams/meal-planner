const UNICODE_FRACTIONS = Object.freeze({
  '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3,
  '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875,
});

const UNITS = [
  { aliases: ['tablespoons', 'tablespoon', 'tbsp.', 'tbsp'], unit: 'tbsp', dimension: 'volume', factor: 14.7868 },
  { aliases: ['teaspoons', 'teaspoon', 'tsp.', 'tsp'], unit: 'tsp', dimension: 'volume', factor: 4.92892 },
  { aliases: ['fluid ounces', 'fluid ounce', 'fl. oz.', 'fl oz'], unit: 'fl oz', dimension: 'volume', factor: 29.5735 },
  { aliases: ['milliliters', 'milliliter', 'millilitres', 'millilitre', 'ml'], unit: 'ml', dimension: 'volume', factor: 1 },
  { aliases: ['liters', 'liter', 'litres', 'litre', 'l'], unit: 'l', dimension: 'volume', factor: 1000 },
  { aliases: ['cups', 'cup', 'c'], unit: 'cup', dimension: 'volume', factor: 236.588 },
  { aliases: ['quarts', 'quart', 'qt'], unit: 'qt', dimension: 'volume', factor: 946.353 },
  { aliases: ['pints', 'pint', 'pt'], unit: 'pt', dimension: 'volume', factor: 473.176 },
  { aliases: ['gallons', 'gallon', 'gal'], unit: 'gal', dimension: 'volume', factor: 3785.41 },
  { aliases: ['kilograms', 'kilogram', 'kgs', 'kg'], unit: 'kg', dimension: 'weight', factor: 1000 },
  { aliases: ['grams', 'gram', 'g'], unit: 'g', dimension: 'weight', factor: 1 },
  { aliases: ['pounds', 'pound', 'lbs', 'lb'], unit: 'lb', dimension: 'weight', factor: 453.592 },
  { aliases: ['ounces', 'ounce', 'oz'], unit: 'oz', dimension: 'weight', factor: 28.3495 },
  { aliases: ['packages', 'package', 'pkgs', 'pkg'], unit: 'package', dimension: 'count', factor: 1 },
  { aliases: ['bunches', 'bunch'], unit: 'bunch', dimension: 'count', factor: 1 },
  { aliases: ['cloves', 'clove'], unit: 'clove', dimension: 'count', factor: 1 },
  { aliases: ['heads', 'head'], unit: 'head', dimension: 'count', factor: 1 },
  { aliases: ['sticks', 'stick'], unit: 'stick', dimension: 'count', factor: 1 },
  { aliases: ['slices', 'slice'], unit: 'slice', dimension: 'count', factor: 1 },
  { aliases: ['sprigs', 'sprig'], unit: 'sprig', dimension: 'count', factor: 1 },
  { aliases: ['sheets', 'sheet'], unit: 'sheet', dimension: 'count', factor: 1 },
  { aliases: ['cans', 'can'], unit: 'can', dimension: 'count', factor: 1 },
  { aliases: ['jars', 'jar'], unit: 'jar', dimension: 'count', factor: 1 },
  { aliases: ['bottles', 'bottle'], unit: 'bottle', dimension: 'count', factor: 1 },
  { aliases: ['cartons', 'carton'], unit: 'carton', dimension: 'count', factor: 1 },
  { aliases: ['pinches', 'pinch'], unit: 'pinch', dimension: 'count', factor: 1 },
  { aliases: ['dashes', 'dash'], unit: 'dash', dimension: 'count', factor: 1 },
  { aliases: ['handfuls', 'handful'], unit: 'handful', dimension: 'count', factor: 1 },
  { aliases: ['large', 'medium', 'small'], unit: null, dimension: 'count', factor: 1, modifier: true },
].flatMap(unit => unit.aliases.map(alias => ({ ...unit, alias })))
  .sort((a, b) => b.alias.length - a.alias.length);

const NUMBER_TOKEN = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+[¼½¾⅓⅔⅛⅜⅝⅞]|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])';
const NUMBER_START = new RegExp(`^(${NUMBER_TOKEN})(?:\\s*(?:-|–|—|\\bto\\b)\\s*(${NUMBER_TOKEN}))?`, 'i');
const PREP_WORDS = new Set(['chopped', 'diced', 'minced', 'grated', 'shredded', 'peeled', 'sliced', 'crushed', 'melted', 'softened', 'divided', 'packed', 'beaten', 'drained', 'rinsed', 'trimmed', 'finely', 'roughly', 'coarsely', 'freshly']);

function parseNumber(token) {
  const value = String(token ?? '').trim();
  if (UNICODE_FRACTIONS[value] !== undefined) return UNICODE_FRACTIONS[value];
  const mixedUnicode = value.match(/^(\d+)([¼½¾⅓⅔⅛⅜⅝⅞])$/);
  if (mixedUnicode) return Number(mixedUnicode[1]) + UNICODE_FRACTIONS[mixedUnicode[2]];
  const parts = value.split(/\s+/);
  if (parts.length === 2 && parts[1].includes('/')) {
    const [numerator, denominator] = parts[1].split('/').map(Number);
    return Number(parts[0]) + numerator / denominator;
  }
  if (value.includes('/')) {
    const [numerator, denominator] = value.split('/').map(Number);
    return denominator ? numerator / denominator : null;
  }
  return Number(value);
}

function matchUnit(remainder) {
  const text = remainder.trimStart();
  for (const unit of UNITS) {
    const expression = new RegExp(`^${unit.alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s,.;])`, 'i');
    const match = text.match(expression);
    if (match) return { unit, text: text.slice(match[0].length).trimStart() };
  }
  return null;
}

function quantityPart(source) {
  const match = source.match(NUMBER_START);
  if (!match) return null;
  let rest = source.slice(match[0].length).trimStart();
  const packageBeforeUnit = rest.match(/^\(([^)]{1,50})\)\s*/);
  let packageText = packageBeforeUnit?.[1]?.trim() ?? '';
  if (packageBeforeUnit) rest = rest.slice(packageBeforeUnit[0].length);

  const matchedUnit = matchUnit(rest);
  let unit = matchedUnit?.unit ?? { unit: null, dimension: 'count', factor: 1 };
  if (matchedUnit) rest = matchedUnit.text;
  if (unit.modifier) {
    rest = `${matchedUnit.unit.alias} ${rest}`;
    unit = { unit: null, dimension: 'count', factor: 1 };
  }
  if (!matchedUnit && !packageText) rest = source.slice(match[0].length).trimStart();

  const trailingPackage = rest.match(/^\(([^)]{1,50})\)\s*/);
  if (trailingPackage) {
    packageText = [packageText, trailingPackage[1].trim()].filter(Boolean).join(' · ');
    rest = rest.slice(trailingPackage[0].length);
  }

  // Recipe sites often include a second unit as a conversion, e.g. "2 kg / 2.4 lb potatoes".
  // Keep the first quantity and remove the alternate measure from the ingredient name.
  const alternateMeasure = rest.match(new RegExp(`^/\\s*(${NUMBER_TOKEN})(?:\\s*(?:-|–|—|\\bto\\b)\\s*(${NUMBER_TOKEN}))?` , 'i'));
  if (alternateMeasure) {
    const alternateUnit = matchUnit(rest.slice(alternateMeasure[0].length));
    if (alternateUnit) rest = alternateUnit.text;
  }

  return {
    amount: parseNumber(match[1]),
    amountMax: match[2] ? parseNumber(match[2]) : null,
    unit: unit.unit,
    dimension: unit.dimension,
    factor: unit.factor,
    packageText,
    remainder: rest.replace(/^of\s+/i, ''),
  };
}

function normalizeName(value) {
  const withoutParentheses = value.replace(/\([^)]*\)/g, ' ');
  const words = withoutParentheses.toLocaleLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter(word => !PREP_WORDS.has(word)).join(' ').trim();
}

function displayName(value) {
  let depth = 0;
  let clean = '';
  for (const character of value) {
    if (character === '(') { depth += 1; continue; }
    if (character === ')') { if (depth) depth -= 1; continue; }
    if (!depth) clean += character;
  }
  return clean.replace(/\s+/g, ' ').replace(/^[,;:\s]+|[,;:\s]+$/g, '').trim();
}

function splitAtTopLevelCommas(value) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === '(') depth += 1;
    else if (value[index] === ')') depth = Math.max(0, depth - 1);
    else if (value[index] === ',' && depth === 0) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

export function parseIngredientLine(originalLine) {
  const line = String(originalLine ?? '').trim();
  const optional = /\boptional\b/i.test(line);
  const noAmount = /\bto taste\b|\bas needed\b|\bfor serving\b/i.test(line);
  let first = quantityPart(line);
  let remainder = line;
  const quantities = [];

  if (first) {
    quantities.push({ amount: first.amount, amountMax: first.amountMax, unit: first.unit, dimension: first.dimension, factor: first.factor, packageText: first.packageText });
    remainder = first.remainder;

    const addition = remainder.match(/^\s*(?:\+|plus)\s*/i);
    if (addition) {
      const second = quantityPart(remainder.slice(addition[0].length));
      if (second) {
        quantities.push({ amount: second.amount, amountMax: second.amountMax, unit: second.unit, dimension: second.dimension, factor: second.factor, packageText: second.packageText });
        remainder = second.remainder;
      }
    }
  }

  const fragments = splitAtTopLevelCommas(remainder).map(fragment => fragment.trim());
  const mainText = displayName(fragments.shift() ?? '')
    .replace(/^of\s+/i, '')
    .replace(/\b(?:to taste|as needed|for serving|optional)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const canonicalName = normalizeName(mainText);
  const notes = fragments.join(', ').trim();
  const name = displayName(mainText) || displayName(line);
  if (!quantities.length) quantities.push({ amount: null, amountMax: null, unit: null, dimension: 'unmeasured', factor: 1, packageText: '' });

  return {
    originalLine: line,
    name,
    canonicalName,
    notes,
    optional,
    unscaled: noAmount,
    quantities,
    parseStatus: first || noAmount ? 'parsed' : 'unmeasured',
  };
}

function nearestFraction(value) {
  const common = [0, 1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 7 / 8, 1];
  return common.reduce((best, candidate) => Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best, 0);
}

export function formatAmount(value) {
  if (!Number.isFinite(value)) return '';
  const whole = Math.floor(value + 1e-8);
  const fraction = value - whole;
  const nearest = nearestFraction(fraction);
  if (Math.abs(fraction - nearest) < 0.015) {
    if (nearest === 1) return String(whole + 1);
    if (nearest === 0) return String(whole);
    const fractions = new Map([[1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞']]);
    return `${whole ? `${whole} ` : ''}${fractions.get(nearest)}`;
  }
  return String(Number(value.toFixed(2)));
}

export function scaledQuantityText(parsed, multiplier = 1) {
  if (parsed.unscaled) return 'to taste / as needed';
  const parts = (parsed.quantities ?? []).map(quantity => {
    if (quantity.amount === null) return '';
    const amount = formatAmount(quantity.amount * multiplier);
    const upper = quantity.amountMax !== null ? `–${formatAmount(quantity.amountMax * multiplier)}` : '';
    const packageText = quantity.packageText ? ` (${quantity.packageText})` : '';
    const amountValue = quantity.amount * multiplier;
    const singularUnits = new Set(['clove', 'head', 'stick', 'slice', 'sprig', 'sheet', 'can', 'jar', 'bottle', 'carton', 'pinch', 'dash', 'handful', 'bunch', 'package']);
    const pluralUnit = !quantity.unit || !singularUnits.has(quantity.unit) || amountValue === 1 ? quantity.unit : `${quantity.unit}s`;
    const unit = quantity.unit ? ` ${pluralUnit}` : '';
    return `${amount}${upper}${unit}${packageText}`;
  }).filter(Boolean);
  return parts.length ? parts.join(' + ') : 'Amount not specified';
}

