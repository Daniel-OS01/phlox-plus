import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import SourceEditor from "./SourceEditor";
import { renderWithProviders } from "../../test/utils";

afterEach(cleanup);

const MIXED_SYNTHETIC_TEXT =
  "Section 12 — כותרת ראשונה\nSecond line!";

describe("SourceEditor", () => {
  it("renders an inline dir='auto' editor and applies directly when source is empty", () => {
    const onApply = vi.fn();
    renderWithProviders(
      <SourceEditor rawTranscription={null} onApply={onApply} />,
    );

    const addButton = screen.getByRole("button", { name: "Add source text" });
    expect(addButton).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(addButton);

    const textarea = screen.getByLabelText("Manual encounter source text");
    expect(textarea).toHaveAttribute("dir", "auto");

    const applyButton = screen.getByRole("button", { name: "Apply" });
    expect(applyButton).toBeDisabled();

    // Typing alone does not apply.
    fireEvent.change(textarea, { target: { value: MIXED_SYNTHETIC_TEXT } });
    expect(onApply).not.toHaveBeenCalled();
    expect(applyButton).toBeEnabled();

    fireEvent.click(applyButton);

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(MIXED_SYNTHETIC_TEXT);
    // Editor closes after apply.
    expect(screen.queryByLabelText("Manual encounter source text")).toBeNull();
  });

  it("supports Cancel without invoking onApply and discards the draft", () => {
    const onApply = vi.fn();
    renderWithProviders(
      <SourceEditor rawTranscription="Original source" onApply={onApply} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit source text" }));
    const textarea = screen.getByLabelText("Manual encounter source text");
    fireEvent.change(textarea, { target: { value: "Temporary draft" } });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onApply).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Manual encounter source text")).toBeNull();

    // Reopening restores the committed source text.
    fireEvent.click(screen.getByRole("button", { name: "Edit source text" }));
    expect(screen.getByLabelText("Manual encounter source text")).toHaveValue(
      "Original source",
    );
  });

  it("requires confirmation before replacing non-empty source text and supports canceling the dialog", async () => {
    const onApply = vi.fn();
    renderWithProviders(
      <SourceEditor rawTranscription="Existing transcript" onApply={onApply} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit source text" }));
    const textarea = screen.getByLabelText("Manual encounter source text");
    fireEvent.change(textarea, { target: { value: MIXED_SYNTHETIC_TEXT } });

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    // Confirmation dialog opens; onApply is not called yet.
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Replace source text?")).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();

    // Cancel confirmation keeps editor open with draft intact.
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Manual encounter source text")).toHaveValue(
      MIXED_SYNTHETIC_TEXT,
    );

    // Apply again and confirm replacement.
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(confirmDialog).getByRole("button", { name: "Replace source text" }),
    );

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(MIXED_SYNTHETIC_TEXT);
  });

  it("normalizes whitespace-only replacement of existing source to null after confirmation", async () => {
    const onApply = vi.fn();
    renderWithProviders(
      <SourceEditor rawTranscription="Existing transcript" onApply={onApply} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit source text" }));
    fireEvent.change(screen.getByLabelText("Manual encounter source text"), {
      target: { value: "   \n  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Replace source text" }),
    );

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(null);
  });
});
