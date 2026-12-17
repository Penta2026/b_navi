const F=require('../regional-ferry.js'),P=require('../regional-ferry-port-road.js');
const base=require('../data/ferry_catalogue.json'),extra=require('../data/ferry_national_catalogue.json'),a=require('../data/ferry_port_road_reference.json'),b=require('../data/ferry_national_port_reference.json'),x=require('../data/ferry_port_road_audit.json'),y=require('../data/ferry_national_port_audit.json');
const f=F.extend(base,extra),p=P.catalogue({...b,ports:[...a.ports,...b.ports]},f),r=P.coverage(f,p,{...y,checks:[...x.checks,...y.checks]});
console.log('NATIONAL_COVERAGE='+JSON.stringify(r));
if(process.argv.includes('--require-complete')&&(r.referenceCount!==r.facilityCount||r.readyFacilities!==r.facilityCount||r.readyRoutes!==r.routeCount))process.exitCode=1;
