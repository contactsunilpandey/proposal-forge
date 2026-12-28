"use client";
import { Dialog } from "./Dialog";

export function humanizeReviewError(message: string): { title: string; message: string; action: string } {
  const length = message.match(/at most\s+(\d+)\s+character/i) || message.match(/maximum length[^\d]*(\d+)/i);
  if (length) return { title: "Passage edit is too long", message: `Maximum length is ${Number(length[1]).toLocaleString()} characters.`, action: "Shorten the edit before continuing." };
  if (/instruction to the editor/i.test(message)) return { title: "Enter client-facing replacement text", message: "The passage appears to contain editing directions rather than proposal wording.", action: "Replace it with the exact text that should appear in the client document." };
  if (/changed since you opened|reload/i.test(message)) return { title: "A newer review is available", message: "This proposal changed after you opened it.", action: "Reload the saved review before applying further changes." };
  return { title: "Action needs attention", message: message.replace(/\[[\s\S]*\]$/m, "").trim(), action: "Review the highlighted information and try again." };
}

export function FeedbackDialog({ message, onClose }: { message: string; onClose: () => void }) {
  const feedback = humanizeReviewError(message);
  return <Dialog title={feedback.title} onClose={onClose}>
    <div className="feedback-message" role="alert">
      <span aria-hidden="true">!</span>
      <div><p>{feedback.message}</p><p className="ui-muted">{feedback.action}</p></div>
    </div>
    <button className="primary" onClick={onClose}>Dismiss</button>
  </Dialog>;
}
