"use client";
/* eslint-disable @next/next/no-img-element */

import { resolveAgentCatalog, resolveTeamRosterFaceCards } from "@/lib/valorantCatalog";

interface MatchupFaceoffStripProps {
  attackTeam: string;
  defenseTeam: string;
  mapName?: string;
}

export default function MatchupFaceoffStrip({
  attackTeam,
  defenseTeam,
  mapName,
}: MatchupFaceoffStripProps) {
  if (!defenseTeam || defenseTeam.toLowerCase().includes("solo")) return null;
  const atk = resolveTeamRosterFaceCards(attackTeam);
  const def = resolveTeamRosterFaceCards(defenseTeam);

  return (
    <div aria-label="Head-to-Head VCT 5v5 Face Cards" className="h2h-faceoff-strip">
      <div className="h2h-roster atk">
        <span className="h2h-side-badge atk">ATK // {attackTeam.toUpperCase()}</span>
        <div className="h2h-cards-row">
          {atk.map((slot) => {
            const ag = resolveAgentCatalog(slot.agent);
            return (
              <div className="h2h-face-card atk" key={`atk-${slot.player}`} title={`${slot.player} (${ag.name} · ${slot.role})`}>
                <img alt={ag.name} referrerPolicy="no-referrer" src={ag.faceCard} />
                <div className="h2h-face-meta">
                  <strong>{slot.player}</strong>
                  <span>{ag.name}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="h2h-vs-core">
        <strong>VS</strong>
        <span>{(mapName || "COLLISION").toUpperCase()}</span>
      </div>

      <div className="h2h-roster def">
        <div className="h2h-cards-row right">
          {def.map((slot) => {
            const ag = resolveAgentCatalog(slot.agent);
            return (
              <div className="h2h-face-card def" key={`def-${slot.player}`} title={`${slot.player} (${ag.name} · ${slot.role})`}>
                <img alt={ag.name} referrerPolicy="no-referrer" src={ag.faceCard} />
                <div className="h2h-face-meta">
                  <strong>{slot.player}</strong>
                  <span>{ag.name}</span>
                </div>
              </div>
            );
          })}
        </div>
        <span className="h2h-side-badge def">DEF // {defenseTeam.toUpperCase()}</span>
      </div>
    </div>
  );
}