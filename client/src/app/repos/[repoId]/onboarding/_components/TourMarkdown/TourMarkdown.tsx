import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";

/**
 * Renders model-written tour markdown. Output is untrusted: raw HTML is skipped,
 * images become inert text (never fetched), links become plain spans (D19).
 */
export function TourMarkdown({ children }: { children?: string | null }) {
  const t = useTranslations("onboarding");
  if (!children) return null;
  return (
    <div className="dd-md" style={{ fontSize: 13.5, lineHeight: 1.6, color: "var(--text-secondary)" }}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ children }) => <span>{children}</span>,
          img: ({ alt }) => <span data-testid="tour-md-image">{alt ? t("markdown.image", { alt }) : t("markdown.imageNoAlt")}</span>,
          p: ({ children }) => <p style={{ margin: "0 0 10px" }}>{children}</p>,
          strong: ({ children }) => (
            <strong style={{ fontWeight: 650, color: "var(--text-primary)" }}>{children}</strong>
          ),
          code: ({ children }) => (
            <code
              className="mono"
              style={{
                fontSize: "0.92em",
                padding: "1px 6px",
                borderRadius: 4,
                background: "var(--bg-hover)",
                color: "var(--accent-text)",
              }}
            >
              {children}
            </code>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
