# Zen Strike

A Windows desktop app for developers. It drafts your Azure DevOps tasks from the work you did today, watches your pull requests, starts your projects, formats JSON from any app and keeps your to-dos.

![The daily log, with a draft waiting for approval](docs/screenshots/daily-draft.png)

## Download

**[Download the newest installer](https://github.com/siddharthashrestha-ai/Zen-Strike/releases/latest/download/Zen-Strike-Setup.exe)** for Windows 10 or 11, 64-bit.

The installer is not code signed yet, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**, only if you downloaded it from this page. Later versions arrive through the Update button inside the app.

You do not need Node.js. On first start Zen Strike checks for the two things it works with and can install them for you:

| Needed for | Program |
| --- | --- |
| Drafting tasks and pull request fixes | Claude Code, signed in with your own account |
| Reading commits and applying fixes | Git |

Everything else works without them. The daily log works with Azure DevOps projects that use the Agile process (User Story, Bug and Task).

## How your day becomes DevOps tasks

1. **Collect.** At the time you choose, or when you press Run now, the app reads your quick notes, what you asked Claude Code today, how those chats ended, your commits, the names of changed files you have not committed, and your work log. It also looks up the stories and bugs named there.
2. **Draft.** That text goes to Claude through the Claude Code on your computer, with all tools switched off, so Claude can only answer with a task list.
3. **Check.** The app checks every story number against DevOps. You read the draft, edit it, or tell Claude what to change.
4. **Log.** Only after you say yes does the app create the tasks. You can still change them today or tomorrow, and each change waits for your save.

Run it at any time. During the day it logs only the hours since you started, and the run at the end of the day adds the rest. Set the start of your day in Settings.

### Forgot to log a day?

Open **Daily log** and choose **Yesterday** at the top to log it or change its tasks. Claude drafts it from the chats, commits and notes of that day. Home also tells you when nothing was logged. The small calendar next to it holds the two days before, for example Friday when it is Monday.

![Changing the hours of a task from yesterday](docs/screenshots/change-yesterday.png)

DevOps always shows the real creation date of a task, so a task you log late says today there. Zen Strike remembers on your computer which day it belongs to.

### Quick notes

Press `Ctrl+Alt+P` in any app, write what happened, press Enter. Claude uses it in the next draft. Add a story or bug number, such as "meeting with Sam on user story 41001", and the task goes under it.

![The quick note box](docs/screenshots/quick-note.png)

### Meetings from your calendar

Paste a private Outlook calendar link in **Settings, Calendar** and every meeting that has ended becomes a task in your draft. Remove what you did not attend. Nothing is logged before you say yes. To leave meetings out, clear **Include meetings** next to **Run again**.

To get the link, open Outlook on the web and go to **Settings, Calendar, Shared calendars, Publish a calendar**. Choose all details and copy the **ICS** link. Your company may have switched this off, and Outlook can take a while to show changes. Cancelled, private, all-day and free entries are left out. The link does not say which invitations you declined.

## Format JSON from any app

Select the text, press `Ctrl+Alt+J`, and it opens formatted. What you had copied stays copied. Press `Ctrl+F` to search it: matches are marked in the text and the tree shows only what fits.

![The JSON page with formatted text and its tree](docs/screenshots/json.png)

## Everything in one place

![The home page](docs/screenshots/home.png)

## Shortcuts

They work in every app and can be changed in Settings.

| Keys | What it does |
| --- | --- |
| `Ctrl+Alt+J` | Format the selected JSON |
| `Ctrl+Alt+U` | Unescape the selected text |
| `Ctrl+Alt+P` | Write a note for today's log |
| `Ctrl+Alt+T` | Add a to-do |
| `Ctrl+Alt+Z` | Show or hide Zen Strike |

## Privacy

Your data stays in `%APPDATA%\Zen Strike`. The DevOps token is encrypted for your Windows account and is only sent to your DevOps server. Today's work text goes to Claude under your own login when you draft or chat. That includes the names of files you changed, never their contents. The calendar link is encrypted too, and only used to read your calendar. Claude hears how many hours your drafted meetings take, and sees their titles only if you allow it in Settings. Once a meeting is logged in DevOps, its title is treated like any other task. There is no Zen Strike server and no tracking.

## Develop

Needs Node.js 22 or newer.

| Command | Use |
| --- | --- |
| `npm install`, then `npm run dev` | Run with live reload |
| `npm test` | Unit tests |
| `npm run build`, then `npm run e2e` | Drive the real app against throwaway data |
| `npm run e2e:claude` | The same for the parts that use Claude. Uses your login and a fake DevOps server |
| `npm run e2e:update` | Install and update a throwaway copy of the app |
| `node scripts/screenshots.mjs` | Take the pictures on this page again, from made-up data |
| `npm run release` | Build the installer on this computer |

`src/shared` holds rules without side effects, `src/main` everything that touches Windows, DevOps and Claude, and `src/renderer` the interface.

### Publish a new version

1. Raise `version`: `npm version patch --no-git-tag-version`
2. Add a section for that version to the top of `CHANGELOG.md`.
3. Push to `main`.

GitHub Actions tests it, builds the installer and publishes the release. Installed apps check every 15 minutes and then show the Update button. Every download is checked against the SHA-512 in `latest.json` before it runs. Anyone who can push to `main` can update every installed app, so give that access carefully.
