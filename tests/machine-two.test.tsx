import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "../app/page";

describe("Machine 2 interface", () => {
  it("switches selected tabs and shows matching controls without calculations", () => {
    render(<Home />);

    const conversionTab = screen.getByRole("tab", { name: "Convert" });
    expect(conversionTab.getAttribute("aria-selected")).toBe("true");
    expect(conversionTab.classList.contains("is-active")).toBe(true);
    expect(
      screen.getByRole("heading", { name: "Convert a decimal number" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Convert" })).toHaveProperty(
      "disabled",
      true,
    );

    const roundingTab = screen.getByRole("tab", { name: "Rounding" });
    fireEvent.click(roundingTab);
    expect(roundingTab.getAttribute("aria-selected")).toBe("true");
    expect(roundingTab.classList.contains("is-active")).toBe(true);
    expect(
      screen.getByRole("heading", { name: "Round a value" }),
    ).toBeTruthy();
    const roundingPanel = screen.getByRole("tabpanel", { name: "Rounding" });
    fireEvent.change(within(roundingPanel).getByLabelText("Input format"), {
      target: { value: "Binary32 bit pattern" },
    });
    expect(screen.getByPlaceholderText("Enter 32 binary digits")).toBeTruthy();
    expect(screen.getByLabelText("Target precision")).toHaveProperty(
      "type",
      "number",
    );
    for (const mode of [
      "Round to nearest, ties to even",
      "Round toward zero",
      "Round toward positive infinity",
      "Round toward negative infinity",
    ]) {
      expect(screen.getByRole("rowheader", { name: mode })).toBeTruthy();
    }
    expect(
      screen.getByRole("button", { name: "Preview rounding" }),
    ).toHaveProperty("disabled", true);

    const arithmeticTab = screen.getByRole("tab", { name: "Arithmetic" });
    fireEvent.click(arithmeticTab);
    expect(arithmeticTab.getAttribute("aria-selected")).toBe("true");
    expect(arithmeticTab.classList.contains("is-active")).toBe(true);
    expect(screen.getByLabelText("First operand format")).toBeTruthy();
    expect(screen.getByLabelText("Second operand format")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("First operand format"), {
      target: { value: "IEEE-754 hex" },
    });
    expect(
      screen.getByPlaceholderText("Enter an IEEE-754 hex value"),
    ).toBeTruthy();
    expect(
      screen.getByText("Align binary points by matching exponents"),
    ).toBeTruthy();
    const additionSteps = within(
      screen.getByRole("region", { name: "Addition steps" }),
    ).getAllByRole("listitem");
    expect(
      additionSteps.map(
        (step) => step.querySelector(".step-name")?.textContent,
      ),
    ).toEqual([
      "Align binary points by matching exponents",
      "Add significands",
      "Normalize result and check for overflow/underflow",
      "Round and renormalize if necessary",
    ]);
    fireEvent.change(screen.getByLabelText("Operation"), {
      target: { value: "Multiplication" },
    });
    expect(
      screen.getByRole("heading", { name: "Multiplication steps" }),
    ).toBeTruthy();
    expect(screen.getByText("Multiply significands")).toBeTruthy();
    const multiplicationSteps = within(
      screen.getByRole("region", { name: "Multiplication steps" }),
    ).getAllByRole("listitem");
    expect(
      multiplicationSteps.map(
        (step) => step.querySelector(".step-name")?.textContent,
      ),
    ).toEqual([
      "Add exponents (E1 + E2 - 127 for biased exponents)",
      "Multiply significands",
      "Normalize result and check for overflow/underflow",
      "Round and renormalize if necessary",
      "Determine the result sign from the operand signs",
    ]);
    expect(
      screen.getByRole("button", { name: "Multiply values" }),
    ).toHaveProperty("disabled", true);
  });
});
