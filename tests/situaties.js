// De situaties die tests/playtest.js naspeelt. f = de speler die aan de beurt is (F), o = de tegenstander (O).
'use strict';
module.exports = test => {
  const tokens = (n, side) => `Object.values(G.cards).filter(c => c && c.tok && card(c.k).n === '${n}' && c.z === 'bf'${side ? ` && c.c === '${side}'` : ''}).length`;

  test('creature casten: over de stack, betaald en met summoning sickness', async t => {
    await t.setup({ ...t.lands(3, 'Forest'), beer: ['Cabbage Bear', 'F', { z: 'hand' }] });
    await t.do(() => { playCard('beer'); });
    await t.is('eerst op de stack', t.zone('beer'), 'stack');   // the opponent can't respond, so it resolves by itself
    await t.is('op het battlefield', t.zone('beer'), 'bf');
    await t.is('lands getapt', "zoneOf(G.cards.beer.c, 'land').filter(([, c]) => c.t).length", 3);
    await t.is('summoning sickness', 'isSick(G.cards.beer)', true);
  });

  test('land spelen: één per beurt', async t => {
    await t.setup({ een: ['Forest', 'F', { z: 'hand' }], twee: ['Forest', 'F', { z: 'hand' }] });
    await t.do(() => { playCard('een'); });
    await t.is('eerste land', t.zone('een'), 'land');
    await t.do(() => { playCard('twee'); });
    await t.is('waarschuwing bij het tweede land', "!!modalClose", true, t.f);
    await t.do(() => { modalClose(); });
    await t.is('tweede land blijft in de hand', t.zone('twee'), 'hand');
  });

  test('enters-effect: leven en token', async t => {
    await t.setup({ ...t.lands(3, 'Plains'), cook: ['Crumb Recruit', 'F', { z: 'hand' }], squad: ['Toast Squad', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('cook', 'bf', { ok: true }));
    await t.is('2 leven erbij', t.life('F'), 22);
    await t.do(() => moveCard('squad', 'bf', { ok: true }));
    await t.is('Crumb token', tokens('Crumb', t.F), 1);
  });

  test('enters-effect met een doelwit: alleen geldige keuzes, tot één mag ook niets', async t => {
    await t.setup({ mijn: ['Cabbage Bear', 'F'], zijn: ['Cabbage Bear', 'O'], mentor: ['Testmentor', 'F', { z: 'hand' }], mentor2: ['Testmentor', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('mentor', 'bf', { ok: true }));
    await t.is('eigen creatures als keuze', 'S.pick ? [...S.pick.ids].sort().join() : null', 'mentor,mijn', t.f);
    await t.click('mijn');
    await t.is('counter erop', '(G.cards.mijn.cnt || {})["+1/+1"]', 1);
    await t.is('power en toughness', 'JSON.stringify([ptOf(G.cards.mijn).p, ptOf(G.cards.mijn).t])', '[4,4]');
    await t.do(() => moveCard('mentor2', 'bf', { ok: true }));
    await t.is('keuze open', '!!S.pick', true, t.f);
    await t.button('No target');
    await t.is('geen trigger meer', 'trigs().length', 0);
  });

  test('equip: naar het gekozen creature, power telt mee', async t => {
    await t.setup({ ...t.lands(1), lepel: ['Shared Spatula', 'F'], een: ['Cabbage Bear', 'F'], twee: ['Grill Goblin', 'F'] });
    await t.do(() => { activate('lepel', abilitiesOf(G.cards.lepel).find(a => a.name === 'Equip')); });
    await t.is('keuze', '!!S.pick', true, t.f);
    await t.click('twee');
    await t.is('vastgemaakt', 'G.cards.lepel.att', 'twee');
    await t.is('3/3', 'ptOf(G.cards.twee).p + "/" + ptOf(G.cards.twee).t', '3/3');
  });

  test('cycling: kaart weg, één kaart getrokken', async t => {
    await t.setup({ ...t.lands(2, 'Island'), kring: ['Testkringloop', 'F', { z: 'hand' }] });
    await t.do(() => { activate('kring', abilitiesOf(G.cards.kring)[0]); });
    await t.is('in de graveyard', t.zone('kring'), 'gy');
    await t.is('één kaart in de hand', `zoneOf('${t.F}', 'hand').length`, 1);
  });

  test('gevecht: blokken, schade en dode creatures', async t => {
    await t.setup({ groot: ['Prize Pumpkin', 'F'], klein: ['Cabbage Bear', 'F'], muur: ['Beanstalk Climber', 'O'] });
    await t.do(() => upd({ turn: { ph: PHIDX.attack, ack: { a: false, b: false }, pr: G.turn.active, step: G.turn.step + 1 } }));
    await t.do(async () => { await toggleAttack('groot'); await toggleAttack('klein'); });
    await t.is('twee aanvallers', 'Object.values(G.cards).filter(c => c && c.atk).length', 2);
    await t.pass(t.f);
    await t.phase('block');
    await t.do(async () => { await toggleBlock('muur', null, 'groot'); }, null, t.o);
    await t.is('blokt', '!!G.cards.muur.blk', true, t.f);
    await t.pass(t.o); await t.pass(t.f);
    await t.is('leven: 3 van de beer en 2 van trample', t.life('O'), 15);
    await t.is('blokker dood', t.zone('muur'), 'gy');
    await t.is('aanvaller leeft', t.zone('groot'), 'bf');
  });

  test('gegevens die te laat binnenkomen zetten de tafel niet terug', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'O', { t: true }] });
    const n = await t.o.evaluate(() => {
      window.BAN = []; window.OUD = clone(G); const b = $('#tbanner'), put = b.put;
      b.put = (...a) => { put.apply(b, a); window.BAN.push(b.textContent); }; return G.turn.n;
    });
    await t.do(() => passTurn()); await t.do(() => passTurn(), null, t.o);
    await t.is('nieuwe beurt', '[G.turn.n, G.cards.beer.t]', [n + 1, false]);
    await t.do(() => { onGameData(window.OUD); onGameData(window.OUD); }, null, t.o);   // read before the turn changed, but it arrives after it
    await t.is('blijft in de nieuwe beurt', '[G.turn.n, G.cards.beer.t]', [n + 1, false]);
    // a slow connection: while my own change is being saved, something of the other player comes in
    await t.o.evaluate(() => { const db = S.db; window.DB = db; S.db = { ...db, doc: p => { const r = db.doc(p); const wait = i => new Promise(k => setTimeout(k, window.TRAAG[i])); return { ...r, update: async d => { await wait(0); return r.update(d); }, get: async () => { const s = await r.get(); await wait(1); return s; } }; } }; window.TRAAG = [700, 0]; });
    try {
      await t.do(([F, O]) => { upd({ life: { [F]: 13 } }); window.ZAG = []; const r = renderGame; window.RG = r; renderGame = () => { r(); window.ZAG.push(G.life[F] + ' ' + G.life[O]); }; }, [t.F, t.O], t.o);
      await t.do(O => { upd({ life: { [O]: 17 } }); }, t.O);
      await t.is('beide wijzigingen', `[${t.life('F')}, ${t.life('O')}]`, [13, 17]);
      await t.is('ook bij de ander', `[${t.life('F')}, ${t.life('O')}]`, [13, 17], t.f);
      await t.is('mijn wijziging viel niet weg', "[...new Set(ZAG)].filter(x => !x.startsWith('13')).join()", '');
      await t.do(F => { window.TRAAG = [0, 500]; window.ZAG = []; pull(); upd({ life: { [F]: 12 } }); return new Promise(k => setTimeout(k, 1300)); }, t.F, t.o);   // read, changed, and only then the answer
      await t.is('ook niet door een oud antwoord', '[...new Set(ZAG)].join()', '12 17');
    } finally { await t.o.evaluate(() => { S.db = window.DB; if (window.RG) renderGame = window.RG; }); }
    await t.is('één melding over de nieuwe beurt', 'BAN.length', 1);
    [t.f, t.o, t.F, t.O] = [t.o, t.f, t.O, t.F];   // the other player is active now
    await t.do(() => upd({ pass: { a: 0, b: 0 } }));
  });

  test('blokken tellen mee, ook als het abonnement van de aanvaller achterloopt', async t => {
    await t.setup({ een: ['Cabbage Bear', 'F', { atk: true, t: true }], twee: ['Cabbage Bear', 'F', { atk: true, t: true }], blok: ['Cabbage Bear', 'O'] }, { turn: { ph: 6 } });
    await t.is('blockers', 'PH[G.turn.ph].id', 'block');
    // the subscription of the attacker still has the game from before the block, with only this tab's own change on top
    await t.do(() => { window.OUD = clone(G); });
    await t.do(() => { upd({ cards: { blok: { blk: 'een' } } }); }, null, t.o);
    await t.is('de aanvaller ziet het blok', 'G.cards.blok.blk', 'een', t.f);
    await t.do(() => {
      const u = upd; upd = p => { u(p); if (p.turn && p.turn.ph != null) { upd = u; onGameData(dmerge(clone(window.OUD), clone({ turn: p.turn, rv: p.rv }))); } };
      u({ turn: { ack: { a: true, b: true } } }); automation();
    });
    await t.is('alleen de ongeblokte doet schade', t.life('O'), 17);
    await t.is('gevecht', '[G.cards.een.z, G.cards.blok.z].join()', 'gy,gy');
  });

  test('beurt: de volgende speler untapt en trekt', async t => {
    await t.setup({ ...t.lands(1, 'Forest', 'O'), beer: ['Cabbage Bear', 'O', { t: true }] });
    const n = await t.o.evaluate(() => G.turn.n);
    await t.do(() => passTurn()); await t.do(() => passTurn(), null, t.o);
    await t.is('volgende beurt', 'G.turn.n', n + 1);
    await t.is('untapt', 'G.cards.beer.t', false);
    await t.is('kaart getrokken', `zoneOf('${t.O}', 'hand').length`, 1);
    [t.f, t.o, t.F, t.O] = [t.o, t.f, t.O, t.F];   // the other player is active now
    await t.do(() => upd({ pass: { a: 0, b: 0 } }));
  });

  test('tappen voor een ability kan alleen met de manabetaling erbij', async t => {
    await t.setup({ ...t.lands(2), chef: ['Testkok', 'F'], keuken: ['Community Kitchen', 'F', { z: 'land' }], munt: ['Treasure', 'F', { tok: true }] });
    await t.click('chef');
    await t.f.locator('#menu').getByText('Draw a card').click();
    await t.is('chef getapt', 'G.cards.chef.t', true);
    await t.is('mana betaald', "['lFM0', 'lFM1', 'keuken'].filter(i => G.cards[i].t).length", 2);
    await t.setup({ chef: ['Testkok', 'F'], keuken: ['Community Kitchen', 'F', { z: 'land' }], munt: ['Treasure', 'F', { tok: true }] });
    await t.click('chef');
    await t.f.getByText('Only tap').click();
    await t.is('waarschuwing', "/activate its ability and pay the costs/.test($('#modal').textContent)", true, t.f);
    await t.do(() => { modalClose(); });
    await t.is('chef niet getapt', 'G.cards.chef.t', false);
    await t.click('munt');
    await t.f.locator('#menu').getByText('one mana of any color').click();
    await t.button('green');
    await t.is('Treasure weg, groene mana in de pool', `!G.cards.munt && G.pool.${t.F}.G`, 1);
  });

  test('dezelfde lands liggen naast elkaar', async t => {
    await t.setup({ a1: ['Forest', 'F', { z: 'land' }], a2: ['Community Kitchen', 'F', { z: 'land' }], a3: ['Island', 'F', { z: 'land' }], a4: ['Forest', 'F', { z: 'land' }], a5: ['Community Kitchen', 'F', { z: 'land' }], a6: ['Island', 'F', { z: 'land' }] });
    await t.is('volgorde', "[...document.querySelectorAll('[data-zone=\"me:land\"] .gc')].map(e => e.dataset.cid).join()", 'a3,a6,a1,a4,a2,a5', t.f);
  });

  test('rechtermuisknop toont de eigenaar', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F', { c: t.O }] });
    await t.f.locator('.gc[data-cid="beer"]').click({ button: 'right', force: true });
    const n = await t.f.evaluate(([a, b]) => [nm(a), nm(b)], [t.F, t.O]);
    await t.is('eigenaar in het menu', "$('#menu .own').textContent", `owner: ${n[0]}, now controlled by ${n[1]}`, t.f);
  });

  test('ongedaan maken: terug naar de stand ervoor', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F'] });
    await t.do(() => { HIST.length = 0; moveCard('beer', 'gy', { ok: true }); });
    await t.is('in de graveyard', t.zone('beer'), 'gy');
    await t.do(() => { undo(); });
    await t.is('terug', t.zone('beer'), 'bf');
  });

  test('counters naar keuze, en ongedaan maken tot vóór de cast', async t => {
    await t.setup({ ...t.lands(4, 'Forest'), beer: ['Cabbage Bear', 'F'], mix: ['Testmengsel', 'F', { z: 'hand' }], doel: ['Prize Pumpkin', 'O'] });
    const klik = n => t.f.locator('#modal button', { hasText: n }).first().click();
    await t.do(() => { HIST.length = 0; playCard('mix'); });
    await t.f.locator('#modal input').fill('2'); await klik('OK');
    await t.is('kiest een doelwit', "!!S.pick", true, t.f); await t.click('beer');
    await t.is('mag nog een doelwit om mee te vechten', "!!S.pick && S.pick.skip", 'No target', t.f); await t.button('No target');
    await t.is('eerste counter', "$('#modal h2').textContent", 'Testmengsel: counter 1 of 2', t.f); await klik('trample');
    await t.is('tweede counter', "$('#modal h2').textContent", 'Testmengsel: counter 2 of 2', t.f); await klik('+1/+1');
    await t.is('gekozen counters', "[G.cards.beer.cnt.trample, G.cards.beer.cnt['+1/+1'], G.cards.mix.z]", [1, 1, 'gy']);
    await t.is('kaart getrokken', `zoneOf('${t.F}', 'hand').length`, 1);
    await t.do(() => { undo(); });
    await t.is('terug bij de keuze', "modalClose && $('#modal h2').textContent", 'Testmengsel: counter 1 of 2', t.f);
    await t.is('nog geen counter', "!!(G.cards.beer.cnt || {}).trample", false);
    await klik('Undo');
    await t.is('terug in de hand, landen ongetapt', `[G.cards.mix.z, zoneOf('${t.F}', 'land').filter(([, c]) => c.t).length]`, ['hand', 0]);
    await t.is('geen vraag meer open', '!!modalClose', false, t.f);
  });

  test('ongedaan maken blijft niet hangen op wat vanzelf gaat', async t => {
    await t.setup({ ...t.lands(3, 'Plains'), cook: ['Crumb Recruit', 'F', { z: 'hand' }] });
    await t.do(() => { HIST.length = 0; playCard('cook'); });
    await t.is('2 leven erbij', t.life('F'), 22);
    await t.do(() => { undo(); });
    await t.is('één keer is genoeg', `[G.cards.cook.z, ${t.life('F')}]`, ['hand', 20]);
  });

  test('niets meer te doen: je beurt past vanzelf, en dat kun je tegenhouden', async t => {
    const knop = "[$('#okbtn').textContent, $('#passbtn').textContent]";
    await t.setup({ land: ['Forest', 'F', { z: 'hand' }], beer: ['Cabbage Bear', 'F', { z: 'hand' }], muur: ['Prize Pumpkin', 'F', { t: true }] }, { turn: { n: 5, active: t.F, ph: 3, ack: { a: false, b: false }, pr: t.F, step: 500 }, lp: { a: 0, b: 0 } });
    await t.do(() => { S.idleWait = 900; automation(); });
    await new Promise(r => setTimeout(r, 1300)); await t.is('een land in de hand: wachten', '[G.turn.n, G.turn.ph]', [5, 3]);
    await t.do(() => { playCard('land'); });
    await t.is('aankondiging', knop, ['Turn is ending…', 'Hold on'], t.f);
    await t.button('Hold on'); await new Promise(r => setTimeout(r, 1300));
    await t.is('tegengehouden', `[G.turn.n, ${knop}].flat()`, [5, 'To main 2', 'Pass turn'], t.f);
    await t.do(() => { S.idleNo = null; automation(); });
    await t.is('vanzelf naar de volgende beurt', '[G.turn.n, PH[G.turn.ph].id]', [6, 'main1']);
    await t.do(() => { S.idleWait = 1e9; });
    await t.setup({}); await t.is('kan niets', `canRespond('${t.F}', G.turn.n, true)`, false, t.f);
    for (const [wat, kaarten, kan] of [['sorcery met mana', { ...t.lands(3, 'Plains'), x: ['Bread Basket', 'F', { z: 'hand' }] }, true], ['te weinig mana', { ...t.lands(1, 'Plains'), x: ['Bread Basket', 'F', { z: 'hand' }] }, false],
      ['met een Treasure erbij', { ...t.lands(2, 'Plains'), m: ['Treasure', 'F', { tok: true }], x: ['Bread Basket', 'F', { z: 'hand' }] }, true], ['ability', { ...t.lands(2), chef: ['Testkok', 'F'] }, true],
      ['equip zonder creature', { ...t.lands(2), x: ['Golden Whisk', 'F'] }, false], ['equip met creature', { ...t.lands(2), x: ['Golden Whisk', 'F'], b: ['Cabbage Bear', 'F', { t: true }] }, true], ['cycling', { ...t.lands(2), x: ['Testkringloop', 'F', { z: 'hand' }] }, true]]) {
      await t.setup(kaarten); await t.is(wat, `canRespond('${t.F}', G.turn.n, true)`, kan, t.f);
    }
  });

  test('Saga: hoofdstuk voor hoofdstuk, en daarna geofferd', async t => {
    await t.setup({ ...t.lands(2, 'Plains'), sage: ['Testsage', 'F', { z: 'hand' }], doel: ['Cabbage Bear', 'O'] });
    await t.do(() => { playCard('sage'); });
    await t.is('eerste hoofdstuk vraagt een doelwit', '!!S.pick && G.cards.sage.cnt.lore', 1, t.f); await t.click('doel');
    await t.is('in exile', '[G.cards.doel.z, G.cards.sage.z]', ['ex', 'bf']);
    const beurt = () => t.do(F => { upd({ turn: { active: F, ph: PHIDX.upkeep, step: G.turn.step + 1, ack: { a: true, b: true } } }); automation(); }, t.F);
    await beurt();
    await t.is('tweede hoofdstuk', `[G.cards.sage.cnt.lore, G.cards.sage.z, ${t.life('F')}, G.cards.doel.z]`, [2, 'bf', 22, 'ex']);
    await beurt();
    await t.is('derde hoofdstuk, daarna weg', `[G.cards.sage.z, (G.lp || {}).${t.F}]`, ['gy', -1]);
    await t.is('en het creature is terug', t.zone('doel'), 'bf');
    await t.setup({ s2: ['Testsage', 'F'] }); await t.do(() => { counter('s2', 'lore', 1); });
    await t.is('zelf een lore counter erop: ook het hoofdstuk', "[G.cards.s2.cnt.lore, Object.values(G.log).some(e => e && /trigger of Testsage: I —/.test(e.m))]", [1, true]);
  });

  test('een token die doodgaat, verdwijnt en komt niet in de graveyard', async t => {
    await t.setup({ blok: ['Prize Pumpkin', 'O'] });
    await t.do(F => makeTokens([...LIB.values()].find(c => c.n === 'Goblin').k, 4, F), t.F);
    await t.is('vier tokens', tokens('Goblin', t.F), 4);
    const ids = await t.o.evaluate(() => Object.entries(G.cards).filter(([, c]) => c && c.tok).map(([id]) => id));
    await t.do(id => moveCard(id, 'gy', { ok: true }), ids[0]);
    await t.do(id => moveCard(id, 'ex', { ok: true }), ids[1]);
    await t.do(id => upd({ cards: { [id]: { dmg: 1 } } }), ids[2]);
    await t.do(() => automation());
    await t.is('token met dodelijke schade is weg', `!!G.cards['${ids[2]}']`, false);
    await t.do(id => upd({ cards: { [id]: { atk: true, et: -3 }, blok: { blk: id } }, turn: { ph: PHIDX.block, ack: { a: false, b: false }, pr: G.turn.active, step: G.turn.step + 1 } }), ids[3]);
    await t.pass(t.f); await t.pass(t.o);
    await t.is('alle tokens weg', tokens('Goblin'), 0);
    await t.is('niets in graveyard of exile', `[...zoneOf('${t.F}', 'gy'), ...zoneOf('${t.F}', 'ex')].length`, 0);
  });

  test('token verwijderen', async t => {
    await t.setup({});
    await t.do(F => makeTokens([...LIB.values()].find(c => c.n === 'Goblin').k, 1, F), t.F);
    await t.is('token ligt er', tokens('Goblin', t.F), 1);
    await t.do(() => removeToken(Object.entries(G.cards).find(([, c]) => c && c.tok)[0]));
    await t.is('token weg', tokens('Goblin'), 0);
  });

  const volgorde = async (t, n, page = t.f) => { await page.waitForFunction(() => modalClose && document.querySelector('#modal .optl')); await page.evaluate(n => { document.querySelectorAll('#modal .optl button')[n - 1].click(); }, n); };   // which trigger happens first
  const cast = (t, id, page) => t.do(id => { castFlow(id, 'stack'); }, id, page || t.f);
  const picks = "S.pick ? [...S.pick.ids].sort().join() : null";

  test('spreuk met een doelwit: kiezen, uitvoeren en naar de graveyard', async t => {
    await t.setup({ ...t.lands(2), mijn: ['Cabbage Bear', 'F'], zijn: ['Prize Pumpkin', 'O'], schild: ['Testschild', 'O'], vuur: ['Flambé', 'F', { z: 'hand' }] });
    await cast(t, 'vuur');
    await t.is('creatures en spelers, geen hexproof', picks, 'mijn,p:a,p:b,zijn', t.f);
    await t.click('zijn');
    await t.is('op de stack met doelwit', 'G.cards.vuur.z + G.cards.vuur.tg[0].ids', 'stackzijn');
    await t.is('zichtbaar voor de ander', "$('#stackbox .stg').textContent", 'target: Prize Pumpkin');
    await t.is('pijl naar het doelwit', "document.querySelectorAll('#blines .tgt').length", 1);
    await t.is('schade', 'G.cards.zijn.dmg', 3);
    await t.is('in de graveyard', t.zone('vuur'), 'gy');
  });

  test('een speler als doelwit', async t => {
    await t.setup({ ...t.lands(3), vuur: ['Teststroom', 'F', { z: 'hand' }] });
    await cast(t, 'vuur');
    await t.f.locator('#modal input').fill('2'); await t.f.locator('#modal').getByRole('button', { name: 'OK' }).click();
    await t.is('keuze', '!!S.pick', true, t.f);
    await t.f.locator('.board > .pbar.opp .who').click();
    await t.is('2 schade', t.life('O'), 18);
  });

  test('een instant komt nooit op het battlefield, ook niet door slepen', async t => {
    await t.setup({ ...t.lands(4, 'Island'), boek: ['Cookbook Study', 'F', { z: 'hand' }] });
    await t.do(() => { moveCard('boek', 'bf', { ok: true }); });
    await t.is('op de stack', t.zone('boek'), 'stack');
    await t.is('twee kaarten getrokken', `zoneOf('${t.F}', 'hand').length`, 2);
    await t.is('in de graveyard', t.zone('boek'), 'gy');
  });

  test('reacties stapelen: de laatste resolvet eerst, en een counter werkt', async t => {
    await t.setup({ ...t.lands(4, 'Forest'), ...t.lands(6, 'Island', 'O'), beer: ['Cabbage Bear', 'F', { z: 'hand' }], nee: ['Not on the Menu', 'O', { z: 'hand' }], terug: ['Return to Sender', 'O', { z: 'hand' }], eigen: ['Grill Goblin', 'O'] });
    await cast(t, 'beer');
    await t.is('ander mag reageren', "prioOf(G.turn) === S.persp", true);
    await cast(t, 'terug', t.o); await t.is('keuze', picks, 'eigen'); await t.click('eigen', t.o);
    await t.is('twee op de stapel', "[...document.querySelectorAll('#stackbox .sitem')].map(e => e.dataset.cid + e.querySelector('.snr').textContent).join()", 'beer2,terug1');
    await t.is('eigen creature terug in de hand', t.zone('eigen'), 'hand');
    await t.is('beer wacht nog', t.zone('beer'), 'stack');
    await t.pass(t.f); await t.is('ander weer aan zet', "prioOf(G.turn) === S.persp", true);
    await cast(t, 'nee', t.o); await t.is('alleen spells als doelwit', picks, 'beer');
    await t.o.locator('#stackbox .sitem[data-cid="beer"]').click();
    await t.is('beer gecounterd', t.zone('beer'), 'gy');
    await t.is('counter ook weg', t.zone('nee'), 'gy');
    await t.is('stack leeg', 'stackCards().length', 0);
  });

  test('doelwit verdwenen: de spreuk doet niets', async t => {
    await t.setup({ ...t.lands(2), ...t.lands(2, 'Island', 'O'), zijn: ['Cabbage Bear', 'O'], vuur: ['Flambé', 'F', { z: 'hand' }], terug: ['Return to Sender', 'O', { z: 'hand' }] });
    await cast(t, 'vuur'); await t.click('zijn');
    await t.is('ander mag reageren', "prioOf(G.turn) === S.persp", true);
    await cast(t, 'terug', t.o); await t.click('zijn', t.o);
    await t.is('terug in de hand', t.zone('zijn'), 'hand');
    await t.is('spreuk weg', t.zone('vuur'), 'gy');
    await t.is('geen effect', t.life('O'), 20);
    await t.is('gemeld', "Object.values(G.log).some(e => e && /no legal target anymore/.test(e.m))", true);
  });

  test('choose one: eerst kiezen, dan pas het doelwit', async t => {
    await t.setup({ ...t.lands(2), keus: ['Testkeuze', 'F', { z: 'hand' }] });
    await cast(t, 'keus');
    await t.is('zonder doelwit gemeld', "/no legal target/.test($('#modal').textContent)", true, t.f);
    await t.button('You gain 3 life.');
    await t.is('3 leven', t.life('F'), 23);
  });

  test('extra kost: betaald bij het casten', async t => {
    await t.setup({ ...t.lands(1, 'Swamp'), kost: ['Testkost', 'F', { z: 'hand' }], weg: ['Cabbage Bear', 'F', { z: 'hand' }], offer: ['Grill Goblin', 'F'] });
    await cast(t, 'kost');
    await t.button('Sacrifice a creature'); await t.click('offer');
    await t.is('geofferd', t.zone('offer'), 'gy');
    await t.is('twee getrokken', `zoneOf('${t.F}', 'hand').length`, 3);
  });

  test('kost bij het resolven: eerst de vraag, dan een land exilen voor het extra effect', async t => {
    await t.setup({ ...t.lands(2, 'Swamp'), bos: ['Forest', 'F'], doel: ['Grill Goblin', 'O'], oogst: ['Testoogst', 'F', { z: 'hand' }] });
    await cast(t, 'oogst'); await t.click('doel');
    await t.is('1/1', 'ptOf(G.cards.doel).p', 1);
    await t.is('vraag met het effect erbij', "$('#modal h2').textContent + ' ' + $('#modal .rt').textContent", 'Pay Oogst for Testoogst? Draw a card.', t.f);
    await t.f.keyboard.press('Escape'); await t.is('blijft staan tot er gekozen is', '!!modalClose', true, t.f);
    await t.is('kaart ligt nog op de stack', t.zone('oogst'), 'stack');
    await t.f.locator('#modal .yn.yes').click();
    await t.is('elk soort land één keer', "[...document.querySelectorAll('#modal .mgrid .gc')].map(e => G.cards[e.dataset.pick].k + (e.querySelector('.tokb') || { textContent: '' }).textContent).join()", 'c_swamp2× tapped,c_forest', t.f);
    await t.f.locator('#modal .mgrid .gc').nth(1).click();
    await t.is('land in exile', t.zone('bos'), 'ex');
    await t.is('kaart getrokken', `zoneOf('${t.F}', 'hand').length`, 1);
    await t.is('daarna in de graveyard', t.zone('oogst'), 'gy');
  });

  test('kost bij het resolven: het doelwit daarvan kies je pas als je betaalt', async t => {
    const kaarten = () => ({ ...t.lands(2, 'Swamp'), bos: ['Forest', 'F'], beer: ['Cabbage Bear', 'F'], doel: ['Grill Goblin', 'O'], oogst: ['Testoogst met doelwit', 'F', { z: 'hand' }] });
    await t.setup(kaarten()); await cast(t, 'oogst'); await t.click('doel');
    await t.is('één doelwit gekozen bij het casten', "$('#modal h2').textContent + ' ' + !!S.pick", 'Pay Oogst for Testoogst met doelwit? false', t.f);
    await t.f.locator('#modal .yn.no').click();
    await t.is('niet betaald: klaar', `[${t.zone('doel')}, ${t.zone('oogst')}, JSON.stringify(G.cards.beer.cnt || {})]`, ['gy', 'gy', '{}']);
    await t.is('geen vraag naar een doelwit', '!!S.pick', false, t.f);
    await t.setup(kaarten()); await cast(t, 'oogst'); await t.click('doel');
    await t.f.locator('#modal .yn.yes').click(); await t.f.locator('#modal .mgrid .gc').nth(1).click();
    await t.is('nu pas de keuze', picks, 'beer,lFS0,lFS1', t.f); await t.click('beer');
    await t.is('counters', '(G.cards.beer.cnt || {}).study', 3); await t.is('spreuk klaar', t.zone('oogst'), 'gy');
  });

  test('kost bij het resolven: niet betalen, of niets om mee te betalen', async t => {
    await t.setup({ ...t.lands(2, 'Swamp'), doel: ['Grill Goblin', 'O'], oogst: ['Testoogst', 'F', { z: 'hand' }] });
    await cast(t, 'oogst'); await t.click('doel'); await t.f.locator('#modal .yn.no').click();
    await t.is('in de graveyard', t.zone('oogst'), 'gy');
    await t.is('land blijft, geen kaart', `[G.cards.lFS0.z, zoneOf('${t.F}', 'hand').length]`, ['land', 0]);
    await t.setup({ doel: ['Grill Goblin', 'O'], oogst: ['Testoogst', 'F', { z: 'hand' }] });
    await t.do(F => { upd({ pool: { [F]: { ...poolOf(F), B: 3 } } }); castFlow('oogst', 'stack'); }, t.F); await t.click('doel');
    await t.is('geen vraag als er geen land is', '[(G.cards.oogst || {}).z, !!modalClose]', ['gy', false], t.f);
  });

  test('gewoon casten of voor een keyword uit de hand: eerst kiezen', async t => {
    await t.setup({ ...t.lands(6, 'Forest'), tw: ['Testtweeling', 'F', { z: 'hand' }], kring: ['Testkringloop', 'F', { z: 'hand' }], beer: ['Cabbage Bear', 'F', { z: 'hand' }] });
    const opts = "[...document.querySelectorAll('#modal .ynt')].map(e => e.textContent.trim()).join()";
    await t.do(() => { playCard('kring'); }); await t.is('cycling', opts, 'Cast normally 4,Cycling 2', t.f);
    await t.f.locator('#modal .yn').nth(1).click();
    await t.is('afgelegd en een kaart getrokken', `[G.cards.kring.z, zoneOf('${t.F}', 'hand').length]`, ['gy', 3]);
    await t.do(() => { playCard('tw'); }); await t.is('spiegel', opts, 'Cast normally 1,Spiegel 3', t.f);
    await t.f.locator('#modal .yn').nth(1).click();
    await t.is('komt binnen met de token uit de regel', "permsNow().filter(c => gIsCreature(c)).map(c => cardLabel(c) + (c.tok ? '*' : '')).join()", 'Testtweeling,Testnicht, the Other*');
    await t.is('voor de kost van het keyword', "Object.values(G.cards).filter(c => c && c.z === 'land' && c.t).length", 6);
  });

  test('keyword uit de hand: gewoon gecast geen token, en korting op de kost', async t => {
    await t.setup({ ...t.lands(3, 'Forest'), lijst: ['Testlijst', 'F'], tw: ['Testtweeling', 'F', { z: 'hand' }], tw2: ['Testtweeling', 'F', { z: 'hand' }] });
    await t.do(() => { playCard('tw'); });
    await t.is('een minder', "document.querySelectorAll('#modal .ynt')[1].textContent.trim()", 'Spiegel 2', t.f);
    await t.f.locator('#modal .yn').nth(1).click(); await t.is('met drie landjes', "permsNow().filter(c => gIsCreature(c)).length", 2);
    await t.setup({ ...t.lands(3, 'Forest'), tw: ['Testtweeling', 'F', { z: 'hand' }] });
    await t.do(() => { playCard('tw'); });
    await t.is('zegt dat er te weinig mana is', "/don’t have enough mana/.test(document.querySelectorAll('#modal .yn')[1].textContent)", true, t.f);
    await t.f.locator('#modal .yn').first().click(); await t.is('alleen de kaart zelf', "permsNow().filter(c => gIsCreature(c)).map(cardLabel).join()", 'Testtweeling');
  });

  test('onbekende zin: het bekende deel wordt gedaan, de rest gemeld', async t => {
    await t.setup({ ...t.lands(2, 'Island'), verhaal: ['Testverhaal', 'F', { z: 'hand' }] });
    await cast(t, 'verhaal');
    await t.is('surveil', "/Surveil 2/.test($('#modal').textContent)", true, t.f);
    await t.f.locator('#modal .gc').first().click(); await t.button('Done');
    await t.is('kaart getrokken', `zoneOf('${t.F}', 'hand').length`, 1);
    await t.is('graveyard: gesurveild en de spreuk', `zoneOf('${t.F}', 'gy').length`, 2);
    await t.is('rest gemeld', "Object.values(G.log).some(e => e && /do this yourself: Invent a story/.test(e.m))", true);
  });

  test('flashback: daarna in exile', async t => {
    await t.setup({ ...t.lands(2), terug: ['Testterug', 'F', { z: 'gy' }] });
    await t.do(() => { const ab = abilitiesOf(G.cards.terug)[0]; castFlow('terug', 'stack', { cost: ab.cost, free: true, fb: true }); });
    await t.is('keuze', '!!S.pick', true, t.f);
    await t.f.locator('#pickhint').getByRole('button', { name: 'B' }).or(t.f.locator('.board > .pbar.opp .who')).first().click();
    await t.is('in exile', t.zone('terug'), 'ex');
  });

  test('activated ability met een doelwit', async t => {
    await t.setup({ prik: ['Testprikker', 'F'], doel: ['Cabbage Bear', 'O'] });
    await t.do(() => { activate('prik', abilitiesOf(G.cards.prik)[0]); });
    await t.is('keuze', picks, 'doel,p:a,p:b,prik', t.f);
    await t.click('doel');
    await t.is('1 schade', 'G.cards.doel.dmg', 1);
    await t.is('getapt', 'G.cards.prik.t', true);
    await t.is('stack leeg', 'stackCards().length', 0);
  });

  test('schade van een permanent dat al weg is: zoals het er het laatst uitzag', async t => {
    await t.setup({ ...t.lands(4), ...t.lands(2, 'Island', 'O'), nee: ['Return to Sender', 'O', { z: 'hand' }], rek: ['Testrek', 'F', { cnt: { '+1/+1': 4 } }], kanon: ['Testkanon', 'F', { cnt: { '+1/+1': 1 } }], een: ['Prize Pumpkin', 'O'], twee: ['Cabbage Bear', 'O'], f: ['Cabbage Bear', 'F'] });
    await t.do(() => { activate('rek', abilitiesOf(G.cards.rek)[0]); }); await t.click('f'); await t.pass(t.o);
    await t.is('counter verplaatst', "[G.cards.rek.cnt['+1/+1'], G.cards.f.cnt['+1/+1']]", [3, 1]);
    await t.do(() => { upd({ cards: { rek: { t: false } } }); });
    await t.do(() => { activate('rek', abilitiesOf(G.cards.rek)[1]); }); await t.click('een');
    await t.is('geofferd als kost', t.zone('rek'), 'gy'); await t.pass(t.o);
    await t.is('3 counters, dus 3 schade', 'G.cards.een.dmg', 3);
    await t.do(() => { activate('kanon', abilitiesOf(G.cards.kanon)[0]); }); await t.click('twee');
    await t.do(() => moveCard('kanon', 'gy', { ok: true })); await t.pass(t.o);
    await t.is('het kanon is weg, zijn power telt nog', "G.cards.twee.z + ' ' + Object.values(G.log).some(e => e && /Testkanon deals 4 damage/.test(e.m))", 'gy true');
  });

  test('een spreuk kopiëren met een nieuw doelwit', async t => {
    await t.setup({ ...t.lands(4), ...t.lands(2, 'Island', 'O'), nee: ['Return to Sender', 'O', { z: 'hand' }], een: ['Prize Pumpkin', 'O'], twee: ['Prize Pumpkin', 'O'], vuur: ['Flambé', 'F', { z: 'hand' }], kopie: ['Testkopie', 'F', { z: 'hand' }] });
    await cast(t, 'vuur'); await t.click('een'); await t.pass(t.o);
    await t.is('1e schade', 'G.cards.een.dmg', 3);
  });

  // ----- triggers
  const hand = side => `zoneOf('${side}', 'hand').length`, note = id => `G.cards.${id}.note || ''`;

  test('dies-trigger: van de kaart zelf en van een andere permanent', async t => {
    await t.setup({ erf: ['Testerfgenaam', 'F'], rouw: ['Testrouw', 'F'], rouwO: ['Testrouw', 'O'] });
    await t.do(() => moveCard('erf', 'gy', { ok: true })); await volgorde(t, 1);
    await t.is('kaart getrokken', hand(t.F), 1);
    await t.is('1 leven erbij', t.life('F'), 21);
    await t.is('de tegenstander krijgt niets', t.life('O'), 20);
    await t.is('geen study counter: het was geen sacrifice', '(G.cards.rouw.cnt || {}).study || 0', 0);
  });

  test('geen dies-trigger bij exile, bounce of een token die je weghaalt', async t => {
    await t.setup({ een: ['Testerfgenaam', 'F'], rouw: ['Testrouw', 'F'] });
    await t.do(() => moveCard('een', 'ex', { ok: true }));
    await t.do(F => makeTokens([...LIB.values()].find(c => c.n === 'Goblin').k, 2, F), t.F);
    const ids = await t.f.evaluate(() => Object.entries(G.cards).filter(([, c]) => c && c.tok).map(([id]) => id));
    await t.do(id => removeToken(id), ids[0]);
    await t.is('nog één token', tokens('Goblin'), 1);
    await t.is('geen leven erbij', t.life('F'), 20);
    await t.do(id => moveCard(id, 'gy', { ok: true }), ids[1]);
    await t.is('een token die doodgaat telt wel', t.life('F'), 21);
    await t.is('geen kaart getrokken', hand(t.F), 0);
  });

  test('sacrifice als kost: sacrifice- en dies-trigger, daarna pas de ability', async t => {
    await t.setup({ altaar: ['Testoffer', 'F'], rouw: ['Testrouw', 'F'], prooi: ['Cabbage Bear', 'F'] });
    await t.do(() => { activate('altaar', abilitiesOf(G.cards.altaar)[0]); });
    await t.is('keuze', '!!S.pick', true, t.f); await t.click('prooi'); await volgorde(t, 1);
    await t.is('study counter', '(G.cards.rouw.cnt || {}).study || 0', 1);
    await t.is('leven', t.life('F'), 21);
    await t.button('Done');
    await t.is('stack leeg', 'stackCards().length', 0);
  });

  test('aanvals-trigger pas als de aanval vaststaat, en combat damage-trigger', async t => {
    await t.setup({ baas: ['Testaanvoerder', 'F'], maat: ['Cabbage Bear', 'F'], h1: ['Cabbage Bear', 'F', { z: 'hand' }] }, { turn: { ph: 5 } });
    await t.do(() => { toggleAttack('baas'); });
    await t.is('valt aan', 'G.cards.baas.atk', true);
    await t.is('nog geen trigger', note('baas'), '');
    await t.pass(t.f);
    await t.is('+1/+0 voor elk van twee creatures', note('baas'), '+2/+0');
    for (let i = 0; i < 6 && await t.f.evaluate(() => PH[G.turn.ph].id !== 'main2' && !trigs().length); i++) { await t.f.evaluate(() => { if (prioOf(G.turn) === S.persp) okClick(); }); await t.o.evaluate(() => { if (prioOf(G.turn) === S.persp) okClick(); }); await t.f.waitForTimeout(250); }
    await t.is('4 schade', t.life('O'), 16);
    await t.is('weggooien na het trekken', '!!modalClose', true, t.f);
    await t.f.locator('#modal .gc').first().click(); 
    await t.is('één weggegooid', `zoneOf('${t.F}', 'gy').length`, 1);
    await t.is('nog één in de hand', hand(t.F), 1);
  });

  test('blok-trigger raakt de aanvaller', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F', { atk: true, t: true }], wacht: ['Testwacht', 'O'] }, { turn: { ph: 6 } });
    await t.o.evaluate(() => { toggleBlock('wacht', null, 'beer'); });
    await t.is('blokt', 'G.cards.wacht.blk', 'beer');
    await t.o.evaluate(O => { upd({ turn: { pr: O } }); }, t.O); await t.pass(t.o);
    await t.is('-2/-0', note('beer'), '-2/-0');
  });

  test('begin van upkeep en end step, met een voorwaarde', async t => {
    await t.setup({ klok: ['Testklok', 'O'] });
    await t.do(() => passTurn());
    await t.is('upkeep van de tegenstander: 1 leven eraf', t.life('O'), 19);
    await t.is('main 1 van de tegenstander', "G.turn.active + PH[G.turn.ph].id", t.O + 'main1');
    await t.is('nog geen counter', '(G.cards.klok.cnt || {}).study || 0', 0);
    await t.o.evaluate(() => passTurn()); 
    await t.is('end step: een counter', '(G.cards.klok.cnt || {}).study || 0', 1);
    await t.is('de volgende beurt is begonnen', "G.turn.active + PH[G.turn.ph].id", t.F + 'main1');
    await t.is('de andere speler verliest niets', t.life('F'), 20);
  });

  test('uitgesteld: exile en terug aan het begin van de volgende end step', async t => {
    await t.setup({ ...t.lands(1, 'Island'), om: ['Testomweg', 'F', { z: 'hand' }], beer: ['Cabbage Bear', 'F'] });
    await t.do(() => { castFlow('om', 'stack'); });
    await t.is('keuze', '!!S.pick', true, t.f); await t.click('beer');
    await t.is('in exile', t.zone('beer'), 'ex');
    await t.do(() => passTurn());
    await t.is('terug op het battlefield', t.zone('beer'), 'bf');
    await t.is('niets meer uitgesteld', 'Object.values(G.dl || {}).filter(Boolean).length', 0);
    await t.is('de volgende beurt is begonnen', "G.turn.active + PH[G.turn.ph].id", t.O + 'main1');
  });

  test('eerste keer per beurt: één counter bij twee keer leven', async t => {
    await t.setup({ drink: ['Testdrinker', 'F'], een: ['Crumb Recruit', 'F', { z: 'hand' }], twee: ['Crumb Recruit', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('een', 'bf', { ok: true })); await t.is('22', t.life('F'), 22);
    await t.is('counter', '(G.cards.drink.cnt || {})["+1/+1"] || 0', 1);
    await t.do(() => moveCard('twee', 'bf', { ok: true })); await t.is('24', t.life('F'), 24);
    await t.is('nog steeds één', '(G.cards.drink.cnt || {})["+1/+1"] || 0', 1);
    await t.do(s => life(s, 1), t.F); await t.is('leven met de knop telt niet als trigger', 'trigs().length', 0);
  });

  test('cast- en activate-trigger', async t => {
    await t.setup({ ...t.lands(3, 'Mountain'), leer: ['Testleerling', 'F'], prik: ['Testprikker', 'F'], terug: ['Testterug', 'F', { z: 'hand' }], beer: ['Cabbage Bear', 'F', { z: 'hand' }] });
    await t.do(() => { castFlow('terug', 'stack'); });
    await t.is('keuze', '!!S.pick', true, t.f); await t.do(s => endPick('p:' + s), t.O);
    await t.is('1 schade', t.life('O'), 19);
    await t.is('+1/+1', note('leer'), '+1/+1');
    await t.do(() => { activate('prik', abilitiesOf(G.cards.prik)[0]); });
    await t.is('keuze 2', '!!S.pick', true, t.f); await t.do(s => endPick('p:' + s), t.O);
    await t.is('2 schade', t.life('O'), 18);
    await t.is('1 leven', t.life('F'), 21);
    await t.is('geen +1/+1 voor een ability', note('leer'), '+1/+1');
  });

  test('deze beurt geen triggers van binnenkomen of weggaan, daarna weer wel', async t => {
    await t.setup({ ...t.lands(2, 'Swamp'), stil: ['Teststilte', 'F', { z: 'hand' }], een: ['Teststerver', 'F'], twee: ['Teststerver', 'F'], drie: ['Teststerver', 'F', { z: 'hand' }] });
    await cast(t, 'stil'); await t.click('een'); await t.resolve();
    await t.is('vernietigd', t.zone('een'), 'gy');
    await t.do(() => moveCard('drie', 'bf', { ok: true })); await t.do(() => { sacrifice('drie'); }); await t.is('ook weg', t.zone('drie'), 'gy');
    await new Promise(r => setTimeout(r, 400)); await t.is('geen leven erbij', t.life('F'), 20);
    await t.do(() => upd({ turn: { n: G.turn.n + 2 } })); await t.do(() => { sacrifice('twee'); });
    await t.is('de volgende beurt wel weer', t.life('F'), 23);
  });

  test('when target creature dies this turn: pas als het gebeurt', async t => {
    await t.setup({ ...t.lands(1, 'Swamp'), vloek: ['Testvloek', 'F', { z: 'hand' }], beer: ['Cabbage Bear', 'O'], ander: ['Grill Goblin', 'O'] });
    await t.do(() => { castFlow('vloek', 'stack'); });
    await t.is('keuze', '!!S.pick', true, t.f); await t.click('beer');
    await t.is('2 leven, dus klaar met resolven', t.life('F'), 22);
    await t.do(() => moveCard('ander', 'gy', { ok: true }));
    await t.is('een ander creature telt niet', hand(t.F), 0);
    await t.do(() => moveCard('beer', 'gy', { ok: true }));
    await t.is('twee kaarten', hand(t.F), 2);
  });

  test('kaart in exile die je mag spelen: naast de hand, te casten, daarna weg', async t => {
    await t.setup({ ...t.lands(3, 'Forest'), koerier: ['Testkoerier', 'F', { z: 'hand' }], h: ['Mountain', 'F', { z: 'hand' }] });
    await t.do(F => upd({ cards: { beer: { k: [...LIB.values()].find(c => c.n === 'Cabbage Bear').k, z: 'lib', o: F, c: F, s: -99 } } }), t.F);
    await t.do(() => moveCard('koerier', 'bf', { ok: true }));
    await t.button(/^Yes/);
    await t.is('in exile, te spelen tot en met de volgende eigen beurt', '[G.cards.beer.z, G.cards.beer.pl - G.turn.n]', ['ex', 2]);
    await t.is('naast de hand, helemaal rechts', "[...document.querySelectorAll('[data-hand] .gc')].map(e => e.dataset.cid + (e.classList.contains('fromex') ? '*' : '')).join()", 'h,beer*', t.f);
    await t.is('telt niet als kaart in de hand', hand(t.F), 1);
    await t.is('niet in de hand van de tegenstander', "document.querySelectorAll('[data-hand] .fromex').length", 0);
    await t.is('de tegenstander ziet hem open naast de dichte kaarten', "[...document.querySelectorAll('[data-ohand] .gc')].map(e => (e.classList.contains('fromex') ? e.dataset.cid : 'dicht') + (/Cabbage Bear/.test(e.innerHTML) ? ' open' : '')).join() + ' ' + document.querySelector('[data-ohand]').dataset.n", 'beer open,dicht 1', t.o);
    await t.o.locator('[data-ohand] .fromex').dblclick({ force: true });
    await t.is('maar kan hem niet spelen', t.zone('beer'), 'ex');
    await t.f.locator('[data-hand] .gc[data-cid="beer"]').dblclick({ force: true });
    await t.is('gecast', t.zone('beer'), 'bf');
    await t.is('niet meer naast de hand', "document.querySelectorAll('[data-hand] .fromex').length", 0, t.f);
  });

  test('land spelen vanuit exile telt als land van deze beurt', async t => {
    await t.setup({ bos: ['Forest', 'F', { z: 'ex', pl: 9999 }], twee: ['Forest', 'F', { z: 'hand' }], oud: ['Forest', 'F', { z: 'ex', pl: 0 }] });
    await t.is('alleen de speelbare', "[...document.querySelectorAll('[data-hand] .fromex')].map(e => e.dataset.cid).join()", 'bos', t.f);
    await t.do(() => { playCard('bos'); });
    await t.is('op tafel', t.zone('bos'), 'land');
    await t.do(() => { playCard('twee'); });
    await t.is('waarschuwing', '!!modalClose', true, t.f);
  });

  test('gekoppelde kaart: het creature krijgt zijn abilities, maar niet het koppelen zelf', async t => {
    await t.setup({ r: ['Testruiter', 'F'], r2: ['Testruiter', 'F'], beer: ['Cabbage Bear', 'F'] });
    const names = id => `abilitiesOf(G.cards.${id}).map(a => a.name || a.cost).join()`;
    await t.is('de ruiter zelf kan koppelen', names('r') + ".includes('Draagtocht')", true);
    await t.do(F => { const p = {}; linkPatch(p, 'r', 'beer', F); upd(p); }, t.F);
    await t.is('op de beer', '[G.cards.r.z, G.cards.r.rd, G.cards.beer.rh]', ['ex', 'beer', 'r']);
    await t.is('first strike komt mee', "hasKw(G.cards.beer, 'first strike')", true);
    await t.is('de gewone ability ook, het koppelen niet', '[abilitiesOf(G.cards.beer).length, abilitiesOf(G.cards.beer).some(a => a.link)]', [1, false]);
    await t.do(F => { const p = {}; linkPatch(p, 'r2', 'beer', F); upd(p); }, t.F);
    await t.do(() => moveCard('beer', 'gy', { ok: true }));
    await t.is('terug: het koppelen is er weer', '[G.cards.r2.z, abilitiesOf(G.cards.r2).some(a => a.link)]', ['bf', true]);
  });

  test('casten voor een keyword onder controle van de tegenstander: de eigenaar blijft de eigenaar', async t => {
    await t.setup({ ...t.lands(1, 'Forest'), sluip: ['Testinsluiper', 'F', { z: 'hand' }] });
    await t.do(() => { playCard('sluip'); });
    await t.is('keuze', "[...document.querySelectorAll('#modal .ynt')].map(e => e.textContent.trim()).join()", 'Cast normally 3,Sluip', t.f);
    await t.f.locator('#modal .yn').nth(1).click();
    await t.is('ligt bij de tegenstander', 'G.cards.sluip.z + G.cards.sluip.c + G.cards.sluip.o', 'bf' + t.O + t.F);
    await t.is('de eigenaar trekt', `zoneOf('${t.F}', 'hand').length`, 2);
  });

  test('sacrifice via het kaartmenu: alleen wat je zelf beheerst, naar de graveyard van de eigenaar', async t => {
    await t.setup({ mijn: ['Cabbage Bear', 'F'], leen: ['Cabbage Bear', 'O', { c: t.F }], zijn: ['Cabbage Bear', 'O'] });
    const item = /^Sacrifice/;
    await t.f.locator('#v-game .gc[data-cid="zijn"]').first().click({ button: 'right', force: true });
    await t.is('niet bij de ander', "/Sacrifice/.test($('#menu').textContent)", false, t.f);
    for (const id of ['mijn', 'leen']) {
      await t.f.evaluate(() => hideMenu()); await t.f.locator(`#v-game .gc[data-cid="${id}"]`).first().click({ button: 'right', force: true });
      await t.button(item); await t.is(id, t.zone(id), 'gy');
    }
    await t.is('eigenaar', 'G.cards.leen.o', t.O);
  });

  test('offeren als kost: eerst wat je offert, dan pas het doelwit; de counters gaan mee', async t => {
    await t.setup({ ...t.lands(2, 'Swamp'), slager: ['Testslager', 'F'], kaal: ['Cabbage Bear', 'F'], vol: ['Cabbage Bear', 'F', { cnt: { '+1/+1': 2, trample: 1 } }], zijn: ['Cabbage Bear', 'O'] });
    const ids = "S.pick ? [...S.pick.ids].sort().join() : ''";
    await t.do(() => { activate('slager', abilitiesOf(G.cards.slager)[0]); });
    await t.is('wat offeren', ids, 'kaal,vol', t.f); await t.click('vol');
    await t.is('doelwit', ids, 'kaal,slager,zijn', t.f); await t.click('kaal');
    await t.resolve();
    await t.is('counters', 'JSON.stringify(G.cards.kaal.cnt)', '{"+1/+1":2,"trample":1}');
    await t.is('kaart', `zoneOf('${t.F}', 'hand').length`, 1);
    await t.do(() => { upd({ cards: { slager: { t: false }, kaal: { cnt: { '+1/+1': 0, trample: 0 } } } }); activate('slager', abilitiesOf(G.cards.slager)[0]); });
    await t.is('wat offeren', ids, 'kaal', t.f); await t.click('kaal'); await t.resolve();
    await t.is('zonder counters geen doelwit, wel een kaart', `zoneOf('${t.F}', 'hand').length`, 2);
  });

  test('een kaart met plicht: een kaart die het woord alleen noemt, telt niet', async t => {
    await t.setup({ ...t.lands(2, 'Swamp'), rover: ['Testplunderaar', 'F'], echt: ['Testplicht', 'F', { z: 'gy' }], dash: ['Testakker', 'F', { z: 'gy' }], noemt: ['Testplunderaar', 'F', { z: 'gy' }], los: ['Cabbage Bear', 'F', { z: 'gy' }], bf: ['Testplicht', 'F', { note: 'loses plicht' }] });
    await t.is('wie hebben het', "['rover', 'echt', 'dash', 'noemt', 'los', 'bf'].filter(id => gyFits('card with plicht', G.cards[id], G.cards.rover)).join()", 'echt,dash');
    await t.is('wie niet', "['rover', 'echt', 'dash', 'noemt', 'los', 'bf'].filter(id => fits('creature without plicht', G.cards[id], G.cards.rover)).join()", 'rover,noemt,los,bf');
    await t.do(() => { upd({ cards: { insp: { ...G.cards.rover, k: [...LIB.values()].find(c => c.n === 'Testinspecteur').k } } }); });
    await t.is('zolang je er een hebt: nog niet', 'ptOf(G.cards.insp).p', 2);
    await t.do(() => { upd({ cards: { bf: { note: null } } }); });
    await t.is('zolang je er een hebt: nu wel', 'ptOf(G.cards.insp).p', 3);
    await t.do(() => { activate('rover', abilitiesOf(G.cards.rover)[0]); });
    await t.is('om uit te kiezen', "[...document.querySelectorAll('.mgrid [data-pick]:not(.no)')].map(e => e.dataset.pick).sort().join()", 'dash,echt', t.f);
  });

  test('meer schade als er een bepaald type geofferd is; elke kaart met die naam doet mee', async t => {
    await t.setup({ ...t.lands(2), een: ['Testritueel', 'F'], twee: ['Testritueel', 'F'], gob: ['Testkanon', 'F'], beer: ['Cabbage Bear', 'F'], doel2: ['Cabbage Bear', 'O'] });
    const go = async (offer, doel) => { await t.do(() => { activate('een', abilitiesOf(G.cards.een)[0]); }); await t.is('wat offeren', '!!S.pick && S.pick.ids.has("een")', false, t.f); await t.click(offer); await t.is('doelwit', `!!S.pick && S.pick.ids.has('${doel}')`, true, t.f); await t.click(doel); await t.resolve(); };
    await go('beer', 'doel2'); await t.is('twee keer 1', 'G.cards.doel2.dmg', 2);
    await go('gob', 'doel2'); await t.is('met een Goblin genoeg', t.zone('doel2'), 'gy');
  });

  test('enters-effect: schade verdelen over een, twee of drie doelwitten', async t => {
    await t.setup({ een: ['Cabbage Bear', 'O'], twee: ['Cabbage Bear', 'O'], v: ['Testverdeler', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('v', 'bf', { ok: true })); await t.click('een'); await t.click('twee'); await t.button('Done');
    await t.f.locator('#modal button.pri').first().click();
    await t.is('samen drie', '(G.cards.een.dmg || 0) + (G.cards.twee.dmg || 0)', 3);
  });

  test('enters-effect: een land wordt een creature en blijft een land', async t => {
    await t.setup({ bos: ['Forest', 'F', { z: 'land' }], boom: ['Testboom', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('boom', 'bf', { ok: true })); await t.click('bos');
    await t.is('een 3/3 met haste', "[gIsCreature(G.cards.bos), typeHas(G.cards.bos, 'Land'), ptOf(G.cards.bos).p, ptOf(G.cards.bos).t, hasKw(G.cards.bos, 'haste')].join()", 'true,true,3,3,true');
  });

  test('enters-effect: twee groepen doelwitten in één zin', async t => {
    await t.setup({ een: ['Cabbage Bear', 'O'], twee: ['Cabbage Bear', 'O'], mijn: ['Cabbage Bear', 'F'], gat: ['Testgat', 'F', { z: 'hand' }] });
    const ids = "S.pick ? [...S.pick.ids].sort().join() : ''";
    await t.do(() => moveCard('gat', 'bf', { ok: true })); await t.is('eerst van de ander', ids, 'een,twee', t.f); await t.click('een'); await t.click('twee');
    await t.is('dan van jezelf', ids, 'mijn', t.f); await t.click('mijn');
    await t.is('alle drie', '[G.cards.een, G.cards.twee, G.cards.mijn].map(c => c.z).join()', 'ex,ex,ex');
    await t.is('geen tokens, dus een kaart', `zoneOf('${t.F}', 'hand').length`, 1);
  });

  test('exile in plaats van doodgaan door deze schade', async t => {
    await t.setup({ zwak: ['Cabbage Bear', 'O', { dmg: 2 }], sterk: ['Cabbage Bear', 'O'], gloed: ['Testgloed', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('gloed', 'bf', { ok: true }));
    await t.is('naar exile', t.zone('zwak'), 'ex'); await t.is('blijft liggen', t.zone('sterk'), 'bf');
    await t.is('niets over om zelf te doen', "Object.values(G.log).filter(e => e && /Testgloed, do this yourself/.test(e.m)).length", 0);
  });

  test('kaartmenu: counters uit de kaarttekst staan erbij', async t => {
    await t.setup({ klok: ['Testklok', 'F'], beer: ['Cabbage Bear', 'F'] });
    const menu = async id => { await t.f.locator(`#v-game .gc[data-cid="${id}"]`).click({ button: 'right', force: true }); return t.f.evaluate(() => { const x = [...document.querySelectorAll('#menu button')].map(b => b.textContent).filter(q => /counter/.test(q)); hideMenu(); return x; }); };
    const a = await menu('klok'), b = await menu('beer');
    if (a[0] !== 'Add study counter') throw Error('bij Testklok: ' + a.join(', '));
    if (b[0] !== 'Add +1/+1 counter') throw Error('bij Cabbage Bear: ' + b.join(', '));
    await t.f.locator('#v-game .gc[data-cid="klok"]').click({ button: 'right', force: true });
    await t.button('Add study counter');
    await t.is('counter erop', 'G.cards.klok.cnt.study', 1);
  });

  test('niet geactiveerd deze beurt: eerst een waarschuwing, dan offeren in de end step', async t => {
    await t.setup({ ...t.lands(1, 'Forest'), een: ['Testplicht', 'F'], twee: ['Testplicht', 'F'], zijn: ['Testplicht', 'O'], beer: ['Cabbage Bear', 'F'] });
    await t.is('op de kaart te zien', "[...document.querySelectorAll('#v-game .gc.due')].map(e => e.dataset.cid).sort().join()", 'een,twee', t.f);
    await t.do(() => { passTurn(); });
    await t.is('de vraag', "[...document.querySelectorAll('#modal .optl button')].length", 3, t.f);
    await t.f.locator('#modal .optl button').first().click();
    await t.is('betaald, dus geen label meer', "[...document.querySelectorAll('#v-game .gc.due')].length", 1, t.f);
    await t.is('nog steeds zijn beurt', 'PH[G.turn.ph].id', 'main1');
    await t.do(() => { passTurn(); });
    await t.button(/^Continue/);
    await t.is('de andere is geofferd', '[G.cards.een.z, G.cards.twee.z].sort()', ['bf', 'gy']);
    await t.is('die van de tegenstander niet', t.zone('zijn'), 'bf');
  });

  test('de knop op de kaart: één klik activeert, daarna ligt hij verzonken', async t => {
    await t.setup({ ...t.lands(2, 'Forest'), een: ['Testplicht', 'F'], twee: ['Testplicht', 'F'], zijn: ['Testplicht', 'O'] });
    const knop = "[...document.querySelectorAll('#v-game .dueb')].map(b => b.closest('.gc').dataset.cid + ':' + b.className).sort().join()";
    await t.is('alleen op je eigen kaarten', knop, 'een:dueb nu,twee:dueb nu', t.f);
    await t.is('bij de ander nog niet aan de beurt', knop, 'zijn:dueb');
    await t.f.locator('.gc[data-cid="een"] .dueb').click(); await t.resolve();
    await t.is('verzonken', knop, 'een:dueb klaar,twee:dueb nu', t.f);
    await t.f.locator('.gc[data-cid="een"] .dueb').click({ force: true });
    await t.is('niet nog een keer', "[stackCards().length, G.cards.een.t, unpaidOf(G.turn.active).length].join()", '0,false,1');
    await t.phone(390, 780, async v => { await v.tap('.gc[data-cid="twee"] .dueb'); await t.resolve(); await t.is('ook met een vinger', knop, 'een:dueb klaar,twee:dueb klaar', t.f); });
  });

  test('op een vast moment vanzelf geactiveerd, ook als je de beurt past of de mana pas later hebt', async t => {
    const set = at => t.f.evaluate(at => { S.prefs.dueAt = at ? { [G.cards.een.k]: at } : {}; S.dueTry = null; automation(); }, at);
    try {
      await t.setup({ een: ['Testplicht', 'F'], bos: ['Forest', 'F', { z: 'hand' }] });
      await set('main1'); await t.is('zonder mana nog niet', 'unpaidOf(G.turn.active).length', 1);
      await t.do(() => { playCard('bos'); }); await t.is('zodra het land er ligt', 'unpaidOf(G.turn.active).length', 0); await t.resolve();
      await set(''); await t.setup({ ...t.lands(1, 'Forest'), een: ['Testplicht', 'F'] });
      await t.f.locator('#v-game .gc[data-cid="een"]').first().click({ button: 'right', force: true }); await t.button(/^Plicht automatically: no/); await t.button(/Main 2/);
      await t.is('nog niet in Main 1', '[PH[G.turn.ph].id, unpaidOf(G.turn.active).length].join()', 'main1,1');
      await t.do(() => { passTurn(); });
      await t.is('zonder vraag naar de volgende beurt', 'G.turn.active', t.O);
      await t.is('niet geofferd', t.zone('een'), 'bf');
    } finally { await set(''); }
  });

  test('niet geactiveerd: het spel stopt in de tweede main phase', async t => {
    await t.setup({ een: ['Testplicht', 'F', { note: 'Plicht cost {0}' }] });
    for (const id of ['attack', 'main2']) { await t.do(() => { okClick(); }); await t.phase(id); }
    await t.do(() => { okClick(); });
    await t.f.locator('#modal .optl button').first().click();
    await t.is('gratis betaald', '!!(G.cards.een.au && Object.keys(G.cards.een.au).length)', true);
    await t.do(() => { passTurn(); });
    await t.is('beurt voorbij, niet geofferd', '[G.turn.active, G.cards.een.z]', [t.O, 'bf']);
  });

  test('keyword met een andere kost: counter leggen en exilen uit de graveyard, zonder effect mag ook', async t => {
    await t.setup({ akker: ['Testakker', 'F'], land: ['Forest', 'F'], vol: ['Forest', 'F', { cnt: { study: 1 } }], zoeker: ['Testzoeker', 'F'], gy: ['Forest', 'F', { z: 'gy' }], beer: ['Cabbage Bear', 'F', { z: 'gy' }] });
    await t.do(() => { activate('akker', abilitiesOf(G.cards.akker)[0]); });
    await t.is('alleen lands zonder study counter', 'S.pick ? [...S.pick.ids].join() : null', 'land', t.f);
    await t.click('land');
    await t.is('counter en leven', `[(G.cards.land.cnt || {}).study, G.life[${JSON.stringify(t.F)}]]`, [1, 21]);
    await t.do(() => { activate('zoeker', abilitiesOf(G.cards.zoeker)[0]); });
    await t.is('één land in de graveyard om te kiezen', "document.querySelectorAll('#modal .mgrid .gc').length", 1, t.f);
    await t.f.locator('#modal .mgrid .gc').first().click();
    await t.f.evaluate(() => { const b = [...document.querySelectorAll('#modal button')].find(x => /^Choose|Done/.test(x.textContent) && !x.disabled); if (b) b.click(); });
    await t.is('land in exile', t.zone('gy'), 'ex');
    await t.is('niets meer te betalen', `unpaidOf(${JSON.stringify(t.F)}).length`, 0);
  });

  test('niet offeren: bescherming na één activering, of het keyword kwijt', async t => {
    await t.setup({ hoeder: ['Testhoeder', 'F'], een: ['Testplicht', 'F', { note: 'Plicht cost {0}' }], twee: ['Testplicht', 'F'], drie: ['Testplicht', 'F', { note: 'loses Plicht' }] });
    await t.is('twee te betalen', `unpaidOf(${JSON.stringify(t.F)}).map(([id]) => id).sort().join()`, 'een,twee');
    await t.do(() => { activate('een', abilitiesOf(G.cards.een)[0]); });
    await t.is('daarna geen enkele', `unpaidOf(${JSON.stringify(t.F)}).length`, 0);
    await t.do(() => { passTurn(); });
    await t.is('alles ligt er nog', '[G.turn.active, G.cards.een.z, G.cards.twee.z, G.cards.drie.z]', [t.O, 'bf', 'bf', 'bf']);
  });

  test('de kost van een keyword wordt {0}', async t => {
    await t.setup({ een: ['Testplicht', 'F'], kapel: ['Testkapel', 'F', { z: 'hand' }] });
    await t.do(() => moveCard('kapel', 'bf', { ok: true }));
    await t.click('een');
    await t.is('gratis', 'abilitiesOf(G.cards.een)[0].cost', '{0}');
    await t.setup({ twee: ['Testplicht', 'F'], voorraad: ['Testvoorraad', 'F'], beer: ['Cabbage Bear', 'F', { z: 'hand' }] });
    await t.is('eerst nog niet', 'abilitiesOf(G.cards.twee)[0].cost', '{G}');
    await t.do(() => moveCard('beer', 'bf', { ok: true }));
    await t.is('zonder te betalen', 'abilitiesOf(G.cards.twee)[0].cost', '{0}');
  });

  test('uitslag: 0 leven, knop, getrokken en gespeelde kaarten', async t => {
    await t.setup({ ...t.lands(2, 'Forest'), beer: ['Cabbage Bear', 'F', { z: 'hand' }], blijft: ['Testplicht', 'F', { z: 'hand', hd: 1 }], nooit: ['Testdrinker', 'F', { z: 'ex' }], token: ['Crumb', 'F', { tok: true }] });
    await t.do(() => { moveCard('beer', 'bf', { ok: true }); });
    await t.is('gespeeld in deze beurt', 'G.cards.beer.pn === G.turn.n', true);
    await t.do(() => { setLife(other(S.persp), 0); });
    await t.button(/^Finish the game/, t.o);
    await t.is('afgelopen', '[G.status, G.res.w]', ['done', t.F], t.f);
    await t.is('uitslag bewaard', `(S.results[resId()] || {}).w + ' ' + (S.results[resId()] || {}).why`, t.F + ' 0 life');
    const cs = await t.o.evaluate(F => { const c = S.results[resId()].seats[F].cards, k = n => c[[...LIB.values()].find(x => x.n === n).k] || null; return [k('Cabbage Bear').p > 0, k('Testplicht').h, !!k('Testplicht').p, k('Testdrinker'), k('Crumb')]; }, t.F);
    if (JSON.stringify(cs) !== '[true,1,false,{"n":1},null]') throw Error('kaarten: ' + JSON.stringify(cs));
    await t.button('Keep playing anyway');
    await t.is('weer aan de gang', 'G.status', 'play');
    await t.is('uitslag gewist', '!!S.results[resId()]', false);
  });

  test('achterkant met een wapenteken: zelf gekozen, en te zien bij de tegenstander', async t => {
    await t.setup({ stok: ['Cabbage Bear', 'F', { z: 'hand' }] });
    const rug = "$('.pbar.opp .ohand .back').style.backgroundImage", eerst = await t.o.evaluate(rug), kies = async (...l) => { for (const name of l) await t.f.getByRole('button', { name, exact: true }).click(); };
    await t.f.evaluate(() => { lookDialog(S.persp); }); await kies('Card back', 'With crest', 'Crest: snake', 'Card color: green', 'Save');
    await t.is('bewaard', `(q => [q.rug, q.rk.e, q.rk.c1].join())(lookOf('${t.F}'))`, 'wapen,slang,groen', t.o);
    await t.is('achter op de hand', `${rug}.startsWith('url("data:image/svg+xml')`, true, t.o); const slang = await t.o.evaluate(rug);
    await t.f.evaluate(() => { lookDialog(S.persp); }); await kies('Card back', 'Crest: dragon', 'Save');
    await t.is('een ander teken geeft een ander plaatje', `${rug} !== ${JSON.stringify(slang)}`, true, t.o);
    await t.f.evaluate(() => { lookDialog(S.persp); }); await t.f.getByRole('button', { name: 'Card back' }).click(); await t.f.locator('.rugs button').first().click(); await t.f.getByRole('button', { name: 'Save' }).click();
    await t.is('en weer de gewone', `${rug} === ${JSON.stringify(eerst)}`, true, t.o);
  });

  test('lobby: de ander ziet meteen dat je klaar bent en komt mee naar de tafel, ook bij een revanche', async t => {
    await t.setup({}); const id = t.id + 'lob', opp = `[...document.querySelectorAll('#v-play .gcard')].filter(e => e.textContent.includes('${id}')).map(e => /ready · D/.test(e.textContent)).join()`;
    const tab = await t.o.evaluate(() => S.tab);
    for (const p of [t.f, t.o]) await p.evaluate(() => { go('play'); });
    await t.o.evaluate(() => { window.oudeLobbies = takeLobbies; takeLobbies = () => {}; });   // the subscription of the other player hangs
    try {
      const seat = `{ deck: 'd${t.id}', deckName: 'D', ready: false }`;
      await t.f.evaluate(async ([id, tab, seat]) => { const s = (0, eval)('(' + seat + ')'); await S.db.doc('lobby/' + id).set({ title: id, created: 2, status: 'lobby', host: S.tab, seats: { a: { tab: S.tab, name: 'A', ...s }, b: { tab, name: 'B', ...s } } }); tellLobby(id); }, [id, tab, seat]);
      await t.is('nog niet klaar', opp, 'false'); await t.is('de maker heeft hem ook', `!!S.lobbies['${id}']`, true, t.f);
      await t.f.evaluate(id => setLobby(id, { seats: { a: { ready: true }, b: { ready: true } } }), id);
      await t.is('klaar', `S.lobbies['${id}'].seats.a.ready`, true);
      await t.do(() => { go('decks'); }, null, t.o);
      await t.do(id => startGame(id), id); await t.is('mee naar de tafel, ook uit een ander tabblad', '[S.view, S.gid, !!G]', ['game', id, true]);
      for (const p of [t.f, t.o]) await p.evaluate(() => { go('play'); });
      await t.is('weggaan mag: niet meteen weer terug', 'S.view', 'play');
      await t.f.evaluate(async id => { await rematch(id); await setLobby(id, { seats: { a: { ready: true }, b: { ready: true } } }); }, id);
      await t.is('opnieuw', `S.lobbies['${id}'].status`, 'lobby');
      await t.do(id => startGame(id), id); await t.is('weer mee', '[S.view, S.gid, !!G]', ['game', id, true]);
    } finally {
      await t.o.evaluate(() => { takeLobbies = window.oudeLobbies; });
      for (const p of [t.f, t.o]) { await p.evaluate(id => { if (S.gid !== id) openGame(id); }, t.id); await p.waitForFunction(() => S.view === 'game' && G && !S.spect); }
      await t.f.evaluate(async id => { await S.db.doc('lobby/' + id).delete(); await S.db.doc('games/' + id).delete(); }, id);
    }
  });

  test('tandwiel: alleen instellingen en de wedstrijd verlaten; het spel blijft staan', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F'] });
    const menu = "[...document.querySelectorAll('#menu button:not(.mx)')].map(b => b.textContent).join()";
    await t.f.locator('#cog').click(); await t.is('twee keuzes', menu, 'Settings,Leave game', t.f);
    await t.button('Settings'); await t.is('instellingen', "$('#modal h2').textContent", 'Settings', t.f); await t.f.evaluate(() => modalClose());
    await t.f.locator('#cog').click(); await t.button('Leave game');
    await t.is('in de lobby', "S.view + ' ' + !!G", 'play false', t.f); await t.is('de ander speelt nog', 'S.view + G.status', 'gameplay', t.o);
    await t.f.locator('#v-play .gcard', { has: t.f.getByText(t.id, { exact: true }) }).getByRole('button', { name: 'To the table' }).click();
    await t.is('en terug aan tafel', "!!G && G.status + ' ' + !!G.cards.beer", 'play true', t.f);
  });

  test('notitie bij een kaart staat bij het spel en onder Resultaten', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'O'] });
    await t.f.locator('#v-game .gc[data-cid="beer"]').click({ button: 'right', force: true });
    await t.button('Note about this card…');
    await t.f.locator('#modal input').fill('te sterk op beurt 3'); await t.button('OK');
    await t.is('bewaard', "notesOf(y => y.g === resId()).map(([, y]) => y.n + ': ' + y.x + ', ' + y.by).join()", `Cabbage Bear: te sterk op beurt 3, ${t.F === 'a' ? 'A' : 'B'}`);
  });

  test('kaartstatistiek: percentages over de potjes waarin een kaart getrokken is', async t => {
    await t.is('gewonnen na trekken en spelen', `(() => { const g = (w, a, b) => ({ w, seats: { a: { cards: a }, b: { cards: b } } }), l = cardStats([g('a', { x: { n: 2, h: 1, p: 3 }, y: { n: 1 } }, { x: { n: 1, h: 4 } }), g('b', { x: { n: 2, h: 2, p: 5 } }, {}), g('', { x: { n: 1, h: 2 } }, {})]), x = l.find(q => q.k === 'x'), y = l.find(q => q.k === 'y'); return [x.g, x.h, x.hw, x.p, x.pp, x.pt, y.h, y.hp]; })()`, [4, 4, 1.5, 2, 0.5, 2.5, 0, null]);
  });

  test('lijst onder Spelen: beëindigen zonder te openen, daarna in het archief', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F'] });
    const id = JSON.stringify(t.id), card = p => p.locator('#v-play .gcard', { has: p.getByText(t.id, { exact: true }) }), wait = want => t.is('in het archief', `!!(S.lobbies[${id}].status === 'done')`, want);
    const arch = () => card(t.f).evaluate(e => !!e.closest('.arch'));
    await t.do(() => { go('play'); });
    if (await arch()) throw Error('staat al in het archief');
    await card(t.f).getByRole('button', { name: 'End game' }).click(); await t.f.keyboard.press('Escape');
    await t.is('annuleren verandert niets', `S.lobbies[${id}].status`, 'play');
    await card(t.f).getByRole('button', { name: 'End game' }).click();
    await t.f.locator('#modal .optl button').nth(t.F === 'a' ? 0 : 1).click();
    await wait(true);
    await t.is('de tafel van de ander sluit ook', '[G.status, G.res.w]', ['done', t.F]);
    await t.is('uitslag bewaard', "(S.results[resId()] || {}).w || ''", t.F);
    await t.is('winnaar in de lijst', `S.lobbies[${id}].w`, t.F, t.f);
    if (!await arch()) throw Error('staat niet in het archief');
    await t.do(id => { openGame(id); }, t.id);
    await t.is('tafel weer open', '!!G && G.status', 'done', t.f);
    await t.button('Keep playing anyway');
    await wait(false);
    await t.is('uitslag gewist', '!!S.results[resId()]', false);
  });

  test('avatar en schild: eigen keuze, ook te zien voor de tegenstander, met gloed bij wie aan de beurt is', async t => {
    await t.setup({});
    const gloed = side => `document.querySelector('[data-av="${side}"]').classList.contains('turn')`;
    await t.is('gloed bij de actieve speler', gloed('me'), true, t.f); await t.is('en bij de ander bovenin', gloed('opp'), true, t.o); await t.is('niet bij wie wacht', gloed('me'), false, t.o);
    const wie = await t.f.evaluate(() => avatars().map(q => q.id)); if (wie.length < 2) throw Error('te weinig avatars');
    await t.f.evaluate(() => { lookDialog(S.persp); }); await t.f.locator('.avs button').nth(2).click();
    await t.f.getByRole('button', { name: 'Shield' }).click(); await t.f.getByRole('button', { name: 'Shape: round' }).click(); await t.f.getByRole('button', { name: 'Crest: flame' }).click(); await t.f.getByRole('button', { name: 'Save' }).click();
    await t.is('bij de tegenstander', `(q => [q.av, q.sh.v, q.sh.e].join())(lookOf('${t.F}'))`, [wie[2], 'rond', 'vlam'].join(), t.o);
    await t.f.evaluate(s => life(s, -3), t.F); await t.is('leven op het schild', "document.querySelector('.av.opp .shield .v').textContent", '17', t.o);
  });

  test('het schild: de bovenste helft is leven erbij, de onderste eraf, rechtsklik om in te vullen', async t => {
    await t.setup({});
    const leven = s => `(G.life || {})['${s}'] ?? 20`, klik = (side, y, opt) => t.f.locator(`.av.${side} .life`).click({ position: { x: 20, y }, ...opt });
    const hoog = await t.f.evaluate(() => document.querySelector('.av.me .life').clientHeight);
    await klik('me', hoog * .25); await t.is('boven: erbij', leven(t.F), 21, t.o);
    await klik('me', hoog * .75); await klik('me', hoog * .75); await t.is('onder: eraf', leven(t.F), 19, t.o);
    await klik('opp', hoog * .75); await t.is('ook bij de ander', leven(t.O), 19, t.o);
    await klik('me', hoog * .5, { button: 'right' }); await t.f.locator('#modal input').fill('7'); await t.f.locator('#modal input').press('Enter');
    await t.is('ingevuld', leven(t.F), 7, t.o);
  });

  test('het doosje: een token eruit pakken', async t => {
    await t.setup({}); await t.f.locator('#tbox').click(); await t.f.locator('#modal .mgrid .gc').first().click();
    await t.is('ligt op het battlefield', `Object.values(G.cards).filter(c => c && c.tok && c.c === '${t.F}' && onBf(c)).length`, 1, t.o);
  });

  test('stops: de stappen van beide beurten staan altijd in beeld en zijn apart te zetten', async t => {
    await t.setup({}); const st = role => `stopsOf('${t.F}', '${role}').join()`, mijn = await t.f.evaluate(st('mine'));
    await t.f.locator('[data-phases="opp"] [data-ph="upkeep"]').click();
    await t.is('stop in de upkeep van de tegenstander', `${st('opp')}.split(',').includes('upkeep')`, true, t.o); await t.is('eigen beurt blijft gelijk', st('mine'), mijn, t.f);
    await t.is('met een schildje', "document.querySelector('[data-phases=\"opp\"] [data-ph=\"upkeep\"]').classList.contains('stop')", true, t.f);
    await t.f.locator('[data-phases="me"] [data-ph="main2"]').click(); await t.is('eigen main 2 uit', `${st('mine')}.split(',').includes('main2')`, false, t.o);
    await t.is('de ander ziet zijn eigen stops', "document.querySelector('[data-phases=\"me\"] [data-ph=\"upkeep\"]').classList.contains('stop')", false, t.o);
  });

  test('de D20 rechts op tafel: een worp is bij beide spelers te zien en blijft staan bij ongedaan maken', async t => {
    await t.setup({}); await t.f.locator('#d20').click();
    await t.is('er is gegooid', '!!G.die', true, t.o); const n = await t.f.evaluate(() => G.die.n); if (!(n >= 1 && n <= 20)) throw Error('geen getal van 1 tot 20: ' + n);
    for (const p of [t.f, t.o]) await t.is('uitslag erboven', "(b => b.classList.contains('on') && b.textContent.split(': ')[1])(document.querySelector('#d20 b'))", String(n), p);
    await t.is('in het logboek', `Object.values(G.log).some(e => e && e.m === 'rolls a D20: ${n}')`, true, t.o);
  });

  test('uitleg bij keywords: verschijnt naast de kaart als je er even op blijft staan', async t => {
    await t.setup({ prik: ['Testprikker', 'F', { cnt: { flying: 1 } }] });
    const uitleg = "[...document.querySelectorAll('#kwtip.on b')].map(e => e.textContent).join()";
    await t.f.locator('#v-game .gc[data-cid="prik"]').hover(); await t.is('nog niet meteen', uitleg, '', t.f);
    await t.f.waitForTimeout(1000); await t.is('flying', `${uitleg}.includes('Flying')`, true, t.f);
    await t.f.mouse.move(5, 5); await t.is('weer weg', uitleg, '', t.f);
  });

  test('setuitleg: hoeveel er is van waar een kaart naar kijkt, bij draften en bouwen, en uit te zetten', async t => {
    const p = t.f, tips = (n, view) => `(() => { const v = S.view; S.view = '${view}'; try { return kwTips([...LIB.values()].find(c => c.n === '${n}').k).filter(q => q.s).map(q => q.name + ' > ' + q.s); } finally { S.view = v; } })()`;
    try {
      for (const v of ['sealed', 'draft', 'decks']) await t.is('type en keyword: ' + v, `(l => [l.length, /^Zombie > In this set: [a-z ]+, .*\\{B\\}/.test(l[0]), /^Plicht > Cards with plicht: [a-z ]+, (?:all|mostly) in \\{G\\}\\.$/.test(l[1]), /\\d/.test(l.join())])(${tips('Testroeper', v)})`, [2, true, true, false], p);
      await t.is('niet tijdens een potje', tips('Testroeper', 'game'), [], p);
      await t.is('een token maken is er niet naar kijken', tips('Testmaker', 'draft'), [], p);
      await t.is('zelf het keyword of type hebben ook niet', tips('Testplicht', 'draft'), [], p);
      await t.is('een token telt mee', "(() => { const f = setRefs([...LIB.values()].find(c => c.n === 'Testroeper'))[0][3]; return f([...LIB.values()].find(c => c.n === 'Testmaker')); })()", true, p);
      await t.is('een uitgezette kaart telt niet mee', "(() => { const k = [...LIB.values()].find(c => c.n === 'Testmaker').k, o = S.off; const a = setFacts().w.has(k); S.off = new Set([k]); try { return [a, setFacts().w.has(k)]; } finally { S.off = o; } })()", [true, false], p);
      await p.evaluate(() => { go('play'); settingsDialog(); });
      await p.getByLabel('Set info on cards while you draft and build').uncheck(); await t.button('Save', p);
      await t.is('uitgezet', tips('Testroeper', 'draft'), [], p);
      await t.is('en bewaard', "JSON.parse(store.get('mtgkit.prefs')).setinfo", false, p);
    } finally { await p.evaluate(() => { if (modalClose) modalClose(); delete S.prefs.setinfo; store.set('mtgkit.prefs', JSON.stringify(S.prefs)); }); await t.do(id => openGame(id), t.id); await t.is('terug aan tafel', "S.view === 'game' && !!G && !S.spect", true, p); }
  });

  test('dodelijke schade: het creature gaat vanzelf naar de graveyard, met Klopt niet als uitweg', async t => {
    await t.setup({ prik: ['Testprikker', 'F'], beer: ['Cabbage Bear', 'O'], reus: ['Testkringloop', 'O', { dmg: 3 }], nul: ['Cabbage Bear', 'F', { cnt: { '-1/-1': 9 } }] });
    await t.do(() => automation());
    await t.is('toughness 0', t.zone('nul'), 'gy');
    const pt = await t.f.evaluate(() => ptOf(G.cards.beer).t);
    await t.do(n => upd({ cards: { beer: { dmg: n } } }), pt - 1);
    await t.is('nog niet dood', t.zone('beer'), 'bf');
    await t.do(() => { activate('prik', abilitiesOf(G.cards.prik)[0]); });
    await t.f.locator('#v-game .gc.cand[data-cid="reus"]').click({ force: true });
    await t.is('op de stack', 'stackCards().length', 1);
    await t.resolve();
    await t.is('4 schade bij toughness 4: vanzelf dood', t.zone('reus'), 'gy', t.f);
    await t.is('in het log', "Object.values(G.log).some(e => e && /704.5g.*to the graveyard/.test(e.m))", true);
    await t.o.locator('#sbabox').getByRole('button', { name: 'That’s wrong' }).first().click();
    await t.is('terug, met zijn schade', '[G.cards.reus.z, G.cards.reus.dmg]', ['bf', 4], t.f);
    await t.do(() => automation(), null, t.o);
    await new Promise(r => setTimeout(r, 300));
    await t.is('en hij blijft liggen', t.zone('reus'), 'bf');
  });

  test('slepen: eigen volgorde in de hand en op het battlefield', async t => {
    await t.setup({ h1: ['Cabbage Bear', 'F', { z: 'hand' }], h2: ['Testmentor', 'F', { z: 'hand' }], h3: ['Testkok', 'F', { z: 'hand' }], c1: ['Cabbage Bear', 'F'], c2: ['Testmentor', 'F'], c3: ['Testkok', 'F'] });
    const at = id => t.f.evaluate(id => { const r = CE.get(id).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, id);
    const drag = async (id, to, dx) => { const m = t.f.mouse, a = await at(id), b = await at(to); await m.move(...a); await m.down(); await m.move(a[0] + 9, a[1]); for (const q of [.5, .9, 1]) await m.move(a[0] + (b[0] + dx - a[0]) * q, b[1]); await m.up(); };
    const order = z => `zoneOf('${t.F}', '${z}').map(([id]) => id).join()`;
    await drag('h1', 'h3', 20); await t.is('hand', order('hand'), 'h2,h3,h1');
    await t.is('de hand toont dezelfde volgorde', "[...document.querySelectorAll('[data-hand] .gc')].map(e => e.dataset.cid).join()", 'h2,h3,h1', t.f);
    await drag('c3', 'c1', -20); await t.is('battlefield', order('bf'), 'c3,c1,c2');
    await t.do(F => { const p = {}; movePatch(p, 'h2', 'bf', { quiet: true }); upd(p); }, t.F);
    await t.is('een nieuwe kaart komt achteraan', order('bf'), 'c3,c1,c2,h2');
    await t.is('slepen is geen spelactie', `[G.cards.c3.z, G.cards.c3.s, stackCards().length]`, ['bf', 5, 0]);
  });

  test('kaarten zoeken hun eigen zone, ook als ze ergens anders op je helft terechtkomen', async t => {
    const rows = "['bf', 'land', 'perm'].map(z => z + ':' + [...document.querySelectorAll(`[data-zone=\"me:${z}\"] .gc`)].map(e => e.dataset.cid).join()).join(' ')";
    await t.setup({ beer: ['Cabbage Bear', 'F', { z: 'land' }], bos: ['Forest', 'F', { z: 'bf' }], lepel: ['Shared Spatula', 'F'], h1: ['Island', 'F', { z: 'hand' }], keuken: ['Community Kitchen', 'F', { z: 'gy' }] });
    await t.is('soort bepaalt de plek', rows, 'bf:beer land:bos perm:lepel', t.f);
    await t.f.locator('[data-hand] .gc[data-cid="h1"]').dragTo(t.f.locator('[data-zone="me:bf"]'));
    await t.is('land losgelaten bij de creatures', rows, 'bf:beer land:h1,bos perm:lepel', t.f);
    await t.is('en het is het land van deze beurt', t.zone('h1'), 'land');
  });

  test('een vol battlefield past altijd, zonder scrollbalken', async t => {
    const veel = (n, naam, wie, x) => Object.fromEntries([...Array(n)].map((_, i) => [`v${wie}${naam[0]}${i}`, [naam, wie, x || {}]]));
    const mis = `(() => { const out = []; for (const h of document.querySelectorAll('.half')) { const q = h.getBoundingClientRect(); if (h._fit < 34) out.push('te klein'); for (const e of h.querySelectorAll('.zone')) if (/auto|scroll/.test(getComputedStyle(e).overflow)) out.push('scrollbalk'); for (const e of h.querySelectorAll('.gc')) { const r = e.getBoundingClientRect(); if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) out.push(e.dataset.cid); } } return out.join(); })()`;
    const maat = "[...document.querySelectorAll('.half')].map(h => h._fit)";
    await t.setup({ een: ['Cabbage Bear', 'F'], ...t.lands(3) }); await t.is('klein bord', mis, '', t.f); await t.is('grote kaarten', `${maat}[1] > 90`, true, t.f); const ruim = await t.f.evaluate(maat);
    await t.setup({ ...veel(24, 'Cabbage Bear', 'F'), ...veel(9, 'Grill Goblin', 'O', { t: true }), ...veel(9, 'Shared Spatula', 'F'), ...t.lands(5), ...t.lands(5, 'Forest') });
    await t.is('vol bord', mis, '', t.f); await t.is('kaarten zijn kleiner', `${maat}[1] < ${ruim[1]}`, true, t.f);
    await t.is('beide helften even groot, landen altijd kleiner', `(() => { const m = q => [...document.querySelectorAll(q)].map(e => e.offsetHeight), c = m('.half .zone.bf .gc, .half .zone.perms .gc'), l = m('.half .zone.lands .gc'); return Math.max(...c) - Math.min(...c) <= 1 && Math.abs(c[0] / l[0] - 1.25) < .06; })()`, true, t.f);
    await t.setup({ een: ['Cabbage Bear', 'F'], ...t.lands(3) }); await t.is('en worden weer groter', `${maat}.every((v, i) => v >= ${JSON.stringify(ruim)}[i])`, true, t.f);
  });

  test('chatten: in het logboek en als tekstballon, en ongedaan maken laat het staan', async t => {
    await t.setup({ bos: ['Forest', 'F', { z: 'hand' }] });
    await t.f.waitForTimeout(300); await t.do(() => { playCard('bos'); }); await t.is('land gespeeld', t.zone('bos'), 'land');
    const zeg = async (p, x) => { await p.locator('#chat input').fill(x); await p.locator('#chat input').press('Enter'); };
    await zeg(t.o, 'Mooi landje <b>'); await t.is('in het logboek van de ander', "[...document.querySelectorAll('.logbox .talk q')].map(e => e.textContent).join()", 'Mooi landje <b>', t.f);
    await t.is('ballon bij de tegenstander', "(document.querySelector('.say.opp') || {}).textContent", 'Mooi landje <b>', t.f);
    await t.is('en bij jezelf', "(document.querySelector('.say.me') || {}).textContent", 'Mooi landje <b>');
    await t.is('geen spelactie', 'G.turn.active + G.turn.ph', await t.f.evaluate(() => G.turn.active + PHIDX.main1), t.f);
    await t.do(() => { undo(); }); await t.is('land terug', t.zone('bos'), 'hand'); await t.is('chat blijft', "document.querySelectorAll('.logbox .talk').length", 1);
  });

  test('logboek: kaartnamen herkenbaar, en inklapbaar; op een telefoon begint het ingeklapt', async t => {
    await t.setup({ bos: ['Forest', 'F', { z: 'hand' }], beer: ['Cabbage Bear', 'F'] });
    await t.do(() => { upd(logp({}, S.persp, 'kiest Cabbage Bear, niet Cabbage Bears en een Forest.', G.cards.beer.k)); });
    await t.is('namen gemerkt', "[...document.querySelectorAll('#logbox>div:last-child .cn')].map(e => e.textContent + ' ' + e.dataset.peek).join()", await t.f.evaluate(() => `Cabbage Bear ${G.cards.beer.k},Forest ${G.cards.bos.k}`), t.f);
    await t.is('de regel zelf klopt nog', "document.querySelector('#logbox>div:last-child>span:last-child').textContent", 'kiest Cabbage Bear, niet Cabbage Bears en een Forest.', t.f);
    const breed = "document.querySelector('#v-game .board').offsetWidth", was = await t.f.evaluate(breed), open = "($('#logbox').offsetHeight > 0)";
    await t.f.locator('#fold').click(); await t.is('ingeklapt', open, false, t.f); await t.is('meer tafel', `${breed} > ${was} + 200`, true, t.f);
    await t.is('de ander merkt er niets van', open, true);
    await t.o.locator('#chat input').fill('Hoi'); await t.o.locator('#chat input').press('Enter'); await t.is('stip bij een bericht', "$('#fold').classList.contains('nieuw')", true, t.f);
    await t.f.locator('.gc[data-cid="beer"]').hover(); await t.is('grote kaart naast de kaart', "$('#peek').style.display", 'block', t.f);
    await t.f.locator('#fold').click(); await t.is('weer open, zonder stip', `${open} + ' ' + $('#fold').classList.contains('nieuw')`, 'true false', t.f);
    const size = t.f.viewportSize(); await t.f.setViewportSize({ width: 844, height: 390 });
    await t.is('telefoon: ingeklapt', open, false, t.f); await t.f.locator('#fold').click(); await t.is('telefoon: open, over de tafel', `${open} + ' ' + (${breed} === innerWidth)`, 'true true', t.f);
    await t.f.mouse.click(200, 200); await t.is('ernaast tikken klapt in', open, false, t.f);
    await t.do(() => { stopsDialog(); }); await t.is('een venster ligt over de strook', "!!document.elementFromPoint(innerWidth - 20, 200).closest('#modal')", true, t.f); await t.do(() => { modalClose(); });
    await t.f.setViewportSize(size); await t.is('computer: nog open', open, true, t.f);
  });

  test('telefoon: alles in beeld, rechtop en gekanteld', async t => {
    const c = {}; for (let i = 0; i < 7; i++) c['h' + i] = ['Cabbage Bear', 'F', { z: 'hand' }];
    await t.setup({ ...t.lands(5), ...t.lands(4, 'Forest', 'O'), beer: ['Cabbage Bear', 'F'], tegen: ['Cabbage Bear', 'O'], ...c });
    const uit = `[...document.querySelectorAll('#v-game :is(button, .av, .ph, .pile, .half .gc, [data-hand] .gc, [data-name])')].filter(e => { const r = e.getBoundingClientRect(); return r.width && getComputedStyle(e).visibility !== 'hidden' && (r.left < -3 || r.right > innerWidth + 3 || r.top < -3 || r.top > innerHeight - 8); }).map(e => e.className || e.id).join() || 'niets'`;
    for (const [w, h] of [[412, 760], [360, 640], [840, 372], [667, 331]]) await t.phone(w, h, async () => {
      const op = `op ${w} bij ${h}: `;
      await t.is(op + 'buiten beeld', uit, 'niets', t.f); await t.is(op + 'geen schuifbalk', 'document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight', true, t.f);
      await t.is(op + 'kleine avatar', "$('.pbar.me>.av').offsetWidth <= 66", true, t.f); await t.is(op + 'alleen de naam van de stap waar je bent', "[...document.querySelectorAll('.tbar .ph')].filter(e => getComputedStyle(e).textIndent === '0px').map(e => e.dataset.ph).join()", 'main1', t.f);
      await t.is(op + 'creatures groot genoeg', "$('.half.me .bf .gc').offsetWidth >= 38", true, t.f);
    });
    await t.is('computer: weer zoals het was', "$('.pbar.me>.av').offsetWidth > 90 && $('.tbar .ph').offsetWidth > 30", true, t.f);
  });

  test('slepen met geselecteerde tekst: alleen die ene kaart komt mee', async t => {
    await t.setup({ h1: ['Forest', 'F', { z: 'hand' }], h2: ['Cabbage Bear', 'F', { z: 'hand' }], h3: ['Prize Pumpkin', 'F', { z: 'hand' }] });
    await t.f.evaluate(() => {
      window.MEE = null; addEventListener('dragstart', e => { const s = getSelection(); window.MEE = [e.target.dataset.cid, s.isCollapsed ? 0 : [...document.querySelectorAll('#v-game .gc')].filter(x => s.containsNode(x, true)).length]; }, { once: true });
      const r = document.createRange(); r.selectNodeContents($('#v-game')); getSelection().removeAllRanges(); getSelection().addRange(r);
    });
    await t.f.locator('[data-hand] .gc[data-cid="h1"]').dragTo(t.f.locator('[data-zone="me:bf"]'));
    await t.is('de kaart, en verder niets', 'MEE', ['h1', 0], t.f);
    await t.is('zones', "['h1', 'h2', 'h3'].map(i => G.cards[i].z)", ['land', 'hand', 'hand']);
    await t.f.evaluate(() => { document.activeElement.blur(); getSelection().removeAllRanges(); }); await t.f.keyboard.press('Control+A');
    await t.is('de tafel zelf is niet te selecteren', "getSelection().toString().includes('Main 1')", false, t.f);
    await t.f.evaluate(() => getSelection().removeAllRanges());
  });

  test('telefoon: tikken, ingedrukt houden, schuiven en slepen', async t => {
    const knoppen = "[...document.querySelectorAll('#menu .top button')].map(b => b.textContent).join()";
    await t.setup({ ...t.lands(3, 'Forest'), beer: ['Cabbage Bear', 'F'], tegen: ['Cabbage Bear', 'O'], bos: ['Forest', 'F', { z: 'hand' }], een: ['Cabbage Bear', 'F', { z: 'hand' }], twee: ['Cabbage Bear', 'F', { z: 'hand' }] });
    await t.phone(412, 760, async v => {
      await v.hold('.gc[data-cid="beer"]'); await t.is('ingedrukt: de kaart in het groot', "!!$('#menu.vel .mk .cf') + ' ' + !!G.cards.beer.t", 'true false', t.f); await t.is('eerst wat nu kan', knoppen, 'Tap', t.f);
      await t.f.locator('#menu .meer').click(); await t.is('de rest achter Meer', "[...document.querySelectorAll('#menu .mr button')].some(b => b.textContent === 'To exile' && b.offsetHeight >= 44)", true, t.f);
      await v.tap('#menu .mx'); await t.is('dicht', "$('#menu').style.display", 'none', t.f);
      await v.tap('.gc[data-cid="tegen"]'); await t.is('tik op een creature van de ander: alleen groot', "$('#menu').style.display + ' ' + !!G.cards.tegen.t", 'flex false', t.f); await v.tap('#menu .mx');
      await v.tap('.half.me .lands .gc:not(.lunder)'); await t.is('tik op een land', 'Object.values(G.cards).filter(c => c && c.t).length', 1);
      await v.move(await v.hand('bos'), await v.hand('twee')); await t.is('schuiven langs je hand', 'S.hup', 'twee', t.f);
      await v.move(await v.hand('bos'), '.half.me', () => t.is('de kaart gaat mee', "!!$('.sleep') + ' ' + !!$('.half.me.over')", 'true true', t.f)); await t.is('land op tafel', t.zone('bos'), 'land'); await t.is('opgeruimd', "document.querySelectorAll('.sleep, .drag, .over, .goal').length", 0, t.f);
      await v.tap(await v.hand('een')); await t.is('tik op een kaart in je hand', knoppen, 'Cast (on the stack)', t.f); await v.tap('#menu .top button'); await t.is('gecast', t.zone('een'), 'stack');
    });
    await t.resolve(); await t.is('en gekomen', t.zone('een'), 'bf');
    await t.phone(412, 760, async v => {
      await v.tap('.av.me .life'); await v.tap('.lev button:last-child'); await t.is('leven', t.life('F'), 25); await t.is('op het grote schild', "$('.lsh .v').textContent", '25', t.f); await t.f.evaluate(() => modalClose());
      await v.tap('.tbar .phases'); await t.is('stops', "$('#modal h2').textContent + ' ' + document.querySelectorAll('#modal input[type=checkbox]').length", 'Where do you want to stop? 20', t.f); await t.f.evaluate(() => modalClose());
      await v.tap('#extra'); await t.is('dobbelsteen en tokens', "[...document.querySelectorAll('#menu button:not(.mx)')].map(b => b.textContent).join()", 'Take a token…,Roll a D20,Roll a D6,Flip a coin', t.f);
    });
  });

  test('telefoon: mana van de ander verschuift niets', async t => {
    const maat = "(() => { const r = $('.pbar.opp>.av').getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join(); })()";
    await t.setup({ beer: ['Cabbage Bear', 'F'], tegen: ['Cabbage Bear', 'O'] });
    for (const [w, h] of [[412, 760], [840, 372]]) await t.phone(w, h, async () => {
      const was = await t.o.evaluate(maat); await t.do(F => upd({ pool: { [F]: { W: 3, U: 2, B: 1, R: 4, G: 2, C: 1 } } }), t.F); await t.is('de mana is er', "!!$('.pbar.opp .manapool')", true); await t.is('de avatar blijft staan', maat, was);
      await t.do(F => upd({ pool: { [F]: ZPOOL() } }), t.F); await t.is('en weer weg', "!!$('.pbar.opp .manapool')", false);
    }, t.o);
  });

  test('kijken: geen lobbyknop of knoppen die niets doen, verlaten staat onder het tandwiel', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F'] });
    const kijk = aan => t.f.evaluate(aan => { S.spect = aan; renderGame(); }, aan);
    const knoppen = "[...document.querySelectorAll('#v-game .tbtns button, #v-game .sidebtns button, #tbox, #chat')].filter(x => x.offsetWidth).length";
    await t.is('als speler: OK, passen, ongedaan, tokens en chat', knoppen, 5, t.f);
    await kijk(true);
    try {
      await t.is('alleen wie aan zet is', knoppen, 1, t.f); await t.f.locator('#cog').click();
      await t.is('verlaten in het menu', "[...document.querySelectorAll('#menu button')].map(b => b.textContent).join()", 'Leave game', t.f); await t.f.evaluate(() => hideMenu());
    } finally { await kijk(false); }
    await t.is('en weer terug', knoppen, 5, t.f);
  });

  // A pool saves itself, so every situation with one cleans up after itself.
  const poolWeg = async t => { await t.f.evaluate(async id => { const D = S.deck; clearTimeout(KEEPT); if (D) D.wait = false; await KEEPQ; for (const k of ['dsort', 'dsplit', 'psort', 'psplit', 'slview', 'slfold', 'slhelp']) delete S.prefs[k]; store.set('mtgkit.sealed', ''); if (modalClose) modalClose();
    S.pfilt = { q: '', cols: new Set(), type: '', r: '' }; S.slv = S.cmp = S.open = S.walk = null; S.pfopen = S.lade = false; S.deck = null; S.bufs = {}; S.deckDirty = false; for (const [d, x] of Object.entries(S.decks)) if (x.pool) await deckRef(d).delete(); openGame(id); }, t.id); await t.is('terug aan tafel', "S.view === 'game' && !!G", true, t.f); };
  const poolOpen = (t, seed = 7) => t.f.evaluate(seed => { go('sealed'); S.deck = { id: null, name: 'Sealed ' + seed, cards: {}, ...makeSealed(seed) }; S.deckDirty = true; renderSealed(); }, seed);

  test('sealed: je pool en deck bewaren zichzelf', async t => {
    await t.setup({});
    try {
      await poolOpen(t); const k = await t.f.evaluate(() => { const k = Object.keys(S.deck.pool)[0]; addToDeck(k, 1); return k; }), saved = `Object.values(S.decks).filter(d => d.pool).map(d => (d.cards['${k}'] || 0) + ' ' + d.seed).join()`;
      await t.is('vanzelf bewaard', saved, '1 7', t.f); await t.is('en dat staat er', "$('#slkept').textContent", '✓ Saved', t.f);
      await t.f.evaluate(() => { S.deck.name = 'Mijn deck'; addToDeck(Object.keys(S.deck.pool)[1], 1); go('play'); }); await t.is('ook als je meteen weggaat', "Object.values(S.decks).filter(d => d.pool).map(d => d.name + ' ' + deckSize(d.cards)).join()", 'Mijn deck 2', t.f);
      await t.f.evaluate(() => { S.deck = null; S.bufs = {}; go('sealed'); }); await t.f.locator('.pool1 .ver').first().click(); await t.is('later weer open', "deckSize(S.deck.cards) + ' ' + S.deck.packs.length", '2 ' + await t.f.evaluate(() => SEALED_PACKS), t.f);
      await t.f.evaluate(k => { addToDeck(k, -1); clearTimeout(KEEPT); S.deck = null; S.bufs = {}; S.deckDirty = false; S.restored = false; renderSealedView(); }, k); await t.is('de pagina ging dicht voor het bewaren: niets kwijt', "deckSize(S.deck.cards) + ' ' + S.deck.name", '1 Mijn deck', t.f); await t.is('en alsnog bewaard', "Object.values(S.decks).filter(d => d.pool).map(d => deckSize(d.cards)).join()", '1', t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: een pool archiveren, terughalen en verwijderen', async t => {
    await t.setup({});
    try {
      await poolOpen(t, 7); await t.is('bewaard', "Object.values(S.decks).filter(d => d.pool).length", 1, t.f); await t.f.evaluate(() => sealedHome()); await poolOpen(t, 8); await t.is('allebei bewaard', "Object.values(S.decks).filter(d => d.pool).length", 2, t.f); await t.f.evaluate(() => sealedHome());
      const lijst = "[document.querySelectorAll('.dpn > .pool1').length, document.querySelectorAll('.arch .pool1').length, Object.values(S.decks).filter(d => d.pool).length].join()", knop = n => t.f.getByRole('button', { name: n, exact: true }).first().click();
      await knop('Archive'); await t.is('een in het archief', lijst, '1,1,2', t.f); await t.f.locator('.arch summary').click();
      await t.is('je ziet welk deck het is', "/^(No deck yet\\. |With )/.test($('.arch .stars').textContent) + ' ' + document.querySelectorAll('.arch .ver').length", 'true 1', t.f); await t.f.locator('.arch .ver').click(); await t.is('en kunt het bekijken', "!!(S.deck && S.deck.pool)", true, t.f); await t.f.evaluate(() => sealedHome()); await t.is('dan blijft het in het archief', lijst, '1,1,2', t.f);
      await knop('Restore'); await t.is('en weer terug', lijst, '2,0,2', t.f); await knop('Archive'); await t.is('de eerste', lijst, '1,1,2', t.f); await knop('Archive'); await t.is('allebei', lijst, '0,2,2', t.f);
      for (const n of [1, 0]) { await knop('Delete'); await knop('Yes'); await t.is('definitief weg: nog ' + n, lijst, `0,${n},${n}`, t.f); }
    } finally { await poolWeg(t); }
  });

  test('sealed: het deckdeel inklappen, knoppen links, en de hele pool in kolommen', async t => {
    await t.setup({}); const hoog = "Math.round($('.sl-pool').getBoundingClientRect().height)";
    try {
      await poolOpen(t); await t.is('sorteren en filteren links van de kaarten', "[...document.querySelectorAll('.sl-pool :is(.dsort,.filters,.vsw) button')].every(b => b.getBoundingClientRect().right <= $('.sl-pool .sl-body').getBoundingClientRect().left)", true, t.f);
      const eerst = await t.f.evaluate(hoog); await t.f.locator('.sl-fold').click(); await t.is('meer ruimte voor de pool', `${hoog} > ${eerst} * 1.5 && !$('.sl-deck')`, true, t.f); await t.f.locator('.sl-pool .sc').first().click(); await t.is('kaarten gaan nog naar je deck', "$('.sl-fold .mut').textContent.startsWith('1 of 40')", true, t.f); await t.f.locator('.sl-fold').click(); await t.is('en weer terug', "!!$('.sl-deck')", true, t.f);
      await t.f.evaluate(() => { S.deck.cards = {}; }); await t.f.getByRole('button', { name: 'Columns', exact: true }).click(); const n = await t.f.evaluate(() => Object.keys(S.deck.pool).length), tel = "document.querySelectorAll('.kols .sc').length";
      await t.is('alles in beeld', tel, n, t.f); await t.is('zonder te schuiven', "(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1)($('.kols'))", true, t.f);
      const k = await t.f.evaluate(() => { const k = Object.keys(S.deck.pool).find(k => S.deck.pool[k] === 1); addToDeck(k, 1); return k; }); await t.is('een gekozen kaart blijft staan', `${tel} + ' ' + $('.kols [data-peek="${k}"]').classList.contains('gek') + ' ' + document.querySelectorAll('.sl-list .rij').length`, `${n} true 1`, t.f);
      await t.f.evaluate(k => $(`.kols [data-peek="${k}"]`).click(), k); await t.is('nog een keer = eruit', 'deckSize(S.deck.cards)', 0, t.f);
      await t.f.getByRole('button', { name: 'Rows', exact: true }).click(); await t.is('de gewone weergave is er nog', "!!$('.sl-pool .mx') && !!$('.sl-deck')", true, t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: beginnen met je kleuren', async t => {
    await t.setup({});
    try {
      await poolOpen(t); await t.f.getByRole('button', { name: 'Colors', exact: true }).click(); await t.is('tien paren, vijf kleuren', "document.querySelectorAll('.pr').length + ' ' + document.querySelectorAll('.ktl').length", '10 5', t.f);
      await t.f.locator('.pr[title="Red-green"], .pr[title="Green-red"]').click(); await t.is('de keuze', 'S.deck.focus', 'RG', t.f);
      await t.is('donker is wat je niet kunt spelen', "[...document.querySelectorAll('.kols .sc')].every(e => { const c = card(e.dataset.peek); return isLand(c) || e.classList.contains('uit') === !castableIn(c, 'RG'); })", true, t.f);
      await t.is('het aantal klopt', "$('.pr.on > b').textContent === String(Object.entries(S.deck.pool).filter(([k]) => !isLand(card(k)) && castableIn(card(k), 'RG')).reduce((a, q) => a + q[1], 0))", true, t.f);
      await t.f.locator('.ktl', { hasText: 'Green' }).click(); await t.is('een kleur eraf', 'S.deck.focus', 'R', t.f); await t.f.locator('.sl-pairs .pri').click(); await t.is('door naar het bouwen, met die kleur', "slView() + ' ' + !!$('.fchip') + ' ' + !!$('.sl-pool .sc.uit')", 'rows true true', t.f); await t.f.locator('.fchip').click(); await t.is('en weer alles', "S.deck.focus + document.querySelectorAll('.sl-pool .sc.uit').length", '0', t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: eigen kolommen in het deck, met muis en vinger', async t => {
    await t.setup({});
    const kol = "[...document.querySelectorAll('.dcols.own>div')].map(d => d.querySelectorAll('.sc').length).join()", eigen = 'JSON.stringify(S.deck.place)', deck = "Object.values(S.decks).find(d => d.pool)";
    const zet = () => t.f.evaluate(() => { const l = Object.keys(S.deck.pool).filter(k => !isLand(card(k)) && curveBucket(card(k)) === 2).slice(0, 2); S.deck.cards = Object.fromEntries(l.map(k => [k, 1])); S.lade = true; S.deckDirty = true; renderSealed(); return l.sort((a, b) => isCreature(card(b)) - isCreature(card(a)) || (card(a).mv || 0) - (card(b).mv || 0) || card(a).n.localeCompare(card(b).n)); });
    try {
      await poolOpen(t); const [k, k2] = await zet(); await t.is('zonder sortering per mana value', kol, '0,2,0,0,0,0,0', t.f);
      await t.f.locator('.dcols.own>div').nth(1).locator('.sc').first().dragTo(t.f.locator('.dcols.own>div').nth(4), { sourcePosition: { x: 40, y: 8 } }); await t.is('naar kolom 5', kol, '0,1,0,0,1,0,0', t.f); await t.is('onthouden', eigen, `{"${k}":"5"}`, t.f);
      const uit = await t.f.evaluate(() => $('.sl-pool .sc').dataset.peek); await t.f.locator('.sl-pool .sc').first().dragTo(t.f.locator('.dcols.own>div').nth(5), { sourcePosition: { x: 40, y: 8 } }); await t.is('uit de pool meteen in kolom 6', `S.deck.cards['${uit}'] + colOf('${uit}') + ' ' + deckSize(S.deck.cards)`, '16 3', t.f); await t.f.evaluate(k => addToDeck(k, -1), uit);
      await t.f.locator('.sl-deck').getByRole('button', { name: 'Color', exact: true }).click(); await t.is('sorteren: geen eigen kolommen', "document.querySelectorAll('.dcols.own').length", 0, t.f); await t.f.locator('.sl-deck').getByRole('button', { name: 'Color', exact: true }).click(); await t.is('sortering uit: je kolommen zijn er nog', kol, '0,1,0,0,1,0,0', t.f);
      await t.is('bewaard bij het deck', `JSON.stringify(${deck}.place)`, `{"${k}":"5"}`, t.f);
      await t.f.evaluate(k => { addToDeck(k, -1); addToDeck(k, 1); }, k); await t.is('eruit en er weer in: gewoon op mana value', kol, '0,2,0,0,0,0,0', t.f);
      await t.phone(412, 760, async v => {
        await zet(); const punt = (i, q) => t.f.evaluate(([i, q]) => { const r = document.querySelectorAll('.dcols.own>div')[i].querySelector(q).getBoundingClientRect(); return [r.left + r.width / 2, r.top + 10]; }, [i, q]);
      await t.is('alles past op de telefoon', 'document.documentElement.scrollWidth <= innerWidth && (e => e.scrollWidth <= e.clientWidth)($(".deckpane"))', true, t.f); await v.move(await punt(1, '.sc'), await punt(3, '.ch')); await t.is('met de vinger opzij', kol, '0,1,0,1,0,0', t.f); await t.is('niet uit je deck getikt', 'deckSize(S.deck.cards)', 2, t.f);
        const a = await punt(3, '.sc'); await v.move(a, [a[0] + 4, a[1] + 90]); await t.is('omlaag vegen verplaatst niets', kol, '0,1,0,1,0,0', t.f); await t.f.getByRole('button', { name: 'Back to mana value' }).click(); await t.is('terug', kol, '0,2,0,0,0,0', t.f);
      });
    } finally { await poolWeg(t); }
  });

  test('boosters: van elke kleur een common van alleen die kleur', async t => {
    await t.setup({});
    await t.is('in 200 boosters, met ook een landslot', `(() => { const was = [EVERY_COLOR, BOOSTER]; EVERY_COLOR = 'common'; BOOSTER = [...BOOSTER.slice(0, 3), { n: 1, slot: 'Land', from: [['landC', 1]] }];
      try { const r = rngFrom(3), P = boosterPools(); return Array.from({ length: 200 }, () => makeBooster(r, P)).every(b => b && [...'WUBRG'].every(q => b.map(card).some(c => c.r === 'C' && !isLand(c) && c.cols === q)) && isLand(card(b[b.length - 1])) && card(b[b.length - 1]).r === 'C'); } finally { [EVERY_COLOR, BOOSTER] = was; } })()`, true, t.f);
    await t.is('een landslot dat soms iets anders geeft, zegt dat ook', "slotWords([['landC', .5], ['landU', .25], ['C', .17], ['U', .08]]) + '|' + slotWords([['landC', .67], ['landU', .33]])", 'usually common land, sometimes uncommon land, common or uncommon|usually common, sometimes uncommon', t.f);
    // three commons that never fill a colour's own place have to weigh more: without that they come up clearly less often
    await t.is('elke common even vaak', `(() => { const was = EVERY_COLOR; EVERY_COLOR = 'common'; const mk = (k, cols) => ({ k, n: k, t: 'Creature', r: 'C', cols, kost: '' }), extra = ['', 'WU', 'BR'].map((q, i) => mk('zz' + i, q));
      extra.forEach(c => LIB.set(c.k, c)); try { const r = rngFrom(4), P = boosterPools(), n = {}, N = 6000; for (let i = 0; i < N; i++) for (const k of makeBooster(r, P)) n[k] = (n[k] || 0) + 1; const f = P.C.map(k => n[k] / N), g = f.reduce((a, b) => a + b) / f.length;
        return f.every(x => Math.abs(x / g - 1) < .15); } finally { EVERY_COLOR = was; extra.forEach(c => LIB.delete(c.k)); } })()`, true, t.f);
  });

  test('landen met kleuren: filter, focus en Quick deck', async t => {
    await t.setup({});
    const sl = n => t.f.evaluate(n => [...LIB.values()].find(c => c.n === n).k, n), vind = k => `[...'WUBRGMCL'].filter(f => cardMatches(card('${k}'), { q: '', type: '', r: '', cols: new Set(f) })).join('')`;
    const wu = await sl('Pantry by the Sink'), rg = await sl('Oven by the Garden'), los = await sl('Community Kitchen');
    try {
      await t.is('een dual telt als zijn kleuren', vind(wu), 'WUML', t.f);
      await t.is('een land zonder kleur alleen bij land', vind(los), 'L', t.f);
      await t.f.evaluate(() => { S.filt = { ...S.filt, q: 'pantry by the sink', cols: new Set('W') }; go('decks'); }); await t.is('in Cards', `!!$('#pool [data-peek="${wu}"]')`, true, t.f); await t.f.evaluate(() => { S.filt.q = ''; S.filt.cols.clear(); });
      await poolOpen(t); await t.f.evaluate(([a, b]) => { S.deck.pool[a] = S.deck.pool[b] = 1; S.pfilt.cols = new Set('U'); setView('rows'); }, [wu, rg]);
      await t.is('in de pool', `!!$('.sl-pool .sc[data-peek="${wu}"]') + ' ' + !!$('.sl-pool .sc[data-peek="${rg}"]')`, 'true false', t.f);
      await t.f.evaluate(() => { S.pfilt.cols.clear(); setFocus('WU'); }); await t.is('bij wit-blauw blijft hij helder', `['${wu}', '${rg}'].map(k => $('.sl-pool .sc[data-peek="' + k + '"]').classList.contains('uit')).join()`, 'false,true', t.f);
      await t.is('Quick deck neemt alleen de dual van zijn kleuren', `bestDecks().filter(r => r.lands.some(c => c.k === '${wu}')).map(r => r.P).join() + ' ' + bestDecks().filter(r => r.lands.some(c => c.k === '${rg}')).map(r => canonPair(r.P)).join()`, await t.f.evaluate(() => canonPair('WU') + ' ' + canonPair('RG')), t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: kaart voor kaart, drie stapels', async t => {
    await t.setup({});
    try {
      await poolOpen(t); await t.f.getByRole('button', { name: 'One by one', exact: true }).click(); const l = await t.f.evaluate(() => walkList(S.deck)), groot = "$('.wbig').dataset.peek"; await t.is('de eerste', groot, l[0], t.f);
      for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowUp']) await t.f.keyboard.press(k); await t.is('drie keuzes', "Object.entries(S.deck.marks).map(q => q.join()).join(' ')", `${l[0]},y ${l[1]},n ${l[2]},m`, t.f); await t.is('de vierde', groot, l[3], t.f);
      await t.f.getByRole('button', { name: '‹ Previous' }).click(); await t.f.locator('.wknop').getByRole('button', { name: 'Sure' }).click(); await t.is('toch anders', `S.deck.marks['${l[2]}'] + document.querySelectorAll('.wpile.p-y .wst button').length`, 'y2', t.f);
      await t.is('bewaard bij de pool', "Object.values(S.decks).filter(d => d.pool).map(d => Object.keys(d.marks).length).join()", '3', t.f);
      await t.f.getByRole('button', { name: 'Back to building' }).click(); await t.f.locator('.sl-pool select[aria-label="Pile"]').selectOption('n'); await t.is('filteren op een stapel', "[...document.querySelectorAll('.sl-pool .sc')].map(e => e.dataset.peek).join()", l[1], t.f);
      await t.f.evaluate(() => setView('walk')); await t.f.locator('.whead').getByRole('button', { name: /in your deck/ }).click(); await t.is('zeker gaat naar je deck', "Object.keys(S.deck.cards).sort().join()", [l[0], l[2]].sort().join(), t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: versies naast elkaar', async t => {
    await t.setup({});
    try {
      await poolOpen(t); await t.f.evaluate(() => { const k = Object.keys(S.deck.pool).find(k => !isLand(card(k))); addToDeck(k, 1); applyBest(bestDecks()[0]); });
      await t.is('een snel deck wordt een nieuwe versie', "document.querySelectorAll('#slvers .ver').length + ' ' + deckSize(S.deck.cards)", '2 40', t.f); await t.is('de eerste blijft', "Object.values(S.decks).filter(d => d.pool).map(d => deckSize(d.cards)).sort((a, b) => a - b).join()", '1,40', t.f);
      await t.f.getByRole('button', { name: 'Compare' }).click(); await t.is('naast elkaar', "[...document.querySelectorAll('.cmp .dh i')].map(e => +e.textContent).sort((a, b) => a - b).join()", '1,40', t.f);
      await t.is('groene rand = meer dan in de ander', "[...document.querySelectorAll('.cmp')].every((e, i, l) => { const o = new Set([...l[1 - i].querySelectorAll('.rij')].map(q => q.dataset.peek)); return [...e.querySelectorAll('.rij')].every(q => o.has(q.dataset.peek) || q.classList.contains('plus')); })", true, t.f);
      await t.f.locator('.cmp', { has: t.f.locator('.dh i', { hasText: /^1$/ }) }).getByRole('button', { name: 'Continue with this one' }).click(); await t.is('verder met de eerste', "deckSize(S.deck.cards) + ' ' + !!$('.cmp')", '1 false', t.f);
      await t.f.getByRole('button', { name: '+ Version' }).click(); await t.f.getByRole('button', { name: 'Copy of this deck' }).click(); await t.is('een kopie', "document.querySelectorAll('#slvers .ver').length + ' ' + deckSize(S.deck.cards) + ' ' + S.deck.name.split(' · ').pop()", '3 1 version 3', t.f);
      await t.f.evaluate(() => { dropVersion(); }); await t.f.locator('#modal .pri').click(); await t.is('weer weg', "document.querySelectorAll('#slvers .ver').length", 2, t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: hulp en een proefhand, alleen als je het aanvinkt', async t => {
    await t.setup({});
    try {
      await poolOpen(t); await t.f.evaluate(() => { applyBest(bestDecks()[0]); }); await t.is('staat uit', "$('.hck input').checked + ' ' + !!$('.tips')", 'false false', t.f);
      await t.f.locator('.hck input').click(); await t.is('advies en kaarten die passen', "document.querySelectorAll('.tips li').length >= 5 && document.querySelectorAll('.help .rij').length > 0", true, t.f); await t.is('de kans op een kleur', "Math.round(chance(40, 8, 8) * 100)", 86, t.f);
      await t.is('voorgestelde kaarten zijn te spelen', "[...document.querySelectorAll('.help .rij')].every(e => castableIn(card(e.dataset.peek), deckColors(S.deck).join('')))", true, t.f);
      await t.f.getByRole('button', { name: 'Sample hand…' }).click(); await t.is('zeven kaarten', "document.querySelectorAll('.phand > div').length", 7, t.f); await t.f.getByRole('button', { name: 'Draw a card' }).click(); await t.is('en een erbij', "document.querySelectorAll('.phand > div').length", 8, t.f);
      await t.f.evaluate(() => modalClose()); await t.f.locator('.hck input').click(); await t.is('en weer uit', "!!$('.tips')", false, t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: boosters openen, de rare als laatste', async t => {
    await t.setup({});
    try {
      await t.f.evaluate(() => { go('sealed'); S.deck = null; renderSealedView(); }); await t.is('de boosters liggen klaar', "document.querySelectorAll('#v-sealed .dmid :is(.bst,.ppic)').length === SEALED_PACKS", true, t.f); await t.f.locator('#v-sealed .dcode summary').click(); await t.f.locator('#slcode').fill('7'); await t.f.getByRole('button', { name: 'Open the boosters' }).click();
      await t.is('de code telt, de eerste gaat open', "S.deck.seed + ' ' + document.querySelectorAll('.bst.op').length + ' ' + (document.querySelectorAll('.bst').length === SEALED_PACKS)", '7 1 true', t.f); await t.is('de pool is al bewaard', "Object.values(S.decks).filter(d => d.pool).length", 1, t.f);
      const n = await t.f.evaluate(() => S.deck.packs[0].length); await t.is('alles nog dicht', "document.querySelectorAll('.bk').length + ' ' + document.querySelectorAll('.bk.om, .bk[data-peek]').length", n + ' 0', t.f); await t.is('de rare ligt achteraan', "'RM'.includes(card([...document.querySelectorAll('.bk')].pop().k).r)", true, t.f);
      await t.f.locator('.bk').first().click(); await t.is('een open', "document.querySelectorAll('.bk.om').length", 1, t.f); await t.f.getByRole('button', { name: 'Flip all' }).click(); await t.is('allemaal open', "document.querySelectorAll('.bk:not(.om)').length", 0, t.f);
      await t.f.evaluate(() => { go('play'); go('sealed'); }); await t.is('even weg en terug: nog bezig', "document.querySelectorAll('.bk.om').length", n, t.f);
      for (let i = await t.f.evaluate(() => SEALED_PACKS); i > 1; i--) await t.f.getByRole('button', { name: 'Next booster' }).click(); await t.f.getByRole('button', { name: 'See your pool' }).click(); await t.is('daarna je kleuren', "slView() + ' ' + !!S.open + ' ' + !!$('.tg')", 'colors false true', t.f);
    } finally { await poolWeg(t); }
  });

  test('boosterpacks: op tafel, openscheuren, en alles werkt ook zonder', async t => {
    await t.setup({}); const oud = await t.f.evaluate(() => { const o = SET.packs; const art = (a, b) => { const c = document.createElement('canvas'); c.width = 72; c.height = 130; const x = c.getContext('2d'); x.fillStyle = a; x.fillRect(0, 0, 72, 130); x.fillStyle = b; x.fillRect(12, 20, 48, 30); return c.toDataURL(); }; SET.packs = [{ id: '1', n: 'Een', img: art('#264', '#fc6'), d: art('#f40', '#00f') }, { id: '2', n: 'Twee', img: art('#622', '#fc6'), d: art('#f90', '#00f') }]; return o; });
    const kaarten = n => t.f.waitForFunction(q => document.querySelectorAll(q).length > 5, n, { timeout: 20000 });
    try {
      // zonder animaties: plaatjes
      await t.f.evaluate(() => { S.dr = null; go('draft'); drHosting('host'); }); await t.is('plaatjes op tafel', "document.querySelectorAll('#v-draft .dmid .ppic').length + ' ' + document.querySelectorAll('.foil').length", '24 0', t.f); await t.f.evaluate(() => drSet({ n: 6, rounds: 2 })); await t.is('zoveel als er gespeeld worden', "document.querySelectorAll('#v-draft .dmid .ppic').length", 12, t.f); await t.f.evaluate(() => drSet({ n: 8, rounds: 3 }));
      await t.f.evaluate(() => { startDraft({ ...drPrefs(), kind: '', seed: 60515, n: 4, rounds: 2, role: 'draft' }); }); await t.is('meteen de kaarten', "document.querySelectorAll('.dk').length > 5", true, t.f);
      // met animaties; zonder WebGL2 in deze browser moet het net zo goed doorgaan
      await t.f.emulateMedia({ reducedMotion: 'no-preference' }); await t.f.evaluate(() => { S.dr = null; renderDraft(); }); await t.is('packs of plaatjes', "document.querySelectorAll('#v-draft .dmid :is(.foil,.ppics)').length", 1, t.f);
      // eerst worden ze verdeeld, met een plaats per speler; overslaan kan, en daarna begint de tijd
      await t.f.evaluate(() => { startDraft({ ...drPrefs(), kind: '', seed: 60517, n: 4, rounds: 2, role: 'draft' }); S.dr.since = S.dr.since.map(() => 5);
        S.proef = !S.dr.deal || [document.querySelectorAll('.dr-deal .dst').length, document.querySelectorAll('.dr-deal .foil').length, document.querySelectorAll('.dk').length].join(); const b = [...document.querySelectorAll('#v-draft button')].find(e => e.textContent === 'Skip'); if (b) b.click(); if (S.proef === true) S.dr.since = S.dr.since.map(() => 6); });   // in one go: a slow browser skips it by itself
      await t.is('de boosters worden verdeeld', "S.proef === true || S.proef === '4,1,0'", true, t.f); await t.is('daarna begint de tijd', 'S.dr.since.every(x => x > 5)', true, t.f);
      await t.is('verdeeld', "!!S.dr.deal + ' ' + $('#v-draft').classList.contains('dr-pick')", 'false true', t.f); await t.is('verder met een draft: niet nog eens', '!!openDraft(S.dr.id, S.dr.doc).deal', false, t.f);
      await t.f.evaluate(() => { startDraft({ ...drPrefs(), kind: 'winston', seed: 60518, n: 2, rounds: 2, role: 'draft' }); }); await t.f.waitForFunction(() => $('#v-draft .wl') && !S.dr.deal, null, { timeout: 20000 }); await t.is('winston: op een stapel, en dan de beurt', "document.querySelectorAll('.wp').length > 2", true, t.f);
      await t.f.evaluate(() => { startDraft({ ...drPrefs(), kind: '', seed: 60516, n: 4, rounds: 2, role: 'draft' }); renderDraft(); }); await kaarten('.dk'); await t.is('ronde is open', 'S.dr.torn[0]', 1, t.f);
      await t.f.evaluate(() => { drTake(S.dr.g.pack(S.dr.me)[0].k); }); await t.is('volgende booster scheurt niet', "document.querySelectorAll('.dpick .foil').length + ' ' + (document.querySelectorAll('.dk').length > 5)", '0 true', t.f);
      await t.f.evaluate(() => { go('sealed'); S.deck = { id: null, name: 'Sealed 7', cards: {}, ...makeSealed(7) }; S.deckDirty = true; openPacks(S.deck); }); await kaarten('.bk'); await t.is('een booster open', "S.open.i + ' ' + document.querySelectorAll('.bst.pic').length", '0 ' + await t.f.evaluate(() => SEALED_PACKS), t.f);
      await t.f.evaluate(() => { PK.dead = true; S.dr = null; go('draft'); drHosting('host'); }); await t.is('beeld kwijt: plaatjes', "document.querySelectorAll('#v-draft .dmid .ppic').length", 24, t.f);
    } finally { await t.f.emulateMedia({ reducedMotion: process.env.ANIMATIES ? 'no-preference' : 'reduce' }); await t.f.evaluate(o => { SET.packs = o; PK.dead = false; PK.key = ''; S.dr = null; go('cards'); return drStand(); }, oud); await t.f.evaluate(async () => { for (const d of (await S.db.collection('drafts').get()).docs) if ([60515, 60516, 60517, 60518].includes(d.data().seed)) await S.db.doc('drafts/' + d.id).delete().catch(() => {}); }); await poolWeg(t); }
  });

  test('best of three: wisselen tussen de potjes, en klaar bij twee gewonnen', async t => {
    await t.setup({}); const id = t.id + 'bo3', kaart = p => p.locator('#v-play .gcard', { hasText: id }), st = `(l => [l.status, scoreOf(l), l.w || ''].join())(S.lobbies['${id}'])`, stop = async () => { for (const p of [t.f, t.o]) await p.evaluate(() => { if (modalClose) modalClose(); }); };
    try {
      for (const p of [t.f, t.o]) await p.evaluate(async id => { const x = makeSealed(7), cards = { basic_G: 17 }; for (const k of Object.keys(x.pool).filter(k => !isLand(card(k))).slice(0, 23)) cards[k] = 1; await deckRef(id + S.name).set({ name: 'Deck ' + S.name, by: S.name, cards, ...x, updated: 1 }); go('play'); }, id);
      const tab = await t.o.evaluate(() => [S.tab, S.uid, S.name]);
      await t.f.evaluate(async ([id, [tab, uid, name]]) => { await S.db.doc('lobby/' + id).set({ title: id, created: 4, status: 'lobby', host: S.tab, hostUid: S.uid, seats: { a: { tab: S.tab, uid: S.uid, name: S.name, deck: id + S.name, deckName: 'D', ready: true }, b: { tab, uid, name, deck: id + name, deckName: 'D', ready: true } } }); tellLobby(id); }, [id, tab]);
      await t.is('gewoon is best of one', `isMatch(S.lobbies['${id}'])`, false, t.f); await kaart(t.f).getByRole('button', { name: 'Best of three' }).click(); await t.is('de ander ziet het', `isMatch(S.lobbies['${id}'])`, true, t.o);
      await kaart(t.f).getByRole('button', { name: 'Start game' }).click(); for (const p of [t.f, t.o]) await t.is('potje 1', '[S.gid, G && G.no].join()', id + ',1', p); await stop();
      await t.f.evaluate(() => finishGame('a', 'test')); await t.is('nog niet voorbij', st, 'lobby,1–0,', t.o);
      for (const p of [t.f, t.o]) await p.getByRole('button', { name: 'Game 2: swap cards' }).last().click();
      const uit = await t.f.locator('.mdeck .rij').first().getAttribute('data-peek'); await t.f.locator('.mdeck .rij').first().click(); await t.is('39 is te weinig', "$('.mdeck .dh i').textContent", '39', t.f); const erin = await t.f.locator('.mpool .rij:not(.min)').first().getAttribute('data-peek'); await t.f.locator('.mpool .rij:not(.min)').first().click();
      await t.is('een eruit, een erin', "document.querySelectorAll('.mswap .rij').length + ' ' + $('.mdeck .dh i').textContent", '2 40', t.f); await t.o.locator('.mswap select').selectOption('second'); await t.is('de verliezer kiest', `S.lobbies['${id}'].seats.b.go`, 'second', t.f);
      await t.f.getByRole('button', { name: 'Ready for game 2' }).click(); await t.is('de ander ziet dat', "$('.mwho.r .small').textContent", 'ready', t.o); await t.o.getByRole('button', { name: 'Ready for game 2' }).click();
      for (const p of [t.f, t.o]) await t.is('potje 2 begint vanzelf', '[S.gid, G && G.no, !!MATCHW].join()', id + ',2,false', p); await t.is('met de wissel, en de winnaar begint', `(l => [l.length, l.filter(c => c.k === '${erin}').length > 0, l.filter(c => c.k === '${uit}').length, G.turn.first].join())(Object.values(G.cards).filter(c => c.o === 'a'))`, '40,true,0,a', t.f);
      await t.is('het bewaarde deck blijft', `S.decks['${id}' + S.name].cards['${uit}']`, 1, t.f); await stop();
      await t.f.evaluate(() => finishGame('b', 'vergissing')); await t.is('gelijk', st, 'lobby,1–1,', t.f); await t.f.evaluate(() => resumeGame()); await t.is('toch doorspelen: de stand gaat terug', st, 'play,1–0,', t.f);
      await t.f.evaluate(() => finishGame('a', 'test')); await t.is('twee gewonnen', st, 'done,2–0,a', t.o); await t.is('beide potjes in de uitslagen', `Object.values(S.results).filter(x => x.match && x.match.startsWith('${id}')).map(x => x.no + x.w).sort().join() + ' ' + new Set(Object.values(S.results).filter(x => x.match && x.match.startsWith('${id}')).map(x => x.match)).size`, '1a,2a 1', t.f);
      await t.f.evaluate(id => rematch(id), id); await t.is('nog een keer: weer vanaf nul', st, 'lobby,0–0,', t.f);
    } finally {
      await stop(); await t.f.evaluate(async id => { for (const [r, x] of Object.entries(S.results)) if (r.startsWith(id)) await S.db.doc('uitslagen/' + r).delete(); await S.db.doc('lobby/' + id).delete(); await S.db.doc('games/' + id).delete(); }, id);
      for (const p of [t.f, t.o]) { await p.evaluate(async ([id, g]) => { await deckRef(id + S.name).delete(); openGame(g); }, [id, t.id]); await p.waitForFunction(() => S.view === 'game' && G && !S.spect); }
    }
  });

  test('telefoon: sealed openen, kleuren, kaart voor kaart en versies', async t => {
    const breed = 'document.documentElement.scrollWidth <= innerWidth';
    await t.phone(412, 760, async v => {
      try {
        await poolOpen(t); await t.f.evaluate(() => openPacks(S.deck)); await v.tap('.bk'); await t.is('een kaart om', "document.querySelectorAll('.bk.om').length", 1, t.f); await t.is('past', `${breed} && (e => e.scrollHeight <= e.clientHeight + 1)($('.cloth2'))`, true, t.f);
        await t.f.evaluate(() => donePacks()); await t.is('kleuren past', `${breed} && document.querySelectorAll('.ktl').length === 5 && !document.querySelector('.kols')`, true, t.f);
        await t.f.evaluate(() => setView('walk')); await t.is('kaart voor kaart past', `${breed} && (e => e.scrollHeight <= e.clientHeight + 1)($('#v-sealed'))`, true, t.f);
        const b = await t.f.evaluate(() => { const r = $('.wbig').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await v.move(b, [b[0] + 130, b[1]]); await t.is('naar rechts vegen = zeker', "Object.values(S.deck.marks).join()", 'y', t.f); await v.move(b, [b[0] - 130, b[1]]); await t.is('naar links = niet', "Object.values(S.deck.marks).join()", 'y,n', t.f);
        await t.f.evaluate(() => { applyBest(bestDecks()[0]); applyBest(bestDecks()[1]); }); await t.is('twee versies', "versionsOf(S.deck).length", 2, t.f); await t.f.evaluate(() => { S.cmp = versionsOf(S.deck).map(q => q[0]).slice(0, 2); renderSealed(); }); await t.is('versies past', `${breed} && document.querySelectorAll('.cmp').length === 2`, true, t.f);
      } finally { await poolWeg(t); }
    });
  });

  test('sealed: het deck sorteren, en blijven waar je was', async t => {
    await t.setup({});
    const kop = "[...document.querySelectorAll('.sl-deck .ch, .sl-deck h3')].map(e => e.textContent.trim().replace(/ \\(\\d+\\)$/, '')).join()", kies = name => t.f.locator('.sl-deck').getByRole('button', { name, exact: true }).click(), tel = "[...document.querySelectorAll('.sl-deck .dcols .ch')].reduce((a, e) => a + +/\\((\\d+)\\)/.exec(e.textContent)[1], 0)";
    try {
      await t.f.evaluate(() => { go('sealed'); S.deck = { id: null, name: 'Sealed 7', cards: {}, ...makeSealed(7) }; renderSealed(); applyBest(bestDecks()[0]); });
      const n = await t.f.evaluate(() => deckSize(S.deck.cards)); await t.is('eerst op mana value', kop, '0–1,2,3,4,5,6+,Lands', t.f);
      for (const [name, by] of [['Color', 'kleur'], ['Type', 'type'], ['Rarity', 'rarity']]) {
        await kies(name); await t.is(name + ': alle kaarten staan erin', tel, n, t.f);
      await t.is(name + ': elke kaart in zijn kolom', `[...document.querySelectorAll('.sl-deck .dcols>div')].every(d => { const l = [...d.querySelectorAll('.sc')].map(e => card(e.dataset.peek)); return new Set(l.map(c => isLand(c) ? 'L' : DSORT.${by}[1](c))).size === 1; })`, true, t.f);
      }
      await kies('Creatures apart'); await t.is('creatures eerst', "[...document.querySelectorAll('.sl-deck .dcols')].map(d => [...d.querySelectorAll('.sc')].every(e => isCreature(card(e.dataset.peek)))).join()", 'true,false', t.f); await t.is('nog steeds alles', tel, n, t.f);
      await t.f.evaluate(() => { $('.sl-pool .sl-body').scrollTop = 90; addToDeck($('.sl-pool .sc').dataset.peek, 1); }); await t.is('de pool springt niet terug', "$('.sl-pool .sl-body').scrollTop", 90, t.f);
      await t.is('bewaard', "JSON.parse(store.get('mtgkit.prefs')).dsort", 'rarity', t.f);
    } finally { await poolWeg(t); }
  });

  test('sealed: de pool sorteren en filteren', async t => {
    await t.setup({});
    const bar = t.f.locator('.sl-pool'), kies = name => bar.getByRole('button', { name, exact: true }).click(), rij = "[...document.querySelectorAll('.sl-pool .rh b, .sl-pool h3')].map(e => e.lastChild.textContent.trim().replace(/ \\(\\d+\\)$/, '')).join()";
    const tel = "[...document.querySelectorAll('.sl-pool .sc')].reduce((a, e) => a + (e.querySelector('.xn') ? +e.querySelector('.xn').textContent.slice(1) : 1), 0)", elke = f => `[...document.querySelectorAll('.sl-pool .sc')].every(e => { const c = card(e.dataset.peek); return ${f}; })`;
    try {
      await t.f.evaluate(() => { go('sealed'); S.deck = { id: null, name: 'Sealed 7', cards: {}, ...makeSealed(7) }; renderSealed(); });
      const n = await t.f.evaluate(() => deckSize(S.deck.pool)); await t.is('eerst per kleur, alles erin', tel, n, t.f); await t.is('kleuren op een rij', rij + ".startsWith('White,Blue,Black,Red,Green')", true, t.f);
      await kies('Rarity'); await t.is('per rarity', rij + ".replace('Mythics,', '')", 'Rares,Uncommons,Commons,Lands', t.f); await t.is('alles', tel, n, t.f);
      await kies('Creatures apart'); await t.is('creatures op een eigen rij', rij + ".split(',').filter(x => /Creat|Other/.test(x)).join()", 'Creatures,Other spells and lands', t.f); await t.is('nog steeds alles', tel, n, t.f);
      await kies('Mana value'); await t.is('op mana value', rij, 'Creatures,Other spells,Lands', t.f); await t.is('alles', tel, n, t.f); await t.is('het deck houdt zijn eigen keuze', "document.querySelectorAll('.sl-deck .dsort .on').length + deckSort()", '0', t.f);
      await kies('Type'); await t.is('per type', rij + ".split(',')[0]", 'Creatures', t.f); await t.is('alles', tel, n, t.f);
      await bar.locator('.cfil button').nth(3).click(); await bar.locator('select').first().selectOption('creature'); await t.is('alleen rode creatures', elke("c.cols.includes('R') && isCreature(c)"), true, t.f); await t.is('met het aantal', `$('.sl-pool .sl-head').textContent.includes(${tel} + ' of ${n} cards')`, true, t.f);
      const eerste = await t.f.evaluate(() => { const k = $('.sl-pool .sc').dataset.peek; addToDeck(k, 1); return card(k).n; }); await t.is('de filters blijven na een kaart', elke("c.cols.includes('R') && isCreature(c)") + ' && !!S.pfilt.type', true, t.f); await t.f.evaluate(() => { S.deck.cards = {}; renderSealed(); });
      await bar.locator('input[type=search]').click(); await t.f.locator('.sl-pool input[type=search]').pressSequentially(eerste); await t.is('zoeken op naam, en je kunt doortypen', "[...document.querySelectorAll('.sl-pool .sc')].map(e => card(e.dataset.peek).n).join() + ' ' + (document.activeElement.type === 'search')", eerste + ' true', t.f);
      await t.f.evaluate(() => { const q = $('.sl-pool input[type=search]'); q.setSelectionRange(1, 2); refreshView(); }); await t.is('ook als er iets binnenkomt', "(q => q.value + q.selectionStart + q.selectionEnd)(document.activeElement)", eerste + '12', t.f);
      await bar.locator('input[type=search]').fill('bestaat niet'); await t.is('niets gevonden', "$('.sl-pool .sl-cards').textContent", 'No cards in your pool with these filters.', t.f);
      await kies('Clear filters'); await t.is('alles weer terug', tel, n, t.f);
    } finally { await poolWeg(t); }
  });

  test('uitgezette kaarten: alleen de eigenaar ziet ze nog', async t => {
    await t.setup({});
    const k = await t.f.evaluate(() => [...LIB.values()].filter(c => c.cols === 'G' && isCreature(c) && !/Token/.test(c.t)).sort((a, b) => b.mv - a.mv)[0].k), eigenaar = aan => t.f.evaluate(aan => { S.owner = aan; renderView(); }, aan), was = await t.f.evaluate(() => S.owner);
    const inKaarten = `!!$('#pool [data-peek="${k}"]')`, inSealed = `!!$('.sl-pool [data-peek="${k}"]')`;
    try {
      await t.f.evaluate(() => { go('decks'); }); await eigenaar(false); await t.is('eerst gewoon te zien', inKaarten, true, t.f);
      await t.f.evaluate(k => S.db.doc('uit/' + k).set({ n: 'x', at: 1 }), k); await t.is('weg uit Kaarten', inKaarten, false, t.f);
      await t.is('niet in een snel deck', `[...Array(20)].some(() => { quickDeck(['G', 'R']); return S.deck.cards['${k}']; })`, false, t.f);
      await t.f.evaluate(k => { go('sealed'); S.deck = { id: null, name: 'P', cards: {}, pool: { [k]: 2, basic_G: 1 }, packs: [[k, k, 'basic_G']], seed: 1 }; renderSealed(); }, k); await t.is('weg uit een oude pool', inSealed, false, t.f);
      await t.f.evaluate(() => { showPacks(S.deck); }); await t.is('weg uit de boosters', `document.querySelectorAll('#modal [data-peek="${k}"]').length + ' ' + document.querySelectorAll('#modal [data-peek]').length`, '0 1', t.f); await t.f.evaluate(() => modalClose());
      await eigenaar(true); await t.is('de eigenaar ziet hem in de pool', inSealed, true, t.f); await t.f.evaluate(() => { S.deck = null; go('decks'); }); await t.is('en in Kaarten, als uit', `$('#pool [data-peek="${k}"]').classList.contains('off')`, true, t.f);
    } finally { await t.f.evaluate(([k, id, was]) => { S.db.doc('uit/' + k).delete(); S.owner = was; S.bufs = {}; S.deck = null; S.deckDirty = false; openGame(id); }, [k, t.id, was]); await t.is('weer aan', `S.off.has('${k}')`, false, t.f); await t.is('terug aan tafel', "S.view === 'game' && !!G", true, t.f); }
  }, { apart: true });

  const draftWeg = async t => { await t.f.evaluate(async id => { S.dr = null; S.tafel = S.drHost = ''; delete S.prefs.draft; openGame(id); for (const d of (await S.db.collection('drafts').get()).docs) if (JSON.stringify(d.data()).includes(S.uid)) await S.db.doc('drafts/' + d.id).delete().catch(() => {}); }, t.id); await t.is('terug aan tafel', "S.view === 'game' && !!G", true, t.f); };

  test('draft: zelf meedoen, blijven waar je was, en het deck bouwen', async t => {
    try {
      const pick = () => t.f.evaluate(() => { const dr = S.dr; drTake(dr.g.pack(dr.me)[0].k); });
      await t.f.evaluate(() => { S.prefs.draft = { n: 6, rounds: 2 }; go('draft'); drHosting('host'); }); await t.is('zes plaatsen', "document.querySelectorAll('#v-draft .dst').length", 6, t.f);
      await t.f.locator('#v-draft .dcode summary').click(); await t.f.locator('#drcode').fill('77'); await t.f.getByRole('button', { name: 'Start the draft' }).click(); const n = await t.f.evaluate(() => S.dr.g.pack(S.dr.me).length);
      await t.is('de code is weer dicht', '!!S.codeOpen', false, t.f); await t.is('een booster zonder basics', "document.querySelectorAll('.dk').length === drSize() && S.dr.g.pack(S.dr.me).every(k => !k.basic)", true, t.f); await t.is('de bots zijn geheim', "/Forcer|Signal reader|Beginner/.test($('#v-draft').textContent)", false, t.f);
      await t.f.locator('.dk').nth(1).click(); await t.is('nog niet gepakt', 'drPicks(S.dr, S.dr.me).length', 0, t.f); await t.f.keyboard.press('Enter'); await t.is('gepakt', "$('.dr-pick h2').textContent", 'Pack 1 · pick 2', t.f);
      await t.f.locator('.dk').first().dblclick(); await t.is('dubbelklik pakt ook', 'drPicks(S.dr, S.dr.me).length', 2, t.f); await t.is('elke booster één kaart kleiner', "document.querySelectorAll('.dk').length", n - 2, t.f);
      const k = await t.f.evaluate(() => drPicks(S.dr, S.dr.me)[0]); await t.f.evaluate(k => placeCard(k, '6'), k); await t.is('zelf in een andere kolom', `!!document.querySelector('.dmine [data-col="6"] [data-peek="${k}"]')`, true, t.f);
      await t.is('bewaard', "Object.values(S.drafts).some(d => d.seed === 77 && d.status === 'run' && Object.values(d.p).every(p => p.split(' ').length >= 2))", true, t.f);
      const voor = await t.f.evaluate(() => JSON.stringify(S.dr.g.pack(S.dr.me).map(c => c.k))); await t.f.getByRole('button', { name: 'Leave' }).click(); await t.f.getByRole('button', { name: 'Continue' }).click(); await t.is('later verder met dezelfde booster', 'JSON.stringify(S.dr.g.pack(S.dr.me).map(c => c.k))', voor, t.f);
      while (!await t.f.evaluate(() => S.dr.g.over)) await pick();
      await t.is('iedereen evenveel kaarten', '[...new Set(S.dr.g.bots.map(b => b.pool.length))].join()', String(n * 2), t.f); await t.is('nu zie je de bots', "document.querySelectorAll('.dtb:not(.hd)').length + ' ' + /Forcer|Signal reader/.test($('#v-draft').textContent)", '6 true', t.f);
      await t.is('bots met een legaal deck', '[0, 1, 2, 3, 4, 5].filter(s => s !== S.dr.me).every(s => { const d = drDeck(S.dr, s), p = drCount(drPicks(S.dr, s)); return deckSize(d.cards) === 40 && Object.entries(d.cards).every(([k, n]) => card(k).basic || n <= (p[k] || 0)); })', true, t.f);
      await t.f.getByRole('button', { name: 'Draft log' }).click(); await t.is('de log begint bij jouw eerste pick', "$('.drd.on').textContent.includes('Your pick')", true, t.f); await t.f.locator('.dst').nth(1).click(); await t.is('waarom een bot iets pakt', "$('.drd.on small').textContent.startsWith('power')", true, t.f); await t.f.getByRole('button', { name: 'Back' }).click();
      await t.f.getByRole('button', { name: 'Build my deck' }).first().click(); await t.is('de deckbouwer met je picks', "S.view + ' ' + (S.deck.name === poolBase(S.deck)) + ' ' + deckSize(S.deck.pool)", 'sealed true ' + n * 2, t.f);
      await t.f.evaluate(() => applyBest(bestDecks()[0])); await t.is('bewaard bij de draft', "Object.values(S.decks).some(d => d.draft && d.seed === 77 && deckSize(d.cards) === 40)", true, t.f);
      await t.f.getByRole('button', { name: 'Back to the draft' }).click(); await t.is('je deck staat in het overzicht', "$('.dtb.on').textContent.includes('Open my deck')", true, t.f);
    } finally { await poolWeg(t); await draftWeg(t); }
  });

  test('draft: alleen bots, met dezelfde code dezelfde boosters', async t => {
    try {
      await t.f.evaluate(() => { S.prefs.draft = { n: 8, rounds: 3, mix: false, bots: { forcer: 3 } }; go('draft'); }); await t.f.getByRole('button', { name: 'Watch bots draft' }).click(); await t.f.locator('#v-draft .dcode summary').click(); await t.f.locator('#drcode').fill('5'); await t.f.getByRole('button', { name: 'Run the draft' }).click();
      await t.is('drie forcers gekozen', "S.dr.g.over + ' ' + (S.dr.doc.seats.filter(s => s.bot === 'forcer').length >= 3)", 'true true', t.f); await t.is('niet in de database', 'Object.values(S.drafts || {}).filter(d => JSON.stringify(d).includes(S.uid)).length', 0, t.f);
      const zelfde = await t.f.evaluate(() => { const o = { seed: 5, n: 8, rounds: 3, bots: ['forcer', 'forcer', 'forcer'], players: [] }, a = openDraft('', makeDraft(o)), l = d => JSON.stringify(d.g.bots.map(b => b.pool.map(c => c.k))); return l(a) === l(S.dr) && JSON.stringify(makeDraft({ ...o, bots: [] }).packs) === JSON.stringify(S.dr.doc.packs); }); await t.is('zelfde code, zelfde draft', String(zelfde), true, t.f);
      await t.f.getByRole('button', { name: 'Pick ›' }).click(); await t.is('een pick verder', "$('#v-draft .mut').textContent", 'Pack 1 · pick 2', t.f); await t.is('de keuze van de bot staat bovenaan', "$('.dlist .drd').matches('.on')", true, t.f);
      await t.f.getByRole('button', { name: 'Statistics' }).click(); await t.f.evaluate(() => drStatRun(S.dr, 4)); await t.is('vier drafts geteld', "DST.todo + ' ' + DST.n + ' ' + DST.decks + ' ' + Object.values(DST.cards).reduce((a, q) => a + q.n, 0)", '0 4 32 ' + 4 * 8 * 3 * await t.f.evaluate(() => drPackSize(S.dr)), t.f);
      await t.is('vroegst gepakt bovenaan', "(l => l.length > 5 && l.every((x, i) => !i || x >= l[i - 1]))([...document.querySelectorAll('.dsr:not(.hd) > :nth-child(3)')].map(e => +e.textContent))", true, t.f); await t.f.locator('.dslist').getByRole('button', { name: 'Rare', exact: true }).click(); await t.is('alleen rares', "[...document.querySelectorAll('.dsr .dkl')].every(e => card(e.dataset.peek).r === 'R')", true, t.f);
      await t.f.getByRole('button', { name: 'Decks' }).click(); await t.f.getByRole('button', { name: 'View deck' }).first().click(); await t.f.getByRole('button', { name: 'Save with my decks' }).click(); await t.is('deck van een bot bewaard', "Object.values(S.decks).some(d => /\\(draft bot\\)/.test(d.name) && !d.pool)", true, t.f);
    } finally { await t.f.evaluate(async () => { if (modalClose) modalClose(); for (const [id, d] of Object.entries(S.decks)) if (/\(draft bot\)/.test(d.name)) await deckRef(id).delete().catch(() => {}); }); await draftWeg(t); }
  });

  test('draft: een lopende draft staat voorop, tot je deck af is', async t => {
    const kop = "[...document.querySelectorAll('.dlt b')].map(e => e.textContent).join()", groot = "[...document.querySelectorAll('#v-draft .dmid .pri')].map(e => e.textContent).join()", terug = () => t.f.evaluate(() => { S.dr = null; go('draft'); });
    try {
      await t.f.evaluate(() => { S.prefs.draft = { n: 2, rounds: 2 }; go('draft'); }); await t.is('niets lopends: hosten staat groot', `${groot} + ${kop}`, 'Host a draft', t.f);
      await t.f.evaluate(() => { startDraft({ ...drPrefs(), role: 'draft' }); for (let i = 0; i < 3; i++) drTake(S.dr.g.pack(S.dr.me)[0].k); }); const id = await t.f.evaluate(() => S.dr.id); await t.is('bewaard', `((S.drafts['${id}'] || {}).p || {})[S.dr.me] ? S.drafts['${id}'].p[S.dr.me].split(' ').length : 0`, 3, t.f); await terug();
      await t.is('nu staat die draft voorop', `${kop} + ' ' + ${groot} + ' ' + $('.dlt span').textContent + ' ' + document.querySelectorAll('.dfan > span').length`, 'You’re in a draft Continue Pack 1, pick 4 · Booster draft with 1 bot 3', t.f); await t.is('open drafts staan boven hosten', "$('.dopn').getBoundingClientRect().top < $('.dkl2').getBoundingClientRect().top && $('.dopn h3').textContent", 'Join an open draft', t.f); await t.is('de tafel in het klein, met jou onderaan', "[document.querySelectorAll('.dmini .avt').length, $('.dmini').getAttribute('aria-label'), [...document.querySelectorAll('.dmini > i')].every(e => e.classList.contains('on') || e.getBoundingClientRect().top < $('.dmini .on').getBoundingClientRect().top)].join('|')", await t.f.evaluate(() => { const d = S.drafts[Object.keys(S.drafts).find(id => drLive([id, S.drafts[id]]) && drSeat(S.drafts[id]) >= 0)]; return `2|The table: ${d.seats.map(q => (q.bot ? drName(q) : 'you')).join(', ')}|true`; }), t.f); await t.is('hosten kan nog, onderin en met boosters', "[...document.querySelectorAll('.dkl2 button')].map(e => e.textContent).join()", 'Host a draft,Watch bots draft', t.f);
      await t.f.getByRole('button', { name: 'Continue' }).click(); await t.is('en je gaat verder', "!!S.dr && $('.dr-pick h2').textContent", 'Pack 1 · pick 4', t.f); await t.f.evaluate(() => { while (S.dr.g.pack(S.dr.me)) drTake(S.dr.g.pack(S.dr.me)[0].k); }); await t.is('klaar', `S.drafts['${id}'].status`, 'done', t.f); await terug();
      await t.is('je deck moet nog', `${kop} + ' ' + ${groot}`, 'Your deck isn’t finished yet Continue', t.f); await t.f.evaluate(id => deckRef('ld' + id).set({ name: 'Klaar', pool: { basic_G: 1 }, cards: { basic_G: 40 }, draft: id, seed: 1, updated: Date.now() }), id); await t.is('deck bewaard', `!!S.decks['ld${id}']`, true, t.f); await terug();
      await t.is('deck af: hij staat bij je drafts', `${groot} + ${kop} + document.querySelectorAll('.dmy .mdk').length`, 'Host a draft1', t.f); await t.f.evaluate(id => deckRef('ld' + id).delete(), id);
    } finally { await draftWeg(t); }
  });

  test('draft: na Start zegt eerst iedereen aan tafel dat hij klaar is', async t => {
    const vraag = "(($('#drklaar b') || {}).textContent || '')", midden = "$('#v-draft .dmid > b').textContent", bezig = '!!S.dr', knop = (p, name) => p.getByRole('button', { name, exact: true }).click();
    try {
      await t.f.evaluate(() => { S.prefs.draft = { n: 4, rounds: 2 }; go('draft'); drHosting('host'); }); await t.is('de tafel staat er', '!!S.tafel', true, t.f); const id = await t.f.evaluate(() => S.tafel), [een, twee] = [await t.f.evaluate(() => S.name), await t.o.evaluate(() => S.name)];
      await t.is('ook bij de ander', `!!S.drafts['${id}']`, true, t.o); await t.o.evaluate(id => joinTable(id), id); await t.is('allebei aan tafel', "document.querySelectorAll('.dst .avt').length", 2, t.f); await t.o.evaluate(() => go('cards'));
      await knop(t.f, 'Start the draft'); await t.is('de vraag komt, ook op een andere pagina', `${vraag} + ' ' + document.title.startsWith('Ready?')`, een + ' is starting the draft true', t.o); await t.is('de starter hoeft niets te zeggen', vraag, '', t.f); await t.is('en ziet op wie het wachten is', `${midden} + ' ' + [...document.querySelectorAll('.dst .avt')].map(e => e.closest('.dst').querySelector('.dtag').textContent).sort().join()`, `Waiting for ${twee} Not ready yet,Ready`, t.f);
      await t.is('de instellingen liggen vast', "$('#v-draft .dset').disabled", true, t.f); await t.is('er is nog niets begonnen', bezig, false, t.f);
      await knop(t.f, 'Cancel'); await t.is('afgeblazen: de vraag is weg', `${vraag} + document.title.startsWith('Ready?')`, 'false', t.o); await t.is('en de tafel staat er nog', "!!$('#v-draft .dmid .pri') && !$('#v-draft .dset').disabled", true, t.f);
      await t.o.evaluate(id => openGame(id), t.id); await knop(t.f, 'Start the draft'); await t.is('de vraag komt ook tijdens een potje, en niet over je hand', "(r => S.view === 'game' && !!r && r.bottom < innerHeight / 2)($('#drklaar') && $('#drklaar').getBoundingClientRect())", true, t.o); await knop(t.o, 'I’m ready'); await t.is('je potje blijft staan', 'S.view', 'game', t.o); await t.o.evaluate(() => go('draft')); for (const p of [t.f, t.o]) await t.is('allebei klaar: hij begint', "$('.dr-pick h2').textContent + ' ' + S.dr.doc.seats.filter(s => !s.bot).length", 'Pack 1 · pick 1 2', p); await t.is('de vraag is weg', vraag, '', t.o);
      await draftWeg(t); await t.o.evaluate(() => { S.dr = null; S.drLeft = ''; }); await t.f.evaluate(() => { S.drLeft = ''; go('draft'); drHosting('host'); }); await t.is('nog een tafel', '!!S.tafel', true, t.f); const id2 = await t.f.evaluate(() => S.tafel); await t.is('ook daar', `!!S.drafts['${id2}']`, true, t.o); await t.o.evaluate(id => joinTable(id), id2); await t.is('weer samen', "document.querySelectorAll('.dst .avt').length", 2, t.f);
      await knop(t.f, 'Start the draft'); await t.is('weer de vraag', vraag, een + ' is starting the draft', t.o); await t.o.locator('#drklaar').getByRole('button', { name: 'Leave table' }).click(); await t.is('de ander gaat weg: er begint niets vanzelf', `!S.dr && !!$('#v-draft .dmid .pri') && document.querySelectorAll('.dst .avt').length`, 1, t.f); await t.is('en de vraag is weg', vraag, '', t.o);
      await t.o.evaluate(id => joinTable(id), id2); await t.is('terug aan tafel', "document.querySelectorAll('.dst .avt').length", 2, t.f); await knop(t.f, 'Start the draft'); await knop(t.f, 'Start without ' + twee); await t.is('zonder de ander: meteen met bots', "!!S.dr && S.dr.doc.seats.filter(s => s.bot).length", 7, t.f); await t.is('de ander heeft geen plaats en geen vraag meer', `${vraag} + S.tafel + !!S.dr`, 'false', t.o);
    } finally { await draftWeg(t); }
  });

  test('draft: samen aan een tafel, boosters geven door, en wat je van elkaar ziet', async t => {
    try {
      const pak = p => p.evaluate(() => drTake(S.dr.g.pack(S.dr.me)[0].k)), samen = "JSON.stringify(S.dr.g.bots.map(b => b.pool.map(c => c.k)))";
      await t.f.evaluate(() => { S.prefs.draft = { n: 4, rounds: 2 }; go('draft'); drHosting('host'); }); await t.o.evaluate(() => go('draft'));
      await t.is('de tafel staat er', '!!S.tafel', true, t.f); const tafel = await t.f.evaluate(() => S.tafel); await t.is('ook bij de ander', `!!S.drafts['${tafel}'] && !!$('#v-draft .dopn .tkaart')`, true, t.o); await t.o.evaluate(id => joinTable(id), tafel); await t.is('allebei aan tafel', "document.querySelectorAll('.dst .avt').length", 2, t.f); await t.is('alleen de starter kiest', "$('.dset').disabled + ' ' + !!$('#v-draft .dmid .pri')", 'true false', t.o);
      await t.f.getByRole('button', { name: '4', exact: true }).first().click(); await t.is('de ander ziet de instelling', "$('.dhd .mut').textContent.startsWith('4 boosters')", true, t.o); await t.f.getByRole('button', { name: '2', exact: true }).first().click(); await t.is('terug', "$('.dhd .mut').textContent.startsWith('2 boosters')", true, t.o);
      await t.f.getByRole('button', { name: 'Start the draft' }).click(); await t.o.getByRole('button', { name: 'I’m ready' }).click(); for (const p of [t.f, t.o]) await t.is('iedereen gaat mee', "$('.dr-pick h2').textContent + ' ' + S.dr.doc.seats.filter(s => !s.bot).length", 'Pack 1 · pick 1 2', p);
      for (let i = 0; i < 5 && await t.f.evaluate(() => !!S.dr.g.pack(S.dr.me)); i++) await pak(t.f); await t.is('de ander is te langzaam', "$('.dwt > b').textContent.startsWith('Waiting for ')", true, t.f); await t.is('daar liggen boosters te wachten', "+$('.dstrip .on .dbdg').textContent > 1", true, t.o);
      await pak(t.o); await t.is('en je kunt weer', "document.querySelectorAll('.dk').length > 0", true, t.f);
      await t.o.evaluate(() => { S.dr = null; go('cards'); }); while (await t.f.evaluate(() => !!S.dr.g.pack(S.dr.me))) await pak(t.f); await t.f.evaluate(() => { S.dr.since = S.dr.since.map(() => 0); renderDraft(); });
      await t.f.locator('.dwt button').click(); await t.is('een bot neemt de plaats over', "Object.values(S.dr.doc.auto || {}).filter(Boolean).length + ' ' + !!$('.dk')", '1 true', t.f); for (let i = 0; i < 3; i++) await pak(t.f);
      await t.o.evaluate(() => go('draft')); await t.o.getByRole('button', { name: 'Continue' }).click(); await t.is('terug op je eigen plaats', "Object.values(S.dr.doc.auto || {}).filter(Boolean).length + ' ' + S.dr.g.seats[S.dr.me].bot", '0 false', t.o); await t.is('en bij de ander ook', "Object.values(S.dr.doc.auto || {}).filter(Boolean).length", 0, t.f);
      for (let i = 0; i < 120; i++) { let n = 0; for (const p of [t.f, t.o]) n += await p.evaluate(() => { const dr = S.dr; if (dr.g.over || !dr.g.pack(dr.me)) return dr.g.over ? 1 : 0; drTake(dr.g.pack(dr.me)[0].k); return 0; }); if (n === 2) break; }
      await t.is('klaar', 'S.dr.g.over', true, t.o); await t.is('klaar bij de starter', 'S.dr.g.over', true, t.f); await t.is('overal dezelfde draft', samen, await t.o.evaluate(samen), t.f); await t.is('en zo bewaard', "S.drafts[S.dr.id].status + ' ' + S.dr.doc.seats.every((_, s) => S.drafts[S.dr.id].p[s] === drPicks(S.dr, s).join(' '))", 'done true', t.f);
      await t.is('de picks van de ander zijn nog geheim', "$('.drows').textContent.includes('Hidden until')", true, t.f); await t.f.evaluate(() => { const q = S.dr.doc.seats.find((s, i) => !s.bot && i !== S.dr.me); return S.db.doc('uitslagen/drproef').set({ ts: Date.now() + 1000, n: 5, w: 'a', why: '', seats: { a: { name: 'A', uid: S.uid, cards: {} }, b: { name: 'B', uid: q.p, cards: {} } } }); });
      await t.is('na een potje zichtbaar', 'S.dr.doc.seats.every((_, s) => drShown(S.dr, s))', true, t.f);
    } finally { await t.f.evaluate(() => S.db.doc('uitslagen/drproef').delete().catch(() => {})); await t.o.evaluate(id => { S.dr = null; openGame(id); return drStand(); }, t.id); await draftWeg(t); await t.is('ook de ander terug', "S.view === 'game' && !!G", true, t.o); }
  });

  test('draft: eerst een overzicht, dan hosten: elke plaats is open tot je start, en een bot neemt wat leeg blijft', async t => {
    const plaatsen = "document.querySelectorAll('.dst .avt').length + ' ' + document.querySelectorAll('.dst .dopen').length", van = p => p.evaluate(() => S.tafel);
    try {
      for (const p of [t.f, t.o]) await p.evaluate(() => { S.prefs.draft = { n: 4, rounds: 2 }; go('draft'); });
      await t.is('het tabblad opent geen tafel', "!S.tafel && !S.drOpens && !document.querySelector('#v-draft .dst') && !!$('#v-draft .dopn')", true, t.f); for (const p of [t.f, t.o]) await p.getByRole('button', { name: 'Host a draft' }).click();
      await t.is('na hosten is je tafel open', "!!S.tafel && S.drafts[S.tafel].host === S.uid", true, t.f); await t.is('jij en drie open plaatsen', plaatsen, '1 3', t.f); await t.is('ook de ander heeft een tafel', '!!S.tafel', true, t.o); const b = await van(t.o);
      await t.f.evaluate(async () => { await drStand(); S.drLeft = ''; drHosting('host'); drSet({ kind: 'winston', n: 3 }); }); await t.is('meteen iets anders gekozen: de tafel gaat mee', "!!S.tafel && S.drafts[S.tafel].o.kind + S.drafts[S.tafel].o.n + ' ' + document.querySelectorAll('.dst').length", 'winston3 3', t.f); await t.f.evaluate(() => drSet({ kind: '', n: 4 })); const a = await van(t.f);
      await t.is('en je ziet die van elkaar', `drOthers().some(([id]) => id === '${b}')`, true, t.f); await t.o.evaluate(id => joinTable(id), a);
      await t.is('aangeschoven', plaatsen, '2 2', t.f); await t.is('de eigen lege tafel is weg', `!S.drafts['${b}']`, true, t.f); await t.is('de ander ziet dezelfde tafel', plaatsen, '2 2', t.o);
      await t.f.evaluate(() => { go('decks'); }); await t.o.getByRole('button', { name: 'Leave table' }).click(); await t.is('terug in het overzicht', "!S.tafel && [...document.querySelectorAll('#v-draft .tkk')].some(e => e.textContent === 'Take a seat')", true, t.o); await t.is('zijn plaats is weer open', `drWho(S.drafts['${a}']).length`, 1, t.f);
      await t.o.evaluate(id => joinTable(id), a); await t.is('een melding als je ergens anders bent', "/joined your draft table/.test(document.body.textContent)", true, t.f);
      await t.f.evaluate(() => { go('draft'); return drStand(); }); await t.is('gaat de starter weg, dan is de tafel van de volgende', `S.drafts['${a}'].host === S.uid && !!$('#v-draft .dmid .pri')`, true, t.o);
      await t.f.evaluate(id => { S.tafel = ''; S.drLeft = id; drHosting('host'); }, a); await t.is('de eerste heeft een nieuwe', `!!S.tafel && S.tafel !== '${a}'`, true, t.f);
      await t.is('zonder starter erbij verdwijnt een lege tafel vanzelf', "drAlive({ status: 'lobby', o: {}, who: { x: { t: 1 } }, seen: Date.now() - 2e5 }) + ' ' + drAlive({ status: 'lobby', o: {}, who: { x: { t: 1 }, y: { t: 2 } }, seen: Date.now() - 2e5 })", 'false true', t.f);
      const eigen = await van(t.f); await t.f.getByRole('button', { name: 'Start the draft' }).click(); await t.is('alleen: meteen beginnen met drie bots', "!!S.dr && S.dr.g.r === 0 && S.dr.doc.seats.filter(s => s.bot).length", 3, t.f); await t.is('en de tafel is opgeruimd', `!S.drafts['${eigen}']`, true, t.f);
      await t.o.getByRole('button', { name: 'Back', exact: true }).click(); await t.o.getByRole('button', { name: 'Watch bots draft' }).click(); await t.is('alleen kijken: geen tafel', `!S.tafel && !S.drafts['${a}'] && document.querySelectorAll('.dst .dbot').length`, 4, t.o);
    } finally { await t.o.evaluate(id => { S.dr = null; delete S.prefs.draft; openGame(id); return drStand(); }, t.id); await draftWeg(t); await t.is('ook de ander terug', "S.view === 'game' && !!G", true, t.o); }
  });

  test('klaarstaande drafttafel: een kaart op Play, en elders een balk', async t => {
    const balk = "($('#tafelbalk .tbt b') || {}).textContent || ''";
    try {
      await t.o.evaluate(() => { S.prefs.draft = { n: 3, rounds: 2 }; go('draft'); drHosting('host'); }); await t.is('de tafel staat er', '!!S.tafel', true, t.o); const id = await t.o.evaluate(() => S.tafel), B = await t.o.evaluate(() => S.name), kaart = `[...document.querySelectorAll('.tkaart')].find(e => e.textContent.includes('${B}’s table'))`;
      await t.is('niet aan tafel tijdens een potje', balk, '', t.f); await t.f.evaluate(() => { S.drHush = ''; go('play'); }); await t.is('op Play: wie er zit en wat er vrij is', `(e => e && [e.querySelectorAll('.avt').length, e.querySelectorAll('.tks i').length, e.querySelector('.tkk').textContent].join())(${kaart})`, '1,2,Take a seat', t.f); await t.is('en de balk', balk, `${B}’s table is open`, t.f);
      await t.f.evaluate(() => go('sealed')); await t.is('ook op een andere pagina, zonder iets te bedekken', "!!$('#tafelbalk') && $('main').getBoundingClientRect().bottom <= $('#tafelbalk').getBoundingClientRect().top + 1", true, t.f);
      await t.f.getByRole('button', { name: 'Hide this table' }).click(); await t.is('weg te klikken', balk, '', t.f); await t.f.evaluate(() => { S.drHush = ''; go('play'); }); await t.f.locator('.tkaart', { hasText: B + '’s table' }).locator('.tkk').click();
      await t.is('aangeschoven, en op Draft geen balk', `[S.view, S.tafel === '${id}', ${balk}].join()`, 'draft,true,', t.f); await t.f.evaluate(() => go('decks')); await t.is('je zit er al', balk, `You’re at ${B}’s table`, t.f); await t.f.evaluate(() => go('play')); await t.is('terug naar je plaats', `${kaart}.querySelector('.tkk').textContent`, 'Back to your seat', t.f);
      await t.o.evaluate(() => go('res')); await t.is('ook voor de starter', balk, 'Your table is open', t.o); await t.f.getByRole('button', { name: 'Go back' }).click(); await t.is('en je zit weer', `[S.view, S.tafel === '${id}'].join()`, 'draft,true', t.f);
      await t.o.evaluate(() => { startDraft({ ...drPrefs(), kind: '', seed: 5, n: 2, rounds: 1, role: 'draft' }); go('res'); }); await t.is('tijdens een draft geen balk', balk, '', t.o);
    } finally { await t.o.evaluate(id => { S.dr = null; delete S.prefs.draft; openGame(id); return drStand(); }, t.id); await draftWeg(t); await t.is('ook de ander terug', "S.view === 'game' && !!G", true, t.o); }
  }, { apart: true });

  test('draft: tijd per pick, en iemand die weg is houdt de tafel niet op', async t => {
    try {
      const start = (a, b) => t.f.evaluate(async ([a, b]) => { const doc = makeDraft({ seed: 9, n: 3, rounds: 2, clock: 'snel', bots: [], players: b ? [a, b] : [a] }); const id = 'klok' + S.uid; await S.db.doc('drafts/' + id).set(doc); S.dr = openDraft(id, doc); go('draft'); }, [a, b]), ik = p => p.evaluate(() => drSelf());
      await start(await ik(t.f), await ik(t.o)); await t.is('de klok loopt', "/^0:(40|41)$/.test($('.dclk span').textContent)", true, t.f); const k = await t.f.evaluate(() => { const k = S.dr.g.pack(S.dr.me)[2].k; S.dr.sel = k; S.dr.since[S.dr.me] -= 42000; drTick(); return k; });
      await t.is('tijd op: je gekozen kaart', 'drPicks(S.dr, S.dr.me)[0]', k, t.f); await t.f.evaluate(() => { const o = S.dr.doc.seats.findIndex((s, i) => !s.bot && i !== S.dr.me); S.dr.since[o] -= 45000; drTick(); }); await t.is('nog even geduld', "S.dr.doc.seats.some((s, i) => !s.bot && !drPicks(S.dr, i).length)", true, t.f);
      await t.f.evaluate(() => { const o = S.dr.doc.seats.findIndex((s, i) => !s.bot && i !== S.dr.me); S.dr.since[o] -= 9000; drTick(); }); await t.is('dan pakt een bot één kaart', "S.dr.doc.seats.every((s, i) => s.bot || i === S.dr.me || drPicks(S.dr, i).length === 1)", true, t.f); await t.is('niet overgenomen', 'Object.values(S.dr.doc.auto || {}).length', 0, t.f);
    } finally { await draftWeg(t); }
  });

  // A finished draft with these players and the rest bots; everyone gets a deck of 40 cards from it.
  const draftKlaar = async (t, spelers, n, meer = {}) => { const id = 'paar' + t.id + Date.now().toString(36); await t.f.evaluate(async ([id, spelers, n, meer]) => {
    const doc = makeDraft({ seed: 31, n, rounds: 1, bots: [], players: spelers, ...meer }), g = openDraft('', { ...doc, auto: Object.fromEntries(doc.seats.map((_, i) => [i, true])) }).g; await S.db.doc('drafts/' + id).set({ ...doc, status: 'done', done: Date.now(), p: Object.fromEntries(g.bots.map((b, i) => [i, b.pool.map(c => c.k).join(' ')])) });
  }, [id, spelers, n, meer]); return id; };
  const draftDeck = (p, id) => p.evaluate(async id => { await deckRef('dk' + id).set({ name: 'Mijn draft', by: S.name, cards: { basic_G: 40 }, pool: { basic_G: 40 }, seed: 31, draft: id, updated: 1, made: 1 }); }, id);
  const paarWeg = async (t, id) => { for (const p of [t.f, t.o]) await p.evaluate(async ([id, tafel]) => { if (modalClose) modalClose(); S.dr = null; S.klaar = {}; await deckRef('dk' + id).delete().catch(() => {}); for (const c of ['lobby', 'games', 'uitslagen']) for (const d of (await S.db.collection(c).get()).docs) if (d.id.startsWith(id)) await S.db.doc(c + '/' + d.id).delete().catch(() => {}); openGame(tafel); }, [id, t.id]); await draftWeg(t); await t.is('ook de ander terug', "S.view === 'game' && !!G", true, t.o); };

  test('pairings: na de draft vanzelf aan tafel bij je tegenstander', async t => {
    const ik = p => p.evaluate(() => drSelf()), id = await draftKlaar(t, [await ik(t.f), await ik(t.o)], 4), open = p => p.evaluate(id => { S.dr = openDraft(id, S.drafts[id]); S.dr.log = false; go('draft'); }, id);
    try {
      for (const p of [t.f, t.o]) { await t.is('de draft is er', `!!S.drafts['${id}']`, true, p); await open(p); } await t.is('één wedstrijd, zonder bots', `drPairs('${id}', S.dr.doc).length + ' ' + $('.dpair h3').textContent`, '1 Your match', t.f); await t.is('eerst een deck', "$('.dvs .row').textContent", 'Build my deck', t.f);
      for (const p of [t.f, t.o]) { await draftDeck(p, id); await t.is('deck is er', `!!S.decks['dk${id}']`, true, p); await open(p); }
      await t.f.locator('.dvs .row .pri').click(); await t.is('je wacht', "$('.dvt p').textContent.startsWith('Waiting for ')", true, t.f); await t.is('de ander ziet het', "$('.dvt p').textContent.endsWith(' is ready.')", true, t.o); await t.is('niet meer klaar kan ook', "$('.dvs .row').textContent", 'Not ready yet', t.f);
      await t.o.evaluate(() => go('cards')); await t.is('een stip bij Draft', "$('header nav [data-view=draft]').classList.contains('wacht')", true, t.o);
      await t.o.evaluate(id => { go('sealed'); S.deck = deckFromDoc('dk' + id, S.decks['dk' + id]); renderSealed(); }, id); await t.is('het deckoverzicht staat er heel', "(e => e.scrollHeight <= e.clientHeight + 1 && $('.curve2', e).clientHeight > 30)($('.sl-deck .dstat'))", true, t.o); await t.o.locator('.drplay:visible').click();
      for (const p of [t.f, t.o]) await t.is('allebei aan dezelfde tafel', "S.view + ' ' + S.gid + ' ' + (G && G.status) + ' ' + !!S.spect", `game ${id}_r1m1 play false`, p); await t.is('met je draftdeck', "G.seats.a.deck + ' ' + G.seats.b.deck", `dk${id} dk${id}`, t.f);
      await t.f.evaluate(() => finishGame('a', 'proef')); const a = await t.f.evaluate(() => G.seats.a.uid === S.uid); await t.f.evaluate(() => { S.dr = null; }); await t.f.getByRole('button', { name: 'Back to the draft' }).click(); await t.is('uitslag bij de draft', "$('.dpair h3').textContent.startsWith('You won')", a, t.f); await t.is('en nu zie je zijn picks', "$('.drows').textContent.includes('Hidden until')", false, t.f);
    } finally { await paarWeg(t, id); }
  });

  test('pairings: allebei tegelijk klaar, en met drie spelers iedereen tegen iedereen', async t => {
    const ik = p => p.evaluate(() => drSelf()), id = await draftKlaar(t, [await ik(t.f), await ik(t.o), { p: 'u_derde', n: 'Noor', look: {} }], 5, { bo: 3 }), open = p => p.evaluate(id => { S.dr = openDraft(id, S.drafts[id]); go('draft'); }, id);
    try {
      for (const p of [t.f, t.o]) { await t.is('de draft is er', `!!S.drafts['${id}']`, true, p); await draftDeck(p, id); await t.is('deck is er', `!!S.decks['dk${id}']`, true, p); }
      await t.is('drie rondes, ieder paar één keer', `(l => l.map(m => m.r).join() + ' ' + new Set(l.map(m => [m.a, m.b].sort().join())).size)(drPairs('${id}', S.drafts['${id}']))`, '0,1,2 3', t.f); await t.is('alleen mensen', `drPairs('${id}', S.drafts['${id}']).every(m => S.drafts['${id}'].seats[m.a].p && S.drafts['${id}'].seats[m.b].p)`, true, t.f);
      await t.is('voor iedereen gelijk', `JSON.stringify(drPairs('${id}', S.drafts['${id}']))`, await t.f.evaluate(id => JSON.stringify(drPairs(id, S.drafts[id])), id), t.o);
      for (let i = 0; i < 2; i++) await t.f.evaluate(async id => { const d = S.drafts[id], m = drPairs(id, d).find(q => drMatch(d, q).st !== 'done'); if ([m.a, m.b].some(s => d.seats[s].p === 'u_derde')) await S.db.doc('drafts/' + id).update({ skip: { [m.id]: true } }); }, id);
      for (const p of [t.f, t.o]) await t.is('nu tegen elkaar', `(m => m && S.drafts['${id}'].seats[m.foe].p !== 'u_derde')(drNext('${id}', S.drafts['${id}']))`, true, p); await open(t.f); await open(t.o); await t.is('de rondes staan eronder', "document.querySelectorAll('.drds > div').length", 4, t.f);
      const klaar = p => p.evaluate(id => { const d = S.drafts[id]; return drReady(id, d, drNext(id, d), 'dk' + id); }, id); await Promise.all([klaar(t.f), klaar(t.o)]);
      for (const p of [t.f, t.o]) await t.is('allebei aan tafel', "S.view + ' ' + (G && G.status) + ' ' + (G && G.bo)", 'game play 3', p);
    } finally { await paarWeg(t, id); }
  });

  test('winston: tegen bots, met een stapel laten liggen, bekende kaarten en later verder', async t => {
    try {
      const mijn = 'S.dr.g.over || !!S.dr.g.pack(S.dr.me)', doe = async x => { await t.is('aan de beurt', mijn, true, t.f); await t.f.evaluate(x => wiAct(S.dr, x), x); };
      await t.f.evaluate(() => { WI_PACE = 20; S.prefs.draft = { kind: 'winston', wn: 2, known: true, rounds: 2 }; go('draft'); drHosting('host'); }); await t.is('drie stapels bij twee spelers', "$('.dstp [aria-label=\"More: piles\"]').parentElement.textContent.includes('3')", true, t.f);
      for (let i = 0; i < 2; i++) await t.f.getByRole('button', { name: 'More: seats' }).click(); await t.is('niet meer dan vier', "$('.dstp [aria-label=\"More: seats\"]').disabled", true, t.f); await t.is('hooguit vier spelers, dan vier stapels', "document.querySelectorAll('#v-draft .dst').length + ' ' + $('.dstp [aria-label=\"More: piles\"]').parentElement.textContent.replace(/\\D/g, '')", '4 4', t.f);
      for (let i = 0; i < 2; i++) await t.f.getByRole('button', { name: 'Fewer: seats' }).click(); await t.f.locator('#v-draft .dcode summary').click(); await t.f.locator('#drcode').fill('78'); await t.f.getByRole('button', { name: 'Start the draft' }).click();
      await t.is('alle kaarten op één stapel', "S.dr.doc.packs[0].split(' ').length === 4 * drSize() && S.dr.g.piles.length === 3", true, t.f); await t.is('aan de beurt', mijn, true, t.f); await t.is('je ziet alleen de stapel die je bekijkt', "document.querySelectorAll('.wk').length === S.dr.g.pack(S.dr.me).length && $('.wp.on').dataset.i", '0', t.f);
      await t.is('een lijn van jou naar stapel 1', "!!$('.wa.me.on') && document.querySelectorAll('.wl svg path').length >= 1", true, t.f); await t.is('stapel 3 kan nog niet', "$('.wp[data-i=\"2\"]').disabled", true, t.f); const n = await t.f.evaluate(() => S.dr.g.piles[0].length);
      await t.f.locator('.wp.nx').click(); await t.is('laten liggen: er komt een kaart bij die je niet ziet', `(p => p.pile[0] === ${n + 1} && p.zie)((t => ({ pile: [t.looks[0].cards.length + 1], zie: !S.dr.g.seen[S.dr.me].has(t.block[0].id) }))(S.dr.g.turns.find(x => x.s === S.dr.me)))`, true, t.f);
      await doe(false); await t.is('aan de beurt', mijn, true, t.f); await t.is('knop bij de laatste stapel', "$('.wlv').textContent", 'Leave it and draw a card', t.f); await t.f.locator('.wlv').click(); await t.is('één kaart van de trekstapel', 'drPicks(S.dr, S.dr.me).length', 1, t.f);
      await t.is('bewaard', "Object.values(S.drafts).some(d => d.seed === 78 && d.p[S.dr.me].startsWith('0'))", true, t.f); await doe(false); await t.is('aan de beurt', mijn, true, t.f); await t.is('kaarten die je kent liggen open', "!S.dr.g.piles.some((p, i) => i !== +$('.wp.on').dataset.i && p.some(e => S.dr.g.seen[S.dr.me].has(e.id)) && !$('.wp[data-i=\"' + i + '\"] [data-peek]'))", true, t.f);
      const stand = "JSON.stringify([S.dr.g.said(S.dr.me), S.dr.g.pack(S.dr.me).map(c => c.k), drPicks(S.dr, S.dr.me)])", voor = await t.f.evaluate(stand); await t.f.getByRole('button', { name: 'Leave', exact: true }).click(); await t.f.getByRole('button', { name: 'Continue' }).click(); await t.is('later verder waar je was', stand, voor, t.f);
      for (let i = 0; i < 90 && !await t.f.evaluate(() => S.dr.g.over); i++) { await t.is('aan de beurt', mijn, true, t.f); await t.f.evaluate(i => wiAct(S.dr, i % 3 === 1), i); }
      await t.is('alle kaarten verdeeld', "drPicks(S.dr, 0).length + drPicks(S.dr, 1).length === 4 * drSize() && S.dr.g.left() === 0", true, t.f); await t.is('en bewaard', "S.drafts[S.dr.id].status + ' ' + [0, 1].every(s => S.drafts[S.dr.id].p[s] === S.dr.g.said(s).join(' '))", 'done true', t.f);
      await t.f.getByRole('button', { name: 'Draft log' }).click(); await t.f.evaluate(() => { S.dr.at = S.dr.g.turns.findIndex(x => x.s !== S.dr.me); drDraw(); }); await t.is('waarom de bot koos', "$('.wlk .mut').textContent.startsWith('worth ')", true, t.f); await t.f.getByRole('button', { name: 'Turn ›' }).click(); await t.f.getByRole('button', { name: 'Back' }).click();
      await t.f.getByRole('button', { name: 'Build my deck' }).first().click(); await t.is('de deckbouwer met je kaarten', "S.view + ' ' + (deckSize(S.deck.pool) === drPicks(S.dr, S.dr.me).length)", 'sealed true', t.f);
    } finally { await t.f.evaluate(() => { WI_PACE = 650; }); await poolWeg(t); await draftWeg(t); }
  });

  test('winston: samen, alvast kijken, en voor iedereen dezelfde stapels', async t => {
    const beide = [t.f, t.o], stand = 'JSON.stringify([S.dr.g.piles.map(p => p.map(e => e.id)), S.dr.g.bots.map(b => b.pool.map(c => c.k))])', open = (p, id) => p.evaluate(id => { S.dr = openDraft(id, S.drafts[id]); go('draft'); }, id), doe = (p, x) => p.evaluate(x => wiAct(S.dr, x), x), kan = p => p.evaluate(() => !!S.dr.g.pack(S.dr.me));
    try {
      for (const p of beide) await p.evaluate(() => { WI_PACE = 20; S.prefs.draft = { kind: 'winston', wn: 2, rounds: 2, even: true }; go('draft'); });
      await t.f.evaluate(() => drHosting('host')); await t.is('de tafel staat er', '!!S.tafel', true, t.f); const id = await t.f.evaluate(() => S.tafel); await t.is('ook bij de ander', `($('#v-draft .dopn') || {}).textContent.includes('Winston')`, true, t.o); await t.o.evaluate(id => joinTable(id), id); await t.is('allebei aan tafel', "document.querySelectorAll('.dst .avt').length", 2, t.f);
      await t.is('plaatsen en stapels op één rij', "new Set([...document.querySelectorAll('.dpaar .dstp')].map(e => Math.round(e.getBoundingClientRect().top))).size + ' ' + document.querySelectorAll('.dpaar .dstp').length", '1 2', t.f); await t.f.getByRole('button', { name: 'More: piles' }).click(); await t.is('de ander ziet het aantal stapels', "$('.dstp [aria-label=\"More: piles\"]').parentElement.textContent.includes('4')", true, t.o); await t.f.getByRole('button', { name: 'Start the draft' }).click(); await t.o.getByRole('button', { name: 'I’m ready' }).click(); for (const p of beide) await t.is('begonnen', "!!S.dr && S.dr.g.piles.length + ' ' + !!$('.wi')", '4 true', p);
      const [een, twee] = await t.f.evaluate(() => S.dr.g.now(S.dr.me) !== null) ? beide : [t.o, t.f]; await t.is('de tweede wacht', "$('.dwt > b').textContent.endsWith(' is looking at pile 1')", true, twee); await t.is('en ziet geen kaarten', "document.querySelectorAll('.wi [data-peek]').length", 0, twee);
      await doe(een, false); await t.is('de tweede mag meteen kijken, met de nieuwe kaart erbij', "S.dr.g.pack(S.dr.me).length + ' ' + document.querySelectorAll('.wk').length", '2 2', twee); await t.is('twee lijnen', "document.querySelectorAll('.wl svg path').length", 2, twee); await doe(twee, false); await t.is('inhalen kan niet', "!S.dr.g.pack(S.dr.me) && $('.dwt .mut').textContent", 'You can look at pile 2 as soon as it is free.', twee);
      await doe(een, true); await t.is('nu wel', '!!S.dr.g.pack(S.dr.me)', true, twee); await t.is('de eerste kan ook weer verder', '!!S.dr.g.pack(S.dr.me)', true, een);
      for (let i = 0; i < 4; i++) await Promise.all([doe(t.f, i % 2 === 1), doe(t.o, i === 2)]); await t.is('tegelijk kiezen: overal hetzelfde', stand, await (async () => { await t.is('alles verstuurd', '!S.dr.busy && !S.dr.again', true, t.f); await t.is('alles verstuurd', '!S.dr.busy && !S.dr.again', true, t.o); await new Promise(r => setTimeout(r, 400)); return t.o.evaluate(stand); })(), t.f);
      await t.o.evaluate(() => { S.dr = null; go('cards'); }); for (let i = 0; i < 12 && await kan(t.f); i++) await doe(t.f, true); await t.f.evaluate(() => { S.dr.since = S.dr.since.map(() => 0); renderDraft(); }); await t.f.locator('.dwt button').click(); await t.is('een bot neemt de plaats over', "Object.values(S.dr.doc.auto || {}).filter(Boolean).length + ' ' + !!S.dr.g.pack(S.dr.me)", '1 true', t.f);
      await t.o.evaluate(() => go('draft')); await t.o.getByRole('button', { name: 'Continue' }).click(); await t.is('terug op je eigen plaats', "Object.values(S.dr.doc.auto || {}).filter(Boolean).length", 0, t.o); await t.is('en bij de ander ook', "Object.values(S.dr.doc.auto || {}).filter(Boolean).length", 0, t.f);
      for (let i = 0; i < 160; i++) { const l = await Promise.all(beide.map((p, k) => p.evaluate(x => { const dr = S.dr; if (!dr.g.over && dr.g.pack(dr.me)) wiAct(dr, x); return dr.g.over; }, (i + k) % 3 === 0))); if (l.every(Boolean)) break; if (i % 5 === 4) await new Promise(r => setTimeout(r, 40)); }
      for (const p of beide) await t.is('klaar', 'S.dr.g.over', true, p); await t.is('overal dezelfde draft', stand, await t.o.evaluate(stand), t.f); await t.is('en zo bewaard', "S.drafts[S.dr.id].status + ' ' + S.dr.doc.seats.every((_, s) => S.drafts[S.dr.id].p[s] === S.dr.g.said(s).join(' '))", 'done true', t.f);
      await t.is('daarna een wedstrijd', "$('.dpair h3').textContent", 'Your match', t.f); await t.f.evaluate(() => { S.dr.log = true; S.dr.at = S.dr.g.turns.findIndex(x => x.s !== S.dr.me); renderDraft(); }); await t.is('wat de ander zag is nog geheim', "$('.dwhy').textContent.includes('once you have played each other') && !$('.wlk')", true, t.f);
    } finally { for (const p of beide) await p.evaluate(() => { WI_PACE = 650; }); await t.o.evaluate(id => { S.dr = null; openGame(id); return drStand(); }, t.id); await draftWeg(t); await t.is('ook de ander terug', "S.view === 'game' && !!G", true, t.o); }
  });

  test('winston: de volgorde maakt niet uit, eerlijke rares, en de klok', async t => {
    try {
      const uit = await t.f.evaluate(() => {
        const sig = g => JSON.stringify([g.turns.map(t => [t.s, t.end && t.end.pile, t.end && t.end.got.map(e => e.id)]), g.bots.map(b => b.pool.map(k => k.k))]), bad = [], rnd = rngFrom(4); let most = 0;
        for (const [n, piles, even] of [[2, 3, false], [3, 3, true], [4, 4, true], [4, 5, false], [3, 2, false]]) {
          const doc = makeDraft({ kind: 'winston', seed: 40 + n + piles, n, piles, even, rounds: 2, bots: [], players: [] }), a = openDraft('', doc).g, b = openDraft('', { ...doc, seats: doc.seats.map((s, i) => ({ p: 'x' + i, n: s.n, bot: '' })) }).g; b.bots.forEach((q, i) => { q.p = a.bots[i].p; });
          if (!a.over || a.bots.reduce((x, q) => x + q.pool.length, 0) !== doc.packs[0].split(' ').length) bad.push('niet alles verdeeld'); const c = openDraft('', { ...doc, p: Object.fromEntries(a.bots.map((_, i) => [i, a.said(i).join(' ')])) }).g; if (sig(c) !== sig(a)) bad.push('anders na bewaren');
          let last = 0; while (!b.over && last++ < 999) { const l = [...Array(n).keys()].filter(s => b.pack(s)), s = l[Math.floor(rnd() * l.length)], q = openDraft; if (s == null) { bad.push('niemand kan iets'); break; } b.act(s, !!(rnd() < .35)); } const d = openDraft('', { ...doc, p: Object.fromEntries(b.bots.map((_, i) => [i, b.said(i).join(' ')])) }).g; if (JSON.stringify(d.turns.map(t => t.end.got.map(e => e.id))) !== JSON.stringify(b.turns.map(t => t.end.got.map(e => e.id)))) bad.push('volgorde maakt uit');
          if (even) most = Math.max(most, Math.max(...a.rares) - Math.min(...a.rares));
        }
        return bad.join() + ' ' + (most <= 2);
      }); await t.is('altijd dezelfde uitkomst', JSON.stringify(uit), ' true', t.f);
      await t.f.evaluate(async () => { WI_PACE = 20; const doc = makeDraft({ kind: 'winston', seed: 9, n: 2, piles: 3, rounds: 2, clock: 'snel', bots: [], players: [drSelf(), { p: 'u_ander', n: 'Noor', look: {} }] }), id = 'klok' + S.uid; await S.db.doc('drafts/' + id).set(doc); S.dr = openDraft(id, doc); go('draft'); if (!S.dr.g.pack(S.dr.me)) { S.dr.since[1 - S.dr.me] -= 120000; drTick(); } });
      await t.is('de klok loopt', "/^0:0?\\d+$/.test($('.dclk span').textContent)", true, t.f); await t.f.evaluate(() => { S.dr.was = S.dr.g.said(S.dr.me).join(); S.dr.since[S.dr.me] -= 120000; drTick(); }); await t.is('tijd op: een bot beslist één keer', "S.dr.g.said(S.dr.me).join() !== S.dr.was && !Object.values(S.dr.doc.auto || {}).length", true, t.f);
    } finally { await t.f.evaluate(() => { WI_PACE = 650; }); await draftWeg(t); }
  });

  test('telefoon: draften', async t => {
    const breed = 'document.documentElement.scrollWidth <= innerWidth';
    try {
      await t.phone(412, 780, async v => {
        await t.f.evaluate(() => { S.prefs.draft = { n: 8, rounds: 2 }; S.dr = null; go('draft'); drHosting('host'); }); await t.is('past, en starten kan meteen', `${breed} && $('#v-draft .dmid .pri').getBoundingClientRect().bottom < innerHeight`, true, t.f); await v.tap('#v-draft .dmid .pri');
      await t.is('drie naast elkaar', `${breed} && getComputedStyle($('.dpack')).gridTemplateColumns.split(' ').length`, 3, t.f); await v.tap('.dk:nth-child(2)'); await t.is('gekozen', "$('.dtake').textContent.startsWith('Take ')", true, t.f); await v.tap('.dtake'); await t.is('gepakt', 'drPicks(S.dr, S.dr.me).length', 1, t.f);
        await v.hold('.dk:nth-child(3)'); await t.is('vasthouden toont hem groot', "!!$('#menu.vel .mk .cf')", true, t.f); await v.tap('#menu .top button'); await t.is('en pakken kan daar ook', 'drPicks(S.dr, S.dr.me).length', 2, t.f);
        await v.tap('.dbar'); await t.is('je picks in de la', `${breed} && document.querySelectorAll('.dlade.open .sc').length`, 2, t.f);
        await t.f.evaluate(() => { while (!S.dr.g.over) drTake(S.dr.g.pack(S.dr.me)[0].k); }); await t.is('overzicht past', breed, true, t.f); await t.f.evaluate(() => { S.dr.log = true; S.dr.seat = S.dr.me; renderDraft(); }); await t.is('log past', breed, true, t.f);
        await t.f.evaluate(() => { WI_PACE = 20; S.prefs.draft = { kind: 'winston', wn: 4, piles: 5, known: true, rounds: 2 }; S.dr = null; renderDraft(); }); await t.is('het overzicht past', `${breed} && !!$('#v-draft .dopn')`, true, t.f); await t.is('de lopende draft staat voorop, hosten klein eronder', "$('#v-draft .dmid .pri').textContent + ' ' + ($('.dkl2 button').getBoundingClientRect().height < $('#v-draft .dmid .pri').getBoundingClientRect().height)", 'Continue true', t.f); await v.tap('.dkl2 button'); await t.is('de instellingen passen', breed, true, t.f); await v.tap('#v-draft .dmid .pri'); await t.is('aan de beurt', '!!S.dr.g.pack(S.dr.me)', true, t.f);
        await t.is('stapels en knoppen in beeld', `${breed} && [...document.querySelectorAll('.wp, .wbt button')].every(e => (r => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)(e.getBoundingClientRect()))`, true, t.f); await v.tap('.wlv'); await t.is('laten liggen', "S.dr.g.said(S.dr.me).join()", '-', t.f); await t.is('aan de beurt', '!!S.dr.g.pack(S.dr.me)', true, t.f); await v.tap('.wbt .dtake'); await t.is('gepakt', 'drPicks(S.dr, S.dr.me).length > 0', true, t.f);
        await t.f.evaluate(async () => { for (let i = 0; i < 400 && !S.dr.g.over; i++) { wiAct(S.dr, null); await new Promise(r => setTimeout(r, 15)); } }); await t.is('klaar', 'S.dr.g.over', true, t.f); await t.f.evaluate(() => { S.dr.log = true; renderDraft(); }); await t.is('de log past', breed, true, t.f); await t.f.evaluate(() => { WI_PACE = 650; });
      });
    } finally { await draftWeg(t); }
  });

  test('telefoon: kaarten, sealed, boosters, resultaten en je naam', async t => {
    const breed = 'document.documentElement.scrollWidth <= innerWidth', maat = 'deckSize(S.deck.cards)';
    await t.phone(412, 760, async v => {
      try {
        await t.f.evaluate(() => go('decks')); await t.is('kaarten in rijen van drie', "getComputedStyle($('#pool')).gridTemplateColumns.split(' ').length", 3, t.f);
        await v.tap('#pool .tile'); await t.is('tik = erbij', maat, 1, t.f); await v.hold('#pool .tile'); await t.is('ingedrukt = groot', "!!$('#menu.vel .mk') + ' ' + [...document.querySelectorAll('#menu .top button')].some(b => b.textContent === 'Out of your deck')", 'true true', t.f);
        await t.f.getByRole('button', { name: 'Out of your deck' }).click(); await t.is('eraf', maat, 0, t.f);
        await v.tap('#v-decks .lade'); await t.is('de la gaat open', "$('#deckpane').getBoundingClientRect().top < 300", true, t.f); const y = await t.f.evaluate(() => $('#v-decks .lade').getBoundingClientRect().top + 30); await v.move([200, y], [200, y + 200]); await t.is('en weer dicht', "$('#deckpane').classList.contains('open')", false, t.f);
        await t.f.evaluate(() => { go('sealed'); S.deck = { id: null, name: 'Sealed 7', cards: {}, ...makeSealed(7) }; renderSealed(); }); await t.is('sealed past', breed, true, t.f); await v.tap('#v-sealed .pool .sc'); await t.is('tik = naar je deck', maat, 1, t.f);
        await v.tap('#v-sealed .lade'); await t.is('in de la eerst je kaarten, dan de curve', "(p => p.children[1].matches('.dcols') && p.children[1].getBoundingClientRect().bottom <= p.querySelector('.curve2').getBoundingClientRect().top)($('#v-sealed .deckpane'))", true, t.f); await v.tap('#v-sealed .lade');
        await v.tap('#v-sealed .pool [aria-expanded]'); await v.tap('#v-sealed .pool .dsort button:last-child'); await t.is('de pool per rarity', "[...document.querySelectorAll('#v-sealed .pool h3')].map(e => e.textContent.trim().split(' ')[0]).filter(x => /s$/.test(x) && x !== 'Mythics').join() + ' ' + (document.documentElement.scrollWidth <= innerWidth)", 'Rares,Uncommons,Commons,Lands true', t.f); await t.f.evaluate(() => { delete S.prefs.psort; S.pfopen = false; renderSealed(); });
        await t.f.evaluate(() => { showPacks(S.deck); }); await t.is('een booster tegelijk', "$('.pn b').textContent", 'Booster 1 of ' + await t.f.evaluate(() => SEALED_PACKS), t.f); await t.f.getByRole('button', { name: 'Next booster' }).click(); await t.is('de volgende', "$('.pn b').textContent.slice(0, 9)", 'Booster 2', t.f); await t.f.evaluate(() => modalClose());
        for (const p of ['play', 'res']) { await t.f.evaluate(p => go(p), p); await t.is(p + ' past', breed, true, t.f); }
        await t.f.evaluate(() => { go('me'); }); await t.is('account past', breed, true, t.f);
        await t.f.evaluate(() => { S.wie = S.uid; S.uid = null; setName(''); needName(); }); await t.f.locator('#modal input').fill('Vera'); await t.f.locator('#modal button.pri').click(); await t.is('je naam', 'S.name', 'Vera', t.f);
      } finally { await t.f.evaluate(() => { if (S.wie) S.uid = S.wie; setName(S.acc.n); takeDecks(); }); await poolWeg(t); }
    });
  });

  test('aan tafel komt er nooit een scrollbalk, ook niet door de gloed achter een avatar', async t => {
    await t.setup({});
    const m = "(m => { m.scrollTop = 50; const r = [getComputedStyle(m).overflowY, m.scrollTop, m.offsetWidth - m.clientWidth].join(); m.scrollTop = 0; return r; })($('main'))";
    await t.f.evaluate(() => { const e = h('div', { id: 'proefuit', style: 'position:absolute;left:0;top:0;width:10px;height:calc(100% + 40px)' }); $('#v-game').append(e); });   // sticks out, as the glow does while it turns
    try { await t.is('niets te scrollen', m, 'clip,0,0', t.f); } finally { await t.f.evaluate(() => $('#proefuit').remove()); }
  });

  test('vanaf zes landjes: dezelfde op een stapel, met het aantal erop', async t => {
    const piles = "[...document.querySelectorAll('.lpile')].map(e => e.querySelector('.lcnt').textContent + ' ' + G.cards[e.querySelector('.gc').dataset.cid].k + (e.classList.contains('turned') ? ' tapped' : '')).join()";
    await t.setup({ ...t.lands(5) }); await t.is('vijf landjes: geen stapel', piles, '');
    await t.setup({ ...t.lands(5), ...t.lands(2, 'Forest') });
    await t.is('twee stapels, ook bij de tegenstander', piles, '×5 c_mountain,×2 c_forest');
    await t.f.locator('.lpile .gc:not(.lunder)').first().click();
    await t.is('één getapt', piles, '×4 c_mountain,×2 c_forest');
    await t.f.locator('.lpile .gc:not(.lunder)').first().click();
    await t.is('getapte apart', piles, '×3 c_mountain,×2 c_mountain tapped,×2 c_forest');
    await t.f.locator('.lpile.turned .gc:not(.lunder)').first().click();
    await t.is('weer ongetapt', piles, '×4 c_mountain,×2 c_forest');
  });

  test('de waaier: de kaart onder de muis komt naar voren', async t => {
    const c = {}; for (let i = 0; i < 9; i++) c['h' + i] = ['Cabbage Bear', 'F', { z: 'hand' }];
    await t.setup(c);
    const got = [], xs = await t.f.evaluate(() => { const o = $('[data-hand]').getBoundingClientRect(); return fanOf($('[data-hand]')).map(e => [o.left + e.offsetLeft + 8, o.top + o.height * .6]); });
    for (const [x, y] of xs) { await t.f.mouse.move(x, y); got.push(await t.f.evaluate(() => (document.querySelector('[data-hand] .up') || { dataset: {} }).dataset.cid)); }
    if (got.join() !== Object.keys(c).join()) throw Error('kwam naar voren: ' + got.join());
    await t.f.mouse.move(500, 300); await t.is('daarna niet meer', "document.querySelectorAll('[data-hand] .up').length", 0, t.f);
  });

  test('animaties: eerst de klap, dan pas dood; daarna de uitslag in beeld', async t => {
    await t.f.emulateMedia({ reducedMotion: 'no-preference' });
    try {
      await t.setup({ ...t.lands(2), doel: ['Cabbage Bear', 'O'], vuur: ['Flambé', 'F', { z: 'hand' }] });
      await t.f.evaluate(() => { window.SEEN = []; new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(e => { const c = e.className || ''; if (/^fx[nsbw]\b/.test(c)) window.SEEN.push(c.slice(0, 3) + (G.cards.doel ? G.cards.doel.z : '')); }))).observe($('.board'), { childList: true, subtree: true }); });
      await cast(t, 'vuur'); await t.click('doel');
      await t.is('dood', t.zone('doel'), 'gy');
      await t.is('straal, getal, klap', "[...new Set(SEEN)].join()", 'fxbbf,fxnbf,fxsgy', t.f);
      await t.is('ruimt zichzelf op', "document.querySelectorAll('.fxl>*').length", 0, t.f);
      await t.do(O => { upd({ life: { [O]: 0 } }); }, t.O);
      await t.is('de winnaar', "($('.fxw b') || {}).textContent", 'Victory!', t.f);
      await t.do(O => { upd({ life: { [O]: 20 } }); }, t.O);
    } finally { await t.f.emulateMedia({ reducedMotion: 'reduce' }); }
  });

  const knop = (t, txt) => t.f.evaluate(txt => { const b = [...document.querySelectorAll('#modal button')].find(b => b.textContent.includes(txt)); if (!b) throw Error('geen knop ' + txt + ': ' + $('#modal').textContent); b.click(); }, txt);
  const tot = async (t, expr) => { for (let i = 0; i < 60 && !await t.f.evaluate(expr); i++) { for (const p of [t.f, t.o]) await p.evaluate(() => { if (!modalClose && !S.pick && !fxBusy() && prioOf(G.turn) === S.persp && !$('#okbtn').disabled) okClick(); }); await new Promise(r => setTimeout(r, 100)); } };   // both pass until this is so
  const abil = (t, id, i) => t.do(({ id, i }) => { activate(id, abilitiesOf(G.cards[id])[i]); }, { id, i });

  test('twee creature types kiezen: wie er een van heeft krijgt de bonus, één keer', async t => {
    await t.setup({ ...t.lands(2), beer: ['Cabbage Bear', 'F'], gob: ['Testkanon', 'F'], mens: ['Teststerver', 'F'], van: ['Cabbage Bear', 'O'], sp: ['Testduo', 'F', { z: 'hand' }] });
    const pt = id => `ptOf(G.cards.${id}).p - basePT(G.cards.${id}).p`;
    await cast(t, 'sp'); await t.is('de keuze', "!!modalClose", true, t.f); await knop(t, 'Bear'); await t.is('de tweede', "[...document.querySelectorAll('#modal button')].some(b => /^Bear/.test(b.textContent))", false, t.f); await knop(t, 'Human'); await t.resolve();
    await t.is('bonus', `[${['beer', 'mens', 'gob', 'van'].map(pt).join()}].join()`, '1,1,0,0');
  });

  test('ieder vecht met een ander, en de volgende spell is goedkoper', async t => {
    await t.setup({ ...t.lands(1, 'Forest'), ...t.lands(1), a: ['Cabbage Bear', 'F'], b: ['Cabbage Bear', 'F'], c: ['Cabbage Bear', 'O'], d: ['Teststerver', 'O'], sp: ['Testslag', 'F', { z: 'hand' }], na: ['Testwissel', 'F', { z: 'hand' }] });
    await cast(t, 'sp'); await t.click('a'); await t.click('b');
    await t.is('eerst voor de eerste', "S.pick.label.includes('Cabbage Bear fights a different')", true, t.f); await t.click('d');
    await t.is('niet nog een keer dezelfde', "S.pick.ids.has('d')", false, t.f); await t.click('c'); await t.is('wie er nog is, voor de triggers', "!!modalClose && document.querySelectorAll('#modal .optl button').length", 3, t.o); await volgorde(t, 2, t.o); await t.resolve();
    await t.is('wie er nog is', "['a', 'b', 'c', 'd'].map(i => G.cards[i].z).join()", 'bf,gy,gy,gy');
    await cast(t, 'na'); await t.resolve(); await t.is('voor één mana', t.zone('na'), 'bf');
    await t.is('daarna weer gewoon', 'lessNow(G.cards.na.c)', 0);
  });

  test('een geheime kaartnaam countert de volgende spell met die naam', async t => {
    await t.setup({ ...t.lands(1), ...Object.fromEntries(Object.entries(t.lands(2)).map(([k, v]) => ['o' + k, [v[0], 'O', ...v.slice(2)]])), raad: ['Testraadsel', 'F'], vuur: ['Flambé', 'O', { z: 'hand' }] });
    await abil(t, 'raad', 0); await tot(t, '!!modalClose'); await t.is('vraagt een naam', "!!$('#modal input[list]')", true, t.f);
    await t.f.evaluate(() => { const i = $('#modal input'); i.value = 'flambé'; i.oninput(); $('#modal [type=submit]').click(); });
    await t.is('de tegenstander ziet de naam niet', "$('#logbox').textContent.includes('secretly chooses a card name') && !$('#logbox').textContent.includes('the chosen name is')", true, t.o);
    await t.do(() => { upd({ turn: { pr: other(S.persp), step: G.turn.step + 1 } }); });
    await t.is('de ander heeft prioriteit', 'prioOf(G.turn) === S.persp', true); await t.o.evaluate(() => { castFlow('vuur', 'stack'); }); await t.o.waitForFunction(() => S.pick || G.cards.vuur.z !== 'hand'); await t.o.evaluate(() => { if (S.pick) endPick(S.persp === 'a' ? 'pb' : 'pa'); });
    await t.is('gecounterd', t.zone('vuur'), 'gy'); await t.is('zonder schade', 'G.life.a + G.life.b', 40);
  });

  test('verliest alle abilities behalve flying', async t => {
    await t.setup({ ...t.lands(1), draak: ['Dragon of the Pizza Oven', 'O'], baas: ['Testwissel', 'F'], sp: ['Testvergeet', 'F', { z: 'hand' }] });
    await cast(t, 'sp'); await t.click('draak'); await t.resolve();
    await t.is('flying wel, haste niet', "['flying', 'haste'].map(w => hasKw(G.cards.draak, w)).join()", 'true,false');
    await t.do(() => { upd({ cards: { baas: { note: 'loses all abilities, trample' } } }); });
    await t.is('wat erna komt telt wel', "[hasKw(G.cards.baas, 'trample'), abilitiesOf(G.cards.baas).length].join()", 'true,0');
  });

  test('counter verplaatsen, basis-P/T, een ability overnemen en dubbel triggeren', async t => {
    await t.setup({ ...t.lands(4), w: ['Testwissel', 'F', { cnt: { page: 1 } }], beer: ['Cabbage Bear', 'F', { cnt: { '+1/+1': 1 } }], pl: ['Testplicht', 'F'], st: ['Teststerver', 'F', { z: 'hand' }] });
    await abil(t, 'w', 0); await t.click('beer'); await t.is('welke', "!!modalClose", true, t.f); await knop(t, '+1/+1'); await t.resolve(); await t.is('counters', "[G.cards.w.cnt['+1/+1'], G.cards.beer.cnt['+1/+1']].join()", '1,0');
    await abil(t, 'w', 1); await t.click('beer'); await t.resolve(); await t.is('4/4', "ptOf(G.cards.beer).p + '/' + ptOf(G.cards.beer).t", '4/4');
    await abil(t, 'w', 2); await t.is('alleen zonder plicht', "[S.pick.ids.has('beer'), S.pick.ids.has('pl')].join()", 'true,false', t.f); await t.click('beer'); await t.click('pl'); await t.resolve();
    await t.is('heeft het nu ook', "[hasAb(G.cards.beer, 'plicht'), abilitiesOf(G.cards.beer).length].join()", 'true,1');
    await abil(t, 'w', 3); await t.resolve(); await t.is('staat klaar', `!!G.tc['dubbel:${t.F}']`, true, t.f); await t.do(() => { const c = { ...G.cards.st, z: 'bf', et: G.turn.n }, p = { cards: { st: c } }; etbPatch(p, 'st', c); upd(p); }); await t.resolve();
    await t.is('twee keer', `G.life['${t.F}']`, 22);
  });

  test('onthullen tot er een van elk is, en tellen per paar', async t => {
    await t.setup({ ...t.lands(3, 'Forest'), sp: ['Testbron', 'F', { z: 'hand' }] });
    await t.do(() => { const c = {}; ['Flambé', 'Cabbage Bear', 'Cabbage Bear', 'Flambé', 'Testwissel'].forEach((n, i) => { c['z' + (i + 1)] = { k: [...LIB.values()].find(q => q.n === n).k, z: 'lib', o: S.persp, c: S.persp, s: -99 + i }; }); upd({ cards: c }); });
    await cast(t, 'sp'); await t.resolve();
    await t.is('waar ze liggen', "['z1', 'z2', 'z3', 'z5'].map(i => G.cards[i].z).join()", 'lib,bf,lib,bf'); await t.is('onderop', "['z1', 'z3'].every(i => G.cards[i].s > 0)", true); await t.is('één paar', `G.life['${t.F}']`, 21);
  });

  test('bij het begin van combat: alleen wat deze beurt binnenkwam gaat terug', async t => {
    await t.setup({ ...t.lands(3), oud: ['Cabbage Bear', 'O', { et: -3 }], nieuw: ['Cabbage Bear', 'O'], sp: ['Testbreuk', 'F', { z: 'hand' }] });
    await t.do(() => { upd({ cards: { oud: { et: -3 }, nieuw: { et: G.turn.n } } }); }); await cast(t, 'sp'); await t.resolve(); await t.is('nog niet', t.zone('nieuw'), 'bf');
    await tot(t, "G.cards.nieuw.z === 'hand'");
    await t.is('alleen de nieuwe', "[G.cards.oud.z, G.cards.nieuw.z].join()", 'bf,hand');
  });

  test('een spell uit je graveyard casten tijdens een ability; daarna in exile', async t => {
    await t.setup({ ...t.lands(3), h: ['Testherhaler', 'F'], duur: ['Testbron', 'F', { z: 'gy' }], vuur: ['Testvergeet', 'F', { z: 'gy' }], van: ['Dragon of the Pizza Oven', 'O'] });
    await abil(t, 'h', 0); await t.is('alleen de goedkope', "[...document.querySelectorAll('.mgrid [data-pick]:not(.no)')].map(e => e.dataset.pick).join() || [...S.pick.ids].join()", 'vuur', t.f); await t.f.evaluate(() => { if (S.pick) endPick('vuur'); else { document.querySelector('.mgrid [data-pick=vuur]').click(); } }); await t.f.evaluate(() => { const b = [...document.querySelectorAll('#modal button')].find(b => b.textContent === 'Choose'); if (b) b.click(); });
    await t.is('de vraag', "!!document.querySelector('#modal .yn.yes')", true, t.f); await t.f.evaluate(() => { document.querySelector('#modal .yn.yes').click(); }); await t.click('van'); await t.resolve();
    await t.is('in exile', t.zone('vuur'), 'ex'); await t.is('betaald', "zoneOf(G.cards.h.c, 'land').filter(([, c]) => c.t).length", 2); await t.is('gewerkt', "hasKw(G.cards.van, 'haste')", false);
  });

  test('eigen symbolen voor keywords, en uitleg bij counters die zelf niets doen', async t => {
    await t.setup({ pl: ['Testplicht', 'F'], rov: ['Testplunderaar', 'F'], hand: ['Testplicht', 'F', { z: 'hand' }], boek: ['Testboekje', 'F'], beer: ['Cabbage Bear', 'F', { cnt: { page: 2 } }] });
    const kws = id => `[...document.querySelectorAll('[data-cid=${id}] .kws span')].map(e => e.title).join()`;
    await t.is('op tafel', kws('pl'), 'Plicht', t.f); await t.is('in je hand', kws('hand'), 'Plicht', t.f); await t.is('niet als het woord er alleen staat', kws('rov'), '', t.f);
    await t.is('uitleg', "kwTips(G.cards.boek.k, G.cards.boek).map(q => q.name).join()", 'Page counter,Trample', t.f); await t.is('ook als hij erop ligt', "kwTips(G.cards.beer.k, G.cards.beer).map(q => q.name).join()", 'Page counter', t.f);
  });

  test('bij de stack staat alleen welk effect erop ligt', async t => {
    await t.setup({ ...t.lands(3, 'Plains'), ...t.lands(1, 'Mountain', 'O'), pl: ['Steam Sprite', 'F'], vuur: ['Testvergeet', 'O', { z: 'hand' }] });
    await t.do(() => { activate('pl', abilitiesOf(G.cards.pl).find(a => a.name === 'Season')); }); await t.is('de naam van het keyword staat er niet voor', "[G.cards[stackCards()[0][0]].ab.startsWith('Season: '), /season/i.test($('#stackbox .sfx').textContent), $('#stackbox .sfx').textContent.length > 5].join()", 'true,false,true');
    await t.is('geen naam van de kaart', "$('#stackbox .sinfo').textContent.includes('Steam Sprite')", false); await t.resolve();
  });

  test('openingshand: houden, mulligan en kaarten onderop', async t => {
    const seven = side => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(i => [side.toLowerCase() + i, [i < 3 ? 'Mountain' : 'Cabbage Bear', side, { z: 'hand' }]]));
    await t.setup({ ...seven('F'), ...seven('O') });
    for (const p of [t.f, t.o]) await p.evaluate(() => { S.handShut = null; });
    await t.do(() => upd({ mg: { a: 'ask', b: 'ask' }, mull: { a: 0, b: 0 }, turn: { first: G.turn.active } }));
    const shown = "document.querySelectorAll('#modal .ohr .gc').length", hand = s => `zoneOf('${t[s]}', 'hand').length`, title = "$('#modal .bh h2').textContent";
    for (const p of [t.f, t.o]) await t.is('beide spelers zien hun hand', shown, 7, p);
    await t.is('landen vooraan', "[...document.querySelectorAll('#modal .ohr .gc')].map(e => e.dataset.hc).slice(0, 3).sort().join()", 'f0,f1,f2', t.f);
    await t.is('niets anders kan nog', "[canAct(), $('#passbtn').disabled].join()", 'false,true', t.f);
    await t.f.click('#modal .ohb .yes'); await t.is('gehouden', `G.mg['${t.F}']`, 'keep'); await t.is('venster dicht', '!modalClose', true, t.f); await t.is('wacht op de ander', "/^Waiting for/.test($('#okbtn').textContent)", true, t.f);
    await t.is('de ander ziet dat', "/keeps 7 cards/.test($('#modal .ohi').textContent)", true, t.o);
    for (let i = 1; i <= 2; i++) { await t.o.click('#modal .ohb .no'); await t.is('mulligan', `G.mull['${t.O}']`, i, t.f); await t.is('zeven nieuwe', shown, 7, t.o); }
    await t.is('nieuwe titel', title, 'Your new hand', t.o); await t.o.click('#modal .ohb .yes'); await t.is('kiezen', title, 'Choose 2 cards for the bottom of your library', t.o);
    await t.is('nog niet', "$('#modal .ohb .yes').disabled", true, t.o); await t.o.evaluate(() => { for (const i of [0, 6]) document.querySelectorAll('#modal .ohr .gc')[i].click(); });
    const ids = await t.o.evaluate(() => [...document.querySelectorAll('#modal .ohr .gc.sel')].map(e => e.dataset.hc));
    if (ids.length !== 2) throw Error('twee gekozen, niet ' + ids.length);
    await t.o.click('#modal .ohb .yes'); await t.is('vijf over', hand('O'), 5, t.f);
    await t.is('onderaan', `zoneOf('${t.O}', 'lib').slice(-2).map(([i]) => i).sort().join()`, ids.sort().join(), t.f); await t.is('het spel begint', '[opening(), canAct()].join()', 'false,true', t.f);
  });

  test('alleen je eigen kaarten en wat je controleert', async t => {
    await t.setup({ mijn: ['Cabbage Bear', 'F'], zijn: ['Cabbage Bear', 'O'], geleend: ['Cabbage Bear', 'O', { c: t.F }], graf: ['Cabbage Bear', 'O', { z: 'gy' }], h: ['Cabbage Bear', 'O', { z: 'hand' }] });
    for (const id of ['zijn', 'graf', 'h']) await t.do(id => { moveCard(id, 'ex'); }, id);
      await t.is('niets van de ander verplaatst', "['zijn', 'graf', 'h'].map(i => G.cards[i].z).join()", 'bf,gy,hand');
    const menu = id => t.f.evaluate(id => { hideMenu(); cardMenu(id, { clientX: 200, clientY: 200, preventDefault() {}, stopPropagation() {} }); return [...document.querySelectorAll('#menu button')].map(b => b.textContent).join(); }, id);
    if (await menu('zijn') !== 'Note about this card…') throw Error('menu van de ander: ' + await menu('zijn'));
    if (!/Sacrifice/.test(await menu('geleend'))) throw Error('menu van wat je controleert: ' + await menu('geleend'));
    await t.do(() => { hideMenu(); libMenu(other(S.persp), { clientX: 200, clientY: 200 }); }); await t.is('geen menu op zijn library', "$('#menu').style.display !== 'block'", true, t.f);
    await t.do(() => { sacrifice('geleend'); }); await t.is('wat je controleert wel', t.zone('geleend'), 'gy');
  });

  test('blokken staan vast zodra de verdediger klaar is', async t => {
    await t.setup({ groot: ['Dragon of the Pizza Oven', 'F', { atk: true, t: true }], muur: ['Cabbage Bear', 'O'], tweede: ['Cabbage Bear', 'O'] });
    await t.do(() => upd({ cards: { groot: { k: G.cards.muur.k } }, turn: { ph: PHIDX.block, ack: { a: false, b: false }, pr: other(G.turn.active), step: G.turn.step + 1 } })); await t.is('blokkeren mag', 'toBlock()', true);
    await t.do(async () => { await toggleBlock('muur', null, 'groot'); }, null, t.o); await t.is('geblokt', 'G.cards.muur.blk', 'groot'); await t.do(() => { okClick(); }, null, t.o); await t.is('vast', '[G.bd === G.turn.n, toBlock()].join()', 'true,false');
    await t.do(() => { upd({ turn: { pr: other(G.turn.active), ack: { a: false, b: false } } }); }); await t.is('weer aan zet', 'prioOf(G.turn) === S.persp', true);
    await t.do(async () => { await toggleBlock('tweede', null, 'groot'); await toggleBlock('muur'); }, null, t.o); await t.is('niets veranderd', '[G.cards.muur.blk, !!G.cards.tweede.blk].join()', 'groot,false', t.f);
  });

  test('chat en spelacties zijn in het logboek te scheiden', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F'] }); await t.do(() => { say('hoi daar'); }); await t.is('ballon van de ander', "[...document.querySelectorAll('#logbox .talk.opp q')].pop().textContent", 'hoi daar'); await t.is('eigen ballon', "[...document.querySelectorAll('#logbox .talk.me q')].pop().textContent", 'hoi daar', t.f);
    const kies = n => t.o.evaluate(n => { [...document.querySelectorAll('.lbh button')].find(b => b.textContent === n).click(); return [document.querySelectorAll('#logbox .talk').length > 0, document.querySelectorAll('#logbox > div:not(.talk)').length > 0].join(); }, n);
    for (const [n, w] of [['Chat', 'true,false'], ['Game', 'false,true'], ['All', 'true,true']]) { const g = await kies(n); if (g !== w) throw Error(`${n}: ${g}`); }
  });

  test('een trigger ligt op de stack: de ander kan reageren, en dan is het target weg', async t => {
    await t.setup({ ...t.lands(1, 'Mountain', 'O'), mijn: ['Cabbage Bear', 'F'], mentor: ['Testmentor', 'F', { z: 'hand' }], weg: ['Testvergeet', 'O', { z: 'hand' }] });
    await t.do(() => moveCard('mentor', 'bf', { ok: true })); await t.click('mijn');
    await t.is('op de stack', "stackCards().map(([, c]) => [c.tr, c.src, c.tg[0].ids[0]].join()).join()", '1,mentor,mijn'); await t.is('nog niets gebeurd', '!!(G.cards.mijn.cnt || {})["+1/+1"]', false); await t.is('de ander is aan zet', 'prioOf(G.turn) === S.persp', true);
    await t.do(() => moveCard('mijn', 'hand', { ok: true })); await t.is('terug in de hand', t.zone('mijn'), 'hand'); await t.resolve();
    await t.is('doet niets', "Object.values(G.log).some(e => e && /the ability of Testmentor has no legal target/.test(e.m))", true);
  });

  test('triggers van beide spelers: die van de actieve speler onderop', async t => {
    await t.setup({ a: ['Teststerver', 'F'], b: ['Teststerver', 'O'] });
    await t.do(() => { const p = { cards: {} }; for (const id of ['b', 'a']) movePatch(p, id, 'gy', { quiet: true }); upd(p); automation(); });
    await t.f.waitForFunction(() => stackCards().length === 2, null, { polling: 20 }).catch(() => { throw Error('niet allebei op de stack'); });
    const l = await t.f.evaluate(() => stackCards().map(([, c]) => c.by)); if (l.join() !== [t.O, t.F].join()) throw Error('volgorde: ' + l);
    await t.resolve(); await t.is('allebei gebeurd', '[G.life.a, G.life.b].join()', '23,23');
  });

  test('een trigger zonder geldig target gaat niet op de stack', async t => {
    await t.setup({ gat: ['Testgat', 'F', { z: 'hand' }] }); await t.do(() => moveCard('gat', 'bf', { ok: true }));
    await t.is('verwijderd', "Object.values(G.log).some(e => e && /the trigger of Testgat has no legal target/.test(e.m))", true); await t.is('niets op de stack', 'stackCards().length + trigs().length', 0);
  });

  test('targets die iets gemeen moeten hebben, en een grens die van X afhangt', async t => {
    await t.setup({ een: ['Cabbage Bear', 'F'], twee: ['Cabbage Bear', 'O'], drie: ['Teststerver', 'O'], ruil: ['Testruil', 'F', { z: 'hand' }], kist: ['Testkist', 'F', { z: 'hand' }] });
    const ids = "S.pick ? [...S.pick.ids].sort().join() : ''";
    await t.do(() => moveCard('ruil', 'bf', { ok: true })); await t.is('alleen met een gelijke', ids, 'een,twee', t.f); await t.click('een'); await t.is('de andere', ids, 'twee', t.f); await t.click('twee');
    await t.f.waitForFunction(() => modalClose && document.querySelector('#modal .yn.yes')); await t.f.evaluate(() => { document.querySelector('#modal .yn.yes').click(); }); await t.is('geruild', '[G.cards.een.c, G.cards.twee.c].join()', [t.O, t.F].join());
    await t.do(() => moveCard('kist', 'bf', { ok: true })); await t.is('mana value 1 of minder', ids, 'drie', t.f); await t.click('drie'); await t.is('in exile', t.zone('drie'), 'ex');
  });

  test('account: gebruikersnaam kiezen, oude decks overnemen, en op een ander apparaat dezelfde decks', async t => {
    const x = t.id.toLowerCase() + Date.now().toString(36), oud = 'oud' + x, naam = 'Kim ' + x, pages = [];
    const open = async uid => {
      const c = await t.browser.newContext({ viewport: { width: 1200, height: 800 } }), p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => t.errors.push(e.message)); pages.push(c);
      if (uid) await c.addInitScript(u => localStorage.setItem('kit.speler', u), uid);
      await p.goto(t.f.url()); await p.waitForFunction(() => typeof S !== 'undefined' && S.uid && S.accReady && LIB.size > 5); return p;
    };
    try {
      await t.f.evaluate(([id, x]) => S.db.doc('decks/' + id).set({ name: 'Oud deck', by: 'kim ' + x, cards: { basic_G: 40 } }), [oud, x]);
      const p = await open(); await t.is('het welkom komt vanzelf', "$('#modal h2').textContent + ' ' + document.querySelectorAll('.wlt li').length", await p.evaluate(() => `Welcome to ${SET.app || 'the table'} 3`), p);
      await t.is('nog geen decks', 'Object.keys(S.decks).length', 0, p); await t.is('het oude deck staat erbij', `Object.keys(S.loose).includes('${oud}')`, true, p);
      await p.locator('#accname').fill(' a '); await p.getByRole('button', { name: 'Create account' }).last().click(); await t.is('te kort', "$('.acf .err').textContent", 'Choose a name of at least 2 characters.', p);
      await p.evaluate(() => S.db.doc('accounts/anders').set({ n: 'Bezet' })); await p.waitForFunction(() => S.accs.anders);
      await p.locator('#accname').fill('  bezet '); await p.getByRole('button', { name: 'Create account' }).last().click(); await t.is('bezet', "$('.acf .err').textContent", 'Someone else already has that username.', p);
      await p.locator('#accname').fill(naam); await p.locator('.acl label', { hasText: 'saved by kim ' + x }).locator('input').check(); await p.getByRole('button', { name: 'Create account' }).last().click();
      await t.is('dan je avatar', "$('#modal h2').textContent", 'Choose your avatar', p); await p.locator('.avs button').nth(1).click(); const av = await p.evaluate(() => avatars()[1].id); await p.getByRole('button', { name: 'Next' }).click();
      await t.is('en die is meteen bewaard', 'S.acc.look && S.acc.look.av', av, p); await p.getByRole('button', { name: 'Main color: green' }).click(); await p.getByRole('button', { name: 'Next' }).click(); await p.locator('.rugs button').last().click(); await p.getByRole('button', { name: 'Back', exact: true }).click(); await t.is('terug kan', "$('#modal h2').textContent", 'Design your shield', p);
      await p.getByRole('button', { name: 'Next' }).click(); await p.getByRole('button', { name: 'Next' }).click(); await t.is('klaar, met drie manieren om te beginnen', "$('#modal h2').textContent + document.querySelectorAll('.wlw button').length", 'You’re ready3', p); await t.is('alles bewaard', "[S.acc.look.av, S.acc.look.sh.c1, S.acc.look.rug].join()", av + ',groen,wapen', p);
      await p.locator('.wlw button', { hasText: 'Sealed' }).click(); await t.is('daar begin je', 'S.view', 'sealed', p); await p.evaluate(() => go('play'));
      await t.is('ingelogd', "[S.acc && S.acc.n, S.name, $('#who span:last-child').textContent, !!modalClose].join()", [naam, naam, naam, false].join(), p);
      await t.is('het deck is van deze speler', "Object.values(S.decks).map(d => d.name + d.by).join()", 'Oud deck' + naam, p); await t.is('en niet meer los', `Object.keys(S.loose).includes('${oud}')`, false, t.f); await t.is('een ander ziet het niet', `Object.keys(S.decks).includes('${oud}')`, false, t.f);
      const q = await open(await p.evaluate(() => S.uid)); await t.is('ander apparaat: zelfde account, geen welkom', '[S.name, Object.keys(S.decks).join(), !!modalClose].join()', [naam, oud, false].join(), q);
      await p.evaluate(() => { go('decks'); S.deck.cards = { basic_R: 40 }; S.deck.name = 'Nieuw'; return saveDeck(); }); await t.is('een nieuw deck komt ook daar', 'Object.values(S.decks).map(d => d.name).sort().join()', 'Nieuw,Oud deck', q);
      await q.evaluate(() => go('me')); await q.locator('.mdk', { hasText: 'Nieuw' }).getByRole('button', { name: 'Rename' }).click(); await q.locator('#modal input').fill('Vuur'); await q.getByRole('button', { name: 'OK' }).click(); await t.is('hernoemd', 'Object.values(S.decks).map(d => d.name).sort().join()', 'Oud deck,Vuur', p);
      await q.locator('.mdk', { hasText: 'Vuur' }).getByRole('button', { name: 'Delete' }).click(); await q.getByRole('button', { name: 'Yes' }).click(); await t.is('weg', 'Object.values(S.decks).map(d => d.name).join()', 'Oud deck', p);
      await q.locator('.mdk', { hasText: 'Oud deck' }).getByRole('button', { name: 'Open' }).click(); await t.is('open in de deckbouwer', '[S.view, S.deck.id].join()', 'decks,' + oud, q);
      await q.evaluate(() => { go('me'); accountDialog(); }); await q.locator('#accname').fill(naam + '2'); await q.getByRole('button', { name: 'Save' }).click(); await t.is('nieuwe naam, ook daar', 'S.name', naam + '2', p); await t.is('en het venster is dicht', '!!modalClose', false, q);
      await q.evaluate(() => { signIn(null); go('me'); }); await t.is('zonder identiteit: alleen een naam, en de gedeelde decks', "[$('#who').hidden, $('#mynamebox').hidden, Object.keys(S.decks).join() === Object.keys(S.loose).join(), needName()].join()", 'true,false,true,false', q);
      await q.evaluate(() => { S.uid = undefined; setName(''); store.set('mtgkit.hello', ''); go('play'); signIn(null); }); await q.locator('#accname').fill('Gast'); await q.getByRole('button', { name: 'Next' }).click(); await t.is('een gast zonder account krijgt hetzelfde welkom', "[S.name, $('#modal h2').textContent].join()", 'Gast,Choose your avatar', q); await q.getByRole('button', { name: 'Skip' }).click(); await t.is('en daarna niet meer', "[store.get('mtgkit.hello'), !!modalClose].join()", '1,false', q);
    } finally { for (const c of pages) await c.close(); await t.f.evaluate(async id => { await S.db.doc('accounts/anders').delete(); await S.db.doc('decks/' + id).delete(); }, oud); }
  });

  test('account: spelen met elkaars eigen deck, verder op een ander apparaat, en je uitslagen', async t => {
    await t.setup({}); const id = t.id + 'acc', kaart = `[...document.querySelectorAll('#v-play .gcard')].find(e => e.textContent.includes('${id}'))`;
    try {
      for (const p of [t.f, t.o]) await p.evaluate(async id => { await deckRef(id + S.name).set({ name: 'Deck ' + S.name, by: S.name, cards: { basic_G: 40 }, updated: 1 }); go('play'); }, id);
      await t.f.evaluate(async id => { await S.db.doc('lobby/' + id).set({ title: id, created: 3, status: 'lobby', host: 'oud', hostUid: S.uid, seats: { a: { tab: 'oud', uid: S.uid, name: S.name, deck: id + S.name, deckName: 'Deck ' + S.name, ready: true, look: { av: '1' } }, b: { tab: '', name: '', deck: '', deckName: '', ready: false } } }); tellLobby(id); }, id);
      await t.o.waitForFunction(id => S.lobbies[id], id); await t.o.locator('.gcard', { hasText: id }).getByRole('button', { name: 'Join' }).click();
      await t.o.locator('.gcard', { hasText: id }).locator('select').selectOption(id + await t.o.evaluate(() => S.name)); await t.is('alleen eigen decks in de lijst', `${kaart}.querySelectorAll('select option').length`, 2);
      await t.o.evaluate(id => setLobby(id, { seats: { b: { ready: true } } }), id);
      await t.f.locator('.gcard', { hasText: id }).getByRole('button', { name: 'Continue here' }).click(); await t.is('weer mijn plek', `mySeatsIn(S.lobbies['${id}']).join()`, 'a', t.f);
      await t.f.locator('.gcard', { hasText: id }).getByRole('button', { name: 'Start game' }).click(); for (const p of [t.f, t.o]) await t.is('aan tafel', '[S.gid, !!G, S.spect].join()', id + ',true,false', p);
      await t.is('beide decks', "['a', 'b'].map(s => Object.values(G.cards).filter(c => c.o === s).length).join()", '40,40');
      for (const p of [t.f, t.o]) await p.evaluate(() => { if (modalClose) modalClose(); go('play'); });
      await t.f.evaluate(id => setLobby(id, { seats: { a: { tab: 'oud' } } }), id); await t.f.evaluate(id => S.db.doc('games/' + id).update({ seats: { a: { tab: 'oud' } } }), id);
      await t.is('de ander kan mijn plek niet overnemen', `(go('play'), [...${kaart}.querySelectorAll('button')].some(b => /Continue/.test(b.textContent)))`, false);
      await t.f.locator('.gcard', { hasText: id }).getByRole('button', { name: 'Continue here' }).click(); await t.is('ik wel', '[S.gid, !!G, mySeats().join()].join()', id + ',true,a', t.f);
      await t.do(() => finishGame('a', 'test')); await t.is('uitslag met account', `Object.values(S.results).filter(x => x.seats.a.deck === '${id}' + x.seats.a.name).map(x => [!!x.seats.a.uid, !!x.seats.b.uid, x.w].join()).join()`, 'true,true,a');
      for (const [p, w] of [[t.f, '1 games? 1 won'], [t.o, '1 games? 0 won']]) { await p.evaluate(() => go('me')); await t.is('mijn cijfers: ' + w, `[...document.querySelectorAll('.tel > div')].slice(0, 2).map(e => e.textContent).join(' ')`, w.includes('1 won') ? '1game 1won' : '1game 0won', p); }
      await t.is('per deck', "[...$('#v-me .mdks').querySelectorAll('.mdk .small')].map(e => /won 1 of 1/.test(e.textContent)).join()", 'true', t.f);
    } finally {
      await t.f.evaluate(async id => { for (const [k, x] of Object.entries(S.results)) if (String((x.seats.a || {}).deck).startsWith(id)) await S.db.doc('uitslagen/' + k).delete(); }, id);
      for (const p of [t.f, t.o]) { await p.evaluate(async ([g, id]) => { await deckRef(id + S.name).delete(); openGame(g); }, [t.id, id]); await p.waitForFunction(() => S.view === 'game' && G && !S.spect); }
      await t.f.evaluate(async id => { await S.db.doc('lobby/' + id).delete(); await S.db.doc('games/' + id).delete(); }, id);
    }
  });

  // ---- recordings (opname.js) ----
  const opgenomen = async (t, id, fn) => {   // a game of its own, from the first change to the recording that is put together afterwards
    const A = t.F === 'a' ? t.f : t.o;   // the page in seat a: the seat with an account
    await t.f.evaluate(async ([id, uid]) => { const l = clone(S.lobbies[S.gid]), d = { deck: 'o' + id, ready: true };
      await S.db.doc('decks/o' + id).set({ name: 'O', pool: { basic_G: 40 }, cards: { basic_G: 20, basic_R: 20 }, by: 'x' });
      for (const s of ['a', 'b']) l.seats[s] = { ...l.seats[s], ...d, uid: s === 'a' ? uid : '' }; await S.db.doc('lobby/' + id).set({ ...l, title: id, created: 4, status: 'lobby', bo: 1, past: null }); await new Promise(r => setTimeout(r, 300)); await startGame(id); }, [id, await A.evaluate(() => S.uid)]);
    await t.o.evaluate(id => openGame(id), id); for (const p of [t.f, t.o]) await p.waitForFunction(id => S.gid === id && G && !S.spect, id);
    try { await t.f.evaluate(() => { if (modalClose) modalClose(); upd({ mg: null }); }); await t.o.waitForFunction(() => !G.mg); await t.o.evaluate(() => { if (modalClose) modalClose(); }); await fn(await t.f.evaluate(() => resId()), A, A === t.f ? t.o : t.f); }
    finally {
      for (const p of [t.f, t.o]) { await p.evaluate(g => { if (modalClose) modalClose(); openGame(g); }, t.id); await p.waitForFunction(g => S.gid === g && G && !S.spect, t.id); }
      await t.f.evaluate(async id => { for (const c of ['uitslagen', 'replays', 'opnames']) for (const x of (await S.db.collection(c).get()).docs) if (x.id.startsWith(id)) await S.db.doc(c + '/' + x.id).delete(); for (const p of ['lobby/', 'games/', 'decks/o']) await S.db.doc(p + id).delete(); }, id);
    }
  };
  const speelNa = `(async key => { const r = (await S.db.doc('replays/' + key).get()).data(), o = await recUnpack(r.d), g = o.s; for (const x of o.e) dmerge(g, x[2]); return { r, o, g }; })`;
  const klaar = (t, key) => t.is('de opname staat klaar', `S.db.doc('replays/${key}').get().then(s => s.exists)`, true, t.f);

  test('opname: het hele potje is na te spelen, ook na een undo, en een geheime kaart heeft geen naam', async t => {
    await opgenomen(t, t.id + 'op', async (key, A) => {
      const hand = await t.f.evaluate(() => zoneOf(S.persp, 'hand').map(([i]) => i));
      await t.do(i => { const p = {}; movePatch(p, i, 'land', { quiet: true }); upd(p); }, hand[0]); await t.is('land ligt er', `G.cards.${hand[0]}.z`, 'land');
      await t.f.evaluate(() => new Promise(r => setTimeout(r, 350))); await t.do(() => upd({ life: { [S.persp]: 11 } })); await t.is('leven', t.life('F').replace(t.F, await t.f.evaluate(() => S.persp)), 11);
      await t.do(() => undo()); await t.is('teruggezet', t.life('F').replace(t.F, await t.f.evaluate(() => S.persp)), 20);
      await t.do(() => upd({ life: { [S.persp]: 17 } }), null, t.o); await t.is('de ander ook', `G.life.${await t.o.evaluate(() => S.persp)}`, 17, t.f);
      await t.is('beurt 1 is nog niet verstuurd, maar wel onthouden', `Object.keys(localStorage).some(k => k.startsWith('mtgkit.rec.${key}'))`, true, t.f);
      const w = await t.f.evaluate(() => S.persp); await t.do(w => finishGame(w, 'test'), w); await klaar(t, key);
      const uit = await t.f.evaluate(async ([fn, key]) => { const { r, o, g } = await (0, eval)(fn)(key), { log, rv, ...x } = g, { log: l2, rv: r2, ...y } = clone(G); for (const c of [...Object.values(x.cards), ...Object.values(y.cards)]) { delete c.k; delete c.art; }
        return { gap: r.gap, undo: o.e.filter(q => q[3]).length, diff: Object.keys(recDiff(x, y)).join(), w: r.w, log: Object.values(l2).every(q => !q || Object.values(log).some(z => z && z.ts === q.ts && z.m === q.m)), a: Object.keys(o.k).filter(i => i[0] === 'a').length, b: Object.keys(o.k).filter(i => i[0] === 'b').length }; }, [speelNa, key]);
      const mine = await t.f.evaluate(() => S.persp), want = { gap: 0, undo: 1, diff: '', w, log: true, a: mine === 'a' ? 1 : 0, b: 40 };   // the b seat has no account here, so its names are in the replay
      if (JSON.stringify(uit) !== JSON.stringify(want)) throw Error(JSON.stringify(uit) + ', verwacht ' + JSON.stringify(want));
      await t.is('mijn eigen kaarten staan apart', `S.db.doc('geheim/' + S.uid + '/potjes/${key}').get().then(async s => Object.keys(await recUnpack(s.data().d)).length)`, 40, A);
      await t.is('opgeruimd', `Promise.all([S.db.doc('opnames/${key}').get(), S.db.collection('opnames/${key}/delen').get()]).then(([a, b]) => [a.exists, b.size].join())`, 'false,0', t.f);
      await t.is('de uitslag weet het format en de beurten', `(x => [x.seats.a.fmt, x.seats.a.mull, x.t0 > 0, x.turns.split('/').length, x.turns.split(',').length].join())(S.results['${key}'])`, 'sealed,0,true,1,9', t.f);
      await t.do(() => resumeGame()); await t.is('weer bezig', `S.db.doc('replays/${key}').get().then(s => s.exists)`, false, t.f); await t.is('voor beiden', 'G.status', 'play');
      await t.do(() => upd({ life: { [S.persp]: 5 } }), null, t.o); await t.is('verder', `G.life.${await t.o.evaluate(() => S.persp)}`, 5, t.f);
      await t.do(() => finishGame('', 'agreed')); await klaar(t, key);
      await t.is('een geheel', `${speelNa}('${key}').then(({ r, g }) => [r.gap, r.w, g.life[other(S.persp)], g.status].join())`, '0,,5,done', t.f);
    });
  });

  test('opname: niet verstuurde stappen komen later alsnog, en een einde vanuit de lobby', async t => {
    await opgenomen(t, t.id + 'oq', async key => {
      const wie = await t.o.evaluate(() => S.persp);
      await t.do(() => upd({ life: { [S.persp]: 9 } }), null, t.o); await t.is('gezien', `G.life.${wie}`, 9, t.f);
      const bak = await t.o.evaluate(() => { const l = REC.buf; REC.buf = []; return l.some(e => (e[4].life || {})[S.persp] === 9) ? JSON.stringify(l) : 'al verstuurd'; });   // as if that page was closed before it could send them
      if (bak === 'al verstuurd') throw new Error('de stap is al verstuurd, terwijl de beurt nog loopt');
      await t.f.evaluate(async id => { const g = (await S.db.doc('games/' + id).get()).data(); await storeEnd(id, g, 'a', 'ended', true); }, await t.f.evaluate(() => S.gid));
      await t.f.waitForTimeout(1500); await t.is('nog niet compleet', `S.db.doc('replays/${key}').get().then(s => s.exists)`, false, t.f);
      await t.o.evaluate(async ([key, bak]) => { localStorage.setItem('mtgkit.rec.' + key + '.weg', bak); }, [key, bak]);
      await t.o.evaluate(async key => { const l = JSON.parse(localStorage.getItem('mtgkit.rec.' + key + '.weg')); localStorage.removeItem('mtgkit.rec.' + key + '.weg'); localStorage.setItem('mtgkit.rec.' + key + '.' + S.tab, JSON.stringify(l)); REC.key = ''; await recSweep(); }, key);
      await klaar(t, key); await t.is('compleet', `${speelNa}('${key}').then(({ r, g }) => [r.gap, r.w, r.why, g.life.${wie}, g.status].join())`, '0,a,ended,9,done', t.f);
    });
  });

  test('replay: stap voor stap terugkijken, met alleen de handen die je mag zien', async t => {
    await opgenomen(t, t.id + 'or', async (key, p, q) => {
      await t.do(() => { const i = zoneOf(S.persp, 'hand')[0][0], p = {}; movePatch(p, i, 'land', { quiet: true }); upd(logp(p, S.persp, 'speelt een land')); });
      await t.do(() => upd(logp({ life: { a: 12 } }, 'a', 'verliest 8'))); await t.is('leven', 'G.life.a', 12); await t.do(() => upd(logp({ turn: { n: 2, active: other(G.turn.active) } }, '', 'beurt 2'))); await t.do(() => upd(logp({ life: { b: 3 } }, 'b', 'verliest 17')));
      await t.do(() => finishGame('a', 'test')); await klaar(t, key); await p.evaluate(() => { S.echt = S.owner; S.owner = false; });
      await p.getByRole('button', { name: '▶ Watch replay' }).click(); await p.waitForFunction(() => S.rep && G); await t.is('aan het begin', '[G.life.a, G.turn.n, S.persp, S.gid].join()', '20,1,a,', p);
      await p.keyboard.press('ArrowRight'); await t.is('een stap', 'S.rep.i', 1, p); await p.keyboard.press('End'); await t.is('het einde', '[G.life.a, G.life.b, G.turn.n, G.status].join()', '12,3,2,done', p);
      await t.is('mijn hand open, die van de ander dicht', "[!!$('[data-hand] .back'), !!$('[data-ohand] .back'), repItems().map(q => q[0]).includes('Show both hands')].join()", 'false,true,false', p);
      await p.keyboard.press('Shift+ArrowLeft'); await t.is('begin van beurt 2', '[G.turn.n, G.life.b].join()', '2,20', p); await p.keyboard.press('Home'); await t.is('weer terug', 'G.life.a', 20, p);
      await p.evaluate(() => repMark()); await p.locator('#modal textarea').fill('Wat nu?'); await p.locator('#modal input[type=checkbox]').check(); await p.getByRole('button', { name: 'Save' }).click(); await t.is('gemarkeerd', "Object.values(S.moments).filter(m => m.x === 'Wat nu?').length", 1, p);
      await q.evaluate(() => { S.owner = false; const [id, m] = Object.entries(S.moments).find(([, m]) => m.x === 'Wat nu?'); return momWatch(id, m); }); await q.waitForFunction(() => S.rep && S.rep.locked && G);
      await t.is('een ander ziet alleen dat moment', "[S.persp, !!$('[data-hand] .back'), !!$('[data-ohand] .back'), !!$('.rtl'), $('.rq b').textContent].join()", 'a,false,true,false,Wat nu?', q); await q.evaluate(() => { repClose(); S.owner = true; });
      await p.evaluate(() => { S.owner = true; return repOpen(S.rep.key); }); await p.waitForFunction(() => S.rep && S.rep.sees.b); await p.evaluate(() => { repShow(2); repItems().find(q => q[0] === 'Show both hands')[1](); }); await t.is('de eigenaar ziet beide', "!!$('[data-ohand] .back')", false, p);
      const oud = await p.evaluate(() => G.life.a); await p.evaluate(() => { repOn(); }); await p.getByRole('button', { name: 'Play on', exact: true }).click(); await p.waitForFunction(() => !S.rep && G && G.solo && G.status === 'play'); await t.is('verder vanaf hier', '[G.life.a, !!G.rec, mySeats().length].join()', `${oud},false,2`, p);
      await p.evaluate(async () => { const id = S.gid; go('play'); await S.db.doc('games/' + id).delete(); await S.db.doc('lobby/' + id).delete(); for (const [i, m] of Object.entries(S.moments)) if (m.x === 'Wat nu?') await S.db.doc('momenten/' + i).delete(); });
      for (const q of [t.f, t.o]) await q.evaluate(() => { S.owner = true; });
    });
  });

  test('uitslagen: lijst met filters, en cijfers alleen voor de eigenaar', async t => {
    const maak = (id, a, b, fmt, w) => t.f.evaluate(async ([id, a, b, fmt, w]) => { const k = [...LIB.values()].find(c => c.n === 'Cabbage Bear').k, seat = n => ({ name: n, uid: '', deck: '', deckName: n, life: 1, fmt, mull: 0, cards: { [k]: { n: 3, h: 1, p: 3 } } }); await S.db.doc('uitslagen/' + id).set({ ts: Date.now(), t0: Date.now() - 6e5, n: 9, first: 'a', w, why: 'test', seats: { a: seat(a), b: seat(b) } }); }, [id, a, b, fmt, w]);
    try {
      await maak('zz1', 'Zus' + t.id, 'Broer' + t.id, 'draft', 'a'); await maak('zz2', 'Zus' + t.id, 'Oom' + t.id, 'sealed', 'b'); await t.is('binnen', "!!(S.results.zz1 && S.results.zz2)", true, t.f);
      await t.do(id => { go('res'); S.resTab = 'games'; Object.assign(FIL, { who: 'Zus' + id, fmt: 'draft' }); renderRes(); }, t.id); await t.is('gefilterd', "[...document.querySelectorAll('.gmr')].map(e => e.querySelectorAll('.gsd>span>b')[1].textContent).join()", 'Broer' + t.id, t.f);
      await t.do(() => { FIL.fmt = ''; FIL.card = 'cabbage'; renderRes(); }); await t.is('op kaart', "document.querySelectorAll('.gmr').length", 2, t.f);
      await t.is('cijfers per kaart', "(l => [l.h, Math.round(l.hp * 100), Math.round(l.co * 100), Math.round(l.op * 100), l.np].join())(statRows([S.results.zz1, S.results.zz2], {}, '').find(y => y.n === 'Cabbage Bear'))", '4,50,50,50,', t.f);
      await t.is('mediaan', '[median([]), median([14, 1, 2]), median([1, 4])].join()', ',2,2.5', t.f);
      await t.is('picks van mensen', "(o => ['A', 'B', 'C', 'F'].map(k => median(o[k].at) + ' ' + median(o[k].seen)).join())(pickStats([{ packs: ['A B C/D E F'], p: { 0: 'A E C', 1: 'D B F' }, seats: [{ p: 'x' }, { p: 'y' }] }, { packs: ['A B/C D'], p: { 0: 'A' }, seats: [{ p: 'x' }, { p: 'y' }] }]))", '1 1,2 1.5,3 2.5,3 2.5', t.f);
      await t.do(() => { S.resTab = 'cards'; CF.by = ''; FIL.card = 'niets'; renderRes(); }); await t.f.locator('.cfn', { hasText: 'Cabbage Bear' }).click(); await t.is('van kaart naar potjes', "[S.resTab, FIL.card, document.querySelectorAll('.gmr').length].join()", 'games,Cabbage Bear,2', t.f);
      await t.do(() => { S.owner = false; S.resTab = 'cards'; renderRes(); }); await t.is('geen tab Cards', "[...document.querySelectorAll('#v-res .tabs button')].some(e => e.textContent === 'Cards')", false, t.f);
    } finally { await t.f.evaluate(async g => { S.owner = true; S.resTab = 'games'; Object.assign(FIL, { who: '', fmt: '', col: '', card: '' }); for (const i of ['zz1', 'zz2']) await S.db.doc('uitslagen/' + i).delete(); openGame(g); }, t.id); await t.f.waitForFunction(() => S.view === 'game' && G); }
  });

  // ---- Players: online, uitdagen
  const spelers = fn => async t => {   // beide spelers van tafel en op Play, met een eigen deck; naderhand weer aan tafel en alles opgeruimd
    await t.setup({}); const id = t.id.toLowerCase() + 'sp', uid = [await t.f.evaluate(() => S.uid), await t.o.evaluate(() => S.uid)], nm = [await t.f.evaluate(() => S.name), await t.o.evaluate(() => S.name)];
    const samen = `Object.entries(S.lobbies).filter(([, l]) => l.inv && [l.inv.from, l.inv.to].sort().join() === '${[...uid].sort().join()}')`;
    try {
      for (const p of [t.f, t.o]) await p.evaluate(async id => { await deckRef(id + S.name).set({ name: 'Deck ' + S.name, by: S.name, cards: { basic_G: 40 }, updated: 1 }); go('play'); }, id);
      await fn(t, { id, uid, nm, samen });
    } finally {
      for (const p of [t.f, t.o]) await p.evaluate(async ([g, id]) => { S.prefs.plklein = false; plShow(false); await deckRef(id + S.name).delete(); openGame(g); }, [t.id, id]).catch(() => {});
      await t.f.evaluate(async samen => { for (const [k] of (0, eval)(samen)) { await S.db.doc('lobby/' + k).delete(); await S.db.doc('games/' + k).delete(); } }, samen);
      for (const p of [t.f, t.o]) await p.waitForFunction(() => S.view === 'game' && G && !S.spect);
    }
  };
  const rij = uid => `(plList().find(q => q.id === '${uid}') || {})`;

  test('spelers: wie er online is en wat die doet', spelers(async (t, { uid, nm }) => {
    await t.is('online', `${rij(uid[1])}.t`, 'Looking around', t.f);
    await t.o.evaluate(() => go('decks')); await t.is('bouwt een deck', `${rij(uid[1])}.t`, 'Building a deck', t.f);
    await t.o.evaluate(() => go('sealed')); await t.is('bouwt sealed', `${rij(uid[1])}.t`, 'Building a sealed deck', t.f);
    await t.o.evaluate(g => openGame(g), t.id); await t.is('in een potje, dus oranje en te bekijken', `(q => [q.t, q.cls, q.g].join())(${rij(uid[1])})`, `Playing against ${nm[0]},bz,${t.id}`, t.f);
    await t.is('jezelf niet', `plList().some(q => q.id === S.uid)`, false, t.f);
    await t.f.evaluate(() => { S.peers = S.peers.filter(p => p.isMe); plDraw(); }); await t.is('weg: laatst gezien', `[${rij(uid[1])}.on, /^(Last here|Offline)/.test(${rij(uid[1])}.t)].join()`, 'false,true', t.f);
    await t.is('tijd', "[plAgo(0), plAgo(Date.now()), plAgo(Date.now() - 10 * 6e4), plAgo(Date.now() - 864e5), plAgo(Date.now() - 4 * 864e5)].map(x => x.replace(/at \\d\\d:\\d\\d/, '10 minutes ago')).join('|')", 'Offline|Last here just now|Last here 10 minutes ago|Last here yesterday|Last here 4 days ago', t.f);
  }));

  test('spelers: uitdagen, aannemen, en vanzelf samen aan tafel', spelers(async (t, { id, uid, nm, samen }) => {
    await t.o.evaluate(() => go('sealed')); await t.f.locator('#plb').click(); await t.f.evaluate(u => plShow(true, u), uid[1]);
    await t.f.getByRole('button', { name: 'Best of one' }).last().click(); await t.f.getByRole('button', { name: 'Challenge ' + nm[1], exact: true }).last().click();
    await t.is('de brief', "($('#brief h3') || {}).textContent", nm[0] + ' challenges you'); await t.is('best of one', "/^Best of one/.test($('#brief p').textContent)", true);
    await t.is('de uitdager wacht', "[...$('#spl').querySelectorAll('.fm button')].map(b => b.textContent).join()", 'Withdraw', t.f);
    await t.o.locator('#brief').getByRole('button', { name: 'Accept' }).click(); await t.is('naar Play, brief weg', "[S.view, !!$('#brief')].join()", 'play,false');
    await t.is('de uitdager weet het', `${samen}.map(([, l]) => l.inv.st + l.inv.seen).join()`, 'yes1', t.f); await t.f.evaluate(() => plShow(false));
    for (const p of [t.o, t.f]) { const k = p.locator('.gcard', { hasText: `${nm[0]} against ${nm[1]}` }).filter({ has: p.locator('select') }); await k.locator('select').selectOption(id + await p.evaluate(() => S.name)); await p.evaluate(s => { const [k, l] = (0, eval)(s)[0]; return setLobby(k, { seats: { [mySeatsIn(l)[0]]: { ready: true } } }); }, samen); }
    for (const p of [t.f, t.o]) await t.is('samen aan tafel', `[S.view, S.gid === (${samen}[0] || [])[0], !!G && G.status, S.spect].join()`, 'game,true,play,false', p);
  }));

  test('spelers: later, weigeren, intrekken en verlopen', spelers(async (t, { uid, nm, samen }) => {
    const daag = () => t.f.evaluate(u => plChallenge(u), uid[1]), brief = "($('#brief h3') || {}).textContent || ''";
    await daag(); await t.is('brief', brief, nm[0] + ' challenges you'); await daag(); await t.is('niet dubbel', samen + '.length', 1);
    await t.o.locator('#brief').getByRole('button', { name: 'Later' }).click(); await t.is('weg, maar nog te beantwoorden', `[!!$('#brief'), plMail().length, $('#plb .bdg').textContent].join()`, 'false,1,1');
    await t.is('en dat ziet de uitdager', `(plShow(true, '${uid[1]}'), /They’ll answer later/.test($('#spl').textContent))`, true, t.f);
    await t.o.evaluate(u => plShow(true, u), uid[0]); await t.o.locator('#spl').getByRole('button', { name: 'Decline' }).click(); await t.f.evaluate(() => plShow(false));
    await t.is('geweigerd', brief, nm[1] + ' can’t play now', t.f); await t.f.locator('#brief').getByRole('button', { name: 'OK' }).click(); await t.is('opgeruimd', samen + '.length', 0);
    await t.o.evaluate(() => plShow(false)); await daag(); await t.is('opnieuw', brief, nm[0] + ' challenges you'); await t.f.evaluate(s => plDrop((0, eval)(s)[0][0]), samen); await t.is('ingetrokken: de brief gaat weg', brief, '');
    await daag(); await t.is('en weer', brief, nm[0] + ' challenges you'); await t.f.evaluate(s => setLobby((0, eval)(s)[0][0], { inv: { at: Date.now() - 4 * 864e5 } }), samen); await t.is('na drie dagen vervallen', `[${samen}.length, ${brief}].join()`, '0,');
  }));

  test('spelers: een uitdaging tijdens een potje is alleen een zegel', spelers(async (t, { uid, nm, samen }) => {
    await t.o.evaluate(g => openGame(g), t.id); await t.o.waitForFunction(() => G && !S.spect); await t.is('geen zegel', "$('#zegel').hidden", true);
    await t.f.evaluate(u => plChallenge(u), uid[1]); await t.is('zegel, geen brief', "[$('#zegel').hidden, !!$('#brief'), PL.open].join()", 'false,false,false');
    await t.phone(412, 760, async v => { await t.is('ook op de telefoon', "(r => r.width > 20 && r.right <= innerWidth && r.top >= 0)($('#zegel').getBoundingClientRect())", true); await v.tap('#zegel'); await t.is('open', "[PL.open, $('#spl .prn .bdg') && 1].join()", 'true,1'); await v.tap('#spl .x'); await t.is('dicht', 'PL.open', false); }, t.o);
    await t.o.locator('#zegel').click(); await t.is('het paneel, over de tafel', "[S.view, /Challenges you/.test($('#spl').textContent)].join()", 'game,true'); await t.o.keyboard.press('Escape'); await t.is('Escape sluit', 'PL.open', false);
    await t.o.evaluate(() => go('play')); await t.is('na het potje de brief', "($('#brief h3') || {}).textContent", nm[0] + ' challenges you');
  }));

  test('spelers: een ander ziet de uitdaging niet, en alleen met een account', spelers(async (t, { uid, samen }) => {
    await t.f.evaluate(u => plChallenge(u), uid[1]); await t.is('de ander wel', "document.querySelectorAll('#v-play .gcard button').length > 0 && [...document.querySelectorAll('#v-play .gcard')].some(e => /Decline/.test(e.textContent))", true);
    await t.is('verborgen voor wie er niet bij hoort', `(l => { const u = S.uid; S.uid = 'derde'; const r = plHidden(l); S.uid = u; return [r, plHidden(l)].join(); })(${samen}[0][1])`, 'true,false');
    await t.is('zonder account', `(u => { S.uid = null; const l = plList(), r = [l.some(q => q.id === '${uid[0]}'), plMail().length, /signed in/.test(plCard(l.find(q => q.id === '${uid[0]}'), []).textContent)].join(); S.uid = u; return r; })(S.uid)`, 'true,0,true');
  }));

  test('spelers: op de telefoon een tabblad, dat je klein kunt maken', spelers(async (t, { uid, nm }) => {
    for (const [w, h] of [[412, 760], [360, 640], [840, 372]]) await t.phone(w, h, async v => {
      await t.is('tab past ' + w, "[...document.querySelectorAll('header nav button')].filter(b => b.offsetWidth).every(b => b.scrollWidth <= b.clientWidth + 1)", true, t.f);
      await v.tap('#pltab'); await t.is('open ' + w, "[PL.open, $('#spl').scrollWidth <= innerWidth].join()", 'true,true', t.f);
      await v.tap('header nav [data-view=decks]'); await t.is('een ander tabblad sluit het', '[PL.open, S.view].join()', 'false,decks', t.f);
    });
    await t.phone(412, 760, async v => {
      await v.tap('#pltab'); await v.tap('#plik'); await t.is('naar je account', '[S.view, PL.open].join()', 'me,false', t.f);
      await t.o.evaluate(u => plChallenge(u), uid[0]); await t.is('brief boven de tabs', "(b => !!b && b.getBoundingClientRect().bottom <= $('header').getBoundingClientRect().top)($('#brief'))", true, t.f);
      await v.tap('#brief .bt button:nth-child(2)'); await t.is('cijfer op de tab', "($('#pltab .bdg') || {}).textContent", '1', t.f);
      await v.tap('#pltab'); await t.f.evaluate(() => { const q = $('.pls'); q.scrollTop = 1e6; }); await v.tap('.plt:last-child'); await t.is('klein', "[$('#pltab').offsetWidth, $('#plmini').offsetWidth > 0, $('#plmini').className].join()", '0,true,nieuw', t.f);
      await v.tap('#plmini'); await t.is('weer gewoon', "[PL.open, $('#pltab').offsetWidth > 0, !!S.prefs.plklein].join()", 'true,true,false', t.f);
    });
  }));

  test('spelers: onderlinge stand, ook met oude uitslagen zonder account', async t => {
    await t.is('stand', `(x => headToHead({ uid: 'p', n: 'Ann' }, { uid: 'q', n: 'Bo' }, [x('p', 'Ann', 'q', 'Bo', 'a'), x('q', 'Bo', 'p', 'Ann', 'a'), x('', 'ann', '', 'BO', 'a'), x('p', 'Oude naam', 'q', 'Bo', ''), x('r', 'Ann', 'q', 'Bo', 'a'), x('p', 'Ann', 'z', 'Bo', 'a')]))((u, n, v, m, w) => ({ w, seats: { a: { uid: u, name: n }, b: { uid: v, name: m } } }))`, { w: 2, l: 1, d: 1 });
  });
};
