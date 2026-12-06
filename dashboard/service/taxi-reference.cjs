'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {distance}=require('./routing.cjs');
function createTaxiReference({root=path.resolve(__dirname,'../..')}={}){
 const file=path.join(root,'data/transit/taxi_quote_validation_20261202/navigation_capture_reference.json');let cached=null,stamp=0,imageStamp=null;
 return function reference(input){try{const stat=fs.statSync(file),imageChanged=cached&&fs.statSync(path.resolve(root,cached.sourceImage)).mtimeMs!==imageStamp;if(!cached||stamp!==stat.mtimeMs||imageChanged){const row=JSON.parse(fs.readFileSync(file,'utf8')),image=path.resolve(root,row.sourceImage);if(!image.startsWith(path.resolve(root,'data')+path.sep)||crypto.createHash('sha256').update(fs.readFileSync(image)).digest('hex')!==row.sourceImageSha256){cached=null;return null;}cached=row;stamp=stat.mtimeMs;imageStamp=fs.statSync(image).mtimeMs;}
  const area=cached.approximateDisplayArea;if(distance(input.origin,area.origin)>area.origin.radiusMeters||distance(input.destination,area.destination)>area.destination.radiusMeters)return null;
  return {kind:'navigation_reference_only',originName:cached.originName,destinationName:cached.destinationName,capturedDate:cached.captureDateFromFilename,capturedClock:cached.visibleClock,driveMinutes:cached.driveMinutes,distanceKm:cached.distanceKm,tollKrw:cached.tollKrw,taxiEstimatedFareKrw:cached.taxiEstimatedFareKrw,sourceImage:cached.sourceImage,sourceSha256:cached.sourceImageSha256,exactContextVerified:false,pickupWaitIncluded:null,totalQuoteVerified:false,notes:cached.notes};
 }catch{return null;}};
}
module.exports={createTaxiReference};
