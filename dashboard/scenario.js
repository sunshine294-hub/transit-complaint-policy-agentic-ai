(function (root) {
  "use strict";

  // Port of the deterministic Saturday model in capstone sim_core.py, arrsim.py,
  // and 21_hourly_index.py. Runtime, demand and calibration are supplied by build_data.py.
  const DIRECTIONS = ["up", "dn"];
  const WEIGHTS = [0.5, 2, 1.53];
  const BANDS = [
    ["dawn", 4, 5], ["morning", 5, 9], ["midday", 9, 12],
    ["afternoon", 12, 18], ["evening", 18, 23], ["night", 23, 24],
  ];
  const BASE_IDS = ["S0", "S4", "S6"];
  const clock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  const hourAt = (minute) => Math.min(23, Math.max(4, Math.floor(minute / 60)));
  const sortTimes = (times) => [...times].sort((a, b) => a - b);
  const sum = (values) => values.reduce((total, value) => total + value, 0);

  function minuteAt(value) {
    if (Number.isInteger(value) && value >= 0 && value < 1440) return value;
    if (typeof value !== "string" || !/^\d{1,2}:\d{2}$/.test(value)) return null;
    const [hour, minute] = value.split(":").map(Number);
    return hour < 24 && minute < 60 ? hour * 60 + minute : null;
  }

  // Python round ties to even. This matters for scheduled down departures ending in .5.
  function roundTime(value) {
    const floor = Math.floor(value);
    return value - floor === 0.5 ? floor + (floor % 2) : Math.round(value);
  }

  function runtime(model, dir, minute, quantile = "median") {
    return model.runtime[dir][quantile][hourAt(minute)];
  }

  function linkTimetable(model, ups, rules) {
    const up = sortTimes(ups);
    const linked = new Map(up.slice(0, -rules.n_suwon_start).map((dep) =>
      [dep, roundTime(dep + runtime(model, "up", dep) + rules.turn)]));
    return { up, dn: sortTimes([...rules.morning_dn, ...linked.values()]), linked };
  }

  function assignVehicles(model, timetable, rules, fleet) {
    const blocks = Array.from({ length: fleet }, () => []);
    const fromBio = fleet - rules.n_suwon_start;
    const ready = Array.from({ length: fromBio }, (_, vehicle) => ({ vehicle, next: -Infinity }));
    rules.morning_dn.forEach((dep, index) => {
      const vehicle = fromBio + index;
      const arr = dep + runtime(model, "dn", dep, "p85");
      blocks[vehicle].push({ dep, arr });
      ready.push({ vehicle, next: arr + rules.rest_bio });
    });
    for (const dep of timetable.up) {
      ready.sort((a, b) => (a.next === b.next ? a.vehicle - b.vehicle : a.next - b.next));
      if (ready[0]?.next > dep || !ready.length) return { failedAt: dep };
      const { vehicle } = ready.shift();
      const atSuwon = dep + runtime(model, "up", dep, "p85");
      const linked = timetable.linked.get(dep);
      let arr = atSuwon;
      if (linked !== undefined) {
        const downDep = Math.max(linked, atSuwon + rules.turn);
        arr = downDep + runtime(model, "dn", downDep, "p85");
        ready.push({ vehicle, next: arr + rules.rest_bio });
      }
      blocks[vehicle].push({ dep, arr });
    }
    return { blocks };
  }

  function shiftDuty(block, rules) {
    const gaps = block.slice(1).map(({ dep }, index) => [block[index].arr, dep]);
    const on = block[0].dep - rules.pullout;
    const off = block.at(-1).arr + rules.pullin;
    let best = { ok: false, maxSpan: off - on, hasRelief: false };
    for (const gap of gaps) {
      const [start, end] = gap;
      const midpoint = (start + end) / 2;
      if (end - start < rules.relief_gap || midpoint < rules.relief_win[0] || midpoint > rules.relief_win[1]) continue;
      const shifts = [[on, start + 10], [end - 10, off]].map(([from, to]) => {
        const span = to - from;
        const need = span >= 480 ? 60 : span >= 240 ? 30 : 0;
        const breaks = sum(gaps.filter(([a, b]) => a >= from && b <= to && b - a >= 30)
          .filter((rest) => rest !== gap).map(([a, b]) => b - a));
        return { span, ok: breaks >= need };
      });
      const next = { ok: shifts.every((shift) => shift.ok), maxSpan: Math.max(...shifts.map((shift) => shift.span)), hasRelief: true };
      if (!best.hasRelief || (next.ok && !best.ok) || (next.ok === best.ok && next.maxSpan < best.maxSpan)) best = next;
    }
    return best;
  }

  function fleetDeficit(model, timetable, rules) {
    const bio = timetable.up.map((dep) => [dep, 1]);
    const suwon = timetable.dn.map((dep) => [dep, 1]);
    timetable.up.forEach((dep) => suwon.push([dep + runtime(model, "up", dep), -1]));
    timetable.dn.forEach((dep) => bio.push([dep + runtime(model, "dn", dep) + rules.rest_bio, -1]));
    return sum([bio, suwon].map((events) => {
      let balance = 0;
      let maximum = 0;
      events.sort(([a, av], [b, bv]) => a - b || av - bv).forEach(([, change]) => {
        balance += change;
        maximum = Math.max(maximum, balance);
      });
      return maximum;
    }));
  }

  function gaps(times) {
    const values = times.slice(1).map((time, index) => time - times[index]);
    return { min: Math.min(...values), max: Math.max(...values) };
  }

  function changedTimes(before, after) {
    const remaining = [...after];
    const removed = before.filter((time) => {
      const index = remaining.indexOf(time);
      if (index < 0) return true;
      remaining.splice(index, 1);
      return false;
    });
    return { removed: removed.map(clock), added: remaining.map(clock) };
  }

  function summarize(hours) {
    const passengers = sum(hours.map((hour) => hour.passengers));
    const parts = ["early", "late", "stand"].map((key, index) =>
      passengers > 0 ? WEIGHTS[index] * sum(hours.map((hour) => hour[key])) / passengers : null);
    const [early, late, stand] = parts;
    return { total: passengers > 0 ? sum(parts) : null, early, late, stand, passengers };
  }

  function evaluate(model, timetable, id) {
    const { demand, cal } = model.simulation;
    const hours = Array.from({ length: 20 }, (_, i) => ({ hour: i + 4, passengers: 0, early: 0, late: 0, stand: 0 }));
    let left = 0;
    for (const dir of DIRECTIONS) {
      const deps = timetable[dir];
      const ride = deps.map((dep) => runtime(model, dir, dep));
      const arrivals = deps.map((dep, i) => dep + ride[i]);
      const weightsByMinute = [];
      const boardings = deps.map(() => 0);
      const factor = dir === "up" ? 2 * cal.beta : 2 * (1 - cal.beta);
      const coefficients = cal.seg[dir].map((grade) => cal.kc[grade]);
      const peakCoefficient = Math.max(...coefficients);
      for (let minute = 240; minute < 1440; minute++) {
        const hour = hourAt(minute);
        const requested = minute + runtime(model, dir, minute);
        let pick = 0;
        let bestDiff = Infinity;
        arrivals.forEach((arrival, index) => {
          const difference = requested - arrival;
          if (difference >= 0 && difference < bestDiff) {
            bestDiff = difference;
            pick = index;
          }
        });
        const weight = demand[dir][hour] * factor / 60;
        boardings[pick] += weight;
        weightsByMinute.push({ hour, pick, weight, difference: requested - arrivals[pick] });
      }

      const departed = [...boardings];
      const extraLateness = deps.map(() => 0);
      const standMinutes = deps.map((_, index) => {
        const peakLoad = departed[index] * peakCoefficient;
        const excess = Math.max(0, peakLoad - 42);
        left += excess;
        if (excess > 0) {
          if (index + 1 < deps.length) departed[index + 1] += excess / peakCoefficient;
          extraLateness[index] = excess * (index + 1 < deps.length ? arrivals[index + 1] - arrivals[index] : 60);
        }
        const carried = Math.min(peakLoad, 42);
        return sum(coefficients.map((coefficient) => Math.max(0, carried * coefficient / peakCoefficient - 22)))
          * ride[index] / coefficients.length;
      });

      for (const { hour, pick, weight, difference } of weightsByMinute) {
        const entry = hours[hour - 4];
        entry.passengers += weight;
        entry.early += Math.max(0, difference) * weight;
        entry.late += Math.max(0, -difference) * weight;
        if (boardings[pick] > 0) {
          entry.late += extraLateness[pick] * weight / boardings[pick];
          entry.stand += standMinutes[pick] * weight / boardings[pick];
        }
      }
    }
    return {
      id, ...summarize(hours), left, up: timetable.up.map(clock), dn: timetable.dn.map(clock),
      upGap: gaps(timetable.up), dnGap: gaps(timetable.dn), hours,
    };
  }

  function compareBuckets(prior, after, ranges) {
    return ranges.map(([id, start, end]) => {
      const rows = (score) => score.hours.filter((entry) => entry.hour >= start && entry.hour < end);
      const baseline = summarize(rows(prior));
      const candidate = summarize(rows(after));
      return {
        id, start, end, label: `${clock(start * 60).slice(0, 2)}–${clock(end * 60).slice(0, 2)}시`,
        baseline: baseline.total, candidate: candidate.total, passengers: baseline.passengers,
        delta: baseline.total === null || candidate.total === null ? null : candidate.total - baseline.total,
      };
    });
  }

  function operatingChecks(model, timetable, rules, fleet, publishedLast) {
    const constraints = [];
    const check = (id, label, ok, detail) =>
      constraints.push({ id, label, status: ok === null ? "review" : ok ? "pass" : "fail", detail });
    const correctCount = DIRECTIONS.every((dir) => timetable[dir].length === 22);
    check("trips", "방향별 22회 유지", correctCount, `상행 ${timetable.up.length}회 · 하행 ${timetable.dn.length}회`);
    check("fixed", "고정 출발 시각 유지", rules.fixed.every((time) => timetable.up.includes(time)),
      `상행 ${rules.fixed.map(clock).join(" · ")} · 하행 ${rules.morning_dn.map(clock).join(" · ")}`);
    ["상행", "하행"].forEach((label, i) => {
      const { min, max } = gaps(timetable[DIRECTIONS[i]]);
      check(DIRECTIONS[i], `${label} 배차 ${rules.hw_min}~${rules.hw_max[i]}분`,
        min >= rules.hw_min && max <= rules.hw_max[i], `최소 ${min}분 · 최대 ${max}분`);
    });
    const last = timetable.dn.at(-1);
    check("last", "수원역 막차 연구 조건", last >= rules.dn_last_min,
      `재현 ${clock(last)} · 연구 하한 ${clock(rules.dn_last_min)}`);

    const needed = fleetDeficit(model, timetable, rules);
    const assignments = Array.from({ length: fleet - rules.n_suwon_start + 1 },
      (_, index) => assignVehicles(model, timetable, rules, rules.n_suwon_start + index));
    const operational = assignments.filter((plan) => plan.blocks).map(({ blocks }) =>
      blocks.filter((block) => block.length).map((block) => shiftDuty(block, rules)));
    const current = assignVehicles(model, linkTimetable(model, model.scenarios.S0.up.map(minuteAt), rules), rules, rules.n_veh);
    const limit = Math.max(...current.blocks.map((block) => shiftDuty(block, rules).maxSpan));
    const maxSpan = (duties) => Math.max(...duties.map((duty) => duty.maxSpan));
    const withBreak = operational.filter((duties) => duties.every((duty) => duty.ok)).sort((a, b) => maxSpan(a) - maxSpan(b));
    const assignment = withBreak[0];
    const best = assignment ?? operational[0];
    check("fleet", `차량 ${fleet}대 이내 배정`, operational.length > 0,
      best ? `검토 배정 ${best.length}대 · 85백분위 운행시간 적용` : `${clock(assignments.at(-1).failedAt)} 상행 배정 불가`);
    check("rest", "바이오단지 회차 후 휴식", best ? true : null,
      `85백분위 운행시간 기준 배정에 ${rules.rest_bio}분 반영`);
    check("duty", "기사 2교대 및 근무 중 휴게", best ? Boolean(assignment) : null,
      assignment ? "모형에서 휴게 조건 충족" : "모형에 맞는 근무조를 확인하지 못했습니다.");
    check("shift", "근무조 길이 현행 최대 이하", best ? maxSpan(best) <= limit + 1e-6 : null,
      best ? `최대 ${(maxSpan(best) / 60).toFixed(1)}시간 · 기준 ${(limit / 60).toFixed(1)}시간` : "차량 배정 이후 점검할 수 있습니다.");
    check("deficit", "누적 출·도착 기준 필요 차량", needed <= fleet, `최소 ${needed}대 (Ceder) · 입력 ${fleet}대`);
    const modelFeasible = constraints.every((constraint) => constraint.status === "pass");
    // The fixed 22:00 and 22:40 runs leave their vehicles at Suwon. Any preceding
    // round trip must leave at least one minimum headway before 22:00.
    const endRunsStart = rules.fixed.at(-rules.n_suwon_start);
    const firstUp = rules.fixed[0];
    const lastRoundTrip = endRunsStart - rules.hw_min;
    let lastDownBound = Math.max(...rules.morning_dn);
    for (let dep = firstUp; dep <= lastRoundTrip; dep++) {
      lastDownBound = Math.max(lastDownBound, roundTime(dep + runtime(model, "up", dep) + rules.turn));
    }
    const boundNote = publishedLast > lastDownBound
      ? ` · 고정 막차와 최소 배차를 유지하면 모형 하행 막차 상한 ${clock(lastDownBound)}` : "";
    check("published", "수원역 게시 막차 유지", publishedLast === null ? null : last >= publishedLast,
      publishedLast === null ? "게시 막차를 확인할 수 없습니다." : `재현 ${clock(last)} · 게시 ${clock(publishedLast)}${boundNote}`);
    check("approval", "실제 운행 여건 확인", null,
      fleet > rules.n_veh ? "증차 가정입니다. 인가·차량·기사·비용을 확인해야 합니다." : "운행 중 충전을 0분으로 가정했습니다. 주유·충전, 기사 근무표와 차량 배치를 확인해야 합니다.");
    return { constraints, modelFeasible, publishedCompatible: publishedLast === null ? null : last >= publishedLast };
  }

  function departures(data, baseId = "S0") {
    const model = data?.model;
    if (!BASE_IDS.includes(baseId) || !model?.scenarios?.[baseId] || !model.scenarios.S4?.rules) return [];
    const fixed = model.scenarios.S4.rules.fixed;
    return model.scenarios[baseId].up.map(minuteAt).filter((minute) => !fixed.includes(minute)).map(clock);
  }

  const DEMO = Object.freeze({ baseId: "S0", from: "12:00", to: "12:15", fleet: 5, targetHour: 14 });
  const FLEET_DEMO = Object.freeze({ baseId: "S4", from: "12:30", to: "12:40", fleet: 6, targetHour: 14 });

  function compare(data, options = {}) {
    const { baseId = "S0", from, to, fleet: requestedFleet = 5, targetHour = 14 } = options;
    const model = data?.model;
    const base = BASE_IDS.includes(baseId) ? model?.scenarios?.[baseId] : null;
    const rules = model?.scenarios?.S4?.rules;
    if (!base || !rules || !model.simulation || !model.runtime) return { status: "unavailable", reason: "토요일 시뮬레이션 입력을 확인해 주세요." };
    const fleet = requestedFleet === "" || requestedFleet == null ? NaN : Number(requestedFleet);
    if (!Number.isInteger(fleet) || fleet < 4 || fleet > 8) return { status: "invalid", reason: "차량 수 4~8대를 선택해 주세요." };
    const baseUps = base.up.map(minuteAt);
    const revised = [...baseUps];
    if (from || to) {
      const fromMinute = minuteAt(from);
      const toMinute = minuteAt(to);
      if (!baseUps.includes(fromMinute) || rules.fixed.includes(fromMinute)) {
        return { status: "invalid", reason: "조정 가능한 기존 출발 시각을 선택해 주세요." };
      }
      if (toMinute === null || toMinute <= rules.fixed[0] || toMinute >= rules.fixed[1]) {
        return { status: "invalid", reason: "새 시각은 첫차 05:00 이후와 고정 막차 22:00 이전으로 입력해 주세요." };
      }
      if (fromMinute !== toMinute && baseUps.includes(toMinute)) {
        return { status: "invalid", reason: "이미 운행편이 있는 시각입니다." };
      }
      revised[baseUps.indexOf(fromMinute)] = toMinute;
    }

    const prior = linkTimetable(model, baseUps, rules);
    const modified = linkTimetable(model, revised, rules);
    const baseline = evaluate(model, prior, baseId);
    const candidate = evaluate(model, modified, "편집안");
    const bands = compareBuckets(baseline, candidate, BANDS);
    const hourly = compareBuckets(baseline, candidate, baseline.hours.map(({ hour }) => [String(hour), hour, hour + 1]))
      .map((row) => ({ ...row, hour: row.start }));
    const downPosted = data.schedule?.terminals.find((terminal) => terminal.direction === "down");
    const postedTimes = downPosted?.departures.map(({ time }) => minuteAt(time)).filter(Number.isFinite) ?? [];
    const publishedLast = postedTimes.length ? Math.max(...postedTimes) : null;
    const departureChanges = Object.fromEntries(DIRECTIONS.map((dir) => [dir, changedTimes(prior[dir], modified[dir])]));
    const targetBand = bands.find((band) => targetHour >= band.start && targetHour < band.end) ?? null;
    return {
      status: "ready", baseId, fleet, baseline, candidate, bands, hourly, departureChanges, targetBand,
      ...operatingChecks(model, modified, rules, fleet, publishedLast),
    };
  }

  const api = { compare, departures, DEMO, FLEET_DEMO };
  root.H404Scenario = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
