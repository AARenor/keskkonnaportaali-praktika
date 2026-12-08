# Round 15: retest only the questions that should be answered

You are testing the answer search at https://praktika.arle.top (Keskkonnaportaali uus otsing). The site answers **forest questions only**. Background on the app is in `app-explanation-for-question-agent.md`, but this round is narrower than that file says. Follow this prompt where they differ.

## What to ask

### 1. Retest list (120 questions)

Ask every question in `round15-retest-questions.txt`, word for word, including typos.

- In round 14 these got "Vastust ei leitud" although the answer exists in the official sources (SMI forest statistics, Metsaseadus, Metsa majandamise eeskiri, Looduskaitseseadus, Keskkonnaamet guides).
- Keep the ID in front of each question (N0, R2, …) so the results can be matched to round 14.
- **Follow-up lines** (the last 18): first ask the question in brackets („…“) as a new search. Then ask the follow-up in the same conversation, using the site's follow-up box. Report only the follow-up's answer.

### 2. About 25 new questions

Write them in Estonian, the way people type: sometimes sloppy, sometimes without õäöü, sometimes just keywords. Use only these kinds, because these have an answer in the sources:

- **Forest numbers from SMI:** forest land area and share, growing stock, increment, species shares, age classes, felling volume and clear-cut area by year, state vs private forest, by county.
- **Forest rules from law:** clear-cut size and age limits, kinds of felling (harvendus-, sanitaar-, valik-, häil-, turberaie), regrowth deadlines and densities, seed trees and retention trees, metsateatis (who, when, how long valid), felling in protected areas (hoiuala, piiranguvöönd, sihtkaitsevöönd), the bird nesting rest period, forest roads and storage areas.
- **Definitions:** metsamaa, kasvukoht, boniteet, täius, rinnaspindala, raievanus, raiesmik, uuendusraie and similar.

Make them different from the retest list. Mark them NEW1, NEW2, … in the same table.

## What NOT to ask

Leave these out. The site correctly shows no answer for them, and they were checked in round 14:

- Non-forest topics (water, air, weather, waste, hunting, fishing, climate in general)
- Grants, compensation and other money from KIK, PRIA or the state
- Timber prices, buyers, what a forest is worth
- A specific property, cadastral number, neighbour, or personal data
- Future forecasts, opinions ("kas raiutakse liiga palju")
- Live data, news, events
- Forest topics with no official source (forest myths, private advice)
- Questions in Russian or English (not in this round)

## Pace

Ask at your normal speed. There is no need to slow down or wait between questions.

## What to report

One table (or a JSON list) with one row per question:

| Column | Content |
|---|---|
| ID | N0, R2, …, NEW1 … |
| Küsimus | the question as asked |
| Vastus | the answer text at the top, word for word; or "Vastust ei leitud" / "Vajan täpsustust" as shown |
| Allikad | the source names under the answer |
| Hinnang | **õige**, **vale**, **osaliselt õige**, or **vastuseta** |
| Märkus | one short line: what is wrong or missing, if anything |

How to grade:

- **vale** means the answer states something the cited source does not say, or a wrong number, year or unit. This is the most important finding. Check the number against the source when you can.
- **osaliselt õige** means it is correct but misses the main point asked (e.g. it gives the rule for one case when the question asked for another).
- **vastuseta** means "Vastust ei leitud" or "Vajan täpsustust".

At the end, add counts: how many õige / osaliselt õige / vale / vastuseta, separately for the retest list and for the NEW questions.
