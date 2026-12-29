import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProposalSetupWizard } from "./ProposalSetupWizard";

function renderWizard(onSubmit = vi.fn()) {
  const file = new File(["synthetic RFP"], "orion-rfp.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const result = render(<ProposalSetupWizard input="Emphasize resilience" setInput={vi.fn()} attachedFiles={[file]} proposalMetadata={{ clientName: "Orion Vale", supplierName: "Supplier", proposalVersion: "1.0" }} setProposalMetadata={vi.fn()} fileInputRef={createRef<HTMLInputElement>()} handleFileAttach={vi.fn()} removeFile={vi.fn()} onSubmit={onSubmit} isDisabled={false} isUploading={false} isRunningWorkflow={false}/>);
  return { ...result, onSubmit };
}

describe("proposal setup sequence", () => {
  it("collects instructions before files and starts only from step three", () => {
    const { onSubmit } = renderWizard();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Generation instructions" })).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "RFP and source documents" })).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    const start = screen.getByRole("button", { name: "Upload files and start proposal" });
    expect(start.getAttribute("type")).toBe("submit");
    fireEvent.submit(start.closest("form")!);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("guards native form submission until the final step", () => {
    const { container, onSubmit } = renderWizard();
    const form = container.querySelector("form")!;
    fireEvent.submit(form);
    expect(screen.getByRole("heading", { name: "Generation instructions" })).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.submit(form);
    expect(screen.getByRole("heading", { name: "RFP and source documents" })).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("accepts markdown sample files in the source picker", () => {
    const { container } = renderWizard();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const fileInput = container.querySelector('input[type="file"]');
    expect(fileInput?.getAttribute("accept")).toContain(".md");
  });
});
