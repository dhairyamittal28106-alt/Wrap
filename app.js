(function () {
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n || 0).toLocaleString();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hourLabel = h => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`;
  const chatName = f => f.name.replace(/\.txt$/i, '').replace(/^WhatsApp Chat (with|-) /i, '').trim();
  const SLIDE_MS = 7000;
  const GRADS = ['grad-a', 'grad-b', 'grad-c', 'grad-d', 'grad-e'];

  let chats = [], me = null, timer = null, slides = [], idx = 0, currentXStats = null;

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
    if (!S.posts && !S.likesGiven) {
      $('err').textContent = "Couldn't find X data in those files. Upload the .zip from X's archive download.";
      show('s-upload');
      return;
    }
    currentXStats = S;
    $('poster').hidden = false;
    const [vTitle, vDesc] = XStats.vibe(S);
    const cards = [];
    const add = (kicker, html) => cards.push({ kicker, html });
    const snippet = p => esc((p && p.text || '').replace(/\s+/g, ' ').slice(0, 135)) + ((p && p.text.length > 135) ? '…' : '');
    const yearPosts = S.year ? fmt(S.annualCount) : fmt(S.posts);
    const peakMonthLabel = S.busiestMonth ? new Date(S.year, Number(S.busiestMonth[0].slice(-2)) - 1).toLocaleString(undefined, { month: 'long' }) : '';
    const heatmap = () => {
      const start = new Date(S.year, 0, 1), cells = [];
      const offset = (start.getDay() + 6) % 7;
      for (let i = 0; i < offset; i++) cells.push('<i class="heat-cell empty"></i>');
      const len = (Date.UTC(S.year + 1, 0, 1) - Date.UTC(S.year, 0, 1)) / 86400000;
      for (let d = 0; d < len; d++) {
        const cellDate = new Date(Date.UTC(S.year, 0, 1 + d));
        const key = Math.floor(Date.UTC(cellDate.getUTCFullYear(), cellDate.getUTCMonth(), cellDate.getUTCDate()) / 86400000);
        if (S.annualDays.size && key > Math.max(...S.annualDays)) {
          cells.push(`<i class="heat-cell future" title="${cellDate.toISOString().slice(0, 10)}: after the last archived post"></i>`);
          continue;
        }
        const count = S.daily[key] || 0;
        const level = count === 0 ? 0 : count < 3 ? 1 : count < 8 ? 2 : count < 16 ? 3 : 4;
        cells.push(`<i class="heat-cell lv${level}" title="${cellDate.toISOString().slice(0, 10)}: ${count} posts"></i>`);
      }
      return `<div class="heat-wrap"><div class="heat-grid">${cells.join('')}</div><div class="heat-legend"><span>Less</span><i class="heat-cell lv0"></i><i class="heat-cell lv1"></i><i class="heat-cell lv2"></i><i class="heat-cell lv3"></i><i class="heat-cell lv4"></i><span>More</span></div></div>`;
    };

    add(`YOUR YEAR IN X · ${S.year || 'ARCHIVE'}`, `<div class="eyebrow">@${esc(S.username || 'your account')}</div>${stat(yearPosts, `posts in ${S.year || 'dated archive'}`, `<div class="s-sub">${fmt(S.posts)} posts across all dated years. ${esc(vDesc)}</div>`)}`);
    if (S.dmSent || S.dmReceived) {
      add('The DMs you sent', `<div class="dual-stat"><div><b>${fmt(S.dmSent)}</b><span>sent</span></div><div><b>${fmt(S.dmReceived)}</b><span>received</span></div></div><div class="s-sub">${fmt(S.groupConvos)} group conversations in the archive.</div>`);
      if (S.topConvos.length) add('Top 5 conversations', `<div class="rank">${listRows(S.topConvos.map(c => ({ label: c.label, right: fmt(c.count) + ' msgs' })))}</div><div class="s-sub">X exports often include conversation IDs instead of names.</div>`);
    }
    add('The posting breakdown', `<div class="big-mix"><div><b>${fmt(S.annualReplies)}</b><span>replies</span></div><div><b>${fmt(S.annualReposts)}</b><span>reposts</span></div><div><b>${fmt(S.annualQuotes)}</b><span>quote posts</span></div><div><b>${fmt(Math.max(0, S.annualCount - S.annualReplies - S.annualReposts - S.annualQuotes))}</b><span>other posts</span></div></div><div class="s-sub">Exclusive post types for ${S.year || 'the latest dated year'} in this archive.</div>`);
    add('The professional yapper', stat(fmt(S.words), 'words across all dated posts', `<div class="s-sub">About ${fmt(Math.ceil(S.words / 50000))} 50,000-word novels. The notes app is sweating.</div>`));
    if (S.annualCount) {
      const day = S.annualBusiestDay ? new Date(Number(S.annualBusiestDay[0]) * 86400000).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '—';
      add('Main character schedule', `<div class="spotlight"><div><small>BUSIEST DAY</small><b>${day}</b><span>${fmt(S.annualBusiestDay ? S.annualBusiestDay[1] : 0)} posts. We will not ask what happened.</span></div><div><small>PEAK MONTH</small><b>${esc(peakMonthLabel)}</b><span>${fmt(S.busiestMonth ? S.busiestMonth[1] : 0)} posts</span></div><div><small>PEAK HOUR</small><b>${hourLabel(S.busiestHour)}</b><span>Apparently your thoughts keep office hours.</span></div></div>`);
      add('Your posting heatmap', `<div class="s-sub">Every square is a day in ${S.year}. Brighter means more posts.</div>${heatmap()}<div class="s-sub">${S.annualDays.size} active days in the archive year.</div>`);
      const maxMonth = Math.max(1, ...S.annualMonthlyList.map(x => x[1]));
      add('The twelve phases of you', `<div class="bars">${bars(S.annualMonthlyList.map(([k, v]) => ({ label: k.slice(-2), value: v })), maxMonth)}</div><div class="s-sub">Monthly posts in ${S.year}. The plot had several arcs.</div>`);
      add('Touch grass index', `<div class="dual-stat"><div><b>${fmt(S.touchGrass)}%</b><span>days without a post in your ${fmt(S.annualWindowDays)}-day posting window</span></div><div><b>${fmt(S.annualStreak)}d</b><span>longest consecutive posting streak that year</span></div></div><div class="s-sub">${fmt(S.longestGap)} days was the longest gap between dated posts in the full archive.</div>`);
      add('Midnight menace', stat(`${Math.round(S.lateShare * 100)}%`, 'of this year’s posts landed from 12–5 AM', `<div class="s-sub">${fmt(S.annualPosts.filter(p => p.date.getHours() < 5).length)} posts. Sleep was left on read.</div>`));
      add('Keyboard warrior', stat(`${Math.round(S.replyPercent * 100)}%`, 'of this year’s posts were replies', `<div class="s-sub">${fmt(S.annualReplies)} replies. You saw the conversation and joined the conversation.</div>`));
    }
    if (S.topWords.length) add('Words doing overtime', `<div class="pill-cloud kinetic-words">${S.topWords.map(([w, c], i) => `<span style="--i:${i}" class="cloud-w">${esc(w)}<small>${fmt(c)}</small></span>`).join('')}</div><div class="s-sub">Most-used meaningful words across all dated posts.</div>`);
    if (S.topEmojis.length) add('Emotional support emoji', `<div class="emoji-hero">${S.topEmojis[0][0]}</div><div class="emoji-row">${S.topEmojis.map(([e, n], i) => `<span style="animation-delay:${i * 80}ms">${e}</span>`).join('')}</div><div class="s-sub">${fmt(S.topEmojis[0][1])} uses. Top five emotional support symbols included.</div>`);
    if (S.topHashtags.length || S.topPhrases.length) add('Your signature language', `<div class="duo-list"><div><small>TOP HASHTAGS</small>${S.topHashtags.map(([x, n]) => `<p>${esc(x)} <b>${fmt(n)}</b></p>`).join('') || '<p>No hashtags in the archive.</p>'}</div><div><small>REPEATED 3-WORD PHRASES</small>${S.topPhrases.map(([x, n]) => `<p>“${esc(x)}” <b>${fmt(n)}</b></p>`).join('') || '<p>No repeated phrases found.</p>'}</div></div>`);
    add('The unfiltered cut', `<div class="dual-stat"><div><b>${fmt(S.profanity)}</b><span>profanity hits in post text</span></div><div><b>${S.sentimentTotal ? Math.round(S.sentiment.positive / S.sentimentTotal * 100) : 0}%</b><span>estimated positive tone</span></div></div><div class="sentiment-bars">${Object.entries(S.sentiment).map(([name, count]) => `<span>${name} ${S.sentimentTotal ? Math.round(count / S.sentimentTotal * 100) : 0}%</span>`).join('')}</div>${S.topTopics.length ? `<div class="topic-chips">${S.topTopics.map(([n, c]) => `<span>${esc(n)} · ${fmt(c)}</span>`).join('')}</div>` : ''}<div class="s-sub">Rough word-list and topic estimates from lifetime post text. Not a psychological assessment.</div>`);
    if (S.topLanguages.length) add('Multilingual menace', `<div class="rank">${listRows(S.topLanguages.map(([n, c]) => ({ label: n.toUpperCase(), right: fmt(c) + ' posts' })))}</div><div class="s-sub">Language tags included in the X export.</div>`);
    if (S.annualLongest) add('Essay merchant', stat(fmt(S.annualLongest.text.length), 'characters in your longest post in ' + S.year, `<div class="quote-box">“${snippet(S.annualLongest)}”</div>`));
    if (S.engagementAvailable) {
      const availableTotals = [];
      if (S.receivedLikes !== null) availableTotals.push(`<div><b>${fmt(S.receivedLikes)}</b><span>likes recorded on exported posts</span></div>`);
      if (S.receivedReposts !== null) availableTotals.push(`<div><b>${fmt(S.receivedReposts)}</b><span>reposts recorded on exported posts</span></div>`);
      if (availableTotals.length) add('The algorithm noticed', `<div class="dual-stat">${availableTotals.join('')}</div><div class="s-sub">Lifetime counts for posts where X supplied engagement totals. Some exports omit them.</div>`);
      if (S.topPosts.length) add('Top 5 main-character posts', `<div class="rank">${listRows(S.topPosts.map((p, i) => ({ label: `${i + 1}. ${snippet(p) || '(media post)'}`, right: `${p.likeCount === null ? '—' : fmt(p.likeCount)} ♥ · ${p.repostCount === null ? '—' : fmt(p.repostCount)} ↻` })))}</div><div class="s-sub">Lifetime ranking by available likes + reposts.</div>`);
      if (S.mostLiked || S.mostReposted) add('Your viral-adjacent era', `<div class="spotlight">${S.mostLiked ? `<div><small>MOST LIKED</small><b>${fmt(S.mostLiked.likeCount)} ♥</b><span>${snippet(S.mostLiked)}</span></div>` : ''}${S.mostReposted ? `<div><small>MOST REPOSTED</small><b>${fmt(S.mostReposted.repostCount)} ↻</b><span>${snippet(S.mostReposted)}</span></div>` : ''}</div>`);
      if (S.underrated) add('The algorithm committed a crime', `<div class="quote-box">“${snippet(S.underrated)}”</div>${stat(fmt(S.underrated.score), 'available likes + reposts on this post', '<div class="s-sub">A lower-engagement post from those with recorded counts.</div>')}`);
      if (S.bestEngagementMonth) {
        const [month, engagement] = S.bestEngagementMonth;
        const label = new Date(Number(month.slice(0, 4), 10), Number(month.slice(-2)) - 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
        add('Main character era', stat(esc(label), 'best-performing publication month by recorded likes + reposts', `<div class="s-sub">${fmt(engagement)} available engagements. Lifetime archive totals; X may omit some counts.</div>`));
      }
    }
    if (S.topInteracted.length) add('Your X cinematic universe', `<div class="rank">${listRows(S.topInteracted.map(([name, n]) => ({ label: '@' + name, right: fmt(n) + ' interactions' })))}</div><div class="s-sub">Lifetime counts of mentions, replies, and recognizable reposts.</div>`);
    if (S.topMentioned.length || S.topReplied.length || S.topReposted.length || S.topLikedAccounts.length) add('Rent free', `<div class="duo-list"><div>${S.topMentioned[0] ? `<small>MOST MENTIONED</small><p>@${esc(S.topMentioned[0].username)} · ${fmt(S.topMentioned[0].count)}×</p>` : ''}${S.topReplied[0] ? `<small>TOP REPLIED TO</small><p>@${esc(S.topReplied[0].username)} · ${fmt(S.topReplied[0].count)}×</p>` : ''}</div><div>${S.topReposted[0] ? `<small>MOST REPOSTED</small><p>@${esc(S.topReposted[0][0])} · ${fmt(S.topReposted[0][1])}×</p>` : ''}${S.topLikedAccounts[0] ? `<small>MOST LIKED ACCOUNT</small><p>@${esc(S.topLikedAccounts[0][0])} · ${fmt(S.topLikedAccounts[0][1])}×</p>` : ''}${S.favoritePerson ? `<small>FAVOURITE PERSON</small><p>${esc(S.favoritePerson.name)} (@${esc(S.favoritePerson.username)})</p>` : ''}</div></div>`);
    const snapshotFields = [
      ['followers', S.followers], ['following', S.following], ['blocked', S.blocked], ['muted', S.muted]
    ].filter(([, value]) => value !== null).map(([label, value]) => `<div><b>${fmt(value)}</b><span>${label}</span></div>`);
    if (snapshotFields.length) add('Account snapshot at export', `<div class="big-mix">${snapshotFields.join('')}</div><div class="s-sub">Snapshot counts from the export.${S.followRatio !== null ? ` Follower/following ratio: ${S.followRatio.toFixed(2)}.` : ''}</div>`);
    if (S.oldestPost || S.accountCreated) add('Internet archaeology', `<div class="spotlight"><div><small>OLDEST AVAILABLE POST</small><b>${S.oldestPost ? S.oldestPost.date.toLocaleDateString() : '—'}</b><span>${S.oldestPost ? snippet(S.oldestPost) : 'Not available'}</span></div>${S.accountCreated ? `<div><small>X BIRTHDAY · ACCOUNT DATA</small><b>${S.accountCreated.toLocaleDateString()}</b><span>${S.accountAgeDays !== null ? `At least ${fmt(S.accountAgeDays)} days old by the latest dated archive post.` : 'Account creation date from the archive.'}</span></div>` : ''}</div>`);
    add('Personality reveal', `<div class="personality"><small>YOUR ARCHIVE ARCHETYPE</small><b>${esc(vTitle)}</b><p>${esc(vDesc)}</p></div><div class="roast-box">${esc(XStats.roast(S))}</div>`);

    // Rank optional insights, preserve story order, and always keep the personality reveal.
    const priority = kicker => ({
      'Top 5 main-character posts': 5, 'Your X cinematic universe': 4, 'Rent free': 4,
      'The DMs you sent': 4, 'Top 5 conversations': 4,
      'The algorithm noticed': 3, 'Your viral-adjacent era': 3, 'Main character era': 3, 'Account snapshot at export': 3,
      'Internet archaeology': 2, 'The unfiltered cut': 2, 'Multilingual menace': 1
    }[kicker] || 0);
    const reveal = cards.pop();
    const selected = cards.map((card, order) => ({ card, order, score: priority(card.kicker) }))
      .sort((a, b) => b.score - a.score || a.order - b.order).slice(0, 19).sort((a, b) => a.order - b.order).map(x => x.card);
    selected.push(reveal);
    slides = selected.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length], style: `x-card-${i % 6}` }));
    $('poster').hidden = false;
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  function downloadXPoster() {
    const S = currentXStats;
    if (!S) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1080; canvas.height = 1350;
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
    bg.addColorStop(0, '#07070a'); bg.addColorStop(.52, '#14222a'); bg.addColorStop(1, '#301050');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 1080, 1350);
    ctx.fillStyle = '#c6ff00'; ctx.fillRect(74, 82, 14, 1186);
    ctx.fillStyle = '#3ad1ff'; ctx.fillRect(88, 82, 918, 8);
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#c6ff00'; ctx.font = '700 34px Arial'; ctx.fillText('YOUR YEAR IN X', 128, 130);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 86px Arial'; ctx.fillText(`@${S.username || 'YOUR ACCOUNT'}`.slice(0, 20), 124, 200);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 250px Arial'; ctx.fillText(fmt(S.annualCount).slice(0, 7), 118, 340);
    ctx.fillStyle = '#c6ff00'; ctx.font = '700 42px Arial'; ctx.fillText(`POSTS · ${S.year || 'ARCHIVE YEAR'}`, 132, 600);
    const stats = [
      [`${S.annualReplies}`, 'REPLIES'], [`${S.annualDays.size}`, 'ACTIVE DAYS'],
      [`${S.annualStreak}D`, 'BEST STREAK'], [S.topEmojis[0] ? S.topEmojis[0][0] : '—', 'FAVOURITE EMOJI']
    ];
    stats.forEach(([value, label], i) => {
      const x = 128 + (i % 2) * 450, y = 710 + Math.floor(i / 2) * 145;
      ctx.fillStyle = i % 2 ? '#3ad1ff' : '#ff9f1c'; ctx.font = '900 58px Arial'; ctx.fillText(String(value), x, y);
      ctx.fillStyle = '#ffffff'; ctx.font = '700 25px Arial'; ctx.fillText(label, x, y + 70);
    });
    const [title] = XStats.vibe(S);
    ctx.fillStyle = '#c6ff00'; ctx.font = '900 56px Arial'; ctx.fillText(title.toUpperCase().slice(0, 26), 128, 1040);
    ctx.fillStyle = '#ffffff'; ctx.font = '32px Arial';
    const roast = XStats.roast(S);
    const words = roast.split(' '); let line = '', y = 1125;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > 850) { ctx.fillText(line, 128, y); y += 44; line = word; }
      else line = test;
    }
    if (line) ctx.fillText(line, 128, y);
    ctx.fillStyle = 'rgba(255,255,255,.58)'; ctx.font = '22px Arial'; ctx.fillText('Generated locally from your X archive · no global rankings', 128, 1276);
    canvas.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `wrapped-${S.username || 'x'}-${S.year || 'archive'}.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  }
  $('poster').addEventListener('click', downloadXPoster);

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
    stage.className = `stage ${sl.g} ${sl.style || ''}`;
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
