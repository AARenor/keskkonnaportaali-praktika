# Keskkonnaportaali otsingu kasutusjuhend

Uuendatud: 05.12.2026

Täielik sirvitav juhend koos peatükilinkidega:
[praktika.arle.top/docs/kasutajale](https://praktika.arle.top/docs/kasutajale).
Alljärgnev on lühike repositooriumi kiirjuhend; avaliku juhendi sisu asub
failis [src/docs/content.jsx](../src/docs/content.jsx).

## Küsimuse esitamine

Küsi eesti keeles oma sõnadega. Kui otsid arvu, lisa võimalusel näitaja, piirkond ja aasta, näiteks „Kui suur oli Eesti metsamaa pindala 2025. aastal?”. Kui küsimus on liiga lai, võib otsing paluda seda täpsustada.

Ära sisesta otsingusse saladusi ega tundlikke isikuandmeid. Ära kasuta seda otsingut inimese ja kinnistu seostamiseks. Konkreetse kinnistu andmete kontrollimiseks sisesta katastritunnus ametlikus Metsaportaalis või registris.

Soovituste saamiseks saadetakse 2–80 märgi pikkune sisestatud tekst serverile
juba kirjutamise ajal. Otsinguaadress `/otsi` ei taasta küsimust jagatud lingist
ega pärast uuesti laadimist; küsimused püsivad ainult avatud lehe mälus.

## Kuidas vastust lugeda

1. Otsingutulemused võivad ilmuda enne lõplikku vastust. Kui vastus valmib, on sellel viited algallikatele. Lehe sulgemine, uuendamine või uue otsingu alustamine katkestab poolelioleva töö ja vastust tuleb uuesti küsida.
2. Vastuses olev numberlink avab väidet kandva ametliku HTTPS-allika uuel vahelehel.
3. Tulemuse metaandmetes tähendab **Allikas:** sisu väljaandjat. Keskkonnaagentuuri koostatud materjal kuvatakse nimega „Keskkonnaagentuur”, mitte lühendiga.
4. **Andmed:** näitab eraldi andmeaastat ja vajadusel andmete täpset seisu. **Uuendatud:** näitab allikalehel avaldatud viimast muutmiskuupäeva; kui seda pole, kuvatakse **Avaldatud:**. Reaalaja seireallikate puhul küljes olev kellaaeg on vaatlusaeg, mitte lehe avaldamisaeg: seda näidatakse kui **Andmete seis: pp.kk.aaaa tt:mm UTC**. Näiteks puidubilansi juures kuvatakse „Andmed: 2023 (seisuga 18.03.2026) · Uuendatud: 01.10.2026”, et lehe muutmise aega ei peetaks ekslikult andmeaastaks.
5. „Ametlik” ei tähenda automaatselt, et iga sama lehe lause tõendab küsitud arvu. Vastus kasutab ainult küsimust otseselt katvat lõiku või valideeritud andmerida.
6. Viitenumbril ja allikate kompaktsel legendil on sama värv; allika eristamiseks on alati ka number ja nimi. **Legendi iga rida on link:** number, väljaandja ja kuupäev avavad algallika uuel vahelehel — ka siis, kui vastus jättis intro ossa ilma viiteta (näiteks teate „nähtavad tõendilõigud ei kata küsimust” puhul). Numberlingi hüpikvihje on ainult lühike eelvaade. **Uusim leheuuendus** võrdleb üksnes teadaolevaid lehe muutmise kuupäevi, mitte andmeaastaid ega meie kontrollimise aega. Teadmata kuupäevaga allikale värskust juurde ei omistata.
7. Vastus võib olla mudeli sõnastatud või allika tekstist koostatud. Kontrolli olulist infot viidatud algallikast. Kui sobivat tõendit ei leita, võib vastus puududa ka siis, kui otsingutulemusi on.

Osaline vastus tähendab, et allikad toetasid ainult osa küsimusest. Märkus ütleb, mis jäi tõendamata. Puuduvat fakti ei tohi võtta nullina ega oletada, et seda pole olemas.

Euroopa Komisjoni metsamajandamise juhis annab üldisi selgitusi. See ei ole Eesti seadus ega otsus selle kohta, mida konkreetsel kinnistul teha tohib. Eesti reegleid kontrolli viidatud kehtivast õigusaktist ja oma olukorda vajadusel ametiasutusest.

„Ülevaade” üksi ei ole teemaväline päring: otsing palub valida keskkonnateema. „Metsa ülevaade” või „Põhjavesi andmed Eestis” annavad täpsema lähtekoha.

AI koondvastus on praegu piiratud Eesti metsateemadega. Muudel keskkonnateemadel näed allikate loendit, pealkirju ja viiteid, kuid mitte AI kokkuvõtet; see on toote otsus, mitte tõrge. Vastuses kasutatud allikaväljavõtted on lühikesed tsitaadid, mis viivad algallika juurde. Kui avaldaja on lühiväljavõtte keelanud või piiranud, näed linki, pealkirja ja kuupäeva, kuid mitte pikka tekstilõiku. Avaldaja luba robotitele ei ole litsents ega anna õigust sisu taaskasutada.

## Filtrid

Tulemusi saab piirata **allika**, **sisutüübi** ja **aasta** järgi ning muuta **järjestust**. Filtri muutmine teeb uue tõendiotsingu ja koostab vastuse uuesti. Relevantsusjärjestus eelistab küsimust otseselt katvat allikat; värskus täpsustab võrreldavaid tulemusi, mitte ei tõsta kõrvalteemat ettepoole.

Näed kuni kolme kõige asjakohasemate tulemuste lehekülge, vaikimisi kuni 12 tulemust lehel, kui neid leidub. Vastuse allikas võib asuda ka teisel või kolmandal lehel. Vastuse viitelt saad avada selle algallika. Filtrid valivad teise tulemuste hulga. Kui tulemuste aken aegub, avatakse uus esimene leht ja sellest antakse teada.

Aastafilter tähendab allika **avaldamisaastat**, mitte andmeaastat ega lehe viimast uuendamist. Näiteks 2025. aasta põhjavee aruanne on avaldatud 2026. aastal. Kui küsid konkreetse aasta andmeid, kirjuta aasta küsimusse; ainult aastafiltri muutmine ei muuda aruande mõõtmisperioodi.

## Miks kaks ametlikku metsanumbrit võivad erineda?

Enne arvude võrdlemist kontrolli:

- kas mõlemad kirjeldavad sama näitajat, näiteks metsamaad või puistute pindala;
- kas andmeaasta ja allika uuendamisaeg on samad;
- kas üldkogum on kogu Eesti, RMK hallatav maa või registrisse kantud eraldised;
- kas kasutati SMI valikuuringut, ETAK-i ruumiandmeid või Metsaregistri inventeerimisandmeid;
- kas arvuga kaasneb statistiline viga ja kas definitsioon muutus.

SMI, metsaaastaraamat, puidubilanss, Keskkonnaportaal ja teised ametlikud allikad täidavad eri ülesandeid. Erinevus ei tähenda iseenesest, et üks arv on vale.

Näiteks metsamaa tagavara sisaldab teistsugust üldkogumit kui puistute tagavara; puidubilansi kogumaht sisaldab lisaks kohalikule puidule ka importi. Mõistete selgitused ja aastaraamatu terminoloogia on [allikaregistris](ALLIKAD.md#metsanduse-mõisted-ja-seosed). Statistikaamet ei ole praegu vastuste allikavalikus; puuduva esmase tõendi asemel ei kuvata kontrollimata asendusarvu.

## Raiemaht ja juurdekasv ei ole üks arv

Juurdekasv on puistule aastas lisanduv tüvepuidu kogus. Netojuurdekasv saadakse, kui sellest arvatakse maha looduslik suremus. Raiemahuga tuleb võrrelda sama ulatuse ja sama perioodi elusate puude raiet, sest raiemahu hulk sisaldab ka surnud puid.

Keskkonnaagentuuri ülevaate järgi oli viimase kümnendi keskmisena elusate puude raiemaht majandatavates metsades netojuurdekasvust kõrgem, 20 aasta vaates aga sellest madalam. Ühe aasta ega ühe näitaja põhjal ei saa metsamajanduse kestlikkuse kohta lõplikku järeldust teha: [netojuurdekasvu ja raie tasakaal](https://keskkonnaagentuur.ee/node/2720).

SMI 2025 töövihik ei avalda kogu riigi netojuurdekasvu kogumahtu. Töövihik annab kogujuurdekasvu kogu riigile ja valimil põhineva raiemahuhinnangu aastate kaupa kuni 2024. aastani. Keskkonnaagentuuri [18.08.2026 ülevaate](https://keskkonnaagentuur.ee/uudised/smi-metsatagavara-stabiilne) järgi on 2025. aasta raiemahu eksperthinnang 11 miljonit m³, mitte töövihiku 2025. aasta rida. Kui vastus neid arve kõrvutab, nimetab ta iga arvu juures väljaande ja aasta ega lahuta eri avaldajate ridu üksteisest.

## Diagrammid ja jätkuküsimused

Diagramm kuvatakse ainult siis, kui server sai sama vastuse jaoks valideeritud ametliku arvurea. Diagrammi ei tuletata vabast tekstist. Diagramm järgib avaldatud arve: ühik trükitakse joonisele, tulp algab nulljoonest, ja kui joondiagrammi telg algab andmetest kõrgemal, ütleb allkiri seda sõnadega („Vertikaaltelg algab väärtusest …, mitte nullist”). Avaldatud kümnendkohad säilivad, seega 6,55 ei muutu 6,6-ks. Puuduv aasta ei tähenda nulli. Vastuse all olev jätkuküsimus käivitab uue otsingu; varasem vastus ei muutu uue väite tõendiks.

Jätkuküsimus, mis ise teema sõnu ei sisalda (näiteks „selgita hindamise etappe”, „millal on vajalik KIH” või „kuidas see on muutunud”), pärib algse küsimuse teema: otsing kombineerib mõlemad ja otsib tõendid uuesti. Kui jätkuküsimus toob kaasa teise valdkonna sõna (näiteks „aktsiaoptsioon” või „salasõna”), jääb teemavälise sisu kaitse alles ja päringu palutakse täpsustada.

## Kui täpset tõendit ei leitud

Kui täpset tõendit ei leita, võivad otsingutulemused siiski alles jääda. Allika tekst võib olla aegunud, kättesaamatu või selline, mille kasutamise õigus pole kinnitatud. Ava sobiv algallikas või täpsusta küsimust, näiteks lisa näitaja, piirkond või aasta. Teenuse tõrge ei tähenda iseenesest, et andmeid pole olemas.
