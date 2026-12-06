import json
import unittest
from pathlib import Path
from facility_types import annotate_facility


class FacilityTypesTest(unittest.TestCase):
    def classify(self, category, name, kind='', **tags):
        return annotate_facility(dict(category=category, name=name, kind=kind,
                                      sourceTags=tags, id='fixed-id', lon=126.8, lat=37.2))

    def test_school_grades_and_ambiguous_names(self):
        for name, expected in [('남양초등학교', 'elementary'), ('팔탄초등학교 대방분교장', 'elementary'),
                               ('삼괴중학교', 'middle'), ('삼괴고등학교', 'high')]:
            self.assertEqual(self.classify('education', name, 'school')['subtype'], expected)
        self.assertEqual(self.classify('education', '학교급 없는 이름', 'school', **{'isced:level': '2'})['subtype'], 'middle')
        self.assertEqual(self.classify('education', '학교급 없는 이름', 'school', **{'isced:level': '1;2'})['subtype'], 'education_unknown')
        self.assertEqual(self.classify('education', '초등학교입구', 'school')['subtype'], 'education_unknown')
        self.assertEqual(self.classify('education', '창문아트센터', 'school')['subtype'], 'culture_center')
        self.assertEqual(self.classify('education', '운동장', 'school', **{'isced:level': '1'})['category'], 'sports')

    def test_government_and_village_halls_are_separate(self):
        self.assertEqual(self.classify('public_service', '화성시청', 'townhall')['subtype'], 'city_district_office')
        self.assertEqual(self.classify('public_service', '양감면 행정복지센터', 'townhall')['subtype'], 'local_office')
        hall = self.classify('public_service', '노하1리회관', 'townhall')
        self.assertEqual((hall['category'], hall['subtype']), ('community', 'village_hall'))
        self.assertEqual(self.classify('public_service', '동녁회관', 'townhall')['subtype'], 'hall_unknown')
        self.assertEqual(self.classify('community', '주민공동시설', 'community_centre')['subtype'], 'resident_facility')

    def test_care_targets_and_sports_evidence(self):
        self.assertEqual(self.classify('welfare', '센터', 'social_facility', **{'social_facility:for': 'disabled'})['subtype'], 'disability')
        self.assertEqual(self.classify('welfare', '경로당', 'social_facility')['subtype'], 'senior_club')
        self.assertEqual(self.classify('welfare', '화셩현대요양병원', 'social_facility')['subtype'], 'medical_nursing')
        unknown = self.classify('welfare', '경기케어센터', 'social_facility')
        self.assertEqual(unknown['classificationStatus'], 'unknown')
        self.assertEqual(self.classify('sports', '화성드림파크', 'sports_centre', sport='baseball')['subtype'], 'baseball')
        self.assertEqual(self.classify('sports', '기아모터스 스포츠센터', 'sports_centre')['subtype'], 'sports_center')

    def test_annotation_is_idempotent_and_preserves_source_identity(self):
        row = self.classify('public_service', '마골 마을 회관', 'townhall')
        self.assertEqual(annotate_facility(row), row)
        self.assertEqual((row['id'], row['lon'], row['lat'], row['sourceCategory']), ('fixed-id', 126.8, 37.2, 'public_service'))

    def test_actual_inventory_has_all_source_tags_and_explicit_subtypes(self):
        payload = json.loads((Path(__file__).parent / 'manse_osm_living_facilities_20261123.json').read_text(encoding='utf-8'))
        rows = payload['facilities']
        self.assertEqual(len(rows), 138)
        self.assertEqual(len({r['id'] for r in rows}), 138)
        self.assertTrue(all(r.get('sourceTags') and r.get('subtypeLabel') and r.get('classificationBasis') for r in rows))
        schools = [r for r in rows if r['category'] == 'education']
        self.assertTrue(all(any(r['subtype'] == level for r in schools) for level in ['elementary', 'middle', 'high', 'university']))
        self.assertFalse(any('마을회관' in r['name'].replace(' ', '') for r in rows if r['category'] == 'public_service'))
        self.assertFalse(any(r['name'] == '운동장' for r in schools))


if __name__ == '__main__':
    unittest.main()
