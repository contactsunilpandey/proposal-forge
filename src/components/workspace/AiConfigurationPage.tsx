"use client";
import { useEffect, useState } from "react";
import { ExecutionPolicyPanel } from "./ExecutionPolicyPanel";

type Selection = "configured" | "openai" | "openai-full" | "gemini" | "gemini-full";
type DatabaseCheck = { configured: boolean; compatible: boolean; message: string };
type Data = {
  active: Selection;
  pending: Selection;
  openaiReady: boolean;
  openaiDatabase: DatabaseCheck;
  geminiReady: boolean;
  geminiDatabase: DatabaseCheck;
  geminiEmbeddingDimensions: number;
  profile: {
    provider: string;
    model: string;
    embeddingProvider: string;
    embeddingModel: string;
    embeddingDimensions: number;
    localOnly: boolean;
  };
};

export function AiConfigurationPage({ onError }: { onError: (message: string) => void }) {
  const [data, setData] = useState<Data>();
  const [selected, setSelected] = useState<Selection>("configured");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    fetch("/api/admin/ai-profile")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setData(d);
        setSelected(d.pending);
      })
      .catch((e) => onError(e.message));
  }, [onError]);

  if (!data) {
    return (
      <section>
        <h2>AI configuration</h2>
        <p>Checking profiles and database compatibility…</p>
      </section>
    );
  }

  const options: [Selection, string, string, boolean, DatabaseCheck | null][] = [
    [
      "configured",
      "Local full profile",
      "Configured local chat model, local embeddings and the current 768-dimensional vector store.",
      true,
      null,
    ],
    [
      "gemini",
      "Gemini chat + local embeddings",
      "Gemini 2.5 Flash generation and evaluation with local Nomic embeddings and the current vector store.",
      data.geminiReady,
      null,
    ],
    [
      "gemini-full",
      "Gemini full profile",
      `Gemini 2.5 Flash, gemini-embedding-001 and the assigned ${data.geminiEmbeddingDimensions}-dimensional vector store. Accounts and proposals remain in the primary database. Sources must be ingested into this vector profile before use.`,
      data.geminiReady && data.geminiDatabase.compatible,
      data.geminiDatabase,
    ],
    [
      "openai",
      "OpenAI chat + local embeddings",
      "OpenAI generation and evaluation with local Nomic embeddings and the current vector store.",
      data.openaiReady,
      null,
    ],
    [
      "openai-full",
      "OpenAI full profile",
      "OpenAI generation, text-embedding-3-small and the assigned 1536-dimensional vector store. Accounts and proposals remain in the primary database. Sources must be ingested into this vector profile before use.",
      data.openaiReady && data.openaiDatabase.compatible,
      data.openaiDatabase,
    ],
  ];

  const confirmMessage = (next: Selection) => {
    if (next === "gemini" || next === "gemini-full") {
      return "This profile enables Gemini API calls for all users. Continue?";
    }
    return "This profile enables paid OpenAI API calls for all users. Continue?";
  };

  return (
    <section className="settings-page ai-config-page">
      <h2>AI configuration</h2>
      <p className="ui-muted">
        Choose the complete server profile used by every account. Proposal ownership and sharing are unchanged.
      </p>
      <div className="ai-profile-options">
        {options.map(([id, title, description, enabled, dbCheck]) => (
          <label key={id} data-selected={selected === id} data-disabled={!enabled}>
            <input
              type="radio"
              name="profile"
              checked={selected === id}
              disabled={!enabled}
              onChange={() => setSelected(id)}
            />
            <span>
              <strong>{title}</strong>
              <small>{description}</small>
              {dbCheck && <small>Vector database check: {dbCheck.message}</small>}
            </span>
          </label>
        ))}
      </div>
      <section className="dashboard-detail">
        <h3>Currently active profile</h3>
        <dl>
          <div>
            <dt>Provider</dt>
            <dd>{data.profile.provider}</dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>{data.profile.model}</dd>
          </div>
          <div>
            <dt>Embeddings</dt>
            <dd>
              {data.profile.embeddingProvider} · {data.profile.embeddingModel} · {data.profile.embeddingDimensions} dimensions
            </dd>
          </div>
          <div>
            <dt>Cost mode</dt>
            <dd>{data.profile.localOnly ? "Local only" : "Paid provider enabled"}</dd>
          </div>
        </dl>
      </section>
      <ExecutionPolicyPanel onError={onError} />
      {!data.geminiReady && <p role="status">Gemini profiles require GEMINI_API_KEY on the server.</p>}
      {!data.geminiDatabase.configured && (
        <p role="status">
          The full Gemini profile requires GEMINI_VECTOR_DATABASE_URL on the server. Configure it once; future switching happens here.
        </p>
      )}
      {!data.openaiReady && <p role="status">OpenAI profiles require OPENAI_API_KEY on the server.</p>}
      {!data.openaiDatabase.configured && (
        <p role="status">
          The full OpenAI profile requires OPENAI_VECTOR_DATABASE_URL on the server. Configure it once; future switching happens here.
        </p>
      )}
      {data.pending !== data.active && (
        <p role="status">A profile change is staged. Restart the application when no workflow is running to activate it.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      <button
        className="primary"
        disabled={selected === data.pending || busy}
        onClick={async () => {
          if (selected !== "configured" && !window.confirm(confirmMessage(selected))) return;
          setBusy(true);
          setNotice("");
          try {
            const r = await fetch("/api/admin/ai-profile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ selection: selected }),
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d.error);
            setData((current) => (current ? { ...current, pending: d.pending } : current));
            setNotice(
              d.restartRequired
                ? "Profile staged. Restart the application to activate it."
                : "This profile is already active.",
            );
          } catch (e) {
            onError(e instanceof Error ? e.message : "Could not update AI profile.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Validating…" : "Stage selected profile"}
      </button>
    </section>
  );
}
