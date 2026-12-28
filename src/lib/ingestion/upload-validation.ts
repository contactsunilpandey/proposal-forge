import path from "path";

export const ALLOWED_UPLOAD_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".doc",
  ".xlsx",
  ".xls",
  ".csv",
  ".txt",
  ".md",
] as const;

export const DEFAULT_MAX_UPLOAD_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const DEFAULT_MAX_UPLOAD_FILES = 20;

export interface UploadLimits {
  maxFileBytes: number;
  maxFilesPerRequest: number;
}

export interface UploadFileLike {
  name: string;
  size: number;
  type?: string;
}

export type UploadValidationErrorCode =
  | "no_files"
  | "too_many_files"
  | "empty_file"
  | "unsupported_type"
  | "file_too_large";

export type UploadValidationResult =
  | { ok: true }
  | {
      ok: false;
      status: 400 | 413;
      code: UploadValidationErrorCode;
      error: string;
      fileName?: string;
    };

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getUploadLimits(env: Record<string, string | undefined> = process.env): UploadLimits {
  return {
    maxFileBytes: parsePositiveInt(env.MAX_UPLOAD_FILE_BYTES, DEFAULT_MAX_UPLOAD_FILE_BYTES),
    maxFilesPerRequest: parsePositiveInt(env.MAX_UPLOAD_FILES_PER_REQUEST, DEFAULT_MAX_UPLOAD_FILES),
  };
}

function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${Number(mb.toFixed(1))} MB` : `${bytes} bytes`;
}

export function validateUploadedFile(
  file: UploadFileLike,
  limits: UploadLimits = getUploadLimits(),
): UploadValidationResult {
  const safeName = (file.name || "").trim();
  const ext = path.extname(safeName).toLowerCase();

  if (!ext || !(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      status: 400,
      code: "unsupported_type",
      fileName: safeName || "unknown",
      error: `Unsupported file type "${ext || "(none)"}" for "${safeName || "upload"}". Allowed extensions: ${ALLOWED_UPLOAD_EXTENSIONS.join(", ")}.`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      status: 400,
      code: "empty_file",
      fileName: safeName,
      error: `File "${safeName}" is empty (0 bytes).`,
    };
  }

  if (file.size > limits.maxFileBytes) {
    return {
      ok: false,
      status: 413,
      code: "file_too_large",
      fileName: safeName,
      error: `File "${safeName}" exceeds the maximum allowed size of ${formatMegabytes(limits.maxFileBytes)}.`,
    };
  }

  return { ok: true };
}

export function validateUploadBatch(
  files: UploadFileLike[],
  limits: UploadLimits = getUploadLimits(),
): UploadValidationResult {
  if (!files || files.length === 0) {
    return {
      ok: false,
      status: 400,
      code: "no_files",
      error: "No files uploaded.",
    };
  }

  if (files.length > limits.maxFilesPerRequest) {
    return {
      ok: false,
      status: 400,
      code: "too_many_files",
      error: `Too many files uploaded (${files.length}). Maximum allowed per request is ${limits.maxFilesPerRequest}.`,
    };
  }

  for (const file of files) {
    const result = validateUploadedFile(file, limits);
    if (!result.ok) return result;
  }

  return { ok: true };
}
