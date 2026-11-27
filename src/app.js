import { localStore } from './db.js';

const state = {
  dinners: [],
  selectedDinnerId: null,
  activeView: 'recipes',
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

  const copy = viewContent[state.activeView] ?? viewContent.recipes;
  const content = document.createElement('div');
  content.append(makeElement('strong', '', copy.title));
  content.append(makeElement('p', '', copy.body));
  elements.planPlaceholder.replaceChildren(content);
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
    state.dinners = await localStore.list('dinners');
    state.dinners.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    elements.dinnerDialog.close();
    render();
    elements.selectedDinner.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    elements.formError.textContent = `Couldn’t save this dinner. ${error.message || 'Please try again.'}`;
  }
}

function handleClick(event) {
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
      render();
      elements.selectedDinner.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const viewTarget = event.target.closest('[data-view]');
  if (viewTarget) {
    state.activeView = viewTarget.dataset.view;
    renderPlan();
  }
}

async function start() {
  document.addEventListener('click', handleClick);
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
