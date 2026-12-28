"use client";

import { useState } from "react";
import { assessRelease3EvaluatorReadiness, type Release3EvaluatorEvidence } from "@/lib/proposal/evaluator-readiness";

type Result = ReturnType<typeof assessRelease3EvaluatorReadiness>;

export function Release3ReadinessPanel() {
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const load = async (file?: File) => {
    if (!file) return;
    try {
      const evidence = JSON.parse(await file.text()) as Release3EvaluatorEvidence;
      setResult(assessRelease3EvaluatorReadiness(evidence));
      setError("");
    } catch (cause) {
      setResult(undefined);
      setError(cause instanceof Error ? cause.message : "The evidence file is not valid JSON.");
    }
  };
  const percent = (value: number | null) => value === null ? "—" : `${Math.round(value * 100)}%`;

  return <section className="readiness-panel">
    <h3>Release 3 evaluator readiness</h3>
    <p>Import independently reviewed evaluator evidence. This check runs locally in the browser and does not call a model.</p>
    <label className="file-picker">Evaluator evidence JSON<input type="file" accept="application/json,.json" onChange={event => void load(event.target.files?.[0])} /></label>
    {error && <p className="global-error" role="alert">{error}</p>}
    {!result && <p className="ui-muted">No readiness evidence loaded.</p>}
    {result && <>
      <div className={result.ready ? "readiness-verdict pass" : "readiness-verdict fail"} role="status">
        <strong>{result.ready ? "Ready for Release 3 sign-off" : "Release 3 evidence is incomplete"}</strong>
        <span>{result.gates.filter(gate => gate.pass).length} of {result.gates.length} gates passed</span>
      </div>
      <div className="evaluator-metrics">
        <span><strong>{result.metrics.overall.falsePositives}</strong> false positives</span>
        <span><strong>{result.metrics.overall.falseNegatives}</strong> false negatives</span>
        <span><strong>{percent(result.metrics.overall.classificationAccuracy)}</strong> classification accuracy</span>
        <span><strong>{percent(result.metrics.overall.explanationAccuracy)}</strong> explanation accuracy</span>
      </div>
      <div className="readiness-table-wrap"><table className="readiness-table"><thead><tr><th>Gate</th><th>Status</th><th>Evidence</th></tr></thead><tbody>
        {result.gates.map(gate => <tr key={gate.gate}><td>{gate.gate.replaceAll("_", " ")}</td><td><span className={`status-pill ${gate.pass ? "status-completed" : "status-failed"}`}>{gate.pass ? "PASS" : "FAIL"}</span></td><td>{gate.evidence}</td></tr>)}
      </tbody></table></div>
      <p className="ui-muted">{result.limitation}</p>
    </>}
  </section>;
}
