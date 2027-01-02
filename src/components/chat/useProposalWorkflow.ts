// src/components/chat/useProposalWorkflow.ts

"use client";

import { useState, useRef, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import type { GapDecision, ProposalGap } from "@/lib/workflow/gap-analysis";
import type {
  ProposalQualityReport,
  QualityFindingResolution,
  RequirementSectionOverride,
} from "@/lib/proposal/quality-gate";
import type { ProposalMetadata } from "@/lib/workflow/state";
import type {
  EditorialDecision,
  EditorialResolutions,
} from "@/lib/proposal/editorial-resolution";
import type {
  EditorialCycleState,
  EditorialReviewReport,
} from "@/lib/proposal/editorial-review";
import type { WorkflowProgress } from "@/lib/workflow/workflow-progress";
import type { WorkflowExecutionState } from "@/lib/workflow/workflow-status";

export interface Message {
  id?: string;
  role: "user" | "assistant" | "system";
  content: string;
}

interface UseProposalWorkflowProps {
  activeThreadId?: string;
  onTitleGenerated?: (threadId: string, title: string) => void;
}

interface IngestFileResult {
  documentId: string;
  name: string;
  success: boolean;
  error?: string;
}

interface IngestResponse {
  success: boolean;
  partialSuccess?: boolean;
  files: IngestFileResult[];
  docIds: string[];
  error?: string;
}

export interface WorkflowRuntimeState {
  status:
    "not_started" | "running" | "waiting_for_input" | "failed" | "completed";
  executionState?: WorkflowExecutionState;
  currentNode?: string | null;
  message?: string;
  waitingFor?: "clarifications" | "manager_review" | null;
  canRetry?: boolean;
  error?: { message: string; requestId?: string; occurredAt?: string } | null;
  job?: { id: string; status: string; action: string; attempt: number; errorCode?: string | null; diagnostic?: { node?: string; signal?: string; httpStatus?: number; reason?: string } | null } | null;
  progress?: WorkflowProgress | null;
}

export function isRecoverableWorkflowState(
  workflow: WorkflowRuntimeState | null | undefined,
): boolean {
  return Boolean(
    workflow &&
    ["running", "waiting_for_input", "completed"].includes(workflow.status),
  );
}

export function useProposalWorkflow(props?: UseProposalWorkflowProps) {
  const { activeThreadId, onTitleGenerated } = props || {};

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [proposalMetadata, setProposalMetadata] = useState<ProposalMetadata>({
    proposalVersion: "1.0",
  });

  // Progress & Pipeline States
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [workflowStage, setWorkflowStage] = useState<number>(1);
  const [isRunningWorkflow, setIsRunningWorkflow] = useState(false);
  const [isWorkflowCompleted, setIsWorkflowCompleted] = useState(false);
  const [workflowRuntime, setWorkflowRuntime] = useState<WorkflowRuntimeState>({
    status: "not_started",
  });

  // Guards and synchronized ID tracking
  const isExecutingRef = useRef(false);
  const retryInProgressRef = useRef(false);
  const currentProposalIdRef = useRef<string | null>(null); // Synchronous ref to prevent race conditions

  // HITL States
  const [clarificationQuestions, setClarificationQuestions] = useState<
    string[]
  >([]);
  const [classifiedGaps, setClassifiedGaps] = useState<ProposalGap[]>([]);
  const [clarificationGapIds, setClarificationGapIds] = useState<string[]>([]);
  const [gapDecisions, setGapDecisions] = useState<Record<string, GapDecision>>(
    {},
  );
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>({});
  const [proposalDraft, setProposalDraft] = useState<Record<
    string,
    any
  > | null>(null);
  const [aiReview, setAiReview] = useState<any | null>(null);
  const [qualityReport, setQualityReport] =
    useState<ProposalQualityReport | null>(null);
  const [editorialResolutions, setEditorialResolutions] =
    useState<EditorialResolutions>({});
  const [editorialReview, setEditorialReview] =
    useState<EditorialReviewReport | null>(null);
  const [editorialCycle, setEditorialCycle] = useState<EditorialCycleState>({
    completed: 0,
    maximum: 2,
    limitReached: false,
  });
  const [requirementSectionOverrides, setRequirementSectionOverrides] =
    useState<Record<string, RequirementSectionOverride>>({});
  const [qualityFindingResolutions, setQualityFindingResolutions] = useState<
    Record<string, QualityFindingResolution>
  >({});
  const [managerFeedback, setManagerFeedback] = useState<Record<
    string,
    string
  > | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);

  // Identifiers
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [docIds, setDocIds] = useState<string[]>([]);

  // Dialog State
  const [dialogState, setDialogState] = useState({
    isOpen: false,
    title: "",
    message: "",
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1 & 2: Handle New Thread selection vs Existing Thread click
  useEffect(() => {
    if (!activeThreadId) {
      // 1. New Thread: Reset all state
      currentProposalIdRef.current = null;
      setProposalId(null);
      setMessages([]);
      setWorkflowStage(1);
      setIsWorkflowCompleted(false);
      setProposalDraft(null);
      setAiReview(null);
      setQualityReport(null);
      setEditorialReview(null);
      setEditorialResolutions({});
      setEditorialCycle({ completed: 0, maximum: 2, limitReached: false });
      setRequirementSectionOverrides({});
      setQualityFindingResolutions({});
      setExportUrl(null);
      setStatusMessage("");
      setWorkflowRuntime({ status: "not_started" });
      setClassifiedGaps([]);
      setClarificationGapIds([]);
      setGapDecisions({});
      return;
    }

    // BLOCKER GUARD:
    // Do not load thread data if the activeThreadId matches our current in-memory proposal
    // or if a workflow is actively executing.
    if (
      activeThreadId === currentProposalIdRef.current ||
      isExecutingRef.current
    ) {
      return;
    }

    // Update synchronized ref
    currentProposalIdRef.current = activeThreadId;

    // 2. Existing Thread: Fetch historical checkpoint and message data
    const loadThreadData = async () => {
      try {
        setIsRunningWorkflow(true);
        setStatusMessage("Loading proposal thread...");

        const res = await fetch(`/api/threads/${activeThreadId}`);
        if (!res.ok) throw new Error("Failed to load thread");

        const data = await res.json();
        const activeId = data.threadId || activeThreadId;

        currentProposalIdRef.current = activeId;
        setProposalId(activeId);
        setMessages(data.messages || []);
        setProposalMetadata(
          data.proposalMetadata || { proposalVersion: "1.0" },
        );
        setProposalDraft(data.proposalDraft);
        setAiReview(data.aiReview);
        setQualityReport(data.qualityReport || null);
        setEditorialReview(data.editorialReview || null);
        setEditorialResolutions(data.editorialResolutions || {});
        setEditorialCycle(
          data.editorialCycle || {
            completed: 0,
            maximum: 2,
            limitReached: false,
          },
        );
        setRequirementSectionOverrides(data.requirementSectionOverrides || {});
        setQualityFindingResolutions(data.qualityFindingResolutions || {});
        setClarificationQuestions(data.clarificationQuestions || []);
        setClassifiedGaps(data.gapAnalysis?.gaps || []);
        setClarificationGapIds(data.clarificationGapIds || []);
        setGapDecisions(data.gapDecisions || {});
        setUserAnswers(data.userAnswers || {});
        setManagerFeedback(data.managerFeedback || {});
        setExportUrl(data.exportUrl);
        setWorkflowRuntime(data.workflow || { status: "not_started" });
        setIsRunningWorkflow(data.workflow?.status === "running");
        setWorkflowStage(data.workflowStage || 1);
        setIsWorkflowCompleted(data.workflow?.status === "completed");
        setStatusMessage(data.workflow?.message || "");
      } catch (err: any) {
        console.error("Error loading active thread:", err);
        setIsRunningWorkflow(false);
        setStatusMessage("");
        setWorkflowRuntime({ status: "not_started" });
        setDialogState({
          isOpen: true,
          title: "Error Loading Thread",
          message: err.message || "Failed to retrieve thread state.",
        });
      }
    };

    loadThreadData();
  }, [activeThreadId]);

  useEffect(() => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || (!isRunningWorkflow && workflowRuntime.status !== "running")) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/threads/${targetId}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.workflow) {
          // Until the retry request reaches the server, this read can still
          // return the previous checkpoint error. Keep the new attempt visible.
          if (retryInProgressRef.current && data.workflow.status === "failed") return;
          setWorkflowRuntime(data.workflow);
          setIsRunningWorkflow(data.workflow.status === "running");
          setProposalMetadata(
            data.proposalMetadata || { proposalVersion: "1.0" },
          );
          setWorkflowStage(data.workflowStage || 1);
          setStatusMessage(data.workflow.message || "Workflow is running...");
          setProposalDraft(data.finalProposal || data.proposalDraft || null);
          setClarificationQuestions(data.clarificationQuestions || []);
          setClassifiedGaps(data.gapAnalysis?.gaps || []);
          setClarificationGapIds(data.clarificationGapIds || []);
          setUserAnswers(data.userAnswers || {});
          setAiReview(data.aiReview || null);
          setQualityReport(data.qualityReport || null);
          setEditorialReview(data.editorialReview || null);
          setEditorialResolutions(data.editorialResolutions || {});
          setEditorialCycle(
            data.editorialCycle || {
              completed: 0,
              maximum: 2,
              limitReached: false,
            },
          );
          setRequirementSectionOverrides(
            data.requirementSectionOverrides || {},
          );
          setQualityFindingResolutions(data.qualityFindingResolutions || {});
          setManagerFeedback(data.managerFeedback || {});
          setExportUrl(data.exportUrl || null);
          setIsWorkflowCompleted(data.workflow.status === "completed");
          if (data.workflow.status !== "running") setIsRunningWorkflow(false);
        }
      } catch {
        // Polling is best effort; the initiating request remains authoritative.
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [activeThreadId, proposalId, isRunningWorkflow, workflowRuntime.status]);

  useEffect(() => {
    if (!proposalId) return;

    async function loadHistory() {
      try {
        const res = await fetch(`/api/chat/history?proposalId=${proposalId}`);
        const data = await res.json();
        if (data.messages && data.messages.length > 0) {
          setMessages(data.messages);
        }
      } catch (err) {
        console.error("Failed to load chat history:", err);
      }
    }

    loadHistory();
  }, [proposalId]);

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setAttachedFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
    }
  };

  const removeFile = (index: number) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const uploadFileGroupWithProgress = (
    files: File[],
    targetProposalId: string,
    docType: "client_rfp" | "commercial",
    onProgress: (uploadedBytes: number) => void,
  ): Promise<IngestResponse> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();

      files.forEach((file) => {
        formData.append("files", file);
      });

      formData.append("docType", docType);
      formData.append("proposalId", targetProposalId);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(event.loaded);
        }
      };

      xhr.onload = () => {
        let response: IngestResponse;

        try {
          response = JSON.parse(xhr.responseText);
        } catch {
          reject(new Error(`Invalid ingestion response. HTTP ${xhr.status}`));
          return;
        }

        console.log(`[ingest] ${docType} response`, response);

        if (xhr.status < 200 || xhr.status >= 300) {
          reject(
            new Error(
              response.error || `Ingestion failed with HTTP ${xhr.status}`,
            ),
          );
          return;
        }

        resolve(response);
      };

      xhr.onerror = () => {
        reject(new Error("Network error during file upload."));
      };

      xhr.onabort = () => {
        reject(new Error("File upload was aborted."));
      };

      xhr.open("POST", "/api/ingest", true);
      xhr.send(formData);
    });
  };

  const uploadFilesWithProgress = async (
    files: File[],
    targetProposalId: string,
  ): Promise<IngestResponse> => {
    const commercialFiles = files.filter((file) =>
      /\.(xlsx|xls)$/i.test(file.name),
    );

    const rfpFiles = files.filter((file) => !/\.(xlsx|xls)$/i.test(file.name));

    const totalBytes = files.reduce((total, file) => total + file.size, 0);

    let completedBytes = 0;

    const responses: IngestResponse[] = [];

    const uploadGroup = async (
      groupFiles: File[],
      docType: "client_rfp" | "commercial",
    ) => {
      if (groupFiles.length === 0) {
        return;
      }

      const groupBytes = groupFiles.reduce(
        (total, file) => total + file.size,
        0,
      );

      setStatusMessage(
        docType === "commercial"
          ? "Uploading commercial workbook..."
          : "Uploading RFP documents...",
      );

      const response = await uploadFileGroupWithProgress(
        groupFiles,
        targetProposalId,
        docType,
        (uploadedGroupBytes) => {
          const totalUploaded = completedBytes + uploadedGroupBytes;

          const percentComplete =
            totalBytes > 0
              ? Math.min(99, Math.round((totalUploaded / totalBytes) * 100))
              : 0;

          setUploadProgress(percentComplete);

          setStatusMessage(
            docType === "commercial"
              ? `Uploading commercial workbook... ${percentComplete}%`
              : `Uploading RFP documents... ${percentComplete}%`,
          );
        },
      );

      completedBytes += groupBytes;
      responses.push(response);
    };

    await uploadGroup(rfpFiles, "client_rfp");
    await uploadGroup(commercialFiles, "commercial");

    setUploadProgress(100);
    setStatusMessage("Processing documents and saving embeddings...");

    const allFiles = responses.flatMap((response) => response.files ?? []);

    const successfulDocIds = allFiles
      .filter((file) => file.success === true)
      .map((file) => file.documentId)
      .filter(Boolean);

    const failedFiles = allFiles.filter((file) => file.success !== true);

    return {
      success: failedFiles.length === 0,
      partialSuccess: successfulDocIds.length > 0 && failedFiles.length > 0,
      files: allFiles,
      docIds: successfulDocIds,
    };
  };

  const triggerWorkflowExecution = async (
    targetProposalId: string,
    clientDocs: string[],
    initialPrompt: string,
  ) => {
    if (isExecutingRef.current) return;
    isExecutingRef.current = true;

    try {
      setIsRunningWorkflow(true);
      setWorkflowStage(2);
      setStatusMessage("Analyzing Client Requirements & Identifying Gaps...");

      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetProposalId,
          action: "START",
          clientDocIds: clientDocs,
          initialPrompt,
          proposalMetadata,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Workflow execution failed");
      if (data.workflow) setWorkflowRuntime(data.workflow);
      if (res.status === 202) {
        setStatusMessage(data.workflow?.message || "Queued for background execution.");
        return;
      }

      // Extract title from response state/payload and notify parent UI
      const generatedTitle = data.title || data.state?.title;
      if (generatedTitle && onTitleGenerated) {
        onTitleGenerated(targetProposalId, generatedTitle);
      }

      const questions = data.state?.clarificationQuestions || [];
      setClassifiedGaps(data.state?.gapAnalysis?.gaps || []);
      setClarificationGapIds(data.state?.clarificationGapIds || []);
      if (questions.length > 0) {
        setClarificationQuestions(questions);
        setWorkflowStage(5);
        setStatusMessage("Clarifications required from user.");
      } else {
        setStatusMessage("Workflow processing complete.");
      }
    } catch (err: any) {
      console.error("Workflow trigger error:", err);
      setDialogState({
        isOpen: true,
        title: "Workflow Error",
        message: err.message,
      });
      setWorkflowRuntime((current) => ({
        ...current,
        status: "failed",
        message: err.message,
        canRetry: true,
      }));
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleInitialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (
      isUploading ||
      isRunningWorkflow ||
      isExecutingRef.current
    ) {
      return;
    }

    const currentInput = input.trim() || "Generate a source-grounded proposal from the attached documents.";

    const currentFiles = [...attachedFiles];

    /*
     * A new proposal requires at least
     * one attached source document.
     */
    if (!proposalId && currentFiles.length === 0) {
      setDialogState({
        isOpen: true,
        title: "Document Required",
        message:
          "Please attach client RFP/context documents to initiate a proposal workflow.",
      });

      return;
    }

    /*
     * Reuse current proposal ID when
     * continuing an existing workflow.
     */
    let newProposalId = proposalId;

    /*
     * Create the owned proposal record before ingestion. Ingestion enforces
     * proposal access, so uploading against a browser-only UUID is rejected.
     */
    if (!newProposalId) {
      try {
        setStatusMessage("Creating proposal workspace...");
        const response = await fetch("/api/threads", { method: "POST" });
        const result = await response.json();
        if (!response.ok || !result.thread?.id) {
          throw new Error(result.error || "Could not create the proposal workspace.");
        }
        const createdProposalId = String(result.thread.id);
        newProposalId = createdProposalId;
        onTitleGenerated?.(createdProposalId, result.thread.title || "New Proposal Thread");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not create the proposal workspace.";
        setDialogState({ isOpen: true, title: "Proposal Setup Error", message });
        setStatusMessage("Proposal setup failed.");
        return;
      }
    }

    if (!newProposalId) return;
    const targetProposalId = newProposalId;

    currentProposalIdRef.current = targetProposalId;

    setProposalId(targetProposalId);

    setInput("");

    setAttachedFiles([]);

    setMessages((prev) => [
      ...prev,
      {
        role: "user",
        content: currentInput,
      },
    ]);

    let uploadedDocIds = docIds;

    /*
     * ------------------------------------------------
     * Stage 1 — Document ingestion
     * ------------------------------------------------
     */
    if (currentFiles.length > 0) {
      try {
        setIsUploading(true);

        setUploadProgress(0);

        setStatusMessage("Preparing documents for ingestion...");

        console.log("========== FILES BEING UPLOADED ==========");

        console.table(
          currentFiles.map((file) => ({
            name: file.name,
            type: file.type || "unknown",
            size: file.size,
          })),
        );

        const response = await uploadFilesWithProgress(
          currentFiles,
          targetProposalId,
        );

        console.log("========== INGESTION COMPLETED ==========");

        console.dir(response, {
          depth: null,
        });

        const failedFiles = Array.isArray(response.files)
          ? response.files.filter((file) => file.success !== true)
          : [];

        if (failedFiles.length > 0) {
          const failureDetails = failedFiles
            .map(
              (file) =>
                `${file.name}: ${file.error || "Unknown ingestion error"}`,
            )
            .join("\n");

          throw new Error(
            `One or more documents failed ingestion:\n\n${failureDetails}`,
          );
        }

        /*
         * Prefer IDs belonging only to
         * successful records.
         *
         * This protects against the existing
         * backend returning IDs for failed files.
         */
        if (Array.isArray(response.files)) {
          uploadedDocIds = response.files
            .filter((file: any) => file.success === true)
            .map((file: any) => file.documentId)
            .filter(Boolean);
        } else {
          uploadedDocIds = response.docIds || [];
        }

        setDocIds(uploadedDocIds);

        setStatusMessage(
          `Stage 1 ingestion complete — ${uploadedDocIds.length} document(s) processed.`,
        );
      } catch (err: any) {
        console.error("========== INGESTION ERROR ==========");

        console.error(err);

        setStatusMessage("Document ingestion failed.");

        setDialogState({
          isOpen: true,
          title: "Document Ingestion Error",

          message: err?.message || "Failed to ingest documents.",
        });

        return;
      } finally {
        setIsUploading(false);
      }
    }

    /*
     * ------------------------------------------------
     * Stage 2 — Start LangGraph workflow
     * ------------------------------------------------
     */
    await triggerWorkflowExecution(targetProposalId, uploadedDocIds, currentInput);
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isRunningWorkflow) return;

    const userMessageText = input.trim();
    setInput("");

    const targetId = activeThreadId || proposalId;
    const userMsg: Message = {
      id: uuidv4(),
      role: "user",
      content: userMessageText,
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setIsRunningWorkflow(true);

    const assistantMsgId = uuidv4();
    setMessages((prev) => [
      ...prev,
      { id: assistantMsgId, role: "assistant", content: "" },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetId,
          messages: updatedMessages,
          proposalDraft,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error("Failed to establish stream connection");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let done = false;
      let accumulatedContent = "";
      let buffer = "";

      while (!done) {
        const { value, done: streamDone } = await reader.read();
        done = streamDone;

        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data: ")) continue;

            const jsonStr = trimmed.replace(/^data:\s*/, "");
            if (jsonStr === "[DONE]") continue;

            try {
              const parsed = JSON.parse(jsonStr);
              if (
                parsed.type === "text-delta" &&
                typeof parsed.delta === "string"
              ) {
                accumulatedContent += parsed.delta;

                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantMsgId
                      ? { ...msg, content: accumulatedContent }
                      : msg,
                  ),
                );
              }
            } catch (err) {
              // Skip partial JSON chunks safely
            }
          }
        }
      }
    } catch (error: any) {
      console.error("Chat streaming failed:", error);
      setMessages((prev) => prev.filter((msg) => msg.id !== assistantMsgId));
      setDialogState({
        isOpen: true,
        title: "Chat Streaming Error",
        message: error.message || "Failed to stream response from AI backend.",
      });
    } finally {
      setIsRunningWorkflow(false);
    }
  };

  const handleSubmitClarifications = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      if (!e.isTrusted) return;
    }

    if (isExecutingRef.current) return;
    isExecutingRef.current = true;
    let continuePolling = false;

    try {
      setIsRunningWorkflow(true);
      setWorkflowStage(6);
      setStatusMessage("Retrieving Knowledge & Generating Proposal Draft...");

      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: activeThreadId || proposalId,
          action: "SUBMIT_CLARIFICATIONS",
          userAnswers,
          gapDecisions,
        }),
      });

      const data = await res.json();
      if (!res.ok)
        throw new Error(
          [data.error, ...(data.details || [])].filter(Boolean).join("\n") ||
            "Failed submitting clarifications",
        );
      if (data.workflow) setWorkflowRuntime(data.workflow);

      if (data.state?.finalProposal || data.state?.proposalDraft) {
        setProposalDraft(data.state.finalProposal || data.state.proposalDraft);
        setAiReview(data.state.aiReview || null);
        setQualityReport(data.state.qualityReport || null);
        setEditorialReview(data.state.editorialReview || null);
        setEditorialResolutions(data.state.editorialResolutions || {});
        setEditorialCycle(
          data.state.editorialCycle || {
            completed: 0,
            maximum: 2,
            limitReached: false,
          },
        );
        setRequirementSectionOverrides(
          data.state.requirementSectionOverrides || {},
        );
        setQualityFindingResolutions(
          data.state.qualityFindingResolutions || {},
        );
        setWorkflowStage(7);
        setIsWorkflowCompleted(data.workflow?.status === "completed");
        setStatusMessage("Awaiting Manager Review.");
      }
    } catch (err: any) {
      console.error(err);
      const targetId = activeThreadId || proposalId;
      if (targetId) {
        try {
          const recoveryResponse = await fetch(`/api/threads/${targetId}`);
          const recovered = recoveryResponse.ok
            ? await recoveryResponse.json()
            : null;
          if (isRecoverableWorkflowState(recovered?.workflow)) {
            setWorkflowRuntime(recovered.workflow);
            setWorkflowStage(
              recovered.workflowStage ||
                (recovered.workflow.status === "running" ? 6 : 7),
            );
            setStatusMessage(
              recovered.workflow.message ||
                (recovered.workflow.status === "running"
                  ? "Proposal generation continues from the saved checkpoint…"
                  : "Awaiting Manager Review."),
            );
            setProposalDraft(
              recovered.finalProposal || recovered.proposalDraft || null,
            );
            setAiReview(recovered.aiReview || null);
            setQualityReport(recovered.qualityReport || null);
            setEditorialReview(recovered.editorialReview || null);
            setEditorialResolutions(recovered.editorialResolutions || {});
            setEditorialCycle(
              recovered.editorialCycle || {
                completed: 0,
                maximum: 2,
                limitReached: false,
              },
            );
            setRequirementSectionOverrides(
              recovered.requirementSectionOverrides || {},
            );
            setQualityFindingResolutions(
              recovered.qualityFindingResolutions || {},
            );
            setManagerFeedback(recovered.managerFeedback || {});
            setExportUrl(recovered.exportUrl || null);
            setIsWorkflowCompleted(recovered.workflow.status === "completed");
            continuePolling = recovered.workflow.status === "running";
            return;
          }
        } catch {
          // Fall through to the original transport error when checkpoint recovery is unavailable.
        }
      }
      setDialogState({
        isOpen: true,
        title: "Clarification Error",
        message: err.message,
      });
      setWorkflowRuntime((current) => ({
        ...current,
        status: "failed",
        message: err.message,
        canRetry: true,
      }));
    } finally {
      setIsRunningWorkflow(continuePolling);
      isExecutingRef.current = false;
    }
  };

  const handleManagerReviewDecision = async (approved: boolean) => {
    if (isExecutingRef.current) return;
    isExecutingRef.current = true;

    try {
      setIsRunningWorkflow(true);
      setStatusMessage(
        approved
          ? "Finalizing and Exporting Document..."
          : "Regenerating Changed Sections...",
      );

      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: activeThreadId || proposalId,
          action: "SUBMIT_MANAGER_REVIEW",
          managerApproved: approved,
          managerFeedback,
        }),
      });

      const data = await res.json();
      if (res.status === 422 && data.qualityReport) {
        setQualityReport(data.qualityReport);
        setDialogState({
          isOpen: true,
          title: "Final Export Blocked",
          message: `${data.qualityReport.summary.blocking} blocking quality finding(s) must be resolved before finalization.`,
        });
        setWorkflowRuntime((current) => ({
          ...current,
          status: "waiting_for_input",
          waitingFor: "manager_review",
        }));
        return;
      }
      if (res.status === 422 && data.editorialReview) {
        setEditorialReview(data.editorialReview);
        setEditorialResolutions(data.editorialResolutions || {});
        setDialogState({
          isOpen: true,
          title: "Final Export Blocked",
          message:
            "Blocking cross-section editorial findings must be resolved before finalization.",
        });
        setWorkflowRuntime((current) => ({
          ...current,
          status: "waiting_for_input",
          waitingFor: "manager_review",
        }));
        return;
      }
      if (!res.ok) throw new Error(data.error || "Review submission failed");
      if (data.workflow) setWorkflowRuntime(data.workflow);

      if (data.state?.exportUrl) {
        setQualityReport(data.state.qualityReport || null);
        setEditorialReview(data.state.editorialReview || null);
        setEditorialResolutions(data.state.editorialResolutions || {});
        setEditorialCycle(data.state.editorialCycle || editorialCycle);
        setQualityFindingResolutions(
          data.state.qualityFindingResolutions || qualityFindingResolutions,
        );
        setExportUrl(data.state.exportUrl);
        setWorkflowStage(7);
        setIsWorkflowCompleted(true);
        setStatusMessage("Proposal Finalized Successfully!");
      } else if (data.state?.finalProposal) {
        setProposalDraft(data.state.finalProposal);
        if (data.state.aiReview) {
          setAiReview(data.state.aiReview);
          setQualityReport(data.state.qualityReport || null);
          setEditorialReview(data.state.editorialReview || null);
          setEditorialResolutions(data.state.editorialResolutions || {});
          setEditorialCycle(data.state.editorialCycle || editorialCycle);
          setQualityFindingResolutions(
            data.state.qualityFindingResolutions || qualityFindingResolutions,
          );
        }
        setStatusMessage(
          "Sections updated based on feedback. Ready for re-review.",
        );
      }
    } catch (err: any) {
      console.error(err);
      setDialogState({
        isOpen: true,
        title: "Review Submission Error",
        message: err.message,
      });
      setWorkflowRuntime((current) => ({
        ...current,
        status: "failed",
        message: err.message,
        canRetry: true,
      }));
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleResolveEditorialFinding = async (
    findingId: string,
    decision: EditorialDecision,
  ) => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || isExecutingRef.current) return;
    isExecutingRef.current = true;
    setIsRunningWorkflow(true);
    setStatusMessage(
      "Saving editorial decision and checking affected passages...",
    );
    try {
      const response = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetId,
          action: "RESOLVE_EDITORIAL_FINDING",
          findingId,
          decision,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.editorialReview) setEditorialReview(data.editorialReview);
        if (data.state?.proposalDraft)
          setProposalDraft(data.state.proposalDraft);
        if (data.state?.editorialResolutions)
          setEditorialResolutions(data.state.editorialResolutions);
        throw new Error(data.error || "Could not save editorial decision");
      }
      setProposalDraft(data.state.proposalDraft);
      setEditorialReview(data.state.editorialReview);
      setEditorialResolutions(data.state.editorialResolutions || {});
      setEditorialCycle(data.state.editorialCycle || editorialCycle);
      setQualityReport(data.state.qualityReport);
      setExportUrl(data.state.exportUrl || null);
      setWorkflowRuntime(data.workflow);
      setStatusMessage("Editorial review updated. Review remaining findings.");
    } catch (error) {
      setDialogState({
        isOpen: true,
        title: "Editorial Review",
        message:
          error instanceof Error
            ? error.message
            : "Could not save editorial decision",
      });
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleSaveRequirementMappings = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || isExecutingRef.current) return;
    isExecutingRef.current = true;
    setIsRunningWorkflow(true);
    setStatusMessage("Saving requirement coverage decisions...");
    try {
      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetId,
          action: "UPDATE_REQUIREMENT_MAPPINGS",
          requirementSectionOverrides,
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to save requirement mappings");
      setQualityReport(data.state?.qualityReport || null);
      setEditorialReview(data.state?.editorialReview || null);
      setEditorialResolutions(data.state?.editorialResolutions || {});
      setEditorialCycle(data.state?.editorialCycle || editorialCycle);
      setRequirementSectionOverrides(
        data.state?.requirementSectionOverrides || requirementSectionOverrides,
      );
      setWorkflowRuntime(
        data.workflow || {
          status: "waiting_for_input",
          waitingFor: "manager_review",
        },
      );
      setStatusMessage(
        "Requirement coverage updated. Review remaining blockers.",
      );
    } catch (err: any) {
      setDialogState({
        isOpen: true,
        title: "Coverage Update Failed",
        message: err.message,
      });
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleApplyQualityResolutions = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || isExecutingRef.current) return;
    isExecutingRef.current = true;
    setIsRunningWorkflow(true);
    setStatusMessage(
      "Applying all review decisions and revalidating affected sections...",
    );
    try {
      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetId,
          action: "APPLY_QUALITY_RESOLUTIONS",
          qualityFindingResolutions,
          managerFeedback,
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to apply quality resolutions");
      setProposalDraft(
        data.state?.finalProposal || data.state?.proposalDraft || proposalDraft,
      );
      setQualityReport(data.state?.qualityReport || null);
      setEditorialReview(data.state?.editorialReview || null);
      setEditorialResolutions(data.state?.editorialResolutions || {});
      setEditorialCycle(data.state?.editorialCycle || editorialCycle);
      setQualityFindingResolutions(
        data.state?.qualityFindingResolutions || qualityFindingResolutions,
      );
      setManagerFeedback(data.state?.managerFeedback || {});
      setWorkflowRuntime(
        data.workflow || {
          status: "waiting_for_input",
          waitingFor: "manager_review",
        },
      );
      setStatusMessage(
        "Consolidated review updated. All affected checks were recalculated.",
      );
    } catch (err: any) {
      setDialogState({
        isOpen: true,
        title: "Quality Resolution Failed",
        message: err.message,
      });
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleRetryWorkflow = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || isExecutingRef.current) return;
    isExecutingRef.current = true;
    retryInProgressRef.current = true;
    setIsRunningWorkflow(true);
    setWorkflowRuntime((current) => ({
      ...current,
      status: "running",
      message: "Retrying from the last successful checkpoint...",
      error: null,
      canRetry: false,
    }));
    setDialogState((current) => ({ ...current, isOpen: false, message: "" }));
    setStatusMessage("Retrying from the last successful checkpoint...");
    try {
      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId: targetId, action: "RETRY" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Workflow retry failed");
      setWorkflowRuntime(data.workflow || { status: "running" });
      setStatusMessage(data.workflow?.message || "Workflow resumed.");
      setClarificationQuestions(data.state?.clarificationQuestions || []);
      setClassifiedGaps(data.state?.gapAnalysis?.gaps || []);
      setClarificationGapIds(data.state?.clarificationGapIds || []);
      setGapDecisions(data.state?.gapDecisions || {});
      setProposalDraft(
        data.state?.finalProposal || data.state?.proposalDraft || null,
      );
      setAiReview(data.state?.aiReview || null);
      setQualityReport(data.state?.qualityReport || null);
      setRequirementSectionOverrides(
        data.state?.requirementSectionOverrides || {},
      );
      setQualityFindingResolutions(data.state?.qualityFindingResolutions || {});
      setExportUrl(data.state?.exportUrl || null);
      setIsWorkflowCompleted(data.workflow?.status === "completed");
    } catch (err: any) {
      setWorkflowRuntime((current) => ({
        ...current,
        status: "failed",
        message: err.message,
        canRetry: true,
      }));
      setDialogState({
        isOpen: true,
        title: "Retry Failed",
        message: err.message,
      });
    } finally {
      retryInProgressRef.current = false;
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleCancelWorkflow = async () => {
    const jobId = workflowRuntime.job?.id;
    if (!jobId) return;
    try {
      const response = await fetch(`/api/workflow/jobs/${jobId}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not cancel workflow.");
      setStatusMessage("Cancellation requested. The current model request will stop at the next safe boundary.");
    } catch (error) {
      setDialogState({ isOpen: true, title: "Cancellation failed", message: error instanceof Error ? error.message : "Could not cancel workflow." });
    }
  };

  const handleSaveQualityResolutions = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || isExecutingRef.current) return;
    isExecutingRef.current = true;
    setIsRunningWorkflow(true);
    setStatusMessage("Saving Manager Review decisions…");
    try {
      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetId,
          action: "SAVE_QUALITY_RESOLUTIONS",
          qualityFindingResolutions,
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to save review decisions");
      setQualityFindingResolutions(
        data.state?.qualityFindingResolutions || qualityFindingResolutions,
      );
      setWorkflowRuntime(
        data.workflow || {
          status: "waiting_for_input",
          waitingFor: "manager_review",
        },
      );
      setStatusMessage("Manager Review decisions saved.");
    } catch (err: any) {
      setDialogState({
        isOpen: true,
        title: "Review Save Failed",
        message: err.message,
      });
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleReopenManagerReview = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId || isExecutingRef.current) return;
    isExecutingRef.current = true;
    setIsRunningWorkflow(true);
    setStatusMessage("Reviewing the saved proposal without rewriting its text...");
    try {
      const res = await fetch("/api/proposal/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: targetId,
          action: isWorkflowCompleted ? "REOPEN_MANAGER_REVIEW" : "REVALIDATE_QUALITY",
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to reopen Manager Review");
      setProposalDraft(
        data.state?.finalProposal || data.state?.proposalDraft || proposalDraft,
      );
      setAiReview(data.state?.aiReview || aiReview);
      setQualityReport(data.state?.qualityReport || qualityReport);
      setRequirementSectionOverrides(
        data.state?.requirementSectionOverrides || requirementSectionOverrides,
      );
      setQualityFindingResolutions(
        data.state?.qualityFindingResolutions || qualityFindingResolutions,
      );
      setManagerFeedback(data.state?.managerFeedback || {});
      setExportUrl(null);
      setWorkflowStage(7);
      setIsWorkflowCompleted(false);
      setWorkflowRuntime(
        data.workflow || {
          status: "waiting_for_input",
          waitingFor: "manager_review",
        },
      );
      if (data.revalidation?.status === "failed") {
        setDialogState({
          isOpen: true,
          title: "Semantic Review Incomplete",
          message: data.state?.qualityReport?.semanticReviewStatus?.message || "Manager findings remain unpublished until evaluator recovery completes.",
        });
        setStatusMessage("Semantic review stopped explicitly; no partial manager findings were published.");
      } else if (data.revalidation?.status === "needs_human_review") {
        setDialogState({
          isOpen: true,
          title: "Classifier Review Required",
          message: data.state?.qualityReport?.semanticReviewStatus?.message || "A small set of passages requires explicit human replacement or removal.",
        });
        setStatusMessage("Automated review terminated in explicit human escalation. Resolve the classifier issues before other findings.");
      } else {
        setStatusMessage("Saved proposal review completed. The displayed manager findings are stable for this proposal revision.");
      }
    } catch (err: any) {
      setDialogState({
        isOpen: true,
        title: "Reopen Manager Review Failed",
        message: err.message,
      });
    } finally {
      setIsRunningWorkflow(false);
      isExecutingRef.current = false;
    }
  };

  const handleDownloadProposal = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId) return;

    try {
      const response = await fetch(
        exportUrl || `/api/proposal/${targetId}/export?mode=draft`,
        {
          method: "GET",
        },
      );

      if (!response.ok) throw new Error("Failed to generate export file");

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `proposal-${targetId}.docx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error("Download error:", err);
      setDialogState({
        isOpen: true,
        title: "Download Failed",
        message: err.message || "Could not download proposal document.",
      });
    }
  };

  const handleNewThread = () => {
    isExecutingRef.current = false;
    currentProposalIdRef.current = null;
    setMessages([]);
    setInput("");
    setAttachedFiles([]);
    setProposalMetadata({ proposalVersion: "1.0" });
    setIsUploading(false);
    setUploadProgress(0);
    setStatusMessage("");
    setWorkflowStage(1);
    setIsRunningWorkflow(false);
    setIsWorkflowCompleted(false);
    setWorkflowRuntime({ status: "not_started" });
    setClarificationQuestions([]);
    setClassifiedGaps([]);
    setClarificationGapIds([]);
    setGapDecisions({});
    setUserAnswers({});
    setProposalDraft(null);
    setAiReview(null);
    setQualityReport(null);
    setEditorialReview(null);
    setEditorialResolutions({});
    setEditorialCycle({ completed: 0, maximum: 2, limitReached: false });
    setRequirementSectionOverrides({});
    setQualityFindingResolutions({});
    setManagerFeedback(null);
    setExportUrl(null);
    setProposalId(null);
    setDocIds([]);
  };

  const reloadThread = async () => {
    const targetId = activeThreadId || proposalId;
    if (!targetId) return;
    const res = await fetch(`/api/threads/${targetId}`);
    if (!res.ok) throw new Error("Could not reload the saved proposal.");
    const data = await res.json();
    const activeId = data.threadId || targetId;

    currentProposalIdRef.current = activeId;
    setProposalId(activeId);
    setMessages(data.messages || []);
    setProposalMetadata(data.proposalMetadata || { proposalVersion: "1.0" });
    setProposalDraft(data.proposalDraft);
    setAiReview(data.aiReview);
    setQualityReport(data.qualityReport || null);
    setEditorialReview(data.editorialReview || null);
    setEditorialResolutions(data.editorialResolutions || {});
    setEditorialCycle(
      data.editorialCycle || { completed: 0, maximum: 2, limitReached: false },
    );
    setRequirementSectionOverrides(data.requirementSectionOverrides || {});
    setQualityFindingResolutions(data.qualityFindingResolutions || {});
    setClarificationQuestions(data.clarificationQuestions || []);
    setClassifiedGaps(data.gapAnalysis?.gaps || []);
    setClarificationGapIds(data.clarificationGapIds || []);
    setGapDecisions(data.gapDecisions || {});
    setUserAnswers(data.userAnswers || {});
    setManagerFeedback(data.managerFeedback || {});
    setExportUrl(data.exportUrl);
    setWorkflowRuntime(data.workflow || { status: "not_started" });
    setWorkflowStage(data.workflowStage || 1);
    setIsWorkflowCompleted(data.workflow?.status === "completed");
    setStatusMessage(data.workflow?.message || "");
  };

  const workflowBusy = isRunningWorkflow || workflowRuntime.status === "running";
  return {
    reloadThread,
    input,
    setInput,
    attachedFiles,
    proposalMetadata,
    setProposalMetadata,
    fileInputRef,
    handleFileAttach,
    removeFile,
    isUploading,
    uploadProgress,
    statusMessage,
    workflowStage,
    isRunningWorkflow: workflowBusy,
    isWorkflowCompleted,
    workflowRuntime,
    clarificationQuestions,
    classifiedGaps,
    clarificationGapIds,
    gapDecisions,
    setGapDecisions,
    userAnswers,
    setUserAnswers,
    proposalDraft,
    aiReview,
    qualityReport,
    editorialReview,
    editorialCycle,
    editorialResolutions,
    handleResolveEditorialFinding,
    requirementSectionOverrides,
    setRequirementSectionOverrides,
    qualityFindingResolutions,
    setQualityFindingResolutions,
    managerFeedback,
    setManagerFeedback,
    exportUrl,
    proposalId,
    messages,
    dialogState,
    setDialogState,
    handleInitialSubmit,
    handleChatSubmit,
    handleSubmitClarifications,
    handleManagerReviewDecision,
    handleSaveRequirementMappings,
    handleSaveQualityResolutions,
    handleApplyQualityResolutions,
    handleDownloadProposal,
    handleRetryWorkflow,
    handleCancelWorkflow,
    handleReopenManagerReview,
    handleNewThread,
  };
}
