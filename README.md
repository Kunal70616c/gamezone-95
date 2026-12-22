# GAMEZONE_95

A retro dashboard for upcoming video game releases and all-time game sales. It is a static page: plain HTML, CSS and classic JavaScript. There is no Node, npm, build step or server.

## Setup

1. Download or clone this folder.
2. Double-click `index.html`. It opens straight from the file system (`file://`).

An internet connection is needed for live release data (RAWG) and for the Chart.js script, which loads from the jsDelivr CDN. Without a RAWG key the page still works and shows sample data.

## RAWG API key

Upcoming releases come from the [RAWG Video Games Database API](https://rawg.io/apidocs). The API needs a free key.

1. Create a free account and get a key at <https://rawg.io/apidocs>.
2. Open `js/config.js` and paste the key into `RAWG_API_KEY`:

   ```js
   RAWG_API_KEY: 'your-key-here',
   ```

3. Reload `index.html`.

With no key, the app shows a notice under the upcoming-games controls that points to this section ("NO RAWG API KEY CONFIGURED. SHOWING SAMPLE DATA."). The cards are labelled SAMPLE.

The key is sent from the browser, so anyone who can open the page can read it. Use a free key and do not commit a key you want to keep private.

Other settings in `js/config.js`:

| Setting | Default | Meaning |
| --- | --- | --- |
| `REFRESH_INTERVAL_MS` | 120000 | Auto-refresh interval (120 s) |
| `CACHE_TTL_MS` | 60000 | Cache lifetime for API responses |
| `REQUEST_TIMEOUT_MS` | 10000 | Request timeout |
| `INTERACTION_GRACE_MS` | 3000 | Grace period after an interaction ends |
| `INITIAL_VISIBLE_CARDS` | 12 | Cards shown before "VIEW ALL GAMES" |
| `PAGE_SIZE` | 40 | Games requested per API page |

## Script load order

Scripts are classic (non-module) files, so `file://` works. Each one attaches to `window.GZ`. `index.html` loads them in this order:

1. Chart.js (CDN)
2. `data/game-sales.js`
3. `js/config.js`
4. `js/api.js`
5. `js/fallback-games.js`
6. `js/games.js`
7. `js/dashboard.js`
8. `js/interactions.js`
9. `js/refresh.js`
10. `js/loader.js`
11. `js/shell.js`
12. `js/app.js` (bootstraps everything on `DOMContentLoaded`)

## Project structure

```
gamezone-95/
  index.html              Page markup and script tags
  tests.html              In-browser test page
  README.md
  assets/
    icons/                Pixel SVG icons (disk, gamepad, heart, star, trophy)
    images/               placeholder-cover.svg
  css/
    style.css             Main retro theme
    animations.css        Animations
    responsive.css        Layout for small screens
  data/
    game-sales.js         Bundled sales dataset (window.GZ_SALES_DATA)
  js/
    config.js             Settings and the RAWG key
    api.js                Fetch with timeout, caching, normalization
    fallback-games.js     Built-in SAMPLE upcoming games
    games.js              Upcoming games: filters, search, cards, modal
    dashboard.js          Sales stats, franchises and charts
    interactions.js       Interaction tracker (hover, press, typing, modal, grace)
    refresh.js            Refresh state machine and manager
    loader.js             Loading bars, skeleton cards, retry
    shell.js              Header clock, online status, nav, footer
    app.js                Bootstrap and wiring
    test-runner.js        Minimal test runner used by tests.html
    tests/                Test files (*.tests.js)
```

## Data sources

- **Upcoming games:** RAWG API (needs a key, see above). If there is no key or the request fails, the app shows cached data when available (any age), and otherwise the built-in sample list. The source is shown on the page as LIVE, CACHED or SAMPLE.
- **Sales figures:** the Kaggle dataset [Video Game Sales](https://www.kaggle.com/datasets/gregorut/videogamesales) (`gregorut/videogamesales`), which is a scrape of vgchartz.com. The Kaggle license is listed as unknown, so the data is used here for non-commercial demonstration.

### How `data/game-sales.js` was built

The file holds the top 100 games by global sales (millions of units) from the dataset's `vgsales.csv`. Values are copied unmodified. The file sets `window.GZ_SALES_DATA = { meta, games }`. Each game has `rank`, `title`, `platform`, `year`, `genre`, `publisher` and `globalSales`. `meta` records the name, URL, license note, retrieval date and a caveat.

It is a `.js` file instead of JSON so that it loads over `file://` without `fetch`.

### How to update it

1. Download `vgsales.csv` from the Kaggle dataset page.
2. Sort by `Global_Sales` descending and take the rows you want.
3. Write them to `data/game-sales.js` in the shape above, keeping the first-line comment and the `window.GZ_SALES_DATA = ...` assignment. Do not edit sales numbers by hand.
4. Update `meta.retrieved` and `meta.note`.
5. Open `tests.html` and `index.html` to confirm both still work.

## Refresh and hover-pause behavior

Upcoming games refresh automatically every 120 seconds (`REFRESH_INTERVAL_MS`). The page shows a countdown, and "REFRESH NOW" starts a refresh immediately.

The page never changes the cards under your pointer. The countdown pauses, and a PAUSED indicator appears, while any of these is true:

- **Hover:** the pointer is over the upcoming section (controls and grid).
- **Press:** a mouse button or touch is down in that section.
- **Typing:** a text field in that section (such as search) is being typed in.
- **Modal:** a game details dialog is open.
- **Grace:** for 3 seconds (`INTERACTION_GRACE_MS`) after a press ends.

If a refresh finishes while you are interacting, the result is held and applied once, after the interaction and grace period end. A refresh already in flight is never duplicated.

When the tab is hidden, the countdown stops. When the tab becomes visible again, the page compares the time since the last successful refresh with the interval, and refreshes right away if the interval has passed. An active interaction still postpones that refresh.

If a refresh fails, the data on screen stays and the next attempt happens one interval later.

The refresh logic is in `js/refresh.js`. Interaction tracking is in `js/interactions.js`.

## Running the tests

Open `tests.html` by double-clicking it. The tests run in the browser and print pass/fail results on the page. No tools are needed. `tests.html` loads every app script except `app.js`, then `js/test-runner.js` and the files in `js/tests/`.

## Caveats

- **The fallback dataset is sample data.** When there is no RAWG key or the API is unreachable, the upcoming games come from `js/fallback-games.js`. They are examples, not a real release calendar, and the page labels them SAMPLE.
- **Sales figures may be estimates or incomplete.** They come from a third-party scrape of vgchartz.com. The page shows them as published and does not alter them.
- Live data and charts need internet access (RAWG and the Chart.js CDN).
