"use client";
/* eslint-disable react-hooks/set-state-in-effect -- Restore the user's saved sidebar width after hydration. */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  PanelLeft,
  Plus,
  Library,
  History,
  FileText,
  MoreHorizontal,
  LayoutDashboard,
  Users,
  Cpu,
} from "lucide-react";
import type { ThreadItem } from "./ApplicationPages";
import { ThreadActionDialog, type ThreadAction } from "./ThreadActionDialog";
import { Dialog } from "./Dialog";

export function AppSidebar({
  open,
  onToggle,
  page,
  threads,
  active,
  onPage,
  onOpen,
  onNew,
  onRefresh,
  onDeleted,
  onError,
  userRole,
}: {
  open: boolean;
  onToggle: () => void;
  page: string;
  threads: ThreadItem[];
  active?: string;
  onPage: (s: string) => void;
  onOpen: (t: ThreadItem) => void;
  onNew: () => void;
  onRefresh: () => void;
  onDeleted: (id: string) => void;
  onError: (message: string) => void;
  userRole: string;
}) {
  const [width, setWidth] = useState(218);
  const [menu, setMenu] = useState<string>();
  const [menuPosition, setMenuPosition] = useState({ left: 0, top: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<ThreadItem>();
  const [action, setAction] = useState<ThreadAction>("rename");
  const [details, setDetails] = useState<ThreadItem>();
  const [detailsCopied, setDetailsCopied] = useState(false);
  useEffect(() => {
    const saved = Number(localStorage.getItem("proposal-sidebar-width"));
    if (saved >= 180 && saved <= 420) setWidth(saved);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(undefined);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);
  const startResize = (event: ReactPointerEvent) => {
    event.preventDefault();
    const origin = event.clientX;
    const initial = width;
    const move = (next: PointerEvent) =>
      setWidth(Math.min(420, Math.max(180, initial + next.clientX - origin)));
    const finish = (next: PointerEvent) => {
      const resolved = Math.min(
        420,
        Math.max(180, initial + next.clientX - origin),
      );
      setWidth(resolved);
      localStorage.setItem("proposal-sidebar-width", String(resolved));
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
  };
  const menuThread = threads.find((thread) => thread.id === menu);
  return <>
    <aside
      className="app-sidebar"
      data-open={open}
      style={
        open
          ? ({ "--sidebar-width": `${width}px` } as CSSProperties)
          : undefined
      }
    >
      <div className="sidebar-brand">
        {open && <span>Proposal assistant</span>}
        <button
          aria-label="Collapse or expand sidebar"
          aria-expanded={open}
          onClick={onToggle}
        >
          <PanelLeft size={19} />
        </button>
      </div>
      <button
        className="primary sidebar-link"
        onClick={onNew}
        aria-label="New Thread"
      >
        <Plus size={18} />
        {open && "New Thread"}
      </button>
      <nav aria-label="Application pages">
        <button className="sidebar-link" aria-label="Dashboard" aria-current={page === "dashboard" ? "page" : undefined} onClick={() => onPage("dashboard")}>
          <LayoutDashboard size={18} />{open && "Dashboard"}
        </button>
        <button
          className="sidebar-link"
          aria-label="Company Knowledge Base"
          aria-current={page === "knowledge" ? "page" : undefined}
          onClick={() => onPage("knowledge")}
        >
          <Library size={18} />
          {open && "Company Knowledge Base"}
        </button>
        {userRole === "admin" && <button className="sidebar-link" aria-label="User administration" aria-current={page === "users" ? "page" : undefined} onClick={() => onPage("users")}>
          <Users size={18} />{open && "User administration"}
        </button>}
        {userRole === "admin" && <button className="sidebar-link" aria-label="AI configuration" aria-current={page === "ai-configuration" ? "page" : undefined} onClick={() => onPage("ai-configuration")}><Cpu size={18}/>{open&&"AI configuration"}</button>}
        <button
          className="sidebar-link"
          aria-label="Historical proposals"
          aria-current={page === "history" ? "page" : undefined}
          onClick={() => onPage("history")}
        >
          <History size={18} />
          {open && "Historical proposals"}
        </button>
      </nav>
      <hr />
      {open && <p className="ui-muted">Recent proposals</p>}
      <nav className="recent-proposals" aria-label="Recent proposals">
        {threads.map((thread) => (
          <div className="sidebar-thread" key={thread.id}>
            <button
              className="sidebar-link"
              aria-label={thread.title}
              aria-current={active === thread.id ? "page" : undefined}
              onClick={() => onOpen(thread)}
            >
              <FileText size={16} />
              {open && <span>{thread.title}</span>}
            </button>
            {open && (
              <button
                className="thread-menu-button"
                aria-label={`Actions for ${thread.title}`}
                aria-expanded={menu === thread.id}
                onClick={(event) => {
                  if (menu === thread.id) return setMenu(undefined);
                  const bounds = event.currentTarget.getBoundingClientRect();
                  setMenuPosition({ left: Math.max(8, Math.min(bounds.right + 6, window.innerWidth - 181)), top: Math.max(8, Math.min(bounds.top, window.innerHeight - 180)) });
                  setMenu(thread.id);
                }}
              >
                <MoreHorizontal size={18} />
              </button>
            )}
          </div>
        ))}
      </nav>
      {open && (
        <div
          className="sidebar-resize-handle"
          role="separator"
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          onPointerDown={startResize}
        />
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
            setMenu(undefined);
            if (deleted) onDeleted(id);
            onRefresh();
          }}
        />
      )}
      {details && (
        <Dialog title="Workflow details" onClose={() => { setDetails(undefined); setDetailsCopied(false); }}>
          <p className="ui-muted">Proposal ID</p>
          <code className="proposal-id-value">{details.id}</code>
          <div className="ui-row">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(details.id);
                setDetailsCopied(true);
              }}
            >
              {detailsCopied ? "Copied" : "Copy proposal ID"}
            </button>
          </div>
        </Dialog>
      )}
    </aside>
    {menuThread && createPortal(
      <div ref={menuRef} className="thread-popover thread-popover-portal" style={{ left: menuPosition.left, top: menuPosition.top }} role="menu">
        <button role="menuitem" onClick={() => { setMenu(undefined); setDetailsCopied(false); setDetails(menuThread); }}>Workflow details</button>
        <button role="menuitem" onClick={() => { setMenu(undefined); onOpen(menuThread); }}>Open</button>
        <button role="menuitem" onClick={() => { setMenu(undefined); setSelected(menuThread); setAction("rename"); }}>Rename</button>
        <button role="menuitem" onClick={() => { setMenu(undefined); setSelected(menuThread); setAction("remove"); }}>Remove from list</button>
        <button role="menuitem" className="danger-menu-item" onClick={() => { setMenu(undefined); setSelected(menuThread); setAction("delete"); }}>Delete permanently</button>
      </div>,
      document.querySelector(".proposal-app") ?? document.body,
    )}
  </>;
}
