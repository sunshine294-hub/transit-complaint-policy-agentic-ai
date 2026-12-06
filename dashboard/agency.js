"use strict";

function fillIssueOptions(id) {
  $(id).replaceChildren(option("내용에서 제안", ""), ...globalThis.H404Complaints.TYPES.map(({ id, label }) => option(label, id)));
}

function complaintTimeLabel({ hour, score }) {
  return hour == null ? "탑승 시각 미입력" : `${hour}시대 ${score == null ? "지수 미확인" : `${metric(score)} 가중 분/명`}`;
}

function changeLabel(value) {
  return Number.isFinite(value) ? `${value > 0 ? "+" : ""}${metric(value)}` : "미확인";
}

function comparisonChart(rows) {
  const chart = element("div", null, "compare-chart");
  chart.setAttribute("aria-hidden", "true");
  const maximum = Math.max(1, ...rows.flatMap(({ baseline, candidate }) => [baseline, candidate]).filter(Number.isFinite));
  for (const row of rows) {
    const group = element("div", null, "compare-group");
    group.append(element("span", row.label));
    for (const key of ["baseline", "candidate"]) {
      const track = element("div", null, `compare-track ${key}`);
      const bar = element("span");
      if (Number.isFinite(row[key])) bar.style.width = `${row[key] / maximum * 100}%`;
      track.append(bar, element("strong", row[key] == null ? "미확인" : metric(row[key])));
      group.append(track);
    }
    chart.append(group);
  }
  return chart;
}

function initAgency() {
  const complaints = globalThis.H404Complaints;
  const engine = globalThis.H404Scenario;
  const complaintForm = $("agency-complaint");
  const simulationForm = $("agency-scenario");
  const field = (name) => complaintForm.elements.namedItem(name);
  const sim = (name) => simulationForm.elements.namedItem(name);
  const complaintPanel = $("complaint-result");
  const simulationPanel = $("scenario-result");
  const summary = $("scenario-summary");
  fillIssueOptions("agency-issue");
  field("countThreshold").value = complaints.DEFAULTS.countThreshold;
  field("scoreThreshold").value = complaints.DEFAULTS.scoreThreshold;

  function assessComplaint(event) {
    event?.preventDefault();
    const inputs = Object.fromEntries(new FormData(complaintForm));
    const period = inputs.period.trim();
    const result = complaints.assess(data, { ...inputs, count: period ? inputs.count : "" });
    const frequency = result.frequency.count == null ? "미확인" : `${result.frequency.count}건 · ${period}`;
    const score = result.absolute.score == null ? "미확인" : `${metric(result.absolute.score)} 가중 분/명`;
    const levelText = { high: "높음", low: "낮음", unknown: "미확인" };
    complaintPanel.replaceChildren(
      element("p", `${result.classification.label} · ${result.classification.priority}`, "pill"),
      element("p", `${result.issue.label} · ${result.band?.label ?? "시간대 미확인"} · ${complaintTimeLabel(result.hourly)}`),
      element("p", `시간대 절대 불편지수 ${score} (${levelText[result.absolute.level]}) · 모의 민원 빈도 ${frequency} (${levelText[result.frequency.level]})`),
      element("p", result.classification.action),
      ...result.notes.map((note) => element("p", note, "meta")),
    );
    if (inputs.count !== "" && !period) complaintPanel.append(element("p", "집계 기간을 입력하면 모의 건수가 분류에 반영됩니다.", "notice warning"));
    return result;
  }

  function resetSimulation() {
    summary.replaceChildren();
    simulationPanel.replaceChildren();
  }

  function refreshDepartures() {
    const departures = engine?.departures(data, sim("baseId").value) ?? [];
    sim("from").replaceChildren(option("시각 이동 없이 조건 비교", ""), ...departures.map((time) => option(time, time)));
    syncDeparture();
  }

  function syncDeparture() {
    sim("to").value = sim("from").value;
    sim("to").disabled = !sim("from").value;
    sim("to").required = Boolean(sim("from").value);
  }

  function calculateScenario(event) {
    event?.preventDefault();
    resetSimulation();
    const selectedDay = field("dayType").value;
    if (!engine || selectedDay !== "saturday") {
      summary.append(element("p", "토요일 배차 모형만 계산할 수 있습니다.", "notice warning"));
      return;
    }
    const inputs = Object.fromEntries(new FormData(simulationForm));
    const selected = analysis.toMinutes(field("time").value);
    const targetHour = selected == null ? null : Math.floor(selected / 60);
    if (targetHour == null || targetHour < 4 || targetHour > 23) {
      summary.append(element("p", "민원 요청 시각을 04:00~23:59 사이로 입력해 주세요.", "notice warning"));
      return;
    }
    const result = engine.compare(data, {
      baseId: inputs.baseId, from: inputs.from || undefined, to: inputs.to || undefined,
      fleet: Number(inputs.fleet), targetHour,
    });
    if (result.status !== "ready") {
      summary.append(element("p", result.reason ?? "계산 가능한 배차 대안을 확인할 수 없습니다.", "notice warning"));
      return;
    }
    const { baseline, candidate, bands, constraints, hourly, departureChanges } = result;
    const targetBand = bands.find(({ start, end }) => targetHour >= start && targetHour < end);
    const impact = complaints.compareImpact(bands, targetBand?.id, { sameResources: Number(inputs.fleet) === 5 });
    const verdict = result.modelFeasible && result.publishedCompatible ? "모형 조건 충족 · 실제 배정 검토 필요" : "적용 보류 · 미충족 조건 확인";
    const ratio = impact.status === "ready" ? `${metric(impact.ratio)}%` : "산출 대상 아님";
    summary.append(element("p", verdict, result.modelFeasible && result.publishedCompatible ? "notice" : "notice warning"));
    if (Number(inputs.fleet) !== 5) summary.append(element("p", "차량 보유 한도 실험입니다. 같은 시간표의 승객 지수는 차량 한도만 바꿔도 그대로입니다.", "meta"));
    if (!inputs.from) summary.append(element("p", "시간표 편집 없이 입력한 차량 한도로 운영 조건을 다시 확인했습니다.", "meta"));
    const effects = element("section", null, "card");
    effects.append(element("h3", "직접 조정한 시간표의 모형 결과"));
    const metrics = element("div", null, "metric-grid");
    metrics.append(
      tile(`${metric(baseline.total)} → ${metric(candidate.total)}`, "하루 평균 · 가중 분/명"),
      tile(targetBand ? changeLabel(targetBand.delta) : "미확인", `${targetBand?.label ?? "대상 시간대"} 변화 · 가중 분/명`),
      tile(ratio, "다른 시간대의 불편 증가 비율"),
    );
    effects.append(metrics, sourceNote("비율은 같은 5대 조건에서 다른 시간대 불편 증가분의 승객 가중 합계를 대상 시간대의 개선분으로 나눈 값입니다. 대상 개선이 없거나 차량 조건을 바꾸면 산출하지 않습니다."));
    if (impact.affected.length) effects.append(element("p", `불편 증가 시간대 · ${impact.affected.map(({ label }) => label).join(", ")}`, "notice warning"));
    effects.append(element("p", "위 막대는 편집 전, 아래 막대는 편집 후입니다. 값이 낮을수록 모형상 불편이 적습니다.", "meta"));
    effects.append(comparisonChart(bands), table(["희망 탑승 시간대", "편집 전", "편집 후", "변화"], bands.map((row) => [row.label, metric(row.baseline), metric(row.candidate), changeLabel(row.delta)])));
    const hourlyDetails = element("details");
    hourlyDetails.append(element("summary", "시간별 지수 보기"), table(["희망 탑승 시각", "편집 전", "편집 후", "변화"], hourly.map((row) => [`${row.hour}시`, metric(row.baseline), metric(row.candidate), changeLabel(row.delta)])));
    effects.append(hourlyDetails);
    const operation = element("section", null, "card");
    operation.append(element("h3", "운영 제약과 변경 출발편"));
    operation.append(table(["항목", "판정", "계산 근거"], constraints.map(({ label, status, detail }) => [label, { pass: "모형상 충족", fail: "미충족", review: "확인 필요" }[status], detail])));
    operation.append(table(["출발 종점", "빠진 시각", "추가된 시각"], [
      ["바이오단지", departureChanges.up.removed.join(", ") || "없음", departureChanges.up.added.join(", ") || "없음"],
      ["수원역", departureChanges.dn.removed.join(", ") || "없음", departureChanges.dn.added.join(", ") || "없음"],
    ]));
    operation.append(sourceNote("토요일 수요와 운행시간 가정에 따른 결과입니다. 적용 여부는 실제 차량·기사 배정, 인허가와 비용을 확인한 뒤 판단해야 합니다.", data.model.reportFile, "최종 보고서"));
    simulationPanel.replaceChildren(effects, operation);
  }

  complaintForm.addEventListener("submit", assessComplaint);
  complaintForm.addEventListener("input", (event) => {
    complaintPanel.replaceChildren();
    if (["time", "dayType"].includes(event.target.name)) resetSimulation();
  });
  $("agency-example").addEventListener("click", () => {
    field("dayType").value = "saturday";
    field("time").value = "14:00";
    field("issue").value = "";
    field("text").value = "오후 2시에 배차 간격이 길어 오래 기다렸습니다.";
    field("count").value = "8";
    field("period").value = "시연용 토요일 4주";
    field("countThreshold").value = complaints.DEFAULTS.countThreshold;
    field("scoreThreshold").value = complaints.DEFAULTS.scoreThreshold;
    resetSimulation();
    assessComplaint();
  });
  $("use-rider").addEventListener("click", () => {
    if (!latestCase?.details) return;
    const input = latestCase.details;
    field("dayType").value = input.day;
    field("time").value = input.complaintTime || input.departure;
    field("issue").value = input.issue;
    field("text").value = input.experience;
    field("count").value = "";
    field("period").value = "";
    resetSimulation();
    assessComplaint();
  });
  simulationForm.addEventListener("submit", calculateScenario);
  simulationForm.addEventListener("input", resetSimulation);
  sim("baseId").addEventListener("change", refreshDepartures);
  sim("from").addEventListener("change", syncDeparture);
  function loadScenario(example) {
    if (!example) return;
    field("dayType").value = "saturday";
    field("time").value = analysis.toClock(example.targetHour * 60);
    assessComplaint();
    sim("baseId").value = example.baseId;
    refreshDepartures();
    sim("from").value = example.from;
    syncDeparture();
    sim("to").value = example.to;
    sim("fleet").value = example.fleet;
    calculateScenario();
  }
  $("scenario-example").addEventListener("click", () => loadScenario(engine?.DEMO));
  $("fleet-example").addEventListener("click", () => loadScenario(engine?.FLEET_DEMO));
  refreshDepartures();
  assessComplaint();
}
