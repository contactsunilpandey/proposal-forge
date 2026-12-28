"use client";
import { useState } from "react";
import type { ThreadItem } from "./ApplicationPages";
import { ThreadActionDialog, type ThreadAction } from "./ThreadActionDialog";
export function HistoryList({
  threads,
  removedThreads,
  onOpen,
  onRefresh,
  onDeleted,
  onError,
}: {
  threads: ThreadItem[];
  removedThreads: ThreadItem[];
  onOpen: (t: ThreadItem) => void;
  onRefresh: () => void;
  onDeleted: (id: string) => void;
  onError: (s: string) => void;
}) {
  const [selected, setSelected] = useState<ThreadItem>(),
    [action, setAction] = useState<ThreadAction>("rename");
  return (
    <section>
      <h2>Historical proposals</h2>
      {threads.map((t) => (
        <div className="library-row" key={t.id}>
          <span>{t.title}</span>
          <div className="ui-row">
            <button onClick={() => onOpen(t)}>Open proposal</button>
            <button
              onClick={() => {
                setSelected(t);
                setAction("rename");
              }}
            >
              Rename
            </button>
            <button
              onClick={() => {
                setSelected(t);
                setAction("remove");
              }}
            >
              Remove from list
            </button>
            <button
              className="danger-menu-item"
              onClick={() => {
                setSelected(t);
                setAction("delete");
              }}
            >
              Delete permanently
            </button>
          </div>
        </div>
      ))}
      {!threads.length && <p>No proposals yet. Start a new thread.</p>}
      {removedThreads.length > 0 && (
        <details className="removed-proposals">
          <summary>Removed proposals ({removedThreads.length})</summary>
          <p className="ui-muted">
            Restore a proposal to the list or permanently delete all of its data.
          </p>
          {removedThreads.map((thread) => (
            <div className="library-row" key={thread.id}>
              <span>{thread.title}</span>
              <div className="ui-row">
                <button
                  onClick={() => {
                    setSelected(thread);
                    setAction("restore");
                  }}
                >
                  Restore to list
                </button>
                <button
                  className="danger-menu-item"
                  onClick={() => {
                    setSelected(thread);
                    setAction("delete");
                  }}
                >
                  Delete permanently
                </button>
              </div>
            </div>
          ))}
        </details>
      )}
      {selected && (
        <ThreadActionDialog
          thread={selected}
          action={action}
          onClose={() => setSelected(undefined)}
          onError={onError}
          onComplete={(deleted) => {
            const id = selected.id;
            setSelected(undefined);
            if (deleted) onDeleted(id);
            onRefresh();
          }}
        />
      )}
    </section>
  );
}
