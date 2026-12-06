(function (root) {
  "use strict";

  const TYPES = Object.freeze([
    { id: "last", label: "첫차·막차" },
    { id: "headway", label: "배차 공백" },
    { id: "crowding", label: "혼잡" },
    { id: "standing", label: "입석" },
    { id: "missed", label: "미탑승" },
    { id: "early", label: "조기 도착" },
    { id: "late", label: "지연·지각" },
    { id: "transfer", label: "환승" },
    { id: "access", label: "접근성" },
    { id: "other", label: "기타" },
  ]);
  const BANDS = Object.freeze([
    { id: "dawn", label: "새벽 04–05시", start: 4, end: 5 },
    { id: "morning", label: "아침 05–09시", start: 5, end: 9 },
    { id: "midday", label: "오전 09–12시", start: 9, end: 12 },
    { id: "afternoon", label: "오후 12–18시", start: 12, end: 18 },
    { id: "evening", label: "저녁 18–23시", start: 18, end: 23 },
    { id: "night", label: "심야 23–24시", start: 23, end: 24 },
  ]);
  const DEFAULTS = Object.freeze({ countThreshold: 5, scoreThreshold: 35 });
  const TYPES_BY_ID = new Map(TYPES.map((type) => [type.id, type]));
  const ALIASES = new Map([
    ["막차", "last"], ["첫차", "last"], ["지연", "late"], ["지각", "late"],
    ["wait", "headway"], ["crowd", "crowding"], ["lastBus", "last"],
  ]);
  const SIGNALS = [
    ["last", /첫차|막차|심야\s*운행/],
    ["missed", /미탑승|(?:승차|탑승)(?:를)?\s*(?:거부|실패|하지\s*못)|(?:버스|차량)(?:를|가)?\s*(?:놓치|놓쳤|그냥\s*지나)|(?:못\s*탔|타지\s*못)/],
    ["standing", /입석|서서\s*(?:갔|가야|왔|이동|탔|타고)|(?:자리에\s*)?앉(?:을\s*(?:수가?\s*)?없|지\s*못)/],
    ["crowding", /혼잡|만차|만원\s*버스|과밀|사람이\s*(?:너무\s*)?많/],
    ["early", /조기\s*도착|일찍\s*도착|너무\s*일찍\s*(?:가|와)/],
    ["late", /지연|지각|늦게\s*도착|제\s*시간에?\s*(?:못|도착하지\s*못)/],
    ["headway", /배차|운행\s*간격|기다렸|기다려|기다리|대기\s*시간|오래\s*대기|버스가\s*(?:안\s*왔|한참\s*안)/],
    ["transfer", /환승|갈아\s*타|갈아\s*탔/],
    ["access", /접근성|교통약자|휠체어|정류장까지\s*(?:멀|걸)|보행|이동지원/],
  ];
  const DECISIONS = {
    "high-high": {
      label: "민원 많음 · 지수 높음", priority: "우선 검토",
      action: "조정 대안으로 대상 시간대 개선 폭을 확인하고 다른 시간대 악화와 운영 제약을 함께 검토합니다.",
    },
    "high-low": {
      label: "민원 많음 · 지수 낮음", priority: "원인 확인",
      action: "민원과 지표가 어긋나는 이유를 확인합니다. 정류장별 편차, 환승·접근성 등 지수 밖 요인과 가중치를 점검한 뒤 차량 추가 가정을 검토할 수 있습니다.",
    },
    "low-high": {
      label: "민원 적음 · 지수 높음", priority: "현장 점검",
      action: "민원 접수 접근성, 해당 시간대 승객 경험과 모형이 가정한 수요를 확인한 뒤 개선안을 비교합니다.",
    },
    "low-low": {
      label: "민원 적음 · 지수 낮음", priority: "경과 관찰",
      action: "같은 기준으로 추이를 확인하고 특정 정류장 또는 시간에 반복되는 불편을 점검합니다.",
    },
  };

  function findType(value) {
    if (typeof value !== "string") return null;
    const key = value.trim();
    return TYPES_BY_ID.get(ALIASES.get(key) ?? key) ?? TYPES.find((type) => type.label === key) ?? null;
  }

  function suggest(text, override) {
    const manual = findType(override);
    const statements = (typeof text === "string" ? text : "").split(/[.!?。\n,]/u).filter((statement) =>
      !/(?:만약|가정|예를\s*들|아니었|아닙|문제(?:가|는)?\s*없|불편하지\s*않|놓치지\s*않|지연되지\s*않|기다리지\s*않)/u.test(statement));
    const matches = SIGNALS.filter(([, pattern]) => statements.some((statement) => pattern.test(statement)))
      .map(([id]) => TYPES_BY_ID.get(id));
    const chosen = manual ?? matches[0];
    return { id: chosen?.id ?? null, label: chosen?.label ?? "유형 미확인", source: manual ? "manual" : chosen ? "text" : "unknown", matches };
  }

  function numberOrNull(value) {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  }

  function level(value, threshold) {
    return value === null ? "unknown" : value >= threshold ? "high" : "low";
  }

  function modelScore(data, band, hour) {
    const source = data?.model?.hourlyDiscomfort?.["현행"];
    if (!source?.hour || !source.idx || !source.pax) return { score: null, hourScore: null, passengers: null };
    let weighted = 0;
    let passengers = 0;
    let hourScore = null;
    source.hour.forEach((entry, index) => {
      if (entry < band.start || entry >= band.end) return;
      const score = source.idx[index];
      const weight = source.pax[index];
      if (!Number.isFinite(score) || !Number.isFinite(weight) || weight <= 0) return;
      weighted += score * weight;
      passengers += weight;
      if (entry === hour) hourScore = score;
    });
    return { score: passengers ? weighted / passengers : null, hourScore, passengers: passengers || null };
  }

  function assess(data, { dayType, time, text, issue, count, countThreshold, scoreThreshold } = {}) {
    const inferredIssue = suggest(text, issue);
    const clock = typeof time === "string" ? /^([01]?\d|2[0-3]):[0-5]\d$/.exec(time) : null;
    const hour = clock ? Number(clock[1]) : null;
    const band = BANDS.find(({ start, end }) => hour !== null && hour >= start && hour < end) ?? null;
    const measured = dayType === "saturday" && band ? modelScore(data, band, hour) : { score: null, hourScore: null, passengers: null };
    const countValue = numberOrNull(count);
    const thresholdInput = numberOrNull(countThreshold);
    const countLimit = Number.isSafeInteger(thresholdInput) && thresholdInput > 0 ? thresholdInput : DEFAULTS.countThreshold;
    const scoreLimit = numberOrNull(scoreThreshold) ?? DEFAULTS.scoreThreshold;
    const syntheticCount = Number.isSafeInteger(countValue) ? countValue : null;
    const frequency = { count: syntheticCount, threshold: countLimit, level: level(syntheticCount, countLimit), source: syntheticCount === null ? "unknown" : "synthetic" };
    const absolute = { score: measured.score, threshold: scoreLimit, level: level(measured.score, scoreLimit), passengers: measured.passengers, unit: "가중 분/명" };
    const id = `${frequency.level}-${absolute.level}`;
    const classification = DECISIONS[id] && inferredIssue.id && band && dayType === "saturday"
      ? { id, ...DECISIONS[id] }
      : { id: "unknown", label: "판정 보류", priority: "자료 확인", action: "요일·시간대·유형과 시연용 건수, 모형 지수의 적용 범위를 확인합니다." };
    const notes = ["토요일 기준안의 불편지수는 원하는 출발 시각을 기준으로 집계한 승객 1명당 가중 분입니다. 시간대 평균에는 모형 승객 수를 가중치로 적용했습니다. 개인의 경험과 민원 유형별 점수는 별도 자료가 필요합니다."];
    if (syntheticCount === null) notes.push("민원 이력 자료가 없어 빈도는 미확인입니다. 시연용 건수 0은 직접 입력한 경우에만 반영합니다.");
    else notes.push("입력 건수와 높음·낮음 기준은 시연용입니다. 실민원 통계나 행정 기준으로 사용하려면 접수 기간과 집계 단위를 확인해야 합니다.");
    if (dayType !== "saturday") notes.push("검증된 평일 불편지수 자료가 없어 선택 요일의 지수를 산출할 수 없습니다.");
    else if (!band) notes.push("04:00부터 23:59까지의 시각을 입력하면 해당 구간의 토요일 모형을 조회할 수 있습니다.");
    else if (measured.score === null) notes.push("선택 시간대에 계산 가능한 모형 자료가 없습니다.");
    if (inferredIssue.source === "text") notes.push("텍스트의 표현을 기준으로 유형을 제안했습니다. 입력한 상황에 맞게 유형을 선택할 수 있습니다.");
    return { issue: inferredIssue, band, hourly: { hour, score: measured.hourScore }, absolute, frequency, classification, notes };
  }

  function compareImpact(bands, targetId, { sameResources } = {}) {
    const result = { status: "unknown", ratio: null, targetGain: null, otherLoss: null, affected: [] };
    if (!Array.isArray(bands) || bands.length < 2 || sameResources !== true) return result;
    const rows = bands.map((band) => {
      const id = band.id ?? BANDS.find(({ start, end }) => band.start === start && band.end === end)?.id;
      const valid = [band.baseline, band.candidate, band.passengers].every(Number.isFinite) && band.passengers > 0;
      const delta = valid ? band.candidate - band.baseline : null;
      const weighted = valid ? delta * band.passengers : null;
      return { ...band, id, delta, weighted };
    });
    const target = rows.find((row) => row.id === targetId);
    if (!target || rows.some((row) => row.weighted === null)) return result;
    const affected = rows.filter((row) => row.id !== targetId && row.delta > 0);
    const otherLoss = affected.reduce((sum, row) => sum + row.weighted, 0);
    const targetGain = -target.weighted;
    return {
      status: targetGain > 0 ? "ready" : "no-improvement", targetGain, otherLoss, affected,
      ratio: targetGain > 0 ? otherLoss / targetGain * 100 : null,
    };
  }

  const complaints = Object.freeze({ TYPES, BANDS, DEFAULTS, suggest, assess, compareImpact });
  if (typeof module === "object" && module.exports) module.exports = complaints;
  else root.H404Complaints = complaints;
})(globalThis);
