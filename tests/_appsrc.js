/* تست‌ها app.js را به‌صورت مجموع چهار فایل می‌خوانند */
const fs=require('fs'),path=require('path'),o=fs.readFileSync;
fs.readFileSync=function(p,...a){return String(p).endsWith(path.join('js','app.js'))?['app','views','actions','boot'].map(n=>o.call(fs,path.join(path.dirname(String(p)),n+'.js'),...a)).join('\n'):o.call(this,p,...a)};
