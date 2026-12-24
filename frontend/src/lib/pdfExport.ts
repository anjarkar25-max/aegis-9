export interface StageBinderPayload {
  title: string;
  subtitle: string;
  team: string;
  opponent?: string;
  mapName: string;
  canvasDataUrl: string | null;
  kpis: Array<{ label: string; value: string; accent?: string }>;
  sections: Array<{ heading: string; items: string[] }>;
  coachNotes?: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function exportStageBinderPdf(payload: StageBinderPayload): boolean {
  if (typeof window === "undefined") return false;
  const win = window.open("", "_blank", "width=1240,height=860");
  if (!win) return false;

  const timestamp = new Date().toLocaleString();
  const kpiHtml = payload.kpis
    .slice(0, 5)
    .map(
      (k) => `
      <div class="kpi">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-val" style="color:${k.accent || "#38bdf8"}">${escapeHtml(k.value)}</div>
      </div>`,
    )
    .join("");

  const sectionsHtml = payload.sections
    .filter((s) => s.items.length > 0)
    .map(
      (s) => `
      <div class="card">
        <div class="card-h">${escapeHtml(s.heading)}</div>
        <ul>
          ${s.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
        </ul>
      </div>`,
    )
    .join("");

  const mapHtml = payload.canvasDataUrl
    ? `<img src="${payload.canvasDataUrl}" alt="Tactical Map Snapshot" class="map-img" />`
    : `<div class="map-empty">LIVE MAP SNAPSHOT UNAVAILABLE (CORS RESTRICTED)</div>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>STRATOS // ${escapeHtml(payload.title)}</title>
  <style>
    @page { size: landscape; margin: 9mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 18px;
      background: #070a12;
      color: #ece8e1;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    }
    .sheet {
      max-width: 1180px;
      margin: 0 auto;
      border: 1px solid #1f2a40;
      border-top: 3px solid #00aeef;
      background: #0b101d;
      padding: 16px 20px;
    }
    .masthead {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 1px solid #1f2a40;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .eyebrow {
      font-family: Consolas, ui-monospace, monospace;
      font-size: 10px;
      letter-spacing: 0.16em;
      color: #38bdf8;
      text-transform: uppercase;
    }
    h1 {
      margin: 2px 0 0;
      font-size: 26px;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #f8fafc;
    }
    .meta {
      text-align: right;
      font-family: Consolas, ui-monospace, monospace;
      font-size: 10px;
      color: #94a3b8;
      line-height: 1.5;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 8px;
      margin-bottom: 12px;
    }
    .kpi {
      background: #070b14;
      border: 1px solid #1e293b;
      border-left: 3px solid #00aeef;
      padding: 7px 10px;
    }
    .kpi-label {
      font-family: Consolas, ui-monospace, monospace;
      font-size: 9px;
      letter-spacing: 0.1em;
      color: #94a3b8;
      text-transform: uppercase;
    }
    .kpi-val {
      font-size: 18px;
      font-weight: 800;
      margin-top: 2px;
    }
    .grid {
      display: grid;
      grid-template-columns: 1.08fr 0.92fr;
      gap: 14px;
      align-items: start;
    }
    .map-frame {
      background: #060912;
      border: 1px solid #26334d;
      padding: 8px;
      text-align: center;
    }
    .map-img {
      width: 100%;
      max-height: 465px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .map-empty {
      padding: 120px 20px;
      color: #64748b;
      font-family: Consolas, ui-monospace, monospace;
      font-size: 11px;
    }
    .intel-col {
      display: grid;
      gap: 10px;
    }
    .card {
      background: #070b14;
      border: 1px solid #1e293b;
      padding: 10px 12px;
    }
    .card-h {
      font-family: Consolas, ui-monospace, monospace;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: #38bdf8;
      text-transform: uppercase;
      margin-bottom: 6px;
      border-bottom: 1px solid #172033;
      padding-bottom: 4px;
    }
    ul {
      margin: 0;
      padding-left: 16px;
      display: grid;
      gap: 5px;
      font-size: 11.5px;
      line-height: 1.42;
      color: #e2e8f0;
    }
    .notes {
      border-left: 3px solid #10b981;
      padding: 7px 10px;
      background: rgba(16, 185, 129, 0.08);
      font-size: 11.5px;
      color: #d1fae5;
      line-height: 1.45;
    }
    .footer {
      margin-top: 12px;
      padding-top: 8px;
      border-top: 1px solid #1f2a40;
      display: flex;
      justify-content: space-between;
      font-family: Consolas, ui-monospace, monospace;
      font-size: 9px;
      color: #64748b;
    }
    .print-bar {
      max-width: 1180px;
      margin: 0 auto 10px;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .print-btn {
      background: #00aeef;
      color: #06101f;
      border: none;
      padding: 7px 14px;
      font-family: Consolas, ui-monospace, monospace;
      font-size: 11px;
      font-weight: 800;
      cursor: pointer;
    }
    @media print {
      body { padding: 0; }
      .print-bar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="print-btn" onclick="window.print()">PRINT / SAVE AS PDF</button>
  </div>
  <main class="sheet">
    <header class="masthead">
      <div>
        <div class="eyebrow">STRATOS // VCT STAGE COACH BINDER &middot; ${escapeHtml(payload.subtitle)}</div>
        <h1>${escapeHtml(payload.title)}</h1>
      </div>
      <div class="meta">
        <div><strong>TEAM:</strong> ${escapeHtml(payload.team)}${payload.opponent ? ` VS ${escapeHtml(payload.opponent)}` : ""}</div>
        <div><strong>MAP:</strong> ${escapeHtml(payload.mapName.toUpperCase())}</div>
        <div><strong>GENERATED:</strong> ${escapeHtml(timestamp)}</div>
      </div>
    </header>
    ${kpiHtml ? `<section class="kpis">${kpiHtml}</section>` : ""}
    <section class="grid">
      <div class="map-frame">${mapHtml}</div>
      <div class="intel-col">
        ${sectionsHtml}
        ${payload.coachNotes ? `<div class="card"><div class="card-h">STAGE TIMEOUT CALL &amp; NOTES</div><div class="notes">${escapeHtml(payload.coachNotes)}</div></div>` : ""}
      </div>
    </section>
    <footer class="footer">
      <span>STRATOS TACTICAL OPERATING SYSTEM &middot; VERIFIED GRID VCT TELEMETRY</span>
      <span>GROUNDED 1-PAGE STAGE SHEET &middot; CONFIDENTIAL</span>
    </footer>
  </main>
  <script>
    window.addEventListener("load", function() {
      setTimeout(function() { window.print(); }, 260);
    });
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export function exportWarRoomDomBinder(): boolean {
  if (typeof document === "undefined") return false;
  const canvas = document.querySelector("canvas.tactical-canvas") as HTMLCanvasElement | null;
  let canvasDataUrl: string | null = null;
  if (canvas) {
    try {
      canvasDataUrl = canvas.toDataURL("image/png");
    } catch {
      canvasDataUrl = null;
    }
  }

  const mapHeading = document.querySelector(".tactical-panel h2")?.textContent?.trim() || "Tactical Map";
  const kpiCards = Array.from(document.querySelectorAll(".kpi-strip .kpi-card")).map((card) => ({
    label: card.querySelector(".kpi-label")?.textContent?.trim() || "METRIC",
    value: card.querySelector(".kpi-value")?.textContent?.trim() || "-",
  }));

  const bulletTexts = Array.from(document.querySelectorAll(".intel-sidebar .counter-card, .intel-sidebar .danger-card, .intel-sidebar .callout-row"))
    .slice(0, 8)
    .map((el) => el.textContent?.replace(/\s+/g, " ").trim() || "")
    .filter(Boolean);

  return exportStageBinderPdf({
    title: `${mapHeading} Tactical Dossier`,
    subtitle: "WAR ROOM SCOUTING REPORT",
    team: document.querySelector(".masthead-title")?.textContent?.trim() || "STRATOS",
    mapName: mapHeading.split(" ")[0] || mapHeading,
    canvasDataUrl,
    kpis: kpiCards.length > 0 ? kpiCards : [{ label: "TELEMETRY", value: "GRID SQLITE" }],
    sections: [
      {
        heading: "VERIFIED SCOUTING CALLS & DANGER ZONES",
        items: bulletTexts.length > 0
          ? bulletTexts
          : ["Live tactical map snapshot exported from STRATOS War Room."],
      },
    ],
  });
}