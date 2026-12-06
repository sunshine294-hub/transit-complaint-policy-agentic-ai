
// 검색요청 파라메터
var tmp_allData2 = null;

//정형보고서 검색
function fnRgrstyReportSearch(pageNo){

	var url =$("#searchRgrstyReportUrl").val();
	var indiCd = $("#indiCd").val();
	var siteGb = $("#siteGb").val();
	var indiNm = $("#indiNm").val();
	var rgrstyYn = $("#rgrstyYn").val();
	var pgngYn = $("#pgngYn").val();

	var searchDateGubun = $("#searchDateGubun").val();
	var searchFromYear = $("#searchFromYear").val();
	var searchToYear = $("#searchToYear").val();
	var searchFromMonth = $("#searchFromMonth").val();
	var searchToMonth = $("#searchToMonth").val();
	var searchFromDay = $("#searchFromDay").val();
	var searchToDay = $("#searchToDay").val();
	
	var daybyTblNm = $("#daybyTblNm").val();
	var mnbyTblNm = $("#mnbyTblNm").val();
	var yrbyTblNm = $("#yrbyTblNm").val();
	var dstrctTblNm = $("#dstrctTblNm").val();
	var mnbyDstrctTblNm = $("#mnbyDstrctTblNm").val();
	var yrbyDstrctTblNm = $("#yrbyDstrctTblNm").val();

	var searchAreaGubun = $(".searchAreaGubun.active").val();		
	var zoneSd = $("#zoneSd").val();
	var zoneSggIm = $("#zoneSgg").val();
	var zoneSgg = zoneSggIm.replaceAll('_',',');
	//인천광역시 남구가 미추홀구로 변경으로 인해 합병된 읍면동코드 '_' 를 ',' 분해
	var zoneEmdIm = $("#zoneEmd").val();
	var zoneEmd = zoneEmdIm.replaceAll('_',',');
	
	var zoneDstrct = $("#zoneDstrct").val();
	var selectZoneSd = $("#searchZoneSd").val();
	var selectZoneSgg = $("#searchZoneSgg").val();
	var tcboId = $("#tcboId").val();
	var excclcAreaCd = $("#excclcAreaCd").val();
	var routeId = $("#routeId").val();
	var routeSdCd = $("#routeSdCd").val();

	var routeSggCd = $("#routeSggCd").val();
	var tcboIdSttn = $("#tcboIdSttn").val();
	var excclcAreaCdSttn = $("#excclcAreaCdSttn").val();
	var sttnId = $("#sttnId").val();
	var sttnSdCd = $("#sttnSdCd").val();
	var sttnSggCd = $("#sttnSggCd").val();	
	
	var sttnIdGrp = $("#sttnIdGrp").val();

	//이용객수요 - 공간선택 value
	var searchODAreaGubun = $("#searchODAreaGubun").val();
	
	//기능수정목록_20201102 - 도착지 조회조건 추가
	var searchODAreaGubun_2 = $("#searchODAreaGubun_2").val();	
	
	var rdStgptSel = $("input:radio[name='rdStgptSel']:checked").val();		
	var searchStgptZoneSd = $("#searchStgptZoneSd").val();
	var searchStgptZoneSggIm = $("#searchStgptZoneSgg").val();
	var searchStgptZoneSgg = searchStgptZoneSggIm.replaceAll('_',',');
	//인천광역시 남구가 미추홀구로 변경으로 인해 합병된 읍면동코드 '_' 를 ',' 분해
	var searchStgptZoneEmdIm = $("#searchStgptZoneEmd").val();
	var searchStgptZoneEmd = searchStgptZoneEmdIm.replaceAll('_',',');
	
	var rdAlocSel = $("input:radio[name='rdAlocSel']:checked").val();	
	var searchAlocZoneSd = $("#searchAlocZoneSd").val();
	var searchAlocZoneSggIm = $("#searchAlocZoneSgg").val();
	var searchAlocZoneSgg = searchAlocZoneSggIm.replaceAll('_',',');
	//인천광역시 남구가 미추홀구로 변경으로 인해 합병된 읍면동코드 '_' 를 ',' 분해
	var searchAlocZoneEmdIm = $("#searchAlocZoneEmd").val();
	var searchAlocZoneEmd = searchAlocZoneEmdIm.replaceAll('_',',');

	// 기능수정목록_20201102
	//출발지 전체선택
	if(indiCd == "Z01712" ||  indiCd == "Z01713"){
	//if(indiCd == "Z01712" ){
		if(rdStgptSel == "N"){
			if(searchODAreaGubun == "1" ){
				//시/도
				searchStgptZoneSd ="AL";
				searchStgptZoneSgg ="";
				searchStgptZoneEmd ="";
			}else if(searchODAreaGubun == "2" ){
				//시/군/구
				searchStgptZoneSd ="";
				searchStgptZoneSgg ="AL";
				searchStgptZoneEmd ="";
			}else{
				//읍/면/동
				searchStgptZoneSd ="";
				searchStgptZoneSgg ="";
				searchStgptZoneEmd ="AL";
			}
		}	
		
		//도착지 전체선택
		if(rdAlocSel == "N"){
			if(searchODAreaGubun_2 == "1" ){
				//시/도
				searchAlocZoneSd ="AL";
				searchAlocZoneSgg ="";
				searchAlocZoneEmd ="";
			}else if(searchODAreaGubun_2 == "2" ){
				//시/군/구
				searchAlocZoneSd ="";
				searchAlocZoneSgg ="AL";
				searchAlocZoneEmd ="";
			}else{
				//읍/면/동
				searchAlocZoneSd ="";
				searchAlocZoneSgg ="";
				searchAlocZoneEmd ="AL";
			}
		}
	}	

	var allData = null;
	if (pageNo > 0) {
		allData = {
			"indiCd": indiCd,
			"siteGb": siteGb,			
			"indiNm": indiNm,
			"searchDateGubun": searchDateGubun,	
			"searchFromYear": searchFromYear,
			"searchToYear": searchToYear,
			"searchFromMonth": searchFromMonth,
			"searchToMonth": searchToMonth,
			"searchFromDay": searchFromDay,
			"searchFromDayDD": searchFromDay.replaceAll("-",""),
			"searchToDay": searchToDay,			
			"searchAreaGubun": searchAreaGubun,			
			"zoneSd": zoneSd,
			"zoneSgg": zoneSgg,
			"zoneEmd": zoneEmd,
			"zoneDstrct": zoneDstrct,
			"selectZoneSd": selectZoneSd,
			"selectZoneSgg": selectZoneSgg,
			"tcboId": tcboId,
			"excclcAreaCd": excclcAreaCd,
			"routeId": routeId,
			"routeSdCd": routeSdCd,
			"routeSggCd": routeSggCd,
			"tcboIdSttn": tcboIdSttn,
			"excclcAreaCdSttn": excclcAreaCdSttn,
			"sttnId": sttnId,
			
			"sttnIdGrp":sttnIdGrp,
			
			"sttnSdCd": sttnSdCd,
			"sttnSggCd": sttnSggCd,
			"searchODAreaGubun": searchODAreaGubun,
			"searchODAreaGubun_2": searchODAreaGubun_2,
			"rdStgptSel": rdStgptSel,
			"searchStgptZoneSd": searchStgptZoneSd,
			"searchStgptZoneSgg": searchStgptZoneSgg,
			"searchStgptZoneEmd": searchStgptZoneEmd,
			"rdAlocSel": rdAlocSel,
			"searchAlocZoneSd": searchAlocZoneSd,
			"searchAlocZoneSgg": searchAlocZoneSgg,
			"searchAlocZoneEmd": searchAlocZoneEmd,
			"pgngYn": pgngYn,
			"daybyTblNm": daybyTblNm,
			"mnbyTblNm": mnbyTblNm,
			"yrbyTblNm": yrbyTblNm,
			"dstrctTblNm": dstrctTblNm,
			"mnbyDstrctTblNm" : mnbyDstrctTblNm,
			"yrbyDstrctTblNm" : yrbyDstrctTblNm,
			"pageIndex": pageNo
			};
	}else{
		allData = {
				"indiCd": indiCd,
				"siteGb": siteGb,
				"indiNm": indiNm,
				"searchDateGubun": searchDateGubun,	
				"searchFromYear": searchFromYear,
				"searchToYear": searchToYear,
				"searchFromMonth": searchFromMonth,
				"searchToMonth": searchToMonth,
				"searchFromDay": searchFromDay,
				"searchFromDayDD": searchFromDay.replaceAll("-",""),
				"searchToDay": searchToDay,		
				"searchAreaGubun": searchAreaGubun,			
				"zoneSd": zoneSd,
				"zoneSgg": zoneSgg,
				"zoneEmd": zoneEmd,
				"zoneDstrct": zoneDstrct,
				"selectZoneSd": selectZoneSd,
				"selectZoneSgg": selectZoneSgg,
				"tcboId": tcboId,
				"excclcAreaCd": excclcAreaCd,
				"routeId": routeId,
				"routeSdCd": routeSdCd,
				"routeSggCd": routeSggCd,
				"tcboIdSttn": tcboIdSttn,
				"excclcAreaCdSttn": excclcAreaCdSttn,
				"sttnId": sttnId,
				
				"sttnIdGrp":sttnIdGrp,
				
				"sttnSdCd": sttnSdCd,
				"sttnSggCd": sttnSggCd,
				"searchODAreaGubun": searchODAreaGubun,
				"searchODAreaGubun_2": searchODAreaGubun_2,
				"rdStgptSel": rdStgptSel,
				"searchStgptZoneSd": searchStgptZoneSd,
				"searchStgptZoneSgg": searchStgptZoneSgg,
				"searchStgptZoneEmd": searchStgptZoneEmd,
				"rdAlocSel": rdAlocSel,
				"searchAlocZoneSd": searchAlocZoneSd,
				"searchAlocZoneSgg": searchAlocZoneSgg,
				"searchAlocZoneEmd": searchAlocZoneEmd,
				"pgngYn": pgngYn,
				"daybyTblNm": daybyTblNm,
				"mnbyTblNm": mnbyTblNm,
				"yrbyTblNm": yrbyTblNm,
				"dstrctTblNm": dstrctTblNm,
				"mnbyDstrctTblNm" : mnbyDstrctTblNm,
				"yrbyDstrctTblNm" : yrbyDstrctTblNm
				};
	}

	/*
	test();
	return false;
	*/

	if($("#routeIncldYn").val() == "Y"){	
	//if(indiCd == "Z01709"){	
		if(excclcAreaCd=="" && routeId==""){
			alert("노선을 선택해 주세요.");
			return false;
		}
	}
	
	if($("#sttnIncldYn").val() == "Y"){
	//if(indiCd == "Z01710" || indiCd == "Z01711"){

		if(excclcAreaCdSttn=="" && sttnId=="" && sttnIdGrp==""){
			alert("정류장을 선택해 주세요.");
			return false;
		}
	}
	
	if(indiCd == "Z01712" || indiCd == "Z01713"){
		if(rdStgptSel == "N" && rdAlocSel =="N"){
			alert("공간선택에 출발지 또는 도착지 둘 중 하나는 선택해 주시기 바랍니다.");
			return false;
		}
		
		//기능수정목록_20201102 - 도착지 조회조건 추가 START
		if (searchODAreaGubun == "1") {
			if((rdStgptSel == "Y" && isEmpty(searchStgptZoneSd))){
				alert("공간선택에 출발지의 시/도를 선택해 주시기 바랍니다.");
				return false;
			}	
		} else if (searchODAreaGubun == "2") {
			if((rdStgptSel == "Y" && isEmpty(searchStgptZoneSgg))){
				alert("공간선택에 출발지의 시/군/구를 선택해 주시기 바랍니다.");
				return false;
			}
		} else if (searchODAreaGubun == "3") {
			if((rdStgptSel == "Y" && isEmpty(searchStgptZoneEmd))){	
				alert("공간선택에 출발지의 읍/면/동을 선택해 주시기 바랍니다.");
				return false;
			}
		}
		
		
		if (searchODAreaGubun_2 == "1") {
			if((rdAlocSel =="Y" && isEmpty(searchAlocZoneSd))){
				alert("공간선택에 도착지의 시/도를 선택해 주시기 바랍니다.");
				return false;
			}	
		} else if (searchODAreaGubun_2 == "2") {
			if((rdAlocSel =="Y" && isEmpty(searchAlocZoneSgg))){
				alert("공간선택에 도착지의 시/군/구를 선택해 주시기 바랍니다.");
				return false;
			}
		} else if (searchODAreaGubun_2 == "3") {
			if((rdAlocSel =="Y" && isEmpty(searchAlocZoneEmd))){
				alert("공간선택에 도착지의 읍/면/동을 선택해 주시기 바랍니다.");
				return false;
			}
		}
		//기능수정목록_20201102 - 도착지 조회조건 추가 END
	}
	
	if(indiCd == "Z01715" || indiCd == "Z01716" || indiCd == "Z01719"){
		if($("#areaSelYn").val()!="Y"){
			alert("공간단위를 선택해 주세요.");
			return false;
		}
	}
	
	/* 211208 UI개선 - 조건이 변경되었는지 체크 */
	if (tmp_allData2 != null){		
		if(fnChkRgrstyReportData(allData) && pageNo == -1){ //조건이 이전과 같다면 이전 결과화면 표출
			if($('#rgrstyReportResult').html() != ''){				
				fnDisplayResult('open');
				$("#leftWrap").hide();
				$(".content_box").hide();
			}else {
				alert("조회할 데이터가 없습니다.")
			}
			return;
		}
	}

	$(".layerBox-mask").css("display","none");
	$("#popupBusLine").css("display","none");
	
	$(".layerBox-mask").css("display","none");
	$("#popupSttn").css("display","none");
	
	$(".guide_box").hide();
	$(".rgrsty_content_box").show();
	
	$(".modal_loading_open").css("display","block");
	$(".layerBox-mask").css("display","block");
	$('#rgrstyReportResult').html("");

	//alert(routeSdCd);
	callAjaxHtmlDo(url, allData, "rgrstyReportResult", true, true);
	
	//$(".modal_loading_open").css("display","none");
	//fnAdjustTable();
	
	tmp_allData2 = allData;
	
}

//정형보고서 틀고정용
fnAdjustTable=function(){

	var colCount=$('#firstTr>td').length; //get total number of column

	var m=0;
	var n=0;
	
	$('.tableHeader').each(function(i){
		if(m<colCount){
			//$('#firstTd').css("width",$('.tableFirstCol').width());
			$(this).css('width',$('#table_div td:eq('+m+')').width());
		}
		m++;
	});

	$('.tableFirstCol').each(function(i){
		$(this).css('height',$('#table_div td:eq('+colCount*n+')').innerHeight()-2);
		n++;
	});

}

//정형보고서 틀고정후 마우스 스크롤
//function to support scrolling of title and first column
fnScroll=function(){

	$('#divHeader').scrollLeft($('#table_div').scrollLeft());
	$('#firstcol').scrollTop($('#table_div').scrollTop());

}

function fnChkRgrstyReportData(allData){

	if(tmp_allData2.length != allData.length){
		return false;
	}else {		
		for(var index in tmp_allData2) {
			if(tmp_allData2[index] != allData[index]){
				return false;
			}
		};
	}
	
	return true;
}