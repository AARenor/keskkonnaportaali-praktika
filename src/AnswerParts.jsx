import { answerPartsPresentation } from "./answer_parts.js";

function CitedText({ part, sources, Citation }) {
  const citations = Array.isArray(part.citations) ? [...new Set(part.citations)] : [];
  return (
    <>
      {part.text}
      {citations.length ? " " : null}
      {Citation ? citations.map((citation) => (
        <Citation key={citation} number={citation} sources={sources} />
      )) : null}
    </>
  );
}

function answerPartKey(part) {
  return part.id || `${part.role || "part"}:${part.step || ""}:${part.title || ""}:${part.text}`;
}

function PartTitle({ children, headingLevel }) {
  if (!children) return null;
  const Heading = headingLevel === "h4" ? "h4" : "h2";
  return <Heading>{children}</Heading>;
}

function procedureStepHeading(part) {
  const title = typeof part.title === "string" ? part.title.trim() : "";
  return /^Samm\s+\d+[.:]?$/iu.test(title) ? null : part.title;
}

export default function AnswerParts({ answer, sources = [], Citation, headingLevel = "h2" }) {
  const { format, blocks } = answerPartsPresentation(answer);
  if (!blocks.length) return null;
  return (
    <div className={`answer-parts answer-parts--${format}`}>
      {blocks.map((block) => {
        if (block.kind === "steps") {
          return (
            <ol key={answerPartKey(block.parts[0])} aria-label="Protseduuri sammud" className="answer-procedure-steps">
              {block.parts.map((part) => (
                <li key={answerPartKey(part)} value={part.step}>
                  <PartTitle headingLevel={headingLevel}>{procedureStepHeading(part)}</PartTitle>
                  <p><CitedText Citation={Citation} part={part} sources={sources} /></p>
                </li>
              ))}
            </ol>
          );
        }
        const { part } = block;
        return (
          <section key={answerPartKey(part)}>
            <PartTitle headingLevel={headingLevel}>{part.title}</PartTitle>
            <p><CitedText Citation={Citation} part={part} sources={sources} /></p>
          </section>
        );
      })}
    </div>
  );
}
