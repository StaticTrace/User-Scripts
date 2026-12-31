# User-Scripts

Userscripts for [Tampermonkey](https://www.tampermonkey.net/) that add tools to claude.ai and WebNovel.

| Script | Works on | What it does | Install |
| - | - | - | - |
| [Claude Usage Box](#claude-usage-box) | claude.ai | Usage limits and reset times | [Install](https://raw.githubusercontent.com/StaticTrace/User-Scripts/main/claude-usage-box.user.js) |
| [WebNovel Library Helper](#webnovel-library-helper) | webnovel.com/library | Shelves, notes, sorting and unread badges | [Install](https://raw.githubusercontent.com/StaticTrace/User-Scripts/main/webnovel-library-helper.user.js) |
| [WebNovel Ranking Helper](#webnovel-ranking-helper) | webnovel.com/ranking (novel and fanfic) | Search, filters, a hide button and library hiding | [Install](https://raw.githubusercontent.com/StaticTrace/User-Scripts/main/webnovel-ranking-helper.user.js) |

## Installation

1. Install the Tampermonkey browser extension.
2. Click an **Install** link above and confirm in Tampermonkey.
3. Reload the site.

On Chrome-based browsers, you may also need to turn on **Allow User Scripts** (or **Developer mode**) in the extension settings.

## Claude Usage Box

A small box showing the usage limit info that claude.ai sends.

- 5-hour and weekly usage for each account used in this browser
- Yellow at 50% used, red at 80%
- Reset day and time. Click a time to switch to countdowns.
- Click an account name to rename it
- Click × beside another account to remove it
- Click elsewhere on the box to shrink or expand it
- Notification when a used limit resets (needs an open claude.ai tab)

An account's usage appears or updates after you send a message with it.

## WebNovel Library Helper

Extra tools for your WebNovel library.

- Search titles and notes
- Sort by site order, unread count or title
- Shelves: Reading, Waiting, On hold, Dropped
- Filter by shelf, or show only new, unread, updated or unavailable books
- A note on any book (hover to read it)
- Badges for unread and new chapters
- **Load all books** and **Mark all seen**
- **Back up** and **Restore** shelves, notes and seen counts

## WebNovel Ranking Helper

Filters for the novel and fan-fic ranking pages.

- Search title, author, tags and description
- **Tags**, **Genres** and **Authors** tabs, each with a count and its own find box
- **Only** shows matching books and **Hide** removes them. A book must have every "only" tag, but only one of the "only" genres or authors.
- Active filters listed together, removable one at a time or with **Clear all**
- **Hide** button on each book, with a **Show hidden books** option
- **Hide books in my library**: open your library and load all books once so the script can save them. **Reset** forgets the saved list.
- **Save filters** and **Load filters** to move them to another browser or device

Hidden books and **Hide** filters are remembered. **Only** filters reset when the page reloads. Filters apply to the books loaded on the page.

## Privacy

The scripts save their data in Tampermonkey's storage in your browser and make no network requests of their own.

Claude Usage Box reads a copy of the replies claude.ai already receives, and saves the limit info, account IDs and any names you give them.

Library backups and ranking filter files are saved to your computer. They show what you read or hide, so check them before sharing.

## Note

These are unofficial scripts, not affiliated with Anthropic or WebNovel. A change to either site may break them.
