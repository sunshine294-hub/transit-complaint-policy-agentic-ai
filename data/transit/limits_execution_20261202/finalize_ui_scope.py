"""Apply one evidence-strength correction and verify the complete UI edit scope."""
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
TARGET = ROOT/'vulnerability_map/index.html'
OLD = '일반형 시내버스·마을버스는 입석이 허용돼 탑승 자체는 가능한 것으로 표시하고, GBIS 차내 혼잡도 1(여유)이면 앉을 수 있는 것으로 봅니다. 잔여석 숫자가 없으므로 대신 탑승 인원을 포아송 분포로 예측합니다.'
NEW = '일반형 시내버스·마을버스의 입석 허용은 운영 조건이며 실제 탑승 성공을 보장하지 않습니다. GBIS 차내 혼잡도 1(여유)은 제공처 분류로, 실제 착석 여부를 확인한 값이 아닙니다. 잔여석 숫자가 없는 경우의 포아송 값은 승차 인원 시나리오이며 현재 대기열이나 미탑승 실측이 아닙니다.'


def parts(text):
    start=text.index('    <section id="limits"')
    end=text.index('    <section id="method"',start)
    return text[:start],text[start:end],text[end:]


def main():
    before=(HERE/'index_before_limits.html').read_bytes().decode('utf-8')
    current=TARGET.read_bytes().decode('utf-8')
    if current.count(OLD)==1:
        current=current.replace(OLD,NEW)
    elif current.count(NEW)!=1:
        raise RuntimeError('Capacity explanation changed by another writer; inspect before editing')
    prefix,limits,suffix=parts(current)
    limits=limits.replace('5분 간격으로 따로 감사합니다.', '5분 간격으로 각각 검증합니다.')
    original_prefix,_,original_suffix=parts(before)
    if prefix!=original_prefix or suffix.replace(NEW,OLD)!=original_suffix:
        raise RuntimeError('Unexpected changes outside limits and one capacity explanation')
    updated=prefix+limits+suffix
    TARGET.write_bytes(updated.encode('utf-8'))
    record={'allowedChanges':['limits section','one capacity explanation in method'],
            'allOtherBytesUnchanged':True,'limitCards':limits.count('<h3>'),
            'currentSha256':hashlib.sha256(TARGET.read_bytes()).hexdigest(),
            'capacityExplanation':{'before':OLD,'after':NEW}}
    (HERE/'ui_scope_preservation.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in record.items() if k!='capacityExplanation'},ensure_ascii=False))


if __name__=='__main__':
    main()
