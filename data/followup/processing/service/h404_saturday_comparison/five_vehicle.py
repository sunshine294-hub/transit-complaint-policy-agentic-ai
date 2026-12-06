"""Test an explicitly hypothetical five-vehicle limit on a discrete departure grid."""

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import csr_matrix


def solve(trips, pairs, profiles, dates, band, rest, minimum_gap, *, step,
          profile_names=('median', 'p85'), shift_limit=25):
    options = []
    groups = []
    directions = tuple(rest)
    for index, trip in enumerate(trips):
        shifts = (0,) if trip.order in (1, 22) or trip.ends_at_suwon else range(-shift_limit, shift_limit + 1, step)
        group = []
        for shift in shifts:
            group.append(len(options))
            options.append((index, trip, trip.minute + shift))
        groups.append(group)

    rows, minimums, maximums = [], [], []

    def add(row, lower, upper):
        rows.append(row)
        minimums.append(lower)
        maximums.append(upper)

    for group in groups:
        add({column: 1 for column in group}, 1, 1)
    for left, right, maximum_gap in pairs:
        row = {column: -options[column][2] for column in groups[left]}
        row.update({column: options[column][2] for column in groups[right]})
        add(row, minimum_gap, maximum_gap)

    depot_rows = {direction: set() for direction in directions}
    for day in dates:
        for profile in profile_names:
            for origin in directions:
                departures = [(value, i) for i, (_, trip, value) in enumerate(options) if trip.direction == origin]
                incoming = [(value + profiles[day, profile, trip.direction, band(value)][1] + rest[origin], i)
                            for i, (_, trip, value) in enumerate(options)
                            if not trip.ends_at_suwon and trip.direction != origin]
                for instant in sorted({departure for departure, _ in departures}):
                    needed = {i: 1 for value, i in departures if value <= instant}
                    needed.update({i: -1 for ready, i in incoming if ready <= instant})
                    depot_rows[origin].add(tuple(sorted(needed.items())))

    width = len(options)
    objective = np.array([abs(value - trip.minute) + (len(trips) * shift_limit + 1) * (value != trip.minute)
                          for _, trip, value in options], dtype=float)
    outcomes, candidates = [], []
    for placement in ((2, 3), (3, 2)):
        all_rows = [*rows]
        lower, upper = [*minimums], [*maximums]
        for origin, capacity in zip(directions, placement, strict=True):
            flow = sorted(depot_rows[origin])
            all_rows.extend(dict(entries) for entries in flow)
            lower.extend([-np.inf] * len(flow))
            upper.extend([capacity] * len(flow))
        indices, data, indptr = [], [], [0]
        for row in all_rows:
            indices.extend(row)
            data.extend(row.values())
            indptr.append(len(indices))
        matrix = csr_matrix((data, indices, indptr), shape=(len(all_rows), width), dtype=float)
        order = LinearConstraint(matrix, lower, upper)
        result = milp(objective, integrality=np.ones(width), bounds=Bounds(0, 1), constraints=order,
                      options={'time_limit': 20.0})
        outcome = {'profiles': profile_names, 'clock_step_minutes': step,
                   'initial_bio': placement[0], 'initial_suwon': placement[1],
                   'solver_status': int(result.status), 'solver_message': result.message}
        if result.x is not None:
            chosen = np.rint(result.x)
            validated = (np.max(abs(result.x - chosen)) <= 1e-5
                         and np.all(matrix @ chosen >= np.array(lower) - 1e-5)
                         and np.all(matrix @ chosen <= np.array(upper) + 1e-5))
            if validated:
                plan = tuple(options[column][2] for column, active in enumerate(chosen) if active == 1)
                outcome['edited_departures'] = sum(value != trip.minute for trip, value in zip(trips, plan, strict=True))
                outcome['total_shift_minutes'] = sum(abs(value - trip.minute) for trip, value in zip(trips, plan, strict=True))
                candidates.append((float(objective @ chosen), plan, placement))
        outcomes.append(outcome)
    # Two starting vehicles at Suwon allow all 20 non-ending outbound legs to have a return leg.
    chosen = min(candidates, key=lambda item: (item[2] != (3, 2), item[0], item[1])) if candidates else None
    return chosen, outcomes
