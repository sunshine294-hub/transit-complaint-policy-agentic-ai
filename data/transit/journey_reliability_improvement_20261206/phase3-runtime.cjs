'use strict';
const fs=require('node:fs'),path=require('node:path');
const {FEATURE_NAMES,buildFeatures,dayType}=require('./phase3-features.cjs');
const CANDIDATES=Object.freeze([
 {id:'hgb_l7_i80_lr05_r1',kind:'hgb',max_leaf_nodes:7,max_depth:3,max_iter:80,learning_rate:.05,l2_regularization:1},
 {id:'hgb_l7_i150_lr05_r1',kind:'hgb',max_leaf_nodes:7,max_depth:3,max_iter:150,learning_rate:.05,l2_regularization:1},
 {id:'hgb_l15_i80_lr05_r1',kind:'hgb',max_leaf_nodes:15,max_depth:3,max_iter:80,learning_rate:.05,l2_regularization:1},
 {id:'hgb_l15_i150_lr05_r10',kind:'hgb',max_leaf_nodes:15,max_depth:3,max_iter:150,learning_rate:.05,l2_regularization:10},
 {id:'hgb_l7_i80_lr1_r10',kind:'hgb',max_leaf_nodes:7,max_depth:3,max_iter:80,learning_rate:.1,l2_regularization:10},
 {id:'hgb_l15_i150_lr1_r1',kind:'hgb',max_leaf_nodes:15,max_depth:3,max_iter:150,learning_rate:.1,l2_regularization:1}
]);
function predictModel(features,model){
 if(features.length!==model.featureNames.length)throw Error('hgb_feature_dimension_mismatch');
 let raw=model.baselinePrediction;
 for(const tree of model.trees){let at=0;for(;;){const node=tree[at];if(node.isLeaf){raw+=node.value;break;}const value=features[node.featureIndex];at=Number.isNaN(value)?(node.missingGoToLeft?node.left:node.right):value<=node.threshold?node.left:node.right;}}
 const p=raw>=0?1/(1+Math.exp(-raw)):Math.exp(raw)/(1+Math.exp(raw));return Math.max(model.probabilityClip,Math.min(1-model.probabilityClip,p));
}
let cache=null,stamp=null;
function loadModel(file=path.join(__dirname,'phase3-model.json')){const st=fs.statSync(file),key=st.mtimeMs+':'+st.size;if(!cache||key!==stamp){cache=JSON.parse(fs.readFileSync(file,'utf8'));stamp=key;}return cache;}
function estimate({rows,queryDate,context},candidate){
 const built=buildFeatures({rows,queryDate,context});
 if(built.sampleDays<3)return {probability:null,sampleDays:built.sampleDays,reason:'minimum_three_same_day_type_dates'};
 const model=loadModel();
 if(candidate&&candidate.id!==model.selectedCandidate.id)throw Error('frozen_hgb_candidate_mismatch');
 if(queryDate<=model.weightsFitThrough)return {probability:null,sampleDays:built.sampleDays,reason:'frozen_weights_would_include_query_day_or_future'};
 return {probability:predictModel(built.features,model),sampleDays:built.sampleDays,successDays:built.successDays,candidate:model.selectedCandidate.id,kind:'hgb',modelVersion:model.modelVersion,weightsFitThrough:model.weightsFitThrough,featureNames:FEATURE_NAMES,causalFeatureDates:built.pastDates,clip:model.probabilityClip};
}
module.exports={CANDIDATES,estimate,dayType,predictModel,loadModel,buildFeatures,FEATURE_NAMES};
