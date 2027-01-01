'use strict';
/* Side-back test: game screen se back = lobby, lobby se back = bahar.
   Asli index.html ke hisse check karta hai. */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
let pass = 0;
function ok(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); pass++; console.log('✅', msg); }

ok(html.includes("history.pushState({screen:'game',mode:m},'', '#game')"),
  'game khulte hi history state push hota hai (#game)');
ok(html.includes("window.addEventListener('popstate'"),
  'popstate par lobby dikhta hai');
ok(html.includes('window.__rtfHandleBack=function()'),
  'APK ke liye __rtfHandleBack maujood hai');
ok(html.includes("if($('gameWrap').classList.contains('hidden')&&$('poolWrap').classList.contains('hidden')&&$('metroWrap').classList.contains('hidden'))return false;"),
  'lobby par back = false (app band ho sakta hai)');
ok(html.includes('__poolBackToLobby'), 'pool screen se back = lobby');
ok(html.includes('__metroBackToLobby'), 'metro screen se back = lobby');
const fn = html.slice(html.indexOf('window.__rtfHandleBack'));
ok(fn.indexOf('backToLobby();') !== -1 && fn.indexOf('return true;') !== -1,
  'game par back = lobby + true (app band nahi hoga)');
ok(html.includes('matchOverlay') && html.includes('if(mmOpen)mmCancel();'),
  'matchmaking page par back = cancel + lobby');
ok(html.includes("window.__metroBackToLobby();\n    try { history.replaceState"),
  'metro back button seedha lobby (history par nirbhar nahi)');
ok(html.includes("location.replace('metro.html')"),
  'metro iframe history entry nahi banata');
console.log('back-test: ' + pass + ' pass');
