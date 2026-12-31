# Changelog

## 0.8.5
- A run during the day logs only the hours you have worked so far. Before, a run at 10 AM filled the whole day.
- Settings has the start of your day, 9:00 AM at first. You can correct the hours next to each draft.
- Logging the morning no longer cancels the run at the end of the day. That run adds the rest.
- A morning draft you have not logged yet is completed at the end of the day, and your own changes in it stay.

## 0.8.4
- The JSON page has a new, clean search. Press Ctrl+F or the Search button to open it. It marks every match in the text, shows only the matches in the tree, and counts them, such as "3 of 12".
- Enter and Shift+Enter move between matches, and Esc closes the search.
- Match case and replace are in the same place.
- Meetings from your calendar can be drafted as tasks. Paste a private Outlook calendar link in Settings, Calendar. Claude gets only their total hours unless you allow the titles.
- The daily log finds more work: slash commands, links to work items, how your Claude chats ended, and the names of changed files you have not committed. File contents are never sent.
- A draft you have not logged yet is kept at the set time instead of being replaced.
- A task may have the same title as one from another day, and older DevOps addresses work.

## 0.8.3
- A note that names a user story or bug, such as "meeting with Sam on user story id 41001", now puts its task under that story. Any wording works, also only the number.

## 0.8.2
- Fixed "Claude could not start: spawn ... ENOENT". When the path in Settings is a folder or is wrong, Zen Strike now finds Claude by itself.
- Claude is also found when it was installed with npm.
- Settings has a Browse button for claude.exe, and Check Claude makes sure it really is Claude Code.

## 0.8.1
- A run time that is still ahead now runs today, also when you already logged today. Before, it jumped to tomorrow.
- The evening run no longer stops silently on a day that already has tasks. It drafts only what is missing.
- A run time that has already passed starts on the next day.

## 0.8.0
- Log or change yesterday's tasks. Choose the day at the top of the Daily log.
- Home tells you when nothing was logged yesterday.
- Tasks made by hand or in another tool can be changed here too.

## 0.7.1
- Change today's tasks after they are logged, by hand or by telling Claude.
- Write quick notes from any app with Ctrl+Alt+P. Claude uses them in the daily draft.
- The JSON shortcut is easier to find, and two-step shortcuts work reliably.
- New time picker, and a setup check for Claude Code and Git.
- Updates now come from GitHub.
