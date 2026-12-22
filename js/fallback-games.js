/* GAMEZONE_95 - bundled Fallback_Dataset (fictional sample games).
 * Release dates are computed relative to today at load time so the sample
 * list always shows a mix of UPCOMING, RELEASED and TBA entries.
 * Loaded as a classic script; sets window.GZ.FALLBACK_GAMES. */
(function () {
  'use strict';

  window.GZ = window.GZ || {};

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  // 'YYYY-MM-DD' for today + offsetDays (local calendar date).
  function dateOffset(offsetDays) {
    var d = new Date();
    var utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays));
    return utc.getUTCFullYear() + '-' + pad(utc.getUTCMonth() + 1) + '-' + pad(utc.getUTCDate());
  }

  var todayStr = dateOffset(0);

  // Same rule as GZ.games.computeStatus: null -> TBA, before today -> RELEASED, else UPCOMING.
  function statusFor(date) {
    if (date === null) return 'TBA';
    return date < todayStr ? 'RELEASED' : 'UPCOMING';
  }

  // [id, title, offsetDays|null, platforms, genres, developer, description]
  var rows = [
    ['sample-1', 'Neon Drifter 2099', 0, ['PC', 'PlayStation', 'Xbox'], ['Racing', 'Action'],
      'Pixel Forge Studios', 'Street racing through a rain-soaked cyberpunk megacity.'],
    ['sample-2', 'Dungeon of Echoes', 12, ['PC', 'Nintendo Switch'], ['RPG', 'Indie'],
      'Moss Lantern Games', 'A turn-based dungeon crawler where every room remembers you.'],
    ['sample-3', 'Starfall Frontier', 45, ['PC', 'PlayStation', 'Xbox'], ['Shooter', 'Action'],
      'Orbital Dynamics', 'Squad-based space combat on the edge of charted space.'],
    ['sample-4', 'Mochi Kingdom', 90, ['Nintendo Switch'], ['Platformer', 'Family'],
      'Cloudberry Works', 'Bounce through a sweet kingdom made of living rice cakes.'],
    ['sample-5', 'Iron Gambit', 150, ['PC', 'Xbox'], ['Strategy'],
      'Rookfield Interactive', 'Grand strategy with a chess-inspired battle system.'],
    ['sample-6', 'Hollow Lighthouse', 30, ['PlayStation', 'PC'], ['Horror', 'Adventure'],
      'Tidewatch Collective', 'Keep the light burning while something climbs the stairs.'],
    ['sample-7', 'Turbo Tadpole', 240, ['Nintendo Switch', 'PC'], ['Platformer', 'Indie'],
      'Puddle Jump Studio', 'A speedrun-friendly platformer starring a very fast tadpole.'],
    ['sample-8', 'Citadel Chronicles', 300, ['PlayStation', 'Xbox', 'PC'], ['RPG', 'Adventure'],
      'Ashen Crown Entertainment', 'An open-world fantasy epic about rebuilding a fallen city.'],
    ['sample-9', 'Pixel Pitch Heroes', -20, ['PC', 'PlayStation', 'Xbox', 'Nintendo Switch'], ['Sports'],
      'Goalpost Games', 'Arcade five-a-side football with retro charm.'],
    ['sample-10', 'Quantum Kitchen', -75, ['Nintendo Switch', 'PC'], ['Simulation', 'Family'],
      'Spatula Labs', 'Co-op cooking chaos across parallel dimensions.'],
    ['sample-11', 'Project Wyrmlight', null, ['PC', 'PlayStation'], ['Action', 'RPG'],
      'Emberveil Studio', 'A dragon-hunting action RPG. Release date to be announced.'],
    ['sample-12', 'Shadow Courier', null, ['Xbox', 'PC'], ['Stealth', 'Action'],
      'Lowlight Games', 'Deliver packages across a city that never sleeps. Date to be announced.'],
    ['sample-13', 'Retro Rally Remix', 7, ['Nintendo Switch', 'PlayStation'], ['Racing', 'Arcade'],
      'Crankshaft Pixels', 'A fast arcade racer that remixes classic tracks.'],
    ['sample-14', 'Tactics of the Tide', null, ['Nintendo Switch', 'Xbox'], ['Strategy', 'RPG'],
      'Harbor Moon Studios', 'Naval tactics with a story-rich campaign. Date to be announced.']
  ];

  window.GZ.FALLBACK_GAMES = rows.map(function (r) {
    var date = r[2] === null ? null : dateOffset(r[2]);
    return {
      id: r[0],
      title: r[1],
      cover: null,
      releaseDate: date,
      status: statusFor(date),
      platforms: r[3].slice(),
      genres: r[4].slice(),
      developer: r[5],
      description: r[6],
      source: 'SAMPLE'
    };
  });
})();
