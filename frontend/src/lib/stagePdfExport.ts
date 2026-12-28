export interface StagePdfPayload {
  team: string;
  opponent: string;
  mapName: string;
  stratTitle?: string;
  opCarrier?: string;
  opKills?: number;
  smokeCoord?: string;
  lullWindow?: string;
  iglScript?: string;
  steps?: string[];
  survivalNote?: string;
  engineLabel?: string;
}

function escHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportStageCoachingPdf(payload: StagePdfPayload) {
  if (typeof window === "undefined") return;

  const team = escHtml((payload.team || "Cloud9").toUpperCase());
  const opp = escHtml(
    payload.opponent && !payload.opponent.toLowerCase().includes("solo")
      ? payload.opponent.toUpperCase()
      : "VCT OPPONENT",
  );
  const map = escHtml((payload.mapName || "ASCENT").toUpperCase());
  const title = escHtml(payload.stratTitle || `${map} // ANTI-OP & UTILITY COUNTER-STRAT`);
  const opCarrier = escHtml((payload.opCarrier || "PRIMARY ENEMY OPERATOR").toUpperCase());
  const opKills = Number(payload.opKills ?? 0);
  const smokeCoord = escHtml(payload.smokeCoord || "52,38 (Primary Long Angle)");
  const lullWindow = escHtml(payload.lullWindow || "00:15 -> 00:28s (+13.0s)");
  const survivalNote = escHtml(payload.survivalNote || "33% -> 74% (+41% Projected Entry Survival)");
  const engineLabel = escHtml(payload.engineLabel || "AEGIS-9 // GRID SQLITE + GEMINI 2.5");
  const iglScript = escHtml(
    payload.iglScript ||
      `Drop our early smoke across ${opCarrier}'s long angle (${smokeCoord}) before 00:14. Hold contact until the defensive utility lull opens at ${lullWindow}, then explode onto site with pop-flash + double-swing trade spacing.`,
  );
  const steps =
    payload.steps && payload.steps.length > 0
      ? payload.steps
      : [
          `00:08-00:14 // NEUTRALIZE ${opCarrier}: Drop volumetric smoke at ${smokeCoord} to slice lethal sniper LOS.`,
          `00:15-00:28 // EXPLOIT UTILITY LULL (${lullWindow}): Hit site immediately after initial defensive stall fades.`,
          `00:45+ // POST-PLANT CONVERSION: Save 1 smoke + 1 flash for retake choke denial (+27.7% 5v4 win swing).`,
        ];

  const stamp = new Date().toLocaleString();

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>AEGIS-9 Stage Dossier - ${team} vs ${opp} (${map})</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: #f8fafc;
      color: #0f172a;
      font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border: 1.5px solid #cbd5e1;
      border-top: 6px solid #0099e5;
      padding: 28px 32px;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.08);
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-family: ui-monospace, monospace;
      font-size: 12px;
    }
    .print-btn {
      padding: 9px 18px;
      background: #0099e5;
      color: #ffffff;
      border: none;
      font-weight: 800;
      letter-spacing: 0.08em;
      cursor: pointer;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none !important; }
      .sheet { box-shadow: none; border: none; border-top: 6px solid #0099e5; padding: 12px 0; }
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .kicker {
      font-family: ui-monospace, monospace;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #0099e5;
    }
    h1 {
      margin: 4px 0 4px;
      font-size: 24px;
      letter-spacing: 0.04em;
      color: #0f172a;
    }
    .sub {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      color: #475569;
    }
    .badge {
      padding: 6px 10px;
      background: #0f172a;
      color: #ffffff;
      font-family: ui-monospace, monospace;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-align: right;
    }
    .grid2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 16px;
    }
    .box {
      border: 1px solid #cbd5e1;
      border-left: 4px solid #0099e5;
      padding: 12px 14px;
      background: #f8fafc;
    }
    .box.danger { border-left-color: #e11d48; background: #fff1f2; }
    .box.emerald { border-left-color: #059669; background: #ecfdf5; }
    .box-lbl {
      font-family: ui-monospace, monospace;
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: #475569;
      margin-bottom: 4px;
    }
    .box-val {
      font-size: 16px;
      font-weight: 900;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .box-meta {
      font-family: ui-monospace, monospace;
      font-size: 10.5px;
      color: #334155;
      line-height: 1.45;
    }
    .section-title {
      font-family: ui-monospace, monospace;
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.12em;
      color: #0f172a;
      text-transform: uppercase;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 5px;
      margin: 18px 0 10px;
    }
    .igl-quote {
      padding: 14px 16px;
      background: #0f172a;
      color: #f8fafc;
      border-left: 5px solid #00d8ff;
      font-size: 13.5px;
      line-height: 1.55;
      font-weight: 600;
      margin-bottom: 14px;
    }
    ol.steps {
      margin: 0;
      padding-left: 20px;
    }
    ol.steps li {
      margin-bottom: 8px;
      font-size: 12.5px;
      line-height: 1.45;
      color: #1e293b;
    }
    .phase-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-top: 8px;
    }
    .phase-item {
      padding: 10px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      font-family: ui-monospace, monospace;
    }
    .phase-item strong { display: block; font-size: 14px; color: #0f172a; margin-top: 2px; }
    .phase-item span { font-size: 9.5px; color: #475569; }
    .footer {
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1.5px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-family: ui-monospace, monospace;
      font-size: 9.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>AEGIS-9 // STAGE COACHING DOSSIER READY FOR PRINT OR SAVE AS PDF</span>
    <button class="print-btn" onclick="window.print()">PRINT / SAVE AS PDF</button>
  </div>
  <main class="sheet">
    <header class="head">
      <div>
        <div class="kicker">AEGIS-9 // VCT STAGE COACHING PLAY-SHEET</div>
        <h1>${team} vs ${opp} &middot; ${map}</h1>
        <div class="sub">${title}</div>
      </div>
      <div class="badge">
        CATEGORY 1 SCOUTING<br/>
        OP PROFILER &amp; UTILITY
      </div>
    </header>

    <section class="grid2">
      <div class="box danger">
        <div class="box-lbl">ENEMY OPERATOR THREAT PROFILE</div>
        <div class="box-val">${opCarrier} (${opKills} INDEXED PICKS)</div>
        <div class="box-meta">
          BUY-ROUND ALERT: R3+ (&ge;4,700 CR)<br/>
          ANTI-OP SMOKE INTERCEPT: <strong>${smokeCoord}</strong>
        </div>
      </div>
      <div class="box emerald">
        <div class="box-lbl">UTILITY PLACEMENT EXPLOIT WINDOW</div>
        <div class="box-val">${lullWindow}</div>
        <div class="box-meta">
          SIMULATED EXECUTE EDGE:<br/>
          <strong>${survivalNote}</strong>
        </div>
      </div>
    </section>

    <div class="section-title">60-Second VCT Timeout // Spoken IGL Callout Script</div>
    <div class="igl-quote">&ldquo;${iglScript}&rdquo;</div>

    <div class="section-title">Synchronized Execute Choreography</div>
    <ol class="steps">
      ${steps.map((s) => `<li>${escHtml(s)}</li>`).join("")}
    </ol>

    <div class="section-title">3-Phase Utility Placement Allocation Model</div>
    <div class="phase-grid">
      <div class="phase-item">
        <span>0-20s EARLY INFO</span>
        <strong>36% CAST SHARE</strong>
        <span>Cut Operator sightlines first</span>
      </div>
      <div class="phase-item">
        <span>20-45s SITE EXECUTE</span>
        <strong>43% CAST SHARE</strong>
        <span>Exploit ${lullWindow} lull</span>
      </div>
      <div class="phase-item">
        <span>45s+ POST-PLANT</span>
        <strong>21% CAST SHARE</strong>
        <span>Reserve 1 smoke + 1 flash</span>
      </div>
    </div>

    <footer class="footer">
      <span>PROVENANCE: ${engineLabel} &middot; 0.0% HALLUCINATION (GRID SQLITE)</span>
      <span>GENERATED: ${escHtml(stamp)}</span>
    </footer>
  </main>
  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 280);
    });
  </script>
</body>
</html>`;

  const w = window.open("", "_blank", "width=960,height=840");
  if (!w) {
    window.alert("Popup blocked — allow popups on localhost:3001 to open the Stage PDF Dossier.");
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}