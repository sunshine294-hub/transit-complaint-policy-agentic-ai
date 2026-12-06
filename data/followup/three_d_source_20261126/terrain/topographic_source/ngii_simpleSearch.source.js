/*
간편선택 검색

간편 검색시 통합검색의 API를 사용하지 않는다.
키워드검색 비교시 카테고리항목은 단일이며 해당 지도의 데이터들도 단일 항목으로 보여주기 때문에 따로 작업하였다.
따라서 항목들의 수정 시 integSearch.js 의 API와 simpleSearch.js 의 API들의 수정을 똑같이 해주면 된다.
해당 작업을 두번하기 싫으면 간편선택 조회시와 키워드 검색시, 툴검색시 기준점 검색시, 행정구역 검색시 등을 조회할때 구분해줘야 한다.

각 조회 방법에 따른 UI변경 함수를 만들어 simpleSearch.js를 integSearch와 통합하는것을 추천합니다.

조회방법에 따른 속성값은 integ.searchType이며 각 조회방식은 integ.searchForm를 참조한다.

ex ) 간편지도 검색 시(툴, 행정구역, 간편선택) $('#totalSearch>section.result').addClass('off');
 STEP1
 키워드 검색의 STEP1을 생략하고 바로 STEP2(_categoryOn)로 간다. $('#totalSearch>section.result').addClass('off');    //스텝 간소화
 조회 항목 외에는 숨겨준다. simple.disableMenu();

 STEP2
 키워드 검색의 STEP3(_mapListOn)과 같다.

*/

var mapQuery = null;
var tmpVectorLayer = null;
var icon_off = '/static/img/process/ms/map/icon/marker_air.png';
var icon_on = '/static/img/process/ms/map/icon/marker_air_on.png';
var marker;

$(document).ready(function () {

    /** STEP 1 **/
    //지도 선택 (수치지도, 항공사진, 정사영상 등)
    $('.popup.mask.simpleChoice.mapCategory').find('ul li').click(function () {
        popup_close();
        switch ($(this).attr('class')) {
            case 'measure' :
                simple.mapType = 0;
                simple.mapOption();
                break;
            case 'aerial' :
                simple.mapType = 1;
                simple.mapOption();
                break;
            case 'video' :
                simple.mapType = 2;
                simple.mapOption();
                break;
            case 'dem' :
                simple.mapType = 3;
                simple.mapOption();
                break;
            case 'survey' :
                simple.mapType = 4;
                simple.mapOption();
                break;
            case 'onmap' :
                simple.mapType = 5;
                simple.mapOption();
                break;
            case 'old' :
                simple.mapType = 6;
                simple.mapOption();
                break;
        }
    });
    /** STEP 1 **/

    /** STEP 2 각 지도별 선택 사항 **/
    //이전
    $('.popup.mask.mapOption').find('footer.popup.function').find('.prev').click(function () {
        popup_close();
        simple.mapCategory();
    });

    //다음
    $('.popup.mask.mapOption').find('footer.popup.function').find('.next').click(function () {
        var $mapOption = $('.popup.mask.mapSelect').find('div.main.popup');
        var items = {};
        popup_close();
        MEASURE_API.nrmPrevewClear();

        switch (simple.mapType) {
            case 0 :    //수치지도
                var orderTp = $($('.popup.mask.simpleChoice.mapOption select')[0]).val();
                var scale = $($('.popup.mask.simpleChoice.mapOption select')[1]).val();
                items.type = orderTp;
                items.scale = scale;
                simple.settings = items;

                $mapOption.find('header.headline').text('수치지도 - 검색항목 선택');
                simple.popupOpen('.mapSelect');

                break;
            case 1 :
                var year = $($('.popup.mask.simpleChoice.mapOption select')[0]).val();
                items.year = year;
                simple.settings = items;

                $mapOption.find('header.headline').text('항공사진 - 검색항목 선택');
                simple.popupOpen('.mapSelect');
                break;
            case 2 :
                var year = $($('.popup.mask.simpleChoice.mapOption select')[0]).val();
                items.year = year;
                simple.settings = items;

                $mapOption.find('header.headline').text('정사영상 - 검색항목 선택');
                simple.popupOpen('.mapSelect');
                break;
            case 3 :
                var year = $($('.popup.mask.simpleChoice.mapOption select')[0]).val();
                items.year = year;
                simple.settings = items;

                $mapOption.find('header.headline').text('공개DEM - 검색항목 선택');
                simple.popupOpen('.mapSelect');
                break;
            case 4 :
                var type = $('.popup.mask.simpleChoice.mapOption select').val();
                var name = $('.popup.mask.simpleChoice.mapOption input').val();
                items.type = type;
                items.name = name;
                simple.settings = items;

                $mapOption.find('header.headline').text('국가기준점 - 검색항목 선택');
                simple.popupOpen('.mapSelect');
                break;
            case 5 :
                var type = $($('.popup.mask.simpleChoice.mapOption select')[0]).val();
                var scale = $($('.popup.mask.simpleChoice.mapOption select')[1]).val();
                var year = $($('.popup.mask.simpleChoice.mapOption select')[2]).val();
                items.type = type;
                items.scale = scale;
                items.year = year;
                simple.settings = items;

                $mapOption.find('header.headline').text('온맵 - 검색항목 선택');
                simple.popupOpen('.mapSelect');
                break;
            case 6 :
                var type = $('.popup.mask.simpleChoice.mapOption select').val();
                items.type = type;
                simple.settings = items;

                $mapOption.find('header.headline').text('종이지도 - 검색항목 선택');
                simple.popupOpen('.mapSelect');
                break;
        }

    });
    /** STEP 2 **/


    /** STEP 3 **/
    //간편검색 : 검색 방법 선택
    $('.popup.mask.mapSelect').find('ul li').click(function () {
        var select = $(this).attr('class');

        popup_close();
        //지도 선택
        if (select == 'onMap') {
            mapQuery.index_scale  = null;
            mapQuery.sido = null;
            mapQuery.sigu = null;
            integ.searchForm = 2;   //사각형
            searchTools.control = 1;
            searchTools.areaTool.activate();

        }
        //행정구역 선택
        else if (select == 'onDistrict') {
            integ.searchForm = 1;
            simple.mapStep4('onDistrict');
        }
        //도엽 선택
        else {
            integ.searchForm = 4;
            simple.mapStep4('onIndex');
        }

    });
    /** STEP 3 **/

    /** STEP 4 **/
    //이전
    $('.popup.mask.simpleStep4').find('footer.popup.function').find('.prev').click(function () {
        popup_close();
        simple.popupOpen('.mapSelect');
    });

    //다음
    $('.popup.mask.simpleStep4').find('footer.popup.function').find('.next').click(function () {
        //행정구역
        if (integ.searchForm == 1) {
        	mapQuery.clear();
            var obj = {};
            var extent = null;

            simple.settings.si = $($('.popup.mask.simpleChoice.simpleStep4 select')[0]).val();
            simple.settings.gu = $($('.popup.mask.simpleChoice.simpleStep4 select')[1]).val();
            simple.settings.geom = $($('.popup.mask.simpleChoice.simpleStep4 select')[1]).find('option:selected').attr('geom');

            if (simple.settings.si == '' || simple.settings.gu == '') {
                alert('시도/시군구를 선택해주세요.');
                return false;
            }
            mark_step3_clear();     //레이어 초기화

            //geom 값으로
            extent = simple.settings.geom.split(',');
            // var bounds = new OpenLayers.Bounds(parseInt(extent[0]), parseInt(extent[1]), parseInt(extent[2]), parseInt(extent[3]));

            obj.minx = parseInt(extent[0]);
            obj.miny = parseInt(extent[1]);
            obj.maxx = parseInt(extent[2]);
            obj.maxy = parseInt(extent[3]);
            obj.wkt = null;
            obj.num = null;
            obj.scale = simple.settings.scale;
            obj.sigu = simple.settings.gu;
            mapQuery.sigu = simple.settings.gu;

            simple.search(obj);
            // map.zoomToExtent(bounds, true);
            map.getView().setCenter(ol.extent.getCenter([parseFloat(extent[0]),parseFloat(extent[1]),parseFloat(extent[2]),parseFloat(extent[3])]))
            map.getView().fit([parseFloat(extent[0]),parseFloat(extent[1]),parseFloat(extent[2]),parseFloat(extent[3])]);
            
            // simple.mapType == 1 : 간편 항공사진 선택시
            if(simple.mapType == 1) {
            	district.siguLayerDraw2(obj.sigu);
            } else {
            	district.siguLayerDraw(obj.sigu);
            }
            popup_close();
        }

        //도엽으로 선택
        if (integ.searchForm == 4) {
            simple.settings.scale = $($('.popup.mask.simpleChoice.simpleStep4 select')[0]).val();
            if (simple.settings.scale == '') {
                alert('축척을 선택해주세요');
                return false;
            }

            mapQuery.index_scale = parseInt(simple.settings.scale);

            // 도엽별 줌레벨
            switch (parseInt(simple.settings.scale)) {
                case 1000 :    //1:1,000
                    searchTools.indexTool.layer.setMinZoom(8);
                    break;
                case 5000 :    //1:5,000
                    searchTools.indexTool.layer.setMinZoom(6);
                    break;
                case 25000 :    //1:25,000
                    searchTools.indexTool.layer.setMinZoom(4);
                    break;
                case 50000 :    //1:50,000
                    searchTools.indexTool.layer.setMinZoom(2);
                    break;
                case 250000 :    //1:250,000
                    searchTools.indexTool.layer.setMinZoom(-1);
                    break;
            }

            map.getView().setZoom(Math.floor(map.getView().getZoomForResolution(parseInt(simple.settings.scale) / 700)));
            searchTools.indexTool.activate();
            searchTools.indexTool.layer.getSource().refresh();
            popup_close();
        }
//        popup_close();
    });
    /** STEP 4 **/
});

//통합지도검색
var simple = {

    mapType: null,  //지도 구분(수치지도, 항공사진 등)
    settings: {
        type : null //각 지도별 타입(수치지도 = 수치지형도, 토지특성도 등)
        ,scale : null   //축척
        ,sigu : null    //행정코드
    },

    //간편선택 시작
    open : function() {
        simple.init();
        searchTools.deactivate();
        simple.mapCategory();
    },
    
    //초기화
    init: function () {
        $('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+0+'</strong>건</strong>'); //총 토탈 건수 초기화
        $('#totalSearch>section.result').find('ul.list').html('');   //1차 검색결과 초기화
        $('nav.paging').html('<ol><li><button type="button"">1</button></li></ol>'); //페이징 초기화
        $('#totalSearch nav.category').find('ul.map').find('li').find('strong').text('('+0+')');    //지도별 건수 초기화
        $('main.map.total').removeClass('_resultOn _categoryOn _mapListOn');    //검색창 초기화
        mark_step3_clear();     //관련 레이어 삭제
        searchTools.deactivate();

        //간편검색시 숨겼던것 보이게
        $('#totalSearch nav.category ul.map li').show();
        $('#totalSearch section ._accordion>li').show();

        integ.searchType = 1;
        integ.searchForm = null;
        simple.mapType = null;
        integ.downLoadObjectInit();   //다운로드 목록 초기화
    },

    //조회 시 해당 카테고리 외에 숨겨준다.
    disableMenu : function() {
        var mapType = simple.mapType;
        integ.noDataView(false);

        $('#totalSearch section.mapList').hide();
        $('#totalSearch nav.category dl.information').hide();
        $('#totalSearch nav.category ul.map li').hide();
        $('#totalSearch nav.category ul.map li').removeClass('on');
        $($('#totalSearch nav.category ul.map li')[mapType]).addClass('on');
        $($('#totalSearch nav.category ul.map li')[mapType]).show();    //카테고리창
        switch (mapType) {
            case 0 :
                var index = typeToIndex(simple.settings.type);
                $('#totalSearch section.mapList.measure').show();   //파일 창
                $('#totalSearch section.mapList.measure ._accordion>li').hide();    //파일 타입 목록 
                $('#totalSearch section.mapList.measure').find('._accordion > li').removeClass('on');
                $($('#totalSearch section.mapList.measure ._accordion>li')[index]).addClass('on');
                $($('#totalSearch section.mapList.measure ._accordion>li')[index]).show();      //해당 파일 선택 표시
                $($('#totalSearch section.mapList.measure ._accordion>li>dl>dd')[index]).show();    //선택된 파일 상세 표시
                break ;
            case 1 :
                $('#totalSearch section.mapList.aerial').show();   //파일 창
                $('#totalSearch section.mapList.aerial ._accordion>li').hide();    //파일 타입 목록
                $('#totalSearch section.mapList.aerial').find('._accordion > li').removeClass('on');
                $($('#totalSearch section.mapList.aerial ._accordion>li')[0]).addClass('on');
                $($('#totalSearch section.mapList.aerial ._accordion>li')[0]).show();      //해당 파일 선택 표시
                $($('#totalSearch section.mapList.aerial ._accordion>li>dl>dd')[0]).show();    //선택된 파일 상세 표시
                $('.mapList.aerial .filter.range').hide();
                break ;
            case 2 :
                $('#totalSearch section.mapList.video').show();   //파일 창
                $('.mapList.video .filter.range').hide();
                break ;
            case 3 :
                $('#totalSearch section.mapList.dem').show();   //파일 창
                $('.mapList.dem .filter').hide();
                break ;
            case 4 :
                $('#totalSearch section.mapList.survey').show();   //파일 창
                $('#totalSearch section.mapList.survey ._accordion>li').hide();    //파일 타입 목록
                $('#totalSearch section.mapList.survey').find('._accordion > li').removeClass('on');
                $($('#totalSearch section.mapList.survey ._accordion>li')[0]).addClass('on');
                $($('#totalSearch section.mapList.survey ._accordion>li')[0]).show();      //해당 파일 선택 표시
                $($('#totalSearch section.mapList.survey ._accordion>li>dl>dd')[0]).show();    //선택된 파일 상세 표시
                $('.mapList.survey .filter').hide();
                break ;
            case 5 :
                $('#totalSearch section.mapList.onmap').show();   //파일 창
                $('#totalSearch section.mapList.onmap ._accordion>li').hide();    //파일 타입 목록
                $('#totalSearch section.mapList.onmap').find('._accordion > li').removeClass('on');
                $($('#totalSearch section.mapList.onmap ._accordion>li')[simple.settings.type]).addClass('on');
                $($('#totalSearch section.mapList.onmap ._accordion>li')[simple.settings.type]).show();      //해당 파일 선택 표시
                $($('#totalSearch section.mapList.onmap ._accordion>li>dl>dd')[simple.settings.type]).show();    //선택된 파일 상세 표시
                break ;
            case 6 :
                $('#totalSearch section.mapList.old').show();   //파일 창
                $('#totalSearch section.mapList.old ._accordion>li').hide();    //파일 타입 목록
                $('#totalSearch section.mapList.old').find('._accordion > li').removeClass('on');
                $($('#totalSearch section.mapList.old ._accordion>li')[simple.settings.type]).addClass('on');
                $($('#totalSearch section.mapList.old ._accordion>li')[simple.settings.type]).show();      //해당 파일 선택 표시
                $($('#totalSearch section.mapList.old ._accordion>li>dl>dd')[simple.settings.type]).show();    //선택된 파일 상세 표시
                $('.mapList.old .filter').hide();
                break ;
            case 7 :
                $('#totalSearch section.mapList.satellite').show();   //파일 창
                $($('#totalSearch section.mapList.satellite ._accordion>li')[0]).addClass('on');
                $($('#totalSearch section.mapList.satellite ._accordion>li')[0]).show();      //해당 파일 선택 표시
                $($('#totalSearch section.mapList.satellite ._accordion>li>dl>dd')[0]).show();    //선택된 파일 상세 표시
                break;
        }

        $('main.map.total').addClass('_resultOn _categoryOn _mapListOn');    //카테고리 항목 카운터를 표현해준다.
    },
    disableMenu1 : function() {
        var mapType = simple.mapType;
        //integ.noDataView(false);
        switch (mapType) {
            case 4 :
                $($('#totalControlPoint nav.category ul.map li')[0]).addClass('on');
                $('#totalControlPoint section.mapList.survey').show();   //파일 창
                $('#totalControlPoint section.mapList.survey ._accordion>li').hide();    //파일 타입 목록
                $('#totalControlPoint section.mapList.survey').find('._accordion > li').removeClass('on');
                $($('#totalControlPoint section.mapList.survey ._accordion>li')[0]).addClass('on');
                $($('#totalControlPoint section.mapList.survey ._accordion>li')[0]).show();      //해당 파일 선택 표시
                $($('#totalControlPoint section.mapList.survey ._accordion>li')[1]).show();      //해당 파일 선택 표시
                $($('#totalControlPoint section.mapList.survey ._accordion>li')[2]).show();      //해당 파일 선택 표시
                $($('#totalControlPoint section.mapList.survey ._accordion>li>dl>dd')[0]).show();    //선택된 파일 상세 표시
                $($('#totalControlPoint section.mapList.survey ._accordion>li>dl>dd')[0]).show();    //선택된 파일 상세 표시
                break ;
        }
        $('main.map.controlpoint').addClass('_categoryOn _mapListOn');    //카테고리 항목 카운터를 표현해준다.
    },

    search : function(value) {
        integ.clear();
        integ.downLoadObjectInit();   //다운로드 목록 초기화
        mapQuery.minx = value.minx;
        mapQuery.miny = value.miny;
        mapQuery.maxx = value.maxx;
        mapQuery.maxy = value.maxy;
        mapQuery.wkt = value.wkt;
        mapQuery.index.push(value.num);

        switch (simple.mapType) {
            case 0 :
                SIMPLE_MEASURE_API.search();
                break;
            case 1:
                SIMPLE_AIR_API.search();
                break;
            case 2:
                SIMPLE_PICTURE_API.search();
                break;
            case 3:
                SIMPLE_DEM_API.search();
                break;
            case 4:
                //SIMPLE_SURVEY_API.search1();
                SIMPLE_SURVEY_API.search();
                break;
            case 5:
                SIMPLE_ONMAP_API.search();
                break;
            case 6:
                SIMPLE_OLDMAP_API.search();
                //2026.06.08 안충현 주무관님 요청으로 종이지도 검색시 배경지도(종이지도) 호출 주석처리
                //OLDMAP_API.createOldLayer2();
                break;
            case 7:
                SIMPLE_SURVEY_API.search1();
                break;

        }

    },

    //STEP1
    mapCategory : function() {
        simple.popupOpen('.mapCategory');

    },

    //STEP 2
    mapOption : function() {
        var $mapOption = $('.popup.mask.mapOption').find('div.main.popup');
        var html = '';
        $mapOption.find('p.headline').siblings('label').remove();
        switch (simple.mapType) {
            case 0 :
                $mapOption.find('header.headline').text('수치지도 - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점 등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');
                html += '<label>';
                html += '<span class="text">수치지형도</span>';
                html += '<select>';
                html += '<option value="0">수치지형도1.0</option>';
                html += '<option value="3">수치지형도2.0</option>';
                html += '<option value="5">연속수치지형도</option>';
                html += '<option value="6">기본공간정보</option>';
                html += '<option value="1">토지특성도</option>';
                html += '<option value="2">토지이용현황도</option>';
                html += '<option value="4">연안해역기본도</option>';
                html += '<option value="12">국가기본도</option>';
                html += '</select>';
                html += '</label>';
                html += '<label>';
                html += '<span class="text">축척</span>';
                html += '<select>';
                html += '<option value="">축척을 선택해주세요</option>';
                html += '<option value="1000">1:1000</option>';
                html += '<option value="2500">1:2500</option>';
                html += '<option value="5000">1:5000</option>';
                html += '<option value="25000">1:25000</option>';
                html += '<option value="50000">1:50000</option>';
                html += '<option value="250000">1:250000</option>';
                html += '</select>';
                html += '</label>';
                $mapOption.find('p.headline').after(html);
                break ;
            case 1 :
                $mapOption.find('header.headline').text('항공사진 - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');
                html += '<label>';
                html += '<span class="text">촬영년도</span>';
                html += '<select>';
                $.each(AIR_API.years, function(index, item) {
                    html += '<option value="'+item+'">'+item+'년</option>';
                });
                html += '</select>';
                html += '</label>';
                $mapOption.find('p.headline').after(html);
                break ;
            case 2 :
                $mapOption.find('header.headline').text('정사영상 - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');
                html += '<label>';
                html += '<span class="text">촬영년도</span>';
                html += '<select>';
                $.each(PICTURE_API.years, function(index, item) {
                    html += '<option value="'+item+'">'+item+'년</option>';
                });
                html += '</select>';
                html += '</label>';
                $mapOption.find('p.headline').after(html);
                break ;
            case 3 :
                $mapOption.find('header.headline').text('공개DEM - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');
                html += '<label>';
                html += '<span class="text">제작년도</span>';
                html += '<select>';
                $.each(DEM_API.years, function(index, item) {
                    html += '<option value="'+item+'">'+item+'년</option>';
                });
                html += '</select>';
                html += '</label>';
                $mapOption.find('p.headline').after(html);
                break ;
            case 4 :
                $mapOption.find('header.headline').text('국가기준점 - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점 등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');
                html += '<label>';
                html += '<span class="text">점의종류</span>';
                html += '<select>';
                html += '<option value="">전체</option>';
                html += '<option value="1">삼각점</option>';
                html += '<option value="2">수준점</option>';
                html += '<option value="5">통합기준점</option>';
                html += '<option value="4">중력점</option>';
                html += '<option value="6">지자기점</option>';
                html += '<option value="3">위성기준점</option>';
                html += '</select>';
                html += '</label>';
                html += '<label>';
                html += '<span class="text">점의번호</span>';
                html += '<input type="text">';
                html += '</label>';
                $mapOption.find('p.headline').after(html);
                break ;
            case 5 :
                $mapOption.find('header.headline').text('온맵 - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점 등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');
                html += '<label>';
                html += '<span class="text">온맵</span>';
                html += '<select>';
                html += '<option value="0">도엽(정사영상)</option>';
                //html += '<option value="1">도엽(음영기복도)</option>';
                html += '</select>';
                html += '</label>';
                html += '<label>';
                html += '<span class="text">축척</span>';
                html += '<select>';
                html += '<option value="">축척을 선택해주세요</option>';
                html += '<option value="5000">1:5000</option>';
                html += '<option value="25000">1:25000</option>';
                html += '<option value="50000">1:50000</option>';
                html += '<option value="250000">1:250000</option>';
                html += '</select>';
                html += '</label>';
                html += '<label>';
                html += '<span class="text">공급년도</span>';
                html += '<select>';
                html += '<option value="">공급년도을 선택해주세요</option>';

                $.ajax({
                    url : "/ms/map/onSupplyYear.do",
                    type : "POST",
                    async:false,
                    contentType: "application/x-www-form-urlencoded; charset=UTF-8",
                    dataType : "json",
                    enctype : "UTF-8",
                    //timeout: 180000,
                    success : function(data) {
                        //setYear(data);
                        $.each(data.onYear, function(){
                            //데이터가 년도에 1이 섞여있다.
                            if(this.supplyYy != '1') {
                                html += '<option value="'+this.supplyYy+'">'+this.supplyYy+'</option>';
                            }
                        });
                    }
                });

                html += '</select>';
                html += '</label>';
                $mapOption.find('p.headline').after(html);
                break ;
            case 6 :
                $mapOption.find('header.headline').text('종이지도 - 검색항목 선택');
                $mapOption.find('p.headline').text('축척선택은 수치지도에 한하여 적용되며 항공사진, 기준점 등 축척별 제작대상이 아닌 항목에는 해당하지 않습니다');

                html += '<label>';
                html += '<span class="text">종이지도</span>';
                html += '<select>';
                html += '<option value="0">지형도</option>';
                html += '<option value="1">광복이전지형도</option>';
                html += '<option value="2">토지이용현황도</option>';
                html += '<option value="3">연안해역도</option>';
//              html += '<option value="4">지형도</option>';
                html += '<option value="4">음영지형도</option>';
                html += '</select>';
                html += '</label>';

                $mapOption.find('p.headline').after(html);
                break ;

        }

        simple.popupOpen('.mapOption');

    },

    //행정구역 및 도엽 선택 시
    mapStep4 : function(gbn) {
        var $mapOption = $('.popup.mask.simpleStep4').find('div.main.popup');
        var html = '';
        $('.popup.mask.simpleStep4').find('div.main.popup').find('p.headline').siblings('label').remove();
        //행정구역
        if(gbn == 'onDistrict')
        {
            //시도, 시군구 정보 가져오기
            getMainComboData(function(data){
                $mapOption.find('header.headline').text('행정구역 선택');
                html += '<label>';
                html += '<span class="text">시도</span>';
                html += '<select>';
                html += '<option value="">시도</option>';
                $.each(data.siList, function(){
                    html += '<option value="' + this.code + '" geom="'+this.geom+'">' + this.codeNm + '</option>';
                });

                html += '</select>';
                html += '</label>';

                html += '<label>';
                html += '<span class="text">시군구</span>';
                html += '<select>';
                html += '<option value="">시군구</option>';
                html += '</select>';
                html += '</label>';

                $mapOption.find('p.headline').after(html);

                $($('.popup.mask.simpleStep4 select')[0]).change(function(e) {
                    html = '';
                    var siCode = this.value;

                    $($('.popup.mask.simpleStep4 select')[1]).html(html);

                    html += '<option value="">시군구</option>';
                    $.each(data.guList, function(){
                        if(siCode == this.code.substring(0,2)) {
                            html += '<option value="' + this.code + '" geom="'+this.geom+'">' + this.codeNm + '</option>';
                        }
                    });
                    $($('.popup.mask.simpleStep4 select')[1]).append(html);
                });
                simple.popupOpen('.simpleStep4');
            });
        }

        if(gbn == 'onIndex')
        {
            //수치지도는 축척 선택시 바로 도엽검색으로 넘어간다
            if( (simple.settings.type >= 0 && simple.settings.type < 7) &&
            		simple.settings.scale != null && simple.settings.scale != ''){
                mapQuery.index_scale  = parseInt(simple.settings.scale);

                // 도엽별 줌레벨
                switch (parseInt(simple.settings.scale)) {
                    case 1000 :    //1:1,000
                        searchTools.indexTool.layer.setMinZoom(8);
                        break;
                    case 5000 :    //1:5,000
                        searchTools.indexTool.layer.setMinZoom(6);
                        break;
                    case 25000 :    //1:25,000
                        searchTools.indexTool.layer.setMinZoom(4);
                        break;
                    case 50000 :    //1:50,000
                        searchTools.indexTool.layer.setMinZoom(2);
                        break;
                    case 250000 :    //1:250,000
                        searchTools.indexTool.layer.setMinZoom(-1);
                        break;
                }
                map.getView().setZoom(Math.floor(map.getView().getZoomForResolution(parseInt(simple.settings.scale) / 700)));
                searchTools.indexTool.activate();
                searchTools.indexTool.layer.getSource().refresh();

            } else {
                $mapOption.find('header.headline').text('축척선택');
                html += '<label>';
                html += '<span class="text">축척</span>';
                html += '<select>';
                html += '<option value="">축척을 선택해주세요</option>';
                html += '<option value="1000">1:1000</option>';
                html += '<option value="2500">1:2500</option>';
                html += '<option value="5000">1:5000</option>';
                html += '<option value="25000">1:25000</option>';
                html += '<option value="250000">1:250000</option>';
                html += '</select>';
                html += '</label>';

                $mapOption.find('p.headline').after(html);
                simple.popupOpen('.simpleStep4');
            }
        }
    },

    //간편선택 팝업 오픈
    popupOpen : function(name) {
        $('.popup.mask'+name).show();
        $('body').removeClass('on');
        $('body').addClass('popupOn');
        $('.popup.mask'+name).find('footer.popup.function').show();
        $('.popup'+name+' section.popup').each(function() {
            $(this).height($(this).find('div.main.popup').innerHeight());
        });
    }
};

//간편검색 수치지도
var SIMPLE_MEASURE_API = {

    search : function() {
        var html = '';
        $($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text('(검색중)');
        $(":checkbox[name='cb_suchi']:checked").prop("checked", false);
        mark_step3_clear();
        MEASURE_API.downArray = [];
        MEASURE_API.nrmPrevewClear();
        MEASURE_API.searchEvent();

        mapQuery.searchSuchi(simple.settings.type, simple.settings.scale, null, function(datas) {

            if(datas.items.length != undefined && datas.items.length > 0) {

                $.each(datas.items, function(idx, item){
                    var gYear = nvl(item.gosiYer, '-');
                    if(gYear.length >= 4) {
                        gYear = gYear.substring(0, 4);
                    }

                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_suchi" ' +
                        'objid="'+item.objectid+'" ' +
                        'mapType="'+simple.settings.type+'" ' +
                        'minx="'+item.minx+'"  ' +
                        'miny="'+item.miny+'"  ' +
                        'maxx="'+item.maxx+'" ' +
                        'maxy="'+item.maxy+'" ' +
                        'wkt="'+item.wkt+'" ' +
                        'si="'+item.si+'" ' +
                        'gu="'+item.gu+'" ' +
                        'num="'+item.num+'" ' +
                        'nam="'+item.name+'" ' +
                        'scale="'+item.scale+'" ' +
                        'hisno="'+item.historyNo+'" ' +
                        'year="'+item.gosiYer+'" ' +
                        'fileext="'+item.fileExt+'">';
                    html += '<i></i> ('+item.name+')'+item.num+'</label>';
                    html += '<div class="function">';
                    
                    if(simple.settings.type == 12 || simple.settings.type == 2 || simple.settings.type == 4 || simple.settings.type == 5 || simple.settings.type == 6){
                    	
                    }else{
                    	if(simple.settings.type != 0 && simple.settings.type != 3) {
                    		html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    	}
                        html += '<button type="button" class="history">이력보기</button>';
                    }
                    html += '</div>';
                    html += '<ul class="info">';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>제작</dt>&nbsp;';
                    html += '<dd>'+gYear +'년</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>좌표체계</dt>&nbsp;';
                    html += '<dd>'+item.projection+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>축척</dt>&nbsp;';
                    html += '<dd>1:'+item.scale+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '</ul>';
                    html += '</li>';

                });

                $.each($('#totalSearch section.mapList.measure').find('li').find('.items'), function(menuIdx, menuItem) {
                    if($(this).closest('li').find('button').val() == simple.settings.type) {
                        $($('#totalSearch section.mapList.measure').find('._accordion').find('li')[menuIdx]).find('strong').text('('+datas.items.length+')');
                        $(menuItem).html(html);

                        // 축척 선택
                        if(simple.settings.scale != 'undefined' && simple.settings.scale != null){
                            $(this).closest('li').find('select').val(simple.settings.scale);
                        }
                    }
                });

                // 축척 변경시 수치지도 파일 목록 데이터를 가져온다.
                var $scaleSelect = $('#totalSearch section.mapList.measure ._accordion>li>dl>dt select');
                $scaleSelect.off('change');
                $scaleSelect.change(function() {
                    if (simple.settings.type != 'undefined' && simple.settings.type != null && simple.settings.type != '' &&
                        simple.settings.scale != 'undefined' && simple.settings.scale != null) {
                        type = $(this).closest('dt').find('button').val();
                        mapQuery.scale = $(this).val();
                        simple.settings.scale = $(this).val();
                        MEASURE_API.nrmPrevewClear();
                        MEASURE_API.completed(type, $(this));
                    }
                });

                //미리보기
                $('#totalSearch section.mapList.measure').find('.preview').click(function() {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    MEASURE_API.nrmSite($checkbox.attr('mapType'), $checkbox.attr('scale'), $checkbox.attr('num'));
                });

                //이력보기
                $('#totalSearch section.mapList.measure').find('.history').click(function() {
                	//다운로드 목록 초기화
                	integ.downLoadObjectInit();
                    MEASURE_API.popupInfo = "popup";
                    
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    var params = {
                        mapType : $checkbox.attr('mapType'),
                        minx : $checkbox.attr('minx'),
                        miny : $checkbox.attr('miny'),
                        maxx : $checkbox.attr('maxx'),
                        maxy : $checkbox.attr('maxy'),
                        wkt : $checkbox.attr('wkt'),
                        si : $checkbox.attr('si'),
                        gu : $checkbox.attr('gu'),
                        num : $checkbox.attr('num'),
                        nam : $checkbox.attr('nam'),
                        scale : $checkbox.attr('scale'),
                        hisno : $checkbox.attr('hisno')
                    };


                    mapQuery.searchSuchiHistory(params, function(historyDatas){
                        if(historyDatas.egovMapList == null) {
                            alertMsg('이력 데이터가 없습니다.');
                            return ;
                        }

                        historyDatas = historyDatas.egovMapList;

                        var html = '';
                        var productYearArr = [];
                        $.each(historyDatas, function(index, item) {
                            if(productYearArr.indexOf(item.productYear) == -1) {
                                productYearArr.push(item.productYear);
                            }
                        });
                        $.each(productYearArr, function(index1, item1) {
                            html += '<article>';
                            html += '<div class="scrollH" style="overflow-x:hidden;">';
                            html += '<table class="map" style="min-width: 400px;">';
                            html += '<caption class="mapReport">제작년도 '+item1+'년</caption>';
                            html += '<colgroup>';
                            html += '<col style="width: 30px;">';
                            html += '<col style="width: 30%;">';
                            html += '<col>';
                            html += '</colgroup>';
                            html += '<thead>';
                            html += '<tr>';
                            html += '<th><label><input type="checkbox" name="chkSuchiHistoryAll" onchange="fnHistoryDataCheckAll(this, '+item1+')" value="'+item1+'"><i></i></label></th>';
                            html += '<th>갱신일</th>';
                            html += '<th>갱신내용</th>';
                            html += '</tr>';
                            html += '<thead>';
                            html += '<tbody>';
                            $.each(historyDatas, function(index2, item2) {
                                if(item1 == item2.productYear) {
                                    var reason = item2.checkInReason;

                                    if(reason == null || reason == 'null') {
                                        reason = '없음';
                                    }

                                    html += '<tr>';
                                    html += '<td><label><input type="checkbox" name="chkSuchiHistoryNo" onchange="fnHistoryDataCheck(this)" ' +
                                        'objid="'+item2.objectid+'" ' +
                                        'mapType="'+simple.settings.type+'" ' +
                                        'minx="'+item2.minx+'"  ' +
                                        'miny="'+item2.miny+'"  ' +
                                        'maxx="'+item2.maxx+'" ' +
                                        'maxy="'+item2.maxy+'" ' +
                                        'num="'+item2.num+'" ' +
                                        'nam="'+item2.name+'" ' +
                                        'scale="'+item2.scale+'" ' +
                                        'hisno="'+item2.historyNo+'" ' +
                                        'historyNoDesc="'+item2.historyNoDesc+'" ' +
                                        'productYear="'+item2.productYear+'" ' +
                                        'projection="'+item2.projection+'" ' +
                                        'year="'+item2.gosiYer+'" ' +
                                        'value="'+item2.historyNo+'"><i></i></label></td>';
                                    html += '<td>'+item2.checkInDate+'</td>';
                                    html += '<td>'+reason+'</td>';
                                    html += '</tr>';
                                }
                            });
                            html += '</tbody>';
                            html += '</table>';
                            html += '</div>';
                            html += '</article>';
                        });

                        setModalPopup({
                            "title":"이력정보",
                            "body" : html,
                            "width" : 900,
                            "class":"mapHistory",
                            "buttons" : {
                                "버튼1" : {
                                    "func" : function() {
                                        historyOnlineDown();
                                    },
                                    "title" : "다운로드",
                                    "addTag" : "Strong"
                                },
                                "버튼2" : {
                                    "func" : function() {
                                        historyOfflineDown();
                                    },
                                    "title" : "오프라인 신청"
                                }
                            }

                        },$('.popup.mapHistory section.popup').each(function() {
                            $(this).height($(this).find('main.popup').innerHeight());
                        }));

                        modalIntercept = true;

                    });

                });

                $('input[name="cb_suchi"]').change(function(e) {
                    var obj = {};
                    obj.orderTp = $(this).attr('mapType');
                    obj.mapScale = $(this).attr('scale');
                    obj.mapNo = $(this).attr('num');
                    obj.mapName = $(this).attr('nam');
                    obj.mapHistoryNo = $(this).attr('hisno');
                    obj.mapKind = '';   //0 : 수치지형도, 1: 토지특성도, 2: 토지이용현황도, 3: 수치지도2.0, 4: 연안해역기본도" [1], 연속수치지도 [2], 기본공간정보 [1]
                    obj.ext = $(this).attr('fileext');

                    var type = simple.settings.type;
                    //mapKind 설정
                    if(type == '0' || type == '1' || type == '2' || type == '3' || type == '4') {
                        obj.mapKind = '0';
                    } else if(type == '5' ) {
                        obj.mapKind = '2';
                    } else {
                        obj.mapKind = '1';
                    }
                    //검색방법 설정
                    if(type == '5' || type == '6') {
                        obj.scaleCd = '21';
                        if(integ.searchForm == 1) { //행정구역
                            obj.orderTypeCd = '10';
                            obj.sido = '';
                            obj.sigungu = '';
                            if($(this).attr('gu') == 'all') {
                                obj.sido = gfn_set_rpad($(this).attr('si'), 10, '0');
                                obj.sigungu = 'all';
                            } else {
                                obj.sido = '0';
                                obj.sigungu = gfn_set_rpad($(this).attr('gu'), 10, '0');
                            }
                        } else if(integ.searchForm == 2 || integ.searchForm == 4) { //사각, 도엽
                            obj.orderTypeCd = '40';
                            obj.coordx = Math.floor(parseFloat($(this).attr('minx'))*10)/10 + ' ' + Math.floor(parseFloat($(this).attr('miny'))*10)/10;
                            obj.coordy = Math.floor(parseFloat($(this).attr('maxx'))*10)/10 + ' ' + Math.floor(parseFloat($(this).attr('maxy'))*10)/10;
                        } else if(integ.searchForm == 3) { //원
                            obj.orderTypeCd = '30';
                            var format = new OpenLayers.Format.WKT();
                            var v = format.read(mapQuery.wkt);
                            var rd = (parseFloat($(this).attr('maxx')) - parseFloat($(this).attr('minx')))/2;

                            //obj.coordx = Math.floor(v.geometry.getCentroid().x*100)/100 + ' ' + Math.floor(v.geometry.getCentroid().y*100)/100;
                            obj.coordx = Math.floor(v.geometry.getCentroid().x*100)/100;
                            //obj.coordy = Math.floor(parseFloat($(this).attr('maxx'))*10)/10 + ' ' + Math.floor(parseFloat($(this).attr('maxy'))*10)/10;
                            obj.coordy = Math.floor(v.geometry.getCentroid().y*100)/100
                            obj.radius = rd;
                        }
                    }
                    
                    //국가기본도
                    if(type == '12'){
                    	obj.wkt = $(this).attr('wkt');
                    	if(integ.searchForm == 1){
                    		
                    		obj.sido = '';
                    		obj.sigungu = '';
                    		if($(this).attr('gu') == 'all'){
                    			obj.sido = gfn_set_rpad($(this).attr('si'), 10, '0');
                                obj.sigungu = 'all';
                                obj.orderTypeCd = '11'; // 국가기본도 시도단위
                    		} else {
                    			obj.sido = '0';
                    			obj.sigungu = gfn_set_rpad($(this).attr('gu'), 10, '0');
                    			obj.orderTypeCd = '12'; //국가기본도 시군구단위
                    		}
                    	}else if(integ.searchForm == 2){
                    		obj.orderTypeCd = '40';
                    	}else if(integ.searchForm == 3){
                    		obj.orderTypeCd = '30';
                    	}else if(integ.searchForm == 4){ //도엽 단위, 국가기본도 제공X (추후 제공 필요시 작성)
                    		
                    	}
                    }

                    //체크시 다운로드 목록에 추가
                    if($(this).is(':checked') == true) {
                        if(integ.findDownLoadItemsIndex(1, obj) == -1) {
                            MEASURE_API.downArray.push(obj);
                        }
                    } else {    //해제시 다운로드목록에서 삭제
                        if(integ.findDownLoadItemsIndex(1, obj) != -1) {
                            MEASURE_API.downArray.splice(integ.findDownLoadItemsIndex(6, obj), 1);
                        }

                        if (!$(this).is(':checked')){
                        	MEASURE_API.nrmPrevewRemove($(this).attr('num'),$(this).attr('maptype'));
        				}
                    }

                    var ext = $(this).attr('fileext');
                    MEASURE_API.createLayer(type, ext);
                });


                $($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text('('+datas.items.length+')'); //지도별 건수
                simple.disableMenu();

            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }
        });
    }
};

var SIMPLE_AIR_API = {

    search : function() {
        var html = '';
        var $li = '';
        
        $('#totalSearch section.mapList.aerial').find('._accordion').html('');
        $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text('(검색중)');

        $('#fromAirYear').val(simple.settings.year);
        $('#toAirYear').val(simple.settings.year);

        mapQuery.searchAir(simple.settings.year, simple.settings.year, function (datas) {
            mapQuery.page.airUrl = datas.url;
            var totalCount = datas.items.length;
            if(totalCount > 0) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text('('+totalCount+')'); //지도별 건수

                //파일 헤더 목록 작업
                html = '';
                $li = $('<li>');
                html += '<dl>';
                html += '<dt><button type="button">'+datas.items[0].zoneYy+'년<strong> (0) </strong></button></dt>';
                html += '<dd style="display: none;"><ul class="items"></ul></dd>';
                html += '</dl>';
                $li.append(html);

                //li를 생성했기에 토글기능을 다시 넣어준다.
                $li.find('button').on('click', function(){
                    if($(this).closest('li').attr('class') == 'on') {
                        $(this).closest('li').removeClass('on');
                        $(this).closest('dt').next('dd').hide();
                    } else {
                        $(this).closest('li').addClass('on');
                        $(this).closest('dt').next('dd').show();
                    }
                });

                $('#totalSearch section.mapList.aerial').find('._accordion').append($li);

                $($('#totalSearch section.mapList.aerial').find('._accordion').find('button > strong')[0]).text('('+totalCount+')'); //각 년도별 건수

                //파일 상세 목록 작업
                html = '';
                $.each(datas.items, function(index, item){
                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_air" objid="'+item.objectid+'" zoneYy="'+item.zoneYy+'" zoneNam="'+item.zoneNam+'" zoneCode="'+item.zoneCode+'" phCourse="'+item.phCourse+'" phNum="'+item.phNum+'" minx="'+item.minx+'" miny="'+item.miny+'" maxx="'+item.maxx+'" maxy="'+item.maxy+'"><i></i>'+item.zoneNam+'</label>';
                    html += '<div class="function">';
                    html += '<button type="button" class="video">영상비교</button>&nbsp;';
                    html += '<button type="button" class="meta">메타정보</button>';
                    html += '</div>';
                    html += '<ul class="info">';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>위치</dt>&nbsp;';
                    html += '<dd>'+item.phCourse + '/' + item.phNum +'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '</ul>';
                    html += '</li>';

                });

                $($('#totalSearch section.mapList.aerial').find('li').find('.items')[0]).html(html);

                $('input[name="cb_air"]').change(function(e) {
                    var $checkbox = $(this);
                    var objid = $checkbox.attr('objid');
                    var zoneyy = $checkbox.attr('zoneyy');
                    
                    var iconOnStyle = new ol.style.Style({
                        image: new ol.style.Icon({
                            anchor: [0.5, 1],
                            anchorXUnits: 'fraction',
                            anchorYUnits: 'fraction',
                            scale: 0.7,
                            src: icon_on,
                        }),
                        text: new ol.style.Text({
                            font: '5px Verdana',
                            scale: (map.getView().getZoom() >= 9 ? 2 : 0),
                            text: "\n"+zoneyy,
                            fill: new ol.style.Fill({ color: 'yellow' }),
                            stroke: new ol.style.Stroke({ color: 'red', width: 3 })
                        })
                    });
                    
                    var iconOffStyle = new ol.style.Style({
                        image: new ol.style.Icon({
                            anchor: [0.5, 1],
                            anchorXUnits: 'fraction',
                            anchorYUnits: 'fraction',
                            scale: 0.7,
                            src: icon_off,
                        }),
                        text: new ol.style.Text({
                            font: '5px Verdana',
                            scale: (map.getView().getZoom() >= 9 ? 2 : 0),
                            text: "\n"+zoneyy,
                            fill: new ol.style.Fill({ color: 'white' }),
                            stroke: new ol.style.Stroke({ color: 'black', width: 3 })
                        })
                    });
                            
                    map.getLayers().forEach(function (layer, i){
                        if(layer.get('name') == 'combineSearch_step3_marker'){
                            var features = layer.getSource().getFeatures();
                            for (var i = 0, l = features.length; i < l; i++) {
                                if(features[i].get('objid') == objid){
                                    features[i].setStyle($checkbox.is(':checked') ? iconOnStyle : iconOffStyle);
                                    features[i].values_.checked = ($checkbox.is(':checked') ? true : false);
                                }
                            }
                        }
                    });
                    /*$.each($("div[name='airMarker']"), function(idx, item) {
                        if(objid == $($(item)[0]).attr('objid')) {
                            $($(item)[0]).find('img').attr('src', $checkbox.is(':checked') ? icon_on : icon_off);
                        }
                    });*/

                    var zonC = $(e.target).attr('zoneCode').substring(0, 6) + $(e.target).attr('zoneCode').substring(7, 11);
                    var course = $(e.target).attr('phCourse');

                    for (var i = course.length; course.length < 4; i++) {
                        course = '0' + course;
                    }

                    var phN = $(e.target).attr('phNum');
                    for (var i = phN.length; phN.length < 4; i++) {
                        phN = '0' + phN;
                    }
                    mark_step3_wms('air', zonC + course + phN, [$(e.target).attr('minx'), $(e.target).attr('miny'), $(e.target).attr('maxx'), $(e.target).attr('maxy')]);
                });

                //영상비교
                $('#totalSearch section.mapList.aerial').find('._accordion').find('.video').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    var zonC = $checkbox.attr('zoneCode').substring(0, 6) + $checkbox.attr('zoneCode').substring(7, 11);
                    var course = $checkbox.attr('phCourse');

                    for (var i = course.length; course.length < 4; i++) {
                        course = '0' + course;
                    }

                    var phN = $checkbox.attr('phNum');
                    for (var i = phN.length; phN.length < 4; i++) {
                        phN = '0' + phN;
                    }
                    popup_viewCompare_renew("(항공사진)" + $checkbox.attr('zoneYy') + " " + $checkbox.attr('zoneNam') + " " + $checkbox.attr('phCourse') + "코스 " + $checkbox.attr('phNum') + "영상", "air", zonC + course + phN, $checkbox.attr('minx'), $checkbox.attr('miny'), $checkbox.attr('maxx'), $checkbox.attr('maxy'));
                });

                //메타정보
                $('#totalSearch section.mapList.aerial').find('._accordion').find('.meta').click(function() {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    var objid = $checkbox.attr('objid');
                    var zonC = $checkbox.attr('zoneCode').substring(0, 6) + $checkbox.attr('zoneCode').substring(7, 11);
                    var course = $checkbox.attr('phCourse');

                    for (var i = course.length; course.length < 4; i++) {
                        course = '0' + course;
                    }

                    var phN = $checkbox.attr('phNum');
                    for (var i = phN.length; phN.length < 4; i++) {
                        phN = '0' + phN;
                    }
                    popup_airMeta_renew(objid, zonC + course + phN, $checkbox.attr('minx'), $checkbox.attr('miny'), $checkbox.attr('maxx'), $checkbox.attr('maxy'));
                });


                simple.disableMenu();
            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }
            
        });

        AIR_API.createLayer(simple.settings.year, simple.settings.year);   //항공사진 클릭시 레이어 생성
    }
};

var SIMPLE_PICTURE_API = {

    search : function() {
        gYearFlag = false;
        // var bounds = new OpenLayers.Bounds();
        var center = null;
        var fit = null;
        var html = '';
        $($('#totalSearch nav.category').find('ul.map').find('li')[2]).find('strong').text('(검색중)');

        $('#fromPictureYear').val(simple.settings.year);
        $('#toPictureYear').val(simple.settings.year);

        mapQuery.searchPicture(simple.settings.year, simple.settings.year, function (datas) {

            if(datas.items != undefined && datas.items.length > 0) {
            	mapQuery.page.airUrl = datas.url;

                $($('#totalSearch nav.category').find('ul.map').find('li')[2]).find('strong').text('('+datas.items.length+')'); //지도별 건수

                $.each(datas.items, function(idx, item){
                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_picture" objid="'+item.objectid+'" zoneYy="'+item.zoneYy+'" zoneNam="'+item.zoneNam+'" minx="'+item.minx+'" miny="'+item.miny+'" maxx="'+item.maxx+'" maxy="'+item.maxy+'" zoneCode="'+item.zoneCode+'" map5000Nu="'+item.map5000Nu+'"><i></i> '+item.zoneNam+'</label>';
                    html += '<div class="function">';
                    html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    html += '<button type="button" class="video">영상비교</button>&nbsp;';
                    html += '<button type="button" class="meta">메타정보</button>';
                    html += '</div>';
                    html += '<ul class="info">';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>촬영</dt>&nbsp;';
                    html += '<dd>'+item.zoneYy+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>위치</dt>&nbsp;';
                    html += '<dd>'+item.mapNam + '/' + item.fileNam+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '</ul>';
                    html += '</li>';

                    // bounds.extend(new OpenLayers.Bounds(item.minx, item.miny, item.maxx, item.maxy));
                    center = ol.extent.getCenter([parseFloat(item.minx),parseFloat(item.miny),parseFloat(item.maxx),parseFloat(item.maxy)])
                    fit = [parseFloat(item.minx),parseFloat(item.miny),parseFloat(item.maxx),parseFloat(item.maxy)];
                    mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy);

                });

                $('#totalSearch section.mapList.video').find('ul.items').html(html);

                // var zoom = map.getZoomForExtent(bounds);
                // map.setCenter(bounds.getCenterLonLat(), zoom - 1);
                map.getView().setCenter(center);
                map.getView().fit(fit);

                $('input[name="cb_picture"]').change(function(e) {
                    mark_step3_wms('ort', $(this).attr('zoneCode') + $(this).attr('map5000Nu'), [$(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')]);
                });

                //미리보기
                $('#totalSearch section.mapList.video').find('.items').find('.preview').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    PICTURE_API.tritVidoOrtSite($checkbox.attr('zoneCode'), $checkbox.attr('map5000Nu'));
                });

                //영상비교
                $('#totalSearch section.mapList.video').find('.items').find('.video').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    popup_viewCompare_renew("(정사영상)" + $checkbox.attr('zoneYy') + " " + $checkbox.attr('zoneNam'), "ort", $checkbox.attr('zoneCode') + $checkbox.attr('map5000Nu'), $checkbox.attr('minx'), $checkbox.attr('miny'), $checkbox.attr('maxx'), $checkbox.attr('maxy'));
                });

                //메타정보
                $('#totalSearch section.mapList.video').find('.items').find('.meta').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');

                    popup_pictureMeta_renew($checkbox.attr('objid'), $checkbox.attr('zoneCode') + $checkbox.attr('map5000Nu'), $checkbox.attr('minx'), $checkbox.attr('miny'), $checkbox.attr('maxx'), $checkbox.attr('maxy'));

                });

                simple.disableMenu();
            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }

        });
    }

};

var SIMPLE_DEM_API = {

    search : function() {
        var html = '';
        var bounds = null;
        var cbBound = null;

        $($('#totalSearch nav.category').find('ul.map').find('li')[3]).find('strong').text('(검색중)');

        mapQuery.searchDem(simple.settings.year, '', function(datas){
            if(datas.items != undefined && datas.items.length > 0) {

                $($('#totalSearch nav.category').find('ul.map').find('li')[3]).find('strong').text('('+datas.items.length+')'); //지도별 건수

                $.each(datas.items, function(idx, item){
                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_dem" ' +
                        'year="'+item.year+'" ' +
                        'mapName="'+item.nam+'" ' +
                        'minx="'+item.minx+'" ' +
                        'miny="'+item.miny+'" ' +
                        'maxx="'+item.maxx+'" ' +
                        'maxy="'+item.maxy+'" ' +
                        'sigu="'+item.sigu+'" ' +
                        'num="'+item.num+'"><i></i>'+item.year+' '+item.nam+'</label>';
                    html += '<div class="function">';
                    //html += '<button type="button" class="preview">미리보기</button>';
                    html += '</div>';
                    html += '</li>';

                    // bounds.extend(new OpenLayers.Bounds(item.minx, item.miny, item.maxx, item.maxy));
                    bounds = [item.minx, item.miny, item.maxx, item.maxy];
                    // 도엽 및 영역 표출
                    if(item.sigu != null || item.sigu != undefined) {
                        mark_step3_sigu(0, item.sigu);
                    } else {
                        mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy);
                    }

                });

                $('#totalSearch section.mapList.dem').find('ul.items').html(html);

                $('input[name="cb_dem"]').change(function(e) {
                    mark_step3_clear();
                    $(":checkbox[name='cb_dem']:checked").each(function(pi,po){
                        if($(this).attr('sigu') != null && $(this).attr('sigu') != 'undefined') {
                            mark_step3_sigu(0, $(this).attr('sigu'));
                        } else {
                            mark_step3_rect($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('mapName'));
                        }

                        if(cbBound == null) {
                            // cbBound = new OpenLayers.Bounds();
                            // cbBound.extend(new OpenLayers.Bounds($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')));
                            cbBound = [
                                parseFloat($(this).attr('minx')),
                                parseFloat($(this).attr('miny')),
                                parseFloat($(this).attr('maxx')),
                                parseFloat($(this).attr('maxy'))];
                        }
                    });

                });
                if(cbBound != null){
                    // var zoom = map.getZoomForExtent(cbBound);
                    // map.setCenter(cbBound.getCenterLonLat(), zoom);
                    map.getView().setCenter(cbBound);
                    map.getView().fit(cbBound);
                }

                simple.disableMenu();

            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }
        });
    }
};

var SIMPLE_SURVEY_API = {

    eventListner : false,

    search : function() {
        var html = '';
        searchDiv = true;
        gNcpFlag = false;
        $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('(검색중)');

        $('#lstNcpSearch').val('');
        $('#txtNcp').val('');

        mapQuery.searchNcp(simple.settings.type, simple.settings.name, function (datas) {

            if(datas.items != undefined && datas.items.length > 0) {

                $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('('+datas.items.length+')'); //지도별 건수
                datas.items.reverse();
                $.each(datas.items.reverse(), function(idx, item){
                    var disabled = '';

                    if(item.stKndNm != '삼각점' && item.stKndNm != '수준점' && item.stKndNm != '통합기준점') {
                        disabled = 'disabled';
                    }

                    html += '<li>';
                    html += '<label><input type="checkbox" '+disabled+' name="cb_tbncp"' +
                        'mapType="'+item.stKndNm+'" ' +
                        'nam="'+item.stKndNm+'" ' +
                        'ufid="'+item.ufid+'"  ' +
                        'x="'+item.pointX+'"  ' +
                        'y="'+item.pointY+'" ' +
                        'histSn="'+item.histSn+'" ' +
                        '><i></i> <i class="legend '+fnSurveyIconSet(item.stKndNm)+'">'+item.stKndNm+'</i>'+item.ctrlpntNm+'</label>';
                    html += '<div class="function">';
                    html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    html += '<button type="button" class="record">조서/고시보기</button>';
                    html += '</div>';
                    html += '</li>';
                    item.type = simple.settings.type;

                    SURVEY_API.createLayer(item);
                });

                $($('#totalSearch section.mapList.survey').find('li').find('.items')[0]).html(html);

                $($('#totalSearch section.mapList.survey').find('._accordion').find('button > strong')[0]).text('('+datas.items.length+')'); //각 년도별 건수

                $('input[name="cb_tbncp"]').change(function(e) {
                    if($(this).is(':checked') == true) {
                        var pointX = $(this).attr('x');
                        var pointY = $(this).attr('y');

                        // if ($(this).attr('type') == '3' && value.stKndNm === "위성기준점") {
                        //     var pntXSplit = value.pointX.split("-");
                        //     var pntYSplit = value.pointY.split("-");
                        //     var x = Number(pntXSplit[0])+(pntXSplit[1]/60)+(pntXSplit[2]/3600);
                        //     var y = Number(pntYSplit[0])+(pntYSplit[1]/60)+(pntYSplit[2]/3600);
                        //     var oCoord = new OpenLayers.LonLat(x,y);
                        //     var tCoord = oCoord.transform(EPSG4326, EPSG5179);
                        //     pointX = tCoord.lon;
                        //     pointY = tCoord.lat;
                        // }
                        // map.setCenter([pointX, pointY], 15);
                        map.getView().setCenter([Number(pointX), Number(pointY)]);
                        map.getView().setZoom(11);
                    }

                });

                //미리보기
                $('#totalSearch section.mapList.survey').find('.items').find('.preview').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    SURVEY_API.nationCtrlpntSite($checkbox.attr('mapType'), $checkbox.attr('x'), $checkbox.attr('y'));
                });

                //조서/고시이력보기
                $('#totalSearch section.mapList.survey').find('.items').find('.record').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    renew_popup_ncp($checkbox.attr('nam'), $checkbox.attr('ufid'), null, '1');
                });

                // 국가기준점 클릭 이벤트 활성화
                integ.eventMarkStep3Point(true);

                simple.disableMenu();
            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }

        });

    },

    search1 : function() {
        var html = '';
        searchDiv = true;
        gNcpFlag = false;
        $($('#totalControlPoint nav.category').find('ul.map').find('li')[4]).find('strong').text('(검색중)');
        //기준점 항목별 개수 초기화
        $($('#totalControlPoint section.mapList.survey').find('._accordion').find('button > strong')[0]).text('(0)');
        $($('#totalControlPoint section.mapList.survey').find('._accordion').find('button > strong')[1]).text('(0)');
        $($('#totalControlPoint section.mapList.survey').find('._accordion').find('button > strong')[2]).text('(0)');
        $('#lstNcpSearch').val('');
        $('#txtNcp').val('');
        $('#controlPointKeyword').val('');
        mapQuery.ncpName = null;

        mapQuery.searchNcp(simple.settings.type, simple.settings.name, function (datas) {

            if(datas.items != undefined && datas.items.length > 0) {

                $($('#totalControlPoint nav.category').find('ul.map').find('li')[0]).find('strong').text('('+datas.items.length+')'); //지도별 건수
                datas.items.reverse();
                $.each(datas.items.reverse(), function(idx, item){
                    var disabled = '';

                    if(item.stKndNm != '삼각점' && item.stKndNm != '수준점' && item.stKndNm != '통합기준점') {
                        disabled = 'disabled';
                    }

                    html += '<li>';
                    html += '<label><input type="checkbox" '+disabled+' name="cb_tbncp"' +
                        'mapType="'+item.stKndNm+'" ' +
                        'nam="'+item.stKndNm+'" ' +
                        'ufid="'+item.ufid+'"  ' +
                        'x="'+item.pointX+'"  ' +
                        'y="'+item.pointY+'" ' +
                        'histSn="'+item.histSn+'" ' +
                        '><i></i> <i class="legend '+fnSurveyIconSet(item.stKndNm)+'">'+item.stKndNm+'</i>'+item.ctrlpntNm+'</label>';
                    html += '<div class="function">';
                    html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    html += '<button type="button" class="record">조서/고시보기</button>';
                    html += '</div>';
                    html += '</li>';
                    item.type = simple.settings.type;

                    SURVEY_API.createLayer(item);
                });

                $($('#totalControlPoint section.mapList.survey').find('li').find('.items')[0]).html(html);

                $($('#totalControlPoint section.mapList.survey').find('._accordion').find('button > strong')[0]).text('('+datas.items.length+')'); //각 년도별 건수

                if(CP_SURVEY_API.eventListner == false) {
                    //클릭시 수치지도 파일 목록 데이터를 가져온다.
                    $('#totalControlPoint section.mapList.survey ._accordion>li>dl>dt button').click(function() {
                        if($(this).closest('li').attr('class') == 'on') {
                            $(this).closest('dl').find('dd').hide();
                            $(this).closest('li').removeClass('on');
                        } else {
                            $('#totalControlPoint nav.category').find('ul.map').find('li').removeClass('on');
                            $('#totalControlPoint section.mapList.survey ._accordion>li').removeClass('on');
                            $('#totalControlPoint section.mapList.survey ._accordion>li').find('dl dd').hide();
                            integ.clear();
                            if($(this).val() == '1') {
                                CP_SURVEY_API.searchGuk();
                            } else if($(this).val() == '2') {
                                CP_SURVEY_API.searchJi();
                            }
                        }
                    });
                    CP_SURVEY_API.eventListner = true;
                }

                $('input[name="cb_tbncp"]').change(function(e) {
                    if($(this).is(':checked') == true) {
                        var pointX = $(this).attr('x');
                        var pointY = $(this).attr('y');

                        if ($(this).attr('type') == '3' && value.stKndNm === "위성기준점") {
                            var pntXSplit = value.pointX.split("-");
                            var pntYSplit = value.pointY.split("-");
                            var x = Number(pntXSplit[0])+(pntXSplit[1]/60)+(pntXSplit[2]/3600);
                            var y = Number(pntYSplit[0])+(pntYSplit[1]/60)+(pntYSplit[2]/3600);
                            var oCoord = new OpenLayers.LonLat(x,y);
                            var tCoord = oCoord.transform(EPSG4326, EPSG5179);
                            pointX = tCoord.lon;
                            pointY = tCoord.lat;
                        }
                        map.setCenter([pointX, pointY], 15);
                    }

                });

                //미리보기
                $('#totalControlPoint section.mapList.survey').find('.items').find('.preview').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    SURVEY_API.nationCtrlpntSite($checkbox.attr('mapType'), $checkbox.attr('x'), $checkbox.attr('y'));
                });

                //조서/고시이력보기
                $('#totalControlPoint section.mapList.survey').find('.items').find('.record').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    renew_popup_ncp($checkbox.attr('nam'), $checkbox.attr('ufid'), null);
                });

                simple.disableMenu1();
            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }

        });

    }
};

var SIMPLE_ONMAP_API = {

    search : function() {
        var mapType = '';
        var html = '';
        var bounds = null;
        var cbBound  = null;
        $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('(검색중)');

        mapQuery.searchOnmap(simple.settings.type, simple.settings.scale, simple.settings.year, function(datas){

            var mapType = '';
            if(datas.items != undefined && datas.items.length > 0) {
                if(simple.settings.type == '0' && mapQuery.sigu != null) {
                    mapType = "Local_Js"; // 행정구역-정사영상
                }
                else if(simple.settings.type == '0') {
                    mapType = "OnMap_Js"; // 도엽-정사영상
                }
                else if(simple.settings.type == '1' && mapQuery.sigu != null) {
                    mapType = "Local_Yy"; // 행정구역-음영기복도
                }
                else if(simple.settings.type == '1') {
                    mapType = "OnMap_Yy"; // 도엽-음영기복도
                }
                else if(simple.settings.type == '2'){
                    mapType = 'User'; // 사용자 지정
                }

                $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('('+datas.items.length+')'); //지도별 건수

                $.each(datas.items, function(idx, item){
                	
                	var fileBlindnessName = '';
                	
                	if(item.blindness == 'red') {
                    	fileBlindnessName = '_적색'
                    } else if (item.blindness == 'green')  {
                    	fileBlindnessName = '_녹색'
                    } else if (item.blindness == 'blue')  {
                    	fileBlindnessName = '_청색'
                    } else {
                    	fileBlindnessName = '';
                    	item.blindness = 'emp';
                    }
                    
                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_onmap" ' +
                        'mapType="'+mapType+'" ' +
                        'num="'+item.num+'" ' +
                        'nam="'+item.name+'" ' +
                        'scale="'+item.scaleCode+'" ' +
                        'minx="'+item.minx+'"  ' +
                        'miny="'+item.miny+'"  ' +
                        'maxx="'+item.maxx+'" ' +
                        'maxy="'+item.maxy+'" ' +
                        'wkt="'+item.wkt+'" ' +
                        'sigu="'+item.sigu+'" ' +
                        'year="'+item.mnfctYear+'" '+
                        'blindness="'+item.blindness +'">';
                    html += '<i></i> ('+item.name+')'+item.num+fileBlindnessName+'</label>';
                    html += '<div class="function">';
                    html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    html += '<button type="button" class="meta">메타정보</button>';
                    html += '</div>';
                    html += '<ul class="info">';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>제작</dt>&nbsp;';
                    html += '<dd>'+item.mnfctYear +'년</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>좌표체계</dt>&nbsp;';
                    html += '<dd>'+item.ovalInfo+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>축척</dt>&nbsp;';
                    html += '<dd>1 : '+gfn_numberFormat(item.scale)+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '</ul>';
                    html += '</li>';

                    mark_step3_clear();

                    if(item.sigu && item.sigu != null) {
                        mark_step3_sigu(1, item.sigu);
                    } else if(!item.wkt || item.wkt == null) {
                        mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy, item.num);
                    } else {
                        mark_step3_geom(item.wkt);
                    }

                    if(bounds == null) {
                        bounds = [item.minx, item.miny, item.maxx, item.maxy, item.num];
                    }

                });

                $.each($('#totalSearch section.mapList.onmap').find('li').find('.items'), function(menuIdx, menuItem) {
                    if($(this).closest('li').find('button').val() == simple.settings.type) {
                        $($('#totalSearch section.mapList.onmap').find('._accordion').find('li')[menuIdx]).find('strong').text('('+datas.items.length+')');
                        $(menuItem).html(html);

                        // 축척 선택
                        if(simple.settings.scale != 'undefined' && simple.settings.scale != null){
                            $(this).closest('li').find('select').val(simple.settings.scale);
                        }
                    }
                });

                // 축척 변경시 온맵 목록 데이터를 가져온다.
                $('#totalSearch section.mapList.onmap ._accordion>li>dl>dt select').change(function() {
                    if(simple.settings.type != 'undefined' && simple.settings.type != null && simple.settings.type != '' &&
                        simple.settings.scale != 'undefined' && simple.settings.scale != null){
                        simple.settings.scale = $(this).val();
                        SIMPLE_ONMAP_API.search();
                    }
                });

                if(bounds != null){
                    map.getView().setCenter(ol.extent.getCenter(bounds));
                    map.getView().fit(bounds);
                }

                $('input[name="cb_onmap"]').change(function(e) {
                    var sigu = $(this).attr('sigu');
                    var wkt = $(this).attr('wkt');
                    var obj = {};
                    obj.type = $(this).attr('mapType');
                    obj.num = $(this).attr('num');
                    obj.name = $(this).attr('nam');
                    obj.minx = $(this).attr('minx');
                    obj.miny = $(this).attr('miny');
                    obj.maxx = $(this).attr('maxx');
                    obj.maxy = $(this).attr('maxy');
                    obj.year = $(this).attr('year');
                    obj.scale = $(this).attr('scale');
                    obj.blindness = $(this).attr('blindness');

                    if($(this).is(':checked') == true) {
                        if(integ.findDownLoadItemsIndex(6, obj) == -1) {
                            ONMAP_API.downArray.push(obj);
                        }
                    } else {    //해제시 다운로드목록에서 삭제
                        if(integ.findDownLoadItemsIndex(6, obj) != -1) {
                            ONMAP_API.downArray.splice(integ.findDownLoadItemsIndex(6, obj), 1);
                        }
                    }

                    mark_step3_clear();

                    $(":checkbox[name='cb_onmap']:checked").each(function(pi,po){
                        if(sigu != undefined && sigu != 'undefined') // 시구일 경우
                        {
                            mark_step3_sigu(sigu);
                        }
                        else if(wkt == undefined || wkt == 'undefined') // 도엽일 경우
                        {
                            mark_step3_rect($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('num'));
                        }
                        else // 사용자 지정일 경우
                        {
                            mark_step3_rect($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy'));
                        }

                        if(cbBound  == null) {
                            cbBound  = [parseFloat($(this).attr('minx')),
                                parseFloat($(this).attr('miny')),
                                parseFloat($(this).attr('maxx')),
                                parseFloat($(this).attr('maxy'))];
                        }

                        if(cbBound != null){
                            map.getView().setCenter(ol.extent.getCenter(cbBound));
                            map.getView().fit(cbBound);
                        }
                    });

                });

                //미리보기
                $('#totalSearch section.mapList.onmap').find('.items').find('.preview').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    ONMAP_API.onmapSite($checkbox.attr('minx'),$checkbox.attr('miny'),$checkbox.attr('maxx'),$checkbox.attr('maxy'));
                });

                //메타정보
                $('#totalSearch section.mapList.onmap').find('.items').find('.meta').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    popup_onmapMetaSimple($checkbox.attr('num'), $checkbox.attr('year'));
                });

                simple.disableMenu();
            } else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }
        });

    }
};

var SIMPLE_OLDMAP_API = {

    search : function() {
        var bounds = null;
        var cbBound = null;
        var html = '';
        var mark = '';
        var adjuDate, photoDate, printDate;

        $('#oldScalebox').val('');
        $('#oldFromYear').val('');
        $($('#totalSearch nav.category').find('ul.map').find('li')[6]).find('strong').text('(검색중)');

        mapQuery.searchOldmap(simple.settings.type, function (datas) {
            if(datas.items != undefined && datas.items.length > 0) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[6]).find('strong').text('('+datas.items.length+')');

                $.each(datas.items, function(idx, item){

                    adjuDate = $.trim(item.adjustmentdate) ? item.adjustmentdate + '년':'정보없음';
                    photoDate = $.trim(item.photographicdate) ? item.photographicdate + '년':'정보없음';
                    printDate = $.trim(item.printdate) ? item.printdate + '년':'정보없음';
                    
                    var blindness = '';
                    var blindnessdown = '';
                    if(item.blindness == 'red') {
                    	item.mapshtno = item.mapshtno + '_적색';
                    	item.mapcode = item.mapcode + '^' + item.blindness;
                    } else if(item.blindness == 'green') {
                    	item.mapshtno = item.mapshtno + '_녹색';
                    	item.mapcode = item.mapcode + '^' + item.blindness;
                    } else if(item.blindness == 'blue') {
                    	item.mapshtno = item.mapshtno + '_청색';
                    	item.mapcode = item.mapcode + '^' + item.blindness;
                    } else {
                    	blindness = '';
                    	blindnessdown = 'emp';
                    	item.mapcode = item.mapcode + '^' + blindnessdown;
                    }
                    
                    // 종이지도 종류 접었다 펼쳤을때 체크 해제 되는것 수정
                    /*if(integ.findDownLoadItemsIndex(7, item) != -1) {
                        checked = 'checked';
                    }*/

                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_oldmap" ' +
                        'mapCode="'+item.mapcode+'" ' +
                        'filepathlink="'+item.filepathlink+'" '+
                        'minx="'+item.minx+'"  ' +
                        'miny="'+item.miny+'"  ' +
                        'maxx="'+item.maxx+'" ' +
                        'maxy="'+item.maxy+'" ' +'">';
                    html += '<i></i> ('+item.mapname+')'+item.mapshtno+'</label>';
                    html += '<div class="function">';
                    //html += '<button type="button" class="preview">미리보기</button>
                    html += '<button type="button" class="meta">메타정보</button>';
                    html += '</div>';
                    html += '<ul class="info">';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>편집</dt>&nbsp;';
                    html += '<dd>'+adjuDate +'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>촬영</dt>&nbsp;';
                    html += '<dd>'+photoDate+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '<li>';
                    html += '<dl>';
                    html += '<dt>인쇄</dt>&nbsp;';
                    html += '<dd>'+printDate+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '</ul>';
                    html += '<div class="balloonContents">';
                    html += '<dl>';
                    html += '<dt>축척</dt>&nbsp;';
                    html += '<dd>1:'+gfn_numberFormat(item.scale)+'</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>편집</dt>&nbsp;';
                    html += '<dd>'+(item.adjustmentdate ? item.adjustmentdate + '년' : '정보없음')+'</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>촬영</dt>&nbsp;';
                    html += '<dd>'+(item.photographicdate ? item.photographicdate + '년' : '정보없음')+'</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>인쇄</dt>&nbsp;';
                    html += '<dd>'+(item.printdate ? item.printdate + '년' : '정보없음')+'</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>수정</dt>&nbsp;';
                    html += '<dd>'+(item.editingdate ? item.editingdate + '년' : '정보없음')+'</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>조사</dt>&nbsp;';
                    html += '<dd>'+(item.surveydate ? item.surveydate + '년' : '정보없음')+'</dd>';
                    html += '</dl>';
                    html += '</div>';
                    html += '</li>';

                    // 검색 결과들의 영역 지정
                    bounds = [item.minx, item.miny, item.maxx, item.maxy];
                    // 같은 도엽이 아니면 표시해준다.
                    if (mark != (item.minx + "," + item.miny + "," + item.maxx + "," + item.maxy)){
                        // 도엽 및 영역 표출
                        mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy);
                        mark = (item.minx + "," + item.miny + "," + item.maxx + "," + item.maxy);
                    }
                });



                $.each($('#totalSearch section.mapList.old').find('li').find('.items'), function(menuIdx, menuItem) {
                    if($(this).closest('li').find('button').val() == simple.settings.type) {
                        $(menuItem).html(html);
                        $($('#totalSearch section.mapList.old').find('._accordion').find('li')[menuIdx]).find('strong').text('('+datas.items.length+')');
                    }
                });

                $('input[name="cb_oldmap"]').change(function(e) {
                    mark_step3_clear();
                    var obj = {};
                    obj.codes = $(this).attr('mapcode');


                    if($(this).is(':checked') == true) {
                        if(integ.findDownLoadItemsIndex(7, obj) == -1) {
                            OLDMAP_API.downArray.push(obj);
                        }
                    } else {    //해제시 다운로드목록에서 삭제
                        if(integ.findDownLoadItemsIndex(7, obj) != -1) {
                            OLDMAP_API.downArray.splice(integ.findDownLoadItemsIndex(7, obj), 1);
                        }
                    }
                    
                    $(":checkbox[name='cb_oldmap']:checked").each(function (pi, po) {
                        mark_step3_rect($(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('num'));

                        if (cbBound == null) {
                            cbBound = [
                                parseFloat($(this).attr('minx')),
                                parseFloat($(this).attr('miny')),
                                parseFloat($(this).attr('maxx')),
                                parseFloat($(this).attr('maxy'))];
                        }
                        if(cbBound != null){
                            map.getView().setCenter(cbBound);
                            map.getView().fit(cbBound);
                        }
                    });
                });

                //메타정보
                $('#totalSearch section.mapList.old').find('.items').find('.meta').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    popup_oldmapView($checkbox.attr('filepathlink'));
                });

                map.getView().setCenter(ol.extent.getCenter(bounds));
                map.getView().fit(bounds);

                simple.disableMenu();
            }else {
                alertMsg('데이터가 없습니다.');
                simple.init();
            }
        });
    }
};

//수치지도의 타입 인덱스를 설정해준다.
function typeToIndex() {
    var index = null;
    //수치지도 타입 (수치1.0: 0, 토지: 1, 토지이용: 2, 수치2.0: 3, 연안: 4, 연속: 5, 기본공간정보: 6)
    if(simple.mapType == 0) {
        switch (simple.settings.type) {
            case "0" :
                index = 0;
                break
            case "1" :
                index = 4;
                break
            case "2" :
                index = 5;
                break
            case "3" :
                index = 1;
                break
            case "4" :
                index = 6;
                break
            case "5" :
                index = 2;
                break
            case "6" :
                index = 3;
                break
            case "12" :
            	index = 7;
            	break;
        }
    }

    return index;
}


//이력보기 전체선택 클릭 시
function fnHistoryDataCheckAll($this, year) {
    var strYear = year.toString();
    var $checkbox = $('input[name="chkSuchiHistoryNo"]');
    if($($this).is(':checked') == true) {


        $.each($checkbox, function() {
            if(strYear == $(this).attr('productyear')) {
                $(this).prop('checked', true);
                var obj = {};
                obj.orderTp = $(this).attr('mapType');
                obj.mapScale = $(this).attr('scale');
                obj.mapNo = $(this).attr('num');
                obj.mapName = $(this).attr('nam');
                obj.mapHistoryNo = $(this).attr('hisno');
                obj.mapKind = '';   //0 : 수치지형도, 1: 토지특성도, 2: 토지이용현황도, 3: 수치지도2.0, 4: 연안해역기본도" [1], 연속수치지도 [2], 기본공간정보 [1]

                //mapKind 설정
                obj.mapKind = '0';
                MEASURE_API.downArray.push(obj);
            }
        });

    } else {    //해제시 다운로드목록에서 삭제

        $.each($checkbox, function() {
            if(strYear == $(this).attr('productyear')) {
                $(this).prop('checked', false);
                var obj = {};
                obj.orderTp = $(this).attr('mapType');
                obj.mapScale = $(this).attr('scale');
                obj.mapNo = $(this).attr('num');
                obj.mapName = $(this).attr('nam');
                obj.mapHistoryNo = $(this).attr('hisno');
                obj.mapKind = '';   //0 : 수치지형도, 1: 토지특성도, 2: 토지이용현황도, 3: 수치지도2.0, 4: 연안해역기본도" [1], 연속수치지도 [2], 기본공간정보 [1]

                //mapKind 설정
                obj.mapKind = '0';
                MEASURE_API.downArray.splice(integ.findDownLoadItemsIndex(6, obj), 1);
            }
        });
    }

}