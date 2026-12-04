// A validation rejection can often be fixed by a different wording of the
// same evidence. The provider sees only one of these fixed directives, never
// the local rejection text or a model claim, so validation output cannot turn
// into a prompt instruction. One repair attempt is allowed per answer.
export const MAX_REPAIR_DIRECTIVE_CHARS = 400;

const REPAIR_RULES = Object.freeze([
  [
    /does not answer the requested intent/u,
    "Nimeta intro's küsitud subjekti ja lisa üks väide, mida selle viide tervikuna toetab. Pane muud asjakohased faktid ja täpsustused eraldi parts-osadesse, igaühel oma parts.citations.",
  ],
  [
    /does not name the question's subject/u,
    "Nimeta intro's küsimuse põhiteema ja esita üks väide, mida selle viide tervikuna toetab. Lisa muu vajalik selgitus eraldi parts-osadesse, igaühel oma parts.citations.",
  ],
  [
    /has no individually attributable citations/u,
    "Kirjuta intro's üks väide, mida üks viidatud allikas tervikuna toetab. Säilita väite enda tingimus ja ulatus. Pane eri allikatel põhinevad väited eraldi parts-osadesse, igaühel oma parts.citations. Ära kanna kavandi viidet uuele väitele üle.",
  ],
  [
    /bypasses the directly matched current source/u,
    "Vali otsese vaste allikast üks väide, mis vastab küsimusele. Kasuta selle väite viidet, mitte kavandi viiteid kontrollimata. Teiste allikate asjakohased faktid lisa eraldi parts-osadesse.",
  ],
  [
    /grounding workload exceeds/u,
    "Eelmine vastus ületas kontrolli mahupiiri. Vasta kõige rohkem kolme lausega ja kasuta kõige rohkem kolme arvu; iga arv peab olema koos aasta ja ühikuga viidatud allikas.",
  ],
  [
    /does not explain the requested national sample method/u,
    "Eelmine vastus ei selgitanud mõõtmismeetodit. Nimeta valikuuring, proovitükid, üleriigiline katvus ja statistiline hinnang ainult siis, kui allikas neid toetab.",
  ],
]);

export function repairDirectiveFor(reason, detail = "") {
  if (reason !== "local-rejected") return "";
  const value = String(detail || "").split("|", 1)[0].trim();
  for (const [pattern, directive] of REPAIR_RULES) {
    if (pattern.test(value)) return directive.slice(0, MAX_REPAIR_DIRECTIVE_CHARS);
  }
  return "";
}

export function isRepairableRejection(reason, detail = "") {
  return Boolean(repairDirectiveFor(reason, detail));
}
