import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import type { EvidenceReference } from "./structured-content";
import type { NormalizedRequirement, ProposalQualityReport } from "./quality-gate";
import { stableId } from "./quality-gate";
import { signature } from "./claim-review";
import type { QualityDecisionEvent } from "./claim-convergence";

export async function persistQualityDecision(proposalId: string, event: QualityDecisionEvent, applied = false): Promise<void> {
  const kind = applied ? "decision_applied" : "decision_intent";
  await pool.query(`INSERT INTO proposal_claim_review_events(record_id,proposal_id,kind,policy_version,content_hash,payload)
    VALUES ($1,$2,$3,'roadmap-v1.1',$4,$5::jsonb) ON CONFLICT (record_id) DO NOTHING`,
    [signature([proposalId, kind, event.id]), proposalId, kind, event.after, JSON.stringify(event)]);
}

export async function persistRequirementCatalog(options: {
  proposalId: string;
  requirements: NormalizedRequirement[];
  evidence: EvidenceReference[];
}): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of options.evidence) {
      const sourceLocation = {
        documentId: item.documentId ?? null, sectionTitle: item.sectionTitle,
        chunkIndex: item.chunkIndex, pageNumber: item.pageNumber ?? null,
        paragraphIndex: item.paragraphIndex ?? null, worksheetName: item.worksheetName ?? null,
        tableId: item.tableId ?? null, cellRange: item.cellRange ?? null, rowIndex: item.rowIndex ?? null,
      };
      await client.query(`INSERT INTO proposal_evidence_versions
        (proposal_id,evidence_id,version,document_id,file_name,document_type,source_location,content_fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
        ON CONFLICT (proposal_id,evidence_id,version) DO UPDATE SET source_location=EXCLUDED.source_location`,
      [options.proposalId, item.sourceId, item.version ?? 1, item.documentId ?? null, item.fileName, item.documentType, JSON.stringify(sourceLocation), stableId("FP", item.excerpt ?? "", JSON.stringify(sourceLocation))]);
    }
    for (const item of options.requirements) {
      await client.query(`INSERT INTO proposal_requirements
        (id,proposal_id,version,classification,statement,authoritative_evidence_ids,source_requirement_ids,supersedes_id,merged_from_ids)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (proposal_id,id,version) DO UPDATE SET classification=EXCLUDED.classification, statement=EXCLUDED.statement,
          authoritative_evidence_ids=EXCLUDED.authoritative_evidence_ids, source_requirement_ids=EXCLUDED.source_requirement_ids`,
      [item.id, options.proposalId, item.version, item.classification, item.statement, item.authoritativeEvidenceIds, item.sourceRequirementIds, item.lineage.supersedesId, item.lineage.mergedFromIds]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function persistQualityReport(proposalId: string, report: ProposalQualityReport): Promise<string> {
  const qualityRunId = randomUUID();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (report.policyVersion) {
      const contentHash = signature([report.policyVersion, report.claimReview, report.findings, report.coverage]);
      await client.query(`INSERT INTO proposal_claim_review_events(record_id,proposal_id,kind,policy_version,content_hash,payload)
        VALUES ($1,$2,'evaluation',$3,$4,$5::jsonb) ON CONFLICT (record_id) DO NOTHING`,
        [signature([proposalId, contentHash]), proposalId, report.policyVersion, contentHash, JSON.stringify(report)]);
    }
    await client.query("DELETE FROM proposal_requirement_section_map WHERE proposal_id = $1", [proposalId]);
    for (const row of report.coverage) {
      for (const sectionKey of row.proposalSectionKeys) {
        await client.query(`INSERT INTO proposal_requirement_section_map
          (proposal_id,requirement_id,requirement_version,section_key,resolution,evidence_ids)
          VALUES ($1,$2,1,$3,$4,$5)
          ON CONFLICT (proposal_id,requirement_id,requirement_version,section_key)
          DO UPDATE SET resolution=EXCLUDED.resolution,evidence_ids=EXCLUDED.evidence_ids`,
        [proposalId, row.requirementId, sectionKey, row.resolution, row.evidenceIds]);
      }
    }
    for (const finding of report.findings) {
      await client.query(`INSERT INTO proposal_quality_findings
        (proposal_id,quality_run_id,finding_id,severity,code,message,requirement_ids,evidence_ids,section_keys)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [proposalId, qualityRunId, finding.id, finding.severity, finding.code, finding.message, finding.requirementIds, finding.evidenceIds, finding.sectionKeys]);
    }
    await client.query("COMMIT");
    return qualityRunId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
