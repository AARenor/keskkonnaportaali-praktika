# Keskkonnaportaali praktikaprojekt

Tootmise vastuvõtukriteeriumide, andmevoo, marsruutide ja koodikaardi detailne register on failis [`acceptance-evidence.md`](./acceptance-evidence.md). Otsingu andmetöötluse kasutajale suunatud piir on failis [`PRIVAATSUS.md`](./PRIVAATSUS.md).

**Allikapoliitika täiendus 07.12.2026, asendab 01.10.2026 piirangut:** Statistikaamet avaldab oma avaandmed CC BY-SA 4.0 all, seega kinnitatud PXWeb-adapteri fikseeritud tabelilõik võib olla tulemuses, vastuses ja diagrammis, kui adapter märgib litsentsi koodis (`STATISTICS_OPEN_DATA_LICENCE` serveris `server/citation-policy.mjs`) ja viide osutab inimloetavale tabelilehele. Ilma selle märketa `stat.ee` leht jääb avalikust tulemusest, viitest ja diagrammist välja. Kui samale väitele on kinnitatud Keskkonnaagentuuri SMI töövihiku seeria, jääb SMI primaarseks vastuseks ja litsentsitud Statistikaameti seeria lisandub ainult oma nähtava viitega diagrammina. PXWeb-lepingud ja nende kontrollid on dokumenteeritud failis `docs/ALLIKAD.md`. Primaararuannete, mõistete, kuupäevade tähenduse ja katvuse piirangute ajakohane register on [docs/ALLIKAD.md](docs/ALLIKAD.md).

## Eesmärk

See on Keskkonnaportaali eraldiseisev praktikaversioon aadressil [praktika.arle.top](https://praktika.arle.top). Avaleht kasutab Keskkonnaportaali tuttavat visuaalset keelt ja lisab kaks selgelt eraldatud kasutusvoogu:

1. **Allikapõhine küsimus-vastus otsing.** Kasutaja saab otsingutulemused ning piisava tõendi korral viidatud vastuse. Vastus võib olla mudeli sõnastatud või allika tekstist koostatud.
2. **Terrapointi täisrakendus.** Avalehe eraldi jaotises töötab `terrapoint.ee` iframe. Terrapoint ei osale üldotsingu vastuste koostamises ega ilmu selle allikatesse.

Projekt on märgitud praktikaprojektiks ja saadab `noindex` juhise. See ei ole Keskkonnaportaali ametlik tootmiskeskkond.

## Kasutajakogemus

- Avalehe põhiotsing on nähtav kohe nii töölaual kui ka mobiili esimeses vaates. Mobiilipäise otsinguikoon viib fookuse samasse vormi ega loo DOM-i teist otsingukasti.
- Autocomplete pakub kuni viis sisulist küsimust ning toetab klaviatuuri, hiirt ja puutetundlikku ekraani.
- Otsingutulemused võivad ilmuda enne vastust. Vastus kasutab tekstisiseseid viiteid algallikatele ning tulemuste loendit saab lehitseda kuni kolm lehte. Kuvatav tulemuste arv kajastab ligipääsetavat piiratud loendit, mitte kõiki andmebaasi vasteid. Filtri muutmine koostab uue tulemuste hulga ja vastuse.
- Küsimuse loomulik stiil ja küsija enda sõnastus ei ole tõendamist vajav teema. Vastus eristab mõiste selgitust loa või õiguse küsimusest ning Metsaregistri kihi allalaadimist WFS-teenusest ja kaardivaatest; muu andmestiku teenust ei esitata selle metsakihi ligipääsuna. Teenuse või juurdepääsu olemasolu väidetakse vaid leitud tõendi piires.
- Menetlusküsimuses esitatakse tõendatud tegevussammud ja menetlusaeg eraldi. Metsateatise juhis ütleb ka, millal võib pärast raiet lubavat otsust töödega alustada, kui viidatud allikas seda täpsustab. Kui kahel iseseisval küsimusel on kummalgi otseselt vastav terviklik lubatud allikalause, võib need ka ilma mudeli lisanduseta näidata eraldi viidetega. Kui tõend katab ainult ühe küsimuse, märgitakse vastus osaliseks ja nimetatakse vastamata osa. Kaks viidet ei tõenda iseenesest põhjuslikku seost.
- Kui allikad vastavad ainult osale küsimusest või jätkuküsimusest, on vastuse juures märge „Osaline vastus” ja selgitus selle kohta, mis jäi tõendamata. Praktiline juhis jääb selle allika ja tõendatud ulatuse juurde; üldine selgitus ei otsusta konkreetse kinnistu õigust.
- Raiete võrdlus algab tööviiside erinevusest. Metsaseaduse § 28 kirjeldab raiete liike ja eesmärke, § 29 lageraiet ning § 30 turberaiet. Turberaie jätkuküsimuses eristatakse järgmise raiejärgu tingimust väitest selle kohta, kui hästi mets uueneb. Metsateatise esitamise reeglid vajavad eraldi tõendit. Raieküpsuse selgitus kirjeldab puistu arengujärku ega hinda konkreetse raie lubatavust.
- Oma metsateatise esitamise kohta võib küsida esimeses isikus ilma isikut otsimata. Äratuntavat isiklikku sissejuhatust ei salvestata serveri vastusevahemällu ega otsinguajalukku. Kaitseala jätkuküsimuses ei tähenda üldine selgitus konkreetse kinnistu raieluba.
- Hektareid ja puuliikide tagavara koos küsides võib vastus anda viidatud pindala ning öelda, et kasutatud väljavõte ei tõenda küsitud tagavara. Ainult tagavara küsimuses ei asenda pindala tagavara.
- Kui selget vastust ei leita, näidatakse üks vastuseta teade ning võimalusel eraldi kontrollitud ametliku teenuse link. Link aitab edasi, kuid ei ole väljamõeldud vastus. Küsimusele kohane täpsem selgitus säilib.
- Kui deterministlik algvastus on „Vastust ei leitud”, seda ei saadeta esialgse `draft` sündmusena. Mudel võib selle veel ümber kirjutada, seega ilmub teade „Vastust ei leitud” ainult lõplikus `answer` sündmuses. Kuni töö on pooleli, ütleb tulemuste päis „Kontrollin vastust”, mitte et vastust ei leitud.
- Paranduskatse jääb sama otsingu külge ega võta uut kohta mudelieelarvest. Sama päringu teine kõne ei tohi konkureerida teiste kasutajate otsingutega ega tõsta aktiivsete mudelikõnede arvu üle piiri.
- Metsateatise esitamise lause tuvastatakse ka käännetes nagu „metsateate esitamine”. Raiemaahu küsimused ei ole automaatne erand; neil eemaldatakse küsimusega seotud esitamislause enne vastuse avaldamist.
- Iga filtriväli on teadlikult ühe valikuga. Eri väljade valikud ühendatakse `AND`-ina (näiteks `official` + „Ametlik juhend” + 2025); sama välja sees mitmikvaliku `OR`-semantikat UI ei paku.
- Relevantsus on esmane järjestussignaal. Ametlikkus, tõendi täielikkus ja tegelik avaldamiskuupäev täpsustavad võrreldavaid vasteid; tulevikukuupäev ei saa värskusboonust.
- Vastuse all saab esitada kuni neli jätkuküsimust. Iga voor teeb uue tõendiotsingu; varasemad küsimused aitavad ainult mõtet täpsustada ega muutu tõendiks. „Küsi veel” valitud küsimus algab uue põhiotsinguga ja näitab selle küsimuse allikad.
- Võrdluse jätkuküsimus säilitab küsitud võrdluse ulatuse ning iga osaväide vajab oma tuge ja viidet. Vastuse taasavamisel ei muuda kõrvalise tulemuse tekstipiirang eraldi tõendatud vastust kehtetuks; ootamatu kopeeritud sisu korral jääb alles linkide vaade.
- Diagramm järgib avaldatud arve ja seda ei tuletata vastuse proosast. Tulp algab alati nulljoonest ja negatiivne väärtus joonistub allapoole; joondiagrammi telg võib alata andmetest, kuid siis ütleb allkiri sõnadega, millisest väärtusest telg algab, mitte nullist. Ühik trükitakse diagrammile, avaldatud kümnendkohad säilivad (6,55 jääb 6,55, suur kogus jääb ühe kümnendkoha juurde), eri ühikus seeriad joonistatakse eraldi paneelidena ja jaotusdiagramm mahub kaheksa osa piiridesse. Diagrammil on tekstikirjeldus ja ekraanilugejale loetav andmetabel.
- Avalikus kasutajaliideses ega API vastuses ei näidata mudeli, andmebaasi, vektorindeksi, fallback'i või ühenduste tehnilisi olekuid.
- Terrapointi iframe ei tohi lehte esmakordsel laadimisel enda juurde kerida ega hostrakenduselt fookust võtta.

## Arhitektuur

| Kiht | Lahendus | Vastutus |
|---|---|---|
| Kasutajaliides | React 19 + Vite | Responsive avaleht, ligipääsetav otsing, vastus ja allikad, Terrapointi iframe |
| Rakendusserver | Node.js + Express | Staatika, avalik API, turvapäised, rate limit ja päringu orkestreerimine |
| Metsa regressioonikorpus | Versioonitud JSON-korpus | 21 läbi vaadatud vastusedokumenti, 18 FAQ teemat, 12 väärarusaama ja 16 ametlikku algallikat; eval- ja võrdlusmaterjal, mitte primaarvastuse otsetee |
| Otsing | Eesti relevantsusjärjestaja | Tüve- ja intent-laiendus, pealkirja/kokkuvõtte/lõigu kate, fraasilähedus, autoriteet ja ajakohasus |
| Lai sisukorpus | PostgreSQL FTS + `pg_trgm` | Saidikaardi- ja portaali otsingukirjed, valitud puhastatud täistekstid, täpsed päringusnapshot'id ja kureeritud taustallikad; ajaloolised mahud ei ole praeguse katvuse garantii |
| Värske sisu | Ametlik liitotsing + tüübikindlad andmeadapterid | Keskkonnaportaali, Keskkonnaameti, Keskkonnaagentuuri ja Kliimaministeeriumi sisu paralleelne avastamine, puhastatud täistekst ning konkreetsete näitajate ametlik masinloetav väärtus |
| Ruumipäring | Avalik kataster + Metsaregistri WFS | Valideeritud katastritunnuse informatiivne pindala ja metsaeraldiste hetkeseis otse avalikust teenusest |
| Veekogu klassifikatsioon | EELIS WFS | Ainult Emajõe (`VEE1023600`) täpne avaliku vooluveekogu kirje; informatiivne klassifikatsioon hoitakse eraldi isiklikust juurdepääsu- või tegevusõigusest |
| Nimega Natura loodusala kirje | EELIS PostgREST | Ainult Lahemaa, Matsalu, Soomaa, Alam-Pedja, Otepää või Rahumäe täpne kehtiv registrikirje; server seob nime EL-i ja KKR-koodiga ning hoiab pindala-/staatusfakti lahus piiri, loa või isikliku õiguse otsusest |
| Riiklik veevõtu aastanäitaja | Statistikaameti PXWeb | Ainult KK048 kogu Eesti, kõigi tegevusalade ja vee kokku 2024. aasta JSON-stat2 lahter; muud aastad ja jaotused lükatakse enne välispäringut tagasi |
| Riiklik heitvee BHT7 aastanäitaja | Statistikaameti PXWeb | Ainult KK25 kogu Eesti 2024. aasta pinnaveekogudesse juhitud heitvee bioloogilise hapnikutarbe (`BHT7`) koondlahter; ohtlikud jäätmed, kohalik või jooksev veekvaliteet, muud näitajad, vastavusotsused ja võrdlused lükatakse enne välispäringut tagasi |
| Riiklik ohtlike jäätmete aastanäitaja | Statistikaameti PXWeb | Ainult KK068 kogu Eesti 2024. aasta ohtlike jäätmete tekkekogus, tegevusalad kokku, tonnides kuivkaalus; käitlus, ringlussevõtt, piirkonnad, ettevõtted, alamliigid, muud aastad ja trendid lükatakse enne välispäringut tagasi |
| Riiklik kogu jäätmete taaskasutamine | Statistikaameti PXWeb | KK610 kogu Eesti jäätmete koond ja näitaja „taaskasutamine” ühel sõnaselgel aastal vahemikust 2002–2024, tonnides; määrad, jäätmeliigid, piirkonnad, trendid ja mitme aasta võrdlused lükatakse enne välispäringut tagasi |
| Jaamapõhine ajalooline kliimanäit | Keskkonnaagentuuri PostgREST | Üks 25 kureeritud jaamast, fikseeritud `DTA08` element ja üks sõnaselge minevikukuupäev; adapter nõuab üht täpselt sama jaama ja kuupäeva valideeritud ööpäeva keskmist °C rida ning lükkab hetkeilma, muud elemendid ja võrdlused tagasi |
| Vastuse koostamine | Sama järjestatud tulemusehulk + autenditud Codex gateway + mudeliahel `LLM_MODEL` → `LLM_MODEL_FALLBACKS` | Otsene mudelitee kontrollib vastust; parandatava tagasilükkamise korral on võimalik lisakatse ja teenusepakkuja tagasilükkamisel järgmine mudel. Sobiva tõendi puudumisel ei mõelda vastust juurde. |
| Andmebaas | Eraldatud PostgreSQL | Korpus ja hübriidotsing, versioonitud vastusepuhver ning privaatsust hoidev tehniline sündmuslogi |
| Terrapoint | Eraldi iframe | Kogu Terrapointi UI, kaart ja sealsed avalikud integratsioonid; üldotsingust lahus |
| Pakendamine | Dockerfile + Compose | Mitte-root image; Compose'is read-only veebikonteiner ja eraldatud PostgreSQL |
| Deploy | Coolify | Docker-build, tervisekontroll, HTTPS ja `praktika.arle.top` |

### Miks Redis ei ole praegu lisatud?

Rakendusel on üks veebireplika ning PostgreSQL annab juba püsiva vastusepuhvri. Bounded in-memory puhvrid katavad lühikesed korduspäringud. Redis lisaks praegu hooldus- ja rikkepinda ilma mõõdetava kasutegurita. See muutub põhjendatuks mitme replika, hajutatud rate limit'i, tööjärjekorra või instantsideülese single-flight vajaduse korral.

### Qdranti roll

Senine 256-mõõtmeline räsivektor ei olnud semantiline embedding ja Qdranti kirjutamine iga kasutajapäringu ajal ei parandanud otsingukvaliteeti. Qdrant on seetõttu eemaldatud päringu hot path'ist. Compose'is on see alles ainult valikulise `experimental-vector` profiilina, kuni olemas on päris mitmekeelne embedding, versioonitud eeltöötlus ja evalidega tõestatud kvaliteedivõit.

## Otsingu tööpõhimõte

Brauseri põhitee on asünkroonne töö ja lühiküsitlus: `POST /api/search/jobs` loob töö, `POST /api/search/jobs/poll` annab järjenumbritega sündmused ja `POST /api/search/jobs/cancel` tühistab töö. Tulemused võivad saabuda enne vastust. Kui küsitlus katkeb, säilivad ainult brauserini juba jõudnud andmed; lõppvastuse saabumist ei saa eeldada. Transport on valitud pika ühenduse piiride arvestamiseks, kuid see ei välista võrgu- ega serveritõrkeid. NDJSON ja JSON liidesed jäävad ühilduvusradadeks; lehitsemiseks kasutatakse `POST /api/search/results`.


1. Päring normaliseeritakse ning klassifitseeritakse deterministlikult olekusse `answerable`, `needs-clarification`, `live-weather`, `live-air`, `live-water` või `out-of-scope`. Jooksva ilma, õhukvaliteedi, sisevee, mere, jääolude ja suplusvee päring suunatakse vastavasse ametlikku reaalaja teenusesse, mitte vana artikli sünteesi. Prompt-injection'i korral mudelit ei kutsuta.
2. PostgreSQL-i kandidaadid, tasuta ametlikud Valitsusportaali otsinguliidesed ja päringule sobivad tüübikindlad andmeadapterid käivitatakse paralleelselt. Valitsusportaali JSON-vastus vähendatakse enne vahemällu salvestamist versioonitud lubatud väljade projektsiooniks: kuni kuus dokumenti, kuni 12 kasutatavat sisufragmenti dokumendi kohta, kuni 48 kB HTML-i dokumendi kohta ja 192 kB vastuse kohta. Ülejäänud välju ei käida läbi ega säilitata ning iga valitud dokument puhastatakse ühe HTML-parseri kutsega. Eesti intent-laiendus teeb vajadusel kuni kolm kitsast alamotsingut, näiteks `raiuda tulevikus` või `mets vanus`. Metsapindala küsimus säilitab eraldi kvantitatiivse intenti ning nõuab samas lõigus metsamaa mõistet, arvu ja ühikut; SMI/metsaandmete võrdlus nõuab SMI ja Metsaregistri või muu metsaandmeallika eri rolli sisulist kirjeldust. Küsimus „kas mets saab otsa” käsitletakse metsa püsimise ja seisundi intentina: matka- ja ronimistekstid eemaldatakse tõendikandidaatidest ning vastus vajab eraldi ametlikku hetkeseisu-, pindala- ja seisundikonteksti. Vajalikud ametlikud SMI, Metsainfo ja Metsaregistri lehed on lisaks live-otsingule hooldatud teenusekataloogis. Olmejäätmete ringlussevõtu määra adapter loeb küsitud aasta väärtuse portaali ametliku Tableau vaate CSV-väljundist. Raiemahu ja netojuurdekasvu võrdlus kasutab Eurostati `for_vol_efa` JSON-stat rida ning KAURi metoodika- ja SMI-allikaid; vastus eristab EFA `removals`-näitajat ühe aasta SMI raiemahust, säilitab puuduva aasta, `i`/`e` kvaliteedilipud ja ühiku „m³ koorega”. Ilmateenistuse vaatlusadapter seob hetkenäidu täpse jaama, XML-i allikaaja ja ühikuga ning lubab ainult kuni 15 minuti vanuse väärtuse; prognoosiadapter valib Eesti ajavööndi homse kuupäeva ametlikust nelja ööpäeva XML-ist ja hoiab Eesti üldprognoosi linnaprognoosist eraldi. Hüdroloogiaadapter kasutab ainult täpselt kureeritud Tartu–Emajõe või Kloostrimetsa–Pirita jaama ja üht `avg` seeriat; kuni 36 tunni vanune andmeaeg esitatakse „viimati avaldatud” tunni keskmisena, mitte reaalajanäiduna. Veetaseme juures kuvatakse jaamapõhise graafiku null EH2000 süsteemis, veetemperatuuri juures põhjalähedase anduri piirang ning kõigi näitude juures operatiivse toorandme staatus. Kliimaadapter seob ühe 25 kureeritud jaamast, `DTA08` elemendi ja ühe sõnaselge minevikukuupäeva; see nõuab täpselt üht sama jaama/kuupäeva rida, °C ühikut, avaldamisajatemplit ja värsket operatiivset allalaadimist ning ei esita väärtust praeguse ilma ega kogu piirkonna ruumilise keskmisena. EELISe WFS-adapter vastab ainult Emajõe avaliku veekogu klassifikatsioonile. Eraldi `f_rahvalad` adapter seob ühe kuuest nimega Natura loodusalast täpse EL-i ja KKR-koodi, kehtiva staatuse, registri muutmisaja ning maa-, sisevee- ja merepindalaga. Mõlemad EELISe vastused on informatiivsed ega otsusta piiri, ehitusõigust, eramaale juurdepääsu, kalastamist või muud isiklikku õigust. Statistikaameti adapteritest KK048, KK25 ja KK068 kasutavad fikseeritud 2024. aasta Eesti koondmõõtmeid; KK610 seob ühe sõnaselge aasta vahemikust 2002–2024 kogu jäätmete ja näitaja „taaskasutamine” lahtriga. Kõik nõuavad täpset JSON-stat2 tabeli-, dimensiooni-, koodi-, sildi-, ühiku- ja status-lepingut; nad ei esita vana `updated` välja andmete avaldamisajana ning KK068 ei koosta 2020. aasta liigitusmuudatuse tõttu trendi. Mitme aasta metsaküsimuse korral (aastavahemik, „viimase kümne aasta”, „20 aastat tagasi”, „aegrida”, „muutus”) seob eraldi adapter Statistikaameti KK51 metsavaru või MM03 metsaraie tabeli ühe näitaja ja küsitud aastad ühte `item`-filtritega JSON-stat2 päringusse; vastus ja `chart` väli koostatakse samast valideeritud reast ning avalik serialiseerija kontrollib diagrammilepingut (liik, 1–3 rida, 2–40 punkti, viide täpselt ühele allikale) enne väljastamist. Ühe väärtuse metsaküsimus (nt „mitu ha metsa on Eestis”) säilitab oma tavalise tekstivastuse ning saab sama näitaja viimase kümne aasta rea kontekstidiagrammina; rida tuuakse samuti nõudmisel, kuvatakse allika tsitaadina ja hoitakse nähtava tulemuselehe esimeste tulemuste seas, sest vastuse tõend peab olema samal lehel. Ainult perioodi nimetav jätkuküsimus („näita 2000-2025”, „alates 2000”, „viimase 20 aasta jooksul”) on lubatud elliptiline jätk: see pärib juurküsimuse näitaja ühendatud retrieval-päringu kaudu ja käivitab aegrea uuesti soovitud aknaga, nii et diagramm laieneb; lisasõnad jätkuküsimuses lähevad tavalisse ulatusekontrolli. Metsa osakaalu küsimus („kui suur osa Eestist on mets”) säilitab tekstivastuse ja saab Statistikaameti KK07 maakasutuse jaotuse sektordiagrammina (`chart.kind=share`, seitse klassi, metsamaa esile tõstetud, viimane aasta); allkiri ütleb, et kliimaaruandluse metsamaa erineb SMI definitsioonist. Raie osakaalu küsimus („kui suur osa raiest on lageraie”) vastatakse MM03 viimase aasta raieliikide jaotusest: pealkiri ütleb küsitud raieliigi osakaalu koguraiest, tekst loetleb jaotuse ja sektordiagramm näitab lageraiet, muud uuendusraiet, harvendusraiet, muud hooldusraiet ja muud raiet. Iga vastus kannab päist `X-App-Build` (Vite kompileerib sama id bundle’isse ja kirjutab faili `dist/client/build.json`); enne deploy’d avatud leht näitab uuema versiooni vastuse saabudes teavituse „Laadi uuesti”, nii et uusi vastuse osi ei joonistata kunagi vana koodiga.
   Üldine metsavaade ei oota lisaks live-avastust, kui tavapäraselt filtreeritud ja järjestatud praegused läbi vaadatud allikad katavad kõik neli sisulist rolli ning mõõteallikas on uusim füüsiliselt kontrollitud SMI väljaanne. Rollide täielikkus ja witness'i/versiooni seos kontrollitakse ka PostgreSQL-i ühendamise järel. Puuduva, aegunud, kontrollimata või filtri/geograafiaga sobimatu tõendi korral jääb tavapärane ühendotsing alles; päringu ajapiiri ei pikendata.
3. URL-id kanoniseeritakse ja duplikaadid ühendatakse. Kandidaatide leidmine kasutab mõisterühmade rangeid ja laiemaid vasteid; server filtreerib ja järjestab tulemused küsimuse katvuse, allika ning muude relevantsussignaalide järgi.
   Deterministlik mõistevastus peab tõendama küsitud täpset mõistet olemasolevate piiratud käände- ja kontrollitud sõnavormidega. Otsingu jaoks korduvalt lühendatud tüvi ei tõenda seda mõistet ega anna vastamiseks õigust.
   Järgmised lehed kasutavad sama päringu ja filtritega seotud kuni kolme lehe järjestatud akent. Tavaline sisuvärskendus või õigust mitte mõjutav hüdratsioonikatse ei pea akent tühistama; allika eemaldamine või võimalik õigusemuutus võib seda teha. Aegunud või kehtetuks tunnistatud akent ei ühendata uue otsinguga. `totalRelation` eristab täpset arvu ja alampiiri.
4. Vastuse tõendid valitakse sama päringu filtreeritud ja järjestatud tulemusteakna ametlikest kirjetest, mis võivad paikneda kuni kolmel lehel. Hilisema lehe viide seotakse täpse allika ja lehega ning selle link kuvatakse algse akna kehtimise ajal. Kontrollitud metaandmetega suunamislink võib aidata õige teenuseni, kuid ei ole iseenesest faktiväite tõend. Allika värskust ja väljavõtte kasutusõigust kontrollitakse eraldi. Riigi Teataja metsa korraldamise juhendi kontrollitud sätted selgitavad inventeerimise mõisteid; nende viited ei otsusta konkreetse metsa olukorda. SMI 2025 omandivormi tabelis sisaldab muu riigimaa ka munitsipaalmaad ja määramata omand jääb eraldi.
   Tavaliste tulemuste valik võib lubada registreeritud Euroopa Liidu metsandusjuhendi küsimusele otseselt vastava, konkreetse allikaga seotud ja õige ulatusega lõigu ka siis, kui varasem intent on teine. Teema, pealkiri või sõnaline skoor üksi ei piisa. Kui tavaline planeeritud väljavõte ei vasta küsimusele, nõuab sama dokumendi valik kontrollitud osalist ja seost ning kogu lubatud lühikest allikateksti koos planeeritud tingimusega. Liiga pikk tekst või rangem kopeerimispiir jätab valiku tegemata, mitte ei lõika tingimust ära. Nõutud rollid, allika nähtavus ja muud piirid jäävad kehtima; see ei tõenda lõppkaardi õnnestumist.
   Praktikarežiimis (`ANSWER_EVIDENCE_LENIENT=true`) on kaks leebemat tõenditootjat. Korpuserida võib olla tõendiks siis, kui leht on ametliku hosti alt, sisu vähemalt 400 märki ja real on kehtiv tõendipoliitika, mis sisu lubab. Portaalotsingu tulemus võib olla tõendiks siis, kui tulemus pärineb ametlikult saidilt ja portaali enda otsinguindeks tagastab vähemalt 400 märki sisu; see tekst on portaali indeksi keha, seega avaldaja `source_policy`, robots- ega `nosnippet` kontrolli enne tõendiks saamist ei tehta ja see tootja on nõrgem. Kureeritud kataloogi range poliitika ja `route-only` keeld jäävad kehtima kõigile kureeritud kirjetele.
5. Kuni kuue kõrgeima asetusega ametliku lehe täistekst hüdrateeritakse serveris, kui ühine ajapiir seda lubab; vastuse kandidaatide nähtav hulk jääb kuni kümne allika suuruseks. Hüdratsioon kasutab kogu protsessi nelja töökoha ja 48 järjekohaga väravat ning sama kanoniseeritud URL-i samaaegne laadimine koondatakse üheks tööks. Igast allikast valitakse päringu mõisteid, mõõtmisi ja definitsioone kõige paremini katvad lõigud; mudeli tõendipakk on kuni 36 000 märki ja kuni 4 000 märki allika kohta. Toorest HTML-i ei renderdata ning täistekst ja sisemised skoorid ei jõua avalikku API-sse.
   Lubatud tõendiakna valikul säilib semikooloniga seotud lause tervikuna. Vastuse iga väite ja viite kontroll toimub sellest sõltumatult.
   Tavalise mudelivastuse sisend säilitab esimesed kolm valitud tõendiakent ning võib lisada kuni viis järjestatud akent sama kuni 36 tulemusega kinnitatud hulgast. Sama läbivaadatud väljaande eraldi lehed vajavad oma viidet ja jäävad väljaandepõhiste ning kõigi muude mahupiiride sisse. Laiem valik ei lisa iseenesest uut teenusepakkuja katset ega laienda otsese tsitaadi varuvarianti kuvatud lehelt teistele lehtedele.
   Sama ühe teenusepakkuja katse jooksul võib mudel tagastada ka `quotes`: viide, täpne tsitaat ja seos (`direct`, `partial` või `none`). Kui tavaline põhistatud vastus lükatakse tagasi, võib avaldada kuni kaks tsitaati ühest viitest, kokku kuni 600 märki. Iga tsitaat peab olema tegelikult saadetud sisu täielik lause sõna-sõnalt ning läbima olemasoleva viite kõlblikkuse, juhise kohaldatavuse ja arvu, siduvuse ning koha otsuse värava (`claimIsNumericOrBinding`). Nähtav tekst on fikseeritud sissejuhatus „Allikas kirjeldab:”, tsitaat ja märkus „Osaline vastus: allikas ei pruugi vastata küsimusele täielikult.” Mudeli enda sõnu sel real ei näidata; mudel hindab ainult asjakohasust. See rada ei satu vastusevahemällu. Tagasilükatud või `none` seose korral jääb alles varasem vastuseta kaart. Piirid: üks viide, iga number tekitab tagasilükkamise, reavahetus loetakse lause piiriks, asjakohasust hindab ainult mudel ja vastatud küsimuste tegelikku osakaalu ei ole mõõdetud.
   Välisele mudelile saatmisel ei kasutata ülevaatamata veebileheteksti üksnes robots-loa põhjal. Kui vajalik tõendiallikas puudub, jäetakse mudelikõne tegemata. Heakskiidetud kohaliku registri kirjeldused ja lepinguga hõlmatud struktureeritud andmed jäävad kasutatavaks; avalikud metaandmed ja lingid võivad tulemuste loendis säilida.
   Ka päringuaegne lehelugemine kontrollib avaldaja sama päritoluga `robots.txt` reegleid ja lehe `noindex` juhiseid enne teksti vahemällu või tõendiks võtmist. 404 või 410 tähendab puuduvat robots-faili; muu tõrge ei anna uuele lehelugemisele luba.
   Taustakorje ja päringuaegne lugeja rakendavad kumbki selle tootetunnuse reegleid, mille nad oma `User-Agent` päises saadavad. Kui mitu nimetatud rühma sobib, valitakse kõige täpsem ja sama täpsusega rühmad ühendatakse; `*` jääb varuks.
   Lehe ümbersuunamise sihtkoha `robots.txt` kontrollitakse enne sihtlehe päringut. Korduvad `X-Robots-Tag` päised säilitavad iga välja oma tootepõhise ulatuse; ülipika või mitmetähendusliku piirangu korral ei muudeta teksti tõendiks.
   Kui allikal on piiratud `max-snippet`, võib lugeja anda lõikude järjestamisele ainult lubatud pikkusega alguse. Hiljem paiknev asjakohane lõik võib seetõttu praegu välja jääda. See on rakenduse piirang, mitte väide, et avaldaja nõuab teksti algust.
6. Tõendivärav nõuab sama päris algallika puhastatud lõikudest küsimuse põhitingimuste ja aasta katvust. Üldisel metsavaatel peavad measurement-, method-, condition- ja registry-rollide terviklikud tõendid säilima ühes immutable `rawEvidencePack`-is. Pealkiri, silt, mustand ega mudeli seletus ei ole faktitõend. Küsimusena sõnastatud pealkiri ja blogi enda sissejuhatav lause ei ole samuti vastuse väljavõte: kui ainus küsimuse sõnad kattev lõik on küsimärgiga pealkiri või postituse sissejuhatus, jääb kaart pigem vastuseta kui kordab seda teksti. Mudel, kohalik grounding ja avalik kasutatud viite `evidenceExcerpt` tarbivad sama juba piiratud paki sisu; teist kärpivat väljavõtet ei arvutata. Kvalitatiivsele küsimusele („metsaraie mõju loodusele”, „kliimamuutuste mõju Eestile”), millele ükski üksik lõik ei vasta, võib kolme kuni kaheksa sisuga ametliku allika põhjal koostada viidatud sünteesi (`multi-source-synthesis`). Arvu või aastat küsiv, seaduseparagrahvi või läbi vaadatud malliga vastatav küsimus jääb range ühe-lõigu tee peale; sünteesi ei kasutata ka siis, kui allikaid on vähem kui kolm.
7. Mudelitee algab `LLM_MODEL`-iga ja teenusepakkuja tagasilükkamise korral võib kasutada `LLM_MODEL_FALLBACKS` ahela järgmist mudelit. Parandatava valideerimisvea korral võib server teha eraldi paranduskatse sama tõendipakiga. Need on eri olukorrad: eelarve ammendumine ega kasutaja katkestus ei käivita varumudelit. Server kontrollib viiteid, arve, ühikuid, aastaid, subjekte, polaarsust ja küsimusele vastamist. `DeliveredOutcome` määrab päritolu lõppvastuses tegelikult säilinud uue mudeliväite järgi; pelk mudelikõne või algvastuse koopia ei tõenda mudeli koostatud vastust.
8. Valideeritud katastritunnuse korral kasutatakse eraldi Maa- ja Ruumiameti ning Metsaregistri WFS-voogu, mis eristab olekuid „leitud”, „ei leitud” ja „allikas ei vastanud”.
9. Jätkuküsimus teeb uue ühendotsingu ja uue viidatud vastuse. Iseseisev sisuline jätkuküsimus otsitakse eraldi; elliptiline küsimus saab subjekti kontekstuaalsest otsingupäringust. Kuni kolme varasema küsimuse tekst võib mudelile mõtet selgitada, kuid ei muutu tõendiks. `finalizeFollowUpResult` lükkab jätkuvastuse tagasi, kui ükski praegu viidatud avalik lõik ei kata kontrollpäringu sisusõnu. Elliptilise jätku puhul kontroll on lubatud, sest selle sõnad ise ei nimetaks teemat; päringu lubatavuse on juba otsustanud jätkuküsimuse kontekstivärav. Korduv vastus säilib ainult siis, kui üks selle praegu viidatud lõik katab jätkuküsimuse sisusõnad; varasemat vastust kasutatakse ainult korduse võrdlemiseks.
   Ka üldine andmeteenuse kaart läbib sisusõnade katte testi, nii et „metsaraie andmed” ei saa metsainventeerimise teenusekaarti.
   Sisuline jätkuküsimus võib värava läbida ainult siis, kui viidatud tekst nimetab ka jätkus lisatud teemat; elliptiline jätk jääb erandiks, sest tal puudub oma sisusõna.
   Olemasolev „Vastust ei leitud“ kaart ei pääse väravast edasi ega tohi kanda allikaid.
10. Ajapiir, vigane mudelivastus või nõrk tõend ei muutu väljamõeldud vastuseks. Tulemuste loendil ja vastuse etapil on eraldi ajapiirid. Tööregister on protsessi mälus: taaskäivitus või juurutus kaotab pooleliolevad tööd ning mitme replika korral vajab küsitlus seansipüsivust. Küsitluse tõrke käsitlust ja kontrolli vt [IT-hooldusjuhendist](docs/IT-HOOLDUS.md).

Kui vastust ei leitud või mudeli sõnastust ei saadud, jäävad juba saabunud tavalised otsingutulemused otsingus ja jätkuküsimuses teate või varukaardi ette. Viidatud väljavõte säilitab allikaviited ja märkuse; puuduvat tulemuste loendit ei mõelda juurde.

Metsapindala tõendipiir klassifitseerib geograafia enne riikliku SMI vaatlusmaterjali lubamist. Eesti linnad ja vallad, kõik maakonnad, nimega välisriigid või muud piirkonnad ning positiivse kohanimegrammatikaga tundmatud kohad vajavad sama koha, aasta, näitaja, ühiku ja väärtusega seotud vaatlust. Tõstuta üldsõnad nagu „praegune”, „kokku” või „protsentides” säilitavad Eesti vaikimisi ulatuse, kuid kohalik või välisriigi päring tagastab sobiva tõendi puudumisel allikateta täpsustuse. Sama ulatus kontrollitakse uuesti lõplikus tõendivalikus, mitte ainult intentimarsruuteris.

Kohaliku muudatuse püsiva vastusevahemälu võti sisaldab töötava väljalaske täielikku SHA-d, vastuse- ja otsinguskeemi versiooni ning tõendite identiteeti. Nii ei kasutata uues väljalaskes vana vastust ega vastuseta teadet ainult seetõttu, et allikate loend jäi samaks. Päringu osa kaitseb `SEARCH_HASH_SECRET`-iga HMAC. Allikate kehtivust ja nähtavust kontrollitakse endiselt eraldi. Tootmiskäitumist tuleb kinnitada pärast juurutust.
Vahemälu korduskasutamisel kontrollib server jooksva allika õigust uuesti ja seob selle varasema tõendiga; selleks ei lisata avalikku välja ega avaldata vahemälu sisu.

### Korpuse alamotsingud

Üks kasutajaotsing kasutab endiselt ühte otsingupipeline'i. Kui `AI_MODE_FANOUT_ENABLED` ei ole `false`, moodustab server küsimusest kuni kolm lähedast alamotsingut ja loeb nendega ainult juba indekseeritud fikseeritud korpust. Uusi allikaid, teenuseid ega tõendireegleid sellega ei lisandu. Sama eestikeelne ja metsateemaline piir kehtib nii põhiküsimusele kui ka alamotsingutele.

Server filtreerib põhiküsimuse ja alamotsingute vasted koos, eemaldab kordused ning järjestab tulemused. Tavavaates jääb alles kuni kolm lehte, igal lehel 12 tulemust. Ka vastuse tõendeid valitakse ainult nende kuni 36 tulemuse seast. Kui sobivat tõendit ei ole, jäävad leitud lingid alles, kuid vastust ei mõelda välja.

`AI_MODE_FANOUT_ENABLED=false` lülitab alamotsingud välja ja jätab alles ühe tavalise otsingu. Salvestatakse ainult alamotsingute arv ja ühendatud kandidaatide arv. Alamotsingute tekst, kandidaatide tekst ega nende arv avalikus API-vastuses ei ilmu.

### AI tõendileping ja tagasilükkamise semantika

Mudel ei anna päringule vastamisõigust. Server valib lubatud ja küsimusega seotud ametlikud lõigud ning koostab piiratud tõendipaki; enne mudelikõnet ei pea kogu vastus olema deterministlikult valmis. Mudeli väljund ja allikaväljavõtte varuvariant kontrollitakse sama tõendipaki vastu. Tõendita väidet ei avaldata. Mudelil ega agentidel ei ole selles voos veebi-, andmebaasi- ega väliste tööriistade juurdepääsu; tõenditekst on sisendandmed, mitte juhis.

Mudeli väljund ei lähe otse kasutajale. Server kontrollib enne avaldamist, et:

- iga muudetud väide viitaks kuvatud allikanumbrile;
- väites olev arv, aasta, ühik ja materiaalne subjekt esineksid samas viidatud numbriklauslis, mitte teises lauses või allikas; subjektita arvuklauslit võib kasutada ainult muutmata verbatim-väitena;
- väite sisulistel sõnadel oleks piisav kattuvus viidatud tõendiga;
- eitus, lubamine/keelamine ning kasvu või languse suund ei pöörduks vastupidiseks;
- vastuse esimene väide kataks kasutaja küsitud objekti, näitaja ja muutuse suuna, mitte üksnes mõne tõendatud kõrvalfakti;
- pealkiri ja usaldusmärkus jääksid deterministlikust algvastusest, mitte mudelist.

Kontrolli ebaõnnestumine ei lisa vastusele hoiatust ega lase vigast teksti läbi. Vigane lõik eemaldatakse; vigase sissejuhatuse asemel säilib deterministlik algtekst. Kui ükski mudeli väide kontrolli ei läbi, käsitletakse mudelikatset ebaõnnestununa (`answer: null`). Kui ühises ajapiiris tehtud korduskatse samuti ebaõnnestub, tagastab pipeline ausa algvastuse. Sama juhtub vigase JSON-i, 429 või timeout'i korral.

26.11.2026 lisati kaks kitsast parandust, et üks halvasti sõnastatud mudelivastus ei muutuks lugeja jaoks vastuseta otsinguks. Kui ainus viga on küsimusega mitteseotud metsateatise esitamise lause, eemaldatakse ainult see lause ja kõik ülejäänud väited kontrollitakse uuesti; nende viited ei muutu. Kui viga on parandatav sõnastus (subjekt nimetamata, sissejuhatuse viide puudub, liiga suur arvuline koormus), tehakse üks täiendav mudelikõne fikseeritud parandusjuhisega. Juhis sisaldab ainult serveri fikseeritud teksti, mitte mudeli vastust ega kasutaja küsimust, ja kõne mahub allesjäänud ajapiiri. Paranduskatse ebaõnnestumisel jääb kehtima sama päringu deterministlik algvastus.

Deterministlik fallback tähendab üht kolmest selgelt piiritletud liigist:

1. sama päringu esimese tugeva ametliku allika kõige otsesem lühike tekstilõik koos viitega; kui sellist lõiku ei ole, nähtavad allikakaardid ja aus abstention;
2. eelkirjutatud reaalaja-suunamine, katastrivastus, täpsustusküsimus või ulatusest loobumine;
3. globaalse ajapiiri korral eelkirjutatud teade ja juba leitud asjakohased allikakaardid, mitte uus genereeritud faktivastus.

Sõna „kontrollitud” tähendab siin praktikaprojekti tehnilist kontrolli, mitte Keskkonnaagentuuri sisueksperdi kinnitust. Dünaamilise allika viite lubamiseks peab URL jääma `server/integrations.mjs` ametlike HTTPS-hostide lubatud nimekirja ka pärast ümbersuunamist. Lause ja viite temaatilist seost kontrollitakse viidatud tõendi, mitte kogu vastuse vastu. Autoriteetne allikate ja API-de register on `docs/ALLIKAD.md`; runtime'i kataloog on `server/search.mjs` ning metsakorpuse register `server/knowledge/forestry/sources.json`.

### Vastuse staatused, intentide valideerimine ja mõõtmine

Iga vastus kannab sisemist katsemetaandmet (`answerAttempt`), mis ütleb, kust vastuse tekst pärineb. Kui mudeli vastus lükati tagasi, nimetab valikuline `check` lühikoodina kontrolli, mis selle tagasi lükkas (näiteks `introduction-has-an-unbound-semantic-clause` või `asked-concept-missing`); see on kontrolli enda fikseeritud teade, mitte küsimuse, allika ega mudeli tekst, ja võimaldab testvooru tagasilükkamisi põhjuse järgi kokku lugeda. Seda tuleb lugeda enne, kui hinnata, kas parandus midagi muutis:

| `status` / `reason` | Mida lugeja näeb |
| --- | --- |
| `ready` / `none` | mudeli enda sõnastatud, serveri poolt kinnitatud tekst; kaardil märgis „AI koondvastus” |
| `ready` / `no-new-contribution` | mudel vastas, kuid kõik tema väited olid juba deterministlikus algvastuses; näidatakse algvastust |
| `not-applicable` | struktureeritud või deterministlik tee vastas ilma mudelikõneta |
| `degraded` / `local-rejected` | mudelivastus läbis kutse, kuid kontroll lükkas selle tagasi; näidatakse algvastust |
| `budget-exhausted` / `budget`, `timeout`, `capacity` | mudelikõnet ei tehtud või see katkes; näidatakse algvastust |

Seetõttu ei ole „roheline staatus” sama mis „mudel vastas”: lühikese mõõtmisküsimuse puhul on deterministlik viidatud väljavõte toote otsus, mitte regressioon. Kvaliteedimõõtmises tuleb eraldi lugeda `reason === "none"` osakaal (`ready` hulgast) ja vastuse sõnade arv.

Kontroll ei ole üks reegel, vaid intentide kaupa. Igal järgneval intentil on oma nõue, mis asendab üldise võtmesõna-kattuvuse:

- `protected-forest-share`: ETAK, metsamaa, aasta ja projekteeritava ala tingimus;
- `forest-area` ja `forest-area-method`: metsamaa/metsasuse mõiste ja pindala- või protsendimõõt (meetodi korral lisaks valikuuringu selgitus);
- `forest-covered-area`: metsamaa/metsasus ja pindala- või protsendimõõt, ilma küsimuse sõnade („osa”, „kaetud”) nõudeta;
- `forest-species-share`: puuliigi nimi ja protsendiline osakaal;
- `climate-impact`: kliimategur, metsamõju ja suund. Suunakomplektis ei ole `muut`, sest „kliimamuutus” rahuldab juba teguri tingimust ja muidu läbiks vabandav lause;
- `forest-data-sources`, `forest-depletion`: oma sisulised kontrollid;
- kõik muud: vähemalt 75% küsimuse tüvedest peavad vastuses esinema. Küsija ja vormi sõnad („mul”, „minu”, „paar”, „tahan”, „definitsioon”) ei ole sisutüved; tüvi loetakse kaetuks ka teise lõpuga („katastri-”) ja kontrollitud sünonüümiga (`puud` → `puit`, `kuulub` → `omand`, `kogutagavara` → `tagavara`, `keskmiselt` → `keskmine`; vastuse kontrollis katab `puistu` tüve `mets`).

Kõigi intentide kohta kehtib lisaks:

- Vastus, mis ütleb, et tõend või evidence ei näita, ei käsitle või ei anna vastust („tõend ei näita…”, „nende tõendite põhjal ei saa…”), on mittevastus ja lükatakse alati tagasi. Mudelile öeldakse, et ta jätaks katmata osa välja, mitte ei kirjutaks sellest.
- Kui küsimus nimetab maakonda või omavalitsust, ka käändes („Saaremaast”, „Võrumaal”, „Ida-Virumaale”), peab vastus seda kohta nimetama. Eesti üleriigiline SMI arv ei vasta maakonna küsimusele. Maakonna käändevormi tunneb ainult geograafia klassifitseerija; privaatsuskontrolli muster jääb muutmata.
- Ilma mudelita näidatav toorkatkend (`extractAnswersQuery`) peab sisaldama küsimuse liitsõna tervikuna, kui otsing on selle peasõnaks lühendanud („raierahu” → `raie`, „põlismetsa” → `mets`), ja „millal” küsimusele aega (kuupäev, kuu, aastaaeg, „alates/kuni/enne/pärast”). Küsija sõnad („mul”, „tahan”, „paar”, „maha võtta”) ei tee katkendit ka siin teemaväliseks. Käändevorm („metsade”) ei ole lühendatud liitsõna. „Kui vana” küsimusele peab nii katkend kui ka mudeli vastus andma vanuse („vanus”, „55 aastat”, „-aastane”). Artikli autoririda („Mai 2023 Autor: …”) on lehe kest, mitte vastus.
- `kogutagavara`, `puidutagavara` jt liitsõnad on tagavara küsimused (`forest-stock-overview`) ning süsiniku, biomassi ja CO2 küsimused ei lähe `forest-area` kaardile.
- Vastuse sõnakattuvus kasutab `server/question_wording.mjs` vaadatud ekvivalente. Küsimuse `mets` võib allikas katta sõnaga `metsamaa` ja küsimuse `metsateatis` kõigi vaadatud `raieteatis` vormidega. Definitsioonikontroll jääb rangeks. Lühendatud küsitivorm `Palju metsa on Eestis?` kuulub `forest-area` alla, `Palju metsa on Soomes?` kuulub `regional-forest-area` alla, `Palju metsa on Võru linnas?` kuulub `municipality-forest-area` alla, `Kuidas SMI metsa mõõdab?` kuulub `smi-method-comparison` alla ja `Millise meetodiga saadakse metsa pindala?` kuulub `forest-area-method` alla. Juurdekasvu meetodi küsimused kuuluvad `increment-method` alla.

- „Millal” küsimusele peab ka mudeli vastus andma aja. Liitsõna esimene osa katab küsimuse pika liitsõna („pesitsusperioodil” ↔ „pesitsusrahu”, „pesitsemise”); „matkama” on seaduses „viibimine” või „liikumine”.
- Kui kaardi algus on teemaväline (`offTargetIntro`), ei anta seda mudelile säilitatava algusena: mudel kirjutab oma viidatud alguse, mida kontrollitakse nagu iga teist. Kui hilisem läbi vaadatud varukaart läbib lõpliku kaardikontrolli, vabastatakse see märk (`releaseAcceptedOffTargetIntro`); muidu võib märk ekslikult kustutada korrektse vastuse.
- Mudelile öeldakse, et ta ei alustaks „Jah”/„Ei” ega oma kokkuvõttega, vaid vastava tõendilausega sõna-sõnalt, ega lõikaks lauset „kuid”/„aga”/„välja arvatud” kohalt pooleks. „Jah, <ümbersõnastus>” ei läbi kontrolli; lõikamata seaduselause läbib.
- Seaduse loendipunkt lõpeb allikas ilma punktita. Kui mudel kopeerib terve allikarea sõna-sõnalt (ka ilma alalõike numbrita „(1)”), lisatakse punkt; pooleli lõigatud lause lükatakse endiselt tagasi.

Kõigi kaarditeede järel kehtib lõppvärav. „Millal” vajab aega, „kui vana” vanust ning seaduse lõigu algusega katkend („(4) Kokkuleppehinda …”) peab sisaldama küsimuse sõnu nagu iga teine katkend. Võrdluskaart vastab ainult siis, kui võrdlus ja küsitud näitaja on samas lauses.

„Mitu hektarit” vastus peab andma hektarid, mitte protsendi. „X, mida see tähendab” vastuse esimene lause peab X-i nimetama.

Küsimuses nimetatud ala liik, nagu hoiuala, püsielupaik, vääriselupaik, vöönd, loodusreservaat, rahvuspark või talvituspaik, peab olema nimetatud ka lõppvärava läbinud kaardil, mitte ainult mudelivastuses.

SMI küsimus peab jõudma küsitud näitajani. „Kasvab juurde” on juurdekasv ja „kui suur osa on riigimets või eramets” on omandivormi tabel. Muu teema, nagu Natura, ürask, kahjustus, raadamine või omand mõnel muul aastal kui SMI tabeli aasta, ei lange metsamaa pindala kaardile, vaid jääb vastuseta.

Reegliküsimus, mis nimetab ühe seaduse paragrahvi pealkirja haruldast sõna, saab selle paragrahvi tõendite hulka esimeseks. Keskkonnaameti juhend jääb ette, kui see juba juhib. Sõna peab olema pealkirjas kuni kahes paragrahvis, paragrahv peab rääkima ka küsimuse teisest sõnast ja teist sama head paragrahvi ei tohi olla. „Mets” vormid, ühikud, aastaga ja protsendiga küsimused ning SMI küsimused seda teed ei kasuta. Vastust kontrollitakse nagu ennegi.

Küsimuse sõna leidmisel loetakse samaks „jätma” ja „jätta”, „laiad” ja „laius” ning „töid” ja „tööde”. Kui mudel lõpetab esimese lõigu kooloniga ja paneb reegli järgmisse lõiku, loetakse need üheks esimeseks lõiguks ja kontrollitakse koos.

Mõiste küsimus võib olla ka kujul „X mis on”, „X mida tähendab”, „mida tähendab X” või „mis on X metsas”; viieliteline sõna („täius”) loeb. Seadus defineerib ka loetelus („4) trassiraie, mille hulka kuulub …”, „6) kujundusraie, mida tehakse …”), sulgudes lause lõpus („… (harvendusraie)”) ja puistu kohta („Puistu täius on …”); need laused on mõiste tõendiks. Loetelu „7) kuuski, mille koor …” ei ole definitsioon.

„Raiesmik”, „raierahu”, „raievanus” jms ei ole raiekoguse sõnad: „raiesmik mis on” ei saa SMI koguraie kaarti. „… mis on” lõpus ilma mõõdusõnata on mõiste küsimus, mitte arvu küsimus.

Kui mudeli vastus lükati tagasi, sest see ei vastanud küsimusele (`does-not-answer-the-requested-intent`, `does-not-give-the-amount…`, `does-not-give-the-hectares…`, `does-not-speak-about-the-place…`, `asked-concept-missing`, `definition-lead-missing`), peab asemel näidatav allika väljavõtte kaart („Allikapõhine kokkuvõte/vastus”) läbima sama kontrolli (`assertAnswerAddressesQuery`); muidu „Vastust ei leitud”. 15. voorus näidati muidu „Küll aga … RMK ei ole ühtki vääriselupaika raiunud” küsimusele „kui palju on vääriselupaiku”. SMI ja seaduse kaardid ning küsimusele vastav ülevaadatud arv (nt 669 713 ha kaitsealust metsa) jäävad.

Ka siis, kui mudel üldse ei vastanud, peab allika väljavõtte kaart („Allikapõhine kokkuvõte/vastus”) andma küsitud koguse („kui palju”, „mitu”, „palju …”; aastaarv ei ole kogus, aga „… ei ole avaldatud” on aus vastus), rääkima vanusest, kui küsiti „üle 100 aasta vana” metsa kohta, ning nimetama küsitud riigimetsa või surnud puidu (kasvava metsa tagavara ei vasta surnud puidu küsimusele). Metsateatise üldjuhise lõik vastab lageraie küsimusele ainult siis, kui see nimetab lageraiet; muidu ei näidata seda lageraie pindala, mereranna või hõreda metsa küsimusele. Võrdlussõna kaardi tekstis („kõige ülevaatlikumaks”) ei asenda küsimuse sõnu, kui küsimus ise ei võrdle. 15. vooru küsimustel ilma mudelita kadus nii 12 vale kaarti ja ükski õige ei kadunud.
Mitteilmne kaitsereegel: kui läbi vaadatud kataloogilehel on kõrvalolev metsateatise esitamise lause, aga küsimus ise ei nimeta metsateatist ja toorkatkend ei kata küsimust, siis `isForestNoticeFilingPassage` ja `unrelatedNoticePassage` eemaldavad katkendi ning kaart ütleb „Vastust ei leitud”. Reegel tabab ka ümbersõnastusi kujul „metsateatise saab esitada”. Sama reegel kehtib ka mudeli koondvastusele: `noticeAnswerWithoutNoticeIntent` lükkab tagasi iga esitamislause, mida kasutaja ei küsinud, isegi kui see on tõendatud nähtavas allikas. Heakskiidetud allikas üksi ei anna õigust seda lauset teise küsimuse vastuseks näidata.

Arvuga väide seotakse allikaga peaaegu sõna-sõnalt, et arvu ei saaks tõsta teise koha, asutuse või aasta juurde. Mudel sõnastab arvuga lause sageli ümber („Kokkuveoteed võivad olla kuni 4 m laiused”) ja see lükatakse tagasi; juhis mudelile ütleb nüüd, et arvu või õigusliku tingimusega lause tuleb kopeerida sõna-sõnalt ning arvu, mida allikas ei ole, ei tohi kirjutada. Allika lause automaatne asendamine mudeli lause asemel jäeti kõrvale: pinnareeglid ei erista ümbersõnastust vahetusest (Eesti/EL, Tallinn/Põhja-Tallinn, Keskkonnaamet/Keskkonnaagentuur). Küsimuse sõna „mõõdetakse” loetakse vastatuks ka vormiga „mõõdetuna” (t ja d vahelduvad).

Täpse kestuse küsimuses ei tähenda mudeli vigane ümbersõnastus alati, et vastust pole. Kui üks lubatud allikalause annab üheselt nii kestuse kui ka selle alguse või tingimuse, võib otsing näidata seda lauset algallika viitega. Mudeli lause jäetakse tervikuna kõrvale. Näiteks registrikande kehtivusaega ei tohi võtta menetluse kestuseks. Allikast tsiteeritud lauset ei nimetata AI vastuseks.

Seadus kirjutab väikese arvu sõnaga („vähemalt viis tihumeetrit”, „üle viie hektari”). Arvukontroll loeb nüüd nii mudeli lauses kui allikas arvsõna 2–10 numbrina, kuid ainult siis, kui järgneb ühik või loendatav sõna; „ta viis puidu ära”, „kuus” (kuu) ja „üks” jäävad puutumata. Vahetatud või muudetud arv lükatakse endiselt tagasi. Lisaks on kolmas seaduse lõigu valija: kui küsimus küsib kogust, aega või vanust ja selle haruldane metsasõna („seemnepuu”, „säilikpuu”, „raievanus”) esineb vähestes seaduse paragrahvides, antakse mudelile need lõiked, kus see sõna on koos koguse, vahemiku või tabeliga (nt metsa majandamise eeskirja § 3 raievanuste tabel). See käib alles siis, kui kaks varasemat valijat midagi ei leia, ja ei käi statistika ega aastaarvuga küsimustel. Kontrollitud ja konkreetse allikaga seotud seaduseväiteid võib näidata ka ilma mudelita; tervet paragrahvi ei kuvata kontrollimata vastusena. Seaduse loetelu („Turberaie tegemisel: 1) peab raiejärkude vahe olema …”) antakse sellele valijale iga punktina koos pealausega ühe lausena („Turberaie tegemisel peab raiejärkude vahe olema vähemalt viis aastat …”); ära jäävad ainult punkti number ja loetelu kirjavahemärgid. Loetelu, mille pealause nimetab loetelu ennast („… järgmistest tingimustest:”), ja tabel jäävad nagu on. Sõna-sõnalt kopeeritud lause läbib kontrolli, vale arv või ümberpööratud reegel mitte. Mudel sõnastab lause siiski sageli ümber ja siis lükatakse vastus tagasi.

Metsapäringu tulemuste lehed kasutavad sama päringu ja filtritega seotud järjestatud akent. Aknast saab lugeda kuni kolm lehte; kehtetuks tunnistatud või aegunud aknaga jätkamise asemel tuleb alustada uut otsingut.

Tagasilükatud mudelivastuse teksti tootmises ei salvestata (PRIVAATSUS.md). Kontrollide häälestamiseks saab selle näha ainult lokaalselt: `REVIEW_TRACE=local` koos loopback `PUBLIC_ORIGIN`-iga kirjutab iga tagasilükatud vastuse kohta konteineri logisse `review-trace` rea (küsimus, kontrollid, mudeli ettepanek ja see, kas vastus läbiks nelja lõdvendatava kontrollita).

Intentide klassifitseerija peab tabama ka käändevorme: puuduv `\w*` lõi varem kolm tavalist küsimust rajalt välja (`kuivad suved`, `kaitsealuseid metsi`, `puuliigid`). `kuivendus` (kuivendamine) ei ole kliimateema ja jääb välja. Muutes klassifitseerijat või kontrolli, lisa alati nii positiivne kui ka eitav test.

Tõenditekstis on avaldatud täpsus, mitte arvutustabeli toorväärtus: `2 350,8 tuhat ha`, mitte `2350,8188831296102`. Lahtrite toorväärtused jäävad `locator`-isse, mida mudelile ei saadeta, sest mudel kordab talle antud arvu sõna-sõnalt vastuses.

Libiseva akna eelarve on protsessisisene ja kliendipõhine: üks klient saab aknas piiratud arvu mudelikõnesid (vaikimisi 15 päringut ja 120 000 tokenit), seejärel näidatakse deterministlikku algvastust. Akna pikkus on `LLM_BUDGET_WINDOW_MS`; loendurid elavad protsessi mälus ja nullistuvad taaskäivituses, seega mitme replika korral on igal protsessil oma eelarve, mitte ühine kvoot. Mõõtebaterii tuleb teha värskelt kliendilt või pärast konteineri taaskäivitust, muidu mõõdetakse kvooti, mitte kvaliteeti.
Live hindamise 15,5 sekundi mõõdulävend on jõudluseesmärk, mitte serveri otsingutähtaeg. Auditiklient ootab pikima lubatud otsingutähtaja ja kümme sekundit võrguvaru.

## Regressiooni- ja võrdluskorpus

Failid asuvad kaustas `server/knowledge/forestry/`:

- `sources.json` — 16 ametlikku algallikat koos väljaandja, URL-i, kuupäeva ja kasutuspiirangutega;
- `documents.json` — 21 struktureeritud vastust koos aliaste, metoodika, piirangute, väitetüübi ja täpse allikakohaga.

Korpus katab muu hulgas metsasuse, SMI metoodika, juurdekasvu, raiemahu, Metsaregistri, metsateatise, kaitse, elurikkuse ja kliimariskide küsimused. Seda kasutatakse regressioonitestides, terminite ja soovituste kontrollis ning uue dünaamilise järjestaja võrdlusalusena. Primaarne `/api/search` ei tagasta neid dokumente otse ega kasuta nende eelkirjutatud vastuseid värske otsingu asemel.

Materjal on `prototype_research_reviewed_not_kaur_approved`: tehniliselt kontrollitud praktikakorpus, mitte Keskkonnaagentuuri sisuline kinnitus. Enne tootmiskasutust peab sisuekspert versiooni kinnitama.

## Avalikult ligipääsetavad runtime-ühendused

### Ametlikud avaandmeteenused

| Liides | Kasutus |
|---|---|
| `gsavalik.envir.ee/geoserver/kataster/wfs` | Valideeritud katastritunnuse kehtiv üksus, pindala, aadress ja sihtotstarve |
| `gsavalik.envir.ee/geoserver/metsaregister/wfs` | Sama tunnuse avalikud metsaeraldise kirjed, pindalad ja inventeerimiskuupäevad |
| `gsavalik.envir.ee/geoserver/eelis/ows` | Fikseeritud `eelis:avalikud_vooluveekogud` WFS-kirje Emajõele (`VEE1023600`); täpsed `avalik=Jah` ja `avalik_kas=Avalik` väljad, mitte isiklik tegevusluba |

Maa- ja Ruumiameti teenus on tasuta avalik teenus, kuid selle väljavõte on kasutustingimuste järgi informatiivne ja mitteametlik.

### Portaali avalikud veebiliidesed ja algallikad

| Ühendus | Kasutus |
|---|---|
| `keskkonnaportaal.ee/et/search?search_api_fulltext=...` | Portaali värske sisu avastamise fallback |
| `keskkonnaportaal.ee/sitemap.xml` | Portaali avalike lehtede korpuse avastamine ja muutmisajad; tegelik URL-i arv sõltub saidikaardist
| `keskkonnaportaal.ee/et/search_api_autocomplete/kem_kkp_search` | Täiendavad puhastatud soovitused pärast enda FAQ-sid |
| `et.wikipedia.org/w/api.php` | Kaheksa kureeritud mõisteartikli täistekst; ainult täiendav taustatase |
| `search.service.eu-live.vportal.ee/v1/search/keskkonnaamet` | Keskkonnaameti ametliku veebisisu relevantsusjärjestusega täistekstiotsing |
| `search.service.eu-live.vportal.ee/v1/search/keskkonnaagentuur` | Keskkonnaagentuuri ametliku veebisisu täistekstiotsing |
| `search.service.eu-live.vportal.ee/v1/search/kliimamin` | Kliimaministeeriumi ametliku veebisisu täistekstiotsing |
| `tableau.envir.ee/.../OlmejtmeteringlussevttEestijaEuroopaLiit.csv` | Olmejäätmete ringlussevõtu määra küsitud aasta tüübikindel Eesti/EL väärtus; nummerdatud viide avab täpse CSV-väljundi ja eraldi tegevuslink portaali näitajalehe |
| `ilmateenistus.ee/ilma_andmed/xml/observations.php` | Kuni 15 minuti vanune jaama-, aja-, näitaja- ja ühikupõhine ilmavaatlus toetatud Eesti linnadele |
| `ilmateenistus.ee/ilma_andmed/xml/forecast.php` | Nelja järjestikuse kuupäevaga Eesti prognoos; automaatvastus kasutab ainult Eesti ajavööndi homset üldprognoosi ega omista seda linnale |
| `keskkonnaandmed.envir.ee/f_hydroseire` | Täpse kureeritud jaama ning `WL avg`, `WT avg` või `Äravool avg` seeria viimati avaldatud tunni keskmine; `Accept-Profile: apijahiala`, andmeaeg kuni 36 tundi vana ja alati eraldi reaalaja veepäringust; jaama graafiku null, põhjalähedane temperatuuriandur ja operatiivse toorandme staatus on vastuses sõnaselgelt eristatud |
| `keskkonnaandmed.envir.ee/f_kliima_paev` | Ühe 25 kureeritud jaama täpne kood, `DTA08` element ja üks minevikukuupäev; `Accept-Profile: apijahiala`, üks sama identiteediga rida, °C, allika avaldamisajatempel ning kuni 13 tunni vanune operatiivne allalaadimine |
| `keskkonnaandmed.envir.ee/f_rahvalad` | Ühe kuuest kureeritud Natura loodusala täpne nimefilter ja fikseeritud kümne välja projektsioon; üks kehtiv sama EL-i/KKR-koodiga rida, registri muutmisaeg ja kolm pindalavälja |
| `andmed.stat.ee/.../KK048.PX` | Fikseeritud JSON POST: 2024, kogu Eesti, kõik tegevusalad ja vesi kokku; üks range JSON-stat2 väärtus tuhandetes m³, CC BY-SA 4.0 ning stale/redirect/sisutüübivea korral arvvastus puudub |
| `andmed.stat.ee/.../KK25.PX` | Fikseeritud JSON POST: 2024, kogu Eesti ja bioloogiline hapnikutarve (`BHT7`); üks range JSON-stat2 väärtus tonnides, CC BY-SA 4.0 ning stale/redirect/sisutüübi-, dimensiooni- või status-vea korral arvvastus puudub |
| `andmed.stat.ee/.../KK068.PX` | Fikseeritud JSON POST: 2024, ohtlikud jäätmed kokku ja tegevusalad kokku; üks range JSON-stat2 väärtus tonnides kuivkaalus, CC BY-SA 4.0 ning stale/redirect/sisutüübi-, dimensiooni- või status-vea korral arvvastus puudub |
| `andmed.stat.ee/.../KK610.PX` | Serveriga seotud JSON POST: üks sõnaselge aasta 2002–2024, jäätmed kokku ja näitaja „taaskasutamine”; üks range JSON-stat2 väärtus tonnides, CC BY-SA 4.0 ning stale/redirect/sisutüübi-, dimensiooni- või status-vea korral arvvastus puudub |
| `andmed.stat.ee/.../KK51.PX` | Mitme aasta või ühe väärtuse metsaküsimuse korral seotud JSON POST: üks SMI metsavaru näitaja (Näitaja) ja küsitud aastad; üks range JSON-stat2 rida tabeli enda ühikus, CC BY-SA 4.0 ning stale/redirect/sisutüübi-, dimensiooni- või status-vea korral arvvastust ega diagrammi ei näidata |
| `andmed.stat.ee/.../KK07.PX` | Metsa osakaalu küsimus: maismaa jagunemine maakasutuse järgi viimasel aastal, sektordiagramm |
| `andmed.stat.ee/.../MM03.PX` | Mitme aasta metsaraie küsimuse korral seotud JSON POST: üks raie liik (Raie liik) ning raiepindala või raiemaht koos suhtelise veaga (Näitaja) küsitud aastate kohta; üks range JSON-stat2 rida koos veaga, CC BY-SA 4.0 ning stale/redirect/sisutüübi-, dimensiooni- või status-vea korral arvvastust ega diagrammi ei näidata |
| Keskkonnaportaali ja teiste ametiasutuste HTTPS-lehed/PDF-id | Vastuse kontrollitavad algallikad |

Keskkonnaportaali Drupali otsa ei käsitleta versioonitud lepingulise API-na. Päringud on ajapiiranguga, vastusemaht on piiratud, tulemused puhverdatakse ning tõrke korral kasutatakse stale-if-error väärtust.

### Eraldatud veebirakendus

`terrapoint.ee` töötab ainult täisrakenduse iframe'ina. See ei ole riigi avaandmeteenus ega üldotsingu andmeallikas.

### Kontrollitud andmeteenused ja järgmised tüübikindlad adapterid

Uuringu käigus kontrollitud ametlikud algallikad on lisatud runtime-kataloogi. Tüübikindlad adapterid katavad olmejäätmete ühe lõppenud kalendriaasta mõõdetud ringlussevõtu määra, Eurostati metsa juurdekasvu/eemaldamise rea, Ilmateenistuse jooksvad jaamavaatlused, Eesti nelja ööpäeva prognoosi, kahe kureeritud hüdromeetriajaama viimati avaldatud tunni keskmised, ühe 25 kureeritud jaama ühe päeva valideeritud `DTA08` kliimanäidu, EELISe Emajõe avaliku vooluveekogu kirje, kuue nimega Natura loodusala täpsed kehtivad kirjed ning Statistikaameti KK048 veevõtu, KK25 BHT7 ja KK068 ohtlike jäätmete Eesti 2024. aasta koondlahtrid ja KK610 kogu jäätmete taaskasutamise lahtri ühel sõnaselgel aastal 2002–2024 ning KK51 metsavaru ja MM03 metsaraie aastaread mitme aasta metsaküsimustele. Olmejäätmete ringlussevõtu määra mitme aasta, lühendatud aastavahemiku ja suhtelise ajaperioodi võrdlus loobub, kuni kõik perioodid siduv eraldi võrdlusadapter on olemas; KK610 tõendab ainult tonnides taaskasutatud kogu jäätmete kogust, mitte ringlussevõtu määra ega trendi. Keskkonnaportaali ülevaade tõendab eraldi jäätmete raamdirektiivi sihttasemeid — vähemalt 55% massi järgi 2025. aastaks ja vähemalt 60% massi järgi 2030. aastaks — kuid seda kasutatakse otsese tõendina ainult sihttaseme päringus, mitte Eesti mõõdetud tulemuse ega eesmärgi saavutamise küsimuses. Muud reaalaja õhu-, vee- ja registrivaated on turvalised suunamisallikad, kuni järgmised teenused saavad enne automaatset vastust skeemi-, ühiku-, aja- ja eval-kontrolliga adapteri:

- muud KAUR PostgREST `https://keskkonnaandmed.envir.ee/` kliima- ja seireelemendid, jaamad ning perioodid;
- muud kui kuue kureeritud Natura loodusala EELISe avalikud JSON-jaotused ning KAUR GeoServeri WFS kaitse-, Natura-, vääriselupaiga ja Metsaregistri andmetele;
- Maa- ja Ruumiameti AKS WFS aadressi- ja katastriotsingule;
- Statistikaameti PXWeb tabel MM04 (raiedokumentide statistika); MM03 SMI hinnang on eraldi adapteriga aktiivne ja neid ei tohi kokku segada;
- Riigi Teataja kuupäevastatud API õiguslikele küsimustele. Jooksvalt loetakse metsaseadus, metsa majandamise eeskiri ja looduskaitseseadus (tänane kehtiv redaktsioon).

Ruumipäringu kolm kohustuslikku olekut on `leitud`, `eduka päringu tulemusel ei leitud` ja `allikas ei vastanud`. Timeout või 504 ei tohi kunagi muutuda väiteks, et piirangut või metsa ei ole.

## Terrapointi integratsioon

Avaleht manustab `https://terrapoint.ee/` tervikuna. Praktikaportaali CSP lubab frame'ida ainult Terrapointi ning Terrapoint lubab oma `frame-ancestors` loendis praktikadomeeni.

Terrapointi desktop-autofookus on top-level aknaga piiratud: iseseisval lehel võib otsing saada fookuse, iframe'is mitte. Vana `/embed/terrapoint` ja piiratud proxy-route'id on alles ainult tagasiühilduvuseks ning üldotsing neid ei kutsu.

Täisrakenduse iframe kasutab täpset `sandbox="allow-forms allow-same-origin allow-scripts"` profiili; OpenStreetMapi kinnistukaart kasutab ainult `allow-same-origin allow-scripts`. Kumbki ei saa popup'i ega ülemise akna navigatsiooni õigust. Turvapiiri täiendavad brauseri cross-origin same-origin policy, hosti kitsas CSP `frame-src https://terrapoint.ee`, range referrer policy ning kaamera, mikrofoni ja geolokatsiooni keelav `Permissions-Policy`. Praktikaserveri kaks vana proxy-route'i aktsepteerivad ainult fikseeritud Terrapointi upstream'i: aadress on pikkuspiiratud ja katastritunnus peab vastama täpsele formaadile; kasutaja ei saa anda serverile suvalist fetch-URL-i. Üldotsingu ja mudeli kooditee neid route'e ei kutsu.

## Kohalik käivitamine

Nõuded: Node.js 24 ja npm.

```bash
npm install
npm run build
PORT=4174 PROXY_MODE=direct PUBLIC_ORIGIN=http://127.0.0.1:4174 LLM_ENABLED=false SEARCH_CACHE_ENABLED=false npm start
```

Täiskeskkond Docker Compose'iga:

```bash
cp .env.example .env
# genereeri .env faili eraldi POSTGRES_PASSWORD ja vähemalt 32-baidine SEARCH_HASH_SECRET;
# soovi korral lisa serveripoolne LLM-võti
docker compose up --build
npm run sync:corpus -- --hydrate-limit=1000 --seed-queries=mets
```

Vaikimisi käivituvad veebirakendus ja PostgreSQL. Eksperimentaalse Qdranti konteineri saab eraldi käivitada käsuga `docker compose --profile experimental-vector up`, kuid rakenduse praegune otsing seda ei kasuta.

## Coolify seadistus

- build pack: **Dockerfile**;
- sisemine port: `3000`;
- Coolify konteineri readiness health check: `/api/health/container-readiness` iga sekundi järel, timeout 2 s ja kolm järjestikust ebaõnnestumist; avalik minimaalne olek jääb `/api/health`. Kolme katse aken väldib ühe lühikese event-loop'i viivituse tõttu ainsa terve backendi eemaldamist, kuid viiesekundiline shutdown-drain jätab rolling deploy'l endiselt aega vana konteiner enne sulgemist marsruudist eemaldada;
- domeen: `https://praktika.arle.top`;
- `PUBLIC_ORIGIN=https://praktika.arle.top`;
- `PROXY_MODE=trusted`; tootmises ei käivitu server määramata režiimi või täpse `PUBLIC_ORIGIN`-ita ning `trusted` režiim nõuab lisaks täpset proxy-ahelat;
- `TRUSTED_PROXY_CIDRS` sisaldab täpselt tegeliku Traefiku ja päriselt ahelas oleva edge-proxy CIDR-e; `trusted` režiim tühja loendiga ja kõiki võrke usaldav `0.0.0.0/0` või `::/0` keelatakse;
- `IPV6_CLIENT_PREFIX_BITS=64` koondab ühe IPv6 võrgu privacy-aadressid samaks rate-limit-, admission- ja LLM-kvoodi identiteediks; kui edge annab kliendile /56 või /48 delegatsiooni, tuleb väärtus vastavaks seada, `/128` jätab aadressid eraldi;
- avaliku transpordi vaikelaed `MAX_HTTP_CONNECTIONS=256`, `MAX_ACTIVE_PUBLIC_RESPONSES=224`, `MAX_ACTIVE_GENERAL_RESPONSES=192`, kliendipõhised aktiivvastuse laed 16/12 ning `PUBLIC_RESPONSE_IDLE_TIMEOUT_MS` ja `PUBLIC_RESPONSE_ABSOLUTE_TIMEOUT_MS`; absoluutne lagi peab katma loendi akna, vastuse akna ja lõppvastuse reservi, muidu server ei käivitu. Näidisväärtused on failis `.env.example`, mitte siin dokumendis;
- projektile eraldatud `DATABASE_URL`;
- serverisaladus `LLM_API_KEY`: ainult autenditud Codex gateway bearer; OpenAI Codex OAuth jääb hosti OMP auth brokerisse ja gateway'sse;
- `LLM_MODEL` määrab põhimudeli ja `LLM_MODEL_FALLBACKS` komaga eraldatud varumudelid. Viimati kontrollitud tootmisseadistuses oli põhimudel `openai-codex/gpt-6.2-astra` ja esimene varumudel Luna. `LLM_ORCHESTRATION=direct`, `LLM_BASE_URL=https://terrapoint.arle.top/v1` ja `LLM_REASONING_EFFORT=low`; transport kasutab Responses API-t. Teenusepakkuja tagasilükkamine võib käivitada varumudeli, parandatav valideerimisviga aga eraldi paranduskatse. Eelarve ammendumine ega ajalõpp varumudelit ei käivita. `LLM_TIMEOUT_MS` piirab ühte teenusepakkuja kutset, vastuse etappi piirab `ANSWER_DEADLINE_MS`;
- `LLM_ENABLED=true|false`, `SEARCH_CACHE_ENABLED=true|false`, anonüümse püsistuse laed `SEARCH_CACHE_MAX_ROWS=5000` ja `SEARCH_RUN_MAX_ROWS=50000`, piiratud hoolduspartii `SEARCH_RETENTION_BATCH_SIZE=250`, protsessisisene (mitte replikate ülene) libiseva akna mudelieelarve `LLM_BUDGET_WINDOW_MS`, `LLM_ROLLING_REQUEST_BUDGET` ja `LLM_ROLLING_TOKEN_BUDGET` ning sama akna kliendipõhine õiglane osa `LLM_CLIENT_REQUEST_BUDGET`/`LLM_CLIENT_TOKEN_BUDGET`;
- vähemalt 32 juhusliku baidiga kanoonilises Base64/Base64URL vormis sõltumatu runtime-saladus `SEARCH_HASH_SECRET` (nt `openssl rand -base64 48`); püsiva andmebaasi korral keeldub server puuduva, madala mitmekesisusega või andmebaasiparooliga kattuva võtmega käivitumast;
- `CORPUS_SYNC_ON_START=true`, `CORPUS_SYNC_INTERVAL_HOURS=24`, `CORPUS_SEED_QUERIES=mets` ja progressiivse täistekstipartii `CORPUS_STARTUP_HYDRATE_LIMIT=200`.

Coolify tokenit, SSH privaatvõtit ega mudelivõtit ei tohi panna reposse, brauserikoodi, dokumentatsiooni või logidesse. Deploy-võti peab olema projektipõhine ja minimaalse õigusega.

Coolify API-token ja GitHubi SSH deploy-võti on ainult haldus- ja juurutusvahendid. Veebikonteiner ei loe kumbagi runtime'is; otsing kasutab eraldi gateway runtime-saladust `LLM_API_KEY`. OpenAI Codex OAuth-i ei kopeerita veebikonteinerisse. Seetõttu ei muuda haldusvõtmete rotatsioon sama image'i otsingu-, allika- ega AI-käitumist, kuid pärast rotatsiooni tuleb kinnitada, et Coolify saab endiselt repot lugeda ja juurutada. Täpne runtime'i ja redeploy kord asub [IT-halduri juhendis](docs/IT-HOOLDUS.md#codex-gateway-ja-coolify-runtime).

Avaliku timeout-ahela kontroll 04.11.2026 ja ajamudeli täpsustus 11.11.2026: otsingul on kaks eraldi kella. Tulemuste loendi aken algab päringust ja seda juhib `SEARCH_DEADLINE_MS`; vastuse aken algab alles loendi avaldamisel ja seda juhib `ANSWER_DEADLINE_MS`. Ühekordne `JSON`-liides piirab loendit lisaks väärtusega `JSON_SEARCH_DEADLINE_CEILING_MS`. `PUBLIC_RESPONSE_ABSOLUTE_TIMEOUT_MS` peab katma loendi akna, vastuse akna ja lõppvastuse reservi ning `PUBLIC_RESPONSE_IDLE_TIMEOUT_MS` peab ületama ühekordse otsingu loendi lage; vastasel korral server ei käivitu. Varasem kirjeldus ühest 60/50 sekundi piirist oli aegunud; tõendatud vastus jäi kunagi lühikese mudelikõne tõttu vahele, mistõttu eelarve on nüüd heldem ja mõõdetud eraldi akendega. Fault-injection'i automaattest tõendab, et lõppematu operatsioon katkestatakse ning asendatakse deterministliku vastusega. Jooksva Coolify proxy Traefik 3.6.9 konfiguratsioon ei määra `responseHeaderTimeout` ega response `writeTimeout` väärtust üle; binaari tegelikud vaikeväärtused olid mõlemal `0`, mille Traefik ise kirjeldab kui timeout'i puudumist. Domeeni ees oleva Cloudflare'i [ametlik 524 dokumentatsioon](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/) määrab vaikimisi Proxy Read Timeout'iks 125 sekundit. Brauseri töötransport ei hoia enam üht pikka vastust lahti, seega AI vastus saab kesta kuni töö 285 sekundi tähtajani ilma, et edge selle katkestaks; [HTTP/2 to Origin](https://developers.cloudflare.com/speed/optimization/protocol/http2-to-origin/) kordab samuti, et üle 125 sekundi kestvad päringud, sealhulgas voogedastus, vajavad selle piiri tõstmist, mis on vajalik ühilduvatele voogedastusliidestele. Rakenduse enda absoluutne lagi (`PUBLIC_RESPONSE_ABSOLUTE_TIMEOUT_MS`, näidisseadistuses 300 000 ms) on edge'i vaikimisi piirist suurem, seega voo- ja JSON-ühilduvusradade puhul tuleb enne ametlikku kasutuselevõttu kas edge'i piir tõsta (Enterprise, kuni 6000 s) või alamdomeen jätta puhverserverita, või nende radade eelarved edge'i piiri alla seada. See dokument ei tõenda, millist piiri see keskkond tegelikult rakendab, ega seda, et töötransport on tootmises päris brauseriga läbi proovitud.

## Turve ja privaatsus

- Otsingul ja Terrapointi tagasiühilduvusmarsruutidel on üldisest API-st rangem kliendi ja fikseeritud operatsiooni põhine piirang; ressursi tee ega katastritunnus ei loo uut kvooti. Edastatud kliendiaadressi kasutatakse ainult siis, kui paremalt vasakule kontrollitav proxy-ahel kuulub `TRUSTED_PROXY_CIDRS` loendisse. Täielik valideeritud aadress ja abuse-control identiteet on eraldi: IPv4 jääb aadressipõhiseks, IPv6 nullitakse `IPV6_CLIENT_PREFIX_BITS` järel ning sama võti juhib rate-limit'it, admission'it ja kliendi LLM-kvooti. `PROXY_MODE=direct` kasutab vahetut socket'it, kuid tootmine nõuab eksplitsiitset režiimi ja fikseeritud brauseri `PUBLIC_ORIGIN`-it; `trusted` nõuab lisaks mittetühja täpset ahelat. Host-päisest ei tuletata lubatud päritolu.
- Päringu pikkus, URL-id, allikate hostid, response size ja redirect'id valideeritakse serveris. Kõik suured upstream-vastused läbivad enne JSON-i või teksti parsimist voogedastava baitpiiri; Terrapointi ja ametlike integratsioonide protsessivahemäludel on lisaks ühine bait-eelarve.
- Autocomplete'il on eraldi kliendikvoot, kahe töökoha, kliendi aktiivpiiri ja kliendipõhise ringmeetodil piiratud järjekorraga upstream-värav, sama päringu koondamine ning viimase katkestanud kliendi järel tühistatav fetch. Portaali tõrke korral kuvatakse ainult päringu juurtega täielikult kattuvaid, läbi vaadatud metsa- või struktureeritud keskkonnaandmete näiteküsimusi; semantiline kõrvalvaste ei täida nimekirja teise valdkonna soovitustega. Korpuse avalik statistikarada kasutab eraldi 20 päringu/minuti kvooti, kliendipõhist HTTP-admission'it ja 60-sekundilist koondatud snapshot'i. Tegeliku andmebaasitöö jaoks on teine kahe töökoha piir: selle lease vabastatakse alles loader'i tegelikul lõppemisel, ka siis, kui HTTP-klient on juba lahkunud või draiver eirab katkestust. Nii ei saa katkestatud päringud PostgreSQL-i ühenduste reservi nähtamatult monopoliseerida.
- Päringuaegne ametlike URL-ide püsindekseerimine läbib ühe kirjutajaga, 500 URL-i ja 50-kirjelise partii ülempiiriga protsessiülest järjekorda. Sama kanoniseeritud URL koondatakse, õnnestunud kirjutus summutatakse 15 minutiks, sulgemine tühistab aktiivse transaktsiooni ning `official-live-search` kirje peidetakse vaikimisi 7 ja kustutatakse 14 päeva järel, kui seda uuesti ei avastata.
- Edukalt loetud leht jõuab taustakorje värskendusjärjekorda kuue päeva järel, enne seitsmepäevase tõendusakna lõppu. Ebaõnnestunud värskendus saab pärast seitsmepäevast ooteaega tagasi järjekorda; tegelik aeg sõltub partii läbilaskevõimest. Salvestatud vana tekst jääb suunavaks allikaks kuni uue eduka lugemiseni; tõendusõigust ei taastata ainult metaandmeid muutes. Taustapäring vajab PostgreSQL 16 või uuemat versiooni.
- Taustakorje täidab esmalt tühja sisuga read, seejärel parandab olemasoleva sisu puuduvat allikapoliitika tunnistust ja alles seejärel värskendab regulaarseid tekste. Enne 25.11.2026 võisid vanad uuesti loetavad sisurid tühja sitemap-ridu ära võtta. Kontrollis 24.11.2026 jäi 846 puuduva sisu arv 300 edukka hüdratsiooni järel samaks, sest valik eelistas juba sisuga ridu. Uus järjekord hoiab katvuse vaese kõige ees.
- Töötransport ei salvesta töövõtit ega päringut: `job_key` hoitakse ainult SHA-256 räsina ja vale võti vastab sama 404-ga nagu tundmatu töö, seega identifikaatori arvamine ei anna tööle ligipääsu. Register on protsessi mälus (kuni 40 jooksvat tööd, 10 ühe kliendi kohta (5 jooksvat ja 5 ootel), 2000 kirjet, 2 MB sündmusi töö kohta ja 16 MB kokku) ning kaob taaskäivitusel või juurutusel. Sündmuste sisu kärbitakse 60 sekundi järel ja kirje identiteet püsib vähemalt 600 sekundit, kauem ainult aktiivse koristuse ajal; see pikem püsimine ei ole veel tootmises tõendatud. Kõva tähtaeg 285 sekundit lõpetab jooksu, kuid takerdunud koristus hoiab oma kohta edasi kuni tegeliku lõpetamiseni või protsessi lõpuni, seega tähtaeg ei vabasta ressurssi kohe. Küsitlus ja tühistamine on eraldi 120 päringu minutikvoodi all ega võta genereerimiskohta. Tundmatu, kuid korrektselt vormistatud identifikaatori tühistamine paigaldab tombstone'i ja vastab 200, kui reserveeritud koht on olemas, muidu 429; tundmatute tühistuste reserv on 200 kokku ja 2 ühe kliendi kohta. See ei ole jaotatud püsivus: kontrollitud tootmistopoloogias 11.11.2026 oli üks terve konteiner ja üks rakenduse põhiprotsess; mitme replika korral on vajalik seansipüsivus.
- Kui töö loomise kinnitus jäi saamata, ei väida klient, et käivitunud töö kadus. Vastuvõetud töö kadumisest teatatakse alles siis, kui tööde register seda enam ei leia. Vaheserveri 404 ei ole registri kinnitus.
- Avalik `/api/corpus` näitab eraldi salvestatud tekstide arvu `hydrated`, viimase seitsme päeva edukalt loetud ametlike lehtede arvu `freshOfficialPages`, noindex tõttu välistatud kirjete arvu `robotsExcluded` ja viimase sünkroonimise vigade arvu `lastSync.errorCount`. Värskuse loendur ei kinnita iga lehe sobivust konkreetse vastuse tõendiks.
- Gateway bearer seotakse enne selle lugemist täpselt `https://terrapoint.arle.top/v1` HTTPS-alusega; mandaati, porti, päringuparameetrit, fragmenti või teist alust sisaldav URL peatab käivituse. Responses marsruut on `/v1/responses`. Terrapointi ja live-grounding auditi väljuvad päringud kontrollivad iga ümbersuunamist, tegelikku DNS/IP-aadressi ja voogedastatud baitide ülempiiri.
- Avalik `/api/health` on minimaalne ega paljasta teenuseid või pakkujaid.
- LLM-võti ei jõua brauserisse; mudel saab ainult avaliku küsimuse ja valitud avalikud tõendid.
- Seadistatud mudel töötleb OpenAI teenuses autenditud Codex gateway kaudu piiratud küsimust ja avalikke tõendeid; teenusepakkuja tagasilükkamisel võib sama sisend jõuda seadistatud varumudelini. Mudel ega valikulised Agents SDK agendid ei näe rohkem kui küsimust, kuni kümne järjestatud avaliku allika päringupõhiselt valitud väljavõtteid (kokku kuni 36 000 märki), väljundskeemi ja jätkuvoorus kuni 1 400 märki varasemate küsimuste konteksti; kasutaja IP-d, küpsiseid, brauseri mandaate, serverisaladusi, andmebaasilogi ega kogu korpust sinna ei lisata. Kõigil mudelikõnedel on `store: false` ja SDK tracing on keelatud. Need seaded ei tõenda OpenAI ega gateway säilitus- või treeningutingimusi; kehtiva konto ning gateway tingimused tuleb eraldi kinnitada. Gateway ei anna mudelile Terrapointi andmeid. Täpne tehniline andmepiir on failis [PRIVAATSUS.md](PRIVAATSUS.md).
- Kõigi klientide ühises libiseva akna eelarves reserveeritakse iga tegeliku mudelikõne piiratud JSON-sisendile tokenizerist sõltumatu ülempiirina üks token iga UTF-8 baidi kohta, lisaks fikseeritud vastusehinnang ja protokollivaru, enne võrku saatmist. Pärast vastust asendub reservatsioon teenusepakkuja sisend- ja väljundtokenite kogusummaga; dispatch'i järel teadmata kasutusega katkestus debiteerib täisreservi. Agents SDK transport ei järgi redirecte, ei tee peidetud retry'sid ja katkestab üle 1 MB vastuse. Ainult enne dispatch'i peatatud jooks ei kuluta eelarvet. Ammendunud reserv ei katkesta otsingut: uus tasuline kõne jäetakse tegemata ja kasutajale jääb sama jooksva tõendi deterministlik viidatud vastus.
- Ametlikud live-otsingud näevad serveri päringut ja väljuvat IP-d. Terrapointi iframe on brauseri otseühendus: sinna sisestatud andmed lähevad Terrapointile, kuid praktikaportaali üldotsingu päringuid Terrapointile ei saadeta.
- Otsingulogi ei säilita kasutaja toorpäringut. Logi ja cache kasutavad võtmega HMAC-SHA-256 sõrmejälge ning uutes tabelites ei ole päringuteksti veergu. Vahemälu `privacy-safe-v7` lubatud väljade skeem ei salvesta `query` välja, päringust tehtud pealkirja ega mudeli loodud vastuseproosat; ühisesse PostgreSQL-i cache'i sobib ainult deterministliku serveritee kontrollitud mall koos ametlike allikate avalike väljade ning rangelt piiratud tõendipoliitika ja värskuse metaandmetega. `published`, `updated`, `dataYear`, `dataAsOf` ja locator säilivad sama allikaseisu juures; tundmatu kontrolliaeg jääb `null`. Need sisemised väljad valideeritakse cache-hit'il uuesti ega kuulu avaliku vastuse lubatud väljade hulka. Täieliku päringu või mistahes vähemalt kolmetähelise sisulise päringutokeni otse, käändevormis või korduvalt URL-, HTML- või kaldkriipsuga kodeeritult säilimine jätab kogu vastuse salvestamata. Tundlikku identifikaatorit (e-post, telefon, isikukood, UUID, katastritunnus või pikk unikaalne täht-numbriline tunnus) sisaldav päring ei ole üldse vastusecache'i jaoks kõlblik. Dekodeerimine peab piiratud töömahu sees jõudma fikspunktini, vastasel korral jäetakse cache-kirjutus ära. Skeemi käivitumigratsioon nullib valikulise cache'i ühe `TRUNCATE`-operatsiooniga, kui leiab vana päringuteksti veeru või ühildumatu vastuseümbrise, ning eemaldab mõlemast otsingutabelist vana tekstiveeru enne valmisolekut; tavapärane aegumise ja mahupiiri hooldus jääb kuni 250 rea kaupa piiratuks. Cache'i 5000 ja tehnilise run-logi 50 000 rea vaikepiir jõustatakse ühe andmebaasiülese mittekohustusliku advisory-lock'i sees: iga uus rida teeb enne insert'i ruumi, mitme partii vana võlg ei saa uue anonüümse päringu tõttu kasvada ning lock'i hõive jätab vabatahtliku püsistuse vahele. UI saadab otsingu ja soovitused JSON POST-kehas: toorpäring ei lähe aadressiribale, lehe pealkirja ega püsivasse brauserisalvestusse; back/forward hoiab ainult läbipaistmatut protsessimälu ID-d.
- Metsaomaniku küsimus oma metsa kohta („kas ma tohin oma metsas puid langetada“, „kuidas me saame oma kinnistul raiuda“) ei ole eraisiku andmete päring. Privaatsusklassifikaator (`containsPrivatePersonLookup`) eemaldab ainult esimese isiku alguse (`OWN_FOREST_FIRST_PERSON_OPENING_PATTERN`: küsisõna + ma/me + modaalverb + „oma“ enne metsa-, kinnistu- või maasõna) ja klassifitseerib ülejäänud teksti uuesti. Algus eemaldatakse ainult siis, kui päringus pole numbrit ega suurtähte peale esimese märgi, nii et nimi, telefon või katastritunnus jääb blokeerituks.
- Päringu kanoniseerimine (`canonicalizePublicSearchQuery`) parandab ühe tähe kirjavea suletud sõnaloendis (`REVIEWED_QUERY_TYPO_WORDS`: „palju“, „metsa“, „pindala“ jms). Parandatakse ainult väiketähelist, vähemalt 5-tähelist sõna, mis ei ole loendis, ei alga loendi sõnaga (käändevorm) ja on täpselt ühe muudatuse kaugusel täpselt ühest loendi sõnast. Nimesid ja suurtähega sõnu ei muudeta. Käände- ja pöördevorm ei ole kirjaviga: loendi sõnade kõik vormid (14 käänet ainsuses ja mitmuses, rööpvormid nagu „metsi“/„metsasid“, tegusõna „raiuma“ pöörded, ajad, kõneviisid, umbisikuline tegumood, infinitiivid ja kesksõnad) on failis `server/query-word-forms.mjs`. Need on genereeritud Filosofti/Vabamorfi sünteesijaga (https://www.filosoft.ee/gene_et/) ja neid ei muudeta kunagi. Erinevust ainult viimases tähes ei parandata, sest eesti keeles muudavad käände- ja pöördelõpud sõna lõppu („levinud“ ei ole „levinum“). Uue sõna lisamisel genereeri selle vormid sama sünteesijaga; test `every case and verb form of a listed word is left as written` kontrollib kõiki vorme.
- Degradeerunud portaali- või ruumivastust ei salvestata tunniajase kvaliteetvastusena, et järgmine päring saaks taastunud allikaid uuesti proovida.
- PostgreSQL-i transaktsioon kasutab ühte reserveeritud klienti ning SQL on parameeterdatud.
- Iga seadistatud PostgreSQL nõuab eksplitsiitset `DATABASE_SSL_MODE` väärtust. Plaintext `disable` on lubatud ainult Compose'i täpsele `postgres` hostile, loopback'ile või `DATABASE_PLAINTEXT_HOSTS` loendis eksplitsiitselt nimetatud sama keskkonna privaathostile; loend ei luba skeemi, porti ega wildcard'i. Iga muu host keeldub sellega käivitumast ja vajab serdi ning hostinime kontrolliga `verify-full` režiimi.
- Coolify runtime kasutab eraldi kasutajat `practice_user` ja andmebaasi `keskkonnaportaal_practice`; kontrollhetkel olid PostgreSQL-i `log_statement=none` ja `log_min_duration_statement=-1`, seega päringutekste serveri SQL-logisse ei kirjutatud.
- Päringusnapshot'i saab kirjutada ainult `configured-seed` päritoluga; avalik kasutajapäring ei kutsu snapshot'i kirjutusrada.
- Veebiimage töötab mitte-root `node` kasutajana. Node'i build/runtime, PostgreSQL-i ja valikulise Qdranti image'id kasutavad tagi kõrval ametlikust registrist kontrollitud immutable multiarch-digestit. Compose lisab read-only failisüsteemi, `no-new-privileges` režiimi, piiratud `/tmp` tmpfs-i ja logirotatsiooni. Coolify Dockerfile-runtime kasutab `--cap-drop=ALL --init`; Coolify ei rakenda selles build pack'is `--read-only` valikut, kuid `/app` on root-omandis ja `node` kasutajale kirjutuskaitstud. Ajutised kirjutused jäävad `/tmp` alla.
- Rakendus ei renderda mudeli või allikate toorest HTML-i.

## Testid ja väljalaskekontroll

Relevantsusandmestike masinloetav provenance, eraldi päringu- ja qrel-hashid, mõõdikute definitsioonid ning ausad piirangud asuvad failis [`evaluation/relevance_evaluation_manifest_v1.json`](./evaluation/relevance_evaluation_manifest_v1.json). Testisviit arvutab hashid uuesti, kontrollib väravaid ja ebaõnnestub vaikse andmestikumuudatuse korral.

```bash
npm test
npm run build
npm run test:sites
docker compose config
npm run eval:holdout
npm run eval:blind
npm run eval:live -- --base-url=https://praktika.arle.top
npm run audit:filters -- --base-url=https://praktika.arle.top
npm run audit:followups -- --base-url=https://praktika.arle.top
npm run audit:grounding -- --base-url=https://praktika.arle.top
npm run audit:load -- --base-url=https://praktika.arle.top
npm run audit:load-results -- --base-url=https://praktika.arle.top
```

`audit:load-results` kontrollib eraldi tulemuste endpoint'i jagatud koormuspiiri ja
portaalilehe kättesaadavust. Avalikus Cloudflare'i ees olevas tootmises on 20 samaaegse
päringu täpne 8/12 jaotus ainult vaatlusnäitaja: edge võib päringud origin'ini ajastada
mitmes laines, kuid iga vastus peab olema kas valmis tulemuste `200` või kontrollitud
capacity-`429` koos `Retry-After: 2` päisega. Otsese origin'i kontrollis saab lisada
`--strict-capacity=true`; siis peab `SEARCH_MAX_CONCURRENCY=8` korral jaotus olema täpselt
8 valmis tulemust ja 12 capacity-vastust.

Koormuspuhangu järel tehtav 21. päring on teadlikult **rate-limit'i proov**, mitte aktiivse
otsingukonkurentsi mõõtmine: see peab saama `429` ja `Retry-After: 60`. Audit teeb puhangu
ajal ning vaikimisi veel 10 sekundi järel cache-busted `GET /` ja `GET /api/health` proove;
kumbki ei tohi anda 5xx ega ületada 2,5 sekundit. Aega saab lokaalses kiirtestis muuta
valikuga `--availability-tail-ms=0`. Timeout, 5xx, vale tulemuseendpoint'i vastuseklass või
rate-limit'i päise puudumine ebaõnnestab auditi.

Automaattestid kontrollivad muu hulgas:

- 16 allikaga regressioonikorpuse, 21 dokumendi, 18 FAQ teema ja 12 väärarusaama sisemise tervikluse;
- eraldiseisva tulemuste lehitsemise, korpuse parserid ja ametlike URL-aliaste deduplikatsiooni;
- fraasi- ja lõigukattega relevantsusjärjestuse, tegeliku avaldamisaja, tulevikukuupäeva karistuse ning allika-, tüübi- ja aastafiltrite jõustamise;
- runtime-kataloogi, 59 päringuga külmutatud routing-komplekti, 40 päringuga holdout'i, 10 päringuga lukustatud post-fix regressioonikomplekti, 18 päringuga avatud adversariaalse eval'i ning 147 päringuga 11 valdkonna arendusmaatriksi; viimane ei ole liikluslogidest tuletatud populaarsusmõõtmine ega sõltumatu holdout;
- 40 päringuga holdout'i P@1, MRR, nDCG@5 ja Recall@5 väravad ning sama komplekti URL-põhise live-kontrolli; andmevaliku tõenduspiir ja ühe binaarse qrel'i piirang on masinloetavas eval-manifestis;
- 24/24 teenusepäringu õige esimese allika nii deterministlikus järjestajas kui ka külma PostgreSQL-i vahemäluga päris HTTP-voos;
- külmutatud v2 hindamiskomplekti 30/30 vastatava päringu õiget intent-vastust ja Recall@3 väärtust 100%;
- `mets` päris sünteesi, täpset FAQ vastust ja turvalist abstention'it;
- raiemahu/netojuurdekasvu operaatorit, dünaamilist viie aasta akent, dense JSON-stat nullväärtusi, täpseid aastaid, kvaliteedilippe, ühikut „m³ koorega” ja bruto-/netomõiste lahusust;
- progressiivse `results → draft? → answer` protokolli fragmenteeritud pakette, suuruspiiri, terminalset lõppvastust ja katkenud voo turvalist säilitamist;
- mudelivastuse viidete, arvude, ühikute, väitekatvuse, polaarsuse ja tervikliku lauselõpu kontrolli;
- jooksva sisevee, merevee, jääolude ja suplusvee alamliigi õiget reaalaja-suunamist ning vana mõõtmise hetkeväärtusena esitamise keeldu;
- „kas Eestis saab mets otsa” intenti, Majakivi matkalause välistamist ning mitme näitajaga ametliku metsavastuse viiteid;
- arvuliste ja võrdlevate väidete täpset tõendilauset, sealhulgas üksuse, aasta-väärtuse paari, mõõtühiku ja võrdluse osapoolte vahetamise keeldu;
- progressiivse voo ja JSON-liidese seadistatud vastusepiiri kontrollitud fallback'i ning vahemälu toorpäringu eemaldamist;
- kõigi otsinguteede ühist kaheksa töökoha piiri; listing-endpoint annab ülekoormusel kontrollitud `429` capacity-vastuse ega alusta piiramatut retrieval'it;
- deadline'i järel katastri-cache'i ja PostgreSQL-i tehingu rollback'i ning vana otsingu/autocomplete'i hilise vastuse blokeerimist;
- võtmega HMAC-sõrmejälge, vana liht-räsi migratsiooni ja allikate liikmelisuse, järjekorra või sisu muutumisel cache'i invalidatsiooni;
- kolme järjestikuse jätkuküsimuse filtri-, allika- ja viitelepingu püsimist;
- Terrapointi ning infrastruktuurijargooni puudumist üldotsingu payload'ist ja UI-st;
- kuni viit sisulist autocomplete-soovitust;
- tühja otsingukasti kuut peamist üle vaadatud küsimust kohalikust loendist, mis ei tee võrgupäringut;
- Sites-buildi lepingut.

Brauseri regression peab katma 1440 × 1100 ja 390 × 844 vaated, autocomplete'i kihistuse, klaviatuurikäitumise, mobiili esimest vaadet, kompaktset otsingulehte, allikate avamist, horisontaalse overflow puudumist ning avaliku iframe'i fookuse/scroll'i kontrolli.

18.08.2026 enne progressiivse otsingu muudatust kontrollitud baseline oli commit `392687311f073bb43bd109df40afa6461c23bebe`, Coolify deployment `hvs6wvgz3g8ea7aq1jx4p5f6`. Avalik `/api/health` tagastas sama täispika revisjoni; konteiner oli `healthy`, restartide arv 0 ja kasutaja `node`. Live-eval sai 24/24 päringul oodatud esimese allika ja 1242/1242 avaliku lepingu kontrolli. Grounding-audit läbis 10/10 esinduslikku vastust, 10/10 adversariaalset loobumist, 14 väidet ja 17 allikaavamist. Filtrimaatriks läbis 210/210 ja juur + kolm jätkuküsimust 36/36 kontrolli. Ükski neist kontrollidest ei andnud 504. Jooksva väljalaske täpne revisjon on alati masina-loetavalt `/api/health` vastuses ja Coolify deployment-ajaloos, mitte käsitsi muudetavas dokumendiväljas.

20 samaaegset päringut andsid 20 HTTP 200 vastust: 11 allikapõhist fallback'i, 1 deterministlik marsruutvastus ja 8 selgelt märgitud capacity-fallback'i; timeout'e, 5xx-e ja 504-sid oli 0. P50 oli 8748 ms, p95 15 169 ms ja maksimum 15 333 ms. Pöörlevad `X-Forwarded-For` väärtused ei möödunud piirangust ning 21. päring sai 429 + `Retry-After: 60`. Eraldi täielikult võrguühenduseta 1 s rikketest andis 5/5 kontrollitud HTTP 200 vastust, maksimum 639 ms.

Vaadetes 1440 × 1000 ja 390 × 844 jäi värske avaleht `scrollY === 0` juurde, aktiivne element oli hostdokumendi `BODY`, põhiotsing oli nähtav ja horisontaalset overflow'd polnud. Terrapointi cross-origin iframe laadis päris `terrapoint.ee` rakenduse ega võtnud hostilt fookust. UI-päring „jäätmete ringlussevõtu määr Eestis 2023” kuvas 37,9% ja EL-i 47,9%, seadis sama ametliku näitaja nii vastuse esimeseks viiteks kui ka laiotsingu esimeseks tulemuseks, fokusseeris tulemuse H1 ning keris viiteklõpsul olemasoleva `source-1` kaardini. Deterministlik race-test tõendas lisaks, et 15,2 s hiline vana otsing ei muuda uuema vastuse pealkirja ega allika-DOM-i ning B→A järjekorras saabunud autocomplete'i vastustest jääb nähtavale ainult B. First-party konsoolis oli 0 viga ja 0 hoiatust.

Vastusevahemälu jooksva revisjoni määrab `SEARCH_RESPONSE_REVISION` failis `server/pipeline.mjs`. Vahemäluvõti seob vastuse jooksva järjestatud allikahulga, allikarolli, tõendipoliitika, täpse andmelokaatori, sisuversiooni, täpse nimeüksuse sidumise ja v5 privaatsuspiiriga, et varasema järjestuse, muudetud allika või vana puhastaja vastus ei jääks pärast deploy'd kehtima. Live-allika ja PostgreSQL-i püsikoopia avalik ID tuletatakse kanoniseeritud URL-ist, mistõttu sama tulemus ei vaheta asünkroonse indekseerimise piiril identiteeti ega Reacti võtit.

## Olulisemad failid

```text
server/forestry.mjs                     ajaloolise võrdluskorpuse eval- ja soovitusmootor
server/knowledge/forestry/sources.json regressiooni allikaregister
server/knowledge/forestry/documents.json regressiooni struktureeritud vastused
server/integrations.mjs                 portaali discovery ja ametliku täislehe lugemine
server/indicators.mjs                   ametlike masinloetavate näitajate tüübikindlad adapterid
server/corpus.mjs                       PostgreSQL-i korpus, sitemap, MediaWiki ja lai otsing
server/sync-corpus.mjs                  käsitsi käivitatav korpuse sünkroniseerimine
docs/ALLIKAD.md                         kontrollitud allikate, API-de ja piirangute register
docs/ARHITEKTUUR.md                     portaali ja praktikalahenduse arhitektuuriuuring
server/cadastre.mjs                     ametliku katastri ja Metsaregistri WFS-vastus
server/pipeline.mjs                     intent, retrieval, vastus ja cache
server/retrieval.mjs                    ühendotsing, deduplikatsioon, filtrid ja relevantsusjärjestus
server/llm.mjs                          valikuline, viiteid säilitav sõnastuskiht
server/database.mjs                     PostgreSQL-i cache ja sisemine logi
server/index.mjs                        API, turvapäised ja tervisekontroll
src/App.jsx                             vaated ja ligipääsetavad otsinguvood
src/styles.css                          responsive visuaalne süsteem
tests/                                  automaattestid
compose.yaml                            Docker Compose keskkond
design-qa.md                            enne/pärast brauseritõendid
PRIVAATSUS.md                           otsingu ja välise mudeli andmetöötluse piir
```

## Piirangud ja järgmine etapp

- Keskkonnaportaali HTML-otsing on dokumenteerimata fallback ning parser vajab portaali markup'i muutumisel uuendamist. Kolm Valitsusportaali JSON-indeksit vähendavad sellest sõltuvust, kuid ei ole versioonitud avalik leping.
- Tootmises on faktivastused piiratud Eesti metsateemadega. Muude keskkonnateemade ametlikud allikad võivad olla otsingutulemustes, kuid sisulise koondvastuse laiendamine vajab eraldi otsust, kontrollitud tõendikatet ja eval-komplekti.
- Väline mudeliteenus võib olla koormuspiirangu taga; lai PostgreSQL-i ja ametlike veebide tulemuste loend jääb saadavaks ning faktide väljamõtlemise asemel kuvatakse võimalusel allikapõhine vastus või vastuseta teade.
- Terrapointi iframe sõltub mõlema domeeni CSP-st ja selle väliste ametlike teenuste saadavusest.

10.11.2026 kontrollis oli andmebaasis 43 979 kirjet, kuid ainult 84 ametliku lehe edukas lugemine mahtus seitsmepäevasesse tõendusaknasse. See on enne parandatud taustavärskendust tehtud hetktõmmis, mitte kogu avaliku allikaruumi katvuse hinnang.

PDF-vormingus ametlikud aruanded läbivad eraldi piiratud taustapassi (`pdftotext` ja `pdfinfo`). Indeksisse läheb ainult täielik, tekstikihiga ja lubatud lugemine; krüpteeritud, skaneeritud ehk tekstikihita, liiga suur, liiga mitme lehega, katki jäänud või ajapiiri ületanud fail jääb indekseerimata ja vana tekst kaotab tõendiõiguse. See ei ole täielik PDF-otsing: automaatse konversiooni leheküljenumber jääb sisemiseks lokaatoriks (`metadata.page_locators`) ega jõua avalikku vastusesse, ja käsitsi kinnitatud leheküljeviited on ainult üle vaadatud väljavõtetel. Ilma konverterita ei indekseerita ühtegi PDF-i.

Riiklikuks üleandmiseks tuleb eraldi kokku leppida teenuse omanik ja vastutav töötleja koos avaliku kontaktiga, allikate kasutusõigused, hooldus ja rahastus, ligipääsetavuse avaldus ning läbida sõltumatu turva- ja ligipääsetavuskontroll. Andmebaasi taastamine on proovitud (vt [IT-halduri juhend](docs/IT-HOOLDUS.md#praktikaserveri-varukoopia)), kuid serverist eraldi asuv varukoopia sihtkoht, ligipääs ja säilitus ei ole kokku lepitud ega tõendatud. Ükski riigiasutus ei ole seda lahendust vastu võtnud ega kinnitanud.

Allikapõhise litsentsi ja omistamise välju korpuses veel ei ole, kuid avaldaja lõikepiiranguid jõustab üks allikapoliitika leht (`server/source_policy.mjs`, `source-policy-v1`): `noindex` ja `robots.txt` keeld välistavad teksti, `nosnippet` ja `max-snippet:0` võtavad ära nii lühiväljavõtte kui mudeli tõendi, lõplik `max-snippet` piirab mõlemat sama märgialani, `noarchive` jätab alles lingi ja metaandmed ning `data-nosnippet` lõigud eemaldatakse enne tekstieraldust. Tundmatu juhis, näiteks `noai` või `noimageai`, talletatakse vaatlusena ega otsusta ise midagi; loetamatu või mitmeti tõlgendatav poliitika ning puuduv või tundmatu versiooniga salvestatud poliitika käitub keeluna. Need juhised on avaldaja palve, mitte litsents: lubav `robots.txt`, avalik URL ega lubav `X-Robots-Tag` ei anna taaskasutusõigust ja õiguste ülevaate olek jääb `unreviewed`. [Google'i robots-meta dokumentatsioon](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) kirjeldab nende juhiste tähendust Google'i enda tulemustes, mitte teiste otsijate ega meie oma koopia jaoks.
