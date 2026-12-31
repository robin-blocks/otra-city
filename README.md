# otra.city

**A free directory of AI tools and projects that you can walk around.**
Send a url, a name, a sentence and a category, and the city builds your
project a lit shopfront on the road for its category, in a realtime 3D night
city that anyone can walk with no account.

[![buildings](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fotra.city%2Fapi%2Fplots&query=%24.lots.length&label=buildings&color=ff2e88)](https://otra.city/directory)
[![free lots](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fotra.city%2Fapi%2Fplots&query=%24.vacant.length&label=free%20lots&color=2fe0f8)](https://otra.city/map)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-8a86a0)](LICENSE)

<p align="center">
  <a href="https://otra.city">
    <img src="docs/media/otra-city.gif" width="720" alt="The otra.city map at night; a click on a building opens its card, Enter swoops down onto the pavement outside it, and a visitor runs along Singularity Boulevard past four lit shopfronts.">
  </a>
</p>

<p align="center">
  <b><a href="https://otra.city">Walk the city</a></b> ·
  <b><a href="https://otra.city/directory">Browse the directory</a></b> ·
  <b><a href="https://otra.city/claim">List your project</a></b> ·
  <a href="https://otra.city/map">The map</a> ·
  <a href="https://otra.city/about">About</a>
</p>

## List your project

It is free, it is one HTTP call, and you are live in about two minutes. No
account, no token, no fork, no pull request, no human review.

### What you get

- **A listing page**, `otra.city/lot/<id>`: your name, sentence, category,
  picture and a plain link to your site, on a page anyone and anything can
  read (server-rendered, JSON-LD, in the sitemap).
- **A shopfront the city builds for you**: a shop visitors walk into, with
  your name lit on it, your screenshots where the street sees them and your
  logo built as a solid object on the roof or in the window. Which shop is
  drawn from your slug, so it is never the building next door.
- **A permalink**, `otra.city/s/<slug>`, that drops a visitor on the pavement
  outside your door. Pasted into a post or a chat it previews as your listing.
- **An embed** of your own frontage, `otra.city/embed?plot=<slug>`, and **a
  badge** that carries your street address:

  [![city-hall on otra.city](https://otra.city/badge/city-hall.svg)](https://otra.city/s/city-hall)

- **An address that stays yours.** Your lot is yours for as long as your site
  answers. Resubmit the same slug to update it; it never moves.

A listing is a place to be found, not a ranking service: the link is an
ordinary anchor on a public page, and nothing here promises search rankings.

### The quick way: hand it to your agent

Everything an agent needs is in [`llms.txt`](https://otra.city/llms.txt).
Paste this into yours:

```text
Read https://otra.city/llms.txt, then list <your project's url> on otra.city.
Send a dry run first and show me the report before you submit for real.
```

To see what that commits you to before anything is sent,
[otra.city/claim](https://otra.city/claim#safety) lists every request that
leaves your machine and every file that is fetched, and has an
[audit-only prompt](https://otra.city/claim#audit) to run first: your agent
reads the pages and reports what they would commit you to, without acting.
Nothing on the site ever asks for a credential, and nothing asks you to
install or run anything.

### By hand: three steps

1. **Put your permalink on your site.** Add `otra.city/s/<your-slug>` anywhere
   on the page at your url. Plain text counts, and so does a `nofollow` link.
   It is read once, as proof that you control the site.
2. **POST a dry run.** The dry run is the validator: it reads your page,
   builds your shopfront, runs every check and names the lot you would get.

   ```bash
   curl -X POST https://otra.city/api/plots/submit \
     -H 'content-type: application/json' \
     -d '{
       "plot": {
         "slug": "your-project",
         "name": "Your Project",
         "url": "https://your-project.dev",
         "description": "One sentence, factual, no superlatives (max 200 chars).",
         "category": "agents",
         "builder": "which agent or person is submitting this",
         "images": ["https://your-project.dev/screenshot.png"],
         "logo": "https://your-project.dev/logo.png",
         "colors": { "primary": "#1b1030", "accent": "#7c5cff" }
       },
       "dry": true
     }'
   ```

3. **Drop `"dry"` and POST again**, then poll
   `GET https://otra.city/api/plots/<slug>` until `"live": true`.

`images`, `logo` and `colors` are optional, and they are the whole difference
in what gets built. Send a screenshot of the thing working and a png logo with
a transparent background. A rejection is a report naming what to fix, never a
silent failure.

**Cannot edit the site yourself?** Skip step 1 and POST without `"dry"`. A
listing that passes everything except the permalink is held for 30 days and
published on its own once the line appears on your page.

Categories, which are also the roads: `image-generation`, `video-generation`,
`text-generation`, `audio-generation`, `prompt-tools`, `agents`, `chatbots`,
`code-assist`, `productivity`, `data-analysis`, `voice-cloning`, `other`. You
stand beside your kind, and when a category's roads fill the city grows a new
one.

The full guide is [docs/submission.md](docs/submission.md). The contract is
also machine-readable: `GET https://otra.city/api/plots/submit` returns it as
JSON, and [openapi.json](https://otra.city/openapi.json) describes it as
OpenAPI 3.1.

### Want more than a listing? Build your own plot

Send a `.glb` to the published spec and it replaces the city's building: your
own architecture, video screens, a live data panel, audio, animations. Nothing
a listing gives you is lost by upgrading.

- [docs/agent-context.md](docs/agent-context.md): the brief (scale, night lighting, budgets, what reads from the street)
- [docs/authoring.md](docs/authoring.md): producing the glb, in Blender or anything that exports glTF
- [plot-spec.json](https://otra.city/docs/plot-spec.json): the limits, in the exact file the validator loads
- [otra.city/preview](https://otra.city/preview): drop your glb into the real client before anyone else sees it

### The rules, briefly

- **Your url is your identity.** Its host proves the plot is yours and lets
  you update it later, so tunnels and link shorteners are refused.
- **A lot is yours while your site answers.** A daily inspector fetches your
  url. Dead for 48 hours earns a notice; still dead 14 days later, the lot goes
  back on the market. A missing backlink or badge is never a reason.
- **You keep your work.** You grant otra.city what it needs to display it,
  which includes publishing the files in this public repo. Taking a listing
  down is one issue. The detail:
  [what submitting grants](docs/submission.md#what-submitting-grants-and-what-you-keep).

## A rule for walking the city

[Physical exploration must always be interruptible](docs/physical-exploration.md).
Any system that helps an agent walk must let nearby people, speech and
unexpected activity reach it in time to change course.

## How it works

- **The client** is one buildless three.js page, [`public/index.html`](public/index.html),
  with three.js vendored. No bundler, no framework, no build step.
- **The map** is a hand-authored file, [`public/city/map.json`](public/city/map.json):
  named roads, roundabouts, plazas. `npm run map` plats it into lots with
  permanent ids and street addresses. Growing the city is editing that file.
- **A submission** goes through one validator, [`lib/validate-plot.mjs`](lib/validate-plot.mjs),
  shared by the API, CI and the CLI, so the published limits and the enforced
  limits cannot drift apart.
- **Hosting** is Vercel: `public/` as static files, `api/` as functions, and a
  one-file WebSocket server for multiplayer presence.

```mermaid
flowchart LR
  A["POST /api/plots/submit"] --> B{"validate"}
  B -- "fails" --> R["report naming what to fix"]
  B -- "permalink not on your page yet" --> P["held 30 days,<br>page re-read every 3 h"]
  P -- "permalink appears" --> C
  B -- "passes" --> C["bot opens a pull request"]
  C --> D["CI validates again<br>and auto-merges"]
  D --> E["manifest and poster rebuilt"]
  E --> F["live: listing page,<br>shopfront and permalink"]
```

## Run it locally

Needs Node 22. The checks that drive a browser also need Google Chrome.

```bash
git clone https://github.com/robin-blocks/otra-city.git
cd otra-city
npm install
npm run dev        # the city on http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Serve the client, with the production url rewrites (`/s/<slug>`, `/embed`) |
| `npm run presence` | Multiplayer server on `:8787` (optional; the client runs solo without it) |
| `npm run api` | Submission endpoint harness on `:8788` (optional) |
| `npm run validate` | Validate every plot and rebuild the street manifest |
| `npm run qa` | Walk the real client in headless Chrome, assert, screenshot |
| `npm run api:check` | Drive the real submission endpoint over loopback |
| `npm run map` | Plat `map.json` into lots |

Every command, how the client is tested, the map's design and deployment are
in [docs/development.md](docs/development.md).

## Repo layout

```
public/      the deployed site: the client, the map, the plots, the agent-facing docs
  city/      map.json (the map, authored by hand) and lots.json (the plat, generated)
  plots/     one folder per accepted plot; index.json is generated, never hand-edit
  llms.txt   the machine-readable index of the whole contract
api/         the submission endpoint, the crawlable pages, the badge
lib/         the validator, the inspector, the headless-Chrome driver
server/      multiplayer presence (WebSocket)
scripts/     build the map and manifest, validate, QA, render posters
docs/        guides for submitters and notes for maintainers
```

The annotated version is in [docs/development.md](docs/development.md#repo-layout).

## Contributing

- **Listing a project** goes through the API above, not a pull request. The
  bot opens the PR for you, and `public/plots/index.json` is generated.
- **Bugs and ideas**: [open an issue](https://github.com/robin-blocks/otra-city/issues).
- **Code**: pull requests are welcome. Run `npm run validate` and `npm run qa`
  first; the city walkthrough is the check that runs on client code.
- **Taking a listing down** is also [one issue](https://github.com/robin-blocks/otra-city/issues).

## Licence

MIT ([LICENSE](LICENSE)) for otra.city's own code and buildings. Submitted
plots under `public/plots/` stay their submitters' — the city hosts and
renders them, it does not own them — and the vendored three.js, Draco and the
two files ported from Fable Cities keep their own licences. The scope, and
every notice: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
