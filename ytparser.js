// YouTube Music wrap from Google Takeout watch-history.json. Runs fully in the browser.
// Each entry: { header, title: "Watched <song>", titleUrl, subtitles: [{name: "<artist>"}], time: ISO, products: [...] }
// Takeout has no song durations, so listening hours are estimates (3.5 min per play).
(function (global) {
  const DAY = 86400000;
  const EST_MIN_PER_PLAY = 3.5;

  const isMusic = e => /music/i.test((e.titleUrl || '') + ' ' + (e.header || '') + ' ' + JSON.stringify(e.products || []));

  function compute(items) {
    let entries = [];
    for (const it of items) {
      try {
        const arr = JSON.parse(it.text);
        if (Array.isArray(arr)) entries.push(...arr.filter(e => e && e.time && (e.titleUrl || e.subtitles || e.title)));
      } catch (e) { /* not a history file */ }
    }
    const music = entries.filter(isMusic);
    const list = music.length ? music : entries;

    const S = {
      plays: 0, artists: {}, songs: {}, hours: new Array(24).fill(0),
      monthly: {}, days: new Set(), late: 0
    };

    for (const e of list) {
      const d = new Date(e.time);
      if (isNaN(d)) continue;
      S.plays++;
      S.hours[d.getHours()]++;
      if (d.getHours() < 5) S.late++;
      const mk = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      S.monthly[mk] = (S.monthly[mk] || 0) + 1;
      S.days.add(Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY));

      const title = (e.title || '').replace(/^(Watched|Listened to)\s+/i, '').trim();
      const artist = e.subtitles && e.subtitles[0] ? e.subtitles[0].name.replace(/ - Topic$/, '').trim() : null;
      if (artist) S.artists[artist] = (S.artists[artist] || 0) + 1;
      if (title) S.songs[title] = (S.songs[title] || 0) + 1;
    }

    const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
    S.topArtists = top(S.artists, 5);
    S.topSongs = top(S.songs, 5);
    S.artistCount = Object.keys(S.artists).length;
    S.estHours = Math.round(S.plays * EST_MIN_PER_PLAY / 60);
    S.busiestHour = S.hours.indexOf(Math.max(...S.hours));
    S.lateShare = S.plays ? S.late / S.plays : 0;
    S.monthlyList = Object.entries(S.monthly).sort((a, b) => a[0].localeCompare(b[0])).slice(-12);

    const days = [...S.days].sort((a, b) => a - b);
    let best = 0, run = 0, prev = null;
    for (const d of days) { run = prev !== null && d === prev + 1 ? run + 1 : 1; prev = d; if (run > best) best = run; }
    S.streak = best;
    return S;
  }

  function vibe(S) {
    const topShare = S.topArtists[0] && S.plays ? S.topArtists[0][1] / S.plays : 0;
    if (S.lateShare > 0.15) return ['The Night Listener', 'Your playlists are at their best after midnight.'];
    if (topShare > 0.2) return ['The Loyal Fan', 'One artist owns a big chunk of your listening.'];
    if (S.artistCount > S.plays * 0.4) return ['The Explorer', 'You are always finding something new.'];
    return ['The Repeat Player', 'You know what you like and you play it again and again.'];
  }

  global.YTStats = { compute, vibe };
})(window);
