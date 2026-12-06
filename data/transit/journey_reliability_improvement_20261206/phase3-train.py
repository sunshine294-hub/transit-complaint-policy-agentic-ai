"""Causal whole-date HGB comparison. Never reads separate-test outcomes."""
import os
os.environ['OMP_NUM_THREADS']='2'
os.environ['OPENBLAS_NUM_THREADS']='2'
os.environ['MKL_NUM_THREADS']='2'
import json,hashlib,time
from pathlib import Path
from datetime import datetime,timezone
import numpy as np
import sklearn
from sklearn.ensemble import HistGradientBoostingClassifier
from threadpoolctl import threadpool_limits,threadpool_info

OUT=Path(__file__).resolve().parent
def save(name,value):
    (OUT/name).write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
def metrics(records):
    if not records:return {'queryN':0,'dateN':0,'dateMacroBrier':None,'logLoss':None}
    by_date={};by_endpoint={};losses=[];logs=[];positive=[];negative=[]
    for r in records:
        p=float(r['p']); y=int(r['y']);b=(p-y)**2;c=min(1-1e-6,max(1e-6,p));l=-(y*np.log(c)+(1-y)*np.log(1-c))
        by_date.setdefault(r['date'],[]).append(b);by_endpoint.setdefault(r['endpoint'],[]).append(b)
        losses.append(b);logs.append(float(l));(positive if y else negative).append(b)
    return {'queryN':len(records),'dateN':len(by_date),'dateMacroBrier':float(np.mean([np.mean(a) for a in by_date.values()])),'microBrier':float(np.mean(losses)),'logLoss':float(np.mean(logs)),
            'positiveN':len(positive),'negativeN':len(negative),'positiveBrier':float(np.mean(positive)) if positive else None,'negativeBrier':float(np.mean(negative)) if negative else None,
            'balancedBrier':float((np.mean(positive)+np.mean(negative))/2) if positive and negative else None,
            'dates':{k:{'queryN':len(v),'brier':float(np.mean(v))} for k,v in by_date.items()},'endpoints':{k:{'queryN':len(v),'brier':float(np.mean(v))} for k,v in by_endpoint.items()}}
def make_model(candidate,learner):
    args={k:candidate[k] for k in ['max_leaf_nodes','max_depth','max_iter','learning_rate','l2_regularization']}
    return HistGradientBoostingClassifier(**args,early_stopping=False,random_state=learner['random_state'],min_samples_leaf=learner['min_samples_leaf'],max_bins=learner['max_bins'])
def weights(indices,examples):
    counts={}
    for i in indices:counts[examples[i]['date']]=counts.get(examples[i]['date'],0)+1
    return np.asarray([len(indices)/(len(counts)*counts[examples[i]['date']]) for i in indices],dtype=np.float64)
def main():
    start=time.time();lock=json.loads((OUT/'phase3-lock.json').read_text(encoding='utf-8'));design=lock['design'];data_raw=(OUT/'phase3-dataset.json').read_bytes();data=json.loads(data_raw)
    examples=data['examples'];assert all(r['date']<=design['trainingMaxDate'] for r in examples)
    for r in examples:assert all(d<r['date'] for d in r['historyDates'])
    X=np.asarray([r['x'] for r in examples],dtype=np.float64);y=np.asarray([r['y'] for r in examples],dtype=np.int32)
    eval_dates=sorted({r['date'] for r in examples if r['evaluationEligible']});clip=design['learner']['probabilityClip'];ranking=[];fold_predictions={}
    baseline_records=[{**r,'p':r['beta1']} for r in examples if r['evaluationEligible']]
    baseline=metrics(baseline_records);assert baseline['queryN']==5268
    with threadpool_limits(limits=2):
        for candidate in design['candidates']:
            records=[];folds=[]
            for date in eval_dates:
                train=np.asarray([i for i,r in enumerate(examples) if r['date']<date],dtype=np.int32);test=np.asarray([i for i,r in enumerate(examples) if r['date']==date and r['evaluationEligible']],dtype=np.int32)
                assert len(train)>0 and len(test)>0 and len(np.unique(y[train]))==2
                model=make_model(candidate,design['learner']);model.fit(X[train],y[train],sample_weight=weights(train,examples))
                p=np.clip(model.predict_proba(X[test])[:,1],clip,1-clip)
                assert all(examples[i]['date']<date for i in train)
                records.extend({'date':examples[int(i)]['date'],'endpoint':examples[int(i)]['endpoint'],'clockMinutes':examples[int(i)]['clockMinutes'],'budgetMinutes':examples[int(i)]['budgetMinutes'],'maxWaitMinutes':examples[int(i)]['maxWaitMinutes'],'y':int(y[i]),'p':float(prob),'trainingLastDate':max(examples[int(j)]['date'] for j in train)} for i,prob in zip(test,p))
                folds.append({'date':date,'trainingExamples':len(train),'testExamples':len(test),'trainingLastDate':max(examples[int(i)]['date'] for i in train)})
            m=metrics(records);safe=all(m['endpoints'][key]['brier']<=baseline['endpoints'][key]['brier']+.02 for key in baseline['endpoints']);ratio=m['logLoss']/baseline['logLoss']
            result={'id':candidate['id'],**m,'relativeImprovement':(baseline['dateMacroBrier']-m['dateMacroBrier'])/baseline['dateMacroBrier'],'logLossRatio':ratio,'endpointSafe':safe,'logLossSafe':ratio<=1.10,'folds':folds}
            ranking.append(result);fold_predictions[candidate['id']]=records
            print(json.dumps({'candidate':candidate['id'],'brier':m['dateMacroBrier'],'improvement':result['relativeImprovement'],'logLossRatio':ratio,'endpointSafe':safe}),flush=True)
        ranking.sort(key=lambda r:r['dateMacroBrier']);best=next((r for r in ranking if r['endpointSafe'] and r['logLossSafe']),ranking[0]);candidate=next(c for c in design['candidates'] if c['id']==best['id'])
        all_indices=np.arange(len(examples),dtype=np.int32);final=make_model(candidate,design['learner']);final.fit(X,y,sample_weight=weights(all_indices,examples))
        trees=[]
        for iteration in final._predictors:
            assert len(iteration)==1
            converted=[]
            for n in iteration[0].nodes:
                assert not bool(n['is_categorical'])
                converted.append({'value':float(n['value']),'featureIndex':int(n['feature_idx']),'threshold':float(n['num_threshold']),'missingGoToLeft':bool(n['missing_go_to_left']),'left':int(n['left']),'right':int(n['right']),'isLeaf':bool(n['is_leaf'])})
            trees.append(converted)
        exported={'modelVersion':'observed-causal-hgb-phase3-v4','kind':'hgb','sklearnVersion':sklearn.__version__,'selectedCandidate':candidate,'weightsFitThrough':design['trainingMaxDate'],'featureNames':data['featureNames'],'baselinePrediction':float(final._baseline_prediction[0,0]),'trees':trees,'probabilityClip':clip,'leafValueInterpretation':'Exported sklearn predictor leaf values, already scaled by learning rate; Node must not multiply again.','trainingExamples':len(examples),'trainingDateN':len({r['date'] for r in examples}),'earlyStopping':False,'randomState':design['learner']['random_state'],'threadPools':threadpool_info()}
        save('phase3-model.json',exported)
        parity_indices=np.unique(np.linspace(0,len(examples)-1,1000,dtype=int));assert len(parity_indices)==1000
        parity=[{'x':X[i].tolist(),'expected':float(p),'date':examples[int(i)]['date'],'endpoint':examples[int(i)]['endpoint']} for i,p in zip(parity_indices,np.clip(final.predict_proba(X[parity_indices])[:,1],clip,1-clip))]
        save('phase3-parity-inputs.json',{'rows':parity,'expectedSource':'sklearn predict_proba of fitted final weights, clipped identically','tolerance':1e-8})
    report={'generatedAt':datetime.now(timezone.utc).isoformat(),'scope':design['scope'],'phase':3,'datasetSha256':hashlib.sha256(data_raw).hexdigest(),'trainingExamples':len(examples),'coverage':{'evaluableQueries':baseline['queryN'],'evaluationDateN':baseline['dateN']},'baseline':baseline,'constantHalfBrier':.25,'ranking':ranking,'selection':{'candidate':candidate,'relativeImprovement':best['relativeImprovement'],'logLossRatio':best['logLossRatio'],'endpointSafe':best['endpointSafe'],'recommended':best['relativeImprovement']>=.10 and best['dateMacroBrier']<.25 and best['endpointSafe'] and best['logLossSafe'],'separateNewTargetTestNotRead':True},'selectedFoldPredictions':fold_predictions[candidate['id']],'elapsedSeconds':time.time()-start,'limitations':['Development example labels and all causal histories stop at November 26.','Same-date grid examples are correlated; primary scoring weights dates equally.','Final frozen weights are not used to claim retrospective cross-validation accuracy; fold-specific earlier-date weights were used for development scores.','New target endpoint outcomes are not used in training or candidate selection.']}
    save('phase3-development-report.json',report)
    print(json.dumps({'status':'PASS','selected':candidate['id'],'oldBrier':baseline['dateMacroBrier'],'selectedBrier':best['dateMacroBrier'],'relativeImprovement':best['relativeImprovement'],'recommended':report['selection']['recommended'],'examples':len(examples),'elapsedSeconds':report['elapsedSeconds']}),flush=True)
if __name__=='__main__':main()
