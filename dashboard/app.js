"use strict";

const $ = (id) => document.getElementById(id);
const data = globalThis.H404_DATA;
const analysis = globalThis.H404Analysis;
const residentMode = new URLSearchParams(location.search).get("audience") === "resident";
if (residentMode) document.body.dataset.audience = "resident";

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(text, href) {
  const node = element("a", text);
  node.href = href;
  return node;
}

function option(label, value) {
  return new Option(label, value);
}

function tile(value, label) {
  const node = element("div", null, "number-tile");
  node.append(element("strong", value), element("span", label));
  return node;
}

function table(headers, rows) {
  const wrapper = element("div", null, "table-wrap");
  const node = element("table");
  const head = node.createTHead().insertRow();
  for (const label of headers) {
    const cell = element("th", label);
    cell.scope = "col";
    head.append(cell);
  }
  const body = node.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    values.forEach((value, index) => {
      const cell = element(index === 0 ? "th" : "td", value ?? "미확인");
      if (index === 0) cell.scope = "row";
      row.append(cell);
    });
  }
  wrapper.append(node);
  return wrapper;
}

function sourceNote(text, href, label = "원자료") {
  const node = element("p", text, "meta evidence-note");
  if (href) node.append(" · ", link(label, href));
  return node;
}

function stopLabel(stop) {
  const directions = { up: "수원역 방면", turn: "회차", down: "바이오단지 방면" };
  return `${stop.name} · ${stop.sequence}번 ${directions[stop.direction] ?? ""}`;
}

function showPage() {
  const tabs = [...document.querySelectorAll("[data-tab]")];
  const tab = tabs.find(({ hash, dataset }) => hash === location.hash && !(residentMode && dataset.tab === "agency"))?.dataset.tab ?? "rider";
  for (const item of tabs) {
    const active = item.dataset.tab === tab;
    $(item.dataset.tab).hidden = !active;
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
}

function drawRoute() {
  const canvas = $("route-map");
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  const stops = data.route.stops.filter(({ lat, lon }) => Number.isFinite(lat) && Number.isFinite(lon));
  const lowX = Math.min(...stops.map(({ lon }) => lon));
  const highX = Math.max(...stops.map(({ lon }) => lon));
  const lowY = Math.min(...stops.map(({ lat }) => lat));
  const highY = Math.max(...stops.map(({ lat }) => lat));
  const unit = Math.min((width - 112) / ((highX - lowX) * .8), (height - 38) / (highY - lowY));
  const left = (width - (highX - lowX) * .8 * unit) / 2;
  const top = (height - (highY - lowY) * unit) / 2;
  const point = ({ lon, lat }) => [left + (lon - lowX) * .8 * unit, top + (highY - lat) * unit];
  context.strokeStyle = "#9ec4fa1a";
  context.lineWidth = 1;
  for (let x = 16; x < width; x += 23) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  for (let y = 16; y < height; y += 23) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
  context.strokeStyle = "#73b7ff";
  context.lineWidth = 2.25;
  context.lineJoin = "round";
  context.beginPath();
  stops.forEach((stop, index) => {
    if (index === 0) context.moveTo(...point(stop));
    else context.lineTo(...point(stop));
  });
  context.stroke();
  context.fillStyle = "#c9e9ff";
  for (const stop of stops.filter(({ sequence }) => sequence % 4 === 1)) {
    context.beginPath();
    context.arc(...point(stop), 1.8, 0, Math.PI * 2);
    context.fill();
  }
  for (const [sequence, label] of [[1, "바이오단지"], [data.route.turnSequence, "수원역"]]) {
    const stop = stops.find((item) => item.sequence === sequence);
    if (!stop) continue;
    const [x, y] = point(stop);
    context.beginPath();
    context.fillStyle = "white";
    context.arc(x, y, 4, 0, Math.PI * 2);
    context.fill();
    context.font = '700 12px "Malgun Gothic", sans-serif';
    const textWidth = context.measureText(label).width;
    const requestedX = sequence === 1 ? x - 8 - textWidth : x + 8;
    context.textAlign = "left";
    context.fillText(label, Math.max(6, Math.min(requestedX, width - textWidth - 6)), y + (sequence === 1 ? -10 : 11));
  }
}

let exampleActive = false;
let latestCase;

function modelTiles(model) {
  const row = element("div", null, "trip-grid");
  for (const [name, trip] of [["모형 기준안 S0", model.baseline], ["모형 재배치안 S4", model.candidate]]) {
    if (!trip) {
      row.append(tile("조건에 맞는 편 없음", name));
      continue;
    }
    const early = Math.round(trip.earlyMinutes);
    const late = Math.round(trip.lateMinutes);
    const effect = trip.lateMinutes ? `지각 ${late}분` : early ? `조기 ${early}분` : "목표 시각 도착";
    const score = early * analysis.weights.early + late * analysis.weights.late;
    row.append(tile(effect, `${name} · ${trip.departure} 출발, ${trip.arrival} 도착 · 도착 항목 ${score} 가중 분`));
  }
  return row;
}

function clearDiagnosis() {
  $("diagnosis").replaceChildren(element("p", "입력한 조건으로 진단을 실행해 주세요.", "empty"));
  $("draft").value = "";
  $("draft").disabled = true;
  $("copy").disabled = true;
  $("copy-status").textContent = "";
  $("alternatives-card").hidden = true;
  $("use-rider").disabled = true;
}

function renderAlternatives(details, posted) {
  const panel = $("alternatives");
  panel.replaceChildren();
  const routes = data.connections?.routes ?? [];
  const serves = (route, id) => route.stops[id] ?? [];
  const direct = routes.filter((route) => serves(route, details.origin).some((from) =>
    serves(route, details.destination).some((to) => from < to)));
  const names = (items) => [...new Set(items.map(({ name }) => name))].slice(0, 6).join(", ");
  if (posted?.prior && posted.prior !== posted.next) {
    panel.append(element("p", `선택 탑승 시각을 앞당길 수 있다면 ${posted.name}의 H404 ${posted.prior} 게시편을 검토해 보세요.`));
  }
  if (direct.length) {
    panel.append(element("p", `두 정류장에 출발→도착 순서로 정차하는 후보 · ${names(direct)}`));
  } else {
    const outgoing = names(routes.filter((route) => serves(route, details.origin).length));
    const incoming = names(routes.filter((route) => serves(route, details.destination).length));
    if (outgoing) panel.append(element("p", `출발 정류장 경유 후보 · ${outgoing}`));
    if (incoming) panel.append(element("p", `도착 정류장 경유 후보 · ${incoming}`));
    panel.append(element("p", "두 정류장을 순서대로 잇는 대체 노선은 확보한 자료에서 확인되지 않았습니다."));
  }
  panel.append(sourceNote("정류장 경유 정보는 2026-10-27 GBIS 수집본을 사용했습니다. 희망 시각의 운행과 환승 가능 여부는 편별 시간표에서 확인해 주세요.", data.connections?.sourceFile, "경유 자료"));
  panel.append(sourceNote("행복택시와 똑버스는 거주 자격과 서비스 권역을 확인할 수 있습니다.", "../data/alternative_transport/README.md", "대체교통 자료"));
  $("alternatives-card").hidden = false;
}

function renderDiagnosis(event) {
  event?.preventDefault();
  const details = Object.fromEntries(new FormData($("journey")));
  if (!$("standing").validity.valid || ($("standing").value !== "" && !Number.isInteger(Number($("standing").value)))) {
    clearDiagnosis();
    $("diagnosis").replaceChildren(element("p", "입석 시간을 0~1,440 사이의 정수로 입력해 주세요.", "notice warning"));
    $("standing").focus();
    return;
  }
  const complaints = globalThis.H404Complaints;
  const complaint = complaints.assess(data, {
    dayType: details.day, time: details.complaintTime || details.departure,
    issue: details.issue, text: details.experience,
  });
  const result = analysis.diagnose(data, {
    dayType: details.day, originId: details.origin, destinationId: details.destination,
    targetTime: details.target, departureTime: details.departure, complaintTime: details.complaintTime, actualTime: details.actual,
    standingMinutes: details.standing, purpose: details.purpose, issue: complaint.issue.id ? complaint.issue.label : "",
    experience: details.experience, simulated: exampleActive,
  });
  clearDiagnosis();
  const panel = $("diagnosis");
  panel.replaceChildren();
  if (result.missing?.length) {
    const list = element("ul", null, "diagnosis-list");
    for (const item of result.missing) list.append(element("li", item));
    panel.append(element("p", "다음 정보를 확인해 주세요.", "notice warning"), list);
  }
  if (result.issues?.length) panel.append(element("p", result.issues.join(" · "), "pill issue-pill"));
  if (complaint.issue.source === "text") panel.append(element("p", "이용 경험의 표현으로 제안한 유형입니다. 다른 유형을 직접 선택할 수 있습니다.", "meta"));
  if (result.personal) {
    const { totalIndex, arrivalWeightedMinutes, earlyMinutes, lateMinutes } = result.personal;
    const mins = (value) => value == null ? "미입력" : `${value}분`;
    const score = totalIndex ?? arrivalWeightedMinutes;
    if (score != null) panel.append(tile(`${score} 가중 분`, totalIndex == null ? "입력 기반 도착 항목 점수" : "입력 기반 개인 불편지수"));
    panel.append(element("p", `조기 ${mins(earlyMinutes)} · 지각 ${mins(lateMinutes)} · 입석 ${mins(result.personal.standingMinutes)}`, "meta"));
  }
  if (result.model) {
    panel.append(element("p", "토요일 종점 간 이동 모형", "pill"), modelTiles(result.model));
    panel.append(element("p", "도착 항목은 분 단위로 반올림해 계산했습니다. 전체 점수에는 입석 시간이 필요합니다.", "meta"));
    panel.append(link("기관용 배차 대안 비교 보기", "#agency"));
  }
  if (result.posted) {
    const posted = result.posted;
    const gap = posted.gapMinutes == null ? "선택 시각 전후 편 미확인" : `${posted.prior}~${posted.next} 출발 간격 ${posted.gapMinutes}분`;
    panel.append(sourceNote(`게시 시간표 · ${posted.name} · ${gap} · 막차 ${posted.last}`, posted.url));
  }
  if (result.onboard && result.onboard.value != null) {
    const sample = result.onboard;
    panel.append(sourceNote(`STCIS 표본 · ${sample.date} ${sample.hour}시 · ${sample.stopName} ${sample.value}명`, "#evidence", "조회 자료"));
  }
  if (result.status === "ready") {
    if (complaint.band && complaint.absolute.score !== null) {
      panel.append(tile(`${metric(complaint.absolute.score)} 가중 분/명`, `토요일 기준안 · ${complaint.band.label} 모형 평균`));
      panel.append(element("p", `${complaintTimeLabel(complaint.hourly)} · 시간대 전체 모형값이며 개인의 지수와 차이가 있을 수 있습니다.`, "meta"));
    } else if (!details.complaintTime && !details.departure) {
      panel.append(element("p", "시간대 지수를 보려면 불편을 겪은 탑승 시각을 입력해 주세요.", "meta"));
    }
    if (complaint.issue.id) panel.append(element("p", "실민원 접수 건수와 비슷한 불편을 겪은 사람의 비율은 확인할 수 없습니다.", "meta"));
    renderAlternatives(details, result.posted);
    $("use-rider").disabled = false;
  }
  for (const reason of result.reasons ?? []) panel.append(element("p", reason, "meta"));
  if (!panel.childElementCount) panel.append(element("p", "확인 가능한 진단 자료가 없습니다.", "notice"));
  if (result.draft && !result.missing?.length) {
    $("draft").value = result.draft;
    $("draft").disabled = false;
    $("copy").disabled = false;
  }
  latestCase = result.status === "ready" ? { result, details, example: exampleActive } : null;
  renderAgency();
}

function loadExample() {
  $("journey").reset();
  $("day").value = "saturday";
  $("origin").value = "233000297";
  $("destination").value = "201000592";
  $("target").value = "14:50";
  $("complaint-time").value = "14:00";
  $("purpose").value = "생활이동";
  $("issue").value = "headway";
  exampleActive = true;
  $("case-label").hidden = false;
  renderDiagnosis();
}

async function copyDraft() {
  try {
    await navigator.clipboard.writeText($("draft").value);
    $("copy-status").textContent = "민원 초안을 복사했습니다.";
  } catch {
    $("draft").focus();
    $("draft").select();
    $("copy-status").textContent = "선택된 초안을 Ctrl+C로 복사해 주세요.";
  }
}

function metric(value) {
  return typeof value === "number" ? value.toFixed(1) : value;
}

function renderAgency() {
  const report = $("agency-report");
  report.replaceChildren();
  const comparison = analysis.compare(data, "saturday", "S4");
  if (!comparison.baseline || !comparison.candidate) {
    report.append(element("p", "대안 비교용 모형 자료를 확인할 수 없습니다.", "notice warning"));
    return;
  }
  const { baseline, candidate, bands, constraints } = comparison;
  const sample = analysis.diagnose(data, {
    dayType: "saturday", originId: "233000297", destinationId: "201000592", targetTime: "14:50",
    issue: "배차 공백", purpose: "생활이동", simulated: true,
  }).model;
  const metrics = element("div", null, "metric-grid");
  const midday = bands.find(({ label }) => label.includes("12") && label.includes("18"));
  metrics.append(tile(`${metric(baseline.total)} → ${metric(candidate.total)}`, "하루 평균 불편지수 · 가중 분"));
  if (midday) metrics.append(tile(`${metric(midday.baseline)} → ${metric(midday.candidate)}`, "12~18시 평균 불편지수 · 가중 분"));
  if (sample?.baseline && sample?.candidate) metrics.append(tile(`${Math.round(sample.baseline.earlyMinutes)} → ${Math.round(sample.candidate.earlyMinutes)}분`, "14:50 도착 모의 사례 · 조기 도착"));
  report.append(element("p", `재배치안 적용 ${comparison.decision} · 수원역 게시 막차 ${comparison.publishedLast} 유지와 오전 불편 완화가 필요합니다.`, "notice warning"), metrics);
  if (latestCase && !latestCase.example) {
    const { result, details } = latestCase;
    const stops = [details.origin, details.destination].map((id) => data.route.stops.find((stop) => stop.id === id)?.name);
    const riderCase = element("section", null, "card");
    riderCase.append(element("h3", "현재 이용자 진단 사례"));
    riderCase.append(element("p", [`${details.day === "saturday" ? "토요일" : "평일"} · ${stops.join(" → ")}`, details.target && `희망 도착 ${details.target}`, ...result.issues].filter(Boolean).join(" · "), "evidence-note"));
    if (result.model) riderCase.append(modelTiles(result.model));
    else riderCase.append(element("p", "이 이동 조건의 대안별 도착 시각은 확인되지 않았습니다.", "meta evidence-note"));
    report.append(riderCase);
  }
  const effects = element("section", null, "card");
  effects.append(element("h3", "토요일 모형 효과"));
  effects.append(element("p", "위 막대는 S0, 아래 막대는 S4입니다.", "meta"), comparisonChart(bands));
  const rows = bands.map((band) => [band.label, metric(band.baseline), metric(band.candidate), changeLabel(band.delta)]);
  effects.append(table(["모형의 희망 탑승 시간대", "기준안 S0", "재배치 S4", "변화"], rows));
  const middayGaps = [baseline, candidate].map(({ departures }) => {
    const times = departures.up.map(clockMinutes);
    return Math.max(...times.slice(1).map((next, index) => next > 720 && times[index] < 1080 ? next - times[index] : 0));
  });
  effects.append(element("p", `12~18시와 겹치는 수원역 방면 출발 간격의 최댓값 · ${middayGaps[0]} → ${middayGaps[1]}분`, "evidence-note"));
  effects.append(sourceNote("평균 불편지수 단위는 가중 분입니다. 조기 도착 × 0.5 + 지각 × 2 + 입석 × 1.53. 변화량은 반올림 전에 계산합니다.", "../data/capstone/README.md", "캡스톤 자료 설명"));
  report.append(effects);
  const operations = element("section", null, "card");
  operations.append(element("h3", "운영 제약과 검토 사항"));
  const verdict = { pass: "모형상 충족", fail: "미충족", unknown: "확인 필요" };
  operations.append(table(["조건", "기준안 S0", "재배치 S4", "판정"], constraints.map((row) => [row.label, row.baseline, row.candidate, verdict[row.status]])));
  const notes = element("div", null, "report-notes");
  if (comparison.validation?.holdout?.length) {
    notes.append(element("p", "캡스톤의 2026년 9월 표본 밖 시간대별 승차 예측 오차(WAPE)는 재배정 모형 26.4%, 단순 예측 17.3%였습니다. 표의 효과는 토요일 모형의 비교 결과입니다.", "meta"));
  }
  notes.append(element("p", "평일은 게시 시간표와 조회 자료로 점검합니다. 검증된 평일 대안별 불편지수는 확인되지 않았습니다.", "meta"));
  notes.append(element("p", "비식별 실민원 이력과 근무표·비용 자료가 없어 민원 빈도, 미표출 불편, 실제 운영 가능성은 확인이 필요합니다.", "meta"));
  if (typeof comparison.source === "string") notes.append(link("기존 토요일 시뮬레이터 열기", comparison.source));
  if (data.model.reportFile) notes.append(link("캡스톤 최종보고서", data.model.reportFile));
  operations.append(notes);
  report.append(operations);
}

function clockMinutes(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function renderTimetable() {
  const terminal = data.schedule.terminals[Number($("terminal").value)];
  if (!terminal) return;
  const times = terminal.departures;
  const gaps = times.slice(1).map(({ time }, index) => clockMinutes(time) - clockMinutes(times[index].time));
  const panel = $("timetable");
  const summary = element("p", `${times.length}회 출발 · 첫차 ${times[0].time} · 막차 ${times.at(-1).time} · 최대 게시 출발 간격 ${Math.max(...gaps)}분`);
  const schedule = element("ul", null, "schedule");
  for (const { time, note } of times) {
    const item = element("li", note ? `${time}*` : time, note ? "special" : "");
    if (note) item.title = note;
    schedule.append(item);
  }
  panel.replaceChildren(summary, schedule);
  const gapDetails = element("details");
  gapDetails.append(element("summary", "연속 출발편 배차간격 보기"),
    table(["출발 구간", "게시 배차간격"], gaps.map((gap, i) => [`${times[i].time}~${times[i + 1].time}`, `${gap}분`])));
  panel.append(gapDetails);
  const notes = times.filter(({ note }) => note);
  if (notes.length) panel.append(element("p", [...new Set(notes.map(({ note }) => note))].map((note) => `${notes.filter((item) => item.note === note).map(({ time }) => time).join("·")} · ${note}`).join(" / "), "meta"));
  panel.append(sourceNote("평일·주말·공휴일 공통 게시 시각입니다. 중간 정류장별 예정 시각은 확인되지 않았습니다.", data.schedule.sourceUrl, "화성도시공사 게시 자료"));
}

function renderOnboard() {
  const sample = data.ridership.dates.find(({ date }) => date === $("sample-date").value);
  if (!sample) return;
  const sequence = Number($("sample-stop").value);
  const values = sample.values[sequence - 1];
  const hours = data.ridership.hours;
  const panel = $("onboard");
  if (!values) {
    panel.replaceChildren(element("p", "해당 정류장의 조회값을 확인할 수 없습니다.", "notice"));
    return;
  }
  const max = Math.max(0, ...values.filter(Number.isFinite));
  const wrapper = element("div", null, "table-wrap");
  const chart = element("div", null, "bar-chart");
  chart.setAttribute("aria-hidden", "true");
  hours.forEach((hour, index) => {
    const value = values[index];
    const column = element("div", null, "bar-column");
    const track = element("div", null, "bar-track");
    const bar = element("div", null, "bar");
    bar.style.height = `${max && Number.isFinite(value) ? value / max * 100 : 0}%`;
    column.title = `${hour}시 · ${value ?? "미확인"}${value == null ? "" : "명"}`;
    track.append(bar);
    column.append(track, element("span", String(hour).padStart(2, "0")));
    chart.append(column);
  });
  wrapper.append(chart);
  const peakHours = hours.filter((_, index) => values[index] === max);
  const valuesPanel = element("details");
  valuesPanel.append(element("summary", "시간대별 수치 보기"), table(["시간대", "조회 재차인원"], hours.map((hour, index) => [`${hour}시`, values[index]])));
  panel.replaceChildren(element("p", max ? `해당 정류장 최고 조회값 ${max}명 · ${peakHours.map((hour) => `${hour}시`).join("·")}` : "양수로 표시된 재차인원이 없는 조회입니다."), wrapper, valuesPanel);
  panel.append(sourceNote("특정 날짜의 시간대 집계입니다. 차량별 혼잡률·입석·미탑승 여부와 승객 수 합계는 이 값으로 산출할 수 없습니다.", data.ridership.sourceUrl, "STCIS 조회"));
}

function renderCoverage() {
  const samples = data.observations.dates.filter(({ dayType }) => dayType !== "sunday");
  const count = samples.reduce((sum, sample) => sum + sample.rows, 0);
  const panel = $("coverage");
  panel.replaceChildren(
    element("p", `평일·토요일 ${samples.length}일 · 조회 기록 ${count.toLocaleString("ko-KR")}행`),
    table(["수집일", "요일", "최초 조회", "마지막 조회", "기록 행"], samples.map((sample) => [sample.date, sample.dayType === "saturday" ? "토요일" : "평일", sample.start, sample.end, sample.rows.toLocaleString("ko-KR")])),
    sourceNote("최초·마지막 조회 시각과 원본 기록 행 수입니다. 수집 범위 밖 운행 여부나 실제 배차 이행은 이 표로 판정할 수 없습니다.", "../data/capstone/README.md", "차량 위치 자료 설명"),
  );
}

function renderBoardings() {
  const monthly = data.boardings;
  const sample = monthly.days.find(({ dayType }) => dayType === $("boarding-day").value);
  const known = sample.values.filter(Boolean);
  const panel = $("boardings");
  const rows = monthly.hours.map((hour, index) => {
    const value = sample.values[index];
    return [`${hour}시`, value?.boardings?.toLocaleString("ko-KR"), value?.alightings?.toLocaleString("ko-KR")];
  });
  const details = element("details");
  details.append(element("summary", "시간대별 승하차 보기"), table(["시간대", "승차 건수", "하차 건수"], rows));
  const sum = (key) => known.reduce((total, value) => total + value[key], 0).toLocaleString("ko-KR");
  panel.replaceChildren(
    element("p", `표시된 ${known.length}개 시간대 합계 · 승차 ${sum("boardings")}건 · 하차 ${sum("alightings")}건`),
    details,
    sourceNote("대표 수요일·토요일의 노선 전체 집계입니다. 원본에 표시되지 않은 시간대는 미확인으로 표기합니다.", monthly.sourceUrl, "경기 교통DB 조회"),
  );
}

function initialize() {
  showPage();
  addEventListener("hashchange", showPage);
  if (!data || !analysis || !globalThis.H404Complaints) {
    $("load-error").hidden = false;
    document.querySelectorAll("main button, main input, main select, main textarea").forEach((node) => { node.disabled = true; });
    return;
  }
  fillIssueOptions("issue");
  initAgency();
  const stops = data.route.stops.filter(({ boardable }) => boardable);
  for (const id of ["origin", "destination"]) {
    $(id).replaceChildren(option("정류장 선택", ""), ...stops.map((stop) => option(stopLabel(stop), stop.id)));
  }
  $("sample-stop").replaceChildren(...stops.map((stop) => option(stopLabel(stop), stop.sequence)));
  $("sample-stop").value = String(data.route.turnSequence);
  const dates = data.ridership.dates.filter(({ dayType }) => dayType === "weekday" || dayType === "saturday");
  $("sample-date").replaceChildren(...dates.map((sample) => option(`${sample.date} ${sample.dayType === "saturday" ? "토요일" : "금요일"}`, sample.date)));
  $("sample-date").value = dates.find(({ dayType }) => dayType === "saturday")?.date ?? dates[0]?.date;
  $("terminal").replaceChildren(...data.schedule.terminals.map((terminal, index) => option(terminal.name, index)));
  $("schedule-source").textContent = `화성도시공사 · ${data.schedule.validFrom} 적용 게시본`;
  $("journey").addEventListener("submit", renderDiagnosis);
  $("journey").addEventListener("input", () => {
    exampleActive = false;
    latestCase = null;
    $("case-label").hidden = true;
    clearDiagnosis();
    renderAgency();
  });
  $("example").addEventListener("click", loadExample);
  $("copy").addEventListener("click", copyDraft);
  $("print").addEventListener("click", () => print());
  $("terminal").addEventListener("change", renderTimetable);
  $("sample-date").addEventListener("change", renderOnboard);
  $("sample-stop").addEventListener("change", renderOnboard);
  if (data.boardings?.days.length) {
    $("boardings-card").hidden = false;
    $("boardings-month").textContent = `경기 교통DB · ${data.boardings.month} · 단일 및 환승 합계`;
    $("boarding-day").replaceChildren(...data.boardings.days.map((day) => option(day.representativeDay, day.dayType)));
    $("boarding-day").value = "saturday";
    $("boarding-day").addEventListener("change", renderBoardings);
    renderBoardings();
  }
  const route = $("route-map").parentElement;
  new ResizeObserver(drawRoute).observe(route);
  renderAgency();
  renderTimetable();
  renderOnboard();
  renderCoverage();
}

initialize();
