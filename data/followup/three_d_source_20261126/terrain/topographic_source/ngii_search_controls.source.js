/* global OpenLayers, mapDir, map */

/**
 * 파일명 : search_controls.js
 * 설명 : 바로받기
 *
 * 수정일       수정자   수정내용
 * ----------   -------  --------------------------------------------------
 * 2016-02-13   김근수   최초 생성
 */

let integVectorSource = new ol.source.Vector();

(function () {
    function search_control(map, contextPath) {
        var searchTools = {};
        var tools = [];
        var searchDrawArea = false;

        tools.deactivate = function () {
            for (var i = 0, l = tools.length; i < l; i++) {
                var tool = tools[i];
                if (tool.deactivate) {
                    tool.deactivate();
                }
            }
        };

        function searchBound(e) {
            // DataExtent
            var bounds = e.feature.getGeometry().getExtent();

            // 영역 제한 사용자가 그린 객체만 영역 제한.
            var limit = (integ.searchType==12?250000:25000);

            var isMaxResultSize = false;
            if (searchDrawArea && (bounds[2] - bounds[0] > limit || bounds[3] - bounds[1] > limit)) {
                alertMsg('검색 영역이 너무 큽니다. <br/> 최대 500개 결과가 표시됩니다.');
                isMaxResultSize = true;
            }

            // Combine Search
            searchDiv=true;
            ncpFlag = false; // 통합검색에서 조회시 초기화.

            var obj = {};
            //임시... 수정 필요
            if (e.feature.get('code')) {
                obj.minx = bounds[0];
                obj.miny = bounds[1];
                obj.maxx = bounds[2];
                obj.maxy = bounds[3];
                obj.wkt = null;
                // obj.num = e.feature.get('code');
                // mapQuery.index = e.feature.get('code');
                obj.num = [];
                obj.num.push(e.feature.get('code'));
                var searchIndexVal = true;
                $.each(mapQuery.index, function(idx, item){
                    if(item == e.feature.get('code')){
                        searchIndexVal = false;
                    }
                });
                if(searchIndexVal){
                    mapQuery.index.push(e.feature.get('code'));
                }

                //통합검색

                if(integ.searchType == 0 || integ.searchType == 3) {
                    integ.init();
                    integ.searchCount(obj);
                }

                if(integ.searchType == 1) {
                	mapQuery.clear();
                    simple.search(obj);
                }

                if(integ.searchType == 2) {
                    AERIAL_API.search(obj);
                }
                if(integ.searchType == 4) {

                    SURVEY_API.searchGuk(obj);
                }
                if(integ.searchType == 5) {

                    SIMPLENCP_API.searchGuk2(obj);
                }
                if (integ.searchType == 7) {
                	SIMPLEOLDMAP_API.searchCount(obj);
                }

                if(integ.searchType == 11) {
                    customMap.search(obj);
                }
                //국토위성
                if (integ.searchType == 12) {
                    // satlitAirMap.search(obj,1,true);

                    // 신규 국토위성영상 검색
                    if (!integ.searchCheckIndex) satlitAirMap.searchCount(obj, isMaxResultSize);
                }

                // 통합검색 -> 인덱스 검색
                // if(integ.searchType == 13){
                //     integ.init();
                //     // 인덱스 검색 스케일이 5000인 경우
                //     if(mapQuery.index_scale == 5000){
                //         integ.searchIndexMap(obj, true);
                //     } else {
                //         integ.searchIndexMap(obj, false);
                //     }
                // }

                //마우스 툴 검색
                if(integ.searchType == null) {
                    integ.searchType = 3;
                    integ.searchForm = 2;

                    mark_step3_clear();     //관련 레이어 삭제
                    removeSiguLayer("combineSearch_step1"); //시군구레이어 삭제
                    district.siguLayerRemove();
                    $('#totalSearch>section.result').addClass('off');    //스텝 간소화 삭제
                    integ.searchCount(obj);
                }

                // 통합검색 -> 인덱스 검색은 다중검색 가능
                if (integ.searchType != 13) {
                    if (integ.searchType != 12) tools.deactivate();

                    mapQuery.index_scale = null;

                    // 수치지도 목록의 축척 select box를 초기화
                    MEASURE_API.initIndex();
                    // 온맵 목록의 축척 select box를 초기화
                    ONMAP_API.initIndex();
                }
                //search_combine(null, bounds.left, bounds.bottom, bounds.right, bounds.top, null, e.feature.attributes.code, null, tools.deactivate);
            } else {
            	
            	
                obj.minx = bounds[0];
                obj.miny = bounds[1];
                obj.maxx = bounds[2];
                obj.maxy = bounds[3];
                obj.wkt = new ol.format.WKT().writeFeature(e.feature);
                obj.num = null;

                if(e.feature.get('code')){
                    obj.wkt = null;
                    // obj.num = e.feature.get('code');
                    // mapQuery.index = e.feature.get('code');
                    obj.num = [];
                    obj.num.push(e.feature.get('code'));
                    var searchIndexVal = true;
                    $.each(mapQuery.index, function(idx, item){
                        if(item == e.feature.get('code')){
                            searchIndexVal = false;
                        }
                    });
                    if (searchIndexVal) {
                        mapQuery.index.push(e.feature.get('code'));
                    }
                }

                //통합검색
                if (integ.searchType == 0 || integ.searchType == 3) {
                    integ.init();
                    integ.searchCount(obj);
                }
                //간편검색
                if (integ.searchType == 1) {
                    mapQuery.clear();
                    simple.search(obj);
                }
                //항공사진출력서비스
                if (integ.searchType == 2) {
                    AERIAL_API.search(obj);
                }
                // if(integ.searchType == 4) {
                //
                //     simple.search(obj);
                //
                // }
                if (integ.searchType == 11) {
                    customMap.search(obj);
                }

                //국토위성
                if (integ.searchType == 12) {
                    //satlitAirMap.search(obj,1,true);

                    // 신규 국토위성영상 검색
                    if (!integ.searchCheckIndex) satlitAirMap.searchCount(obj, isMaxResultSize);
                }
                
                // 국가기준점 간편 출력 (NCP) 영역검색
                if (integ.searchType == 5) {
                    SIMPLENCP_API.totalCount(
                        obj.minx,
                        obj.miny,
                        obj.maxx,
                        obj.maxy,
                        obj.wkt,
                        null,   // index
                        null,   // sigu
                        null    // ncpName
                    );

                    // 2단계 목록(국가기준점 + 지적기준점) 조회
                    SIMPLENCP_API.searchGukcount();

                    // 스텝 2로 화면 전환
                    simpleNcp.goStep2();
                }
                
                // 종이지도 간편다운로드 영역검색
                if (integ.searchType == 7) {
                    SIMPLEOLDMAP_API.searchCount(obj);
                }

                // 통합검색 -> 인덱스 검색
                // if(integ.searchType == 13){
                //     integ.init();
                //     // 인덱스 검색 스케일이 5000인 경우
                //     if(mapQuery.index_scale == 5000){
                //         integ.searchIndexMap(obj, true);
                //     } else {
                //         integ.searchIndexMap(obj, false);
                //     }
                // }

                //마우스 툴 검색
                if (integ.searchType == null) {
                    integ.searchType = 3;
                    integ.searchForm = 2;
                    integ.clear();
                    integ.simpleClear();

                    mark_step3_clear();     //관련 레이어 삭제
                    removeSiguLayer("combineSearch_step1"); //시군구레이어 삭제
                    district.siguLayerRemove();
                    $('#totalSearch>section.result').addClass('off');    //스텝 간소화 삭제
                    $('#toAirYear option:eq(0)').prop("selected", "selected");
                    $('#fromAirYear option:eq(0)').prop("selected", "selected");
                    $('#fromPictureYear option:eq(0)').prop("selected", "selected");
                    $('#toPictureYear option:eq(0)').prop("selected", "selected");
                    integ.init();
                    integ.searchCount(obj);
                }

                // 통합검색 -> 인덱스 검색은 다중검색 가능
                if (integ.searchType != 13) {
                    tools.deactivate();

                    mapQuery.index_scale = null;

                    // 수치지도 목록의 축척 select box를 초기화
                    MEASURE_API.initIndex();
                    // 온맵 목록의 축척 select box를 초기화
                    ONMAP_API.initIndex();
                }
                // search_combine(null, bounds.left, bounds.bottom, bounds.right, bounds.top, e.feature.geometry.toString(), null, null, tools.deactivate);
            }
            $("nav.category").show();
            searchDrawArea = false;
        }

        var searchLayer = new ol.layer.Vector({
            source: integVectorSource,
            style: new ol.style.Style({
                fill: new ol.style.Fill({
                    color: 'rgba(34,75,118, 0.2)'
                }),
                stroke: new ol.style.Stroke({
                    // color: '#224b76',
                    color: '#224b76',
                    width: 3,
                }),
                image: new ol.style.Circle({
                    radius: 7,
                    fill: new ol.style.Fill({
                        color: 'rgba(255, 255, 255, 0.5)'
                    }),
                    stroke: new ol.style.Stroke({
                        color: '#224b76',
                        width: 4
                    })
                })
            }),
            name: 'searchLayer'
        });

        var a = searchLayer.getSource().on(
            'addfeature',
            searchBound
        )
        searchLayer.setZIndex(map.getLayers().getArray().length + 2);
        searchTools.searchLayer = searchLayer;

        var IsJsonString = function (str) {
            try {
                var json = JSON.parse(str);
                return (typeof json === 'object');
            } catch (e) {
                return false;
            }
        };

        //인덱스
        function IndexTool() {
            // 인덱스 선택에서 zoom 변경시 도엽 수정
            // function sortNumber(a, b) {
            //     return a - b;
            // }
            // var scales = [1000, 5000, 25000, 50000, 250000].sort(sortNumber);
            // var ratio = 700; // 격자 갯수 비율

            var format = new ol.format.GeoJSON();
            format.readFeatures = function (obj, opt) {
                gSuchiFlag = false;
                gNcpFlag = false;
                gYearFlag = false;
                if (IsJsonString(obj)) {
                    obj = JSON.parse(obj);
                    if (obj.stat === 'fail') {
                        throw new Error(
                            ['failure response (', obj.code, '): ', obj.message].join(''));
                    }
                    var items = obj.items, features = [];
                    for (var i = 0; i < items.length; i++) {
                        var item = items[i];
                        var useBoolean = false;

                        // feature가 있는 경우
                        for (var j = 0; j < layer.getSource().getFeatures().length; j++) {
                            if (item.code == layer.getSource().getFeatures()[j].get('code')) {
                                useBoolean = true;
                                break;
                            }
                        }
                        if (useBoolean) continue;

                        var feature = new ol.Feature({
                            name: item.name + '\n' + item.code,
                            geometry: new ol.geom.Polygon.fromExtent(new ol.extent.boundingExtent([[item.left, item.bottom], [item.right, item.top]])),
                            type: 'indexFeature',
                            code: item.code
                        });

                        feature.fid = item.code;
                        features.push(feature);
                    }
                }

                // 기존 feature 삭제
                if (layer.getSource().getFeatures().length > 300) {
                    layer.getSource().refresh();
                }

                return features;
            };

            var vectorSource = new ol.source.Vector({
                url: function(extent, res){
                    var scale;
                    // 인덱스 선택에서 zoom 변경시 도엽 수정
                    // if (scales.length) {
                    //     for (var i = scales.length - 1; 0 < i; i--) {
                    //         if (scales[i] < res * ratio) {
                    //             scale = scales[i];
                    //             break;
                    //         }
                    //     }
                    //     if (!scale) {
                    //         scale = scales[0];
                    //     }
                    // }

                    if(mapQuery.index_scale == 'undefined' && mapQuery.index_scale == null){
                        scale = 5000;
                    } else {
                        scale = mapQuery.index_scale;
                    }
                    var url = '/ms/map/query/index.do?scale='+scale+'&method=findByScaleAndExtent&minx='
                            +extent[0]+'&miny='+extent[1]+'&maxx='+extent[2]+'&maxy='+extent[3];

                    return url;
                },
                strategy:function(extent) {
                    var bbox = extent.join(',');
                    if (bbox != this.get('bbox')) {
                        this.set('bbox', bbox);
                        // vectorSource.refresh();
                    }
                    return [extent];
                },
                format: format
            });

            var layer = new ol.layer.Vector({
                visible: false,
                source: vectorSource,
                style: getStyle,
                name: 'indexLayer'
            });

            function getStyle(feature, resolution) {
                var style = new ol.style.Style({
                    stroke: new ol.style.Stroke({color : 'rgba(34,75,118, 0)'}),
                    fill: new ol.style.Fill({color : 'rgba(34,75,118, 0.2)'}),
                    text: new ol.style.Text({
                        font: 'bold 15px "Open Sans", "Arial Unicode MS", "sans-serif"',
                        text: feature.get('name'),
                        fill: new ol.style.Fill({color : '#224b76'}),
                        stroke: new ol.style.Stroke({ color: '#fefefe', width:3})
                    })
                });

                  return style;
            }

            map.addLayer(layer);

            function clickIndexFeature(event){
                map.forEachFeatureAtPixel(event.pixel, function(feature,layer) {
                    if(featureCompare(feature, 'indexFeature')){
                         //integ.searchType = 3;
                         //integ.searchForm = 4;
                        //integ.clear();
                        //integ.simpleClear();
                        // mapQuery.index = feature.fid;

                        // 선택된 레이어가 있는지 확인
                        var searchIndexVal = true;
                        $.each(mapQuery.index, function(idx, item){
                            if(item == feature.get('code')){
                                searchIndexVal = false;
                                return false;
                            }
                        });
                        // 같은 도엽이 들어오면 리턴
                        if(searchIndexVal == false) return;

                        if(mapQuery.index.length >= 4 && mapQuery.index_scale == 250000) {
                            alertMsg('도엽은 4개 이상 선택 할 수 없습니다.');
                            return;
                        } else if(mapQuery.index.length >= 9){
                            alertMsg('도엽은 9개 이상 선택 할 수 없습니다.');
                            return;
                        }
                        
                        if(searchIndexVal){
                            // 레이어 추가
                            // 선택된 레이어가 있는지 확인
                        	var indexScale = mapQuery.index_scale;
                            map.getLayers().forEach(function (layer) { // 선택된 레이어를 feature에 미리 넣는다.
                                if(layer.get('name') == 'indexLayer') {
                                    const source = layer.getSource();
                                    const features = source.getFeatures();
                                    features.forEach(function (feature2) {
                                        if(feature.values_.code == feature2.values_.code){
                                            searchLayer.getSource().addFeature(feature2);
                                        }
                                    });
                                }
                            });
                                
                            var copyIdxLyr = feature.clone();
                            copyIdxLyr.set('type', 'searchFeature');
                            //searchLayer.getSource().addFeature(copyIdxLyr);
                            if (integ.searchType != '1'){
                            	map.getLayers().forEach(function (layer) {
                            		if(layer.get('name') == 'indexLayer') {
                            			const source = layer.getSource();
                            			const features = source.getFeatures();
                            			features.forEach(function (feature2) {
                            				//console.log('Feature:', feature.getGeometry().getCoordinates());
                            				const intersects = feature.getGeometry().intersectsExtent(feature2.getGeometry().getExtent()); // 선택된 레이어와 주변레이어를 비교한다.
                            				if(intersects){
                            					if(mapQuery.index_scale == null) mapQuery.index_scale = indexScale;
                            					if(searchLayer.getSource().getFeatures().length < 4 && mapQuery.index_scale == 250000) {
                            						if(feature.values_.code != feature2.values_.code){
//	                                                console.log(feature2.values_.code);
                            							searchLayer.getSource().addFeature(feature2);
                            						}
                            					} else if(searchLayer.getSource().getFeatures().length < 9 &&mapQuery.index_scale != 250000){
                            						if(feature.values_.code != feature2.values_.code){ // 선택된 feature와 다른 feature값을 비교한다.
                            							var featureFlag = true;
                            							searchLayer.getSource().forEachFeature(function(i){ // feature2에 동일한 code가 있으면 addFeature를 하지 않는다.
                            								if(i.values_.code == feature2.values_.code){
                            									featureFlag = false;
                            								}
                            							});
                            							
                            							if(featureFlag == true) searchLayer.getSource().addFeature(feature2);
                            						}
                            						
                            					}
                            					
                            				}
                            			});
                            		}
                            	});
                            }
                            searchLayer.setZIndex(map.getLayers.length + 2);
                        } else {
                            // 선택된 레이어 삭제
                            for (var i = searchLayer.getSource().getFeatures().length - 1;  i > -1; i--) {
                                if(searchLayer.getSource().getFeatures()[i].get('code') == feature.get('code')){
                                    searchLayer.getSource().removeFeature(searchLayer.getSource().getFeatures()[i]);
                                }
                            }
                            // 삭제된 레이어 인덱스값 삭제
                            $.each(mapQuery.index, function(idx, item){
                                if(item == feature.get('code')){
                                    mapQuery.index.splice(idx, 1);
                                }
                            });
                        }
                    }
                });
            }

            var obj = {
                layer: layer,
                activate: function () {
                    layer.setZIndex(10);
                    layer.setVisible(true);
                    map.on('singleclick', clickIndexFeature);
                    //control.activate();
                },
                deactivate: function () {
                    layer.setVisible(false);
                    map.un('singleclick', clickIndexFeature);
                    //control.deactivate();
                },
                initSearchLayer : function() {
                    searchLayer.getSource().refresh();
                    mapQuery.index = [];
                },
                initIndexLayer : function() {
                    layer.getSource().refresh();
                },
                searchIndex : function() {
                    // 통합검색 -> 인덱스 검색
                    if(integ.searchType == 13){
                        var params = {};
                        params.minx = null;
                        params.miny = null;
                        params.maxx = null;
                        params.maxy = null;
                        params.wkt = null;
                        params.num = mapQuery.index;
                        
                        if(params.num.length == 0){
                        	alertMsg('인덱스 도엽을 선택해 주십시오.');
                        	return;
                        }

                        integ.init();

                        // 카테고리 항목 숨김
                        $('#totalSearch nav.category dl.information').hide();
                        $('#totalSearch nav.category ul.map li').hide();

                        // 인덱스 검색 스케일이 5000인 경우
                        if(mapQuery.index_scale == 5000){
                            // 검색하는 결과만 오픈(수치지도, 정사영상, 온맵)
                            $('#totalSearch nav.category ul.map li').eq(0).show();
                            $('#totalSearch nav.category ul.map li').eq(2).show();
                            $('#totalSearch nav.category ul.map li').eq(5).show();
                            integ.searchIndexMap(params, true);
                        } else {
                            // 검색하는 결과만 오픈(수치지도, 온맵)
                            $('#totalSearch nav.category ul.map li').eq(0).show();
                            $('#totalSearch nav.category ul.map li').eq(5).show();
                            integ.searchIndexMap(params, false);
                        }
                    } else if (integ.searchType == 12) {
                        var params = {};
                        params.minx = null;
                        params.miny = null;
                        params.maxx = null;
                        params.maxy = null;
                        params.wkt = null;
                        params.num = mapQuery.index;

                        if (params.num.length == 0) {
                            alertMsg('인덱스 도엽을 선택해 주십시오.');
                            return;
                        }

                        integ.init();

                        var bounds = searchLayer.getSource().getExtent();
                        if (bounds && bounds.length > 0) {
                            params.minx = bounds[0];
                            params.miny = bounds[1];
                            params.maxx = bounds[2];
                            params.maxy = bounds[3];
                        }

                        if (searchLayer.getSource().getFeatures().length > 0) {
                            params.wkt = new ol.format.WKT().writeFeatures(searchLayer.getSource().getFeatures());
                        }
                        satlitAirMap.searchCount(params);

                        searchLayer.getSource().refresh();
                        mapQuery.index = [];
                    }
                    tools.deactivate();
                }

            };

            return obj;
        }

        //영역
        function AreaTool() {
            var controls = [];

            function activate(e) {
                for (var i = 0, l = controls.length; i < l; i++) {
                    var control = controls[i];
                    if (control === this) {
                        continue;
                    } else {
                        control.setActive(false);
                    }
                }
            }
            
            var circle = new ol.interaction.Draw({
                source: integVectorSource,
                // type: 'Circle',
                geometryFunction: ol.interaction.Draw.createRegularPolygon(60),
                freehand: true,
                style: new ol.style.Style({
                    fill: new ol.style.Fill({
                        color: 'rgba(255, 255, 255, 0.5)'
                    }),
                    stroke: new ol.style.Stroke({
                        color: 'rgba(228, 21, 54)',
                        width: 2
                    }),
                    image: new ol.style.Circle({
                        radius: 5,
                        stroke: new ol.style.Stroke({
                            color: 'rgba(228, 21, 54)'
                        }),
                        fill: new ol.style.Fill({
                            color: 'rgba(255, 255, 255)'
                        })
                    })
                })
            });
            circle.setActive(false);
            map.addInteraction(circle);

            circle.on('drawstart', activate);

            var box = new ol.interaction.Draw({
                source: integVectorSource,
                // type: 'Box',
                geometryFunction: ol.interaction.Draw.createBox(),
                freehand: true,
                style: new ol.style.Style({
                    fill: new ol.style.Fill({
                        color: 'rgba(255, 255, 255, 0.5)'
                    }),
                    stroke: new ol.style.Stroke({
                        color: 'rgba(228, 21, 54)',
                        width: 2
                    }),
                    image: new ol.style.Circle({
                        radius: 5,
                        stroke: new ol.style.Stroke({
                            color: 'rgba(228, 21, 54)'
                        }),
                        fill: new ol.style.Fill({
                            color: 'rgba(255, 255, 255)'
                        })
                    })
                })
            });
            box.setActive(false);
            map.addInteraction(box);

            box.on('drawstart', activate);

            var polygon = new ol.interaction.Draw({
                source: integVectorSource,
                type: 'Polygon',
                // geometryFunction: ol.interaction.Draw.createBox(),
                // freehand: true,
                style: new ol.style.Style({
                    fill: new ol.style.Fill({
                        color: 'rgba(255, 255, 255, 0.5)'
                    }),
                    stroke: new ol.style.Stroke({
                        color: 'rgba(228, 21, 54)',
                        width: 2
                    }),
                    image: new ol.style.Circle({
                        radius: 5,
                        stroke: new ol.style.Stroke({
                            color: 'rgba(228, 21, 54)'
                        }),
                        fill: new ol.style.Fill({
                            color: 'rgba(255, 255, 255)'
                        })
                    })
                })
            });
            polygon.setActive(false);
            map.addInteraction(polygon);

            polygon.on('drawstart', activate);
            controls = [circle, box, polygon];

            var obj = {
                circle: circle,
                box: box,
                polygon: polygon,
                activate: function () {
                    var control = controls[searchTools.control];
                    control.setActive(true);
                    searchDrawArea = true;
                },
                deactivate: function () {
                    // integVectorSource.refresh();
                    for (var i = 0, l = controls.length; i < l; i++) {
                        var control = controls[i];
                        control.setActive(false);
                        searchDrawArea = false;
                    }
                }
            };
            return obj;
        }

        //반경
        function BufferTool() {
            var obj = {
                activate: function () {
                    var params = searchTools.params;
                    var zoom = searchTools.zoom;
                    var lon = searchTools.lon;
                    var lat = searchTools.lat;
                    gYear = "";

                    var center;
                    if (!params) {
                        center = map.getView().getCenter();
                    }
                    if (lon && lon.length > 0 && lat && lat.length > 0) {
                        var point = mapQuery.transform('EPSG:4326', 'EPSG:5179', lon, lat);
                        center = [point.x, point.y];
                    }

                    circleCenter = new ol.Feature({
                        geometry: ol.geom.Polygon.fromCircle(new ol.geom.Circle(center, searchTools.radius), 60)
                    });
                    circleCenter.setStyle(new ol.style.Style({
                        fill: new ol.style.Fill({
                            color: 'rgba(34, 75, 118, 0.1)'
                        }),
                        stroke: new ol.style.Stroke({
                            color: '#224b76',
                            width: 3,
                        })
                    }));

                    searchLayer.getSource().addFeature(circleCenter);
                    map.getView().setZoom(zoom);
                    map.getView().setCenter(center);

                },
                deactivate: function () {
                    // searchLayer.getSource().refresh();

                }
            };

            return obj;
        }


        function AddressTool() {
            var div = $('#nlip_address_control');
            var layer = new OpenLayers.Layer.ArcGIS93Rest('search_control_address', 'http://sd.ngii.go.kr:6080/arcgis/rest/services/NGII_ADMIN_2014/MapServer/export/', {
                format: 'png32',
                transparent: true
            }, {
                singleTile: true,
                maxExtent: new OpenLayers.Bounds(705680.0000, 1349270.0000, 1388291.0000, 2581448.0000),
                projection: new OpenLayers.Projection('EPSG:5179'),
                opacity: 0.3,
                isBaseLayer: false,
                visibility: false
            });
            map.addLayer(layer);
            var addressData = {};
            // address control
            /*getMainComboData(function (data) {
                // {code:"42",codeNm: "강원도",geom: "964581.453,1892879.736,1165518.0649,2066199.8904"}
                var si = [];
                $.each(data.siList, function () {
                    var extent = this.geom.split(',');
                    si.push({
                        code: this.code,
                        name: this.codeNm,
                        bound: new OpenLayers.Bounds(parseInt(extent[0]), parseInt(extent[1]), parseInt(extent[2]), parseInt(extent[3]))
                    });
                });
                addressData.si = si;
                var gu = [];
                $.each(data.guList, function () {
                    var extent = this.geom.split(',');
                    gu.push({
                        code: this.code,
                        name: this.codeNm,
                        bound: new OpenLayers.Bounds(parseInt(extent[0]), parseInt(extent[1]), parseInt(extent[2]), parseInt(extent[3]))
                    });
                });
                addressData.gu = gu;

                var sidoSelect = buttonContainer.find('.si');
                var sggSelect = buttonContainer.find('.gu');

                sidoSelect.children().remove();
                sidoSelect.append($('<option disabled="" value="" selected="">시도</option>'));

                $.each(si, function () {
                    sidoSelect.append($('<option value="' + this.code + '">' + this.name + '</option>'));
                });

                // change event
                sidoSelect.on('change', function (e) {
                    var obj = $.grep(si, function (item) {
                        return item.code == e.target.value;
                    });
                    if (obj.length == 0) {
                        return;
                    } else {
                        obj = obj[0];
                    }
                    var selected = $.grep(gu, function (item) {
                        return item.code.indexOf(e.target.value) == 0;
                    });
//                    map.zoomToExtent(obj.bound, true);

                    sggSelect.children().remove();
                    sggSelect.append($('<option disabled="" value="" selected="">시군구</option>'));
                    $.each(selected, function () {
                        sggSelect.append($('<option value="' + this.code + '">' + this.name + '</option>'));
                    });
                });

                // change event
                sggSelect.on('change click', function (e) {
                    gSuchiFlag = false;
                    gNcpFlag = false;
                    gYearFlag = false;
                    gYear = "";
                    var obj = $.grep(gu, function (item) {
                        return item.code == e.target.value;
                    });
                    if (obj.length == 0) {
                        return;
                    } else {
                        obj = obj[0];
                    }
                    map.zoomToExtent(obj.bound);



                    // 시구를 조회한다.
                    mapQuery.searchSigu(obj.code, function (datas) {

                        if (!datas || datas == null)
                            return;

                        //상세검색 진행 후 정보 검색으로 진행했을때 검색 목록이 올바르게 나오지 않는 부분으로 인해 목록 초기화 진행
                        //2018-12-06 SIW 수정

                        // init_result_suchi2();
                        // init_result_air2();
                        // init_result_picture2();
                        // init_result_dem2();
                        // init_result_ncp2();
                        // init_result_onmap2();
                        // init_result_oldmap2();
                        // 해당 시구의 통합검색을 수행한다.
                        searchLayer.destroyFeatures();
                        searchDiv=true;
                        simple_step2(function () {
                            mark_step3_clear();
                            $('.nlip-map-left-toolbar').css('left','20px');
                            search_combine(null, datas.items[0].minx, datas.items[0].miny, datas.items[0].maxx, datas.items[0].maxy, datas.items[0].wkt, null, obj.code, function () {
                                //mark_step1_sigu(obj.code);
                                layer.params.layers = 'show:1';
                                layer.params.layerDefs = '1:BJCD like \'' + obj.code + '%\'';
                                if (!layer.setVisibility(true)) {
                                    layer.redraw();
                                }
                                div.addClass('activate');
                            });
                        });
                    });
                });
            });*/
            var obj = {
                deactivate: function () {
                    div.removeClass('activate');
                    layer.setVisibility(false);
                }
            };
            div.on('click', function () {
                obj.deactivate();
            });
            return obj;
        }

        function PointTool() {
            var div = $('#nlip_point_control');
            div.on('click', function () {
                simple_step2();
                searchLayer.destroyFeatures();
                var params = searchTools.params;
                if (!params) {
                    var center = map.getCenter();
                    params = {x: center.lon, y: center.lat};
                }
                var zoom = map.zoom < 11 ? 11 : null;
                $('.nlip-map-left-toolbar').css('left','20px');
                map.setCenter(new OpenLayers.LonLat(params.x, params.y), zoom);
                searchLayer.destroyFeatures();
                mark_step3_clear();
                search_combine(null, params.x, params.y, null, null, null, null, null, tools.deactivate);
            });
        }

        map.addLayer(searchLayer);

        //20191107 추가
        searchTools.radius = 0;
        searchTools.control = 0;

        var indexTool = new IndexTool();
        searchTools.indexTool = indexTool;
        tools.push(indexTool);

        var areaTool = new AreaTool();
        searchTools.areaTool = areaTool;
        tools.push(areaTool);

        var bufferTool = new BufferTool();
        searchTools.bufferTool = bufferTool;
        tools.push(bufferTool);
        //
        // var addressTool = new AddressTool();
        // searchTools.addressTool = addressTool;
        // tools.push(addressTool);
        //
        // var pointTool = new PointTool();
        // searchTools.pointTool = addressTool;
        // tools.push(pointTool);
        //
        searchTools.deactivate = function () {
            tools.deactivate();
            // searchLayer.destroyFeatures();
            searchLayer.getSource().refresh();
        };
        window.searchTools = searchTools;
    }

    $(document).ready(function () {
        search_control(map, mapDir);
    });
})();

