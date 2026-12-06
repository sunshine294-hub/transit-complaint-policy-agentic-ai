'use strict';
const assert = require('node:assert/strict'), { test } = require('node:test');
const { integrate } = require('./actual-route-simulation.cjs');
test('peak arrival profile integrates exactly and falls back to uniform', () => {
  const deps = [{ departureSeconds: 13 * 3600 + 31 * 60, rideMinutes: 30 }, { departureSeconds: 15 * 3600 + 60, rideMinutes: 30 }, { departureSeconds: 16 * 3600 + 21 * 60, rideMinutes: 30 }];
  const w = { from: 13 * 3600, to: 16 * 3600, walkMinutes: 0 };
  const u = integrate(deps, w).metrics.meanWait;
  assert.ok(Math.abs(integrate(deps, { ...w, arrival: { mode: 'peak', center: '14:00', halfWidthMinutes: 15, share: 1e-9 } }).metrics.meanWait - u) < 1e-6);
  assert.equal(integrate(deps, { ...w, arrival: { mode: 'peak', center: '14:55', halfWidthMinutes: 5, share: 1 } }).metrics.meanWait, 6);
  const half = integrate(deps, { ...w, arrival: { mode: 'peak', center: '14:55', halfWidthMinutes: 5, share: 0.5 } });
  assert.ok(Math.abs(half.metrics.meanWait - (0.5 * 6 + 0.5 * u)) < 1e-9); assert.match(half.assumptions[0], /50%가 14:50~15:00/);
  assert.equal(integrate(deps, w).coverage.arrivalProfile, undefined, 'uniform output is unchanged');
});
