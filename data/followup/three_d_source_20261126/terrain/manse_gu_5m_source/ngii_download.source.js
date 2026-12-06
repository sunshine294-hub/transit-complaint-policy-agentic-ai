function downloadMapData(mapType, orderGb, data, airDownYn) {
    var btn = "다운로드";
    var mapType = mapType;
    var orderGb = orderGb;
    var data = data;
    var airDownYn = airDownYn;
    var isCloseBtn = false;
    var custYn = "N";

    // 항공사진 & 출력 선택
    if (mapType === "2" && !isEmpty(airDownYn) && airDownYn != "Y") {
        btn = "출력";
    }
    
    $.each(data, function(idx, obj) {
    	if(obj.dist == "BP"){
    		btn = "출력";
    	}
    });

    $.ajax({
		type: "POST",
		url: "/mn/loginCheck.do",
		dataType : "json",
		success: function(result) {
		    console.log("isLogin : " + result.isLogin);
			if (result.isLogin === false) {     // 로그인 여부 확인
				fnLogin();
			} else {
			    if (data.length < 1) {
                    alertMsg("선택된 데이터가 없습니다.");
                    return false;
                } else {
			        $.each(data, function(idx, obj) {
                        if (!isEmpty(obj.airTy)) {
                            // step4. 신청정보입력
                            aerial.goStep4();
                            // 팝업상단에 닫기버튼 숨김
                            isCloseBtn = true;
                            btn = "출력";
                        }
                        if (!isEmpty(obj.lyr_dtl)) {
                            custYn = "Y";
                            // 팝업상단에 닫기버튼 숨김
                            isCloseBtn = true;
                        }
                        if (!isEmpty(obj.oldTy)) {
                            custYn = "O";
                            isCloseBtn = true;
                        }
                        if (!isEmpty(obj.ncpTy)) {
                            custYn = "O";
                            isCloseBtn = true;
                        }
                    });
                }

			    var cantOfflineRequest = 0;
                if (orderGb === 'offline') {     // 오프라인 신청
                    if (mapType === "1" || mapType === "3") {   // 1. 수치지도, 3. 정사영상
                        // 수치지도인 경우 orderTp 를 검색해서 연속수치지도, 기본공간정보, 맞춤형지도가 포함되어 있는지 확인한다.
                        $.each(data, function(idx, obj) {
                            // 5: 연속수치지도, 6: 기본공간정보, 11: 맞춤형지도, 12: 국가기본도
                            if (obj.orderTp === "5" || obj.orderTp === "6" || obj.orderTp === "11"  || obj.orderTp === "12") {
                                cantOfflineRequest++;
                            }
                        });

                        if (cantOfflineRequest > 0) {   // 오프라인 신청 불가
                            alertMsg("오프라인 신청은 수치지형도, 수치지형도Ver2.0, 토지이용현황도, 토지특성도, 연안해역기본도, 정사영상만 신청이 가능합니다.");
                            return false;
                        }
                    } else {
                        alertMsg("오프라인 신청은 수치지형도, 수치지형도Ver2.0, 토지이용현황도, 토지특성도, 연안해역기본도, 정사영상만 신청이 가능합니다.");
                        return false;
                    }
                }
                $.ajax({
                    type: 'POST',
                    url: "/pd/shbtManage/dowloadRequestForm.do",
                    data: {mapType: mapType, orderGb: orderGb, dType: (data[0] && data[0].dType) || ''},
                    dataType : 'html',
                    success: function(result){
                    	const currentURL = window.location.href;
                    	var height = "";
                    	if($("button.statistics.on").length == 1){
                    		height = '510';
                    	} else if(currentURL.includes("/pd/ctlsSvc/ctlsSvc.do")){
                    		height = '541';
                    	} else if(currentURL.includes("/ms/pckage/pckageSpceInfo.do")){
                    		height = '541';	
                    	} else if(currentURL.includes("/mi/dwldSvc/poiDwldSvcForm.do")){
                    		height = '541';	
                    	} else if(currentURL.includes("/mi/dwldSvc/selectpoiDwldSvcForm.do")){
                    		height = '541';	
                    	} else {
                    		height = '490';
                    	}
                        setModalPopup({
                            "title": btn,
                            "body": result,
                            "isCloseBtn": isCloseBtn,
                            "class": "mapApplication " + orderGb, 
//                            "height": orderGb === 'online' ? '589' : '884',
                            //"height": mapType === '5' ? '589' : '480',
//                            "height": '490',
                            "height": height,
                            "buttons": {
                                "취소": {
                                    "func": function () {
                                        console.log("isCloseBtn : " + isCloseBtn + ", custYn : "+ custYn);
                                        if (isCloseBtn) {
                                            if (custYn === "Y") {
                                                // step1. 영역설정
                                                customMap.goStep1();
                                            } else if (custYn === "N") {
                                                // step2. 항공사진 선택 및 데이터 초기화
                                                aerial.goStep2();
                                            } else if (custYn === "O") {
                                            	// step2. 종이지도 선택 및 데이터 초기화
                                                if ($('main.map.ncp').length && typeof simpleNcp !== 'undefined') {
                                                    simpleNcp.goStep4();
                                                } 
                                                if ($('main.map.oldmap').length && typeof simpleNcp !== 'undefined') {
                                                	simpleOldmap.goStep2();
                                                }
                                            }
                                        }

                                        fnCloseModal();
                                    },
                                    "title": "취소",
                                    "class": ""
                                },
                                "다운로드": {
                                    "func": function () {
                                        console.log(data);
                                        if (checkValidation(mapType, orderGb, data)) {
                                            switch (mapType) {
                                                case "1":   // 1. 수치지도
                                                    fnDownloadNRM(mapType, orderGb, data, custYn);
                                                    break;

                                                case "2":   // 2. 항공사진
                                                    fnDownloadTritVidoAir(mapType, data, airDownYn);
                                                    break;

                                                case "3":   // 3. 정사영상
                                                    fnDownloadTritVidoOrt(mapType, orderGb, data);
                                                    break;

                                                case "4":   // 4. 공개DEM
                                                    fnDownloadTritVidoDem(data);
                                                    break;

                                                case "5":   // 5. 측량기준점
                                                    fnDownloadNationCtrlpnt(data);
                                                    break;

                                                case "6":   // 6. 온맵
                                                    fnDownloadOnMap(mapType, data);
                                                    break;

                                                case "7":   // 7. 구지도(종이지도)
                                                    fnDownloadOldMap(data);
                                                    break;

                                                case "8":   // 8. 국토통계지도
                                                    fnDownloadTritStats(data);
                                                    break;

                                                case "9":   // 9. 패키지공간정보
                                                    fnDownloadPackage(data);
                                                    break;
                                                    
                                                case "10":  // 10. 검색제한 항공사진
                                                	fnDownloadRstctAirPrint(mapType, data);
                                                	break;
                                                	
                                                case "11":  // 11. 공공측량
                                                	fnDownloadSurveying(12, data); //공공측량 개발후 정밀지도 추가로 인해 인덱스(mapType순번) 꼬임.
                                                	break;

                                                case "21":  // 21. 역사지도
                                                	fnDownloadHistory(mapType, data);
                                                	break;
                                                	
                                                case "31":  // 31. poi Excel
                                                	fnDownloadPoiExcel(data);
                                                	break;
                                                case "32":  // 32. 관심지점정보 샘플
                                                	fnDownPoiSample(data);
                                                	break;
                                            }
                                        }
                                    },
                                    "title": btn,
                                    "class": "",
                                    "addTag": "strong"
                                }
                            }
                        });

                    },
                    error: function(result) {
                        alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
                        loading(false);
                    }
                });

            }
	  	},
		error : function(result){
			alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
			loading(false);
		}
	});
}

function downloadMapDataShp(mapType, orderGb, obj) {
	
    var btn = "다운로드";
//    var mapType = "33";
    var orderGb = 'online';
    var isCloseBtn = false;
    
    $.ajax({
		type: "POST",
		url: "/mn/loginCheck.do",
		dataType : "json",
		success: function(result) {
		    console.log("isLogin : " + result.isLogin);
			if (result.isLogin === false) {     // 로그인 여부 확인
				fnLogin();
			} else {

                $.ajax({
                    type: 'POST',
                    url: "/pd/shbtManage/dowloadRequestForm.do",
                    data: {mapType: mapType, orderGb: orderGb},
                    dataType : 'html',
                    success: function(result){

                        setModalPopup({
                            "title": btn,
                            "body": result,
                            "isCloseBtn": isCloseBtn,
                            "class": "mapApplication " + orderGb, 
                            "height": orderGb === 'online' ? '589' : '884',
//                            "height": mapType === '5' ? '589' : '506',
                            "buttons": {
                                "취소": {
                                    "func": function () {
                                        console.log("isCloseBtn : " + isCloseBtn);
                                        fnCloseModal();
                                    },
                                    "title": "취소",
                                    "class": ""
                                },
                                "다운로드": {
                                    "func": function () {
//                                    console.log(data);
                                        if (checkValidationShp(mapType, orderGb)) {
                                        	if(mapType === "33") { // 33. 빈격자
                                        		fnDownloadShp(mapType, orderGb, obj);
                                        	}else if(mapType === "34") { // 34. 국토모니터링
                                        		fnDownloadNsbm(mapType, orderGb, obj);
                                        	}
                                        }
                                    },
                                    "title": btn,
                                    "class": "",
                                    "addTag": "strong"
                                }
                            }
                        });

                    },
                    error: function(result) {
                        alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
                    }
                });

            }
	  	},
		error : function(result){
			alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
		}
	});
}

function isEmpty(str) {
	if (str == "" || str == null || str == undefined ) {
		return true
	} else {
		return false
	}
}

function fnCloseModal() {
    modalIntercept = false;
    modalPopup(true);
}

function fnFileDownload(orderDownList, unityOrderNo,prcCode) {
    console.log("orderDownList : " + orderDownList + ", unityOrderNo : " + unityOrderNo);
    $('#mDownForm >').remove(); // form 초기화
    var orderDownArr = orderDownList.split(',');
    var untOrderNo = document.createElement("input");
    untOrderNo.type = "hidden";
    untOrderNo.name = "unityOrderNo";
    untOrderNo.value = unityOrderNo;
    // console.log("★ unityOrderNo : " + unityOrderNo);
    $('#mDownForm').append(untOrderNo);

    //코드추가.
    var prcCodeNo = document.createElement("input");
    prcCodeNo.type = "hidden";
    prcCodeNo.name = "prcCode";
    prcCodeNo.value = prcCode;
    // console.log("★ unityOrderNo : " + unityOrderNo);
    $('#mDownForm').append(prcCodeNo);


    for(var i = 0; i < orderDownArr.length; i++) {
        var orderList = document.createElement("input");
        orderList.type = "hidden";
        orderList.name = "orderList";
        orderList.value = orderDownArr[i];
        // console.log("★ orderList : " + orderDownArr[i]);
        $('#mDownForm').append(orderList);
    }

    var w = "620";
    var h = "410";
    var x = (screen.availWidth-w)/2;
    var y = (screen.availHeight-h)/2;

    var pop = window.open("","downForm","width="+w+",height="+h+", toolbar=no, directories=no, status=no, scrollbars=yes, resizable=yes"+",top="+y+",left="+x);

    var form = document.mDownForm;
    form.action = "/pd/purchs/download.do";
    form.method = "post";
    form.target = "downForm";
    console.log($('#mDownForm').serialize());
    form.submit();

    fnCloseModal();
}


/**
 * 0. 신청데이터 정합성 체크
**/
function checkValidationShp(mapType, orderGb) {
    var flag = true;
    if (orderGb === 'online') {             // 온라인 신청
    	
        if ($('input[name="instt"]:checked').val()==="public") {
        	var onOrgName = $('input[name=onOrgName]').val()
        	if (flag && isEmpty(onOrgName)) {
        		alert("소속기관명을 작성해주세요.");
        		flag = false;
        	}
        	var onDepName = $('input[name=onDepName]').val()
        	if (flag && isEmpty(onDepName)) {
        		alert("부서명을 작성해주세요.");
        		flag = false;
        	}
        }
    	
        // 생년월일
        var brthdy = $('input[name=onBrthdy]').val();
        console.log("★ 생년월일 : " + brthdy);
        if (flag && isEmpty(brthdy)) {
            $('input[name=onBrthdy]').focus();
            alert("생년월일을 선택해야 합니다.");
            flag = false;
        }
        // 사용목적
        if (mapType == "34") {
			var PurchsTitle = $("#onPurchsTitle").val();
	        console.log("★ 사용목적 : " + PurchsTitle);
	        if (flag && isEmpty(PurchsTitle)) {
	            $('input[name=onPurchsTitle]').focus();
	            alert("사용목적을 선택해야 합니다.");
	            flag = false;
	        }
        }else{
        	var purchsPurps = $("#onPurchsPurps").val();
	        console.log("★ 사용목적 : " + purchsPurps);
	        if (flag && isEmpty(purchsPurps)) {
	            $('input[name=onPurchsPurps]').focus();
	            alert("사용목적을 선택해야 합니다.");
	            flag = false;
	        }
        }

        // 준수사항
        var chkAgree = $('input[name="onChkAgree"]:checked').attr('id');
        console.log("★ 준수사항 : " + chkAgree);
        if (flag && (!chkAgree || chkAgree === 'disagree')) {
            alert("준수사항을 동의해야 합니다.");
            flag = false;
        }

    }

    return flag;
}

/**
 * 0. 신청데이터 정합성 체크
**/
function checkValidation(mapType, orderGb, data) {
    var flag = true;
    if (orderGb === 'online') {             // 온라인 신청
        // 생년월일
        var brthdy = $('input[name=onBrthdy]').val();
        console.log("★ 생년월일 : " + brthdy);
        if (flag && isEmpty(brthdy)) {
            $('input[name=onBrthdy]').focus();
            alert("생년월일을 선택해야 합니다.");
            flag = false;
        }
        
        // 국토통계지도 - 국토모니터링 검증 처리 분기처리
        if(mapType === '8' && data && data[0] && data[0].dType === '006') {
        	
    	   var purchsTitle = $('#onPurchsTitle').val();
    	    if (flag && isEmpty(purchsTitle)) {
    	        $('#onPurchsTitle').focus();
    	        alert("사용목적을 선택해야 합니다.");
    	        flag = false;
    	    }        	
        } 
        // 공통로직 프로세스
        else {
		var purchsPurps = $("#onPurchsPurps").val();
        if (flag && isEmpty(purchsPurps)) {
            $('input[name=onPurchsPurps]').focus();
            alert("사용목적을 선택해야 합니다.");
            flag = false;
        } else {
    	        if (purchsPurps === "BAAAC00008") {
                var detailCn = $('input[name=onDetailCn]').val();
                if (flag && isEmpty(detailCn)) {
                    $('input[name=onDetailCn]').focus();
                    alert("사용목적이 기타인 경우 상세내용을 입력해야 합니다.");
                    flag = false;
                }
            }
        }
        }
        

        if (mapType === "2" || mapType === "3" || mapType === "4") {    // 2: 항공사진, 3: 정사영상, 4: 공개DEM
            // 상세용도
            var basis = $('input[name=onBasis]').val();
            console.log("★ 상세용도 : " + basis);
            if (flag && isEmpty(basis)) {
                $('input[name=onBasis]').focus();
                alert("상세용도를 입력해야 합니다.");
                flag = false;
            }
        }

        // 준수사항
//        var chkAgree = $('input:checkbox[name="onChkAgree"]').is(":checked");
        var chkAgree = $('input[name="onChkAgree"]:checked').attr('id');
        console.log("★ 준수사항 : " + chkAgree);
        if (flag && (!chkAgree || chkAgree === 'disagree')) {
            alert("준수사항을 동의해야 합니다.");
            flag = false;
        }

    } else if (orderGb === 'offline') {     // 오프라인 신청
        // 기관명
        var organType = $('input[name="offOrganType"]:checked').val();
        console.log("★ 기관명 : " + organType);
        if (flag && isEmpty(organType)) {
            $('input[name=offOrganType]').focus();
            alert("기관명을 선택해야 합니다.");
            flag = false;
        }
        // 주소
        var postNo = $('input[name=offPostNo]').val();
        console.log("★ 우편번호 : " + postNo);
        var adresCn = $('input[name=offAdresCn]').val();
        console.log("★ 주소 : " + adresCn);
        if (flag && isEmpty(postNo) || flag && isEmpty(adresCn)) {
            alert("주소를 입력해야 합니다.");
            flag = false;
        }
        var adresDetailCn = $('input[name=offAdresDetailCn]').val();
        console.log("★ 상세주소 : " + adresDetailCn);
        if (flag && isEmpty(adresDetailCn)) {
            alert("상세주소를 입력해야 합니다.");
            flag = false;
        }
        // 이메일
        var email1 = $('input[name=offEmail1]').val();
        console.log("★ 이메일1 : " + email1);
        if (flag && isEmpty(email1)) {
            $('input[name=offEmail1]').focus();
            alert("이메일을 입력해야 합니다.");
            flag = false;
        }
        var email2 = $('input[name=offEmail2]').val();
        console.log("★ 이메일2 : " + email2);
        if (flag && isEmpty(email2)) {
            $('input[name=offEmail2]').focus();
            alert("이메일을 입력해야 합니다.");
            flag = false;
        }
        // 휴대전화
        var phone1 = $("select[name=offPhone1]").val();
        console.log("★ 휴대전화1 : " + phone1);
        if (flag && isEmpty(phone1)) {
            $('input[name=offPhone1]').focus();
            alert("휴대전화 번호를 입력해야 합니다.");
            flag = false;
        }
        var phone2 = $('input[name=offPhone2]').val();
        console.log("★ 휴대전화2 : " + phone2);
        if (flag && isEmpty(phone2)) {
            $('input[name=offPhone2]').focus();
            alert("휴대전화 번호를 입력해야 합니다.");
            flag = false;
        }
        var phone3 = $('input[name=offPhone3]').val();
        console.log("★ 휴대전화3 : " + phone3);
        if (flag && isEmpty(phone3)) {
            $('input[name=offPhone3]').focus();
            alert("휴대전화 번호를 입력해야 합니다.");
            flag = false;
        }
        // 일반전화
        var telno1 = $("select[name=offTelno1]").val();
        console.log("★ 일반전화1 : " + telno1);
        if (flag && isEmpty(telno1)) {
            $('input[name=offTelno1]').focus();
            alert("일반전화 번호를 입력해야 합니다.");
            flag = false;
        }
        var telno2 = $('input[name=offTelno2]').val();
        console.log("★ 일반전화2 : " + telno2);
        if (flag && isEmpty(telno2)) {
            $('input[name=offTelno2]').focus();
            alert("일반전화 번호를 입력해야 합니다.");
            flag = false;
        }
        var telno3 = $('input[name=offTelno3]').val();
        console.log("★ 일반전화3 : " + telno3);
        if (flag && isEmpty(telno3)) {
            $('input[name=offTelno3]').focus();
            alert("일반전화 번호를 입력해야 합니다.");
            flag = false;
        }
        // 기타신청자료
        var etcAppData = $('input[name=offEtcAppData]').val();
        console.log("★ 기타신청자료 : " + etcAppData);
        if (flag && isEmpty(etcAppData)) {
            $('input[name=offEtcAppData]').focus();
            alert("기타신청자료를 입력해야 합니다.");
            flag = false;
        }
        // 사용목적
        var purchsPurps = $("#onPurchsPurps").val();
        console.log("★ 사용목적 : " + purchsPurps);
        if (flag && isEmpty(purchsPurps)) {
            $('input[name=offPurchsPurps]').focus();
            alert("사용목적을 선택해야 합니다.");
            flag = false;
        }
        if (purchsPurps === "BAAAC00008") {     // BAAAC00008: 기타
            // 사용목적(기타)의 상세내용
            var detailCn = $('input[name=offDetailCn]').val();
            console.log("★ 상세내용 : " + detailCn);
            if (flag && isEmpty(detailCn)) {
                $('input[name=offDetailCn]').focus();
                alert("사용목적이 기타인 경우 상세내용을 입력해야 합니다.");
                flag = false;
            }
        }
        // 첨부파일
        var fileLength = $('#egovComFileList > div').length;
        console.log("★ 첨부파일 : " + fileLength);
        if (flag && fileLength < 3) {
            alert("첨부파일 3가지를 모두 첨부해야 합니다.");
            flag = false;
        }
        
        // 준수사항
        var chkAgree = $('input[name="onChkAgree"]:checked').attr('id');
        console.log("★ 준수사항 : " + chkAgree);
        if (flag && (!chkAgree || chkAgree === 'disagree')) {
            alert("준수사항을 동의해야 합니다.");
            flag = false;
        }
    }

    return flag;
}

/**
 * 지연 데이터가 포함된 신청인 경우
 * @param orderGb
 */
function fnRequestComplete(mapType, orderGb, custYn) {
    $.ajax({
        type: 'POST',
        url: "/pd/shbtManage/downloadCompleteForm.do",
        data: {orderGb: orderGb},
        dataType : 'html',
        success: function(result){

            modalIntercept = true;
            setModalPopup({
                "title": orderGb === 'online' ? "지도파일 신청 완료" : "오프라인 신청 완료",
                "body": result,
                "class": "mapComplete",
                "height": orderGb === 'online' ? '244' : '280',
                "buttons": {
                    "확인": {
                        "func": function () {
                            if (custYn === "Y") {
                                // step1. 영역 설정
                                customMap.goStep1();
                            }
                            
                            if (custYn == "mainPage"){
                            	location.href = "/mn/mainPage.do";
                            }
                            
                            fnCloseModal();
                        },
                        "title": "확인",
                        "class": ""
                    },
                    "신청내역으로 이동": {
                        "func": function () {
                            // 신청내역으로 이동
                            location.href = "/pd/purchs/userPurchsDtlsList2.do?listType=" + mapType;
                        },
                        "title": "신청내역으로 이동",
                        "class": "",
                        "addTag": "strong"
                    }
                }
            });

        },
        error: function(result) {
        }
    });
}

/**
 * 국가기준점 출력
 * @param stKndNm
 * @param ctrlpnt
 * @param unityOrderNo
 */
function fnPrintRequestComplete(stKndNm, ctrlpnt, unityOrderNo, histSns) {
    $.ajax({
        type: 'POST',
        url: "/pd/shbtManage/printCompleteForm.do",
        dataType : 'html',
        success: function(result){
        	//과거 이력 순번 0,1로 넘어와서 +1씩함. 
        	var histSn = histSns
        	    .split(",")                 // ["0","1"]
        	    .map(v => Number(v) + 1)   // [1,2]
        	    .join(",");                // "1,2"
        	
            modalIntercept = true;
            setModalPopup({
                "title": "국가기준점 출력",
                "body": result,
                "class": "mapComplete",
                "height": '244',
                "buttons": {
                    "성과표 출력": {
                        "func": function () {
                            print_josu(stKndNm, ctrlpnt, true, histSn);
                            
                            const arr1 = stKndNm.split(",");
                            const arr2 = ctrlpnt.split(",");
                            const arr3 = histSn.split(",");

                            const valuesArray = arr1
                              .map((val, idx) => `${val},${arr2[idx]},${arr3[idx]}`)
                              .join(",");

                            console.log(valuesArray);
                            // 민원정보시스템 사용자 정보 전송
                            fn_result_report_print(unityOrderNo, valuesArray);
                        },
                        "title": "성과표 출력",
                        "class": ""
                    },
                    "총괄표 출력": {
                        "func": function () {
                            popup_result(stKndNm, ctrlpnt, histSn);
                        },
                        "title": "총괄표 출력",
                        "class": ""
                    }
                }
            });

        },
        error: function(result) {
        }
    });
}

function fn_result_report_print(reqSeqNo, valuesArray){
	
//	var valuesArray = $('input:checkbox[name="ncpList"]:checked').map(function(){
//		return $(this).val();
//	}).get().join(",");
	
	var reqUrl = rootUrl+"pd/purchs/getResultReportPrint.do";
	$.ajax({
		type: "POST",
		url : reqUrl,
		data: { reqSeqNo: reqSeqNo, valuesArray: valuesArray },
		dataType: "json", //
		success : function(data) {
			//showMsg(data.message);
		},
		fail : function (data){
			//showMsg(data.message);
		},
		error : function(data){
			//showMsg(data.message);
		}
	});
}

/**
 * 항공사진 출력
 * @param supIdn
 */
function checkCompleteAirOrder(supIdn) {
    var timeOut = 1000;
    // 익스플로러 체크
    var agent = navigator.userAgent.toLowerCase();
    if ( (navigator.appName == 'Netscape' && navigator.userAgent.search('Trident') != -1) || (agent.indexOf("msie") != -1) ) {
        console.log("IE !!!!!!!");
        timeOut = 200000;
    } else {
        // 크롬 체크
        if (agent.indexOf("chrome") != -1) {
            console.log("chrome !!!!!!!");
        }
        // 사파리 체크
        else if (agent.indexOf("safari") != -1) {
            console.log("safari !!!!!!!");
        }
        // 파이어폭스 체크
        else if (agent.indexOf("firefox") != -1) {
            console.log("firefox !!!!!!!");
        } else {
            console.log("unknown !!!!!!!");
        }
    }

    // 항공사진출력 대기 호출
    modalIntercept = true;
    $.ajax({
        type: 'POST',
        url: "/pd/order/waitingAirOrderForm.do",
        dataType : 'html',
        success: function(result1){

            $('footer.popup.function:last').remove();
            setModalPopup({
                "title": "항공사진 간편 발급 서비스",
                "body": result1,
                "class": "processing",
                "width": '560',
                "height": '460',
                "isLoading" : true
            });

            setTimeout( function () {
                    $.ajax({
                        url : "/pd/order/checkCompleteAirOrder.do",
                        data : { supIdn: supIdn },
                        type: 'POST',
                        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
                        dataType: 'json',
                        enctype: "UTF-8",
                        timeout: 200000,
                        success: function(result2) {
                            if (result2 != null) {
                                if (result2.status === "4") {        // 준비완료
                                    // step6. 항공사진출력
                                    aerial.goStep6();

                                    // 출력방법선택
                                    $.ajax({
                                        type: 'POST',
                                        url: "/pd/order/choosePrintAirOrderForm.do",
                                        data : { supIdn: supIdn
                                                , reqDate: result2.reqDate
                                                , unityOrderNo: result2.unityOrderNo
                                                , airTy: result2.airTy
                                                , zoneYy: result2.zoneYy
                                                , zoneNam: result2.zoneNam
                                                , phCourse: result2.phCourse
                                                , phNum: result2.phNum
                                        },
                                        dataType : 'html',
                                        success: function(result3){

                                            setModalPopup({
                                                "title": "출력방법선택",
                                                "body": result3,
                                                "isCloseBtn": true,
                                                "class": "mapComplete",
                                                "height": '320',
                                                "buttons": {
                                                    "출력하기": {
                                                        "func": function () {
                                                            var unityOrderNo = result2.unityOrderNo;
                                                            var airPrintList = supIdn + "," + result2.imageCde + "," + result2.itemId;
                                                            var airPrintType = result2.outptTy;

                                                            fnPrintAirOrder(unityOrderNo, airPrintList, airPrintType, "P", ",", "!");
                                                        },
                                                        "title": "출력하기",
                                                        "class": "",
                                                        "addTag": "strong"
                                                    },
                                                    "PDF 다운로드": {
                                                        "func": function () {
                                                            var unityOrderNo = result2.unityOrderNo;
                                                            var airPrintList = supIdn + "," + result2.imageCde + "," + result2.itemId + "," + unityOrderNo;
                                                            var airPrintType = result2.outptTy;

                                                            fnPrintAirOrder("", airPrintList, airPrintType, "D", ",", "!");
                                                        },
                                                        "title": "PDF 다운로드",
                                                        "class": ""
                                                    }
                                                }
                                            });

                                        },
                                        error: function() {
                                            fnRequestComplete("2", "online");
                                            // step2. 항공사진 선택 및 데이터 초기화
                                            aerial.goStep2();
                                        }
                                    });

                                } else {
                                    fnRequestComplete("2", "online");
                                    // step2. 항공사진 선택 및 데이터 초기화
                                    aerial.goStep2();
                                }
                            } else {
                                fnRequestComplete("2", "online");
                                // step2. 항공사진 선택 및 데이터 초기화
                                aerial.goStep2();
                            }
                        },
                        error : function(){
                            fnRequestComplete("2", "online");
                            // step2. 항공사진 선택 및 데이터 초기화
                            aerial.goStep2();
                        }
                    });
                }, timeOut);
        },
        error: function() {
            fnRequestComplete("2", "online");
            // step2. 항공사진 선택 및 데이터 초기화
            aerial.goStep2();
        }
    });
}

function fnPrintAirOrder(unityOrderNo, airPrintList, airPrintType, airPrintGubun, spilterStr, spilterList) {
    console.log("unityOrderNo : " + unityOrderNo + ", airPrintList : " + airPrintList + ", airPrintType : " + airPrintType + ", airPrintGubun : " + airPrintGubun);

    $('#sAirPrintForm >').remove(); // form 초기화

    var untOrderNo = document.createElement("input");
    untOrderNo.type = "hidden";
    untOrderNo.name = "unityOrderNo";
    untOrderNo.value = unityOrderNo;
    $('#sAirPrintForm').append(untOrderNo);

    var airPrint = document.createElement("input");
    airPrint.type = "hidden";
    airPrint.name = "airPrintList";
    airPrint.value = airPrintList;
    $('#sAirPrintForm').append(airPrint);

    var airPrintTy = document.createElement("input");
    airPrintTy.type = "hidden";
    airPrintTy.name = "airPrintType";
    airPrintTy.value = airPrintType;
    $('#sAirPrintForm').append(airPrintTy);

    var airPrintGb = document.createElement("input");
    airPrintGb.type = "hidden";
    airPrintGb.name = "airPrintGubun";
    airPrintGb.value = airPrintGubun;
    $('#sAirPrintForm').append(airPrintGb);

    var spiltStr = document.createElement("input");
    spiltStr.type = "hidden";
    spiltStr.name = "spilterStr";
    spiltStr.value = spilterStr;
    $('#sAirPrintForm').append(spiltStr);

    var spiltList = document.createElement("input");
    spiltList.type = "hidden";
    spiltList.name = "spilterList";
    spiltList.value = spilterList;
    $('#sAirPrintForm').append(spiltList);

    var pop = window.open('', 'printForm', 'height=' + screen.height + ',width=' + screen.width + 'toolbar=0,menubar=no,scrollbars=no,resizable=no,fullscreen=yes');
    console.log($('form[name="sAirPrintForm"]').serialize());
    document.sAirPrintForm.action = "/pd/air/airPrintAIReport.do";
    document.sAirPrintForm.method = "post";
    document.sAirPrintForm.target = "printForm";
    document.sAirPrintForm.submit();
}

/**
 * 1. 수치지도 통합
**/
function fnDownloadNRM(mapType, orderGb, data, custYn) {
    var msg = "";
    $.each(data, function(idx, obj) {
        if (isEmpty(obj.orderTp)) {
            msg = "[" + idx + "] 행의 orderTp 값은 필수입니다.";
            return false;
        } else {
            if (obj.orderTp === "5" || obj.orderTp === "6") {   // 연속수치지도, 기본공간정보
                if (isEmpty(obj.orderTypeCd)) {
                    msg = "[" + idx + "] 행의 orderTypeCd 값은 필수입니다.";
                    return false;
                } else {
                    if (isEmpty(obj.scaleCd)) {
                        msg = "[" + idx + "] 행의 scaleCd 값은 필수입니다.";
                        return false;
                    }
                    if (isEmpty(obj.mapKind)) {
                        msg = "[" + idx + "] 행의 mapKind 값은 필수입니다.";
                        return false;
                    }

                    if (obj.orderTypeCd === "10") {         // 행정구역
                        if (isEmpty(obj.sido)) {
                            msg = "[" + idx + "] 행의 sido 값은 필수입니다.";
                            return false;
                        }
                        if (isEmpty(obj.sigungu)) {
                            msg = "[" + idx + "] 행의 sigungu 값은 필수입니다.";
                            return false;
                        }
                    } else {  // 사각형, 원
                        if (isEmpty(obj.coordx)) {
                            msg = "[" + idx + "] 행의 coordx 값은 필수입니다.";
                            return false;
                        }
                        if (isEmpty(obj.coordy)) {
                            msg = "[" + idx + "] 행의 coordy 값은 필수입니다.";
                            return false;
                        }

                        if (obj.orderTypeCd === "30") {  // 원
                            if (isEmpty(obj.radius)) {
                                msg = "[" + idx + "] 행의 radius 값은 필수입니다.";
                                return false;
                            }
                        }
                    }
                }
            } else if (obj.orderTp === "11") {   // 맞춤형지도
                if (isEmpty(obj.orderTypeCd)) {
                    msg = "[" + idx + "] 행의 orderTypeCd 값은 필수입니다.";
                    return false;
                } else {
                    if (obj.orderTypeCd === "10") {         // 행정구역
                        if (isEmpty(obj.scaleCd)) {
                            msg = "[" + idx + "] 행의 scaleCd 값은 필수입니다.";
                            return false;
                        }
                        if (isEmpty(obj.sido)) {
                            msg = "[" + idx + "] 행의 sido 값은 필수입니다.";
                            return false;
                        }
                        if (isEmpty(obj.sigungu)) {
                            msg = "[" + idx + "] 행의 sigungu 값은 필수입니다.";
                            return false;
                        }
                    } else if (obj.orderTypeCd === "20") {  // 도엽(index 가 8자리 인 경우)
                        var index = obj.index;
                        if (isEmpty(index)) {
                            msg = "[" + idx + "] 행의 index 값은 필수입니다.";
                            return false;
                        } else {
                            if (index.length === 8) {
                                if (isEmpty(obj.step_cd)) {
                                    msg = "[" + idx + "] 행의 step_cd 값은 필수입니다.";
                                    return false;
                                }
                                if (isEmpty(obj.wkt)) {
                                    msg = "[" + idx + "] 행의 wkt 값은 필수입니다.";
                                    return false;
                                }
                            }
                        }
                    } else if (obj.orderTypeCd === "30") {  // 사각형, 원, 도엽(index 가 8자리가 아닌 경우)
                        var index = obj.index;
                        if (isEmpty(index)) {       // 사각형, 원
                            if (isEmpty(obj.scaleCd)) {
                                msg = "[" + idx + "] 행의 scaleCd 값은 필수입니다.";
                                return false;
                            }
                            if (isEmpty(obj.wkt)) {
                                msg = "[" + idx + "] 행의 wkt 값은 필수입니다.";
                                return false;
                            }
                        } else {                    // 도엽(index 가 8자리가 아닌 경우)
                            if (isEmpty(obj.scaleCd)) {
                                msg = "[" + idx + "] 행의 scaleCd 값은 필수입니다.";
                                return false;
                            }
                            if (isEmpty(obj.step_cd)) {
                                msg = "[" + idx + "] 행의 step_cd 값은 필수입니다.";
                                return false;
                            }
                            if (isEmpty(obj.wkt)) {
                                msg = "[" + idx + "] 행의 wkt 값은 필수입니다.";
                                return false;
                            }
                        }
                    }
                }
            } 
            
            //210806, 
            else if(obj.orderTp === "12"){
            	
	            if (isEmpty(obj.orderTypeCd)) {
	                    msg = "[" + idx + "] 행의 orderTypeCd 값은 필수입니다.";
	                    return false;
	            } else {
	                if (obj.orderTypeCd === "10") { //행정구역 단위
	                	if (isEmpty(obj.sido)) {
                            msg = "[" + idx + "] 행의 sido 값은 필수입니다.";
                            return false;
                        }
                        if (isEmpty(obj.sigungu)) {
                            msg = "[" + idx + "] 행의 sigungu 값은 필수입니다.";
                            return false;
                        }
	                } else if (obj.orderTypeCd === "20") {  // 국가기본도 도엽단위 제공X, 차후 제공 시 구현 필요.
	                    
	                	
	                } else if (obj.orderTypeCd === "30") { // 사각형, 원, 도엽(index 가 8자리가 아닌 경우)
	                    var index = obj.index;
	                    if (isEmpty(index)) {  // 사각형, 원
	                        /*if (isEmpty(obj.scaleCd)) {
	                            msg = "[" + idx + "] 행의 scaleCd 값은 필수입니다.";
	                            return false;
	                        }*/  // 축척 코드 제거
	                        if (isEmpty(obj.wkt)) {
	                            msg = "[" + idx + "] 행의 wkt 값은 필수입니다.";
	                            return false;
	                        }
	                    } else {  // 도엽(index 가 8자리가 아닌 경우), 국가기본도 도엽단위 제공X, 차후 제공 시 구현 필요.
	                        
	                    }
	                }
	            }
            
            
            }else {            // 0: 수치지형도, 1: 토지특성도, 2: 토지이용현황도, 3: 수치지도2.0, 4: 연안해역기본도
                var mapScale = obj.mapScale;
                if (isEmpty(mapScale)) {
                    msg = "[" + idx + "] 행의 mapScale 값은 필수입니다.";
                    return false;
                }
                var mapKind = obj.mapKind;
                if (isEmpty(mapKind)) {
                    msg = "[" + idx + "] 행의 mapKind 값은 필수입니다.";
                    return false;
                }
                var mapNo = obj.mapNo;
                if (isEmpty(mapNo)) {
                    msg = "[" + idx + "] 행의 mapNo 값은 필수입니다.";
                    return false;
                }
                var mapName = obj.mapName;
                if (isEmpty(mapName)) {
                    msg = "[" + idx + "] 행의 mapName 값은 필수입니다.";
                    return false;
                }
                var mapHistoryNo = obj.mapHistoryNo;
                if (isEmpty(mapHistoryNo)) {
                    msg = "[" + idx + "] 행의 mapHistoryNo 값은 필수입니다.";
                    return false;
                }
            }
        }
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }

    var brthdy = "";
    var purchsPurps = "";
    var detailCn = "";
    var organType = "";
    var postNo = "";
    var adresCn = "";
    var adresDetailCn = "";
    var email1 = "";
    var email2 = "";
    var phone1 = "";
    var phone2 = "";
    var phone3 = "";
    var telno1 = "";
    var telno2 = "";
    var telno3 = "";
    var etcAppData = "";

    if (orderGb === "online") {
        brthdy = $('input[name=onBrthdy]').val();
        purchsPurps = $("#onPurchsPurps").val();
        detailCn = $('input[name=onDetailCn]').val();
    } else if (orderGb === "offline") {
        organType = $('input[name=offOrganType]').val();
        postNo = $('input[name=offPostNo]').val();
        adresCn = $('input[name=offAdresCn]').val();
        adresDetailCn = $('input[name=offAdresDetailCn]').val();
        email1 = $('input[name=offEmail1]').val();
        email2 = $('input[name=offEmail2]').val();
        phone1 = $('input[name=offPhone1]').val();
        phone2 = $('input[name=offPhone2]').val();
        phone3 = $('input[name=offPhone3]').val();
        telno1 = $('input[name=offTelno1]').val();
        telno2 = $('input[name=offTelno2]').val();
        telno3 = $('input[name=offTelno3]').val();
        etcAppData = $('input[name=offEtcAppData]').val();
        purchsPurps = $("#onPurchsPurps").val();
        detailCn = $('input[name=offDetailCn]').val();
    }

    var lyr_dtl = "";
    var landmark = "";
    var file_cd = "";
    var product_year = "";
    var domn_mn = "";
    if (data.length === 1 && data[0].orderTp === "11" || data[0].orderTp === "12" ) {
        var lyrDtlArr = data[0].lyr_dtl;
        $.each(lyrDtlArr, function(i, obj) {
            lyr_dtl += isEmpty(lyr_dtl) ? obj : "@" + obj;
        });
        var landMarkArr = data[0].landmark;
        $.each(landMarkArr, function(i, obj) {
            landmark += isEmpty(landmark) ? obj : "@" + obj;
        });
        file_cd = data[0].file_cd;
        product_year = data[0].product_year;
        domn_mn = data[0].domn_mn;
    }
    
    loading(true);

    $.ajax({
        url: "/pd/shbtManage/shbtInsertNRM.do",
        data: { orderGb: orderGb
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , organType: organType           // 기관명
                , postNo: postNo                 // 우편번호
                , adresCn: adresCn               // 주소
                , adresDetailCn: adresDetailCn   // 상세주소
                , email1: email1                 // 이메일
                , email2: email2                 // 이메일
                , phone1: phone1                 // 휴대전화
                , phone2: phone2                 // 휴대전화
                , phone3: phone3                 // 휴대전화
                , telno1: telno1                 // 일반전화
                , telno2: telno2                 // 일반전화
                , telno3: telno3                 // 일반전화
                , etcAppData: etcAppData         // 기타신청자료
                , lyr_dtl: lyr_dtl
                , landmark: landmark
                , file_cd: file_cd
                , product_year: product_year
                , domn_mn: domn_mn
                , data: data },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    if (orderDownList == null) {        // 지연업무가 혼합되있을 경우
                        if (custYn === "Y") {
                            // step4. 신청 내역 확인
                            customMap.goStep4();
                        }

                        fnRequestComplete(mapType, orderGb, custYn);     // 신청내역으로 이동
                    } else {
                        fnFileDownload(orderDownList, unityOrderNo);
                    }
                } else {
                    alertMsg("수치지도 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("수치지도 신청에 실패하였습니다.");
            }
        },
        error: function(result) {
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 2. 항공사진 (지연)
**/
function fnDownloadTritVidoAir(mapType, data, airDownYn) {
    var msg = "";
    var ids = "";
    var airTy = "";
    var outpt_ty = "";
    var min_x = "";
    var min_y = "";
    var max_x = "";
    var max_y = "";
    var stdrmin_x = "";
    var stdrmin_y = "";
    var stdrmax_x = "";
    var stdrmax_y = "";
    var mid_x = "";
    var mid_y = "";
    var pos_desc = "";
    var expans_value = "";
    $.each(data, function(idx, obj) {
        var objId = obj.ids;
        if (isEmpty(objId)) {
            msg = "[" + idx + "] 행의 objId 값은 필수입니다.";
            return false;
        }
        ids += isEmpty(ids) ? objId : "," + objId;

        airTy = obj.airTy;
        if (!isEmpty(airTy)) {
            if (airTy === "1") {            // 확대출력
                outpt_ty = obj.outpt_ty;
                min_x = obj.min_x;
                min_y = obj.min_y;
                max_x = obj.max_x;
                max_y = obj.max_y;
                stdrmin_x = obj.stdrmin_x;
                stdrmin_y = obj.stdrmin_y;
                stdrmax_x = obj.stdrmax_x;
                stdrmax_y = obj.stdrmax_y;
                mid_x = obj.mid_x;
                mid_y = obj.mid_y;
                pos_desc = obj.pos_desc;
                expans_value = obj.expans_value;
            } else if (airTy === "2") {     // 밀착출력
                outpt_ty = obj.outpt_ty;
            }
        }
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }

    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();
    var basis = $('input[name=onBasis]').val();
	loading(true);
    console.log("★ 항공사진 다운로드 URL : /pd/shbtManage/shbtInsertTritVidoAir.do, params : airCartParam=" + ids);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertTritVidoAir.do",
        data : { airCartParam: ids
                , airDownYn: airDownYn
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , basis: basis                   // 상세용도
                , airTy: airTy
                , outptTy: outpt_ty
                , xmin: min_x
                , ymin: min_y
                , xmax: max_x
                , ymax: max_y
                , stdrXmin: stdrmin_x
                , stdrYmin: stdrmin_y
                , stdrXmax: stdrmax_x
                , stdrYmax: stdrmax_y
                , xmid: mid_x
                , ymid: mid_y
                , posDesc: pos_desc
                , expansValue: expans_value
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        success: function(result) {
        	loading(false);
            if (result.resultCode === "1") {
                fnRequestComplete(mapType,'online');     // 신청내역으로 이동
            } else {
                alertMsg("항공사진 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 3. 정사영상
**/
function fnDownloadTritVidoOrt(mapType,orderGb, data) {
    var msg = "";
    var ids = "";
    $.each(data, function(idx, obj) {
        var objId = obj.ids;
        if (isEmpty(objId)) {
            msg = "[" + idx + "] 행의 objId 값은 필수입니다.";
            return false;
        }
        ids += isEmpty(ids) ? objId : "," + objId;
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }

    var brthdy = "";
    var purchsPurps = "";
    var detailCn = "";
    var basis = "";
    var organType = "";
    var postNo = "";
    var adresCn = "";
    var adresDetailCn = "";
    var email1 = "";
    var email2 = "";
    var phone1 = "";
    var phone2 = "";
    var phone3 = "";
    var telno1 = "";
    var telno2 = "";
    var telno3 = "";
    var etcAppData = "";

    if (orderGb === "online") {
        brthdy = $('input[name=onBrthdy]').val();
        purchsPurps = $("#onPurchsPurps").val();
        detailCn = $('input[name=onDetailCn]').val();
        basis = $('input[name=onBasis]').val();
    } else if (orderGb === "offline") {
        organType = $('input[name=offOrganType]').val();
        postNo = $('input[name=offPostNo]').val();
        adresCn = $('input[name=offAdresCn]').val();
        adresDetailCn = $('input[name=offAdresDetailCn]').val();
        email1 = $('input[name=offEmail1]').val();
        email2 = $('input[name=offEmail2]').val();
        phone1 = $('input[name=offPhone1]').val();
        phone2 = $('input[name=offPhone2]').val();
        phone3 = $('input[name=offPhone3]').val();
        telno1 = $('input[name=offTelno1]').val();
        telno2 = $('input[name=offTelno2]').val();
        telno3 = $('input[name=offTelno3]').val();
        etcAppData = $('input[name=offEtcAppData]').val();
        purchsPurps = $("#onPurchsPurps").val();
        detailCn = $('input[name=offDetailCn]').val();
    }
    loading(true);

    console.log("★ 정사영상 다운로드 URL : /pd/shbtManage/shbtInsertTritVidoOrt.do, params : ortCartParam=" + ids);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertTritVidoOrt.do",
        data : { ortCartParam: ids
                , orderGb: orderGb
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , basis: basis                   // 상세용도
                , organType: organType           // 기관명
                , postNo: postNo                 // 우편번호
                , adresCn: adresCn               // 주소
                , adresDetailCn: adresDetailCn   // 상세주소
                , email1: email1                 // 이메일
                , email2: email2                 // 이메일
                , phone1: phone1                 // 휴대전화
                , phone2: phone2                 // 휴대전화
                , phone3: phone3                 // 휴대전화
                , telno1: telno1                 // 일반전화
                , telno2: telno2                 // 일반전화
                , telno3: telno3                 // 일반전화
                , etcAppData: etcAppData         // 기타신청자료
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    var prcCode = result.resultPrcCode;

                    console.log("orderDownList : " + orderDownList + ", unityOrderNo : " + unityOrderNo);
                    if (orderDownList == null) {        // 오프라인 신청인 경우
                        fnRequestComplete(mapType, orderGb);     // 신청내역으로 이동
                    } else {
                        fnFileDownload(orderDownList, unityOrderNo,prcCode);
                    }
                } else {
                    alertMsg("정사영상 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("정사영상 신청에 실패하였습니다.");
            }
        },
        error : function(result){
       		loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 4. 공개DEM
**/
function fnDownloadTritVidoDem(data) {
    var msg = "";
    var downloadType = "";
    var mapNum = "";
    var mapName = "";
    var zoneYy = "";

    $.each(data, function(idx, obj) {
        var type = obj.types;
        var num = obj.nums;
        var name = obj.names;
        var year = obj.years;

        if (isEmpty(type)) {
            msg = "[" + idx + "] 행의 type 값은 필수입니다.";
            return false;
        }
        if(type != 'bound'){
            if (isEmpty(num)) {
                msg = "[" + idx + "] 행의 num 값은 필수입니다.";
                return false;
            }
        }
        if (isEmpty(name)) {
            msg = "[" + idx + "] 행의 name 값은 필수입니다.";
            return false;
        }
        if (isEmpty(year)) {
            msg = "[" + idx + "] 행의 year 값은 필수입니다.";
            return false;
        }
        if (!isEmpty(msg)) {
            alert(msg);
            return false;
        }

        downloadType += isEmpty(downloadType) ? type : "," + type;
        mapNum += num+ ",";
        //mapNum += isEmpty(mapNum) ? num : "," + num;
        mapName += isEmpty(mapName) ? name : "," + name;
        zoneYy += isEmpty(zoneYy) ? year : "," + year;
    });

    mapNum = mapNum.substr(0, mapNum.length-1);
    console.log("downloadType : " + downloadType + ", mapNum : " + mapNum + ", mapName : " + mapName + ", zoneYy : " + zoneYy);

    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();
    var basis = $('input[name=onBasis]').val();

    console.log("★ 공개DEM 다운로드 URL : /pd/shbtManage/shbtInsertTritVidoDem.do");
    loading(true);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertTritVidoDem.do",
        data : { downloadType: downloadType
                , mapNum: mapNum
                , mapName: mapName
                , zoneYy: zoneYy
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , basis: basis                   // 상세용도
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    if (orderDownList != null) {
                        fnFileDownload(orderDownList, unityOrderNo);
                    } else {
                        alertMsg("공개DEM 신청에 실패하였습니다.");
                    }
                } else {
                    alertMsg("공개DEM 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("공개DEM 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 5. 측량기준점 - 삼각점, 수준점, 통합기준점만 선택가능
**/
function fnDownloadNationCtrlpnt(data) {
    var msg = "";
    var ufids = "";
    var histSns = "";
    $.each(data, function(idx, obj) {
        var ufid = obj.ufids;
        var histSn = obj.histSn;
        if (isEmpty(ufid)) {
            msg = "[" + idx + "] 행의 ufid 값은 필수입니다.";
            return false;
        }
        ufids += isEmpty(ufids) ? ufid : "," + ufid;
        histSns += isEmpty(histSns) ? histSn : "," + histSn;
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }
    
    if ($('main.map.ncp').length && typeof simpleNcp !== 'undefined') {
        simpleNcp.goStep4();
    }
    	
    

    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();
    var srvyArea = $('input[name=onSrvyArea]').val();
    var srvyPlanOrgan = $('input[name=onSrvyPlanOrgan]').val();
    var srvyWorkOrgan = $('input[name=onSrvyWorkOrgan]').val();
    var regNo = $('input[name=onRegNo]').val();
    var regGov = $('input[name=onRegGov]').val();

    console.log("★ 측량기준점(국가기준점) 다운로드 URL : /pd/shbtManage/shbtInsertNationCtrlpnt.do, params : ufid=" + ufids);
    loading(true);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertNationCtrlpnt.do",
        data : { ufid: ufids
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , srvyArea: srvyArea             // 측량지역 및 장소
                , srvyPlanOrgan: srvyPlanOrgan   // 측량계획기관
                , srvyWorkOrgan: srvyWorkOrgan   // 측량작업기관
                , regNo: regNo                   // 사업자등록번호
                , regGov: regGov                 // 등록관청
                , histSn: histSns                // 이력번호
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            if (result != null) {
                if (result.resultCode === "1") {
                    var stKndNmArr = result.allDataMap.stKndNmArr;
                    var ctrlpntArr = result.allDataMap.ctrlpntArr;
                    var unityOrderNo = result.allDataMap.unityOrderNo;

                    if (!isEmpty(stKndNmArr) && !isEmpty(ctrlpntArr) && !isEmpty(unityOrderNo)) {
                        // 총괄표 출력 or 성과표 출력 선택화면
                        fnPrintRequestComplete(stKndNmArr, ctrlpntArr, unityOrderNo, histSns);
                    } else {
                        alertMsg("국가기준점 신청에 실패하였습니다.");
                    }
                } else {
                    alertMsg("국가기준점 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("국가기준점 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 6. 온맵
**/
function fnDownloadOnMap(mapType, data) {
    var msg = "";
    var i = 0;
    $.each(data, function(idx, obj) {
        var type = obj.type;
        var scale = obj.scale;
        var num = obj.num;
        var name = obj.name;
        var year = obj.year;
        var blindness = obj.blindness;
        var minx = (obj.minx = undefined ? '' : obj.minx);
        var miny = (obj.miny = undefined ? '' : obj.miny);
        var maxx = (obj.maxx = undefined ? '' : obj.maxx);
        var maxy = (obj.maxy = undefined ? '' : obj.maxy);
        var minxLst = '';
        var minyLst = '';
        var maxxLst = '';
        var maxyLst = '';
        
        
        
        var min = {x:'', y:''};
        var max = {x:'', y:''};
        
        if($(this).attr('minx') && $(this).attr('minx') != null)
            min = mapQuery.transform('EPSG:5179', 'EPSG:5186', $(this).attr('minx'), $(this).attr('miny'));
        else
            min = {x:$(this).attr('minx'), y:$(this).attr('miny')};
        if($(this).attr('maxx') && $(this).attr('maxx') != null)
            max = mapQuery.transform('EPSG:5179', 'EPSG:5186', $(this).attr('maxx'), $(this).attr('maxy'));
        else
            min = {x:$(this).attr('maxx'), y:$(this).attr('maxy')};
        minxLst += min.x;
        minyLst += min.y;
        maxxLst += max.x;
        maxyLst += max.y;
        
        
        minx = minxLst;
        miny = minyLst;
        maxx = maxxLst;
        maxy = maxyLst;
       
        console.log(minx);
        console.log(miny);
        console.log(maxx);
        console.log(maxy);
       
        
        data[i].minx = minx;
        data[i].miny = miny;
        data[i].maxx = maxx;
        data[i].maxy = maxy;
        
        
        console.log("★★★★★");
        console.log(data[i]+"  =  "+i);
        console.log("★★★★★");
        
        i++;

        if (isEmpty(type)) {
            msg = "[" + idx + "] 행의 type 값은 필수입니다.";
            return false;
        }
        if (isEmpty(scale)) {
            msg = "[" + idx + "] 행의 scale 값은 필수입니다.";
            return false;
        }

        if (type === "User") {      // 사용자지정
            if (isEmpty(minx)) {
                msg = "[" + idx + "] 행의 minx 값은 필수입니다.";
                return false;
            }
            if (isEmpty(miny)) {
                msg = "[" + idx + "] 행의 miny 값은 필수입니다.";
                return false;
            }
            if (isEmpty(maxx)) {
                msg = "[" + idx + "] 행의 maxx 값은 필수입니다.";
                return false;
            }
            if (isEmpty(maxy)) {
                msg = "[" + idx + "] 행의 maxy 값은 필수입니다.";
                return false;
            }
        } else {
            if (isEmpty(num)) {
                msg = "[" + idx + "] 행의 num 값은 필수입니다.";
                return false;
            }
            if (isEmpty(name)) {
                msg = "[" + idx + "] 행의 name 값은 필수입니다.";
                return false;
            }
            if (isEmpty(year)) {
                msg = "[" + idx + "] 행의 year 값은 필수입니다.";
                return false;
            }
        }
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }

    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();

    console.log("★ 온맵 다운로드 URL : /pd/shbtManage/shbtInsertOnMap.do");
    loading(true);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertOnMap.do",
        data : { data: data
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    if (orderDownList == null) {        // 지연업무가 혼합되있을 경우
                        fnRequestComplete(mapType,'online');     // 신청내역으로 이동
                    } else {
                        fnFileDownload(orderDownList, unityOrderNo);
                    }
                } else {
                    alertMsg("온맵 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("온맵 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 7. 구지도(종이지도)
**/
function fnDownloadOldMap(data) { 
	console.log("data : " + data);
    var msg = "";
    var mapCode = "";
    var blindness = "";
    var oldTy = data[0].oldTy;
    $.each(data, function(idx, obj) {
        var code = obj.codes;
        if (isEmpty(code)) {
            msg = "[" + idx + "] 행의 code 값은 필수입니다.";
            return false;
        }
        mapCode += isEmpty(mapCode) ? code : "," + code;
        
        var blindness1 = obj.blindness;
        if (isEmpty(code)) {
            msg = "[" + idx + "] 행의 code 값은 필수입니다.";
            return false;
        }
        blindness += isEmpty(blindness) ? blindness1 : "," + blindness1;
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }
    if (oldTy == 1) {
    	simpleOldmap.goStep4();
    }

    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();

    console.log("★ 구지도 다운로드 URL : /pd/shbtManage/shbtInsertOldMap.do, params : mapCode=" + mapCode);
    loading(true);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertOldMap.do",
        data : { mapCode: mapCode
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , blindness: blindness           // 색각
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            console.log(result);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    if (orderDownList != null) {
                        fnFileDownload(orderDownList, unityOrderNo);
                    } else {
                        alertMsg("구지도 신청에 실패하였습니다.");
                    }
                } else {
                    alertMsg("구지도 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("구지도 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 8. 국토통계지도
 */
function fnDownloadTritStats(data) {
    var msg = "";
    var locgovSe = "";
    var locgovNm = "";
    var dataId = "";
    var dataNm = "";
    var year = "";
    if(data[0].zip != ''){
    	var zip = data[0].zip;
    }
    $.each(data, function(idx, obj) {
        locgovSe += isEmpty(locgovSe) ? obj.locgovSe : "," + obj.locgovSe;
        locgovNm += isEmpty(locgovNm) ? obj.locgovNm : "," + obj.locgovNm;
		
        if (isEmpty(obj.dataId)) {
            msg = "[" + idx + "] 행의 dataId 값은 필수입니다.";
            return false;
        }
        dataId += isEmpty(dataId) ? obj.dataId : "," + obj.dataId;

        if (isEmpty(obj.dataNm)) {
            msg = "[" + idx + "] 행의 dataNm 값은 필수입니다.";
            return false;
        }
        dataNm += isEmpty(dataNm) ? obj.dataNm : "," + obj.dataNm;

        if (isEmpty(obj.year)) {
            msg = "[" + idx + "] 행의 year 값은 필수입니다.";
            return false;
        }
        year += isEmpty(year) ? obj.year : "," + obj.year;
        
        if (isEmpty(obj.locgovNm)) {
            msg = "[" + idx + "] 행의 locgovNm 값은 필수입니다.";
            return false;
        }
        
        //경상북도 군위군이 대구광역시에 편입되면서 코드값이 변경되었으므로 데이터 조회를 위해 코드값 변경
//		if(dataId.substr(3,3) == '001' && locgovSe == '27720' && year < '202307'){
//			locgovSe = '47720'
//		}
//		if(dataId.substr(3,3) == '002' && locgovSe == '27720' && year < '202401'){
//			locgovSe = '47720'
//		}
//		if((dataId.substr(3,3) == '004' || dataId.substr(3,3) == '005') && year < '202301' && locgovSe == '27720'){
//			locgovSe = '47720'
//		}
        
        if ($('input[name="instt"]:checked').val()==="public") {
        	if (isEmpty($('input[name=onOrgName]').val())) {
        		msg = "소속기관명을 작성해주세요.";
                return false;
        	}
        	
        	if (isEmpty($('input[name=onDepName]').val())) {
        		msg = "부서명을 작성해주세요.";
                return false;
        	}
        }
        
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }

    var instt = $('input[name="instt"]:checked').val();
    var brthdy = $('input[name=onBrthdy]').val();
	var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();
    
    // 국토통계지도 국토모니터링의 경우 재할당
    if (data[0] && data[0].dType === '006') {
        purchsPurps = $('#onPurchsTitle').val();
        detailCn    = $('#onPurchsPurps').val();
    }    
    
    var orgName = $('input[name=onOrgName]').val();
    var depName = $('input[name=onDepName]').val();
    
    // private 민간 또는 개인일때  public 공공기관일때
    if(instt==="private"){
    	orgName = '-';
    	depName = '-';
    }
    console.log("★ 국토통계지도 다운로드 URL : /pd/shbtManage/shbtInsertTritStats.do");
    loading(true);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertTritStats.do",
        data : { instt: instt, //기관 유형 
        		locgovSe: locgovSe
                , locgovNm: locgovNm
                , dataId: dataId
                , dataNm: dataNm
                , year: year
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , orgName: orgName				// 기관명
                , depName: depName
                , detailCn: detailCn             // 상세내용
                , flag: zip
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            console.log(result);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    if (orderDownList != null) {
                        fnFileDownload(orderDownList, unityOrderNo);
                    } else {
                        alertMsg("국토통계지도 신청에 실패하였습니다.");
                    }
                } else {
                    alertMsg("국토통계지도 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("국토통계지도 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

function fnDownloadShp(mapType, orderGb, obj) {
    var msg = "";
    var locgovSe = "";
    var locgovNm = "";
    var dataId = "";
    var dataNm = "";
    var year = "";

    var instt = $('input[name="instt"]:checked').val();
    var brthdy = $('input[name=onBrthdy]').val();
	var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();
    var orgName = $('input[name=onOrgName]').val();
    var depName = $('input[name=onDepName]').val();
    
    // private 민간 또는 개인일때  public 공공기관일때
    if(instt==="private"){
    	orgName = '-';
    	depName = '-';
    }
    
    console.log("★ 국토통계지도 다운로드 URL : /pd/shbtManage/shbtInsertTritStats.do");
    $.ajax({
        url : "/pd/shbtManage/shbtInsertTritStats.do",
        data : { instt: instt, //기관 유형 
        		locgovSe: obj.locgovSe
                , locgovNm: locgovNm
                , dataId: obj.dataId
                , dataNm: obj.dataNm
                , year: year
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , orgName: orgName				// 기관명
                , depName: depName
                , detailCn: detailCn             // 상세내용
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
            console.log(result);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    if (orderDownList != null) {
                    	if(obj.val != ''){
                    		var datakey = obj.val;
                        	if(document.URL.indexOf('https') == 0){
                        		nlspAddr = nlspAddr.replaceAll('http://', 'https://');
                        	}
                    		location.href = "https://stat.ngii.go.kr/mn/nlipStatsDown.do?value=" + datakey;
//                    		location.href = "http://localmap.ngii.go.kr:8094/mn/nlipStatsDown.do?value=" + datakey;
                    		fnCloseModal();
                    	}
                    } else {
                        alertMsg("국토통계지도 신청에 실패하였습니다.");
                    }
                } else {
                    alertMsg("국토통계지도 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("국토통계지도 신청에 실패하였습니다.");
            }
        },
        error : function(result){
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

function fnDownloadNsbm(mapType, orderGb, obj) {
    var instt = $('input[name="instt"]:checked').val();
	var brthdy    = $('input[name=onBrthdy]').val(); // 생년월일
    var fileSave  = obj.val; // 다운로드 파일 키값
    var useCd     = $('#onPurchsTitle').val(); // 사용목적 코드
    var useDetail = $('#onPurchsPurps').val(); // 사용목적 상세내용
    var orgName = $('input[name=onOrgName]').val(); // 기관명
    var depName = $('input[name=onDepName]').val(); // 부서명
    var datakey = obj.val;
    // private 민간 또는 개인일때  public 공공기관일때
    if(instt==="private"){
    	orgName = '-';
    	depName = '-';
    }
    
    // 이력 저장
    var fileFlag = statsFileHist(brthdy, fileSave, useCd, useDetail, true, orgName, depName);

    // 다운로드 처리
    if (fileFlag) {
    	location.href = "https://stat.ngii.go.kr/mn/nlipStatsDown.do?value=" + datakey;
//        location.href = "http://localmap.ngii.go.kr:8094/mn/nlipStatsDown.do?value=" + fileSave;
    } else {
        statsFileHist(brthdy, fileSave, useCd, useDetail, false);
    }
}



/**
 * 9. 패키지공간정보
 */
function fnDownloadPackage(data) {
    var msg = "";
    var categoryPck = "";
    var sidoCode = "";
    var sigunguCodePck = "";
    var sidoNm = "";
    var sigunguNmPck = "";
    $.each(data, function(idx, obj) {
        categoryPck += isEmpty(categoryPck) ? obj.categoryPck : "," + obj.categoryPck;
        if (isEmpty(obj.categoryPck)) {
            msg = "[" + idx + "] 행의 categoryPck 값은 필수입니다.";
            return false;
        }
        sidoCode += isEmpty(sidoCode) ? obj.sidoCode : "," + obj.sidoCode;
        if (isEmpty(obj.sidoCode)) {
            msg = "[" + idx + "] 행의 sidoCode 값은 필수입니다.";
            return false;
        }
        sigunguCodePck += isEmpty(sigunguCodePck) ? obj.sigunguCodePck : "," + obj.sigunguCodePck;
        if (isEmpty(obj.sigunguCodePck)) {
            msg = "[" + idx + "] 행의 sigunguCodePck 값은 필수입니다.";
            return false;
        }
        sidoNm += isEmpty(sidoNm) ? obj.sidoNm : "," + obj.sidoNm;
        if (isEmpty(obj.sidoNm)) {
            msg = "[" + idx + "] 행의 sidoNm 값은 필수입니다.";
            return false;
        }
        sigunguNmPck += isEmpty(sigunguNmPck) ? obj.sigunguNmPck : "," + obj.sigunguNmPck;
        if (isEmpty(obj.sigunguNmPck)) {
            msg = "[" + idx + "] 행의 sigunguNmPck 값은 필수입니다.";
            return false;
        }
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }
    loading(true);

    var brthdy = $('input[name=onBrthdy]').val();
	var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();

    console.log("★ 패키지공간정보 다운로드 URL : /ms/pcKage/orderPckageResultJson.do");
    $.ajax({
        url : "/ms/pcKage/orderPckageResultJson.do",
        data : { categoryPck: categoryPck
                , sidoCode: sidoCode
                , sigunguCodePck: sigunguCodePck
                , sidoNm: sidoNm
                , sigunguNmPck: sigunguNmPck
                , brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 240000,
        success: function(result) {
        	loading(false);
            console.log(result);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;

                    var prcCode = result.allDataMap.resultPrcCode;
                    console.log("orderDownList : " + orderDownList);
                    console.log("unityOrderNo : " + unityOrderNo);
                    if (orderDownList != null) {
                        fnFileDownload(orderDownList, unityOrderNo,prcCode );
                    } else {
                        alertMsg("패키지공간정보 신청에 실패하였습니다.");
                    }
                } else {
                    alertMsg("패키지공간정보 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("패키지공간정보 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

/**
 * 10. 검색제한 항공사진 (지연 데이터)
 */
function fnDownloadRstctAirPrint(mapType, data) {
	
	var msg = "";
	var adresCn = "";
	var issuReqstAdres = "";
	var beginPotogrfYear = "";
	var endPotogrfYear = "";
	var mbtlnumCn = "";
	var requstEtcMatter = "";
	var dist = "";

	$.each(data, function(idx, obj) {
		adresCn += isEmpty(adresCn) ? obj.adresCn : "," + obj.adresCn;
        if (isEmpty(obj.adresCn)) {
            msg = "[" + idx + "] 행의 adresCn 값은 필수입니다.";
            return false;
        }
        issuReqstAdres += isEmpty(issuReqstAdres) ? obj.issuReqstAdres : "," + obj.issuReqstAdres;
        if (isEmpty(obj.issuReqstAdres)) {
            msg = "[" + idx + "] 행의 issuReqstAdres 값은 필수입니다.";
            return false;
        }
        beginPotogrfYear += isEmpty(beginPotogrfYear) ? obj.beginPotogrfYear : "," + obj.beginPotogrfYear;
        if (isEmpty(obj.beginPotogrfYear)) {
            msg = "[" + idx + "] 행의 beginPotogrfYear 값은 필수입니다.";
            return false;
        }
        endPotogrfYear += isEmpty(endPotogrfYear) ? obj.endPotogrfYear : "," + obj.endPotogrfYear;
        if (isEmpty(obj.endPotogrfYear)) {
            msg = "[" + idx + "] 행의 endPotogrfYear 값은 필수입니다.";
            return false;
        }
        mbtlnumCn += isEmpty(mbtlnumCn) ? obj.mbtlnumCn : "," + obj.mbtlnumCn;
        if (isEmpty(obj.mbtlnumCn)) {
            msg = "[" + idx + "] 행의 mbtlnumCn 값은 필수입니다.";
            return false;
        }
        dist += isEmpty(dist) ? obj.dist : "," + obj.dist;
    });
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }
    
    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $("#onPurchsPurps").val();
    var detailCn = $('input[name=onDetailCn]').val();
    
    console.log("★ 검색제한 항공사진 다운로드 URL : /ms/resAir/rstctAirPrintAppSubmit.do");
	loading(true);
	
    $("#rstctAirPrintAppForm").ajaxForm({
    	url : "/ms/resAir/rstctAirPrintAppSubmit.do",
    	dataType : "json",
    	data : {
    		//adresCn: adresCn   //폼 데이터(안넘겨줘도 된다.)
            //, issuReqstAdres: issuReqstAdres   //폼 데이터(안넘겨줘도 된다.)
            //, beginPotogrfYear: beginPotogrfYear   //폼 데이터(안넘겨줘도 된다.)
            //, endPotogrfYear: endPotogrfYear   //폼 데이터(안넘겨줘도 된다.)
            //, mbtlnumCn: mbtlnumCn   //폼 데이터(안넘겨줘도 된다.)
            //, requstEtcMatter: requstEtcMatter   //폼 데이터(안넘겨줘도 된다.)
    		dist : dist
            , brthdy : brthdy				 // 생년월일
            , purchsPurps : purchsPurps  // 사용목적
            , detailCn : detailCn       //기타(상세 사용목적)
    	},
    	type : "post",
    	contentType : false,
        processData : false,
        cache : false,
        //enctype: "multipart/form-data"
        mimeType:"multipart/form-data",
        success : function(result){
        	if (result.resultCode === "1") {
        		loading(false);
                fnRequestComplete(mapType,'online','mainPage');     // 신청내역으로 이동
            } else {
                alertMsg("항공사진 신청에 실패하였습니다.");
            }
        }
        
    }).submit();
	//ajax 끝,
	
	
}

/**
 * 공공측량 다운로드
 * @param data
 * @returns
 */
function fnDownloadSurveying(mapType, data) {
    var msg = "";
    
    if (!isEmpty(msg)) {
        alert(msg);
        return false;
    }

    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $('#onPurchsPurps').val();
    var detailCn = $('input[name=onDetailCn]').val();

    console.log("★ 공공측량 다운로드 URL : /pd/shbtManage/shbtInsertSurveying.do");
    loading(true);
    $.ajax({
        url : "/pd/shbtManage/shbtInsertSurveying.do",
        data : { brthdy: brthdy            // 생년월일
               , purchsPurps: purchsPurps  // 사용목적
               , detailCn: detailCn        // 상세내용
               , data : data			   // 선택한항목
               , totalCnt : data.length	   // 신청개수
        },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
        	loading(false);
            if (result != null) {
                if (result.resultCode === "1") {
                	//공공측량은 지연데이터
                	fnRequestComplete(mapType,'online');  //신청내역으로 이동
                } else {
                    alertMsg("공공측량 다운로드에 실패하였습니다.");
                }
            } else {
                alertMsg("공공측량 신청에 실패하였습니다.");
            }
        },
        error : function(result){
        	loading(false);
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}


/**
 * 역사지도 다운로드
 * @param data
 * @returns
 */
function fnDownloadHistory(mapType, data) {
	var msg = "";
	
	if (!isEmpty(msg)) {
		alert(msg);
		return false;
	}
	
    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $('#onPurchsPurps').val();
    var detailCn = $('input[name=onDetailCn]').val();
    loading(true);
	
	console.log("★ 역사지도 다운로드 URL : /pd/history/historyMapFileDownload.do");
	$.ajax({
		url : "/pd/history/historyMapFileDownload.do",
		data : { brthdy: brthdy           		// 생년월일
			, purchsPurps: purchsPurps	// 사용목적
			, detailCn: detailCn        		// 상세내용
			, page : data[0].page	        		// 파일명
			, orderCnt : data[0].orderCnt      // 수량
			, mapType : data[0].mapType		// 지도종류
		},
		
		type: 'POST',
		contentType: "application/x-www-form-urlencoded; charset=UTF-8",
		dataType: 'json',
		enctype: "UTF-8",
		timeout: 180000,
		success: function(result) {
			loading(false);
			if (result != null) {
				$('body').removeClass('popupOn');
				fnHistoryFileDown(data[0].mapType, data[0].page);
				if ( data[0].page == "All" ) {
					$( "#modalPopup" ).hide();
//					alertMsg("역사지도 다운로드에 성공하였습니다.");
				} else {
					loadAjaxHtml(data[0]._url, data[0].title, data[0].width, data[0].height, data[0].clsName, false, null);
					
				}
			} else {
				alertMsg("역사지도 신청에 실패하였습니다.");
			}
		},
		error : function(result){
			loading(false);
			alertMsg("서버 에러가 발생했습니다.");
		}
	});
}

function fnDownloadPoiExcel(data){
var msg = "";
	
	if (!isEmpty(msg)) {
		alert(msg);
		return false;
	}
	
    var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $('#onPurchsPurps').val();
    var detailCn = $('input[name=onDetailCn]').val();
	
    $( "#modalPopup" ).hide();
    location.href=data[0]._url;
}

function fnDownPoiSample(data){
	var brthdy = $('input[name=onBrthdy]').val();
    var purchsPurps = $('#onPurchsPurps').val();
    var detailCn = $('input[name=onDetailCn]').val();
    loading(true);
    
	$.ajax({
		url : "/mi/dwldSvc/insertHistPoiSampleDownload.do",
		data : { brthdy: brthdy           		// 생년월일
			, purchsPurps: purchsPurps	// 사용목적
			, detailCn: detailCn        		// 상세내용
			, fileName : data[0].mapFileIdArr	        		// 파일명
			, orderCnt : data[0].orderCnt      // 수량
		},
		
		type: 'POST',
		contentType: "application/x-www-form-urlencoded; charset=UTF-8",
		dataType: 'json',
		enctype: "UTF-8",
		timeout: 180000,
		success: function(result) {
			loading(false);
			if (result != null) {
				$('body').removeClass('popupOn');
//				fnHistoryFileDown(data[0].mapType, data[0].page);
//				if ( data[0].page == "All" ) {
					$( "#modalPopup" ).hide();
//					alertMsg("역사지도 다운로드에 성공하였습니다.");
//				} else {
//					loadAjaxHtml(data[0]._url, data[0].title, data[0].width, data[0].height, data[0].clsName, false, null);
//						
				 	var form = document.dwldForm;
				 	form.action="/mi/dwldSvc/dwldPoi.do";
				 	form.submit();
//				}
			} else {
				alertMsg("역사지도 신청에 실패하였습니다.");
			}
		},
		error : function(result){
			loading(false);
			alertMsg("서버 에러가 발생했습니다.");
		}
	});
}

//역사지도 다운로드
function fnHistoryFileDown(mapType, page) {
    $("#page").val(page);
    $("#mapType").val(mapType);
	var form = document.downForm;
	form.action	= "/pd/history/historyMapDown.do";
	form.target	= "submitFrame";
	form.submit();
}


//항공사진 다운로드
function fn_air_download(pUrl, pHtml) {
    var form = document.sAirDownForm;
    form.innerHTML = pHtml;
    form.action = pUrl;
    form.method = "post";
    form.target = "_self";
    form.submit();
}

/**
 * 정밀도로지도 다운로드
 */
function downloadMapDataHdmap(mapKind, orderNm, ids, rdids, lyrs, years) {
	
    var btn = "다운로드";
    var mapType = "11";
    var orderGb;
    var isCloseBtn = false;
    
    // mapKind 0:점군데이터, 1:사진데이터, 2:벡터데이터
    if(mapKind == 2){
    	orderGb = 'online'
    }else if(mapKind == 0){
    	orderGb = 'online';
    	//본인인증 팝업창 호출 (별도의 성과신청 팝업창)
    	pointCloudDwnPopup();
    	return;
    	
    }else{
    	orderGb = 'offline'
    }
    
    $.ajax({
		type: "POST",
		url: "/mn/loginCheck.do",
		dataType : "json",
		success: function(result) {
		    console.log("isLogin : " + result.isLogin);
			if (result.isLogin === false) {     // 로그인 여부 확인
				fnLogin();
			} else {

                $.ajax({
                    type: 'POST',
                    url: "/pd/shbtManage/dowloadRequestForm.do",
                    data: {mapType: mapType, orderGb: orderGb},
                    dataType : 'html',
                    success: function(result){

                        setModalPopup({
                            "title": btn,
                            "body": result,
                            "isCloseBtn": isCloseBtn,
                            "class": "mapApplication " + orderGb, "height": orderGb === 'online' ? '490' : '884',
                            "buttons": {
                                "취소": {
                                    "func": function () {
                                        console.log("isCloseBtn : " + isCloseBtn);
                                        fnCloseModal();
                                    },
                                    "title": "취소",
                                    "class": ""
                                },
                                "다운로드": {
                                    "func": function () {
                                        console.log(ids);
                                        if (checkValidation(mapType, orderGb, ids)) {
                                            switch (mapType) {
                                                case "11":   // 11. 정밀도로지도
                                                    fnDownloadHdmap(mapType, mapKind, orderGb, orderNm, ids, rdids, lyrs, years);
                                                    break;
                                            }
                                        }
                                    },
                                    "title": btn,
                                    "class": "",
                                    "addTag": "strong"
                                }
                            }
                        });

                    },
                    error: function(result) {
                        alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
                    }
                });

            }
	  	},
		error : function(result){
			alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
		}
	});
}

/**
 * 11. 정밀도로지도
 */
function fnDownloadHdmap(mapType, mapKind, orderGb, orderNm, ids, rdids, lyrs, years){
	console.log("정밀도로지도 데이터타입 : "+mapKind);
	
	var params = GetParams();	// 전체 파라미터 가져옴
                
    params += '&orderNm=';
	if(orderNm && orderNm != null){
    	params += orderNm;
    }
	
	params += '&mapType=';
	if(mapType != null){
    	params += mapType;
    }
	
	params += '&orderGb=';
	if(orderGb != null){
    	params += orderGb;
    }
	
	params += '&mapKind=';
	if(mapKind != null){
    	params += mapKind;
    }

    params += '&ids=';
	if(ids && ids != null){
    	params += ids;
    }
	
    params += '&rdids=';
	if(rdids && rdids != null){
    	params += rdids;
    }
	
    params += '&lyrs=';
	if(lyrs && lyrs != null){
    	params += lyrs;
    }

    params += '&years=';
    if(years && years != null){
    	params += years;
    }
	
    if (orderGb === "online") {
        brthdy = $('input[name=onBrthdy]').val();
		purchsPurps = $("#onPurchsPurps").val();
        detailCn = $('input[name=onDetailCn]').val();
        
        params += '&brthdy=';
		if(brthdy != null){
	    	params += brthdy;
	    }
        params += '&purchsPurps=';
		if(purchsPurps != null){
	    	params += purchsPurps;
	    }
        params += '&detailCn=';
		if(detailCn != null){
	    	params += detailCn;
	    }
    } else if (orderGb === "offline") {
        organType = $('input[name=offOrganType]').val();
        postNo = $('input[name=offPostNo]').val();
        adresCn = $('input[name=offAdresCn]').val();
        adresDetailCn = $('input[name=offAdresDetailCn]').val();
        email1 = $('input[name=offEmail1]').val();
        email2 = $('input[name=offEmail2]').val();
        phone1 = $('input[name=offPhone1]').val();
        phone2 = $('input[name=offPhone2]').val();
        phone3 = $('input[name=offPhone3]').val();
        telno1 = $('input[name=offTelno1]').val();
        telno2 = $('input[name=offTelno2]').val();
        telno3 = $('input[name=offTelno3]').val();
        etcAppData = $('input[name=offEtcAppData]').val();
        purchsPurps = $("#onPurchsPurps").val();
        detailCn = $('input[name=offDetailCn]').val();
        
        params += '&purchsPurps=';
		if(purchsPurps != null){
	    	params += purchsPurps;
	    }
        params += '&detailCn=';
		if(detailCn != null){
	    	params += detailCn;
	    }
    }
    
    console.log("★ 정밀도로지도 다운로드 URL : /pd/shbtManage/shbtInsertHdmap.do");
    $.ajax({
        url : "/pd/shbtManage/shbtInsertHdmap.do",
        data : params,
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
            console.log(result);
            if (result != null) {
                if (result.resultCode === "1") {
                    var orderDownList = result.allDataMap.orderDownList;
                    var unityOrderNo = result.allDataMap.unityOrderNo;
                    var reqId = result.allDataMap.hdmapOrder;
                    console.log("orderDownList : " + orderDownList + ", unityOrderNo : " + unityOrderNo + ", reqId : " + reqId);
                    if (orderGb === "offline") {        // 오프라인 신청인 경우
                    	// 첨부파일 업로드
                        $("#fileForm input[name=unityOrderNo]").val(unityOrderNo);
                        var form =  $('#fileForm')[0];
                        var hdmapForm =  new FormData(form);
                        $.ajax({
                           url: '/pd/order/offlineFileGnrlUser.do'
                           , type: "POST"
                           , enctype: 'multipart/form-data'
                           , processData: false
                           , contentType: false
                           , cache: false
                           , data: hdmapForm
                           , success: function (data) {
                             }
                           , error: function (e) {
                             }
                        });
                        
                        fnRequestComplete(mapType, orderGb);     // 신청내역으로 이동
                    } else {
                    	// 온라인 신청 데이터 생성
						$.ajax({
						     type:"POST"
						    ,url: "/hdmap/createVectorDownFile.do"
						    ,data:{reqId: reqId}
						    ,success:function(res){
						        //(조회성공일 때 처리)
						        console.log(res);                    	
						        fnFileDownload(orderDownList, unityOrderNo);
						    }
						    ,beforeSend:function(){
						        //(이미지 보여주기 처리)
						        //$('.wrap-loading').removeClass('display-none');
						        loading();
						    }
						    ,complete:function(){
						        //(이미지 감추기 처리)
						        //$('.wrap-loading').addClass('display-none');
						        loading(false);
						    }
						    ,error:function(e){
						        //조회 실패일 때 처리
						        alertMsg("정밀도로지도 다운로드에 실패하였습니다.");
						    }
						    ,timeout:1000000 //"응답제한시간 ms"
						});
                    }
                } else {
                    alertMsg("정밀도로지도 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("정밀도로지도 신청에 실패하였습니다.");
            }
        },
        error : function(result){
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

//점군데이터 본인인증 팝업창 호출
function pointCloudDwnPopup(){
	loadAjaxHtml('/ms/hdmap/pointCloudOnlineRequestInfo2.do', '점군데이터 온라인 신청절차 안내', '910', '745', '');	
	//loadAjaxHtml('/pd/order/popup/selfCrtfcPopup.do?callPage=pointCloud', '점군데이터 신청', '895', '400', 'pointCloudDownApp noFooter');	
}


// 비로e맵 갱신 내려받기 다운로드 창 호출
function downloadeMapData(mapType, orderGb, data) {
    var btn = "다운로드";
    var mapType = mapType;
    var orderGb = orderGb;
    var data = data;
    var airDownYn = airDownYn;
    var isCloseBtn = false;
    var custYn = "N";

    $.ajax({
		type: "POST",
		url: "/mn/loginCheck.do",
		dataType : "json",
		success: function(result) {
		    console.log("isLogin : " + result.isLogin);
			if (result.isLogin === false) {     // 로그인 여부 확인
				fnLogin();
			} else {
			    if (data.length < 1) {
                    alertMsg("선택된 데이터가 없습니다.");
                    return false;
                }
                $.ajax({
                    type: 'POST',
                    url: "/pd/shbtManage/dowloadRequestForm.do",
                    data: {mapType: mapType, orderGb: orderGb},
                    dataType : 'html',
                    success: function(result){

                        setModalPopup({
                            "title": btn,
                            "body": result,
                            "isCloseBtn": isCloseBtn,
                            "class": "mapApplication " + orderGb, 
                            "height": orderGb === 'online' ? '589' : '884',
                            "height": mapType === '5' ? '589' : '480',		
                            "buttons": {
                                "취소": {
                                    "func": function () {
                                        console.log("isCloseBtn : " + isCloseBtn + ", custYn : "+ custYn);
                                        if (isCloseBtn) {
                                            if (custYn === "Y") {
                                                // step1. 영역설정
                                                customMap.goStep1();
                                            } else if (custYn === "N") {
                                                // step2. 항공사진 선택 및 데이터 초기화
                                                aerial.goStep2();
                                            }
                                        }

                                        fnCloseModal();
                                    },
                                    "title": "취소",
                                    "class": ""
                                },
                                "다운로드": {
                                    "func": function () {
                                        console.log(data);
                                        if (checkValidation(mapType, orderGb, data)) {
                                        	fnDownloadeMap(mapType, orderGb, data, custYn);
                                        	//eMapDownload(data);
                                        }
                                    },
                                    "title": btn,
                                    "class": "",
                                    "addTag": "strong"
                                }
                            }
                        });

                    },
                    error: function(result) {
                        alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
                    }
                });

            }
	  	},
		error : function(result){
			alert('서버오류가 발생하여 데이터를 불러오지 못했습니다.');
		}
	});
}

function fnDownloadeMap(mapType, orderGb, data, custYn) {
    var msg = "";

    var brthdy = "";
    var purchsPurps = "";
    var detailCn = "";
    brthdy = $('input[name=onBrthdy]').val();
    purchsPurps = $("#onPurchsPurps").val();
    detailCn = $('input[name=onDetailCn]').val();
    
    $.ajax({
        url: "/pd/shbtManage/shbtInserteMap.do",
        data: { brthdy: brthdy                 // 생년월일
                , purchsPurps: purchsPurps       // 사용목적
                , detailCn: detailCn             // 상세내용
                , data: data },
        type: 'POST',
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType: 'json',
        enctype: "UTF-8",
        timeout: 180000,
        success: function(result) {
            if (result != null) {
                if (result.resultCode === "1") {
                    eMapDownload();
                } else {
                    alertMsg("수치지도 신청에 실패하였습니다.");
                }
            } else {
                alertMsg("수치지도 신청에 실패하였습니다.");
            }
        },
        error: function(result) {
            alertMsg("서버 에러가 발생했습니다.");
        }
    });
}

