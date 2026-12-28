import React from "react";

// Markdown is rendered as React text nodes: authored HTML is never executed.
function Inline({ text }: { text: string }) {
  return (
    <>
      {text
        .split(
          /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g,
        )
        .map((part, i) => {
          if (part.startsWith("***"))
            return (
              <strong key={i}>
                <em>{part.slice(3, -3)}</em>
              </strong>
            );
          if (part.startsWith("**"))
            return <strong key={i}>{part.slice(2, -2)}</strong>;
          if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
          const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
          if (link)
            return (
              <a
                key={i}
                href={link[2]}
                rel="noopener noreferrer"
                target="_blank"
              >
                {link[1]}
              </a>
            );
          return part;
        })}
    </>
  );
}
export function RichContent({ value }: { value: string }) {
  return (
    <div className="nw-prose">
      {value.split("\n").map((line, i) => {
        if (line.startsWith("### "))
          return (
            <h3 key={i}>
              <Inline text={line.slice(4)} />
            </h3>
          );
        if (line.startsWith("## "))
          return (
            <h2 key={i}>
              <Inline text={line.slice(3)} />
            </h2>
          );
        if (line.startsWith("# "))
          return (
            <h2 key={i}>
              <Inline text={line.slice(2)} />
            </h2>
          );
        if (line.startsWith("> "))
          return (
            <blockquote key={i}>
              <Inline text={line.slice(2)} />
            </blockquote>
          );
        if (line.startsWith("- "))
          return (
            <p key={i}>
              • <Inline text={line.slice(2)} />
            </p>
          );
        return line.trim() ? (
          <p key={i}>
            <Inline text={line} />
          </p>
        ) : null;
      })}
    </div>
  );
}
