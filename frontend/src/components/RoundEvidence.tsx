import type { RoundEvidence } from "@/lib/api";

interface RoundEvidenceProps {
  rounds: RoundEvidence[];
  onSelect: (round: RoundEvidence) => void;
  compact?: boolean;
}

export default function RoundEvidenceChips({
  rounds,
  onSelect,
  compact = false,
}: RoundEvidenceProps) {
  if (rounds.length === 0) {
    return <span className="muted-copy">No round proofs in this sample.</span>;
  }

  return (
    <div className={`evidence-list${compact ? " evidence-list-compact" : ""}`}>
      {rounds.map((round) => (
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
    </div>
  );
}