import * as React from "react";
import { parseRichTextTokens } from "@festita/shared";
import { cn } from "@/lib/utils";

export interface RichTextProps {
  text: string;
  className?: string;
}

/**
 * Renders plain text with automatically detected links and `@handle` mentions.
 */
export function RichText({ text, className }: RichTextProps) {
  const tokens = React.useMemo(() => parseRichTextTokens(text), [text]);
  if (!text) return null;

  return (
    <span className={cn("whitespace-pre-wrap break-words", className)}>
      {tokens.map((tok, i) => {
        if (tok.kind === "link") {
          return (
            <a
              key={i}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="font-semibold underline decoration-current/45 underline-offset-2 transition-opacity hover:opacity-80"
              style={{ color: "var(--community-ink, var(--primary))" }}
            >
              {tok.value}
            </a>
          );
        }
        if (tok.kind === "mention") {
          return (
            <span
              key={i}
              className="font-bold"
              style={{ color: "var(--community-ink, var(--primary))" }}
            >
              {tok.value}
            </span>
          );
        }
        return <React.Fragment key={i}>{tok.value}</React.Fragment>;
      })}
    </span>
  );
}
