"use client";
import { useState } from "react";
import { Dialog } from "./Dialog";

export function ReviewExportButton({ text }: { text: string }) {
  const [preview, setPreview] = useState(false), [status, setStatus] = useState("");
  if (process.env.NODE_ENV === "production") return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setStatus("Review package copied. Paste it into ChatGPT with Ctrl+V."); }
    catch { setPreview(true); setStatus("Clipboard access was blocked. Copy the package from the preview."); }
  };
  return <>
    <button type="button" onClick={copy}>Copy questions for ChatGPT</button>
    <button type="button" onClick={() => setPreview(true)}>Preview export</button>
    {status && <span role="status">{status}</span>}
    {preview && <Dialog title="Review package for ChatGPT" onClose={() => setPreview(false)}><p>Copy all text below and paste it into ChatGPT.</p><textarea className="review-export-preview" aria-label="Review package text" readOnly value={text} rows={20} /><div className="ui-row"><button type="button" onClick={copy}>Copy to clipboard</button><button type="button" onClick={() => setPreview(false)}>Done</button></div></Dialog>}
  </>;
}
