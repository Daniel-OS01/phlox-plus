import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { renderWithProviders } from "../../test/utils";
import DisclaimerModal from "./DisclaimerModal";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
});

it("requires explicit agreement and only remembers the current profile", async () => {
    const first = renderWithProviders(<DisclaimerModal profile="desktop" />);
    await screen.findByRole("checkbox");
    const proceed = screen.getByRole("button", { name: "Continue" });
    expect(proceed).toBeDisabled();
    await userEvent.click(screen.getByText(/^I understand AI/));
    expect(localStorage.getItem("phlox.notice.accepted.desktop")).toBeNull();
    await userEvent.click(proceed);
    first.unmount();
    renderWithProviders(<DisclaimerModal profile="desktop" />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    renderWithProviders(<DisclaimerModal profile="2" />);
    expect(await screen.findByRole("checkbox")).toBeInTheDocument();
});

it("still requires acknowledgement when notice storage is blocked", async () => {
    const read = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (key) {
        if (key.startsWith("phlox.notice.")) throw new DOMException("Blocked");
        return read.call(this, key);
    });
    renderWithProviders(<DisclaimerModal profile="desktop" />);
    expect(await screen.findByRole("checkbox")).not.toBeChecked();
});
