const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validate}=require('./validate_lane_release.cjs');
function publish(stage,dest,now=Date.now()){
 const report=validate(stage,now),src=path.join(stage,'osm'),out=path.join(dest,'osm');
 fs.mkdirSync(out,{recursive:true});
 const lock=path.join(out,'.publish-lock');fs.mkdirSync(lock);
 const temp=path.join(out,'.staging-'+crypto.randomUUID()),target=path.join(out,report.version),manifest=path.join(out,'manifest.json');
 try{
  if(fs.existsSync(target))throw Error('Version already exists');
  if(fs.existsSync(manifest)){
   const old=JSON.parse(fs.readFileSync(manifest,'utf8'));
   if(Date.parse(old.dataAt)>Date.parse(report.dataAt))throw Error('Older source data');
  }
  fs.mkdirSync(temp);
  const checkRoot=path.join(temp,'check'),checkOsm=path.join(checkRoot,'osm');
  fs.mkdirSync(checkOsm,{recursive:true});
  fs.cpSync(path.join(src,report.version),path.join(checkOsm,report.version),{recursive:true,errorOnExist:true,force:false});
  fs.copyFileSync(path.join(src,'manifest.json'),path.join(checkOsm,'manifest.json'));
  const copied=validate(checkRoot,now);
  if(JSON.stringify(copied)!==JSON.stringify(report))throw Error('Staging changed');
  for(const file of ['manifest.json',...fs.readdirSync(path.join(checkOsm,report.version)).map(x=>path.join(report.version,x))]){
   if(!fs.readFileSync(path.join(src,file)).equals(fs.readFileSync(path.join(checkOsm,file))))throw Error('Copy mismatch');
  }
  fs.renameSync(path.join(checkOsm,report.version),target);
  fs.renameSync(path.join(checkOsm,'manifest.json'),manifest);
  return report;
 }finally{fs.rmSync(temp,{recursive:true,force:true});fs.rmdirSync(lock);}
}
module.exports={publish};
if(require.main===module){try{if(process.argv.length!==4)throw Error('Usage: node tools/publish_lane_local.cjs STAGING_ROOT STATIC_ROOT');console.log(JSON.stringify(publish(process.argv[2],process.argv[3]),null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
