'use strict';
// A single pre-existing estimator, fixed for separate target/date confirmation.
// No fitting, tuning or alternative selection occurs in this module.
const reference=require('./phase2-candidate-model.cjs');
const CANDIDATES=Object.freeze([{id:'beta_0.1_clip_0.025',kind:'beta',alpha:.1,clip:.025}]);
function estimate(args,candidate=CANDIDATES[0]){if(candidate.id!==CANDIDATES[0].id||candidate.alpha!==.1||candidate.clip!==.025)throw Error('confirmation_model_must_match_frozen_phase2');return reference.estimate(args,CANDIDATES[0]);}
module.exports={CANDIDATES,estimate,dayType:reference.dayType};
