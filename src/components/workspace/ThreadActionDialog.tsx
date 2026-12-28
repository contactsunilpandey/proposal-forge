"use client";
import { useState } from "react";
import type { ThreadItem } from "./ApplicationPages";
import { Dialog } from "./Dialog";

export type ThreadAction = "rename" | "remove" | "restore" | "delete";

export function ThreadActionDialog({
  thread,
  action,
  onClose,
  onComplete,
  onError,
}: {
  thread: ThreadItem;
  action: ThreadAction;
  onClose: () => void;
  onComplete: (deleted: boolean) => void;
  onError: (message: string) => void;
}) {
  const [title, setTitle] = useState(thread.title);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const permanentlyDeleting = action === "delete";
  async function apply() {
    setBusy(true);
    try {
      const response = await fetch("/api/threads/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: thread.id,
          action,
          title: action === "rename" ? title : thread.title,
          confirmation,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update proposal");
      onComplete(permanentlyDeleting);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not update proposal");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={
        action === "rename"
          ? "Rename proposal"
          : action === "restore"
            ? "Restore proposal to the list?"
          : permanentlyDeleting
            ? "Delete proposal permanently?"
            : "Remove proposal from history?"
      }
      onClose={onClose}
      blocking={busy}
    >
      {action === "rename" ? (
        <label>
          Proposal title
          <input value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
      ) : action === "restore" ? (
        <p>Restore “{thread.title}” to Recent proposals and proposal history?</p>
      ) : permanentlyDeleting ? (
        <div className="danger-confirmation">
          <p>
            This permanently deletes the proposal, its chat, review and workflow
            history, and every saved checkpoint. It cannot be recovered.
          </p>
          <label>
            Enter <strong>{thread.title}</strong> to confirm
            <input
              autoFocus
              aria-label="Proposal title confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
            />
          </label>
        </div>
      ) : (
        <p>
          Remove “{thread.title}” from the proposal list? Stored workflow
          checkpoints are retained.
        </p>
      )}
      <button
        className={permanentlyDeleting ? "danger" : "primary"}
        disabled={
          busy ||
          (action === "rename" && !title.trim()) ||
          (permanentlyDeleting && confirmation !== thread.title)
        }
        onClick={apply}
      >
        {busy
          ? permanentlyDeleting
            ? "Deleting…"
            : "Saving…"
          : action === "rename"
            ? "Save title"
            : action === "restore"
              ? "Restore to list"
            : permanentlyDeleting
              ? "Delete permanently"
              : "Remove from list"}
      </button>
    </Dialog>
  );
}
