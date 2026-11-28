# MealPlanner design

**Planning draft v0.8 · November 27, 2026**

## Product goal

Plan a new dinner from newly imported recipe links or pasted recipe text. Set each dish’s batch multiplier, shop from a single list with a quantity breakdown by recipe and a destination for each purchase, then cook from a coordinated timeline. The plan should answer three questions: **What do I buy and where? What can I do ahead? What needs my attention right now?**

The unit of work is a dinner or event. Its **Recipes**, **Shopping**, **Prep**, and **Cook** views share one saved plan. A dish’s multiplier belongs to that dinner, allowing a recipe to be reused at different sizes without editing the original. Thanksgiving is a reference fixture that demonstrates desired features; it is not a fixed menu or the only meal the app will support.

## What the reference products show

| Reference | Observed or documented behavior | Design implication |
|---|---|---|
| **Wen Dinner** | The public import form accepts links, pasted text, images, and documents. The scratch-meal workflow takes a finish time. In a live one-dish test, Detailed Schedule showed clock/countdown labels, step checkoffs, timers, and four engagement levels: continuous, primary, occasional, and none. Its documentation describes coordination across recipes. | Use the finish-time workflow and readable attention distinctions. The Thanksgiving example guides grouping and editing. [Importer](https://wendinner.com/parse-form) · [Scratch meal](https://wendinner.com/scratch-meal) · [Schedule help](https://wendinner.com/help/calendar-meal-planning) |
| **RecipeClip** | The public grocery generator accepts a batch of up to eight links, allows per-recipe serving changes when the source states a yield, groups by aisle, and identifies contributing recipes. Its help describes adding compatible units and displaying nonconvertible quantities together. | Offer direct batch multipliers even when yield is missing. Expose each dish’s quantity and the original ingredient line. Keep adding sources in the same dinner without a fixed recipe-count cap in the interface. [Grocery generator](https://recipeclip.app/tools/grocery-list-generator) |
| **ShopChopCook** | The public sample chart uses one shared time scale, dish groupings, compact duration bars, and a clear active/passive legend. Its dinner-party page also describes a combined prep checklist and live timers. | Use compact bars, restrained styling, and readable overlap. Design an original desktop-first vertical layout, with time flowing down the screen. [Sample chart](https://shopchopcook.com/meal-prep-scheduler) · [Dinner-party workflow](https://shopchopcook.com/dinner-party-cooking-timeline) |
| **Our Grocery Stops app** | The existing source has per-item store routing, category sections within each store, checkmarks, local persistence, and CSV import/export. The built-in destinations include Costco, Harris Teeter, Trader Joe’s, Indian Store, Liquor store, and Have at home. | Reuse aisle grouping and single-store routing. Keep purchase identities stable across changes. Consider CSV compatibility after the MVP. [Grocery Stops](https://grocery-stops-nwui2f.buffmorningglory8.chatgpt.site) |

The live Wen Dinner check covered a single scratch meal. The supplied Thanksgiving screenshot shows the multi-dish layout: a shared vertical time axis, simultaneous steps side by side, and a long scroll when every instruction is expanded. The screenshot establishes the layout and the cook’s report establishes what they needed to change. Wen Dinner’s scheduling algorithm, kitchen-capacity rules, and live rescheduling policy are still unverified. ShopChopCook’s public example establishes the visual reference. Its full personalized workflow was outside this review. I found no verified public source repository for Wen Dinner, RecipeClip.app, or ShopChopCook in targeted web and GitHub searches. RecipeClip’s documented API is an integration option with paid-plan access. [RecipeClip developer docs](https://recipeclip.app/docs/developers)

## MVP

The desktop web MVP should take a new dinner from recipe link or pasted text through recipe review, grocery planning, and an editable Prep/Cook plan. It is a single-browser, local-first application: no accounts, sharing, invitations, or cross-device synchronization in this release. Each area below specifies the smallest useful version.

### 1. Import and review recipes

- Allow multiple recipe links and repeated additions of pasted recipe text to a dinner. Show success or failure per recipe and let the cook continue with successful imports. If a URL cannot be read, ask the cook to paste its recipe text.
- Extract the title, source URL or attribution, yield when present, ingredients by section, ordered directions, notes, and any published equipment and durations. Keep the source lines alongside editable fields. Mark missing or inferred information, especially proposed step durations, equipment, and quantities.
- Prefer structured recipe markup when available and usable page text otherwise. Use extraction assistance for messy text when helpful. Browser-only URL fetching may be blocked by a source site’s cross-origin policy; in that case the paste-text path is the MVP fallback. A public recipe page with standard recipe markup, such as the Butter Chicken Mac & Cheese page, is a useful fixture. [Schema.org Recipe](https://schema.org/Recipe) · [Recipe fixture](https://butter-chicken-mac-okh62z.buffmorningglory8.chatgpt.site/)
- Notion page links and screenshot imports are deferred to release two. PDF and video imports remain out of scope.

### 2. Scale and consolidate groceries

- Give each dish quick controls for **0.5×, 1×, and 2×**. A simple numeric field can support other positive factors without extra serving controls. If yield is known, show the resulting servings. Store a factor and base quantities independently so repeated edits do not compound rounding.
- Apply each multiplier to the grocery list and to clearly identified ingredient quantities in the directions, including measurable ranges and partial additions. Retain the original directions for reference and flag ambiguous quantities for review. Keep “to taste,” optional status, package sizes, temperatures, and equipment dimensions intact. A multiplier changes batch count or duration only where the source explicitly gives a rule for the selected batch size. Otherwise keep the source plan or the cook’s overrides. Changing the factor twice always recomputes from the original quantities.
- Give each grocery row a usable total and expandable contributions showing dish, original line, and scaled quantity. Example: **8 cloves garlic** = butter chicken mac and cheese at 0.5× (6 cloves) + illustrative green beans at 1× (2 cloves). If a third dish calls for minced garlic measured in teaspoons, show that amount beside the clove total until a conversion is explicitly supported.
- Merge compatible quantities for clear matches. Keep distinct purchases such as yellow and green onions or fresh and dried herbs separate. Leave uncertain matches visible as separate rows. Group by aisle and support checkoffs and a simple manual item entry.

### 3. Shop by store

- Offer five default destinations in this order: **Harris Teeter**, **Trader Joe’s**, **Costco**, **Other**, and **Have at home**. Other is a catch-all for purchases from another store. **All items** and **Unassigned** are list views. Each destination view retains aisle sections. Assign or change one destination per row and check items off in the desktop browser.
- Track store and checkoff state separately from the calculated ingredient need. Preserve a destination when the same purchase changes quantity. Show an explicit review state if a checked item increases, so a trip already completed cannot silently cover a new quantity.
- Preserve manual rows and checkoffs through unrelated edits. If a changed quantity needs review, keep the old destination and make the remaining purchase visible.
- Assign one store per grocery row. Save the list in the current browser’s local database. There is no shared URL or multi-shopper behavior in the MVP. Data is not automatically available in another browser or device; evaluate migration and backup needs as part of release-two planning.

### 4. Plan and execute the cook

- Set the dinner date and serve time. The MVP assumes one cook and allows no more than one active step to be worked at a time. Passive waits can overlap active work. The kitchen has one oven: oven steps at different temperatures cannot overlap. Do not model burner capacity, oven capacity beyond the temperature rule, or other kitchen-space limits. Surface conflicts and let the cook edit the plan.
- Parse directions into grouped steps with source durations, labeled estimates when needed, and visible checkpoints. Build an editable draft backward from serving. Preserve dependencies and manual placements when recalculating. Scheduling is based on precedence, the one-active-step rule, and the one-oven-temperature rule; it does not optimize kitchen resources.
- The analysis may label a step **Recommended Prep**. The cook chooses **Move to Prep Session** to transfer it from the Cook schedule into the independently timed **Prep** schedule. Give Prep and Cook separate date/time inputs so the cook can run them at different times or on different days. Allow a step or eligible segment to move back. Carry dependency and minimum-wait information across the two schedules, and flag conflicting edits for the cook to resolve.
- Provide **Overview** and **Detailed** Gantt views on the same plan. Both use one vertical time axis and one column per recipe, with every Cook task shown in recipe order at its scheduled position. Overview uses compact task bars; Detailed adds durations, active/passive type, and oven details. Select a task to edit its placement or move it to Prep. Let the cook switch the shared axis and task labels between **Clock time** and **Countdown to serving**. Keep the serve marker, conflicts, and already-prepared tasks visible. The chart scrolls vertically and horizontally as needed; drag-to-move and drag-to-resize remain deferred.
- Provide simple **Move earlier/later** and **Move to Prep Session** controls or a start-time field. Keep deliberate placements when rebuilding the basic draft around an edited serve time or session assignment. Allow the cook to label a required component **Already prepared** so it leaves the actionable plan and dependent work remains scheduled.
- In the draft, place passive steps using the source minimum and account for actual elapsed wait implied by the cook’s selected Prep/Cook times. Flag source maximum violations and display required checkpoints. Show active work, waiting, and checks at a glance. Natural gaps can remain visible in the timeline.

## Release two and later

### Release two

- Add screenshot imports and Notion page imports, with review and correction of uncertain fields.
- Add shared access and site sign-in. The owner manually maintains the approved account allow-list; the website will not offer self-service account creation, now or in later releases. The allow-list should contain account identifiers, not passwords or secrets. A provisioned account can access the whole site and any site link shared with that account. There are no per-dinner invitations or narrower access scopes.
- Add cross-device persistence and live synchronization for shared meal and shopping data. The storage and hosting approach will be selected after the MVP based on the access model and migration needs.

### Later enhancements

### Flexible duration suggestions and confirmed replanning

Keep each task’s source minimum and maximum, where available, separate from an estimate or preferred duration. Use a preference only when it comes from the recipe or the cook. Explore longer durations for explicitly flexible tasks such as chilling when a longer wait improves the plan, for example by moving active work to Prep or easing a bottleneck near serving time. Respect the source range, prerequisites, equipment, pinned work, the chosen session times, and the cook’s batching decisions. Explain which constraint drove the suggestion and what would change.

Let the cook enter a longer duration and click **Confirm** to request a revised plan. Show the proposed changes, including affected start times or a conflict with the serve time, before applying them. Preserve manual placements and already prepared work. If a change is infeasible, explain the constraint and retain the current accepted plan.

**Example:** Change the pie dough chill from one hour to overnight. Replan around the confirmed interval, keep the shaped crust’s separate 30-minute minimum, and show whether the new plan shifts the Cook start or affects the serve deadline. A change beyond the recipe’s stated maximum should produce a conflict.

### Other deferments

| Defer | MVP treatment |
|---|---|
| Mobile compatibility and mobile-browser testing | Desktop web MVP. |
| Drag-to-move, drag-to-resize, and fit-to-screen chart controls | Scrollable recipe-column Gantt with clock-time and countdown labels, task selection, and editable time fields. |
| Segment renaming or splitting, presentation-only hide, and a general skip/undo workflow | Simple time/order controls, move between Prep and Cook, and **Already prepared** for dependency handoffs. |
| PDF and video imports, screenshot stitching, and authenticated Notion workspace integration | Recipe links and pasted recipe text. Notion and screenshots move to release two. |
| Grocery Stops CSV import/export, bulk store assignment, custom aisle or store management, merge/split controls, and saved ingredient aliases | Five default destinations, one destination per row, conservative merging, and local browser storage. |
| Multiple cooks, custom kitchen inventory, automatic equipment optimization, and break labels or break optimization | One active step at a time; one oven temperature at a time. Add **Number of Cooks** later, mapping the selected number to the maximum simultaneous active steps. |
| Shared access, sign-in, manually provisioned accounts, and live synchronization | Single-browser local data. These are release-two capabilities; self-service account creation is never planned. |

Live cook mode, step timers, alerts, and automated catch-up are outside the current roadmap.

## Thanksgiving reference dinner

Use the supplied Wen Dinner schedule, recipe links, screenshots, and the cook’s report as a representative acceptance fixture. It covers three dishes and illustrates grouping, dependencies, waits, oven temperature changes, and work moved to an earlier Prep Session. The detailed chart made ordering and overlaps clear, but its individual blocks made the full schedule hard to see at once. The app must also process other newly supplied recipes into new meals; Thanksgiving is an example, not hardcoded product content.

| Dish | Candidate segments for the Overview | Scheduling behavior to check |
|---|---|---|
| **Double Apple Pie** | Make and chill dough → Shape and chill crust → Blind-bake and cool crust → Prepare filling and assemble lattice → Bake pie → Cool and slice | Use the supplied Wen Dinner recipe screenshot as the timing fixture. The two chilling windows have different dependencies and remain visible when collapsed. The final cooling interval can overlap oven work for the other dishes. [Recipe](https://cooking.nytimes.com/recipes/1016924-double-apple-pie) |
| **Cheesy Potato Gratin Stacks** | Make cream sauce → Slice and stack potatoes → Bake covered → Top with cheese and finish uncovered → Rest and unmold | The cheese addition between oven phases stays actionable even when baking is summarized. Check whether oven steps at different temperatures conflict with the mac and cheese bake. [Recipe](https://www.recipetineats.com/cheesy-potato-gratin-stacks-muffin-tin/#recipe) |
| **Butter Chicken Mac & Cheese** | Marinate chicken → Roast and shred chicken → Make gravy → Finish butter chicken → Make cheese sauce → Cook pasta and combine → Assemble, bake, and rest | The gravy base can be represented separately from the later combination with cooked chicken. Active marinade prep and passive marinating should be separate schedule intervals. [Your Notion recipe](https://app.notion.com/p/Butter-Chicken-Mac-Cheese-422a5387c4bd81328bf8d5233163d91a) · [Verified recipe page](https://butter-chicken-mac-okh62z.buffmorningglory8.chatgpt.site/) |

### Apple pie scheduling fixture

The supplied Double Apple Pie screenshot lists **one pie, eight servings**, and shows **78 h 23 min total** in Wen Dinner. Use the individual steps and timing windows to construct the plan and to exercise screenshot-import behavior in release two. The displayed total does not establish how Wen Dinner chose durations from ranges.

| Step or window | Screenshot value | Expected planner behavior |
|---|---|---|
| Chill the wrapped dough disks | 1 hour minimum, up to 5 days | Keep the full range as a constraint. Suggest dough prep for Prep Session and compute the actual elapsed chill from the chosen schedule. |
| Chill the shaped crust | 30 minutes minimum, up to 24 hours | Keep this separate from the dough chill. Schedule it after shaping even if shaping moves to Prep. |
| Blind-bake and cool the crust | 400°F, 15 minutes weighted, then about 5 minutes unweighted. Baked crust can be made up to 24 hours ahead. | Keep weight removal as an actionable checkpoint. Treat the 24 hours as a make-ahead window. Wen Dinner displays an estimated 20-minute crust cool, which should remain labeled as an estimate. |
| Bake the filled pie | 15 minutes at 400°F, then about 75 minutes at 350°F | Keep the temperature change as a timed action. Do not overlap an oven task requiring a different temperature. |
| Cool the filled pie | At least 2 hours before cutting | Keep this minimum after baking. The oven is free during cooling, so other dishes can use it. |

For a sample finish-by time, the filled pie needs to start baking about **3½ hours before cutting**, based on its 90-minute bake and minimum 2-hour cool. Allow separate time for slicing and any oven transition. The earliest feasible start also depends on whether earlier dough or crust work has been completed. The MVP uses the source minimum in its draft and validates elapsed waits when the cook assigns earlier Prep. Searching for a better plan by extending the chill belongs to post-MVP.

The screenshot also makes a good ingredient-review fixture. Check that the vodka-and-water and water-only options stay alternatives, and retain the author’s serving and brushing substitutions. Verify that the imported method retains both oven temperatures and all 27 visible steps, even when the Overview groups them into six segments.

**Replay the edit.** Suggest **Make gravy** and **Start marinade** as Recommended Prep. When the cook assigns them to the Prep Session, give them a time the night before and remove those actions from the Cook queue. Keep the minimum marinade wait and the dependency from the prepared gravy base to **Finish butter chicken**. Keep roasting and shredding the chicken, combining it with the gravy, making the cheese sauce, cooking the pasta, and baking in Cook. Update the remaining draft around the serve time while respecting the cook’s chosen order and overlaps. The first action may move later, or remain pinned by pie cooling or an oven conflict. Show which one happened and why.

**Group steps by the output they produce.** Ingredient sections and headings are starting clues. Pick segment boundaries at natural handoffs, such as separating the gravy base from adding the chicken. User-driven segment renaming and splitting can follow the MVP. A segment can contain a mix of active work, waiting and checks. Its display is a summary of those intervals and its internal dependencies remain available to the scheduler. Changing a segment should propagate to its constituent tasks rather than shifting one opaque bar.

## MVP implementation decisions

### Start with Grocery Stops’ shopping UI

Create a separate app and port Grocery Stops’ aisle grouping, store filters, single-store assignment, manual item input pattern, and checkboxes. Keep the old project available. Its static page bundles the UI with a browser-local data store, seeded items, and the earlier hard-coded store list. For MVP, use browser-local structured storage; shared server storage is deferred until release two. Port the useful shopping interactions into components and use the new five-destination list. Leave CSV migration in the post-MVP scope. [Grocery Stops](https://grocery-stops-nwui2f.buffmorningglory8.chatgpt.site)

### Hosting and local data

**MVP direction:** build a static desktop web app and host it on a simple static web host. Avoid a dedicated application server, hosted database, identity system, and file-storage service in this release. Use IndexedDB (or another suitable in-browser structured database) for dinners, recipes, grocery rows, and Prep/Cook tasks. Keep the storage layer behind an interface and use stable record IDs so local data can be migrated to a shared store later. Browser storage is local to that browser profile and can be cleared by the user; cross-device access, recovery, and synchronization are not MVP capabilities.

Recipe URLs may not be fetchable directly from a browser because of source-site restrictions. Prefer client-side structured data when available and make paste-text fallback reliable. If broad link import requires a server-side fetch service, treat that as a scoped hosting decision rather than silently introducing a general-purpose backend. Revisit server hosting and shared storage when planning release two. The MVP can start without live AI; if live API calls are included, use a small trusted server-side or serverless endpoint to protect the API key. Never put the key in browser code.

### Recipe processing and scheduling

1. **Import.** Support recipe URLs where the browser can access usable content, and pasted recipe text as the reliable fallback. Screenshot and Notion import are release two. If server-side URL fetching is introduced, treat imported content as untrusted and apply SSRF protections: restrict destinations and redirects, cap time and response size, and reject private or local targets. [OWASP fetch guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
2. **Normalize once.** Validate structured recipe output, keep source references, and let the cook edit uncertain lines. Store ingredients and step amounts separately from timing and temperatures. Reuse a recipe's extraction and task analysis across dinners, keyed by source content, model, and schema version. Store recipe and meal data in the current browser profile for the MVP.
3. **Scale and calculate in code.** Scale quantities using their original amounts, merge compatible units, and map confirmed ingredient amounts into directions. An editable dependency-based planner places tasks from the serve time and independent Prep time, with at most one active step and no overlapping oven steps at different temperatures. Grocery recalculation, store assignment, checkoffs, and ordinary timing edits make zero AI calls. Run schedule examples against Thanksgiving data and other newly imported recipes.
4. **Build in slices.** Build the desktop app against the Thanksgiving fixture and at least one unrelated recipe set. Implement recipe link and pasted-text imports, recipe review, scaling, grocery management, and the MVP schedule rules. Defer screenshot/Notion imports and all account and synchronization work to release two.

### OpenAI API and cost

If using the OpenAI API, use the **Responses API** with structured outputs. Benchmark a configurable model on Thanksgiving recipes and recipes outside the fixture. Combine extraction and scheduling labels in one call per recipe when practical. Send screenshots to the model only after screenshot import is added in release two. Use bounded output, cap retries, measure token usage, and keep fallback calls explicit. An imported recipe stays editable when AI parsing fails or reaches its usage limit. [Model pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini) · [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

At the published mini rates of **$0.75 per million input tokens** and **$4.50 per million output tokens**, a text call with 4,000 input and 1,500 billed output tokens is **about $0.01**. Three such calls total **about $0.03**. Those are planning estimates for model usage alone. Image dimensions and quality settings, reasoning use, and retries affect the actual cost. Benchmark real imports, record token usage and latency, and set a small project budget and application-level usage limits before broader use. OpenAI project settings can enforce a budget, and recorded spend may slightly exceed it while enforcement takes effect. [API project limits](https://help.openai.com/en/articles/9186755-managing-your-work-in-the-api-platform-with-projects)

Only send needed recipe contents and avoid sending shopper identities or grocery checkoff data. Use server-side credentials and request non-storage for Responses when supported. Review API data controls for the distinction between response storage and abuse-monitoring retention. [API data controls](https://developers.openai.com/api/docs/guides/your-data)

### What the owner provides

- **For a fixture-based prototype:** no API setup. Use the supplied recipes and screenshots as reference data.
- **For live AI:** approve using the OpenAI API, use a dedicated OpenAI API project with billing enabled, and choose a monthly budget. API billing is separate from the ChatGPT subscription. A proposed starting budget for a small private test is **$5/month**, subject to the owner’s approval. [OpenAI API billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)
- **For deployment:** if live AI is used, keep the credential out of browser code and source control. The key must only be used in a trusted server-side environment; do not expose **OPENAI_API_KEY** to the client. [API authentication](https://developers.openai.com/api/reference/overview)

### Open-source leads

- **Recipe import:** [Python recipe-scrapers](https://github.com/hhursev/recipe-scrapers) or the independent [TypeScript port](https://github.com/recipe-scrapers/recipe-scrapers), both MIT. Test whichever matches the chosen stack against real links before committing.
- **Ingredient parsing:** [ingredient-parser](https://github.com/strangetom/ingredient-parser), MIT, can structure ingredient lines. Ingredient identity, unit compatibility, and how purchases merge still belong to the application.
- **Constraint scheduling:** [Google OR-Tools](https://github.com/google/or-tools), Apache-2.0. Its [job-shop example](https://developers.google.com/optimization/scheduling/job_shop) shows precedence and resource non-overlap. Attention, breaks, cooking holds, and deadline tradeoffs need their own model.
- **Product references:** [Mealie](https://github.com/mealie-recipes/mealie) is an AGPL-3.0 recipe, meal-plan, and list app. [Tandoor](https://github.com/TandoorRecipes/recipes) is a source-available reference whose repository describes additional selling terms. Review licenses before adopting application code. A small app using focused libraries is the proposed starting point.

## Acceptance checks

1. Import a structured recipe URL where browser access permits and a pasted recipe without a yield. An inaccessible URL offers paste-text fallback. Flag unreadable quantities or missing steps so the cook can fix them before planning. Exercise the workflow with Thanksgiving recipes and at least one unrelated recipe set. Test Notion and screenshot imports in release two.
2. Apply 0.5× and 2× to different dishes. Verify grocery totals, per-dish quantities, and inline ingredient amounts. Verify temperatures and stated cook times stay the same where the source gives no alternate timing. Test a separate recipe with explicit 2× batch instructions. Confirm store choice survives a quantity edit.
3. Use a fixture with two dishes needing different oven temperatures and continuous non-oven work. Verify the conflicting oven intervals are flagged. Verify that no more than one active step is assigned at a time, while passive waits may overlap, and a required checkpoint remains visible within a passive interval.
4. Replay the Thanksgiving edit. Verify that Recommended Prep status alone leaves a task in Cook. Move gravy and marinade prep to the independently timed Prep Session, then change dinner time. Verify that moved work leaves the Cook queue immediately, the Prep time stays fixed, and dependencies survive. In both Cook views, verify the shared vertical time axis, one column per recipe, task ordering and placement, serve marker, active/passive/conflict legend, and task editing. Switch between actual clock times and countdown to serving. Mark a required component already prepared and verify dependent steps remain in the plan.
5. Verify that meal and grocery edits persist after reload in the same browser profile, and that a second browser profile has separate local data. Cross-account access, invitations, and synchronization are release-two acceptance checks.

6. Plan the pie first with no prep moved, then with dough prep assigned the prior evening. The planned duration stays within both chilling ranges, the temperature switch remains visible in Detailed mode, and the oven becomes available while the finished pie cools. The agreed Prep time and serve time stay independent.

## Decisions confirmed

| Topic | Decision |
|---|---|
| Imports | Recipe links and pasted text in the MVP. Notion and screenshot imports in release two. PDFs and videos are later or out of scope. |
| Platform | Desktop web MVP with local browser storage. Mobile compatibility is post-MVP. |
| Timeline | Overview and Detailed recipe-column Gantt views, vertical time axis, clock-time/countdown modes, and basic manual edits. Drag-to-move, drag-to-resize, and live cook mode are deferred. |
| Kitchen | MVP allows one active step at a time and prevents overlapping oven steps at different temperatures. Burner and oven-space capacity are not modeled. A later **Number of Cooks** setting controls the maximum simultaneous active steps. |
| Prep | AI flags Recommended Prep. The cook assigns eligible work to a separately timed Prep Session. |
| Multipliers | Scale the grocery list and ingredient amounts in directions. Apply batch and timing changes only when explicitly described by the source. |
| Shopping | Harris Teeter, Trader Joe’s, Costco, Other, and Have at home. One destination per ingredient row. The MVP stores the list in the current browser. Release two adds manually provisioned accounts, shared site access, and synchronization; self-service account creation is not planned. |
