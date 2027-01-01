"use client";

import { useState } from "react";
import type { VerificationAudit, VerificationClaim } from "@/lib/api";

interface VerificationAuditStripProps {
  verification?: VerificationAudit;
}

const CATEGORY_LABELS: Record<VerificationClaim["category"], string> = {
  player: "PLAYER",
  weapon: "WEAPON",
  stat: "STAT",
  coordinate: "COORD",
};

export default function VerificationAuditStrip({ verification }: VerificationAuditStripProps) {
  const [expanded, setExpanded] = useState(false);

  if (!verification) return null;

  const clean = verification.stripped_count === 0;
  const summary = clean
    ? `✓ ${verification.verified_count}/${verification.total_claims} CLAIMS VERIFIED · 0 HALLUCINATIONS STRIPPED · ${verification.evidence_rounds_count} ROUNDS CITED`
    : `⚠ ${verification.verified_count}/${verification.total_claims} VERIFIED · ${verification.stripped_count} UNGROUNDED CLAIM${verification.stripped_count === 1 ? "" : "S"} STRIPPED`;

  return (
    <section className={`verification-audit${clean ? " is-clean" : " has-stripped"}`} aria-label="Tactical claim verification">
      <div className="verification-audit-bar">
        <span className="verification-audit-summary" title={verification.scope_label}>{summary}</span>
        <button
          aria-expanded={expanded}
          className="verification-audit-toggle"
          onClick={() => setExpanded((value) => !value)}
          type="button"
        >
          AUDIT {expanded ? "▴" : "▾"}
        </button>
      </div>
      {expanded && (
        <div className="verification-audit-drawer">
          <div className="verification-audit-scope">
            SCOPE · {verification.scope_label} · {verification.evidence_rounds_count} ROUNDS
          </div>
          {verification.claims.length > 0 ? verification.claims.map((claim, index) => (
            <div className={`verification-audit-claim${claim.status === "stripped" ? " is-stripped" : ""}`} key={`${claim.category}-${claim.value}-${index}`}>
              <span className={`verification-audit-category category-${claim.category}`}>{CATEGORY_LABELS[claim.category]}</span>
              <strong className="verification-audit-value">{claim.value}</strong>
              <span className={`verification-audit-result${claim.status === "stripped" ? " is-stripped" : ""}`}>
                {claim.status === "verified" ? "✓ VERIFIED" : "✕ STRIPPED"}
              </span>
              <small className="verification-audit-source">{claim.source}</small>
            </div>
          )) : (
            <p className="verification-audit-empty">No recognizable numeric, player, weapon, or coordinate claims were found.</p>
          )}
          {verification.audit_note && <small className="verification-audit-note">{verification.audit_note}</small>}
        </div>
      )}
    </section>
  );
}