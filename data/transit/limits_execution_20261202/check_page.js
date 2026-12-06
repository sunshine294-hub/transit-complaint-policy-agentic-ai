(async()=>{
  const checks=[];
  const check=(name,value)=>{checks.push({name,passed:!!value});if(!value)throw Error(name);};
  const limits=document.querySelector('#limits');
  check('15 limitations retained',limits.querySelectorAll('.method-grid > section').length===15);
  check('fieldwork explicitly deferred',limits.textContent.includes('현장 확인 보류')&&limits.textContent.includes('현장 계수 보류'));
  check('future results not invented',limits.textContent.includes('미래 자료는 아직 없어'));
  check('approved schedule registered but not yet run',limits.textContent.includes('12-07 09:00')&&limits.textContent.includes('아직 예약 실행일 전'));
  check('fare uncertainty retained',limits.textContent.includes('미확정 표시를 유지'));
  const doc=window.MANSE_ACCESSIBILITY;
  check('current nine-category dataset loaded',doc?.categories?.length===9);
  check('1727 grid results available',Object.keys(doc.cells).length===1727);
  check('facility-hour evidence counts',doc.metadata.hoursCoverage.byCategory.public_service.scheduleLinked===9&&doc.metadata.hoursCoverage.byCategory.library.scheduleLinked===3);
  const picker=document.querySelector('#grid-picker');
  const id=[...picker.options].find(o=>doc.cells[o.value])?.value;
  check('real grid picker has a calculated grid',!!id);
  document.querySelector('a[data-page="map"]').click();
  picker.value=id;picker.dispatchEvent(new Event('change',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,300));
  const panel=document.querySelector('.grid-accessibility');
  check('grid selection renders nine accessibility rows',panel?.querySelectorAll('tbody tr').length===9);
  check('known open public-service row visible',panel.textContent.includes('업무 중 확인 공공행정'));
  check('known open library row visible',panel.textContent.includes('이용시간 내 확인 도서관'));
  check('unknown-hours interpretation next to result',panel.textContent.includes('0개가 모든 시설의 폐쇄를 뜻하지 않습니다'));
  check('linked facility denominators visible',panel.textContent.includes('공공행정 9/11곳')&&panel.textContent.includes('도서관 3/5곳'));
  document.querySelector('a[data-page="limits"]').click();
  await new Promise(resolve=>setTimeout(resolve,100));
  check('limits page shown after return',!limits.hidden);
  check('no horizontal document overflow',document.documentElement.scrollWidth<=innerWidth+1);
  return JSON.stringify({passed:true,checks,width:innerWidth,documentWidth:document.documentElement.scrollWidth,
    gridId:id,accessibilityGeneratedAt:doc.metadata.generatedAt,categories:doc.categories.map(c=>c.id)});
})()
