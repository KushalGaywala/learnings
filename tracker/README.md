# Habit tracker

A small private tracker for what I do every day and what I have to do. The courses themselves live in another app; this one only plans and records.

- **Week** shows one week with its days: plan to-dos by dragging or in their form (the pencil that shows when you point at one, or hold it on a phone), tick them off, and note how it went. A to-do without a day waits behind the "Unassigned" button above the days, which opens a large dialog with them by category. Drag one and the dialog makes room for the days; let go and it comes back as long as there are more. Dropping a to-do on that button takes its day off.
- **Month** is a calendar with the blocks and to-dos of each day. It always shows six weeks, with the days before and after the month, so it keeps its height.
- **To-do** is for changing things: rename, reorder, add and remove categories, and change, move, tick off or delete the to-dos in them. It has a search.
- **Every day** there is a block for each column that says how the session felt: good, so-so, bad, or not done. It starts with German, DSA and Learning.

Columns are changed right in the week: click a name for a small dialog to rename or remove the column, drag it (or use the arrow keys) to move it, and click the + that shows after the last one when you point at the names to add one. On a phone, adding is in the dialog of any name. Categories are changed in To-do. Removing one that is in use only hides it: a category can be put back there, and a column comes back when you add one with the same name. In To-do a removed category can also be deleted with its to-dos.

## The plan

`seed.json` has the courses from [PLAN.md](../PLAN.md), with a day for each part: Tuesday (1 h) and Saturday (3 h) for the current area, and some Thursdays (1 h) for an exercise in the area before it. Saturdays also hold the small projects and the tests. It is loaded once; later changes happen in the app. If a week slips, "Move the remaining to-dos to next week" under the week keeps the weekdays.

- `public/`: the single-page app, plain HTML, CSS and JavaScript with no build step
- `server.js`: serves it, handles sign-in and saves to Postgres. A database from the first version keeps its German days and whatever I added or finished; its old tables stay, unused.
- `compose.yml`: what Coolify deploys. Postgres is a separate Coolify resource.
- `compose.dev.yml` and `dev/`: local development and tests

## Settings

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `APP_PASSWORD` | The password for signing in. Changing it signs out every device. |
| `SESSION_SECRET` | Any long random string |

This repo is public, so set these in Coolify and never in a file here.

## Run it locally

You only need Docker. Everything runs in containers:

```sh
docker compose -f compose.dev.yml up --build -d
```

Then open http://localhost:43117 in Chrome or Firefox and sign in with `dev`. Changes to `server.js` and `public/` show up when you reload the page.

```sh
docker compose -f compose.dev.yml run --build --rm api-test   # the server
docker compose -f compose.dev.yml run --rm ui-test    # the page, in Chrome, Firefox and Safari's engine
docker compose -f compose.dev.yml down -v             # stop, and delete the local data
```

Each test run gets a new, empty database. Screenshots from the page test go to `dev/shots/`.

## Deploying

Coolify builds this folder from the `main` branch, using `compose.yml`. The app has to join Coolify's predefined network to reach Postgres ("Connect To Predefined Network" in the app's settings). Only pushes that change something in `tracker/` should start a deployment.
