// X (Twitter) archive parser. Runs fully in the browser. Nothing is uploaded.
// Archive files look like: window.YTD.tweets.part0 = [ ...JSON... ]
(function (global) {
  const DAY = 86400000;
  const MEDIA_LIKE = /^(RT )/;

  function parseYTD(text) {
    const i = text.indexOf('[');
    if (i < 0) return [];
    const body = text.slice(i).trim().replace(/;\s*$/, '');
    try { return JSON.parse(body); } catch (e) { return []; }
  }

  function collect(items) {
    const groups = {};
    for (const it of items) {
      const m = it.text.match(/window\.YTD\.(\w+)\.part\d+\s*=/);
      if (!m) continue;
      const group = groups[m[1]] = groups[m[1]] || [];
      // X archive parts can contain hundreds of thousands of rows. Avoid
      // spreading them into push(), which hits the engine's argument limit.
      for (const row of parseYTD(it.text)) group.push(row);
    }
    const acc = (groups.account || [])[0];
    return {
      groups,
      accountId: acc && acc.account ? String(acc.account.accountId) : null,
      username: acc && acc.account ? acc.account.username : null
    };
  }

  function compute(items) {
    const { groups, accountId, username } = collect(items);
    const S = {
      username, tweets: 0, likes: 0, dmSent: 0, dmReceived: 0, groupConvos: 0,
      words: 0, wordFreq: {}, emojiFreq: {}, hours: new Array(24).fill(0),
      monthly: {}, lateNight: 0, longest: null, days: new Set(), convCounts: {}, convLabel: {},
      mentionedPeople: {}
    };

    function trackTime(d) {
      S.hours[d.getHours()]++;
      if (d.getHours() < 5) S.lateNight++;
      const mk = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      S.monthly[mk] = (S.monthly[mk] || 0) + 1;
      S.days.add(Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY));
    }

    function trackText(text) {
      const w = text.trim().split(/\s+/).filter(Boolean);
      S.words += w.length;
      for (const x of w) {
        const word = x.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
        if (word.length > 3 && !/^https?$/.test(word)) S.wordFreq[word] = (S.wordFreq[word] || 0) + 1;
      }
      for (const e of text.match(/\p{Extended_Pictographic}/gu) || []) S.emojiFreq[e] = (S.emojiFreq[e] || 0) + 1;
    }

    // Your posts (replies and retweets are kept, retweets skipped)
    for (const row of groups.tweets || []) {
      const t = row.tweet;
      if (!t || MEDIA_LIKE.test(t.full_text || '')) continue;
      S.tweets++;
      const text = t.full_text || '';
      trackText(text);
      const mentionedInPost = new Map();
      for (const mention of (t.entities && t.entities.user_mentions) || []) {
        if (mention.screen_name) mentionedInPost.set(mention.screen_name.toLowerCase(), {
          username: mention.screen_name,
          name: mention.name || mention.screen_name
        });
      }
      if (t.in_reply_to_screen_name) {
        const username = t.in_reply_to_screen_name;
        mentionedInPost.set(username.toLowerCase(), { username, name: username });
      }
      for (const [key, person] of mentionedInPost) {
        if (username && key === username.toLowerCase()) continue;
        const saved = S.mentionedPeople[key] || (S.mentionedPeople[key] = { ...person, count: 0 });
        saved.count++;
        if (person.name && person.name !== person.username) saved.name = person.name;
      }
      const d = new Date(t.created_at);
      if (!isNaN(d)) trackTime(d);
      if (!S.longest || text.length > S.longest.len) S.longest = { len: text.length, date: isNaN(d) ? '' : d.toDateString() };
    }

    S.likes = (groups.like || []).length;

    // Direct messages (one-on-one and group)
    const convs = [...(groups.direct_messages || []), ...(groups.direct_messages_group || [])];
    for (const conv of convs) {
      const c = conv.dmConversation;
      if (!c) continue;
      const cid = String(c.conversationId || '');
      S.convCounts[cid] = S.convCounts[cid] || 0;
      for (const m of c.messages || []) {
        const mc = m.messageCreate;
        if (!mc) continue;
        const mine = accountId !== null && String(mc.senderId) === accountId;
        S.convCounts[cid]++;
        if (mine) {
          S.dmSent++;
          trackText(mc.text || '');
        } else {
          S.dmReceived++;
        }
        const d = new Date(mc.createdAt);
        if (!isNaN(d)) trackTime(d);
      }
    }
    S.groupConvos = convs.filter(c => c.dmConversation && (c.dmConversation.messages || []).length && !String(c.dmConversation.conversationId || '').match(/^\d+-\d+$/)).length;

    // Derived values
    S.topConvos = Object.entries(S.convCounts).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([id, count]) => ({ label: 'Chat ' + id.slice(-6), count }));
    S.favoritePerson = Object.values(S.mentionedPeople).sort((a, b) => b.count - a.count)[0] || null;
    S.topWords = Object.entries(S.wordFreq).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
    S.topEmojis = Object.entries(S.emojiFreq).sort((a, b) => b[1] - a[1]).slice(0, 8);
    S.busiestHour = S.hours.indexOf(Math.max(...S.hours));
    const posts = S.tweets + S.dmSent;
    S.lateShare = posts ? S.lateNight / posts : 0;
    S.monthlyList = Object.entries(S.monthly).sort((a, b) => a[0].localeCompare(b[0])).slice(-12);

    const days = [...S.days].sort((a, b) => a - b);
    let best = 0, run = 0, prev = null;
    for (const d of days) { run = prev !== null && d === prev + 1 ? run + 1 : 1; prev = d; if (run > best) best = run; }
    S.streak = best;
    return S;
  }

  function vibe(S) {
    if (S.lateShare > 0.15) return ['The Night Owl', 'Your best posts come after midnight.'];
    if (S.dmSent > S.tweets) return ['The Conversationalist', 'You talk more in DMs than in public.'];
    if (S.likes > S.tweets * 5) return ['The Silent Reader', 'You like far more than you post.'];
    return ['The Poster', 'You put your thoughts out there.'];
  }

  global.XStats = { compute, vibe };
})(window);
