<p align="center">
  <img src="docs/assets/icon-source.png" width="96" alt="OpenTODO">
</p>

# OpenTODO

[中文](README.md) · **English**

An open-source (MIT) personal todo app. Your data stays yours: keep it **on this device only**, or **sync it to your own private GitHub repository** (every todo is an Issue).

Tauri 2 + React 19 + TypeScript. **Android first** (verified on a real device); desktop is only used for development, iOS is kept in mind.

## Features

| | |
|---|---|
| **Two modes** | Local mode (default, no sign-in) / GitHub sync mode (PAT or GitHub App authorization). Switch any time from "Lists ▾" at the bottom left |
| **Todos** | Title, notes (Markdown), priority P0–P3, lists, labels, subtasks (tree connectors, expandable), soft delete |
| **Time** | Start and due times form a time range; new todos default to "now → 23:59 today"; exact-alarm reminders |
| **Views** | Year / Month / Week / Day / List; week and month views show lunar dates and todo dots; the month view folds into a week while scrolling; the date navigation row can move to the bottom |
| **Ordering** | Drag the handle to reorder (subtasks too); unplaced todos come first in automatic order (priority, time); clear manual order in one tap |
| **Quick add** | `write report tomorrow !p1 #work` in one line; Chinese and English date words |
| **Home-screen widget** | Week view: tick to complete, ＋ to quick-add, tap to edit; adjustable opacity, two layouts |
| **Offline** | Changes apply locally first; a durable queue sends them when you are online again and survives restarts |
| **Interface** | Chinese / English switch; follows the system light/dark theme |

## Quick start

1. Install the APK and open it. You get a local list right away.
2. To sync across devices, tap **Lists ▾ → Connect a GitHub repository…** at the bottom left:
   - Sign in by pasting a [fine-grained PAT](https://github.com/settings/personal-access-tokens) (authorize only the target repository, permission *Issues: Read and write*);
   - Choose the data repository `owner/name` (**use a private repository**; a public one triggers a warning).
3. Reminders: allow notifications on first use. Some Android skins also need background/auto-start enabled in the battery settings, otherwise reminders may not fire after you swipe the app away.

## How data is stored

- **Local mode**: in the app's private storage (localStorage), no network.
- **Sync mode**: one data repository plus labels. `list:<name>` labels are lists, `p0`–`p3` are priorities, `trash` marks deleted todos. Metadata such as times lives in a `<!--todogh … -->` comment at the top of the issue body; the rest of the body is left untouched. Manual order is kept in a hidden index issue.
- The token is kept in the system keystore (Android Keystore), never in plain files or logs.

## Development

Requires Node.js and Rust; Android also needs JDK 17 and the Android SDK / NDK.

```bash
npm install
npm test              # unit tests (vitest)
npx tsc --noEmit      # type check
npm run tauri dev     # desktop dev (validation only)

# Android debug build
npm run tauri android build -- --debug --apk --target aarch64
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

Optional: copy `.env.example` to `.env.local` and set your GitHub App's Client ID to enable "Sign in with GitHub" (the Client ID is public; **never put a client secret there**). Without it only PAT sign-in is available; see [docs/06-github-app-setup.md](docs/06-github-app-setup.md) (Chinese).

> `src-tauri/gen/android/` contains hand-written native code (reminders, widget). Running `tauri android init` again would delete it.

## Project layout

```
src/
  App.tsx            main UI and state machine
  components/        rows, calendar, search, label manager, About…
  domain/            todo model, metadata, dates, lunar, reminders, quick add (pure logic, tested)
  github/            GitHub REST client
  local/             local backend (same interface as the GitHub client)
  sync/              durable sync queue and executor
  storage/           cache, outbox, settings, token
  i18n*.ts           Chinese / English
src-tauri/           Tauri and Android native parts (reminders, widget)
docs/                design and progress docs (Chinese)
```

## Documentation

[docs/](docs/README.md) (Chinese): roadmap, architecture, tech comparison, challenges and risks (including the security and privacy review), progress, GitHub App setup.

## Privacy and security

- Local mode makes no network requests; sync mode only talks to `api.github.com` / `github.com` (the WebView has a CSP).
- Local data is not encrypted and lives in the app sandbox; notifications and the home-screen widget show todo titles.
- Details and open items: [docs/04-challenges-and-risks.md](docs/04-challenges-and-risks.md).

## License

[MIT](LICENSE)
