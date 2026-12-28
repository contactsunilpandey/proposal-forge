//src/components/chat/ChatInput.tsx
'use client';

import React from 'react';
import { Paperclip, Send, FileSpreadsheet, X, Sparkles, Loader2 } from 'lucide-react';
import type { ProposalMetadata } from '@/lib/workflow/state';
import { ProposalSetupWizard } from './ProposalSetupWizard';

interface ChatInputProps {
  input: string;
  setInput: (value: string) => void;
  attachedFiles: File[];
  proposalMetadata: ProposalMetadata;
  setProposalMetadata: React.Dispatch<React.SetStateAction<ProposalMetadata>>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileAttach: (e: React.ChangeEvent<HTMLInputElement>) => void;
  removeFile: (index: number) => void;
  onSubmit: (e: React.FormEvent) => void;
  isDisabled: boolean;
  isUploading: boolean;
  isRunningWorkflow: boolean;
  isWorkflowCompleted: boolean;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  input,
  setInput,
  attachedFiles,
  proposalMetadata,
  setProposalMetadata,
  fileInputRef,
  handleFileAttach,
  removeFile,
  onSubmit,
  isDisabled,
  isUploading,
  isRunningWorkflow,
  isWorkflowCompleted,
}) => {
  if (!isWorkflowCompleted) return <ProposalSetupWizard {...{input,setInput,attachedFiles,proposalMetadata,setProposalMetadata,fileInputRef,handleFileAttach,removeFile,onSubmit,isDisabled,isUploading,isRunningWorkflow}} />;
  const isSendDisabled =
    isDisabled ||
    isRunningWorkflow ||
    isUploading ||
    (!input.trim() && (isWorkflowCompleted || attachedFiles.length === 0));

  return (
    <div className="p-4 bg-slate-950/80 backdrop-blur-md border-t border-slate-800/80 shrink-0">
      <form onSubmit={onSubmit} className="max-w-3xl mx-auto space-y-2.5">
        {!isWorkflowCompleted && (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <input aria-label="Client name" value={proposalMetadata.clientName || ''} onChange={(event) => setProposalMetadata((current) => ({ ...current, clientName: event.target.value }))} placeholder="Client name" disabled={isDisabled} className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500" />
            <input aria-label="Supplier name" value={proposalMetadata.supplierName || ''} onChange={(event) => setProposalMetadata((current) => ({ ...current, supplierName: event.target.value }))} placeholder="Supplier name" disabled={isDisabled} className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500" />
            <input aria-label="Proposal title" value={proposalMetadata.proposalTitle || ''} onChange={(event) => setProposalMetadata((current) => ({ ...current, proposalTitle: event.target.value }))} placeholder="Proposal title (optional)" disabled={isDisabled} className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500" />
            <input aria-label="Proposal version" value={proposalMetadata.proposalVersion || ''} onChange={(event) => setProposalMetadata((current) => ({ ...current, proposalVersion: event.target.value }))} placeholder="Version" disabled={isDisabled} className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500" />
          </div>
        )}
        
        {/* Floating Card Container */}
        <div className="relative group bg-slate-900/90 border border-slate-800 focus-within:border-indigo-500/70 focus-within:ring-2 focus-within:ring-indigo-500/20 rounded-2xl p-2.5 transition-all duration-200 shadow-xl shadow-slate-950/50">
          
          {/* File Attachments Pills Carousel */}
          {attachedFiles.length > 0 && !isWorkflowCompleted && (
            <div className="flex flex-wrap gap-2 pb-2.5 mb-2 border-b border-slate-800/60">
              {attachedFiles.map((file, idx) => (
                <div
                  key={idx}
                  className="group/file flex items-center gap-2 bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-800/60 text-indigo-200 text-xs px-2.5 py-1 rounded-lg transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="max-w-[160px] truncate font-medium">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="p-0.5 hover:bg-indigo-800/80 rounded-md text-indigo-300 hover:text-white transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Input & Action Bar */}
          <div className="flex items-center gap-2">
            
            {/* Hidden File Input */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileAttach}
              multiple
              accept=".pdf,.docx,.xlsx,.pptx,.txt"
              className="hidden"
            />

            {/* Paperclip Button (Workflow Setup Only) */}
            {!isWorkflowCompleted && (
              <button
                type="button"
                disabled={isDisabled || isUploading || isRunningWorkflow}
                onClick={() => fileInputRef.current?.click()}
                title="Attach RFP Documents (.pdf, .docx, .xlsx)"
                className="p-2 text-slate-400 hover:text-indigo-300 hover:bg-slate-800/80 rounded-xl transition-all disabled:opacity-40 disabled:hover:bg-transparent shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>
            )}

            {/* Mode Indicator Icon */}
            {isWorkflowCompleted && (
              <div className="pl-1.5 text-indigo-400/80 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
            )}

            {/* Text Input Box */}
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                isWorkflowCompleted
                  ? 'Ask follow-up questions or request proposal edits...'
                  : attachedFiles.length > 0
                  ? 'Add execution prompt details (optional) and submit...'
                  : 'Attach RFP files and enter your proposal prompt...'
              }
              disabled={isDisabled || isUploading}
              className="w-full bg-transparent text-slate-100 placeholder-slate-500 text-sm focus:outline-none disabled:opacity-50 py-1"
            />

            {/* Submit / Stream Button */}
            <button
              type="submit"
              disabled={isSendDisabled}
              className={`p-2 rounded-xl text-white transition-all shrink-0 flex items-center justify-center ${
                isSendDisabled
                  ? 'bg-slate-800/80 text-slate-500 cursor-not-allowed opacity-60'
                  : 'bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 active:scale-95'
              }`}
            >
              {isRunningWorkflow ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-200" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Subtle Helper Bar */}
        <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
          <span>
            {isWorkflowCompleted ? (
              <span className="text-emerald-400/90 font-medium flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Proposal Ready • Interactive Q&A Active
              </span>
            ) : (
              'Upload RFP files (.pdf, .docx, .xlsx) to generate draft'
            )}
          </span>
          <span className="hidden sm:inline text-slate-600">Press Enter ↵ to submit</span>
        </div>
      </form>
    </div>
  );
};
