"use client";
/* eslint-disable react-hooks/set-state-in-effect -- Load the document list from the server when its page becomes active. */
import { useEffect, useState } from "react";
import { HistoryList } from "./HistoryList";
import { Dialog } from "./Dialog";
import { DashboardPage } from "./DashboardPage";
import { UserAdminPage } from "./UserAdminPage";
import { AiConfigurationPage } from "./AiConfigurationPage";
export interface ThreadItem {
  id: string;
  title: string;
  owner_id?: string;
  owner_name?: string;
  access?: string;
}
export function ApplicationPages({
  page,
  threads,
  removedThreads,
  onOpen,
  onError,
  theme,
  font,
  onPreferences,
  onRefresh,
  onDeleted,
  user,
}: {
  page: string;
  threads: ThreadItem[];
  removedThreads: ThreadItem[];
  onOpen: (t: ThreadItem) => void;
  onError: (s: string) => void;
  theme: string;
  font: string;
  onPreferences: (theme: string, font: string) => void;
  onRefresh: () => void;
  onDeleted: (id: string) => void;
  user: { displayName: string; email: string; role: string };
}) {
  const [documents, setDocuments] = useState<
      { id: string; file_name: string; document_type: string; owner_name?: string; archived_at?: string | null }[]
    >([]),
    [uploading, setUploading] = useState(false),
    [type, setType] = useState("knowledge_base"),
    [search, setSearch] = useState(""),
    [typeFilter, setTypeFilter] = useState("all"),
    [archiveFilter, setArchiveFilter] = useState("active"),
    [notice, setNotice] = useState("");
  const load = async () => {
    const r = await fetch("/api/library");
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    setDocuments(d.documents || []);
  };
  useEffect(() => {
    if (page === "knowledge") load().catch((e) => onError(e.message));
  }, [page, onError]);
  if (page === "dashboard") return <DashboardPage onOpen={onOpen} onError={onError} />;
  if (page === "users") return user.role === "admin" ? <UserAdminPage onError={onError} /> : <p>Administrator access is required.</p>;
  if (page === "ai-configuration") return user.role === "admin" ? <AiConfigurationPage onError={onError}/> : <p>Administrator access is required.</p>;
  if (page === "settings")
    return (
      <section className="settings-page">
        <h2>Settings</h2>
        <p className="ui-muted">Appearance and reading preferences</p>
        <label>
          Theme
          <select
            value={theme}
            onChange={(e) => onPreferences(e.target.value, font)}
          >
            <option value="dark">Dark violet</option>
            <option value="light">Light violet</option>
          </select>
        </label>
        <label>
          Font size
          <select
            value={font}
            onChange={(e) => onPreferences(theme, e.target.value)}
          >
            <option value="14">Standard</option>
            <option value="16">Comfortable</option>
            <option value="18">Large</option>
          </select>
        </label>
        <section className="review-question">
          <h3>Reading preview</h3>
          <p>
            The proposal retains the agreed recovery targets. Service
            classification will be confirmed during discovery.
          </p>
        </section>
        <p role="status">Preferences are stored on this device.</p>
      </section>
    );
  if (page === "profile")
    return (
      <section className="settings-page">
        <h2>Profile</h2>
        <dl className="profile-details"><div><dt>Name</dt><dd>{user.displayName}</dd></div><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Role</dt><dd>{user.role}</dd></div></dl>
        <div className="ui-row"><a className="button-link" href="/change-password">Change password</a></div>
        <p className="ui-muted">An administrator can change your role or issue an administrative password reset from User administration.</p>
      </section>
    );
  if (page === "history")
    return (
      <HistoryList
        threads={threads}
        removedThreads={removedThreads}
        onOpen={onOpen}
        onRefresh={onRefresh}
        onDeleted={onDeleted}
        onError={onError}
      />
    );
  const filteredDocuments=documents.filter(document=>(!search||document.file_name.toLowerCase().includes(search.toLowerCase()))&&(typeFilter==="all"||document.document_type===typeFilter)&&(archiveFilter==="all"||(archiveFilter==="archived"?Boolean(document.archived_at):!document.archived_at)));
  return (
    <section>
      <h2>Company Knowledge Base</h2>
      <p className="ui-muted">
        Company reference documents available to proposal retrieval.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setUploading(true);
          try {
            const data = new FormData(form);
            const r = await fetch("/api/ingest", {
              method: "POST",
              body: data,
            });
            const result = await r.json();
            if (!r.ok || result.success === false)
              throw new Error(
                result.error ||
                  `Upload incomplete: ${result.summary?.failed || 0} file(s) failed. Successfully uploaded files remain in the library.`,
              );
            setNotice("Documents uploaded.");
            await load();
            form.reset();
          } catch (e) {
            onError(e instanceof Error ? e.message : "Upload failed");
          } finally {
            setUploading(false);
          }
        }}
      >
        <div className="ui-row">
          <label>
            Document type
            <select
              name="docType"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="knowledge_base">Company knowledge</option>
              <option value="commercial">Commercial reference</option>
              <option value="historical_proposal">
                Historical proposal reference
              </option>
            </select>
          </label>
          <label>
            Documents
            <input
              name="files"
              type="file"
              multiple
              required
              disabled={uploading}
            />
          </label>
          <button disabled={uploading} className="primary">
            {uploading ? "Uploading…" : "Upload documents"}
          </button>
        </div>
      </form>
      <p role="status">{notice}</p>
      {uploading && (
        <Dialog title="Uploading company documents" blocking>
          <div className="ui-activity-row">
            <span className="ui-spinner" aria-hidden="true" />
            <p style={{ margin: 0 }}>
              Processing, chunking, and embedding the selected documents…
            </p>
          </div>
          <div
            className="ui-progress-track"
            role="progressbar"
            aria-label="Uploading company documents"
          >
            <div className="ui-progress-indeterminate" />
          </div>
          <p className="ui-muted">Please wait until indexing completes.</p>
        </Dialog>
      )}
      <div className="library-filters"><label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search file names"/></label><label>Type<select value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="all">All types</option><option value="knowledge_base">Company knowledge</option><option value="commercial">Commercial reference</option><option value="historical_proposal">Historical proposal</option></select></label><label>Status<select value={archiveFilter} onChange={e=>setArchiveFilter(e.target.value)}><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select></label></div>
      {filteredDocuments.length===0&&<div className="empty-state"><h3>No matching documents</h3><p>Change the filters or upload a source document.</p></div>}
      {filteredDocuments.map((d) => (
        <div className="library-row" key={d.id}>
          <span>
            {d.file_name}
            <small>{d.document_type === "proposal" ? "historical proposal" : d.document_type.replaceAll("_", " ")}{d.owner_name ? ` · ${d.owner_name}` : ""}{d.archived_at ? " · archived" : ""}</small>
          </span>
          <div className="ui-row"><details>
            <summary>Details</summary>
            <p>Document ID: {d.id}</p>
          </details><button onClick={async()=>{try{const r=await fetch("/api/library",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:d.id,action:d.archived_at?"restore":"archive"})});const result=await r.json();if(!r.ok)throw new Error(result.error);setNotice(`${d.file_name} ${d.archived_at?"restored":"archived"}.`);await load();}catch(error){onError(error instanceof Error?error.message:"Could not update document");}}}>{d.archived_at?"Restore":"Archive"}</button></div>
        </div>
      ))}
    </section>
  );
}
