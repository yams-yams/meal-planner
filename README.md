# MealPlanner

MealPlanner turns recipe links or pasted recipe text into a dinner plan with scaled groceries and an editable Prep/Cook schedule.

## Run locally

Serve this folder over HTTP so JavaScript modules and IndexedDB work in the browser:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000>.

## MVP direction

- Desktop-first static web app
- Browser-local persistence (IndexedDB or equivalent)
- Recipe URL import where accessible, with pasted text as fallback
- At most one active step at a time; oven steps at different temperatures cannot overlap
- No accounts, sharing, or synchronization in the MVP

Thanksgiving is a reference fixture for desired behavior, not fixed application content. See [MealPlanner-Plan.md](MealPlanner-Plan.md) for the full scope and release-two decisions.

## Project tracking

The YAM Linear team tracks the work in the **MealPlanner MVP** project.
