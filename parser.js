// WhatsApp export parser + stats. Runs fully in the browser. Nothing is uploaded.
// Android: "12/31/23, 10:15 PM - Name: msg"   iOS: "[31/12/2023, 22:15:03] Name: msg"
(function (global) {
  const LINE = /^\[?(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[APap][Mm])?)\]?\s+(?:-\s+)?([^:]+?):\s([\s\S]*)$/;
  const DATE_START = /^\[?\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/;
  const DAY = 86400000;
  const MEDIA_KINDS = ['sticker', 'gif', 'image', 'video', 'audio', 'media'];

  function parseChat(text) {
    const msgs = [];
    let cur = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/[‎‏‪-‮]/g, '');
      const m = line.match(LINE);
      if (m) {
        cur = { date: m[1], time: m[2], sender: m[3].trim(), text: m[4] };
        msgs.push(cur);
      } else if (DATE_START.test(line)) {
        cur = null; // system message
      } else if (cur) {
        cur.text += '\n' + line;
      }
    }
    return msgs;
  }

  function kind(t) {
    if (/sticker omitted|\.webp/i.test(t)) return 'sticker';
    if (/GIF omitted|\.gif/i.test(t)) return 'gif';
    if (/video omitted|\.mp4|\.mov|\.3gp/i.test(t)) return 'video';
    if (/image omitted|photo omitted|\.jpe?g|\.png|\.heic/i.test(t)) return 'image';
    if (/audio omitted|voice message omitted|\.opus|\.m4a|\.mp3|PTT-/i.test(t)) return 'audio';
    if (/^(missed )?(video|voice) call/i.test(t) && t.length < 80) return /video/i.test(t) ? 'videocall' : 'call';
    if (/<Media omitted>|\(file attached\)|document omitted|contact card omitted|<attached:/i.test(t)) return 'media';
    return 'text';
  }

  function timeParts(time) {
    const m = time.match(/(\d{1,2}):(\d{2})\s?([APap][Mm])?/);
    if (!m) return { h: 0, min: 0 };
    let h = parseInt(m[1], 10);
    if (m[3]) { if (h === 12) h = 0; if (/p/i.test(m[3])) h += 12; }
    return { h, min: parseInt(m[2], 10) };
  }

  // Decide day-first or month-first from dates where the first/second number is > 12
  function detectOrder(msgs) {
    let dmy = 0, mdy = 0;
    for (const m of msgs) {
      const p = m.date.split(/[\/.-]/).map(Number);
      if (p[0] > 12) dmy++; else if (p[1] > 12) mdy++;
    }
    return mdy > dmy ? 'mdy' : 'dmy';
  }

  function toDate(m, order) {
    const p = m.date.split(/[\/.-]/).map(Number);
    const mo = order === 'mdy' ? p[0] : p[1];
    const d = order === 'mdy' ? p[1] : p[0];
    let y = p[2]; if (y < 100) y += 2000;
    const t = timeParts(m.time);
    const dt = new Date(y, mo - 1, d, t.h, t.min);
    return isNaN(dt) ? null : dt;
  }

  // Your name = the sender present in the most chats
  function detectMe(chats) {
    const inChats = {}, counts = {};
    for (const c of chats) {
      const seen = new Set();
      for (const m of c.msgs) { counts[m.sender] = (counts[m.sender] || 0) + 1; seen.add(m.sender); }
      for (const s of seen) inChats[s] = (inChats[s] || 0) + 1;
    }
    return Object.keys(inChats).sort((a, b) => inChats[b] - inChats[a] || counts[b] - counts[a])[0];
  }

  function topN(obj, n) {
    return Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
  }

  function computeStats(chats, me) {
    const S = {
      chats: chats.length, mine: 0, theirs: 0, texts: 0, words: 0,
      sent: { sticker: 0, gif: 0, image: 0, video: 0, audio: 0, media: 0 }, // by me
      all: { sticker: 0, gif: 0, image: 0, video: 0, audio: 0, media: 0 },  // both people
      calls: 0, videoCalls: 0,
      hours: new Array(24).fill(0), monthly: {}, lateNight: 0,
      wordFreq: {}, emojiFreq: {}, longest: null,
      perChat: [], activeDays: new Map(), responders: {}
    };

    for (const c of chats) {
      const order = detectOrder(c.msgs);
      const senders = new Set(c.msgs.map(m => m.sender));
      const isGroup = senders.size > 2;
      const row = { name: c.name, isGroup, total: c.msgs.length, mine: 0, theirs: 0, media: 0, others: [...senders].filter(s => s !== me) };
      let prev = null;

      for (const m of c.msgs) {
        const ts = toDate(m, order);
        const k = kind(m.text);
        const mineMsg = m.sender === me;

        if (mineMsg) row.mine++; else { row.theirs++; S.theirs++; }

        if (ts) {
          const day = Math.round(new Date(ts.getFullYear(), ts.getMonth(), ts.getDate()).getTime() / DAY);
          if (!S.activeDays.has(day)) S.activeDays.set(day, ts.toDateString());
        }

        // Response time (1-on-1 chats only, replies within 24h)
        if (ts && prev && prev.ts && prev.sender !== m.sender && !isGroup) {
          const gap = ts - prev.ts;
          if (gap >= 0 && gap <= DAY) {
            const r = S.responders[m.sender] || (S.responders[m.sender] = { sum: 0, n: 0 });
            r.sum += gap; r.n++;
          }
        }
        prev = { sender: m.sender, ts };

        if (MEDIA_KINDS.includes(k)) { S.all[k]++; row.media++; }
        if (k === 'call') S.calls++;
        if (k === 'videocall') { S.calls++; S.videoCalls++; }

        if (mineMsg) {
          S.mine++;
          if (ts) {
            const hr = ts.getHours();
            S.hours[hr]++;
            if (hr < 5) S.lateNight++;
            const mk = ts.getFullYear() + '-' + String(ts.getMonth() + 1).padStart(2, '0');
            S.monthly[mk] = (S.monthly[mk] || 0) + 1;
          }
          if (k === 'text') {
            S.texts++;
            const w = m.text.trim().split(/\s+/).filter(Boolean);
            S.words += w.length;
            if (!S.longest || m.text.length > S.longest.len) S.longest = { len: m.text.length, chat: c.name, date: m.date };
            for (const x of w) {
              const word = x.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
              if (word.length > 3) S.wordFreq[word] = (S.wordFreq[word] || 0) + 1;
            }
            const emojis = m.text.match(/\p{Extended_Pictographic}/gu) || [];
            for (const e of emojis) S.emojiFreq[e] = (S.emojiFreq[e] || 0) + 1;
          } else if (MEDIA_KINDS.includes(k)) {
            S.sent[k]++;
          }
        }
      }
      S.perChat.push(row);
    }

    // Derived
    const oneOnOne = S.perChat.filter(r => !r.isGroup);
    S.topContacts = [...oneOnOne].sort((a, b) => b.total - a.total).slice(0, 5)
      .map(r => [r.others[0] || r.name, r.total]);
    S.groups = S.perChat.filter(r => r.isGroup).sort((a, b) => b.total - a.total);
    S.leaderboard = oneOnOne.map(r => ({
      name: r.others[0] || r.name, total: r.total, score: r.total + 2 * r.media
    })).sort((a, b) => b.score - a.score).slice(0, 10);

    S.topWords = topN(S.wordFreq, 8);
    S.topEmojis = topN(S.emojiFreq, 8);

    S.busiestHour = S.hours.indexOf(Math.max(...S.hours));
    S.lateShare = S.mine ? S.lateNight / S.mine : 0;
    S.avgWords = S.texts ? S.words / S.texts : 0;
    S.stickerShare = S.texts ? (S.sent.sticker + S.sent.gif) / S.texts : 0;
    S.videoCallsOnly = S.videoCalls;

    // Monthly trend (last 12 months with data)
    S.monthlyList = Object.entries(S.monthly).sort((a, b) => a[0].localeCompare(b[0])).slice(-12);

    // Streak of consecutive active days
    const days = [...S.activeDays.keys()].sort((a, b) => a - b);
    let best = 0, run = 0, prevD = null, bestEnd = null;
    for (const d of days) {
      run = prevD !== null && d === prevD + 1 ? run + 1 : 1;
      prevD = d;
      if (run > best) { best = run; bestEnd = d; }
    }
    S.streak = best;
    S.streakEnd = bestEnd !== null ? S.activeDays.get(bestEnd) : null;

    // Responders (need at least 5 replies to rank)
    const rs = Object.entries(S.responders).filter(([, v]) => v.n >= 5)
      .map(([name, v]) => ({ name, avg: v.sum / v.n, n: v.n }))
      .sort((a, b) => a.avg - b.avg);
    S.fastest = rs[0] || null;
    S.slowest = rs[rs.length - 1] || null;

    return S;
  }

  function vibe(S) {
    if (S.lateShare > 0.15) return ['The Night Owl', 'Your texting peaks after dark. Sleep is optional.'];
    if (S.stickerShare > 0.3) return ['The Sticker Champion', 'Words are overrated. Your reactions do the talking.'];
    if (S.videoCalls > 20) return ['The Face-to-Face Friend', 'You prefer seeing people, not just texting them.'];
    if (S.avgWords > 15) return ['The Essayist', 'You write paragraphs and people read every word.'];
    return ['The Quick Texter', 'Short, fast, and straight to the point.'];
  }

  // Rule-based insights from your numbers (no AI service is called)
  function insights(S) {
    const out = [];
    const total = S.mine + S.theirs;
    if (total) out.push(`You sent ${Math.round(S.mine / total * 100)}% of all messages in these chats.`);
    if (S.topContacts[0]) out.push(`${S.topContacts[0][0]} is your most-messaged person.`);
    if (S.streak > 1) out.push(`Your longest run of chatting days is ${S.streak}.`);
    if (S.lateShare > 0.05) out.push(`${Math.round(S.lateShare * 100)}% of your messages are sent between midnight and 5 AM.`);
    if (S.videoCalls > 0) out.push(`You made or joined ${S.videoCalls} video calls.`);
    if (S.fastest) out.push(`${S.fastest.name} replies fastest on average.`);
    if (!out.length) out.push('Not enough data yet. Add more chats for better insights.');
    return out;
  }

  global.WA = { parseChat, detectMe, computeStats, vibe, insights };
})(window);
