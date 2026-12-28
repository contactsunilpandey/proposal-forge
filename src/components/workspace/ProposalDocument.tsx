"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Check, Copy, Download, FileText, Search } from "lucide-react";
import type { ProposalDraft } from "@/lib/workflow/state";
import type { ProposalBlock } from "@/lib/proposal/structured-content";
function DataTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return (
    <div className="document-table">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Block({ block: b }: { block: ProposalBlock }) {
  switch (b.type) {
    case "paragraph":
      return (
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{b.text}</ReactMarkdown>
      );
    case "bullets":
      return (
        <ul>
          {b.items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      );
    case "table":
      return (
        <section>
          {b.title && <h3>{b.title}</h3>}
          <DataTable headers={b.headers} rows={b.rows} />
        </section>
      );
    case "commercial":
      return (
        <section>
          {b.pendingReason && <p>{b.pendingReason}</p>}
          {b.tables.map((t) => (
            <section key={t.tableId}>
              <h3>{t.title}</h3>
              <p className="ui-muted">
                {b.sourceFileName} · {t.sheetName} · {t.range}
              </p>
              <DataTable headers={t.headers} rows={t.rows} />
            </section>
          ))}
        </section>
      );
    case "requirements":
      return (
        <DataTable
          headers={["Requirement", "Response", "Status"]}
          rows={b.items.map((x) => [
            x.id + " · " + x.requirement,
            x.response,
            x.status,
          ])}
        />
      );
    case "risks":
      return (
        <DataTable
          headers={["Risk", "Impact", "Mitigation", "Owner"]}
          rows={b.items.map((x) => [
            x.risk,
            x.impact,
            x.mitigation,
            x.owner || "—",
          ])}
        />
      );
    case "milestones":
      return (
        <DataTable
          headers={["Phase", "Timing", "Deliverables", "Dependencies"]}
          rows={b.items.map((x) => [
            x.phase,
            x.timing,
            x.deliverables.join("; "),
            x.dependencies.join("; "),
          ])}
        />
      );
    case "assumptions":
      return (
        <ul>
          {b.items.map((x, i) => (
            <li key={i}>
              <strong>{x.category}: </strong>
              {x.statement}
            </li>
          ))}
        </ul>
      );
  }
}
export function ProposalDocument({
  draft,
  sources = false,
  proposalId,
  title = "Business Proposal",
  version = "1.0",
  completed = false,
  onError,
}: {
  draft: ProposalDraft | null;
  sources?: boolean;
  proposalId?: string;
  title?: string;
  version?: string;
  completed?: boolean;
  onError?: (message: string) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const [activity, setActivity] = useState<"docx" | "copy" | "pdf" | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [sectionCopied, setSectionCopied] = useState("");
  const [outlineSearch, setOutlineSearch] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const status = completed ? "Approved" : "Draft — not approved";
  const fileBase =
    `${title}-${version}-${completed ? "FINAL" : "INTERNAL-DRAFT"}`
      .replace(/[^a-z0-9._-]+/gi, "-")
      .replace(/^-+|-+$/g, "") || "proposal-INTERNAL-DRAFT";
  async function downloadDocx() {
    if (!proposalId) return;
    setActivity("docx");
    try {
      const response = await fetch(
        `/api/proposal/${encodeURIComponent(proposalId)}/export?mode=${completed ? "final" : "draft"}`,
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not prepare the Word document.");
      }
      downloadBlob(await response.blob(), `${fileBase}.docx`);
    } catch (error) {
      onError?.(
        error instanceof Error
          ? error.message
          : "Could not download the proposal draft.",
      );
    } finally {
      setActivity(null);
    }
  }
  async function copyProposal() {
    if (!contentRef.current) return;
    setActivity("copy");
    try {
      const plain =
        contentRef.current.innerText || contentRef.current.textContent || "";
      const html = `<article><h1>${escapeHtml(title)}</h1>${contentRef.current.innerHTML}</article>`;
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([plain], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(plain);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onError?.(
        "The browser could not copy the proposal. Check clipboard permission and try again.",
      );
    } finally {
      setActivity(null);
    }
  }
  async function downloadPdf() {
    if (!contentRef.current) return;
    setActivity("pdf");
    const printable = contentRef.current.cloneNode(true) as HTMLElement;
    try {
      const { jsPDF } = await import("jspdf");
      printable.className = "proposal-pdf-source";
      printable.insertAdjacentHTML(
        "afterbegin",
        `<h1>${escapeHtml(title)}</h1><p><strong>${escapeHtml(status)}</strong> · Version ${escapeHtml(version)}</p>`,
      );
      document.body.appendChild(printable);
      const pdf = new jsPDF({
        unit: "mm",
        format: "a4",
        orientation: "portrait",
      });
      await pdf.html(printable, {
        autoPaging: "text",
        margin: [12, 12, 14, 12],
        width: 186,
        windowWidth: 900,
        html2canvas: { backgroundColor: "#ffffff", scale: 0.75 },
      });
      pdf.save(`${fileBase}.pdf`);
    } catch {
      onError?.(
        "The browser could not prepare the PDF. Download the Word draft instead.",
      );
    } finally {
      printable.remove();
      setActivity(null);
    }
  }
  async function copySection(key: string, heading: string) {
    const section = sectionRefs.current[key];
    if (!section) return;
    try {
      const copy = section.cloneNode(true) as HTMLElement;
      copy.querySelector(".section-copy")?.remove();
      await navigator.clipboard.writeText(
        copy.innerText || copy.textContent || heading,
      );
      setSectionCopied(key);
      window.setTimeout(() => setSectionCopied(""), 2000);
    } catch {
      onError?.("The browser could not copy this section. Check clipboard permission and try again.");
    }
  }
  const sections = Object.entries(draft || {});
  const visibleOutline = sections.filter(([key, section]) =>
    `${section.title || key} ${section.summary || ""}`
      .toLowerCase()
      .includes(outlineSearch.toLowerCase()),
  );
  useEffect(() => {
    const container = contentRef.current?.closest(".app-content");
    if (!container) return;
    const update = () => setScrolled(container.scrollTop > 140);
    update();
    container.addEventListener("scroll", update, { passive: true });
    return () => container.removeEventListener("scroll", update);
  }, [draft, sources]);
  const goToTop = () =>
    contentRef.current
      ?.closest(".app-content")
      ?.scrollTo({ top: 0, behavior: "smooth" });
  return (
    <>
      <div className="proposal-page-heading">
        <div>
          <h2>{sources ? "Proposal sources" : "Generated proposal"}</h2>
          {draft && !sources && (
            <p>
              <span
                className={`document-status ${completed ? "approved" : "draft"}`}
              >
                {status}
              </span>
              <span className="ui-muted">
                Version {version} ·{" "}
                {completed
                  ? "This export reflects the approved final checkpoint."
                  : "Watermarked internal draft — not for client delivery."}
              </span>
            </p>
          )}
        </div>
        {draft && !sources && (
          <div
            className="proposal-actions"
            aria-label="Proposal export actions"
          >
            <button
              className="primary"
              disabled={!proposalId || activity !== null}
              onClick={downloadDocx}
            >
              <Download size={16} />
              {activity === "docx"
                ? "Preparing Word…"
                : `Download ${completed ? "final" : "internal draft"} DOCX`}
            </button>
            <button disabled={activity !== null} onClick={copyProposal}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? "Copied" : "Copy proposal"}
            </button>
            <button disabled={activity !== null} onClick={downloadPdf}>
              <FileText size={16} />
              {activity === "pdf" ? "Preparing PDF…" : "Download PDF"}
            </button>
          </div>
        )}
      </div>
      {!draft && <p>The proposal will appear after drafting.</p>}
      {draft && !sources && sections.length > 1 && (
        <aside
          className="proposal-outline"
          aria-label="Proposal outline"
          data-compact={scrolled}
        >
          <label>
            <Search size={15} />
            <input
              aria-label="Search proposal sections"
              placeholder="Find a section"
              value={outlineSearch}
              onChange={(event) => setOutlineSearch(event.target.value)}
            />
          </label>
          <nav>
            {visibleOutline.map(([key, section]) => (
              <button
                key={key}
                onClick={() => sectionRefs.current[key]?.scrollIntoView({ behavior: "smooth", block: "start" })}
              >
                {section.title || key}
              </button>
            ))}
            {!visibleOutline.length && <span>No matching section</span>}
          </nav>
        </aside>
      )}
      <div ref={contentRef} className="proposal-document-content">
        {sections.map(([key, s]) => (
          <section
            className="review-question proposal-section"
            key={key}
            ref={(element) => { sectionRefs.current[key] = element; }}
          >
            <header>
              <h3>{s.title || key}</h3>
              {!sources && (
                <button
                  className="section-copy"
                  onClick={() => copySection(key, s.title || key)}
                  aria-label={`Copy ${s.title || key}`}
                >
                  {sectionCopied === key ? <Check size={14} /> : <Copy size={14} />}
                  {sectionCopied === key ? "Copied" : "Copy section"}
                </button>
              )}
            </header>
            {sources ? (
              (s.evidence || []).map((e, i) => (
                <blockquote key={i}>
                  <p>{e.excerpt}</p>
                  <small>
                    {e.fileName} · {e.sectionTitle || e.worksheetName || ""}{" "}
                    {e.cellRange || ""}
                    {e.pageNumber ? " · Page " + e.pageNumber : ""} · Version{" "}
                    {e.version}
                  </small>
                </blockquote>
              ))
            ) : (
              <>
                {s.summary && <p>{s.summary}</p>}
                {s.blocks?.map((b, i) => (
                  <Block key={i} block={b} />
                ))}
              </>
            )}
          </section>
        ))}
      </div>
      {draft && !sources && scrolled && (
        <button className="proposal-go-top" onClick={goToTop} aria-label="Go to top">
          <ArrowUp size={18} />
          <span>Top</span>
        </button>
      )}
    </>
  );
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
