"""Evidence-labelled display subtypes for the archived OSM facility inventory.

These are display classifications, not legal registration or operation checks.
"""
import re


def classify_facility(row):
    tags = row.get('sourceTags', {})
    name = re.sub(r'\s+', '', row.get('name', ''))
    category = row.get('sourceCategory', row.get('category', ''))
    kind = row.get('kind', '')

    def result(group, key, label, basis):
        return dict(category=group, subtype=key, subtypeLabel=label,
                    classificationBasis=basis,
                    classificationStatus='unknown' if 'unknown' in key else 'source_tag' if basis.startswith('OSM ') else 'source_name')

    if category == 'education':
        if kind in ('university', 'college'):
            return result(category, 'university', '대학교·전문대학', 'OSM amenity=' + kind)
        if name in ('운동장', '학교운동장'):
            return result('sports', 'school_ground', '학교 운동장', '원자료 시설명은 운동장 · 학교 태그와 구분')
        if name.endswith('아트센터'):
            return result('community', 'culture_center', '문화·예술센터', '원자료 시설명의 아트센터 표기 · 원본 학교 태그와 구분')
        # Explicit school names take precedence over broad/multi-level ISCED tags.
        for word, key, label in [('초등학교', 'elementary', '초등학교'),
                                  ('중학교', 'middle', '중학교'),
                                  ('고등학교', 'high', '고등학교')]:
            if re.search(word + r'(?:[^학교]*분교장)?$', name):
                return result(category, key, label, '원자료 시설명의 ' + word + ' 표기')
        level = tags.get('isced:level', '').strip()
        if level in ('1', '2', '3'):
            key, label = {'1': ('elementary', '초등학교'), '2': ('middle', '중학교'),
                          '3': ('high', '고등학교')}[level]
            return result(category, key, label, 'OSM isced:level=' + level)
        return result(category, 'education_unknown', '기타·학교급 미확인', '학교급을 확정할 태그·시설명 미확보')

    # Korean village halls share OSM's townhall tag; keep them out of government offices.
    if category in ('public_service', 'community'):
        if '마을회관' in name or re.search(r'(?:리|통)회관$', name):
            return result('community', 'village_hall', '마을회관', '원자료 시설명의 마을·리·통 회관 표기')
        if '행정복지센터' in name or '주민센터' in name or re.search(r'(?:읍|면|동)사무소$', name):
            return result('public_service', 'local_office', '읍·면·동 행정복지센터', '원자료 시설명의 행정복지센터·주민센터·사무소 표기')
        if re.search(r'(?:시청|구청)$', name):
            return result('public_service', 'city_district_office', '시청·구청', '원자료 시설명의 시청·구청 표기')
        if '문화센터' in name or '아트센터' in name:
            return result('community', 'culture_center', '문화·예술센터', '원자료 시설명의 문화·아트센터 표기')
        if category == 'community' or kind == 'community_centre':
            return result('community', 'resident_facility', '주민공동·편의시설', 'OSM amenity=community_centre')
        if name.endswith('회관'):
            return result('community', 'hall_unknown', '회관·세부용도 미확인', '원자료 시설명의 회관 표기 · 세부용도 미확인')
        return result(category, 'public_unknown', '기타·행정기관 유형 미확인', '세부 행정기관 유형을 확정할 근거 미확보')

    if category == 'welfare':
        target = tags.get('social_facility:for', '')
        if name.endswith('요양병원'):
            return result(category, 'medical_nursing', '요양병원(분류 확인 필요)', '원자료 시설명의 요양병원 표기 · 원본 복지 태그와 상충하므로 법정 복지시설 여부 미확인')
        if '경로당' in name:
            return result(category, 'senior_club', '경로당', '원자료 시설명의 경로당 표기')
        if any(x in target.split(';') for x in ('senior', 'elderly')):
            if tags.get('social_facility') in ('nursing_home', 'assisted_living'):
                return result(category, 'senior_care_home', '노인 거주·요양 돌봄', 'OSM social_facility=' + tags['social_facility'] + '; social_facility:for=' + target)
            return result(category, 'senior', '노인 대상 지원시설', 'OSM social_facility:for=' + target)
        if any(x in target for x in ('disabled', 'mental_health')) or '장애인' in name:
            return result(category, 'disability', '장애인 지원시설', 'OSM social_facility:for=' + target if target else '원자료 시설명의 장애인 표기')
        if any(x in target for x in ('child', 'juvenile', 'youth')) or any(x in name for x in ('아동', '청소년')):
            return result(category, 'child_youth', '아동·청소년 지원시설', 'OSM social_facility:for=' + target if target else '원자료 시설명의 아동·청소년 표기')
        if tags.get('social_facility') in ('nursing_home', 'assisted_living'):
            return result(category, 'residential_care', '거주·요양 돌봄시설', 'OSM social_facility=' + tags['social_facility'])
        return result(category, 'welfare_unknown', '복지·돌봄 세부유형 미확인', 'OSM amenity=social_facility · 대상·운영유형 미확인')

    if category == 'sports':
        sport = tags.get('sport', '')
        if sport == 'tennis' or '테니스장' in name:
            return result(category, 'tennis', '테니스장', 'OSM sport=tennis' if sport == 'tennis' else '원자료 시설명의 테니스장 표기')
        if sport == 'shooting' or '사격장' in name:
            return result(category, 'shooting', '사격장', 'OSM sport=shooting' if sport == 'shooting' else '원자료 시설명의 사격장 표기')
        if sport in ('baseball', 'softball'):
            return result(category, 'baseball', '야구·소프트볼장', 'OSM sport=' + sport)
        if '실내체육관' in name:
            return result(category, 'indoor_gym', '실내체육관', '원자료 시설명의 실내체육관 표기')
        if '종합경기' in name:
            return result(category, 'sports_complex', '종합경기시설', '원자료 시설명의 종합경기 표기')
        if kind == 'stadium' or name.endswith('경기장'):
            return result(category, 'stadium', '경기장', 'OSM leisure=stadium' if kind == 'stadium' else '원자료 시설명의 경기장 표기')
        if kind == 'sports_centre':
            return result(category, 'sports_center', '체육센터·종목 미확인', 'OSM leisure=sports_centre · 개별 종목 미확인')
        return result(category, 'sports_unknown', '체육시설 세부유형 미확인', '세부 종목·시설유형 미확인')

    if category == 'library':
        if '작은도서관' in name:
            return result(category, 'small_library', '작은도서관', '원자료 시설명의 작은도서관 표기')
        return result(category, 'library', '도서관', 'OSM amenity=library')
    return result(category, 'unknown', '세부유형 미확인', '세부분류 근거 미확보')


def annotate_facility(row):
    row = dict(row)
    row.setdefault('sourceCategory', row['category'])
    row.update(classify_facility(row))
    return row
