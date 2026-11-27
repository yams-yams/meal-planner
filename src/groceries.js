import { formatAmount, parseIngredientLine, scaledQuantityText } from './ingredients.js';

const VOLUME_UNITS = [
  ['gal', 3785.41], ['l', 1000], ['qt', 946.353], ['pt', 473.176], ['cup', 236.588], ['fl oz', 29.5735], ['tbsp', 14.7868], ['tsp', 4.92892], ['ml', 1],
];
const WEIGHT_UNITS = [['kg', 1000], ['lb', 453.592], ['oz', 28.3495], ['g', 1]];
const UNIT_ALIASES = {
  cup: 'cups?', c: 'cups?', tbsp: 'tablespoons?|tbsp\\.?', tsp: 'teaspoons?|tsp\\.?',
  'fl oz': 'fluid ounces?|fl\\.?\\s*oz\\.?', ml: 'millilit(?:er|re)s?|ml', l: 'lit(?:er|re)s?|l',
  qt: 'quarts?|qt', pt: 'pints?|pt', gal: 'gallons?|gal', g: 'grams?|g', kg: 'kilograms?|kg',
  oz: 'ounces?|oz', lb: 'pounds?|lbs?|lb', clove: 'cloves?', package: 'packages?|pkgs?|pkg',
  bunch: 'bunches?|bunch', head: 'heads?|head', stick: 'sticks?|stick', slice: 'slices?|slice',
  sprig: 'sprigs?|sprig', sheet: 'sheets?|sheet', can: 'cans?|can', jar: 'jars?|jar', bottle: 'bottles?|bottle',
  carton: 'cartons?|carton', pinch: 'pinches?|pinch', dash: 'dashes?|dash', handful: 'handfuls?|handful',
};

export function aisleForIngredient(value) {
  const name = String(value ?? '').toLowerCase();
  if (/chicken|beef|pork|turkey|fish|shrimp|salmon|bacon|sausage|tofu/.test(name)) return 'Meat & seafood';
  if (/milk|cream|cheese|butter|yogurt|egg|sour cream/.test(name)) return 'Dairy & eggs';
  if (/apple|banana|berry|berries|lemon|lime|onion|garlic|tomato|pepper|potato|carrot|celery|herb|cilantro|parsley|lettuce|spinach|mushroom|ginger|produce/.test(name)) return 'Produce';
  if (/flour|sugar|salt|oil|vinegar|spice|paprika|cumin|cinnamon|vanilla|broth|stock|sauce|pasta|rice|bean|beans|can|canned|breadcrumb|oat|nut|nuts|chocolate/.test(name)) return 'Pantry';
  if (/bread|bun|roll|tortilla/.test(name)) return 'Bakery';
  if (/frozen|ice cream/.test(name)) return 'Frozen';
  return 'Other';
}

function stableKey(parts) {
  return parts.map(part => String(part ?? '').trim().toLocaleLowerCase()).join('|');
}

function normalizeDisplayUnit(unit) {
  return String(unit ?? '').trim().toLowerCase();
}

function outputMeasure(dimension, components) {
  const units = [...new Set(components.map(component => normalizeDisplayUnit(component.quantity.unit)))];
  const factors = dimension === 'volume' ? VOLUME_UNITS : dimension === 'weight' ? WEIGHT_UNITS : [];
  if (units.length === 1) {
    const unit = units[0];
    return { unit, factor: factors.find(([candidate]) => candidate === unit)?.[1] ?? 1 };
  }
  if (dimension === 'volume' || dimension === 'weight') {
    const totalMax = components.reduce((sum, component) => sum + ((component.quantity.amountMax ?? component.quantity.amount ?? 0) * component.quantity.factor * component.multiplier), 0);
    const selected = factors.find(([, factor]) => totalMax >= factor) ?? factors.at(-1);
    return { unit: selected[0], factor: selected[1] };
  }
  return { unit: units[0] ?? '', factor: 1 };
}

function amountSummary(minimum, maximum, unit) {
  if (minimum === null || maximum === null) return 'Amount not specified';
  const min = formatAmount(minimum);
  const max = formatAmount(maximum);
  const range = Math.abs(minimum - maximum) > 1e-8 ? `–${max}` : '';
  const abbreviations = new Set(['g', 'kg', 'lb', 'oz', 'ml', 'l', 'tsp', 'tbsp', 'fl oz', 'qt', 'pt', 'gal']);
  const shownUnit = unit && !abbreviations.has(unit) && maximum !== 1 ? `${unit}s` : unit;
  return `${min}${range}${shownUnit ? ` ${shownUnit}` : ''}`;
}

function convertAmounts(components, dimension, measure) {
  let min = 0;
  let max = 0;
  let anyRange = false;
  let measured = false;
  for (const component of components) {
    const { quantity, multiplier } = component;
    if (quantity.amount === null || component.ingredient.unscaled) continue;
    const baseFactor = quantity.factor ?? 1;
    const amountMin = quantity.amount * baseFactor * multiplier;
    const amountMax = (quantity.amountMax ?? quantity.amount) * baseFactor * multiplier;
    min += amountMin;
    max += amountMax;
    measured = true;
    if (quantity.amountMax !== null) anyRange = true;
  }
  if (!measured) return { amountBaseMin: null, amountBaseMax: null, quantityText: 'Amount not specified' };
  const amountMin = min / measure.factor;
  const amountMax = max / measure.factor;
  return {
    amountBaseMin: min,
    amountBaseMax: anyRange ? max : min,
    quantityText: amountSummary(amountMin, anyRange ? amountMax : amountMin, measure.unit),
    dimension,
  };
}

function preservedState(old) {
  return {
    store: old?.store ?? '',
    checked: Boolean(old?.checked),
    checkedAmountBase: old?.checkedAmountBase ?? null,
    needsReview: Boolean(old?.needsReview),
    aisle: old?.aisle,
  };
}

export function buildGroceryRows(dinnerId, recipes, existingItems = []) {
  const oldGenerated = new Map(existingItems.filter(item => !item.manual && item.purchaseKey).map(item => [item.purchaseKey, item]));
  const groups = new Map();

  for (const recipe of recipes) {
    const multiplier = Number.isFinite(Number(recipe.multiplier)) && Number(recipe.multiplier) > 0 ? Number(recipe.multiplier) : 1;
    for (const ingredient of recipe.ingredients ?? []) {
      const parsed = ingredient.parsedQuantity ?? parseIngredientLine(ingredient.originalLine ?? ingredient.text);
      const name = parsed.canonicalName || String(parsed.name ?? ingredient.text ?? '').trim().toLocaleLowerCase();
      if (!name) continue;

      for (const quantity of parsed.quantities ?? []) {
        const dimension = parsed.unscaled ? 'unmeasured' : quantity.dimension ?? 'unmeasured';
        const unitKey = dimension === 'count' ? normalizeDisplayUnit(quantity.unit) : '';
        const purchaseKey = stableKey([dinnerId, name, dimension, unitKey, quantity.packageText, parsed.optional]);
        if (!groups.has(purchaseKey)) {
          groups.set(purchaseKey, { purchaseKey, name: parsed.name || name, canonicalName: name, dimension, optional: parsed.optional, components: [] });
        }
        groups.get(purchaseKey).components.push({
          recipe,
          ingredient,
          parsed,
          quantity,
          multiplier,
        });
      }
    }
  }

  const generated = [];
  for (const group of groups.values()) {
    const measure = outputMeasure(group.dimension, group.components);
    const totals = convertAmounts(group.components, group.dimension, measure);
    const old = oldGenerated.get(group.purchaseKey);
    const state = preservedState(old);
    if (state.checked && state.checkedAmountBase !== null && totals.amountBaseMax !== null && totals.amountBaseMax > state.checkedAmountBase + 1e-8) state.needsReview = true;

    const contributions = group.components.map(component => ({
      recipeId: component.recipe.id,
      recipeTitle: component.recipe.title,
      originalLine: component.ingredient.originalLine ?? component.ingredient.text,
      scaledQuantity: scaledQuantityText(component.parsed, component.multiplier),
      multiplier: component.multiplier,
    }));

    const packageText = group.components.map(component => component.quantity.packageText).find(Boolean);
    generated.push({
      id: old?.id ?? `need:${group.purchaseKey}`,
      dinnerId,
      purchaseKey: group.purchaseKey,
      generated: true,
      manual: false,
      active: true,
      name: group.name,
      canonicalName: group.canonicalName,
      optional: group.optional,
      ...totals,
      quantityText: packageText ? `${totals.quantityText} (${packageText})` : totals.quantityText,
      displayUnit: measure.unit,
      contributions,
      aisle: state.aisle || aisleForIngredient(group.name),
      store: state.store,
      checked: state.checked,
      checkedAmountBase: state.checkedAmountBase,
      needsReview: state.needsReview,
      updatedAt: new Date().toISOString(),
    });
  }

  const activeKeys = new Set(generated.map(item => item.purchaseKey));
  const stale = existingItems.filter(item => !item.manual && item.purchaseKey && !activeKeys.has(item.purchaseKey)).map(item => ({ ...item, active: false }));
  const manual = existingItems.filter(item => item.manual);
  return [...generated, ...stale, ...manual].sort((a, b) => a.name.localeCompare(b.name));
}

export function createManualGroceryItem(dinnerId, name, quantityText = '', aisle = '') {
  const cleanedName = String(name ?? '').trim();
  if (!cleanedName) throw new Error('Enter an item name.');
  return {
    id: `manual:${crypto.randomUUID()}`,
    dinnerId,
    manual: true,
    generated: false,
    active: true,
    name: cleanedName,
    quantityText: String(quantityText ?? '').trim(),
    aisle: String(aisle ?? '').trim() || aisleForIngredient(cleanedName),
    store: '',
    checked: false,
    checkedAmountBase: null,
    needsReview: false,
    updatedAt: new Date().toISOString(),
  };
}

export function scaleDirectionText(text, ingredients, multiplier = 1) {
  let output = String(text ?? '');
  if (multiplier === 1) return output;
  const nameCounts = new Map();
  for (const item of ingredients ?? []) {
    const parsed = item.parsedQuantity ?? parseIngredientLine(item.originalLine ?? item.text);
    if (parsed.canonicalName) nameCounts.set(parsed.canonicalName, (nameCounts.get(parsed.canonicalName) ?? 0) + 1);
  }
  const ordered = [...(ingredients ?? [])].sort((a, b) => String(b.canonicalName ?? '').length - String(a.canonicalName ?? '').length);
  for (const ingredient of ordered) {
    const parsed = ingredient.parsedQuantity ?? parseIngredientLine(ingredient.originalLine ?? ingredient.text);
    if (parsed.unscaled || !parsed.canonicalName || nameCounts.get(parsed.canonicalName) !== 1) continue;
    const namePattern = parsed.canonicalName.split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    for (const quantity of parsed.quantities ?? []) {
      if (quantity.amount === null) continue;
      const unit = quantity.unit ? UNIT_ALIASES[quantity.unit] : '';
      const unitPattern = unit ? `\\s+(?:${unit})` : '';
      const range = `(?:\\s*(?:-|–|—|\\bto\\b)\\s*(${NUMBER_REGEX}))?`;
      const expression = new RegExp(`(${NUMBER_REGEX})${range}${unitPattern}(\\s+(?:of\\s+)?)(${namePattern})\\b`, 'ig');
      output = output.replace(expression, (_match, first, second, ofPart, ingredientName) => {
        const amount = parseNumber(first) * multiplier;
        const max = second ? parseNumber(second) * multiplier : null;
        return `${formatAmount(amount)}${max !== null ? `–${formatAmount(max)}` : ''}${unit ? ` ${quantity.unit}${amount !== 1 ? 's' : ''}` : ''}${ofPart}${ingredientName}`;
      });
    }
  }
  return output;
}

const NUMBER_REGEX = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])';

