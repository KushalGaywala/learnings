# Learning plan

Learn the basics of each area once, keep them alive with practice every week, then grow into bigger projects.

German comes first: 2 hours a day. DSA is a daily habit too, whatever else is planned. The courses get 4 to 5 hours a week: Tuesday (1 h), Saturday (3 h) and some Thursdays (1 h). In a bad week, skip the courses and keep German and DSA.

The day of every session is in the [habit tracker](tracker/README.md), which also records how German, DSA and learning went each day.

## Every tech session

1. Write the code yourself, from the docs. No AI-written code, and turn off AI autocomplete in your editor.
2. If you're stuck for 20–30 minutes, ask Claude for a hint.
3. When it works, ask Claude for a review and fix what it finds.

## The three stages

| Stage | Weekday sessions (1 h each) | Saturday (3 h) |
|---|---|---|
| **1. Learn** (Jan–Nov 2027) | Tuesday: the new area. From March, about every second Thursday: an exercise in the area before it | The new area. Once or twice a month, a small project |
| **2. Practise** (for good) | Thursday: an exercise in one of the areas | A small project |
| **3. Bigger projects** | Thursday: an exercise in an area the project doesn't use | The project |

Daily DSA and the exercises never stop. Only the Saturday session changes. After a bigger project, go back to stage 2 until you want the next one.

## Stage 1: what to learn, in order

An area is learned when you pass its test from an empty folder, using docs but no AI. It then joins the weekly exercises. If you don't pass, spend another week or two on what went wrong and try again.

**Learned so far:** DSA (medium level, so you practise it from the start)

| Dates (2027) | Area | Main resource | Test |
|---|---|---|---|
| 4 Jan – 28 Feb | FastAPI + Next.js | [FastAPI tutorial](https://fastapi.tiangolo.com/tutorial/), [Next.js course](https://nextjs.org/learn) | In 3 hours: a page that lists, adds and deletes items, saved in Postgres through your own API |
| 1 Mar – 11 Apr | DevOps | [GitHub Actions docs](https://docs.github.com/en/actions), [Kubernetes tutorials](https://kubernetes.io/docs/tutorials/) | In 3 hours: a CI job that tests an app and builds its image, plus the manifests to run it on a local [kind](https://kind.sigs.k8s.io/) cluster |
| 12 Apr – 6 Jun | Go | [A Tour of Go](https://go.dev/tour/), then [Learn Go with Tests](https://quii.gitbook.io/learn-go-with-tests) | In 3 hours: a command-line tool that checks many URLs in parallel, with timeouts and tests |
| 7 Jun – 29 Aug | AI/ML | [Kaggle Learn](https://www.kaggle.com/learn), then the [Hugging Face LLM course](https://huggingface.co/learn/llm-course) | In 3 hours: from a raw dataset to plots to a model that beats a simple baseline. Separately: fine-tune a small LLM (roughly 1–3 billion parameters fits your GPU) and measure it against the original |
| 30 Aug – 21 Nov | Rust | [The Rust Book](https://doc.rust-lang.org/book/) with [Rustlings](https://rustlings.rust-lang.org/) | In 3 hours: a command-line tool with tests and proper error handling |

The six weeks after 21 November are free, for weeks that slip. If you miss a week, move the dates instead of trying to catch up.

## January: FastAPI + Next.js

Two sessions a week, next to daily DSA. The Thursday exercises start in March, once there is a learned area to practise.

### Week 1 (4–10 Jan): a basic API

- [ ] **Tue 5 Jan:** Install Node 26 LTS from nodejs.org and [uv](https://docs.astral.sh/uv/getting-started/installation/). Create a FastAPI project with one GET endpoint and open its `/docs` page.
- [ ] **Sat 9 Jan:** Path, query and body parameters with Pydantic models. Then create, read, update and delete for one thing (for example German words), kept in memory, with a proper 404 and pytest tests.

### Week 2 (11–17 Jan): a database

- [ ] **Tue 12 Jan:** Run Postgres in Docker and connect to it from FastAPI with SQLModel. Give each request its own database session with `Depends`.
- [ ] **Sat 16 Jan:** Move last weekend's API to Postgres and add pagination. Keep the tests passing.

### Week 3 (18–24 Jan): the frontend

- [ ] **Tue 19 Jan:** A new Next.js app with the App Router and TypeScript: two pages, a shared layout and links between them.
- [ ] **Sat 23 Jan:** Load your API's list on the server, add a filter that runs in the browser, then a form that adds an item. Include loading and error states.

### Week 4 (25–31 Jan): from memory

- [ ] **Tue 26 Jan:** From an empty file, write one endpoint that reads from Postgres, with a test.
- [ ] **Sat 30 Jan, small project 1:** A page that shows 10 German words and saves which ones you knew. You can reuse your own code from weeks 1–3.

February covers linked tables, form errors, login, Docker Compose and end-to-end tests, and ends with the test on Saturday 27 February. At the end of January, tell Claude "plan next month" to get the sessions.

## DSA

- **Goal:** solve most mediums in under 45 minutes. You used to manage almost all of them within 1–2 days, so the thing to work on now is speed.
- **Each session:** one medium with a 40-minute limit and no hints. Then spend 20 minutes on the pattern, and write one line on what in the problem should have pointed you to it. Expect to miss the limit often at first.
- **If you needed help:** solve the same problem again from memory in your next DSA session.
- **Language:** Python, except while you're learning Go or Rust. Then use that language, so one session practises both.
- **How often:** every day, like German. "practice" gives you a DSA problem, except for the Thursday session, which is for an area you've already learned.

## Exercises and small projects

These are starters. When you say "practice" or "project", Claude picks one or sets a new one at your level.

**FastAPI + Next.js**
- Exercises: a paginated, filtered endpoint with tests; a form with an error next to each field; an endpoint only logged-in users can call
- Small projects: a link shortener with click counts; a page for uploading and listing files; a status page that shows whether your other projects are running

**DevOps**
- Exercises: a CI job with caching that runs on two language versions; a multi-stage Dockerfile that makes an image smaller; finding the fault in a broken Kubernetes manifest (Claude breaks it for you)
- Small projects: a pipeline that tests, builds and deploys one of your earlier projects; Prometheus and Grafana for one app, with one alert; a Postgres backup job, including a restore you've tested

**Go**
- Exercises: a worker pool with goroutines and channels; table-driven tests for a small parser; a JSON endpoint that gives up after a timeout
- Small projects: a tool that finds duplicate files; a load balancer that skips dead servers; a job runner that reads its schedule from a file

**AI/ML**
- Exercises: clean a messy CSV and plot three findings; train a baseline, then beat it with one change; write a PyTorch training loop from memory
- Small projects: guess a German noun's gender (der, die, das) from its spelling; a one-page write-up of a public dataset; a search over your own notes by meaning, using embeddings

**Rust**
- Exercises: rewrite one of your Go exercises; replace every `unwrap` in a program with proper error handling; a struct that borrows its data
- Small projects: a word counter for very large files; a key-value store that saves to disk; a Python module written in Rust with PyO3

## Stage 3: getting to bigger projects

Grow a bigger project out of a small one you liked, instead of starting it from nothing.

1. **Ready when** you've learned FastAPI + Next.js, DevOps and Go, and finished three small projects without AI writing the code. On this plan that's June.
2. **From June,** use the monthly project weekend to extend the small project you liked most.
3. **Before it gets big,** write one page: what it does, what it leaves out, and a list of pieces that each fit in one weekend and leave the project working.
4. **From late November,** once every area is learned, give it every weekend session. Aim for a version you use yourself within 8 to 12 weekends, then decide whether to carry on.

Good bigger projects join two or three areas. A German practice app, for example, could use FastAPI and Next.js for the app, Go for reminders, and ML to predict which words you'll forget.

## Log

One row per exercise, small project or test. Claude uses it to choose what you practise next.

| Date | Area | What | Result (passed / needed hints / repeat) | What was hard |
|---|---|---|---|---|
