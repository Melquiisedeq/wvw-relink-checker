<div align="center">

<img src="site/assets/logo.svg" width="100" alt="WvW Relink Checker">

# WvW Relink Checker

**Find out which WvW team your guild landed on after the relink.**

A web tool for Guild Wars 2 World vs World. Type a guild's name
and see which team it landed on after a relink, its tier and rivals, plus the NA and EU
reset times, tier standings and live maps that show where the fighting is, for every match.

[![License: MIT](https://img.shields.io/badge/license-MIT-3fa9cc?style=for-the-badge)](LICENSE)
[![Site dependencies: none](https://img.shields.io/badge/site_dependencies-none-4caf7d?style=for-the-badge)](CONTRIBUTING.md#the-shape-of-it)
[![Build step: none](https://img.shields.io/badge/build_step-none-4caf7d?style=for-the-badge)](CONTRIBUTING.md#the-shape-of-it)

### [→ Open the live tool](https://wvwrelink.com/)

*No account · No API key · Nothing to install*

</div>

## ✨ Features

|  |  |
|---|---|
| 🔍 | **Guild lookup** — type a name, get its team, tier and rivals |
| 📊 | **Standings** — every NA and EU tier, updating on their own |
| 🗺️ | **Live maps** — all four battlegrounds, showing where the fighting is and each map's K/D this skirmish |
| 🔥 | **Highlights** — the hottest fight, busiest map, closest match and the week's leaders, per region |
| 📰 | **Game updates** — the WvW lines of the game's update notes, from its wiki |
| 📈 | **Match detail** — skirmish scores block by block, where each tier's VP race is heading, each team's best hours and close skirmishes (Matchup), the week's points by map, each team's captures, per-map K/D, the alliances on each NA team |
| ⏱️ | **Timers** — weekly reset, relink and season lockout, each with its own warning beforehand |

## 🚀 How to use

Open [wvwrelink.com](https://wvwrelink.com/), type your guild's name and
press Check; the arrow on the answer shows its tier in the standings.

> [!NOTE]
> The name must match **exactly**: the full name or a guild ID, not the tag or
> part of the name.

How it works: the game's API turns the name into an ID, which is matched against
live match data for its team, tier and side. The standings load once and keep
refreshing in the background. The Privacy table lists every source.

## 🔒 Privacy

**The search runs in your browser. The guild names you type go only to the
game's own API (ArenaNet's), to be looked up.** Cloudflare counts the visits. My
one server, `wvwrelink.com/api`, gets nothing you type: this project's scripts send
it game data, each message signed, and the page reads that back. While the tab
is visible the page also keeps a connection open to it, to hear of newer match
data; all it sends there is `ping`.

| Host | What for |
|---|---|
| `api.guildwars2.com` | The guild names you type go here to be resolved — that request *is* the lookup. Also all match, objective and upgrade data. |
| `render.guildwars2.com` | Guild emblem images, for objectives claimed by a guild, and the profession icons beside the balance lines of the update notes. Images only. |
| `wvwrelink.com/api` | This site's own server: the kills history, whether the new teams are out, the newest match data, the finished skirmishes and the WvW lines of the game's update notes. |
| `docs.google.com` | Three public spreadsheets, read-only: the guild list kept by the NA WvW Discord, when you click a shield icon, and the kills history and the new-teams notice, when `/api` does not answer. |
| `static.cloudflareinsights.com`, `cloudflareinsights.com` | Cloudflare Web Analytics: its script, and a report of each visit and how fast the page loaded. |
| `a.nel.cloudflare.com` | Only when a request to this site fails: Cloudflare's `nel` and `report-to` headers ask the browser to report the address that failed and the error. Nothing you type is in it. |

The page keeps these in your browser's own storage, and they never leave your
device. The guilds looked up, the kill counts and the week's line-up are cleared
as they age.

| Key | What it holds |
|---|---|
| `wvw-relink-checker:recent-guilds` | The last thirty guilds you found, shown as a list when you tap the search field |
| `wvw-relink-checker:favorite-guild` | The guild you marked as your favorite: its id, name and team, and when the team was asked |
| `wvw-relink-checker:guilds` | Nothing now: an older version kept a pasted list here, and the page deletes it |
| `wvw-guilds-v1` | Name, tag and emblem of guilds already looked up, so the maps don't ask twice |
| `wvw-fight-v1` | Recent kill counts per match — what puts the crossed swords on each map with a fight |
| `wvw-lab-v1` | The choices of the lab panel (preview only) |
| `wvw-weeks-v1` | The week's teams per tier, so a reload on a relink night does not bring back last week's |
| `wvw-rail-first` | Which region's standings column you put on the left, `na` or `eu` |
| `wvw-relink-checker:news-filter` | Which list the game-updates panel shows: `wvw`, `all` or `fix` |
| `wvw-relink-checker:news-seen` | A short code for each game-update line you have seen, so only later ones are marked "New" |
| `wvw-relink-checker:teams-notice` | Which relink's "the new teams are out" notice you dismissed |

<details>
<summary><b>About the visit counter</b></summary>

<br>

Cloudflare, which serves the site, counts visits with its Web Analytics. It
[says](https://www.cloudflare.com/web-analytics/) it uses no cookies or
localStorage and does not fingerprint visitors. It reports how long the page
took to load, grouped by page, referrer, country, browser, operating system and
device type ([dimensions](https://developers.cloudflare.com/web-analytics/data-metrics/dimensions/)).
A content blocker stops it.

</details>

## ⚠️ Limitations

- Guild search is exact (see [How to use](#-how-to-use)).
- Team names come from a table in `site/js/config.js`; a scheduled GitHub
  Action fails when the live team IDs drift from it.
- The alliance list covers NA only. The community keeps it, not ArenaNet or
  this project, and it may be incomplete or out of date.
- The score of the 2-hour skirmish being played can arrive late; the trend
  popover says so until it does.

## 🤝 Contributing

Bugs and ideas: [open an issue](https://github.com/Melquiisedeq/wvw-relink-checker/issues/new/choose).
Code and project layout: [CONTRIBUTING.md](CONTRIBUTING.md). Security
problems: [SECURITY.md](SECURITY.md), not a public issue.

## 📜 Disclaimer & license

This is an unofficial, fan-made tool, not affiliated with, endorsed or sponsored
by **ArenaNet** or **NCSOFT**. All game content belongs to its respective owners.

Released under the [MIT license](LICENSE).
