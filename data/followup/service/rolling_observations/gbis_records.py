"""Common response and timestamp checks for GBIS past-arrival records."""

from datetime import datetime, timedelta, timezone


KST = timezone(timedelta(hours=9))


def timestamp(value):
    if not isinstance(value, str) or len(value.strip()) < 16:
        return None
    try:
        parsed = datetime.fromisoformat(value.strip())
    except ValueError:
        return None
    return parsed.astimezone(KST) if parsed.tzinfo else parsed.replace(tzinfo=KST)


def service_timestamp(value, service_day):
    parsed = timestamp(value)
    if parsed and 0 <= (parsed.date() - service_day).days <= 1:
        return parsed
    return None


def response_parts(row):
    if not row:
        return "pending", None, [], {}
    if row.get("error"):
        return "request_error", None, [], {}
    try:
        response = row["payload"]["response"]
        header = response["msgHeader"]
        code = int(header["resultCode"])
        body = response.get("msgBody")
        raw = [] if body is None else body.get("pastArrivalList")
        if raw is None or raw == {}:
            raw = []
        events = [raw] if isinstance(raw, dict) else raw
        if not isinstance(events, list) or any(not isinstance(event, dict) for event in events):
            return "invalid_response", code, [], header
        if (code == 0) != bool(events):
            return "invalid_response", code, [], header
    except (KeyError, ValueError, TypeError, AttributeError):
        return "invalid_response", None, [], {}
    if code == 0:
        return "events_returned", code, events, header
    if code == 4:
        return "no_records_returned", code, [], header
    return "other_source_status", code, [], header


def observation_key(event):
    vehicle, sequence = event.get("vehId"), event.get("routeSeq")
    if vehicle in (None, "") or sequence in (None, ""):
        return None
    return str(vehicle), str(sequence)
