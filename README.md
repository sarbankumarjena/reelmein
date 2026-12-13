# ReelMeIn

**A place to pick a movie with your friends: trailers, ratings and reviews, shareable watchlists, chat rooms and a group vote for movie night.**

Run it: **`npm start`**, then open **http://localhost:3000**

![ReelMeIn home page](docs/screenshots/home.webp)

ReelMeIn puts what's trending, what's in cinemas and what's coming soon on one page, with trailers, ratings, cast and critics for every film. Everyone keeps a MyAnimeList-style watchlist with statuses, scores and notes, and can see what their friends are watching, how closely their tastes match and which films they both want to see. When it's time to choose, friends talk it through in a room or start a pick: everyone adds films, everyone votes, and the votes decide.

It is built with plain HTML, CSS and JavaScript, with no framework and no build step, on a Node server with no dependencies. It works on phones, tablets and desktops.

**Contents:** [Features](#features) | [Try it](#try-it) | [Tech stack](#tech-stack) | [How it's built](#how-its-built) | [Running locally](#running-locally) | [Movie data](#movie-data) | [Problem statement](#problem-statement) | [Credits](#credits)

## Features

### Hero
The top of the home page is a full-bleed carousel of trending films, with each film's trailer still, rating, genres and synopsis. Switch between **Trending** and **Popular**, page through with the arrows or keys, play the trailer, or add the film to your list without leaving the page.

![Switching the hero from Trending to Popular and paging through films](docs/clips/hero.webp)

### What friends are watching
Straight under the hero: what each friend is watching right now, with their status on the still and how long ago they updated it.

![What friends are watching](docs/screenshots/circle.webp)

### Rows of every shape
- **Trending now** as wide landscape cards.
- **Top 10 this week** with big outlined numerals behind each poster.
- **Popular in India** and **In cinemas now** as poster rows that scroll sideways.
- Every poster shows your status in its corner and has a quick add button.

![Top 10 this week](docs/screenshots/top10.webp)

### Top rated of all time
A pinned section that holds still while you scroll down the page, sliding the twenty highest-rated films past sideways with a running count.

![Scrolling through the pinned top-rated section](docs/clips/toprated.webp)

### Mood and coming soon
"What are you in the mood for?" is a set of genre marquees drifting in opposite directions, each leading to Browse. "Mark your calendar" stacks upcoming releases with their dates and how many days are left.

![What are you in the mood for?](docs/screenshots/mood.webp)

![Mark your calendar](docs/screenshots/coming-soon.webp)

### Movie pages
- The trailer still as a backdrop, with the title, year, runtime, rating, genres, director and synopsis.
- **Play trailer**, add to **My List**, **Suggest** it to a pick, open a **Room** about it, or **Share** it.
- **Your circle:** which friends have it on their list, with their status, score and note.
- Trailers and clips, the cast with photos, critics' scores and quotes, reviews, where to watch and similar films.

![A movie page](docs/screenshots/title.webp)

![Your circle on a movie page: friends' statuses and scores](docs/screenshots/title-circle.webp)

![The cast, and what critics said](docs/screenshots/title-cast.webp)

### My List
Like MyAnimeList, for movies:

- Five statuses: **Watching**, **Completed**, **On hold**, **Dropped** and **Plan to watch**.
- A score out of 10 and a note for each film.
- Stats: how many films, your mean score, how many you've seen and how many are left, with a bar split by status.
- Filter by status, sort, and switch between posters and a table.
- **Share my list** copies a link your friends can open.

![My List](docs/screenshots/list.webp)

![My List as a table](docs/screenshots/list-table.webp)

![Editing a film on My List: status, score and note](docs/screenshots/list-editor.webp)

### Friends and profiles
- Send, accept and decline friend requests, find people by name or handle, and see who's online.
- Each friend shows a **taste match** worked out from the films you share and how closely your scores agree.
- A profile shows a friend's list and stats, **"You both want to watch"** and **"They loved it, it's not on your list"**.

![Friends with taste match and what they're watching](docs/screenshots/friends.webp)

![A friend's profile](docs/screenshots/profile.webp)

### Rooms
A live chat about one film. Messages appear for everyone at once, spoilers stay blurred until tapped, members' online status shows beside their names, and an invite link lets friends join.

![A room about Interstellar, with a blurred spoiler](docs/screenshots/room.webp)

### Picks
A group vote for movie night, kept simple and decided only by counting:

1. Start a pick, name it, invite friends, and set how many votes each person gets and an optional deadline.
2. Everyone adds films. Films already on several members' Plan to watch lists are suggested.
3. Everyone votes, and can take a vote back until voting closes. Bars and counts update live for everyone.
4. When the host closes it, or the deadline passes, the top three go on a podium. A tie goes to the film added first.

Each pick has its own discussion thread.

![Voting on a pick; the bar and count update straight away](docs/clips/vote.webp)

![An open pick](docs/screenshots/pick.webp)

![The podium of a decided pick](docs/screenshots/podium.webp)

![Starting a new pick](docs/screenshots/new-pick.webp)

### Guided tour
New accounts get a short tour that spotlights each part of the page. It can be skipped at any step and replayed from the account menu. There are no help texts anywhere else.

![The first step of the tour](docs/screenshots/tour-welcome.webp)

![A tour step spotlighting part of the page](docs/screenshots/tour-step.webp)

### Browse and search
Browse every film by genre, sorted by Popular, Top rated or Newest, with more loading as you scroll. Search from the header (press `/`) matches titles, directors and cast.

![Browse](docs/screenshots/browse.webp)

### Live updates
Chat messages, votes, friend requests, invitations and online status arrive as they happen, through server-sent events, with a notification bell and toasts.

### Responsive and accessible
Works from 360px phones to wide desktops. On phones the navigation becomes a tab bar along the bottom and rows become swipeable. Semantic HTML, keyboard support, visible focus and labelled controls throughout, and "Reduce motion" turns the animations off.

<p align="center">
  <img src="docs/screenshots/home-mobile.webp" alt="The home page on a phone" width="240">
  &nbsp;
  <img src="docs/screenshots/pick-mobile.webp" alt="A pick on a phone" width="240">
  &nbsp;
  <img src="docs/screenshots/room-mobile.webp" alt="A room on a phone" width="240">
</p>

## Try it

The sign-in page has a button for each demo account that signs you straight in. Every demo account uses the password `reelmein`.

| Account | Name | Their bio |
| --- | --- | --- |
| `aarav` | Aarav Mehta | Nolan apologist. Will explain the ending whether you asked or not. |
| `diya` | Diya Sharma | Ghibli, romcoms and anything with a good soundtrack. |
| `kabir` | Kabir Rao | Thrillers only. No spoilers, I'm begging. |
| `meera` | Meera Iyer | Classics club president. |
| `rohan` | Rohan Das | First day, first show. Popcorn large. |
| `zoya` | Zoya Khan | Small films, big feelings. |

All six are friends with each other. Sign in as `aarav` for the fullest view: a long list, an open pick ("Saturday movie night") with one vote left, a decided one ("Last Friday's thriller", won by Knives Out) and a room about Interstellar.

You can also create your own account. The demo accounts accept friend requests straight away, so you can join the circle in one click.

![The sign-in page with the demo accounts](docs/screenshots/signin.webp)

## Tech stack

| | |
| --- | --- |
| Markup | HTML5, with semantic landmarks, native `<dialog>` and popovers |
| Styling | CSS3: custom properties, grid, flexbox, scroll snap, sticky positioning and view transitions |
| Scripting | Plain JavaScript (ES modules), with no framework or libraries |
| Server | Node.js 22.13+ with no dependencies: `node:http`, `node:sqlite` and server-sent events |
| Data | SQLite for accounts, lists, friends, rooms and picks; a built-in film catalogue, or TMDB when a key is set |
| Fonts | Google Fonts: Bricolage Grotesque, Schibsted Grotesk, DM Mono and Anybody |

## How it's built

```
server.js               static files, the API and the single-page fallback
server/
  api.js                routes: accounts, lists, friends, profiles, rooms, picks, notifications
  movies.js             TMDB client with the catalogue as a fallback, one card shape for both
  catalog.json          the built-in catalogue
  db.js                 SQLite schema and helpers
  live.js               server-sent events and online status
  seed.js               the demo friend circle
scripts/
  build-catalog.js      rebuilds the catalogue from public sources
public/
  index.html            the app shell: header, notifications, tab bar
  css/                  design tokens, shell, cards and rows, home, pages, social, tour
  js/
    app.js              router, header, search, notifications
    lib/                API client, live updates, list store, formatting, DOM helpers
    components/         cards, rows, hero, trailer player, list editor, chat, dialogs, tour
    views/              one module per page
```

- **No framework, no build step.** The browser loads ES modules straight from `public/`, and the server has no `node_modules`.
- **A single-page app.** A small router handles links with view transitions. Each page is a module that renders itself and cleans up after itself.
- **One card shape.** Whether a film comes from TMDB or the built-in catalogue, the server turns it into the same card, so the pages never need to know where it came from.
- **Live by default.** One server-sent event stream per tab carries chat, votes, requests and online status. It closes while the tab is hidden and reconnects when it comes back.
- **Votes are counted, not guessed.** A pick's result is its vote counts, highest first.
- **Safe by design.** Passwords are hashed with scrypt, sessions use an HttpOnly cookie, every change needs a custom header that other sites can't send, failed sign-ins are rate limited, and every value is escaped when it's rendered.

## Running locally

Needs Node 22.13 or newer. There's nothing to install.

```bash
npm start         # http://localhost:3000
npm run dev       # restarts when a file changes
npm run reset     # deletes the local database; the demo data is seeded again on the next start
```

The first start creates `data/reelmein.db` and seeds the demo friend circle.

## Movie data

### Built-in catalogue
Without any setup ReelMeIn runs on `server/catalog.json`: 94 films across trending, in cinemas, coming soon, popular in India, popular and top-rated lists, gathered from public sources.

| Data | Source |
| --- | --- |
| Trending | The films most read about on Wikipedia over the last 7 days (Wikimedia pageviews) |
| In cinemas, coming soon, popular in India | Wikidata release dates and countries |
| Ratings and vote counts | IMDb's official non-commercial dataset |
| Posters and popularity | IMDb's public title suggestions |
| Plot, critics' scores and quotes | Wikipedia |
| Director, cast and photos, runtime, genres | Wikidata and Wikimedia Commons |
| Trailers and backdrops | YouTube, with the trailer still as the backdrop |

Rebuild it with `node scripts/build-catalog.js` (about five minutes, at a gentle request rate).

### Live data from TMDB
For the whole TMDB library, title logos, user reviews and where to watch:

1. Get a free API key at https://www.themoviedb.org/settings/api.
2. Copy `.env.example` to `.env` and set `TMDB_API_KEY` (the v3 key or the v4 read token). `REGION` sets the country for releases and where to watch (default `IN`).
3. Restart.

If TMDB can't be reached, ReelMeIn falls back to the catalogue on its own.

## Problem statement

Built in a day at a build workshop, for track 13, **Movie Time**: help a group of friends work out what to watch together. What was asked for and where it is:

| Requirement | Where |
| --- | --- |
| A streaming-style design with banners, a hero of trending and popular films, and rows that scroll in different ways | Home page |
| Real movie lists, trailers and reviews | Home and movie pages; built-in catalogue or TMDB |
| MyAnimeList-style watchlists that can be shared with friends | My List, **Share my list** |
| See friends' preferences when deciding | Friends (taste match), profiles, "Your circle" on every movie page |
| A friend list | Friends |
| What friends are watching, below the hero | Home page |
| Rooms to discuss a movie | Rooms |
| Suggestions the friend circle votes on and discusses, decided by votes alone | Picks |
| A clean design without explanations, and a skippable tour for new users | Every page; the guided tour |

## Credits

- **Film data:** Wikipedia (CC BY-SA 4.0), Wikidata (CC0), Wikimedia Commons, IMDb (non-commercial datasets and public pages) and YouTube. Live mode uses the TMDB API but is not endorsed or certified by TMDB. Where-to-watch data is from JustWatch via TMDB.
- **Fonts** from Google Fonts: Bricolage Grotesque, Schibsted Grotesk, DM Mono and Anybody.
- **Demo users**, their lists, chats and votes are made up.

## Copyright

© 2026 Sarban Kumar Jena. All rights reserved. See [LICENSE](LICENSE).
