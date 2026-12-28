"use client";
import { useEffect, useRef } from "react";
export function Dialog({
  title,
  children,
  onClose,
  blocking = false,
}: {
  title: string;
  children: React.ReactNode;
  onClose?: () => void;
  blocking?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="ui-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!blocking) onClose?.();
      }}
    >
      <div className="ui-row">
        <h2>{title}</h2>
        {!blocking && (
          <button onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        )}
      </div>
      {children}
    </dialog>
  );
}
