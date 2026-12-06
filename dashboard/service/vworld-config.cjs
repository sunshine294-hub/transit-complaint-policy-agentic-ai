'use strict';
const fs=require('node:fs'),path=require('node:path');
function loadVworldConfig({root,env=process.env}={}){
 let value=env.VWORLD_API_KEY||'';
 if(!value&&root){try{const text=fs.readFileSync(path.join(root,'.env'),'utf8').replace(/^\uFEFF/,'');const match=text.match(/^\s*(?:export\s+)?VWORLD_API_KEY\s*=\s*(.*?)\s*$/m);if(match){const raw=match[1];if(raw.startsWith('"')||raw.startsWith("'")){const quote=raw[0],end=raw.indexOf(quote,1);value=end>0?raw.slice(1,end):'';}else value=raw.replace(/\s+#.*$/,'').trim();}}catch{}}
 const apiKey=typeof value==='string'&&/^[A-Za-z0-9_-]{8,200}$/.test(value.trim())?value.trim():null;
 return {configured:!!apiKey,apiKey};
}
module.exports={loadVworldConfig};
