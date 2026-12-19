# StyleLocal — private photo-first studio (Next.js)

A single-owner, loopback-only outfit studio: upload one photo, describe a vibe, and get a small
batch of image try-ons. From there you pick any look you like and expand its style into two more,
or search comparable local prices for it. There are no stages to walk through. Generation runs on
**your own OpenRouter API key**, which you set in the app's **Profile** page.

## Run

```bash
./run run          # build if needed, then serve on 127.0.0.1:8765
./run stop
./run dev          # next dev with hot reload, same host and port
./run build        # production bundle only
npm test           # unit tests (tsx --test)
npm run typecheck  # tsc --noEmit
```

From your own computer: `ssh -N -L 8765:127.0.0.1:8765 root@YOUR_VPS_IP`, then open
`http://127.0.0.1:8765/`. No public app port is needed.

Open **Profile** first and paste an OpenRouter key (`sk-or-…`). It is written to `config.json`
with `0600` permissions, is never sent back to the browser (only a masked preview is), and
"Test connection" verifies it against OpenRouter without paying for a generation.
`OPENROUTER_API_KEY` in the environment works as a fallback; a key saved in Profile overrides it.

### Models

| Role | Default | What it does |
| --- | --- | --- |
| Image edit | `google/gemini-nano-banana-3` | The clothing-only try-on edits. Must accept an input image **and** return an image. |
| Vision & planning | `google/gemini-3.8-flash` | Outfit planning, photo palette, colour scans, look descriptions. |

Images dominate the bill. At the flash-tier rate an edit is roughly **$0.04**, so a six-look batch
is about **$0.25** and each expansion about **$0.08**. The start form shows the running estimate for
the configured model; `perImageCost` in `src/lib/settings.ts` holds the rates and the date they were
checked. Batch size (4, 6 or 8) is the main cost lever and is chosen per run.

Both models are editable in Profile. Set `OPENROUTER_BASE_URL` to use an OpenRouter-compatible
proxy. Each image edit and each analysis bills to your key.

## Architecture

One long-lived Node process holds everything: in-memory jobs, the SQLite gallery, `sharp` image
work. **Do not deploy this to a serverless or edge target** —
background batches live in process memory and would be lost.

| Concern | Module |
| --- | --- |
| Provider calls (chat JSON + image edit) | `src/lib/openrouter.ts` |
| Profile settings and key storage | `src/lib/settings.ts` |
| Outfit planning, validation, prompts | `src/lib/plan.ts`, `src/lib/recipes.ts` |
| Photo normalisation, thumbnails | `src/lib/photo.ts` (sharp) |
| Palette, colour scan, descriptions | `src/lib/vision.ts` |
| Gallery database | `src/lib/db.ts` (better-sqlite3) |
| Saving, description queue | `src/lib/gallery.ts` |
| Batch orchestration, cleanup | `src/lib/jobs.ts` |
| Expansion, and hand-picked combinations | `src/lib/expansion.ts` |
| Garment cut-outs and their queue | `src/lib/items.ts` |
| Retailer search and parsing | `src/lib/shopping.ts` |
| Request guards (loopback, same-origin JSON) | `src/lib/guard.ts` |

API routes live under `src/app/api/`; owner-only images are served by `src/app/gallery/[file]`,
`gallery-thumb/[file]` and `generated/[file]`. `src/instrumentation.ts` prepares the private
directories, migrates the database and starts the hourly cleanup when the server boots.

A session has three live states — `analyzing`, `generating`, `ready` — plus `error`. There is no
selection funnel: `ready` simply means nothing is in flight and every look is actionable. Shopping
is not a job phase at all; it is a per-look lookup cached in memory by `src/lib/shopping.ts`.

The UI is one client page (`src/app/page.tsx`) plus components in `src/components/`, styled with
Tailwind v4. `LookCard` is shared by the session grid and the saved gallery so both always offer
the same actions, and `StatusBar` is docked inside the sticky header.

The three styles — Gallery (white), Stone (warm) and Noir (dark) — are colour token sets in
`src/app/globals.css`, selected by a `data-theme` attribute and stored only in that browser's
`localStorage` as `stylelocal.theme`. Themes carry colour only: shape is fixed app-wide by the
`--radius-soft` scale, so panels, cards, sheets and fields keep the same soft corners in all
three. No component branches on the theme, and `src/components/ui.ts` holds every control recipe
— primary, secondary, danger, segmented control, chips and fields — so a button looks and behaves
the same wherever it appears. Changing styles does not restart jobs, send photos or affect saved
looks.

`app.py`, `test_app.py` and `index.html` are the retired Python implementation, kept for
reference. Nothing in the Next.js app reads them, and the hermes-agent Codex plugin is no longer
a dependency.

## Journey

Upload a full-body photo, write a free-text vibe, choose how many looks to start with (4, 6 or 8)
and explicitly consent to photo colour analysis and image edits. The vision model first analyzes
the image for a tentative four-colour clothing palette; only after that succeeds does it start the
batch as a background job, with at most two edits in flight at once. The palette sits above the
grid but is subordinate to the requested vibe. A separate text-only planning pass designs the
outfits from that vibe and the selected shopping department; it does not receive the original
photo. The plan is checked for duplicate outfits, explicit cotton requests and season conflicts
before any image edits begin, with one automatic replan if validation fails. Winter looks must list
outerwear and boots, and summer looks reject heavy winter garments. A plan of the wrong length is
rejected rather than trimmed. The edit prompt asks the provider to change only visible garments and
requested accessories while preserving the original face, expression, pose, framing and scene.
These are instructions to a generative image provider, not a guarantee of pixel-perfect
preservation or perfectly rendered fabrics.

Progress is reported in a bar docked under the header — never at the bottom of the page — and looks
appear in the grid as each image finishes. When the batch settles, every card offers the same three
actions, with no selection quota and no stage to unlock:

- **Expand styles** — two more images generated *from that look's image*, not from your original
  upload. Give it a new direction and optional accessories; repeated edits may drift from the
  original person's details. Expansions append to the same grid, badged with the look they came
  from, and ids keep climbing so lineage stays readable.
- **Find similar** — comparable Magasin.dk listings for that one look, searched on demand.
- **View items** — the garment list with colour circles and any stored
  visual description.

With **"Also cut out the individual garments"** switched on in the start form (the default), every
finished look is additionally split into one isolated product image per garment, queued behind the
batch on a single worker so it never competes with look generation. Those land in **Items**, a
wardrobe you can search and pick from: choose up to six garments from any looks, and "Try this on"
generates one new image of that combination on the look the first garment came from. The toggle
shows the real cost before you start — roughly four extra images per look. Cut-outs that fail (a
provider refusal marks a queue unavailable in seconds) can be re-queued from the panel.

Saved looks offer exactly the same actions, so a look from an earlier session is no different from
one generated a minute ago. Expanding from the saved gallery with no session open starts its own
small two-image batch. The header's "Start over" returns to a fresh photo-and-vibe form; an
unfinished batch asks before stopping. That clears the current original and session, not saved
looks.

Every completed image is automatically saved to the private gallery with a lightweight thumbnail.
In the items dialog, explicitly consent and choose "Scan all item colours" to send that saved
generated image — not the original upload — to the vision model once. The result estimates every
listed garment in one pass, or identifies visible garments first if an older recovered look has no
parts. Unclear, hidden or absent garments remain unknown; estimated hex colours may vary with
lighting and are stored with the saved look in SQLite. The scan is cached instead of repeated for
every opening. No automatic provider scan happens without fresh consent.

## Saved-gallery search and generated-image descriptions

Each newly generated, finished look is saved first, then queued for a separate, single-worker
visual analysis of that generated image. The queue does not block image editing or saving. With
the generation/expansion consent shown in the UI, the provider returns a short summary, style and
up to twelve visible items with displayed colour, apparent texture/material, silhouette/fit and
design details. Unclear features are left unknown; these are image interpretations, not confirmed
fabrics or exact products. The result is stored in `look_descriptions` linked to the saved SQLite
look. The card shows the summary and style; "View items" includes all observed details alongside
the original recipe list and its independently sourced colour circles. A pending card refreshes
until ready or failed. If analysis fails, the recipe stays searchable and the card says the visual
description is unavailable; an interrupted pending analysis is marked unavailable at startup
rather than silently retried.

Search in Saved looks matches every entered word against the saved title, vibe, city, recipe
labels, any previously consented colour-scan labels/names and, where available, visual description
fields. Filtering is local in the browser: typing, viewing a description and opening "View items"
do not send images to the provider. Legacy saved images are never queued or analysed merely
because the app starts or the user browses/searches the gallery; they still match their existing
metadata. This gallery is owner-local, not an account-based multi-user SaaS.

The local recolour tool and its ONNX clothing model were removed in December 2026: the category
masks were too rough to trust. Looks saved by it earlier still show as "Local colour edit".

## What the shopping results mean

Shopping is per look and on demand: press "Find similar" on any look, at any time. The first press
starts a live search and the dialog polls until it settles; the result is cached in memory because
listed prices go stale.

Each result is a comparable listing, not the exact AI-generated garment. At upload, choose the
shopping department (Men's by default, Women's, or Unisex); the app searches that department and
accepts a direct product only if Magasin's product-tile department metadata matches it. This
choice is not inferred from the person's photo. Winter denim shops the denim jacket and its warm
overcoat separately. The shown range uses up to three live search results per garment whose
product names match broad garment terms; denim jackets additionally require jacket wording. When
both a member-only Goodie price and a normal price appear, the normal listed price is used and
labelled. A rough outfit total appears only when every garment has a listed range. Product links
are direct retailer listings; a search link is provided even if no price was found. Magasin has a
store in Aarhus, but this app does not check branch stock, fit or sizing. Prices may change
between the search and a visit. If scraping is blocked or results cannot be parsed, the app says
"No verified price found" rather than inventing one.

## Privacy and limitations

The server binds to loopback, rejects requests whose `Host` is not `127.0.0.1`/`localhost`, and
requires same-origin `application/json` for every state-changing call. Anyone who can reach the
port is the owner — keep the SSH tunnel private.

Originals are normalized in memory and sent to the configured OpenRouter vision model for a
photo-based clothing-colour assessment first, then for image edits only after that succeeds; they
are not saved to disk. The suggested palette is an estimate based on visible colours and contrast,
not an objective determination of someone's ideal colours. Lighting and camera processing affect
it. A job, including its original, expires after roughly two hours or can be ended sooner; edits
already in flight cannot be recalled from the provider. Completed images and look metadata live
owner-only in `gallery/` and `gallery.sqlite3` (file permissions `0600`, directories `0700`) until
you delete individual looks; ending a session does not remove them. Saved images are resent only
for a separately consented expansion or a separately consented colour scan; newly generated images
are additionally analysed for descriptions under the generation/expansion consent. Pre-existing
gallery images are never described automatically. Pre-existing generated previews were migrated to
the gallery as "Recovered look" records; their outfit recipe may be unknown. Orphaned temporary
`generated/` files are pruned after roughly 24 hours. Server restarts erase in-memory jobs but not
saved looks. One image batch runs at a time with two concurrent provider calls, and an expansion is refused
while images are still generating. Generated try-ons
are visual approximations, not accurate fit or exact product representations.

`config.json`, `gallery/`, `gallery.sqlite3`, `generated/`, `items/` and the server log are
owner-only and listed in `.gitignore`. Deleting a saved look also deletes its cut-outs, their
thumbnails and their rows.
