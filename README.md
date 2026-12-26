# Draft- en playtestkit voor je eigen Magic-set

Met deze kit test je een zelfgemaakte Magic-set zonder dat je kaarten hoeft te drukken. Je vult een kaartlijst in en krijgt drie pagina's in je browser:

- **Draftsim** laat acht gesimuleerde spelers je set draften. Je kijkt elke draft pick voor pick terug, ziet waarom een kaart gekozen werd en welke kleurparen vaak of juist zelden ontstaan.
- **Powerlevels** toont al je kaarten met hun score, archetype en synergie. Je past scores aan door te stemmen.
- **Playtest** is een speeltafel voor twee spelers, met deckbouw, sealed, draften met bots, fases, de stack en controle op de belangrijkste regels. Alles op het scherm is Engels.

*English: an open-source toolkit to simulate drafts of, and playtest, a custom Magic set. The interface and docs are in Dutch.*

## Meteen proberen

Je hebt alleen [Python](https://www.python.org/downloads/) 3.9 of nieuwer nodig. Haal de kit op met git, of kies op GitHub **Code → Download ZIP** en pak die uit:

```
git clone https://github.com/boestafa/custom-mtg-designtest
cd custom-mtg-designtest
python kit.py start
```

Op Windows heet het commando soms `py` in plaats van `python`. Je browser opent op http://localhost:8000/ met een verzonnen voorbeeldset, Kitchen Clash. De eerste keer duurt het ongeveer een halve minuut, omdat de kit dan eerst een paar drafts simuleert. Stoppen doe je met Ctrl+C.

Installeer ook Pillow als je kaartafbeeldingen gebruikt. De kit verkleint ze dan, zodat de pagina's snel blijven:

```
pip install pillow
```

## Je eigen set erin zetten

1. Draai `python kit.py nieuw "Naam van je set"`. Je krijgt een lege map `set/`. De voorbeeldset verhuist naar `voorbeeldset/`, zodat je kunt afkijken.
2. Vul `set/kaarten.csv` in, bijvoorbeeld in Excel, LibreOffice of Google Sheets. Bewaar het bestand weer als csv.
3. Zet je kaartafbeeldingen in `set/afbeeldingen/`. Begin de bestandsnaam met het kaartnummer (`057 Kaartnaam.png`) of gebruik alleen de kaartnaam. Zonder afbeelding krijgt een kaart een eenvoudige tekstversie.
4. Draai `python kit.py check`. Die meldt fouten en wat er nog ontbreekt.
5. Draai `python kit.py bouw`. Dit simuleert 12 drafts om terug te kijken en 600 voor de statistiek. Reken op een paar minuten.
6. Draai `python kit.py start`.

### Je set in een eigen map of repository

Wil je de kit kunnen bijwerken zonder dat je set erin komt te staan, bijvoorbeeld omdat je set privé moet blijven, zet je set dan in een eigen map: daarin staat `set/`, en de kit maakt er zelf `data/`, `archief/` en `build/` bij. Geef die map mee bij elke opdracht:

```
python kit.py --map ../mijn-set nieuw "Naam van je set"
python kit.py --map ../mijn-set check
python kit.py --map ../mijn-set bouw
python kit.py --map ../mijn-set start
```

In plaats van `--map` kun je ook de omgevingsvariabele `KIT_MAP` zetten. De kit zelf werk je dan bij met `git pull`, en je set blijft in zijn eigen map of repository.

Werk je met Claude, geef hem dan deze map. In `CLAUDE.md` staat hoe hij je kaarten omzet, scores en synergie invult en de pagina's als artifact publiceert.

### De kolommen van kaarten.csv

Alleen de eerste zeven kolommen zijn nodig. Kleur, mana value en fixing leidt de kit zelf af.

| Kolom | Wat je invult |
|---|---|
| `nr` | Uniek kaartnummer, zoals `057` |
| `naam` | Kaartnaam |
| `kost` | Manakosten, zoals `{2}{W}`, `{W/U}` of `{X}{R}` |
| `type` | Volledige typeregel, zoals `Creature — Human Cook` |
| `pt` | Power/toughness, zoals `2/3` |
| `r` | `C`, `U`, `R` of `M`. Leeg bij tokens en basic lands |
| `tekst` | Regeltekst in het Engels. Een nieuwe regel mag je ook als `\n` schrijven |
| `score` | Kracht in draft, van 0 tot 5 (zie hieronder). Leeg telt als 2,5 |
| `score_arch` | Kracht in het beste archetype. Leeg is gelijk aan `score` |
| `archetypes` | Kleurparen waarin de kaart thuishoort, zoals `WU, WR`. Het beste eerst |
| `removal` | `onvoorwaardelijk`, `voorwaardelijk` of leeg |
| `bomb` | `ja` als de kaart een potje in zijn eentje kan winnen |
| `fixing` | `ja` of `nee`. Leeg: de kit kijkt naar de tekst |
| `build_around` | `ja` als de kaart pas werkt met een deck eromheen |
| `sideboard` | `ja` als de kaart alleen in een sideboard hoort |
| `labels` | Wat de kaart met de thema's van je set doet (zie Synergie) |
| `maakt` | Nummers van de tokens die de kaart maakt, zoals `201, 203` |
| `kleuren` | Alleen nodig als de manakosten de kleur niet tonen, zoals bij tokens: `W` of `WU` |
| `oordeel`, `flavor` | Vrije tekst, zichtbaar in Powerlevels |
| `afbeelding` | Alleen nodig als de bestandsnaam niet op het nummer of de naam lijkt |
| `sleutel` | Alleen nodig als je overstapt van een eerdere playtest: de vaste sleutel van de kaart, zodat opgeslagen decks en spellen blijven werken. Letters, cijfers, `_` en `-` |

De schaal voor scores: **5** bomb, **4** first pick, **3,5** haalt elk deck, **3** goede playable, **2** filler, **1** zelden speelbaar, **0** onspeelbaar.

Tokens en basic lands zet je in dezelfde lijst, met `Token Creature — Goblin` of `Basic Land — Plains` als type. Je mag meerdere versies van een basic land opnemen; de playtest wisselt ze af.

### Instellingen in set.json

- `naam` en `app`: `naam` is de naam van je set. `app` is de naam van de speelpagina zelf, die los staat van de set: hij komt linksboven en in de titel van het tabblad. Zonder `app` heet de pagina gewoon "Playtest". De naam van de set staat er apart bij, en in de teksten over kaarten en boosters.
- `booster`: de slots van je booster. Achter elke bron staat een verhouding. De bronnen zijn `C`, `U`, `RM` (rare of mythic), `landC` en `landU` (non-basic land op common of op uncommon), `landCU` (beide door elkaar, elk land even vaak), `landAll` (elk non-basic land) en `basic`. Standaard is dit een Play Booster van 15 kaarten.
- `mythic_kans`: kans dat een rare-trekking een mythic is. Standaard 1 op 8.
- `elke_kleur_minstens_een`: met `true` heeft elke booster elke kleur bij de commons en uncommons, waarbij een multicolor kaart voor elk van zijn kleuren telt. Met `"common"` zit er van elke kleur minstens één common van alleen die kleur in, en zijn de overige commons zo verdeeld dat elke common ongeveer even vaak voorkomt, ook de multicolor en kleurloze. Met `false` geldt er geen regel.
- `sealed_boosters`: aantal boosters in een sealed pool.
- `tafel`: de acht spelers aan de gesimuleerde tafel. Kies uit `signaallezer`, `forcer`, `rare-drafter`, `synergiebouwer` en `beginner`.
- `mechanieken`: keywords van je eigen set met een manakost, zoals `Season {2}{W}`. De playtest maakt er een knop van. Betaal je de kost pas bij het resolven of binnenkomen ("je mag een land exilen; doe je dat, dan gebeurt dit"), geef dan in plaats van een vaste kost `bij_resolven` op, bijvoorbeeld `{"naam": "Oogst", "bij_resolven": "exile a land you control"}`. Een regel `Oogst — Scry 2.` vraagt dan bij het resolven altijd of je betaalt, ook als de app het effect erachter niet kent.
- `teken` bij een mechaniek: een symbooltje dat op elke kaart met dat keyword staat, in je hand en op tafel, zoals de playtest dat zelf doet bij flying en deathtouch. Kies uit `zeis`, `masker`, `zandloper`, `spiegel`, `hoefijzer`, `hamer`, `boek`, `vlam` en `blad`. Zonder `teken` komt er geen symbool. Tekeningen erbij maken kan in `SIGNS` in `paginas/playtest/index.html`.
- `toestanden`: woorden waarmee kaarten naar de toestand van een speler vragen, zoals `["haunted"]` bij "as long as an opponent is haunted". Een speler heeft die toestand zolang hij een permanent controleert dat van een ander is; via het kaartmenu zet je hem blijvend aan.
- `uitleg`: uitleg bij de eigen keywords van je set, zoals `{"Season|seasoned": "Krijgt een +1/+1 counter."}`. Wie in de playtest even op een kaart blijft staan, ziet die uitleg ernaast; het deel voor de eerste `|` is de titel, de rest zijn vormen van hetzelfde woord. De gewone keywords van Magic zitten er al in. Bij counters die zelf niets doen, zoals een study counter, zet de playtest vanzelf dat er alleen naar verwezen kan worden. Bij het draften en bouwen staat er ook bij hoeveel er ongeveer in de set zit van een creature type of mechanic waar de kaart naar verwijst, en in welke kleuren, in woorden en berekend uit de kaarten zelf. Elke speler kan dat uitzetten met Settings op het tabblad Play.

Een mechaniek ziet er zo uit:

```json
{"naam": "Season", "effect": "Put a +1/+1 counter on this creature.", "vanuit": "battlefield", "sorcery": true}
```

Optioneel zijn ook `"vanuit": "hand"` of `"graveyard"`, `"cast": true` (je cast de kaart voor deze kost), `"onder_tegenstander": true` (samen met `cast`: de kaart komt binnen onder controle van je tegenstander; jij blijft de eigenaar), `"bij_binnenkomst": "create a token that's a copy of ~"` (wat er extra gebeurt als de kaart voor die kost gecast is en binnenkomt; bij deze zin pakt de app de token uit `maakt` met dezelfde naam, of die in de regel van het keyword genoemd wordt), `"extra_kost": "Sacrifice a creature"`, `"eens_per_beurt": true` en `"offer_eindstap": true` (heb je de ability deze beurt niet geactiveerd, dan offer je de permanent aan het begin van je end step; de app waarschuwt eerst, zet een knop op de kaart en kan de ability op een vast moment vanzelf activeren). Met `"koppel": {"min_toughness": 3, "toestand": "ridden"}` kies je bij het activeren een ander creature van jezelf: de kaart gaat in exile en geeft dat creature zijn power, toughness, types, abilities en counters. Alleen de koppel-ability zelf gaat niet mee over. Verlaat dat creature het battlefield, dan komt de kaart terug. De toestand is het woord dat andere kaarten ervoor gebruiken, zoals in "as long as it's ridden". Equip en cycling kent de playtest al.

### Kaartachterkanten, avatars en boosterpacks

Alle drie zijn optioneel. In de lobby van de playtest kiest elke speler via "Your player" een avatar, een eigen schild en een kaartachterkant.

- `set/ruggen/`: afbeeldingen voor de achterkant, staand in de verhouding 5:7. `standaard.png` is de achterkant van je set. De andere bestanden heten naar een kaartnummer (`104.png`) en krijgen de naam van die kaart. Zonder deze map tekent de playtest zelf een achterkant. Daarnaast kan elke speler een achterkant met een wapenteken maken, in eigen kleuren; dat werkt altijd.
- `set/avatars/`: portretten die een beetje in 3D bewegen, in een ring. Per portret zijn dat `<kaartnummer>.webp` (vierkant, tot 400×400) en `<kaartnummer>-diepte.webp` (200×200, grijs: hoe lichter, hoe dichterbij, met zwart als achtergrond). In het portret vult de art een cirkel met het midden op 50% van de breedte en 54,5% van de hoogte en een straal van 45%. De rest is doorzichtig, behalve wat boven de ring mag uitsteken, zoals een kruin of oren. Kies karakters die in de camera kijken. Zonder deze map kiezen spelers uit de planeswalkers, legendary creatures en andere creatures van je set, met de gewone kaartafbeelding.

- `set/boosters/`: boosterpacks die als glanzende folie op tafel liggen bij Draft en Sealed, bij het begin van een draft over de plaatsen verdeeld worden, en openscheuren als je ze opent. Per ontwerp zijn dat twee afbeeldingen van 720×1296, met een kaartnummer als naam: `<kaartnummer>.webp` is de bedrukking (de bovenste en onderste 5% zijn de geribbelde randen) en `<kaartnummer>-folie.webp` zegt hoe de folie glanst: rood is hoe sterk het hologram is, groen de richting ervan (vlakken met een verschillende waarde lichten op een ander moment op) en blauw is goud. Meer ontwerpen wisselen elkaar af. Zonder deze map zijn het eenvoudige pakjes met de naam van je set.

De wapentekens griffioen, adelaar, wyvern, eenhoorn, hert, lelie, zon, blad, schedel, slang, draak, leeuw, olifant, wolf, eekhoorn, schildpad, kwal, spin, goblin, boom, kap, staf, zeis, hoorn, elixer en sleutel komen van [game-icons.net](https://game-icons.net) (Lorc, Delapouite en anderen, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), verkleind naar 24 × 24.

### Synergie

De simulatie weet welke kaarten samenwerken via labels. Bedenk een handvol thema's voor je set, leg ze uit in `set/synergie.json` en geef elke kaart in de kolom `labels` wat hij ermee doet, met een sterkte van 1 tot 3:

```
tokens:geeft2, leven:wil1
```

`geeft` levert iets voor het thema, `wil` profiteert ervan en `stoort` werkt het tegen. De kit vermenigvuldigt `geeft` met `wil` voor elk kaartpaar en telt alles op. Vanaf 2 is een paar positief.

Voor losse paren leg je in `set/synergie.json` een eigen oordeel vast onder `paren`. De soorten zijn `heaven` (wil je altijd samen), `positief`, `negatief` en `geen`. Zo'n oordeel gaat altijd voor de labels.

## Bijschaven

Je set wordt beter door dit rondje te herhalen:

1. Kijk drafts terug in Draftsim. Klik je eigen pick aan en schrijf op waarom, of zet "Eerst zelf kiezen" aan.
2. Leg bij Rangschikken drietallen kaarten op volgorde. De volgende `bouw` past de scores daar voorzichtig op aan.
3. Stem in Powerlevels op scores die niet kloppen en draai `python kit.py stemmen`.
4. Pas je kaartlijst aan en draai `python kit.py bouw`. Elke keer krijg je een nieuw versienummer en nieuwe boosters.
5. Draai `python kit.py naspelen`. Die speelt je eerdere feedback na en laat zien of de simulatie nu wel de goede kaart kiest.

Heb je alleen een kaarttekst veranderd, dan is `python kit.py bouw --zonder-sim` genoeg.

## Met z'n tweeën playtesten

- **Op hetzelfde wifi-netwerk**: draai `python kit.py start --netwerk`. De tweede speler opent het adres dat in de terminal verschijnt. Doe dit alleen op een netwerk dat je vertrouwt, want er zit geen wachtwoord op.
- **Op afstand**: laat Claude de playtest als artifact publiceren en deel die met je medespeler. Hoe dat werkt, staat in `CLAUDE.md`.
- **Alleen**: kies "Solo test" en speel beide kanten.

Een potje begint met je openingshand groot in beeld. Kies Keep om te houden of Mulligan voor zeven nieuwe kaarten; na een mulligan wijs je bij Keep aan welke kaarten onder je library gaan. Het spel begint als beide spelers hun hand houden.

Je verplaatst en bedient alleen je eigen kaarten en permanents die je controleert. Kaarten van de ander kun je bekijken en als target kiezen. Blokken staan vast zodra de verdediger klaar is met declare blockers.

Het speelveld past zich aan het venster aan: kaarten worden kleiner als het vol raakt en zoeken zelf hun plek (creatures vooraan, landen linksachter, de rest rechtsachter). Onder het logboek kun je chatten; met All, Game en Chat kies je wat het logboek toont. Met de pijltjes erboven klap je het logboek in; op een telefoon en een staande tablet begint het ingeklapt. Kaartnamen in het logboek zijn onderstreept: ga erop staan om de kaart te zien. Animaties zet je uit onder Instellingen.

Op een telefoon krijgt de speeltafel een eigen indeling, rechtop en gekanteld, en staan de tabbladen onderaan. Een tablet houdt de indeling van de computer. Op beide speel je met je vinger:

- **Een kaart in je hand**: tik erop om hem groot te zien, met knoppen voor wat je ermee kunt doen. Schuif langs je hand om je kaarten te bekijken.
- **Een kaart op tafel**: een tik doet wat een klik doet; houd hem ingedrukt voor de grote kaart met knoppen.
- **Slepen** speelt of verplaatst een kaart.
- **In Cards en Sealed** zet een tik de kaart in je deck. Houd hem ingedrukt om hem groot te zien.
- **Op een telefoon** zitten de dobbelsteen en de tokens onder het knopje met de D20 bij je andere knoppen, en zit je deck bij Cards en Sealed in een la onderaan: tik erop of veeg hem open. Bij Sealed staan je kaarten bovenaan in die la, met de curve en de lands eronder.

In Sealed sorteer je je pool en je deck elk op mana value, kleur, type of rarity, en kun je de creatures op een eigen rij zetten. De playtest onthoudt je keuze. Staat er bij je deck geen sortering aan, dan liggen de kaarten in kolommen per mana value en sleep je ze zelf naar een andere kolom; op een telefoon schuif je een kaart met je vinger opzij. Klik op de actieve sortering om hem uit te zetten. De pool filter je op naam, kleur, type en rarity. Een non-basic land telt in de kleurfilters mee als de kleuren waarvoor het mana geeft.

In **Draft** begin je in een overzicht: open drafts waar je kunt aanschuiven, je eigen drafts, en de knop "Host a draft" om er zelf een te beginnen. Ben je nog met een draft bezig (aan het picken, of je deck of een wedstrijd is nog niet af), dan staat die daar groot in het midden, met de tafel in het klein, en "Host a draft" compact onderin; een draft waarvan alleen het deck of de wedstrijd nog moet, schuift na een week naar de lijst. Je kiest dan hoeveel plaatsen er aan tafel zijn (2 tot 8), hoeveel boosters iedereen krijgt en welke bots meedoen; wie waar zit, wordt geloot. De bots komen uit de draftsimulatie en hebben dezelfde types: signaallezer, forcer, rare-drafter, synergiebouwer en beginner. Wie welk type is, zie je pas na afloop. Een draft bewaart zichzelf bij elke pick, dus je kunt later verder. Na de laatste pick zie je de decks van de bots, open je de draft log met elke pick en de redenen van de bots, en bouw je je deck in dezelfde deckbouwer als bij Sealed. Met "Watch bots draft" draften alleen bots; onder Statistics laat je ze 50 of 200 drafts achter elkaar doen en zie je welke kaarten vroeg gaan, hoe vaak ze gespeeld worden en welke kleuren het meest voorkomen. Onder "Use a code" vul je een code in om precies dezelfde boosters nog eens te openen; de code staat klein onder het overzicht.

Host je een draft, dan staat jouw tafel open: anderen zien hem bij Draft en bovenaan Play als een groene kaart, en op de andere pagina's als een balk onderaan (niet tijdens een potje of draft). Elke plaats is vrij tot je start; wat dan nog leeg is, krijgt een bot. Zitten er meer spelers aan tafel, dan krijgt na Start iedereen de vraag of hij klaar is, ook op een andere pagina of tijdens een potje; de draft begint zodra iedereen ja zegt. De starter ziet op wie het wachten is en kan ook zonder die speler beginnen, of het afblazen. Wil je alleen draften, dan start je meteen. Aanschuiven bij een ander kan met "Take a seat"; je eigen lege tafel verdwijnt dan. Een tafel waar alleen de starter zit, zien anderen zolang die de app open heeft (tot ongeveer tweeënhalve minuut erna). Wie de tafel heeft, kiest de instellingen; gaat die speler weg, dan is de tafel van de volgende. Een booster gaat door zodra iemand gepakt heeft. Zonder klok kan de tafel na een minuut wachten stemmen om de plaats van iemand die wegblijft aan een bot te geven (meer dan de helft van de andere spelers); die speler kan altijd terugkomen. Met een klok (*Fast*: 25 seconden voor de laatste kaart en iets meer voor een grotere booster of stapel, *Relaxed*: vanaf 45 seconden) wordt bij het verstrijken van de tijd de gekozen kaart gepakt, of anders de keuze van een bot. Wat een medespeler gedraft heeft, zie je pas als jullie daarna tegen elkaar gespeeld hebben. De bots hebben scores nodig (`score`, `score_arch`, `archetypes`); zonder scores kiezen ze vrijwel willekeurig. Met `tafel` in `set.json` bepaal je uit welke types een gemengde tafel wordt geloot.

Naast de gewone draft is er **Winston**, voor twee tot vier spelers: alle boosters liggen op één stapel, met daarnaast een paar gesloten stapels (standaard drie, en vier bij vier spelers; de starter kiest twee tot vijf). Je bekijkt de stapels om de beurt in een vaste volgorde en pakt er een, of laat hem liggen; dan komt er een kaart bij die jij niet ziet. Laat je alles liggen, dan krijg je de bovenste kaart van de trekstapel. Zodra jij een stapel laat liggen, mag de volgende speler hem al bekijken. Een lijn laat zien wie naar welke stapel kijkt. Met *Known cards* blijven kaarten die je al zag voor jou open liggen, met *Rare balance* krijgt iedereen ongeveer even vaak een nieuwe rare of mythic in stapel 1. Bots, klok, samen spelen, deckbouw en de Draft log werken zoals bij de gewone draft.

Na een draft met meer mensen loot de app wie tegen wie speelt; bots doen daarin niet mee. Met twee spelers is dat één wedstrijd, met drie of meer speelt iedereen één keer tegen iedereen, in rondes, en bij een oneven aantal heeft er elke ronde iemand vrij. Is je deck klaar, dan klik je op "Play …"; zodra je tegenstander dat ook doet, begint het potje bij jullie allebei. Wedstrijden lopen los van elkaar, dus er kunnen er meer tegelijk bezig zijn. "Matches after the draft" bij de instellingen van de tafel kiest tussen best of one en best of three. Een wedstrijd die niet doorgaat, sla je over met "Skip".

Op het startscherm van Sealed liggen de boosters al op tafel, met ernaast je bewaarde pools en, ingeklapt, wat er in een booster zit. Een pool die je niet meer nodig hebt archiveer je; in het archief zie je van elk deck de kleuren, het aantal kaarten en de beste rares, en kun je het bekijken, terughalen of verwijderen. Een sealed pool begint met het openen van die boosters: je draait de kaarten zelf om, de rare als laatste (overslaan kan). Je pool en je deck bewaren zichzelf bij elke wijziging. Je bekijkt de pool op vier manieren:

- **Rows**: rijen per kleur, met een kolom per mana value. Het deel met je deck klap je in als je meer ruimte wilt.
- **Columns**: de hele pool in kolommen op één scherm; kaarten in je deck blijven staan, met een vinkje. Alleen op een computer.
- **Colors**: hoeveel kaarten, creatures en removal elke kleur en elk kleurenpaar je geeft. Removal komt uit de kolom `removal`; zonder die kolom telt hij die niet.
- **One by one**: kaart voor kaart, op drie stapels (No, Maybe, Sure), met de pijltjes of door te vegen. Op die stapels kun je daarna filteren.

Van één pool kun je meerdere versies van een deck bewaren en naast elkaar leggen. **Help me build** staat uit tot een speler het aanvinkt; dan zie je tips over je deck, passende kaarten (op basis van `score` en `score_arch`) en een proefhand.

Een potje is best of one, of best of three als de maker dat in de lobby kiest. Dan wisselen de spelers tussen de potjes kaarten met hun pool, kiest de verliezer wie begint, en is de wedstrijd klaar als iemand er twee gewonnen heeft. Het bewaarde deck verandert niet.

De playtest waarschuwt bij zetten die niet mogen en voert veel kaartteksten zelf uit: spells, abilities en triggers. Triggers gaan net als spells en abilities over de stack, zodat de ander kan reageren; je kiest de volgorde van je eigen triggers en hun targets als ze op de stack komen. Wat hij niet kan lezen, staat als "doe dit zelf" in het logboek. Handen zijn verborgen op het scherm, maar niet echt beveiligd.

### Resultaten

Onder Players (op een computer rechtsboven, op een telefoon een tabblad) zie je op elke pagina wie er online is en wat die doet. Klik op een speler voor jullie onderlinge stand en om die uit te dagen, best of one of best of three, met jullie eigen decks. De ander krijgt een brief met Accept, Later en Decline; is die er niet, dan blijft de uitdaging drie dagen liggen. Hebben jullie allebei een deck gekozen en op Ready gedrukt, dan begint het potje vanzelf. Tijdens een potje of draft komt er niets over je scherm: dan zie je alleen een klein zegel of een cijfer. Je kunt het geluid uitzetten en Players klein maken. Als de pagina dicht is, krijg je geen melding.

Wie de playtest voor het eerst opent, krijgt een welkom: een korte uitleg met een gebruikersnaam, daarna een avatar, een schild en een kaartachterkant, en dan de keuze waar je begint. Elke stap is over te slaan en alles is later te veranderen. Rechtsboven (op een telefoon: bovenaan in Players) open je daarna je account, met je eigen decks en je eigen uitslagen: per deck, per tegenstander en in totaal. Je ziet alleen je eigen decks; decks van voor de accounts kun je overnemen. In een Claude-artifact hoort je account bij je Claude-account, dus zonder wachtwoord en op elk apparaat hetzelfde. Op de server van `kit.py start` onthoudt de browser wie je bent en controleert niemand dat: open je een andere browser, kies dan je account uit de lijst.

Het tabblad Results van de playtest bewaart van elk potje de winnaar, de decks en het aantal beurten. Je legt een uitslag vast met de knop die verschijnt als iemand op 0 leven staat of uit een lege library moet trekken. Wil je eerder stoppen, kies dan Leave game onder het tandwiel rechtsboven en daarna End game bij het spel onder Play; het staat dan bij Archived. Verlaat je een wedstrijd zonder hem te beëindigen, dan blijft hij staan en ga je later verder met To the table. Een solo-test telt niet mee.

Elk potje wordt opgenomen, stap voor stap, zodat het later terug te kijken is. De eigenaar van de pagina kan bij alle opnames; onder Play staat dat er voor de spelers bij. Een gewoon potje kost ongeveer 15 KB. Onder Results speel je een potje af met Watch: per stap of per beurt, met een tijdlijn van de levens. Je ziet je eigen hand, en die van de ander alleen als die hem deelt; de eigenaar ziet beide handen. Een moment kun je markeren, bewaren of als vraag aan iedereen voorleggen. Het tabblad Cards, alleen voor de eigenaar, laat zien hoe vaak je wint met een kaart of een groep kaarten in je hand, en hoe vroeg mensen hem draften.

- **Cards** laat per kaart zien in hoeveel potjes hij getrokken en gespeeld is, en hoe vaak die speler won. Onder de vijf keer staan de cijfers in het grijs: die zeggen nog weinig.
- **Notes** schrijf je tijdens het spelen met de rechtermuisknop op een kaart. Na afloop staan ze bij elkaar.

## Wat staat waar

| Map of bestand | Inhoud |
|---|---|
| `kit.py` | Alle opdrachten; `python kit.py --help` geeft een overzicht |
| `set/` | Jouw set: hier werk je (of in een eigen map, zie hierboven) |
| `motor/` | De draftsimulatie, synergie, kaartlijst en lokale server |
| `paginas/` | De drie pagina's; `paginas/playtest/stijl/` bevat de lettertypes en beelden van de speeltafel |
| `tests/` | Situaties die in Playtest worden nagespeeld bij elke wijziging aan de kit |
| `build/` | Het resultaat van `bouw` |
| `data/` | Decks, spellen, stemmen, feedback en rangschikkingen |
| `archief/` | De drafts van elke versie, nodig voor `naspelen` |

Maak af en toe een kopie van `set/`, `data/` en `archief/`. De rest kun je altijd opnieuw maken.

## Veiligheid

- De kit draait helemaal op je eigen computer en maakt geen verbinding met internet. Je kaarten en spellen blijven in deze map.
- Zonder `--netwerk` kan alleen je eigen computer bij de pagina's. Met `--netwerk` kan iedereen op hetzelfde netwerk meelezen en dingen wijzigen, want er is geen wachtwoord. Zet hem uit als je klaar bent en open de poort niet naar internet.
- Neem een kaartlijst of een aangepaste versie van deze kit alleen over van iemand die je vertrouwt.

## Licentie

De code en de voorbeeldset vallen onder de [MIT-licentie](LICENSE): je mag alles gebruiken, aanpassen en verspreiden, zolang de licentietekst erbij blijft. De lettertypes Alegreya Sans en Grenze Gotisch vallen onder de SIL Open Font License; zie `paginas/playtest/stijl/LETTERTYPES.txt`. Je eigen kaarten blijven van jou.

Dit is een onofficieel fanproject. Magic: The Gathering is een merk van Wizards of the Coast, dat hier niets mee te maken heeft.
