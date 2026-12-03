(function () {
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n || 0).toLocaleString();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hourLabel = h => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`;
  const chatName = f => f.name.replace(/\.txt$/i, '').replace(/^WhatsApp Chat (with|-) /i, '').trim();
  const SLIDE_MS = 7000;
  const GRADS = ['grad-a', 'grad-b', 'grad-c', 'grad-d', 'grad-e'];

  let chats = [], me = null, timer = null, slides = [], idx = 0;

  function show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  }

  // ---- Upload ----
  const drop = $('drop'), file = $('file');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => handleFiles(e.dataTransfer.files));
  file.addEventListener('change', e => handleFiles(e.target.files));

  async function handleFiles(list) {
    $('err').textContent = '';
    const items = [];
    for (const f of list) {
      if (/\.zip$/i.test(f.name)) {
        try {
          const entries = await Unzip.readZip(await f.arrayBuffer());
          entries.forEach(e => items.push({ name: e.name, text: e.text }));
        } catch (err) {
          $('err').textContent = `Couldn't open ${f.name}. Try exporting it again.`;
        }
      } else if (/\.(txt|js|json)$/i.test(f.name)) {
        items.push({ name: f.name, text: await f.text() });
      }
    }
    if (!items.length) { $('err').textContent = 'No supported text files were found. Choose a WhatsApp, X, or YouTube Music export ZIP, or a .txt/.json/.js file.'; return; }
    const xItems = items.filter(it => /window\.YTD\./.test(it.text));
    if (xItems.length) { buildXSlides(xItems); return; }
    const ytItems = items.filter(it => /"titleUrl"|"subtitles"/.test(it.text));
    if (ytItems.length) { buildYTSlides(ytItems); return; }
    chats = [];
    for (const it of items) {
      const msgs = WA.parseChat(it.text);
      if (msgs.length) chats.push({ name: chatName({ name: it.name }), msgs });
    }
    if (!chats.length) { $('err').textContent = "Couldn't read messages from those files."; return; }
    // The file name of a one-on-one export is "WhatsApp Chat with <friend>",
    // so a sender matching that name is the friend, not you.
    const partners = new Set();
    for (const c of chats) {
      const senders = [...new Set(c.msgs.map(m => m.sender))];
      if (senders.length === 2) {
        const hit = senders.find(s => s.toLowerCase() === c.name.toLowerCase());
        if (hit) partners.add(hit);
      }
    }
    const names = [...new Set(chats.flatMap(c => c.msgs.map(m => m.sender)))];
    const candidates = names.filter(n => !partners.has(n));
    me = candidates.length ? WA.detectMe(chats.map(c => ({ ...c, msgs: c.msgs.filter(m => !partners.has(m.sender)) }))) : WA.detectMe(chats);
    if (!names.includes(me)) me = names[0];
    names.sort((a, b) => a === me ? -1 : b === me ? 1 : a.localeCompare(b));
    $('meSelect').innerHTML = names.map(n => `<option ${n === me ? 'selected' : ''}>${esc(n)}</option>`).join('');
    $('chatlist').innerHTML = chats.map((c, i) => `<div style="animation-delay:${i * 60}ms">${esc(c.name)} &middot; ${fmt(c.msgs.length)} msgs</div>`).join('');
    show('s-setup');
  }

  $('meSelect').addEventListener('change', e => me = e.target.value);
  $('buildBtn').addEventListener('click', buildSlides);

  // ---- Card helpers ----
  const bars = (rows, max) => rows.map((r, i) =>
    `<div class="bar-row" style="animation-delay:${i * 80}ms"><span>${esc(r.label)}</span>
     <div class="bar"><i style="width:${Math.max(4, r.value / max * 100)}%"></i></div><b>${fmt(r.value)}</b></div>`).join('');

  const listRows = rows => rows.map((r, i) =>
    `<div class="rank-row" style="animation-delay:${i * 90}ms"><span>${i + 1}. ${esc(r.label)}</span><b>${r.right}</b></div>`).join('');

  const stat = (big, label, extra = '') =>
    `<div class="s-big">${big}</div><div class="s-label">${label}</div>${extra}`;

  // ---- Build slides ----
  function buildSlides() {
    const S = WA.computeStats(chats, me);
    const [vTitle, vDesc] = WA.vibe(S);
    const total = S.mine + S.theirs;
    const pct = total ? Math.round(S.mine / total * 100) : 0;
    const mediaSent = Object.values(S.sent).reduce((a, b) => a + b, 0);
    const voice = S.all.audio;
    const monthMax = Math.max(1, ...S.monthlyList.map(x => x[1]));

    const cards = [];
    const add = (kicker, html) => cards.push({ kicker, html });

    // 1. Totals
    add('Total messages', stat(fmt(total), 'messages in all your chats',
      `<div class="split"><div><b>${fmt(S.mine)}</b><span>you sent (${pct}%)</span></div><div><b>${fmt(S.theirs)}</b><span>received</span></div></div>`));

    // 2. Top 5 contacts
    add('Top 5 most contacted', `<div class="rank">${listRows(S.topContacts.map(([n, c]) => ({ label: n, right: fmt(c) + ' msgs' }))) || '<div>No one-on-one chats found.</div>'}</div>`);

    // 3. Words and emojis
    add('Most used words & emojis',
      `<div class="pill-cloud">${S.topWords.map(([w, c], i) => `<span style="font-size:${26 - i * 2}px" class="cloud-w">${esc(w)}</span>`).join('')}</div>
       <div class="emoji-row">${S.topEmojis.map(([e, c], i) => `<span style="animation-delay:${i * 80}ms">${e}</span>`).join('')}</div>`);

    // 4. Streak
    add('Longest streak', stat(fmt(S.streak), 'days in a row you chatted', `<div class="s-sub">${S.streakEnd ? 'ending ' + esc(S.streakEnd) : ''}</div>`));

    // 5. Most active group
    const g = S.groups[0];
    add('Most active group', g
      ? stat(esc(g.name), `${fmt(g.total)} messages in the group`, `<div class="s-sub">${fmt(g.mine)} from you</div>`)
      : stat('—', 'no group chats found'));

    // 6. Fastest & slowest
    const mins = ms => ms < 3600000 ? Math.round(ms / 60000) + ' min' : (ms / 3600000).toFixed(1) + ' hr';
    add('Response speed', `<div class="split">
        <div><b>${S.fastest ? esc(S.fastest.name) : '—'}</b><span>fastest · ${S.fastest ? mins(S.fastest.avg) : ''}</span></div>
        <div><b>${S.slowest ? esc(S.slowest.name) : '—'}</b><span>slowest · ${S.slowest ? mins(S.slowest.avg) : ''}</span></div></div>`);

    // 7. Favourite hour
    add('Favourite chatting hour', stat(hourLabel(S.busiestHour), 'your peak hour',
      `<div class="s-sub">${S.busiestHour >= 21 || S.busiestHour < 5 ? 'a night person 🌙' : 'a daytime texter ☀️'}</div>`));

    // 8. Monthly trend
    add('Monthly trend', S.monthlyList.length
      ? `<div class="bars">${bars(S.monthlyList.map(([k, v]) => ({ label: k, value: v })), monthMax)}</div>`
      : stat('—', 'no dated messages found'));

    // 9. Late night
    add('Late-night chats', stat(fmt(S.lateNight), 'messages sent between midnight and 5 AM',
      `<div class="s-sub">${Math.round(S.lateShare * 100)}% of everything you sent</div>`));

    // 10. Media & voice
    add('Media & voice notes', `<div class="grid4">
        <div><b>${fmt(S.sent.image)}</b><span>photos</span></div>
        <div><b>${fmt(S.sent.video)}</b><span>videos</span></div>
        <div><b>${fmt(voice)}</b><span>voice notes</span></div>
        <div><b>${fmt(S.sent.sticker + S.sent.gif)}</b><span>stickers & GIFs</span></div></div>
       <div class="s-sub">${fmt(mediaSent)} media items from you</div>`);

    // 11. Friendship leaderboard
    add('Friendship leaderboard', `<div class="rank">${listRows(S.leaderboard.map(p => ({ label: p.name, right: fmt(p.score) + ' pts' }))) || '<div>Not enough chats yet.</div>'}</div>
       <div class="s-sub">Score = messages + 2 × media</div>`);

    // 12. Insights (rule-based)
    add('AI-style insights', `<ul class="insights">${WA.insights(S).map((t, i) => `<li style="animation-delay:${i * 150}ms">${esc(t)}</li>`).join('')}</ul>`);

    // 13. Vibe
    add('Your vibe', stat(esc(vTitle), '', `<div class="s-sub">${esc(vDesc)}</div>`));

    slides = cards.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length] }));
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  // ---- X (Twitter) wrap ----
  function buildXSlides(items) {
    const S = XStats.compute(items);
    if (!S.tweets && !S.likes && !S.dmSent && !S.dmReceived) {
      $('err').textContent = "Couldn't find X data in those files. Upload the .zip from X's archive download.";
      show('s-upload');
      return;
    }
    const [vTitle, vDesc] = XStats.vibe(S);
    const monthMax = Math.max(1, ...S.monthlyList.map(x => x[1]));
    const cards = [];
    const add = (kicker, html) => cards.push({ kicker, html });

    add('Your X Wrapped', stat(fmt(S.tweets), 'posts you wrote',
      `<div class="split"><div><b>${fmt(S.likes)}</b><span>posts liked</span></div><div><b>${fmt(S.dmSent)}</b><span>DMs you sent</span></div></div>`));
    add('Messages', `<div class="split"><div><b>${fmt(S.dmSent)}</b><span>DMs sent</span></div><div><b>${fmt(S.dmReceived)}</b><span>DMs received</span></div></div>
      <div class="s-sub">${fmt(S.groupConvos)} group conversations</div>`);
    add('Top 5 conversations', `<div class="rank">${listRows(S.topConvos.map(c => ({ label: c.label, right: fmt(c.count) + ' msgs' }))) || '<div>No DMs found.</div>'}</div>
      <div class="s-sub">X exports don't include names, so chats appear by ID.</div>`);
    add('Your favorite person', S.favoritePerson
      ? stat(esc(S.favoritePerson.name), 'your favorite person on X', `<div class="s-sub">@${esc(S.favoritePerson.username)} · mentioned or replied to ${fmt(S.favoritePerson.count)} times</div>`)
      : stat('No mentions found', 'your archive did not include a favorite person'));
    add('Most used words', `<div class="pill-cloud">${S.topWords.map((w, i) => `<span style="font-size:${22 - i}px" class="cloud-w">${esc(w)}</span>`).join('')}</div>`);
    add('Favourite emojis', `<div class="emoji-row">${S.topEmojis.map(([e], i) => `<span style="animation-delay:${i * 80}ms">${e}</span>`).join('') || '<span>none yet</span>'}</div>`);
    add('Longest post', stat(fmt(S.longest ? S.longest.len : 0), 'characters', `<div class="s-sub">${S.longest ? esc(S.longest.date) : ''}</div>`));
    add('Longest streak', stat(fmt(S.streak), 'days in a row you were active', ''));
    add('Peak hour', stat(hourLabel(S.busiestHour), 'your most active hour'));
    add('Monthly trend', S.monthlyList.length
      ? `<div class="bars">${bars(S.monthlyList.map(([k, v]) => ({ label: k, value: v })), monthMax)}</div>`
      : stat('—', 'no dated posts found'));
    add('Late-night', stat(fmt(S.lateNight), 'posts and DMs between midnight and 5 AM',
      `<div class="s-sub">${Math.round(S.lateShare * 100)}% of your activity</div>`));
    add('Your vibe', stat(esc(vTitle), '', `<div class="s-sub">${esc(vDesc)}</div>`));

    slides = cards.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length] }));
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  // ---- YouTube Music wrap ----
  function buildYTSlides(items) {
    const S = YTStats.compute(items);
    if (!S.plays) {
      $('err').textContent = "Couldn't find YouTube Music history. Upload the Google Takeout .zip or watch-history.json.";
      show('s-upload');
      return;
    }
    const [vT, vD] = YTStats.vibe(S);
    const monthMax = Math.max(1, ...S.monthlyList.map(x => x[1]));
    const top = S.topArtists[0];
    const cards = [];
    const add = (kicker, html) => cards.push({ kicker, html });

    add('Your YouTube Music Wrapped', stat(fmt(S.plays), 'songs played',
      `<div class="split"><div><b>${fmt(S.estHours)}</b><span>est. hours</span></div><div><b>${fmt(S.artistCount)}</b><span>artists</span></div></div>`));
    add('Top 5 artists', `<div class="rank">${listRows(S.topArtists.map(([n, c]) => ({ label: n, right: fmt(c) + ' plays' }))) || '<div>No artist data.</div>'}</div>`);
    add('Top 5 songs', `<div class="rank">${listRows(S.topSongs.map(([n, c]) => ({ label: n, right: fmt(c) + ' plays' }))) || '<div>No song data.</div>'}</div>`);
    add('Your #1 artist', stat(esc(top ? top[0] : '—'), top ? fmt(top[1]) + ' plays' : ''));
    add('Peak listening hour', stat(hourLabel(S.busiestHour), 'your favourite hour for music'));
    add('Monthly trend', S.monthlyList.length
      ? `<div class="bars">${bars(S.monthlyList.map(([k, v]) => ({ label: k, value: v })), monthMax)}</div>`
      : stat('—', 'no dated plays found'));
    add('Late-night listening', stat(fmt(S.late), 'plays between midnight and 5 AM',
      `<div class="s-sub">${Math.round(S.lateShare * 100)}% of your listening</div>`));
    add('Listening streak', stat(fmt(S.streak), 'days in a row you listened'));
    add('Your vibe', stat(esc(vT), '', `<div class="s-sub">${esc(vD)}</div>`));

    slides = cards.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length] }));
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  function render() {
    clearTimeout(timer);
    const sl = slides[idx];
    const stage = $('stage');
    stage.className = `stage ${sl.g}`;
    stage.innerHTML = `<div class="s-kicker">${sl.kicker}</div><div class="card-body" key="${idx}">${sl.html}</div>`;

    [...$('progress').children].forEach((bar, i) => {
      bar.className = i < idx ? 'done' : i === idx ? 'on' : '';
      bar.style.setProperty('--dur', SLIDE_MS + 'ms');
    });
    $('prev').disabled = idx === 0;
    $('next').textContent = idx === slides.length - 1 ? 'Restart ↺' : 'Next →';
    timer = setTimeout(() => go(1), SLIDE_MS);
  }

  function go(step) {
    if (step > 0 && idx === slides.length - 1) idx = 0;
    else idx = Math.min(slides.length - 1, Math.max(0, idx + step));
    render();
  }

  $('next').addEventListener('click', () => go(1));
  $('prev').addEventListener('click', () => go(-1));
  $('stage').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    go(e.clientX - r.left < r.width / 3 ? -1 : 1);
  });
})();
