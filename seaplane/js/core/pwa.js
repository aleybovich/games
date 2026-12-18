'use strict';
/* js/core/pwa.js: Installable app: service worker registration, updates, and the Install button. */
(function(){
  const canWork='serviceWorker' in navigator&&location.protocol!=='file:';

  function registerWorker(){
    addEventListener('load',()=>{
      navigator.serviceWorker.register('sw.js').catch(e=>console.warn('Service worker not registered:',e));
    });
  }

  // A new version of the game took over while this page was open. The page still runs the old
  // files, so load the new ones, unless a flight is under way (the next launch gets them then).
  // Not on a first visit, and not when the games hub's worker served the page: nothing was replaced.
  function reloadWhenUpdated(){
    const sw=navigator.serviceWorker;
    const ownWorkerUrl=new URL('sw.js',location.href).href;
    const servedByOwnWorker=!!sw.controller&&sw.controller.scriptURL===ownWorkerUrl;
    let reloading=false;
    sw.addEventListener('controllerchange',()=>{
      if(!servedByOwnWorker||reloading||running)return;
      reloading=true;
      location.reload();
    });
  }

  // An Install button in the menu when the browser offers installation.
  function offerInstall(){
    let deferred=null;
    const row=document.getElementById('b-go').parentNode;
    const btn=document.createElement('button');btn.className='btn';btn.id='b-install';btn.textContent='Install app';btn.hidden=true;row.appendChild(btn);
    addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;btn.hidden=false;});
    btn.addEventListener('click',async()=>{if(!deferred)return;btn.hidden=true;deferred.prompt();try{await deferred.userChoice;}catch(e){}deferred=null;});
    addEventListener('appinstalled',()=>{btn.hidden=true;deferred=null;});
    if(matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches)btn.hidden=true;
  }

  // The version that runs, at the bottom of the Settings tab: the saved version's hash from the worker that
  // serves this page ('Version 1fc0198b2400'; 'hub' when the games hub's worker serves it), or 'not saved'.
  function showVersion(){
    const line=document.createElement('div');line.className='app-version';line.id='app-version';line.textContent='Version: not saved';
    document.getElementById('pane-settings').appendChild(line);
    if(!canWork)return;
    const sw=navigator.serviceWorker;
    sw.addEventListener('message',e=>{
      const v=e.data&&e.data.version;if(typeof v!=='string')return;
      line.textContent='Version '+v.replace(/^fjord-/,'').replace(/^games-hub-/,'hub ');
    });
    const ask=()=>{if(sw.controller)sw.controller.postMessage('version');};
    ask();sw.addEventListener('controllerchange',ask);
  }

  if(canWork){registerWorker();reloadWhenUpdated();}
  showVersion();
  offerInstall();
})();
