# Praktikaprojekti üleandmine

See dokument annab ülevaate otsingust, selle hooldusest ja varasematest kontrollidest.

## Lugemistee ja vastutus

Alusta [kasutusjuhendist](https://praktika.arle.top/docs/kasutajale), [arendajajuhendist](https://praktika.arle.top/docs/arendajale) ja [projekti ülevaatest](PROJEKT.md). Tehnilist andmevoogu kirjeldab [arhitektuur](docs/ARHITEKTUUR.md), igapäevast kontrolli, 502 uurimist ja tagasipööramist [IT-hooldus](docs/IT-HOOLDUS.md). [Allikaregister](docs/ALLIKAD.md) kirjeldab allikate ja tõendite piire. Varasemad kuupäevastatud mõõtmised allpool ei tõenda praeguse versiooni tööd.

See on praktikaprojekt, mitte ametlikult vastu võetud riigiteenus. Teenuse omaniku, andmetöötluse, allikate kasutusõiguste ja sõltumatu vastuvõtu otsused on kirjeldatud [IT-hoolduse üleandmisotsustes](docs/IT-HOOLDUS.md#üleandmise-otsused-mis-ei-ole-veel-tehtud). Tehniline tervisekontroll ei asenda neid otsuseid ega kinnita vastuse sisulist õigsust.

Otsingutulemused ja vastus valmivad eraldi. Vastus võib sisaldada kontrolli läbinud mudeliteksti või viidatud allikateksti. Tõendatud üldise selgituse puhul võib kuvada algallika täpse lause ka siis, kui mudel ei anna avaldamiskõlblikku teksti; see on allikaväljavõte, mitte AI vastus. Tõendatud osavastus säilitab allika tingimuse ja nimetab puuduva osa. Kui selgitus ei kata küsitud maakonda, märgitakse kohalik asjaolu kinnitamata. Allika üldist tausta ei esitata kohaliku faktina. Kui sobivat tõendit ei ole, ei mõelda vastust välja. Tulemuste puudumine, mudelikatse tõrge ja küsitluse 502 vajavad eraldi kontrolli.

Kohalikus muudatuses ei käivita lühike puu või puidu sõna üksi mudelit: vaja on küsimusele sobivat säilinud tõendit. Küsitud meetodit või erandit ei asenda üldine osavastus. Kui isiklikust kirjeldusest jääb alles üldine küsimus, võib üldise osavastuse juurde lisada selge märkuse, et varasem olukord on kinnitamata. Vabatahtlik metsandusjuhend ei ole konkreetse koha ettekirjutus. Kahes sõltumatus võrguta töös andsid nii lühike küsimus kui ka lugemisega alustatud sõnastus sama dokumendi viitega kaitsejuhise; see ei tõenda tootmises saadud mudelivastust.

05.12.2026 avalikul versioonil `5d4c0fcc5` lõpetasid kõik 15 mõõdetud otsingut. Mõlemas brauserilaiuses avanes kolm lehte, igal lehel 12 tulemust. Kuuele arenduses kasutatud küsimusele saadi viis täielikku vastust ja üks kasulik osavastus. Kuuele ette nägemata küsimusele ei tulnud ühtegi kasulikku vastust. **See kontroll ei anna alust soovitada üldist metsandusotsingut ametlikuks kasutuselevõtuks.** [Värske kontroll](acceptance-evidence.md#avalik-kontroll-versioonil-5d4c0fcc5-05122026) eristab töökindlust, allikaviidete nähtavust ja vastuste sisu.

Avaliku versiooni `67da0da1` ühes kontrollis jäid sobivad ametlikud allikad esimesest 36 tulemusest välja ja vastuse tõendivalik jäi tühjaks. Korpuse hoolduse viimane leitud edukas jooks oli 04.12.2026 kell 05:01 UTC, mitte oktoobris. Järjestuse ja jooksu valiku parandusi on kontrollitud kohalikult, kuid nende avalikku mõju ei ole siin kinnitatud. [Vastuvõtutõendid](acceptance-evidence.md#avaliku-versiooni-67da0da1-allika--ja-korpusekontroll) kirjeldavad mõõtmise piire ja jooksu vigu.

05.12.2026 avaliku vahekontrolli versioonil `5680776cc70e0fec767202d1908891ff11425f6e` lõpetasid kõik 15 tööd ja 51 küsitlust vastasid HTTP 200. Kahe brauserivaate lehitsemine näitas kolme lehte. Vastuste sisuline kontroll jäi nõrgaks: kuuest arendusküsimusest viis said kasuliku osavastuse, kuuest pimeküsimusest ei saanud ühtegi täielikku ega kasulikku osavastust. Täielikke vastuseid ei olnud kummaski rühmas. [Vastuvõtutõendites](acceptance-evidence.md#avalik-vahekontroll-versioonil-5680776-05122026) on kontrolljuhtumid, viited ja mõõtmise piirid. Hiljem kohalikes kontrollides tehtud parandusi ei tohi selle avaliku vahekontrolli tulemuseks nimetada.

05.12.2026 avaliku versiooni `d572f40d228cb701164b7c524a77513366424809` mõõtmisel lõpetasid kõik 15 tööd ja 40 küsitlust vastasid veata, kuid täielikku tõendatud vastust ei saanud ükski 12 tavaküsimust. Arenduskomplektis oli kuus kasulikku osavastust; sõltumatus v2 komplektis ei olnud neid ühtegi. Üks 15 kontrollitud viideseosest jäi kinnitamata. Eraldi v3 lähteproovis jäi kuuest tavaküsimusest samuti täieliku või kasuliku osavastuseta kõik kuus. Täpsemad piirid ja lehitsemise tähelepanekud on [vastuvõtutõendites](acceptance-evidence.md#avalik-metsandusotsingu-lähteolukord-05122026). Need arvud ei tõenda järgmise versiooni kvaliteeti.

Väljalaske vastuvõtuks tuleb kontrollida versiooni ja teenuse tervist ning proovida brauseris otsingut, vastuse sisu, viiteid, tõendita küsimust, filtreid ja lehitsemist. [Hooldusjuhend](docs/IT-HOOLDUS.md#väljalase-ja-tagasipööramine) kirjeldab eelmise töötava versiooni taastamist ja kontrolli; automaatse taastamise õnnestumist ei eeldata.

## Süsteemi ülevaade

Praktika on katsetamiseks loodud otsing, mis leiab ametlikke keskkonnaallikaid ja võib nende põhjal vastata. See asub aadressil [praktika.arle.top](https://praktika.arle.top).

| Osa | Asukoht | Ülesanne |
|---|---|---|
| Veebiliides | `src/` | Otsing, tulemused, vastused, dokumendilehed |
| Server | `server/` | Otsing, allikapoliitika, korpuse haldamine, vastuse kontroll |
| Andmebaas | PostgreSQL | Dokumendikataloog, sisu, allika identiteedid, otsinguindeks |
| Korpuse sünkroonimine | `server/sync-corpus.mjs` | Ametlike sitemap'ide leidmine ja lehtede lugemine |
| Juurutamine | Workflow salvestab eelmise revisioni, seiskab vana konteineri, ootab uut juurutust ja kontrollib elusversiooni | Commit `c0117b4` juurutati, Coolify märgis `finished`, elusloendur tagastas sama SHA |
| Juhendid | [Kasutajale](https://praktika.arle.top/docs/kasutajale), [arendajale](https://praktika.arle.top/docs/arendajale) | Otsingu kasutamine ja ühendamine |
| Tehniline hooldus | `docs/IT-HOOLDUS.md` | Käskused, piirid, tõrkeotsing |
| Arhitektuur | `docs/ARHITEKTUUR.md` | Moodulid, andmevood ja piirangud |
| Allikad | `docs/ALLIKAD.md` | Lubatud allikad ja tõendipoliitika |
| Vastuvõtutõendid | `acceptance-evidence.md` | Juurutatud versioonide mõõtmised |

## Öise töö peamised muudatused

| Ala | Mis parandati | Miks see oli vajalik |
|---|---|---|
| Andmebaasi ühendus | Coolify privaatne andmebaasihost tõlgitakse tööaja URL-ist ühetasemelt hostiks | Vanasti võis server lugeda privaatset hosti avalikuks ja keelduda plaintext TLS ühendusest |
| Juurutamine | Workflow kontrollib commit'i, seiskab vana konteineri, ootab uut juurutust ja kontrollib elusversiooni | Push ei tõendanud veel tootmises uut koodi |
| Korpuse katvus | Lisandus avalike sitemap'ide ja andmebaasi võrdlev audit | Varasem aruanne näitas ainult andmebaasisolevaid ridu |
| Korpuse täitmine | Taustaindeksi taustatäide ei oota nüüd mahaloenduri lukku | Lukku võtmine põhjustas hüdratsiooni päringu aegumise |
| Otsingu jõudlus | Kolm kvadratist mustrit asendati lineaarse skannimisega | Pikk sisend võis blokeerida serveri päriselt |
| Õigusaktide feed | XML ja JSON voog on piiratud baitidega | Liiga suur välisvastus ei pääse parserisse ega logisse |
| Mudelivastuste kontroll | Jäljendatud tõendid eemaldatakse enne avalikku vastust ja logisse jätmiseks redigeeritakse jälg | Välismudeli tekst ei tohi muuta nähtavat allikat ega jätta sisemist jälge |
| Korpuse allikad | Allika identiteedi migratsioon ja testid on tihedamad | Vale allika võrdlemine võis muuta katvusaruande |
| Dokumentatsioon | Hooldusjuhendisse lisandusid uued piirid ja tõrkehoolduse reeglid | Valitsusüleandmine eeldab korduvat käivitamist ilma algset arendajat |

## Andmebaasi hetkeseis

25. novembri 2026 lõplik audit pärast kahte hüdratsioonikäivitust:

| Näitaja | Väärtus |
|---|---:|
| Kataloogi read kokku | 44 420 |
| Saadaoleva sisuga read | 42 200 |
| Loetud sisuga read | 42 156 |
| Avalike sitemap'ide leitud URL-e | 42 457 |
| Andmebaasis leitud avalikke URL-e | 42 457 |
| Andmebaasist puuduvad avalikud URL-id | 0 |
| Avalikud URL-id ilma loetud sisuta | 796 |
| Poliitikaga väljajäetud sisu | 11 |
| Vana viimase külastuse ajaga | 0 |
| Ainult andmebaasis olevad URL-id | 192 |

Esmase täitmise käigus töödeldi 1 000 kirjet: 73 sisu lisati, 433 jäi vahele ja 494 lugemist ebaõnnestus. Ametlike ja portaali sitemap'ide tühjade kirjete sihitud täitmise käigus töödeldi 767 kirjet: 0 sisu lisati, 283 jäi vahele ja 484 lugemist ebaõnnestus. Tõrked olid peamiselt HTTP vastused, robots keeld, liiga suured lehed ja allika poolt välja jäetud sisu. Näiteks kliimaministeeriumi renoveerimise lehel on `noindex`, mistõttu sisu ei salvestata.

See on täielik URL katvus heakskiidetud ametlike allikate hulgas, mitte kogu interneti peegeldus. Allikate hulk on tahtlikult piiratud. Õigusaktide täisteksti ei salvestata: see loetakse iga kord Riigi Teataja voost.

## Kontrollid

| Kontroll | Käsk | Tulemus |
|---|---|---|
| Täisautomaattestid | `env -u DATABASE_URL -u DATABASE_SSL_MODE npm test` | 1448 läbitud, 0 ebaõnnestunud, 810,9 sekundit |
| Ehitus | `npm run build` | Läbitud, 1603 moodulit |
| Sites ehitus | `npm run test:sites` | 3 läbitud, 0 ebaõnnestunud |
| Workflow | `actionlint .github/workflows/deploy.yml` | Läbitud |
| Andmebaasiühenduse test | `node --test tests/coolify_private_database_host.test.mjs` | Täisautomaattestide osa |
| Korpuse katvus | `node scripts/audit-corpus-coverage.mjs --compare-public --fail-on-gap` | Väljuskood 2: 0 puuduvat URL-i, 796 avalikku URL-i ilma loetud sisuta |
| Avaliku otsingu kvaliteedivärav | `npm run eval:public` | 147/147, kõik viis näitajat 1,0 |
| Sõltuvused | `npm audit --omit=dev` | 0 haavatavust |
| Failisüsteem | `trivy fs --scanners vuln --quiet .` | `package-lock.json` jaoks 0 haavatavust |
| Importitsüklid | `dep-cycles server src scripts` | Ei leitud tsükleid |
| Dubleerimine | `jscpd --reporters ai server src scripts` | 134 klooni, 2,2% |
| Turvaskann | `semgrep --config auto` muudetud failidel | 0 viga, 13 dünaamilise mustri hoiatusut üle vaadatud |
| Saladuste skann | `gitleaks detect --no-git -s . --redact` | Jälgitud failides 0 leidu |

Semgrepi hoiatused puudutavad dünaamilisi RegExp objekte. Päringutüved normaliseeritakse tähtedeks ja numbriteks, seadustermid läbivad `escapePattern`, akronüümid on suurtähed ja modaalsõnad on konstandid. Kontrollitud sisendid ei võimalda mustri süstamist.

Hadolint näitab kolme hooldushoiatusut: Apache paketi versioon pole kinnitatud, kasutajanimi pole number ja health check on shell vormis. Need ei takista praegust ehitust.

## Käivitamine ja hooldus

Kohaliku arenduse käsud käivitatakse repositooriumi juurkataloogist. Tootmise korpuse käsud käivitatakse runtime-konteineris, kus vajalikud seaded on olemas; seal ei ole npm-i.

| Ülesanne | Käsk |
|---|---|
| Kohalik arendus | `npm run dev` |
| Täistestid | `env -u DATABASE_URL -u DATABASE_SSL_MODE npm test` |
| Ehitus | `npm run build` |
| Korpuse sünkroonimine runtime-konteineris | `node server/sync-corpus.mjs --hydrate-limit=1000` |
| Andmebaasi aruanne | `node scripts/audit-corpus-coverage.mjs` |
| Avaliku katvuse aruanne | `node scripts/audit-corpus-coverage.mjs --compare-public --fail-on-gap` |
| Tootmise tervis | `curl -fsS https://praktika.arle.top/api/health/container-readiness` |
| Tootmise ehitus | `curl -fsS https://praktika.arle.top/build.json` |

Tootmises vajavad korpuse ja katvusauditi käsud `DATABASE_URL` ning `SEARCH_HASH_SECRET` väärtusi. Ära väljasta ega kopeeri nende väärtusi logisse.

## Teadaolevad piirangud

- Otsing on eestikeelne, kuni `MULTILINGUAL_SEARCH_ENABLED=true` ei ole juurutatud.
- Avalik otsing tugineb heakskiidetud allikatele ja teemadele. Kui piisavat tõendit ei leita, näidatakse tulemusi ja sõnumit, et vastust ei leitud.
- PDF sisu loetakse piiratud mahus, lehekülgede arvus ja ajaga. Skaneeritud PDF ilma tekstikihita jääb otsimata.
- Korpuse katvuse aruanne kontrollib ainult heakskiidetud allikate sitemap'e.
- Andmebaasis olevad vanad dokumendid ei ole automaatselt avalike sitemap'ide osa. Need kustutatakse alles allika poliitika ja säilitusreeglite järgi.
- Avalik API ei väljasta mudeli nime, teenusepakkujat, andmebaasi ega sisemisi skoore.

## Juurutamise tõend

Lõplik versioon on `c0117b4a831f28082ccc4b3038e832adcf588960`. GitHub Actions töövoog `45536113174` lõppes `success` 12 minuti ja 50 sekundiga. Coolify juurutuse UUID `tffqlmx5g3jgoyzvmijnr6n0` märgitati `finished` kell 03:06:09 UTC ja rakendus oli `running:healthy`. `/api/health/container-readiness` tagastas sama SHA ja `/build.json` vastas HTTP 200.

Tootmises käivitatud `node server/sync-corpus.mjs --hydrate-limit=0` lõppes olekuga `ready`, leidis kataloogist 5 976 tulemust ja seemnepäringu `mets` ajutine allikaviga ei katkestanud sünkrooni. Sünkroon jätkas seega sitemap'ide ja kataloogiga töötamise. Korpuse lõplik audit leidis kõik 42 457 avaliku sitemap URL-i andmebaasist, puuduvaid URL-e 0. Loetud sisu puudus 796 URL-il, need jäid allika HTTP vastuse, `robots.txt` keelu, liiga suure lehe või väljajätmise tõttu.

Brauserikontroll 1280 × 800 ja 390 × 844 vaates näitas HTTP 200, null lehe- ja konsooliviga, null ebaõnnestunud päringut ja null horisontaalset ülevoolu. API päring `mets` vastas HTTP 200, 3 osa ja 4 allikaga. Täistestid läbisid 1 448/1 448, ehitus 1 603 moodulit ja avaliku otsingu kvaliteedivärav 147/147.

## Tootmise taastamine 25. novembril 2026

Kell 14:27 UTC jooks 45631967423 peatus pärast vana konteineri seiskamist, sest Coolify hosti `/data/coolify` oli ketta täidumise tõttu kirjutamatu. Uued juurutused h5055rqdabg93hdzb3sn8gk9 ja t6gm8pmiw3xtvuwowek5a4hv jäid vastavalt olekusse `failed` ja `in_progress`; nende `docker-compose.yaml` ja `.env` jäid tühjadeks. Töövoo taastamisstepp jäi välise tühistuse tõttu käivitamata, seega vastas `https://praktika.arle.top` korduvalt HTTP 503 tekstiga `no available server`.

Konfiguratsioon taastati Coolify API-st: `.env` generati 35 mittetootmisvaate runtime-muutujat ja `docker-compose.yaml` kirjutati uuesti heakskiidetud image'i `7254404731897b32bb8c507b427737c41224b18a` järgi. Seejärel käivitati API kaudu deployment `f2ipvvz6h8bzrakjsxabbxou`. Coolify ehitas hetke `main`-ist image'i `ebdf0a7b00f501dee312352d47cd663512ebedbf`; konteiner on `running:healthy` ja avalik `container-readiness` vastas HTTP 200-ga ning sama SHA-ga väljal `revision`. Coolify rakenduse `git_commit_sha` väli näitas endiselt vana väärtust `7254404`, mistõttu tuleb juurutuse tõendamisel lugeda konteineri image'i ja elus testi, mitte ainult seda välja.

Enne taastamist käivitas flownäppude testi 45639826341 samal puul (`ebdf0a7` on tühi commit, sama tree mis `d4062c2`) ühe katse, kus katvusauditi ühine ajalõpp ei rakendunud, kuigi test ebaõnnestus juhuslikult. Sama puu oli varem läbinud 1477 testi. Käesolev töö parandab selle katse nii, et ajalõpp lukustub kohe ja test ei sõltu crawleri ajastusest.

Et taastamine ei jääks tulevikus välise tühistuse tõttu vahele, kasutab `.github/workflows/deploy.yml` taastamissammu tingimust `always() && (failure() || cancelled())`. Enne seda käivitus taastamine ainult `failure()` korral ja tühistatud jooks jättis tootmise konteinerita. `actionlint` kinnitas muudatuse.

## Korduvkontrollid 25. novembril 2026

Kaheksa koodikontrolli käivitati uuesti pärast parandusi. `dep-cycles server src scripts` leidis tsükliteta tulemuse, `semgrep --config auto` kahe muudetud faili kohta 0 leidu, `trivy fs --scanners vuln --quiet .` ja `npm audit --omit=dev` 0 haavatavust ning `actionlint .github/workflows/deploy.yml` läbis. `jscpd --reporters ai server src scripts` näitas 132 klooni ja 2,2% dubleerimist. `knip --reporter compact` näitas 2 kasutamata faili ja 35 sisemist eksporti: üks neist on juba läbi viidud ühekordne migratsioon `scripts/backfill_body_index_policy.mjs`, teine on käsitsi käivitatav Playwright test, seega kumbagi ei kustutatud. `gitleaks detect --no-git -s . --redact` leidis kolm väärpositiivset vasteid, mis olid avalikult lehel olev Cloudflare analüütika token ja commiti SHA; tõelisi saladusi ei olnud. Kustutati ainult gitignore'iga `.playwright-cli` ajutised brauserijäljed, 271 MiB.

## Lõplik juurutuse tõend 25. novembril 2026

Kood versiooniga `aa49fb27b49d64d75eaeed7809183a1ede77eacf` läbis kohalikult 1478 testi, ehituse ja Sitesi testid. Töövoog `45650412355` lõppes olekuga `success` kell 16:18:23 UTC. Coolify deployment `ildzb8ohi04jojiico6wd4je` lõppes olekuga `finished` kell 16:18:18 UTC. Avalik `container-readiness` tagastas HTTP 200 ja väljal `revision` sama SHA. Töötav konteiner kasutab image'i `asdyidu5wvjx54d0b09t9rhw:aa49fb27b49d64d75eaeed7809183a1ede77eacf`. Coolify rakenduse `git_commit_sha` väli on endiselt vana `7254404`, seega on edaspidi juurutuse tõendiks töövoo logi koos konteineri image'i ja elus testiga.

Elus käitumiskontroll: `mets` tagastas HTTP 200, 3 vastuseosa ja 4 allikat, otsingus 7191 tulemust. `mis on ringmajandus` tagastas sõnumi "Meil ei ole sellele küsimusele vastust", 0 osa ja 0 allikat. Ingliskeelne `what is a forest` tagastas teate "Otsing töötab praegu eestikeelsete päringutega", 0 osa ja 0 allikat. Brauserikontroll 1280 × 800 ja 390 × 844 vaates näitas HTTP 200, null lehe- ega konsooliviga, null ebaõnnestunud päringut ja null horisontaalset ülevoolu. Avaliku otsingu kvaliteedivärav andis kõigil viiel näitajal 1,0.

## Korpuse katvus pärast parandust

Uue koodiga tootmises käivitatud `node server/sync-corpus.mjs --hydrate-limit=1000` lõppes olekuga `ready`: avastati 45 370 URL-i, indekseeriti 45 361, lisati 28 uut teksti, jäeti vahele 401 ja ebaõnnestus 571 lugemist. Kategooria `http-status` arv 501 on vigade arv, mitte HTTP olekukood. Sellele järgnenud `node scripts/audit-corpus-coverage.mjs --compare-public --fail-on-gap` andis väljuskoodi 2: 42 462 avalikku URL-i, kõik 42 462 on andmebaasis, puuduvaid URL-e 0, loetud sisuta 799, poliitikaga väljajäetud 11, vanu `last_seen_at` väärtusi 0 ja ainult andmebaasis olevaid URL-e 193.

Päris olekukoodide ja põhjuste saamiseks probeeriti konteineri sees 45 puuduva sisuga URL-i läbi sama `assertPortalRobotsAllowed` ja `fetchCorpusText` tee, mida hüdratsioon kasutab. Tulemus: 5 `rmk.ee` autori lehte on `robots.txt`-iga keelatud, 1 `www.ilmateenistus.ee` vana artikkel annab HTTP 404, 3 `keskkonnaportaal.ee` sündmustelehte annavad HTTP 500, 3 `keskkonnaagentuur.ee` lehte on lubatud mahust suuremad, 2 `www.ilmateenistus.ee` keeleversiooni on lubatud päritolude alt väljas ja 31 URL-i õnnestus lugeda. Nende 31 seast vaadati läbi 10: 6 ei andnud vähemalt 80 märgiga teksti, 3 andsid kasutatava teksti ning üks leht, `https://keskkonnaamet.ee/kontaktid`, põhjustas teksti eraldamisel virnast ülevoolu.

Virna ülevoolu põhjus oli rekursiivne DOM-i kloonimine ja serialiseerimine väga sügaval lehel. `extractReadablePage` kasutab nüüd suurtel või sügavatel lehtedel algdokumendi teksti eraldajat ja vajadusel iteratiivset DOM-i läbimist. Regressioonitest `tests/corpus_deep_dom_extraction.test.mjs` läbib 12 000 pesastatud elementi ja tavalise lehe peidetud teksti keelu. Päris lehel `https://keskkonnaamet.ee/kontaktid` eraldatakse nüüd 755 märgi pikkune tekst ilma veata.

## Jätkuvastuse ja kaardivärava parandused 26. novembril 2026

Leiti kolm sisulist viga. Üldine andmeteenuse kaart vastas küsimusele `metsaraie andmed` metsainventeerimise kirjeldusega. Sisuline jätkuküsimus pidi läbima kogu ühendpäringu sisusõnade katse ja kaotas seetõttu õige vastuse. Vastust ei leitud kaart võis elliptilise jätku väravast läbi minna koos allikatega, mis polnud nähtavas tulemuste loendis.

Parandused on commitides `6c1454e`, `d037ed0` ja `b7a1946`. Üldine andmeteenuse kaart ja allikakatkend peavad nüüd nimetama jätkus küsitud teema. Sisuline jätk läbib värava ainult siis, kui viidatud tekst katab jätkus lisatud teema; elliptiline jätk jääb erandiks. Olemasolev „Vastust ei leitud“ kaart lükatakse tagasi enne kõiki väravaerandeid. Lisaks parandati Node 22 ühilduvus maakonnanimede regexis ning ooteaja taimerite elushoidmine, et testides ei jääks vastus ootele.

Kohalik kontroll pärast viimast muudatust: `npm test` andis 1517/1517 läbinud testi, 0 ebaõnnestunud ja 0 katkestatud. `npm run build` õnnestus. `semgrep --config auto` viie muudetud serverifaili kohta andis ühe olemasoleva ReDoS-hoiatuse reviewed county name matcheri kohta; see sisend on piiritletud heakskiidetud maakonnanimedega. `git diff --check` oli puhas.

Elus kontroll commitil `d037ed0`: `metsaraie andmed` andis AI koondvastuse puidubilansist, mitte metsainventeerimise kaardi. `audit:followups` leidis ühe vea, mille `b7a1946` parandas. `audit:filters` andis pärast piiritletud leheküljeakna reegli parandamist 210/210 läbinud kontrolli. `audit:grounding` näitas 8/10 esindajatest ja 9/10 vastuvõtlikest juhtumitest; `G03`, `G09` ja üks ajutine HTTP 502 jäid avatuks. Need on vanad või ajutised leiud, mitte käesoleva paranduse regressioonid.

Lõplik koodiparandus on `b7a1946d824d8a667f1258d97bca16ce247f5a24`; sellele järgnesid ainult dokumentatsioonikommitid ja avalik health vastab viimasele juurutatud commitile. GitHub Actionsi töövoog `45905836857` lõppes koodiparandusel olekuga `success` kell 22:54:09 UTC. Elus `audit:followups` andis 36/36 läbinud kontrolli, `audit:filters` 210/210 ja `metsaraie andmed` ei saanud enam metsainventeerimise kaarti. `audit:grounding` andis esimesel korral 7/10 ja korduskontrollil 8/10 esindajatest; vastuvõtlikest juhtumitest läbis 10/10. Püsivateks jäid `G03` ja `G09`, esimese korra `G10` ja HTTP 502 olid ajutised. Need kaks püsivat väidet vajavad eraldi sisulist ülevaadet ega ole selle paranduse regressioon.

## 27. novembri 2026 vastuse ja kasutajaliidese parandused

Leiti kolm eri põhjust, miks kasutaja nägi loogikavastast vastust. Esiteks lükati mõni tõendatud mudelivastus tagasi ilma teise katseta. Teiseks lisati tulemuste järele teine „Vastust ei leitud” kaart, kuigi tulemuste päis ütles seda juba. Kolmandaks saatis server ajutise `draft` sündmuse, mille `answer.eyebrow` oli „Vastust ei leitud”, kuigi lõplik AI vastus oli alles kirjutamisel. Elus jälg näitas enne parandust järjekorda `results`, `draft` pealkirjaga „Vastust ei leitud” ja alles seejärel lõplikku `answer` sündmust. Kasutaja nägi seega 12. sekundil vastuseta teadet ja 25. sekundil AI vastust.

Parandused on commitides `f6d10e8`, `b516fe6` ja `d9485e12`. `server/answer_repair.mjs` ja `server/llm.mjs` teevad ühe täiendava mudelikõne ainult parandatavate tagasilükkamiste korral, fikseeritud juhendiga, mis ei sisalda mudeli teksti ega kasutaja küsimust. `src/SearchResults.jsx` ei lisa enam tulemuste järele duubeldatud vastusekaarti. `server/pipeline.mjs` ei saada enam „Vastust ei leitud” algkaarti `draft` sündmusena. Kui töö on pooleli ja selline kaart on olemas, ütleb `src/BroadSearchResults.jsx` „Kontrollin vastust. Leitud tulemused on loetletud siin.” Lõplik `answer` kannab vastuseta teadet edasi ainult siis, kui ükski parem vastus ei läbi kontrolli.

Kohalik kontroll pärast viimast koodimuudatust: `env -u DATABASE_URL -u DATABASE_SSL_MODE npm test` andis 1522/1522 läbinud testi, 0 ebaõnnestunud ja 0 katkestatud, kestus 802,8 sekundit. `npm run build` õnnestus. `git diff --check` oli puhas. `semgrep --config auto` viie muudetud faili kohta andis 0 leidu. Sihtkontroll `node --test tests/search_job_ui.test.mjs tests/unrelated_query_notice_guard.test.mjs` andis 23/23 läbi, sealhulgas uue testi, kus esialgne vastuseta `draft` ilmub enne lõplikku vastust.

GitHub Actionsi töövoog `46003239959` lõppes olekuga `success` kell 12:59 UTC, kestus 17 minutit ja 26 sekundit. Coolify juurutas commiti `d9485e12c7af90dd1417ccdb4baa48a953458c1f`; avalik `/api/health/container-readiness` tagastas sama revisioni. Elus ajakontroll küsimusel `metsaraie andmed` andis 5., 12. ja 25. sekundil vastuseta teate 0 korda ja 25. sekundil ühe AI vastusekaardi. Enne parandust ilmus sama teade 12. sekundil. Brauserikontroll 390 × 844 vaates näitas horisontaalse ülevoolu 0. `npm run eval:public -- --base-url=https://praktika.arle.top` andis kõigis viies kategoorias 1.

Piirangud, mida tuleb edasi lugeda. Kuue küsimuse proovis tõusis valmis AI vastuste arv ühest kuuest kuue kuueni, aga iga proovi `requests` oli 1, seega ükski proov ei lükanud esimest vastust tagasi ega käivitanud paranduskatset. Seda ei tohi lugeda paranduskatse elavaks tõendiks; tulemus võib olla ka mudeli variatsioon. Stubitud teenusepakkuja korduskatset ei tehtud, sest selles Node 24 keskkonnas puudub `mock.module`. Kolm kuuest lõplikust vastusest jäid laia küsimuse suhtes kitsaks. Lõplikku „Vastust ei leitud” olekut koos leitud tulemustega kontrolliti ainult ühiktestiga, mitte elus brauseris. Brauseri konsoolis ilmus üks 502 vastus ja Terrapointi iframe'i keeld `X-Frame-Options: sameorigin`; need on eraldi teadaolevad nähtused, mitte selle paranduse regressioon.

## Enne üleandmist tehtud veaskann 27.11.2026

Koodibaasi vaatasid kolm sõltumatut vaatajat: paranduskatse tee, kasutajaliidese olekumasin ja turvavaade. Kõik leiud olid seotud eelnenud kolme commitiga või nende poolt nähtavaks tehtud vanade reeglitega.

Paranduskatse ja mudelivaravariant tagastasid jätkukõne ilma `await`ita. Async funktsiooni `finally` vabastas väliskõne koha kohe pärast `returni`, enne jätkukõne lõppu. Esialgne paranduskatse võttis ise uue koha ja hoidis seega ühte kohta, mistõttu varasem hinnang kahest kohast oli vale. Pärast esimest parandust jäi jätkukõnele koht täielikult puudu, sest väliskõne vabastas oma koha enne jätku lõppu. `server/llm.mjs` kasutab nüüd mõlemal jätkuteel `return awaiti` ja `continuesRequest` hoiab ära teise koha võtmise, seega on ühel otsingul täpselt üks koht kuni viimase kõne lõpuni. Sama enneaegse vabastamise viga oli mudelivaravariandi teel juba varem olemas.

Metsateatise esitamise lause tuvastus ei katnud käänet „metsateate esitamine”. `server/answer_coverage.mjs` katab nüüd mõlemad vormid. Raiemaahu küsimuste lai `raie\w*` erand lubas esitamislausel vastusesse jääda; erand on kitsendatud loa- ja teatis küsimustele. Kui terviklik intro on ainult esitamislause, jätab abifunktsioon drafti muutmata ja lõplik värav `server/pipeline.mjs:1084` muudab kaardi vastuseta kaardiks. See on olemasolev kaitse, mida veaskann kinnitas, mitte uus muudatus.

Kasutajaliidese ooteolek eeldas varem, et enne vastust tuleb `draft` sündmus. Tegelikul põhiteel tuleb ainult `results`, seega näitas tulemuste päis „Ülal olev koondvastus põhineb …” kuigi ülal vastust polnud. `src/SearchResults.jsx` tuletab nüüd ooteoleku laaditud tulemuste ja puuduva vastusekaardi järgi. Kui lõplik vastusekaart on peidetud, saab klaviatuuri- ja ekraanilugeja fookuse tulemuste pealkiri, mitte nähtamatu vastusepealkiri.

Kontroll pärast neid parandusi: sihtkontroll `node --test tests/answer_repair.test.mjs tests/search_job_ui.test.mjs tests/unrelated_query_notice_guard.test.mjs` andis 32/32 läbi. Täistestid `env -u DATABASE_URL -u DATABASE_SSL_MODE npm test` andisid 1527/1527 läbi, 0 ebaõnnestunud ja 0 katkestatud, kestus 807,4 sekundit. `npm run build` õnnestus, `git diff --check` oli puhas ja `semgrep --config auto` seitsme muudetud faili kohta andis 0 leidu. Live kasutajaliidese mõõtmisel olid nii 1280 × 800 kui ka 390 × 844 vaates horisontaalne ülevool 0 ja lehe vigu 0. Avaliku otsingu värav kordusel: 147 juhtumit, kõik viis näitajat 1.

## Miks tavalaiendid vastuseta jäid (mõõdetud 05.12.2026)

Uus pime valim (BX11–BX17, revision 9fc965cef) andis 0/5 tavalist täisvastust, 2 osalist, 3 vastuseta; mõlemad kontrollid läbisid. Põhjus ei ole mudelis ega valideerijas: mõõdetud sama päringu peal („Kas metsamullal olev kõdukiht on metsale kasulik?”).

- Otsing andis 36 ametliku tasandi kandidaati. Lugemismenüüsse läks 3, kõik Euroopa Komisjoni juhise väljavõtted. `selectGeneralReadingSources` tagas üksiku allika peal 3/36; `wide` ei laiendanud, sest ükski teine allikas ei läbinud.
- 33 tagasilükkamise põhjus: 14 ei kõlba viitamiseks (`explicitly-disabled`, `stale-or-future-version`, `route-only`, `unapproved-citation-origin`) ja 22 puhul on `policy.rightsReview.status = "unreviewed"`. `projectGeneralReading` (server/evidence-pack.mjs:388) tagastab `null`, kui poliitika on siduv ja õiguste ülevaade pole tehtud. See on dokumenteeritud piirang (docs/ALLIKAD.md:126–146), mitte viga: "Luba lugeda ei ole luba taaskasutada."
- Ka ülevaadatud juhise andmestik on väike: `server/eu_forest_guide_data.mjs` on 15,7 kB ja sõnu „kõdukiht”, „segamets”, „harvendus” seal ei ole. Seetõttu ütleb mudel õigesti „juhis ei ütle” ja jätab `parts` tühjaks; lokaalne kontroll `introduction-has-no-individually-attributable-citations` lükkab selle tagasi ja vastuseks jääb „Vastust ei leitud”.
- Korpuses on sisu olemas (`kõdu` 139 dokumenti, `segamets` 104, `metsamuld` 52, `harvendusraie` 116), aga seda ei tohi mudelile tõendina anda enne õiguste ülevaatust.

Järeldus: järgmine võit ei tule koodist, vaid õiguste otsusest. Valikud: (a) lasta mudelil lugeda ametlikke lehti, mille avaldaja poliitika lubab lühiväljavõtet (lisada allikapõhine `rightsReview` viitega litsentsile või kokkuleppele), (b) jätta rangelt viidatud vastused ja näidata vastuseta juhul ainult lubatud lühiväljavõtteid, (c) lisada eraldi märgistatud üldteadmise vastus ilma viiteta. Ilma ühe valikuta jääb see klass vastuseta.

## Küsimuse lause avaldatakse ja kvoot järgib külastajat (05.12.2026)

Commit `130726c` tõi vastuseta kaardile küsimuse lause, aga kirjutas `summary` välja ümber juba mustandis. `sourceEvidenceBinding` snapshotHash sisaldab `summary` välja, seega ei klappinud allika tõend enam kaardi viitega ja `answerWitnesses` tagastas `null`. Selle tagajärjel asendas `eventFallback` osalise vastuse kaardi täieliku „Allikas ei ole enam avaldatav” kaardiga. Mõõdetud: commiti `130726c` töövoog `47549003307` kukkus failis `tests/practical_guidance_model.test.mjs` kolme testiga; kohalik sama fail andis enne parandust 3/6 läbi ja commitil `9fc965c` 6/6. Seetõttu jäi tootmine revisionile `9fc965c`.

Parandus: `querySnippet` kolis `server/search_public_response.mjs`-i ja valib küsimuse lause avaldamise ajal privaatsest allikast, kirjutamata `summary` välja. Avaldatud kaart näitab endiselt küsimuse lauset, mustand jääb aga tõendi hashiga kooskõlla. Testid `tests/no_answer_snippet.test.mjs` kontrollivad nüüd avaldatud kaarti, mitte mustandit.

Teine muudatus samas commitis: `requestAuditAddress` usaldab `CF-Connecting-IP` päist ainult seadistatud usaldusväärselt puhverserverilt ja ainult avaliku aadressi korral. Cloudflare'i taga lõpeb `X-Forwarded-For` ahel serva-aadressil, seega jagasid kõik ühe serva taga olevad külastajad ühte kvooti. Konteineris mõõdetud: usaldusväärse puhvri peer koos `CF-Connecting-IP: 8.8.8.8` annab võtmeks `8.8.8.8`; privaatne väärtus langeb tagasi `X-Forwarded-For` peale; mitteusaldusväärne peer jääb oma aadressile. `tests/infrastructure.test.mjs` katab kõik kolm juhtu.

Kohalik kontroll: `npm test` andis 2457/2457 läbinud testi, 0 ebaõnnestunud, kestus 513,8 sekundit. `npm run build` õnnestus, `git diff --check` oli puhas ja `semgrep --config auto` kahe muudetud serverifaili kohta andis 0 leidu.

Juurutus: töövoog `47553171294` lõppes olekuga `success`; samm „Verify the live revision serves this commit” läbis ja `GET /api/health/container-readiness` tagastab `revision` väärtusega `d5015cd350a02269340f343477a3e348a34e1b45`. Enne seda oli tootmine revisionil `9fc965c`, sest commiti `130726c` töövoog `47549003307` oli testides punane.

Elus kontroll samal küsimusel („Kas metsamullal olev kõdukiht on metsale kasulik?”): allika `eu-forest-guide-page-40` saatetekst vahetus lehepealkirjast („Looduslähedasemate metsamajandamistavade rakendamine põhineb…”) dokumendi enda lauseks („See on lähenemisviis, mis võimaldab teha pidevaid kohandusi…”). Allikas `eu-forest-guide-page-34` jättis oma senise teksti, sest selle sisus ei ole küsimuse sõnu; see on ettenähtud varuvariant. Konteineris mõõdetud kvoodivõti: usaldusväärse puhvri peer + `CF-Connecting-IP: 8.8.8.8` → `8.8.8.8`, privaatne päis → `8.8.4.4` (`X-Forwarded-For`), mitteusaldusväärne peer → `198.51.100.9`.
