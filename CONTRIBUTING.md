# Contributing

Issues and pull requests are both welcome. The README is for people using the
tool; this file is for people opening the code.

## The shape of it

Plain static files. **The site has no build step, no dependencies, no package
manager, nothing pulled from a CDN.** A pull request that adds a library, a
bundler or a framework will not be merged; if something really needs one, open an
issue first and say what for. The one script from elsewhere is Cloudflare's visit
counter, and the page works without it.

`worker/`, `supabase/` and `apps-script/` run outside the browser. The Worker
has no dependencies either: `tests/unit/` runs it under Node against a stand-in for
its database (`tests/worker-fakes/`), and "Running it" below starts the real one on
your machine. Merging into `main` deploys its code; a schema file is run by hand.
Only the browser tests in `tests/e2e/` have dependencies, and nothing in `site/` or
`worker/` may import from there.

```
site/          everything the browser downloads; Cloudflare serves it as it is
  index.html   markup and the ordered list of scripts
  css/         one stylesheet per concern
  js/          one file per concern, loaded in order; boot.js runs last, then
               the eight that scripts ask for: maps.js, highlights.js,
               news.js, vp-race.js, matchup.js, by-map.js, captures.js,
               by-hour.js
  assets/      map renders, game icons, the link-preview card and the search image
  _headers     response headers, the CSP among them
worker/        wvwrelink.com/api: takes each script's signed results into a
               Cloudflare D1 database, serves the page its reads and tells it by
               WebSocket (/api/ws) when newer matches are in; the routes are in
               index.mjs, the game's update notes in notes.mjs
apps-script/   the three Google Apps Script projects: the kills history and the
               teams notice, each behind a spreadsheet, and the update notes; the
               copies they are pasted from
supabase/      the reader: one function run from two regions, one per server group
               of the game's API, each pushing the newest match bodies to the Worker
               every 20 seconds
tests/         unit/: node --test, one folder per subject: page/ (the site's scripts
               in a node:vm), worker/, supabase/, apps-script/, checks/ (scripts/),
               github/ (the branch pruning), e2e/ (the browser tests' own helpers);
               worker-fakes/: the Worker's database and signed calls, faked for unit/;
               e2e/: the browser tests (Playwright Test)
scripts/       the checks (check-*.mjs), the helper they import and the contract
               they compare against
.github/       the workflows that run them, and the branch pruning
wrangler.jsonc the root Worker: serves site/ as static assets, no code
```

## Four things that will bite you

**The scripts are not modules.** They share one global scope, so the order in
`index.html` decides everything: `config.js` and `dom.js` first, because
everything reads them, and `boot.js` last, because it starts the page. A new file
goes into that list at the right position. Nine files are outside the order:
`region.js` runs in the `<head>`, before the first paint, and can use nothing from
the others; `maps.js`, `highlights.js`, `news.js`, `vp-race.js`, `matchup.js`,
`by-map.js`, `captures.js` and `by-hour.js` run after all of them, when
`maps-early.js` (the first), `boot.js` (the next two), `panels.js` (the next two)
and `stat-popovers.js` (the last three) ask for them.

**The Content Security Policy is strict.** It names every host the page talks to,
and the browser blocks any other quietly: the page looks fine and the feature
simply does not happen. If a change needs a new host, say so in the pull request
and say why. The policy is a response header in `site/_headers`, never a `<meta>`:
in Chromium a `<meta>` policy holds back the preload scanner, and the scripts end
up requested one after another.

**Reduced motion is honoured only for those who ask.** With
`prefers-reduced-motion: reduce`, what moves on its own and never stops (the
embers, the pulses, the sheen, the live dots) stands still: `site/css/base.css`
lists those animations, and `idleWhenUnwatched` in `site/js/boot.js` stops the
canvas. The loading indicator keeps turning, since stopped it looks stuck, and the
animations that run once still play. For everyone else nothing changes.

**What comes back from the API or the spreadsheet is text, never markup.**
Guild names are written by other people and end up on the page. They go in as
text content. Passing one to the page as markup (`innerHTML` and the like) turns this
tool into a way to attack the person using it.

## Running it

Serve it over http rather than double-clicking the file — the Content Security
Policy does not behave the same on a `file://` URL:

    python3 -m http.server 8000 --directory site

Then open `http://localhost:8000`. No API key, no account, nothing to set up.

To run the Worker too (needs `npx`, no Cloudflare account), build its local database once and start it:

    cd worker
    for f in schema.sql schema-*.sql; do npx wrangler@4 d1 execute wvwrelink --local --file "$f"; done
    npx wrangler@4 dev

It answers at `http://localhost:8787/api/health`. The database starts empty, so
`/api/latest` and `/api/kills` answer 503. The page on port 8000 does not reach it:
it asks `/api` on its own address, gets a 404 and falls back to the game's API and
the spreadsheets.

Node 22.18 or later runs all the tests. The rules (the Worker's, the scripts' and
the page's, its scripts loaded into a `node:vm`) need nothing installed:

    node --test "tests/unit/**/*.test.mjs"

A script's rules may be tested in more than one file: `grep -rl <function> tests/unit/page`
finds them. A value read out of the page goes through `clone` (`harness.mjs`) before a
strict `deepEqual`, since it comes from another VM context.

The browser tests open the page in a real Chrome, with Playwright Test pinned in
`tests/e2e/package-lock.json`:

    cd tests/e2e && npm ci --ignore-scripts && npx playwright test

They drive your installed Google Chrome, or the executable `CHROME` names
(`CHROME=/usr/bin/chromium npx playwright test`); no browser is downloaded. They
serve `site/` with its real headers (`SITE_DIR` serves another folder), answer the
API and the sheets from a recording in `tests/e2e/data/recordings.json.gz`, so they
run offline, and start the page's clock at the recording's instant. A test fails
on an exception, a console error, a Content Security Policy violation, or a URL
that was not recorded (the message names it). A skipped test fails the run; on CI a
test that passes only on its retry is a warning.

A test goes through the screen, the network and the clock: it finds an element
by its role and its text (`getByRole`, `getByText`; a class only where neither
names it), counts requests (`page.on('request')`) rather than calls, and waits on
what is drawn or on the clock. What none of those shows is asked through one file,
`tests/e2e/support/page.mjs`; `tests/unit/e2e/spec-port.test.mjs` fails on a name
from `site/js/` anywhere else under `tests/e2e/`. A test added in place of an older
one says so in its pull request, and the older one goes, or the pull request says
why it stays.

After a change that makes the page fetch something new, record again from the
real hosts and commit the file. The old recording is replaced only if the whole
suite passes against the new one:

    cd tests/e2e && RECORD=1 npx playwright test

(`RECORDINGS=/some/path.json.gz` writes the new recording there instead.)

The page runs your JavaScript in that Chrome, so run a stranger's pull request
in CI, not on your own machine.

A pull request needs four checks to pass (`.github/workflows/checks.yml`):

- `structure`: `node scripts/check-structure.mjs`, with no network and no install. It
  also compares the README's Privacy tables with the code: every host the page
  fetches and every key it stores must be listed there.
- `syntax`: every script outside `tests/` parses; the step in `checks.yml` runs as it is
  in a shell.
- `rules`: the `node --test` command above.
- `page`: the browser tests, on four machines (`e2e (1/4)` to `e2e (4/4)`). It also
  fails if the page goes over its budget (`tests/e2e/data/budget.json`) or a file's
  coverage under `node --test` falls (`tests/e2e/data/coverage.json`); the message
  says which. The browser's own coverage is only reported: it moves a little between
  runs of one commit.

In `tests/e2e`, `npm run coverage` runs both suites and compares; `npm run
coverage:write` runs only the node tests and rewrites `data/coverage.json`.

GitHub also asks for a branch up to date with `main` and a CodeQL scan that raises
no alert of medium severity or higher.

Another job, `warn`, blocks nothing; its summary says what failed. It runs the tests
tagged `@timing` (they count frames, which a busy runner moves), `@quarantine` (one
that fails for the machine, not the page, until it is fixed) and `@advisory` (the
axe accessibility scan, `tests/e2e/axe.spec.mjs`).

## Words used in the code

From the game:

- **reset**: the weekly end of every match, on a fixed day and hour per region (`RESET_SCHEDULE`, `js/relink.js`);
  the scores start again and teams may change tier.
- **relink**: the reset, about once a month, at which the game also puts the guilds into new teams. Every
  relink is a reset; most resets are not one.
- **lockout**: the moment, before a relink, after which a guild can no longer choose where it plays next.
- **tier**: one match of three teams (red, blue, green); tier 1 is the top of its region.
- **skirmish**: a two-hour round of the match, called a block in some texts; its places pay victory points (**VP**),
  and VP decide the week.

The comments in `site/js/` and `worker/` lean on a few words in a narrow sense of their own:

- **copy**: the Worker's stored copy of each match's newest game data, served at `/api/latest`.
- **body**: one match's full game data, as the game's API gives it; the copy holds it without
  its finished skirmishes, which `/api/history` gives back (`latestJoin` in `js/api.js`). The
  **summary** is what `/api/latest/summary` serves: the same, without the bodies.
- **board**: three things, by file: the skirmish scores in the Worker, the standings
  list in `js/panels.js`, and the scoreboard beside a map in `js/maps.js`.
- **server group**: the game's API answers from two groups of machines, and one can
  lag behind the other. Also written "pool" or "lagging node".
- **first sight**: the moment this page first saw a match's score, used as its `at` until a
  copy or the kill history dates it better (`js/api.js`).
- **peek**: the page's light, repeated read of the summary while the tab is visible, which
  loads more only when a match is ahead (`js/standings.js`).
- **in hand**: already in the page's memory (a summary, a body), so using it costs no request.
- **push**: two things: what a script or reader sends the Worker, signed; and what the
  Worker sends the page over `/api/ws` when a newer copy lands.
- **source**: who feeds the Worker (the kills script, the notice script, the readers); the
  database remembers when each last reported.
- **entrance**: the Worker's route that takes a source's push in and checks it (`/api/ingest/...`).
- **door**: an entrance, or any other way in to the database; `worker/wrangler.jsonc`
  keeps the others shut.

## Style

Match whatever is around you. Comments explain **why**, right next to the code
that needed the reason, not what the code does.

## Pull requests

One concern each: a fix and a redesign on the same branch cannot be taken apart.

A change in what the page does brings its test in the same pull request: a
rule in `tests/unit/`, or a browser test in `tests/e2e/`. For a rule of the page,
`tests/unit/page/harness.mjs` loads the scripts and stands in for the DOM and the
clock; `tests/unit/page/panels.test.mjs` is a short example to start from. A bug fix brings a test
that fails before the fix and passes after it.

If a change is visible on the page, add a screenshot.
