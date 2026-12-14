import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/brief.json";
import { ReviewFocusList } from "./ReviewFocusList";

afterEach(cleanup);

describe("ReviewFocusList", () => {
  it("AC-5/33: ordered list, one button per row named by file + line, marker for files outside the diff", () => {
    const onOpen = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={{ brief: messages }}>
        <ReviewFocusList
          diffPaths={["src/a.ts"]}
          onOpen={onOpen}
          items={[
            { file: "src/a.ts", line: 7, reason: "start here" },
            { file: "src/gone.ts", line: 3, reason: "caller" },
          ]}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("list").tagName).toBe("OL");
    expect(screen.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Open src/a.ts at line 7" }));
    expect(onOpen).toHaveBeenCalledWith("src/a.ts", 7);
    expect(screen.getByRole("button", { name: "Open src/gone.ts at line 3" })).toBeDisabled();
    expect(screen.getByText("not in diff")).toBeInTheDocument();
  });
});
