import { diffLineKind } from "./helpers";
import { s } from "./styles";

const BG = { add: "var(--code-add)", del: "var(--code-del)", hunk: "transparent", ctx: "transparent" } as const;

/** Read-only unified diff with add/del/hunk colouring. */
export function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="mono" style={s.diff}>
      {diff.split("\n").map((l, i) => {
        const k = diffLineKind(l);
        return (
          <div key={i} style={{ background: BG[k], color: k === "hunk" ? "var(--accent-text)" : "inherit" }}>
            {l || " "}
          </div>
        );
      })}
    </pre>
  );
}
