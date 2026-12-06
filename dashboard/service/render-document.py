"""Generate UTF-8 input documents in memory; no applicant data is persisted."""
import io
import json
import os
import sys
import hashlib
sys.stdin.reconfigure(encoding='utf-8')
from html import escape
from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether

FONT_PATH = os.environ.get('MANSE_DOCUMENT_FONT', 'C:/Windows/Fonts/malgun.ttf')
BOLD_PATH = os.environ.get('MANSE_DOCUMENT_BOLD_FONT', 'C:/Windows/Fonts/malgunbd.ttf')
pdfmetrics.registerFont(TTFont('KR', FONT_PATH))
pdfmetrics.registerFont(TTFont('KRBold', BOLD_PATH if Path(BOLD_PATH).exists() else FONT_PATH))
STYLE = ParagraphStyle('body', fontName='KR', fontSize=10, leading=15, wordWrap='CJK', spaceAfter=6)
SMALL = ParagraphStyle('small', parent=STYLE, fontSize=8, leading=12, textColor=colors.HexColor('#46535b'))
HEADING = ParagraphStyle('heading', parent=STYLE, fontName='KRBold', fontSize=12, leading=18, spaceBefore=11, spaceAfter=7, keepWithNext=True)
TITLE = ParagraphStyle('title', parent=STYLE, fontName='KRBold', fontSize=18, leading=25, alignment=TA_CENTER, spaceAfter=12)
LABELS = {'outside':'기준 초과','covered':'기준 이내','partial':'부분 교차·표본 차이','published':'공개','unknown':'미확인','unassessed':'미판정','held':'보류','hold':'보류','missing':'미확인','suppressed':'비공개','blank_in_source':'원본 통계없음','grid_not_in_source':'원본 격자 미수록','ok':'계산 가능','calculated':'계산값','observed':'관측 기록','zero_denominator':'분모 0','insufficient':'기록 부족'}
LABELS.update(estimated='보행망 추정',gap60='60분 이상 간격',gap30='30분 이상 간격',modelled='모형 추정',no_result='조회 결과 없음',uncollected='미수집·조회 실패',hour_unassessed='시간창 미판정')

def p(value, style=STYLE):
    value = '미확인' if value is None else str(value)
    return Paragraph(escape(value).replace('\n','<br/>'), style)

def table(rows, widths, header=False):
    data = [[v if isinstance(v, (Paragraph, list)) else p(v) for v in row] for row in rows]
    node = Table(data, colWidths=[w*mm for w in widths], repeatRows=1 if header else 0, hAlign='LEFT')
    node.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('GRID',(0,0),(-1,-1),.45,colors.HexColor('#bbc3c9')),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]))
    if header: node.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#edf1f4'))]))
    return node

def signature(name, date, recipient):
    rows=[Spacer(1,7*mm),p(date),Spacer(1,16*mm),p('신청인  '+name+'                         (서명 또는 날인)')]
    if recipient:rows.append(p(recipient+' 귀중'))
    return KeepTogether(rows)

def complaint(m, story):
    a=m['applicant']; official=m['template']=='ombudsman'
    story.extend([p(m['title'],TITLE),p('공식 접수 전 작성본 / 제출 전 내용·수신기관 확인과 서명이 필요합니다.',SMALL)])
    if official:
        # 화성시 고충민원 신청서(HWP) 순서: 신청인 성명·전화번호·주소 → 대표자(대리인) → 피신청인 → 민원제목 → 민원내용
        node=table([['신청인','성명',a['name'],'전화번호',a['phone']],['','주소',a['address'],'','']],[20,16,60,22,62])
        node.setStyle(TableStyle([('SPAN',(0,0),(0,1)),('SPAN',(2,1),(4,1))]));story.append(node)
    else:
        rows=[['신청인 성명',a['name'],'전화번호',a['phone']],['주소',a['address'],'전자우편',a['email'] or '미기재']]
        story.append(table(rows,[27,65,26,62]))
    story.append(Spacer(1,4*mm))
    if official:
        story.append(table([['대표자(대리인)','성명 / 전화번호 / 주소 / 신청인과의 관계: 해당 시 직접 기재'],['피신청인',m['respondent'] or '직접 기재'],['민원제목',m['subject']]],[32,148]))
    else: story.append(table([['처리 희망기관',m['recipient']],['결과 통지방식',m['notification']],['민원제목',m['subject']]],[32,148]))
    story.append(p('민원내용',HEADING))
    o=m['occurrence']; meta=[f'{label}: {o[key]}' for key,label in [('date','이용일'),('time','발생 시각'),('route','노선'),('stop','발생 정류장'),('destination','도착 정류장')] if o.get(key)]
    if meta: story.append(p('\n'.join(meta),SMALL))
    # Flowing paragraphs preserve arbitrarily long input without clipping a fixed form cell.
    for line in m['content'].split('\n'): story.append(p(line or ' '))
    story.append(p('기타 참고사항',HEADING))
    if official:
        story.append(p('1. 소송 또는 다른 불복구제절차의 신청유무: '+(m['appealStatus'] or '신청인이 직접 기재')))
        story.append(p('2. 증거·참고자료 기타 조사방법에 관한 의견: '+(m['attachments'] or '신청인이 직접 기재')))
    else: story.append(p('첨부 예정 자료: '+(m['attachments'] or '미기재')))
    if official:story.append(p('「화성시 시민옴부즈만의 구성 및 운영에 관한 조례 시행규칙」 제6조제1항에 따라 위와 같이 고충민원을 신청합니다.'))
    story.append(signature(m['signatureName'],m['generatedDate'],'' if official else m['recipient']))
    if official:
        choice={'agree':'■ 동의함    □ 동의하지 않음','decline':'□ 동의함    ■ 동의하지 않음','pending':'□ 동의함    □ 동의하지 않음 (미선택)'}[m['officialConsent']]
        story.append(KeepTogether([p('개인정보 수집·이용 동의',HEADING),p('「개인정보 보호법」 제15조에 따라 고충민원의 조사 및 처리를 위하여 본인의 개인정보를 수집·이용하는 것에 대한 선택: '+choice),p('앱의 초안 저장 동의와 별개입니다. 원본 서식의 고지사항을 확인한 후 서명해 주세요.',SMALL),Spacer(1,16*mm),p('신청인 '+a['name']+'                         (서명 또는 날인)'),p('이 신청서는 신청인(대리인)이 구술한 내용을 듣고 작성한 것입니다. 작성자 직급(직위) / 성명 / (서명 또는 날인): 해당 시 직접 기재',SMALL),p(m['recipient']+' 귀중')]))
        story.append(p('※ 유의사항',HEADING))
        for note in ['① 민원내용 기재란이 부족한 경우에는 별지에 계속 기재하여 주십시오.','② 신청인이 단체·기관이거나 다수인일 경우 대표자란을 기재하여 주십시오.','③ ‘피신청인’란은 신청인이 요구하는 처분 등과 관련된 기관을 기재하여 주십시오.','④ 신청인이 5명 이상인 경우에는 연명부 원본을 제출하여 주십시오.']:story.append(p(note,SMALL))
        return

def metric_value(metric):
    value=metric.get('value')
    if value is None:return '미확인 / 미판정'
    if metric.get('formatted') is not None:return str(metric['formatted'])
    if isinstance(value,(int,float)):return f'{value:,.1f}'.rstrip('0').rstrip('.')+str(metric.get('unit',''))
    return str(value)+str(metric.get('unit',''))

def report(m, story):
    r=m['result'];c=m['controls'];decision=r.get('decision',{})
    story.extend([p(m['title'],TITLE),p(m['town']+' '+m['gridId']),p('작성일 '+m['generatedDate']+' / 분석 버전 '+r.get('provenance',{}).get('analysisVersion','미확인'),SMALL)])
    story.append(p('1. 분석 대상과 요약 판정',HEADING));story.append(p(decision.get('summary',r.get('summary'))))
    story.append(p(decision.get('explanation','')))
    reasons=decision.get('primaryReasons',[])
    for i,reason in enumerate(reasons[:3],1):story.append(p(f'{i}) '+(reason.get('text','') if isinstance(reason,dict) else str(reason))))
    if not reasons:story.append(p('선택한 기준에서 확정할 주요 취약 사유가 없습니다. 판정 보류와 후보 아님을 구분하여 확인해야 합니다.'))
    story.append(p('2. 자료와 분석 방법',HEADING))
    mode={'walk':'보행 접근','straight':'직선 접근','age':'고령인구 참고'}.get(c['mode'],c['mode'])
    key=r.get('service',{}).get('selectedKey') or {}
    service_label=(str(key.get('route_name',''))+' / '+str(key.get('stop_name',''))+' / 순번 '+str(key.get('sequence',''))+' / '+str(key.get('direction_label') or key.get('direction',''))) if key else '관측 키 미연결'
    population=r.get('population',{})
    rows=[['분석 모드',mode],['선택 기준',f"직선 {c['radius']}m / 보행 {c['walkLimit']}분 / "+('느린 보행' if c['slow'] else '기본 보행')],['인구자료',str(population.get('source',c['populationSource']))+' '+str(population.get('reference',''))],['운행 관측 조건',f"{c['serviceDate']} / "+('관측 범위 전체' if c['serviceHour'] is None else str(c['serviceHour'])+'시')],['노선·정류장',service_label],['보행 상세', '검증된 전체 표본' if m['walkDetailLoaded'] else '대표점 중심 (전체 표본 확인 전)']]
    story.append(table(rows,[34,146]))
    story.append(p('3. 정량지표와 판정 결과',HEADING))
    rows=[['지표','값','비교 기준','상태 / 기준일']]
    for v in r.get('metrics',[]):
        threshold='판정 기준 아님' if v.get('threshold') is None else f"{v['threshold']}{v.get('thresholdUnit') or v.get('unit','')} ({v.get('thresholdSource','프로젝트 기준')})"
        value=metric_value(v)
        if v.get('denominator') is not None:value+='\n분모 '+str(v['denominator'])+('명' if v.get('code')=='age65_share' else '비교일' if v.get('code')=='gap_recurrence' else '')
        rows.append([v.get('label',v.get('code','')),value,threshold,LABELS.get(v.get('status'),v.get('status','미확인'))+'\n'+str(v.get('reference') or '기준일 미확인')])
    story.append(table(rows,[47,31,49,53],header=True))
    age_share=next((v for v in r.get('metrics',[]) if v.get('code')=='age65_share'),None)
    if age_share and age_share.get('denominator') is not None:story.append(p('고령비율 분모는 국토지리정보원 동일 월·동일 격자 총인구입니다. SGIS 총인구와 서로 바꾸어 계산하지 않습니다.',SMALL))
    story.append(p('4. 개선 검토안과 확인할 사항',HEADING))
    directions=r.get('review',{}).get('directions',[])
    for i,d in enumerate(directions or ['자료 누락 여부와 실제 정류장 접근·승차 여건을 현장에서 확인합니다.'],1):story.append(p(f'{i}) {d}'))
    story.append(p('현장 조사 후 정류장 위치·횡단 연결·운행 조건의 개선안을 비교해야 합니다. 이 문서는 정책 효과나 실제 이용 성공률의 향상을 검증한 결과가 아닙니다.'))
    improvement=m.get('improvement')
    if improvement:
        story.append(p('4.1 자료 확보 노선의 조건부 운영 비교',HEADING))
        if improvement['status']=='unavailable':story.append(p(improvement['reason']))
        else:
            story.append(p('도입 보류' if improvement['verdict']=='hold' else '모형 제약 통과 / 실제 도입 별도 확인'))
            story.append(p('과거 H404 토요일 모형에서 같은 수요·운행시간을 적용한 비교입니다. 선택 격자의 주민 전체 효과나 현재 운행 성과가 아닙니다.'))
            story.append(p('상행 '+improvement['inputs']['from']+'편 → '+improvement['inputs']['to']+' / 차량 '+str(improvement['inputs']['fleet'])+'대'))
            rows=[['범위','기준 지수','변경 지수','동일 모형 분모'],['종일',f"{improvement['baseline']['score']:.2f}",f"{improvement['candidate']['score']:.2f}",f"{improvement['baseline']['passengers']:.2f}명 상당"]]
            for band in improvement['bands']:rows.append([band['label'],'미산정' if band['baseline'] is None else f"{band['baseline']:.2f}",'미산정' if band['candidate'] is None else f"{band['candidate']:.2f}",f"{band['passengers']:.2f}명 상당"])
            story.append(table(rows,[45,35,35,65],header=True));story.append(p('지수 단위: '+improvement['unit']+' / 분모 일치: '+('확인' if improvement['sameDenominator'] else '실패'),SMALL))
            story.append(p('악화 시간대: '+(', '.join(str(h['hour'])+f"시 {h['baseline']:.2f}→{h['candidate']:.2f}" for h in improvement['worsenedHours']) or '표본에서 없음')))
            story.append(p('기준안 제약 미통과 '+str(len(improvement['baselineBlocking']))+'개 / 변경안 '+str(len(improvement['blocking']))+'개'))
            for constraint in improvement['baselineBlocking']:story.append(p('기준안 '+('실패' if constraint['status']=='fail' else '확인 필요')+': '+constraint['label']+' / '+constraint['detail'],SMALL))
            for constraint in improvement['constraints']:story.append(p(('통과' if constraint['status']=='pass' else '실패' if constraint['status']=='fail' else '확인 필요')+': '+constraint['label']+' / '+constraint['detail'],SMALL))
            for note in improvement['notes']:story.append(p(note,SMALL))
            story.append(p('모형 입력: '+improvement['scope']['sourcePath']+' / SHA-256 '+improvement['scope']['sourceSha256'],SMALL))
    story.append(p('5. 한계와 미확인 자료',HEADING))
    for note in m['notices']+r.get('review',{}).get('notes',[]):story.append(p(note))
    unknown=[v.get('label',v.get('code','')) for v in r.get('metrics',[]) if v.get('value') is None]
    story.append(p('미확인 지표: '+(', '.join(unknown) if unknown else '현재 보고서 지표에서 별도 결측 없음')))
    story.append(p('6. 출처와 재현 정보',HEADING))
    for v in r.get('metrics',[]):story.append(p(v.get('label',v.get('code',''))+': '+str(v.get('source') or '출처 미확인')+' / '+str(v.get('scope') or ''),SMALL))
    story.append(p(m['templateDescription'],SMALL));story.append(p('구성 참고: '+m['reference']['path'],SMALL))
    story.append(p('참고 보고서 SHA-256: '+str(m['reference']['sha256']),SMALL))
    group_labels={'spatial':'공간 판정','walk':'보행 표본','service':'운행 관측','recurrence':'재관측 비교','followup':'추가 자료'}
    for group,data in r.get('provenance',{}).items():
        if isinstance(data,dict) and data.get('inputs_sha256'):
            inputs=data['inputs_sha256'];digest=hashlib.sha256(json.dumps(inputs,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode('utf-8')).hexdigest()
            story.append(p(group_labels.get(group,group)+f' 입력 {len(inputs)}개 파일의 경로·해시 목록 지문\nSHA-256 '+digest,SMALL))
    story.append(p('보고서 내용 지문: '+m['digest'],SMALL))

def buddy_report(m, story):
    story.extend([p(m['title'],TITLE),p(m['templateDescription'],SMALL)])
    story.append(table([['작성일',m.get('generatedDate','')],['민원 유형',m['typeLabel']],['민원 원문',m['question']]],[32,148]))
    if m.get('conditions'):
        story.append(p('조회 조건',HEADING));story.append(table([['항목','값']]+[[k,v] for k,v in m['conditions']],[45,135],header=True))
    for title,key in [('1. 사실 확인 결과(판정)','judgement'),('2. 정량 분석','analysis'),('3. 원인 추정 및 조치 권고','actions'),('4. 근거 자료','evidence'),('5. 데이터 한계 및 추가 확인 사항','limits')]:
        story.append(p(title,HEADING))
        items=m.get(key) or ['해당 없음']
        for line in items: story.append(p(('' if line.startswith('[') and line.endswith(']') else '· ')+line))
    story.append(p('6. 유의사항',HEADING))
    for note in m.get('notices',[]): story.append(p('· '+note,SMALL))

def page_footer(canvas, doc):
    canvas.setFont('KR',8);canvas.setFillColor(colors.HexColor('#586570'));canvas.drawString(15*mm,11*mm,'문서 작성본 / 외부 접수 없음');canvas.drawRightString(195*mm,11*mm,str(doc.page))
    if getattr(doc,'official_source',None):
        canvas.setFont('KR',7);canvas.drawString(15*mm,7*mm,'화성시 시민옴부즈만 공식 서식 항목 재구성본 (원문 링크)');canvas.linkURL(doc.official_source,(15*mm,6*mm,155*mm,10*mm),relative=0)
    elif getattr(doc,'general_source',None):
        canvas.setFont('KR',7);canvas.drawString(15*mm,7*mm,'국민신문고 작성 항목 준용본 / 고정 법정서식 아님 (공식 작성 안내 링크)');canvas.linkURL(doc.general_source,(15*mm,6*mm,180*mm,10*mm),relative=0)

def main():
    m=json.load(sys.stdin);buffer=io.BytesIO();story=[]
    if m['kind']=='complaint':complaint(m,story)
    elif m['kind']=='buddy':buddy_report(m,story)
    else:report(m,story)
    doc=SimpleDocTemplate(buffer,pagesize=A4,leftMargin=15*mm,rightMargin=15*mm,topMargin=18*mm,bottomMargin=20*mm,title=m['title'],author='만세구 교통 분석')
    doc.official_source=m.get('originalFormUrl') if m.get('template')=='ombudsman' else None
    doc.general_source=m.get('sourceUrl') if m.get('kind')=='complaint' and m.get('template')=='general' else None
    doc.build(story,onFirstPage=page_footer,onLaterPages=page_footer);sys.stdout.buffer.write(buffer.getvalue())

if __name__=='__main__':
    if '--probe' in sys.argv:
        import reportlab
        from datetime import date
        model={'kind':'complaint','template':'general','title':'PDF 환경 점검','subject':'비개인정보 환경 점검','applicant':{'name':'환경 점검','phone':'000-0000-0000','address':'환경 점검','email':''},'content':'한글 PDF 생성 환경을 확인합니다.','recipient':'환경 점검','notification':'없음','occurrence':{},'attachments':'','signatureName':'환경 점검','generatedDate':date.today().isoformat(),'sourceUrl':'https://www.epeople.go.kr/'}
        buffer=io.BytesIO();story=[];complaint(model,story);probe=SimpleDocTemplate(buffer,pagesize=A4,leftMargin=15*mm,rightMargin=15*mm,topMargin=18*mm,bottomMargin=20*mm);probe.build(story)
        print(json.dumps({'ready':buffer.getvalue().startswith(b'%PDF-'),'pdfBytes':len(buffer.getvalue()),'pythonVersion':sys.version.split()[0],'pythonExecutable':os.path.basename(sys.executable),'reportlabVersion':reportlab.Version,'fontReady':True}))
    else:main()
