"use client";
/* eslint-disable react-hooks/set-state-in-effect -- Hydrate checkpoint-backed editor state when the selected server record changes. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  canonical,
  emptyReviewDraft,
  type ReviewDraft,
  type SavedReview,
} from "@/lib/workflow/review-draft";

export function useReviewDraft(
  id: string | undefined,
  kind: "clarification" | "manager",
  initial: ReviewDraft,
  revision: string,
  reportError: (message: string) => void,
) {
  const [draft, setDraft] = useState<ReviewDraft>(initial),
    [saved, setSaved] = useState<SavedReview>(),
    [basis, setBasis] = useState(""),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [loadError, setLoadError] = useState("");
  const [baseline, setBaseline] = useState("");
  const initialRef = useRef(initial);
  useEffect(() => {
    initialRef.current = initial;
  }, [initial]);
  const dirty = ready && canonical(draft) !== baseline;
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!id) return;
    setReady(false);
    setLoadError("");
    const res = await fetch("/api/proposal/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ proposalId: id, kind, action: "load" }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (signal?.aborted) return;
    if (!res.ok) throw new Error(data.error || `Failed to load saved review (HTTP ${res.status}).`);
    const next = data.saved?.draft || initialRef.current || emptyReviewDraft();
    setBasis(data.basis);
    setSaved(data.saved);
    setDraft(next);
    setBaseline(canonical(next));
    setReady(true);
  }, [id, kind]);
  useEffect(() => {
    const controller = new AbortController();
    setReady(false);
    setLoadError("");
    setSaved(undefined);
    setDraft(initialRef.current);
    load(controller.signal).catch((e) => {
      if (controller.signal.aborted) return;
      const message = e instanceof Error && e.message ? e.message : "Could not load saved review.";
      setLoadError(message);
      reportError(message);
    });
    return () => controller.abort();
  }, [load, revision, reportError]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function command(action: "save" | "submit" | "continue") {
    if (!id || !ready || busy) return false;
    setBusy(true);
    try {
      const res = await fetch("/api/proposal/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId: id, kind, action, basis, draft }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error([data.error, ...(data.details || [])].join("\n"));
      if (action !== "continue") await load();
      return true;
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Could not save your work.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const saveShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty && !busy) void command("save");
      }
    };
    window.addEventListener("keydown", saveShortcut);
    return () => window.removeEventListener("keydown", saveShortcut);
  });
  return { draft, setDraft, saved, dirty, busy, ready, loadError, command, load };
}
