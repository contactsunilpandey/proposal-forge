# Request for Proposal: Hybrid Factory Telemetry

Reference: FIC-RFP-27-01  
Issuer: Flintmere Components, a fictional manufacturer  
Contact: sourcing@flintmere.example

## Context and outcome

Flintmere Components operates four discrete manufacturing sites producing machined housings and assembly fixtures. Each site has existing controllers and a mixture of older machine interfaces. The operations team currently receives spreadsheets at the end of each shift and cannot easily distinguish missing telemetry from a machine that has stopped. Flintmere seeks a bounded pilot that makes equipment state and event freshness visible to supervisors while preserving existing production controls. The pilot covers two sites and twelve machines. Expansion to the remaining sites is an option for a future procurement and must not be included in the base price.

The desired architecture combines site gateways with a central cloud service. Gateways should collect read-only observations, buffer data during network interruptions and forward normalized events when connectivity returns. The cloud service should retain event timestamps and ingestion timestamps separately, expose freshness indicators and provide a simple role-based dashboard. No system in the pilot may issue machine commands, alter controller settings or participate in safety functions.

## Requirements

- REQ-01: Describe a hybrid edge/cloud design with outbound encrypted communication, site isolation and a documented store-and-forward mechanism. Explain how duplicate event identifiers are handled after reconnect.
- REQ-02: Ingest observations from the existing documented MQTT interface and map machine identifier, event time, state and quality flag to a common schema. Unknown quality values must remain visible as unknown.
- REQ-03: Provide a dashboard showing last observation time, current reported state and stale-data warnings. Distinguish stale telemetry from a confirmed machine stop.
- REQ-04: Restrict site views to assigned operators and provide a read-only central operations view. Describe access logging and the process for removing access.
- REQ-05: Demonstrate recovery from a simulated thirty-minute network outage without sending control commands. Report missing and duplicate events against a supplied synthetic test stream.
- REQ-06: Deliver an operating guide, a data mapping register and a handover session for site staff. Document dependencies on client network and gateway infrastructure.
- REQ-07: Provide a ten-week pilot schedule with discovery, mapping, integration, acceptance and handover milestones. Identify client decisions needed before each milestone.
- REQ-08: Describe standard support and separately identify any proposed enhanced coverage. State approval dependencies for commitments beyond the supplier's standard offer.

## Acceptance and commercial response

The acceptance exercise uses a synthetic event stream supplied during discovery. The parties will agree the sample size, timing tolerance and acceptable duplicate handling before testing. The dashboard must show when the last observation is older than the agreed threshold. A supervisor will review the mapping and outage evidence before pilot acceptance. Acceptance of the pilot does not authorize access to additional production machines.

Provide a USD commercial breakdown for implementation work and one year of support. Identify quantities, unit rates and excluded hardware or integration work. Price only the defined pilot and distinguish optional services from the base offer. State assumptions that affect delivery and identify any approval needed before an enhanced service can be offered.

## Open decisions

1. Gateway procurement and ownership are not assigned. Confirm whether Flintmere supplies compatible gateways or expects a separate hardware quotation.
2. The required cloud retention period and hosting region are not yet approved. Clarify both before final design and avoid assuming unrestricted transfer.
3. The required outage buffer duration beyond the acceptance simulation and the desired support coverage are undecided. Confirm these before making a binding service commitment.

The procurement team will review clarification responses before authorizing a final offer. No purchase order, production access or permission to install hardware is implied by this request.
