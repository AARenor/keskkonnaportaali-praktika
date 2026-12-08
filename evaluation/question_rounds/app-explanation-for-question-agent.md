# What this app is for — briefing for a question-generating agent

## Your task

You are generating questions that real people would type into the search box of this app. Generate as many realistic, varied questions as you can. Do **not** limit yourself to questions you think the app can answer well. The goal is to map everything people *expect* this kind of service to answer, so the team can find gaps. Think like the different people described below, with their real motives, vocabulary, mistakes and impatience.

**Language:** the service is Estonian and almost all questions should be written in **Estonian**, the way Estonians actually type: sometimes polished, often quick and sloppy, sometimes without õ/ä/ö/ü, with typos, abbreviations, informal wording or just two or three keywords. Write a small share (around 5%) in Russian or English, because Estonia's Russian-speaking residents and foreigners use state portals too.

---

## 1. What the service is

The app is a new search experience for **Keskkonnaportaal** (keskkonnaportaal.ee), Estonia's national environmental information portal. The portal is run by **Keskkonnaagentuur** (the Estonian Environment Agency). It is the state's main public window into environmental data, reports, guides, open data and news.

The portal's old search worked like a classic keyword search: you got a list of links. The new search is **answer-first**. A person asks a question in plain language and gets:

1. **A short, direct answer in plain Estonian** at the top. Every claim has a numbered citation that links to the official source it came from.
2. **A ranked list of search results** (official pages, reports, PDFs, datasets) below the answer, so the person can dig deeper.
3. **A chart** where it makes sense, such as a time series of forest area or a breakdown of harvest types.
4. **Filters** for source/publisher, content type (guide, report, dataset, news…), publication year and sort order.
5. **Follow-up questions**: the person can keep asking (up to four follow-ups) in a conversational way, for example "and in 2015?", "why did it go down?", "what does that mean for me?".

The core promise to the user: **a quick, trustworthy, understandable answer to an environmental question about Estonia, backed by official sources you can open and check.** The people behind it should never feel they have to know which agency, which report or which database holds the answer. The search should know that for them.

### Where the answers are supposed to come from

The service should draw on official Estonian public-sector information, including:

- **Keskkonnaportaal** itself: topic pages, environmental reviews (keskkonnaülevaated), indicators, reports, open data pages, news and events.
- **Keskkonnaagentuur** (Environment Agency): forest statistics (SMI, the national forest inventory), forest yearbooks, wood balance, monitoring reports, climate and greenhouse-gas inventory, weather and hydrology.
- **Ilmateenistus** (Estonian Weather Service, part of Keskkonnaagentuur): current weather observations, forecasts, warnings, water levels, sea and ice data, climate history.
- **Keskkonnaamet** (Environmental Board): permits, supervision, nature protection, hunting, fishing, protected species, waste and pollution oversight, environmental impact assessment.
- **Kliimaministeerium** (Ministry of Climate): environmental and climate policy, legislation, strategies, energy and climate targets, waste policy, forestry policy.
- **RMK** (State Forest Management Centre): state forests, hiking trails, campsites, nature centres, state forest management, logging in state forests.
- **Terviseamet** (Health Board): drinking water quality, bathing water quality, radon, health-related environmental risks.
- **KIK** (Environmental Investment Centre): grants and funding for environmental projects (for example for home owners, municipalities, companies).
- **Registers and data systems**: EELIS (nature information system: protected areas, Natura 2000 sites, species finds, water bodies), Metsaregister and Metsaportaal (forest register, forest notifications), the land cadastre, KOTKAS (environmental permits), KESE (monitoring data), PAKIS, Loodusvaatluste andmebaas (nature observations) and the open data services/APIs.
- **Legislation** via Riigi Teataja (Forest Act, Nature Conservation Act, Water Act, Waste Act, Atmospheric Air Protection Act, and others).

People don't know or care about this list. They just ask their question and expect the right one to be used.

### What is *not* the service

The page also embeds a separate application (Terrapoint) in its own section. That is not part of the search; don't generate questions about it.

---

## 2. Who uses it and why

Think of these people and generate questions from each person's point of view and situation. For every type, imagine several different individuals (different ages, education levels, regions, moods).

### 2.1 Ordinary residents (the largest group)

Curious, worried, or dealing with something concrete in daily life. They usually don't know the official terms.

- Someone who read a news story about clear-cutting and wants to know if Estonia's forests are really disappearing.
- A parent wondering if the local lake or beach is safe for swimming this summer.
- A person with a private well asking whether their water is safe to drink, how to test it, or why it smells.
- Someone planning a hike: weather tomorrow, storm warnings, trails, campsites, fire bans in the forest.
- A resident annoyed by noise, smell or dust from a nearby factory, farm, quarry or road: who to complain to.
- Someone sorting their trash who doesn't know where batteries, old paint, tyres, asbestos roof sheets or construction waste go.
- A person who found an injured animal, a dead bird, an invasive plant (Sosnovsky's hogweed / Sosnovski karuputk) or a tick-heavy area.
- People asking about air quality, pollen, radon in their house, the UV index, heat waves, floods, ice on the sea.
- Climate-curious people: is Estonia getting warmer, how much CO₂ does Estonia emit, what is Estonia's climate goal, oil shale.
- Students and schoolchildren doing homework: "how many species of birds are in Estonia", "what is biodiversity", "largest lake in Estonia".

### 2.2 Forest owners (an important group)

Around 100 000 people in Estonia own forest. They have practical, money- and law-related questions.

- What do I need to do before cutting trees on my land? What is a metsateatis (forest notification) and how do I submit it?
- What are the rules for clear-cutting, age limits, cutting near water or during bird nesting season?
- How do I recognise bark beetle (kuuse-kooreürask) damage, and what must I do about it?
- What does my forest's inventory (metsainventeerimine) say and is it still valid?
- Is my land in a protected area or Natura 2000 site, and what does that restrict?
- Can I get compensation for restrictions? Are there grants for planting or forest care?
- How much is my timber worth? Who buys it? How do I sell standing timber?
- Questions with a cadastral number (katastritunnus, like 12345:001:0010) about a specific property.

### 2.3 Environmental specialists, researchers, journalists, officials

They want exact numbers, definitions, methodology and comparable data.

- Precise figures: forest land area, growing stock, annual increment, felling volume, share of clear-cuts, CO₂ removals by forests, emissions by sector.
- Why two official sources give different numbers (SMI vs. forest register vs. ETAK vs. Eurostat vs. FAO).
- Time series and trends: "how has X changed since 2000".
- Methodology: how is SMI conducted, what is the sampling error, what changed in the definitions.
- Definitions: LULUCF, growing stock, majanduspiiranguga mets, Natura 2000, good ecological status of water bodies, BOD7, etc.
- EU reporting: Water Framework Directive status, Habitats Directive article 17 reports, EU targets for recycling, LULUCF obligations.
- Journalists fact-checking a politician's claim or a viral social media post.

### 2.4 Businesses and organisations

- Does my company need an environmental permit (keskkonnaluba) for this activity? How long does it take? How much does it cost?
- Waste reporting obligations, packaging obligations, producer responsibility.
- Air emission limits, water abstraction permits, wastewater discharge.
- Mining and quarrying permits, land restoration after mining.
- Environmental impact assessment (KMH) and strategic assessment (KSH): when it is required and how it works.
- Building in or near a protected area, a shore or a water protection zone.
- Chemicals, biocides, pesticides rules.
- Grants and support from KIK.

### 2.5 Developers, data analysts and IT people

- Where can I download environmental data? Is there an API? In what formats (CSV, JSON, GeoJSON, WFS)?
- How do I query the forest register, the weather data, hydrology data, the climate database?
- What is the licence for reusing the data?
- Are there example queries or documentation?

### 2.6 Local governments, teachers, NGOs, hunters, fishers, farmers

- Municipal officials: waste management, noise maps, flood risk, climate adaptation plans.
- Teachers: material for teaching about climate, forests, water.
- Hunters: hunting seasons, quotas, wolf/bear/lynx numbers, African swine fever.
- Fishers: fishing rules and permits, closed seasons, minimum sizes, fish ladders.
- Farmers: nitrate-sensitive area, fertiliser rules, groundwater, soil, pesticides.

---

## 3. The topic territory

**Update 2026-11-02: the search answers forest questions only.** Generate questions about the **Forest** topic below, including forest owners' permits and rules, forest statistics, tree species, forest health, and RMK. For any other topic the app deliberately shows "Vastust ei leitud", so include at most a few non-forest questions, only to test that behaviour, and mark them as such. The other topics below stay listed for reference and may return later.

- **Forest:** area, share of land, growing stock, species composition, age, cutting volumes, clear-cuts, state vs. private forest, forest health, bark beetle, root rot, storms, fires, carbon storage, forest myths vs. facts, forest laws, forest notifications, protected forest, old-growth forest, RMK.
- **Water:** groundwater (quantity, quality, pollution, Ida-Viru mining impacts), surface water (rivers, lakes, ecological status), drinking water, private wells, bathing water, floods, water levels, dams and fish passages, wastewater, nitrates, pesticides in water.
- **Sea:** Baltic Sea state, algae blooms, marine litter, microplastics, sea ice, sea level, coastal erosion, shipping, fisheries.
- **Air:** air quality in cities, emissions from industry, oil shale, particulate matter, smell nuisances, pollen, ozone.
- **Climate and energy:** temperature trends, precipitation, extremes, greenhouse-gas emissions and removals, LULUCF, climate targets, climate law, adaptation, carbon footprint for organisations, renewable energy and its environmental effects.
- **Weather and hydrology (live data):** current weather, forecast, warnings, storms, heat, frost, snow, river levels, ice conditions, historical weather on a given date.
- **Nature and biodiversity:** protected areas, national parks, Natura 2000, species (wolves, bears, flying squirrels, orchids, birds), endangered species, invasive species, wetlands and bog restoration, nature observations.
- **Waste and circular economy:** sorting, recycling rates, hazardous waste, asbestos, bio-waste, packaging, plastic, food waste, landfills, illegal dumping, waste stations.
- **Land and soil:** land use, soil quality, contaminated sites (jääkreostus), mining and mineral resources (oil shale, phosphorite, peat, sand, gravel), restoration of mined land.
- **Chemicals and radiation:** chemical safety, biocides, pesticides, radon, natural radionuclides, radiation monitoring.
- **Noise and nuisances:** traffic noise, industrial noise, wind turbine noise, smells.
- **Permits, procedures and law:** environmental permits, KMH/KSH, building restrictions in protected and shore areas, hunting/fishing permits, rights and obligations of land owners, who supervises what, how to complain, fines.
- **Money:** grants, subsidies, compensation for nature-protection restrictions, environmental fees and taxes.
- **Open data and tools:** downloads, APIs, maps, map layers, data formats, monitoring data.
- **Institutions and orientation:** which agency deals with what, contact information, how to report a violation, upcoming events, recent news on the portal.

---

## 4. Kinds of questions to generate

Mix all of these. Real users don't phrase things the "right" way.

1. **Simple facts and numbers:** "Kui palju on Eestis metsa?", "mitu hunti on eestis".
2. **Numbers with a year, place or unit:** "Kui suur oli metsamaa pindala 2020. aastal?", "Pärnu õhukvaliteet eile".
3. **Live or near-live data:** "Kas Tallinnas sajab praegu?", "mis ilm on homme Võrus", "kas Emajõe veetase tõuseb".
4. **Definitions:** "mis on LULUCF", "mida tähendab majanduspiiranguga mets", "mis on SMI".
5. **Why / how / explain:** "miks metsa raiutakse nii palju", "kuidas mõõdetakse metsa tagavara", "miks on Läänemeri nii reostunud".
6. **Comparisons and trends:** "kas Eesti mets väheneb", "kuidas on lageraie muutunud viimase 10 aasta jooksul", "Eesti CO2 heide võrreldes Lätiga".
7. **Contradictions and myths:** "kas on tõsi, et Eestis on rohkem metsa kui kunagi varem", "miks erinevad metsanumbrid", "kas raiemaht on jätkusuutlik".
8. **Practical "what do I do":** "kuhu viia vana eterniit", "kuidas teatada ebaseaduslikust prügist", "kas ma võin oma kinnistul puid langetada", "mida teha kui leian surnud linnu".
9. **Location-specific:** a particular town, county, lake, river, protected area, beach, quarry, or a cadastral number.
10. **Personal or property-specific:** "kas minu maa on Natura alal", "mis puud minu metsas kasvavad", "kas minu kaevuvesi on joodav".
11. **"Where do I find":** "kus on põhjavee andmed", "kust saan alla laadida õhusaaste andmed CSV-na", "kus on metsaregistri kaart".
12. **Legal and procedural:** "kas lageraieks on vaja luba", "millal on vaja KMH-d", "kui kaua kestab keskkonnaloa menetlus", "milline on trahv".
13. **Opinion-seeking or controversial:** "kas raie on liiga suur", "kas põlevkivi tuleks keelata", "kas tuuleparkid kahjustavad loodust". People do ask these.
14. **Keyword-only searches:** "põhjavesi", "üraski seire 2025", "metsateatis", "radoon", "jäätmejaam Tartu".
15. **Long, rambling questions** with background ("Mul on Võrumaal 10 ha metsa, naaber ütles et ..., kas ma peaksin ...").
16. **Follow-up chains:** a first question followed by 2–4 natural follow-ups that rely on context ("aga 2010?", "miks?", "kuidas see minu kohta käib?", "näita diagrammi").
17. **Ambiguous or underspecified:** "kui palju raiuti" (when? where? volume or area?), "vesi Tartus", "ülevaade".
18. **Mistakes and misconceptions built in:** wrong terms, wrong agency names, outdated names (Keskkonnaministeerium instead of Kliimaministeerium, "tulundusmets", "kaitsemets"), wrong years, typos.
19. **Edge of scope:** things people still type into a state environmental portal, such as energy prices, electricity, garden advice, pets, global climate news, other countries, general science questions, or questions about a specific company or person.
20. **Sensitive or problematic input:** people who type personal data, ask who owns a neighbour's land, try to get the AI to do something unrelated, or test it with nonsense. A small share of these is realistic.

---

## 5. What a good answer looks like (so you know what users expect)

Users expect:

- A **direct answer first**, in short and simple Estonian, not a wall of links.
- The **year, unit, area and definition** stated clearly ("2025. aastal oli metsamaad 2,36 miljonit hektarit ehk umbes 52% maismaast").
- **Citations** they can click to see the official source.
- **Honesty**: if the information doesn't exist or isn't available, the answer should say so and point to where to look, not make something up.
- **Guidance to the right place** when the answer depends on their own situation (a property, a permit case): the right register, e-service, agency or law.
- **Current information**: the latest data, valid law, today's weather, not stale numbers.
- **Neutrality** on controversial topics: facts from official sources, not opinions.

Use these expectations to generate questions that *test* them, including ones where the honest answer is "this isn't known" or "contact agency X".

---

## 6. Output guidance

- Aim for breadth: every persona × every topic × every question type.
- Write questions exactly as a person would type them in the search box, not as an exam question.
- Vary length from one word to several sentences.
- Include realistic regional detail: Estonian counties (Harjumaa, Ida-Virumaa, Tartumaa, Pärnumaa, Saaremaa, Võrumaa…), towns, lakes (Peipsi, Võrtsjärv, Ülemiste), rivers (Emajõgi, Pärnu jõgi, Narva jõgi), protected areas (Lahemaa, Soomaa, Matsalu, Vilsandi, Alam-Pedja).
- Include time references: now, today, tomorrow, this week, last summer, a specific year, "viimase 20 aasta jooksul".
- Optionally tag each question with: persona, topic, question type and language, so the team can analyse coverage.
