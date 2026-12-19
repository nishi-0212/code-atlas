# Code Atlas

Open a software project and see it as a colour-coded map that anyone can read: what each part does, what depends on what, and where the trouble spots are. Free, with no account and no API key. Your code never leaves your computer.

## Start

Double-click **Start Code Atlas.bat**. Your browser opens the app at http://localhost:4180. Keep the black window open while you use it, and close it to stop.

You need [Node.js](https://nodejs.org) 22 or later. The first start downloads the free parts the app is built from, so it needs internet once.

## The pages

| Page | What it answers |
| --- | --- |
| Summary | What is this project, and what should I know first? |
| Map | What depends on what, and what would a change touch? |
| Files | What is big, and where does it live? |
| Connections | What is relied on most, what is missing, and what may be unused? |
| Loops | Which files need each other in a circle, and where could it be cut? |
| Difficulty | What is hard to change? |
| Functions | Which step calls which? |
| Written guide | Download the documentation as a web page, Markdown or JSON. |

Press Ctrl K anywhere to search.

## Colours

Blue: screens. Orange: requests. Green-blue: rules. Yellow: data. Pink: helpers. Green: tests. Violet: setup. Grey: unknown. The job is guessed from its name, its folder and the packages it uses.

## Languages

Read in full: JavaScript, TypeScript, JSX, Vue, Svelte. Scanned for files, functions and links: Python, Java, Kotlin, C#, Go, Rust, PHP, Ruby, Swift, C, C++. Links only: HTML, CSS, SCSS, Less.

## Limits

- Code is read, not run. Links made while a program runs can be missed, and links matched by name only are marked as likely.
- `node_modules`, build output, virtual environments, minified files and files over 1.5 MB are left out.
- The last four projects are remembered in the browser. Projects over about 60 million characters are not remembered, so a refresh closes them.
- Chrome and Edge may refuse folders in system locations such as `AppData`. Copy the project elsewhere first.

## For developers

React, TypeScript and Vite, with React Flow for the maps. There is no backend.

| Command | Does |
| --- | --- |
| `npm run dev` | Start with live reload |
| `npm run check` | Type check, tests and production build |
| `npm start` | Serve the production build |

- `src/engine`: analysis. `analyzer.js` parses files, resolves imports, finds cycles and links calls. It runs in a web worker (`worker.ts`). `insights.ts` turns results into plain language.
- `src/views`: one file per page. `src/components`: shared parts, including the map canvas (`Flow.tsx`).
- `dist` is a static site and can go on any static host. Change the version in `public/sw.js` only if you change how that file works.
- The build adds a Content Security Policy that blocks requests to other sites.
