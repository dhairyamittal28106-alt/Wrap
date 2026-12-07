(function () {
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n || 0).toLocaleString();
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hourLabel = h => `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`;
  const chatName = f => f.name.replace(/\.txt$/i, '').replace(/^WhatsApp Chat (with|-) /i, '').trim();
  const SLIDE_MS = 7000;
  const GRADS = ['grad-a', 'grad-b', 'grad-c', 'grad-d', 'grad-e'];
  const loadingLines = ['Unpacking your archive', 'Finding the main character stats', 'Counting the plot twists', 'Putting your year together'];

  let chats = [], me = null, timer = null, slides = [], idx = 0, currentPoster = null, loadingTimer = null;

  function showLoading(title = 'YOUR YEAR IS WRAPPING UP') {
    const panel = $('loading');
    $('loadingTitle').textContent = title;
    $('loadingMessage').textContent = `${loadingLines[0]}…`;
    panel.hidden = false;
    panel.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => panel.classList.add('is-visible'));
    let line = 0;
    clearInterval(loadingTimer);
    loadingTimer = setInterval(() => {
      line = (line + 1) % loadingLines.length;
      $('loadingMessage').textContent = `${loadingLines[line]}…`;
    }, 1900);
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  function hideLoading() {
    const panel = $('loading');
    if (panel.hidden) return;
    clearInterval(loadingTimer);
    panel.classList.remove('is-visible');
    panel.setAttribute('aria-hidden', 'true');
    const finish = () => { if (!panel.classList.contains('is-visible')) panel.hidden = true; };
    panel.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 500);
  }

  function setPoster(platform, stats) {
    currentPoster = { platform, stats };
    $('poster').hidden = false;
    $('animatedPoster').hidden = !(HTMLCanvasElement.prototype.captureStream && window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('video/webm'));
  }

  function show(id) {
    hideLoading();
    $('homeButton').hidden = id === 's-upload';
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  }

  $('homeButton').addEventListener('click', () => {
    clearTimeout(timer);
    timer = null;
    chats = [];
    me = null;
    slides = [];
    idx = 0;
    currentPoster = null;
    $('file').value = '';
    $('meSelect').innerHTML = '';
    $('chatlist').innerHTML = '';
    $('poster').hidden = true;
    $('animatedPoster').hidden = true;
    $('err').textContent = '';
    show('s-upload');
  });

  const drop = $('drop'), file = $('file');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => handleFiles(e.dataTransfer.files));
  file.addEventListener('change', e => handleFiles(e.target.files));

  async function handleFiles(list) {
    $('err').textContent = '';
    if (!list || !list.length) return;
    await showLoading();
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
    if (!items.length) { hideLoading(); $('err').textContent = 'No supported text files were found. Choose a WhatsApp, X, or YouTube Music export ZIP, or a .txt/.json/.js file.'; return; }
    const xItems = items.filter(it => /window\.YTD\./.test(it.text));
    if (xItems.length) { buildXSlides(xItems); return; }
    const ytItems = items.filter(it => /"titleUrl"|"subtitles"/.test(it.text));
    if (ytItems.length) { buildYTSlides(ytItems); return; }
    chats = [];
    for (const it of items) {
      const msgs = WA.parseChat(it.text);
      if (msgs.length) chats.push({ name: chatName({ name: it.name }), msgs });
    }
    if (!chats.length) { hideLoading(); $('err').textContent = "Couldn't read messages from those files."; return; }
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
  $('buildBtn').addEventListener('click', async () => {
    await showLoading('YOUR CHATS ARE COMING TOGETHER');
    buildSlides();
  });

  const bars = (rows, max) => rows.map((r, i) =>
    `<div class="bar-row" style="animation-delay:${i * 80}ms"><span>${esc(r.label)}</span>
     <div class="bar"><i style="width:${Math.max(4, r.value / max * 100)}%"></i></div><b>${fmt(r.value)}</b></div>`).join('');

  const listRows = rows => rows.map((r, i) =>
    `<div class="rank-row" style="animation-delay:${i * 90}ms"><span>${i + 1}. ${esc(r.label)}</span><b>${r.right}</b></div>`).join('');

  const stat = (big, label, extra = '') =>
    `<div class="s-big">${big}</div><div class="s-label">${label}</div>${extra}`;

  function buildSlides() {
    const S = WA.computeStats(chats, me);
    setPoster('whatsapp', S);
    const [vTitle, vDesc] = WA.vibe(S);
    const total = S.mine + S.theirs;
    const pct = total ? Math.round(S.mine / total * 100) : 0;
    const mediaSent = Object.values(S.sent).reduce((a, b) => a + b, 0);
    const voice = S.all.audio;
    const monthMax = Math.max(1, ...S.monthlyList.map(x => x[1]));

    const cards = [];
    const add = (kicker, html) => cards.push({ kicker, html });

    add('Total messages', stat(fmt(total), 'messages in all your chats',
      `<div class="split"><div><b>${fmt(S.mine)}</b><span>you sent (${pct}%)</span></div><div><b>${fmt(S.theirs)}</b><span>received</span></div></div>`));

    add('Top 5 most contacted', `<div class="rank">${listRows(S.topContacts.map(([n, c]) => ({ label: n, right: fmt(c) + ' msgs' }))) || '<div>No one-on-one chats found.</div>'}</div>`);

    add('Most used words & emojis',
      `<div class="pill-cloud">${S.topWords.map(([w, c], i) => `<span style="font-size:${26 - i * 2}px" class="cloud-w">${esc(w)}</span>`).join('')}</div>
       <div class="emoji-row">${S.topEmojis.map(([e, c], i) => `<span style="animation-delay:${i * 80}ms">${e}</span>`).join('')}</div>`);

    add('Longest streak', stat(fmt(S.streak), 'days in a row you chatted', `<div class="s-sub">${S.streakEnd ? 'ending ' + esc(S.streakEnd) : ''}</div>`));

    const g = S.groups[0];
    add('Most active group', g
      ? stat(esc(g.name), `${fmt(g.total)} messages in the group`, `<div class="s-sub">${fmt(g.mine)} from you</div>`)
      : stat('—', 'no group chats found'));

    const mins = ms => ms < 3600000 ? Math.round(ms / 60000) + ' min' : (ms / 3600000).toFixed(1) + ' hr';
    add('Response speed', `<div class="split">
        <div><b>${S.fastest ? esc(S.fastest.name) : '—'}</b><span>fastest · ${S.fastest ? mins(S.fastest.avg) : ''}</span></div>
        <div><b>${S.slowest ? esc(S.slowest.name) : '—'}</b><span>slowest · ${S.slowest ? mins(S.slowest.avg) : ''}</span></div></div>`);

    add('Favourite chatting hour', stat(hourLabel(S.busiestHour), 'your peak hour',
      `<div class="s-sub">${S.busiestHour >= 21 || S.busiestHour < 5 ? 'a night person 🌙' : 'a daytime texter ☀️'}</div>`));

    add('Monthly trend', S.monthlyList.length
      ? `<div class="bars">${bars(S.monthlyList.map(([k, v]) => ({ label: k, value: v })), monthMax)}</div>`
      : stat('—', 'no dated messages found'));

    add('Late-night chats', stat(fmt(S.lateNight), 'messages sent between midnight and 5 AM',
      `<div class="s-sub">${Math.round(S.lateShare * 100)}% of everything you sent</div>`));

    add('Media & voice notes', `<div class="grid4">
        <div><b>${fmt(S.sent.image)}</b><span>photos</span></div>
        <div><b>${fmt(S.sent.video)}</b><span>videos</span></div>
        <div><b>${fmt(voice)}</b><span>voice notes</span></div>
        <div><b>${fmt(S.sent.sticker + S.sent.gif)}</b><span>stickers & GIFs</span></div></div>
       <div class="s-sub">${fmt(mediaSent)} media items from you</div>`);

    add('Friendship leaderboard', `<div class="rank">${listRows(S.leaderboard.map(p => ({ label: p.name, right: fmt(p.score) + ' pts' }))) || '<div>Not enough chats yet.</div>'}</div>
       <div class="s-sub">Score = messages + 2 × media</div>`);

    add('AI-style insights', `<ul class="insights">${WA.insights(S).map((t, i) => `<li style="animation-delay:${i * 150}ms">${esc(t)}</li>`).join('')}</ul>`);

    add('Your vibe', stat(esc(vTitle), '', `<div class="s-sub">${esc(vDesc)}</div>`));

    slides = cards.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length], style: `wrap-card-${i % 6}` }));
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  function buildXSlides(items) {
    const S = XStats.compute(items);
    if (!S.posts && !S.likesGiven) {
      $('err').textContent = "Couldn't find X data in those files. Upload the .zip from X's archive download.";
      show('s-upload');
      return;
    }
    setPoster('x', S);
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
    }
    if (S.favoriteMutual) add('Favourite mutual', stat(esc(S.favoriteMutual.name), `@${esc(S.favoriteMutual.username)}`, `<div class="s-sub">${fmt(S.favoriteMutual.count)} recorded mentions, replies, reposts, likes, and DM messages. Out of ${fmt(S.mutualCount)} mutual follows.</div>`));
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

    const priority = kicker => ({
      'Top 5 main-character posts': 5, 'Your X cinematic universe': 4, 'Rent free': 4,
      'The DMs you sent': 4, 'Favourite mutual': 5,
      'The algorithm noticed': 3, 'Your viral-adjacent era': 3, 'Main character era': 3, 'Account snapshot at export': 3,
      'Internet archaeology': 2, 'The unfiltered cut': 2, 'Multilingual menace': 1
    }[kicker] || 0);
    const reveal = cards.pop();
    const selected = cards.map((card, order) => ({ card, order, score: priority(card.kicker) }))
      .sort((a, b) => b.score - a.score || a.order - b.order).slice(0, 19).sort((a, b) => a.order - b.order).map(x => x.card);
    selected.push(reveal);
    slides = selected.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length], style: `wrap-card-${i % 6}` }));
    $('poster').hidden = false;
    $('animatedPoster').hidden = !(HTMLCanvasElement.prototype.captureStream && window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('video/webm'));
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  function drawWrappedPoster(ctx, progress, elapsed) {
    if (!currentPoster) return;
    if (currentPoster.platform === 'x') drawXPoster(ctx, currentPoster.stats, progress, elapsed);
    else drawServicePoster(ctx, currentPoster.platform, currentPoster.stats, progress, elapsed);
  }

  function downloadPoster() {
    if (!currentPoster) return;
    const { platform, stats: S } = currentPoster;
    const canvas = document.createElement('canvas');
    canvas.width = 1080; canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    drawWrappedPoster(ctx, 1, 0);
    canvas.toBlob(blob => {
      if (!blob) return;
      const identity = platform === 'x' ? S.username : platform;
      const year = S.year || 'archive';
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `wrapped-${identity || platform}-${year}.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  }
  $('poster').addEventListener('click', downloadPoster);

  function drawXPoster(ctx, S, progress, elapsed) {
    const W = 1080, H = 1920;
    const ease = value => { const n = Math.max(0, Math.min(1, value)); return 1 - Math.pow(1 - n, 3); };
    const reveal = start => ease((progress - start) / .12);
    const box = (x, y, w, h, fill, radius = 28, stroke = null) => {
      ctx.beginPath(); ctx.roundRect(x, y, w, h, radius);
      ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    const text = (value, x, y, size, color = '#151515', weight = 700, maxWidth = 900) => {
      ctx.font = `${weight} ${size}px Arial, sans-serif`; ctx.fillStyle = color;
      ctx.fillText(String(value ?? ''), x, y, maxWidth);
    };
    const wrapText = (value, x, y, width, lineHeight, size, color, maxLines = 2) => {
      ctx.font = `600 ${size}px Arial, sans-serif`; ctx.fillStyle = color;
      let line = '', row = 0;
      for (const word of String(value || '').split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > width && line) {
          ctx.fillText(line, x, y + row * lineHeight); row++;
          if (row >= maxLines) return;
          line = word;
        } else line = next;
      }
      if (line && row < maxLines) ctx.fillText(line, x, y + row * lineHeight);
    };
    const tile = (x, y, w, h, heading, value, color, delay, note = '') => {
      const shown = reveal(delay);
      ctx.save(); ctx.globalAlpha = shown; ctx.translate(0, 22 * (1 - shown));
      box(x + 7, y + 9, w, h, '#111', 30);
      box(x, y, w, h, color, 30);
      text(heading.toUpperCase(), x + 26, y + 38, 17, '#171717', 800, w - 50);
      const size = String(value).length > 14 ? 38 : String(value).length > 8 ? 49 : 66;
      text(value, x + 26, y + 70, size, '#111', 900, w - 52);
      if (note) text(note, x + 26, y + h - 28, 15, '#24241f', 700, w - 52);
      ctx.restore();
    };

    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b1118'; ctx.fillRect(0, 0, W, H);
    const glow = (x, y, radius, color, alpha) => {
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, color.replace('ALPHA', String(alpha)));
      gradient.addColorStop(1, color.replace('ALPHA', '0'));
      ctx.fillStyle = gradient; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };
    const drift = Math.sin(elapsed * .55);
    glow(150 + drift * 90, 380, 620, 'rgba(49,83,245,ALPHA)', .62);
    glow(900 - drift * 85, 940, 670, 'rgba(15,171,154,ALPHA)', .48);
    glow(340 + drift * 70, 1650, 520, 'rgba(198,255,0,ALPHA)', .25);
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    ctx.strokeStyle = 'rgba(255,255,255,.11)'; ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.ellipse(540 + Math.sin(elapsed * .3 + i) * 95, 600 + i * 230, 330 + i * 36, 72 + i * 14, -.42, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.textBaseline = 'top';
    box(64, 52, 300, 66, '#05070b', 34, 'rgba(255,255,255,.12)');
    text('X WRAPPED', 94, 70, 25, '#f4f1e8', 900, 230);
    const year = S.year || 'ARCHIVE';
    ctx.globalAlpha = reveal(.01);
    text(`MY ${year} ON X,`, 66, 158, 74, '#f4f1e8', 900, 950);
    text('WRAPPED.', 66, 236, 82, '#c6ff00', 900, 900);
    ctx.globalAlpha = 1;

    box(58, 356, 964, 1448, 'rgba(4,7,10,.55)', 50);
    box(48, 344, 964, 1448, '#f4f1e8', 50);
    box(48, 344, 964, 1448, 'rgba(255,255,255,0)', 50, 'rgba(255,255,255,.65)');
    box(88, 386, 116, 116, '#111', 28);
    text((S.username || 'X').slice(0, 1).toUpperCase(), 121, 406, 70, '#c6ff00', 900, 60);
    text(`@${S.username || 'your account'}`, 230, 401, 34, '#171717', 900, 520);
    const [personality] = XStats.vibe(S);
    box(704, 410, 262, 54, '#111', 27);
    text(personality.toUpperCase(), 725, 424, 14, '#c6ff00', 800, 222);
    text(personality.toUpperCase(), 88, 536, 48, '#151515', 900, 875);
    ctx.fillStyle = '#d6d2c8'; ctx.fillRect(88, 598, 884, 2);

    const annual = S.year ? S.annualCount : S.posts;
    const yearLabel = S.year ? `POSTS · ${S.year}` : 'POSTS · DATED ARCHIVE';
    tile(88, 626, 550, 224, yearLabel, fmt(annual), '#3153f5', .08, `${fmt(S.posts)} posts across the full archive`);
    tile(662, 626, 310, 224, 'Longest streak', `${fmt(S.annualStreak)}d`, '#ff4b98', .13, 'days in a row');

    const peakMonth = S.busiestMonth ? new Date(Number(S.busiestMonth[0].slice(0, 4)), Number(S.busiestMonth[0].slice(-2)) - 1).toLocaleString(undefined, { month: 'short' }) : '—';
    const metrics = [
      [S.year ? `REPLIES · ${S.year}` : 'REPLIES', fmt(S.year ? S.annualReplies : S.replies), '#c6ff00'],
      [S.year ? `ACTIVE DAYS · ${S.year}` : 'ACTIVE DAYS', fmt(S.annualDays.size), '#ff842d'],
      ['BEST MONTH', peakMonth, '#35c9ee']
    ];
    metrics.forEach(([heading, value, color], i) => tile(88 + i * 296, 874, 278, 158, heading, value, color, .2 + i * .035));

    const personal = [
      S.topWords[0] && ['TOP WORD', S.topWords[0][0], '#ff4b98'],
      S.topEmojis[0] && ['FAVOURITE EMOJI', S.topEmojis[0][0], '#c6ff00'],
      S.followers !== null && ['FOLLOWERS · SNAPSHOT', fmt(S.followers), '#35c9ee']
    ].filter(Boolean);
    personal.forEach(([heading, value, color], i) => tile(88 + i * 296, 1052, 278, 148, heading, value, color, .3 + i * .035));

    const engagement = [];
    if (S.receivedLikes !== null) engagement.push([`${fmt(S.receivedLikes)} LIKES`, '#3153f5']);
    if (S.receivedReposts !== null) engagement.push([`${fmt(S.receivedReposts)} REPOSTS`, '#ff842d']);
    if (engagement.length) {
      box(88, 1220, 884, 72, '#fffdf8', 24, '#171717');
      text('RECORDED LIFETIME ENGAGEMENT', 110, 1243, 15, '#77756f', 800, 330);
      engagement.forEach(([value, color], i) => text(value, 472 + i * 242, 1238, 19, color, 900, 220));
    }

    const months = S.annualMonthlyList || [];
    if (months.length) {
      text(`YOUR POSTING RHYTHM · ${S.year}`, 88, 1320, 17, '#3153f5', 800, 500);
      const max = Math.max(1, ...months.map(([, count]) => count));
      const baseY = 1480, barWidth = 49, gap = 23;
      months.forEach(([month, count], i) => {
        const shown = reveal(.35 + i * .025);
        const height = Math.max(6, 104 * count / max * shown), x = 96 + i * (barWidth + gap);
        box(x, baseY - height, barWidth, height, ['#3153f5', '#ff4b98', '#c6ff00', '#ff842d', '#35c9ee'][i % 5], 8);
        const monthName = new Date(Number(month.slice(0, 4)), Number(month.slice(-2)) - 1).toLocaleString(undefined, { month: 'short' });
        text(monthName.toUpperCase(), x - 3, 1492, 10, '#55534e', 800, barWidth + 6);
      });
    }

    if (S.favoriteMutual) {
      box(88, 1530, 884, 76, '#c6ff00', 24);
      text('FAVOURITE MUTUAL', 110, 1550, 15, '#171717', 800, 280);
      text(`@${S.favoriteMutual.username}`, 460, 1546, 25, '#111', 900, 460);
    }
    const bestPost = S.topPosts && S.topPosts[0];
    if (bestPost) {
      box(88, S.favoriteMutual ? 1620 : 1530, 884, S.favoriteMutual ? 96 : 184, '#fffdf8', 24, '#d6d2c8');
      const postY = S.favoriteMutual ? 1638 : 1550;
      text('TOP POST · LIFETIME ARCHIVE', 110, postY, 14, '#3153f5', 800, 600);
      wrapText((bestPost.text || '(media post)').replace(/\s+/g, ' '), 110, postY + 25, 830, 26, 20, '#171717', 2);
    }

    const roastY = bestPost ? (S.favoriteMutual ? 1727 : 1721) : S.favoriteMutual ? 1668 : 1572;
    wrapText(XStats.roast(S), 92, roastY, 850, 23, 16, '#33312d', 2);
    text('yearwrap.vercel.app', 88, 1798, 16, '#77756f', 800, 850);
    ctx.restore();
  }
  function drawServicePoster(ctx, platform, S, progress, elapsed) {
    const W = 1080, H = 1920;
    const ease = value => { const n = Math.max(0, Math.min(1, value)); return 1 - Math.pow(1 - n, 3); };
    const reveal = start => ease((progress - start) / .13);
    const box = (x, y, w, h, fill, radius = 28, stroke = null) => {
      ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    const text = (value, x, y, size, color = '#151515', weight = 700, maxWidth = 900) => {
      ctx.font = `${weight} ${size}px Arial, sans-serif`; ctx.fillStyle = color;
      ctx.fillText(String(value ?? ''), x, y, maxWidth);
    };
    const wrap = (value, x, y, width, size, color, maxRows = 2) => {
      ctx.font = `700 ${size}px Arial, sans-serif`; ctx.fillStyle = color;
      let line = '', row = 0;
      for (const word of String(value || '').split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > width && line) {
          ctx.fillText(line, x, y + row * (size + 7));
          if (++row >= maxRows) return;
          line = word;
        } else line = next;
      }
      if (line && row < maxRows) ctx.fillText(line, x, y + row * (size + 7));
    };
    const tile = (x, y, w, h, heading, value, color, delay, note = '') => {
      const shown = reveal(delay);
      ctx.save(); ctx.globalAlpha = shown; ctx.translate(0, 18 * (1 - shown));
      box(x + 6, y + 8, w, h, '#111', 26); box(x, y, w, h, color, 26);
      text(heading.toUpperCase(), x + 22, y + 26, 15, '#171717', 800, w - 44);
      const size = String(value).length > 16 ? 35 : String(value).length > 9 ? 44 : 59;
      text(value, x + 22, y + 57, size, '#111', 900, w - 44);
      if (note) text(note, x + 22, y + h - 24, 14, '#24241f', 700, w - 44);
      ctx.restore();
    };
    const isWhatsApp = platform === 'whatsapp';
    const name = isWhatsApp ? 'WHATSAPP' : 'YOUTUBE MUSIC';
    const accent = ['#3153f5', '#ff4b98', '#c6ff00', '#ff842d', '#35c9ee'];
    const [vibe, description] = isWhatsApp ? WA.vibe(S) : YTStats.vibe(S);
    const total = isWhatsApp ? S.mine + S.theirs : S.plays;
    const activityUnit = isWhatsApp ? 'MESSAGES IN EXPORT' : 'PLAYS IN EXPORT';
    const primaryNote = isWhatsApp ? `${fmt(S.mine)} sent by you · ${fmt(S.theirs)} received` : `${fmt(S.estHours)} estimated listening hours`;
    const sideValue = isWhatsApp ? (S.streak ? `${fmt(S.streak)}d` : '—') : (S.topArtists[0]?.[0] || '—');
    const sideLabel = isWhatsApp ? 'LONGEST STREAK' : 'TOP ARTIST';
    const sideNote = isWhatsApp ? 'consecutive active days' : `${fmt(S.topArtists[0]?.[1] || 0)} plays in the archive`;

    ctx.save(); ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b1118'; ctx.fillRect(0, 0, W, H);
    const glow = (x, y, radius, color, alpha) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, color.replace('ALPHA', String(alpha))); g.addColorStop(1, color.replace('ALPHA', '0'));
      ctx.fillStyle = g; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };
    const drift = Math.sin(elapsed * .55);
    glow(160 + drift * 90, 480, 610, 'rgba(49,83,245,ALPHA)', .6);
    glow(900 - drift * 80, 1060, 660, 'rgba(15,171,154,ALPHA)', .5);
    glow(380 + drift * 70, 1660, 490, 'rgba(198,255,0,ALPHA)', .24);
    ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.ellipse(540 + Math.sin(elapsed * .3 + i) * 90, 620 + i * 220, 330 + i * 38, 70 + i * 15, -.4, 0, Math.PI * 2); ctx.stroke();
    }

    ctx.textBaseline = 'top';
    box(64, 52, 380, 66, '#05070b', 34, 'rgba(255,255,255,.12)');
    text(`${name} WRAPPED`, 92, 70, 23, '#f4f1e8', 900, 330);
    text(`YOUR ${name},`, 66, 158, 74, '#f4f1e8', 900, 940);
    text('WRAPPED.', 66, 236, 82, '#c6ff00', 900, 900);

    box(58, 356, 964, 1448, 'rgba(4,7,10,.55)', 50);
    box(48, 344, 964, 1448, '#f4f1e8', 50);
    box(48, 344, 964, 1448, 'rgba(255,255,255,0)', 50, 'rgba(255,255,255,.65)');
    box(88, 386, 116, 116, '#111', 28);
    text(isWhatsApp ? 'W' : '♪', 112, 408, 67, '#c6ff00', 900, 70);
    text(isWhatsApp ? 'Your chats' : 'Your listening archive', 230, 401, 33, '#171717', 900, 650);
    box(704, 410, 262, 54, '#111', 27);
    text(vibe.toUpperCase(), 725, 424, 14, '#c6ff00', 800, 222);
    text(vibe.toUpperCase(), 88, 536, 46, '#151515', 900, 875);
    wrap(description, 90, 590, 860, 18, 15, '#55534e', 2);

    tile(88, 650, 550, 220, activityUnit, fmt(total), '#3153f5', .08, primaryNote);
    tile(662, 650, 310, 220, sideLabel, sideValue, '#ff4b98', .13, sideNote);
    const details = isWhatsApp ? [
      ['ACTIVE DAYS', fmt(S.activeDays.size), '#c6ff00'],
      ['WORDS SENT', fmt(S.words), '#ff842d'],
      ['PEAK HOUR', hourLabel(S.busiestHour), '#35c9ee']
    ] : [
      ['EST. HOURS', fmt(S.estHours), '#c6ff00'],
      ['ARTISTS', fmt(S.artistCount), '#ff842d'],
      ['PEAK HOUR', hourLabel(S.busiestHour), '#35c9ee']
    ];
    details.forEach(([heading, value, color], i) => tile(88 + i * 296, 894, 278, 160, heading, value, color, .2 + i * .04));

    const months = S.monthlyList || [];
    if (months.length) {
      box(88, 1080, 884, 250, '#fffdf8', 26, '#d6d2c8');
      text(isWhatsApp ? 'MESSAGES SENT BY MONTH' : 'PLAYS BY MONTH', 112, 1100, 17, '#3153f5', 800, 500);
      const max = Math.max(1, ...months.map(([, count]) => count));
      const baseY = 1270, width = 810, gap = 13, barWidth = (width - gap * (months.length - 1)) / months.length;
      months.forEach(([month, count], i) => {
        const shown = reveal(.28 + i * .025), x = 112 + i * (barWidth + gap);
        const height = Math.max(6, 105 * count / max * shown);
        box(x, baseY - height, barWidth, height, accent[i % accent.length], 7);
        const label = new Date(Number(month.slice(0, 4)), Number(month.slice(-2)) - 1).toLocaleString(undefined, { month: 'short' });
        text(label.toUpperCase(), x - 2, 1280, 10, '#55534e', 800, barWidth + 5);
      });
    }

    if (isWhatsApp) {
      if (S.topEmojis[0]) tile(88, 1350, 278, 135, 'FAVOURITE EMOJI', S.topEmojis[0][0], '#ff4b98', .48);
      if (S.topContacts[0]) tile(384, 1350, 588, 135, 'MOST MESSAGED PERSON', S.topContacts[0][0], '#c6ff00', .52, `${fmt(S.topContacts[0][1])} messages`);
    } else {
      if (S.topSongs[0]) tile(88, 1350, 430, 135, 'TOP SONG', S.topSongs[0][0], '#ff4b98', .48, `${fmt(S.topSongs[0][1])} plays`);
      if (S.topArtists[0]) tile(536, 1350, 436, 135, 'FAVOURITE ARTIST', S.topArtists[0][0], '#c6ff00', .52, `${fmt(S.topArtists[0][1])} plays`);
    }

    const list = isWhatsApp ? (S.topContacts || []).slice(0, 3) : (S.topSongs || []).slice(0, 3);
    if (list.length) {
      text(isWhatsApp ? 'YOUR TOP CONVERSATIONS' : 'ON REPEAT', 88, 1510, 16, '#f4f1e8', 800, 600);
      list.forEach(([label, count], i) => {
        const shown = reveal(.58 + i * .045);
        ctx.save(); ctx.globalAlpha = shown;
        box(88, 1540 + i * 58, 884, 48, '#fffdf8', 16);
        text(`${i + 1}. ${label}`, 108, 1553 + i * 58, 17, '#171717', 800, 660);
        text(`${fmt(count)} ${isWhatsApp ? 'msgs' : 'plays'}`, 800, 1553 + i * 58, 16, '#3153f5', 800, 150);
        ctx.restore();
      });
    }

    box(88, 1740, 884, 1, '#73716b', 1);
    text('yearwrap.vercel.app', 90, 1760, 16, '#f4f1e8', 800, 430);
    text(`${name} · PRIVATE · MADE FROM YOUR EXPORT`, 520, 1760, 12, '#d4d1c9', 700, 450);
    ctx.restore();
  }
  function downloadAnimatedPoster() {
    if (!currentPoster || !HTMLCanvasElement.prototype.captureStream || !window.MediaRecorder) return;
    const { platform, stats: S } = currentPoster;
    const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(30);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    const button = $('animatedPoster');
    button.disabled = true; button.textContent = 'Recording story…';
    recorder.ondataavailable = event => { if (event.data && event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach(track => track.stop());
      button.disabled = false; button.textContent = 'Download animated story';
      const blob = new Blob(chunks, { type: 'video/webm' });
      const identity = platform === 'x' ? S.username : platform;
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `wrapped-${identity || platform}-${S.year || 'archive'}-animated.webm`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    };
    recorder.onerror = () => { button.disabled = false; button.textContent = 'Download animated story'; stream.getTracks().forEach(track => track.stop()); };
    const duration = 8000, started = performance.now();
    recorder.start(250);
    const frame = now => {
      const elapsed = (now - started) / 1000, progress = Math.min(1, (now - started) / duration);
      drawWrappedPoster(ctx, progress, elapsed);
      if (now - started >= duration) recorder.stop();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  $('animatedPoster').addEventListener('click', downloadAnimatedPoster);

  function buildYTSlides(items) {
    const S = YTStats.compute(items);
    if (!S.plays) {
      $('err').textContent = "Couldn't find YouTube Music history. Upload the Google Takeout .zip or watch-history.json.";
      show('s-upload');
      return;
    }
    setPoster('youtube-music', S);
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

    slides = cards.map((c, i) => ({ ...c, g: GRADS[i % GRADS.length], style: `wrap-card-${i % 6}` }));
    $('progress').innerHTML = slides.map(() => '<i></i>').join('');
    idx = 0;
    show('s-slides');
    render();
  }

  function render() {
    clearTimeout(timer);
    const sl = slides[idx];
    const stage = $('stage');
    stage.className = `stage wrapped-card ${sl.g} ${sl.style || ''}`;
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
