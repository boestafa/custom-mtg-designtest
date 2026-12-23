// De situaties die tests/playtest.js naspeelt. f = de speler die aan de beurt is (F), o = de tegenstander (O).
'use strict';
module.exports = test => {
  const tokens = (n, side) => `Object.values(G.cards).filter(c => c && c.tok && card(c.k).n === '${n}' && c.z === 'bf'${side ? ` && c.c === '${side}'` : ''}).length`;

  test('creature casten: over de stack, betaald en met summoning sickness', async t => {
    await t.setup({ ...t.lands(3, 'Forest'), beer: ['Cabbage Bear', 'F', { z: 'hand' }] });
    await t.do(() => { playCard('beer'); });
    await t.is('eerst op de stack', t.zone('beer'), 'stack');
    await t.pass(t.o);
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
    await t.button('Niemand kiezen');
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
    await t.f.getByText('Alleen tappen').click();
    await t.is('waarschuwing', "/activeert en de kosten betaalt/.test($('#modal').textContent)", true, t.f);
    await t.do(() => { modalClose(); });
    await t.is('chef niet getapt', 'G.cards.chef.t', false);
    await t.click('munt');
    await t.f.locator('#menu').getByText('one mana of any color').click();
    await t.button('groen');
    await t.is('Treasure weg, groene mana in de pool', `!G.cards.munt && G.pool.${t.F}.G`, 1);
  });

  test('dezelfde lands liggen naast elkaar', async t => {
    await t.setup({ a1: ['Forest', 'F', { z: 'land' }], a2: ['Community Kitchen', 'F', { z: 'land' }], a3: ['Island', 'F', { z: 'land' }], a4: ['Forest', 'F', { z: 'land' }], a5: ['Community Kitchen', 'F', { z: 'land' }], a6: ['Island', 'F', { z: 'land' }] });
    await t.is('volgorde', "[...document.querySelectorAll('[data-zone=\"me:land\"] .gc')].map(e => e.dataset.cid).join()", 'a3,a6,a1,a4,a2,a5', t.f);
  });

  test('ongedaan maken: terug naar de stand ervoor', async t => {
    await t.setup({ beer: ['Cabbage Bear', 'F'] });
    await t.do(() => { HIST.length = 0; moveCard('beer', 'gy', { ok: true }); });
    await t.is('in de graveyard', t.zone('beer'), 'gy');
    await t.do(() => { undo(); });
    await t.is('terug', t.zone('beer'), 'bf');
  });

  test('een token die doodgaat, verdwijnt en komt niet in de graveyard', async t => {
    await t.setup({ blok: ['Prize Pumpkin', 'O'] });
    await t.do(F => makeTokens([...LIB.values()].find(c => c.n === 'Goblin').k, 4, F), t.F);
    await t.is('vier tokens', tokens('Goblin', t.F), 4);
    const ids = await t.o.evaluate(() => Object.entries(G.cards).filter(([, c]) => c && c.tok).map(([id]) => id));
    await t.do(id => moveCard(id, 'gy', { ok: true }), ids[0]);
    await t.do(id => moveCard(id, 'ex', { ok: true }), ids[1]);
    await t.do(id => upd({ cards: { [id]: { dmg: 1 } } }), ids[2]);
    await t.f.locator('#sbabox').getByRole('button', { name: 'Token weghalen' }).click();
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
};
