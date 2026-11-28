import { localStore } from './db.js';
import { importRecipeUrl, parsePastedRecipe, recipeEditorText, recipeFromEditor } from './recipe-parser.js';
import { buildGroceryRows, createManualGroceryItem, scaleDirectionText } from './groceries.js';
import { parseIngredientLine } from './ingredients.js';
import { buildScheduleTasks, draftSchedule, durationLabel } from './scheduler.js';

const state = {
  dinners: [],
  selectedDinnerId: null,
  activeView: 'recipes',
  recipeMode: 'link',
  recipeDraft: null,
  recipeError: '',
  recipeMessage: '',
  recipes: [],
  activeStoreFilter: 'all',
  scheduleMode: 'overview',
  scheduleTimeMode: 'clock',
  scheduleSelectedTaskId: null,
};

const elements = {
  dinnerList: document.querySelector('#dinner-list'),
  dinnerCount: document.querySelector('#dinner-count'),
  dinnerDialog: document.querySelector('#dinner-dialog'),
  dinnerForm: document.querySelector('#dinner-form'),
  dinnerName: document.querySelector('#dinner-name'),
  serveDate: document.querySelector('#serve-date'),
  serveTime: document.querySelector('#serve-time'),
  formError: document.querySelector('#form-error'),
  cardTemplate: document.querySelector('#dinner-card-template'),
  selectedDinner: document.querySelector('#selected-dinner'),
  selectedTitle: document.querySelector('#selected-title'),
  selectedMeta: document.querySelector('#selected-meta'),
  planPlaceholder: document.querySelector('#plan-placeholder'),
};

const viewContent = {
  recipes: {
    title: 'Bring your recipes together',
    body: 'Add recipes from a link or paste their text to start building this dinner.',
  },
  shopping: {
    title: 'Your shopping list will take shape here',
    body: 'As recipes are added, MealPlanner will collect the ingredients and show what each dish needs.',
  },
  prep: {
    title: 'Make-ahead work has a place',
    body: 'Move eligible tasks into a separately timed Prep Session when you are ready to build the plan.',
  },
  cook: {
    title: 'A clear path to serving',
    body: 'The Cook view will organize the active steps, waits, and checkpoints around your serving time.',
  },
};
const STORE_FILTERS = [
  ['all', 'All items'], ['unassigned', 'Unassigned'], ['Harris Teeter', 'Harris Teeter'],
  ['Trader Joe’s', 'Trader Joe’s'], ['Costco', 'Costco'], ['Other', 'Other'], ['home', 'Have at home'],
];
const STORE_OPTIONS = ['', 'Harris Teeter', 'Trader Joe’s', 'Costco', 'Other', 'Have at home'];

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatDinnerDate(dinner) {
  if (!dinner.date) return { month: 'PLAN', day: '—', meta: dinner.serveTime ? `Serve at ${formatTime(dinner.serveTime)}` : 'Date and time not set' };

  const [year, month, day] = dinner.date.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date).toUpperCase();
  const dayLabel = new Intl.DateTimeFormat(undefined, { day: 'numeric' }).format(date);
  const dateLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(date);
  const meta = dinner.serveTime ? `${dateLabel} · Serve at ${formatTime(dinner.serveTime)}` : dateLabel;
  return { month: monthLabel, day: dayLabel, meta };
}

function formatTime(value) {
  if (!value) return '';
  const [hour, minute] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function renderEmptyDinners() {
  const empty = makeElement('div', 'empty-state');
  const illustration = makeElement('div', 'empty-illustration');
  illustration.setAttribute('aria-hidden', 'true');
  illustration.innerHTML = '<svg viewBox="0 0 40 40"><path d="M8 11h24v22H8zM13 7v8M27 7v8M8 18h24M14 24h4M22 24h4M14 29h4"/><path d="M27 29h.01"/></svg>';

  const copy = makeElement('div', 'empty-copy');
  copy.append(makeElement('h3', '', 'A good dinner starts with a little plan.'));
  copy.append(makeElement('p', '', 'Create a dinner for a weeknight, a celebration, or just because. Add recipes whenever you’re ready.'));

  const button = makeElement('button', 'button button-primary');
  button.type = 'button';
  button.dataset.action = 'new-dinner';
  button.append(document.createTextNode('Plan your first dinner '));
  const arrow = makeElement('span', '', '→');
  arrow.setAttribute('aria-hidden', 'true');
  button.append(arrow);

  empty.append(illustration, copy, button);
  elements.dinnerList.replaceChildren(empty);
}

function renderDinnerCards() {
  elements.dinnerCount.textContent = `${state.dinners.length} ${state.dinners.length === 1 ? 'plan' : 'plans'}`;

  if (state.dinners.length === 0) {
    renderEmptyDinners();
    return;
  }

  const list = document.createDocumentFragment();
  const template = elements.cardTemplate.content.querySelector('.dinner-card');

  for (const dinner of state.dinners) {
    const card = template.cloneNode(true);
    card.dataset.dinnerId = dinner.id;
    if (dinner.id === state.selectedDinnerId) card.classList.add('is-selected');

    const date = formatDinnerDate(dinner);
    card.querySelector('.date-month').textContent = date.month;
    card.querySelector('.date-day').textContent = date.day;
    card.querySelector('.dinner-title').textContent = dinner.name;
    card.querySelector('.dinner-meta').textContent = date.meta;
    const openButton = card.querySelector('.card-arrow');
    openButton.dataset.action = 'open-dinner';
    openButton.dataset.dinnerId = dinner.id;
    openButton.setAttribute('aria-label', `Open ${dinner.name}`);
    list.append(card);
  }

  elements.dinnerList.replaceChildren(list);
}

function renderPlan() {
  const dinner = state.dinners.find(item => item.id === state.selectedDinnerId);
  elements.selectedDinner.hidden = !dinner;
  if (!dinner) return;

  const date = formatDinnerDate(dinner);
  elements.selectedTitle.textContent = dinner.name;
  elements.selectedMeta.textContent = date.meta;

  for (const tab of elements.selectedDinner.querySelectorAll('[data-view]')) {
    const isActive = tab.dataset.view === state.activeView;
    tab.classList.toggle('is-active', isActive);
    if (isActive) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }

  if (state.activeView === 'recipes') {
    void renderRecipes(dinner);
    return;
  }

  if (state.activeView === 'shopping') {
    void renderShopping(dinner);
    return;
  }

  if (state.activeView === 'prep' || state.activeView === 'cook') {
    void renderSchedule(dinner, state.activeView);
    return;
  }

  elements.planPlaceholder.classList.remove('is-recipe-view');
  const copy = viewContent[state.activeView] ?? viewContent.recipes;
  const content = document.createElement('div');
  content.append(makeElement('strong', '', copy.title));
  content.append(makeElement('p', '', copy.body));
  elements.planPlaceholder.replaceChildren(content);
}

function makeField(labelText, input, className = '') {
  const wrapper = makeElement('div', className);
  const label = makeElement('label', 'field-label', labelText);
  label.htmlFor = input.id;
  wrapper.append(label, input);
  return wrapper;
}

function appendRecipeImport(workspace) {
  const intro = makeElement('div', 'recipe-page-intro');
  intro.append(makeElement('h3', '', 'Add recipes to this dinner'));
  intro.append(makeElement('p', '', 'Use a recipe link when the page allows it, or paste the recipe text. Review the details before they become part of your plan.'));
  workspace.append(intro);

  const modes = makeElement('div', 'import-mode-tabs');
  modes.setAttribute('role', 'tablist');
  modes.setAttribute('aria-label', 'Recipe import method');
  for (const [mode, label] of [['link', 'Recipe link'], ['paste', 'Paste text']]) {
    const button = makeElement('button', `import-mode${state.recipeMode === mode ? ' is-active' : ''}`, label);
    button.type = 'button';
    button.dataset.importMode = mode;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(state.recipeMode === mode));
    modes.append(button);
  }
  workspace.append(modes);

  const linkPanel = makeElement('form', 'import-panel');
  linkPanel.id = 'recipe-link-form';
  linkPanel.hidden = state.recipeMode !== 'link';
  const link = document.createElement('input');
  link.id = 'recipe-url-input';
  link.name = 'url';
  link.type = 'url';
  link.className = 'text-input';
  link.placeholder = 'https://example.com/your-recipe';
  link.autocomplete = 'url';
  link.required = true;
  linkPanel.append(makeField('Recipe webpage URL', link, 'import-url-field'));
  const linkHelp = makeElement('p', 'field-help', 'MealPlanner fetches recipe pages through its import service. If a site blocks the request, paste the recipe text instead.');
  linkPanel.append(linkHelp);
  const linkButton = makeElement('button', 'button button-primary', 'Read recipe link');
  linkButton.type = 'submit';
  linkButton.dataset.role = 'import-link';
  linkPanel.append(linkButton);
  workspace.append(linkPanel);

  const pastePanel = makeElement('form', 'import-panel');
  pastePanel.id = 'recipe-paste-form';
  pastePanel.hidden = state.recipeMode !== 'paste';
  const sourceUrl = document.createElement('input');
  sourceUrl.id = 'recipe-paste-url';
  sourceUrl.name = 'sourceUrl';
  sourceUrl.type = 'url';
  sourceUrl.className = 'text-input';
  sourceUrl.placeholder = 'Optional source link';
  pastePanel.append(makeField('Recipe source (optional)', sourceUrl));
  const text = document.createElement('textarea');
  text.id = 'recipe-paste-text';
  text.name = 'recipeText';
  text.className = 'text-input textarea-input';
  text.placeholder = 'Paste the recipe title, ingredients, and directions…';
  text.required = true;
  pastePanel.append(makeField('Recipe text', text, 'paste-text-field'));
  const pasteButton = makeElement('button', 'button button-primary', 'Review pasted recipe');
  pasteButton.type = 'submit';
  pastePanel.append(pasteButton);
  workspace.append(pastePanel);

  if (state.recipeError) {
    const error = makeElement('p', 'recipe-feedback is-error', state.recipeError);
    error.setAttribute('role', 'alert');
    workspace.append(error);
  }
  if (state.recipeMessage) {
    const message = makeElement('p', 'recipe-feedback is-success', state.recipeMessage);
    message.setAttribute('role', 'status');
    workspace.append(message);
  }
}

function appendRecipeReview(workspace, dinner) {
  const draft = state.recipeDraft;
  const review = makeElement('form', 'recipe-review-form');
  review.id = 'recipe-review-form';
  review.noValidate = true;
  const heading = makeElement('div', 'review-heading');
  heading.append(makeElement('div', 'review-icon', '✓'));
  const headingCopy = makeElement('div');
  headingCopy.append(makeElement('h3', '', 'Review this recipe'));
  headingCopy.append(makeElement('p', '', 'Check the imported details and make corrections before saving.'));
  heading.append(headingCopy);
  review.append(heading);
  review.append(makeElement('p', 'review-required-note', '* Required before saving'));
  if (state.recipeError) {
    const message = makeElement('p', 'recipe-feedback is-error', state.recipeError);
    message.setAttribute('role', 'alert');
    review.append(message);
  }

  if (draft.warnings?.length) {
    const warningBox = makeElement('div', 'review-warnings');
    warningBox.append(makeElement('strong', '', 'A few details need a look'));
    const list = document.createElement('ul');
    for (const warning of draft.warnings) list.append(makeElement('li', '', warning));
    warningBox.append(list);
    review.append(warningBox);
  }

  const title = document.createElement('input');
  title.id = 'review-title';
  title.name = 'title';
  title.className = 'text-input';
  title.value = draft.title ?? '';
  title.required = true;
  title.dataset.requiredRecipeField = 'true';
  title.maxLength = 160;
  review.append(makeField('Recipe title', title));

  const sourceUrl = document.createElement('input');
  sourceUrl.id = 'review-source-url';
  sourceUrl.name = 'sourceUrl';
  sourceUrl.type = 'url';
  sourceUrl.className = 'text-input';
  sourceUrl.value = draft.sourceUrl ?? '';
  review.append(makeField('Source link', sourceUrl, 'review-source-field'));

  const yieldRow = makeElement('div', 'field-grid review-yield-row');
  const yieldText = document.createElement('input');
  yieldText.id = 'review-yield';
  yieldText.name = 'yieldText';
  yieldText.className = 'text-input';
  yieldText.value = draft.yieldText ?? '';
  yieldText.placeholder = 'e.g. 8 servings';
  yieldRow.append(makeField('Published yield', yieldText));
  const servings = document.createElement('input');
  servings.id = 'review-servings';
  servings.name = 'baseServings';
  servings.className = 'text-input';
  servings.type = 'number';
  servings.min = '0.1';
  servings.step = 'any';
  servings.value = draft.baseServings ?? '';
  servings.placeholder = 'Optional';
  yieldRow.append(makeField('Serving count', servings));
  review.append(yieldRow);

  const ingredients = document.createElement('textarea');
  ingredients.id = 'review-ingredients';
  ingredients.name = 'ingredients';
  ingredients.className = 'text-input textarea-input review-textarea';
  ingredients.value = recipeEditorText(draft, 'ingredients');
  ingredients.placeholder = 'List each ingredient on its own line';
  ingredients.required = true;
  ingredients.dataset.requiredRecipeField = 'true';
  review.append(makeField('Ingredients', ingredients, 'review-textarea-field'));

  const directions = document.createElement('textarea');
  directions.id = 'review-directions';
  directions.name = 'directions';
  directions.className = 'text-input textarea-input review-textarea';
  directions.value = recipeEditorText(draft, 'directions');
  directions.placeholder = 'Write each step on its own line';
  directions.required = true;
  directions.dataset.requiredRecipeField = 'true';
  review.append(makeField('Directions', directions, 'review-textarea-field'));

  const equipment = document.createElement('textarea');
  equipment.id = 'review-equipment';
  equipment.name = 'equipment';
  equipment.className = 'text-input textarea-input equipment-input';
  equipment.value = (draft.equipment ?? []).join('\n');
  equipment.placeholder = 'Optional; one item per line';
  review.append(makeField('Equipment (if published)', equipment, 'review-textarea-field'));

  const notes = document.createElement('textarea');
  notes.id = 'review-notes';
  notes.name = 'notes';
  notes.className = 'text-input textarea-input equipment-input';
  notes.value = draft.notes ?? '';
  notes.placeholder = 'Optional source notes';
  review.append(makeField('Notes', notes, 'review-textarea-field'));

  const actions = makeElement('div', 'review-actions');
  const cancel = makeElement('button', 'button button-quiet', 'Cancel');
  cancel.type = 'button';
  cancel.dataset.action = 'cancel-recipe-review';
  const save = makeElement('button', 'button button-primary', draft.updatedAt ? 'Save changes' : 'Save recipe');
  save.type = 'submit';
  actions.append(cancel, save);
  review.append(actions);
  workspace.append(review);
}

function appendSavedRecipes(workspace, dinnerId) {
  const heading = makeElement('div', 'saved-recipes-heading');
  heading.append(makeElement('h3', '', 'In this dinner'));
  heading.append(makeElement('span', 'count-label', `${state.recipes.length} ${state.recipes.length === 1 ? 'recipe' : 'recipes'}`));
  workspace.append(heading);

  if (state.recipes.length === 0) {
    const empty = makeElement('p', 'no-recipes-yet', 'Your recipes will appear here after you review and save them.');
    workspace.append(empty);
    return;
  }

  const list = makeElement('div', 'saved-recipes-list');
  for (const recipe of state.recipes) {
    if (recipe.dinnerId !== dinnerId) continue;
    const card = makeElement('article', 'saved-recipe-card');
    const titleRow = makeElement('div', 'saved-recipe-title-row');
    const titleCopy = makeElement('div');
    titleCopy.append(makeElement('h4', '', recipe.title));
    const sourceLabel = recipe.sourceAttribution || (recipe.sourceUrl ? new URL(recipe.sourceUrl).hostname.replace(/^www\./, '') : 'Pasted text');
    let source;
    if (recipe.sourceUrl) {
      source = makeElement('a', 'saved-recipe-source', sourceLabel);
      source.href = recipe.sourceUrl;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
    } else source = makeElement('p', 'saved-recipe-source', sourceLabel);
    titleCopy.append(source);
    const edit = makeElement('button', 'button button-quiet button-edit', 'Edit');
    edit.type = 'button';
    edit.dataset.action = 'edit-recipe';
    edit.dataset.recipeId = recipe.id;
    titleRow.append(titleCopy, edit);
    card.append(titleRow);

    const detailRow = makeElement('div', 'saved-recipe-details');
    const yieldText = recipe.yieldText || 'Yield not provided';
    detailRow.append(makeElement('span', '', yieldText));
    detailRow.append(makeElement('span', '', `${recipe.ingredients?.length ?? 0} ingredients`));
    detailRow.append(makeElement('span', '', `${recipe.directions?.length ?? 0} steps`));
    card.append(detailRow);

    const scaleRow = makeElement('div', 'recipe-scale-row');
    const scaleLabel = makeElement('span', 'scale-label', 'Scale');
    scaleRow.append(scaleLabel);
    for (const factor of [0.5, 1, 2]) {
      const scaleButton = makeElement('button', `scale-button${(Number(recipe.multiplier) || 1) === factor ? ' is-active' : ''}`, `${factor}×`);
      scaleButton.type = 'button';
      scaleButton.dataset.action = 'scale-recipe';
      scaleButton.dataset.recipeId = recipe.id;
      scaleButton.dataset.factor = String(factor);
      scaleRow.append(scaleButton);
    }
    const custom = document.createElement('input');
    custom.type = 'number'; custom.min = '0.1'; custom.max = '100'; custom.step = 'any';
    custom.value = String(Number(recipe.multiplier) || 1); custom.setAttribute('aria-label', `Custom scale for ${recipe.title}`);
    custom.className = 'scale-input'; custom.dataset.recipeId = recipe.id;
    const customButton = makeElement('button', 'button button-quiet scale-apply', 'Apply');
    customButton.type = 'button'; customButton.dataset.action = 'scale-custom'; customButton.dataset.recipeId = recipe.id;
    scaleRow.append(custom, customButton);
    const multiplier = Number(recipe.multiplier) || 1;
    const servings = recipe.baseServings ? ` · ${Number((recipe.baseServings * multiplier).toFixed(2))} servings` : '';
    scaleRow.append(makeElement('span', 'scaled-yield', `${multiplier}×${servings}`));
    card.append(scaleRow);

    if (recipe.directions?.length) {
      const steps = makeElement('details', 'scaled-steps');
      steps.append(makeElement('summary', '', 'Scaled cooking steps'));
      const ingredientNames = (recipe.ingredients ?? []).map(item => (item.parsedQuantity ?? parseIngredientLine(item.originalLine ?? item.text)).canonicalName).filter(Boolean);
      const ambiguous = ingredientNames.some((name, index) => ingredientNames.indexOf(name) !== index);
      if (ambiguous && multiplier !== 1) steps.append(makeElement('p', 'scaling-note', 'Repeated ingredient lines can make a direction amount ambiguous. Check these scaled steps against the recipe.'));
      const stepList = makeElement('ol');
      for (const direction of recipe.directions) stepList.append(makeElement('li', '', scaleDirectionText(direction.text, recipe.ingredients, multiplier)));
      steps.append(stepList);
      card.append(steps);
    }

    if (recipe.warnings?.length) {
      const warning = makeElement('p', 'saved-recipe-warning', recipe.warnings[0]);
      card.append(warning);
    }
    list.append(card);
  }
  workspace.append(list);
}

async function renderRecipes(dinner) {
  const dinnerId = dinner.id;
  let recipes;
  try {
    recipes = await localStore.listForDinner('recipes', dinnerId);
  } catch (error) {
    if (state.selectedDinnerId === dinnerId && state.activeView === 'recipes') showStorageError(error);
    return;
  }
  if (state.selectedDinnerId !== dinnerId || state.activeView !== 'recipes') return;

  state.recipes = recipes.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const workspace = makeElement('div', 'recipe-workspace');
  if (state.recipeDraft) appendRecipeReview(workspace, dinner);
  else {
    appendRecipeImport(workspace);
    appendSavedRecipes(workspace, dinnerId);
  }
  elements.planPlaceholder.classList.add('is-recipe-view');
  elements.planPlaceholder.replaceChildren(workspace);
}

async function setRecipeMultiplier(recipeId, rawFactor) {
  const factor = Number(rawFactor);
  if (!Number.isFinite(factor) || factor <= 0 || factor > 100) return;
  const recipe = await localStore.get('recipes', recipeId);
  if (!recipe || recipe.dinnerId !== state.selectedDinnerId) return;
  await localStore.save('recipes', { ...recipe, multiplier: factor, updatedAt: new Date().toISOString() });
  const dinner = state.dinners.find(item => item.id === state.selectedDinnerId);
  if (dinner && state.activeView === 'recipes') await renderRecipes(dinner);
}

function makeStoreSelect(item) {
  const select = document.createElement('select');
  select.className = 'grocery-store-select';
  select.setAttribute('aria-label', `Store for ${item.name}`);
  select.dataset.itemId = item.id;
  for (const optionValue of STORE_OPTIONS) {
    const option = document.createElement('option');
    option.value = optionValue;
    option.textContent = optionValue || 'Choose store';
    option.selected = item.store === optionValue;
    select.append(option);
  }
  return select;
}

async function renderShopping(dinner) {
  const dinnerId = dinner.id;
  const workspace = makeElement('div', 'shopping-workspace');
  const heading = makeElement('div', 'shopping-heading');
  heading.append(makeElement('div', '', ''));
  const titleBlock = heading.firstChild;
  titleBlock.append(makeElement('h3', '', 'Shopping list'));
  titleBlock.append(makeElement('p', '', 'Ingredients combine across recipes; each item keeps its recipe sources.'));
  workspace.append(heading);
  elements.planPlaceholder.classList.add('is-recipe-view');
  elements.planPlaceholder.replaceChildren(workspace);

  try {
    const [recipes, existing] = await Promise.all([
      localStore.listForDinner('recipes', dinnerId),
      localStore.listForDinner('groceryItems', dinnerId),
    ]);
    if (state.selectedDinnerId !== dinnerId || state.activeView !== 'shopping') return;
    const rows = buildGroceryRows(dinnerId, recipes, existing);
    for (const row of rows) await localStore.save('groceryItems', row);

    const filterBar = makeElement('div', 'shopping-filters');
    for (const [filter, label] of STORE_FILTERS) {
      const button = makeElement('button', `shopping-filter${state.activeStoreFilter === filter ? ' is-active' : ''}`, label);
      button.type = 'button'; button.dataset.action = 'filter-store'; button.dataset.filter = filter;
      filterBar.append(button);
    }
    workspace.append(filterBar);

    const manualForm = makeElement('form', 'manual-item-form');
    manualForm.id = 'manual-grocery-form';
    const name = document.createElement('input'); name.className = 'text-input'; name.name = 'name'; name.placeholder = 'Add an item'; name.maxLength = 120; name.required = true;
    const quantity = document.createElement('input'); quantity.className = 'text-input'; quantity.name = 'quantity'; quantity.placeholder = 'Quantity (optional)'; quantity.maxLength = 80;
    const add = makeElement('button', 'button button-primary', 'Add item'); add.type = 'submit';
    manualForm.append(name, quantity, add); workspace.append(manualForm);

    let visible = rows.filter(item => item.active !== false);
    if (state.activeStoreFilter === 'unassigned') visible = visible.filter(item => !item.store);
    else if (state.activeStoreFilter === 'home') visible = visible.filter(item => item.store === 'Have at home');
    else if (state.activeStoreFilter !== 'all') visible = visible.filter(item => item.store === state.activeStoreFilter);
    const remaining = visible.filter(item => !item.checked).length;
    workspace.append(makeElement('p', 'shopping-summary', `${remaining} item${remaining === 1 ? '' : 's'} to get · ${visible.filter(item => item.checked).length} checked`));

    if (!visible.length) {
      workspace.append(makeElement('p', 'shopping-empty', recipes.length ? 'No items in this store yet. Assign items from another view or add what you need.' : 'Add a recipe or a manual item to start this list.'));
      return;
    }
    const byAisle = new Map();
    for (const item of visible) {
      const aisle = item.aisle || 'Other';
      if (!byAisle.has(aisle)) byAisle.set(aisle, []);
      byAisle.get(aisle).push(item);
    }
    const aisleOrder = ['Produce', 'Meat & seafood', 'Dairy & eggs', 'Bakery', 'Pantry', 'Frozen', 'Other'];
    for (const aisle of aisleOrder.filter(item => byAisle.has(item))) {
      const section = makeElement('section', 'shopping-aisle');
      section.append(makeElement('h4', '', aisle));
      for (const item of byAisle.get(aisle)) {
        const row = makeElement('article', `grocery-row${item.checked ? ' is-checked' : ''}${item.needsReview ? ' needs-review' : ''}`);
        const check = document.createElement('input'); check.type = 'checkbox'; check.checked = Boolean(item.checked); check.className = 'grocery-check'; check.dataset.itemId = item.id; check.setAttribute('aria-label', `Mark ${item.name} as ${item.checked ? 'not purchased' : 'purchased'}`);
        const details = makeElement('div', 'grocery-item-copy');
        const nameLine = makeElement('div', 'grocery-name-line'); nameLine.append(makeElement('strong', '', item.name));
        if (item.optional) nameLine.append(makeElement('span', 'optional-tag', 'Optional'));
        if (item.needsReview) nameLine.append(makeElement('span', 'review-tag', 'Quantity changed'));
        details.append(nameLine, makeElement('p', 'grocery-quantity', item.quantityText ?? 'Amount not specified'));
        if (item.contributions?.length) {
          const disclosure = makeElement('details', 'grocery-sources');
          disclosure.append(makeElement('summary', '', `${item.contributions.length} recipe ${item.contributions.length === 1 ? 'source' : 'sources'}`));
          const sourceList = makeElement('ul');
          for (const contribution of item.contributions) {
            const source = makeElement('li'); source.append(makeElement('strong', '', contribution.recipeTitle));
            source.append(document.createTextNode(`: ${contribution.scaledQuantity} — ${contribution.originalLine}`)); sourceList.append(source);
          }
          disclosure.append(sourceList); details.append(disclosure);
        }
        if (item.needsReview) {
          const reviewButton = makeElement('button', 'button button-quiet review-quantity-button', 'Review new amount');
          reviewButton.type = 'button'; reviewButton.dataset.action = 'review-quantity'; reviewButton.dataset.itemId = item.id; details.append(reviewButton);
        }
        const controls = makeElement('div', 'grocery-controls'); controls.append(makeStoreSelect(item));
        row.append(check, details, controls); section.append(row);
      }
      workspace.append(section);
    }
  } catch (error) {
    if (state.selectedDinnerId !== dinnerId || state.activeView !== 'shopping') return;
    const message = makeElement('div', 'storage-error', `Couldn’t build this shopping list. ${error.message || 'Refresh and try again.'}`);
    message.setAttribute('role', 'alert'); workspace.append(message);
  }
}

function localDateTimeValue(value) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return '';
  const part = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}

function parseSessionDate(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function dinnerServeAt(dinner) {
  if (!dinner.date || !dinner.serveTime) return null;
  return `${dinner.date}T${dinner.serveTime}:00`;
}

function formatClock(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date) : 'Time not set';
}

function taskScheduleTime(value) {
  if (state.activeView !== 'cook') return formatClock(value);
  const dinner = state.dinners.find(item => item.id === state.selectedDinnerId);
  const serveAt = dinner ? new Date(dinnerServeAt(dinner)).getTime() : NaN;
  return Number.isFinite(serveAt) ? scheduleTimeLabel(new Date(value).getTime(), serveAt) : formatClock(value);
}

function renderTaskCard(task, allTasks = []) {
  const article = makeElement('article', `schedule-task${task.scheduleState === 'conflict' ? ' has-conflict' : ''}${task.alreadyPrepared ? ' is-prepared' : ''}`);
  const info = makeElement('div', 'schedule-task-info');
  const eyebrow = makeElement('p', 'schedule-task-meta', `${task.recipeTitle} · ${task.section} · ${task.engagement === 'passive' ? 'Passive wait' : 'Active work'}`);
  info.append(eyebrow, makeElement('strong', 'schedule-task-title', task.title));
  if (task.recommendedPrep && task.session === 'Cook') info.append(makeElement('span', 'recommended-prep-badge', 'Recommended Prep'));
  if (task.startAt && task.endAt) info.append(makeElement('p', 'schedule-task-time', `${taskScheduleTime(task.startAt)}–${taskScheduleTime(task.endAt)}`));
  const details = [durationLabel(task)];
  if (task.ovenTemperaturesF?.length) details.push(`Oven ${[...new Set(task.ovenTemperaturesF)].map(value => `${value}°F`).join(' → ')}`);
  else if (task.ovenTemperatureF) details.push(`Oven ${task.ovenTemperatureF}°F`);
  if (Number.isFinite(task.elapsedDurationMinutes)) details.push(`${Math.round(task.elapsedDurationMinutes)} min elapsed wait`);
  if (task.checkpoint) details.push('Checkpoint');
  info.append(makeElement('p', 'schedule-task-detail', details.join(' · ')));
  if (task.conflicts?.length) {
    const labels = task.conflicts.map(conflict => ({
      'active-step': 'Overlaps another active step',
      'oven-temperature': 'Conflicts with another oven temperature',
      prerequisite: 'A prerequisite finishes after this step starts',
      'prep-session': 'Falls outside the Prep Session',
      'serve-time': 'Finishes after serving time',
      'wait-minimum': 'Elapsed wait is shorter than the source minimum',
      'wait-maximum': 'Elapsed wait exceeds the source maximum',
    })[conflict.type] ?? conflict.type);
    info.append(makeElement('p', 'schedule-conflict-label', [...new Set(labels)].join(' · ')));
  } else if (task.scheduleState === 'conflict') {
    info.append(makeElement('p', 'schedule-conflict-label', 'No conflict-free time was found in the draft window.'));
  }
  for (const warning of task.warnings ?? []) info.append(makeElement('p', 'schedule-warning-label', warning));
  const successors = allTasks.filter(candidate => candidate.prerequisiteIds?.includes(task.id));
  const downstream = successors.find(candidate => candidate.session === 'Cook' && !candidate.alreadyPrepared);
  if (task.session === 'Prep' && downstream) info.append(makeElement('p', 'prerequisite-note', `Needed before ${taskScheduleTime(downstream.startAt)} in Cook`));
  const controls = makeElement('div', 'schedule-task-controls');
  if (task.alreadyPrepared) controls.append(makeElement('span', 'prepared-label', 'Already prepared'));
  else {
    const time = document.createElement('input'); time.type = 'datetime-local'; time.className = 'task-time-input'; time.dataset.taskId = task.id; time.value = localDateTimeValue(task.startAt); time.setAttribute('aria-label', `Start time for ${task.title}`);
    const duration = document.createElement('input'); duration.type = 'number'; duration.min = '1'; duration.max = '1440'; duration.value = String(task.plannedDurationMinutes); duration.className = 'task-duration-input'; duration.dataset.taskId = task.id; duration.setAttribute('aria-label', `Planned minutes for ${task.title}`);
    const durationLabelElement = makeElement('label', 'task-duration-control'); durationLabelElement.append(document.createTextNode('Minutes '), duration);
    controls.append(time, durationLabelElement);
    const move = makeElement('button', 'button button-quiet move-session-button', task.session === 'Cook' ? 'Move to Prep Session' : 'Return to Cook'); move.type = 'button'; move.dataset.action = 'move-task-session'; move.dataset.taskId = task.id; move.dataset.session = task.session === 'Cook' ? 'Prep' : 'Cook'; controls.append(move);
    const prepared = makeElement('button', 'button button-quiet mark-prepared-button', 'Already prepared'); prepared.type = 'button'; prepared.dataset.action = 'mark-prepared'; prepared.dataset.taskId = task.id; controls.append(prepared);
  }
  article.append(info, controls);
  return article;
}

function countdownLabel(value, serveAtMs) {
  const difference = serveAtMs - value;
  const totalMinutes = Math.round(Math.abs(difference) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const amount = [hours ? `${hours}h` : '', minutes || !hours ? `${minutes}m` : ''].filter(Boolean).join(' ');
  return difference > 30_000 ? `−${amount}` : difference < -30_000 ? `+${amount}` : '0 · Serve';
}

function scheduleTimeLabel(value, serveAtMs) {
  return state.scheduleTimeMode === 'countdown' ? countdownLabel(value, serveAtMs) : formatClock(value);
}

function ganttWrappedLines(value, width, font) {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return 1;
  context.font = font;
  return String(value ?? '').split(/\n/).reduce((total, paragraph) => {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) return total + 1;
    let lines = 1;
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > width) {
        lines += 1;
        line = word;
      } else line = candidate;
    }
    return total + lines;
  }, 0);
}

function appendScheduleGantt(workspace, tasks, dinner, allTasks) {
  const scheduled = tasks.filter(task => !task.alreadyPrepared && task.startAt && task.endAt && Number.isFinite(new Date(task.startAt).getTime()) && Number.isFinite(new Date(task.endAt).getTime()));
  const prepared = tasks.filter(task => task.alreadyPrepared);
  if (!scheduled.length) {
    workspace.append(makeElement('p', 'schedule-empty', prepared.length ? 'Every step in this schedule is already prepared.' : 'No scheduled steps have a time yet.'));
  } else {
    const recipeColumns = new Map();
    for (const task of scheduled) {
      if (!recipeColumns.has(task.recipeId)) recipeColumns.set(task.recipeId, { title: task.recipeTitle, tasks: [] });
      recipeColumns.get(task.recipeId).tasks.push(task);
    }
    const firstSequence = column => Math.min(...column.tasks.map(task => Number(task.sequence ?? task.position ?? 0)));
    const orderedRecipeColumns = [...recipeColumns.entries()].sort((a, b) => firstSequence(a[1]) - firstSequence(b[1]));
    const serveAtMs = new Date(dinnerServeAt(dinner)).getTime();
    const items = scheduled.map(task => ({
      task,
      start: new Date(task.startAt).getTime(),
      end: new Date(task.endAt).getTime(),
    }));
    const earliest = Math.min(...items.map(item => item.start));
    const latest = Math.max(serveAtMs, ...items.map(item => item.end));
    const tickMs = 30 * 60_000;
    const axisStart = Math.floor(earliest / tickMs) * tickMs;
    const axisEnd = Math.ceil(latest / tickMs) * tickMs;
    const totalMinutes = Math.max(30, (axisEnd - axisStart) / 60_000);
    const pixelsPerMinute = Math.min(1.5, Math.max(0.75, 375 / totalMinutes));
    const points = [...new Set([axisStart, axisEnd, ...items.flatMap(item => [item.start, item.end])])].sort((a, b) => a - b);
    const segments = points.slice(0, -1).map((start, index) => ({ start, end: points[index + 1], pixels: ((points[index + 1] - start) / 60_000) * pixelsPerMinute }));
    const segmentIndex = new Map(points.map((point, index) => [point, index]));
    const bottomsByRecipe = new Map();
    const sorted = [...items].sort((a, b) => a.start - b.start || a.task.position - b.task.position);
    for (const item of sorted) {
      const laneBottoms = bottomsByRecipe.get(item.task.recipeId) ?? [];
      let track = laneBottoms.findIndex(bottom => bottom <= item.start);
      if (track < 0) track = laneBottoms.length;
      laneBottoms[track] = item.end;
      bottomsByRecipe.set(item.task.recipeId, laneBottoms);
      item.track = track;
    }
    const columnWidth = Math.max(240, (workspace.clientWidth - 78) / orderedRecipeColumns.length);
    const fontFamily = getComputedStyle(workspace).fontFamily || 'sans-serif';
    for (const item of items) {
      const task = item.task;
      const trackCount = Math.max(1, bottomsByRecipe.get(task.recipeId)?.length ?? 1);
      const textWidth = Math.max(24, columnWidth / trackCount - 26);
      const titleLines = ganttWrappedLines(task.title, textWidth, `700 10px ${fontFamily}`);
      const timeLabel = `${scheduleTimeLabel(item.start, serveAtMs)}–${scheduleTimeLabel(item.end, serveAtMs)}`;
      const timeLines = ganttWrappedLines(timeLabel, textWidth, `700 9px ${fontFamily}`);
      const detail = [durationLabel(task), task.engagement === 'passive' ? 'Passive wait' : 'Active work'];
      if (task.ovenTemperaturesF?.length) detail.push(`Oven ${[...new Set(task.ovenTemperaturesF)].map(value => `${value}°F`).join(' → ')}`);
      else if (task.ovenTemperatureF) detail.push(`Oven ${task.ovenTemperatureF}°F`);
      const detailLines = state.scheduleMode === 'detailed' ? ganttWrappedLines(detail.join(' · '), textWidth, `400 8px ${fontFamily}`) : 0;
      const conflictLines = task.conflicts?.length || task.scheduleState === 'conflict' ? ganttWrappedLines('Needs attention', textWidth, `800 8px ${fontFamily}`) : 0;
      item.minimumHeight = 12 + timeLines * 11 + titleLines * 13 + detailLines * 10 + conflictLines * 10 + (state.scheduleMode === 'detailed' ? 11 : 6);
    }
    for (let pass = 0; pass < 30; pass += 1) {
      let changed = false;
      for (const item of items) {
        const first = segmentIndex.get(item.start);
        const last = segmentIndex.get(item.end);
        const covered = segments.slice(first, last);
        const current = covered.reduce((sum, segment) => sum + segment.pixels, 0);
        if (current + 0.5 >= item.minimumHeight || !covered.length) continue;
        const base = covered.reduce((sum, segment) => sum + (segment.end - segment.start), 0);
        const deficit = item.minimumHeight - current;
        for (const segment of covered) segment.pixels += deficit * ((segment.end - segment.start) / base);
        changed = true;
      }
      if (!changed) break;
    }
    const yByTime = new Map([[axisStart, 0]]);
    let chartHeight = 0;
    for (const segment of segments) {
      chartHeight += segment.pixels;
      yByTime.set(segment.end, chartHeight);
    }
    chartHeight = Math.max(250, chartHeight + 14);
    const yAt = value => {
      if (yByTime.has(value)) return yByTime.get(value);
      const index = segments.findIndex(segment => value >= segment.start && value <= segment.end);
      if (index < 0) return value < axisStart ? 0 : chartHeight;
      const segment = segments[index];
      return yByTime.get(segment.start) + segment.pixels * ((value - segment.start) / (segment.end - segment.start));
    };
    const chart = makeElement('div', `gantt-chart${state.scheduleMode === 'detailed' ? ' is-detailed' : ' is-overview'}`);
    chart.setAttribute('role', 'group');
    chart.setAttribute('aria-label', `Cook schedule, ${state.scheduleTimeMode === 'countdown' ? 'countdown to serving' : 'clock time'}`);
    chart.style.setProperty('--gantt-height', `${chartHeight}px`);
    chart.style.setProperty('--gantt-columns', orderedRecipeColumns.length);

    const header = makeElement('div', 'gantt-header');
    header.append(makeElement('div', 'gantt-time-heading', state.scheduleTimeMode === 'countdown' ? 'To serve' : 'Time'));
    for (const [, column] of orderedRecipeColumns) header.append(makeElement('div', 'gantt-recipe-heading', column.title));
    chart.append(header);

    const body = makeElement('div', 'gantt-body');
    const axis = makeElement('div', 'gantt-axis');
    axis.style.height = `${chartHeight}px`;
    for (let tick = axisStart; tick <= axisEnd; tick += tickMs) {
      const tickElement = makeElement('span', `gantt-axis-tick${tick === axisStart ? ' is-first' : ''}`, scheduleTimeLabel(tick, serveAtMs));
      tickElement.style.top = `${yAt(tick)}px`;
      axis.append(tickElement);
    }
    body.append(axis);

    const plot = makeElement('div', 'gantt-plot');
    plot.style.height = `${chartHeight}px`;
    const plotLanes = new Map();
    for (const [recipeId] of orderedRecipeColumns) {
      const lane = makeElement('div', 'gantt-lane');
      plotLanes.set(recipeId, lane);
      plot.append(lane);
    }
    for (let tick = axisStart; tick <= axisEnd; tick += tickMs) {
      const gridline = makeElement('div', 'gantt-gridline');
      gridline.style.top = `${yAt(tick)}px`;
      plot.append(gridline);
    }
    const serveY = yAt(serveAtMs);
    const serveLine = makeElement('div', 'gantt-serve-line');
    serveLine.style.top = `${serveY}px`;
    serveLine.append(makeElement('span', '', `Serve · ${state.scheduleTimeMode === 'countdown' ? '0' : formatClock(serveAtMs)}`));
    plot.append(serveLine);

    if (!state.scheduleSelectedTaskId || !scheduled.some(task => task.id === state.scheduleSelectedTaskId)) state.scheduleSelectedTaskId = sorted[0]?.task.id ?? null;
    for (const item of sorted) {
      const recipeId = item.task.recipeId;
      const task = item.task;
      const block = makeElement('button', `gantt-task${task.engagement === 'passive' ? ' is-passive' : ' is-active-work'}${task.scheduleState === 'conflict' || task.conflicts?.length ? ' has-conflict' : ''}${state.scheduleSelectedTaskId === task.id ? ' is-selected' : ''}`);
      block.type = 'button';
      block.dataset.action = 'schedule-task-select';
      block.dataset.taskId = task.id;
      block.title = `${task.title} · ${scheduleTimeLabel(item.start, serveAtMs)}–${scheduleTimeLabel(item.end, serveAtMs)}`;
      block.setAttribute('aria-pressed', String(state.scheduleSelectedTaskId === task.id));
      const trackCount = Math.max(bottomsByRecipe.get(recipeId)?.length ?? 1, 1);
      block.style.top = `${yAt(item.start)}px`;
      block.style.height = `${yAt(item.end) - yAt(item.start)}px`;
      block.style.left = `calc(${item.track * 100 / trackCount}% + 3px)`;
      block.style.width = `calc(${100 / trackCount}% - 6px)`;
      block.append(makeElement('span', 'gantt-task-time', `${scheduleTimeLabel(item.start, serveAtMs)}–${scheduleTimeLabel(item.end, serveAtMs)}`));
      block.append(makeElement('strong', 'gantt-task-title', task.title));
      if (state.scheduleMode === 'detailed') {
        const detail = [durationLabel(task), task.engagement === 'passive' ? 'Passive wait' : 'Active work'];
        if (task.ovenTemperaturesF?.length) detail.push(`Oven ${[...new Set(task.ovenTemperaturesF)].map(value => `${value}°F`).join(' → ')}`);
        else if (task.ovenTemperatureF) detail.push(`Oven ${task.ovenTemperatureF}°F`);
        block.append(makeElement('span', 'gantt-task-detail', detail.join(' · ')));
      }
      if (task.conflicts?.length || task.scheduleState === 'conflict') block.append(makeElement('span', 'gantt-task-conflict', 'Needs attention'));
      plotLanes.get(recipeId).append(block);
    }
    body.append(plot);
    chart.append(body);
    const legend = makeElement('div', 'gantt-legend');
    for (const [className, label] of [['active', 'Active work'], ['passive', 'Passive wait'], ['conflict', 'Conflict'], ['serve', 'Serve time']]) {
      const item = makeElement('span', 'gantt-legend-item');
      item.append(makeElement('i', `gantt-legend-swatch is-${className}`), makeElement('span', '', label));
      legend.append(item);
    }
    workspace.append(legend);
    workspace.append(chart);

    const selected = scheduled.find(task => task.id === state.scheduleSelectedTaskId);
    if (selected) {
      const details = makeElement('section', 'gantt-task-details');
      details.append(makeElement('h4', '', `Edit step · ${selected.title}`));
      details.append(renderTaskCard(selected, allTasks));
      workspace.append(details);
    }
  }

  if (prepared.length) {
    const disclosure = makeElement('details', 'prepared-segment');
    disclosure.append(makeElement('summary', '', `${prepared.length} step${prepared.length === 1 ? '' : 's'} already prepared`));
    for (const task of prepared) disclosure.append(renderTaskCard(task, allTasks));
    workspace.append(disclosure);
  }
}

async function renderSchedule(dinner, view) {
  const dinnerId = dinner.id;
  const workspace = makeElement('div', 'schedule-workspace');
  elements.planPlaceholder.classList.add('is-recipe-view');
  elements.planPlaceholder.replaceChildren(workspace);
  try {
    const [recipes, existing] = await Promise.all([
      localStore.listForDinner('recipes', dinnerId), localStore.listForDinner('tasks', dinnerId),
    ]);
    if (state.selectedDinnerId !== dinnerId || state.activeView !== view) return;
    const tasks = buildScheduleTasks(dinnerId, recipes, existing);
    const serveAt = dinnerServeAt(dinner);
    const schedule = serveAt ? draftSchedule(tasks, { serveAt, prepEndAt: dinner.prepEndAt }) : tasks;
    for (const task of schedule) await localStore.save('tasks', task);

    const heading = makeElement('div', 'schedule-heading');
    const titleCopy = makeElement('div');
    titleCopy.append(makeElement('h3', '', view === 'prep' ? 'Prep Session' : 'Cook schedule'));
    titleCopy.append(makeElement('p', '', view === 'cook'
      ? 'Each recipe has its own column on a shared vertical time axis. Select a step to edit it; switch between clock time and countdown to serving.'
      : 'Drafted from recipe steps. Estimates are labeled; change a start time or move work to adjust the plan.'));
    heading.append(titleCopy);
    if (view === 'cook') {
      const controls = makeElement('div', 'schedule-view-controls');
      for (const [label, action, activeMode, choices] of [
        ['View', 'schedule-mode', state.scheduleMode, [['overview', 'Overview'], ['detailed', 'Detailed']]],
        ['Time', 'schedule-time-mode', state.scheduleTimeMode, [['clock', 'Clock time'], ['countdown', 'Countdown']]],
      ]) {
        const group = makeElement('div', 'schedule-switch-group');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `${label} mode`);
        group.append(makeElement('span', 'schedule-switch-label', label));
        const modes = makeElement('div', 'schedule-modes');
        for (const [mode, buttonLabel] of choices) {
          const button = makeElement('button', `schedule-mode${activeMode === mode ? ' is-active' : ''}`, buttonLabel);
          button.type = 'button'; button.dataset.action = action; button.dataset.mode = mode; button.setAttribute('aria-pressed', String(activeMode === mode)); modes.append(button);
        }
        group.append(modes);
        controls.append(group);
      }
      heading.append(controls);
    }
    workspace.append(heading);

    const settings = makeElement('div', 'schedule-settings');
    if (view === 'cook') {
      const serve = document.createElement('input'); serve.id = 'schedule-serve-at'; serve.type = 'datetime-local'; serve.className = 'schedule-setting-input'; serve.value = localDateTimeValue(serveAt); serve.dataset.setting = 'serveAt';
      settings.append(makeField('Serve time', serve));
    } else {
      const prep = document.createElement('input'); prep.id = 'schedule-prep-end'; prep.type = 'datetime-local'; prep.className = 'schedule-setting-input'; prep.value = localDateTimeValue(dinner.prepEndAt); prep.dataset.setting = 'prepEndAt';
      settings.append(makeField('Prep Session ends by', prep));
    }
    workspace.append(settings);
    if (!serveAt) {
      workspace.append(makeElement('p', 'schedule-empty', 'Set the dinner date and serve time to build a schedule.'));
      return;
    }
    const shown = schedule.filter(task => task.session === (view === 'prep' ? 'Prep' : 'Cook'));
    if (!shown.length) {
      workspace.append(makeElement('p', 'schedule-empty', recipes.length ? 'No steps in this schedule yet. Move a step here from its session control.' : 'Add a recipe with directions to start a cooking plan.'));
      return;
    }
    if (view === 'cook') appendScheduleGantt(workspace, shown, dinner, schedule);
    else for (const task of shown) workspace.append(renderTaskCard(task, schedule));
  } catch (error) {
    if (state.selectedDinnerId !== dinnerId || state.activeView !== view) return;
    workspace.append(makeElement('div', 'storage-error', `Couldn’t build this schedule. ${error.message || 'Refresh and try again.'}`));
  }
}

function setImportMode(mode) {
  state.recipeMode = mode;
  state.recipeError = '';
  state.recipeMessage = '';
  const linkPanel = document.querySelector('#recipe-link-form');
  const pastePanel = document.querySelector('#recipe-paste-form');
  linkPanel.hidden = mode !== 'link';
  pastePanel.hidden = mode !== 'paste';
  for (const tab of document.querySelectorAll('[data-import-mode]')) {
    const selected = tab.dataset.importMode === mode;
    tab.classList.toggle('is-active', selected);
    tab.setAttribute('aria-selected', String(selected));
  }
  document.querySelector('.recipe-feedback')?.remove();
}

async function saveRecipeReview(event) {
  event.preventDefault();
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const requiredFields = [...form.querySelectorAll('[data-required-recipe-field]')];
  for (const field of requiredFields) field.setCustomValidity(field.value.trim() ? '' : 'This field is required.');
  if (!form.reportValidity()) {
    state.recipeError = 'Add a recipe title, at least one ingredient, and at least one direction before saving.';
    form.querySelector('.review-validation-message')?.remove();
    const message = makeElement('p', 'recipe-feedback is-error review-validation-message', state.recipeError);
    message.setAttribute('role', 'alert');
    form.insertBefore(message, requiredFields[0]?.parentElement ?? form.firstChild);
    return;
  }
  state.recipeError = '';
  form.querySelector('.review-validation-message')?.remove();
  const dinnerId = state.selectedDinnerId;
  const currentDinner = state.dinners.find(item => item.id === dinnerId);
  const formData = new FormData(form);
  const values = Object.fromEntries(formData.entries());
  const base = state.recipeDraft;
  const recipe = recipeFromEditor(base, dinnerId, values);
  if (!recipe.createdAt) recipe.createdAt = new Date().toISOString();

  try {
    await localStore.save('recipes', recipe);
    state.recipeDraft = null;
    state.recipeMessage = `${recipe.title} is saved in ${currentDinner.name}.`;
    state.recipeError = '';
    await renderRecipes(currentDinner);
  } catch (error) {
    state.recipeError = `Couldn’t save this recipe. ${error.message || 'Please try again.'}`;
    state.recipeDraft = base;
    await renderRecipes(currentDinner);
  }
}

async function handleRecipeFormSubmit(event) {
  const form = event.target;
  if (form.id === 'manual-grocery-form') {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const item = createManualGroceryItem(state.selectedDinnerId, values.get('name'), values.get('quantity'));
    try {
      await localStore.save('groceryItems', item);
      await renderShopping(state.dinners.find(dinner => dinner.id === state.selectedDinnerId));
    } catch (error) {
      const message = makeElement('p', 'recipe-feedback is-error', `Couldn’t add this item. ${error.message || 'Please try again.'}`);
      form.after(message);
    }
    return;
  }
  if (form.id === 'recipe-review-form') {
    await saveRecipeReview(event);
    return;
  }

  if (form.id === 'recipe-link-form') {
    event.preventDefault();
    const url = new FormData(form).get('url');
    state.recipeError = '';
    state.recipeMessage = '';
    const button = form.querySelector('[data-role="import-link"]');
    button.disabled = true;
    button.textContent = 'Reading recipe…';
    try {
      state.recipeDraft = await importRecipeUrl(url);
      await renderRecipes(state.dinners.find(item => item.id === state.selectedDinnerId));
    } catch (error) {
      state.recipeError = error.message || 'Could not read that recipe. Paste its text instead.';
      const workspace = document.querySelector('.recipe-workspace');
      if (workspace) {
        const errorMessage = makeElement('p', 'recipe-feedback is-error', state.recipeError);
        errorMessage.setAttribute('role', 'alert');
        workspace.append(errorMessage);
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Read recipe link';
    }
    return;
  }

  if (form.id === 'recipe-paste-form') {
    event.preventDefault();
    const values = new FormData(form);
    const sourceUrl = String(values.get('sourceUrl') ?? '').trim();
    if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
      state.recipeError = 'Source links must begin with http:// or https://.';
      await renderRecipes(state.dinners.find(item => item.id === state.selectedDinnerId));
      return;
    }
    state.recipeError = '';
    state.recipeMessage = '';
    state.recipeDraft = parsePastedRecipe(values.get('recipeText'), sourceUrl);
    await renderRecipes(state.dinners.find(item => item.id === state.selectedDinnerId));
  }
}

function render() {
  renderDinnerCards();
  renderPlan();
}

function showStorageError(error) {
  const message = makeElement('div', 'storage-error');
  message.setAttribute('role', 'alert');
  message.textContent = `MealPlanner couldn’t open its local database. ${error.message || 'Refresh the page and try again.'}`;
  elements.dinnerList.replaceChildren(message);
}

function openDinnerDialog() {
  elements.formError.textContent = '';
  elements.dinnerForm.reset();
  elements.dinnerDialog.showModal();
  window.requestAnimationFrame(() => elements.dinnerName.focus());
}

async function createDinner(event) {
  event.preventDefault();
  elements.formError.textContent = '';

  if (!elements.dinnerForm.reportValidity()) return;

  const dinner = {
    id: crypto.randomUUID(),
    schemaVersion: 1,
    name: elements.dinnerName.value.trim(),
    date: elements.serveDate.value || null,
    serveTime: elements.serveTime.value || null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    await localStore.save('dinners', dinner);
    state.selectedDinnerId = dinner.id;
    state.activeView = 'recipes';
    state.recipeDraft = null;
    state.recipeError = '';
    state.recipeMessage = '';
    state.dinners = await localStore.list('dinners');
    state.dinners.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    elements.dinnerDialog.close();
    render();
    elements.selectedDinner.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    elements.formError.textContent = `Couldn’t save this dinner. ${error.message || 'Please try again.'}`;
  }
}

async function handleClick(event) {
  const actionTarget = event.target.closest('[data-action]');
  if (actionTarget) {
    const { action, dinnerId } = actionTarget.dataset;
    if (action === 'new-dinner') openDinnerDialog();
    if (action === 'close-dialog') elements.dinnerDialog.close();
    if (action === 'close-plan') {
      state.selectedDinnerId = null;
      render();
    }
    if (action === 'open-dinner') {
      state.selectedDinnerId = dinnerId;
      state.activeView = 'recipes';
      state.recipeDraft = null;
      state.recipeError = '';
      state.recipeMessage = '';
      render();
      elements.selectedDinner.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (action === 'cancel-recipe-review') {
      state.recipeDraft = null;
      state.recipeError = '';
      await renderRecipes(state.dinners.find(item => item.id === state.selectedDinnerId));
    }
    if (action === 'edit-recipe') {
      state.recipeDraft = state.recipes.find(recipe => recipe.id === actionTarget.dataset.recipeId) ?? null;
      state.recipeError = '';
      if (state.recipeDraft) await renderRecipes(state.dinners.find(item => item.id === state.selectedDinnerId));
    }
    if (action === 'scale-recipe') await setRecipeMultiplier(actionTarget.dataset.recipeId, actionTarget.dataset.factor);
    if (action === 'scale-custom') {
      const input = elements.selectedDinner.querySelector(`.scale-input[data-recipe-id="${CSS.escape(actionTarget.dataset.recipeId)}"]`);
      if (input) await setRecipeMultiplier(actionTarget.dataset.recipeId, input.value);
    }
    if (action === 'filter-store') {
      state.activeStoreFilter = actionTarget.dataset.filter;
      await renderShopping(state.dinners.find(item => item.id === state.selectedDinnerId));
    }
    if (action === 'review-quantity') {
      const item = await localStore.get('groceryItems', actionTarget.dataset.itemId);
      if (item) {
        await localStore.save('groceryItems', { ...item, checked: false, checkedAmountBase: null, needsReview: false, updatedAt: new Date().toISOString() });
        await renderShopping(state.dinners.find(entry => entry.id === state.selectedDinnerId));
      }
    }
    if (action === 'mark-prepared') {
      const task = await localStore.get('tasks', actionTarget.dataset.taskId);
      if (task?.dinnerId === state.selectedDinnerId) {
        await localStore.save('tasks', { ...task, alreadyPrepared: true, startAt: null, endAt: null, updatedAt: new Date().toISOString() });
        await renderSchedule(state.dinners.find(item => item.id === state.selectedDinnerId), state.activeView);
      }
    }
    if (action === 'move-task-session') {
      const task = await localStore.get('tasks', actionTarget.dataset.taskId);
      if (task?.dinnerId === state.selectedDinnerId) {
        await localStore.save('tasks', { ...task, session: actionTarget.dataset.session, updatedAt: new Date().toISOString() });
        await renderSchedule(state.dinners.find(item => item.id === state.selectedDinnerId), state.activeView);
      }
    }
    if (action === 'schedule-mode') {
      state.scheduleMode = actionTarget.dataset.mode;
      await renderSchedule(state.dinners.find(item => item.id === state.selectedDinnerId), state.activeView);
    }
    if (action === 'schedule-time-mode') {
      state.scheduleTimeMode = actionTarget.dataset.mode;
      await renderSchedule(state.dinners.find(item => item.id === state.selectedDinnerId), state.activeView);
    }
    if (action === 'schedule-task-select') {
      state.scheduleSelectedTaskId = actionTarget.dataset.taskId;
      await renderSchedule(state.dinners.find(item => item.id === state.selectedDinnerId), state.activeView);
    }
  }

  const modeTarget = event.target.closest('[data-import-mode]');
  if (modeTarget) setImportMode(modeTarget.dataset.importMode);

  const viewTarget = event.target.closest('[data-view]');
  if (viewTarget) {
    state.activeView = viewTarget.dataset.view;
    renderPlan();
  }
}

async function handleGroceryChange(event) {
  const dinner = state.dinners.find(item => item.id === state.selectedDinnerId);
  if (!dinner || state.activeView !== 'shopping') return;
  const target = event.target;
  const itemId = target.dataset.itemId;
  if (!itemId) return;
  const item = await localStore.get('groceryItems', itemId);
  if (!item || item.dinnerId !== dinner.id) return;
  if (target.matches('.grocery-check')) {
    const checked = target.checked;
    await localStore.save('groceryItems', {
      ...item,
      checked,
      checkedAmountBase: checked ? (item.amountBaseMax ?? item.amountBaseMin ?? null) : null,
      needsReview: checked ? item.needsReview : false,
      updatedAt: new Date().toISOString(),
    });
  } else if (target.matches('.grocery-store-select')) {
    await localStore.save('groceryItems', { ...item, store: target.value, updatedAt: new Date().toISOString() });
  } else return;
  await renderShopping(dinner);
}

async function handleScheduleChange(event) {
  const dinner = state.dinners.find(item => item.id === state.selectedDinnerId);
  if (!dinner || !['prep', 'cook'].includes(state.activeView)) return;
  const target = event.target;
  if (target.matches('.schedule-setting-input')) {
    const value = target.value;
    if (target.dataset.setting === 'serveAt') {
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return;
      dinner.date = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      dinner.serveTime = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    } else {
      dinner.prepEndAt = parseSessionDate(value);
    }
    dinner.updatedAt = new Date().toISOString();
    await localStore.save('dinners', dinner);
    render();
    return;
  }
  const taskId = target.dataset.taskId;
  if (!taskId) return;
  const task = await localStore.get('tasks', taskId);
  if (!task || task.dinnerId !== dinner.id) return;
  let updated = { ...task, updatedAt: new Date().toISOString() };
  if (target.matches('.task-session-select')) updated.session = target.value;
  else if (target.matches('.task-time-input')) {
    const start = parseSessionDate(target.value);
    if (!start) return;
    updated.startAt = start;
    updated.endAt = new Date(new Date(start).getTime() + Number(task.plannedDurationMinutes || 1) * 60_000).toISOString();
    updated.manuallyPlaced = true;
  } else if (target.matches('.task-duration-input')) {
    const duration = Number(target.value);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 1440) return;
    updated.plannedDurationMinutes = duration;
  } else return;
  await localStore.save('tasks', updated);
  await renderSchedule(dinner, state.activeView);
}

async function start() {
  document.addEventListener('click', handleClick);
  elements.selectedDinner.addEventListener('submit', handleRecipeFormSubmit);
  elements.selectedDinner.addEventListener('change', handleGroceryChange);
  elements.selectedDinner.addEventListener('change', handleScheduleChange);
  elements.dinnerForm.addEventListener('submit', createDinner);

  try {
    state.dinners = await localStore.list('dinners');
    state.dinners.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    render();
  } catch (error) {
    showStorageError(error);
  }
}

start();
