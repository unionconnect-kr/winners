import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
const cfg=readFileSync('www/app-config.js','utf8');
if(!cfg.includes('obpkzecgswnfuyhwvncd') || cfg.includes('bhwuuxcrzxespkjlmqxr'))throw Error('Staging required');
let html=readFileSync('www/index.html','utf8');
function once(anchor,after){if(html.split(anchor).length!==2)throw Error('Missing or ambiguous anchor: '+anchor);html=html.replace(anchor,()=>after);}
once('function renderOwnerHome(){',"window.maneeReadBizinfo=()=>db.rpc('staging_bizinfo_board');\n  function renderOwnerHome(){");
once('html+=renderOwnerWork();',"html+=renderOwnerWork();html+='<manee-notice-card></manee-notice-card>';");
once('</body>','<script src="bizinfo-stage.js"></script></body>');
once('</head>','<link rel="stylesheet" href="bizinfo-stage.css"></head>');
writeFileSync('www/index.html',html);
for(const ext of ['js','css'])copyFileSync('src/bizinfo-stage.'+ext,'www/bizinfo-stage.'+ext);

await import('./prepare-member-notices.mjs');
