# Turvaseis ja jääkriskid

See dokument kirjeldab, mida rakendus ise kaitseb ja mida peab üleandmise järel hoidma kasutuselevõtja. Iga väide on seotud koodi või mõõdetud kontrolliga, mitte kavatsusega.

## 1. Andmebaasi õigused on jaotatud

Päringute tee töötab rolliga, mis ei saa skeemi muuta.

- `DATABASE_URL` on ainult lugemis- ja kirjutamisõigus: `SELECT`, `INSERT`, `UPDATE`, `DELETE` tabelitele, `USAGE, SELECT` järjestustele, `USAGE` skeemile `public`. Rollil ei ole `CREATE` õigust skeemil ega andmebaasil.
- `MIGRATION_DATABASE_URL` on omanikuroll. Seda kasutab ainult käivituse skeemikontroll: `server/database.mjs` `ensureSchema()` ja `server/corpus_storage.mjs` `ensureCorpusSchema()`. Mõlemad lähevad `withMigrationClient()` kaudu.
- Kui `MIGRATION_DATABASE_URL` puudub, kasutab DDL `DATABASE_URL`-i. See on vana ühe rolli seadistuse tagasiühilduv tee, mitte soovitatud tootmisseis.

Kontroll (tehtud 2026-12-06 tootmisandmebaasil): roll `praktika_runtime` luges `practice_corpus_documents` tabelist 44 465 rida, kirjutas `practice_search_runs` tabelisse tehingu sees ja sai tagasikerimisel puhta tulemuse, ning `CREATE TABLE` vastas `42501` (õigus puudub).

Test: `node --test tests/migration_role_split.test.mjs` kontrollib, et migratsiooni URL valitakse õigesti ja et ilma andmebaasita migratsioonitee puudub.

## 2. Avalik vastus ja päised

Tootmine saadab igale vastusele järgmised päised (kontrollitud `curl -I https://praktika.arle.top/`):

- `content-security-policy`: `default-src 'self'`, skript ainult `'self'`, raam ainult `'self'` ja kaks lubatud kaarti.
- `strict-transport-security: max-age=31536000; includeSubDomains`
- `x-content-type-options: nosniff`
- `referrer-policy: strict-origin-when-cross-origin`
- `permissions-policy: camera=(), microphone=(), geolocation=()`

## 3. Väljuv lugemine ja kolmanda osapoole failid

- Lubatud on ainult avalikud HTTPS-hostid allowlistist; iga keelatud või ebaselge vastus ebaõnnestub suletult.
- Lehe keha ülempiir on 4 000 000 baiti, `robots.txt`-il oma väiksem piir (`server/corpus_fetch.mjs`).
- PDF-teksti ekstraktimine käivitab `pdftotext` privaatses töökataloogis, mille `HOME`, `TMPDIR` ja `PATH` on fikseeritud, ning 120 sekundi ja 16 MB piiranguga. Vanema protsessi keskkond ega mandaadid ei jõua lapsprotsessi (`server/pdf_extraction.mjs`).

## 4. Koormus ja mudelikulu

- Tootmises, kus `PUBLIC_ORIGIN` on avalik, ei saa päringuaknaid ega mudelieelarveid välja lülitada. Väljalülitatud väärtus asendatakse lõpliku vaikeväärtusega.
- Vaikimisi: 60 päringut ja 240 000 tokenit protsessi kohta tunnis, 15 päringut ja 120 000 tokenit kliendi kohta tunnis.
- Ainult loopback-päritoluga arendusprotsess võib piirid välja lülitada.

Iga mudeli kirjutatud vastus läbib enne näitamist ühe kontrollkutse sama mudeliteenuse vastu: küsimus, vastus ja kuni kaheksa kasutatud allikaväljavõtet. Vastus jääb alles ainult siis, kui kontroll vastab `ok`. Vastus `off_topic` või `unsupported` võtab mudelivastuse maha ja lugeja saab deterministliku allikakaardi või ausa vastuse puudumise; kontroll ei kirjuta vastust ümber. Kontroll on sama eelarve ja ajalimiidi all nagu iga teine mudelikutse ning kontrolli enda tõrge, aeg või vigane vastus jätab juba valideeritud vastuse alles, nii et teenuse katkestus ei tühjenda kaarte. Kontrolli saab välja lülitada ainult `ANSWER_REVIEW_ENABLED=false`-iga.

Mudelikutse jätab reasoning-välja vaikimisi välja (`LLM_REASONING_EFFORT=none`). See ei ole iluküsimus: 07.12.2026 vastas `mistral-medium-latest` päringule `reasoning_effort low` HTTP 400-ga ja lubas ainult väärtusi `high` ja `none`, mistõttu iga esmane vastusekatse langes varumudelile või deterministlikule kaardile. Kood alandab väärtuse `none`-iks, kui väravaks on `api.mistral.ai`, seega ekslikult seadistatud keskkonnamuutuja ei lõhu enam esmast vastusekatset.

Jääkrisk: kontroll kasutab sama teenusepakkujat, seega pakkuja süsteemne viga võib nii kirjutada kui ka kinnitada vastuse. Kontroll ei ole teine mudel ega inimene; see on üks kinnitav kutse, mis saab vastuse ainult tagasi lükata.

## 5. Logid ei sisalda otsinguteksti

Detailne vastuse jälgimine (`REVIEW_TRACE=local`) aktiveerub ainult siis, kui `PUBLIC_ORIGIN` on loopback-aadress. Tootmine ei saa seda sisse lülitada, seega otsingutekst, leitud lõigud ja mudandi draft ei jõua logisse.

## 6. Mis on veel lahtine

Need on teadaolevad jääkriskid, mis tuleb üleandmisel üle võtta.

1. Mudelikulu ülempiir on protsessi- ja kliendipõhine akentatud eelarve, mitte teenusepakkuja poolel fikseeritud kõva kuluplafon. Kui protsess taaskäivitub, algab aken uuesti.
2. Regulaaravaldiste kulumiskontrolli (ReDoS) ei ole vormiliselt tõestatud. Tekst on piiratud 4 MB-ga ja päringu pikkus on piiratud, kuid mustrite lineaarne aeg ei ole tõestatud.
3. Omanikuroll on serveri protsessi keskkonnas kogu eluea jooksul. `withMigrationClient()` loeb `MIGRATION_DATABASE_URL`-i mooduli laadimisel ja hoiab seda mälus ka pärast käivituse skeemikontrolli, seega koodi käivitamise haavatavus võimaldaks selle kätte saada. Jaotus kaitseb juhusliku ja vigase DDL-i eest päringute teel, mitte täieliku serveri kompromiteerimise eest. Tugevam variant, mida veel ei ole rakendatud, on eraldi migratsiooni samm, mis lõpeb enne serveri käivitumist ja eemaldab muutuja protsessi keskkonnast.
4. Andmebaasi ühenduse parooli pööramine on käsitsi toiming; rakendus ei pööra seda ise.

## 7. Kontrollikäsud

```bash
npm test                                   # kogu testikomplekt
node --test tests/migration_role_split.test.mjs
node --test tests/startup_schema_gate.test.mjs
node --test tests/coolify_private_database_host.test.mjs
```
