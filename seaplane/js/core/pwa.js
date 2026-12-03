'use strict';
/* js/core/pwa.js: Installable app: service worker registration and the Install button. */
/* Installable app: service worker for offline play + an Install button when Chrome offers it */
(function(){
  if('serviceWorker' in navigator && location.protocol!=='file:'){
    addEventListener('load',()=>{navigator.serviceWorker.register('sw.js').catch(e=>console.warn('Service worker not registered:',e));});
  }
  let deferred=null;
  const row=document.getElementById('b-go').parentNode;
  const btn=document.createElement('button');btn.className='btn';btn.id='b-install';btn.textContent='Install app';btn.hidden=true;row.appendChild(btn);
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;btn.hidden=false;});
  btn.addEventListener('click',async()=>{if(!deferred)return;btn.hidden=true;deferred.prompt();try{await deferred.userChoice;}catch(e){}deferred=null;});
  addEventListener('appinstalled',()=>{btn.hidden=true;deferred=null;});
  if(matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches)btn.hidden=true;
})();
