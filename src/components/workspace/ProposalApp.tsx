"use client";
/* eslint-disable react-hooks/set-state-in-effect -- Hydrate URL/device preferences and bridge the existing workflow error channel. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useProposalWorkflow } from "@/components/chat/useProposalWorkflow";
import { HeaderToolbar } from "@/components/chat/HeaderToolbar";
import { ChatTranscript } from "./ChatTranscript";
import { ChatInput } from "@/components/chat/ChatInput";
import { ReviewPage } from "./ReviewPage";
import { AppSidebar } from "./AppSidebar";
import { ApplicationPages, type ThreadItem } from "./ApplicationPages";
import { ProposalDocument } from "./ProposalDocument";
import { Dialog } from "./Dialog";
import { FeedbackDialog } from "./FeedbackDialog";
import { WorkflowProgressBar } from "./WorkflowProgressBar";

export function ProposalApp({ user }: { user: { displayName: string; email: string; role: string } }) {
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string>(),
    [title, setTitle] = useState("New proposal"),
    [threads, setThreads] = useState<ThreadItem[]>([]),
    [removedThreads, setRemovedThreads] = useState<ThreadItem[]>([]),
    [page, setPage] = useState("dashboard"),
    [left, setLeft] = useState(true),
    [right, setRight] = useState(false),
    [menu, setMenu] = useState(false),
    [error, setError] = useState(""),
    [dirty, setDirty] = useState(false),
    [pending, setPending] = useState<(() => void) | null>(null),
    [theme, setTheme] = useState("dark"),
    [font, setFont] = useState("14");
  const w = useProposalWorkflow({
    activeThreadId: active,
    onTitleGenerated: (id, t) => {
      setActive(id);
      setTitle(t);
      setThreads((old) => [
        { id, title: t },
        ...old.filter((x) => x.id !== id),
      ]);
    },
  });
  const reportError = useCallback((s: string) => setError(s), []);
  const loadThreads = useCallback(async () => {
    try {
      const r = await fetch("/api/threads");
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setThreads(d.threads || []);
      setRemovedThreads(d.removedThreads || []);
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Could not load proposals");
    }
  }, [reportError]);
  useEffect(() => {
    loadThreads();
    const url = new URL(window.location.href);
    setActive(url.searchParams.get("threadId") || undefined);
    setPage(url.searchParams.get("page") || "dashboard");
    try {
      const p = JSON.parse(
        localStorage.getItem("proposal-preferences") || "{}",
      );
      if (["dark", "light"].includes(p.theme)) setTheme(p.theme);
      if (["14", "16", "18"].includes(p.font)) setFont(p.font);
    } catch {}
  }, [loadThreads]);
  useEffect(() => {
    const t = threads.find((t) => t.id === active);
    if (t) setTitle(t.title);
  }, [active, threads]);
  function navigate(next: string, id = active) {
    const apply = () => {
      setMenu(false);
      setPage(next);
      setActive(id);
      const url = new URL(window.location.href);
      url.searchParams.set("page", next);
      if (id) url.searchParams.set("threadId", id);
      else url.searchParams.delete("threadId");
      window.history.pushState({}, "", url);
    };
    if (dirty) {
      setPending(() => apply);
    } else apply();
  }
  function navigateWithinReview(next: string) {
    setPage(next);
    const url = new URL(window.location.href);
    url.searchParams.set("page", next);
    const id = active || w.proposalId;
    if (id) url.searchParams.set("threadId", id);
    window.history.pushState({}, "", url);
  }
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (
        event instanceof PointerEvent &&
        accountMenuRef.current?.contains(event.target as Node)
      )
        return;
      setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);
  useEffect(() => {
    const back = () => {
      if (dirty) {
        setError(
          "Unsaved review changes are retained. Save progress before changing pages.",
        );
        return;
      }
      const u = new URL(window.location.href);
      setActive(u.searchParams.get("threadId") || undefined);
      setPage(u.searchParams.get("page") || "dashboard");
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [dirty]);
  const openThread = (t: ThreadItem) => navigate("workspace", t.id);
  const threadDeleted = (id: string) => {
    setThreads((current) => current.filter((thread) => thread.id !== id));
    if (active === id || w.proposalId === id) {
      w.handleNewThread();
      setActive(undefined);
      setTitle("New proposal");
      setPage("workspace");
      window.history.pushState({}, "", window.location.pathname);
    }
  };
  const global = ["dashboard", "users", "ai-configuration", "settings", "profile", "knowledge", "history"].includes(page);
  const kind =
    page === "clarification"
      ? "clarification"
      : page === "manager"
        ? "manager"
        : w.workflowRuntime.waitingFor === "clarifications"
          ? "clarification"
          : "manager";
  const reviewing =
    ["clarification", "manager"].includes(page) ||
    (page === "workspace" && w.workflowRuntime.status === "waiting_for_input");
  const busy = w.isRunningWorkflow || w.isUploading;
  const retryWorkflow = () => {
    setError("");
    w.handleRetryWorkflow();
  };
  const workflowDialog = w.dialogState;
  const setWorkflowDialog = w.setDialogState;
  useEffect(() => {
    if (workflowDialog.isOpen) {
      setError(workflowDialog.message);
      setWorkflowDialog((s) => ({ ...s, isOpen: false }));
    }
  }, [workflowDialog.isOpen, workflowDialog.message, setWorkflowDialog]);
  return (
    <div
      className="proposal-app"
      data-theme={theme}
      style={{ fontSize: font + "px" }}
    >
      <AppSidebar
        open={left}
        onToggle={() => setLeft(!left)}
        userRole={user.role}
        page={page}
        threads={threads}
        active={active}
        onPage={navigate}
        onOpen={openThread}
        onRefresh={loadThreads}
        onDeleted={threadDeleted}
        onError={reportError}
        onNew={() => {
          const action = () => {
            w.handleNewThread();
            setTitle("New proposal");
            setPage("workspace");
            setActive(undefined);
            window.history.pushState({}, "", window.location.pathname);
          };
          if (dirty) setPending(() => action);
          else action();
        }}
      />
      <div className="app-main">
        <header className="app-header">
          <h1>
            {global
              ? {
                  settings: "Settings",
                  profile: "Profile",
                  dashboard: "Dashboard",
                  users: "User administration",
                  "ai-configuration": "AI configuration",
                  knowledge: "Company Knowledge Base",
                  history: "Historical proposals",
                }[page]
              : title}
          </h1>
          {!global && (
            <HeaderToolbar
              embedded
              workflowStage={w.workflowStage}
              statusMessage={w.statusMessage}
              isWorkflowCompleted={w.isWorkflowCompleted}
              isRunningWorkflow={w.isRunningWorkflow}
              aiReview={w.aiReview}
              threadId={active || w.proposalId || undefined}
              onDownloadProposal={w.handleDownloadProposal}
            />
          )}
          <div className="account-menu" ref={accountMenuRef}>
            <button
              aria-label="User menu"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {user.displayName} ▾
            </button>
            {menu && (
              <div className="account-popover">
                <button onClick={() => navigate("profile")}>
                  View profile
                </button>
                <button onClick={() => navigate("settings")}>Settings</button>
                <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; }}>
                  Log out
                </button>
              </div>
            )}
          </div>
        </header>
        {!global && w.workflowRuntime.status === "failed" && (
          <div className="workflow-recovery" role="alert">
            <span>{w.workflowRuntime.message || "Proposal generation stopped before completion."}</span>
            {w.workflowRuntime.canRetry && (
              <button
                type="button"
                disabled={busy}
                onClick={retryWorkflow}
              >
                Retry from checkpoint
              </button>
            )}
          </div>
        )}
        {!global && w.workflowRuntime.status === "running" && w.workflowRuntime.job && (
          <div className="workflow-recovery" role="status">
            <span>{w.workflowRuntime.message || "Background execution is in progress."}</span>
            <button type="button" onClick={w.handleCancelWorkflow}>Cancel safely</button>
          </div>
        )}
        {!global && (
          <WorkflowProgressBar
            progress={w.workflowRuntime.progress}
            status={w.isRunningWorkflow ? "running" : w.workflowRuntime.status}
            executionState={
              w.isRunningWorkflow && w.workflowRuntime.status !== "running"
                ? "direct"
                : w.workflowRuntime.executionState
            }
            statusDetail={w.workflowRuntime.message}
            fallbackMessage={w.statusMessage || w.workflowRuntime.message}
          />
        )}
        {!global && (
          <>
            <nav className="child-navigation" aria-label="Proposal pages">
              {["workspace", "proposal", "chat", "sources"].map((p) => (
                <button
                  key={p}
                  aria-current={page === p ? "page" : undefined}
                  onClick={() => navigate(p)}
                >
                  {p[0].toUpperCase() + p.slice(1)}
                </button>
              ))}
              {w.isWorkflowCompleted && (
                <>
                  <button onClick={() => navigate("clarification")}>
                    Submitted answers
                  </button>
                  <button onClick={() => navigate("manager")}>
                    Review history
                  </button>
                </>
              )}
            </nav>
          </>
        )}
        {error && <FeedbackDialog message={error} onClose={() => setError("")} />}
        <main className={"app-content " + (page === "chat" ? "chat-page" : "")}>
          {global ? (
            <ApplicationPages
              onRefresh={loadThreads}
              onDeleted={threadDeleted}
              user={user}
              page={page}
              threads={threads}
              removedThreads={removedThreads}
              onOpen={openThread}
              onError={reportError}
              theme={theme}
              font={font}
              onPreferences={(t, f) => {
                setTheme(t);
                setFont(f);
                localStorage.setItem(
                  "proposal-preferences",
                  JSON.stringify({ theme: t, font: f }),
                );
              }}
            />
          ) : reviewing ? (
            <ReviewPage
              key={(active || w.proposalId) + kind}
              proposalId={active || w.proposalId || undefined}
              workflow={w}
              kind={kind}
              summary={page === "workspace"}
              onPage={navigateWithinReview}
              onDirty={setDirty}
              onError={reportError}
              reload={w.reloadThread}
            />
          ) : page === "proposal" || page === "sources" ? (
            <ProposalDocument
              draft={w.proposalDraft}
              sources={page === "sources"}
              proposalId={active || w.proposalId || undefined}
              title={title}
              version={w.proposalMetadata.proposalVersion}
              completed={w.isWorkflowCompleted}
              onError={reportError}
            />
          ) : page === "chat" ? (
            w.isWorkflowCompleted ? (
              <ChatTranscript messages={w.messages} />
            ) : (
              <section>
                <h2>Proposal chat</h2>
                <p>Chat opens after final approval and workflow completion.</p>
              </section>
            )
          ) : w.isWorkflowCompleted ? (
            <section className="review-summary">
              <h2>Proposal approved</h2>
              <p>
                Your proposal, sources and review decisions remain available.
              </p>
              <div className="ui-row">
                <button className="primary" onClick={() => navigate("chat")}>
                  Chat about this proposal
                </button>
                <button onClick={w.handleDownloadProposal}>
                  Download proposal
                </button>
              </div>
              <p className="ui-muted">
                A separate Revision Workflow is planned for a future release.
              </p>
            </section>
          ) : (
            <section>
              <h2 className="ui-activity-row">
                {(w.isRunningWorkflow || w.workflowRuntime.status === "running") && (
                  <span className="ui-spinner" aria-hidden="true" />
                )}
                <span>
                  {w.isRunningWorkflow || w.workflowRuntime.status === "running"
                    ? "Preparing your proposal for review"
                    : w.workflowRuntime.status === "failed"
                      ? "Proposal generation stopped"
                      : "Start a proposal"}
                </span>
              </h2>
              <p>
                {w.isRunningWorkflow || w.workflowRuntime.status === "running" || w.workflowRuntime.status === "failed"
                  ? w.workflowRuntime.message || w.statusMessage || "Analyzing uploaded documents and preparing workflow stages…"
                  : "Attach an RFP and optional cost sheet, then describe the proposal you need."}
              </p>
            </section>
          )}
        </main>
        {!global &&
          ((page === "chat" && w.isWorkflowCompleted) ||
            (!w.proposalId && page === "workspace")) && (
            <ChatInput
              {...w}
              onSubmit={
                w.isWorkflowCompleted
                  ? w.handleChatSubmit
                  : w.handleInitialSubmit
              }
              isDisabled={busy}
            />
          )}
      </div>
      <aside className="empty-sidebar" data-open={right}>
        <button
          aria-label={right ? "Collapse right sidebar" : "Expand right sidebar"}
          aria-expanded={right}
          onClick={() => setRight(!right)}
        >
          {right ? "›" : "‹"}
        </button>
      </aside>
      {w.isUploading && (
        <Dialog title="Uploading documents" blocking>
          <div className="ui-activity-row">
            <span className="ui-spinner" aria-hidden="true" />
            <p style={{ margin: 0 }}>
              {w.statusMessage || "Uploading and indexing source documents…"}
            </p>
          </div>
          <div
            className="ui-progress-track"
            role="progressbar"
            aria-label="Uploading documents"
          >
            <div className="ui-progress-indeterminate" />
          </div>
          <p className="ui-muted">
            Please wait while your files are parsed, chunked, and embedded.
          </p>
        </Dialog>
      )}
      {pending && (
        <Dialog
          title="Keep your unfinished work?"
          onClose={() => setPending(null)}
        >
          <p>
            Use Save progress on the review page before leaving, or explicitly
            discard your unsaved changes.
          </p>
          <div className="ui-row">
            <button className="primary" onClick={() => setPending(null)}>
              Stay and save
            </button>
            <button
              onClick={() => {
                setDirty(false);
                pending();
                setPending(null);
              }}
            >
              Discard unsaved changes and leave
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
