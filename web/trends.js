function showTrends() {
  const versions = new Map(runs.map((r) => [r.signature, r.name]));
  $("series").replaceChildren(
    ...Array.from(
      versions,
      ([key, name]) => new Option(name + " · " + key.slice(0, 7), key),
    ),
  );
  $("series").value = report.signature;
  selectVersion();
}

function selectVersion() {
  const models = new Set(
    runs.filter((r) => r.signature === $("series").value).map((r) => r.model),
  );
  $("target").replaceChildren(
    new Option("All sources", ""),
    ...Array.from(
      models,
      (m) => new Option(m || "Recorded replies", JSON.stringify(m)),
    ),
  );
  drawTrend();
}

function drawTrend() {
  const version = $("series").value;
  const source = $("target").value;
  const entries = runs.filter(
    (r) =>
      r.signature === version &&
      (!source || JSON.stringify(r.model) === source),
  );
  showEntries(entries);
  const points = entries.slice(0, 24).reverse();
  const rate = $("metric").selectedIndex === 0;
  const value = (r) => (rate ? (100 * r.passed) / r.total : r.blocked);
  const max = rate ? 100 : Math.max(1, ...points.map(value));
  const format = (n) => Number(n.toFixed(1)) + (rate ? "%" : "");
  const color = rate ? "var(--mint)" : "var(--red)";
  const width = Math.max(280, $("chart").clientWidth);
  const x = (i) =>
    points.length === 1
      ? width / 2
      : 47 + (i * (width - 74)) / (points.length - 1);
  const y = (r) => 149 - (130 * value(r)) / max;
  const path = points.map((r, i) => x(i) + "," + y(r)).join(" ");
  const latest = points.at(-1);
  const delta = value(latest) - value(points[0]);
  const ticks = rate
    ? [0, 50, 100]
    : max > 1
      ? [0, Math.floor(max / 2), max]
      : [0, 1];
  $("chart").innerHTML = `
    <div class="line"><strong>${format(value(latest))}</strong>
      <p>${points.length > 1 ? (delta > 0 ? "+" : "") + Number(delta.toFixed(1)) + (rate ? " pp" : "") + " across " + points.length + " runs" : "Run this suite again to compare"}</p>
    </div>
    <svg width="100%" height="186" role="group" aria-label="Recent runs in order">
      ${ticks
        .map(
          (n) => `<text x="0" y="${153 - (130 * n) / max}">${format(n)}</text>
        <path stroke="var(--line)" stroke-dasharray="4 4" d="M43 ${149 - (130 * n) / max}H${width - 16}"/>`,
        )
        .join("")}
      <polyline fill="none" stroke="${color}" stroke-width="2.5" points="${path}"/>
      ${points
        .map(
          (
            r,
            i,
          ) => `<g tabindex="0" role="button" aria-label="Open run ${r.id}, ${format(value(r))}">
        <circle cx="${x(i)}" cy="${y(r)}" r="6" stroke="${color}" stroke-width="3" fill="var(--panel)"/>
        <circle cx="${x(i)}" cy="${y(r)}" r="${Math.min(14, (width - 74) / points.length / 2)}" fill="transparent"/>
        ${i === 0 || i === points.length - 1 || (width - 74) / points.length > 64 ? `<text x="${x(i)}" y="176" text-anchor="middle">#${r.id}</text>` : ""}</g>`,
        )
        .join("")}
    </svg>
    <p id="pointInfo"></p>`;
  function describe(r) {
    $("pointInfo").textContent =
      "#" +
      r.id +
      " · " +
      date(r.created) +
      " · " +
      r.label +
      " · " +
      r.passed +
      "/" +
      r.total +
      " passed · " +
      r.blocked +
      " blocking";
  }
  describe(latest);
  $("chart")
    .querySelectorAll("g")
    .forEach((el, i) => {
      el.onfocus = el.onmouseenter = () => describe(points[i]);
      el.onclick = () => openRun(points[i].id);
      el.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          el.onclick();
        }
      };
    });
}
$("series").onchange = selectVersion;
$("target").onchange = $("metric").onchange = drawTrend;
window.addEventListener("resize", () => {
  if ($("trends").isConnected && !$("trends").hidden) drawTrend();
});
