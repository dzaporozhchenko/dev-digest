import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import { FindingCard } from "./FindingCard";

// Opening the editor is S6's concern; here we only assert it is requested.
vi.mock("@/components/eval-case-editor", () => ({
  EvalCaseFromFinding: ({ findingId }: { findingId: string }) => <div>eval-editor:{findingId}</div>,
}));

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard turn into eval case (AC-1)", () => {
  const LABEL = "Turn into eval case";

  it("opens the eval editor for an accepted finding from an agent run", () => {
    // accepted + evalEligible => button visible and opens the editor for this finding
    const { container } = renderWithIntl(
      <FindingCard f={{ ...FINDING, accepted_at: "2026-01-01T00:00:00Z" }} defaultExpanded evalEligible />,
    );
    fireEvent.click(screen.getByText(LABEL));
    const editor = screen.getByText("eval-editor:f1");
    expect(editor).toBeInTheDocument();
    // portalled out of the (dimmed) card, so the modal is not trapped under the page
    expect(container.contains(editor)).toBe(false);
  });

  it("shows the button for a dismissed finding", () => {
    // dismissed + evalEligible => button visible
    renderWithIntl(
      <FindingCard f={{ ...FINDING, dismissed_at: "2026-01-01T00:00:00Z" }} defaultExpanded evalEligible />,
    );
    expect(screen.getByText(LABEL)).toBeInTheDocument();
  });

  it("hides the button for an undecided finding", () => {
    // neither accepted nor dismissed => no button
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded evalEligible />);
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
  });

  it("hides the button when the finding has no agent", () => {
    // accepted but not evalEligible (no agent_id) => no button
    renderWithIntl(<FindingCard f={{ ...FINDING, accepted_at: "2026-01-01T00:00:00Z" }} defaultExpanded />);
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
  });
});
