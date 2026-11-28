# MealPlanner

MealPlanner turns recipe links or pasted recipe text into a dinner plan with scaled groceries and an editable Prep/Cook schedule.

## Run locally

Run the small Node server so JavaScript modules, IndexedDB, and the same-origin recipe import endpoint work together:

```sh
node server.cjs
```

Then open <http://127.0.0.1:8000>.

## MVP direction

- Desktop-first static web app
- Browser-local persistence (IndexedDB or equivalent)
- Recipe URL import where accessible, with pasted text as fallback
- At most one active step at a time; oven steps at different temperatures cannot overlap
- No accounts, sharing, or synchronization in the MVP

Recipe websites commonly block direct browser fetches with cross-origin rules. `server/recipe-fetch.cjs` fetches public recipe pages through a bounded same-origin endpoint, rejects private-network targets and redirects, limits page size, and times out stalled requests. The local Node server exposes that endpoint at `/api/import-recipe`; `api/import-recipe.js` provides the matching Vercel serverless function for deployment. A pure static host needs an equivalent serverless endpoint for link imports; pasted-text imports remain client-side.

Thanksgiving is a reference fixture for desired behavior, not fixed application content. See [MealPlanner-Plan.md](MealPlanner-Plan.md) for the full scope and release-two decisions.

## Project tracking

The YAM Linear team tracks the work in the **MealPlanner MVP** project.
