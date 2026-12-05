// A question word, a degree/frequency term and a finite modal form a
// grammatical question frame, not three parts of a person's name. This is a
// limited positive vocabulary, not a general Estonian morphology parser.
const FOREST_MEASURE_QUESTION = /^(?:sageli|tihti|harva|kiiresti|aeglaselt|kaua|kaugele|tugevalt|palju|kõvasti|kovasti|kõrge|korge|suur|pikk|vana|jäme|jame|lai|madal|paks|tihe)$/u;
const FOREST_MODAL = /^(?:võib|voib|võivad|voivad|võiks|voiks|võiksid|voiksid|saab|saavad|saaks|saaksid|suudab|suudavad|tohib|tohiks|peab|peavad|peaks|peaksid)$/u;

export function isForestMeasureModalFrame(question, measure, modal) {
  return /^kui$/iu.test(question || "")
    && FOREST_MEASURE_QUESTION.test(measure || "")
    && FOREST_MODAL.test(modal || "");
}
