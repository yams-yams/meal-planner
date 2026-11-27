import { localStore } from './db.js';
import { importRecipeUrl, parsePastedRecipe, recipeEditorText, recipeFromEditor } from './recipe-parser.js';

const state = {
  dinners: [],
  selectedDinnerId: null,
  activeView: 'recipes',
  recipeMode: 'link',
  recipeDraft: null,
  recipeError: '',
  recipeMessage: '',
  recipes: [],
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
  const linkHelp = makeElement('p', 'field-help', 'Some websites block browser access. If that happens, paste the recipe text instead.');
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
  const heading = makeElement('div', 'review-heading');
  heading.append(makeElement('div', 'review-icon', '✓'));
  const headingCopy = makeElement('div');
  headingCopy.append(makeElement('h3', '', 'Review this recipe'));
  headingCopy.append(makeElement('p', '', 'Check the imported details and make corrections before saving.'));
  heading.append(headingCopy);
  review.append(heading);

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
  review.append(makeField('Ingredients', ingredients, 'review-textarea-field'));

  const directions = document.createElement('textarea');
  directions.id = 'review-directions';
  directions.name = 'directions';
  directions.className = 'text-input textarea-input review-textarea';
  directions.value = recipeEditorText(draft, 'directions');
  directions.placeholder = 'Write each step on its own line';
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

    if (recipe.warnings?.length) {
      const warning = makeElement('p', 'saved-recipe-warning', recipe.warnings[0]);
      card.append(warning);
    }
    if (recipe.dinnerId !== dinnerId) continue;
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
  if (!event.currentTarget.reportValidity()) return;
  const dinnerId = state.selectedDinnerId;
  const currentDinner = state.dinners.find(item => item.id === dinnerId);
  const formData = new FormData(event.currentTarget);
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
  }

  const modeTarget = event.target.closest('[data-import-mode]');
  if (modeTarget) setImportMode(modeTarget.dataset.importMode);

  const viewTarget = event.target.closest('[data-view]');
  if (viewTarget) {
    state.activeView = viewTarget.dataset.view;
    renderPlan();
  }
}

async function start() {
  document.addEventListener('click', handleClick);
  elements.selectedDinner.addEventListener('submit', handleRecipeFormSubmit);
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
