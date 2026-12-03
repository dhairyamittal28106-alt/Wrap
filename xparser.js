// X archive parser + archive-backed stats. Everything stays in the browser.
(function (global) {
  const DAY = 86400000;
  const RT = /^RT\s+@([\w]{1,15})/i;
  const STOP = new Set(('about after again all also and any are because been before being between both but can could did does doing down each few for from further had has have having here how into its itself just more most other our out over own same she should some such than that the their them then there these they this those through too under until very was were what when where which while who will with would your you youre https http www').split(' '));
  const SWEARS = /\b(fuck(?:ed|ing|s)?|shit(?:ty|ting|s)?|bitch(?:es)?|asshole|damn|hell|crap|wtf|stfu)\b/gi;
  const TOPICS = {
    Tech: /\b(tech|software|coding|developer|programming|computer|startup|app|gadget)\b/i,
    AI: /\b(ai|llm|chatgpt|openai|gpt|machine learning|artificial intelligence)\b/i,
    Sports: /\b(sport|football|cricket|nba|nfl|soccer|tennis|match|team)\b/i,
    Gaming: /\b(game|gaming|gamer|playstation|xbox|nintendo|steam)\b/i,
    Politics: /\b(politic|election|government|president|minister|vote|policy)\b/i,
    Music: /\b(music|song|album|concert|artist|spotify)\b/i,
    Movies: /\b(movie|film|series|show|cinema|actor|netflix)\b/i,
    Life: /\b(life|love|family|friend|work|school|college|food|travel)\b/i,
    Memes: /\b(meme|lol|lmao|😂|😭|💀|🤣)\b/i
  };
  const POS = new Set('good great love happy amazing awesome best funny win excited beautiful enjoy glad nice thanks'.split(' '));
  const NEG = new Set('bad hate sad awful worst angry tired boring broken stupid fail sucks'.split(' '));

  function parseYTD(text) {
    const i = text.indexOf('[');
    if (i < 0) return [];
    try { return JSON.parse(text.slice(i).trim().replace(/;\s*$/, '')); } catch (e) { return []; }
  }

  function collect(items) {
    const groups = {};
    for (const it of items) {
      const m = it.text.match(/window\.YTD\.(\w+)\.part\d+\s*=/);
      if (!m) continue;
      const group = groups[m[1]] = groups[m[1]] || [];
      // Do not spread a large archive part into push(): the engine limits args.
      for (const row of parseYTD(it.text)) group.push(row);
    }
    const account = (groups.account || [])[0]?.account || {};
    return { groups, accountId: account.accountId ? String(account.accountId) : null, username: account.username || null, account };
  }

  function postFrom(row) { return row && (row.tweet || row); }
  function localDay(date) { return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY); }
  function words(text) { return (text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).filter(w => w.length > 3 && !STOP.has(w)); }
  function top(obj, n = 5) { return Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n); }
  function longestRun(days) {
    let best = 0, run = 0, prev = null;
    for (const d of days) { run = prev !== null && d === prev + 1 ? run + 1 : 1; prev = d; best = Math.max(best, run); }
    return best;
  }
  function firstCreated(rows) {
    for (const row of rows || []) {
      const obj = row.account || row.profile || row;
      for (const [key, value] of Object.entries(obj || {})) {
        if (/created(at|_at)?$/i.test(key) && typeof value === 'string' && !isNaN(new Date(value))) return new Date(value);
      }
    }
    return null;
  }

  function compute(items) {
    const { groups, accountId, username, account } = collect(items);
    const posts = [];
    const S = {
      username, displayName: account.accountDisplayName || username, posts: 0, replies: 0, reposts: 0, quotes: 0,
      words: 0, wordFreq: {}, emojiFreq: {}, hashtags: {}, phrases: {}, hours: new Array(24).fill(0),
      monthly: {}, daily: {}, days: new Set(), lateNight: 0, languages: {}, profanity: 0, topics: {}, sentiment: { positive: 0, neutral: 0, negative: 0 },
      mentioned: {}, replied: {}, reposted: {}, likedByAccount: {}, convCounts: {},
      interactionsById: {}, identityById: {},
      dmSent: 0, dmReceived: 0, groupConvos: 0,
      likesGiven: (groups.like || []).length,
      followers: groups.follower ? groups.follower.length : null,
      following: groups.following ? groups.following.length : null,
      blocked: groups.block ? groups.block.length : null,
      muted: groups.mute ? groups.mute.length : null,
      engagementAvailable: false, receivedLikes: null, receivedReposts: null
    };

    for (const row of groups.tweets || []) {
      const t = postFrom(row);
      if (!t) continue;
      const text = t.full_text || t.text || '';
      const date = t.created_at ? new Date(t.created_at) : null;
      const validDate = date && !isNaN(date);
      const rt = !!(t.retweeted_status || t.is_retweet || RT.test(text));
      const reply = !!(t.in_reply_to_status_id || t.in_reply_to_screen_name || t.in_reply_to_user_id);
      const quote = !!(t.is_quote_status || t.quoted_status_id || t.quoted_status);
      const likeCount = t.favorite_count !== undefined && t.favorite_count !== null && Number.isFinite(Number(t.favorite_count)) ? Number(t.favorite_count) : null;
      const repostCount = t.retweet_count !== undefined && t.retweet_count !== null && Number.isFinite(Number(t.retweet_count)) ? Number(t.retweet_count) : null;
      if (likeCount !== null || repostCount !== null) S.engagementAvailable = true;
      const author = (text.match(RT) || [])[1] || (t.retweeted_status && t.retweeted_status.user && t.retweeted_status.user.screen_name) || null;
      const retweetedUser = t.retweeted_status && t.retweeted_status.user;
      const repostId = retweetedUser && String(retweetedUser.id_str || retweetedUser.id || '');
      if (rt && repostId) {
        S.interactionsById[repostId] = (S.interactionsById[repostId] || 0) + 1;
        S.identityById[repostId] = { username: retweetedUser.screen_name || author, name: retweetedUser.name || retweetedUser.screen_name || author };
      }
      const entry = { text, date: validDate ? date : null, year: validDate ? date.getFullYear() : null, rt, reply, quote, likeCount, repostCount, author, id: t.id_str || t.id };
      posts.push(entry);
      if (rt && author) S.reposted[author.toLowerCase()] = (S.reposted[author.toLowerCase()] || 0) + 1;
      if (!validDate) continue;

      S.days.add(localDay(date));
      S.daily[localDay(date)] = (S.daily[localDay(date)] || 0) + 1;
      S.hours[date.getHours()]++;
      if (date.getHours() < 5) S.lateNight++;
      const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      S.monthly[month] = (S.monthly[month] || 0) + 1;
      if (rt) continue;
      const lang = t.lang || (t.metadata && t.metadata.iso_language_code);
      if (lang && lang !== 'und') S.languages[lang] = (S.languages[lang] || 0) + 1;

      const tokenList = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
      S.words += tokenList.length;
      for (const w of words(text)) S.wordFreq[w] = (S.wordFreq[w] || 0) + 1;
      for (const e of text.match(/\p{Extended_Pictographic}/gu) || []) S.emojiFreq[e] = (S.emojiFreq[e] || 0) + 1;
      for (const h of text.match(/#[\p{L}\p{N}_]+/gu) || []) S.hashtags[h.toLowerCase()] = (S.hashtags[h.toLowerCase()] || 0) + 1;
      S.profanity += (text.match(SWEARS) || []).length;
      const sentimentWords = words(text);
      const pos = sentimentWords.filter(w => POS.has(w)).length, neg = sentimentWords.filter(w => NEG.has(w)).length;
      S.sentiment[pos > neg ? 'positive' : neg > pos ? 'negative' : 'neutral']++;
      for (const [topic, re] of Object.entries(TOPICS)) if (re.test(text)) S.topics[topic] = (S.topics[topic] || 0) + 1;
      const normalized = text.toLowerCase().replace(/https?:\/\/\S+|@\w+|#\w+/g, ' ').replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
      const tokens = normalized.split(' ').filter(Boolean);
      for (let i = 0; i + 2 < tokens.length; i++) {
        const phrase = tokens.slice(i, i + 3).join(' ');
        if (phrase.split(' ').some(w => STOP.has(w))) continue;
        S.phrases[phrase] = (S.phrases[phrase] || 0) + 1;
      }

      const users = (t.entities && t.entities.user_mentions) || [];
      for (const m of users) if (m.screen_name) {
        const k = m.screen_name.toLowerCase();
        const id = m.id_str || m.id;
        if (id) {
          const idKey = String(id);
          S.interactionsById[idKey] = (S.interactionsById[idKey] || 0) + 1;
          S.identityById[idKey] = { username: m.screen_name, name: m.name || m.screen_name };
        }
        if (!username || k !== username.toLowerCase()) {
          const p = S.mentioned[k] || (S.mentioned[k] = { username: m.screen_name, name: m.name || m.screen_name, id: id ? String(id) : null, count: 0 }); p.count++;
        }
      }
      if (t.in_reply_to_screen_name && (!username || t.in_reply_to_screen_name.toLowerCase() !== username.toLowerCase())) {
        const k = t.in_reply_to_screen_name.toLowerCase();
        const id = t.in_reply_to_user_id_str || t.in_reply_to_user_id;
        if (id) {
          const idKey = String(id);
          S.interactionsById[idKey] = (S.interactionsById[idKey] || 0) + 1;
          S.identityById[idKey] = { username: t.in_reply_to_screen_name, name: t.in_reply_to_screen_name };
        }
        const p = S.replied[k] || (S.replied[k] = { username: t.in_reply_to_screen_name, name: t.in_reply_to_screen_name, id: id ? String(id) : null, count: 0 }); p.count++;
      }
    }

    for (const row of groups.like || []) {
      const like = row.like || row;
      const likedUrl = like.expandedUrl || like.expanded_url || '';
      const likedAccount = like.user?.screen_name || like.author?.screen_name || like.screen_name || like.username || (likedUrl.match(/(?:twitter|x)\.com\/([^/]+)\/status\//i) || [])[1];
      if (likedAccount) {
        const key = likedAccount.toLowerCase();
        S.likedByAccount[key] = (S.likedByAccount[key] || 0) + 1;
      }
    }

    const conversations = [...(groups.direct_messages || []), ...(groups.direct_messages_group || [])];
    for (const row of conversations) {
      const conversation = row.dmConversation;
      if (!conversation) continue;
      const id = String(conversation.conversationId || '');
      S.convCounts[id] = S.convCounts[id] || 0;
      const participants = id.split('-');
      const peerId = participants.length === 2 && accountId && participants.includes(accountId)
        ? participants.find(participant => participant !== accountId) : null;
      for (const entry of conversation.messages || []) {
        const message = entry.messageCreate;
        if (!message) continue;
        S.convCounts[id]++;
        if (peerId) S.interactionsById[peerId] = (S.interactionsById[peerId] || 0) + 1;
        if (accountId !== null && String(message.senderId) === accountId) S.dmSent++;
        else S.dmReceived++;
      }
    }
    S.groupConvos = conversations.filter(row => row.dmConversation && (row.dmConversation.messages || []).length && !/^\d+-\d+$/.test(String(row.dmConversation.conversationId || ''))).length;

    S.posts = posts.length;
    S.replies = posts.filter(p => p.reply && !p.rt && !p.quote).length;
    S.reposts = posts.filter(p => p.rt).length;
    S.quotes = posts.filter(p => p.quote && !p.rt).length;
    S.datedPosts = posts.filter(p => p.date);
    S.year = S.datedPosts.reduce((latest, p) => Math.max(latest, p.year), 0) || null;
    S.annualPosts = S.year ? S.datedPosts.filter(p => p.year === S.year) : [];
    S.annualCount = S.annualPosts.length;
    S.annualReplies = S.annualPosts.filter(p => p.reply && !p.rt && !p.quote).length;
    S.annualReposts = S.annualPosts.filter(p => p.rt).length;
    S.annualQuotes = S.annualPosts.filter(p => p.quote && !p.rt).length;
    S.annualWords = S.annualPosts.reduce((n, p) => n + (p.text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).length, 0);
    S.annualDays = new Set(S.annualPosts.filter(p => p.date).map(p => localDay(p.date)));
    S.annualMonths = {};
    S.annualHours = new Array(24).fill(0);
    for (const p of S.annualPosts) {
      const m = `${p.year}-${String(p.date.getMonth() + 1).padStart(2, '0')}`;
      S.annualMonths[m] = (S.annualMonths[m] || 0) + 1;
      S.annualHours[p.date.getHours()]++;
    }
    S.busiestDay = Object.entries(S.daily).sort((a, b) => b[1] - a[1])[0] || null;
    S.annualBusiestDay = Object.entries(S.annualPosts.reduce((o, p) => { const d = localDay(p.date); o[d] = (o[d] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1])[0] || null;
    S.busiestMonth = top(S.annualMonths, 1)[0] || null;
    S.busiestHour = S.annualHours.indexOf(Math.max(...S.annualHours));
    S.streak = longestRun([...S.days].sort((a, b) => a - b));
    const sortedDays = [...S.days].sort((a, b) => a - b);
    S.longestGap = sortedDays.slice(1).reduce((best, d, i) => Math.max(best, d - sortedDays[i] - 1), 0);
    S.annualStreak = longestRun([...S.annualDays].sort((a, b) => a - b));
    S.annualMonthlyList = Object.entries(S.annualMonths).sort((a, b) => a[0].localeCompare(b[0]));
    S.topWords = top(S.wordFreq, 8);
    S.topEmojis = top(S.emojiFreq, 5);
    S.topHashtags = top(S.hashtags, 5);
    S.topPhrases = top(Object.fromEntries(Object.entries(S.phrases).filter(([, n]) => n > 1)), 5);
    S.topTopics = top(S.topics, 5);
    S.topLanguages = top(S.languages, 5);
    S.favoritePerson = top(Object.fromEntries(Object.entries(S.mentioned).map(([k, v]) => [k, v.count])), 1).length
      ? Object.values(S.mentioned).sort((a, b) => b.count - a.count)[0] : null;
    S.topMentioned = Object.values(S.mentioned).sort((a, b) => b.count - a.count).slice(0, 5);
    S.topReplied = Object.values(S.replied).sort((a, b) => b.count - a.count).slice(0, 5);
    S.topReposted = top(S.reposted, 5);
    S.topLikedAccounts = top(S.likedByAccount, 5);
    S.topConvos = top(S.convCounts, 5).map(([id, count]) => ({ label: 'Chat ' + id.slice(-6), count }));
    const ids = rows => new Set((rows || []).map(row => {
      const item = row.follower || row.following || row;
      return item.accountId ? String(item.accountId) : null;
    }).filter(Boolean));
    const followers = ids(groups.follower), following = ids(groups.following);
    const followingNames = {};
    for (const row of groups.following || []) {
      const item = row.following || row;
      if (!item.accountId) continue;
      const key = String(item.accountId);
      const linkName = String(item.userLink || item.user_link || '').match(/(?:twitter|x)\.com\/([^/?#]+)/i);
      followingNames[key] = { username: item.screenName || item.screen_name || (linkName && decodeURIComponent(linkName[1])) || null, name: item.name || null };
    }
    S.mutualCount = [...following].filter(id => followers.has(id)).length;
    S.favoriteMutual = [...following].filter(id => followers.has(id)).map(id => {
      const names = followingNames[id] || {}, interactionIdentity = S.identityById[id] || {};
      return { id, username: names.username || interactionIdentity.username || null,
        name: names.name || interactionIdentity.name || names.username || interactionIdentity.username || null,
        count: (S.interactionsById[id] || 0) + (S.likedByAccount[(names.username || interactionIdentity.username || '').toLowerCase()] || 0) };
    }).filter(person => person.username && person.count > 0).sort((a, b) => b.count - a.count)[0] || null;
    S.topInteracted = top(Object.fromEntries([...new Set([...Object.keys(S.mentioned), ...Object.keys(S.replied), ...Object.keys(S.reposted)])]
      .map(k => [k, ((S.mentioned[k] || {}).count || 0) + ((S.replied[k] || {}).count || 0) + (S.reposted[k] || 0)])), 5);

    const measuredLikes = posts.filter(p => p.likeCount !== null);
    const measuredRTs = posts.filter(p => p.repostCount !== null);
    if (measuredLikes.length) S.receivedLikes = measuredLikes.reduce((n, p) => n + p.likeCount, 0);
    if (measuredRTs.length) S.receivedReposts = measuredRTs.reduce((n, p) => n + p.repostCount, 0);
    const scored = posts.filter(p => p.likeCount !== null || p.repostCount !== null)
      .map(p => ({ ...p, score: (p.likeCount || 0) + (p.repostCount || 0) }));
    const engagementByMonth = {};
    for (const post of scored) if (post.date) {
      const month = `${post.date.getFullYear()}-${String(post.date.getMonth() + 1).padStart(2, '0')}`;
      engagementByMonth[month] = (engagementByMonth[month] || 0) + post.score;
    }
    S.bestEngagementMonth = top(engagementByMonth, 1)[0] || null;
    S.topPosts = scored.slice().sort((a, b) => b.score - a.score).slice(0, 5);
    S.mostLiked = measuredLikes.slice().sort((a, b) => b.likeCount - a.likeCount)[0] || null;
    S.mostReposted = measuredRTs.slice().sort((a, b) => b.repostCount - a.repostCount)[0] || null;
    S.underrated = scored.filter(p => p.score > 0).sort((a, b) => a.score - b.score)[0] || null;
    S.mainMonth = S.busiestMonth || null;
    S.oldestPost = S.datedPosts.slice().sort((a, b) => a.date - b.date)[0] || null;
    S.longest = posts.slice().sort((a, b) => b.text.length - a.text.length)[0] || null;
    S.annualLongest = S.annualPosts.filter(p => !p.rt).slice().sort((a, b) => b.text.length - a.text.length)[0] || null;
    S.accountCreated = firstCreated(groups.account) || firstCreated(groups.profile);
    const latestArchivePost = S.datedPosts.reduce((latest, p) => !latest || p.date > latest ? p.date : latest, null);
    S.accountAgeDays = S.accountCreated && latestArchivePost ? Math.floor((latestArchivePost - S.accountCreated) / DAY) : null;
    S.likesToPosts = S.posts ? S.likesGiven / S.posts : null;
    S.replyPercent = S.annualCount ? S.annualReplies / S.annualCount : 0;
    S.lateShare = S.annualCount ? S.annualPosts.filter(p => p.date.getHours() < 5).length / S.annualCount : 0;
    const firstAnnualDay = S.annualDays.size ? Math.min(...S.annualDays) : null;
    const lastAnnualDay = S.annualDays.size ? Math.max(...S.annualDays) : null;
    S.annualWindowDays = firstAnnualDay !== null ? lastAnnualDay - firstAnnualDay + 1 : 0;
    S.touchGrass = S.annualWindowDays ? Math.round((1 - S.annualDays.size / S.annualWindowDays) * 100) : null;
    S.followRatio = S.followers !== null && S.following ? S.followers / S.following : null;
    S.sentimentTotal = Object.values(S.sentiment).reduce((a, b) => a + b, 0);
    return S;
  }

  function vibe(S) {
    if (S.lateShare > .2) return ['The Midnight Menace', 'Sleep sent a follow request. You left it pending.'];
    if (S.replyPercent > .55) return ['The Keyboard Warrior', 'The reply button is basically your home screen.'];
    if (S.posts < 20 && S.likesToPosts > 8) return ['The Silent Observer', 'You watched the timeline like a prestige drama.'];
    if (S.topTopics[0] && S.topTopics[0][0] === 'AI') return ['The AI Evangelist', 'Every road somehow led back to a model.'];
    if (S.topTopics[0] && S.topTopics[0][0] === 'Tech') return ['The Tech Prophet', 'Your group chat has heard the word “stack” enough.'];
    if (S.topTopics[0] && S.topTopics[0][0] === 'Memes' && S.topEmojis.some(([e]) => /😂|🤣/.test(e))) return ['The Digital Comedian', 'You supplied the timeline’s laugh track.'];
    if (S.topTopics[0] && S.topTopics[0][0] === 'Memes') return ['The Meme Dealer', 'Timeline morale officer. Unpaid, obviously.'];
    if (S.annualCount > 1000) return ['The Professional Yapper', 'You made the timeline a full-time workplace.'];
    if (S.topReplied[0] && S.topReplied[0].count > 10) return ['The Reply Guy', `@${S.topReplied[0].username} has heard from you. A lot.`];
    if (S.topPosts[0] && S.topPosts[0].score > 100) return ['The Main Character', 'The algorithm gave you a little spotlight.'];
    if (S.annualCount > 250) return ['The Chaotic Intellectual', 'Strong opinions, curious tabs, open timeline.'];
    return ['The Chaos Merchant', 'A little posting, a little lurking, plot unresolved.'];
  }

  function roast(S) {
    if (S.annualCount > 1000) return `You posted ${S.annualCount.toLocaleString()} times. The timeline has your forwarding address.`;
    if (S.lateShare > .2) return `${Math.round(S.lateShare * 100)}% of your posts landed between midnight and 5 AM. Your circadian rhythm filed a complaint.`;
    if (S.replyPercent > .5) return `${Math.round(S.replyPercent * 100)}% replies. You saw a thought and chose direct engagement.`;
    return `${S.annualCount.toLocaleString()} posts in ${S.year}. You kept the algorithm employed.`;
  }

  global.XStats = { compute, vibe, roast };
})(window);
