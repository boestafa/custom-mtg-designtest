'use strict';
/* ================= PLAYERS: who is online, and challenging someone =================
   Works on every page. Who is online comes from the presence of the room: every page tells what it is doing (plTell), and the platform adds who that is (by), so
   nobody can pretend to be someone else. A challenge is an ordinary lobby with inv = { from, to, at, st }: the second seat is kept for one player.
   st: '' = not answered yet, 'later' = put aside, 'yes' = accepted, 'no' = declined; seen = the challenger has read the answer. During a game or a draft nothing
   comes on the screen by itself: then there is only a small seal (in a game) or a number at Players. */
const PL_DAYS = 3 * 864e5, PL = { open: false, who: null, bo: 3, sig: '', told: new Set(), rang: new Set(), sent: '' };
const plUids = () => Object.keys(S.accs || {}).filter(id => id !== S.uid && (S.accs[id] || {}).n), plNew = l => !!(l && l.inv && l.status === 'lobby' && !l.seats.b.tab && l.inv.st !== 'yes');
const plLate = l => Date.now() - (l.inv.at || 0) > PL_DAYS, plOpen = l => plNew(l) && l.inv.st !== 'no' && !plLate(l);
const plBetween = uid => Object.entries(S.lobbies || {}).find(([, l]) => plOpen(l) && [l.inv.from, l.inv.to].includes(S.uid) && [l.inv.from, l.inv.to].includes(uid));   // the challenge that is waiting between you and this player
function plHidden(l) { return plNew(l) && (!plOpen(l) || !S.uid || ![l.inv.from, l.inv.to].includes(S.uid)); }   // not for the list in Play
const plBusy = () => S.view === 'game' ? !G || G.status === 'play' : S.view === 'draft' && !!S.dr && S.dr.me >= 0 && !S.dr.g.over;

// ---- what others see of you
function plTell() {
  if (!S.room) return; const p = { g: S.view === 'game' && S.gid || '', tab: S.tab, name: S.name || '', at: S.view === 'draft' && !plBusy() ? (S.tafel ? 'draftroom' : 'draftlist') : S.view, hid: document.hidden ? 1 : 0 }, sig = JSON.stringify(p);
  if (sig === PL.sent) return; PL.sent = sig; S.room.presence(p).catch(() => { PL.sent = ''; });
}
function plSeen() {   // when you were last here; only your own account, and not more often than needed
  if (!S.acc || !S.db || Date.now() - Math.max(S.acc.seen || 0, PL.seen || 0) < 3e5) return; PL.seen = Date.now(); S.db.doc('accounts/' + S.uid).update({ seen: PL.seen }).catch(() => {});
}
const PL_RANK = p => (p.g ? 4 : p.at === 'draft' ? 3 : p.hid ? 1 : 2);
function plPeers() {   // { key: what that player is doing }, for everyone who is online except yourself; with more than one page open the busiest one counts
  const o = {}; for (const q of S.peers || []) {
    const p = q && q.presence; if (!p || q.isMe || p.tab === S.tab || q.by && q.by === S.uid) continue; const key = q.by && S.accs[q.by] ? q.by : p.name ? 'n:' + normName(p.name) : ''; if (!key || !S.uid && key === 'n:' + normName(S.name)) continue;
    if (!o[key] || PL_RANK(p) > PL_RANK(o[key])) o[key] = p;
  }
  return o;
}
function plDoing(uid, p) {   // [what you read, busy]
  const l = p.g && (S.lobbies || {})[p.g];
  if (p.g) { const s = l && ['a', 'b'].find(x => l.seats[x].uid ? l.seats[x].uid === uid : l.seats[x].tab === p.tab); return !s ? ['Watching a game', false] : l.solo ? ['Testing a deck alone', true] : [`Playing against ${playerName(l.seats[s === 'a' ? 'b' : 'a'])}`, true]; }
  if (p.at === 'draft') return ['Drafting', true]; if (p.hid) return ['Online, but looking at something else', false];
  return [{ decks: 'Building a deck', sealed: 'Building a sealed deck', draftroom: 'At a draft table' }[p.at] || 'Looking around', false];
}
function plAgo(ts) {
  if (!ts) return 'Offline'; const m = Math.round((Date.now() - ts) / 6e4), d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5);
  return 'Last here ' + (m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : !d ? `at ${new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : 'more than a month ago');
}
// How often two players won against each other. Old results have no uid; then the name counts.
function headToHead(p, q, res = Object.values(S.results || {})) {
  const is = (s, x) => (s.uid ? s.uid === x.uid : !!x.n && nameKey(s.name) === nameKey(x.n)), o = { w: 0, l: 0, d: 0 };
  for (const x of res) { if (!x || !x.seats) continue; const s = is(x.seats.a, p) && is(x.seats.b, q) ? 'a' : is(x.seats.b, p) && is(x.seats.a, q) ? 'b' : ''; if (s) o[!x.w ? 'd' : x.w === s ? 'w' : 'l']++; }
  return o;
}

// ---- a challenge
const plHow = l => `${+l.bo === 3 ? 'Best of three' : 'Best of one'}, with your own decks`;
async function plChallenge(uid) {
  if (!S.uid || needName() || !S.db || PL.busy) return; const q = S.accs[uid], had = plBetween(uid); if (!q || had) return plDraw(true);
  PL.busy = true; const id = S.db.collection('lobby').doc().id, t = Date.now(), none = { deck: '', deckName: '', ready: false };
  const l = { title: `${S.name} against ${q.n}`, created: t, status: 'lobby', bo: PL.bo, solo: false, host: S.tab, hostUid: S.uid, inv: { from: S.uid, to: uid, at: t, st: '' },
    seats: { a: { tab: S.tab, uid: S.uid, name: S.name, look: myLook(), ...none }, b: { tab: '', uid, name: q.n, look: q.look || {}, ...none } } };
  try { await S.db.doc('lobby/' + id).set(l); tellLobby(id); toast(plPeers()[uid] ? `${q.n} gets your challenge now.` : `${q.n} isn’t here now. Your challenge stays for three days.`); }
  catch (e) { toast('The challenge failed: ' + (e.message || e.code)); }
  PL.busy = false; plDraw(true);
}
async function plAnswer(id, st) {
  const l = S.lobbies[id]; if (!plOpen(l) || l.inv.to !== S.uid || st === 'yes' && needName()) return;
  try {
    await setLobby(id, { inv: { st }, ...(st === 'yes' ? { seats: { b: { tab: S.tab, uid: S.uid, name: S.name, look: myLook() } } } : {}) });
    if (st === 'yes') { PL.who = null; plShow(false); if (S.view !== 'game') go('play'); else toast('Accepted. You’ll find the game under Play when you leave this table.'); }
  } catch (e) { toast('That failed: ' + (e.message || e.code)); }
}
const plDrop = id => S.db.doc('lobby/' + id).delete().then(() => tellLobby(id)).catch(e => toast('That failed: ' + (e.message || e.code)));
function plRead(id, to) {   // the challenger has read the answer
  const l = S.lobbies[id]; if (!l) return; if (l.inv.st === 'no') return plDrop(id); setLobby(id, { inv: { seen: 1 } }).catch(() => {}); if (to) { plShow(false); go('play'); }
}
function plMail() {   // what is waiting for you, oldest first: [id, lobby, kind]
  if (!S.uid) return []; const o = [];
  for (const [id, l] of Object.entries(S.lobbies || {})) {
    if (!l || !l.inv || l.status !== 'lobby') continue; const { from, to, st, seen } = l.inv;
    if (to === S.uid && plOpen(l)) o.push([id, l, st === 'later' ? 'later' : 'new']);
    else if (from === S.uid && (st === 'yes' || st === 'no') && !seen && !pastOf(l).length) o.push([id, l, st]);
  }
  return o.sort((a, b) => a[1].inv.at - b[1].inv.at);
}
function plLobbies(all) {   // called for every change of the games
  for (const [id, l] of Object.entries(all)) {
    if (!l || !l.inv || !S.uid || ![l.inv.from, l.inv.to].includes(S.uid) || l.status !== 'lobby') continue;
    if (plNew(l) && plLate(l) && !PL.told.has(id)) { PL.told.add(id); plDrop(id); }
    else if (l.inv.st === 'yes' && l.inv.from === S.uid && !l.inv.seen && S.view === 'play' && !PL.told.has(id)) { PL.told.add(id); toast(`${playerName(l.seats.b)} accepted your challenge. Choose your deck.`); plRead(id); }
  }
  plDraw();
}
function plRing() {   // two soft knocks on a glass
  if (S.prefs.plstil) return;
  try {
    const c = PL.ac = PL.ac || new AudioContext(), at = c.currentTime + .02; if (c.state === 'suspended') c.resume().catch(() => {});
    [[660, 0], [880, .16]].forEach(([f, d]) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, at + d); g.gain.linearRampToValueAtTime(.12, at + d + .01); g.gain.exponentialRampToValueAtTime(.001, at + d + .5); o.connect(g).connect(c.destination); o.start(at + d); o.stop(at + d + .55); });
  } catch {}
}

// ---- the screen: a button at the top (on a phone a tab), the panel, the letter and the seal
const plSword = () => svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl('path', { d: 'M3 3l4 .5L16 12.500l1.500-1.500 1.500 1.500-2 2 4 4-2.500 2.500-4-4-2 2L11 17.500l1.500-1.500L3.500 7z' }));
const plNum = n => (n ? h('span', { class: 'bdg', 'aria-label': `${n} new`, text: n }) : null), plFace = (look, cls) => h('span', { class: 'pav ' + cls }, avThumb(look));
function plShow(open, who = null) {
  PL.open = open; PL.who = who; plDraw(true); if (open) { plSeen(); const b = $('#spl .x'); if (b && !PHONE.matches) b.focus({ preventScroll: true }); }
}
const plSmall = () => !S.prefs.plgroot;   // small unless the player chose otherwise
function plPref(k, v) { S.prefs[k] = v; store.set('mtgkit.prefs', JSON.stringify(S.prefs)); }
function plList() {   // [uid or name, name, look, line, class, game to watch]
  const on = plPeers(), l = [], game = p => p.g && (S.lobbies[p.g] || {}).status === 'play' ? p.g : '';
  for (const id of plUids()) { const p = on[id], q = S.accs[id], [t, busy] = p ? plDoing(id, p) : [plAgo(q.seen), false]; l.push({ id, n: q.n, look: q.look || {}, t, on: !!p, cls: !p ? 'off' : busy ? 'bz' : '', g: p && busy ? game(p) : '', seen: q.seen || 0 }); }
  for (const [k, p] of Object.entries(on)) if (k.startsWith('n:')) { const [t, busy] = plDoing('', p); l.push({ id: '', n: p.name, look: {}, t, on: true, cls: busy ? 'bz' : '', g: busy ? game(p) : '', seen: 0 }); }
  return l.sort((a, b) => b.on - a.on || (a.cls === 'bz') - (b.cls === 'bz') || (a.on ? 0 : b.seen - a.seen) || a.n.localeCompare(b.n));
}
function plRow(q, mail) {
  const m = q.id && mail.find(([, l]) => l.inv.from === q.id || l.inv.to === q.id), wait = q.id && !m && plBetween(q.id), t = m ? { yes: 'Accepted your challenge', no: 'Can’t play now' }[m[2]] || 'Challenges you' : wait ? 'You challenged them' : q.t;
  const main = [plFace(q.look, q.cls), h('span', { class: 'prn' }, h('b', {}, q.n, plNum(m ? 1 : 0)), h('small', { text: t }))];
  return h('div', { class: 'prw' }, q.id ? h('button', { class: 'prb', onclick: () => plShow(true, q.id) }, main) : h('div', { class: 'prb' }, main),
    q.g && q.g !== S.gid ? h('button', { onclick: () => plWatch(q.g) }, 'Watch') : q.id && S.uid && !wait ? h('button', { class: m || q.on ? 'pri' : '', onclick: () => plShow(true, q.id) }, m ? 'Answer' : 'Challenge') : null);
}
async function plWatch(g) { if (plBusy() && !(await confirmBox('Watch this game', 'You leave what you’re doing now. You can come back to it.', 'Watch'))) return; if (S.view === 'game') leaveGame(); plShow(false); openGame(g); }
function plCard(q, mail) {
  const rec = headToHead({ uid: S.uid, n: S.name }, { uid: q.id, n: q.n }), g = rec.w + rec.l + rec.d, m = mail.find(([, l]) => l.inv.from === q.id || l.inv.to === q.id), w = plBetween(q.id), me = S.uid && w && w[1].inv.from === S.uid;
  const seg = h('div', { class: 'sgm', role: 'group', 'aria-label': 'Length of the match' }, [[1, 'Best of one'], [3, 'Best of three']].map(([n, t]) => h('button', { class: PL.bo === n ? 'on' : '', 'aria-pressed': String(PL.bo === n), onclick: () => { PL.bo = n; plDraw(true); } }, t)));
  return h('div', { class: 'pcard' }, plFace(q.look, q.cls), h('div', {}, h('b', { text: q.n }), h('small', { text: q.on ? q.t : q.t === 'Offline' ? 'Offline' : 'Offline. ' + q.t }), h('small', { text: g ? `You against ${q.n}: won ${rec.w}, lost ${rec.l}${rec.d ? `, ${many(rec.d, 'draw')}` : ''}` : 'You haven’t played each other yet' })),
    h('div', { class: 'fm' }, !S.uid ? h('p', { text: 'You can only challenge someone when you’re signed in with an account.' })
      : m && (m[2] === 'yes' || m[2] === 'no') ? [h('p', { text: m[2] === 'yes' ? `${q.n} accepted your challenge.` : `${q.n} can’t play now.` }), h('button', { class: 'pri', onclick: () => plRead(m[0], m[2] === 'yes') }, m[2] === 'yes' ? 'Choose your deck' : 'OK')]
      : me ? [h('p', { text: `You challenged ${q.n}. ${plHow(w[1])}. ${w[1].inv.st === 'later' ? 'They’ll answer later.' : 'No answer yet.'}` }), h('button', { onclick: () => plDrop(w[0]) }, 'Withdraw')]
      : w ? [h('p', { text: `${q.n} challenges you. ${plHow(w[1])}.` }), h('button', { class: 'pri', onclick: () => plAnswer(w[0], 'yes') }, 'Accept'), h('button', { onclick: () => plAnswer(w[0], 'no') }, 'Decline')]
      : [h('p', { text: 'You both play your own deck. You choose it when the challenge is accepted.' }), seg, h('button', { class: 'pri', onclick: () => plChallenge(q.id) }, `Challenge ${q.n}`)],
      q.g && q.g !== S.gid ? h('button', { onclick: () => plWatch(q.g) }, 'Watch their game') : null));
}
function plPanel(list, mail) {
  const q = PL.who && list.find(x => x.id === PL.who), on = list.filter(x => x.on), off = list.filter(x => !x.on), hd = t => h('h3', { text: t }), tick = (on, t, set) => h('label', { class: 'plt' }, h('input', { type: 'checkbox', checked: on, onchange: e => set(e.target.checked) }), t);
  return [h('div', { class: 'hd' }, q ? h('button', { class: 'x', 'aria-label': 'Back to all players', onclick: () => plShow(true) }, '‹') : null, h('h2', { text: q ? q.n : 'Players' }), h('button', { class: 'x', 'aria-label': 'Close', onclick: () => plShow(false) }, '✕')),
    h('div', { class: 'pls' }, q ? plCard(q, mail) : [PHONE.matches && S.acc ? h('div', { class: 'prw' }, h('button', { class: 'prb', id: 'plik', onclick: () => go('me') }, avThumb(myLook()), h('span', { class: 'prn' }, h('b', { text: S.name }), h('small', { text: 'Your account, decks and results' })))) : null,   // on a phone there is no room for a tab of its own
      hd(`Online (${on.length})`), on.length ? on.map(x => plRow(x, mail)) : h('p', { class: 'mut', text: 'Nobody else is here right now. You can still challenge someone: it waits for them for three days.' }), off.length ? [hd('Offline'), off.map(x => plRow(x, mail))] : null,
      h('div', { class: 'plv' }, tick(!S.prefs.plstil, 'Sound when someone challenges you', on => { plPref('plstil', !on); plDraw(true); plRing(); }),
        tick(plSmall(), 'Make Players smaller', on => { plPref('plgroot', !on); plShow(false); toast(on ? (PHONE.matches ? 'Players is now a small tab at the side.' : 'Players is now a small button at the top.') : PHONE.matches ? 'Players is now a tab at the bottom.' : 'Players is now a wide button at the top.'); }))])];
}
function plLetter([id, l, kind]) {
  const to = kind === 'new', q = l.seats[to ? 'a' : 'b'], n = playerName(q), bt = (t, f, c = 'nee') => h('button', { class: c, onclick: f }, t);
  return h('div', { class: 'brief', id: 'brief', role: 'alertdialog', 'aria-label': 'Challenge' }, h('span', { class: 'zg' }, plSword()), avThumb((accOf(q.uid) || {}).look || q.look), h('div', {}, h('h3', { text: to ? `${n} challenges you` : kind === 'yes' ? `${n} accepts your challenge` : `${n} can’t play now` }), h('p', { text: to ? `${plHow(l)}. You choose your deck after you accept.` : kind === 'yes' ? 'Choose your deck; the game starts when you’re both ready.' : 'Your challenge is gone. You can send a new one later.' })),
    h('div', { class: 'bt' }, to ? [bt('Accept', () => plAnswer(id, 'yes'), 'ja'), bt('Later', () => plAnswer(id, 'later')), bt('Decline', () => plAnswer(id, 'no'))] : kind === 'yes' ? bt('Choose your deck', () => plRead(id, true), 'ja') : bt('OK', () => plRead(id))));
}
function plDraw(now) {   // everything at once, but only when something that you see has changed: otherwise a button could disappear under your finger
  if (!S.db || !BUNDLE.length || !document.body) return; const list = plList(), mail = plMail(), busy = plBusy(), n = mail.length, on = list.filter(q => q.on), small = plSmall(), letter = !busy && !(PL.open && (PHONE.matches || PL.who)) && mail.find(q => q[2] !== 'later') || null;
  if (!busy) for (const [id, , k] of mail) if (k === 'new' && !PL.rang.has(id)) { PL.rang.add(id); plRing(); }
  if (busy) for (const [id] of mail) PL.rang.add(id);
  const sig = JSON.stringify([list, mail.map(q => [q[0], q[2], q[1].bo]), busy, PL.open, PL.who, small, S.view === 'game', S.uid, PHONE.matches, letter && letter[0], Object.values(S.lobbies || {}).filter(plOpen).map(l => l.inv), PL.open && Object.keys(S.results || {}).length]);
  if (!now && sig === PL.sig) return; PL.sig = sig;
  const b = $('#plb'), tab = $('#pltab'), mini = $('#plmini'), box = $('#spl'), old = $('#brief'), seal = $('#zegel'), label = `Players: ${on.length} online${n ? `, ${n} new` : ''}`;
  b.classList.toggle('on', PL.open); b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(PL.open)); b.title = label;
  b.put(!small && on.length ? h('span', { class: 'st' }, on.slice(0, 3).map(q => avThumb(q.look))) : null, h('i', { class: on.length ? '' : 'uit' }), small ? String(on.length) : on.length ? `${on.length} online` : 'Players', plNum(n));
  tab.hidden = small; tab.put('Players', plNum(n)); mini.hidden = !small || S.view === 'game' || PL.open; mini.classList.toggle('nieuw', n > 0); mini.setAttribute('aria-label', label);
  tab.classList.toggle('on', PL.open); document.body.classList.toggle('plop', PL.open);
  box.hidden = !PL.open; if (PL.open) { const top = (box.querySelector('.pls') || {}).scrollTop || 0; box.put(...plPanel(list, mail)); box.querySelector('.pls').scrollTop = top; } else box.put();
  const key = letter ? letter.slice(0, 1) + letter[2] + letter[1].bo : ''; if (old && old._key !== key) old.remove(); if (letter && !(old && old._key === key)) { const e = plLetter(letter); e._key = key; document.body.append(e); }
  if (seal) { const was = seal.hidden; seal.hidden = !mail.some(q => q[2] !== 'later'); if (was && !seal.hidden) seal.classList.add('new'); }
}
function plSeal() { return h('button', { id: 'zegel', class: 'zg', hidden: true, title: 'There is news for you in Players', 'aria-label': 'News in Players', onclick: () => plShow(!PL.open) }, plSword()); }
function plMoved() {   // another tab, or to or from the table
  if (PL.open && (PHONE.matches || S.view === 'game')) { PL.open = false; PL.who = null; } plTell(); plDraw(true);
}
$('#plb').onclick = () => plShow(!PL.open); $('#pltab').onclick = () => (PL.open && !PL.who ? plShow(false) : plShow(true)); $('#plmini').onclick = () => plShow(true);
addEventListener('keydown', e => { if (e.key === 'Escape' && PL.open && !modalClose) plShow(false); });
document.addEventListener('visibilitychange', () => { plTell(); if (document.hidden) plSeen(); });
PHONE.addEventListener('change', () => plDraw(true));
setInterval(() => { plTell(); plSeen(); plDraw(); }, 4000); plTell(); plDraw();
