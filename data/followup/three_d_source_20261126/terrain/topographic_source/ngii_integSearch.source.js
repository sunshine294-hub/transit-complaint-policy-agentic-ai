
TOTAL_SEARCH = {};      //통합1차검색
MEASURE_API = {};       //수치지도 API
AIR_API = {};           //항공사진 API
PICTURE_API = {};       //정사영상 API
DEM_API = {};           //공개DEM API
SURVEY_API = {};        //측량기준전 API
ONMAP_API = {};         //온맵 API
OLDMAP_API = {};        //구지도 API
INFO_HISTORY_API = {};  //측량역사
INFO_VIDEO_API = {};    //영상비교
SURVEYING_API = {};     //공공측량 API

// 개수 검색 * 1:수치지도, 2:항공사진, 3:정사영상, 4:공개DEM, 5:국가기준점, 6:온맵, 7:구지도, 8:측량역사, 9:영상비교

/*
통합지도 검색 UI 차이
1.통합검색의 키워드 검색 ( 3STEP )
2.통합검색의 툴, 행정구역 ( 2STEP )
3.간편선택 검색 시 _categoryOn의 단일 표출, _mapListOn의 단일 항목 표출
4. 기준점 검색시 _categoryOn의 단일 표출, _mapListOn의 다 항목 표출


 검색시 _resultOn _categoryOn _mapListOn 해당 클랙스들이 차례대로 붙는다.
 1. 키워드 검색후 표출시 _resultOn
 2. 카테고리 검색후 표출시 _categoryOn
 3. 해당 카테고리의 목록 검색후 표출시 _mapListOn

 ex ) 키워드 검색 시
 STEP1
 1. integ.search 함수 호출
 2. TOTAL_SEARCH 에서 index, indexName, poi 등을 조회
 3. _resultOn 에 조회된 목록을 생성하고 레이어를 생성한다.
 4. addClass('_resultOn')

 STEP2
 1. _resultOn 의 조회된 목록을 클릭 시( $($('#totalSearch nav.category').find('ul.map').find('li')).click )
    각 지도별 총 개수를 가져온다 (MEASURE_API.totalCount ...)
 2.  addClass('_categoryOn')

 STEP3
 1. 총 개수가 조회된 카테고리 항목을 클릭 시 ($('#totalSearch section.mapList.measure ._accordion>li>dl>dt button').click) mapQuery를 이용하여 해당 카테고리의 정보를 조회한다.
 2. 조회된 정보에 맞게 레이어를 생성하여 보여준다.
 3. 조회된 데이터를 반복하여 그릴때 단일 목록 이벤트를 등록해준다. (각 정보는 해당 목록의 체크박스의 속성에 담겨있다.)


 ex ) 다운로드 시

 체크된 정보들을 downloadMapData(mapType, orderGb, arr, airDownYn)을 호출한다.
 * mapList 항목 클릭시 조회하는 지도타입은 각 지도별 API 의 downArray객체에 체크된 정보들을 담는다.
  담아놓는 이유는 조회시 새로 목록이 생성되기에 각 체크된 항목들을 downArray에 담겨놓아 조회할때마다 참조하여 체크여부를 확인한다.
  또한 담아놓은 데이터는 하단 다운로드 버튼을 통하여 다운로드시 downArray에 담겨 있는 정보들을 downloadMapData 함수를 통하여 보내준다.

  항공사진 출력 서비스 및 이력보기에서 다운로드 기능은 이와 같다. downloadMapData
 */

var poshytipDiv = null;
var mapQuery = null;
var tmpVectorLayer = null;
var icon_off = '/static/img/process/ms/map/icon/marker_air.png';
var icon_on = '/static/img/process/ms/map/icon/marker_air_on.png';
var marker;
var oldmapInfo = {"currentVersion":10.11,"serviceDescription":"","mapName":"Layers","description":"","copyrightText":"","supportsDynamicLayers":false,
    "layers":[{"id":0,"name":"PC025K_1945","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0 ,"originx":-4620900, "originy":7792300,
    },
        {"id":1,"name":"PC050K_1945","parentLayerId":-1,"defaultVisibility":true,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,

        },
        {"id":2,"name":"PC200K_1945","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":3,"name":"PC350K_1945","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":0, "originy":0,
        },
        {"id":4,"name":"PC500K_1945","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":5,"name":"PT025K_1960","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
            "resolutions": [

            ]},
        {"id":6,"name":"PT025K_1970","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
            "resolutions": [

            ]},
        {"id":7,"name":"PT025K_1980","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":8,"name":"PT025K_1990","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
            "resolutions": [

            ]},
        {"id":9,"name":"PT025K_2000","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":10,"name":"PT025K_2011","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":11,"name":"PT025K_2013","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":12,"name":"PT025K_2015","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":0, "originy":0,
        },
        {"id":13,"name":"PT050K_1960","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":14,"name":"PT050K_1970","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":15,"name":"PT050K_1980","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":16,"name":"PT050K_1990","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":17,"name":"PT050K_2000","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":18,"name":"PT050K_2011","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":19,"name":"PT050K_2013","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":20,"name":"PT050K_2015","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":21,"name":"PT250K_1960","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":22,"name":"PT250K_1970","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":23,"name":"PT250K_1970_solid","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":24,"name":"PT250K_1980","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":25,"name":"PT250K_1990","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":26,"name":"PT250K_2000","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        },
        {"id":27,"name":"PT250K_2011","parentLayerId":-1,"defaultVisibility":false,"subLayerIds":null,"minScale":0,"maxScale":0,"originx":-4620900, "originy":7792300,
        }],
    "tables":[],"spatialReference":{"wkid":102080,"latestWkid":5179},"singleFusedMapCache":false,
    "initialExtent":{"xmin":381163.02400554414,"ymin":1809181.8539287061,"xmax":1681465.0515172747,"ymax":2633121.9033104735,
        "spatialReference":{"wkid":102080,"latestWkid":5179}},
    "fullExtent":{"xmin":689895.0215900438,"ymin":1444797.6716620089,"xmax":1372733.053932775,"ymax":2576535.035136736,
        "spatialReference":{"wkid":102080,"latestWkid":5179}},
    "minScale":0,"maxScale":0,"units":"esriMeters","supportedImageFormatTypes":"PNG32,PNG24,PNG,JPG,DIB,TIFF,EMF,PS,PDF,GIF,SVG,SVGZ,BMP",
    "documentInfo":{"Title":"","Author":"","Comments":"","Subject":"","Category":"","AntialiasingMode":"None","TextAntialiasingMode":"Force","Keywords":""},
    "oGResolutions":{"xmin":-20037508.34278700, "ymax":20037508.342787001},
    "capabilities":"Data,Map,Query","supportedQueryFormats":"JSON, AMF","maxRecordCount":1000,"maxImageHeight":2048,"maxImageWidth":2048};


var resolution =[{ "name":"PC025K_1945",  "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]}
    ,{ "name":"PC050K_1945",      "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PC200K_1945",      "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PC350K_1945", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297]},
    { "name":"PC500K_1945", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297]},
    { "name":"PT025K_1960", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_1970", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_1980", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_1990", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_2000", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_2011", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_2013", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT025K_2015", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338, 2.1166709000084669]},
    { "name":"PT050K_1960", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_1970", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_1980", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_1990", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_2000", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_2011", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_2013", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT050K_2015", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735, 8.4666836000338677, 4.2333418000169338]},
    { "name":"PT250K_1960", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PT250K_1970", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PT250K_1970_solid", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PT250K_1980", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PT250K_1990", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PT250K_2000", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
    { "name":"PT250K_2011", "resolutions": [2116.670900008467, 1058.3354500042335, 529.16772500211675, 264.58386250105838, 132.29193125052919, 66.145965625264594, 33.072982812632297, 16.933367200067735]},
];


//
// OpenLayers.Layer.ArcGISImageServer = OpenLayers.Class(OpenLayers.Layer.Grid, {
//
//     /**
//      * Constant: DEFAULT_PARAMS
//      * {Object} Hashtable of default parameter key/value pairs
//      */
//     DEFAULT_PARAMS: {
//         format: "png",
//         f: "image",
//         transparent:true
//     },
//
//     isBaseLayer: true,
//
//     /**
//      * APIProperty: encodeBBOX
//      * {Boolean} Should the BBOX commas be encoded? The WMS spec says 'no',
//      * but some services want it that way. Default false.
//      */
//     encodeBBOX: false,
//     initialize: function (name, url, params, options) {
//         var newArguments = [];
//         newArguments.push(name, url, params, options);
//         OpenLayers.Layer.Grid.prototype.initialize.apply(this, newArguments);
//         OpenLayers.Util.applyDefaults(this.params,this.DEFAULT_PARAMS);
//     },
//
//     /**
//      * Method: clone
//      * Create a clone of this layer
//      *
//      * Returns:
//      * {<OpenLayers.Layer.ArcGISImageServer>} An exact clone of this layer
//      */
//     clone: function (obj) {
//
//         if (obj == null) {
//             obj = new OpenLayers.Layer.ArcGISImageServer(this.name,
//                 this.url,
//                 this.params,
//                 this.getOptions());
//         }
//
//         //get all additions from superclasses
//         obj = OpenLayers.Layer.Grid.prototype.clone.apply(this, [obj]);
//
//         // copy/set any non-init, non-simple values here
//
//         return obj;
//     },
//
//     /**
//      * Method: getURL
//      * Return a GetMap query string for this layer
//      *
//      * Parameters:
//      * bounds - {<OpenLayers.Bounds>} A bounds representing the bbox for the
//      *                                request.
//      *
//      * Returns:
//      * {String} A string with the layer's url and parameters and also the
//      *          passed-in bounds and appropriate tile size specified as
//      *          parameters.
//      */
//     getURL: function (bounds) {
//         bounds = this.adjustBounds(bounds);
//
//         var imageSize = this.getImageSize();
//         var newParams = {};
//         newParams.bbox = this.encodeBBOX ?bounds.toBBOX(null) : bounds.toArray();
//         newParams.size = imageSize.w + ',' + imageSize.h;
//         var requestString = this.getFullRequestString(newParams);
//         return requestString;
//     },
//
//     /**
//      * APIMethod: mergeNewParams
//      * Catch changeParams and uppercase the new params to be merged in
//      *     before calling changeParams on the super class.
//      *
//      *     Once params have been changed, the tiles will be reloaded with
//      *     the new parameters.
//      *
//      * Parameters:
//      * newParams - {Object} Hashtable of new params to use
//      */
//     mergeNewParams: function (newParams) {
//         var newArguments = [newParams];
//         return OpenLayers.Layer.Grid.prototype.mergeNewParams.apply(this, newArguments);
//     },
//
//     /**
//      * APIMethod: getFullRequestString
//      * Combine the layer's url with its params and these newParams.
//      *
//      *     Add the SRS parameter from projection -- this is probably
//      *     more eloquently done via a setProjection() method, but this
//      *     works for now and always.
//      *
//      * Parameters:
//      * newParams - {Object}
//      * altUrl - {String} Use this as the url instead of the layer's url
//      *
//      * Returns:
//      * {String}
//      */
//     getFullRequestString: function (newParams, altUrl) {
//         return OpenLayers.Layer.Grid.prototype.getFullRequestString.apply(this, arguments);
//     },
//
//     CLASS_NAME: "OpenLayers.Layer.ArcGISImageServer"
// });

// 구지도 레이어
// var oldLayer = new OpenLayers.Layer.ArcGISImageServer('구지도','http://210.117.198.32:6080/arcgis/rest/services/OLDMAP/MapServer/export', {},{
//     //	singleTile: true,
//     opacity: 1,
//     projection: new OpenLayers.Projection('EPSG:5179'),
//     visibility: true
// });

var oldLayer = new ol.layer.Tile({
    source : new ol.source.TileArcGISRest({
        params: { layers: 'show:1' },
        url: '/ms/map/callLayer.do?url=http://210.117.198.32:6080/arcgis/rest/services/OLDMAP/MapServer/export',
        //크로스오류처리
        crossOrigin: 'anonymous'
    }),
    zIndex : 0,
    name : 'guLayer'
});


//20210806 구지도 접경지역 화이트 레이어 추가
var idx_50kLayer = new ol.layer.Image ({
        name: '50k_line',
        source: new ol.source.ImageWMS({
        	url: 'http://210.117.198.92:8080/geoserver/wms',
	        params: {
      	    	service: 'WMS',
       	    	version: '1.1.0',
            	request: 'GetMap',
            	layers: 'nlsp:50k_line',
            	format: 'image/png',
            	transparent: 'true',
            	exceptions: 'BLANK',
            	info_format: 'application/json'
        	},
        serverType:"geoserver",
        }),
        crossOrigin:'anoymous',
        projection:'EPSG:5186',
        zIndex: 1000
        });
/*
        {
            visibility: true, 
            buffer: 0,
            ratio: 1,
            isBaseLayer: false,
            yx: {'EPSG:5186':true}
        }
*/
$(document).ready(function () {

    // 통합 맵 쿼리 컨트롤러를 생성한다.
    mapQuery = $().MapQuery( { page: { query: { index: mapDir + 'indexQuery.do',
                sigu: mapDir + 'combineSiguQuery.do',
                buffer: mapDir + 'combineBufferQuery.do',

                surveyingCount: mapDir + 'surveyingCountQuery.do',
                surveying: mapDir + 'surveyingQuery.do',

                suchiCount: mapDir + 'suchiCountQuery.do',
                suchi: mapDir + 'suchiQuery.do',
                suchiHistory: mapDir + 'suchiHistoryQuery.do',

                airCount: mapDir + 'airCountQuery.do',
                air: mapDir + 'airQuery.do',
                airYear: mapDir + 'airYearQuery.do',
                airYears: mapDir + 'airYearsQuery.do',

                pictureCount: mapDir + 'pictureCountQuery.do',
                picture: mapDir + 'pictureQuery.do',
                pictureYears: mapDir + 'pictureYearsQuery.do',

                demCount: mapDir + 'demCountQuery.do',
                dem: mapDir + 'demQuery.do',
                demYears: mapDir + 'demYearsQuery.do',

                hnsdCount: mapDir + 'hnsdCountQuery.do',
                hnsd: mapDir + 'hnsdQuery.do',

                ncpCount: mapDir + 'ncpCountQuery.do',
                ncp: mapDir + 'ncpQuery.do',
                ncpName: mapDir + 'ncpNameQuery.do',

                onmapCount: mapDir + 'onmapCountQuery.do',
                onmap: mapDir + 'onmapQuery.do',

                oldmapCount:  mapDir + 'oldmapCountQuery.do',
                oldmap:  mapDir + 'oldmapQuery.do',

                airCompareCount: mapDir + 'airCompareCountQuery.do',
                airCompare: mapDir + 'airCompareQuery.do',

                nkmapDataCount: mapDir + 'nkmapDataCount.do',/*북한수치지도cnt*/
                nkmapDataList: mapDir + 'nkmapDataList.do',/*북한수치지도list*/

                siList: mapDir + 'siQuery.do',
                guData: mapDir + 'selectGuData.do',
                indexNmList: mapDir + 'indexNmListQuery.do',
                
                // 검색이력 추가.
                searchHist: mapDir + 'searchHist.do',
            },

            //INFO 파일다운로드
            buy: { suchi: rootUrl + 'pd/shbtManage/shbtInsertNRM.do',
                suchiDmap: rootUrl + 'pd/shbtManage/shbtInsertCtnuNRM.do',
                suchiGeom: rootUrl + 'pd/shbtManage/shbtInsertGeomNRM.do',
                air: rootUrl + 'pd/shbtManage/shbtInsertTritVidoAir.do',
                picture: rootUrl + 'pd/shbtManage/shbtInsertTritVidoOrt.do',
                dem: rootUrl + 'pd/shbtManage/shbtInsertTritVidoDem.do',
                ncp: rootUrl + 'pd/shbtManage/shbtInsertNationCtrlpnt.do',
                onmap: rootUrl + 'pd/shbtManage/shbtInsertOnMap.do',
                oldmap: rootUrl + 'pd/shbtManage/shbtInsertOldMap.do',
            },
            proxy: commonDir + "proxy.do"
        }
    });

    //map total _resultOn _categoryOn _mapListOn
    integ.eventListner();   //이벤트 등록
    //integ.init();	// 호출 막음 $#@!
    //integ.init2();	// 호출 막음 $#@!
});
var ncpFlag = false;
//통합지도검색
var integ = {
    /*
    {searchType : {0:통합검색}, {1:간편검색}, {2:항공사진출력조회}, {3:툴 검색}  }
    {searchForm : {1:행정구역}, {2:사각형}, {3:원}, {4:도엽}}
    */

    searchType : 0,
    searchForm : null,
    searchHistFlag : true,
    //초기화
    init : function() {
        //$('body > main').attr('class', 'map total');
        //$('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+0+'</strong>건</strong>'); //총 토탈 건수 초기화
        //$('nav.paging').html('<ol><li><button type="button"">1</button></li></ol>'); //페이징 초기화
        $('#totalSearch nav.category').find('ul.map').find('li').find('strong').text('('+0+')');    //지도별 건수 초기화
        $('main.map.total').removeClass('_categoryOn _mapListOn _resultOn');    //검색창 초기화
        $('#totalSearch>section.result').removeClass('off');    //스텝 간소화 삭제

        //$('#totalSearchKeyword').val('');	// 공간정보받기 검색창 초기화
        integ.clear();
        AIR_API.init(); //항공사진 년도 세팅
        DEM_API.init(); //공개DEM 년도 세팅
        district.init();
        integ.downLoadObjectInit();
       
       $(map.getViewport()).on('mouseup', function (e) {
    	   $('#div_map').css('cursor','');
    	});
       $(map.getViewport()).on('mousedown', function (e) {
    	   $('#div_map').css('cursor','move');
    	});
       
    },

    //레이어 클리어
    clear : function() {

        // 국가기준점 클릭 이벤트 비활성화
        integ.eventMarkStep3Point(false);
        integ.eventMarkStep3Jijuk(false);
        //관련 레이어 삭제
        mark_step3_clear();
        // 수치지도 미리보기 레이어 삭제
        MEASURE_API.nrmPrevewClear();

        if(integ.searchType != 0) {
            removeSiguLayer("combineSearch_step1"); //시군구레이어 삭제
            if(integ.searchForm != 1) {
                // district.siguLayerRemove();
            }
        }
        if(integ.searchType != 3) {
           //searchTools.deactivate();
           district.siguLayerRemove();
        }

       // if(map.baseLayer.name != '구지도') {
       //     OLDMAP_API.clearOldLayer(); //구지도 광복이전지형도 레이어 삭제
       // }


        if((integ.searchType == 1 || integ.searchType == 3 || integ.searchType == 13) && (integ.searchForm == 1 || integ.searchForm == 2 || integ.searchForm == 3 || integ.searchForm == 4)) {
            $('#totalSearch>section.result').addClass('off');    //스텝 간소화
            $('#totalSearch .mapList').hide();
            $('#totalSearch>section.result').removeClass('_minimize');
        } else {
            $('#totalSearch>section.result').removeClass('off');    //스텝 간소화 삭제
        }

        // 결과목록 모두 오픈
        $('.category .map li.result').each(function(idx, item){
            $(item).show();
        });
    },

    init2 : function() {
        //$('body > main').attr('class', 'map total');
        //$('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+0+'</strong>건</strong>'); //총 토탈 건수 초기화
        //$('nav.paging').html('<ol><li><button type="button"">1</button></li></ol>'); //페이징 초기화
        $('#totalSearch nav.category').find('ul.map').find('li').find('strong').text('('+0+')');    //지도별 건수 초기화
        //$('main.map.total').removeClass('_resultOn _categoryOn _mapListOn');    //검색창 초기화
        $('main.map.total').removeClass('_categoryOn _mapListOn');    //검색창 초기화
        //$('#totalSearch>section.result').removeClass('off');    //스텝 간소화 삭제

        $('#totalSearchKeyword').val('');
        integ.clear2();
        AIR_API.init(); //항공사진 년도 세팅
        DEM_API.init(); //공개DEM 년도 세팅
        district.init();
        integ.downLoadObjectInit();
    },

    // 통계지도 레이어 클리어
    clear2 : function() {
        mark_step3_clear();     //관련 레이어 삭제
        if(integ.searchType != 0) {
            removeSiguLayer("combineSearch_step1"); //시군구레이어 삭제
            if(integ.searchForm != 1) {
                district.siguLayerRemove();
            }
        }
        if(integ.searchType != 3) {
            searchTools.deactivate();
            district.siguLayerRemove();
        }

        // if(map.baseLayer.name != '구지도') {
        // }
        // if(!oldLayer.get('isBaseLayer'))
        //     OLDMAP_API.clearOldLayer();

        if((integ.searchType == 1 || integ.searchType == 3) && (integ.searchForm == 1 || integ.searchForm == 2 || integ.searchForm == 3 || integ.searchForm == 4)) {
            $('#totalSearch>section.result').addClass('off');    //스텝 간소화
            $('#totalSearch .mapList').hide();
            $('#totalSearch>section.result').removeClass('_minimize');
        } else {
            //$('#totalSearch>section.result').removeClass('off');    //스텝 간소화 삭제
        }

    },

    //간편선택 조회시 기본으로 초기화(간편선택 조회는 필터링기능, 항목별 조회 및 정보시스템이 없다. 단일항목 조회)
    simpleClear : function() {
        $('#totalSearch nav.category ul.map li').show();
        $('#totalSearch section ._accordion>li').show();
        $('#totalSearch nav.category dl.information').show();
        //항공
        $('.mapList.aerial .filter.range').show();
        //정사
        $('.mapList.video .filter.range').show();
        //DEM
        $('.mapList.dem .filter').show();
        //국가기준전
        $('.mapList.survey .filter').show();
        //구지도
        $('.mapList.old .filter').show();
    },

    /*
    '수치지도,온맵,구지도'는 전역변수로 다운로드 데이터를 관리하며 초기화 해준다.
     파일목록헤더 클릭시 조회하기 때문에 따로 관리한다.
     */
    downLoadObjectInit : function() {
        MEASURE_API.downArray = [];
        ONMAP_API.downArray = [];
        OLDMAP_API.downArray = [];
        SURVEYING_API.downArray = [];
    },

    //
    /**
     * 해당 다운로드 데이터가 존재하는지 찾는다
     * @param type (수치지도, 온맵, 구지도, 공공측량)
     * @param obj 해당 지도의 정보객체
     * @returns {number}
     */
    findDownLoadItemsIndex : function(type, obj){
        var findItem = null;
        var index = 0;
        switch (type) {
            case 1 :    //1:1,000 type == '0' || type == '1' || type == '2' || type == '3' || type == '4'
                $.each(MEASURE_API.downArray, function(idx, item) {
                    if(item.orderTp == '0' || item.orderTp == '1' || item.orderTp == '2' || item.orderTp == '3' || item.orderTp == '4') {
                        if(item.orderTp == obj.orderTp && item.mapNo == obj.mapNo) {
                            findItem = item;
                            return findItem;
                        }

                    } else {
                        if(integ.searchForm == 2 || integ.searchForm == 3 || integ.searchForm == 4) {
                            if(item.orderTp == obj.orderTp) {
                                findItem = item;
                                return findItem;
                            }
                        }
                        if(integ.searchForm == 1) {
                            if(item.orderTp == obj.orderTp && item.sido == obj.sido && item.sigungu == obj.sigungu) {
                                findItem = item;
                                return findItem;
                            }
                        }
                    }
                });
                index = MEASURE_API.downArray.indexOf(findItem);
                break;
            case 6 :    //1:5,000
                $.each(ONMAP_API.downArray, function(idx, item) {
                    if(item.type == obj.type && item.num == obj.num && item.name == obj.name && item.year == obj.year && item.scale == obj.scale && item.blindness == obj.blindness) {
                        findItem = item;
                        return findItem;
                    }
                });
                index = ONMAP_API.downArray.indexOf(findItem);
                break;
            case 7 :    //1:25,000
                $.each(OLDMAP_API.downArray, function(idx, item) {
                    if(item.codes == obj.codes) {
                        findItem = item;
                        return findItem;
                    }
                });
                index = OLDMAP_API.downArray.indexOf(findItem);
                break;
            case 11 : //공공측량
                $.each(SURVEYING_API.downArray, function(idx, item) {
                    if (item.mapNo == obj.mapNo && item.psCd==obj.psCd && item.mapTitle==obj.mapTitle) {
                        findItem = item;
                        return findItem;
                    }
                });
                index = SURVEYING_API.downArray.indexOf(findItem);
                break;
        }
        return index;
    },

    //데이터 없을 시 UI 처리(3스텝으로 데이터 구성시)
    noDataView : function(bool) {
        //no Data
        if(bool == true) {
            $('#totalSearchNoResult').show();
            $('#totalSearchResult').hide();
            $('#totalSearch>section.result').addClass('noResult');
        } else {
            $('#totalSearchNoResult').hide();
            $('#totalSearchResult').show();
            $('#totalSearch>section.result').removeClass('noResult');
        }
    },

    //초기 이벤트 등록
    eventListner : function(){
        /**
         * 모바일
         */
        //이전단계
        $('#totalSearch .stepControl.prev').click(function(e) {
            if ($('main.map.total').is('._mapListOn')) {
                $('main.map.total').removeClass('_mapListOn');
            } else if ($('main.map.total').is('._categoryOn')) {
                $('main.map.total').removeClass('_categoryOn');
            } else if ($('main.map.total').is('._resultOn')) {
                $('main.map.total').removeClass('_resultOn');
            }

        });
        //새로고침
        $('#totalSearch .stepControl.reset').click(function(e) {
            integ.init();
            $('main.map.total').removeClass('_resultOn');

        });

        //구지도 축척에 따른 년도 변경
        $('#o_select1').change(function(){
            var opt = '<option value="">년도 선택</option>';
            switch(this.value){
                case 'PC200K':
                    opt += '<option value="PC200K_1945">1910 ~ 1930</option>';
                    break;
                case 'PC350K':
                    opt += '<option value="PC350K_1945">1910 ~ 1930</option>';
                    break;
                case 'PC500K':
                    opt += '<option value="PC500K_1945">1910 ~ 1930</option>';
                    break;
                case 'PT025K':
                    opt += '<option value="PC025K_1945">1910 ~ 1930</option>';
                    opt += '<option value="PT025K_1960">1960년대</option>';
                    opt += '<option value="PT025K_1970">1970년대</option>';
                    opt += '<option value="PT025K_1980">1980년대</option>';
                    opt += '<option value="PT025K_1990">1990년대</option>';
                    opt += '<option value="PT025K_2000">2000년대</option>';
                    opt += '<option value="PT025K_2011">2011년</option>';
                    opt += '<option value="PT025K_2013">2013년</option>';
                    opt += '<option value="PT025K_2015">2015년</option>';

                    break;
                case 'PT050K':
                    opt += '<option value="PC050K_1945">1910 ~ 1930</option>';
                    opt += '<option value="PT050K_1960">1960년대</option>';
                    opt += '<option value="PT050K_1970">1970년대</option>';
                    opt += '<option value="PT050K_1980">1980년대</option>';
                    opt += '<option value="PT050K_1990">1990년대</option>';
                    opt += '<option value="PT050K_2000">2000년대</option>';
                    opt += '<option value="PT050K_2011">2011년</option>';
                    opt += '<option value="PT050K_2013">2013년</option>';
                    opt += '<option value="PT050K_2015">2015년</option>';
                    break;
                case 'PT250K':
                    opt += '<option value="PT250K_1960">1960년대</option>';
                    opt += '<option value="PT250K_1970">1970년대</option>';
                    opt += '<option value="PT250K_1970_solid">1970년대(입체)</option>';
                    opt += '<option value="PT250K_1980">1980년대</option>';
                    opt += '<option value="PT250K_1990">1990년대</option>';
                    opt += '<option value="PT250K_2000">2000년대</option>';
                    opt += '<option value="PT250K_2011">2011년</option>';
                    break;
            }

            $('#o_select2').html(opt);

        });

        //통합검색 버튼 클릭 시
        $('#btnTotalSearch').click(function(){
            integ.searchType = 0;
            integ.searchForm = 0;
            //integ.simpleClear();
            integ.searchHistFlag = true;
            integ.search(1);
        });

        //통합검색키워드 엔터 검색 시
        $("#totalSearchKeyword").keydown(function(key) {
            if (key.keyCode == 13) {
                integ.searchType = 0;
                integ.searchForm = 0;
                integ.simpleClear();
                integ.searchHistFlag = true;
                integ.search(1);
            }
        });

        /**
         * 개수 목록 클릭 시
         */
        $($('#totalSearch nav.category').find('ul.map').find('li')).click(function(e) {
            var totalCount = '';
            $('#totalSearch nav.category').find('ul.map').find('li').attr('class', '');
            $(this).attr('class', 'on');
            if(simple.settings.scale != null) {
            	SIMPLE_MEASURE_API.search();
            	return;
            }
            $('#totalSearch section.mapList').hide();    //전체 파일목록 숨김
            mapQuery.scale =''; // 축척 초기화

            OLDMAP_API.clearOldLayer(); //구지도 광복이전지형도 레이어 삭제
            if(ncpFlag != true) integ.clear();
            integ.downLoadObjectInit();   //다운로드 목록 초기화

            //1:수치지도, 2:항공사진, 3:정사영상, 4:공개DEM, 5:국가기준점, 6:온맵, 7:구지도, 8:공공측량
            switch ($(this).find('button').val()) {
                case '1' :
                    totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text();
                    $('#totalSearch section.mapList.measure').find('._accordion > li').removeClass('on');
                    $('#totalSearch section.mapList.measure').find('.items').html('');
                    $.each($('#totalSearch section.mapList.measure').find('ul._accordion').find('li'), function(idx, item){
                        $($('#totalSearch section.mapList.measure').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                    });
                    if(totalCount == '(0)') MEASURE_API.obj.items = "";
                    $('#totalSearch section.mapList.measure').show();
                    MEASURE_API.search();
                    break;
                case '2' :
                	loading(true);
                    totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text();
                    $('#totalSearch section.mapList.aerial').find('._accordion').html('');
                    $.each($('#totalSearch section.mapList.aerial').find('ul._accordion').find('li'), function(idx, item){
                        $($('#totalSearch section.mapList.aerial').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                    });
                    $('#totalSearch section.mapList.aerial').show();
                    AIR_API.search();
                    break;
                case '3' :
                	loading(true);
                    totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[2]).find('strong').text();
                    $('#totalSearch section.mapList.video').find('.items').html('');
                    $.each($('#totalSearch section.mapList.video').find('ul._accordion').find('li'), function(idx, item){
                        $($('#totalSearch section.mapList.video').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                    });
                    $('#totalSearch section.mapList.video').show();
                    PICTURE_API.search();
                    break;
                case '4' :
                	loading(true);
                    totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[3]).find('strong').text();
                    $('#totalSearch section.mapList.dem').find('.items').html('');
                    $.each($('#totalSearch section.mapList.dem').find('ul._accordion').find('li'), function(idx, item){
                        $($('#totalSearch section.mapList.dem').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                    });
                    $('#totalSearch section.mapList.dem').show();
                    DEM_API.search();
                    break;
                case '5' :
                    totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text();
                    $('#totalSearch section.mapList.survey').find('.items').html('');
                    //Click btn css remove ADD SIW
                    $('#totalSearch section.mapList.measure').find('._accordion > li').removeClass('on');
                    $.each($('#totalSearch section.mapList.survey').find('ul._accordion').find('li'), function(idx, item){
                        $($('#totalSearch section.mapList.survey').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                    });
                    $('#totalSearch section.mapList.survey').show();
                    // 통합검색 측량기준점 초기화.
                    //SURVEY_API.searchGuk();
                    SURVEY_API.searchGukcount();
                    break;
                case '6' :
                    var totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text();
                    $('#totalSearch section.mapList.onmap').find('.items').html('');
                    
                    //상단 바 초기화
                    $('#totalSearch section.mapList.onmap ._accordion>li').removeClass('on');

                    if(totalCount == '(0)') {
                        ONMAP_API.obj.items = "";
                        $.each($('#totalSearch section.mapList.onmap').find('ul._accordion').find('li'), function(idx, item){
                            $($('#totalSearch section.mapList.onmap').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                        });
                    }
                    $('#totalSearch section.mapList.onmap').show();
                    ONMAP_API.search();
                    break;
                case '7' :
                    var totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[6]).find('strong').text();
                    $('#totalSearch section.mapList.old').find('.items').html('');
                    if(totalCount == '(0)') {
                        $.each($('#totalSearch section.mapList.old').find('ul._accordion').find('li'), function(idx, item){
                            $($('#totalSearch section.mapList.old').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                        });
                    }
                    $('#totalSearch section.mapList.old').show();
                    OLDMAP_API.search();
                    //2026.06.08 안충현 주무관님 요청으로 종이지도 검색시 배경지도(종이지도) 호출 주석처리
                    //OLDMAP_API.createOldLayer2(); // 종이지도 지도 호출 안하게 수정.
                    break;
                //공공측량 추가(화면 li 순서)
                case '8' :
                    totalCount = $($('#totalSearch nav.category').find('ul.map').find('li')[7]).find('strong').text();
                    $('#totalSearch section.mapList.surveying').find('._accordion > li').removeClass('on');
                    $('#totalSearch section.mapList.surveying').find('.items').html('');
                    if(totalCount == '(0)') {
                        $.each($('#totalSearch section.mapList.surveying').find('ul._accordion').find('li'), function(idx, item){
                            $($('#totalSearch section.mapList.surveying').find('ul._accordion').find('li')[idx]).find('strong').text('(0)');
                        });
                    }
                    $('#totalSearch section.mapList.surveying').show();
                    SURVEYING_API.search();
                    break;
            }
            $('main.map.total').addClass('_mapListOn');
        });

        //정보시스템 카테고리 클릭 시
        $($('#totalSearch nav.category').find('dl.information').find('li')).click(function(e) {
            $('#totalSearch nav.category').find('dl.information').find('li').attr('class', '');
            $(this).attr('class', 'on');
            $('#totalSearch section.mapList').hide();    //전체 파일목록 숨김
            mark_step3_clear();     //레이어 초기화
            //1:수치지도, 2:항공사진, 3:정사영상, 4:공개DEM, 5:국가기준점, 6:온맵, 7:구지도,   8:측량역사, 9:영상비교
            switch ($(this).find('button').val()) {
                case '8' :
                    $('#totalSearch section.mapList.infoHistory').find('.items').html('');
                    $('#totalSearch section.mapList.infoHistory').show();
                    INFO_HISTORY_API.search();

                    break;
                case '9' :
                    $('#totalSearch section.mapList.infoVideo').find('.items').html('');
                    $('#totalSearch section.mapList.infoVideo').show();
                    INFO_VIDEO_API.search();
                    break;
            }
            $('main.map.total').addClass('_mapListOn');
        });

        //각 카테고리별 파일 상세 필터링 클릭 시
        $('#totalSearch section.mapList').find('button.filtering').click(function(){
            //integ.searchType = 0;
            if(ncpFlag != true) integ.clear();
            switch ($(this).val()) {
                case 'aerial' :
                    $('#totalSearch section.mapList.aerial').find('._accordion').html('');
                    AIR_API.search();
                    $('#totalSearch section.mapList.aerial').show();
                    break;
                case 'video' :
                    $('#totalSearch section.mapList.video').find('.items').html('');
                    PICTURE_API.search();
                    $('#totalSearch section.mapList.video').show();
                    break;
                case 'dem' :
                    $('#totalSearch section.mapList.dem').find('.items').html('');
                    DEM_API.search();
                    $('#totalSearch section.mapList.dem').show();
                    break;
                case 'survey' :
                    $('#totalSearch section.mapList.survey').find('.items').html('');
                    SURVEY_API.searchGuk();
                    $('#totalSearch section.mapList.survey').show();
                    break;
                case 'old' :
                    OLDMAP_API.filtering();
                    $('#totalSearch section.mapList.old').show();
                    break;
                case 'surveying' :
                    $('#totalSearch section.mapList.surveying').find('.items').html('');
                    SURVEYING_API.filtering();
                    $('#totalSearch section.mapList.surveying').show();
                    break;
            }
        });

        //파일목록 온라인 다운로드 버튼
        $('#totalSearch section.mapList button.download:not(.all), .oldmap section.mapList button.download:not(.all), .ncp section.mapList button.download:not(.all)').click(function(){
            var mapType = $(this).val();
            var orderGb = 'online';
            var airDownYn = null;   //항공사진 출력 여부
            var arr = new Array();
            var msg = '';
            var mapLenResult = true;
            var airLenResult = true;
            switch (mapType) {
                case '1' :  //수치지도    *전역변수로 괸리
                    arr = MEASURE_API.downArray;

                    if(arr.length > 100) {
                        msg = '수치지도는 100매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    break;
                case '2' :  //항공사진
                    $(":checkbox[name='cb_air']:checked").each(function () {
                        var obj = {};
                        obj.ids = $(this).attr('objid');
                        arr.push(obj);
                    });
                    airDownYn = 'Y';
                    if(arr.length > 8) {
                        msg = '항공사진은 8매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    } else {
                    	var airPreparing = airCnt();
                        if((airPreparing + arr.length) > 50) {
                            msg = '항공사진 신청은 50매로 제한되어 있습니다.<br>' +
                            '신청내역(50매)이 처리된 후 다시 신청 가능합니다.<br>' +
                            '( 신청 매수 : ' + airPreparing + '매 / 50매 )';
                            mapLenResult = false;
                            airLenResult = false;
                        } else if ((airPreparing + arr.length) == 50){
                        	msg = '50번째 신청하셨습니다. <br>' +
                        		'항공사진 신청은 50매로 제한되어 있습니다. <br>' +
                        		'신청내역(50매)이 처리된 후 다시 신청 가능합니다.';
                        	airLenResult = false;
                        }
                    }

                    break;
                case '3' :  //정사영상
                    $(":checkbox[name='cb_picture']:checked").each(function () {
                        var obj = {};
                        obj.ids = $(this).attr('objid');
                        arr.push(obj);
                    });

                    if(arr.length > 18) {
                        msg = '정사영상은 18매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }
                    break;
                case '4' :  //공개DEM
                    $(":checkbox[name='cb_dem']:checked").each(function () {
                        var obj = {};
                        if($(this).attr('sigu') != null && $(this).attr('sigu') != 'undefined') {
                            obj.types = 'bound';
                        } else {
                            obj.types = 'index';
                        }
                        obj.years = $(this).attr('year');
                        obj.nums = $(this).attr('num');
                        obj.names = $(this).attr('mapname');
                        arr.push(obj);
                    });

                    if(arr.length > 18) {
                        msg = 'DEM은 18매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }
                    break;
                case '5' :  //측량기준점
                    $(":checkbox[name='cb_tbncp']:checked").each(function () {
                        var obj = {};
                        obj.ufids = $(this).attr('ufid');
                        obj.ncpTy = '1';
                        obj.histSn = $(this).attr('histSn');
                        arr.push(obj);
                    });

                    if(arr.length > 75) {
                        msg = '국가기준점은 75매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }
                    break;
                case '6' :  //온맵        *전역변수로 괸리
                    arr = ONMAP_API.downArray;
                    if(arr.length > 18) {
                        msg = '온맵은 18매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }
                    break;
                case '7' :  //구지도       *전역변수로 괸리
                    oldArr = OLDMAP_API.downArray;
                    var arrsize = oldArr.length;
					for (var i = 0; i < arrsize; i++) {
						var vArr = new Array();
						vArr = oldArr[i].codes.split("^");
						
						var obj = new Object();
						obj.codes = vArr[0];
						obj.blindness = vArr[1];
						obj.oldTy = oldArr[0].oldTy;
						arr.push(obj);
					}

                    if(arr.length > 75) {
                        msg = '구지도는 75매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }
                    break;
                case '11' :  //공공측량
                    arr = SURVEYING_API.downArray;

                    if(arr.length > 75) {
                        msg = '공공측량은 75매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }
                    break;
            }
            //console.log('통합검색 온라인 다운로드 목록 ',arr);
            if(arr.length == 0) {
                alert('선택한 목록이 없습니다.');
            }else {

                if(mapLenResult == false) {
                	if(airLenResult == false) {
                		alertMsg(msg);
                		$('.main.popup').css("height","115%");
                	} else {
                    alertMsg(msg);
                	}
                } else {
                	if(airLenResult == false) {
                		setModalPopup({
                	        "title":"국토지리정보원",
                	        "body" : "<p class=\"caution\">" + msg + "</p>",
                	        "class":"alert",
                	        "buttons" : {
                	            "확인" : {
                	                "func" : function() {
                	                	modalIntercept = false;
                	                    modalPopup(true);
                	                	downloadMapData(mapType, orderGb, arr, airDownYn);
                	                }
                	            }
                	        }
                	    });
                		$('.main.popup').css("height","115%");
                	} else {
                		downloadMapData(mapType, orderGb, arr, airDownYn);
                	}
                }
            }

        });

        //전체 다운로드
        $('#totalSearch section.mapList button.download.all, .oldmap section.mapList button.download.all, .ncp section.mapList button.download.all').click(function(){
            var mapType = $(this).val();
            var orderGb = 'online';
            var airDownYn = null;   //항공사진 출력 여부
            var arr = new Array();
            var msg = '';
            var mapLenResult = true;
            var resultList = $(this).closest('.mapList').find('.wrap > ul').find('.on').find('.items').find('input:checkbox:not(:disabled)');
            var resultCount = 0;

            if(mapType == '3' || mapType == '4')  // 정사영상 공개DEM은 element구조가 다름
                resultList = $(this).closest('.mapList').find('.wrap').find('.items').find('input:checkbox:not(:disabled)');

            resultCount = resultList.length;
            //console.log('resultCount : ' + resultCount);

            switch (mapType) {
                case '1' :  //수치지도    *전역변수로 괸리

                    if(resultCount > 100) {
                        msg = '수치지도는 100매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        var type = $(this).attr('mapType');
                        obj.orderTp = $(this).attr('mapType');
                        obj.mapScale = $(this).attr('scale');
                        obj.mapNo = $(this).attr('num');
                        obj.mapName = $(this).attr('nam');
                        obj.mapHistoryNo = $(this).attr('hisno');
                        obj.mapKind = '';   //0 : 수치지형도, 1: 토지특성도, 2: 토지이용현황도, 3: 수치지도2.0, 4: 연안해역기본도" [1], 연속수치지도 [2], 기본공간정보 [1]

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
                                var format = new ol.format.WKT();
                                var v = new ol.extent.getCenter(format.readGeometry(mapQuery.wkt).getExtent());
                                var rd = (parseFloat($(this).attr('maxx')) - parseFloat($(this).attr('minx')))/2;

                                //obj.coordx = Math.floor(v.geometry.getCentroid().x*100)/100 + ' ' + Math.floor(v.geometry.getCentroid().y*100)/100;
                                obj.coordx = Math.floor(v[0]*100)/100;
                                //obj.coordy = Math.floor(parseFloat($(this).attr('maxx'))*10)/10 + ' ' + Math.floor(parseFloat($(this).attr('maxy'))*10)/10;
                                obj.coordy = Math.floor(v[1]*100)/100;
                                obj.radius = rd;
                            }
                        }

                        //맞춤형 지도
                        if(type == '11') {
                            obj.scaleCd = '21';
                            obj.step_cd = '10';
                            var minx = $(this).attr('minx');
                            var miny = $(this).attr('miny');
                            var maxx = $(this).attr('maxx');
                            var maxy = $(this).attr('maxy');
                            obj.wkt = minx + " " + miny + "," + maxx + " " + miny + "," + maxx + " " + maxy + "," + minx + " " + maxy + "," + minx + " " + miny;

                            //행정구역
                            if(integ.searchForm == 1) {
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
                                //도엽
                            } else if(integ.searchForm == 4) {
                                obj.index = mapQuery.index;
                                obj.step_cd = '10';

                                if(obj.index.length == 8) {
                                    obj.orderTypeCd = '20';
                                } else {
                                    obj.orderTypeCd = '30';
                                }

                                //원형 사각형
                            } else if(integ.searchForm == 2 || integ.searchForm == 3) {
                                obj.orderTypeCd = '30';
                            }

                        }

                        //국가기본도
                        if(type == '12'){
                            //obj.scaleCd = '21'; //축척 코드 제거 (db 구조 변경)
                            //obj.step_cd = '10'; //단계 코드 제거
                            obj.wkt = $(this).attr('wkt');
                            if(integ.searchForm == 1) { // 행정구역

                                //obj.orderTypeCd = '10';
                                obj.sido = '';
                                obj.sigungu = '';
                                if($(this).attr('gu') == 'all') {
                                    obj.sido = gfn_set_rpad($(this).attr('si'), 10, '0');
                                    obj.sigungu = 'all';
                                    obj.orderTypeCd = '11'; // 시도단위
                                } else {
                                    obj.sido = '0';
                                    obj.sigungu = gfn_set_rpad($(this).attr('gu'), 10, '0');
                                    obj.orderTypeCd = '12'; // 시군구단위
                                }

                            }else if(integ.searchForm == 2){
                                obj.orderTypeCd = '40';
                            }else if(integ.searchForm == 3){
                                obj.orderTypeCd = '30';
                            }else if(integ.searchForm == 4){ //도엽 단위, 국가기본도 제공 X (추후 제공 필요시 작성)

                            }
                        }
                        arr.push(obj);
                    });

                    break;
                case '2' :  //항공사진

                    if(resultCount > 8) {
                        msg = '항공사진은 8매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        obj.ids = $(this).attr('objid');
                        arr.push(obj);
                    });

                    airDownYn = 'Y';

                    break;
                case '3' :  //정사영상

                    if(resultCount > 18) {
                        msg = '정사영상은 18매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        obj.ids = $(this).attr('objid');
                        arr.push(obj);
                    });

                    break;
                case '4' :  //공개DEM

                    if(resultCount > 18) {
                        msg = 'DEM은 18매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        if($(this).attr('sigu') != null && $(this).attr('sigu') != 'undefined') {
                            obj.types = 'bound';
                        } else {
                            obj.types = 'index';
                        }
                        obj.years = $(this).attr('year');
                        obj.nums = $(this).attr('num');
                        obj.names = $(this).attr('mapname');
                        arr.push(obj);
                    });

                    break;
                case '5' :  //측량기준점

                    if(resultCount > 75) {
                        msg = '국가기준점은 75매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        obj.ufids = $(this).attr('ufid');
                        obj.ncpTy = '1';
                        obj.histSn = $(this).attr('histSn');
                        arr.push(obj);
                    });

                    break;
                case '6' :  //온맵        *전역변수로 괸리

                    if(resultCount > 18) {
                        msg = '온맵은 18매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        obj.type = $(this).attr('mapType');
                        obj.num = $(this).attr('num');
                        obj.name = $(this).attr('nam');
                        obj.minx = $(this).attr('minx');
                        obj.miny = $(this).attr('miny');
                        obj.maxx = $(this).attr('maxx');
                        obj.maxy = $(this).attr('maxy');
                        obj.year = $(this).attr('year');
                        obj.blindness = $(this).attr('blindness');
                        obj.scale = ($(this).attr('scale') == 'undefined') ? undefined : $(this).attr('scale');

                        if (integ.findDownLoadItemsIndex(6, obj) == -1) {
                            arr.push(obj);
                        }

                    });

                    break;
                case '7' :  //구지도       *전역변수로 괸리
                    if(resultCount > 75) {
                        msg = '구지도는 75매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var obj = {};
                        
                        var mapcode = $(this).attr('mapcode');
                        var vArr = new Array();
						vArr = mapcode.split("^");
						
                        obj.codes = vArr[0];
						obj.blindness = vArr[1];

                        if(integ.findDownLoadItemsIndex(7, obj) == -1) {
                            arr.push(obj);
                        }
                    });
                    break;
                case '11' :  //공공측량

                    if(resultCount > 75) {
                        msg = '공공측량은 75매 이상 다운로드 할 수 없습니다.';
                        mapLenResult = false;
                    }

                    $(resultList).each(function () {
                        var type = $(this).attr('mapType');
                        var obj = {};
                        obj.orderTp = $(this).attr('mapType');
                        obj.mapKind = '';							// 필수값인지 확인필요.
                        obj.mapType = $(this).attr('mapType'); 		//type
                        obj.workNo = $(this).attr('workNo');		//고유번호(작업번호)
                        obj.workRevNo = $(this).attr('workRevNo');	//작업이력번호
                        obj.mapNo = $(this).attr('num'); 			//검토번호
                        obj.mapName = $(this).attr('nam'); 			//데이터이름
                        obj.psCd = $(this).attr('psCd');  			//성과종류
                        obj.mapTitle = $(this).attr('title');  		//식별자명칭
                        obj.kndCd = $(this).attr('kndCd');  		//자료종류
                        obj.minx = $(this).attr('minx');
                        obj.miny = $(this).attr('miny');
                        obj.maxx = $(this).attr('maxx');
                        obj.maxy = $(this).attr('maxy');
                        obj.refrcDescription = $(this).attr('refrcDescription');

                        //공공측량 타입 (0:공공기준점 / 1:수치지도 / 2:지형현황도 / 3:지상기준점 / 4:수치주제도 / 5:기타)
                        if (type == '0' || type == '1' || type == '2' || type == '3' || type == '4') {
                            obj.mapKind = '0';
                        } else if (type == '5') {
                            obj.mapKind = '2';
                        } else {
                            obj.mapKind = '1';
                        }

                        if (integ.findDownLoadItemsIndex(11, obj) == -1) {
                            arr.push(obj);
                        }
                    });

                    break;
            }
            //console.log('통합검색 온라인 다운로드 목록 ',arr);
            if(resultCount == 0) {
                alert('선택한 목록이 없습니다.');
            }else {
                if(mapLenResult == false) {
                	MEASURE_API.nrmPrevewClear();
                    alertMsg(msg);
                } else {
                    //console.log('arr : ' + JSON.stringify(arr));
                    downloadMapData(mapType, orderGb, arr, airDownYn);
                }
            }
        });

        //오프라인 다운로드
        $('#totalSearch section.mapList').find('button.offline').click(function(){
            var mapType = $(this).val();
            var orderGb = 'offline';
            var airDownYn = null;

            var arr = new Array();
            switch (mapType) {
                case '1' :  //수치지도    *전역변수로 괸리
                    arr = MEASURE_API.downArray;
                    break;
                case '2' :  //항공사진 출력
                    $(":checkbox[name='cb_air']:checked").each(function () {
                        var obj = {};
                        obj.ids = $(this).attr('objid');
                        arr.push(obj);
                    });
                    airDownYn = 'N';
                    orderGb = 'online';
                    break;
                case '3' :  //정사영상
                    $(":checkbox[name='cb_picture']:checked").each(function () {
                        var obj = {};
                        obj.ids = $(this).attr('objid');
                        arr.push(obj);
                    });
                    break;
                case '11' :  //공공측량
                    arr = SURVEYING_API.downArray;
                    break;

            }
            //console.log('통합검색 오프라인 / 출력 다운로드 목록 ',arr);
            if(arr.length == 0) {
                alert('선택한 목록이 없습니다.');
            }else {
                downloadMapData(mapType, orderGb, arr, airDownYn);
            }

        });

    },

    //키워드 체크
    searchVaildation : function(){
        var obj = {
            result : true,
            msg : ''
        };
        if($("#totalSearchKeyword").val() == ''){
            obj.result = false;
            obj.msg = '검색어를 입력하십시오';
            return obj;
        }

        return obj;
    },

    /**
     * 통합 1차 검색
     * 1. 결과에 따른 페이징 처리
     * 2. 결과 목록 클릭시 전체 항목 개수 구하기
     * @param pageNo
     * @returns {boolean}
     */
    search : function(pageNo) {
    	var keyword = $('#totalSearchKeyword').val();
    	integ.init2();
    	ncpFlag = false;
    	$('#totalSearchKeyword').val(keyword);
    	$('nav.paging').html('<ol><li><button type="button"">1</button></li></ol>');
    	var validation = integ.searchVaildation();
    	$(":checkbox[name='cb_tbncp']:checked").prop('checked', false); // 기준점에서 체크된 데이터 초기화
    	
    	if(validation.result == false) {
    		alertMsg(validation.msg);
    		return false;
    	} else {
    		mark_step3_clear();
    		// 수치지도 미리보기 레이어 삭제
    		MEASURE_API.nrmPrevewClear();
    		$('main.map.total').removeClass('_categoryOn _mapListOn');
    		
    		$('#totalSearch>section.result').find('ul.list').html('');
    		
    		//1차 도엽번호 검색
    		TOTAL_SEARCH.indexNum(pageNo, function(callback) {
    			if(callback == true) {
    				$('#totalSearch>section.result').removeClass('off');
    				integ.simpleClear();
    				integ.noDataView(false);
    				$('main.map.total').addClass('_resultOn');
    				$('.category').hide();
//    				if(integ.searchHistFlag == true){
//    					SEARCH_HIST.searchHist(keyword,'Y');
//    				}
//    				integ.searchHistFlag = false;
    			} else {
    				//2차 도엽이름 검색
    				TOTAL_SEARCH.indexName(pageNo, function(callback) {
    					if(callback == true) {
    						$('#totalSearch>section.result').removeClass('off');
    						integ.simpleClear();
    						integ.noDataView(false);
    						$('main.map.total').addClass('_resultOn');
    						$('.category').hide();
//    						if(integ.searchHistFlag == true){
//    							SEARCH_HIST.searchHist(keyword,'Y');
//    						}
//    						integ.searchHistFlag = false;
    					} else {
    						//3차 주소 검색
    						TOTAL_SEARCH.address(pageNo, function(callback) {
    							if(callback == true) {
    								$('#totalSearch>section.result').removeClass('off');
    								integ.simpleClear();
    								integ.noDataView(false);
    								$('main.map.total').addClass('_resultOn');
    								$('.category').hide();
//    								if(integ.searchHistFlag == true){
//    									SEARCH_HIST.searchHist(keyword,'Y');
//    								}
//    								integ.searchHistFlag = false;
    							} else {
    								TOTAL_SEARCH.poi(pageNo, function(callback) {
    									if(callback == true) {
    										$('#totalSearch>section.result').removeClass('off');
    										integ.simpleClear();
    										integ.noDataView(false);
    										$('main.map.total').addClass('_resultOn');
    										$('.category').hide();
//    										if(integ.searchHistFlag == true){
//    											SEARCH_HIST.searchHist(keyword,'Y');
//    										}
//    										integ.searchHistFlag = false;
    									} else {
    										ncpFlag = true;
    										SURVEY_API.totalCount();
    									}
    								});
    							}
    						});
    					}
    				});
    			}
    		});
    	}
    },

    //기존 프로세스가 검색시 해당 카테고리의 총 개수를 먼저 가져온다.
    searchCount : function(value) {
        mark_step3_clear();     //관련 레이어 삭제
        // searchTools.deactivate();

        $('#totalSearch nav.category').find('ul.map').find('li').attr('class', '');
        $('main.map.total').removeClass('_categoryOn _mapListOn');
        integ.noDataView(false);

        MEASURE_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        SURVEYING_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        AIR_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        PICTURE_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        DEM_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        SURVEY_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        ONMAP_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        OLDMAP_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        INFO_HISTORY_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        INFO_VIDEO_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);

        $('main.map.total').addClass('_resultOn');    //카테고리 항목 카운터를 표현해준다.
        $('main.map.total').addClass('_categoryOn');    //카테고리 항목 카운터를 표현해준다.
    },

    //기존 프로세스가 검색시 해당 카테고리의 총 개수를 먼저 가져온다.
    searchIndexMap : function(value, opt) {
        mark_step3_clear();     //관련 레이어 삭제

        $('#totalSearch nav.category').find('ul.map').find('li').attr('class', '');
        $('main.map.total').removeClass('_categoryOn _mapListOn');
        integ.noDataView(false);

        MEASURE_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        // 인덱스 검색 스케일이 5000인 경우
        if(opt){
            PICTURE_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);
        }
        ONMAP_API.totalCount(value.minx, value.miny, value.maxx, value.maxy, value.wkt, value.num, value.sigu, value.ncpName);

        $('main.map.total').addClass('_resultOn');    //카테고리 항목 카운터를 표현해준다.
        $('main.map.total').addClass('_categoryOn');    //카테고리 항목 카운터를 표현해준다.
    },

    // 주소/POI/도엽 검색 이벤트
    eventMarkStep1Multipoint : function(chk){
        if(chk){
            map.on('singleclick', integ.clickMarkStep1Multipoint);
            map.on('pointermove', integ.hoverMarkStep1Multipoint);
        } else {
            map.un('singleclick', integ.clickMarkStep1Multipoint);
            map.un('pointermove', integ.hoverMarkStep1Multipoint);
        }
    },

    clickMarkStep1Multipoint : function(evt){

        var ff = map.hasFeatureAtPixel(evt.pixel);
        var f = map.forEachFeatureAtPixel(
            evt.pixel,
            function(ft, layer){return ft;}
        );
        if(ff == true && featureCompare(f, 'mark_step1_multipoint')) {

            if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                    var feature = tmpVectorLayer.getSource().getFeatures()[i];
                    if (feature.getGeometry().getCoordinates()[0] == f.getGeometry().getCoordinates()[0] &&
                        feature.getGeometry().getCoordinates()[1] == f.getGeometry().getCoordinates()[1]) {

                        // 검색 결과 클릭 이벤트
                        map.getView().setCenter([f.getGeometry().getCoordinates()[0], f.getGeometry().getCoordinates()[1]]);
                        map.getView().setZoom(11);
                        $('.category').show();

                        feature.getStyle().getImage().setScale(1.2);
                        feature.getStyle().setZIndex(11);
                        feature.changed();

                        var searchParam = {};

                        searchParam.minx = f.getGeometry().getCoordinates()[0];
                        searchParam.miny = f.getGeometry().getCoordinates()[1];
                        
                        /* 300m반경 검색 */
                        searchTools.deactivate();
                        integ.searchForm = 3;
                        searchTools.bufferTool.deactivate();

                        searchTools.lon = searchParam.minx;
                        searchTools.lat = searchParam.miny;

                        searchTools.radius = 300;
                        searchTools.zoom = 11;
                        searchTools.bufferTool.activate();

                        //integ.searchForm = 4;
                        //integ.searchCount(searchParam, null);

                    } else {
                        feature.getStyle().getImage().setScale(1);
                        feature.getStyle().setZIndex(10);
                        feature.changed();
                    }
                }
            }

            // 결과 리스트에 선택영역 표시
            $('#totalSearch>section.result ul.list li').removeClass('on');
            $('#totalSearch>section.result ul.list li').each(function(idx, item){
                if (Number($(this).find('button').data('minx')) == f.getGeometry().getCoordinates()[0] &&
                    Number($(this).find('button').data('miny')) == f.getGeometry().getCoordinates()[1]) {
                    $(this).addClass('on');
                }
            });
        }
    },

    //포인터 커서 변경
    hoverMarkStep1Multipoint :function (evt){

        var searchNameIcon = null;

        map.forEachFeatureAtPixel(evt.pixel, function (f) {
            if(featureCompare(f, 'mark_step1_multipoint')){
                searchNameIcon = f;
                f.getStyle().getImage().setScale(1.2);
                f.getStyle().setZIndex(11);
                f.changed();
            }
        });

        if (searchNameIcon) {
            this.getTargetElement().style.cursor = 'pointer';
        } else {
            this.getTargetElement().style.cursor = 'default';

            var minx = null, miny = null;
            $('#totalSearch>section.result ul.list li').each(function(idx, item){
                if ($(this).hasClass('on')) {
                    minx = Number($(this).find('button').data('minx'))
                    miny = Number($(this).find('button').data('miny'))
                }
            });

            for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                var feature = tmpVectorLayer.getSource().getFeatures()[i];
                if (feature.getGeometry().getCoordinates()[0] == minx && feature.getGeometry().getCoordinates()[1] == miny) {
                    feature.getStyle().getImage().setScale(1.2);
                    feature.getStyle().setZIndex(11);
                    feature.changed();
                } else {
                    feature.getStyle().getImage().setScale(1);
                    feature.getStyle().setZIndex(10);
                    feature.changed();
                }
            }
        }
    },

    // 국가기준점 클릭
    eventMarkStep3Point : function(chk){
        if(chk){
            map.on('singleclick', integ.clickMarkStep3Point);
            map.on('pointermove', integ.hoverMarkStep3Point);
        } else {
            map.un('singleclick', integ.clickMarkStep3Point);
            map.un('pointermove', integ.hoverMarkStep3Point);
        }
    },

    clickMarkStep3Point : function(evt){

        // MarkStep3Point overlay 삭제
        for (var i = map.getOverlays().getArray().length - 1; i  > -1; i--) {
            if (map.getOverlays().getArray()[i] && map.getOverlays().getArray()[i].getOptions() && map.getOverlays().getArray()[i].getOptions().type == 'combineSearchStep3Overlay') {
                map.removeOverlay(map.getOverlays().getArray()[i]);
            }
        }

        var ff = map.hasFeatureAtPixel(evt.pixel);
        var f = map.forEachFeatureAtPixel(
            evt.pixel,
            function(ft, layer){return ft;}
        );
        if(ff == true && f.get('fType') && f.get('fType') == 'combineSearchStep3Feature') {

            var ncpPopupContent = document.createElement('div');
            var ncpOverlay = new ol.Overlay({
                element: ncpPopupContent,
                positioning: 'bottom-center',
                stopEvent: false,
                offset: [30, -20],
                type: 'combineSearchStep3Overlay'
            });

            map.addOverlay(ncpOverlay);

            var type = f.get('type');
            var label = f.get('label');
            var ufid = f.get('ufid');
            var cpBassEngNm = f.get('cpBassEngNm');

            if (type === "위성기준점") {
                var layerHtml = '<div class="area-nlipMap-gpscp"  style="position: absolute;background: rgba(0, 0, 0, 0.75);width: 300px;height: 44px;text-align: center;vertical-align: bottom;padding: 4px;border-radius: 5px;z-index:1;display:block; border-radius:18px;">'+
                    '<div>'+
                    '<h3 style="color:#fff; padding-bottom:5px; width:90%; float:left;">[' + type + ']' + label + '</h3><span onclick="gnssPopupRm();" style="float:right; width:10%;">X</span>'+
                    '</div>'+
                    '<div class="btn_box gpscp_btn">'+
                    '<a href="#" class="gpscp_btn01" style="background:#808080 ; color:#ffffff; padding: 0px 3px; margin: 0px 3px;" onclick="javascript:baseInfo(\''+cpBassEngNm+'\', \''+ufid+'\');">상세보기</a>'+
                    '<a href="#" class="gpscp_btn02" style="background:#808080 ; color:#ffffff; padding: 0px 3px; margin: 0px 3px;" onclick="javascript:gnssDataDownLoad(\''+cpBassEngNm+'\', \''+label+'\');">데이터다운로드</a>'+
                    '<a href="#" class="gpscp_btn03" style="background:#808080 ; color:#ffffff; padding: 0px 3px; margin: 0px 3px;" onclick="javascript:gpsBasePointData(\''+cpBassEngNm+'\', \''+ufid+'\');">품질정보</a>'+
                    '<a href="#" class="gpscp_btn04" style="background:#808080 ; color:#ffffff; padding: 0px 3px; margin: 0px 3px;" onclick="javascript:satellite(\''+cpBassEngNm+'\', \''+ufid+'\');">시계열정보</a>'+
                    '</div>'+
                    '</div>';

                ncpPopupContent.innerHTML = layerHtml;

            } else {
                var popup = '';
                if(type=='삼각점'){
                    popup = '<div class="ly_map_info_wrap" style="background: rgba(0, 0, 0, 0.75); position: absolute;left: -132px; border: 0px;width: 200px;height: 60px;top: -60px;text-align: center;vertical-align: bottom;padding: 4px;border-radius: 5px;">' +
                        '<div>' +
                        '<h3 style="color:#fff; padding-bottom:5px;">[' + type + '] ' + label + '</h3>' +
                        '</div>' +
                        '<div style="display: inherit;background: transparent;overflow: inherit;" class="btn_box">' +
                        '<a href="#" class="btn_02" style="cursor: pointer;float: inherit; margin: 0px 3px;" onclick="javascript:renew_popup_ncp(\''+type+'\', \''+ufid+'\', null, \'1\');"></a>' +
                        '<a href="#" class="btn_05" style="cursor: pointer;float: inherit; margin: 0px 3px;" onclick="javascript:renew_popup_ncpHistory(\''+type+'\', \''+ufid+'\');"></a>' +
                        '</div>' +
                        '</div>';
                }else{
                    popup = '<div class="ly_map_info_wrap" style="background: rgba(0, 0, 0, 0.75); position: absolute;left: -132px; border: 0px;width: 200px;height: 60px;top: -60px;text-align: center;vertical-align: bottom;padding: 4px;border-radius: 5px;">' +
                        '<div>' +
                        '<h3 style="color:#fff; padding-bottom:5px;">[' + type + '] ' + label + '</h3>' +
                        '</div>' +
                        '<div style="display: inherit;background: transparent;overflow: inherit;" class="btn_box">' +
                        '<a href="#" class="btn_02" style="cursor: pointer;float: inherit; margin: 0px 3px;" onclick="javascript:renew_popup_ncp(\''+type+'\', \''+ufid+'\', null, \'1\');"></a>' +
                        (type == '수준점' || type == '통합기준점'
                            ? '<a href="#" class="btn_05" style="cursor: pointer;float: inherit; margin: 0px 3px;" onclick="javascript:renew_popup_ncpHistory(\''+type+'\', \''+ufid+'\');"></a>'
                            : ''
                        ) +
                        '</div>' +
                        '</div>';
                }
                ncpPopupContent.innerHTML = popup;
            }

            if(type != undefined){
                ncpOverlay.setPosition(evt.coordinate);
            }
        }
    },

    //포인터 커서 변경
    hoverMarkStep3Point :function (evt){
        var searchNameIcon = null;

        map.forEachFeatureAtPixel(evt.pixel, function (f) {
            if(f.get('fType') && f.get('fType') == 'combineSearchStep3Feature'){
                searchNameIcon = f;
            }
        });

        if (searchNameIcon) {
            this.getTargetElement().style.cursor = 'pointer';
        } else {
            this.getTargetElement().style.cursor = 'default';
        }
    },

    // 지적기준점 클릭
    eventMarkStep3Jijuk : function(chk){
        if(chk){
            map.on('singleclick', integ.clickMarkStep3Jijuk);
            map.on('pointermove', integ.hoverMarkStep3Jijuk);
        } else {
            map.un('singleclick', integ.clickMarkStep3Jijuk);
            map.un('pointermove', integ.hoverMarkStep3Jijuk);
        }
    },

    clickMarkStep3Jijuk : function(evt){

        // MarkStep3Point overlay 삭제
        for (var i = map.getOverlays().getArray().length - 1; i  > -1; i--) {
            if (map.getOverlays().getArray()[i] && map.getOverlays().getArray()[i].getOptions() && map.getOverlays().getArray()[i].getOptions().type == 'combineSearchStep3Overlay') {
                map.removeOverlay(map.getOverlays().getArray()[i]);
            }
        }

        var ff = map.hasFeatureAtPixel(evt.pixel);
        var f = map.forEachFeatureAtPixel(
            evt.pixel,
            function(ft, layer){return ft;}
        );
        if(ff == true && f.get('fType') && f.get('fType') == 'combineSearchStep3Feature') {
            renew_popup_ncpHistory2(f.get('stNm'), f.get('type'), f.get('orgX'), f.get('orgY'), f.get('stDetailLc'), f.get('stNo'), f.get('stLo'), f.get('stLa'), f.get('stAl'));
        }
    },

    //포인터 커서 변경
    hoverMarkStep3Jijuk :function (evt){
        var searchNameIcon = null;

        map.forEachFeatureAtPixel(evt.pixel, function (f) {
            if(f.get('fType') && f.get('fType') == 'combineSearchStep3Feature'){
                searchNameIcon = f;
            }
        });

        if (searchNameIcon) {
            this.getTargetElement().style.cursor = 'pointer';
        } else {
            this.getTargetElement().style.cursor = 'default';
        }
    },
};

/**
 * 1차 통합검색(키워드 검색)
 * @type {{indexNum: totalSearch.indexNum, address: totalSearch.address, indexName: totalSearch.indexName}}
 */
TOTAL_SEARCH = {

    // 도엽번호 검색
    indexNum : function(pageNo, callback){
        var initBounds = null;
        var initValue = null;
        var $li = '';


        // 도엽번호 검색을 수행한다.
        mapQuery.searchIndex($("#totalSearchKeyword").val(), null, null, pageNo, function(datas) {
            var cnt = datas.paginationInfo.totalRecordCount;
            $('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+cnt+'</strong>건</strong>');

            if(cnt == 0) {
                callback(false);
                return false;
            } else {
                $.each(datas.items, function(index, value){
                    var html = '';
                    //var bounds = new ol.Bounds([value.minx, value.miny, value.maxx, value.maxy]);
                    var bounds = [value.minx, value.miny, value.maxx, value.maxy];
                    if (initBounds == null) {
                        //initBounds = new OpenLayers.Bounds([value.minx, value.miny, value.maxx, value.maxy]);
                        initBounds = [value.minx, value.miny, value.maxx, value.maxy];
                        initValue = value;
                    }

                    $li = $('<li>');
                    // 검색 결과 클릭 이벤트
                    $li.on('click', function(e){
                        integ.searchForm = 4;
                        map.getView().fit(bounds, map.getSize());
                        //map.zoomToExtent(bounds);
                        $('.category').show();

                        mark_step1_rect(value.minx, value.miny, value.maxx, value.maxy, value.num);
                        integ.searchCount(value, null);
                        $('#totalSearch>section.result ul.list li').removeClass('on');
                        $(this).addClass('on');
                    });

                    html += '<button type="button">';
                    html += '<p>' + value.num + '</p>';
                    html += '<dl>';
                    html += '<dt>도엽명</dt>';
                    html += '<dd>' + value.name + '</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>축척</dt>';
                    html += '<dd>1:' + gfn_numberFormat(value.idx) + '</dd>';
                    html += '</dl>';
                    html += '</button>';

                    $li.append(html);
                    $('#totalSearch>section.result').find('ul.list').append($li);
                });
                $('nav.paging').html(totalSearchPaging(datas.paginationInfo));
                if (initBounds != null) {
                    //map.zoomToExtent(initBounds);
                    map.getView().fit([initBounds[0], initBounds[1], initBounds[2], initBounds[3]], map.getSize());
                    mark_step1_rect(initValue.minx, initValue.miny, initValue.maxx, initValue.maxy, initValue.num);
                }
                callback(true);
            }
        });
    },

    //도엽명 검색
    indexName : function(pageNo, callback){
        var initBounds = null;
        var initValue = null;
        var $li = '';
        // 도엽명 검색을 수행한다.
        mapQuery.searchIndex(null, $("#totalSearchKeyword").val(), null, pageNo, function(datas) {
            var cnt = datas.paginationInfo.totalRecordCount;
            $('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+cnt+'</strong>건</strong>');

            if(cnt == 0){
                callback(false);
                return false;
            } else {
                $.each(datas.items, function(index, value){
                    var html = '';
                    //var bounds = new OpenLayers.Bounds([value.minx, value.miny, value.maxx, value.maxy]);
                    bounds = [value.minx, value.miny, value.maxx, value.maxy, value.num];
                    if (initBounds == null) {
                        //initBounds = new OpenLayers.Bounds([value.minx, value.miny, value.maxx, value.maxy]);
                        initBounds = [value.minx, value.miny, value.maxx, value.maxy, value.num];
                        initValue = value;
                    }

                    $li = $('<li>');
                    // 검색 결과 클릭 이벤트
                    $li.on('click', function(e){
                        //map.zoomToExtent(bounds);
                        map.getView().fit(bounds, map.getSize());
                        map.getView().setZoom(map.getView().getZoom()-1);
                        mark_step1_rect(value.minx, value.miny, value.maxx, value.maxy, value.num);
                        integ.searchForm = 4;
                        integ.searchCount(value, null);
                        $('.category').show();
                        $('#totalSearch>section.result ul.list li').removeClass('on');
                        $(this).addClass('on');
                    });

                    html += '<button type="button">';
                    html += '<p>' + value.name + '</p>';
                    html += '<dl>';
                    html += '<dt>도엽번호</dt>';
                    html += '<dd>' + value.num + '</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>축척</dt>';
                    html += '<dd>1 : ' + gfn_numberFormat(value.idx) + '</dd>';
                    html += '</dl>';
                    html += '</button>';

                    $li.append(html);
                    $('#totalSearch>section.result').find('ul.list').append($li);
                });


                $('nav.paging').html(totalSearchPaging(datas.paginationInfo));

                if (initBounds != null) {
                    //map.zoomToExtent(initBounds);
                    map.getView().fit([initBounds[0], initBounds[1], initBounds[2], initBounds[3]], map.getSize());
                    map.getView().setZoom(map.getView().getZoom()-1);
                    mark_step1_rect(initValue.minx, initValue.miny, initValue.maxx, initValue.maxy, initValue.num);
                }

                callback(true);
            }
        });
    },
    //주소 검색
    address : function(pageNo, callback) {
        //알파벳 A~Z 담기
        var alpha = new Array();
        for (var i = 65; i <= 90; i++) {
            alpha.push(String.fromCharCode(i));
        }
        var $li = '';
        mapQuery.searchDaum(true, $("#totalSearchKeyword").val(), function (datas) {
            if(datas == null){
                callback(false);
                return;
            }

            var initCoord = null;
            var lblName = null;
           // var $li = '';
            var cnt = 0;
            if(datas != null && datas.meta.total_count != null) {
                cnt = datas.meta.total_count;
            }

            $('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+cnt+'</strong>건</strong>');

            if(cnt == 0){
                callback(false);
                return false;
            } else {
                $.each(datas.documents, function(index, value){
                    var html = '';
                    if (index == 0) {
                        tmpVectorLayer = null;
                        mark_step1_vector();
                    } else if (index >= 10) {
                        return false;
                    }

                    var bName = ''; //Reputation
                    if(value.address_type == 'REGION_ADDR' || value.address_type == 'REGION'){
                        bName = value.address.region_3depth_h_name ? value.address.region_3depth_h_name : value.address.region_2depth_name ? value.address.region_2depth_name : value.address.region_1depth_name ? value.address.region_1depth_name : "";
                    }else{
                        bName = value.road_address.road_name ? value.road_address.road_name : "";
                    }
                    //address_type is null or Incorrect value
                    if (!bName || $.trim(bName) == '') {
                        bName = '-';
                        //bName = '[명칭 없음]';
                    }

                    var address = ''; //Jibun
                    var newAddress = ''; //Doro
                    if(value.address_type == 'ROAD_ADDR' || value.address_type == 'REGION_ADDR'){
                        address = value.address.address_name;
                        //REGION_ADDR correct value
                        if(value.road_address != null){
                            newAddress = value.road_address.address_name;
                        }
                    }else if(value.address_type == 'ROAD'){
                        newAddress = value.road_address.address_name;
                    }else if(value.address_type == 'REGION'){
                        address = value.address.address_name;
                    }else{
                        //address_type is null or keyword searching for value
                        address = value.address_name;
                        newAddress = value.road_address_name;
                    }

                    var px = value.x;
                    var py = value.y;
                    var point = mapQuery.transform('EPSG:4326', 'EPSG:5179', px, py);

                    if (initCoord == null){
                        initCoord = mapQuery.transform('EPSG:4326', 'EPSG:5179', px, py);
                        lblName = bName;
                    }

                    $li = $("<li>");

                    var $p = $li.find('p');
                    // 검색 결과 클릭 이벤트
                    $li.on('click', function(e){
                        map.getView().setCenter([point.x, point.y]);
                        map.getView().setZoom(11);
                        $('.category').show();
                        if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                            for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                                var feature = tmpVectorLayer.getSource().getFeatures()[i];
                                if (feature.getGeometry().getCoordinates()[0] == point.x && feature.getGeometry().getCoordinates()[1] == point.y) {
                                    feature.getStyle().getImage().setScale(1.2);
                                    feature.getStyle().setZIndex(11);
                                    feature.changed();
                                } else {
                                    feature.getStyle().getImage().setScale(1);
                                    feature.getStyle().setZIndex(10);
                                    feature.changed();
                                }
                            }
                        }

                        $('#totalSearch>section.result ul.list li').removeClass('on');
                        $(this).addClass('on');

                        value.minx = point.x;
                        value.miny = point.y;

                        /* 300m반경 검색 */
                        searchTools.deactivate();
                        integ.searchForm = 3;
                        searchTools.bufferTool.deactivate();

                        searchTools.lon = point.x;
                        searchTools.lat = point.y;

                        searchTools.radius = 300;
                        searchTools.zoom = 11;
                        searchTools.bufferTool.activate();

                        //반경검색 변경으로 인한 주석처리
//                        integ.searchForm = 4;
//                        integ.searchCount(value, null);
                    });

                    $li.on('mouseover', function (e) {
                        if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                            for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                                var feature = tmpVectorLayer.getSource().getFeatures()[i];
                                if (feature.getGeometry().getCoordinates()[0] == point.x && feature.getGeometry().getCoordinates()[1] == point.y
                                    && feature.getStyle().getImage().getScale() === 1  && !$(this).hasClass('on')) {
                                    feature.getStyle().getImage().setScale(1.2);
                                    feature.getStyle().setZIndex(11);
                                    feature.changed();
                                }
                            }
                        }
                    });

                    $li.on('mouseout', function (e) {
                        if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                            for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                                var feature = tmpVectorLayer.getSource().getFeatures()[i];
                                if (feature.getGeometry().getCoordinates()[0] == point.x && feature.getGeometry().getCoordinates()[1] == point.y
                                    && feature.getStyle().getImage().getScale() === 1.2 && !$(this).hasClass('on')) {
                                    feature.getStyle().getImage().setScale(1);
                                    feature.getStyle().setZIndex(10);
                                    feature.changed();
                                }
                            }
                        }
                    });

                    // 주소/POI/도엽 클릭 이벤트 비활성화
                    integ.eventMarkStep1Multipoint(true);

                    html += '<button type="button" data-minx="' + point.x + '" data-miny="' + point.y + '">';
                    html += '<em class="poi">'+(alpha[index])+'</em>';
                    html += '<p>' + bName + '</p>';
                    html += '<dl>';
                    html += '<dt>지번</dt>';
                    html += '<dd>' + address + '</dd>';
                    html += '</dl>';
                    html += '<dl>';
                    html += '<dt>도로명</dt>';
                    html += '<dd>' + newAddress + '</dd>';
                    html += '</dl>';
                    html += '</button>';

                    $li.append(html);
                    $('#totalSearch>section.result').find('ul.list').append($li);
                    mark_step1_multipoint(point.x, point.y, bName, index);

                });


                datas.paginationInfo = {};
                datas.paginationInfo.currentPageNo = 1;
                datas.paginationInfo.totalPageCount = 1;
                datas.paginationInfo.totalRecordCount = datas.meta.total_count;
                $('nav.paging').html(totalSearchPaging(datas.paginationInfo));

                if (initCoord != null) {
                    map.getView().setCenter([initCoord.x, initCoord.y]);
                    map.getView().setZoom(11);
                }

                callback(true);
            }
        });
    },

    poi : function(pageNo, callback) {
        var initCoord = null;
        var lblName = null;
        var $li = '';
        var html = '';

        var alpha = new Array();
        for (var i = 65; i <= 90; i++) {
            alpha.push(String.fromCharCode(i));
        }

        mapQuery.searchDaum(false, $("#totalSearchKeyword").val(), function (data) {
            console.log('poi : ',data);

            if (data == null) {
                callback(false);
                return false;
            }

            // Search total count
            var cnt = data.meta.total_count;

            if(cnt > 11) {
                cnt = 10;
            }
            $('#totalSearch>section.result').find('label').html('검색결과 <strong>총 <strong>'+cnt+'</strong>건</strong>');

            $.each(data.documents, function (index, value) {
                html = '';
                if (index == 0) {
                    tmpVectorLayer = null;
                    mark_step1_vector();
                } else if (index >= 10) {
                    return false;
                }

                //Repuptation
                var bName = value.place_name;

                if (!bName || $.trim(bName) == ''){
                    bName = '-';
                    //bName = '[명칭 없음]';
                }
                var address = value.address_name;
                var newAddress = value.road_address_name;
                if (value.isNewAddress == 'Y') { // 도로주소일 경우

                    address = value.road_address_name;
                    newAddress = value.address_name;
                }

                var px = value.x;
                var py = value.y;
                var point = mapQuery.transform('EPSG:4326', 'EPSG:5179', px, py);

                if (initCoord == null) {
                    initCoord = mapQuery.transform('EPSG:4326', 'EPSG:5179', px, py);
                    lblName = bName;
                }

                $li = $('<li>');

                // 검색 결과 클릭 이벤트
                $li.on('click', function (e) {
                    map.getView().setCenter([point.x, point.y]);
                    map.getView().setZoom(11);
                    $('.category').show();

                    if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                        for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                            var feature = tmpVectorLayer.getSource().getFeatures()[i];
                            if (feature.getGeometry().getCoordinates()[0] == point.x && feature.getGeometry().getCoordinates()[1] == point.y) {
                                feature.getStyle().getImage().setScale(1.2);
                                feature.getStyle().setZIndex(11);
                                feature.changed();
                            } else {
                                feature.getStyle().getImage().setScale(1);
                                feature.getStyle().setZIndex(10);
                                feature.changed();
                            }
                        }
                    }

                    $('#totalSearch>section.result ul.list li').removeClass('on');
                    $(this).addClass('on');

                    value.minx = point.x;
                    value.miny = point.y;
                    
                    /* 300m반경 검색 */
                    searchTools.deactivate();
                    integ.searchForm = 3;
                    searchTools.bufferTool.deactivate();

                    searchTools.lon = point.x;
                    searchTools.lat = point.y;

                    searchTools.radius = 300;
                    searchTools.zoom = 11;
                    searchTools.bufferTool.activate();

                    //반경검색으로 인한 주석처리
//                    integ.searchCount(value, null);

                });

                $li.on('mouseover', function (e) {
                    if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                        for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                            var feature = tmpVectorLayer.getSource().getFeatures()[i];
                            if (feature.getGeometry().getCoordinates()[0] == point.x && feature.getGeometry().getCoordinates()[1] == point.y
                                && feature.getStyle().getImage().getScale() === 1  && !$(this).hasClass('on')) {
                                feature.getStyle().getImage().setScale(1.2);
                                feature.getStyle().setZIndex(11);
                                feature.changed();
                            }
                        }
                    }
                });

                $li.on('mouseout', function (e) {
                    if(tmpVectorLayer.getSource().getFeatures().length > 0) {
                        for (var i = 0; i < tmpVectorLayer.getSource().getFeatures().length; i++) {
                            var feature = tmpVectorLayer.getSource().getFeatures()[i];
                            if (feature.getGeometry().getCoordinates()[0] == point.x && feature.getGeometry().getCoordinates()[1] == point.y
                                && feature.getStyle().getImage().getScale() === 1.2 && !$(this).hasClass('on')) {
                                feature.getStyle().getImage().setScale(1);
                                feature.getStyle().setZIndex(10);
                                feature.changed();
                            }
                        }
                    }
                });

                // 주소/POI/도엽 클릭 이벤트 비활성화
                integ.eventMarkStep1Multipoint(true);

                html += '<button type="button" data-minx="' + point.x + '" data-miny="' + point.y + '">';
                html += '<em class="poi">'+(alpha[index])+'</em>';
                html += '<p>' + bName + ' (' + value.phone + ')</p>';
                html += '<dl>';
                html += '<dt>지번</dt>';
                html += '<dd>' + address + '</dd>';
                html += '</dl>';
                html += '<dl>';
                html += '<dt>도로명</dt>';
                html += '<dd>' + newAddress + '</dd>';
                html += '</dl>';
                html += '</button>';

                $li.append(html);
                $('#totalSearch>section.result').find('ul.list').append($li);

                mark_step1_multipoint(point.x, point.y, bName, index);

            });

            if (initCoord != null) {
                map.getView().setCenter([initCoord.x, initCoord.y]);
                map.getView().setZoom(11);
            }

            callback(true);
        });
    }
 };

/**
 * 공공측량 API
 * 좌표체계 변환 필수 !!! EPSG:5179(지도 데이터) -> EPSG:5185,5186,5187,5188(공공측량DB 데이터)
 * ex) 지도표시(지도에맞춤)	EPSG:5185,5186,5187,5188 -> EPSG:5179
 *     DB활용(DB에맞춤) 	EPSG:5179 -> EPSG:5185,5186,5187,5188
 */
var SURVEYING_API = {
	obj : {},
	downArray : [],
	eventListner : false,
	//총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[7]).find('strong').text('(검색중)'); //li인덱스는 jsp참고.
        mapQuery.searchCombine(11, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
        	SURVEYING_API.obj = data;
            if(Object.keys(data).length != 0) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[7]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[7]).find('strong').text('('+0+')');
            }
            SURVEYING_API.search();
        });
    },

    //필터링검색시 카운트변경
    filtering: function() {
    	var _searchType = $('#totalSearch section.mapList.surveying #surveying_searchType').val();
    	var _searchVal = $('#totalSearch section.mapList.surveying #surveying_searchVal').val();
    	var _totalCnt = 0;

    	$($('#totalSearch nav.category').find('ul.map').find('li')[7]).find('strong').text('(검색중)'); //li인덱스는 integSearch.jsp참고
    	$('#totalSearch section.mapList.surveying ._accordion>li>dl>dt button').closest('li').removeClass("on");

    	SURVEYING_API.totalCount(mapQuery.minx, mapQuery.miny, mapQuery.maxx, mapQuery.maxy, mapQuery.wkt, mapQuery.num, mapQuery.sigu, mapQuery.ncpName);
    },

    //공공측량은 메뉴 클릭시 마다 조회
    search : function(type){

        $('#totalSearch section.mapList.surveying').children('.action.download.ea2').hide();
        $('#totalSearch section.mapList.surveying').children('.download').not('.action').show();

        $.each(SURVEYING_API.obj.items, function(index, item){
            $($('#totalSearch section.mapList.surveying').find('._accordion').find('li')[index]).find('strong').text('('+item.cnt+')');
        });

        if(SURVEYING_API.eventListner == false) {
            //클릭시 공공측량 파일 목록 데이터를 가져온다.
            $('#totalSearch section.mapList.surveying ._accordion>li>dl>dt button').unbind("click").click(function() {
                if($(this).closest('li').attr('class') == 'on') {
                    $(this).closest('dl').find('dd').hide();
                    $(this).closest('li').removeClass('on');
                    $(this).closest('.mapList').children('.action.download.ea2').hide();
                    $(this).closest('.mapList').children('.download').not('.action').show();
                } else {
                	loading(true);
                    $('#totalSearch section.mapList.surveying ._accordion>li').removeClass('on');
                    $(this).closest('.mapList').children('.action.download.ea2').show();
                    $(this).closest('.mapList').children('.download').not('.action').hide();
                    type = $(this).val();
                    SURVEYING_API.completed(type, $(this));
                }
            });
            SURVEYING_API.eventListner = true;
        }
    },

    //공공측량 다운로드목록
    completed : function(type, $this) {
        $('#totalSearch section.mapList.surveying').find('li').find('.items').html('');
        var _searchType = $('#totalSearch section.mapList.surveying #surveying_searchType').val();
        var _searchVal = $('#totalSearch section.mapList.surveying #surveying_searchVal').val();
        var html = '';
        var _pointBounds = null;

        //공공측량 타입 (0:공공기준점 / 1:수치지도 / 2:지형현황도 / 3:지상기준점 / 4:수치주제도 / 5:기타)
        mapQuery.searchSurveying(type, _searchType, _searchVal, function(datas) {
        	loading(false);
        	if (datas == null) {
        		return;
        	}

            $.each(datas.items, function(idx, item){
                var gYear = nvl(item.ctrlpntInstlDate, '-');
                var checked = '';
                item.orderTp = type;
                item.mapNo = item.psRuleInstno;
                item.psCd = item.psCd;
                item.mapTitle = item.title;

                if (integ.findDownLoadItemsIndex(11, item) != -1) {
                    checked = 'checked';
                }

                html += '<li>';
                html += '<label><input type="checkbox" '+checked+' name="cb_surveying" '
                	 + 'objid="'+item.psRuleInstno+'" '
                	 + 'mapType="'+type+'" '
                	 + 'minx="'+ (item.minx ? item.minx : 0) +'"  '
                	 + 'miny="'+ (item.miny ? item.miny : 0) +'"  '
                	 + 'maxx="'+ (item.maxx ? item.maxx : 0) +'" '
                	 + 'maxy="'+ (item.maxy ? item.maxy : 0) +'" '
                	 + 'wkt="'+ (item.wkt ? item.wkt : 0) +'" '
                	 + 'title="'+ item.title+'" '
                	 + 'workNo="'+ item.workNo+'" '
                	 + 'workRevNo="'+ item.workRevNo+'" '
                     + 'num="'+ item.psRuleInstno+'" '
                     + 'nam="'+ (item.nm ? item.nm : 0)+'" '
                     + 'psCd="'+ item.psCd+'" '
                     + 'kndCd="'+ item.kndCd+'" '
                     + 'kndNm="'+ item.kndNm+'" '
                     + 'refrcDescription="'+ item.refrcDescription+'" '
                     + 'psNm="'+item.psNm+'"> '
                     + '<i></i>'
                     +  '('+item.kndNm+')' + item.nm
                	 + '</label>';

                html += '<div class="function">';
                html += '<button type="button" class="meta">메타정보</button>';
                html += '</div>';
                html += '<ul class="info">';
                html += '<li>';
                html += '<dl>';
                html += '<dt>사업명</dt>&nbsp;';
                html += '<dd title="' + item.mastPsNm + '">'+ getSubstrTxt(item.mastPsNm) +'</dd>';
                html += '</dl>';
                html += '</li>';
                html += '</ul>';
                html += '</li>';
            });

            $.each($('#totalSearch section.mapList.surveying').find('li').find('.items'), function(menuIdx, menuItem) {
                if($(this).closest('li').find('button').val() == type) {
                    $($('#totalSearch section.mapList.surveying').find('._accordion').find('li')[menuIdx]).find('strong').text('('+datas.items.length+')');
                    $(menuItem).html(html);
                }
            });

            //메타정보조회
            $('#totalSearch section.mapList.surveying').find('.meta').click(function() {
                var $checkbox = $(this).closest('li').find('[type=checkbox]');
                var params = {
                    mapType : $checkbox.attr('mapType'),
                    objid : $checkbox.attr('objid'),
                    psCd : $checkbox.attr('psCd'),
                    psNm : $checkbox.attr('psNm'),
                    title : $checkbox.attr('title'),
                    layer : "surveyingMeta"
                };

                popup_surveyingMetaInfo(params);
            });

            $('input[name="cb_surveying"]').change(function(e) {
                var obj = {};
                obj.orderTp = $(this).attr('mapType');
                obj.mapKind = '';							// 필수값인지 확인필요.
                obj.mapType = $(this).attr('mapType'); 		//type
                obj.workNo = $(this).attr('workNo');		//고유번호(작업번호)
                obj.workRevNo = $(this).attr('workRevNo');	//작업이력번호
                obj.mapNo = $(this).attr('num'); 			//검토번호
                obj.mapName = $(this).attr('nam'); 			//데이터이름
                obj.psCd = $(this).attr('psCd');  			//성과종류
                obj.mapTitle = $(this).attr('title');  		//식별자명칭
                obj.kndCd = $(this).attr('kndCd');  		//자료종류
                obj.minx = $(this).attr('minx');
                obj.miny = $(this).attr('miny');
                obj.maxx = $(this).attr('maxx');
                obj.maxy = $(this).attr('maxy');
                obj.refrcDescription = $(this).attr('refrcDescription');

                //공공측량 타입 (0:공공기준점 / 1:수치지도 / 2:지형현황도 / 3:지상기준점 / 4:수치주제도 / 5:기타)
                if(type == '0' || type == '1' || type == '2' || type == '3' || type == '4') {
                    obj.mapKind = '0';
                } else if(type == '5' ) {
                    obj.mapKind = '2';
                } else {
                    obj.mapKind = '1';
                }

                //체크시 다운로드 목록에 추가
                if($(this).is(':checked') == true) {
                    if(integ.findDownLoadItemsIndex(11, obj) == -1) {
                    	SURVEYING_API.downArray.push(obj);
                    }
                } else {    //해제시 다운로드목록에서 삭제
                    if(integ.findDownLoadItemsIndex(11, obj) != -1) {
                    	SURVEYING_API.downArray.splice(integ.findDownLoadItemsIndex(11, obj), 1);
                    }
                }
                SURVEYING_API.createLayer();
            });

            $this.closest('li').addClass('on');
            $this.closest('dl').find('dd').show();
        });
    },

    //사업목록조회후 영역표시
    createLayer : function() {
    	var cbBound = null;
    	var _pointBounds = null;
    	var _num = $(this).attr('num');
    	var _param = {};

    	//레이어삭제
    	mark_step3_clear();

        $(":checkbox[name='cb_surveying']:checked").each(function (pi, po) {
        	var minx = $(this).attr('minx');
            var miny = $(this).attr('miny');
            var nm = $(this).attr('nam');
            var kndNm = '('+$(this).attr('kndNm')+')';
            var psCd = $(this).attr('psCd');
            var refrcDescription = 'EPSG:' + $(this).attr('refrcDescription');

            if(psCd == '01' || psCd == '05'){	// 공공기준점 or 지상기준점
            	//console.log(refrcDescription + " / proCrdntX : "+minx+" / proCrdntY : "+miny);
                var ctrPoint = mapQuery.transform(refrcDescription, 'EPSG:5179', minx, miny);
                //console.log("x : "+ctrPoint.x+" / y : "+ctrPoint.y);

                mark_step3_point(ctrPoint.x, ctrPoint.y, null, '공공측량', nm, null, true, null);
                //map.setCenter([ctrPoint.x, ctrPoint.y], 11);
                map.getView().setCenter([ctrPoint.x, ctrPoint.y]);
            }else if(psCd == '08'){				// 수치주제도
            	var maxx = $(this).attr('maxx');
                var maxy = $(this).attr('maxy');

            	var min = mapQuery.transform(refrcDescription, 'EPSG:5179', minx, miny);
            	var max = mapQuery.transform(refrcDescription, 'EPSG:5179', maxx, maxy);
            	mark_step3_rect(min.x, min.y, max.x, max.y);

            	//좌표 포커스 확인용
            	// map.zoomToExtent(map.getLayersByName('combineSearch_step3')[0].getDataExtent());
                map.getView().fit([min.x, min.y, max.x, max.y]);
                map.getView().setZoom(map.getView().getZoom()-1);

            }

        	/*
        	//현재 선택한 행정구역정보 or 영역정보
        	if ( (mapQuery.sigu && mapQuery.sigu!="" && mapQuery.sigu!=null)
        	  || (integ.searchForm == 2  || integ.searchForm == 3)
        	) {
        		var min = mapQuery.transform('EPSG:5179', 'EPSG:5186', mapQuery.minx, mapQuery.miny);
	    		var max = mapQuery.transform('EPSG:5179', 'EPSG:5186', mapQuery.maxx, mapQuery.maxy);

        		_param = { "workNo" : $(this).attr("workNo")
            	  		 , "workRevNo" : $(this).attr("workRevNo")
            	  		 , "minx" : min.x
            	  		 , "miny" : min.y
            	  		 , "maxx" : max.x
            	  		 , "maxy" : max.y
            	  		 , "sigu" : mapQuery.sigu
        		};
        	} else {
        		_param = { "workNo" : $(this).attr("workNo")
             	  		 , "workRevNo" : $(this).attr("workRevNo")
             	  		 , "minx" : mapQuery.minx
             	  		 , "miny" : mapQuery.miny
             	  		 , "maxx" : mapQuery.maxx
             	  		 , "maxy" : mapQuery.maxy
        		};
        	}

        	//ajax 사업영역목록 조회할것
    		$.ajax({
                type : "POST",
                url : "/ms/map/surveyingWorkListQuery.do",
                contentType: "application/x-www-form-urlencoded; charset=UTF-8",
                dataType : "json",
                data: _param,
                success : function(_data) {

                	//사업정보가 없는경우
                	if (!_data) {
                		alertMsg('이력정보가 없습니다.');
                		return;
                	}

                	//사업성과갯수만큼 영역표시(공공측량인경우 좌표체계 변환필수!! EPSG:5186->EPSG:5179)
                	$.each(_data.items, function(index, item){
                		var min = mapQuery.transform('EPSG:5186', 'EPSG:5179', item.xmin, item.ymin);
                		var max = mapQuery.transform('EPSG:5186', 'EPSG:5179', item.xmax, item.ymax);
                		mark_step3_rect(min.x, min.y, max.x, max.y);
                	});

                	//좌표 포커스 확인용
                	if(_data.items.length > 0) map.zoomToExtent(map.getLayersByName('combineSearch_step3')[0].getDataExtent());
                }
            });
    		*/
        });
    },

    nrmSite : function(mapType, mapScale, mapNo) {
        var url = '/pd/shbtManage/nrmPopUp.do?mapType='+mapType+'&mapScale='+mapScale+'&mapNo='+mapNo;

        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            success : function(data) {
                setModalPopup({
                    "title":"미리보기",
                    "body" : data,
                    "width" : 830,
                    "height" : 700,
                    "hideButton" : true,
                    "class":"mapPreview"
                });
            }
        });
    }

};

/**
 * 수치지도 API
 * @type {{search: search, totalCount: totalCount}}
 */
var MEASURE_API = {
    obj : {},
    downArray : [],
    nrmPrevewFlag  : false,
    nrmPrevewClear : function(){
    	// 수치지도 미리보기 레이어 전체 초기화
        map.getLayers().forEach(function (layer, i) {
    		if (layer.get('name') == 'nrmGrp') {
//    			nrmGrp = layer;
    			layer.getLayers().clear();
    		}
    	});
    },
    nrmPrevewRemove : function(num, mapType) {
    	// 수치지도 미리보기 레이어 선택 삭제
    	var version = mapType == "0" ? "_v1":"_v2";
    	map.getLayers().forEach(function (grpLayer, i) {
    		if (grpLayer.get('name') == 'nrmGrp') {
    			grpLayer.getLayers().getArray().forEach(function(layer){
    				if(layer.values_.name == num+version) {
    					grpLayer.getLayers().remove(layer);
    				}
    			});
    		}
    	});
    },
    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text('(검색중)');
        mapQuery.searchCombine(1, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            MEASURE_API.obj = data;
            if(Object.keys(data).length != 0) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text('('+0+')');
            }
            MEASURE_API.search(null, null, null);
        });
    },

    //수치지도 검색
    //수치지도는 메뉴 클릭시 마다 조회해서 마지막 정보를 가져온다.
    search : function(type, scale, year){

        $('#totalSearch section.mapList.measure.measure').find('.action.download.ea2').show();
        $('#totalSearch section.mapList.measure.measure').find('.action.download.ea3').hide();

        $.each(MEASURE_API.obj.items, function(index, item){
            $($('#totalSearch section.mapList.measure').find('._accordion').find('li')[index]).find('strong').text('('+item.cnt+')');
        });
        MEASURE_API.searchEvent();
        // 축척 변경시 수치지도 파일 목록 데이터를 가져온다.
        $('#totalSearch section.mapList.measure ._accordion>li>dl>dt select').off('change');
        $('#totalSearch section.mapList.measure ._accordion>li>dl>dt select').change(function() {
        	if($("#totalSearch nav.category ul.map").find('li.on').find('strong').text() != '(0)'){
        		type = $(this).closest('dt').find('button').val();
        		mapQuery.scale = $(this).val();
        		MEASURE_API.nrmPrevewClear();
        		MEASURE_API.completed(type, $(this));
        	}
        });
    },

	//클릭시 수치지도 파일 목록 데이터를 가져온다.
	searchEvent : function() {
		$('#totalSearch section.mapList.measure ._accordion>li>dl>dt button').off('click');
		$('#totalSearch section.mapList.measure ._accordion>li>dl>dt button').click(function() {
			MEASURE_API.nrmPrevewClear();
			if($(this).closest('li').attr('class') == 'on') {
				$(this).closest('dl').find('dd').hide();
				$(this).closest('li').removeClass('on');
				$(this).closest('.mapList').find('.action.download.ea2').show();
				$(this).closest('.mapList').find('.action.download.ea3').hide();
				if($(this).val() == '0' || $(this).val() == '3') mark_step3_clear();
			} else {
				if($("#totalSearch nav.category ul.map").find('li.on').find('strong').text() != '(0)'){
					loading(true);
					$('#totalSearch section.mapList.measure ._accordion>li').removeClass('on');
					
					if(mapQuery.index_scale != null || mapQuery.index_scale != undefined){
						mapQuery.scale = mapQuery.index_scale;
						if($(this).closest('dt').find('select').val() != undefined ){
							$(this).closest('dt').find('select').val(mapQuery.index_scale);
						}
					}
					
					// 축척 셀렉박스가 있는 경우
					if($(this).closest('dt').find('select').val() != undefined ){
						mapQuery.scale = $(this).closest('dt').find('select').val()
					} else {
						mapQuery.scale = null;
					}
					
					type = $(this).val();
					MEASURE_API.completed(type, $(this));
				} else {
					$('#totalSearch section.mapList.measure ._accordion>li').removeClass('on');
					$(this).closest('li').addClass('on');
					$(this).closest('dl').find('dd').show();
				}
				$(this).closest('.mapList').find('.action.download.ea2').hide();
				$(this).closest('.mapList').find('.action.download.ea3').show();
			}
		});
	},

    //20191105
    completed : function(type, $this) {
        $('#totalSearch section.mapList.measure').find('li').find('.items').html('');
        if(type == '0' || type == '3') mark_step3_clear();
        var html = '';
        //수치지도 타입 (수치1.0: 0, 토지: 1, 토지이용: 2, 수치2.0: 3, 연안: 4, 연속: 5, 기본공간정보: 6)
        mapQuery.searchSuchi(type, null, null, function(datas) {
        	loading(false);
        	var features = [];
        	var array = [];
            $.each(datas.items, function(idx, item){
                var gYear = nvl(item.gosiYer, '-');
                let mYear = nvl(item.makeYer, '-');
                var checked = '';
                item.orderTp = type;
                item.mapNo = item.num;
                item.sido = item.si;
                item.sigungu = item.gu;

                //검색방법 설정
                if(type == '5' || type == '6') {
                    item.scaleCd = '21';
                    if(integ.searchForm == 1) { //행정구역
                        item.orderTypeCd = '10';
                        item.sido = '';
                        item.sigungu = '';
                        if(item.gu == 'all') {
                            item.sido = gfn_set_rpad(item.si, 10, '0');
                            item.sigungu = 'all';
                        } else {
                            item.sido = '0';
                            item.sigungu = gfn_set_rpad(item.gu, 10, '0');
                        }
                    } else if(integ.searchForm == 2 || integ.searchForm == 4) { //사각, 도엽
                        item.orderTypeCd = '40';
                        item.coordx = Math.floor(parseFloat(item.minx)*10)/10 + ' ' + Math.floor(parseFloat(item.miny)*10)/10;
                        item.coordy = Math.floor(parseFloat(item.maxx)*10)/10 + ' ' + Math.floor(parseFloat(item.maxy)*10)/10;
                    } else if(integ.searchForm == 3) { //원
                        item.orderTypeCd = '30';
                        var format = new ol.format.WKT();
                        var v = new ol.extent.getCenter(format.readGeometry(mapQuery.wkt).getExtent());
                        var rd = (parseFloat(item.maxx) - parseFloat(item.minx))/2;

                        item.coordx = Math.floor(v[0]*100)/100 + ' ' + Math.floor(v[1]*100)/100;
                        item.coordy = Math.floor(parseFloat(item.maxx)*10)/10 + ' ' + Math.floor(parseFloat(item.maxy)*10)/10;
                        item.radius = rd;
                    }
                }

                //맞춤형 지도
                if(type == '11') {
                    item.scaleCd = '21';
                    item.step_cd = '10';
                    var minx = item.minx;
                    var miny = item.miny;
                    var maxx = item.maxx;
                    var maxy = item.maxy;
                    item.wkt = minx + " " + miny + "," + maxx + " " + miny + "," + maxx + " " + maxy + "," + minx + " " + maxy + "," + minx + " " + miny;

                    //행정구역
                    if(integ.searchForm == 1) {
                        item.orderTypeCd = '10';
                        item.sido = '';
                        item.sigungu = '';
                        if($(this).attr('gu') == 'all') {
                            item.sido = gfn_set_rpad(item.si, 10, '0');
                            item.sigungu = 'all';
                        } else {
                            item.sido = '0';
                            item.sigungu = gfn_set_rpad(item.gu, 10, '0');
                        }
                        //도엽
                    } else if(integ.searchForm == 4) {
                        item.index = mapQuery.index;
                        if(item.index.length == 8) {
                            item.orderTypeCd = '20';
                        } else {
                            item.orderTypeCd = '30';
                        }

                        //원형 사각형
                    } else if(integ.searchForm == 2 || integ.searchForm == 3) {
                        item.orderTypeCd = '30';
                    }

                }

                if(type == '12'){
                	//item.scaleCd = '21';  // 축척 코드 제거 (db 변경, 0813)
                	//item.step_cd = '10';  //단계 코드 제거
                	
                    if(integ.searchForm == 1){
                    	//item.orderTypeCd = '10';
                    	item.sido = '';
                    	item.sigungu = '';
                    	if($(this).attr('gu') == 'all') {
                    		item.sido = gfn_set_rpad(item.si, 10, '0');
                    		item.sigungu = 'all';
                    		item.orderTypeCd = '11'; //도단위
                    	} else {
                    		item.sido = '0';
                    		item.sigungu = gfn_set_rpad(item.gu, 10, '0');
                    		item.orderTypeCd = '12'; //시군구단위
                    	}
                    }else if(integ.searchForm == 2){ // 사각
                    	
                    	//사각형이면 -> Polygon 형태로, 다각형이면 사각형 형태로 강제로 치환
                    	var rectangleType = searchTools.control;
                    	if(rectangleType == 2){
                    		var minx = item.minx;
                            var miny = item.miny;
                            var maxx = item.maxx;
                            var maxy = item.maxy;
                    		item.wkt = "POLYGON((" + minx + " " + miny + "," + maxx + " " + miny + "," + maxx + " " + maxy + "," + minx + " " + maxy + "," + minx + " " + miny + "))";
                    	}
                    	//item.orderTypeCd = '30'
                    	item.orderTypeCd = '40';
                    }else if(integ.searchForm == 3){ // 원
                    	item.orderTypeCd = '30';
                    }else if(integ.searchForm == 4){ //도엽 (국가기본도 도엽단위 제공 안함), 추후 제공 시 작성 필요.
                    
                    }
                    
                }
                
                if(integ.findDownLoadItemsIndex(1, item) != -1) {
                    checked = 'checked';
                    if(type == '0' || type == '3') {
                    	var ext = item.fileExt;
                    	
                    	var text = '';
                    	if(ext == 'ngi'){
                    		if($("#totalSearchResult").parent().attr('class') == 'result'){
                        		text = '\n\n\nNGI파일은 미리보기를\n제공하지 않습니다.';
                        	} else {
                        		text = 'NGI파일은 미리보기를\n제공하지 않습니다.';
                        	}
                    	} else {
                    		if(item.orderTp == type && ext != 'ngi'){
             	                array.push(item);
             	            }
                    	}
                    	
                    	var feature = new ol.Feature({
                    	    geometry: new ol.geom.Polygon.fromExtent(new ol.extent.boundingExtent([[$(this).attr('minx'), $(this).attr('miny')], [$(this).attr('maxx'), $(this).attr('maxy')]])),
                    	    text1 : text
                    	});
                        features.push(feature);
                    	
//                    	mark_step3_rect(item.minx, item.miny, item.maxx,item.maxy, item.num);
                    	if(ext != 'ngi' && array.length <= 10){
                    		nrm_prevew(item.num, item.scale, type);
                    	}
                    }
                }

                // 제작년도 - 고시년월의 년도?
                if(gYear.length >= 4) {
                    gYear = gYear.substring(0, 4);
                }
                
                if(mYear.length >= 4) {
                	mYear = mYear.substring(0, 4);
                }


                html += '<li>';
                html += '<label><input type="checkbox" '+checked+' name="cb_suchi" ' +
                    'objid="'+item.objectid+'" ' +
                    'mapType="'+type+'" ' +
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
                if(type != '2' && type != '4' && type != '5' && type != '6' && type != '11' && type != '12') {
                	if(type != '0' && type != '3') html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    html += '<button type="button" class="history">이력보기</button>';
                }
                html += '</div>';
                html += '<ul class="info">';
                html += '<li>';
                html += '<dl>';
                html += '<dt>제작</dt>&nbsp;';
//                html += '<dd>'+gYear +'년</dd>';
                html += '<dd>'+mYear +'년</dd>';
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
            
            if(type == '0' || type == '3') mark_step3_rect2(features);

            $.each($('#totalSearch section.mapList.measure').find('li').find('.items'), function(menuIdx, menuItem) {
                if($(this).closest('li').find('button').val() == type) {
                    $($('#totalSearch section.mapList.measure').find('._accordion').find('li')[menuIdx]).find('strong').text('('+datas.items.length+')');
                    $(menuItem).html(html);
                    if(simple.settings.type) {
                    	$($('#totalSearch nav.category').find('ul.map').find('li')[0]).find('strong').text('('+datas.items.length+')');
                    }
                }
            });

            //미리보기
            $('#totalSearch section.mapList.measure' ).find('.preview').click(function() {
                var $checkbox = $(this).closest('li').find('[type=checkbox]');
                MEASURE_API.nrmSite($checkbox.attr('mapType'), $checkbox.attr('scale'), $checkbox.attr('num'));
            });

            //이력보기
            $('#totalSearch section.mapList.measure').find('.history').click(function() {

            	//수치지도 체크 해제
            	if($('input[name="cb_suchi"]').is(":checked")){
            		$('input[name="cb_suchi"]').prop('checked', false);
            	}
            	
            	// 수치지도 미리보기 초기화
            	MEASURE_API.nrmPrevewClear();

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
                
                
                // 임시 수치지도 1:1000 1.0 2.0 이력 안보이게 수정 
                if(params.scale == "1000"){
                	alertMsg('이력정보가 없습니다.');
                    return false;
                } else {
                	mapQuery.searchSuchiHistory(params, function(historyDatas){
                    	//이력보기 클릭 시 수치지도 선택정보 초기화
                    	integ.downLoadObjectInit();
                        
                        historyDatas = historyDatas.egovMapList;
                        if(historyDatas == undefined || historyDatas.length == 0) {
                            alertMsg('이력정보가 없습니다.');
                            return false;
                        }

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
                            html += '<col style="width: 10%;">';
                            html += '<col style="width: 30%;">';
                            html += '<col style="width: 30%;">';
                            //2021-08-03 수치지도 이력정보 갱신일, 갱신내용 정보 제거
//                            html += '<col style="width: 30px;">';
//                            html += '<col style="width: 65px;">';
//                            html += '<col style="width: 90px;">';
//                            html += '<col style="width: 90px;">';
//                            html += '<col style="width: 15%;">';
                            html += '<col>';
                            html += '</colgroup>';
                            html += '<thead>';
                            html += '<tr>';
                            html += '<th><label><input type="checkbox" name="chkSuchiHistoryAll" onchange="fnHistoryDataCheckAll(this, '+item1+')" value="'+item1+'"><i></i></label></th>';
                            html += '<th>제작일</th>';
                            html += '<th>고시번호</th>';
                            html += '<th>고시일</th>';
                          //2021-08-03 수치지도 이력정보 갱신일, 갱신내용 정보 제거
//                            html += '<th>갱신일</th>';
//                            html += '<th>갱신내용</th>';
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
                                        'mapType="'+type+'" ' +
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
                                    html += '<td>'+item2.productYear+'</td>';
                                    html += '<td>'+item2.noticeNo+'</td>';
                                    html += '<td>'+item2.noticeDate+'</td>';
                                  //2021-08-03 수치지도 이력정보 갱신일, 갱신내용 정보 제거
//                                    html += '<td>'+item2.checkInDate+'</td>';
//                                    html += '<td>'+reason+'</td>';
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
                            "width" : 500,
                            "height" : 650,
                            "class":"mapHistory",
                            //"hideButton" : true,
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
                }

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
                        var format = new ol.format.WKT();
                        var v = new ol.extent.getCenter(format.readGeometry(mapQuery.wkt).getExtent());
                        var rd = (parseFloat($(this).attr('maxx')) - parseFloat($(this).attr('minx')))/2;

                        //obj.coordx = Math.floor(v.geometry.getCentroid().x*100)/100 + ' ' + Math.floor(v.geometry.getCentroid().y*100)/100;
                        obj.coordx = Math.floor(v[0]*100)/100;
                        //obj.coordy = Math.floor(parseFloat($(this).attr('maxx'))*10)/10 + ' ' + Math.floor(parseFloat($(this).attr('maxy'))*10)/10;
                        obj.coordy = Math.floor(v[1]*100)/100
                        obj.radius = rd;
                    }
                }

                //맞춤형 지도
                if(type == '11') {
                    obj.scaleCd = '21';
                    obj.step_cd = '10';
                    var minx = $(this).attr('minx');
                    var miny = $(this).attr('miny');
                    var maxx = $(this).attr('maxx');
                    var maxy = $(this).attr('maxy');
                    obj.wkt = minx + " " + miny + "," + maxx + " " + miny + "," + maxx + " " + maxy + "," + minx + " " + maxy + "," + minx + " " + miny;

                    //행정구역
                    if(integ.searchForm == 1) {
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
                        //도엽
                    } else if(integ.searchForm == 4) {
                        obj.index = mapQuery.index;
                        obj.step_cd = '10';

                        if(obj.index.length == 8) {
                            obj.orderTypeCd = '20';
                        } else {
                            obj.orderTypeCd = '30';
                        }

                        //원형 사각형
                    } else if(integ.searchForm == 2 || integ.searchForm == 3) {
                        obj.orderTypeCd = '30';
                    }

                }
                
                //국가기본도
                if(type == '12'){
                	//obj.scaleCd = '21'; //축척 코드 제거 (db 구조 변경)
                    //obj.step_cd = '10'; //단계 코드 제거
                    obj.wkt = $(this).attr('wkt');
                    if(integ.searchForm == 1) { // 행정구역
                    	
                        //obj.orderTypeCd = '10';
                        obj.sido = '';
                        obj.sigungu = '';
                        if($(this).attr('gu') == 'all') {
                            obj.sido = gfn_set_rpad($(this).attr('si'), 10, '0');
                            obj.sigungu = 'all';
                            obj.orderTypeCd = '11'; // 시도단위
                        } else {
                            obj.sido = '0';
                            obj.sigungu = gfn_set_rpad($(this).attr('gu'), 10, '0');
                            obj.orderTypeCd = '12'; // 시군구단위
                        }
                    	
                    }else if(integ.searchForm == 2){
                    	obj.orderTypeCd = '40';
                    }else if(integ.searchForm == 3){
                    	obj.orderTypeCd = '30';
                    }else if(integ.searchForm == 4){ //도엽 단위, 국가기본도 제공 X (추후 제공 필요시 작성)
                    	
                    }
                }

                //체크시 다운로드 목록에 추가
                if($(this).is(':checked') == true) {
                    if(integ.findDownLoadItemsIndex(1, obj) == -1) {
                        MEASURE_API.downArray.push(obj);
                    }
                } else {    //해제시 다운로드목록에서 삭제
                    if(integ.findDownLoadItemsIndex(1, obj) != -1) {
                        MEASURE_API.downArray.splice(integ.findDownLoadItemsIndex(1, obj), 1);
                    }
                    
                    if (!$(this).is(':checked')){
                    	MEASURE_API.nrmPrevewRemove($(this).attr('num'),$(this).attr('maptype'));
    				}
                }
                
                var ext = $(this).attr('fileext');
        		MEASURE_API.createLayer(type,ext);
            });

            $this.closest('li').addClass('on');
            $this.closest('dl').find('dd').show();
        });

    },

    createLayer : function(type,ext) {
        var cbBound = null;
        mark_step3_clear();
        
        var array = [];
        var features = [];
        if(ext != 'ngi') {
	        MEASURE_API.downArray.forEach(function(i,j){
	            if(i.orderTp == type && i.ext != 'ngi'){
	                array.push(i);
	            }
	        });
	        
	        if(array.length > 10 && MEASURE_API.nrmPrevewFlag  == false){
	        	alert("수치지도 미리보기는 10개로 제한됩니다.");
	        	MEASURE_API.nrmPrevewFlag  = true;
	        } else if(array.length <= 10 && MEASURE_API.nrmPrevewFlag  == true){
	        	MEASURE_API.nrmPrevewFlag  = false;
	        }
	        
	        var version = type == "0" ? "_v1":"_v2";
	        // 10보다 큰 레이어 초기화.
	        if(array.length >= 10){
	        	var nrmArray = [];
	        	$(":checkbox[name='cb_suchi']:checked").each(function (pi, po) {
	        		 var fileExt = $(this).attr('fileext');
	        		 var num = $(this).attr('num');
	        		 if(fileExt != 'ngi'){
	        			 nrmArray.push(num);
	        		 }
	        	});
	        	
	        	nrmArray.forEach(function(num,pi){
	        	    if(pi > 9){
	        	        map.getLayers().forEach(function (layer, i) {
	    	        	    if (layer.get('name') == 'nrmGrp') {
	    	        			layer.getLayers().getArray().forEach(function(layer1, j){
    	        	            	if(num+version == layer1.values_.name) {
    	        	            		layer.getLayers().remove(layer1);
    		        	            }
	    	        			});
	    	        		}
	    	        	});
	        	    }
	        	});
	        }
        }
        
        $(":checkbox[name='cb_suchi']:checked").each(function (pi, po) {
            if($(this).attr('mapType') == 5 || $(this).attr('mapType') == 6|| $(this).attr('mapType') == 11  || $(this).attr('mapType') == 12) {   // 연속 수치 && 기본공간정보

                if($(this).attr('gu') != null && $(this).attr('gu') != "all") {// 구 영역일 경우
                    mark_step3_sigu(1, $(this).attr('gu'));
                } else if($(this).attr('si') != null){ // 시 영역일 경우
                    mark_step3_sigu(0, $(this).attr('si'));
                } else if($(this).attr('wkt') != null) { // 공간영역일 경우
                    var format = new OpenLayers.Format.WKT();
                    var v = format.read(mapQuery.wkt);
                    var b = v.geometry.getBounds();
                    if (v.geometry.getVertices().length = 40 && Math.abs((b.right - b.left) - (b.top - b.bottom)) < 0.000001) {// 원 버텍스 수 && 정사각형 이면 원으로 판단
                        mark_step3_geom($(this).attr('wkt'));
                    } else {
                        mark_step3_rect($(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'), $(this).attr('maxy'));
                    }
                } else {    // 도엽일 경우
                    alertMsg("도엽");
                    mark_step3_rect($(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'),$(this).attr('maxy'), $(this).attr('num'));
                }
            } else {
            	var text = '';
            	if($(this).attr('fileext') == 'ngi'){
            		if($("#totalSearchResult").parent().attr('class') == 'result'){
                		text = '\n\n\nNGI파일은 미리보기를\n제공하지 않습니다.';
                	} else {
                		text = 'NGI파일은 미리보기를\n제공하지 않습니다.';
                	}
            	}
//                mark_step3_rect($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'),$(this).attr('maxy'), num);
            	var feature = new ol.Feature({
            	    geometry: new ol.geom.Polygon.fromExtent(new ol.extent.boundingExtent([[$(this).attr('minx'), $(this).attr('miny')], [$(this).attr('maxx'), $(this).attr('maxy')]])),
            	    text1 : text,
            	    type:'combineSearch_step3'
            	});
                features.push(feature);
                
                if($(this).attr('fileext') != 'ngi') {
	                if( ($(this).attr('mapType') == 0 && pi < 10) || ($(this).attr('mapType') == 3 && pi < 10)){
	                	nrm_prevew($(this).attr('num'), $(this).attr('scale'), $(this).attr('mapType'));
	                }
                }
            }

            cbBound = new ol.extent.boundingExtent([[$(this).attr('minx'), $(this).attr('miny')],[$(this).attr('maxx'),$(this).attr('maxy')]]);
        });
        
        if(type != 5 && type != 6 && type != 11  && type != 12) {
        	mark_step3_rect2(features);
        }

        if(cbBound != null){
            // var resolution = map.getView().getResolutionForExtent(extent);
            // map.getView().setZoom(map.getView().getZoomForResolution(resolution));
            // map.getView().setCenter(new ol.extent.getCenter([parseFloat(extent[0]),parseFloat(extent[1]),parseFloat(extent[2]),parseFloat(extent[3])]));
            map.getView().fit(cbBound);
            map.getView().setZoom(map.getView().getZoom()-1);
        }
    },

    nrmSite : function(mapType, mapScale, mapNo) {
        var url = '/pd/shbtManage/nrmPopUp.do?mapType='+mapType+'&mapScale='+mapScale+'&mapNo='+mapNo;

        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            success : function(data) {
                setModalPopup({
                    "title":"미리보기",
                    "body" : data,
                    "width" : 830,
                    "height" : 700,
                    "hideButton" : true,
                    "class":"mapPreview"
                });
            }
        });
    },

    initIndex : function(){
        // 수치지도 목록의 축척 select box를 초기화 한다.
        $('#totalSearch section.mapList.measure ._accordion>li>dl>dt select').each(function() {
            $(this).val('');
        });
    }
};

/**
 * 항공사진 API
 * @type {{search: search, totalCount: totalCount}}
 */
var AIR_API = {
    years : [],
    obj : [],

    init : function() {
        //항공사진 파일검색 년도 설정
        mapQuery.getAirYears(function (datas) {
            $('#toAirYear').html('');
            $('#fromAirYear').html('');
            // 시작년도
            AIR_API.years = [];
            $.each(datas.items, function (index, value) {
                var $option = $('<option value="' + value.year + '">' + value.year + '년</option>');

                $('#toAirYear').append($option);
                if(AIR_API.years.indexOf(value.year) == -1) {
                    AIR_API.years.push(value.year);
                }
            });

            //종료년도
            $.each(datas.items.reverse(), function (index, value) {
                var $option = $('<option value="' + value.year + '">' + value.year + '년</option>');
                $('#fromAirYear').append($option);
            });

        });

        //정사영상 파일검색 년도 설정
        mapQuery.getPictureYears(function(datas){
            $('#toPictureYear').html('');
            $('#fromPictureYear').html('');
            // 시작년도
            PICTURE_API.years = [];
            $.each(datas.items, function (index, value) {
                var $option = $('<option value="' + value.year + '">' + value.year + '년</option>');
                $('#toPictureYear').append($option);
                PICTURE_API.years.push(value.year);
            });

            //종료년도
            $.each(datas.items.reverse(), function (index, value) {
                var $option = $('<option value="' + value.year + '">' + value.year + '년</option>');
                $('#fromPictureYear').append($option);
            });
        });

    },
    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text('(검색중)');

        mapQuery.searchCombine(2, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            AIR_API.obj = data;
            if(AIR_API.obj != null) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text('('+0+')');
            }
        });
    },

    //항공사진 검색
    search : function(){
        var html = '';

        $('#totalSearch section.mapList.aerial').find('.action.download.ea2').show();
        $('#totalSearch section.mapList.aerial').find('.action.download.ea3').hide();

        mapQuery.searchAirYear($('#fromAirYear').val(), $('#toAirYear').val(), function(datas) {
        	loading(false);
            if(datas.items != undefined) {
                AIR_API.obj = datas.items.reverse();    //년도순으로 되어있는걸 역순으로 바꾸기 위해

                $.each(AIR_API.obj, function(index, item){
                    html = '';
                    $li = $('<li>');
                    html += '<dl>';
                    html += '<dt><button type="button">'+item.airyear+'년<strong> (0) </strong></button></dt>';
                    html += '<dd style="display: none;"><ul class="items"></ul></dd>';
                    html += '</dl>';
                    $li.append(html);
                    $('#totalSearch section.mapList.aerial').find('._accordion').append($li);

                    //li를 생성했기에 토글기능을 다시 넣어준다.
                    $li.find('button').on('click', function(){
                        if($(this).closest('li').attr('class') == 'on') {
                            $(this).closest('li').removeClass('on');
                            $(this).closest('dt').next('dd').hide();
                        } else {
                            $(this).closest('li').addClass('on');
                            $(this).closest('dt').next('dd').show();
                        }

                        if($(this).closest('._accordion').children().is('.on')){
                            $(this).closest('.mapList').find('.action.download.ea2').hide();
                            $(this).closest('.mapList').find('.action.download.ea3').show();
                        }else{
                            $(this).closest('.mapList').find('.action.download.ea2').show();
                            $(this).closest('.mapList').find('.action.download.ea3').hide();
                        }
                    });
                    item.items = [];    //파일 목록을 담기위해 items 생성
                });

                //각 년도에 따른 데이터를 가져온다.
                mapQuery.searchAir($('#fromAirYear').val(), $('#toAirYear').val(), function (datas) {

                    mapQuery.page.airUrl = datas.url;
                    //각 1뎁스의 년도에 해당하는 데이터들을 년도별로 분류한다.
                    $.each(AIR_API.obj, function(index1, item1) {
                        $.each(datas.items, function(index2, item2) {
                            if(item2.zoneYy == item1.airyear) {
                                item1.items.push(item2);
                            }
                        });
                    });

                    //분류된 데이터를 통해 각 년도별 개수를 표현해준다..
                    $.each(AIR_API.obj, function(index, item) {
                        $('#totalSearch section.mapList.aerial').find('._accordion').find('button > strong')[index].innerHTML = ' ('+item.items.length+')';
                    });

                    AIR_API.completed();
                    AIR_API.createLayer($('#fromAirYear').val(), $('#toAirYear').val(), datas);   //항공사진 클릭시 레이어 생성
                });
            }
        });
    },

    completed : function(){
        var count = 0;

        var html = '';
        $.each(AIR_API.obj, function(idx1, item1){
            html = '';
            $.each(item1.items, function(idx2, item2){
                html += '<li>';
                html += '<label><input type="checkbox" name="cb_air" objid="'+item2.objectid+'" zoneYy="'+item2.zoneYy+'" zoneNam="'+item2.zoneNam+'" zoneCode="'+item2.zoneCode+'" phCourse="'+item2.phCourse+'" phNum="'+item2.phNum+'" minx="'+item2.minx+'" miny="'+item2.miny+'" maxx="'+item2.maxx+'" maxy="'+item2.maxy+'"><i></i>'+item2.zoneNam+'</label>';
                html += '<div class="function">';
                html += '<button type="button" class="video">영상비교</button>&nbsp;';
                html += '<button type="button" class="meta">메타정보</button>';
                html += '</div>';
                html += '<ul class="info">';
                html += '<li>';
                html += '<dl>';
                html += '<dt>위치</dt>&nbsp;';
                html += '<dd>'+item2.phCourse + '/' + item2.phNum +'</dd>';
                html += '</dl>';
                html += '</li>';
                html += '</ul>';
                html += '</li>';

                count ++;
            });
            //년도별 li목록
            $($('#totalSearch section.mapList.aerial').find('li').find('.items')[idx1]).html(html);
        });

        $($('#totalSearch nav.category').find('ul.map').find('li')[1]).find('strong').text('('+count+')');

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

            var zonC = $(e.target).attr('zoneCode').substring(0, 6) + $(e.target).attr('zoneCode').substring(7, 11);
            var course = $(e.target).attr('phCourse');

            for (var i = course.length; course.length < 4; i++) {
                course = '0' + course;
            }

            var phN = $(e.target).attr('phNum');
            for (var i = phN.length; phN.length < 4; i++) {
                phN = '0' + phN;
            }
            mark_step3_wms('air', zonC + course + phN, new ol.extent.boundingExtent([[Number($(e.target).attr('minx')), Number($(e.target).attr('miny'))], [Number($(e.target).attr('maxx')), Number($(e.target).attr('maxy'))]]));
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

    },

    createLayer : function(fromYear, toYear, datas) {
        mark_step3_clear();

        var iconSource = null;
        var iconFeatureList = null;

        var layer = map.getLayers().forEach(function (layer, i){
            if(layer.get('name') == 'combineSearch_step3_marker')
                return layer;
        });

        if (layer == null) { // 새 레이어를 생성한다.
            iconSource = new ol.source.Vector();
            layer = new ol.layer.Vector({
                source: iconSource,
                visible: true,
                name: 'combineSearch_step3_marker',
                // zIndex: 15
            });
        } else { // 기존 레이어를 가져온다.
            layer = layer[0];
        }

        iconFeatureList = new Array($('input[name="cb_air"]').length);
        $.each(datas.items, function (idx, val) {
                var x = val.minx / 2 + val.maxx / 2;
                var y = val.miny / 2 + val.maxy / 2;

                iconFeatureList[idx] = new ol.Feature({
                    geometry: new ol.geom.Point([x, y]),
                    name: 'iconFeatureAir',
                    checked: false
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
    	                text: "\n"+val.zoneYy,
		                fill: new ol.style.Fill({ color: 'white' }),
		                stroke: new ol.style.Stroke({ color: 'black', width: 3 })
		            })
		        });
                
                iconFeatureList[idx].setStyle(iconOffStyle);

                var course = val.phCourse;
                for (var i = course.length; course.length < 4; i++)
                    course = '0' + course;
                var phN = val.phNum;
                for (var i = phN.length; phN.length < 4; i++)
                    phN = '0' + phN;
                var year = parseInt(val.zoneYy);

                iconFeatureList[idx].set('class', year + " " + val.zoneNam + " " + val.phCourse + "코스 " + val.phNum + "영상");
                iconFeatureList[idx].set('objid', val.objectid);
                iconFeatureList[idx].set('title', year + "년");
                iconFeatureList[idx].set('zonC', val.zoneCode.substring(0, 6) + val.zoneCode.substring(7, 11));
                iconFeatureList[idx].set('course', course);
                iconFeatureList[idx].set('phN', phN);
                iconFeatureList[idx].set('bound', [val.minx, val.miny, val.maxx, val.maxy]);
                iconFeatureList[idx].set('year', year);

                map.on('click', function (evt) {
                    evt.preventDefault();
                    var isFeature = map.hasFeatureAtPixel(evt.pixel);
                    const feature = map.forEachFeatureAtPixel(evt.pixel, function (feature) {
                        return feature;
                    });
                    
                    if (feature != null && feature.get('name') == 'iconFeatureAir') {
                    	
                    	var iconOffStyle2 = new ol.style.Style({
            	            image: new ol.style.Icon({
            	                anchor: [0.5, 1],
            	                anchorXUnits: 'fraction',
            	                anchorYUnits: 'fraction',
            	                scale: 0.7,
            	                src: isFeature && !feature.get('checked') == true ? icon_on : icon_off,
            	            }),
            	            text: new ol.style.Text({
            	                font: '5px Verdana',
            	                scale: (map.getView().getZoom() >= 9 ? 2 : 0),
            	                text: "\n"+feature.get('year').toString(),
            	                fill: new ol.style.Fill({ color: isFeature && !feature.get('checked') == true ? 'yellow' : 'white' }),
            	                stroke: new ol.style.Stroke({ color: isFeature && !feature.get('checked') == true ? 'red' : 'black' , width: 3 })
            	            })
            	        });
                    	
                        if(isFeature && feature.get('checked')){
                            feature.setStyle(iconOffStyle2);
                            feature.set('checked', false);

                            $.each($('input[name="cb_air"]'), function(index, item) {
                                if($(item).attr('objid') == feature.get('objid')) {
                                    $(item).prop("checked", false);
                                }
                            });
                        }else if (isFeature && !feature.get('checked')){
                            feature.setStyle(iconOffStyle2);
                            feature.set('checked', true);

                            $.each($('input[name="cb_air"]'), function(index, item) {
                                if($(item).attr('objid') == feature.get('objid')) {
                                    $(item).prop("checked", true);
                                    $(item).closest('dl').parent().attr('class', 'on');
                                    $(item).closest('dd').show();

                                    $('#totalSearch section.mapList.aerial div.wrap').animate({scrollTop : 0}, 0);
                                    var position = $(item).position();
                                    $('#totalSearch section.mapList.aerial div.wrap').animate({scrollTop : position.top}, 400);

                                }
                            });
                        }


                        var zonC = feature.get('zonC');
                        var course = feature.get('course');
                        var phN = feature.get('phN');
                        var bound = feature.get('bound');

                        // var bound = feature.getGeometry().getExtent();

                        mark_step3_wms('air', zonC + course + phN, bound);

                    }

                });
                
                map.getView().on('change:resolution', function(e) {
                	var zoom = map.getView().getZoom();
                	
        			map.getLayers().array_.forEach(function (layer, i){
        			    if(layer.get('name') == "combineSearch_step3_marker"){
        			    	if(typeof(layer.getSource) === 'function') {
        			    		layer.getSource().getFeatures().forEach(function(feat,j){
            			    		if(Math.round(zoom) >= 9){
            			    			feat.getStyle().getText().setScale(2); // 텍스트의 크기(폰트 크기)를 조정
            			    		} else {
            			    			feat.getStyle().getText().setScale(0); // 텍스트의 크기(폰트 크기)를 조정 0 안보임
            			    		}
            			        })
        			    	}
        			    }
        			});
            	});

            });

            iconSource.addFeatures(iconFeatureList);
            map.addLayer(layer);
            if(datas.items.length > 0) {
                // map.zoomToExtent(layer.getDataExtent());
                layer.setVisible(true);
                layer.setZIndex(layer, map.getLayers().getLength() + 1);
            }    
            
        }
};

/**
 * 정사영상 API
 * @type {{search: search, totalCount: totalCount}}
 */
var PICTURE_API = {
    obj : {},
    years : [],

    eventListner : false,

    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[2]).find('strong').text('(검색중)');
        mapQuery.searchCombine(3, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            PICTURE_API.obj = data;
            if(PICTURE_API.obj != null) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[2]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[2]).find('strong').text('('+0+')');
            }
        });
    },

    //정사영상 검색
    search : function(){
        gYearFlag = false;
        var bounds;
        var html = '';

        mapQuery.searchPicture($('#fromPictureYear').val(), $('#toPictureYear').val(), function (datas) {
        	loading(false);
            PICTURE_API.obj = datas.items;

            if(datas.items != undefined) {
                mapQuery.page.airUrl = datas.url;

                $.each(PICTURE_API.obj, function(idx, item){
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

                    bounds = new ol.extent.boundingExtent([[item.minx, item.miny], [item.maxx, item.maxy]]);

                    mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy);

                });

                $('#totalSearch section.mapList.video').find('ul.items').html(html);

                //var zoom = map.getZoomForExtent(bounds);
                if(bounds != null){
                    map.getView().fit(bounds);
                    map.getView().setZoom(map.getView().getZoom()-1);
                }
				/*
                $('input[name="cb_picture"]').change(function(e) {
                    mark_step3_wms('ort', $(this).attr('zoneCode') + $(this).attr('map5000Nu'), new ol.extent.boundingExtent([[Number($(this).attr('minx')), Number($(this).attr('miny'))], [Number($(this).attr('maxx')), Number($(this).attr('maxy'))]]));
                });
                */
                // 정사영상 미리보기 노란 레이어 겹치는 현상 변경.
                $('input[name="cb_picture"]').change(function(e) {
					mark_step3_clear();
                    $(":checkbox[name='cb_picture']:checked").each(function (pi, po) {
						mark_step3_wms('ort', $(this).attr('zoneCode') + $(this).attr('map5000Nu'), new ol.extent.boundingExtent([[Number($(this).attr('minx')), Number($(this).attr('miny'))], [Number($(this).attr('maxx')), Number($(this).attr('maxy'))]]));
                        if($(this).attr('sigu') != null && $(this).attr('sigu') != 'undefined') {
                            mark_step3_sigu(0, $(this).attr('sigu'));
                        } else {
                            mark_step3_rect($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('mapName'));
                        }
                    });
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

            }

        });
    },

    tritVidoOrtSite : function(zoneCode, map5000Num) {
        var url = '/pd/shbtManage/tritVidoOrtPopUp.do?zoneCode='+zoneCode+'&map5000Num='+map5000Num;

        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            success : function(data) {
                setModalPopup({
                    "title":"미리보기",
                    "body" : data,
                    "width" : 830,
                    "height" : 700,
                    "hideButton" : true,
                    "class":"mapPreview"
                });
            }
        });
    }
};

/**
 * 공개DEM API
 * @type {{search: search, totalCount: totalCount}}
 */
var DEM_API = {
    obj : {},
    years : [],

    init : function(){
        mapQuery.getDemYears(function(datas){
            DEM_API.years = [];
            // 년도 항목 추가
            $('#toDemYear').html('');
            $('#fromDemYear').html('');
            // 시작년도
            $.each(datas.items, function (index, value) {
                var $option = $('<option value="' + value.year + '">' + value.year + '년</option>');
                DEM_API.years.push(value.year);
                $('#fromDemYear').append($option);
            });
            //시작년도
            $.each(datas.items.reverse(), function (index, value) {
                var $option = $('<option value="' + value.year + '">' + value.year + '년</option>');
                $('#toDemYear').append($option);
            });

        });
    },
    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[3]).find('strong').text('(검색중)');
        mapQuery.searchCombine(4, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            DEM_API.obj = data;
            if(DEM_API.obj != null) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[3]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[3]).find('strong').text('('+0+')');
            }
        });
    },

    //공개DEM 검색
    search : function(){
        var html = '';
        var bounds;
        var cbBound = null;

        mapQuery.searchDem($('#toDemYear').val(), $('#fromDemYear').val(), function(datas){
        	loading(false);
            DEM_API.obj = datas.items;

            if(datas.items != undefined) {
                $.each(DEM_API.obj, function(idx, item){
                    html += '<li>';
                    html += '<label><input type="checkbox" name="cb_dem" ' +
                        'year="'+item.year+'" ' +
                        'mapName="'+item.nam+'" ' +
                        'minx="'+item.minx+'" ' +
                        'miny="'+item.miny+'" ' +
                        'maxx="'+item.maxx+'" ' +
                        'maxy="'+item.maxy+'" ' +
                        'sigu="'+item.sigu+'" ' +
                        'num="'+item.num+'"><i></i>'+item.year+' '+item.nam+' '+nvl(item.num, '')+'</label>';
                    html += '<div class="function">';
                    /*html += '<button type="button" class="preview">미리보기</button>';*/
                    html += '</div>';
                    html += '</li>';

                    bounds = new ol.extent.boundingExtent([[item.minx, item.miny], [item.maxx, item.maxy]]);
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
                    $(":checkbox[name='cb_dem']:checked").each(function (pi, po) {
                        if($(this).attr('sigu') != null && $(this).attr('sigu') != 'undefined') {
                            mark_step3_sigu(0, $(this).attr('sigu'));
                        } else {
                            mark_step3_rect($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('mapName'));
                        }

                        if(cbBound == null) {
                            cbBound = new ol.extent.boundingExtent($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy'));
                        }
                    });

                });
                if(cbBound != null){
                    map.getView().fit(cbBound);
                    map.getView().setZoom(map.getView().getZoom()-1);
                }
            }

        });
    }
};



/**
 * 측량기준전 API
 * @type {{searchJi: searchJi, searchGuk: searchGuk, totalCount: totalCount}}
 */
var SURVEY_API = {
    obj : {},
    eventListner : false,
    ncpEvent : function(){

            if(SURVEY_API.eventListner == false) {
                //클릭시 수치지도 파일 목록 데이터를 가져온다.
                $('#totalSearch section.mapList.survey ._accordion>li>dl>dt button').click(function() {
                    if($(this).text().indexOf("국가기준점") == 1 && ncpFlag ==true){
                        if($(this).closest('li').attr('class') == 'on') {
                            $(this).closest('dl').find('dd').hide();
                            $(this).closest('li').removeClass('on');
                            $("#totalSearch section.result").addClass("off");
                            $(this).closest('.mapList').children('.action.download.ea2').hide();
                            $(this).closest('.mapList').children('.download').not('.action').show();
                        } else {
                        	loading(true);
                            $('#totalSearch nav.category').find('ul.map').find('li').removeClass('on');
                            $('#totalSearch section.mapList.survey ._accordion>li').removeClass('on');
                            $('#totalSearch section.mapList.survey ._accordion>li').find('dl dd').hide();
                            $(this).closest('.mapList').children('.action.download.ea2').show();
                            $(this).closest('.mapList').children('.download').not('.action').hide();
                            SURVEY_API.searchGuk2();
                        }
                    } else {
                        if($(this).closest('li').attr('class') == 'on') {
                            $(this).closest('dl').find('dd').hide();
                            $(this).closest('li').removeClass('on');
                            $(this).closest('.mapList').children('.action.download.ea2').hide();
                            $(this).closest('.mapList').children('.download').not('.action').show();
                        } else {
                        	loading(true);
                            //$('#totalSearch nav.category').find('ul.map').find('li').removeClass('on');
                            $('#totalSearch section.mapList.survey ._accordion>li').removeClass('on');
                            $('#totalSearch section.mapList.survey ._accordion>li').find('dl dd').hide();
                            $(this).closest('.mapList').children('.action.download.ea2').show();
                            $(this).closest('.mapList').children('.download').not('.action').hide();
                            if(ncpFlag != true) integ.clear();
                            if($(this).val() == '1') {
                                $('#totalSearch .mapList.survey').show();
                                $($('#totalSearch section.mapList.survey ._accordion>li')[0]).addClass('on');
                                $($('#totalSearch section.mapList.survey ._accordion>li')[0]).find('dl dd').show();
                                SURVEY_API.searchGuk();
                            } else {
                                $('#totalSearch .mapList.survey').show();
                                SURVEY_API.searchJi();
                            }

                        }
                    }
                });
                SURVEY_API.eventListner = true;
            }

    },

    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('(검색중)');

        if(ncpFlag == true){
            $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('(검색중)');
            $($('#totalSearch section.mapList.survey ._accordion li dl dt').find('button')[1]).find('strong').text('('+0+')');
            mapQuery.ncpName = $("#totalSearchKeyword").val();
            mapQuery.searchNcpName(mapQuery.ncpName, function(data){

                if(data.item.cnt > 0) {
                    $($('#totalSearch nav.category').find('ul.map').find('li')[0]).addClass('on');
                    //바로 조회
                    $('#totalSearch section.mapList.survey').show();   //파일 창
                    $('#totalSearch section.mapList.survey ._accordion>li').hide();    //파일 타입 목록
                    $('#totalSearch section.mapList.survey').find('._accordion > li').removeClass('on');
                    $($('#totalSearch section.mapList.survey ._accordion>li')[0]).addClass('on');
                    $($('#totalSearch section.mapList.survey ._accordion>li')[0]).show();      //해당 파일 선택 표시
                    $($('#totalSearch section.mapList.survey ._accordion>li>dl>dd')[0]).show();    //선택된 파일 상세 표시

                    $("section.result").addClass("off");

                    $('#totalSearch section.mapList').hide();
                    $('#totalSearch nav.category dl.information').hide();
                    $('#totalSearch nav.category ul.map li').hide();
                    $('#totalSearch nav.category ul.map li').removeClass('on');
                    $('#totalSearch>section.result').removeClass('noResult');
                    $($('#totalSearch nav.category ul.map li')[4]).addClass('on');
                    $($('#totalSearch nav.category ul.map li')[4]).show();    //카테고리창
                    $("#totalSearch > nav.category").show();
                    $('main.map.total').addClass('_resultOn _categoryOn _mapListOn');    //카테고리 항목 카운터를 표현해준다.
                    SURVEY_API.searchGuk2();
//                    if(integ.searchHistFlag == true){
//                    	SEARCH_HIST.searchHist(mapQuery.ncpName,'Y');
//                    }
//                    integ.searchHistFlag = false;
                } else {
                    $('main.map.total').addClass('_resultOn')
                    $('#totalSearch>section.result').removeClass('off');
                    $('#totalSearch>section.result').addClass('noResult');    //스텝 간소화 삭제
                    integ.noDataView(true);
//                    if(integ.searchHistFlag == true) {
//                    	SEARCH_HIST.searchHist(mapQuery.ncpName,'N');
//                    }
//                    integ.searchHistFlag = false;
                }
            });
        } else {
            mapQuery.searchCombine(5, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
                $($('#totalSearch section.mapList.survey ._accordion li dl dt').find('button')[1]).find('strong').text('('+0+')');
                SURVEY_API.obj = data;
                if($.isEmptyObject(data) != true) {
                    $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('('+data.item.cnt+')');
                } else {
                    $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('('+0+')');
                }
            });
        }

        this.ncpEvent();

     },

    //국가기준점 검색
    searchGukcount : function(){

        $('#totalSearch section.mapList.survey').children('.action.download.ea2').hide();
        $('#totalSearch section.mapList.survey').children('.download').not('.action').show();

        searchDiv = true;
        gNcpFlag = false;
        var totalGukCnt = 0;

        mapQuery.searchNcp($('#lstNcpSearch').val(), $('#txtNcp').val(), function (datas) {

			//측량기준점 조회시 해당 목록 초기화 추가
			$('#totalSearch .mapList.survey.canMinimize').find('._accordion > li').removeClass('on');

			totalGukCnt = datas.items.length;
            $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('('+totalGukCnt+')');
            $($('#totalSearch section.mapList.survey ._accordion li dl dt').find('button')[0]).find('strong').text('('+totalGukCnt+')');
        });
    },
    searchGuk : function(){

        var html = '';
        searchDiv = true;
        gNcpFlag = false;
        var totalGukCnt = 0;

        mapQuery.searchNcp($('#lstNcpSearch').val(), $('#txtNcp').val(), function (datas) {
        	loading(false);
            $($('#totalSearch section.mapList.survey').find('li').find('.items')[0]).html('');
            if(datas.items != undefined) {
                totalGukCnt = datas.items.length;
                $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('('+totalGukCnt+')');
                $($('#totalSearch section.mapList.survey ._accordion li dl dt').find('button')[0]).find('strong').text('('+totalGukCnt+')');
                datas.items.reverse();
                $.each(datas.items.reverse(), function(idx, item){
                    var disabled = '';

                    if(item.stKndNm != '삼각점' && item.stKndNm != '수준점' && item.stKndNm != '통합기준점') {
                        disabled = 'disabled';
                    }


                    item.type = $('#lstNcpSearch').val();
                    // 도엽 및 영역 표출
                    //var marker = mark_step3_point(item.pointX, item.pointY, null, item.stKndNm, item.ctrlpntNm, item.ufid, true, item.cpBassStatus);
                    /*
                    $(marker.icon.imageDiv).css('cursor', 'pointer').on('click', function (e) {
                        var $div = $(this);
                        if (poshytipDiv) {
                            $(poshytipDiv).removeClass('selected').find('.ly_map_info_wrap').remove();
                            $('.area-nlipMap-gpscp').remove();
                        }
                        if (this === poshytipDiv) {
                            poshytipDiv = null;
                            return;
                        } else {
                            poshytipDiv = this;
                            if (item.stKndNm === "위성기준점") {
                                var cpBaseBtnBoxHtml = '<div class="btn_box gpscp_btn">\n\
			        			<a href="#" class="gpscp_btn01" style="background:#808080 ; color:#ffffff"; padding: 0px 3px;>상세보기</a>\n\
			        			<a href="#" class="gpscp_btn02" style="background:#808080 ; color:#ffffff"; padding: 0px 3px;>데이터다운로드</a>\n\
			        			<a href="#" class="gpscp_btn03" style="background:#808080 ; color:#ffffff"; padding: 0px 3px;>품질정보</a>\n\
			        			<a href="#" class="gpscp_btn04" style="background:#808080 ; color:#ffffff"; padding: 0px 3px;>시계열정보</a>\n\
			        			</div>';
                                var layerHtml = '\
			        			<div class="area-nlipMap-gpscp"  style="position: absolute;background: rgba(0, 0, 0, 0.75);width: 280px;height: 44px;text-align: center;vertical-align: bottom;padding: 4px;border-radius: 5px;z-index:1;display:block; border-radius:18px;">\n\
			        			<div>\n\
                                	<h3 style="color:#fff; padding-bottom:5px; width:90%; float:left;">[' + value.stKndNm + ']' + value.ctrlpntNm + '</h3><span onclick="gnssPopupRm();" style="float:right; width:10%;">X</span>\n\
			        			</div>\n\
			        			' + cpBaseBtnBoxHtml + '\n\
			        			</div>';
                                var popup = $(layerHtml);

                                popup.find('.gpscp_btn01').on('click', function () {
                                    //popup_gnss('01', item.cpBassEngNm, item.ctrlpntNm, item.ufid);
                                	baseInfo(item.cpBassEngNm,item.ufid);
                                });
                                popup.find('.gpscp_btn02').on('click', function () {
                                    //popup_gnss('02', item.cpBassEngNm, item.ctrlpntNm, item.ufid);
                                	gnssDataDownLoad(item.cpBassEngNm, item.ctrlpntNm);
                                });
                                popup.find('.gpscp_btn03').on('click', function () {
                                    //popup_gnss('03', item.cpBassEngNm, item.ctrlpntNm, item.ufid);
                                	gpsBasePointData(item.cpBassEngNm,item.ufid);
                                });
                                popup.find('.gpscp_btn04').on('click', function () {
                                    //popup_gnss('04', item.cpBassEngNm, item.ctrlpntNm, item.ufid);
                                	satellite(item.cpBassEngNm,item.ufid);
                                });

                                $div.append(popup);

                            } else {
                            	var popup = '';
                            	if(item.stKndNm=='삼각점'){
                            		popup = $('\
										  <div class="ly_map_info_wrap" style="background: rgba(0, 0, 0, 0.75); position: absolute;left: -132px; border: 0px;width: 200px;height: 60px;top: -60px;text-align: center;vertical-align: bottom;padding: 4px;border-radius: 5px;">\n\
										    <div>\n\
										      <h3 style="color:#fff">[' + item.stKndNm + ']' + item.ctrlpntNm + '</h3>\n\
										    </div>\n\
										    <div style="display: inherit;background: transparent;overflow: inherit;" class="btn_box">\n\
										      <a href="#" class="btn_02" style="cursor: pointer;float: inherit;"></a>\n\
										      <a href="#" class="btn_05" style="cursor: pointer;float: inherit;"></a>\n\
										    </div>\n\
										  </div>');
                            	} else {
                            		popup = $('\
              							  <div class="ly_map_info_wrap" style="background: rgba(0, 0, 0, 0.75); position: absolute;left: -132px; border: 0px;width: 200px;height: 60px;top: -60px;text-align: center;vertical-align: bottom;padding: 4px;border-radius: 5px;">\n\
              							    <div>\n\
              							      <h3 style="color:#fff">[' + item.stKndNm + ']' + item.ctrlpntNm + '</h3>\n\
              							    </div>\n\
              							    <div style="display: inherit;background: transparent;overflow: inherit;" class="btn_box">\n\
              							      <a href="#" class="btn_02" style="cursor: pointer;float: inherit;"></a>\n\
              							    </div>\n\
              							  </div>');
                            	}
                                popup.find('.btn_01').on('click', function () {
//                                    buy_ncp(item.ufid);
                                    var obj = {};
                                    var arr = new Array();
                                    obj.ufids = item.ufid;
                                    arr.push(obj);

                                    downloadMapData('5', 'online', arr, null)

                                });
                                popup.find('.btn_02').on('click', function () {
                                    //popup_ncpJosu(item.stKndNm, item.ufid);

                                    renew_popup_ncp(item.stKndNm, item.ufid,null);
                                });
                                popup.find('.btn_04').on('click', function (e) {
                                    openLayerPopUp(mapDir + "ncpCoord.do?x=" + item.pointX + "&y=" + item.pointY, '좌표 변환', 800, 570);
                                });
                                popup.find('.btn_05').on('click', function () {
                                   // popup_ncpHistory(item.stKndNm, item.ufid);
                                    renew_popup_ncpHistory(item.stKndNm, item.ufid)
                                });
                                $div.append(popup);
                            }
                            $div.addClass('selected');
                        }
                    });
*/

                    html += '<li>';
                    html += '<label id="point'+item.ufid+'"><input type="checkbox" '+disabled+' name="cb_tbncp"' +
                        'mapType="'+item.stKndNm+'" ' +
                        'nam="'+item.stKndNm+'" ' +
                        'ufid="'+item.ufid+'"  ' +
                        'x="'+item.pointX+'"  ' +
                        'y="'+item.pointY+'" ' +
                        'ctrlpntNm="'+item.ctrlpntNm+'" ' +
                        'cpBassEngNm="'+item.cpBassEngNm+'" ' +
                        'histSn="'+item.histSn+'" ' +
                        '><i></i> <i class="legend '+fnSurveyIconSet(item.stKndNm)+'">'+item.stKndNm+'</i>'+item.ctrlpntNm+'</label>';
                    html += '<div class="function">';
                    html += '<button type="button" class="preview">미리보기</button>&nbsp;';
                    html += '<button type="button" class="record">조서/고시보기</button>';
                    html += '</div>';
                    html += '</li>';

                    $($('#totalSearch section.mapList.survey').find('li').find('.items')[0]).append(html);
                   SURVEY_API.createLayer(item);
                });

                $($('#totalSearch section.mapList.survey').find('li').find('.items')[0]).html(html);

                $('input[name="cb_tbncp"]').change(function(e) {
                    $(":checkbox[name='cb_tbncp']:checked").each(function (pi, po) {

                        var pointX = $(this).attr('x');
                        var pointY = $(this).attr('y');

                        map.getView().setCenter([Number(pointX), Number(pointY)]);
                        map.getView().setZoom(11);
                    });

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
                    //popup_viewCompare("(항공사진)" + year + " " + val.zoneNam + " " + val.phCourse + "코스 " + val.phNum + "영상", "air", zonC + course + phN, val.minx, val.miny, val.maxx, val.maxy);
                });

                // 국가기준점 클릭 이벤트 활성화
                integ.eventMarkStep3Point(true);
            }
            $($('#totalSearch section.mapList.survey ._accordion>li')[0]).addClass('on');
            $($('#totalSearch section.mapList.survey ._accordion>li')[0]).find('dl dd').show();
            $('#totalSearch .mapList.survey').show()
            loading(false);
        });

    },

    //통합검색 국가기준점 검색
    searchGuk2 : function(){
        var html = '';
        searchDiv = true;
        gNcpFlag = false;
        var totalGukCnt = 0;

        mapQuery.searchNcp($('#lstNcpSearch').val(), $('#txtNcp').val(), function (datas) {
        	loading(false);
        	if(datas.items != undefined) {
                totalGukCnt = datas.items.length;
                $($('#totalSearch nav.category').find('ul.map').find('li')[4]).find('strong').text('('+totalGukCnt+')');
                $($('#totalSearch section.mapList.survey ._accordion li dl dt').find('button')[0]).find('strong').text('('+totalGukCnt+')');
                ncpValueX = datas.items[0].pointX;
                ncpValueY = datas.items[0].pointY;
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
                    item.type = $('#lstNcpSearch').val();

                    SURVEY_API.createLayer(item);
                });

                $($('#totalSearch section.mapList.survey').find('li').find('.items')[0]).html(html);
                $("#totalSearch section.mapList.survey").show();
                $("#totalSearch section.mapList.survey").find('ul._accordion >li').show();

                ncpLocation(ncpValueX, ncpValueY);

                $('input[name="cb_tbncp"]').change(function(e) {
                    $(":checkbox[name='cb_tbncp']:checked").each(function (pi, po) {
                        var pointX = $(this).attr('x');
                        var pointY = $(this).attr('y');

                        map.getView().setCenter([Number(pointX), Number(pointY)]);
                        map.getView().setZoom(11);
                    });

                });

                //$($('#totalSearch section.mapList.survey').find('li').find('.items')[0]).append(html);

                // $('input[name="cb_tbncp"]').change(function(e) {
                //     $(":checkbox[name='cb_tbncp']:checked").each(function (pi, po) {
                //         var pointX = $(this).attr('x');
                //         var pointY = $(this).attr('y');
                //
                //         if ($(this).attr('type') == '3' && value.stKndNm === "위성기준점") {
                //             var pntXSplit = value.pointX.split("-");
                //             var pntYSplit = value.pointY.split("-");
                //             var x = Number(pntXSplit[0])+(pntXSplit[1]/60)+(pntXSplit[2]/3600);
                //             var y = Number(pntYSplit[0])+(pntYSplit[1]/60)+(pntYSplit[2]/3600);
                //             var oCoord = new OpenLayers.LonLat(x,y);
                //             var tCoord = oCoord.transform(EPSG4326, EPSG5179);
                //             pointX = tCoord.lon;
                //             pointY = tCoord.lat;
                //         }
                //
                //         map.setCenter([pointX, pointY], 15);
                //     });
                //
                // });

                //미리보기
                $('#totalSearch section.mapList.survey').find('.items').find('.preview').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    SURVEY_API.nationCtrlpntSite($checkbox.attr('mapType'), $checkbox.attr('x'), $checkbox.attr('y'));
                });

                //조서/고시이력보기
                $('#totalSearch section.mapList.survey').find('.items').find('.record').click(function(e) {
                    var $checkbox = $(this).closest('li').find('[type=checkbox]');
                    renew_popup_ncp($checkbox.attr('nam'), $checkbox.attr('ufid'), null);
                    //popup_viewCompare("(항공사진)" + year + " " + val.zoneNam + " " + val.phCourse + "코스 " + val.phNum + "영상", "air", zonC + course + phN, val.minx, val.miny, val.maxx, val.maxy);
                });
            }
            $($("#totalSearch nav.category").find('li')[4]).addClass("on");
            $($('#totalSearch section.mapList.survey ._accordion>li')[0]).addClass('on');
            $($('#totalSearch section.mapList.survey ._accordion>li')[0]).find('dl dd').show();
            $('#totalSearch .mapList.survey').show()
            loading(false);
        });
    },

    //지적기준점 검색
    searchJi : function(){
        loading();
        var ajaxData = [];
        searchDiv = true;
        gNcpFlag = false;
        var arr = ['F10','F11','F12'];
        var html = '';
        var totalCount = 0;

        if('F'+$('#lstNcpSearch').val() == 'F10' || 'F'+$('#lstNcpSearch').val() == 'F11' || 'F'+$('#lstNcpSearch').val() == 'F12') {
            arr = ['F'+$('#lstNcpSearch').val()];
        }

        $($("#totalSearch nav.category").find('li')[4]).addClass("on");
        $($('#totalSearch section.mapList.survey').find('li').find('.items')[1]).html('');
        $.each(arr, function(index, arrItem) {

            mapQuery.jijukNcp(arrItem, function (datas){
                if(datas != undefined) {
                    $.each(datas, function(idx, item) {
                        html = '';
                        var stKndNm = null;
                        var stNm = null;
                        var stDetailLc = null;
                        var stNo = null;
                        var stLa = null;
                        var stLo = null;
                        var stAl = null;
                        var disabled = 'disabled';

                        if(arrItem == 'F10') {
                            stKndNm = '지적삼각점';
//                            stNm = objTypeChk(item.get('LGSTR_TRGLTPT_NO_NM'));
//                            stDetailLc = objTypeChk(item.get('DETAIL_LC'));
//                            stNo = objTypeChk(item.get('LGSTR_TRGLTPT_IDNTFC_NO'));
//                            stLa = objTypeChk(item.get('LA'));
//                            stLo = objTypeChk(item.get('LO'));
//                            stAl = objTypeChk(item.get('AL'));
//
//                            //ksw 지적삼각점 xy수정
//                            y = item.getGeometry().getCoordinates()[0];
//                            x = item.getGeometry().getCoordinates()[1];
//                            x = x.toFixed(2);
//                            y = y.toFixed(2);
                            stNm = objTypeChk(item.values_.lgstr_trgltpt_no_nm);
                            //소재지명이 NULL일 경우 undifined 표시를  '-'표시로 변경 
                            if (item.values_.detail_lc != null){
								stDetailLc = objTypeChk(item.values_.detail_lc);
								}else{
									stDetailLc = '-';
								}
							stNo = objTypeChk(item.values_.lgstr_trgltpt_idntfc_no);
							stLa = objTypeChk('');
							stLo = objTypeChk('');
							stAl = objTypeChk('');
							
							y = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[0];
							x = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[1];
							x = parseInt(x).toFixed(2);
							y = parseInt(y).toFixed(2);
                        }

                        if(arrItem == 'F11') {
                            stKndNm = '지적삼각보조점';
//                            stNm = objTypeChk(item.get('LGSTR_TGSPT_IDNTFC_NM'));
//                            stDetailLc = objTypeChk(item.get('DETAIL_LC'));
//                            stNo = objTypeChk(item.get('LGSTR_TGSPT_IDNTFC_NO'));
//                            stLa = objTypeChk(item.get('LA'));
//                            stLo = objTypeChk(item.get('LO'));
//                            stAl = objTypeChk(item.get('AL'));
//
//                            y = item.getGeometry().getCoordinates()[0];
//                            x = item.getGeometry().getCoordinates()[1];
//							x = x.toFixed(2);
//							y = y.toFixed(2);
//							
                            stNm = objTypeChk(item.values_.lgstr_tgspt_idntfc_nm);
                            //소재지명이 NULL일 경우 undifined 표시를  '-'표시로 변경 
							if (item.values_.detail_lc != null){
								stDetailLc = objTypeChk(item.values_.detail_lc);
								}else{
									stDetailLc = '-';
								}
							stNo = objTypeChk(item.values_.lgstr_tgspt_idntfc_no);
							stLa = objTypeChk('');
							stLo = objTypeChk('');
							stAl = objTypeChk('');
							
							y = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[0];
							x = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[1];
							x = parseInt(x).toFixed(2);
							y = parseInt(y).toFixed(2);
                        }

                        if(arrItem == 'F12') {
                            stKndNm = '지적도근점';
//                            stNm = objTypeChk(item.get('LGSTR_SPLMCPT_IDNTFC_NM'));
//                            stDetailLc = objTypeChk(item.get('DETAIL_LC'));
//                            stNo = objTypeChk(item.get('LGSTR_SPLMCPT_IDNTFC_NO'));
//                            stLa = objTypeChk(item.get('LA'));
//                            stLo = objTypeChk(item.get('LO'));
//                            stAl = objTypeChk(item.get('AL'));
//
//                            y = item.getGeometry().getCoordinates()[0];
//                            x = item.getGeometry().getCoordinates()[1];
//							x = x.toFixed(2);
//							y = y.toFixed(2);
							
							stNm = objTypeChk(item.values_.lgstr_splmcpt_idntfc_nm);
							 //소재지명이 NULL일 경우 undifined 표시를  '-'표시로 변경 
							if (item.values_.detail_lc != null){
								stDetailLc = objTypeChk(item.values_.detail_lc);
								}else{
									stDetailLc = '-';
								}
							stNo = objTypeChk(item.values_.lgstr_splmcpt_idntfc_no);
							stLa = objTypeChk('');
							stLo = objTypeChk('');
							stAl = objTypeChk('');
							
							y = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[0];
							x = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[1];
							x = parseInt(x).toFixed(2);
							y = parseInt(y).toFixed(2);
                        }

                        html += '<li>';
                        html += '<label onclick="ncpsetcenter(\''+x+'\',\''+y+'\')"><input type="checkbox" '+disabled+' name="cb_tbncp"' +
                            'stNm="' + stNm + '" ' +
                            'mapType="' + arrItem + '" ' +
                            'x="' + x + '"  ' +
                            'y="' + y + '" ' +
                            'stDetailLc="' + stDetailLc + '" ' +
                            'stNo="' + stNo + '" ' +
                            'stLa="' + stLa + '" ' +
                            'stLo="' + stLo + '" ' +
                            'stAl="' + stAl + '" ' +
                            '><i></i> <i class="legend ' + fnSurveyIconSet(stKndNm) + '"></i>'+stNm+'</label>';
                        html += '<div class="function">';
                        html += '<button type="button" class="record" onclick="renew_popup_ncpHistory2(\''+stNm+'\',\''+arrItem+'\',\''+x+'\',\''+y+'\',\''+stDetailLc+'\',\''+stNo+'\',\''+stLo+'\',\''+stLa+'\',\''+stAl+'\')">조서/고시보기</button>';
                        html += '</div>';
                        html += '</li>';
                        item.type = $('#lstNcpSearch').val();

                        SURVEY_API.createJiLayer(arrItem, item);
                        $($('#totalSearch section.mapList.survey').find('li').find('.items')[1]).append(html);

                    });

                    if(isNaN(datas.length) == false) {
                        totalCount += datas.length;
                    }

                    $($('#totalSearch section.mapList.survey ._accordion li dl dt').find('button')[1]).find('strong').text('('+totalCount+')');
                    ajaxData.push(1);
                }
            });

        });

        // 국가기준점 클릭 이벤트 활성화
        integ.eventMarkStep3Jijuk(true);

        ajaxEndCheck();
        var timeId = null;
        function ajaxEndCheck() {
            timeId = setTimeout(ajaxEndCheck, 1000);

            if(ajaxData.length == arr.length) {
                clearTimeout(timeId);
                $('main.map.total').addClass('_mapListOn');    //파일 항목 보여준다.
                $($('#totalSearch section.mapList.survey ._accordion>li')[1]).addClass('on');
                $($('#totalSearch section.mapList.survey ._accordion>li')[1]).find('dl dd').show();
                loading(false);
            }
        }
    },

    //레이어 생성
    createLayer : function(value) {

        var pointX = value.pointX;
        var pointY = value.pointY;

        if (value.type == '3' && value.stKndNm === "위성기준점") {
            var pntXSplit = value.pointX.split("-");
            var pntYSplit = value.pointY.split("-");
            var x = Number(pntXSplit[0])+(pntXSplit[1]/60)+(pntXSplit[2]/3600);
            var y = Number(pntYSplit[0])+(pntYSplit[1]/60)+(pntYSplit[2]/3600);
            // var oCoord = new OpenLayers.LonLat(x,y);
            // var tCoord = oCoord.transform(EPSG4326, EPSG5179);
            var tCoord = mapQuery.transform('EPSG:4326', 'EPSG:5179', x, y);
            pointX = tCoord.x;
            pointY = tCoord.y;

            value.pointX = pointX;
            value.pointY = pointY;
        }

        var marker = mark_step3_point(value.pointX, value.pointY, null, value.stKndNm, value.ctrlpntNm, value.ufid, true, value.cpBassStatus, value.cpBassEngNm);
    },


    createJiLayer : function(type, item) {
        var stKndNm = '';		//기준점분류명
        var stNm = '';			//기준점명
        var x ;
        var y ;
        var oCoord ;
        var tCoord ;
        var pointX ;
        var pointY ;

        //지적기준점별 x,y 리턴값이 혼재되어 오는 문제 해결을 위해 좌표변환 과정을 분리함. 180223 kimzeongsoo start
        if (type == 'F10') {

            stKndNm = '지적삼각점';
//            stNm = objTypeChk(value.get('LGSTR_TRGLTPT_NO_NM'));
//            stDetailLc = objTypeChk(value.get('DETAIL_LC'));
//            stNo = objTypeChk(value.get('LGSTR_SPLMCPT_IDNTFC_NO'));
//            stLa = objTypeChk(value.get('LA'));
//            stLo = objTypeChk(value.get('LO'));
//            stAl = objTypeChk(value.get('AL'));
//
//            //ksw 지적삼각점 xy수정
//            x = value.getGeometry().getCoordinates()[0];
//            y = value.getGeometry().getCoordinates()[1];
//            tCoord = mapQuery.transform(EPSG5174, EPSG5179, x, y);
//
//            pointX = tCoord.x;
//            pointY = tCoord.y;
            
            stNm = objTypeChk(item.values_.lgstr_trgltpt_no_nm);
            //소재지명이 NULL일 경우 undifined 표시를  '-'표시로 변경 
            if (item.values_.detail_lc != null){
				stDetailLc = objTypeChk(item.values_.detail_lc);
				}else{
					stDetailLc = '-';
				}
			stNo = objTypeChk(item.values_.lgstr_trgltpt_idntfc_no);
			stLa = objTypeChk('');
			stLo = objTypeChk('');
			stAl = objTypeChk('');
			
			y = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[1];
			x = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[0];
			tCoord = mapQuery.transform(EPSG5174, EPSG5179, x, y);
			pointX = tCoord.x;
			pointY = tCoord.y;

        } else if (type == 'F11') {

            stKndNm = '지적삼각보조점';
//            stNm = objTypeChk(value.get('LGSTR_TGSPT_IDNTFC_NM'));
//            stDetailLc = objTypeChk(value.get('DETAIL_LC'));
//            stNo = objTypeChk(value.get('LGSTR_SPLMCPT_IDNTFC_NO'));
//            stLa = objTypeChk(value.get('LA'));
//            stLo = objTypeChk(value.get('LO'));
//            stAl = objTypeChk(value.get('AL'));
//
//            x = value.getGeometry().getCoordinates()[0];
//            y = value.getGeometry().getCoordinates()[1];
//            tCoord = mapQuery.transform(EPSG5174, EPSG5179, x, y);
//
//            pointX = tCoord.x;
//            pointY = tCoord.y;
            
            stNm = objTypeChk(item.values_.lgstr_tgspt_idntfc_nm);
            //소재지명이 NULL일 경우 undifined 표시를  '-'표시로 변경 
			if (item.values_.detail_lc != null){
				stDetailLc = objTypeChk(item.values_.detail_lc);
				}else{
					stDetailLc = '-';
				} 
			stNo = objTypeChk(item.values_.lgstr_tgspt_idntfc_no);
			stLa = objTypeChk('');
			stLo = objTypeChk('');
			stAl = objTypeChk('');
			
			y = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[1];
			x = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[0];
			tCoord = mapQuery.transform(EPSG5174, EPSG5179, x, y);
			pointX = tCoord.x;
			pointY = tCoord.y;
        } else if (type == 'F12') {

            stKndNm = '지적도근점';
//            stNm = objTypeChk(value.get('LGSTR_SPLMCPT_IDNTFC_NM'));
//            stDetailLc = objTypeChk(value.get('DETAIL_LC'));
//            stNo = objTypeChk(value.get('LGSTR_SPLMCPT_IDNTFC_NO'));
//            stLa = objTypeChk(value.get('LA'));
//            stLo = objTypeChk(value.get('LO'));
//            stAl = objTypeChk(value.get('AL'));
//
//            x = value.getGeometry().getCoordinates()[0];
//            y = value.getGeometry().getCoordinates()[1];
//            tCoord = mapQuery.transform(EPSG5174, EPSG5179, x, y);
//
//            pointX = tCoord.x;
//            pointY = tCoord.y;
            
            stNm = objTypeChk(item.values_.lgstr_splmcpt_idntfc_nm);
            //소재지명이 NULL일 경우 undifined 표시를  '-'표시로 변경 
            if (item.values_.detail_lc != null){
				stDetailLc = objTypeChk(item.values_.detail_lc);
				}else{
					stDetailLc = '-';
				}
			stNo = objTypeChk(item.values_.lgstr_splmcpt_idntfc_no);
			stLa = objTypeChk('');
			stLo = objTypeChk('');
			stAl = objTypeChk('');
			
			y = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[1];
			x = item.values_.ag_geom.Point._content_.coordinates._content_.split(',')[0];
			tCoord = mapQuery.transform(EPSG5174, EPSG5179, x, y);
			pointX = tCoord.x;
			pointY = tCoord.y;
        }

        // 도엽 및 영역 표출
        mark_step3_jijukpoint(pointX, pointY, null, stKndNm, stNm, y, x, type, stDetailLc, stNo, stLo, stLa, stAl);

        /*
        $(marker.icon.imageDiv).css('cursor', 'pointer').on('click', function (e) {
        	renew_popup_ncpHistory2(stNm,type,x,y,stDetailLc,stNo,stLo,stLa,stAl)
        });
        */
    },

    nationCtrlpntSite : function(stKndNm, pointX, pointY) {
        var url = '/pd/shbtManage/nationCtrlpntPopUp.do?stKndNm='+encodeURIComponent(stKndNm)+'&pointX='+pointX+'&pointY='+pointY;

        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            async: true,
            success : function(data) {
                setModalPopup({
                    "title":"미리보기",
                    "body" : data,
                    "width" : 830,
                    "height" : 700,
                    "hideButton" : true,
                    "class":"mapPreview"
                });
            }
        });
    }
};

/**
 * 온맵 API
 * @type {{search: search, totalCount: totalCount}}
 */
var ONMAP_API = {
    obj : {},
    downArray : [],
    eventListner : false,

    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('(검색중)');
        mapQuery.searchCombine(6, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            ONMAP_API.obj = data;
            if(ONMAP_API.obj != null) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('('+0+')');
            }
        });
    },

    //온맵 검색
    search : function(){
        var type = '';

        if(ONMAP_API.obj.items != null){
            $.each(ONMAP_API.obj.items, function(index, item) {
              $($('#totalSearch section.mapList.onmap').find('._accordion').find('li')[index]).find('strong').text('('+item.cnt+')');
        	});
        }else{
        	//통합지도검색-온맵 검색결과 초기화
        	$($('#totalSearch section.mapList.onmap').find('._accordion').find('li')[0]).find('strong').text('('+ONMAP_API.obj.item.cnt+')');
        }

        if(ONMAP_API.eventListner == false) {
            $('#totalSearch section.mapList.onmap ._accordion>li>dl>dt button').click(function() {
                if($(this).closest('li').attr('class') == 'on') {
                    $(this).closest('dl').find('dd').hide();
                    $(this).closest('li').removeClass('on');
                    $(this).closest('.mapList').children('.action.download.ea2').hide();
                    $(this).closest('.mapList').children('.download').not('.action').show();
                } else {
                	loading(true);
                    $('#totalSearch section.mapList.onmap ._accordion>li').removeClass('on');
                    $(this).closest('.mapList').children('.action.download.ea2').show();
                    $(this).closest('.mapList').children('.download').not('.action').hide();
                    if(mapQuery.index_scale != null){
                        $(this).closest('dt').find('select').val(mapQuery.index_scale);
                    } else if(mapQuery.scale != null){
                        $(this).closest('dt').find('select').val(mapQuery.scale);
                    }
                    type = $(this).val();
                    ONMAP_API.completed(type, $(this));
                    mark_step3_clear();
                }
            });
            // 축척 변경시 온맵목록 데이터를 가져온다.
            $('#totalSearch section.mapList.onmap ._accordion>li>dl>dt select').change(function() {
                if($("#totalSearch nav.category ul.map").find('li.on').find('strong').text() != '(0)'){
                    type = $(this).closest('dt').find('button').val();
                    mapQuery.scale = $(this).val();
                    ONMAP_API.completed(type, $(this));
                    mark_step3_clear();
                }
            });

            ONMAP_API.eventListner = true;
        }
    },

    /**
     * 파일 목록 조회후 생성
     * @param type {0 : 도엽(정사영상), 1 : 도엽(음영기복도), 2 : 사용자지정}
     */
    completed : function(type, $this) {
        var html = '';
        var bounds = null;
        var cbBound  = null;
        $('#totalSearch section.mapList.onmap').find('li').find('.items').html('');

        //상세검색은 다른것 같다
        mapQuery.searchOnmap(type, null, null, function(datas){
        	loading(false);
            var mapType = '';
            if(datas.items != undefined) {
                if(type == '0' && mapQuery.sigu != null) {
                    mapType = "Local_Js"; // 행정구역-정사영상
                }
                else if(type == '0') {
                    mapType = "OnMap_Js"; // 도엽-정사영상
                }
                else if(type == '1' && mapQuery.sigu != null) {
                    mapType = "Local_Yy"; // 행정구역-음영기복도
                }
                else if(type == '1') {
                    mapType = "OnMap_Yy"; // 도엽-음영기복도
                }
                else if(type == '2'){
                    mapType = 'User'; // 사용자 지정
                }

                $.each(datas.items, function(idx, item){
                    var txtScale = item.scale;
                    var checked = '';
                    item.type = mapType;
                    item.num = item.num;
                    item.name = item.name;
                    item.minx = item.minx;
                    item.miny = item.miny;
                    item.maxx = item.maxx;
                    item.maxy = item.maxy;
                    item.year = item.mnfctYear;
                    item.scale = item.scaleCode;
                    item.blindness = item.blindness;
                    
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

                    if(integ.findDownLoadItemsIndex(6, item) != -1) {
                        checked = 'checked';
                    }

                    if(item.type != 'User') {
                    	item.scaleCode = item.scale;
                    }
                 /*
                    console.log("★"+item.scaleCode);

                    if(item.type == 'User' && item.scaleCode == 'BAAAE00003'){
                    	console.log("사용자정의 5000 제외");
                    }else{*/
                    html += '<li>';
                    html += '<label><input type="checkbox" '+checked+' name="cb_onmap" ' +
                        'mapType="'+mapType+'" ' +
                        'num="'+item.num+'" ' +
                        'nam="'+item.name+'" ' +
                        'scale="'+((item.scaleCode == '') ? txtScale : item.scaleCode)+'" ' +
                        'minx="'+item.minx+'"  ' +
                        'miny="'+item.miny+'"  ' +
                        'maxx="'+item.maxx+'" ' +
                        'maxy="'+item.maxy+'" ' +
                        'wkt="'+item.wkt+'" ' +
                        'sigu="'+item.sigu+'" ' +
                        'year="'+item.mnfctYear+'" '+
                        'blindness="'+item.blindness +'">';
                    html += '<i></i> ('+item.name+')' + item.num + fileBlindnessName +'</label>';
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
                    html += '<dd>1 : '+gfn_numberFormat(txtScale)+'</dd>';
                    html += '</dl>';
                    html += '</li>';
                    html += '</ul>';
                    html += '</li>';
                   // }
                    if(item.sigu && item.sigu != null) {
                        mark_step3_sigu(1, item.sigu);
                    } else if(!item.wkt || item.wkt == null) {
                        mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy, item.num);
                    } else {
                        mark_step3_geom(item.wkt);
                    }

                    bounds = new ol.extent.boundingExtent([[item.minx, item.miny], [item.maxx, item.maxy]]);
                });

                if(bounds != null){
                    map.getView().fit(bounds);
                    map.getView().setZoom(map.getView().getZoom()-1);
                }
                var i = 0;
                $.each($('#totalSearch section.mapList.onmap').find('li').find('.items'), function(menuIdx, menuItem) {
                    if($(this).closest('li').find('button').val() == type) {
                        $($('#totalSearch section.mapList.onmap').find('._accordion').find('li')[menuIdx]).find('strong').text('('+datas.items.length+')');
                      //  console.log(datas.items[i].type);
                        $(menuItem).html(html);
                    }
                });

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
                    obj.scale = ($(this).attr('scale') == 'undefined') ? undefined: $(this).attr('scale');
                    obj.blindness = $(this).attr('blindness');
                    obj.sigcd = $("#selectDistrict2 option:selected").val();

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

                    $(":checkbox[name='cb_onmap']:checked").each(function (pi, po) {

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

                        cbBound = [parseFloat($(this).attr('minx')), parseFloat($(this).attr('miny')),parseFloat($(this).attr('maxx')),parseFloat($(this).attr('maxy'))];
                        if(cbBound != null){
                            map.getView().setCenter(new ol.extent.getCenter(cbBound));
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
                    popup_onmapMetaSimple($checkbox.attr('num'), $checkbox.attr('year'), $checkbox.attr('blindness'));
                });

                //$($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('('+datas.items.length+')');

            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[5]).find('strong').text('('+0+')');
            }

            $this.closest('li').addClass('on');
            $this.closest('dl').find('dd').show();
        });
    },

    onmapSite : function(xmin,ymin,xmax,ymax ) {
        var url = '/pd/shbtManage/onmapSearchPopUp.do?orderId=onmapSearch&xmin='+xmin+'&ymin='+ymin+'&xmax='+xmax+'&ymax='+ymax;

        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            success : function(data) {
                setModalPopup({
                    "title":"미리보기",
                    "body" : data,
                    "width" : 830,
                    "height" : 700,
                    "hideButton" : true,
                    "class":"mapPreview"
                });
            }
        });
    },

    initIndex : function(){
        // 수치지도 목록의 축척 select box를 초기화 한다.
        $('#totalSearch section.mapList.onmap ._accordion>li>dl>dt select').each(function() {
            $(this).val('');
        });
    }

};

/**
 * 구지도 API
 * 구지도 프로세스
 * 총 카운트 > 구지도 검색 후 축적 년도 셀렉트박스 세팅 > 해당 정보로 다시 검색하는 서치 부분
 * @type {{search: search, totalCount: totalCount}}
 */
var OLDMAP_API = {
    service : {
        scale : null,
        year : null
    },
    obj : {},
    downArray : [],
    eventListner : false,

    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('ul.map').find('li')[6]).find('strong').text('(검색중)');
        mapQuery.searchCombine(7, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            OLDMAP_API.obj = data;

            if(OLDMAP_API.obj != null) {
                $($('#totalSearch nav.category').find('ul.map').find('li')[6]).find('strong').text('('+data.item.cnt+')');

                $.each(OLDMAP_API.obj.items, function(index, item) {
                    $($('#totalSearch section.mapList.old').find('._accordion').find('li')[index]).find('strong').text('('+item.cnt+')');
                });
            } else {
                $($('#totalSearch nav.category').find('ul.map').find('li')[6]).find('strong').text('('+0+')');
            }

        });


    },

    //구지도 검색
    search : function(type, scale){
        $('#totalSearch section.mapList.old').children('.action.download.ea2').hide();
        $('#totalSearch section.mapList.old').children('.download').not('.action').show();
        var oldList = $('#totalSearch section.mapList.old').find('._accordion').children();

        oldList.each(function(){
            $(this).removeClass('on');
        })

        if(OLDMAP_API.eventListner == false) {
            $('#totalSearch section.mapList.old ._accordion>li>dl>dt button').click(function() {
                if($(this).closest('li').attr('class') == 'on') {
                    $(this).closest('dl').find('dd').hide();
                    $(this).closest('li').removeClass('on');
                    $(this).closest('.mapList').children('.action.download.ea2').hide();
                    $(this).closest('.mapList').children('.download').not('.action').show();
                } else {
                	loading(true);
                    $('#totalSearch section.mapList.old ._accordion>li').removeClass('on');
                    $(this).closest('.mapList').children('.action.download.ea2').show();
                    $(this).closest('.mapList').children('.download').not('.action').hide();
                    type = $(this).val();
                    OLDMAP_API.completed(type, $(this));

                }
            });
            OLDMAP_API.eventListner = true;
        }

    },

    completed : function(type, $this) {
        $('#totalSearch section.mapList.old').find('li').find('.items').html('');
        // var bounds = new OpenLayers.Bounds();
        var bounds = null;
        // var cbBound = null;
        var html = '';
        var mark = '';
        var parameter = type;
        var adjuDate, photoDate, printDate;
        $('#oldScalebox').html('');
        $('#oldFromYear').html('');

        mapQuery.searchOldmap(parameter, function (datas) {
        	loading(false);
            OLDMAP_API.obj = datas;
            OLDMAP_API.obj.years = [];
            OLDMAP_API.obj.scale = [];
            $.each(OLDMAP_API.obj.items, function(index, item) {
                if(OLDMAP_API.obj.years.indexOf(OLDMAP_API.oldMapYearsSetting(item)) == -1) {
                    OLDMAP_API.obj.years.push(OLDMAP_API.oldMapYearsSetting(item));
                }
                if(OLDMAP_API.obj.scale.indexOf(item.scale) == -1) {
                    OLDMAP_API.obj.scale.push(item.scale);
                }
            });

            //축척 순
            OLDMAP_API.obj.scale.sort(function(a, b) {
                return  parseInt(a) - parseInt(b)
            });
            //년도 역순
            OLDMAP_API.obj.years.sort(function(a, b) {
               return  parseInt(b) - parseInt(a)
            });

            //역순 된 년도를 축척과 연도 셀렉트박스에 셋팅
            $('#oldScalebox').append('<option value="">축척</option>');
            $.each(OLDMAP_API.obj.scale, function(index, item) {
                var $option = $('<option value="' + item + '">1:' + gfn_numberFormat(item) + '</option>');
                $('#oldScalebox').append($option);
            });
            $('#oldFromYear').append('<option value="">연도</option>');
            $.each(OLDMAP_API.obj.years, function(index, item) {
                var $option = $('<option value="' + item + '">' + item + '년</option>');
                $('#oldFromYear').append($option);
            });

            $.each(OLDMAP_API.obj.items, function(idx, item){
                var checked = '';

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
                
                var itemMapname = '';
                if(item.mapname === undefined) {
                	itemMapname = '';
                } else if (item.mapname == null) {
                	itemMapname = '';
                } else if (item.mapname == '') {
                	itemMapname = '';
                } else {
                	itemMapname = '('+item.mapname+')';
                }
                
                item.codes = item.mapcode;

                if(integ.findDownLoadItemsIndex(7, item) != -1) {
                    checked = 'checked';
                }

                html += '<li>';
                html += '<label><input type="checkbox" '+checked+' name="cb_oldmap" ' +
                	'mapCode="'+item.mapcode+'" ' +
                    'filepathlink="'+item.filepathlink+'" '+
                    'minx="'+item.minx+'"  ' +
                    'miny="'+item.miny+'"  ' +
                    'maxx="'+item.maxx+'" ' +
                    'maxy="'+item.maxy+'" ' +'">';
                html += '<i></i>'+itemMapname+item.mapshtno+'</label>';
                html += '<div class="function">';
                /*html += '<button type="button" class="preview">미리보기</button>';*/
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
                // bounds.extend(new OpenLayers.Bounds(item.minx, item.miny, item.maxx, item.maxy));
                bounds = new ol.extent.boundingExtent([[item.minx, item.miny], [item.maxx, item.maxy]]);
                // 같은 도엽이 아니면 표시해준다.
                if (mark != (item.minx + "," + item.miny + "," + item.maxx + "," + item.maxy)){
                    // 도엽 및 영역 표출
                    mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy);
                    mark = (item.minx + "," + item.miny + "," + item.maxx + "," + item.maxy);
                }

                // 기존 step3 지도 표출 제거
                //mark_step3_clear();

            });

            $($('#totalSearch section.mapList.old').find('._accordion').find('li')[parseInt(type)]).find('strong').text('('+OLDMAP_API.obj.items.length+')');

            $.each($('#totalSearch section.mapList.old').find('li').find('.items'), function(menuIdx, menuItem) {
                if($(this).closest('li').find('button').val() == type) {
                    $(menuItem).html(html);
                }
            });

            $('input[name="cb_oldmap"]').change(function(e) {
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

                mark_step3_clear();
                $(":checkbox[name='cb_oldmap']:checked").each(function (pi, po) {
                    mark_step3_rect($(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('num'));

                    // if (cbBound == null) {
                    //     cbBound = new OpenLayers.Bounds();
                    // }
                    // cbBound.extend(new OpenLayers.Bounds($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')));
                    // if(cbBound != null){
                    //     var zoom = map.getZoomForExtent(cbBound );
                    //     map.setCenter(cbBound.getCenterLonLat(), zoom);
                    // }
                    map.getView().fit([$(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')]);
                    map.getView().setZoom(map.getView().getZoom()-1);

                });
            });

            //메타정보
            $('#totalSearch section.mapList.old').find('.items').find('.meta').click(function(e) {
                var $checkbox = $(this).closest('li').find('[type=checkbox]');
                popup_oldmapView($checkbox.attr('filepathlink'));
            });

            // if(bounds.getCenterLonLat().lon != 0 || bounds.getCenterLonLat().lat != 0) {
            //     var zoom = map.getZoomForExtent(bounds);
            //     map.setCenter(bounds.getCenterLonLat(), zoom - 1);
            // }
            if(bounds != null){
                map.getView().fit(bounds);
                map.getView().setZoom(map.getView().getZoom()-1);
            }


            $this.closest('li').addClass('on');
            $this.closest('dl').find('dd').show();
        });

    },

    oldMapYearsSetting : function (item) {
        var yearItm = item.adjustmentdate ? item.adjustmentdate : item.photographicdate ? item.photographicdate : item.printdate ? item.printdate
            : item.editingdate ? item.editingdate : null ? null: "미확인년도";
        return yearItm;
    },

    createOldLayer : function() {

        var opt1 = $('#o_select1').val();
        var opt2 = $('#o_select2').val();

        //디자인이 없어서 값 하드코딩
        if(opt1 == null || opt1 == ''){
            alertMsg("자료유형을 선택해 주세요");
            return false;
        }

        if(opt2 == null || opt2 == ''){
            alertMsg("년도를 선택해 주세요");
            return false;
        }

        var guLayer = null;

        // base layer 삭제
        for (var i = 0; i < map.getLayers().getArray().length ; i++) {
            if (map.getLayers().getArray()[i] && layerCompare(map, i, 'guLayer')) {
                guLayer = map.getLayers().getArray()[i];
            }
        }
        var layername = oldmapInfo.layers.filter(function (item) {
            return item.name === opt2
        }).map(function(item){
            return item.name
        }).toString()

        var resolutions = resolution.filter(function (item) {
            return item.name === opt2
        }).map(function(item){
            return item.resolutions
        });
        const tileGrid = new ol.tilegrid.WMTS({
            origin: [-4620900, 7792300],
            resolutions: resolutions[0], // WMTS에서 정의한 해상도
        });
        var source =  new ol.source.XYZ({
            tileUrlFunction: function (coordinate) {
                const [z, x, y] = coordinate;
                // Zoom 레벨 포맷팅: 항상 두 자리 문자열 (예: '01', '10')
                const uz = String(z).padStart(2, '0');
                // X, Y 좌표를 16진수로 변환하고 8자리로 패딩
                const toHexAndPad = (coord) => {
                    const hex = parseInt(coord).toString(16);
                    return hex.padStart(8, '0');
                };
                const ux = toHexAndPad(x);
                const uy = toHexAndPad(y);
                const baseUrl = `https://map.ngii.go.kr/openapi/data/tile/${layername}/`;
                const url = `${baseUrl}L${uz}/R${uy}/C${ux}.png`;
                return url;
            },
            type : 'image/png',
            tileSize: new ol.size.toSize([256,256]),
            projection: "EPSG:5179",
            tileGrid:tileGrid
        })

        guLayer.setSource(source);
        //20210806 구지도 접경지역 화이트 레이어 추가
        //1970년도 이후 구지도에만 추가
        if(opt2.indexOf("1960") > -1 || opt2.indexOf("1930") > -1 || opt2.indexOf("1945") > -1){
            OLDMAP_API.clearIdxLayer();
        } else {
            OLDMAP_API.clearIdxLayer();
            if(opt1.indexOf("PT025K") > -1 || opt1.indexOf("PT050K") > -1){
                map.addLayer(idx_50kLayer);
                // map.setLayerIndex(idx_50kLayer,0);
            }
        }
        $('main.map.total').addClass('_oldOn');
        $('main.map.aerial').addClass('_oldOn');
    },
    createOldLayer2 : function() {

        var opt1 = $('#o_select1').val();
        var opt2 = $('#o_select2').val();
        //디자인이 없어서 값 하드코딩
        if(opt1 == null || opt1 == ''){
            alertMsg("자료유형을 선택해 주세요");
            return false;
        }

        if(opt2 == null || opt2 == ''){
            alertMsg("년도를 선택해 주세요");
            return false;
        }

        var guLayer = null;

        // base layer 삭제
        for (var i = 0; i < map.getLayers().getArray().length ; i++) {
            if (map.getLayers().getArray()[i] && layerCompare(map, i, 'guLayer')) {
                guLayer = map.getLayers().getArray()[i];
            }
        }

        if(guLayer == null){
            fnBaseLayer('guLayer');
            for (var i = 0; i < map.getLayers().getArray().length ; i++) {
                if (map.getLayers().getArray()[i] && layerCompare(map, i, 'guLayer')) {
                    guLayer = map.getLayers().getArray()[i];
                }
            }
        }

        var layername = oldmapInfo.layers.filter(function (item) {
            return item.name === opt2
        }).map(function(item){
            return item.name
        }).toString()

        var resolutions = resolution.filter(function (item) {
            return item.name === opt2
        }).map(function(item){
            return item.resolutions
        });
        const tileGrid = new ol.tilegrid.WMTS({
            origin: [-4620900, 7792300],
            resolutions: resolutions[0], // WMTS에서 정의한 해상도
        });

        var source =  new ol.source.XYZ({
            tileUrlFunction: function (coordinate) {
                const [z, x, y] = coordinate;
                // Zoom 레벨 포맷팅: 항상 두 자리 문자열 (예: '01', '10')
                const uz = String(z).padStart(2, '0');
                // X, Y 좌표를 16진수로 변환하고 8자리로 패딩
                const toHexAndPad = (coord) => {
                    const hex = parseInt(coord).toString(16);
                    return hex.padStart(8, '0');
                };
                const ux = toHexAndPad(x);
                const uy = toHexAndPad(y);
                const baseUrl = `https://map.ngii.go.kr/openapi/data/tile/${layername}/`;
                const url = `${baseUrl}L${uz}/R${uy}/C${ux}.png`;
                return url;
            },
            type : 'image/png',
            tileSize: new ol.size.toSize([256,256]),
            projection: "EPSG:5179",
            tileGrid:tileGrid
        })

        guLayer.setSource(source);

		    //20210806 구지도 접경지역 화이트 레이어 추가
        //1970년도 이후 구지도에만 추가
        if(opt2.indexOf("1960") > -1 || opt2.indexOf("1930") > -1 || opt2.indexOf("1945") > -1){
            OLDMAP_API.clearIdxLayer();
        } else {
            OLDMAP_API.clearIdxLayer();
            if(opt2.indexOf("PT025K") > -1 || opt2.indexOf("PT050K") > -1){
                map.addLayer(idx_50kLayer);
                // map.setLayerIndex(idx_50kLayer,0);
            }
        }
        $('main.map.total').addClass('_oldOn');
        $('main.map.aerial').addClass('_oldOn');
    },

    clearOldLayer : function() {
        $('main.map.total').removeClass('_oldOn');
        $('main.map.aerial').removeClass('_oldOn');
        //$('main.map.oldmap').removeClass('_oldOn');
        // if(map.getLayerIndex(oldLayer)>-1){
        //     map.removeLayer(oldLayer);
        // }
        // oldLayer.set('isBaseLayer', false);
        // map.removeLayer(oldLayer);
        fnBaseLayer('TMS Layer');
        OLDMAP_API.clearIdxLayer();
    },
    clearIdxLayer : function(){
    	/*if(map.getLayerIndex(idx_50kLayer)>-1){
            map.removeLayer(idx_50kLayer);
        }*/
        for (var i = 0; i <  map.getLayers().getArray().length; i++) {
            if (layerCompare(map, i, '50k_line')) {
                map.removeLayer(map.getLayers().getArray()[i]);
            }
        }
    },

    filtering : function() {
        var cbBound = null;
        var mark = '';
        var type = '';
        var html = '';
        var $scale = $('#oldScalebox').val();
        var $year = $('#oldFromYear').val();
        var filteringItems = [];

        if($scale == '' && $year == '') {
            alertMsg("검색조건을 선택하여 주십시오.");
            return false;
        }

        $.each($('#totalSearch section.mapList.old ._accordion>li'), function(index, item) {
            if($(item).attr('class') == 'on') {
                type = index.toString();
            }
        });

        $.each(OLDMAP_API.obj.items, function(index, item) {
            if($scale != '' && $year != '') {
                if(item.scale == $scale  && item.adjustmentdate == $year || item.photographicdate == $year || item.printdate == $year) {
                    filteringItems.push(item);
                }
            } else if ($scale != '' && $year == '') {
                if(item.scale == $scale ) {
                    filteringItems.push(item);
                }
            } else if($scale == '' && $year != '') {
                if(item.adjustmentdate == $year || item.photographicdate == $year || item.printdate == $year) {
                    filteringItems.push(item);
                }
            }
        });

        $($('#totalSearch section.mapList.old').find('._accordion').find('li')[parseInt(type)]).find('strong').text('('+filteringItems.length+')');

        $.each(filteringItems, function(idx, item){
        	var checked = '';
            var adjuDate = $.trim(item.adjustmentdate) ? item.adjustmentdate + '년':'정보없음';
            var photoDate = $.trim(item.photographicdate) ? item.photographicdate + '년':'정보없음';
            var printDate = $.trim(item.printdate) ? item.printdate + '년':'정보없음';

            html += '<li>';
            html += '<label><input type="checkbox" '+checked+'name="cb_oldmap" ' +
                'mapCode="'+item.mapcode+'" ' +
                'filepathlink="'+item.filepathlink+'" '+
                'minx="'+item.minx+'"  ' +
                'miny="'+item.miny+'"  ' +
                'maxx="'+item.maxx+'" ' +
                'maxy="'+item.maxy+'" ' +'">';
            html += '<i></i> ('+item.mapname+')'+item.mapshtno+'</label>';
            html += '<div class="function">';
            /*html += '<button type="button" class="preview">미리보기</button>';*/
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
            // bounds.extend([item.minx, item.miny, item.maxx, item.maxy]);
            bounds = new ol.extent.boundingExtent([[item.minx, item.miny], [item.maxx, item.maxy]]);

            // 같은 도엽이 아니면 표시해준다.
            if (mark != (item.minx + "," + item.miny + "," + item.maxx + "," + item.maxy)){
                // 도엽 및 영역 표출
                mark_step3_rect(item.minx, item.miny, item.maxx, item.maxy);
                mark = (item.minx + "," + item.miny + "," + item.maxx + "," + item.maxy);
            }

            // 기존 step3 지도 표출 제거
            //mark_step3_clear();

        });

        $.each($('#totalSearch section.mapList.old').find('li').find('.items'), function(menuIdx, menuItem) {
            if($(this).closest('li').find('button').val() == type) {
                $(menuItem).html(html);
            }
        });

        /*$('input[name="cb_oldmap"]').change(function(e) {
            $(":checkbox[name='cb_oldmap']:checked").each(function (pi, po) {
                mark_step3_rect($(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('num'));

                if (cbBound == null) {
                    cbBound = new OpenLayers.Bounds();
                }
                cbBound.extend(new OpenLayers.Bounds($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')));
                if(cbBound != null){
                    var zoom = map.getZoomForExtent(cbBound );
                    map.setCenter(cbBound.getCenterLonLat(), zoom);
                }
            });
        });*/

        //20190129 ksw 구지도 필터링 다운로드 수정
        $('input[name="cb_oldmap"]').change(function(e) {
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

            mark_step3_clear();
            $(":checkbox[name='cb_oldmap']:checked").each(function (pi, po) {
                mark_step3_rect($(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'), $(this).attr('maxy'), $(this).attr('num'));

                // if (cbBound == null) {
                //     cbBound = new OpenLayers.Bounds();
                // }
                // cbBound.extend(new OpenLayers.Bounds($(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')));
                // if(cbBound != null){
                //     var zoom = map.getZoomForExtent(cbBound );
                //     map.setCenter(cbBound.getCenterLonLat(), zoom);
                // }
                map.getView().fit([$(this).attr('minx'), $(this).attr('miny'), $(this).attr('maxx'), $(this).attr('maxy')]);
                map.getView().setZoom(map.getView().getZoom()-1);
            });
        });

        //메타정보
        $('#totalSearch section.mapList.old').find('.items').find('.meta').click(function(e) {
            var $checkbox = $(this).closest('li').find('[type=checkbox]');
            popup_oldmapView($checkbox.attr('filepathlink'));
        });

        // var zoom = map.getZoomForExtent(bounds);
        // map.setCenter(bounds.getCenterLonLat(), zoom - 1);
        if(bounds != null){
            map.getView().fit(bounds);
            map.getView().setZoom(map.getView().getZoom()-1);
        }
    }

};

/**
 * 측량역사 API
 * @type {{search: search, totalCount: totalCount}}
 */
var INFO_HISTORY_API = {
    obj : {},
    eventListner : false,
    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('dl.information').find('li')[0]).find('strong').text('(검색중)');
        mapQuery.searchCombine(8, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            INFO_HISTORY_API.obj = data;
            if(INFO_HISTORY_API.obj != null) {
                $($('#totalSearch nav.category').find('dl.information').find('li')[0]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('dl.information').find('li')[0]).find('strong').text('('+0+')');
            }


        });
    },

    //측량역사 검색
    search : function(){
        $.each(INFO_HISTORY_API.obj.items, function(index, item){
            $($('#totalSearch section.mapList.infoHistory').find('._accordion').find('li')[index]).find('strong').text('('+item.cnt+')');
        });

        if(INFO_HISTORY_API.eventListner == false) {
            //클릭시 수치지도 파일 목록 데이터를 가져온다.
            $('#totalSearch section.mapList.infoHistory ._accordion>li>dl>dt button').click(function() {
                if($(this).closest('li').attr('class') == 'on') {
                    $(this).closest('dl').find('dd').hide();
                    $(this).closest('li').removeClass('on');
                } else {
                    $('#totalSearch section.mapList.infoHistory ._accordion>li').removeClass('on');
                    type = $(this).val();

                    INFO_HISTORY_API.completed(type, $(this));
                }
            });
            INFO_HISTORY_API.eventListner = true;
        }

    },

    completed : function(type, $this) {
        var html = '';
        mapQuery.searchHnsd(type, function(datas){
            $.each(datas.items, function(idx, item){
                var kind = '삼각점';
                if(item.kind == '2') {
                    kind = '수준점';
                }

                html += '<li>';
                html += '<label><input type="checkbox" name="cb_hnsd" ' +
                    'seqno="'+item.seqNo+'" ' +
                    'bkind="'+item.bigClassCd+'"  ' +
                    'kind="'+item.kind+'"  ' +
                    'nm="'+item.stNm+'" ' +
                    'x="'+item.pointX+'" ' +
                    'y="'+item.pointY+'"><i></i>';
                html += '<ul class="divide">';
                html += '<li>'+item.stGrdCd+'등급</li>';
                html += '<li>'+item.stNm+'</li>';
                html += '<li>'+nvl(item.rsltTblNo, '-')+'</li>';
                html += '</ul>';
                html += '</label>';
                html += '<div class="function">';
                html += '<button type="button" class="achievement">성과표 상세/원본</button>';
                html += '</div>';
                html += '<ul class="info divide">';
                html += '<li>'+item.classNm+'</li>';
                html += '<li>'+item.bookNm+'</li>';
                html += '<li>'+kind+'</li>';
                html += '</ul>';
                html += '</li>';
            });


            $.each($('#totalSearch section.mapList.infoHistory').find('li').find('.items'), function(menuIdx, menuItem) {
                if($(this).closest('li').find('button').val() == type) {
                    $(menuItem).html(html);
                }
            });

            //성과표 상세/원본
            $('#totalSearch section.mapList.infoHistory').find('.items').find('.achievement').click(function(e) {
                var $checkbox = $(this).closest('li').find('[type=checkbox]');
                popup_mapAchievement($checkbox.attr('bkind'), $checkbox.attr('seqno'));
            });

            $('input[name="cb_hnsd"]').change(function(e) {
                // 기존 step3 지도 표출 제거
                mark_step3_clear();

                // 다른 체크박스된 컨트롤들을 확인한다.
                if($(this).is(':checked') == true) {
                    map.getView().setCenter([Number($(this).attr('x')), Number($(this).attr('y'))]);
                    map.getView().setZoom(14);
                }

                $(":checkbox[name='cb_hnsd']:checked").each(function(pi,po){
                    mark_step3_point($(this).attr('x'), $(this).attr('y'), $(this).attr('bkind'), $(this).attr('kind'), $(this).attr('nm'), $(this).attr('seqNo'));
                });
            });

            $this.closest('li').addClass('on');
            $this.closest('dl').find('dd').show();
        });
    }
};

/**
 * 영상비교 API
 * @type {{search: search, totalCount: totalCount}}
 */
var INFO_VIDEO_API = {
    obj : {},

    //총 개수
    totalCount : function(minx, miny, maxx, maxy, wkt, index, sigu, ncpName){
        $($('#totalSearch nav.category').find('dl.information').find('li')[1]).find('strong').text('(검색중)');
        mapQuery.searchCombine(9, minx, miny, maxx, maxy, wkt, index, sigu, null, function(data){
            INFO_VIDEO_API.obj = data;
            if(INFO_VIDEO_API.obj != null) {
                $($('#totalSearch nav.category').find('dl.information').find('li')[1]).find('strong').text('('+data.item.cnt+')');
            } else {
                $($('#totalSearch nav.category').find('dl.information').find('li')[1]).find('strong').text('('+0+')');
            }

        });
    },


    //영상비교 검색
    search : function(){
        var html = '';
        var $checkbox = null;
        var cbBound = null;

        mapQuery.searchAirCompare(function(datas){
            mapQuery.page.airUrl = datas.url;
            $.each(datas.items, function(idx, item){
                html += '<li>';
                html += '<label><input type="checkbox" name="cb_airCompare" title="'+item.title+'" ' +
                    'fileName = "'+item.fileName+'" ' +
                    'idn = "'+item.idn+'" ' +
                    'minx="'+item.minx+'" ' +
                    'miny="'+item.miny+'" ' +
                    'maxx="'+item.maxx+'" ' +
                    'maxy="'+item.maxy+'" ><i></i> '+item.title+'</label>';
                html += '<div class="function">';
                html += '<button type="button" class="imageSlide">이미지 슬라이드</button>&nbsp;';
                html += '<button type="button" class="video">영상비교</button>';
                html += '</div>';
                html += '</li>';

                // if(bounds == null) {
                //     bounds = new OpenLayers.Bounds();
                // }
                // bounds.extend(new OpenLayers.Bounds(item.minx, item.miny, item.maxx, item.maxy));
                //
                // if(cbBound != null){
                //     var zoom = map.getZoomForExtent(cbBound);
                //     map.setCenter(cbBound.getCenterLonLat(), zoom);
                // }
                map.getView().fit([item.minx, item.miny, item.maxx, item.maxy]);
                map.getView().setZoom(map.getView().getZoom()-1);



            });
            $('#totalSearch section.mapList.infoVideo').find('ul.items').html(html);

            $('input[name="cb_airCompare"]').change(function(e) {
                var $checkbox = $(this);
                if($checkbox.is(':checked') == true) {
                    mark_step3_wms('compare', $(this).attr('fileName'), [$(this).attr('minx'), $(this).attr('miny'),$(this).attr('maxx'), $(this).attr('maxy')]);
                } else {
                    mark_step3_wms(null, $(this).attr('fileName'));
                }
            });

            //이미지 슬라이드
            $('#totalSearch section.mapList.infoVideo').find('.items').find('.imageSlide').click(function(e) {
                $checkbox = $(this).closest('li').find('[type=checkbox]');
                popup_airCompareSlideView($checkbox.attr('idn'));
            });

            //영상비교
            $('#totalSearch section.mapList.infoVideo').find('.items').find('.video').click(function(e) {
                $checkbox = $(this).closest('li').find('[type=checkbox]');
                popup_airCompareQuadrisectView_renew($checkbox.attr('idn'));
            });

            $($('#totalSearch nav.category').find('dl.information').find('li')[1]).find('strong').text('('+datas.items.length+')');

            if(datas.items.length == 0) {
                $($('#totalSearch nav.category').find('dl.information').find('li')[1]).find('strong').text('('+0+')');
                $('#totalSearch section.mapList.infoVideo').find('ul.items').html('');
                html += '<li>';
                html += '<label>데이터 없음</label>';
                html += '</li>';
                $('#totalSearch section.mapList.infoVideo').find('ul.items').html(html);

            }

        });
    }
};

var SEARCH_HIST = {
	    obj : {},
	    eventListner : false,

	    // 검색이력저장
	    searchHist : function(srchValue, resultYn){
	    	var srchType = $('body > main').attr('class').split(" ")[1];
	    	if(srchType == 'interest'){
	    		srchType = $('#emapSearchType option:selected').val();
	    	}
	        mapQuery.searchHist(srchValue, srchType, resultYn, function(response){
	        	var data = response;
	        });

	    }
};

//공공측량 문자절삭처리
var getSubstrTxt = function(str) {
    var len = 0;
    var returnTxt = str;
    for (var i=0; i<str.length; i++) {
        if (escape(str.charAt(i)).length==6) {
            len++;
        }
        len++;

        if (len > 40) {
        	returnTxt = str.substring(str, i) + "..";
        	break;
        }
    }

    return returnTxt;
}

//공공측량 메타정보 팝업
function popup_surveyingMetaInfo(param) {
	var _param = param;
    var url = "/ms/map/surveyingMetaQuery.do";
    $('.popup.mask.mapMeta').html('');

    $.ajax({
        type : "POST",
        url : url,
        data : _param,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {

        	 var html = data;
        	 html = data;
             $('.popup.mask.mapMeta').html(html);
             $('.popup.mask.mapMeta').show();
             $('body').removeClass('on');
             $('body').addClass('popupOn');

             //탭클릭이벤트
             $('.popup.mask.mapMeta').find('nav.tab > button').click(function () {
                 var btnVal =  $(this).val();
                 $('.popup.mask.mapMeta').find('nav.tab > button').removeClass('on');
                 $(this).addClass('on');
                 $('.scrollH_in').hide();
                 $.each($('.scrollH_in'), function(index, item) {
                     if($(item).attr('tab') == btnVal) {
                         $(item).show();
                     }
                 });
             });

             //팝업창닫기
             $('.popup.mask').find('button.close').click(function(){
                 $('.popup.mask.mapMeta').html('');
                 popup_close();
             });

             $('.popup.mapMeta section.popup').each(function() {
                 $(this).height($(this).find('main.popup').innerHeight());
             });

        },
        error:function(e){
            alertMsg('서버오류가 발생했습니다.');
        }

    });
}

//항공사진 메타정보 팝업
function popup_airMeta_renew(objid, layerName, minx, miny, maxx, maxy){
    var html = '';
    var url =  "/ms/map/airMetaQuery.do?objid=" + objid + "&layer=" + layerName + "&minx=" + minx + "&miny=" + miny + "&maxx=" + maxx + "&maxy=" + maxy;
    $('.popup.mask.mapMeta').html('');

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {
            html = data;
            $('.popup.mask.mapMeta').html(html);
            $('.popup.mask.mapMeta').show();
            $('body').removeClass('on');
            $('body').addClass('popupOn');

            $('.popup.mask.mapMeta').find('nav.tab > button').click(function () {
                var btnVal =  $(this).val();
                $('.popup.mask.mapMeta').find('nav.tab > button').removeClass('on');
                $(this).addClass('on');
                $('.scrollH').hide();
                $.each($('.scrollH'), function(index, item) {
                    if($(item).attr('tab') == btnVal) {
                        $(item).show();
                    }
                });
            });

            $('.popup.mask').find('button.close').click(function(){
                $('.popup.mask.mapMeta').html('');
                popup_close();
            });

            popup_mapLayer("popMap", "air", document.airMetaFrm.layer.value, document.airMetaFrm.minx.value, document.airMetaFrm.miny.value, document.airMetaFrm.maxx.value, document.airMetaFrm.maxy.value);
            $('.popup.mapMeta section.popup').each(function() {
                $(this).height($(this).find('main.popup').innerHeight());
            });
        }
    });
}

//영상비교
function popup_viewCompare_renew(title, type, layerName, minx, miny, maxx, maxy) {
    var html = '';
    var url = "/ms/map/airViewCompare.do?title=" + encodeURIComponent(title) + "&layer=" + layerName + "&type=" + type + "&minx=" + minx + "&miny=" + miny + "&maxx=" + maxx + "&maxy=" + maxy ;

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {

            html = data;
            $('.popup.mask.mapCompare').html(html);
            $('.popup.mask.mapCompare').show();
            $('body').removeClass('on');
            $('body').addClass('popupOn');

            $('.popup.mask').find('header.popup').find('button.close').click(function(){
                $('.popup.mask.mapCompare').html('');
                popup_close();
            });

            $('.popup.mapCompare section.popup').each(function() {
                $(this).height($(this).find('main.popup').innerHeight());
            });
        }
    });
}

//영상비교 4분면
function popup_airCompareQuadrisectView_renew(idn) {
    var html = '';
    var url = "/ms/map/airQuadrisectView.do?idn=" + idn;

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {

            html = data;
            $('.popup.mask.mapCompare').html(html);
            $('.popup.mask.mapCompare').show();
            $('body').removeClass('on');
            $('body').addClass('popupOn');

            $('.popup.mask').find('button.close').click(function(){
                $('.popup.mask.mapCompare').html('');
                popup_close();
            });

            $('.popup.mapCompare section.popup').each(function() {
                $(this).height($(this).find('main.popup').innerHeight());
            });
        }
    });
}

//정사영상 메타정보 팝업
function popup_pictureMeta_renew(objid, layerName, minx, miny, maxx, maxy) {
    var html = '';
    var url =  "/ms/map/pictureMetaQuery.do?objid=" + objid + "&layer=" + layerName + "&minx=" + minx + "&miny=" + miny + "&maxx=" + maxx + "&maxy=" + maxy;
    $('.popup.mask.mapMeta').html('');

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {
            html = data;
            $('.popup.mask.mapMeta').html(html);
            $('.popup.mask.mapMeta').show();
            $('body').removeClass('on');
            $('body').addClass('popupOn');

            $('.popup.mask.mapMeta').find('nav.tab > button').click(function () {
                var btnVal =  $(this).val();
                $('.popup.mask.mapMeta').find('nav.tab > button').removeClass('on');
                $(this).addClass('on');
                $('.scrollH').hide();
                $.each($('.scrollH'), function(index, item) {
                    if($(item).attr('tab') == btnVal) {
                        $(item).show();
                    }
                });
            });

            $('.popup.mask').find('button.close').click(function(){
                $('.popup.mask.mapMeta').html('');
                popup_close();
            });

            popup_mapLayer("popMap", "ort", document.pictureMetaFrm.layer.value, document.pictureMetaFrm.minx.value, document.pictureMetaFrm.miny.value, document.pictureMetaFrm.maxx.value, document.pictureMetaFrm.maxy.value);
            $('.popup.mapMeta section.popup').each(function() {
                $(this).height($(this).find('main.popup').innerHeight());
            });
        }
    });


}

//조서/고시이력 팝업
function renew_popup_ncp(type, ufid, bar, histSn) {
    var html = '';
    var url =  "/ms/map/ncpKndPrintAI.do?types=" + encodeURIComponent(type) + "&ufids=" + encodeURIComponent(ufid) + "&bar=" + encodeURIComponent(bar) + "&histSn=" + histSn;

    if(!bar || bar == null) {
        bar = true;
    }

    if(type == ''){

    } else if(type != '삼각점' && type != '수준점' && type != '통합기준점') {
        alertMsg("조서/고시이력을 볼 수 없습니다.");
    } else {
        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            success : function(data) {
                html = data;
                /*$('.popup.mask.mapRecord').find('main.popup').html(html);
                $('.popup.mask.mapRecord').show();
                $('body').removeClass('on');
                $('body').addClass('popupOn');
*/
                setModalPopup({
                    "title":"고시 / 조서정보",
                    "body" : html,
                    "class":"mapRecord",
                    "width" : 910,
                    "height" : 650,
                    "hideButton" : true
                });
                //modalIntercept = true;
            },
            error:function(e){
                alertMsg('서버오류가 발생했습니다.');
            }
        });
    }
}

//조서/고시이력 팝업
function renew_popup_ncpHistory(type, ufid) {

    var html = '';
    var url =  "/ms/map/ncpHistory.do?type=" + encodeURIComponent(type) + "&ufid=" + encodeURIComponent(ufid);

    if(type != '삼각점' && type != '수준점' && type != '통합기준점') {
        alertMsg("조서/고시이력을 볼 수 없습니다.");
    } else {
        $.ajax({
            type : "POST",
            url : url,
            contentType: "application/x-www-form-urlencoded; charset=UTF-8",
            dataType : 'html',
            success : function(data) {
                html = data;
                /*$('.popup.mask.mapRecord').find('main.popup').html(html);
                $('.popup.mask.mapRecord').show();
                $('body').removeClass('on');
                $('body').addClass('popupOn');
*/
                setModalPopup({
                    "title":"이력정보",
                    "body" : html,
                    "width" : 910,
                    "height" : 650,
                    "class":"mapHistory",
                    //"hideButton" : true,
                    "buttons" : {
						"취소" : {
                            "func" : function() {
                            	fnCloseModal();
                            },
                            "title" : "취소"
                        },
                        "다운로드" : {
                            "func" : function() {
                                var arr = new Array();		
								$(":checkbox[name='chkNcpHistoryNo']:checked").each(function () {
									var obj = {};
									obj.ufids = $(this).attr('ufid');
									obj.ncpTy = '1';
									obj.histSn = $(this).attr('histSn');
									arr.push(obj);
								});

											
								mapType = '5';
								orderGb = 'online'
								airDownYn = '';
								downloadMapData(mapType, orderGb, arr, airDownYn);
                            },
                            "title" : "다운로드",
                            "addTag" : "Strong"
                        },
                        
                    }

                },$('.popup.mapHistory section.popup').each(function() {
                    $(this).height($(this).find('main.popup').innerHeight());
                }));
                modalIntercept = true;
            },
            error:function(e){
                alertMsg('서버오류가 발생했습니다.');
            }
        });
    }
}

//지적기준점 위치이동 팝업
function ncpsetcenter(la, lo){
	var pointX = lo;
	var pointY = la;

	var tCoord = mapQuery.transform(EPSG5174, EPSG5179, pointX, pointY);

	pointX = tCoord.x;
    pointY = tCoord.y;

    map.getView().setCenter([pointX, pointY]);
    map.getView().setZoom(10);
}

//지적기준점 팝업
function renew_popup_ncpHistory2(ufid,type,pointx,pointy,addr,fcno,la,lo,al) {
    var html = '';
    var url =  "/ms/map/ncpHistory2.do?idntfc=" + escape(encodeURIComponent(ufid)) + "&type=" +escape(encodeURIComponent(type))+ "&pointx=" +pointx+"&pointy=" +pointy+"&addr=" +escape(encodeURIComponent(addr))+"&fcno=" +fcno+"&la=" +la+"&lo=" +lo+"&al=" +al

	//팝업 ICON 클릭시
	//ncpsetcenter(pointx, pointy);

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {
            html = data;
            setModalPopup({
                "title":"지적기준점 속성정보",
                "class":"property",
                "width" : 700,
                "height" : 300,
                "hideButton" : true,
                "body": data
            });
        },
        error:function(e){
            alertMsg('서버오류가 발생했습니다.');
        }
    });
}

//팝업 : 성과표 상세/원본
function popup_mapAchievement(bigClassCd, seqNo) {
    var html = '';
    var title = '';
    var url =  "/ms/map/hnsdKnd.do?seqNo=" + seqNo + "&type=" + bigClassCd;
    $('.popup.mask.mapAchievement').find('article').html('');

    if(bigClassCd == '1') {
        title = '성과표 상세 / 원본';
    }
    if(bigClassCd == '2') {
        title = '';
    }
    if(bigClassCd == '3') {
        title = '';
    }

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {
            setModalPopup({
                "title":"성과표 상세 / 원본",
                "class":"mapAchievement",
                "hideButton" : true,
                "body": data
            });

            $('.popup.mapAchievement section.popup').each(function() {
                $(this).height($(this).find('main.popup').innerHeight());
            });

        }
    });

}

//페미징 처리
var totalSearchPaging = function(paginationInfo){
    var pagingHtml = '';
    var page = paginationInfo;

    // 페이징
    var block_set = 5;	// 한페이지에 보여질 페이지

    var block = Math.ceil (page.currentPageNo / block_set); // 현재블럭(올림함수)
    var first_page = ((block - 1) * block_set) + 1; // 첫번째 페이지번호
    var last_page = Math.min(page.totalPageCount, block * block_set); // 마지막 페이지번호

    if( page.totalRecordCount > 0 ) {
        if( first_page > block_set ) {
            var prevNo = first_page - 1;
            pagingHtml += '<button type="button" class="arrow prev" onclick="javascript:integ.search(\''+prevNo+'\');">이전으로</button>';
        }
        pagingHtml += '<ol>';
        for(var index=first_page;index<=last_page;index++) {
            var classOn = '';
            if(page.currentPageNo == index) {
                classOn = 'on';
            }
            pagingHtml += '<li class='+classOn+'><button type="button" onclick="javascript:integ.search(\''+index+'\');">'+index+'</button>';
        }
        pagingHtml += '</ol>';
        if( page.lastPageNo > last_page ) {
            var nextNo = last_page + 1;
            pagingHtml += '<button type="button" class="arrow next" onclick="javascript:integ.search(\''+nextNo+'\');">다음으로</button>';
        }
    }

    return pagingHtml;
};

/**
 * 측량기준점 아이콘 설정
 * @param name
 */
function fnSurveyIconSet(name){
    var result = '';
    switch (name) {
        case '위성기준점' :
            result = 'no1';
            break;
        case '통합기준점' :
            result = 'no2';
            break;
        case '지적삼각보조점' :
            result = 'no3';
            break;
        case '삼각점' :
            result = 'no4';
            break;
        case '수준점' :
            result = 'no5';
            break;
        case '지적도근점' :
            result = 'no6';
            break;
        case '중력점' :
            result = 'no7';
            break;

    }
    return result;
}

function popup_onmapMetaSimple(num, year, blindness) {
    var url = "/ms/map/onmapMetaQuery.do?num=" + num + "&year=" + year + "&blindness=" + blindness;

    $.ajax({
        type : "POST",
        url : url,
        contentType: "application/x-www-form-urlencoded; charset=UTF-8",
        dataType : 'html',
        success : function(data) {
            setModalPopup(
                {
                    "title":"메타정보",
                    "class":"mapMetaSimple",
                    "width":800,
                    "height":400,
                    "hideButton" : true,
                    "body": data
                }
            );

        }
    });
}

//팝업 닫기
function popup_close() {
    $('body').removeClass('popupOn');
    $('body').addClass('on');
    $('.popup.mask').hide();
}

//gnss 마커 팝업 닫기
function gnssPopupRm() {
	try {
		$(poshytipDiv).removeClass('selected').find('.ly_map_info_wrap').remove();
		$('.area-nlipMap-gpscp').remove();
	} catch(e){
		console.log(e);
	}
}

//수치지도 이력보기 팝업 온라인 다운로드 버튼
function historyOnlineDown() {
    var orderGb = 'online';
    console.log('통합검색 온라인 다운로드 목록 ',MEASURE_API.downArray);
    if(MEASURE_API.downArray.length == 0) {
        alertMsg('선택한 목록이 없습니다.');
    }else {
        downloadMapData('1', orderGb, MEASURE_API.downArray);
    }
}

//수치지도 이력보기 팝업 오프라인 다운로드 버튼
function historyOfflineDown() {
    var orderGb = 'offline';
    console.log('통합검색 오프라인 다운로드 목록 ',MEASURE_API.downArray);
    if(MEASURE_API.downArray.length == 0) {
        alertMsg('선택한 목록이 없습니다.');
    }else {
        downloadMapData('1', orderGb, MEASURE_API.downArray);
    }
}


function fnHistoryDataCheck($this) {
    var obj = {};
    obj.orderTp = $($this).attr('mapType');
    obj.mapScale = $($this).attr('scale');
    obj.mapNo = $($this).attr('num');
    obj.mapName = $($this).attr('nam');
    obj.mapHistoryNo = $($this).attr('hisno');
    obj.mapKind = '';   //0 : 수치지형도, 1: 토지특성도, 2: 토지이용현황도, 3: 수치지도2.0, 4: 연안해역기본도" [1], 연속수치지도 [2], 기본공간정보 [1]

    //mapKind 설정
    obj.mapKind = '0';

    //체크시 다운로드 목록에 추가
    if($($this).is(':checked') == true) {
        if(integ.findDownLoadItemsIndex(1, obj) == -1) {
            MEASURE_API.downArray.push(obj);
        }else{
            MEASURE_API.downArray.push(obj);
        }
    } else {    //해제시 다운로드목록에서 삭제
        if(integ.findDownLoadItemsIndex(1, obj) != -1) {
            MEASURE_API.downArray.splice(integ.findDownLoadItemsIndex(1, obj), 1);
        }
    }
}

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
                MEASURE_API.downArray.splice(integ.findDownLoadItemsIndex(1, obj), 1);
            }
        });
    }

}

function fnNcpHistoryDataCheckAll($this) {
    var $checkbox = $('input[name="chkNcpHistoryNo"]');
    if($($this).is(':checked') == true) {

	    $.each($checkbox, function() {
	    	$(this).prop('checked', true);
	    });

    } else {    //해제시 다운로드목록에서 삭제

        $.each($checkbox, function() {
                $(this).prop('checked', false);
        });
    }

}

//간편 툴 기능
function fnSelectSimpleTool(item, value) {
    $('section.search.simple .simple ul.method').hide();
    MEASURE_API.obj = {};
    SURVEY_API.ncpEvent();
    simple.settings.scale = null; simple.settings.sigu = null; simple.settings.type = null;
    mapQuery.clear();

    // 수치지도 목록의 축척 select box를 초기화
    // MEASURE_API.initIndex();
    // 온맵 목록의 축척 select box를 초기화
    // ONMAP_API.initIndex();

    if($(item).attr('class') == undefined || $(item).attr('class') == '') {
        $('section.search.simple .simple nav.method button').removeClass('on');
        $(item).addClass('on');
        $($('section.search.simple .simple ul.method')[value]).show();

        if(value == 4) {
        	MEASURE_API.nrmPrevewClear();
        	integ.init();	//$#@!
            integ.searchType = 1;
            simple.open();
            $(item).removeClass('on');
        } else if(value == 0) {
        	// 220809 우철 수정
        	// 인덱스 클릭시 searchType 값 세팅
        	integ.searchType = 13;
        } else if(value == 3){
        	integ.init();	//$#@!
        	integ.searchType = 3;
        } else {
        	integ.searchType = 3;
        }
    } else {
        $('section.search.simple .simple nav.method button').removeClass('on');
        integ.searchType = 3;
        integ.init();	//$#@!
        fnSimpleToolAction(null, value, null);
        // 인덱스 검색 초기화
        if(value == 0){
            searchTools.indexTool.deactivate();
        }
    }

}

//툴 값 선택
function fnSimpleToolAction(item, type, value) {

    switch (type) {
        case 0 :    //인덱스
            simpleToolIndex(value);
            break;
        case 1 :   //영역
            simpleToolArea(value);
            break;
        case 2 :    //반경
            simpleToolBuffer(value);
            break;
        case 3 :    //행정구역
            simpleToolDistrict();
            break;
    }

    integ.searchType = 3;
    integ.clear();
    integ.simpleClear();

    $('section.search.simple .simple ul.method li').removeClass('on');
    $(item).addClass('on');
}

// 통합검색 -> 인덱스 -> 축척 선택
function fnTotalSearchIndex(item, value){
    simpleToolIndex(value);

    // 220809 우철 주석 처리
    // 240925 영걸 주석 제거
    if (integ.searchType != '1'){
    	integ.searchType = 13;
    }
    
    // integ.clear();

    integ.init();
    integ.simpleClear();

    $('section.search.simple .simple ul.method li').removeClass('on');
    $(item).addClass('on');
};

//인덱스
function simpleToolIndex(value) {
    if(value == null) {
        $('section.search.simple .simple ul.method').hide();
    }
    searchTools.deactivate();
    integ.searchForm = 4;

    switch (value) {
	    case 0 :    //1:1,000
	        mapQuery.index_scale  = 1000;
	//        map.getView().animate({zoom:Math.floor(map.getView().getZoomForResolution(1000 / 700)), duration:500});
	        map.getView().animate({zoom:Math.floor(9), duration:500});
	        searchTools.indexTool.layer.setMinZoom(8);
	        break;
	    case 1 :    //1:5,000
	        mapQuery.index_scale  = 5000;
	//        map.getView().animate({zoom:Math.floor(map.getView().getZoomForResolution(5000 / 700)), duration:500});
	        map.getView().animate({zoom:Math.floor(8), duration:500});
	        searchTools.indexTool.layer.setMinZoom(6);
	        break;
	    case 2 :    //1:25,000
	        mapQuery.index_scale  = 25000;
	//        map.getView().animate({zoom:Math.floor(map.getView().getZoomForResolution(25000 / 700)), duration:500});
	        map.getView().animate({zoom:Math.floor(6), duration:500});
	        searchTools.indexTool.layer.setMinZoom(4);
	        break;
	    case 3 :    //1:50,000
	        mapQuery.index_scale  = 50000;
	//        map.getView().animate({zoom:Math.floor(map.getView().getZoomForResolution(50000 / 700)), duration:500});
	        map.getView().animate({zoom:Math.floor(4), duration:500});
	        searchTools.indexTool.layer.setMinZoom(2);
	        break;
	    case 4 :    //1:250,000
	        mapQuery.index_scale  = 250000;
	//        map.getView().animate({zoom:Math.floor(map.getView().getZoomForResolution(250000 / 700)), duration:500});
	        map.getView().animate({zoom:Math.floor(2), duration:500});
	        searchTools.indexTool.layer.setMinZoom(-1);
	        break;
    }
    mapQuery.index = [];
    searchTools.indexTool.activate();
    searchTools.indexTool.layer.getSource().refresh();

}

//영역
function simpleToolArea(value) {

    if(value == null) {
        $('section.search.simple .simple ul.method').hide();
    }
    searchTools.deactivate();
    integ.searchType = null;
    switch (value) {
        case 0 :    //원
            integ.searchForm = 3;
            searchTools.control = 0;
            searchTools.areaTool.activate();
            break;
        case 1 :    //사각
            integ.searchForm = 2;
            searchTools.control = 1;
            searchTools.areaTool.activate();
            break;
        case 2 :    //다각
            integ.searchForm = 2;
            searchTools.control = 2;
            searchTools.areaTool.activate();
            break;
        case 3 :    //사각 기준점
            integ.searchType = 1;
            integ.searchForm = 2;   //사각형
            searchTools.control = 1;
            simple.mapType = 7;
            searchTools.areaTool.activate();
            break;

    }
}

//반경
function simpleToolBuffer(value, isNoLonLat) {
    if(value == null) {
        $('section.search.simple .simple ul.method').hide();
    }
    searchTools.deactivate();
    integ.searchForm = 3;
    searchTools.bufferTool.deactivate();

    if(isNoLonLat){
        searchTools.lon = undefined;
        searchTools.lat = undefined;
    }

    switch (value) {
        case 0 :    //250
            searchTools.radius = 250;
            searchTools.zoom = 12;
            searchTools.bufferTool.activate();
            break;
        case 1 :    //1250
            searchTools.radius = 1250;
            searchTools.zoom = 10;
            searchTools.bufferTool.activate();
            break;
        case 2 :    //6250
            searchTools.radius = 6250;
            searchTools.zoom = 8;
            searchTools.bufferTool.activate();
            break;
        case 3 :    //12500
            searchTools.radius = 12500;
            searchTools.zoom = 7;
            searchTools.bufferTool.activate();
            break;
    }

}

function simpleToolDistrict() {
    district.init();
}

//반경 + 위경도
function simpleToolBufferWithLonLat(value, lon, lat) {
    if(value == null) {
        $('section.search.simple .simple ul.method').hide();
    }
    searchTools.deactivate();
    integ.searchForm = 3;
    searchTools.bufferTool.deactivate();

    searchTools.lon = lon;
    searchTools.lat = lat;


    switch (value) {
        case 0 :    //1000
            searchTools.radius = 1000;
            searchTools.zoom = 10;
            searchTools.bufferTool.activate();
            break;
        case 1 :    //2500
            searchTools.radius = 2500;
            searchTools.zoom = 9;
            searchTools.bufferTool.activate();
            break;
        case 2 :    //5000
            searchTools.radius = 5000;
            searchTools.zoom = 8;
            searchTools.bufferTool.activate();
            break;
        case 3 :    //10000
            searchTools.radius = 10000;
            searchTools.zoom = 7;
            searchTools.bufferTool.activate();
            break;
    }

}

//값없는데 object타입으로 데이터가 들어있어서 빈값처리
function objTypeChk(val){
    val = (typeof val == 'object' ? '' : val);
    return val;
}

//항공사진 자료준비중값 취득
function airCnt() {
	var airPreparing = 0;
    $.ajax({
        type : "POST",
        url : '/pd/purchs/selectUserPurchsDtlsAirCnt.do',
        async: false,
        dataType : 'json',
        success : function(data) {
            if(data.state){
              airPreparing = data.resultMap.airPreparing;
            } else {
                alertMsg(data.msg);
            }
        },
        error:function(e){
            alertMsg('서버오류가 발생했습니다.');
        }
    })
    return airPreparing;
};