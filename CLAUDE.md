# Aanwijzingen voor Claude

Deze map is een kit om een zelfgemaakte Magic-set te draften en te playtesten. Lees eerst `README.md`: daar staan de kolommen van `set/kaarten.csv`, `set/set.json`, het labelsysteem en alle opdrachten. Hieronder staat wat jij daarnaast moet weten.

## Waar de set staat

Standaard staat de set in `set/` van deze map. Staat hij in een eigen map of repository, geef die dan mee met `--map <map>` of `KIT_MAP=<map>`; in die map staan `set/`, `data/`, `archief/` en `build/`. Zet nooit kaarten, afbeeldingen of databases van een eigen set in deze openbare repository.

## Een set omzetten

1. Vraag de gebruiker om zijn kaartlijst (export uit zijn kaartmaker, spreadsheet, tekst of afbeeldingen) en draai `python kit.py nieuw "<naam>"` als `set/` nog de voorbeeldset bevat.
2. Zet de kaarten om naar `set/kaarten.csv` (puntkomma als scheiding, UTF-8) of `set/kaarten.json` (een lijst met dezelfde veldnamen). Laat maar één van de twee bestaan; de csv gaat voor. Neem regelteksten letterlijk over en verzin niets bij.
3. Regeltekst: elke ability op een eigen regel, met accolades om manasymbolen (`{T}: Add {G}.`) en `~` of de kaartnaam voor de kaart zelf. De playtest leest hieruit keywords, manabronnen en activated abilities.
4. Zet tokens en basic lands in dezelfde lijst en koppel tokens via `maakt`.
5. Zet keywords met een manakost, of met een kost bij het resolven (`bij_resolven`), in `mechanieken` in `set/set.json`.
6. Draai `python kit.py check` tot er geen fouten meer zijn.

## Scores en labels invullen

Doe dit per kleur, zodat je kaarten onderling vergelijkt.

- `score` is de kracht in een willekeurig limited-deck in die kleur; `score_arch` de kracht in het beste archetype. Een common creature zonder tekst met normale stats is ongeveer 2 tot 2,5.
- Geef een kaart alleen een archetype als hij daar echt beter van wordt. Een effect dat maar in één van de twee kleuren voorkomt, is geen thema van het paar, tenzij de ene kleur het levert en de andere ervan profiteert.
- `bomb` is zeldzaam. Een kaart die in geen enkel kleurpaar te casten is, waardeert de simulatie pas bij genoeg fixing.
- Labels: kies 5 tot 15 thema's. Geef sterkte 1 als het bijzaak is, 2 als het duidelijk meespeelt en 3 als de kaart ervoor gemaakt is. Loop daarna de sterkste paren in Powerlevels (tab Synergieën) na en leg fouten vast onder `paren`.
- Zeg de gebruiker dat dit jouw inschatting is. Zijn stemmen, rangschikkingen en feedback gaan voor.

## De simulatie aanpassen

Het model staat in `motor/draftsim.py`. Een kaart krijgt bij elke pick een som van: kracht, kleurfit, archetype, synergie, doel, curve, removal, fixing, rarity, bomb en ruis (`Player.pick`). Spelertypes staan in `TYPES`, de drempels om van kleur te wisselen in `BASE_THRESHOLD` en `Player.threshold`, de deckbouw in `choose_23` en `build_deck`.

Verwerk feedback zo:

1. Lees de open feedback en zoek per punt welk onderdeel de verkeerde kaart naar voren duwde. De tab Terugkijken toont die onderdelen onder "Scores".
2. Bepaal of een kaartscore of label niet klopt, of het model zelf. Eén los punt is meestal geen reden om het model te veranderen.
3. Pas aan en draai `python kit.py naspelen`. Controleer dat eerdere goede gevallen goed blijven. `--markeer` zet de uitkomst bij de feedback.
4. Draai `python kit.py bouw`. Dat kiest zelf een nieuw versienummer en een nieuw seedblok, zodat nieuwe feedback niet met oude botst. Laat bestanden in `archief/` staan.

Zelfde seed, kaarten en code geven exact dezelfde draft. Verander dus geen volgorde van `rng`-aanroepen als je twee versies wilt vergelijken.

## Publiceren als artifact

De pagina's werken ook als Claude-artifact. Ze gebruiken dan de opslag van het artifact in plaats van de lokale server; `paginas/lokaal.js` hoort daar niet bij. Wat het platform uit de database teruggeeft (`snap.data()`) is bevroren: maak een kopie voordat je er iets in verandert. `lokaal.js` bevriest het ook, zodat de tests zo'n fout vinden. Publiceer per pagina de hele map uit `build/` met deze capabilities:

| Map | Capabilities |
|---|---|
| `build/draftsim/` | `{"db": {}}` |
| `build/powerlevels/` | `{"db": {}}` |
| `build/playtest/` | `{"db": {"rules": [{"path": "cards", "read": "view", "write": "owner"}, {"path": "uit", "read": "view", "write": "owner"}, {"path": "accounts", "read": "view", "write": "owner"}, {"path": "accounts/{self}", "write": "interact"}, {"path": "geheim", "read": "owner", "write": "owner"}, {"path": "geheim/{self}", "read": "interact", "write": "interact"}]}, "assets": {}, "room": {"topics": {"sync": "interact"}}, "user": {}}` |

- Behoud de paden (`index.html`, `stijl.css`, de json-bestanden en `img/…`). Zijn er te veel bestanden voor één keer publiceren, stuur de rest dan in volgende versies van hetzelfde artifact.
- Werk een bestaand artifact bij op zijn eigen adres; een nieuw artifact begint met een lege database.
- Een medespeler moet in de database kunnen schrijven: binnen een Team- of Enterprise-organisatie als Contributor, iemand van buiten (en op een persoonlijk abonnement iedereen) als Editor, via een uitnodiging per e-mail. Met alleen een openbare link kan iemand kijken maar niet spelen. Kaarten toevoegen (tabblad Admin) en kaarten tijdelijk uitzetten (collectie `uit`) kan alleen de eigenaar; de regels op `cards` en `uit` dwingen dat af. Anderen zien een uitgezette kaart niet meer in Kaarten, pools, boosters en de tokenlijst (`veiled`); in `cards.json` staat hij nog wel. De gebruiker deelt het artifact zelf.
- Een speler is ingelogd met het Claude-account waarmee hij de pagina opent; er is geen wachtwoord, want een pagina zonder server kan dat niet veilig controleren. `accounts/<id>` bevat de gebruikersnaam en het uiterlijk, `accounts/<id>/decks` de decks van die speler. De regels op `accounts` zorgen dat alleen die speler (en de eigenaar) daar schrijft; lezen kan iedereen, want wie een potje start, leest beide decks. Decks van voor de accounts staan in de collectie `decks`; een speler neemt die zelf over. Geeft het platform geen id (dat kan bij een gast van buiten), dan speelt iemand met alleen een naam en de gedeelde lijst `decks`.
- De playtest bewaart uitslagen in de collectie `uitslagen` en opmerkingen over kaarten in `notities`. Lees die als de gebruiker vraagt wat de potjes over zijn set zeggen. Reken met kleine aantallen: vijf potjes met een kaart zeggen nog weinig.
- Een deck uit een sealed pool heeft naast `cards` ook `pool`, `packs`, `seed`, `marks` (de stapels No, Maybe en Sure) en `focus` (gekozen kleuren), en `arch` als de speler hem heeft gearchiveerd. Decks met dezelfde pool zijn versies van elkaar. Bij best of three staat de stand in `past` van het lobbydocument, en de wissels in `side` van een plek; uitslagen van zo'n wedstrijd delen `match`.
- Stemmen, feedback en rangschikkingen staan dan in de database van het artifact, in de collecties `votes`, `feedback` en `rankings`. Bewaar een collectie als json in de vorm `{"<document-id>": {…}}` en geef hem mee:
  - `python kit.py stemmen --bestand votes.json`, en wis daarna de verwerkte stemmen in het artifact;
  - `python kit.py naspelen --bestand feedback.json`;
  - zet rangschikkingen in `set/rankings.json`; `bouw` leest ze vanzelf.

## De draft in Playtest

`paginas/playtest/bots.js` is het botmodel uit `motor/draftsim.py`, overgezet naar JavaScript, en `paginas/playtest/draft.js` is het tabblad Draft. Verander je iets aan het model in de een, verander het dan ook in de ander en draai `node tests/bots.js` (met `--map` voor een eigen set): zonder toeval moeten de picks, kleuren en decks gelijk zijn. `cards.json` heeft voor de bots de velden `fx` (fixing), `lc` (kleuren van een land) en `ba` (build around).

Een draft staat in de collectie `drafts`: `seats`, `packs` (per ronde één tekst) en `p`, de picks per plaats. Ook de picks van bots staan erin, zodat een lopende draft niet verandert als het model verandert. De rest rekent de pagina opnieuw uit. Een draft met alleen bots wordt niet bewaard. Elke pagina rekent alle plaatsen door en schrijft alleen de picks bij die nog niet in het document staan; verschillen die twee, dan geldt het document (`syncDraft`). Een tafel die nog op spelers wacht heeft `status: 'lobby'`, met `who` (wie er zit), `o` (de instellingen) en `seen` (wanneer de starter er het laatst was). Het tabblad Draft begint met `drOver` (het overzicht), met een lopende draft (`drLive`) voorop; pas met "Host a draft" (`S.drHost`) maakt `drSit` een tafel, en `drHome` toont hem. Zit je al aan een tafel, dan brengt `drSit` je daar terug. `drCard` is de groene kaart van een open tafel en `drBar` de balk op de andere pagina's (`#tafelbalk`; de hoogte staat in `--tb`, zodat hij niets bedekt). `drBeat` houdt `seen` bij, `drAlive` bepaalt of anderen hem nog zien en `drStand` ruimt hem op of geeft hem door. Bij de start vraagt `startTable` eerst iedereen of hij klaar is: `call` (`t`, het moment, en `seed`) en `ok` (per speler hetzelfde moment, zodat een oud antwoord niet telt). `drPrompt` toont de vraag op elke pagina, `drCheck` kijkt op de pagina van de starter of iedereen er is, en `drDeal` begint de draft en maakt `call` en `ok` leeg. Zit er bij de start niemand anders, dan wordt het een gewone draft met bots en verdwijnt de tafel. `auto` zijn plaatsen die een bot heeft overgenomen, `vote` de lopende stemming, `clock` de klok (`rustig` of `snel`). Een deck uit een draft is een sealed deck met `draft` erbij. Pairings staan niet in het document: `drPairs` loot ze uit `seed` (alleen mensen, geen plaatsen in `auto`), dus elke pagina rekent hetzelfde schema uit. Elke wedstrijd is een gewone lobby met een vast id (`<draft>_r1m1`), `duo` (wie waar hoort) en `draft`; `drReady` maakt hem, `drLobbies` herstelt hem als twee spelers tegelijk klaar waren. `bo` is best of one of three, `skip` zijn overgeslagen wedstrijden. Pools heten naar het moment waarop ze geopend zijn (`start`); de code (`seed`) staat alleen klein onder de boosters of het overzicht.

`paginas/playtest/winston.js` is de Winston draft: eerst het spelverloop (`WINSTON.Draft`, zonder scherm), dan de schermen (`wi…`). Het document is dat van een gewone draft met `kind: 'winston'`, `piles`, `known`, `even`, één stapel in `packs[0]`, en in `p` per plaats de beslissingen: per beurt het nummer van de gepakte stapel, `0` voor alles laten liggen, en achteraan een streepje per stapel die in de lopende beurt is blijven liggen. Meer spelers kunnen tegelijk bezig zijn; daarom worden de kaarten voor een beurt apart gelegd zodra die begint en gaat wat over is onder de stapel, zodat de uitkomst alleen van de beslissingen afhangt en niet van wie het eerst klikte. Laat dat zo als je iets verandert; de situatie "winston: de volgorde maakt niet uit" bewaakt het. Bots beslissen één voor één (`WI_PACE`), elke pagina rekent ze zelf uit.

## Opnames van potjes

`paginas/playtest/opname.js` bewaart elke stap van elk potje; bovenin dat bestand staat hoe het document eruitziet. `upd` en `undo` geven elke wijziging door aan `recAdd`; schrijf dus nooit buiten die twee om in een lopend spel, anders klopt de opname niet (het document krijgt dan `gap: 1`). De volgorde komt uit de tellers `rv`, niet uit klokken. Na afloop zet één pagina de stukken uit `opnames` samen in `replays/<sleutel>`, met dezelfde sleutel als in `uitslagen`, en ruimt `opnames` op. Lukt dat niet meteen, dan doet `recSweep` het bij een volgend bezoek. Een nieuwe statistiek reken je uit de opnames uit, ook over oude potjes. Namen van kaarten die niemand gezien heeft, staan niet in de replay maar in `geheim/<id>/potjes`; de regels op `geheim` zorgen dat alleen die speler en de eigenaar ze lezen.

`paginas/playtest/replay.js` speelt een opname af op het gewone speelscherm: `S.rep` is dan gezet, `S.spect` is waar en `S.gid` is leeg, dus er wordt niets in het spel geschreven. `repMay` bepaalt wie mag kijken (de spelers zelf en de eigenaar, na de hele wedstrijd) en `repSees` welke hand open ligt; een speler deelt zijn hand via `open.<plaats>` in de replay. In hetzelfde bestand staan de lijst met potjes en de gemarkeerde momenten (collectie `momenten`; met `pub` ziet iedereen alleen dat ene moment). `paginas/playtest/cijfers.js` is het tabblad Cards onder Results, alleen voor de eigenaar: cijfers zoals bij 17lands uit `uitslagen`, en uit `drafts` bij welke pick mensen een kaart nemen.

## Players: online en uitdagen

`paginas/playtest/spelers.js` is Players: wie er online is en iemand uitdagen, op elke pagina. Op een computer is het een knop rechtsboven met een paneel, op een telefoon een tabblad; `S.prefs.plklein` maakt het klein. Wie online is, komt uit de presence van `room`: `plTell` vertelt wat deze pagina doet (`g`, `tab`, `name`, `at`, `hid`), en het platform zet er zelf bij wie dat is (`by`). Ga dus voor wie iemand is alleen af op `by`, nooit op `name`. `accounts/<id>.seen` is wanneer een speler er het laatst was; een wijziging van alleen `seen` tekent geen scherm opnieuw.

Een uitdaging is een gewone lobby met `inv`: `{ from, to, at, st, seen }`. De tweede plaats is voor `to`; `st` is leeg, `later`, `yes` of `no`, en `seen` betekent dat de uitdager het antwoord heeft gelezen. Zolang hij niet is aangenomen, zien alleen die twee hem (`plHidden`), en na drie dagen vervalt hij. Zijn beide spelers klaar, dan begint het potje vanzelf (`autoStart`). Tijdens een potje of draft (`plBusy`) komt er niets in beeld: alleen een zegel naast het tandwiel of een cijfer bij Players. `plDraw` tekent alleen als er iets zichtbaars is veranderd. `headToHead` is de onderlinge stand, op id en voor oude uitslagen op naam.

## De boosterpacks

`paginas/playtest/packs.js` tekent de packs uit `set/boosters/` (samen in `boosters.json`) met WebGL2, zonder bibliotheek. Er is één canvas voor de hele pagina, want een browser staat er maar weinig toe; `foilStage` zet het waar het nodig is en geeft `null` als er niets kan bewegen (geen packs, geen WebGL2, of animaties uit). Elk scherm moet dan ook zonder werken, met `packPic`; een apparaat dat de beelden niet bijhoudt (`onSlow`) valt daar vanzelf op terug. Op het startscherm van Draft liggen evenveel packs als er gespeeld worden, in een rommelige hoop (`foilTable`, `pile`). Begint de draft, dan wordt die hoop over de plaatsen verdeeld, of bij Winston op één stapel gelegd (`drSpread`, `foilDeal`); dat speelt alleen op een pagina die de draft ziet beginnen (`dr.deal`), niet als je later verdergaat, en de tijd voor de eerste pick (`dr.since`) begint daarna. De `key` zorgt dat een animatie doorloopt als het scherm intussen opnieuw getekend wordt, bijvoorbeeld door een pick van een ander. `kreuk.webp` in `stijl/` zijn de kreukels in de folie.

## De vormgeving van Playtest

De app en de set hebben elk een eigen naam: `app` en `naam` in `set.json`. Gebruik in teksten over het programma nooit de naam van de set, en schrijf een van beide nooit vast in de code (`SET.app`, `SET.naam`, `ofSet()`).

Alle tekst op het scherm van Playtest is Engels, ook meldingen en het logboek; schrijf nieuwe teksten dus in het Engels. De namen van vormen, kleuren en wapentekens worden bij de keuze van een speler bewaard en blijven daarom Nederlands in de code; `LOOKNAME` is wat de speler leest.

De speeltafel is een herberg: hout, een groen kleed, messing en leer. De lobby en de andere tabbladen gebruiken dezelfde kleuren en letters, maar zonder versiering. De regels staan onderaan het stijlblok in `paginas/playtest/index.html`. De lettertypes en beelden staan in `paginas/playtest/stijl/`; `bouw` maakt daar één `stijl.css` van, waarin `hout.jpg` de variabele `--hout` is. Zo blijft het aantal bestanden laag, want een artifact mag er maar 512 hebben. Publiceer `stijl.css` mee.

Een nieuwe speler krijgt `welcome()`: de stappen staan in `WELCOME`, de eerste is het accountvenster (`accountDialog`) en de keuzes voor het uiterlijk komen uit `lookParts`, die ook het venster "Your player" gebruikt. Wie al een account heeft, ziet dit niet vanzelf.

De telefoonindeling staat in hetzelfde stijlblok, helemaal onderaan, en geldt alleen bij `(max-width:760px)` of `(max-height:500px)`; in de code is dat `PHONE`, en `UPRIGHT` als hij rechtop staat. Verander je daar iets, controleer dan dat de computerindeling gelijk blijft. Situaties op telefoonformaat schrijf je met `t.phone(breedte, hoogte, async v => …)`: `v.tap`, `v.hold` en `v.move` zijn de vinger.

De setuitleg naast een kaart (hoeveel Wizards of kaarten met een keyword er ongeveer zijn, en in welke kleuren) komt uit `setRefs` (waar kijkt de kaart naar), `setFacts` (hoeveel exemplaren van elke kaart een booster gemiddeld bevat, zonder uitgezette kaarten) en `setLine` (de woorden; nooit een aantal). Tokens tellen mee. De eigen keywords komen uit `mechanieken`, met hun toestanden en de vormen uit `uitleg`. Hij staat er alleen bij Cards, Sealed en Draft, niet tijdens een potje, en is uit te zetten (`S.prefs.setinfo`).

## Werken aan de kit zelf

Deze repository is openbaar. Verbeteringen gaan zo:

1. Maak een branch en houd elke wijziging algemeen: wat alleen voor één set geldt, hoort in die set (`set.json`, `mechanieken`, kaarttekst), niet in de code.
2. Test met de voorbeeldset: `python kit.py check` en `python kit.py bouw --versie proef --drafts 2 --statistiek 20`. Test de pagina's in een browser als je ze verandert (`python kit.py start`).
   Verander je Playtest, draai dan ook `node tests/bots.js` (de bots) en `node tests/playtest.js` (zie boven in dat bestand wat je nodig hebt). Dat speelt vaste situaties na met twee spelers. Zet voor nieuw spelgedrag een situatie bij in `tests/situaties.js`; kaarten die daarvoor nodig zijn en niet in de voorbeeldset zitten, komen in `tests/kaarten.csv`. De tafels delen één database: verandert een situatie iets voor iedereen (een kaart uitzetten bijvoorbeeld), geef dan `{ apart: true }` mee, dan draait hij als laatste en alleen. De tests draaien zonder animaties; met `ANIMATIES=1` staan ze aan. `TAFELS` is het aantal tafels tegelijk en `POORT` de poort. Nieuwe soorten triggers horen in `EVS` (de gebeurtenis) en `TRIG` (het effect) in `paginas/playtest/index.html`.
3. Open een pull request en beschrijf wat er verandert. De eigenaar merget zelf. Op GitHub draaien bij elke pull request dezelfde controle en de situaties (`.github/workflows/controle.yml`).
4. Pas `README.md` en dit bestand aan als een opdracht, kolom of instelling verandert.
