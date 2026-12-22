"use client";

import { useState } from "react";
import type { RoundEvidence } from "@/lib/api";

interface RoundEvidenceProps {
  rounds: RoundEvidence[];
  onSelect: (round: RoundEvidence) => void;
  compact?: boolean;
  maxVisible?: number;
  disableCollapse?: boolean;
}

export default function RoundEvidenceChips({
  rounds,
  onSelect,
  compact = false,
  maxVisible,
  disableCollapse = false,
}: RoundEvidenceProps) {
  const limit = maxVisible ?? (compact ? 6 : 12);
  const listKey = rounds
    .map((round) => `${round.series_id}:${round.map_name}:${round.round_number}`)
    .join("|");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  if (rounds.length === 0) {
    return <span className="muted-copy">No round proofs in this sample.</span>;
  }

  const canCollapse = !disableCollapse && rounds.length > limit;
  const isExpanded = !canCollapse || expandedKey === listKey;
  const visibleRounds = isExpanded ? rounds : rounds.slice(0, limit);
  const hiddenCount = rounds.length - visibleRounds.length;

  return (
    <div className={`evidence-list${compact ? " evidence-list-compact" : ""}`}>
      {visibleRounds.map((round) => (
        <button
          className="evidence-chip"
          key={`${round.series_id}-${round.map_name}-${round.round_number}`}
          onClick={() => onSelect(round)}
          title={`Open ${round.map_name}, round ${round.round_number} from series ${round.series_id}`}
          type="button"
        >
          <span>{round.map_name.slice(0, 3).toUpperCase()}</span>
          <span>R{round.round_number}</span>
        </button>
      ))}
      {canCollapse && (
        <button
          className="evidence-chip"
          onClick={() => setExpandedKey(isExpanded ? null : listKey)}
          style={{
            borderColor: "rgba(0, 174, 239, 0.45)",
            color: "#38BDF8",
            background: "rgba(0, 174, 239, 0.08)",
          }}
          type="button"
        >
          {isExpanded ? "SHOW LESS" : `+ SHOW ALL (${hiddenCount + visibleRounds.length})`}
        </button>
      )}
    </div>
  );
}