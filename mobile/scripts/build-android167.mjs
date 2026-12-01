import { androidFirebaseProject } from './android-firebase-config.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {installDeferredOwnerSignup,installStaffInvitation,installSignupRoleConfirmation,recordConfirmedSocialRole} from './android-deferred-html.mjs';

const mobile = fileURLToPath(new URL('..',import.meta.url));
const environment = process.argv[2];
if (!['staging','production'].includes(environment)) throw Error('Specify staging or production');
const qa = environment === 'staging';
const out = resolve(mobile,'www');
const cfg = JSON.parse(readFileSync(resolve(mobile,'../config/environments.json'),'utf8'))[environment];
execFileSync(process.execPath,['scripts/build-release164.mjs','android','production','1.66'],{
  cwd:mobile,stdio:'inherit',env:{...process.env,MANEE_ANDROID_QA_LAYOUT:qa?'staging':''}
});
const info = JSON.parse(readFileSync(resolve(out,'build-info.json'),'utf8'));
let html = installStaffInvitation(installDeferredOwnerSignup(readFileSync(resolve(out,'index.html'),'utf8')));
html = installSignupRoleConfirmation(html);
if (qa) {
  const pushProject=androidFirebaseProject(resolve(mobile,'android/app/google-services.json'),'staging');
  const origin = 'https://staging-services-disabled.invalid';
  html = html.replaceAll(info.servicesOrigin+'/.netlify/functions/',origin+'/.netlify/functions/');
  if (html.includes(info.servicesOrigin+'/.netlify/functions/') || html.includes('https://' + info.projectRef + '.supabase.co')) throw Error('Production endpoint in QA assets');
  await build({entryPoints:[resolve(mobile,'src/native-android-launch.js')],bundle:true,format:'iife',target:'chrome100',minify:true,
    define:{ANDROID_PRODUCTION:'false',ANDROID_PAID_BILLING:'false',ANDROID_FIREBASE_PROJECT:JSON.stringify(pushProject),
      NATIVE_SERVICES_ORIGIN:JSON.stringify(origin),NATIVE_PUBLIC_ORIGIN:JSON.stringify(info.servicesOrigin)},outfile:resolve(out,'native.js')});
  Object.assign(info,{servicesOrigin:origin,androidPushProjectId:pushProject,pushEnabled:!!pushProject,releasePurpose:'staging'});
}
writeFileSync(resolve(out,'index.html'),html);
appendFileSync(resolve(out,'android-ui.css'),'\n'+readFileSync(resolve(mobile,'src/android-entry-dialog.css'),'utf8'));
appendFileSync(resolve(out,'android-ui.css'),'\n'+readFileSync(resolve(mobile,'src/android-staff-invite.css'),'utf8'));
appendFileSync(resolve(out,'android-ui.css'),'\n'+readFileSync(resolve(mobile,'src/signup-role.css'),'utf8'));
const social = resolve(out,'social-auth.js');
writeFileSync(social,recordConfirmedSocialRole(readFileSync(social,'utf8')));
writeFileSync(resolve(out,'app-config.js'),'window.MANEE_CONFIG = Object.freeze('+JSON.stringify({...cfg,socialProviders:{naver:true},androidDeferredTrial:true})+');\n');
writeFileSync(resolve(out,'build-info.json'),JSON.stringify({...info,environment,projectRef:cfg.projectRef,
  versionName:'1.67',releaseVersion:'1.67',versionCode:68,signupCheckoutEnabled:false,androidDeferredTrial:true},null,2)+'\n');
console.log('Prepared Android 1.67 '+environment+' assets.');
