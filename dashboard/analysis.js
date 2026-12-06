(function (root) {
  "use strict";

  const WEIGHTS = Object.freeze({ early: 0.5, late: 2, standing: 1.53 });
  const SIMULATOR = "../data/capstone/06_분석/04_H404_시간표재배치_시뮬레이션(최종)/문서/H404_토요일_시뮬레이터.html";
  const BIO = "233000297";
  const SUWON = "201000592";
  const BIO_END = "233000295";
  const DAYS = { weekday: "평일", saturday: "토요일" };
  const ISSUE_LABELS = {
    headway: "배차 공백", wait: "배차 공백", crowding: "혼잡", crowd: "혼잡",
    standing: "입석", early: "조기 도착", late: "지각", missed: "미탑승",
    last: "막차", lastBus: "막차", other: "기타",
  };
  const EXPERIENCE_PATTERNS = [
    ["배차 공백", /(?:\d+\s*(?:시간|분)(?:\s*(?:넘게|이상|동안|가량|정도))?\s*(?:기다렸|대기했)|오래\s*(?:기다렸|기다려야|대기했)|버스가\s*(?:한참|오랫동안)\s*안\s*왔)/],
    ["혼잡", /(?:만원(?:\s*버스|이었|이라|이어서)|만차(?:라|여서|였)|사람이\s*(?:너무\s*)?많았|발\s*디딜\s*틈이\s*없)/],
    ["미탑승", /(?:버스를\s*(?:놓쳤|못\s*탔|타지\s*못했)|승차하지\s*못했|탑승하지\s*못했)/],
    ["입석", /(?:서서\s*(?:갔|이동했|타고\s*갔)|입석으로\s*(?:갔|이동했)|끝까지\s*앉지\s*못했)/],
    ["지각", /(?:지각했|늦게\s*도착했|제\s*시간에\s*도착하지\s*못했)/],
    ["막차", /(?:막차를\s*(?:놓쳤|못\s*탔|타지\s*못했)|막차가\s*(?:이미|일찍)\s*(?:갔|떠났))/],
  ];

  function toMinutes(time) {
    if (typeof time !== "string" || !/^\d{1,2}:\d{2}$/.test(time)) return null;
    const [hour, min] = time.split(":").map(Number);
    return hour < 24 && min < 60 ? hour * 60 + min : null;
  }

  function toClock(minutes) {
    if (!Number.isFinite(minutes)) return null;
    const rounded = Math.round(minutes);
    const clock = `${String(Math.floor(rounded / 60) % 24).padStart(2, "0")}:${String(rounded % 60).padStart(2, "0")}`;
    return rounded >= 1440 ? `다음 날 ${clock}` : clock;
  }

  const round = (number, digits = 1) => Number(number.toFixed(digits));

  function getStop(data, id) {
    return data.route?.stops.find((stop) => stop.id === id);
  }

  function tripDirection(origin, destination) {
    if (!origin || !destination || origin.sequence >= destination.sequence) return null;
    if (origin.direction === "up" && destination.direction !== "down") return "up";
    if (origin.direction !== "up" && destination.direction === "down") return "dn";
    return null;
  }

  function terminalModelDirection(originId, destinationId) {
    if (originId === BIO && destinationId === SUWON) return "up";
    if (originId === SUWON && destinationId === BIO_END) return "dn";
    return null;
  }

  function terminalFor(data, direction) {
    return data.schedule?.terminals.find((terminal) => terminal.direction === (direction === "dn" ? "down" : direction));
  }

  function departureTimes(scenario, direction) {
    return (scenario?.[direction] ?? [])
      .map((time) => typeof time === "number" ? time : toMinutes(time))
      .filter((time) => Number.isFinite(time))
      .sort((a, b) => a - b);
  }

  function publishedEvidence(data, origin, dayType, time) {
    if (!origin || !data.schedule?.serviceDays.includes(dayType)) return null;
    const terminal = data.schedule.terminals.find((entry) => entry.stopId === origin.id);
    if (!terminal) return null;
    const minutes = terminal.departures.map((entry) => toMinutes(entry.time)).filter(Number.isFinite).sort((a, b) => a - b);
    if (!minutes.length) return null;
    const prior = time === null ? null : minutes.findLast((departure) => departure < time) ?? null;
    const next = time === null ? null : minutes.find((departure) => departure >= time) ?? null;
    return {
      name: terminal.name, prior: toClock(prior), next: toClock(next),
      gapMinutes: prior !== null && next !== null ? next - prior : null,
      departureCount: minutes.length, first: toClock(minutes[0]), last: toClock(minutes.at(-1)),
      validFrom: data.schedule.validFrom, url: data.schedule.sourceUrl,
    };
  }

  function onboardEvidence(data, origin, dayType, time) {
    if (!origin || time === null) return null;
    const sample = data.ridership?.dates.find((entry) => entry.dayType === dayType);
    const hour = Math.floor(time / 60);
    const hourIndex = data.ridership?.hours.indexOf(hour) ?? -1;
    const value = sample?.values[origin.sequence - 1]?.[hourIndex];
    if (!Number.isFinite(value)) return null;
    return { date: sample.date, hour, value, stopName: origin.name, source: data.ridership.sourceUrl };
  }

  function arrivalDifference(target, arrival) {
    const early = Math.max(0, target - arrival);
    const late = Math.max(0, arrival - target);
    return {
      earlyMinutes: round(early), lateMinutes: round(late),
      earlyWeightedMinutes: round(early * WEIGHTS.early, 2),
      arrivalWeightedMinutes: round(early * WEIGHTS.early + late * WEIGHTS.late, 2),
    };
  }

  function modelTrip(model, scenario, direction, earliestDeparture, target) {
    const runtime = model.runtime?.[direction]?.median;
    if (!runtime) return null;
    const trips = departureTimes(scenario, direction)
      .filter((departure) => earliestDeparture === null || departure >= earliestDeparture)
      .map((departure) => ({ departure, arrival: departure + runtime[Math.floor(departure / 60)] }))
      .filter((trip) => Number.isFinite(trip.arrival))
      .sort((a, b) => a.arrival - b.arrival);
    const trip = trips.findLast((entry) => entry.arrival <= target) ?? trips[0];
    if (!trip) return null;
    return {
      departure: toClock(trip.departure), arrival: toClock(trip.arrival),
      ...arrivalDifference(target, trip.arrival),
      standingMinutes: null, totalIndex: null, strictTargetMet: trip.arrival <= target,
    };
  }

  function personalExperience(target, actual, standingValue) {
    const standing = standingValue === "" || standingValue == null ? null : Number(standingValue);
    const validStanding = Number.isFinite(standing) && standing >= 0 && standing <= 1440 ? standing : null;
    if ((target === null || actual === null) && validStanding === null) return null;
    const arrival = target !== null && actual !== null ? arrivalDifference(target, actual) : null;
    const total = arrival && validStanding !== null
      ? round(arrival.arrivalWeightedMinutes + validStanding * WEIGHTS.standing, 2) : null;
    return {
      earlyMinutes: arrival?.earlyMinutes ?? null, lateMinutes: arrival?.lateMinutes ?? null,
      arrivalWeightedMinutes: arrival?.arrivalWeightedMinutes ?? null,
      standingMinutes: validStanding, totalIndex: total,
    };
  }

  function userText(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function suggestIssues(experience) {
    // Free text can describe hypothetical or negated events. Match explicit experiences and keep them as suggestions.
    const statements = experience.split(/[.!?。\n,]/).filter((statement) =>
      !/(?:가정|예를\s*들|만약|않았|않습|아니었|아닙|없었|없습|적이\s*없|일\s*수도|는\s*얘기|다고\s*(?:들었|하더))/.test(statement));
    return EXPERIENCE_PATTERNS.filter(([, pattern]) => statements.some((statement) => pattern.test(statement))).map(([label]) => label);
  }

  function formatDraft({ input, origin, destination, dayType, issues, personal, posted, model }) {
    const day = DAYS[dayType] ?? "[이용 요일]";
    const issue = issues.length ? issues.join("·") : "이용 불편";
    const text = [];
    if (input.simulated) text.push("발표용 모의 민원 초안", "");
    text.push(`제목: H404 ${day} ${issue} 확인 및 개선 요청`, "", "안녕하세요.");
    text.push(`H404 ${day} ${origin?.name ?? "[출발 정류장]"} → ${destination?.name ?? "[도착 정류장]"} 구간의 운행을 확인해 주시기 바랍니다.`);
    const details = [
      input.departureTime && `출발 가능 시각 ${input.departureTime}`,
      input.complaintTime && `${input.simulated ? "모의" : "입력한"} 불편 발생 시각 ${input.complaintTime}`,
      input.targetTime && `목표 도착 시각 ${input.targetTime}`,
      input.actualTime && `${input.simulated ? "가정한" : "입력한 실제"} 도착 시각 ${input.actualTime}`,
      input.purpose && `이동 목적 ${input.purpose}`,
      personal?.standingMinutes != null && `${input.simulated ? "가정한" : "경험한"} 입석 ${personal.standingMinutes}분`,
    ].filter(Boolean);
    if (details.length) text.push(`${details.join(", ")}입니다.`);
    if (input.experience) text.push(`${input.simulated ? "모의 상황" : "직접 경험한 내용"}은 다음과 같습니다. ${input.experience}`);
    if (!input.experience && !input.actualTime && personal?.standingMinutes == null) {
      text.push("[실제 이용 일자, 상황과 발생한 불편을 확인 후 적어 주세요.]");
    }
    if (posted?.gapMinutes != null) {
      text.push(`화성도시공사 ${posted.validFrom} 적용 게시 시간표에서 ${posted.name} 출발 ${posted.prior}와 ${posted.next} 사이 간격은 ${posted.gapMinutes}분입니다.`);
    }
    if (model?.baseline?.strictTargetMet && model?.candidate?.strictTargetMet) {
      text.push(`참고로 캡스톤 토요일 모형의 조기 도착 시간은 기준안 ${Math.round(model.baseline.earlyMinutes)}분, 재배치안 S4 ${Math.round(model.candidate.earlyMinutes)}분입니다.`);
    }
    text.push("해당 시간대의 실제 운행 기록을 확인하고, 이용 불편을 줄일 수 있는 조치와 그 검토 결과를 알려 주시면 감사하겠습니다.");
    return text.join("\n");
  }

  function diagnose(data, input = {}) {
    const dayType = input.dayType;
    const origin = getStop(data, String(input.originId ?? ""));
    const destination = getStop(data, String(input.destinationId ?? ""));
    const target = toMinutes(input.targetTime);
    const departure = toMinutes(input.departureTime);
    const complaintTime = toMinutes(input.complaintTime);
    const actual = toMinutes(input.actualTime);
    const validDay = Boolean(DAYS[dayType]);
    const direction = tripDirection(origin, destination);
    const personalInput = personalExperience(target, actual, input.standingMinutes);
    const missing = [];
    if (!validDay) missing.push("평일과 토요일 중 이용 요일을 선택해 주세요.");
    if (!origin || origin.boardable === false) missing.push("탑승 가능한 출발 정류장을 선택해 주세요.");
    if (!destination || destination.boardable === false) missing.push("하차 가능한 도착 정류장을 선택해 주세요.");
    if (origin?.boardable && destination?.boardable && !direction) missing.push("같은 방향에서 출발 정류장 다음에 오는 도착 정류장을 선택해 주세요.");
    if (target === null && departure === null) missing.push("목표 도착 시각 또는 출발 가능 시각을 입력해 주세요.");
    if (input.targetTime && target === null) missing.push("목표 도착 시각을 확인해 주세요.");
    if (input.departureTime && departure === null) missing.push("출발 가능 시각을 확인해 주세요.");
    if (target !== null && departure !== null && target < departure) missing.push("당일 목표 도착 시각은 출발 가능 시각 이후로 입력해 주세요.");
    if (input.actualTime && actual === null) missing.push("실제 도착 시각을 확인해 주세요.");
    if (input.standingMinutes !== "" && input.standingMinutes != null && personalInput?.standingMinutes == null) missing.push("입석 시간을 0~1,440분으로 입력해 주세요.");
    if (actual !== null && departure !== null && actual < departure) missing.push("당일 실제 도착 시각은 출발 가능 시각 이후로 입력해 주세요.");
    if (actual !== null && departure !== null && personalInput?.standingMinutes > actual - departure) {
      missing.push("입석 시간은 출발 가능 시각부터 실제 도착 시각까지의 경과 시간을 넘을 수 없습니다.");
    }

    const reasons = [];
    const issues = new Set();
    const personal = missing.length ? null : personalInput;
    const suppliedIssue = userText(input.issue);
    const experience = userText(input.experience);
    if (suppliedIssue) issues.add(ISSUE_LABELS[suppliedIssue] ?? suppliedIssue);
    if (personal?.earlyMinutes > 0) issues.add("조기 도착");
    if (personal?.lateMinutes > 0) issues.add("지각");
    if (personal?.standingMinutes > 0) issues.add("입석");
    const suggestedIssues = suppliedIssue || missing.length ? [] : suggestIssues(experience).filter((issue) => !issues.has(issue));
    if (suggestedIssues.length) reasons.push(`입력 내용에서 검토할 불편 유형으로 ${suggestedIssues.join("·")}이 있습니다.`);
    const posted = missing.length ? null : publishedEvidence(data, origin, dayType, complaintTime ?? departure);
    const onboard = missing.length ? null : onboardEvidence(data, origin, dayType, complaintTime ?? departure);
    if (posted?.gapMinutes != null) {
      reasons.push(`${posted.validFrom} 적용 게시 시간표에서 ${posted.name} ${posted.prior}~${posted.next} 출발 간격은 ${posted.gapMinutes}분입니다.`);
    } else if (posted) {
      reasons.push(`${posted.validFrom} 적용 ${posted.name} 게시 첫차/막차는 ${posted.first}/${posted.last}입니다.`);
    } else if (origin && !missing.length) {
      reasons.push("선택한 중간 정류장의 편별 예정 시각은 확보 자료에서 확인되지 않습니다.");
    }
    if (onboard) {
      reasons.push(`STCIS ${onboard.date} ${onboard.hour}시 ${onboard.stopName} 재차 표기값은 ${onboard.value}명입니다. 해당 시각의 개별 편 혼잡도와 입석 시간은 별도 확인이 필요합니다.`);
    }

    let model = null;
    const modelDirection = terminalModelDirection(origin?.id, destination?.id);
    if (dayType === "saturday" && modelDirection && target !== null && !missing.length && data.model) {
      model = {
        baseline: modelTrip(data.model, data.model.scenarios?.S0, modelDirection, departure, target),
        candidate: modelTrip(data.model, data.model.scenarios?.S4, modelDirection, departure, target),
        source: data.model.simulator ?? SIMULATOR,
      };
      reasons.push("토요일 모형은 종점 간 중앙 운행시간으로 도착 시각을 계산합니다. 개인 입석 시간과 배차 대안의 실제 운행 가능 여부는 추가로 확인해야 합니다.");
      if (!model.baseline?.strictTargetMet) reasons.push("입력 조건에서 기준안 모형의 정시 도착편을 찾지 못했습니다.");
      if (!model.candidate?.strictTargetMet) reasons.push("입력 조건에서 S4 모형의 정시 도착편을 찾지 못했습니다.");
    } else if (dayType === "weekday") {
      reasons.push("검증된 평일 예측 모형이 없어 게시 시간표와 실측 집계 자료로 진단합니다.");
    } else if (dayType === "saturday" && direction && !modelDirection) {
      reasons.push("현재 토요일 모형은 종점 간 도착시각 계산을 지원합니다. 이 정류장 조합에는 실측 또는 게시 자료만 표시합니다.");
    }
    if (personal && personal.totalIndex === null) reasons.push("개인 불편지수에는 목표와 실제 도착 시각, 입석 시간(착석한 경우 0분)이 필요합니다.");

    const typedInput = {
      targetTime: toClock(target), departureTime: toClock(departure), actualTime: toClock(actual),
      complaintTime: toClock(complaintTime),
      purpose: userText(input.purpose), experience, simulated: input.simulated === true,
    };
    return {
      status: missing.length ? "needs-input" : "ready", missing, issues: [...issues], suggestedIssues, reasons,
      model, posted, onboard, personal,
      draft: missing.length ? "" : formatDraft({ input: typedInput, origin, destination, dayType, issues: [...issues], personal, posted, model }),
    };
  }

  function weightedBand(hourly, start, end) {
    let weighted = 0;
    let passengers = 0;
    hourly.hour.forEach((hour, index) => {
      if (hour < start || hour >= end) return;
      const count = hourly.pax[index];
      if (!Number.isFinite(count) || !Number.isFinite(hourly.idx[index])) return;
      weighted += count * hourly.idx[index];
      passengers += count;
    });
    return passengers ? weighted / passengers : null;
  }

  function getGap(times) {
    if (times.length < 2) return null;
    const gaps = times.slice(1).map((time, index) => time - times[index]);
    return { min: Math.min(...gaps), max: Math.max(...gaps) };
  }

  function scenarioStats(id, scenario, scores) {
    const up = departureTimes(scenario, "up");
    const dn = departureTimes(scenario, "dn");
    return {
      id, total: scores.total, early: scores.early, late: scores.late, standing: scores.stand,
      lastDeparture: toClock(dn.at(-1)), journeys: { up: up.length, dn: dn.length },
      departures: { up: up.map(toClock), dn: dn.map(toClock) },
      gaps: { up: getGap(up), dn: getGap(dn) },
    };
  }

  function constraint(label, baseline, candidate, status) {
    return { label, baseline, candidate, status };
  }

  function scenarioConstraints(rules, baseline, candidate, saved, publishedLast) {
    const minutesAvailable = toMinutes(candidate.lastDeparture);
    const requirementKnown = publishedLast !== null && minutesAvailable !== null;
    const sameJourneys = candidate.journeys.up === baseline.journeys.up && candidate.journeys.dn === baseline.journeys.dn;
    const gapRulesKnown = Number.isFinite(rules.hw_min) && Array.isArray(rules.hw_max);
    const gapText = (gaps) => gaps ? `${gaps.min}~${gaps.max}분` : "확인 필요";
    const dutyOk = Array.isArray(saved.duties) && saved.duties.length === rules.n_veh && saved.duties.every((duty) =>
      duty.spans.length === 2 && duty.spans.every((span, index) => duty.breaks[index] >= (span >= 480 ? 60 : span >= 240 ? 30 : 0)));
    const vehicleConfirmed = Number.isFinite(saved.deficit_D) && Number.isFinite(rules.n_veh);
    const blocks = Object.values(saved.blocks ?? {});
    const gaps = blocks.flatMap((block) => block.slice(1).map((run, index) => toMinutes(run[1]) - toMinutes(block[index][2])));
    const minCycle = gaps.length ? Math.min(...gaps) : null;
    return [
      constraint(`수원역 게시 막차 ${toClock(publishedLast) ?? "확인 필요"} 유지`, baseline.lastDeparture, candidate.lastDeparture,
        requirementKnown ? (minutesAvailable >= publishedLast ? "pass" : "fail") : "unknown"),
      constraint("방향별 운행 횟수 유지", `${baseline.journeys.up}회 / ${baseline.journeys.dn}회`, `${candidate.journeys.up}회 / ${candidate.journeys.dn}회`, sameJourneys ? "pass" : "fail"),
      constraint("필요 차량 수", "연구 인가 기준 5대", vehicleConfirmed ? `모형 ${saved.deficit_D}대` : "확인 필요",
        vehicleConfirmed ? (saved.deficit_D <= rules.n_veh ? "pass" : "fail") : "unknown"),
      constraint("상행 출발 간격", gapText(baseline.gaps.up), gapText(candidate.gaps.up),
        gapRulesKnown && candidate.gaps.up ? (candidate.gaps.up.min >= rules.hw_min && candidate.gaps.up.max <= rules.hw_max[0] ? "pass" : "fail") : "unknown"),
      constraint("하행 출발 간격", gapText(baseline.gaps.dn), gapText(candidate.gaps.dn),
        gapRulesKnown && candidate.gaps.dn ? (candidate.gaps.dn.min >= rules.hw_min && candidate.gaps.dn.max <= rules.hw_max[1] ? "pass" : "fail") : "unknown"),
      constraint("차량 회차 후 휴식", `모형 최소 기준 ${rules.rest_bio ?? "미확인"}분`, minCycle === null ? "확인 필요" : `모형 배정표 최단 ${minCycle}분`,
        minCycle === null || !Number.isFinite(rules.rest_bio) ? "unknown" : (minCycle >= rules.rest_bio ? "pass" : "fail")),
      constraint("기사 근무조 휴게", "실제 근무표 확인 필요", dutyOk ? "저장 모형 가정 충족" : "확인 필요", dutyOk ? "pass" : "unknown"),
      constraint("실제 차량·기사 배정", "운영기관 확인 필요", "운영기관 확인 필요", "unknown"),
    ];
  }

  function compare(data, dayType = "saturday", candidateId = "S4") {
    const source = data.model?.simulator ?? SIMULATOR;
    if (dayType !== "saturday") {
      return { status: "unavailable", source, reason: "검증된 평일 배차 재배치 모형이 없습니다." };
    }
    const model = data.model;
    const saved = model?.scenarios?.[candidateId];
    const scores = model?.discomfort?.comp;
    const hours = model?.hourlyDiscomfort;
    if (candidateId !== "S4" || !saved || !model.scenarios.S0 || !scores?.현행 || !scores["권장안 S4"] || !hours?.현행 || !hours.S4) {
      return { status: "unavailable", source, reason: "같은 기준으로 비교 가능한 시나리오 자료를 확인해 주세요." };
    }
    const baseline = scenarioStats("S0", model.scenarios.S0, scores.현행);
    const candidate = scenarioStats(candidateId, saved, scores["권장안 S4"]);
    const bands = [[4, 5], [5, 9], [9, 12], [12, 18], [18, 23], [23, 24]].map(([start, end]) => {
      const prior = weightedBand(hours.현행, start, end);
      const after = weightedBand(hours.S4, start, end);
      return { label: `${String(start).padStart(2, "0")}–${String(end).padStart(2, "0")}시`, baseline: prior, candidate: after, delta: prior === null || after === null ? null : after - prior };
    });
    const inbound = terminalFor(data, "dn");
    const lastTimes = inbound?.departures.map((entry) => toMinutes(entry.time)).filter(Number.isFinite) ?? [];
    const publishedLast = lastTimes.length ? Math.max(...lastTimes) : null;
    const constraints = scenarioConstraints(saved.rules ?? {}, baseline, candidate, saved, publishedLast);
    const decision = constraints.some((entry) => entry.status === "fail") ? "보류" : "운영기관 확인 필요";
    const holdout = model.validation?.holdout?.filter((entry) => entry.월 === 202609) ?? [];
    const validation = { holdout, crowd: model.validation?.crowd };
    const report = [
      "H404 토요일 배차 대안 비교 보고서", "",
      `비교는 캡스톤 토요일 모형 기준안 ${baseline.id}과 재배치안 ${candidate.id}입니다. 도입 판단은 ${decision}입니다.`,
      `일평균 불편지수 ${baseline.total.toFixed(1)} → ${candidate.total.toFixed(1)}점 (${round((candidate.total / baseline.total - 1) * 100)}%).`,
      ...bands.filter((band) => band.delta !== null).map((band) => `${band.label} ${band.baseline.toFixed(1)} → ${band.candidate.toFixed(1)}점 (${band.delta > 0 ? "+" : ""}${band.delta.toFixed(1)}점)`),
      "", "운영 제약", ...constraints.map((entry) => `${entry.label} | ${entry.baseline ?? "확인 필요"} → ${entry.candidate ?? "확인 필요"} | ${{ pass: "모형상 충족", fail: "미충족", unknown: "확인 필요" }[entry.status]}`),
      "", "자료와 해석 범위", "화성도시공사 2026-08-01 적용 게시표와 H404 캡스톤 토요일 모형을 사용했습니다.",
      ...holdout.map((entry) => `2026년 9월 표본 밖 검증의 ${entry.방법} WAPE ${entry.WAPE_pct}%`),
      "승객의 실제 대기·미탑승이나 실제 기사 근무는 운영 자료와 추가 관측으로 확인해야 합니다.",
    ].join("\n");
    return { status: "ready", baseline, candidate, bands, constraints, source, validation, publishedLast: toClock(publishedLast), decision, report };
  }

  const analysis = { diagnose, compare, toMinutes, toClock, weights: WEIGHTS };
  if (typeof module === "object" && module.exports) module.exports = analysis;
  else root.H404Analysis = analysis;
})(globalThis);
