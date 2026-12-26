import {loadDeployment,checkHostedRelease,checkDatabaseReady} from '../server/deployment.mjs';
try{
 const settings=loadDeployment(process.env,{hosted:true});
 checkHostedRelease(process.env,settings);
 await checkDatabaseReady(process.env,settings);
 console.log('Hosted configuration and existing database schema readiness: PASS.');
}catch(e){console.error('Preflight failed:',e.message);process.exitCode=1}
