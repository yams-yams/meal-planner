import { parseIngredientLine } from './ingredients.js';

const INGREDIENT_HEADER = /^ingredients?(?:\s|$)/i;
const DIRECTION_HEADER = /^(?:directions?|instructions?|method|preparation|steps?)(?:\s|$)/i;
const RECIPE_TYPE = /(?:^|[\s/])Recipe(?:\s|$)/i;

function makeId() {
  return crypto.randomUUID();
}

function tidy(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function durationToMinutes(value) {
  const match = String(value ?? '').match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!match) return null;
  const minutes = Number(match[1] ?? 0) * 1440 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0) + Number(match[4] ?? 0) / 60;
  return minutes > 0 ? Math.round(minutes) : null;
}

function parseYield(value) {
  const yieldText = Array.isArray(value) ? value.map(tidy).join(', ') : tidy(value);
  const servingMatch = yieldText.match(/(\d+(?:\.\d+)?)\s*(?:servings?|people|portions?)/i);
  const numericYield = yieldText.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  const numberMatch = servingMatch ?? numericYield;
  return {
    yieldText: yieldText || '',
    baseServings: numberMatch ? Number(numberMatch[1]) : null,
  };
}

function cleanListLines(lines) {
  return lines.map(tidy).filter(Boolean).filter(line => !/^ingredients?(?:\s*\([^)]*\))?$/i.test(line));
}

function parseGroupedLines(lines, kind) {
  const result = [];
  let section = 'Main';
  for (const rawLine of lines) {
    const line = tidy(rawLine).replace(/^(?:[-*•]\s*|\d+[.)]\s+)/, '');
    if (!line) continue;

    const normalized = line.replace(/:$/, '').trim();
    const isHeader = line.endsWith(':') && line.length < 70;
    const isSectionLabel = /^for\s+.{1,55}$/i.test(line);
    if (isHeader || isSectionLabel) {
      section = normalized;
      continue;
    }

    result.push(kind === 'ingredient'
      ? { id: makeId(), section, originalLine: line, text: line, parsedQuantity: parseIngredientLine(line) }
      : { id: makeId(), section, position: result.length, sourceText: line, text: line, sourceDurationMinutes: null, equipment: [] });
  }
  return result;
}

function findRecipeNode(value) {
  const candidates = [];
  const visit = item => {
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (!item || typeof item !== 'object') return;
    const types = Array.isArray(item['@type']) ? item['@type'] : [item['@type']];
    if (types.some(type => RECIPE_TYPE.test(String(type ?? '')))) candidates.push(item);
    if (Array.isArray(item['@graph'])) item['@graph'].forEach(visit);
    if (Array.isArray(item.itemListElement)) item.itemListElement.forEach(visit);
  };
  visit(value);
  return candidates[0] ?? null;
}

function schemaText(value) {
  if (typeof value === 'string') return tidy(value);
  if (!value || typeof value !== 'object') return '';
  if (typeof value.text === 'string') return tidy(value.text);
  if (typeof value.name === 'string') return tidy(value.name);
  return '';
}

function flattenInstructions(value, section = 'Main', output = []) {
  if (Array.isArray(value)) {
    for (const item of value) flattenInstructions(item, section, output);
    return output;
  }
  if (typeof value === 'string') {
    const text = tidy(value);
    if (text) output.push({ section, text, sourceDurationMinutes: null, equipment: [] });
    return output;
  }
  if (!value || typeof value !== 'object') return output;

  const type = Array.isArray(value['@type']) ? value['@type'].join(' ') : String(value['@type'] ?? '');
  const name = tidy(value.name);
  if (/HowToSection/i.test(type)) {
    const nested = value.itemListElement ?? value.steps ?? [];
    flattenInstructions(nested, name || section, output);
    return output;
  }
  const text = schemaText(value);
  if (text) output.push({
    section,
    text,
    sourceDurationMinutes: durationToMinutes(value.totalTime ?? value.duration),
    equipment: normalizeEquipment(value.tool ?? value.equipment),
  });
  else if (value.itemListElement || value.steps) flattenInstructions(value.itemListElement ?? value.steps, name || section, output);
  return output;
}

function ingredientsFromSchema(values) {
  const lines = (Array.isArray(values) ? values : values ? [values] : []).map(schemaText).filter(Boolean);
  return parseGroupedLines(cleanListLines(lines), 'ingredient');
}

function directionsFromSchema(values) {
  return flattenInstructions(values).map((step, position) => ({
    id: makeId(),
    section: step.section,
    position,
    sourceText: step.text,
    text: step.text,
    sourceDurationMinutes: step.sourceDurationMinutes,
    equipment: step.equipment,
  }));
}

function headerIndex(lines, matcher) {
  return lines.findIndex(line => matcher.test(tidy(line).replace(/:$/, '')));
}

export function parsePastedRecipe(sourceText, sourceUrl = '') {
  const lines = String(sourceText ?? '').replace(/\r/g, '').split('\n').map(line => line.trim());
  const useful = lines.filter(Boolean);
  const title = (useful[0] ?? 'Untitled recipe').replace(/^#{1,6}\s*/, '').trim();
  const ingredientHeader = headerIndex(lines, INGREDIENT_HEADER);
  const directionHeader = headerIndex(lines, DIRECTION_HEADER);

  let ingredientLines = [];
  let directionLines = [];
  if (ingredientHeader >= 0) {
    const end = directionHeader > ingredientHeader ? directionHeader : lines.length;
    ingredientLines = lines.slice(ingredientHeader + 1, end);
  }
  if (directionHeader >= 0) directionLines = lines.slice(directionHeader + 1);

  const yieldLine = useful.find(line => /\b(?:yield|serves?|makes?)\b/i.test(line)) ?? '';
  const yieldData = parseYield(yieldLine.replace(/^(?:yield|serves?|makes?)\s*:?\s*/i, ''));
  const ingredients = parseGroupedLines(cleanListLines(ingredientLines), 'ingredient');
  const directions = parseGroupedLines(directionLines, 'direction');
  const warnings = [];
  if (!yieldData.yieldText) warnings.push('No yield found. Add a serving count if you know it.');
  if (ingredients.length === 0) warnings.push('No ingredient lines were detected. Add them in the review form.');
  if (directions.length === 0) warnings.push('No direction steps were detected. Add them in the review form.');

  return {
    id: makeId(),
    title: title || 'Untitled recipe',
    sourceUrl,
    sourceType: 'pasted-text',
    sourceText: String(sourceText ?? ''),
    yieldText: yieldData.yieldText,
    baseServings: yieldData.baseServings,
    ingredients,
    directions,
    notes: '',
    equipment: [],
    warnings,
    needsReview: true,
  };
}

function collectJsonLd(document) {
  const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
  for (const script of scripts) {
    try {
      const node = findRecipeNode(JSON.parse(script.textContent));
      if (node) return node;
    } catch {
      // A page can contain unrelated or invalid JSON-LD; continue to the next block.
    }
  }
  return null;
}

function normalizeEquipment(value) {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return values.map(schemaText).filter(Boolean);
}

function fromSchema(node, sourceUrl) {
  const yieldData = parseYield(node.recipeYield);
  const ingredients = ingredientsFromSchema(node.recipeIngredient);
  const directions = directionsFromSchema(node.recipeInstructions);
  const equipment = normalizeEquipment(node.tool ?? node.equipment);
  const warnings = [];
  if (!yieldData.yieldText) warnings.push('The source did not publish a yield.');
  if (!ingredients.length) warnings.push('No ingredient lines were found in the recipe markup.');
  if (!directions.length) warnings.push('No direction steps were found in the recipe markup.');
  if (directions.some(step => !step.sourceDurationMinutes)) warnings.push('Step durations were not available for every direction.');

  return {
    id: makeId(),
    title: tidy(node.name) || 'Untitled recipe',
    sourceUrl,
    sourceType: 'recipe-url',
    sourceText: JSON.stringify(node, null, 2),
    yieldText: yieldData.yieldText,
    baseServings: yieldData.baseServings,
    ingredients,
    directions,
    notes: Array.isArray(node.recipeNotes) ? node.recipeNotes.map(schemaText).filter(Boolean).join('\n') : schemaText(node.recipeNotes),
    equipment,
    prepTime: tidy(node.prepTime),
    cookTime: tidy(node.cookTime),
    totalTime: tidy(node.totalTime),
    warnings,
    needsReview: true,
  };
}

function isPrivateLiteral(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [a, b] = octets;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function validateRecipeUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a complete recipe URL beginning with https:// or http://.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https recipe links are supported.');
  if (isPrivateLiteral(url.hostname)) throw new Error('Local and private network addresses cannot be imported.');
  if (!url.hostname.includes('.') && !/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) throw new Error('Enter a public recipe website address.');
  return url;
}

export async function importRecipeUrl(value) {
  const url = validateRecipeUrl(value);
  let response;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15_000);
  try {
    response = await fetch('/api/import-recipe', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url.href }),
      signal: controller.signal,
    });
  } catch {
    throw new Error(controller.signal.aborted
      ? 'The recipe page took too long to load. Paste the recipe text instead.'
      : 'MealPlanner’s recipe import service could not be reached. Start the app with `node server.cjs` or deploy its API function.');
  } finally {
    window.clearTimeout(timeoutId);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || `Recipe import failed (${response.status}). Paste the recipe text instead.`);
  if (typeof result?.html !== 'string') throw new Error('The recipe import service returned no webpage content. Paste the recipe text instead.');

  const html = result.html;
  const document = new DOMParser().parseFromString(html, 'text/html');
  const finalUrl = validateRecipeUrl(result.finalUrl || url.href);
  const node = collectJsonLd(document);
  if (node) return fromSchema(node, finalUrl.href);

  const article = document.querySelector('article') ?? document.querySelector('main') ?? document.body;
  const text = article?.innerText?.trim() || article?.textContent?.trim() || '';
  if (text.length < 80) throw new Error('No usable recipe text was found. Paste the recipe text instead.');
  const draft = parsePastedRecipe(text, finalUrl.href);
  draft.sourceType = 'recipe-url-page-text';
  draft.title = tidy(document.querySelector('h1')?.textContent) || draft.title;
  draft.sourceAttribution = finalUrl.hostname.replace(/^www\./, '');
  return draft;
}

export function recipeEditorText(recipe, field) {
  if (field === 'ingredients' || field === 'directions') {
    const lines = [];
    let previousSection = 'Main';
    const items = field === 'ingredients' ? recipe.ingredients ?? [] : recipe.directions ?? [];
    for (const item of items) {
      const section = item.section || 'Main';
      if (section !== 'Main' && section !== previousSection) lines.push(`${section}:`);
      lines.push(field === 'ingredients' ? item.originalLine ?? item.text ?? '' : item.text ?? item.sourceText ?? '');
      previousSection = section;
    }
    return lines.join('\n');
  }
  return '';
}

export function recipeFromEditor(draft, dinnerId, values) {
  const parsed = parsePastedRecipe(`${values.title}\n\nYield: ${values.yieldText}\n\nIngredients\n${values.ingredients}\n\nInstructions\n${values.directions}`, values.sourceUrl);
  const priorIngredients = draft.ingredients ?? [];
  const priorDirections = draft.directions ?? [];
  const preserveLines = (items, prior, textKey) => items.map(item => {
    const previous = prior.find(candidate => (candidate[textKey] ?? candidate.text) === item.text);
    return previous ? { ...item, id: previous.id, sourceText: previous.sourceText ?? item.sourceText } : item;
  });
  const retainedWarnings = (draft.warnings ?? []).filter(warning => !(
    (/no yield/i.test(warning) && values.yieldText.trim()) ||
    (/no ingredient lines/i.test(warning) && parsed.ingredients.length) ||
    (/no direction steps/i.test(warning) && parsed.directions.length)
  ));
  return {
    ...draft,
    dinnerId,
    multiplier: Number(draft.multiplier) > 0 ? Number(draft.multiplier) : 1,
    title: values.title.trim() || draft.title,
    sourceUrl: values.sourceUrl.trim(),
    yieldText: values.yieldText.trim(),
    baseServings: values.baseServings ? Number(values.baseServings) : parsed.baseServings,
    ingredients: preserveLines(parsed.ingredients, priorIngredients, 'originalLine'),
    directions: preserveLines(parsed.directions, priorDirections, 'sourceText').map((step, index) => {
      const previous = priorDirections.find(candidate => candidate.id === step.id);
      const unchanged = previous && previous.text === step.text;
      return {
        ...step,
        sourceDurationMinutes: unchanged ? previous.sourceDurationMinutes ?? null : null,
        equipment: unchanged ? previous.equipment ?? [] : [],
        position: index,
      };
    }),
    notes: String(values.notes ?? '').trim(),
    equipment: String(values.equipment ?? '').split('\n').map(tidy).filter(Boolean),
    updatedAt: new Date().toISOString(),
    warnings: [...new Set([
      ...retainedWarnings,
      ...(!values.yieldText.trim() ? ['No yield found. Add a serving count if you know it.'] : []),
      ...(parsed.ingredients.length === 0 ? ['No ingredient lines were added.'] : []),
      ...(parsed.directions.length === 0 ? ['No direction steps were added.'] : []),
    ])],
    needsReview: false,
  };
}

