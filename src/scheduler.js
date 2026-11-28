const MINUTE = 60_000;
const FALLBACK_MINUTES = 15;

function asDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function durationFromText(text) {
  const source = String(text ?? '');
  const tokens = [...source.matchAll(/(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d)\b/gi)];
  const first = tokens[0];
  if (!first) return null;
  const toMinutes = token => {
    const unit = token[2].toLowerCase();
    const scale = /^d/.test(unit) ? 1440 : /^h/.test(unit) ? 60 : 1;
    return Number(token[1]) * scale;
  };
  const prefix = source.slice(Math.max(0, first.index - 40), first.index);
  const minimum = /\b(?:at least|minimum of|min\.?)\b/i.test(prefix);
  const second = tokens[1];
  if (second) {
    const connector = source.slice(first.index + first[0].length, second.index);
    if (/\b(?:or\s+)?(?:and\s+)?up\s+to\b|\bto\b|[-–—]/i.test(connector)) return { min: toMinutes(first), max: toMinutes(second) };
    const firstIsHours = /^(?:h|hr|hour)/i.test(first[2]);
    const secondIsMinutes = /^(?:m|min)/i.test(second[2]);
    if (firstIsHours && secondIsMinutes && /^\s*(?:and\s*)?$/i.test(connector)) return { min: toMinutes(first) + toMinutes(second), max: toMinutes(first) + toMinutes(second) };
  }
  if (/\bup\s+to\b/i.test(prefix) && !minimum) return { min: 0, max: toMinutes(first) };
  return { min: toMinutes(first), max: minimum ? null : toMinutes(first) };
}

function estimateDuration(text) {
  const value = String(text ?? '').toLowerCase();
  if (/bake|roast|simmer|boil|braise|chill|refrigerat|marinat|rise|proof/.test(value)) return 30;
  if (/chop|dice|slice|peel|grate|mince/.test(value)) return 10;
  if (/mix|whisk|stir|combine|season|serve|garnish/.test(value)) return 5;
  return FALLBACK_MINUTES;
}

function inferEngagement(text) {
  return /bake|roast|simmer|boil|braise|chill|refrigerat|marinat|rise|proof|let\s+stand|rest\b|cool\b|wait\b/i.test(text) ? 'passive' : 'active';
}

function ovenTemperatures(text, equipment = []) {
  if (!/oven|bake|roast/i.test(`${text} ${(equipment ?? []).join(' ')}`)) return [];
  return [...String(text).matchAll(/\b(\d{2,3})\s*(?:°\s*|degrees?\s*)?([FC])(?:ahrenheit|elsius)?\b/gi)].map(match => {
    const value = Number(match[1]);
    return match[2].toUpperCase() === 'C' ? Math.round(value * 9 / 5 + 32) : value;
  });
}

function stepTiming(step) {
  const range = durationFromText(step.text);
  const source = Number(step.sourceDurationMinutes);
  if (Number.isFinite(source) && source > 0) {
    return { durationMinMinutes: source, durationMaxMinutes: source, durationEstimateMinutes: source, durationBasis: 'source' };
  }
  if (range) {
    return { durationMinMinutes: range.min, durationMaxMinutes: range.max, durationEstimateMinutes: range.min, durationBasis: 'source-text' };
  }
  const estimate = estimateDuration(step.text);
  return { durationMinMinutes: null, durationMaxMinutes: null, durationEstimateMinutes: estimate, durationBasis: 'estimate' };
}

export function buildScheduleTasks(dinnerId, recipes, existingTasks = []) {
  const prior = new Map(existingTasks.map(task => [task.id, task]));
  const tasks = [];
  for (const recipe of recipes) {
    const steps = [...(recipe.directions ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    let previousTaskId = null;
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      const id = `task:${recipe.id}:${step.id}`;
      const old = prior.get(id);
      const timing = stepTiming(step);
      const temperatures = ovenTemperatures(step.text, step.equipment);
      const task = {
        ...old,
        id,
        dinnerId,
        recipeId: recipe.id,
        recipeTitle: recipe.title,
        stepId: step.id,
        title: step.text,
        section: step.section || 'Main',
        position: index,
        sequence: tasks.length,
        prerequisiteIds: previousTaskId ? [previousTaskId] : [],
        engagement: old?.engagementOverride || inferEngagement(step.text),
        ovenTemperatureF: old?.ovenTemperatureF ?? temperatures[0] ?? null,
        ovenTemperaturesF: old?.ovenTemperaturesF ?? temperatures,
        usesOven: /oven|bake|roast/i.test(`${step.text} ${(step.equipment ?? []).join(' ')}`),
        warnings: [
          ...(old?.warnings ?? []).filter(warning => !String(warning).startsWith('Oven temperature')),
          (/oven|bake|roast/i.test(`${step.text} ${(step.equipment ?? []).join(' ')}`) && !temperatures.length ? 'Oven temperature was not detected; verify this step against other oven work.' : ''),
        ].filter(Boolean),
        checkpoint: Boolean(step.checkpoint || /\b(check|until|registers?|golden|tender|soft|internal temperature)\b/i.test(step.text)),
        recommendedPrep: old?.recommendedPrep ?? /\bmarinat\w*\b|\bchill\w*\b|\brest\s+overnight\b|\bmake\s+(?:the\s+)?(?:gravy|dough|sauce)\b/i.test(step.text),
        ...timing,
        plannedDurationMinutes: old?.plannedDurationMinutes ?? Math.max(1, timing.durationEstimateMinutes),
        session: old?.session || 'Cook',
        alreadyPrepared: Boolean(old?.alreadyPrepared),
        manuallyPlaced: Boolean(old?.manuallyPlaced),
        updatedAt: new Date().toISOString(),
      };
      tasks.push(task);
      previousTaskId = id;
    }
  }
  return tasks;
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function placementFor(task, start, duration) {
  const end = start + duration * MINUTE;
  return { ...task, startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(), scheduleState: 'scheduled' };
}

function conflictsFor(task, start, end, scheduled) {
  const conflicts = [];
  for (const other of scheduled) {
    const otherStart = asDate(other.startAt)?.getTime();
    const otherEnd = asDate(other.endAt)?.getTime();
    if (otherStart === null || otherEnd === null || !overlaps(start, end, otherStart, otherEnd)) continue;
    if (task.engagement === 'active' && other.engagement === 'active') conflicts.push({ type: 'active-step', withTaskId: other.id });
    const temperatures = task.ovenTemperaturesF?.length ? task.ovenTemperaturesF : task.ovenTemperatureF ? [task.ovenTemperatureF] : [];
    const otherTemperatures = other.ovenTemperaturesF?.length ? other.ovenTemperaturesF : other.ovenTemperatureF ? [other.ovenTemperatureF] : [];
    if (temperatures.length && otherTemperatures.length && temperatures.some(value => otherTemperatures.some(otherValue => value !== otherValue))) conflicts.push({ type: 'oven-temperature', withTaskId: other.id });
  }
  return conflicts;
}

function placeLatest(task, deadline, scheduled, duration, earliestStart = -Infinity) {
  let start = Math.max(deadline - duration * MINUTE, earliestStart);
  if (task.engagement === 'passive' && !task.ovenTemperatureF && !task.ovenTemperaturesF?.length) return placementFor(task, start, duration);
  let attempts = 0;
  while (attempts < 60 * 24 * 14 && start >= earliestStart) {
    const end = start + duration * MINUTE;
    if (!conflictsFor(task, start, end, scheduled).length) return placementFor(task, start, duration);
    start -= MINUTE;
    attempts += 1;
  }
  const placement = placementFor(task, Math.max(start, earliestStart), duration);
  placement.scheduleState = 'conflict';
  return placement;
}

export function draftSchedule(tasks, { serveAt, prepEndAt = null } = {}) {
  const serveTime = asDate(serveAt)?.getTime();
  if (!serveTime) throw new Error('Set a valid dinner serving date and time before building the cook schedule.');
  const prepEnd = prepEndAt ? asDate(prepEndAt)?.getTime() : null;
  const byId = new Map(tasks.map(task => [task.id, { ...task, conflicts: [] }]));
  const successors = new Map(tasks.map(task => [task.id, []]));
  for (const task of tasks) for (const prerequisite of task.prerequisiteIds ?? []) successors.get(prerequisite)?.push(task.id);

  const rank = task => task.sequence ?? (task.recipeIndex ?? 0) * 1_000_000 + (task.position ?? 0);
  const ordered = [...tasks].sort((a, b) => rank(b) - rank(a));
  const scheduled = [];
  // Fixed placements are constraints: preserve them and schedule other work around them.
  for (const task of ordered) {
    if (task.alreadyPrepared) {
      byId.set(task.id, { ...byId.get(task.id), scheduleState: 'already-prepared', startAt: null, endAt: null });
      continue;
    }
    if (task.manuallyPlaced && asDate(task.startAt) && asDate(task.endAt)) scheduled.push(byId.get(task.id));
  }

  for (const task of ordered) {
    const result = byId.get(task.id);
    if (result.alreadyPrepared) continue;
    if (result.manuallyPlaced && asDate(result.startAt) && asDate(result.endAt)) continue;
    const following = (successors.get(task.id) ?? []).map(id => byId.get(id)).filter(item => item && !item.alreadyPrepared).map(item => asDate(item.startAt)?.getTime()).filter(Number.isFinite);
    const prerequisiteEnds = (task.prerequisiteIds ?? []).map(id => byId.get(id)).filter(item => item && !item.alreadyPrepared).map(item => asDate(item.endAt)?.getTime()).filter(Number.isFinite);
    const earliestStart = prerequisiteEnds.length ? Math.max(...prerequisiteEnds) : -Infinity;
    const isPrep = result.session === 'Prep';
    const deadline = Math.min(...following, isPrep && prepEnd ? prepEnd : serveTime);
    const requestedDuration = Number(result.plannedDurationMinutes);
    const duration = Math.max(1, Number.isFinite(requestedDuration) ? requestedDuration : FALLBACK_MINUTES);
    const placement = placeLatest(result, deadline, scheduled, duration, earliestStart);
    byId.set(task.id, placement);
    scheduled.push(placement);
  }

  const output = [...byId.values()];
  for (const task of output) {
    delete task.elapsedDurationMinutes;
    delete task.waitConstraintConflicts;
    if (task.manuallyPlaced || task.engagement !== 'passive' || !task.prerequisiteIds?.length) continue;
    const following = successors.get(task.id) ?? [];
    const previousEnds = task.prerequisiteIds.map(id => asDate(byId.get(id)?.endAt)?.getTime()).filter(Number.isFinite);
    const nextStarts = following.map(id => asDate(byId.get(id)?.startAt)?.getTime()).filter(Number.isFinite);
    if (!previousEnds.length || !nextStarts.length) continue;
    const start = Math.max(...previousEnds);
    const end = Math.min(...nextStarts);
    if (end < start) continue;
    task.startAt = new Date(start).toISOString();
    task.endAt = new Date(end).toISOString();
    task.elapsedDurationMinutes = (end - start) / MINUTE;
    task.waitConstraintConflicts = [];
    if (task.elapsedDurationMinutes < Number(task.durationMinMinutes || 0)) task.waitConstraintConflicts.push({ type: 'wait-minimum', withTaskId: null });
    if (task.durationMaxMinutes !== null && task.durationMaxMinutes !== undefined && task.elapsedDurationMinutes > task.durationMaxMinutes) task.waitConstraintConflicts.push({ type: 'wait-maximum', withTaskId: null });
  }
  for (const task of output) {
    if (task.scheduleState === 'already-prepared') continue;
    task.warnings = [...(task.warnings ?? [])];
    if (task.durationMaxMinutes && Number(task.plannedDurationMinutes) > task.durationMaxMinutes) {
      task.warnings.push(`Planned duration exceeds the source maximum of ${task.durationMaxMinutes} minutes.`);
    }
    const start = asDate(task.startAt)?.getTime();
    const end = asDate(task.endAt)?.getTime();
    if (start === undefined || end === undefined) continue;
    const conflicts = [...(task.waitConstraintConflicts ?? []), ...conflictsFor(task, start, end, output.filter(other => other.id !== task.id && other.scheduleState !== 'already-prepared'))];
    for (const prerequisiteId of task.prerequisiteIds ?? []) {
      const prerequisite = byId.get(prerequisiteId);
      const prerequisiteEnd = asDate(prerequisite?.endAt)?.getTime();
      if (prerequisite && prerequisite.scheduleState !== 'already-prepared' && prerequisiteEnd > start) conflicts.push({ type: 'prerequisite', withTaskId: prerequisiteId });
    }
    if (task.session === 'Prep' && prepEnd && end > prepEnd && (task.engagement === 'active' || task.usesOven)) conflicts.push({ type: 'prep-session', withTaskId: null });
    if (end > serveTime && task.session === 'Cook') conflicts.push({ type: 'serve-time', withTaskId: null });
    task.conflicts = conflicts;
    if (conflicts.length) task.scheduleState = 'conflict';
  }
  return output.sort((a, b) => (asDate(a.startAt)?.getTime() ?? Infinity) - (asDate(b.startAt)?.getTime() ?? Infinity));
}

export function durationLabel(task) {
  if (task.durationBasis === 'estimate') return Number(task.plannedDurationMinutes) === Number(task.durationEstimateMinutes)
    ? `about ${task.durationEstimateMinutes} min estimate`
    : `${task.plannedDurationMinutes} min · adjusted estimate`;
  const shownDuration = value => Number(value) >= 60 && Number(value) % 60 === 0 ? `${Number(value) / 60} h` : `${value} min`;
  if (task.durationMinMinutes === 0 && task.durationMaxMinutes) return `up to ${shownDuration(task.durationMaxMinutes)} source window`;
  if (task.durationMaxMinutes === null && task.durationMinMinutes > 0) return `at least ${shownDuration(task.durationMinMinutes)} source minimum`;
  if (task.durationMinMinutes !== task.durationMaxMinutes && task.durationMaxMinutes) return `${shownDuration(task.durationMinMinutes)}–${shownDuration(task.durationMaxMinutes)} source range`;
  return `${task.plannedDurationMinutes} min${task.durationBasis === 'source' ? ' source' : ''}`;
}
