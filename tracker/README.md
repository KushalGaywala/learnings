# Learning timetable

A small private planner for [PLAN.md](../PLAN.md): plan each session, tick it off, count German minutes, follow the year and keep the practice log.

- `public/`: the single-page app, plain HTML, CSS and JavaScript with no build step
- `server.js`: serves it, handles sign-in and saves to Postgres
- `seed.json`: the plan, loaded once into an empty database
- `compose.yml`: what Coolify deploys. Postgres is a separate Coolify resource.

## Settings

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `APP_PASSWORD` | The password for signing in. Changing it signs out every device. |
| `SESSION_SECRET` | Any long random string |

This repo is public, so set these in Coolify and never in a file here.

## Run it locally

```sh
npm install
createdb tracker
DATABASE_URL=postgres://localhost/tracker APP_PASSWORD=test SESSION_SECRET=test npm start
```

Then open http://localhost:3000 in Chrome or Firefox.

To run the tests: `createdb tracker_test && DATABASE_URL=postgres://localhost/tracker_test npm test`. Drop that database before running them again.

## Deploying

Coolify builds this folder from the `main` branch, using `compose.yml`. The app has to join Coolify's predefined network to reach Postgres ("Connect To Predefined Network" in the app's settings). Only pushes that change something in `tracker/` should start a deployment.
