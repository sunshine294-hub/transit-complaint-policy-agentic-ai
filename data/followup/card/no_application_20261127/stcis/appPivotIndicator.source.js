'use strict';

/**************************************************
    app
*/

var app = {};
var objSearchFromDay, objSearchToDay;
var format = 'yyyy-MM-dd';
var searchData = [];
var searchData_addInfo = [];

// 검색요청 파라메터
var tmp_allData = null;

// 공간분석 가시화
var searchMode = {};
var ptnData = null;

var map_mode = -1;

/*
var now = new Date();
var year = now.getYear();
var month = now.getMonth()+1
if((month+"").length()<2){
	month = "0"+month;
}
var day = now.getDate()
if((day+"").length()<2){
	day = "0"+day;
}
*/
// define all when page loads
onload = function () {

	(function (wijmo) {
	    'use strict';
	})(wijmo);
	
	
	
    // define propertyChanged event used to implement binding
    app.propertyChanged = new wijmo.Event();
    app.setProperty = function (name, value) {
 
    	if (app[name] !== value) {
            var oldValue = app[name];
            app[name] = value;
            app.propertyChanged.raise(app, new wijmo.PropertyChangedEventArgs(name, oldValue, value));
        }
    }

    // define ShowTotals options/values
    app.showTotals = [
        { name: 'None', value: wijmo.olap.ShowTotals.None },
        { name: 'Grand totals', value: wijmo.olap.ShowTotals.GrandTotals },
        { name: 'Subtotals', value: wijmo.olap.ShowTotals.Subtotals },
    ];

    // chart types
    app.chartTypes = [
        { name: 'Column', value: wijmo.olap.PivotChartType.Column },
        { name: 'Bar', value: wijmo.olap.PivotChartType.Bar },
        { name: 'Scatter', value: wijmo.olap.PivotChartType.Scatter },
        { name: 'Line', value: wijmo.olap.PivotChartType.Line },
        { name: 'Area', value: wijmo.olap.PivotChartType.Area },
        { name: 'Pie', value: wijmo.olap.PivotChartType.Pie },
    ];

    // 2) create/bind the PivotPanel, PivotGrid, and PivotChart controls
    app.panel = new wijmo.olap.PivotPanel('#pivotPanel');
    var ng = app.panel.engine;
    app.propertyChanged.addHandler(function (s, e) {
        switch (e.propertyName) {
            case 'data':
                ng.itemsSource = e.newValue;
                break;
            case 'showRowTotals':
                ng.showRowTotals = e.newValue;
                break;
            case 'showColTotals':
                ng.showColumnTotals = e.newValue;
                break;
            case 'showZeros':
                ng.showZeros = e.newValue;
                break;
            case 'totalsBeforeData':
                ng.totalsBeforeData = e.newValue;
                break;
        }
    });
    ng.viewDefinitionChanged.addHandler(function () {
        document.getElementById('chartPanel').style.display = ng.isViewDefined ? '' : 'none';
        document.getElementById('noChartPanel').style.display = ng.isViewDefined ? 'none' : '';
        
        //행안부 시도코드 기준으로 정렬  
        var fld = ng.fields.getField('시도코드');
        if (fld) {
          fld.sortComparer = function (val1, val2) {
            return val1 - val2;
          }
        }
        
        //시간대 정렬 04~23~03시
        var sort1 = ng.fields.getField('시간대');

        if(sort1){
        	sort1.sortComparer = function (val1, val2){
        		if(val1 < '04'){
        				val1 = val1 + 30;						
        		}if(val2 < '04'){
        			val2 = val2 + 30;	
        		}else if(val1 < '04' && val2 < '04' ){
        			val1 = val1 + 30;	
        			val2 = val2 + 30;	
        		}      			
        		return val1-val2;
        	}
        }
        
        //권역별 정렬
        var dstrct = ng.fields.getField('권역순번');
        if(dstrct){
        	dstrct.sortComparer = function (val1, val2){
        		return val1 - val2;
        	}
        }
        
        	
    });
    
    app.pivotGrid = new wijmo.olap.PivotGrid('#pivotGrid', {
    	itemsSource: app.panel,
        showSelectedHeaders: 'All',
        showRowFieldSort: true,
        showSort: true,
       // allowSorting: false,
        showAlternatingRows: false,
        formatItem: function (s, e) {
        	if (e.panel == s.cells) {
                var value = s.getCellData(e.row, e.col);
                if (value == null) {
                    e.cell.innerHTML += '0';
                }
            }
        }
    });
	  
    app.pivotChart = new wijmo.olap.PivotChart('#pivotChart', {
    	showLegend : 'Never',  /*범례 표시 안함 */
    	showTitle     : false,    /* 챠트 타이틀 표시 안함 */
        itemsSource: app.panel
    });
    app.cmbChartType = new wijmo.input.ComboBox('#cmbChartType', {
        itemsSource: app.chartTypes,
        displayMemberPath: 'name',
        selectedValuePath: 'value',
        selectedIndexChanged: function (s, e) {
            app.pivotChart.chartType = s.selectedValue;
        }
    });

    // 4) export the current view to Excel
   
    app.export = function () {
    	if(searchData==null || searchData==""){
    		alert("다운로드할 데이터가 없습니다.");
    		return false;
    	}
    	$(".modal_loading_open").css("display","block");
    	$(".layerBox-mask").css("display","block");
        var book = wijmo.grid.xlsx.FlexGridXlsxConverter.save(app.pivotGrid, {
            includeColumnHeaders: true,
            includeRowHeaders: true,
            formatItem:  function (args) {
                var cellVal = args.xlsxCell;
                if(cellVal.value == null){
                	cellVal.value = 0;
                }
                /*
                if (args.row > 0) {
                    cellVal.style.format = "#,##0.0";
                }
                */
            }
        });
        book.sheets[0].name = 'Main View';
      
        var now = new Date();
        var year = now.getFullYear();
        var month = now.getMonth()+1
        if(month<10){
        	month = "0"+month;
        }
        var day = now.getDate()
        if(day<10){
        	day = "0"+day;
        }
        var today = year+ "" + month + "" + day ;
       
        // save the book
        book.save($("#indiNm").val()+'_'+today+'.xlsx');
        
        excelCntUpdate();
        
    }
    
    /*
     *  일간 엑셀다운로드 조회수 증가
     * */
    function excelCntUpdate(){
    	var param =  {  "indiCd": $("#indiCd").val(),
		    			"searchAreaGubun": $(".searchAreaGubun.active").val(),
		    			"siteGb":$("#siteGb").val(),
		    			"zoneSd": $("#zoneSd").val(),
		    			"zoneSgg": $("#zoneSgg").val(),
		    			"zoneDstrct": $("#zoneDstrct").val(),
		    			"selectZoneSd": $("#searchZoneSd").val(),
		    			"selectZoneSgg": $("#searchZoneSgg").val(),
						};
    	var url = $("#excelDownCntUpdateUrl").val();
    	jQuery.ajax({
    		type:"POST",
    		url:url,
    		data:param,
    		dataType:"json",
    		success : function(data) {
    			$(".modal_loading_open").css("display","none");
    	        $(".layerBox-mask").css("display","none");
    		},
    		complete : function(data) {
//alert("complete:"+JSON.stringify(data,null,2));
    		},
    		error: function(x, o, e){
//alert("error:"+x.status + "\n"+ o +"\n"+e);
			$(".modal_loading_open").css("display","none");
	        $(".layerBox-mask").css("display","none");
		    }
    	});
    } 

    
    // initialize app properties
    //app.setProperty('data', app.dataSets[0].value);
    app.setProperty('showRowTotals', wijmo.olap.ShowTotals.Subtotals);
    app.setProperty('showColTotals', wijmo.olap.ShowTotals.Subtotals);
    app.setProperty('showZeros', false);
    app.setProperty('totalsBeforeData', false);
}


/**************************************************
    utilities
*/

//save/load/transpose/export views
function transposeView(ng) {
    ng.deferUpdate(function () {

        // save row/col fields
        var rows = [],
            cols = [];
        for (var r = 0; r < ng.rowFields.length; r++) {
            rows.push(ng.rowFields[r].header);
        }
        for (var c = 0; c < ng.columnFields.length; c++) {
            cols.push(ng.columnFields[c].header);
        }

        // clear row/col fields
        ng.rowFields.clear();
        ng.columnFields.clear();
        
        /*ng.fields.forEach(function(field){
        	field.sortComparer = function(val1,val2){
        		var index1 = findIndex(data,field.binding, val1),
        			index2 = findIndex(data,field.binding, val2);
        		return index1- index2;
        	}
        });
        function findIndex(arr, fld, val){
        	for(var i=0; i<arr.length; i++){
        		if(arr[i][fld] == val ) return i;
        	}
        	return -1;
        }*/

        // restore row/col fields in transposed order
        for (var r = 0; r < rows.length; r++) {
            ng.columnFields.push(rows[r]);
        }
        for (var c = 0; c < cols.length; c++) {
            ng.rowFields.push(cols[c]);
        }
    });
}

//build a title for the current view
function getViewTitle(ng) {
    var title = '';
     for (var i = 0; i < ng.valueFields.length; i++) {
        if (i > 0) title += ', ';
        	title += ng.valueFields[i].header;
    }
    title += ' by ';
    if (ng.rowFields.length) {
        for (var i = 0; i < ng.rowFields.length; i++) {
            if (i > 0) title += ', ';
            title += ng.rowFields[i].header;
        }
    }
    if (ng.rowFields.length && ng.columnFields.length) {
        title += ' and by ';
    }
    if (ng.columnFields.length) {
        for (var i = 0; i < ng.columnFields.length; i++) {
            if (i > 0) title += ', ';
            title += ng.columnFields[i].header;
        }
    }

    return title;
}

// adds a title cell into an xlxs sheet

function addTitleCell(sheet, title) {

    // create cell
    var cell = new wijmo.xlsx.WorkbookCell();
    cell.value = title;
    cell.style = new wijmo.xlsx.WorkbookStyle();
    cell.style.font = new wijmo.xlsx.WorkbookFont();
    cell.style.font.bold = true;

    // create row to hold the cell
    var row = new wijmo.xlsx.WorkbookRow();
    row.cells[0] = cell;

    // and add the new row to the sheet
    sheet.rows.splice(0, 0, row);
}

/*==================================================================
함 수 명 : fn_addMonth() : 날짜에 월을 연산.
파라메터 : pYear : 년
			 pMonth : 월
			 pDay : 일
			 pAddMonthCnt : 추가해줄 월 수 ex) +2 또는 -1
리 턴 값  : 연산된 결과
==================================================================*/ 
function fn_addMonth(pYear, pMonth, pDay, pAddMonthCnt) {
	var oDate = new Date(pYear, pMonth, 1);
	oDate.setMonth(oDate.getMonth() + pAddMonthCnt);
	var iLastDate = (new Date(oDate.getFullYear(), oDate.getMonth()+2, 0).getDate());
	oDate.setDate((parseInt(pDay)>iLastDate)?iLastDate:parseInt(pDay));
	
	var retMonth = "";
	if(oDate.getMonth()<10){
		retMonth = "0"+oDate.getMonth();
	}
	return oDate.getFullYear() + retMonth;
}


function fnSearch() {
	var intervalId = setInterval(timeoutCheck,10000);
	/*조회결과 30초 이상시, 사용자가 조회취소 할때*/
	if(intervalId < 0){
		return;
	}
	
	setTimeout(function(){
		clearInterval(intervalId);
	},5001);
	
	var url = $("#searchUrl").val();
	var indiCd = $("#indiCd").val();
	var siteGb = $("#siteGb").val();
	var rgrstyYn = $("#rgrstyYn").val();

	var searchDateGubun = "";
	var searchFromYear = "";
	var searchToYear = "";
	var searchFromMonth = "";
	var searchToMonth = "";
	var searchFromDay = "";
	var searchToDay = "";

  searchDateGubun = $("#searchDateGubun").val();
	searchFromYear  = $("#searchFromYear").val();
	searchToYear    = $("#searchToYear").val();
	searchFromMonth = $("#searchFromMonth").val();
	searchToMonth   = $("#searchToMonth").val();
	searchFromDay   = $("#searchFromDay").val();
	searchToDay     = $("#searchToDay").val();
	
	if(siteGb=="O"){
		if(indiCd=="Z01709" || indiCd=="Z01711" || indiCd=="Z01718" || indiCd=="Z01719" || indiCd=="Z01721"){
			searchToDay = searchFromDay;
		}
	}

	/*
	var searchDateGubun = $("input[name='searchDateGubun']:checked").val();
	var searchFromYear = $("#searchFromYear").val();
	var searchToYear = $("#searchToYear").val();
	var searchFromMonth = $("#searchFromMonth").val();
	var searchToMonth = $("#searchToMonth").val();
	var searchFromDay = $("#searchFromDay").val();
	var searchToDay = $("#searchToDay").val();
	*/
	var daybyTblNm = $("#daybyTblNm").val();
	var mnbyTblNm = $("#mnbyTblNm").val();
	var yrbyTblNm = $("#yrbyTblNm").val();
	var dstrctTblNm = $("#dstrctTblNm").val();
	var mnbyDstrctTblNm = $("#mnbyDstrctTblNm").val();
	var yrbyDstrctTblNm = $("#yrbyDstrctTblNm").val();
	
	console.log(dstrctTblNm);
	console.log(mnbyDstrctTblNm);
	console.log(yrbyDstrctTblNm);
	
	if(indiCd != "Z01701" && indiCd != "Z01702" && indiCd != "Z01703"		
		&& indiCd != "Z01704" && indiCd != "Z01705" && indiCd != "Z01706"
		&& indiCd != "Z01707" &&  indiCd != "Z01709" &&  indiCd != "Z01710"
		&& indiCd != "Z01711" && indiCd != "Z01712" && indiCd != "Z01713"
		&& indiCd != "Z01714" && indiCd != "Z01715" && indiCd != "Z01716"  
		&& indiCd != "Z01718"  && indiCd != "Z01719" && indiCd != "Z01720" && indiCd != "Z01721"  
		&& indiCd != "Z01722" && indiCd != "Z01723" 
	){
		alert("현재 선택하신 지표는 준비중에 있습니다. ");
		return false;
	}

	if(searchDateGubun == "1"){
		if (searchFromYear==null || searchFromYear==""){
			alert("시작년도를 선택해 주세요.");
			return false;
		}
		if (searchToYear==null || searchToYear==""){
			alert("종료년도를 선택해 주세요.");
			return false;
		}
	}else if(searchDateGubun == "2"){
		if (searchFromMonth==null || searchFromMonth==""){
			alert("시작월를 선택해 주세요.");
			return false;
		}
		if (searchToMonth==null || searchToMonth==""){
			alert("종료월를 선택해 주세요.");
			return false;
		}
	}else if(searchDateGubun == "3"){
		
		//기능수정목록_20201102
		if(indiCd=="Z01709" || indiCd=="Z01711" || indiCd=="Z01718" || indiCd=="Z01719" || indiCd=="Z01721"){
			if (searchToDay==null || searchToDay==""){
				alert("시작일자를 선택해 주세요.");
				return false;
			}			
		}else if (searchFromDay==null || searchFromDay==""){
			alert("시작일자를 선택해 주세요.");
			return false;
		}	

		if (searchToDay==null || searchToDay==""){
			alert("종료일자를 선택해 주세요.");
			return false;
		}
	}

	if(searchDateGubun == "3"){
		//var arr1 = $("#searchFromDay").val().split("-");  
		//var arr2 = $("#searchToDay").val().split("-");searchToDay
		var arr1 = searchFromDay.split("-");  
		var arr2 = searchToDay.split("-");
		var dateObj1 = new Date(arr1[0], Number(arr1[1])-1, arr1[2]);  
		var dateObj2 = new Date(arr2[0], Number(arr2[1])-1, arr2[2]);
		
		if($("#indiCd").val() == "Z01709" || $("#indiCd").val() == "Z01711" || $("#indiCd").val() == "Z01721" || $("#indiCd").val() == "Z01718" || $("#indiCd").val() == "Z01719"){ 
			//시작일자만 선택하는 경우
		} else {
			//시작일자 종료일자 동시 선택하는 경우
			if ( (dateObj2.getTime() - dateObj1.getTime())/1000/60/60/24 > 14 ) {
				alert("조회기간은 일자 기준으로 최대 2주일입니다.\n기간을 다시 설정해 주세요");
				$("#searchFromDay").focus();
				return false;
			} 
		}
		
	}
	if(siteGb == "O"){
		//년월 단위 조회 범위 체크 로직(성능이슈일시 사용 예정)
		/*
		if(searchDateGubun == "2"){
			var arr1 = $("#searchFromMonth").val().split("-");  
			var arr2 = $("#searchToMonth").val().split("-");
			var dateObj1 = new Date(arr1[0], Number(arr1[1])-1, arr1[2]);  
			var dateObj2 = new Date(arr2[0], Number(arr2[1])-1, arr2[2]);
			
			var vaildateEndMonth = fn_addMonth(arr1[0], Number(arr1[1])-1, "01", 3);
			var setEndMonth = $("#searchToMonth").val().replace("-","");
			
			if ( vaildateEndMonth <= setEndMonth ) {
				alert("조회기간은 월 기준으로 최대 3개월입니다.\n기간을 다시 설정해 주세요");
				$("#searchFromMonth").focus();
				return false;
			} 
		}
		if(searchDateGubun == "1"){
			var sYear = $("#searchFromYear").val();  
			var eYear = $("#searchToYear").val();
			
			var diffYear = eYear - sYear;
			
			if ( diffYear > 1 ) {
				alert("조회기간은 년 기준으로 최대 1년입니다.\n기간을 다시 설정해 주세요");
				$("#searchFromYear").focus();
				return false;
			} 
		}
		*/
	}

	if(indiCd == "Z01707" || indiCd == "Z01710"){		
		if(confirm("데이터량이 많아 조회가 오래걸립니다. 계속진행하시겠습니까?")){
		}else{
			return;
		}
	}
	
	//기능수정목록_20201102 - 유효성체크 최우선
	if(rgrstyYn == "Y"){
		fnRgrstyReportSearch(-1);
		return false;
	}

	$(".layerBox-mask").css("display","none");
	$("#popupBusLine").css("display","none");
	
	$(".layerBox-mask").css("display","none");
	$("#popupSttn").css("display","none");
	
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

	if(indiCd == "Z01707" || indiCd == "Z01722"){	
		if($("#excclcAreaCd").val()=="" && $("#routeId").val()==""){
			alert("노선을 선택해 주세요.");
			return false;
		}
	}else{		
		if($("#areaSelYn").val()!="Y"){
			alert("공간단위를 선택해 주세요.");
			return false;
		}
	}

/*	if($("input[name=ddOption]:checkbox:checked").length<1){
		alert("분석단위를 1개 이상 선택해 주세요.");
		return false;
	}*/

	
	 //PivotGrid 시도코드별 정렬  
/*	if(!($('#sdcd').hasClass('sdcode'))){
		var div = document.createElement('div');
		div.innerHTML ="<input type='hidden' name='ddOption'  id='sdCd'  ddType='A' title='시도코드' />";  
		document.getElementById('divChkDmn').appendChild(div);
		 $('#divChkDmn').innerHTML += "<input type='hidden' name='ddOption'  id='sdCd'  ddType='A' title='시도코드' />";  
	}
	
	if(searchAreaGubun == "4"){
		$('.sdcode').remove();
	}*/
		
	var allData = {
			"indiCd": indiCd,
			"siteGb": siteGb,
			"searchDateGubun": searchDateGubun,	
			"searchFromYear": searchFromYear,
			"searchToYear": searchToYear,
			"searchFromMonth": searchFromMonth,
			"searchToMonth": searchToMonth,
			"searchFromDay": searchFromDay,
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
			"daybyTblNm": daybyTblNm,
			"mnbyTblNm": mnbyTblNm,
			"yrbyTblNm": yrbyTblNm,
			"dstrctTblNm": dstrctTblNm,
			"mnbyDstrctTblNm": mnbyDstrctTblNm,
			"yrbyDstrctTblNm": yrbyDstrctTblNm,
			
			"ddOption" : []
			};

	/*
	$("input[name='ddOption']").each(function() {
		allData['ddOption'].push($(this).val());		
	});	
	*/
	$("input[name='ddOption']:hidden").each(function() {
		allData['ddOption'].push($(this).val());		
	});	
	$("input[name='ddOption']:checked").each(function() {
		allData['ddOption'].push($(this).val());		
	});	
	
	/* 211208 UI개선 - 조건이 변경되었는지 체크 */
	if (tmp_allData != null){		
		if(fnChkData(allData)){ //조건이 이전과 같다면 이전 결과화면 표출
			if(app.panel.rowFields.length > 0 || app.panel.columnFields.length > 0){				
				fnDisplayResult('open');
				return;
			}
		}
	}

	app.panel.rowFields.clear();
	app.panel.columnFields.clear();

	$(".modal_loading_open").css("display","block");
	$(".layerBox-mask").css("display","block");
	$.ajax({
		type:"POST",
		url:url,
		data:allData,
		dataType:"json",
		success : function(data) {
			clearInterval(intervalId);
			if( $("#indiCd").val() == "Z01704" || $("#indiCd").val() == "Z01705" || $("#indiCd").val() == "Z01706" 
				|| $("#indiCd").val() == "Z01707" || $("#indiCd").val() == "Z01709" || $("#indiCd").val() == "Z01711" 
				|| $("#indiCd").val() == "Z01720" || $("#indiCd").val() == "Z01722" || $("#indiCd").val() == "Z01723"){
				$("#btn_goVisualize").css("display","none");
			}
			
			//패턴비교 버튼 숨김(박경민)
			if( $("#indiClss").val() == "IC03" || $("#indiClss").val() == "IC04" || $("#indiSel").val() == "IC0501" 
				|| $("#indiSel").val() == "IC0502" || $("#indiSel").val() == "IC0503" || $("#indiSel").val() == "IC0504" 
				|| $("#indiSel").val() == "IC0505" ){
				$("#btn_goAnalysis").css("display","none");
			}
			
			$(".modal_loading_open").css("display","none");
			$(".layerBox-mask").css("display","none");
			
			/*if(siteGb=="O"){
				$(".inquiry_box").hide();
				$(".result_box").show();			
				$(".guide_box").hide();
				$(".content_box").show();
				
				$(".inquiry_tab").children().css('background', '#231f20');
				$(".inquiry_tab").children().css('border', '1px solid #090808');
				$(".result_tab").children().css('background', '#0a9882');
				$(".result_tab").children().css('border', '1px solid #076f5f');
			}else if(siteGb=="P"){	
				$(".tab_nav").children().removeClass('on');
				$(".result_tab").addClass('on');
			}*/
      
			$(".tab_nav").children().removeClass('on');
			$(".result_tab").addClass('on');
      
			if(data.ajaxResult == "succ"){				
				if(rgrstyYn=="N"){
					//비정형(pivot)
					var ds = getSampleDataSet(data.list);

					searchData = data;
					if(data.list.length<1){
						alert("조회할 데이터가 없습니다.");
						/*if(siteGb=="O"){
							$(".inquiry_box").show();
							$(".result_box").hide();
							$(".guide_box").show();
							$(".content_box").hide();	
						}else if(siteGb=="P"){
							fnDisplayResult('close');
						}	*/
						fnDisplayResult('close');			
						return false;
					}

					//panel
					app.setProperty('data', ds);
					
					//grid 그리기
					//setDisplay(data);
					setDisplay(data);
					fnDisplayResult('open');
					//$(".contentWrap .content_box .graphWrap").hide();
				}else{
					//정형
					var innerHtml = "";
					
				}
				
			}else if(data.ajaxResult == "fail"){
				alert("조회실패했습니다.");
			}
			
		},
		complete:function(){},
		error:function(request,status,error){
			$(".modal_loading_open").css("display","none");
			$(".layerBox-mask").css("display","none");
			alert("code:"+request.status+"\n"+"message:"+request.responseText+"\n"+"error:"+error);
		}		
	});
	
	tmp_allData = allData;
}

/*
 * 30초 이상 조회가 발생시 
 */
function timeoutCheck(){
	if(confirm("데이터량이 많아 조회가 오래걸립니다. 계속진행하시겠습니까?")){
		return 1;
	}else{
		location.reload();
		return 0;
	}
}

/*
 * 조회 후 화면설정
 */
function setDisplay(data) {
	// 소요시간 설정
	//$("#spTime").text(data.time);
	// grid total(총 합계 여부)
	
	if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
    	app.setProperty('showRowTotals', wijmo.olap.ShowTotals.None);
    	app.setProperty('showColTotals', wijmo.olap.ShowTotals.None);
    }else{ 
    	app.setProperty('showRowTotals', wijmo.olap.ShowTotals.GrandTotals);
    	app.setProperty('showColTotals', wijmo.olap.ShowTotals.GrandTotals);
    }    
	//app.setProperty('showRowTotals', wijmo.olap.ShowTotals.GrandTotals);
	//app.setProperty('showColTotals', wijmo.olap.ShowTotals.GrandTotals);
	app.setProperty('totalsBeforeData', true);
	
	var siteGb = $("#siteGb").val();	
	var searchDateGubun = $("#searchDateGubun").val();
	var searchAreaGubun = $(".searchAreaGubun.active").val();		
	
	
	var searchFromYear = $("#searchFromYear").val();
	var searchToYear = $("#searchToYear").val();
	var searchFromMonth = $("#searchFromMonth").val();
	var searchToMonth = $("#searchToMonth").val();
	var searchFromDay = $("#searchFromDay").val();
	var searchToDay = $("#searchToDay").val();
	
	var searchDatePeriod = "";
	
	if(searchDateGubun=="1"){
		searchDatePeriod = searchFromYear;// +" ~ "+searchToYear;
	}else if(searchDateGubun=="2"){
		searchDatePeriod = searchFromMonth;// +" ~ "+searchToMonth;
	}else if(searchDateGubun=="3"){
		if($("#indiCd").val()=="Z01709" || $("#indiCd").val()=="Z01711" || $("#indiCd").val()=="Z01718" || $("#indiCd").val()=="Z01719" || $("#indiCd").val()=="Z01721"){
			searchDatePeriod = searchToDay;
		}else{
			searchDatePeriod = searchFromDay +" ~ "+searchToDay;
		}
	}
	
	$("#searchDatePeriod").text(searchDatePeriod);
	
	// set panel item 
	var ng = app.panel.engine;
	
	ng.rowFields.clear();
	ng.columnFields.clear();
		

	$("input[name='ddOption']").each(function() {
		console.log("ddOption:" +$(this).attr('title'));
		if($(this).attr('ddType') == "A" ) {
			if($(this).attr('type')=="hidden"){
				if($(this).attr('title')=="년" || $(this).attr('title')=="월" || $(this).attr('title')=="일"  || $(this).attr('title')=="권역별"   || $(this).attr('title')=="권역코드"   
					|| $(this).attr('title')=="시도" || $(this).attr('title')=="시도코드" || $(this).attr('title')=="시군구" || $(this).attr('title')=="읍면동"
						|| $(this).attr('title')=="기상" || $(this).attr('title')=="평일/주말" || $(this).attr('title')=="미세먼지농도"){

					//시도코드별로 정렬을 위한
					if( $(this).attr('title')=="시도코드" && (searchAreaGubun=="1" || searchAreaGubun=="2" || searchAreaGubun=="3")){
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 70;	
						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
					}
					
					//권역코드별로 정렬을 위한
					if( $(this).attr('title')=="권역코드" && searchAreaGubun=="4" ){
						console.log("권역코드");
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 20;	
						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
					}
					
					if( searchAreaGubun=="1" && $(this).attr('title')=="시도" ){
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 70;														

						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
					}else if(searchAreaGubun=="2" && $(this).attr('title')=="시군구"){
						ng.rowFields.push("시도");
						ng.fields.getField("시도").width = 70;
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 70;
						
						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField("시도").isDisable = true;
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
						
					}else if(searchAreaGubun=="3" && $(this).attr('title')=="읍면동"){
						ng.rowFields.push("시도");
						ng.fields.getField("시도").width = 70;
						ng.rowFields.push("시군구");
						ng.fields.getField("시군구").width = 70;
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 70;
						
						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField("시도").isDisable = true;
							ng.fields.getField("시군구").isDisable = true;
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
						
					} else if(searchAreaGubun=="4" && $(this).attr('title')=="권역별"){
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 100;
						
						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField("권역별").isDisable = true;
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
				    } 
				
					if(searchDateGubun=="1" && $(this).attr('title')=="년"){
							ng.rowFields.push("년");
							ng.fields.getField("년").width = 70;
							if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
								ng.fields.getField("년").isDisable = true;
							}
					}else if(searchDateGubun=="1" && searchAreaGubun !="4" && $(this).attr('title')=="평일/주말" && "Z01701|Z01702|Z01703".indexOf($("#indiCd").val())>0){
						console.log("평일/주말");
						ng.rowFields.push("평일/주말");
						ng.fields.getField("평일/주말").width = 70;
					}
					
					else if( searchDateGubun=="2" && $(this).attr('title')=="월"){
							ng.rowFields.push("월");
							ng.fields.getField("월").width = 70;
							if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
								ng.fields.getField("월").isDisable = true;
							}
					}else if(searchDateGubun=="2" && searchAreaGubun!="4" && $(this).attr('title')=="평일/주말" && "Z01701|Z01702|Z01703".indexOf($("#indiCd").val())>0){
						ng.rowFields.push("평일/주말");
						ng.fields.getField("평일/주말").width = 70;
						
					}else if(searchDateGubun=="3" && ($(this).attr('title')=="일" )){						
						    ng.rowFields.push($(this).attr('title'));
							ng.fields.getField($(this).attr('title')).width = 100;
							if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
								ng.fields.getField($(this).attr('title')).isDisable = true;
							}
					}else if( searchAreaGubun != "4" && searchDateGubun=="3"  && ($(this).attr('title')=="기상" || $(this).attr('title')=="미세먼지농도")){						
						ng.rowFields.push($(this).attr('title'));
						ng.fields.getField($(this).attr('title')).width = 100;
						if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
							ng.fields.getField($(this).attr('title')).isDisable = true;
						}
				}
				}else{
					ng.rowFields.push($(this).attr('title'));
					ng.fields.getField($(this).attr('title')).width = 100;
					if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
						ng.fields.getField($(this).attr('title')).isDisable = true;
					}
				}
			} 
			
	
			if($(this).attr('type')=="checkbox" && $(this).is(":checked")){
				if(  $(this).attr('title')=="시간대" 
					 ||($(this).attr('title')=="이용자유형" && $("#indiCd").val()=="Z01720")){
					ng.columnFields.push($(this).attr('title'));
					ng.fields.getField($(this).attr('title')).width = 70;
					if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
						ng.fields.getField($(this).attr('title')).isDisable = true;
					}
				}else{
					
					ng.rowFields.push($(this).attr('title'));
					ng.fields.getField($(this).attr('title')).width = 70;
					if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
						ng.fields.getField($(this).attr('title')).isDisable = true;
					}
				}	
			}
		} 
		
	
		if($(this).attr('ddType') == "B") {
			ng.valueFields.push($(this).attr('title'));
			ng.fields.getField($(this).attr('title')).width = 80;		
			if($(this).attr('title')=="통행시간"
				|| $(this).attr('title')=="통행거리"
					|| $(this).attr('title')=="통행요금"						
				){
				ng.fields.getField($(this).attr('title')).isDisable = true;
				ng.fields.getField($(this).attr('title')).aggregate = 3;
			}
		}	
		
	});
		/*
	if($("#indiCd").val()=="Z01704" || $("#indiCd").val()=="Z01705" || $("#indiCd").val()=="Z01706"){
		app.panel.isDisabled = true;
	}
	*/
/*	if($("input[name='ddOption']:checked").length < 1) {
		alert("분석단위는 1개 이상 선택해야 합니다.");
		return;
	}*/

	//ng.fields.getField("발생량").aggregate = 1;
	//ng.fields.getField("도착량").aggregate = 1;
	
}


/*
 * 조회결과를 DataSet에 설정
 */
function getSampleDataSet(list) {
	
	var data = [];
		
	// 값 설정
	$.each(list, function() {		
		data.push({
			"년": this["yyyy"],
			"월": this["yyyymm"],
			//박경민 코드 추가
			"권역코드" : this["dstrctGb"],
			"시도코드": this["sdCd"],
			"시군구코드": this["sggCd"],
			"읍면동코드": this["useAreaCd"],
			//"요일분류": this["weekClssNm"],
			"평일/주말": this["weekClssNm"],
			"일": this["opratDate"],		
			"시도":   this["sdNm"],
			"시군구":  this["sggNm"],
			"읍면동":  this["emdNm"],
			
			"권역코드": this["dstrctGb"],
			"권역별": this["dstrctNm"],
			
			"시간대":  this["tzon"],
			//"시간대명":  this["tzonNm"],
			"이용자유형": this["userTypeNm"],
			"교통수단": this["tfcmnNm"],
			"노선": this["routeNo"],
			"기종점": this["stgArrNma"],
			"정류장순번": this["sttnSeq"],
			"정류장": this["sttnNma"],
			"기상": this["wetrStatNm"],
			"미세먼지농도": this["finedust"],
			"발생량": this["occTrfcstf"],
			"도착량": this["arrTrfcstf"],
			"통행시간": this["trfctm"],
			"통행거리": this["trfcdst"],
			"통행요금": this["trfcamt"],
			"이용량": this["ginStf"],
			"이용인원": this["useStf"],
		});
	});
	/**/	
	
	ptnData = data;
	
	return new wijmo.collections.CollectionView(data);
}

//=============================================================================
//
// [ 패턴비교 새창 박경민 ]
//
//=============================================================================

function checkAnalysis(){
	var periode_info = SetPeriod();
	
	var WETR_STAT = tmp_allData.ddOption.find(v=> v==="WETR_STAT");
	var FINEDUST = tmp_allData.ddOption.find(v=> v==="FINEDUST");
	
	if(periode_info=="D1A1") {
		document.getElementById("md_pop_notice").style.display = "block";
		var graph_div = document.getElementById("pop_area");
		graph_div.innerHTML = "<p>단일기간 단일지역은 지원하지 않는 기능입니다.</p>";
		return;
	}else if(WETR_STAT || FINEDUST){
		document.getElementById("analysis_notice").style.display = "block";
		var graph_div = document.getElementById("analysis_pop_area");
		graph_div.innerHTML = "<p>기상과 미세먼지는 패턴비교 대상이 아닙니다.</p>";
	}else {
		goAnalysis()
	}	
}

function goAnalysis() {
	
	var indiSel = $("#indiSel").val();
	
	var options = 'status=no, menubar=no, scrollbars = no, toolbar=no, resizable=no, location=no, width=1770';
	var url = gContextPath+"/ptnAnalysis.do?ATOPIC=" + indiSel;
	var name = "analysisWindow";
	
	var popup = window.open(url, name, options);
	if (popup == null) {
		console.log('Please change your popup settings.');
	}
	else  {
		popup.moveTo(0, 0);
		popup.resizeTo(1800, screen.height);
	}
	
}

//-----------------------------------------------------------------------------
//다중기간 단일기간 설정 화면
//D1:단일기간 D2:다중기간
//A1:단일지역 A2:다중지역
//-----------------------------------------------------------------------------
function SetPeriod ()
{
	var param = getMapViewParam();
	// 조회기간 일수
	param.dateDiff = getDateDiff(param.searchFromDay, param.searchToDay);
	
	var areaMultiple = null;
	// 공간선택 (권역별)
	if (param["searchAreaGubun"] == '4' ) {
		areaMultiple = param["zoneDstrct"].split(",");
	}	
	// 공간선택 (시도)
	if (param["searchAreaGubun"] == '1' ) {
		areaMultiple = param["zoneSd"].split(",");
		console.log(areaMultiple.length);
	}	
	// 공간선택 (시군구)
	if (param["searchAreaGubun"] == '2' ) {
		areaMultiple = param["zoneSggIm"].split(",");
	}
	// 공간선택 (읍면동)
	if (param["searchAreaGubun"] == '3' ) {
		areaMultiple = param["zoneEmdIm"].split(",");	
	}
	
	var periode_info = null;
	if(param["dateDiff"]>1 && areaMultiple.length==1) {
		//다중날짜 단일지역
		periode_info = "D2A1";
	}else if(param["dateDiff"]>1 && areaMultiple.length>1) {
		//다중날짜 다중지역
		periode_info = "D2A2";
	}else if(param["dateDiff"]==1 && areaMultiple.length==1) {
		//단일날짜 단일지역
		periode_info = "D1A1";
	}else if(param["dateDiff"]==1 && areaMultiple.length>1) {
		//단일날짜 다중지역
		periode_info = "D1A2";
	}

	return periode_info;
}

//=============================================================================
//
// [ 공간분석 시각화 ]
//
//=============================================================================

/*
function getContextPath_TEST() {

	var hostIndex = location.href.indexOf( location.host ) + location.host.length;
    alert("context path="+location.href.substring( hostIndex, location.href.indexOf('/', hostIndex + 1) ));
    return location.href.substring( hostIndex, location.href.indexOf('/', hostIndex + 1) );
	
    var url = $(location).prop("href");
    console.log(url);
    console.log("url : "+$(location).attr('protocol')+"//"+$(location).attr('host')+""+$(location).attr('pathname')+""+$(location).attr('search'));
    console.log("protocol : "+$(location).attr('protocol'));
    console.log("host : "+$(location).attr('host'));
    console.log("pathname : "+$(location).attr('pathname'));
    console.log("search : "+$(location).attr('search'));
    return $(location).attr('protocol')+"//"+$(location).attr('host')+""+$(location).attr('pathname')+""+$(location).attr('search');
}
*/

////---- 
function checkMapView( num ) {
	if(num==0){
		alert("시각화할 데이터가 존재하지 않습니다.")
		return false;
	}
	else {
		fnMapView();
	}
}

function wps_fnMapView( ct_list )
{
	map_mode = 0;
	fnMapView( ct_list );
}

function gov_fnMapView( ct_list )
{
	map_mode = 1;
	fnMapView( ct_list );
}

function fnMapView( ct_list ) {
	
	var indiSel = $("#indiSel").val();
	var indiCd = $("#indiCd").val();
	var indiSel_Type = indiSel.substring(0, 4);
	
	console.log("fnMapView (" + indiSel + ")");

	//-------------------------------------------------------------------------
	// 지표조회 구분
	//-------------------------------------------------------------------------
	
	searchMode.indiSel_Type = indiSel_Type;
	searchMode.indiCd = indiCd;

	if (indiSel_Type == 'IC01') {
		
		searchMode.indiSel = indiSel;
		
		// 수단통행량, 목적통행량, 환승통행량
		if (indiCd == 'Z01701' || indiCd == 'Z01702' || indiCd == 'Z01703') {

			// [ct_list] 표출 행정구역 리스트 (선택지역 상위행정구역에 포함되는 전체)
			//console.log( "---->" + ct_list);
			
			var param = tmp_allData; //getMapViewParam();
			
			// 공간선택 (권역별)
			if (param["searchAreaGubun"] == '4' ) {
				//console.log("권역별");
				param.zoneDstrct = "1,2,3,4,5";
			}	
			// 공간선택 (시도)
			if (param["searchAreaGubun"] == '1' ) {
				//console.log("시도");
				//param.zoneSd = "11,26,27,28,29,30,31,36,41,42,43,44,45,46,47,48,50";
				param.zoneSd = "11,26,27,28,29,30,31,36,41,43,44,46,47,48,50,51,52";
			}	
			// 공간선택 (시군구)
			if (param["searchAreaGubun"] == '2' ) {
				//console.log("시군구");
				var addSggID = "";
				for (var i = 0; i < ct_list.length; i++) {
					
					var item = ct_list[i];
					
					if (i > 0)
						addSggID += ",";
					
					addSggID += item.sggCd;
				}
				
				param.zoneSgg = addSggID;
			}
			// 공간선택 (읍면동)
			if (param["searchAreaGubun"] == '3' ) {
				//console.log("읍면동");
				var addEmdID = "";
				for (var i = 0; i < ct_list.length; i++) {
					
					var item = ct_list[i];
					
					if (i > 0)
						addEmdID += ",";
					
					addEmdID += item.useAreaCd;
				}
				
				param.zoneEmd = addEmdID;
			}
		
			// 시각화모드
			param.visualize = true;
			
			// 이용자유형, 교통수단, 시간대
			var bUserType = false;
			var bTFCmnType = false;
			var bTZon = false;
			
			$("input[name='ddOption']:checked").each(function() {
				
				var item = $(this).val();
				if (item == "USER_TYPE_CD")
					bUserType = true;
				if (item == "TFCMN_CD")
					bTFCmnType = true;
				if (item == "TZON")
					bTZon = true;				
			});
			
			//console.log( optionParam );
			
			if (bTFCmnType == true)
				param.searchItem = 10;
			else if (bUserType == true)
				param.searchItem = 20;

			// 초기설정 시간 (07시)
			if (bTZon == true)
				param.searchTZon = "07";
			else
				param.searchTZon = "";
			
			// 조회기간 일수
			param.dateDiff = getDateDiff(param.searchFromDay, param.searchToDay);
			
			// Internet Explorer 6-11
			var isIE_check = false || !!document.documentMode;
			param.isIE = isIE_check;
			
			/* 없는 페이지 2024 var url = gContextPath + "/pivotIndi/indicatorPivotAjax.do";*/
			var url = "/pivotIndi/indicatorPivotAjax.do";
			callAjaxFuncDo(url, param, ReceiveSearchResult, true, true);
		}
		
		return;
	}
	
	// 평균통행시간
	//else if (indiSel == 'IC0201')
	//	searchMode.indiSel = "IC0201";
	// 평균통행거리
	//else if (indiSel == 'IC0202')
	//	;
	// 평균통행요금
	//else if (indiSel == 'IC0203')
	//	;	
	// 노선별 이용량
	//else if (indiSel == 'IC0301')
	//	;
	// 노선별 차내 재차인원
	//else if (indiSel == 'IC0302')
	//	;
	
	// 정류장별 이용량
	else if (indiSel_Type == 'IC03' && indiCd == 'Z01710') {
		searchMode.indiSel = "IC0301";
		
		// [참고] indicator_pivot_z01710_query.xml 
		var url = gContextPath + "/indicatorVisualizeAjax.do";
		var param = getMapViewParam();
		
		var x_arr_tcbo_id = "";
		var x_arr_excclc_area_cd = "";
		var x_arr_sttn_id = "";
		var x_arr_sttn_nm = "";
		
		var arr_sttn_id = [];
		var arr_sttn_name = [];
		var arr_sttn_no = [];
		
		var info = vis_sttn_info[0];
		
		x_arr_tcbo_id = info.tcbo_id;
		x_arr_excclc_area_cd = info.excclc_area_cd; 
		
		var n_size = vis_sttn_info.length;
		for (var nn = 0; nn < n_size; nn++) {
			
			var info = vis_sttn_info[nn];
			
			if (nn > 0)
				x_arr_sttn_id += ",";
			
			x_arr_sttn_id += info.sttn_id;
			
			if(x_arr_sttn_nm.length == 0){
				x_arr_sttn_nm = info.sttn_name;
			}
			else {
				x_arr_sttn_nm += "," + info.sttn_name;						
			}
			
			if (info.count == "1") {
				//arr_tcbo_id.push( info.tcbo_id );
				//arr_excclc_area_cd.push( info.excclc_area_cd ); 
				arr_sttn_id.push( info.sttn_id ); 
				arr_sttn_name.push( info.sttn_name );
				arr_sttn_no.push( info.sttn_no );
			}
			else {
				var tmp_excclc_area_cd = info.excclc_area_cd.split(",");
				var tmp_sttn_id = info.sttn_id.split(",");
				
				var nCnt = Number(info.count);
				for (var k = 0; k < nCnt; k++) {
					
					arr_sttn_id.push( tmp_sttn_id[k] );
					arr_sttn_name.push( info.sttn_name ); 					
					arr_sttn_no.push( info.sttn_no ); 					
				}
			}			
		}
		
		// DB Query
		param.X_tcboIdSttnArr = x_arr_tcbo_id;
		param.X_excclcAreaCdSttnArr = x_arr_excclc_area_cd;
		param.X_sttnIdArr = x_arr_sttn_id;
		param.X_sttnNmArr = x_arr_sttn_nm;
		
		// 조회기간 일수
		param.dateDiff = getDateDiff(param.searchFromDay, param.searchToDay);
		
		// MapView
		//param.sttn_info = vis_sttn_info;
		//param.sttnName = arr_sttn_name;
		
		callAjaxFuncDo(url, param, ReceiveSearchResult, true, true);
		return;
	}
	// 정류장별 정차 노선수
	//else if (indiSel == 'IC0304')
	//	;
	
	// 일반버스·도시철도이용 O/D
	else if (indiSel_Type == 'IC04' && indiCd == 'Z01712') {
		searchMode.indiSel = "IC0401";
		
		// [참고] indicator_pivot_z01712_query.xml
		var url = gContextPath + "/indicatorVisualizeAjax.do";
		var param = getMapViewParam();

		// 조회기간 일수
		param.dateDiff = getDateDiff(param.searchFromDay, param.searchToDay);
		
		callAjaxFuncDo(url, param, ReceiveSearchResult, true, true);
		return;
	}
	// 철도·고속·시외버스이용 O/D
	else if (indiSel_Type == 'IC04' && indiCd == 'Z01713') {
		searchMode.indiSel = "IC0402";
		
		// indicator_pivot_z????_query.xml
		var url = gContextPath + "/indicatorVisualizeAjax.do";
		var param = getMapViewParam();
		
		// 조회기간 일수
		param.dateDiff = getDateDiff(param.searchFromDay, param.searchToDay);

		callAjaxFuncDo(url, param, ReceiveSearchResult, true, true);
		return;
	}
	// 혼잡구간
	else if (indiSel_Type == 'IC03' && indiCd == 'Z01721') { //UI개선 IC05 -> IC03
		searchMode.indiSel = "IC0306"; //UI개선 IC0501 -> IC0306
		searchMode.indiCd = indiCd;
		
		// [참고] indicator_pivot_z01710_query.xml 
		var url = gContextPath + "/indicatorVisualizeAjax.do";
		var param = getMapViewParam();
		
		// 시간대별 옵션 사용
		param.ddOption.push("TZON");

		// 선택한 노선번호
		searchData = vs_route_info;
	}
	// 표출불가능
	else
		return;

	//-------------------------------------------------------------------------
	// 검색결과 시각화
	//-------------------------------------------------------------------------
	
	OpenMap();
	//DisplayMap();
}

//-----------------------------------------------------------------------------
// 추가정보 가져오기
// ex) 정류장별 이용량 (검색일기준 전일 데이터)
//-----------------------------------------------------------------------------

function fnMapView_addInfo() {
	
	var indiSel = $("#indiSel").val();
	var indiCd = $("#indiCd").val();
	var indiSel_Type = indiSel.substring(0, 4);
	
	//-------------------------------------------------------------------------
	// 지표조회 구분
	//-------------------------------------------------------------------------
	
	// 정류장별 이용량
	if (indiSel_Type == 'IC03' && indiCd == 'Z01710') {
		searchMode.indiSel = "IC0301";
		
		var url = gContextPath + "/indicatorVisualizeAjax.do";
		var param = getMapViewParam();
		
		var paramSearchDay = param.searchFromDay;
		
		// 하루 전날 계산
		var paramFromDate = new Date(paramSearchDay);
		paramFromDate.setDate(paramFromDate.getDate() - 1);
		
		var year = paramFromDate.getFullYear();
		var month   = ('0' + (paramFromDate.getMonth() +  1 )).slice(-2);
		var day     = ('0' + paramFromDate.getDate()).slice(-2);

		var newDate = [year, month, day].join('-');
		
		//if (param.searchFromDay == param.searchToDay)
		param.searchFromDay = newDate;
		param.searchToDay = newDate;
		
		//param.searchFromDay = "2020-03-01";
		//param.searchToDay = "2020-03-01";
		
		//
		var x_arr_tcbo_id = "";
		var x_arr_excclc_area_cd = "";
		var x_arr_sttn_id = "";
		var x_arr_sttn_nm = "";
		
		var arr_sttn_id = [];
		var arr_sttn_name = [];
		var arr_sttn_no = [];
		
		var info = vis_sttn_info[0];
		
		x_arr_tcbo_id = info.tcbo_id;
		x_arr_excclc_area_cd = info.excclc_area_cd; 
		
		for (var nn = 0; nn < vis_sttn_info.length; nn++) {
			
			var info = vis_sttn_info[nn];
			
			if (nn > 0)
				x_arr_sttn_id += ",";
			
			x_arr_sttn_id += info.sttn_id;
			
			if(x_arr_sttn_nm.length == 0){
				x_arr_sttn_nm = info.sttn_name;
			}
			else {
				x_arr_sttn_nm += "," + info.sttn_name;						
			}
			
			if (info.count == "1") {
				//arr_tcbo_id.push( info.tcbo_id );
				//arr_excclc_area_cd.push( info.excclc_area_cd ); 
				arr_sttn_id.push( info.sttn_id ); 
				arr_sttn_name.push( info.sttn_name );
				arr_sttn_no.push( info.sttn_no );
			}
			else {
				var tmp_excclc_area_cd = info.excclc_area_cd.split(",");
				var tmp_sttn_id = info.sttn_id.split(",");
				
				var nCnt = Number(info.count);
				for (var k = 0; k < nCnt; k++) {
					
					arr_sttn_id.push( tmp_sttn_id[k] );
					arr_sttn_name.push( info.sttn_name ); 					
					arr_sttn_no.push( info.sttn_no ); 					
				}
			}			
		}
		
		// DB Query
		param.X_tcboIdSttnArr = x_arr_tcbo_id;
		param.X_excclcAreaCdSttnArr = x_arr_excclc_area_cd;
		param.X_sttnIdArr = x_arr_sttn_id;
		param.X_sttnNmArr = x_arr_sttn_nm;
		
		// MapView
		//param.sttn_info = vis_sttn_info;
		//param.sttnName = arr_sttn_name;
		
		callAjaxFuncDo(url, param, ReceiveSearchResult_addInfo, true, true);
	}
}

//-----------------------------------------------------------------------------
// [1] 이용량지표, [2] 정류장별 이용량, [3] O/D 표출 정보
//-----------------------------------------------------------------------------

function ReceiveSearchResult( data ) {
	
	var indiSel = $("#indiSel").val();
	var indiCd = $("#indiCd").val();
	var indiSel_Type = indiSel.substring(0, 4);
	
	try {
		
		searchData = JSON.parse(data);
		
		// 정류장별 이용량 (검색일기준 전일 데이터) 가져오기
		if (indiSel_Type == 'IC03' && indiCd == 'Z01710') {
			fnMapView_addInfo();
		}
		else {
			
			OpenMap();
		}
		
		//DisplayMap();
	}
	catch (err) {
		
		////---- 에러처리 (확인필요)
		/*
		-------------------------------------------------------------------------------------------
		<!DOCTYPE html>
		<html lang="ko">
		<head>
		<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
		<meta http-equiv="X-UA-Compatible" content="IE=9;" />

		<title>교통카드 빅데이터</title>

		<link type="text/css" rel="stylesheet"	href="/css/cmmn/pubCommon.css" />
		<script type="text/javascript"	src="/js/cmmn/jquery-2.2.4.min.js"></script>
		<script type="text/javascript"	src="/js/cmmn/pubCommon.js"></script>

		</head>

		<body class="bgnone">

			<div class="wrap_error">
				<div class="error_container">
					<p class="right">
						<a href="#"><img src="/images/pub/logo.gif" alt="교통카드빅데이터 통합정보시스템" title="교통카드빅데이터 통합정보시스템" /></a>
					</p>
					<div class="error_box">
						<img src="/images/pub/warning.png" alt="error" title="error" />
					</div>
					<div class="error_txt">
						<p>오류가 발생하였습니다.</p>
						<div class="text-center">
							<button type="button" class="btn btn-white" onclick="javascript:window.history.back();">이전으로 돌아가기</button>
						</div>
					</div>
				
				</div>
			</div>

		</body>
		</html>
		-------------------------------------------------------------------------------------------
		*/
		
		console.log( err.message );
	}
}

function ReceiveSearchResult_addInfo( data ) {
	
	try {
		
		searchData_addInfo = JSON.parse(data);
		
		OpenMap();
	}
	catch (err) {		
		console.log( err.message );
	}
}

//-----------------------------------------------------------------------------
// 
//-----------------------------------------------------------------------------

function OpenMap() {
	
	var popup = openMapWindow(gContextPath + "/map.do", "MapWindow");
	if (popup == null) {
		console.log('Please change your popup settings.');
	}
	else  {
		popup.moveTo(0, 0);
		popup.resizeTo(screen.width, screen.height);
	}
}

function getSearchData() {
	
	//console.log( searchData );
	
	//var strData = JSON.stringify( searchData );
	//console.log( strData );
	
	return searchData;
}

function getSearchData_addInfo() {
	
	//console.log( searchData_addInfo );
	
	//var strData = JSON.stringify( searchData_addInfo );
	//console.log( strData );
	
	return searchData_addInfo;
}

function getSearchMode() {
	return searchMode;
}

function mapWindowClose() {
	
	if (mapWindow != null) {
		mapWindow.close();
		mapWindow = null;
	}
}

/*
 * 맵 (윈도우 팝업)
 */

var mapWindow = null;

function openMapWindow(url, name){
	
    var options = 'status=no, menubar=no, toolbar=no, resizable=yes, location=no';
    mapWindow = window.open(url, name, options);
    
    //window.attachEvent("onunload", mapWindowClose);
    
    //document.reqCBAForm.action = url;
    //document.reqCBAForm.target = parentWindow;
    //document.reqCBAForm.submit();
    
    return mapWindow;
}

// 날짜일수 계산
function getDateDiff(from_day, to_day)
{
	var dateDiff = 1;
	
	// 검새조회 기간일수
	if (from_day != "" && to_day != "") {
		
		var strDateS = from_day;
		var arrS = strDateS.split('-');
		var s_date = new Date(arrS[0], arrS[1], arrS[2]);
		
		var strDateE = to_day;
		var arrE = strDateE.split('-');
		var e_date = new Date(arrE[0], arrE[1], arrE[2]);
		
		var dateDiff = Math.ceil((e_date.getTime()-s_date.getTime()) / (1000 * 3600 * 24));
		
		// 년(다른), 월(같은)
		if (arrS[0] != arrE[0] || arrS[1] == arrE[1]) {
	         dateDiff += 1;
	    }
	}
	
	return dateDiff;
}

// 검색조건 정보
function getMapViewParam() {
	
	var url =$("#searchRgrstyReportUrl").val();
	var indiSel = $("#indiSel").val();
	var indiCd = $("#indiCd").val();
	var siteGb = $("#siteGb").val();
	var indiNm = $("#indiNm").val();
	var rgrstyYn = $("#rgrstyYn").val();
	var pgngYn = $("#pgngYn").val();

	var searchDateGubun = $(".searchDateGubun.active").val();
	var searchAreaGubun = $(".searchAreaGubun.active").val();		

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

	var zoneSd = $("#zoneSd").val();
	var zoneSggIm = $("#zoneSgg").val();
	var zoneSgg = zoneSggIm.replaceAll('_',',');
	//인천광역시 남구가 미추홀구로 변경으로 인해 합병된 읍면동코드 '_' 를 ',' 분해
	var zoneEmdIm = $("#zoneEmd").val();
	var zoneEmd = zoneEmdIm.replaceAll('_',',');
	
	var zoneDstrctNm = $("#zoneDstrct").val();
	var zoneSdNm = $("#searchZoneSd option:selected").text();
	var zoneSggNm = $("#searchZoneSgg option:selected").text();
	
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
	
	var searchStgptZoneSdNm = $("#searchStgptZoneSd option:selected").text();
	var searchStgptZoneSggNm = $("#searchStgptZoneSgg option:selected").text();
	var searchStgptZoneEmdNm = $("#searchStgptZoneEmd option:selected").text();
	
	var searchAlocZoneSdNm = $("#searchAlocZoneSd option:selected").text();
	var searchAlocZoneSggNm = $("#searchAlocZoneSgg option:selected").text();
	var searchAlocZoneEmdNm = $("#searchAlocZoneEmd option:selected").text();
	
	/*
	// 이용객수요 - 통행량 조건 여부
	var searchOd = $("input:radio[id='SEARCH_OD']:checked").val();
	if (searchOd == undefined) {
		searchOd = "";
	}
	// 이용객수요 - 통행시간 조건 여부 (초기설정은 통행량)
	var searchOdTime = $("input:radio[id='SEARCH_OD_TIME']:checked").val();
	if (searchOdTime == undefined) {
		searchOdTime = "";
	}
	
	// 이용객수요 구분 (통행량: 1, 통행시간: 2)
	var searchOdGubun = "1";
	if (searchOdTime != "")
		searchOdGubun = "2";
	
	// 이용객수요 - 시간대별
	var searchTZon = $("input[id='TZON']:checked").val();
	if (searchTZon == undefined)
		searchTZon = "";	
	*/
	
	// 이용객수요 구분 (통행량: 1, 통행시간: 2)
	var searchOdGubun = "1";
	
	// 이용객수요 - 시간대별
	var searchTZon = "";
		
	// 지역 전체선택 체크여부 (이용량지표, 이용객수요) 
	var allCheck = 'N';
	if (indiSel.substring(0, 4) == "IC01" || indiSel.substring(0, 4) == "IC04") {
		
		if (searchAreaGubun == '4' && $("#chkZoneDstrct").is(":checked"))//광역
			allCheck = 'Y'
		
		if (searchAreaGubun == '1' && $("#chkZoneSd").is(":checked"))//시도
			allCheck = 'Y';
		
		if (searchAreaGubun == '2' && $("#chkZoneSgg").is(":checked"))//시군구
			allCheck = 'Y';
		
		if (searchAreaGubun == '3' && $("#chkZoneEmd").is(":checked"))//읍면동
			allCheck = 'Y';
	}
	
	var dateDiff = getDateDiff(searchFromDay, searchToDay);
	var ddOption_info = [];
	if (tmp_allData != null)
		ddOption_info = tmp_allData.ddOption;
	
	var mapViewParam = {
				"indiCd": indiCd,
				"indiSel": indiSel,
				"siteGb": siteGb,
				"indiNm": indiNm,
				"searchDateGubun": searchDateGubun,	
				"searchFromYear": searchFromYear,
				"searchToYear": searchToYear,
				"searchFromMonth": searchFromMonth,
				"searchToMonth": searchToMonth,
				"searchFromDay": searchFromDay,
				"searchToDay": searchToDay,		
				"searchAreaGubun": searchAreaGubun,			
				"zoneSd": zoneSd,
				"zoneSgg": zoneSgg,
				"zoneEmd": zoneEmd,
				//박경민 추가
				"zoneSggIm": zoneSggIm,
				"zoneEmdIm": zoneEmdIm,
				"zoneDstrct": zoneDstrct,
				"selectZoneSd": selectZoneSd,
				"selectZoneSgg": selectZoneSgg,
				"zoneDstrctNm": zoneDstrctNm,
				"zoneSdNm": zoneSdNm,
				"zoneSggNm": zoneSggNm,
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
				"searchStgptZoneSdNm": searchStgptZoneSdNm,
				"searchStgptZoneSggNm": searchStgptZoneSggNm,
				"searchStgptZoneEmdNm": searchStgptZoneEmdNm,
				"searchAlocZoneSdNm": searchAlocZoneSdNm,
				"searchAlocZoneSggNm": searchAlocZoneSggNm,
				"searchAlocZoneEmdNm": searchAlocZoneEmdNm,
				"pgngYn": pgngYn,
				"daybyTblNm": daybyTblNm,
				"mnbyTblNm": mnbyTblNm,
				"yrbyTblNm": yrbyTblNm,
				"dstrctTblNm": dstrctTblNm,
				"mnbyDstrctTblNm" : mnbyDstrctTblNm,
				"yrbyDstrctTblNm" : yrbyDstrctTblNm,
				"searchOdGubun" : searchOdGubun,
				"searchTZon" : searchTZon,
				"sttnInfo" : vis_sttn_info,
				"allCheck" : allCheck,
				"dateDiff" : dateDiff,
				"ddOption" : ddOption_info
	};
		
	$("input[name='ddOption']:checked").each(function() {
		mapViewParam['ddOption'].push($(this).val());		
	});
	
	return mapViewParam;
}

function getPtnData(){
	return ptnData;
}

function fnChkData(allData){
	for(var index in tmp_allData) {
		if(index != "ddOption" && (tmp_allData[index] != allData[index])){
			return false;
		}
	};

	if(tmp_allData.ddOption.length != allData.ddOption.length){
		return false;
	}else {		
		for(var index in tmp_allData.ddOption) {
			if(tmp_allData.ddOption[index] != allData.ddOption[index]){
				return false;
			}
		};
	}
	
	return true;
}

function fnDisplayResult(str){
	if(str == 'open'){
		$(".searchBox").hide();		
		$(".pivotResult").show();
		$(".lnb_wrap").hide();
		$(".title_wrap").hide();
		$(".page_info").hide();
		$(".index_box").hide();
		$(".sub_contents").css("width", "calc(100% - 0%)");
		$('html, body').animate({scrollTop:0},0);
		$(".content_box").show();
	}else {
		$(".searchBox").show();		
		$(".pivotResult").hide();
		$(".lnb_wrap").show();
		$(".title_wrap").show();
		$(".page_info").show();
		$(".index_box").show();
		$(".sub_contents").css("width", "calc(100% - 234px)");
	}
}