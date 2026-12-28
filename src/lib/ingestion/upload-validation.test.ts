import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_UPLOAD_FILE_BYTES,
  DEFAULT_MAX_UPLOAD_FILES,
  getUploadLimits,
  validateUploadBatch,
  validateUploadedFile,
} from "./upload-validation";

describe("getUploadLimits", () => {
  it("uses defaults and respects positive env overrides", () => {
    expect(getUploadLimits({})).toEqual({
      maxFileBytes: DEFAULT_MAX_UPLOAD_FILE_BYTES,
      maxFilesPerRequest: DEFAULT_MAX_UPLOAD_FILES,
    });
    expect(
      getUploadLimits({
        MAX_UPLOAD_FILE_BYTES: "5242880",
        MAX_UPLOAD_FILES_PER_REQUEST: "5",
      }),
    ).toEqual({
      maxFileBytes: 5_242_880,
      maxFilesPerRequest: 5,
    });
    expect(
      getUploadLimits({
        MAX_UPLOAD_FILE_BYTES: "-10",
        MAX_UPLOAD_FILES_PER_REQUEST: "abc",
      }),
    ).toEqual({
      maxFileBytes: DEFAULT_MAX_UPLOAD_FILE_BYTES,
      maxFilesPerRequest: DEFAULT_MAX_UPLOAD_FILES,
    });
  });
});

describe("validateUploadedFile", () => {
  const limits = { maxFileBytes: 1024 * 1024, maxFilesPerRequest: 3 };

  it("accepts all supported document formats within size limits", () => {
    for (const name of ["rfp.pdf", "spec.DOCX", "legacy.doc", "cost.xlsx", "sheet.xls", "data.csv", "notes.txt", "brief.md"]) {
      expect(validateUploadedFile({ name, size: 1024 }, limits)).toEqual({ ok: true });
    }
  });

  it("rejects unsupported or missing extensions with 400", () => {
    for (const name of ["malware.exe", "script.sh", "index.html", "payload.js", "noextension"]) {
      const res = validateUploadedFile({ name, size: 512 }, limits);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(400);
        expect(res.code).toBe("unsupported_type");
      }
    }
  });

  it("rejects empty files with 400", () => {
    const res = validateUploadedFile({ name: "empty.pdf", size: 0 }, limits);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.code).toBe("empty_file");
    }
  });

  it("rejects oversized files with 413", () => {
    const res = validateUploadedFile({ name: "huge.pdf", size: limits.maxFileBytes + 1 }, limits);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(413);
      expect(res.code).toBe("file_too_large");
    }
  });
});

describe("validateUploadBatch", () => {
  const limits = { maxFileBytes: 1024 * 1024, maxFilesPerRequest: 2 };

  it("rejects empty batches and batches exceeding maxFilesPerRequest", () => {
    const empty = validateUploadBatch([], limits);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("no_files");

    const tooMany = validateUploadBatch(
      [
        { name: "a.pdf", size: 100 },
        { name: "b.pdf", size: 100 },
        { name: "c.pdf", size: 100 },
      ],
      limits,
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) {
      expect(tooMany.status).toBe(400);
      expect(tooMany.code).toBe("too_many_files");
    }
  });

  it("rejects the batch if any file fails validation", () => {
    const res = validateUploadBatch(
      [
        { name: "ok.pdf", size: 100 },
        { name: "bad.sh", size: 100 },
      ],
      limits,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.code).toBe("unsupported_type");
      expect(res.fileName).toBe("bad.sh");
    }
  });
});
