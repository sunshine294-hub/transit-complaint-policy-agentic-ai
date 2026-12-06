/***************************************************
 * 파일명 : csQuery.js
 * 설 명 : 국토정보 지도의 통합검색의 쿼리 기능을 정의
 *
 * 수정일         수정자           내용
 * ----------   -----------     ------------
 * 2015.11.30   개발팀 윤유한     최초작성
 *
 ****************************************************/

/**
 * 통합검색 쿼리 클래스
 */
var MapQuery = function(options) {

    // 요청 쿼리 url
    this.page = { query: { index: null, sigu: null, buffer: null,
            suchiCount: null, suchi: null, suchiHistory: null, suchiDmap: null, suchiGeom: null,
            surveyingCount: null, surveying: null,
            airCount: null, air: null, airYears: null,
            pictureCount: null, picture: null, pictureYears:null,
            demCount: null, dem: null, demYears: null,
            hnsdCount: null, hnsd: null,
            ncpCount: null, ncp: null, ncpName: null,
            onmapCount: null, onmap: null,
            oldmapCount: null, oldmap: null,
            airCompareCount: null, airCompare: null,
            siList: null, guData: null,
            indexNmList: null,
            index_scale:null
        },
        buy:{ suchi: null, suchiDmap: null, suchiGeom: null,
            surveying: null,
            air: null, picture: null, dem: null,
            ncp: null,
            onmap: null,
            oldmap: null
        },
        proxy: null,
        convertCoord: null,
        airUrl: null
    };

    // 검색 조건 정보
    this.minx = null;
    this.miny = null;
    this.maxx = null;
    this.maxy = null;
    this.wkt = null;
    this.index = [];
    this.sigu= null;
    this.ncpName= null;

    this.history = null; // 최신 검색

    $.extend(true, this, options);
};

/**
 * 생성자
 */
$.fn.MapQuery = function(options) {
    var mapQuery = new MapQuery(options);

    return mapQuery;
};

/**
 * 프로토 타입
 */
MapQuery.prototype = {

    /**
     * 좌표의 좌표계를 변환한다. (지원 좌표계: 4326, 5179)
     *
     * @param source 원본 좌표계
     * @param target 대상 좌표계
     * @param x X 좌표
     * @param y Y 좌표
     * @returns 변환된 X, Y 좌표
     */
    transform: function(source, target, x, y){

        // Proj4js.defs["EPSG:5179"] = "+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs";
        // Proj4js.defs["EPSG:5186"] = "+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs";
        // Proj4js.defs["EPSG:5185"] = "+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs";
        // Proj4js.defs["EPSG:5187"] = "+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs";
        // Proj4js.defs["EPSG:5188"] = "+proj=tmerc +lat_0=38 +lon_0=131 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs";

        // var oCoord = new OpenLayers.LonLat(x, y);
        // var tCoord = oCoord.transform(new OpenLayers.Projection(source), new OpenLayers.Projection(target));
        //
        // return {x:tCoord.lon, y:tCoord.lat};
        proj4.defs('EPSG:5174', '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43');
        proj4.defs('EPSG:5179', '+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs');
        proj4.defs('EPSG:5186', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
        proj4.defs('EPSG:5185', '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
        proj4.defs('EPSG:5187', '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
        proj4.defs('EPSG:5188', '+proj=tmerc +lat_0=38 +lon_0=131 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
        ol.proj.proj4.register(proj4);

        var coordination = ol.proj.transform([Number(x), Number(y)], source, target);
        return {x:coordination[0], y:coordination[1]};
    },

    /**
     * 다음 API 검색을 수행한다.
     *
     * @param isAddress 검색 방식(true: 지번/도로명 검색, false:키워드 검색)
     * @param keyword 검색어
     * @param fnc 콜백 함수
     */
    searchDaum: function(isAddress, keyword, fnc){
        var v = encodeURIComponent(keyword);
        var kakaourl = "";
        var kakaoapi = "22729361636acfd5d8e362066a5d52e8"; //추후 API키 입력을 위해 새로운 인자로 전달함.
        if(isAddress){
            kakaourl = 'https://dapi.kakao.com/v2/local/search/address.json?query='+ v;
        }else{
            kakaourl = 'https://dapi.kakao.com/v2/local/search/keyword.json?query='+ v;
        }
        var ajax = $.ajax({ url: kakaourl,
            type : "GET",
            headers: { 'Authorization': 'KakaoAK ' + kakaoapi},
            dataType : "json",
            timeout: 180000,
            success : function(data) {

                var cnt = isAddress ? data.meta.total_count : data.meta.total_count;
                if(!data || data == null){
                    fnc(null);
                }
                else if(!cnt || cnt == '0'){
                    fnc(null);
                }
                else{
                    //2019.07.30 kyw 특정주소 검색안되게 변경
                    var address1 = data.documents[0].address_name;
                    if(address1 == "인천 강화군 서도면 말도리 산 97"){
                        data.documents.splice(0, 1);
                    }

                    fnc(data);
                }
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchDaum (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchDaum (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 인덱스(도엽) 검색을 수행한다.
     *
     * @param index 도엽번호
     * @param indexName 도엽명
     * @param scale 도엽의 축척
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchIndex: function(index, indexName, scale, pageNo, fnc){

        var params = "";
        var currentPageNo = 0;
        if(index && index != null){
            params += "index=" + index;
        }

        if(indexName && indexName != null){

            if(params.length > 0)
                params += "&";

            params += "indexName=" + indexName;
        }

        if(params.length <= 0){

            fnc(null);
            return;
        }

        if(scale && scale != null){

            params += "&scale=" + scale;
        }
        if(pageNo && pageNo != null){

            currentPageNo = pageNo;
        }

        params += "&pageNo=" + currentPageNo;

        var ajax = $.ajax({ url : this.page.query.index,
            data: params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            async: false,
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchIndex (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchIndex (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 시구의 행정구역 검색을 수행한다.
     *
     * @param sigu 시구 코드
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchSigu: function(sigu, fnc){

        var params = 'sigu=' + sigu;

        var ajax = $.ajax({ url : this.page.query.sigu,
            data: params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSigu (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSigu (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 통합 검색을 수행한다.
     *
     * @param type 수행할 서비스 (1:수치지도, 2:항공사진, 3:정사영상, 4:공개DEM, 5:국가기준점, 6:온맵, 7:구지도, 8:측량역사, 9:영상비교, 10:북한수치지도, 11:공공측량)
     * @param minx min X 좌표 or X좌표
     * @param miny min Y 좌표 or Y좌표
     * @param miny max X 좌표
     * @param maxy max Y 좌표
     * @param wkt 공간 WKT
     * @param index index Num
     * @param sigu 시구코드
     * @param ncpName 기준점이름
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchCombine: function(type, minx, miny, maxx, maxy, wkt, index, sigu, ncpName, fnc){

        // 통합 검색 조건을 설정
        this.wkt = wkt;
        this.minx = minx;
        this.miny = miny;
        this.maxx = maxx;
        this.maxy = maxy;
        this.index = index;
        this.sigu = sigu;
        this.ncpName = ncpName;

        var url = '';
        var params = '';

        if(type && type != null){

            if(type == 1) // 수치
                url = this.page.query.suchiCount;
            else if(type == 2) // 항공영상
                url = this.page.query.airCount;
            else if(type == 3) // 정사사진
                url = this.page.query.pictureCount;
            else if(type == 4) // 공개DEM
                url = this.page.query.demCount;
            else if(type == 5) // 국가기준점
                url = this.page.query.ncpCount;
            else if(type == 6) // 온맵
                url = this.page.query.onmapCount;
            else if(type == 7) // 구지도
                url = this.page.query.oldmapCount;
            else if(type == 8) // 측량역사
                url = this.page.query.hnsdCount;
            else if(type == 9) // 영상비교
                url = this.page.query.airCompareCount;
            else if(type == 10)//북한수치지도
                url = this.page.query.nkmapDataCount;
            else if(type == 11) { //공공측량

                var min_5185;
                var max_5185;
                var min_5186;
                var max_5186;
                var min_5187;
                var max_5187;
                var min_5188;
                var max_5188;

                url = this.page.query.surveyingCount;


                if (integ.searchForm == 1 || integ.searchForm == 2  || integ.searchForm == 3) { //행정구역검색, 영역검색
                    //현재 선택한 영역정보
                    min_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', this.minx, this.miny);
                    max_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', this.maxx, this.maxy);
                    min_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', this.minx, this.miny);
                    max_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', this.maxx, this.maxy);
                    min_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', this.minx, this.miny);
                    max_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', this.maxx, this.maxy);
                    min_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', this.minx, this.miny);
                    max_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', this.maxx, this.maxy);

                } else { //포인트검색
                    var point = [mapQuery.minx, mapQuery.miny];

                    var circleCenter = new ol.Feature({
                        geometry: ol.geom.Polygon.fromCircle(new ol.geom.Circle(point, 500), 40)
                    });
                    var _currentBounds = circleCenter.getGeometry().getExtent();

                    /*

                                        var circleCenter = new ol.Feature({
                                            geometry: ol.interaction.Draw.createRegularPolygon(40,0)
                                        });
                                        var bounds = circleCenter.getGeometry().getExtent();
                                        console.log('bounds : ' + bounds);
                    */

                    min_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', _currentBounds[0], _currentBounds[1]);
                    max_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', _currentBounds[2], _currentBounds[3]);
                    min_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', _currentBounds[0], _currentBounds[1]);
                    max_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', _currentBounds[2], _currentBounds[3]);
                    min_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', _currentBounds[0], _currentBounds[1]);
                    max_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', _currentBounds[2], _currentBounds[3]);
                    min_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', _currentBounds[0], _currentBounds[1]);
                    max_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', _currentBounds[2], _currentBounds[3]);
                }
            }
            else{
                fnc(null);
                return;
            }
        }else {
            return;
        }

        var self = this;
        var ajax;

        if(type == 10){ //북한수치지도cnt
            ajax = $.ajax({ url : url,
                type : "POST",
                contentType: "application/x-www-form-urlencoded; charset=UTF-8",
                dataType : "json",
                enctype : "UTF-8",
                timeout: 180000,
                success : function(data) {

                    if(!data || data == null){
                        fnc(null);
                    }
                    else{

                        fnc(data);
                    }
                },
                fail : function (data){

                    if(data.readyState != 0 || data.status != 0){

                        if(!(data.status == 0 && data.statusText == 'abort'))
                            showMsg('관리자에게 다음사항을 문의하세요' +
                                'searchCombine (fail): ' + data.status + " - " + data.statusText);

                        fnc(null);
                    }
                },
                error : function(data){

                    if(data.readyState != 0 || data.status != 0){

                        if(!(data.status == 0 && data.statusText == 'abort'))
                            showMsg('관리자에게 다음사항을 문의하세요' +
                                'searchCombine (error): ' + data.status + " - " + data.statusText);

                        fnc(null);
                    }
                }
            });
        }else{

            params = this.getParams();
            if(params.length <= 0)
                return fnc(null);

            if (type == 11) { //공공측량 파라미터 셋팅

                //2020.11.26 브라우저별 URLSearchParams 메소드 지원안되는 오류로 수정
                var params = this.getParams();
                var chg_params = "";
                chg_params += '&minx_5185=' + min_5185.x;
                chg_params += '&miny_5185=' + min_5185.y;
                chg_params += '&maxx_5185=' + max_5185.x;
                chg_params += '&maxy_5185=' + max_5185.y;
                chg_params += '&minx_5186=' + min_5186.x;
                chg_params += '&miny_5186=' + min_5186.y;
                chg_params += '&maxx_5186=' + max_5186.x;
                chg_params += '&maxy_5186=' + max_5186.y;
                chg_params += '&minx_5187=' + min_5187.x;
                chg_params += '&miny_5187=' + min_5187.y;
                chg_params += '&maxx_5187=' + max_5187.x;
                chg_params += '&maxy_5187=' + max_5187.y;
                chg_params += '&minx_5188=' + min_5188.x;
                chg_params += '&miny_5188=' + min_5188.y;
                chg_params += '&maxx_5188=' + max_5188.x;
                chg_params += '&maxy_5188=' + max_5188.y;

                if ($("#surveying_searchVal").val()!="") {
                    chg_params += '&searchType=' + $("#surveying_searchType").val();
                    chg_params += '&searchVal=' + $("#surveying_searchVal").val();
                }
                params += chg_params;
            }else if(type == 1){
                var params = this.getParams();
                params += '&searchForm='+integ.searchForm;
            }

            //var self = this;
            ajax = $.ajax({ url : url,
                data : params,
                type : "POST",
                contentType: "application/x-www-form-urlencoded; charset=UTF-8",
                dataType : "json",
                enctype : "UTF-8",
                timeout: 180000,

                success : function(data) {

                    if(!data || data == null){
                        fnc(null);
                    }
                    else{

                        // if(data.item.name=="국가기준점"){
                        //    var	trns_lonlat = new OpenLayers.LonLat(self.minx, self.miny);
                        //    trns_lonlat.transform(EPSG5179,EPSG5174);
                        //    var	trns_lonlat1 = new OpenLayers.LonLat(self.maxx,self.maxy);
                        //    trns_lonlat1.transform(EPSG5179,EPSG5174);
                        //    var bbox = trns_lonlat.lat+','+trns_lonlat.lon+','+trns_lonlat1.lat+','+trns_lonlat1.lon;
                        //    WFSService_jijuk.getFeatureByBbox("F12",bbox,function(feautres){
                        //        feature = feautres;
                        //
                        //    });
                        // }
                        if(data.geom){

                            self.wkt = data.geom;
                            var format = new ol.format.WKT();
                            var vector = format.readGeometry(self.wkt);
                            var bound = vector.getExtent();
                            console.log(bound);
                            self.minx = bound.left;
                            self.miny = bound.bottom;
                            self.maxx = bound.right;
                            self.maxy = bound.top;
                        }

                        fnc(data);
                    }
                },
                fail : function (data){

                    if(data.readyState != 0 || data.status != 0){

                        if(!(data.status == 0 && data.statusText == 'abort'))
                            showMsg('관리자에게 다음사항을 문의하세요' +
                                'searchCombine (fail): ' + data.status + " - " + data.statusText);

                        fnc(null);
                    }
                },
                error : function(data){

                    if(data.readyState != 0 || data.status != 0){

                        if(!(data.status == 0 && data.statusText == 'abort'))
                            showMsg('관리자에게 다음사항을 문의하세요' +
                                'searchCombine (error): ' + data.status + " - " + data.statusText);

                        fnc(null);
                    }
                }
            });
        }
        return ajax;
    },

    /**
     * 수치지도 검색을 수행한다.
     *
     * @param type 수치지도 타입 (수치1.0: 0, 토지: 1, 토지이용: 2, 수치2.0: 3, 연안: 4, 연속: 5, 기본공간정보: 6)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchSuchi: function(type, scale, year, fnc){

        var params = this.getParams();
        params += "&type=" + type;

        if((scale && scale != null) || simple.settings.scale != null){ // 축척
            params += "&scale=" + (scale != null ? scale : simple.settings.scale);
        }

        /*if(gSuchiFlag == true){
        	params += "&scale=" + gScale;
        }*/

        if(year && year != null){ // 제작년도
            params += "&year=" + year;
        }


        var ajax = $.ajax({ url : this.page.query.suchi,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSuchi (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSuchi (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    }, searchSuchiHistory : function(params, fnc){
        var ajax = $.ajax({
            url : this.page.query.suchiHistory,
            data: params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSuchi (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSuchi (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 공공측량
     *
     * @param type (0:공공기준점 / 1:수치지도 / 2:지형현황도 / 3:지상기준점 / 4:수치주제도 / 5:기타)
     * @param searchType 검색구분
     * @param searchVal 검색값
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchSurveying: function(type, searchType, searchVal, fnc){

        var min_5185;
        var max_5185;
        var min_5186;
        var max_5186;
        var min_5187;
        var max_5187;
        var min_5188;
        var max_5188;

        if (integ.searchForm == 1 || integ.searchForm == 2  || integ.searchForm == 3) { //행정구역검색, 영역검색
            //현재 선택한 영역정보
            min_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', mapQuery.minx, mapQuery.miny);
            max_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', mapQuery.maxx, mapQuery.maxy);
            min_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', mapQuery.minx, mapQuery.miny);
            max_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', mapQuery.maxx, mapQuery.maxy);
            min_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', mapQuery.minx, mapQuery.miny);
            max_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', mapQuery.maxx, mapQuery.maxy);
            min_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', mapQuery.minx, mapQuery.miny);
            max_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', mapQuery.maxx, mapQuery.maxy);


        } else { //포인트검색
            var point = [mapQuery.minx, mapQuery.miny];

            var circleCenter = new ol.Feature({
                geometry: ol.geom.Polygon.fromCircle(new ol.geom.Circle(point, 500), 40)
            });
            var _currentBounds = circleCenter.getGeometry().getExtent();

            min_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', _currentBounds[0], _currentBounds[1]);
            max_5185 = mapQuery.transform('EPSG:5179', 'EPSG:5185', _currentBounds[2], _currentBounds[3]);
            min_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', _currentBounds[0], _currentBounds[1]);
            max_5186 = mapQuery.transform('EPSG:5179', 'EPSG:5186', _currentBounds[2], _currentBounds[3]);
            min_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', _currentBounds[0], _currentBounds[1]);
            max_5187 = mapQuery.transform('EPSG:5179', 'EPSG:5187', _currentBounds[2], _currentBounds[3]);
            min_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', _currentBounds[0], _currentBounds[1]);
            max_5188 = mapQuery.transform('EPSG:5179', 'EPSG:5188', _currentBounds[2], _currentBounds[3]);
        }

        //2020.11.26 브라우저별 URLSearchParams 메소드 지원안되는 오류로 수정
        var params = this.getParams();
        var chg_params = "";
        chg_params += '&minx_5185=' + min_5185.x;
        chg_params += '&miny_5185=' + min_5185.y;
        chg_params += '&maxx_5185=' + max_5185.x;
        chg_params += '&maxy_5185=' + max_5185.y;
        chg_params += '&minx_5186=' + min_5186.x;
        chg_params += '&miny_5186=' + min_5186.y;
        chg_params += '&maxx_5186=' + max_5186.x;
        chg_params += '&maxy_5186=' + max_5186.y;
        chg_params += '&minx_5187=' + min_5187.x;
        chg_params += '&miny_5187=' + min_5187.y;
        chg_params += '&maxx_5187=' + max_5187.x;
        chg_params += '&maxy_5187=' + max_5187.y;
        chg_params += '&minx_5188=' + min_5188.x;
        chg_params += '&miny_5188=' + min_5188.y;
        chg_params += '&maxx_5188=' + max_5188.x;
        chg_params += '&maxy_5188=' + max_5188.y;

        params += chg_params;
        params += "&type=" + type;

        if (searchType && searchType != null) {
            params += "&searchType=" + searchType;
        }

        if (searchVal && searchVal != null) {
            params += "&searchVal=" + searchVal;
        }

        var ajax = $.ajax({ url : this.page.query.surveying,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if (!data || data == null) {
                    fnc(null);
                } else if (data.length==0) {
                    fnc(null);
                } else {
                    fnc(data);
                }

            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if (!(data.status == 0 && data.statusText == 'abort')) {
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSurveying (fail): ' + data.status + " - " + data.statusText);
                    }

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSurveying (error): ' + data.status + " - " + data.statusText);
                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 항공사진 검색을 수행한다.
     *
     * @param sYear 시작년도
     * @param eYear 종료년도
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchAir: function(sYear, eYear, fnc){

        var params = this.getParams();
        params += "&sYear=" + sYear;
        params += "&eYear=" + eYear;
        //params += this.getDsParam();
        //showMsg(params);
        var ajax = $.ajax({ url : this.page.query.air,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            async : false,
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAir (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAir (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 항공사진 년도 검색을 수행한다.
     *
     * @param sYear 시작년도
     * @param eYear 종료년도
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchAirYear: function(sYear, eYear, fnc){

        var params = this.getParams();
        params += "&sYear=" + sYear;
        params += "&eYear=" + eYear;
        var ajax = $.ajax({ url : this.page.query.airYear,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            async : false,
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAir (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAir (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 정사영상 검색을 수행한다.
     *
     * @param sYear 시작년도
     * @param eYear 종료년도
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchPicture: function(sYear, eYear, fnc){

        var params = this.getParams();

        if(typeof(gYearFlag) != "undefined" && gYearFlag == true){
            params += "&sYear=" + gYear;
            params += "&eYear=" + gYear;
        } else {
            params += "&sYear=" + sYear;
            params += "&eYear=" + eYear;
        }

        var ajax = $.ajax({ url : this.page.query.picture,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchPicture (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchPicture (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 공개DEM 검색을 수행한다.
     *
     * @param year 년도
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchDem: function(toYear, fromYear, fnc){

        var params = this.getParams();

        if(toYear && toYear != null)
            params += "&toYear=" + toYear;
        
        if(fromYear && fromYear != null)
            params += "&fromYear=" + fromYear;

        var ajax = $.ajax({ url : this.page.query.dem,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchDem (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchDem (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },
    //지적기준점 검색 SIW 수정
    jijukNcp : function(type, fnc){

        var trns_lonlat_min = mapQuery.transform(EPSG5179, EPSG5174, this.minx, this.miny);
        var	trns_lonlat_max = mapQuery.transform(EPSG5179, EPSG5174, this.maxx, this.maxy);
/*
        console.log('minx : ' + this.minx);
        console.log('miny : ' + this.miny);
        console.log('maxx : ' + this.maxx);
        console.log('maxy : ' + this.maxy);
        console.log('trns_lonlat_min : ' + JSON.stringify(trns_lonlat_min));
        console.log('trns_lonlat_max : ' + JSON.stringify(trns_lonlat_max));
        */
        //영역 검색일때만 검색결과를 태우도록 함.
        if(!isNaN(trns_lonlat_min.x) && !isNaN(trns_lonlat_min.y)){
            var bbox = trns_lonlat_min.x+','+trns_lonlat_min.y+','+trns_lonlat_max.x+','+trns_lonlat_max.y;
            var feature="";
            var maxFeatures = "100";
            WFSService_jijuk.getFeatureByBbox(type,bbox,maxFeatures,function(feautres){
                fnc(feautres);
            });
        }else{
            setModalPopup({
                "title":"안내",
                "body" : "지적기준점은 영역 검색으로만 조회가 가능합니다. '간편지도 검색'에 인덱스, 영역, 반경 또는 행정구역을 클릭하여 검색을 진행해주세요.",
                "width" : 350,
                "height" : 130,
                "hideButton" : true,
                "class":"mapPreview"
            });

            return;
        }
    },



    /**
     * 국가 기준점 검색을 수행한다.
     *
     * @param type 기준점 타입
     * @param keyword 기준점 명칭
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchNcp: function(type, keyword, fnc){
        // 영역 검색 : searchDiv true, 일반검색
        if(searchDiv == true){
            if($.trim($('#txtSearchKeyword').val()).length > 0 && $("#searchNcp")[0].checked){
                this.ncpName = $.trim($('#txtSearchKeyword').val());
            }
        } else {
            if($.trim($('#txtSearchKeyword').val()).length > 0 && $("#searchNcp")[0].checked){
                this.ncpName = $.trim($('#txtSearchKeyword').val());
            } else if($.trim($('#txtSearchKeyword').val()).length > 0 && $("#searchIgn")[0].checked){
                // 도엽검색 searchIndexName true
                if(searchIndexName == true) {
                    this.ncpName = null;
                } else {
                    this.ncpName = $.trim($('#txtSearchKeyword').val());
                }
            }
        }

        var params = this.getParams();

        if(gNcpFlag == true){
            if(gNcp != "0"){
                params += "&type=" + gNcp;
            }
        } else {
            if(type && type.length > 0)
                params += "&type=" + type;
        }


        if(keyword && keyword.length > 0){
            var v = keyword;
            params += "&name=" + v;
        }

        var ajax = $.ajax({ url : this.page.query.ncp,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchNcp (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchNcp (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },


    /**
     * 온맵 검색을 수행한다.
     *
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchOnmap: function(type, scale, year, fnc){

        var params = this.getParams();
        params += '&type=' + type;

        if((scale && scale != null) || simple.settings.scale != null){ // 축척
            params += "&scale=" + (scale != null ? scale : simple.settings.scale);
        }

        if(year && year != null){
            params += '&year=' + year;
        }

        var ajax = $.ajax({ url : this.page.query.onmap,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchOnmap (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchOnmap (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 구지도 기준점 검색을 수행한다.
     *
     * @param type 구지도 타입 (구지도: 0, 해방이후지형도: 1)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchOldmap: function(type, fnc){

        var params = this.getParams();
        params += "&type=" + type;

        var ajax = $.ajax({ url : this.page.query.oldmap,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchOldmap (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchOldmap (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 측량역사 검색을 수행한다.
     *
     * @param type 측량역사 타입 (0:조선총독부 토지조사사업, 1:미군YUCCA사업, 2:국립건설연구소)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchHnsd: function(type, fnc){

        var params = this.getParams();
        params += '&type=' + type;

        var ajax = $.ajax({ url : this.page.query.hnsd,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchHnsd (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchHnsd (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 영상비교 검색을 수행한다.
     *
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchAirCompare: function(fnc){

        var params = this.getParams();

        var ajax = $.ajax({ url : this.page.query.airCompare,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAirCompare (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAirCompare (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 북한수치지도를 검색 수행한다.
     *
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchNkmData: function(searchKey, fnc){
        var ajax = $.ajax({ url : this.page.query.nkmapDataList,
            type : "POST",
            data : {"keyWorldArr":searchKey, "downList":"true"},
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAirCompare (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchAirCompare (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },


    /**
     * 대동여지도를 검색 수행한다.
     *
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    historyMapDataList : function( searchKey, fnc ) {
        var ajax = $.ajax({
            url : this.page.query.historyMapDataList,
            type : "POST",
            data : {"keyWorldArr" : searchKey, "downList" : "true"},
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function( data ) {

                if ( !data || data == null ) {
                    fnc (null);
                } else{
                    fnc(data);
                }
            },
            fail : function (data) {

                if ( data.readyState != 0 || data.status != 0 ) {
                    if (!(data.status == 0 && data.statusText == 'abort')) {
                        showMsg('관리자에게 다음사항을 문의하세요 searchAirCompare (fail): ' + data.status + " - " + data.statusText);
                    }

                    fnc(null);
                }
            },
            error : function(data) {

                if (data.readyState != 0 || data.status != 0) {

                    if (!(data.status == 0 && data.statusText == 'abort')) {
                        showMsg('관리자에게 다음사항을 문의하세요 searchAirCompare (error): ' + data.status + " - " + data.statusText);
                    }

                    fnc(null);
                }
            }
        });

        return ajax;
    },


    /**
     * 대동여지도를 검색 수행한다.
     *
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    daedongMapDataList : function( searchKey, fnc ) {
        var ajax = $.ajax({
            url : this.page.query.daedongMapDataList,
            type : "POST",
            data : {"keyWorldArr" : searchKey, "downList" : "true"},
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function( data ) {

                if ( !data || data == null ) {
                    fnc (null);
                } else{
                    fnc(data);
                }
            },
            fail : function (data) {

                if ( data.readyState != 0 || data.status != 0 ) {
                    if (!(data.status == 0 && data.statusText == 'abort')) {
                        showMsg('관리자에게 다음사항을 문의하세요 searchAirCompare (fail): ' + data.status + " - " + data.statusText);
                    }

                    fnc(null);
                }
            },
            error : function(data) {

                if (data.readyState != 0 || data.status != 0) {

                    if (!(data.status == 0 && data.statusText == 'abort')) {
                        showMsg('관리자에게 다음사항을 문의하세요 searchAirCompare (error): ' + data.status + " - " + data.statusText);
                    }

                    fnc(null);
                }
            }
        });

        return ajax;
    },



    /**
     * 수치지도 신청를 수행한다.
     *
     * @param types 종류 목록 (구분자: ,)
     * @param scales 축척 목록 (구분자: ,)
     * @param nos 도엽번호 목록 (구분자: ,)
     * @param names 도엽명 목록 (구분자: ,)
     * @param hisNos 이력번호 목록 (구분자: ,)
     * @param fncs 콜백함수 목록 (구분자: ,)
     * @return ajax contorl
     */
    buySuchi: function(types, scales, nos, names, hisNos, fnc){
        // /pd/shbtManage/shbtInsertNRM.do
        console.log("★ 1-1. 수치지형도, 수치지형도ver2.0, 토지이용현황도, 토지특성도, 연안해역기본도 장바구니 !!");
        console.log("★ types : " + types + ", scales : " + scales + ", nos : " + nos + ", names : " + names + ", hisNos : " + hisNos + ", fnc : " + fnc);
        var leng = types.split(',').length;
        var kinds = [];
        for(var i=0; i<leng; i++)
            kinds.push(0);

        var params = 'orderType=' + types;
        params += '&mapScale=' + scales;
        params += '&mapKind=' + kinds;
        params += '&mapNo=' + nos;
        params += '&mapName=' + names;
        params += '&mapHistoryNo=' + hisNos;
        console.log("★ 수치지도 장바구니 URL : " + this.page.buy.suchi + ", params : " + params);
        var ajax =  $.ajax({ url : this.page.buy.suchi,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                $('#mDownForm >').remove(); // form 초기화

                $(".loading").hide();
                $(".maskLayer").hide();

                var encOrderList = data.allDataMap.encOrderList.split(',');

                var unityOrderNo = data.allDataMap.unityOrderNo;
                var untOrderNo = document.createElement("input");
                untOrderNo.type = "hidden";
                untOrderNo.name = "unityOrderNo";
                untOrderNo.value = unityOrderNo;
                // console.log("★ unityOrderNo : " + unityOrderNo);
                $('#mDownForm').append(untOrderNo);

                for(var i = 0; i < encOrderList.length; i++) {
                    var orderList = document.createElement("input");
                    orderList.type = "hidden";
                    orderList.name = "orderList";
                    orderList.value = encOrderList[i];
                    // console.log("★ orderList : " + encOrderList[i]);
                    $('#mDownForm').append(orderList);
                }

                fnDownload();
            },
            fail : function (data){
                $(".loading").hide();
                $(".maskLayer").hide();

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buySuchi (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
                $(".loading").hide();
                $(".maskLayer").hide();

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buySuchi (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 연속수치지도 신청를 수행한다.
     *
     * @param data 타입에 대한 데이터
     * @param fncs 콜백함수
     * @return ajax contorl
     */
    buySuchiDmap: function(data, fnc){
        // URL : /pd/shbtManage/shbtInsertCtnuNRM.do
        // 영역(원) : scaleCd=21, orderTypeCd=30, coordx=968899.44, coordy=1903241.02, radius=436.7263863100088
        // 반경 : scaleCd=21, orderTypeCd=30, coordx=968184.06, coordy=1895439.84, radius=249.22933343000477

        // 인덱스(도엽) : scaleCd=21, orderTypeCd=40, coordx=949175.4 1944668.3(minx miny), coordy=951401.4 1947455.1(maxx maxy)
        // 영역(사각형) : scaleCd=21, orderTypeCd=40, coordx=961997.2 1905439.9(minx miny), coordy=962821.8 1906066(maxx maxy)
        // 영역(다각형) : scaleCd=21, orderTypeCd=40, coordx=958500.3 1901210(minx miny), coordy=961264.2 1903699.1(maxx maxy)
        // 상세검색 : scaleCd=21, orderTypeCd=40, coordx=957691 1918007.3(minx miny), coordy=959065.3 1918557.1(maxx maxy)

        // 행정구역 : scaleCd=21,21, orderTypeCd=10,10, sido=1100000000,0, sigungu=all,1114000000

        $.each(data, function(idx, obj) {
            console.log(obj);
        });
        console.log("★ 1-2. 연속수치지도 장바구니 !!");
        console.log("★ data : " + data + ", fnc : " + fnc);
        var params = '';
        var orderTypeCd = '';
        var scaleCd = '';
        var sidos = '';
        var sigungus = '';

        if(data.sido){ // 행정구역
            var leng = data.sido.split(',').length;
            for(var i = 0; i<leng; i++){

                var sigungu = data.sigungu.split(',')[i];
                var sido = data.sido.split(',')[i];
                if(sigungu == 'all'){
                    while(sido.length < 10)
                        sido += '0';
                }else{
                    sido = '0';
                    while(sigungu.length < 10)
                        sigungu += '0';
                }

                if(i == leng-1){
                    orderTypeCd += "10";
                    scaleCd += "21";
                    sidos += sido;
                    sigungus += sigungu;
                }else{
                    orderTypeCd += "10,";
                    scaleCd += "21,";
                    sidos += sido+',';
                    sigungus += sigungu+',';
                }
            }

            params += 'scaleCd='+scaleCd;
            params += '&orderTypeCd='+orderTypeCd;
            params += '&sido=' + sidos;
            params += '&sigungu=' + sigungus;

        }
        else if(data.minx){ // 사각형
            params += 'scaleCd=21';
            params += '&orderTypeCd=40';
            params += '&coordx=' + Math.floor(data.minx*10)/10 + " " + Math.floor(data.miny*10)/10;
            params += '&coordy=' + Math.floor(data.maxx*10)/10 + " " + Math.floor(data.maxy*10)/10;
        }
        else if(data.x){ // 원형
            params += 'scaleCd=21';
            params += '&orderTypeCd=30';
            params += '&coordx=' + Math.floor(data.x*100)/100;
            params += '&coordy=' + Math.floor(data.y*100)/100;
            params += '&radius=' + data.radius;
        }
        console.log("★ 연속수치지도 장바구니 URL : " + this.page.buy.suchiDmap + ", params : " + params);
        var ajax =  $.ajax({ url : this.page.buy.suchiDmap,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                $(".loading").hide();
                $(".maskLayer").hide();
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
                $(".loading").hide();
                $(".maskLayer").hide();

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buySuchiDmap (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
                $(".loading").hide();
                $(".maskLayer").hide();

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buySuchiDmap (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 기본공간정보 신청를 수행한다.
     *
     * @param data 타입에 대한 데이터
     * @param fncs 콜백함수
     * @return ajax contorl
     */
    buySuchiGeom: function(data, fnc){
        // /pd/shbtManage/shbtInsertGeomNRM.do
        // 영역(사각형) : scaleCd=21, orderTypeCd=40, coordx=961065.7 1907623.5(minx, miny), coordy=961615.5 1908249.6(maxx, maxy)
        console.log("★ 1-3. 기본공간정보 장바구니 !!");
        console.log("★ data : " + data + ", fnc : " + fnc);
        var params = '';
        var orderTypeCd = '';
        var scaleCd = '';
        var sidos = '';
        var sigungus = '';

        if(data.sido){ // 행정구역
            var leng = data.sido.split(',').length;
            for(var i = 0; i<leng; i++){

                var sigungu = data.sigungu.split(',')[i];
                var sido = data.sido.split(',')[i];
                if(sigungu == 'all'){
                    while(sido.length < 10)
                        sido += '0';
                }else{
                    sido = '0';
                    while(sigungu.length < 10)
                        sigungu += '0';
                }

                if(i == leng-1){
                    orderTypeCd += "10";
                    scaleCd += "21";
                    sidos += sido;
                    sigungus += sigungu;
                }else{
                    orderTypeCd += "10,";
                    scaleCd += "21,";
                    sidos += sido+',';
                    sigungus += sigungu+',';
                }
            }

            params += 'scaleCd='+scaleCd;
            params += '&orderTypeCd='+orderTypeCd;
            params += '&sido=' + sidos;
            params += '&sigungu=' + sigungus;

        }
        else if(data.minx){ // 사각형
            params += 'scaleCd=21';
            params += '&orderTypeCd=40';
            params += '&coordx=' + Math.floor(data.minx*10)/10 + " " + Math.floor(data.miny*10)/10;
            params += '&coordy=' + Math.floor(data.maxx*10)/10 + " " + Math.floor(data.maxy*10)/10;
        }
        else if(data.x){ // 원형
            params += 'scaleCd=21';
            params += '&orderTypeCd=30';
            params += '&coordx=' + Math.floor(data.x*100)/100;
            params += '&coordy=' + Math.floor(data.y*100)/100;
            params += '&radius=' + data.radius;
        }
        console.log("★ 기본공간정보 장바구니 URL : " + this.page.buy.suchiGeom + ", params : " + params);
        var ajax =  $.ajax({ url : this.page.buy.suchiGeom,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                $(".loading").hide();
                $(".maskLayer").hide();
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){
                $(".loading").hide();
                $(".maskLayer").hide();

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buySuchiDmap (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
                $(".loading").hide();
                $(".maskLayer").hide();

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buySuchiDmap (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 항공사진 신청를 수행한다.
     *
     * @param ids ids 목록 (구분자: ,)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    buyAir: function(ids, fnc){
        // ids : 1607008(objid)
        // /pd/shbtManage/shbtInsertTritVidoAir.do
        // params : airCartParam=1607008
        console.log("★ 2. 항공사진 장바구니 !!");
        console.log("★ ids : " + ids + ", fnc : " + fnc);
        console.log("★ 항공사진 장바구니 URL : " + this.page.buy.air + ", params : " + params);
        var params = 'airCartParam=' + ids;
        var ajax =  $.ajax({ url : this.page.buy.air,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyAir (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyAir (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 정사영상 신청를 수행한다.
     *
     * @param ids ids 목록 (구분자: ,)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    buyPicture: function(ids, fnc){
        // ids : 123671(objid)
        // /pd/shbtManage/shbtInsertTritVidoOrt.do
        // params : ortCartParam=123671
        console.log("★ 3. 정사영상 장바구니 !!");
        console.log("★ ids : " + ids + ", fnc : " + fnc);
        console.log("★ 정사영상 장바구니 URL : " + this.page.buy.picture + ", params : " + params);
        var params = 'ortCartParam=' + ids;
        var ajax =  $.ajax({ url : this.page.buy.picture,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyPicture (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyPicture (error): ' + data.status + " - " + data.statusText);
                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 국가 기준점 신청를 수행한다.
     *
     * @param ufids ufid 목록 (구분자: ,)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    buyNcp: function(ufids, fnc){
        // ufids : 0100002520927010081731(ufid)
        // /pd/shbtManage/shbtInsertNationCtrlpnt.do
        // params : ufid=0100002520927010081731
        console.log("★ 5-1. 측량기준점(국가기준점) 장바구니 !!");
        console.log("★ ufids : " + ufids + ", fnc : " + fnc);
        console.log("★ 측량기준점(국가기준점) 장바구니 URL : " + this.page.buy.ncp + ", params : " + params);
        var params = 'ufid=' + ufids;
        var ajax =  $.ajax({ url : this.page.buy.ncp,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyNcp (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyNcp (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 공개DEM 신청를 수행한다.
     *
     * @param types 신청 형식 (index:도엽별, bound:지역별)
     * @param years 년도 목록 (구분자: ,)
     * @param nums 도엽번호 목록 (구분자: ,)
     * @param names 지역명 목록 (구분자: ,)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    buyDem: function(types, years, nums, names, fnc){
        // types : index(maptype), years : 2014(year), nums : 37713(num), names : 용인(mapname)
        // /pd/shbtManage/shbtInsertTritVidoDem.do
        // params : downloadType=index, mapNum=37713, mapName=용인, zoneYy=2014
        console.log("★ 4. 공개DEM 장바구니 !!");
        console.log("★ types : " + types + ", years : " + years + ", nums : " + nums + ", names : " + names + ", fnc : " + fnc);
        var params = 'downloadType=' + types;
        params += '&mapNum=';
        if(nums && nums != null)
            params += nums;
        params += '&mapName=';
        if(names && names != null)
            params += names;
        params += '&zoneYy=';
        if(years && years != null)
            params += years;
        console.log("★ 공개DEM 장바구니 URL : " + this.page.buy.dem + ", params : " + params);
        var ajax =  $.ajax({ url : this.page.buy.dem,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyDem (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyDem (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 온맵 신청를 수행한다.
     *
     * @param types 신청 형식 (Local_Js:행정구역-정사영상, Local_Yy:행정구역-음영기복도, OnMap_Js:도엽-정사영상, OnMap_Yy:도엽-음영기복도, User:사용자지정) (구분자: ,)
     * @param nums 도엽번호 목록 (구분자: ,)
     * @param names 도엽명 목록 (구분자: ,)
     * @param minxs 최소X좌표 목록 (구분자: ,)
     * @param minys 최소Y좌표 목록 (구분자: ,)
     * @param maxxs 최대X좌표 목록 (구분자: ,)
     * @param maxys 최대Y좌표 목록 (구분자: ,)
     * @param years 공급년도 목록 (구분자: ,)
     * @param scales 축척 목록 (구분자: ,)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    buyOnmap: function(types, nums, names, minxs, minys, maxxs, maxys, years, scales, fnc){
        // types : OnMap_Js(maptype), nums : 37713033(num), names : 용인(nam), years : 2017(year), scales : BAAAE00003(scale), minxs : 204441.88024507777, minys : 505650.73795184214, maxxs : 206660.49167326197, maxys : 508447.20384231594
        // /pd/shbtManage/shbtInsertOnMap.do
        // params : datClSe=OnMap_Js, scSe=BAAAE00003, locgovSe=, mapDmcNo=37713033, mapDmcNm=용인, supplyYy=2017
        console.log("★ 6. 온맵 장바구니 !!");
        console.log("★ types : " + types + ", nums : " + nums + ", names : " + names + ", minxs : " + minxs + ", minys : " + minys + ", maxxs : " + maxxs + ", maxys : " + maxys + ", years : " + years + ", scales : " + scales + ", fnc : " + fnc);
        var params = '';
        params += 'datClSe=' + types;
        params += '&scSe=' + scales;

        var typeList = types.split(',');
        if(typeList[0] == 'User'){ // 사용자

            params += '&wstBndryCrdnt=' + minxs;
            params += '&eastBndryCrdnt=' + maxxs;
            params += '&southBndryCrdnt=' + minys;
            params += '&nrthBndryCrdnt=' + maxys;
        }
        else{ // 도엽, 행정구역

            if(typeList[0].indexOf('Local') >= 0){ // 행정구역
                params += '&locgovSe=' + nums;
                params += '&mapDmcNo=';
            }
            else{ // 도엽
                params += '&locgovSe=';
                params += '&mapDmcNo=' + nums;
            }

            params += '&mapDmcNm=' + names;
            params += '&supplyYy=' + years;
        }
        console.log("★ 온맵 장바구니 URL : " + this.page.buy.onmap + ", params : " + params);
        var ajax =  $.ajax({ url : this.page.buy.onmap,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyOnmap (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyOnmap (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 구지도 신청를 수행한다.
     *
     * @param codes code 목록 (구분자: ,)
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    buyOldmap: function(codes, fnc){
        // codes : A201637713(mapcode)
        // /pd/shbtManage/shbtInsertOldMap.do
        // params : mapCode=A201637713
        console.log("★ 7. 구지도 장바구니 !!");
        console.log("★ codes : " + codes + ", fnc : " + fnc);
        console.log("★ 구지도 장바구니 URL : " + this.page.buy.oldmap + ", params : " + params);
        var params = 'mapCode=' + codes;
        var ajax =  $.ajax({ url : this.page.buy.oldmap,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyOldmap (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'buyOldmap (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 포인트의 버퍼를 적용한다.
     *
     * @param x X좌표
     * @param y Y좌표
     * @param buffer buffer
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getBuffer: function(x, y, buffer, fnc){

        var params = 'x=' + x + '&y=' + y;
        if(!buffer || buffer == null){

            fnc({items: [{minx:x, miny:y}]});
            return;
        }

        params += '&buffer=' + buffer;

        var ajax = $.ajax({ url : this.page.query.buffer,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getBuffer (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getBuffer (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 행정 시 목록을 가져온다.
     *
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getSiList: function(fnc){

        var ajax = $.ajax({ url : this.page.query.siList,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getSiList (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getSiList (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 행정 구를 가져온다.
     * @param code 시코드
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getGuData: function(code, fnc){

        var param ={code:code};
        var ajax = $.ajax({ url : this.page.query.guData,
            data : param,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success: function(data){
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getGuData (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getGuData (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 도엽 명 목록을 가져온다.
     *
     * @param scale 도엽 축척
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getIndexNmList: function(scale, fnc){

        var param = "scale=" + scale;

        var ajax = $.ajax({ url : this.page.query.indexNmList,
            data : param,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getIndexNmList (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getIndexNmList (error): ' + data.status + " - " + data.statusText);
                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 공개DEM 이력 년도를 가져온다.
     *
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getDemYears: function(fnc){

        var ajax = $.ajax({ url : this.page.query.demYears,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getDemYears (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getDemYears (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 항공사진 이력 년도를 가져온다.
     *
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getAirYears: function(fnc){

        var ajax = $.ajax({ url : this.page.query.airYears,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getAirYears (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getAirYears (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 정사영상 이력 년도를 가져온다.
     *
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    getPictureYears: function(fnc){

        var ajax = $.ajax({ url : this.page.query.pictureYears,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getPictureYears (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'getPictureYears (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 국가기준점의 좌표를 변환한다.
     *
     * @param type 타입 ( 1:위경도-GRS80, 2:위경도-Bessel, 3:TM-GRS80-동부, 4:TM-GRS80-중부, 5:TM-GRS80-서부, 6:TM-GRS80-동해)
     * @param x  X좌표
     * @param y Y 좌표
     * @param fnc 콜백 함수
     * @return ajax contorl
     */
    convertCoord: function(type, x, y, fnc){

        var param = 'url=' + this.page.convertCoord;
        if(type == 1)
            param += '&srcCRS=utmk&dstCRS=LLG&srcELP=&dstELP=GRS80';
        if(type == 2)
            param += '&srcCRS=utmk&dstCRS=LLB&srcELP=&dstELP=Bessel';
        if(type == 3)
            param += '&srcCRS=utmk&dstCRS=TME&srcELP=&dstELP=GRS80';
        if(type == 4)
            param += '&srcCRS=utmk&dstCRS=TMM&srcELP=&dstELP=GRS80';
        if(type == 5)
            param += '&srcCRS=utmk&dstCRS=TMW&srcELP=&dstELP=GRS80';
        if(type == 6)
            param += '&srcCRS=utmk&dstCRS=TMS&srcELP=&dstELP=GRS80';

        param += '&pos=' + encodeURIComponent(y + '+' + x);

        var ajax = $.ajax({ url : this.page.proxy,
            data : param,
            type : "GET",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "xml",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if($(data).find("Output").find("pos").length > 0)
                    fnc($(data).find("Output").find("pos").text().split(' '));
                else
                    fnc(null);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'convertCoord (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'convertCoord (error): ' + data.status + " - " + data.statusText);
                    fnc(null);
                }
            }
        });

        return ajax;
    },

    /**
     * 통합 검색 요청 파라미터를 가져온다.
     *
     * @return 요청 파라미터 문자열
     */
    getParams: function(){

        var params = '';
        if(this.minx && this.minx != null){
            if(params.length > 0)
                params += '&';
            params += 'minx=' + this.minx;
        }

        if(this.miny && this.miny != null){
            if(params.length > 0)
                params += '&';
            params += 'miny=' + this.miny;
        }

        if(this.maxx && this.maxx != null){
            if(params.length > 0)
                params += '&';
            params += 'maxx=' + this.maxx;
        }

        if(this.maxy && this.maxy != null){
            if(params.length > 0)
                params += '&';
            params += 'maxy=' + this.maxy;
        }

        if(this.index && this.index != null){
            if(params.length > 0)
                params += '&';
            params += 'index=' + this.index;
        }

        if(this.sigu && this.sigu != null){
            if(params.length > 0)
                params += '&';
            params += 'sigu=' + this.sigu;
        }
        else if(this.wkt && this.wkt != null){
            if(params.length > 0)
                params += '&';
            params += 'wkt=' + this.wkt;
        }
        if(this.history && this.history != null){
            if(params.length > 0)
                params += '&';

            params += 'history=' + (this.history?'1':'0');
        }
        if(this.ncpName && this.ncpName != null){
            if(params.length > 0)
                params += '&';
            params += 'ncpName=' + this.ncpName;
        }

        if(this.scale && this.scale != null){
            if(params.length > 0)
                params += '&';
            params += 'scale=' + this.scale;

        }

        return params;

    },

    /**
     * 통합 검색 요청 파라미터를 초기화한다.
     */
    clear: function(){

        this.wkt = null;
        this.minx = null;
        this.miny = null;
        this.maxx = null;
        this.maxy = null;
        this.index = [];
        this.sigu = null;

        this.history = null;
        this.scale = null;
        this.index_scale = null;
        this.ncpName = null;
    },

    searchNcpName: function(ncpName, fnc){
        this.clear();
        var params = "";
        if(ncpName && ncpName != null){
            params += "ncpName=" + ncpName;
            this.ncpName = ncpName;
        }

        if(params.length <= 0){

            fnc(null);
            return;
        }
        var ajax = $.ajax({ url : this.page.query.ncpCount,
            data: params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                if(!data || data == null){
                    fnc(null);
                }
                else{


                    fnc(data);
                }
            },
            fail : function (data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchIndex (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){
            	loading(false);
                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchIndex (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },
    searchSuchi2: function(type, scale, year, fnc){

        var params = this.getParams();
        params += "&type=" + type;

        if(scale && scale != null){
            params += "&scale=" + scale;
        }

        if(year && year != null){
            params += "&year=" + year;
        }

        var ajax = $.ajax({ url : this.page.query.suchi,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSuchi (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchSuchi (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    },
    //맞춤형 장바구니 등록
    searchCustom: function(data, fnc){
        console.log("★ 1-4. 맞춤형지도 장바구니 !!");
        console.log("★ data : " + data + ", fnc : " + fnc);
        // this.wkt =  minx +" "+miny+","+maxx+" "+miny+","+maxx+" "+maxy+","+minx+" "+maxy+","+minx+" "+miny;
        var params = '';
        var orderTypeCd = '';
        var scaleCd = '';
        var sidos = '';
        var sigungus = '';

        if(data.sido){ // 행정구역
            var leng = data.sido.split(',').length;
            for(var i = 0; i<leng; i++){

                var sigungu = data.sigungu.split(',')[i];
                var sido = data.sido.split(',')[i];
                if(sigungu == 'all'){
                    while(sido.length < 10)
                        sido += '0';
                }else{
                    sido = '0';
                    while(sigungu.length < 10)
                        sigungu += '0';
                }

                if(i == leng-1){
                    orderTypeCd += "10";
                    scaleCd += "21";
                    sidos += sido;
                    sigungus += sigungu;
                }else{
                    orderTypeCd += "10,";
                    scaleCd += "21,";
                    sidos += sido+',';
                    sigungus += sigungu+',';
                }
            }
            params += 'scaleCd='+scaleCd;
            params += '&orderTypeCd='+orderTypeCd;
            params += '&sido=' + sidos;
            params += '&sigungu=' + sigungus;

        }
        else if(data.order==20){ // 도엽
            if(data.index.length==8){
                params += 'orderTypeCd=20';
                params += '&index='+data.index;
                params += '&step_cd=10';
            }
            else{
                params += 'scaleCd=21';
                params += '&orderTypeCd=30';
                params += '&step_cd=10';
            }


            // params += '&coordx=' + Math.floor(data.minx*10)/10 + " " + Math.floor(data.miny*10)/10;
            // params += '&coordy=' + Math.floor(data.maxx*10)/10 + " " + Math.floor(data.maxy*10)/10;
            params +=  '&wkt=' +  data.minx +" "+data.miny+","+data.maxx+" "+data.miny+","+data.maxx+" "+data.maxy+","+data.minx+" "+data.maxy+","+data.minx+" "+data.miny;
        }
        else if(data.order==30){
            params += 'scaleCd=21';
            params += '&orderTypeCd=30';
            params +=  '&wkt=' +  data.minx +" "+data.miny+","+data.maxx+" "+data.miny+","+data.maxx+" "+data.maxy+","+data.minx+" "+data.maxy+","+data.minx+" "+data.miny;
        }

        console.log("★ 맞춤형 지도 장바구니 URL : " + "/pd/shbtManage/shbtInsertCustomCtnuNRM.do" + ", params : " + params);
        ajax = $.ajax({ url : "/pd/shbtManage/shbtInsertCustomCtnuNRM.do",
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            data : params,
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {
                $(".loading").hide();
                $(".maskLayer").hide();
                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchCombine (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchCombine (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

    },
    
    /**
     * 검색이력을 저장한다.
     *
     * @param type 기준점 타입
     * @param keyword 기준점 명칭
     * @param fnc 콜백함수
     * @return ajax contorl
     */
    searchHist: function(srchValue, srchType, resultYn, fnc){
    	var params = '';
    	if(srchValue && srchValue != null){
            params += "srchValue=" + srchValue;
        }
    	
    	if(srchType && srchType != null){
    		params += "&srchType=" + srchType;
    	}
    	
    	if(resultYn && resultYn != null){
    		params += "&resultYn=" + resultYn;
    	}

        var ajax = $.ajax({ url : this.page.query.searchHist,
            data : params,
            type : "POST",
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : "json",
            enctype : "UTF-8",
            timeout: 180000,
            success : function(data) {

                if(!data || data == null){
                    fnc(null);
                }
                else
                    fnc(data);
            },
            fail : function (data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchNcp (fail): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            },
            error : function(data){

                if(data.readyState != 0 || data.status != 0){

                    if(!(data.status == 0 && data.statusText == 'abort'))
                        showMsg('관리자에게 다음사항을 문의하세요' +
                            'searchNcp (error): ' + data.status + " - " + data.statusText);

                    fnc(null);
                }
            }
        });

        return ajax;
    }
};

function fnDownload() {
    var w = "620";
    var h = "410";
    var x = (screen.availWidth-w)/2;
    var y = (screen.availHeight-h)/2;

    var pop = window.open("","downForm","width="+w+",height="+h+", toolbar=no, directories=no, status=no, scrollbars=yes, resizable=yes"+",top="+y+",left="+x);

    var form = document.mDownForm;
    form.action = "/pd/purchs/download.do";
    form.method = "post";
    form.target = "downForm";
    form.submit();
}