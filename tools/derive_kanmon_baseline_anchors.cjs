/* Reuse audited PUBLIC road vertices from prior representative general-BRF test. */
const fs=require('node:fs'),crypto=require('node:crypto'),C=require('../public-brouter-client.js');
const source=fs.readFileSync(process.argv[2]),raw=JSON.parse(source),t=C.trackFromGeoJSON(raw);
C.auditRegionalRoad(raw,t,1);
const dist=(a,b)=>{const r=Math.PI/180,x=Math.sin((a[0]-b[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((a[1]-b[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))};
const samples=[];let m=0,next=3000;const anchors=[{point:t.points[0],along:0}];
for(let i=1;i<t.points.length-1;i++){m+=dist(t.points[i-1],t.points[i]);if(m>=next){anchors.push({point:t.points[i],along:Math.round(m)});next+=3000;}}
m+=dist(t.points.at(-2),t.points.at(-1));anchors.push({point:t.points.at(-1),along:Math.round(m)});
console.log('ANCHOR_REFERENCE='+JSON.stringify({sourceRun:50016069813,sourceArtifact:17097023686,sourceFile:'2.txt',sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),sourceProfile:'bn_125_general',meters:t.meters,anchors,attribution:'© OpenStreetMap contributors; routing evidence from BRouter'}));
