const ANSWER_FORMATS = new Set([
  "definition",
  "criteria",
  "conditions",
  "procedure",
  "quantitative",
  "compound",
  "general",
]);

function validPart(part) {
  return part && typeof part === "object"
    && typeof part.text === "string"
    && part.text.trim();
}

export function answerPartsPresentation(answer = {}) {
  const format = ANSWER_FORMATS.has(answer?.format) ? answer.format : "general";
  const usesSteps = format === "procedure" || format === "compound";
  const blocks = [];
  for (const part of Array.isArray(answer?.parts) ? answer.parts : []) {
    if (!validPart(part)) continue;
    if (usesSteps && part.role === "step" && Number.isInteger(part.step) && part.step > 0) {
      const last = blocks.at(-1);
      if (last?.kind === "steps") last.parts.push(part);
      else blocks.push({ kind: "steps", parts: [part] });
    } else {
      blocks.push({ kind: "section", part });
    }
  }
  for (const block of blocks) {
    if (block.kind === "steps") block.parts.sort((a, b) => a.step - b.step);
  }
  return { format, blocks };
}
