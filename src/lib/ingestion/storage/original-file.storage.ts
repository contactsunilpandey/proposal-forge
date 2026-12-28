// src/lib/ingestion/storage/original-file.storage.ts

import path from "path";

import {
  mkdir,
  writeFile,
} from "fs/promises";

export interface StoredFile {
  path: string;

  filename: string;
}

export async function storeOriginalFile(
  buffer: Buffer,
  documentId: string,
  filename: string
): Promise<StoredFile> {
  const safeFilename =
    filename.replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );

  const uploadDir =
    path.join(
      process.cwd(),
      "uploads",
      documentId
    );

  await mkdir(
    uploadDir,
    {
      recursive: true,
    }
  );

  const filePath =
    path.join(
      uploadDir,
      safeFilename
    );

  await writeFile(
    filePath,
    buffer
  );

  return {
    path: filePath,

    filename:
      safeFilename,
  };
}