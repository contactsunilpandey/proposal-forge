# Request for Proposal: Order Management & Analytics Cloud Modernization

- **RFP Reference:** `RFP-ACME-2026-CLD-01`
- **Issuing Organization:** Acme Retail Holdings (Fictional Sample Entity)
- **Contact:** `rfp-desk@acme-retail.example`
- **Target Go-Live:** Q3 2026 (20-week delivery window)

## 1. Executive Context & Objectives

Acme Retail Holdings operates 40 regional fulfillment warehouses across North America and Europe, processing approximately 12,000 customer orders per day. Acme is retiring its aging on-premises order management and nightly batch reporting stack and invites qualified cloud delivery partners to propose a modernized, managed cloud platform with transparent fixed-price implementation and annual support pricing.

## 2. Functional & Technical Requirements

- **REQ-01 (Cloud Foundation & IaC):** Deploy the modernized order platform on a managed public cloud using Infrastructure-as-Code (Terraform or equivalent) with automated multi-zone failover and environment parity across Dev, UAT, and Production.
- **REQ-02 (Order Ingestion API):** Provide a resilient order ingestion REST/event API targeting sub-250 ms p95 latency with idempotent webhook notifications to Acme's warehouse management system.
- **REQ-03 (Analytics & Identity):** Deliver a daily operational analytics dashboard with role-based access control integrated with Acme's corporate SSO via SAML 2.0 or OIDC.
- **REQ-04 (Legacy ERP Cutover):** Migrate active customer orders and two years of historical order records from Acme's legacy ERP with zero unplanned order-processing downtime during cutover.
- **REQ-05 (Security & Privacy Compliance):** The supplier must hold active **ISO 27001** and **SOC 2 Type II** certifications. Acme also prefers suppliers holding **ISO 27701** privacy certification and expects clear disclosure of any certification gaps.
- **REQ-06 (Regional Data Residency):** Because Acme serves both US and EU shoppers, the proposal must outline data residency controls and hosting regions for order and customer records.
- **REQ-07 (Delivery Timeline & Governance):** Complete discovery, architecture sign-off, core platform build, UAT, and production launch within 20 weeks, with bi-weekly milestone demos and formal UAT exit criteria.
- **REQ-08 (Post-Go-Live Support & SLA):** Provide managed production support after go-live. Acme's target availability is **99.95% monthly uptime** with a **15-minute Priority-1 incident response SLA**.

## 3. Commercial Submission Guidelines

Bidders must submit a structured commercial breakdown in USD covering implementation services (by role/location and workstream), explicit contingency and volume-discount terms, and Year-1 platform licensing and managed support options. State clearly which optional tiers or custom SLA commitments require separate commercial approval.

## 4. Open Items & Clarification Topics

The following items are not yet finalized by Acme Retail Holdings and should be clarified or captured as explicit assumptions before contract award:

1. **EU Data Residency Mandate:** Acme has not confirmed whether EU customer PII must remain strictly inside EU-only cloud regions or may be replicated to a central US analytics warehouse.
2. **Legacy ERP Cutover Scope:** The legacy ERP platform version, exact historical row volume, and permitted weekend maintenance/freeze window will be confirmed during discovery.
3. **Production Support Window:** Acme has not yet decided between standard 8x5 regional business-hours coverage and 24x7 global on-call support for Year 1.
