# 🗺️ Code Atlas: See Any Codebase as a Map

![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)

Open a software project and see it as a colour-coded map that anyone can read: what each part does, what depends on what, and where the trouble spots are. Free, with no account and no API key. Your code never leaves your computer.

---

## ✨ Features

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

**Colours**

Blue: screens. Orange: requests. Green-blue: rules. Yellow: data. Pink: helpers. Green: tests. Violet: setup. Grey: unknown. The job is guessed from its name, its folder and the packages it uses.

---

## 🧠 How It Works

1. **Open** a project folder in the browser. Nothing is uploaded; the app has no backend.
2. **Analyse** in a web worker: files are parsed, imports resolved, loops found and function calls linked.
3. **Explain**: the results are turned into plain-language insights and drawn as interactive maps.

**Languages.** Read in full: JavaScript, TypeScript, JSX, Vue, Svelte. Scanned for files, functions and links: Python, Java, Kotlin, C#, Go, Rust, PHP, Ruby, Swift, C, C++. Links only: HTML, CSS, SCSS, Less.

---

## 📁 Project Structure

```
src/
  engine/       analysis: parsing, import resolution, cycles, call links, insights, layout
  views/        one file per page
  components/   shared parts, including the map canvas (Flow.tsx)
  lib/          workspace state, hooks and browser storage
  styles/       CSS
public/         manifest, service worker, theme script
tests/          engine and insights tests
```

---

## 🚀 Run Locally

Requires [Node.js](https://nodejs.org) 22 or later.

```bash
git clone https://github.com/nishi-0212/code-atlas.git
cd code-atlas
npm install
npm run build
npm start          # http://localhost:4180
```

**On Windows:** double-click **Start Code Atlas.bat** instead. Your browser opens the app at http://localhost:4180. Keep the black window open while you use it, and close it to stop. The first start downloads the free parts the app is built from, so it needs internet once.

For development with live reload, use `npm run dev`.

---

## 🧪 Testing

```bash
npm test           # tests
npm run check      # type check, tests and production build
```

---

## ☁️ Deployment

`dist` is a static site and can go on any static host. The build adds a Content Security Policy that blocks requests to other sites.

Change the version in `public/sw.js` only if you change how that file works.

---

## 🔧 Tech Stack

### 🧩 Languages
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=white)

### 🎨 Frontend
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![React Flow](https://img.shields.io/badge/React%20Flow-FF0072)

### 🔍 Code Analysis
![Babel Parser](https://img.shields.io/badge/Babel%20Parser-F9DC3E?logo=babel&logoColor=white)
![Web Workers](https://img.shields.io/badge/Web%20Workers-lightgrey)

### 🧰 Tools
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white)

---

## ⚠️ Limitations

- Code is read, not run. Links made while a program runs can be missed, and links matched by name only are marked as likely.
- `node_modules`, build output, virtual environments, minified files and files over 1.5 MB are left out.
- The last four projects are remembered in the browser. Projects over about 60 million characters are not remembered, so a refresh closes them.
- Chrome and Edge may refuse folders in system locations such as `AppData`. Copy the project elsewhere first.
