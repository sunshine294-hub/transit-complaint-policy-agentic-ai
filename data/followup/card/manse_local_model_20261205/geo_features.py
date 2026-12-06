"""Static candidate-stop geography; no current-trip target or future fields.

All stop identifiers and coordinate rows stay in memory. Only aggregate source
metadata are returned alongside the private geography dictionary.
"""
from pathlib import Path
import csv
import hashlib
import io
import json
import math
import zipfile
import numpy as np
from shapely.geometry import Point, shape
from shapely.ops import unary_union

ROOT=Path(__file__).resolve().parent
DATA=ROOT.parents[2]
ARCHIVE=DATA/'private'/'manse_od_transfer_audit_20261205'/'COMPAS_SBJ_1910_001_original.zip'
BOUNDARY=DATA/'geography'/'manse_gu_boundary_2026-10-01.geojson'
MEMBER='stations_table.csv'


def _digest(path):
    value=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda:stream.read(8*1024**2),b''):
            value.update(block)
    return value.hexdigest()


def _normalize_id(value):
    text=str(value).strip(" '\"|\t\r\n")
    if text.endswith('.0') and text[:-2].isdigit():
        text=text[:-2]
    return text


def _known_bool(value):
    return float(bool(value)) if isinstance(value,(bool,np.bool_)) else 0.


def build_geo():
    """Return valid unambiguous static stop geography and aggregate provenance.

    A stop is rejected if any reference row for its normalized ID has unusable
    coordinates, or if more than one exact finite coordinate pair is supplied.
    No averaging or arbitrary first-row selection resolves conflicting points.
    """
    boundary_bytes=BOUNDARY.read_bytes()
    boundary=json.loads(boundary_bytes.decode('utf-8-sig'))
    polygon=unary_union([shape(item['geometry']) for item in boundary['features']])
    if polygon.is_empty or not polygon.is_valid:
        raise ValueError('Current Manse boundary is empty or invalid')
    with zipfile.ZipFile(ARCHIVE) as archive:
        member_bytes=archive.read(MEMBER)
    reader=csv.DictReader(io.StringIO(member_bytes.decode('utf-8-sig'),newline=''))
    required=['표준정류장ID','WGS84경도','WGS84위도']
    if not set(required).issubset(reader.fieldnames or []):
        raise ValueError('Static station reference schema differs')
    rows=missing_id=bad_coordinate_rows=0
    coordinates={}
    invalid_ids=set()
    for row in reader:
        rows+=1
        identifier=_normalize_id(row[required[0]])
        if not identifier or set(identifier)=={'0'} or identifier.lower() in {'nan','none','null'}:
            missing_id+=1
            continue
        key='legacy_bus:'+identifier
        points=coordinates.setdefault(key,set())
        try:
            lon=float(row[required[1]])
            lat=float(row[required[2]])
            # Broad Korean bounds catch swapped axes and invalid sentinels.
            # These are data sanity bounds, not a service-area assumption.
            if not (math.isfinite(lon) and math.isfinite(lat) and 123<=lon<=133 and 32<=lat<=40):
                raise ValueError('Coordinate outside broad Korean sanity bounds')
            points.add((lon,lat))
        except (ValueError,TypeError):
            bad_coordinate_rows+=1
            invalid_ids.add(key)
    conflicting={key for key,values in coordinates.items() if len(values)>1}
    invalid_ids.update(conflicting)
    geo={}
    for key,values in coordinates.items():
        if key in invalid_ids or len(values)!=1:
            continue
        lon,lat=next(iter(values))
        geo[key]=(lon,lat,bool(polygon.covers(Point(lon,lat))))
    metadata=dict(source_archive_sha256=_digest(ARCHIVE),station_member=MEMBER,
                  station_member_sha256=hashlib.sha256(member_bytes).hexdigest(),
                  boundary_sha256=hashlib.sha256(boundary_bytes).hexdigest(),
                  helper_sha256=_digest(Path(__file__)),reference_rows=rows,
                  missing_or_invalid_id_rows=missing_id,invalid_coordinate_rows=bad_coordinate_rows,
                  normalized_stop_ids=len(coordinates),conflicting_coordinate_ids=len(conflicting),
                  rejected_stop_ids=len(invalid_ids),valid_geo_stop_ids=len(geo),
                  valid_geo_inside_current_manse=sum(value[2] for value in geo.values()),
                  coordinate_sanity_bounds=dict(lon=[123,133],lat=[32,40]),
                  duplicate_policy='Any unusable row or conflicting exact coordinate pair invalidates the entire normalized stop ID.',
                  distance_unit='km; haversine spherical distance, not road-network distance',
                  feature_count=8,current_target_or_journey_fields_used=False,
                  scope='Historical public static stop coordinates; current 2026 Manse boundary; no claim of 2026 stop operation.')
    return geo,metadata


def features(origin_key,candidate_dest_key,origin_inside,geo):
    """Eight static features for a proposed destination, never actual target.

    Layout: origin-inside, valid-geo, log1p(min(km,250)), min(km,100)/100,
    longitude-difference/2 degrees, latitude-difference/2 degrees, same-stop,
    candidate-inside-Manse. Missing coordinates yield zero distance/direction.
    """
    origin=geo.get(origin_key)
    candidate=geo.get(candidate_dest_key)
    same=float(bool(origin_key) and bool(candidate_dest_key) and origin_key==candidate_dest_key)
    candidate_inside=_known_bool(candidate[2]) if candidate is not None else 0.
    base=[_known_bool(origin_inside),0.,0.,0.,0.,0.,same,candidate_inside]
    if origin is None or candidate is None:
        return base
    lon1,lat1=origin[:2]
    lon2,lat2=candidate[:2]
    if not all(math.isfinite(float(v)) for v in [lon1,lat1,lon2,lat2]):
        return base
    dlat=math.radians(lat2-lat1)
    dlon=math.radians(lon2-lon1)
    a=math.sin(dlat/2)**2+math.cos(math.radians(lat1))*math.cos(math.radians(lat2))*math.sin(dlon/2)**2
    km=6371.0088*2*math.asin(math.sqrt(min(1.,max(0.,a))))
    base[1:6]=[1.,math.log1p(min(km,250.)),min(km,100.)/100.,(lon2-lon1)/2.,(lat2-lat1)/2.]
    return base
