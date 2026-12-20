'use strict';
/* js/core/audio.js: Engine, wind, water and stall-horn sound. The engine's sound is by aircraft type (the airframe's
   `sound`, js/api/airframes.js): the Beaver's radial, or the twin turboprop (its recipe: js/api/engine-sound.js). */
/* ------------------------------- audio -------------------------------- */
const sfx=(()=>{let ac=null,master,eng,eng2,engF,engG,wind,windF,windG,wat,watG,horn,hornG,noiseBuf,motor=null,motorG=null,motorF=null,twin=null;
  function init(){if(ac)return;try{ac=new (window.AudioContext||window.webkitAudioContext)();}catch(e){return;}
    master=ac.createGain();master.gain.value=settings.sound?0.7:0;master.connect(ac.destination);
    noiseBuf=ac.createBuffer(1,ac.sampleRate*2,ac.sampleRate);const d=noiseBuf.getChannelData(0);let b=0;for(let i=0;i<d.length;i++){const w=Math.random()*2-1;b=0.97*b+0.03*w;d[i]=w*0.5+b*2;}
    eng=ac.createOscillator();eng.type='sawtooth';eng2=ac.createOscillator();eng2.type='square';
    engF=ac.createBiquadFilter();engF.type='lowpass';engF.frequency.value=500;engF.Q.value=2;engG=ac.createGain();engG.gain.value=0;
    const g2=ac.createGain();g2.gain.value=0.35;eng.connect(engF);eng2.connect(g2);g2.connect(engF);engF.connect(engG);engG.connect(master);
    const ns=ac.createBufferSource();ns.buffer=noiseBuf;ns.loop=true;
    windF=ac.createBiquadFilter();windF.type='bandpass';windF.frequency.value=700;windF.Q.value=0.6;windG=ac.createGain();windG.gain.value=0;
    ns.connect(windF);windF.connect(windG);windG.connect(master);
    const ns2=ac.createBufferSource();ns2.buffer=noiseBuf;ns2.loop=true;ns2.playbackRate.value=0.7;
    const wf=ac.createBiquadFilter();wf.type='highpass';wf.frequency.value=900;watG=ac.createGain();watG.gain.value=0;ns2.connect(wf);wf.connect(watG);watG.connect(master);
    horn=ac.createOscillator();horn.type='square';horn.frequency.value=430;hornG=ac.createGain();hornG.gain.value=0;const hf=ac.createBiquadFilter();hf.type='lowpass';hf.frequency.value=1500;horn.connect(hf);hf.connect(hornG);hornG.connect(master);
    eng.start();eng2.start();ns.start();ns2.start();horn.start();}
  // A rough engine (sim.aircraft.engine.roughness 0..1, sound and picture only): the note hunts and misses beats.
  function roughNote(t){const rough=SIM.aircraft.engine.roughness||0;if(!rough)return 1;
    return 1+rough*(0.07*Math.sin(t*23)+0.05*Math.sin(t*9.1+1)-0.09*Math.max(0,Math.sin(t*3.7)-0.7));}
  // The twin turboprop's voices, made when first heard: a hum per engine through one lowpass, two turbines' whine,
  // and a band of the noise as their hiss.
  function buildTwin(){
    const osc=(type,to)=>{const o=ac.createOscillator();o.type=type;o.connect(to);o.start();return o;};
    const gain=()=>{const g=ac.createGain();g.gain.value=0;g.connect(master);return g;};
    const humG=gain(),whineG=gain(),hissG=gain();
    const humF=ac.createBiquadFilter();humF.type='lowpass';humF.Q.value=0.8;humF.connect(humG);
    const hissF=ac.createBiquadFilter();hissF.type='bandpass';hissF.Q.value=1.1;hissF.connect(hissG);
    const ns=ac.createBufferSource();ns.buffer=noiseBuf;ns.loop=true;ns.playbackRate.value=1.3;ns.connect(hissF);ns.start();
    return {hum:osc('sawtooth',humF),hum2:osc('sawtooth',humF),humF,humG,whine:osc('sine',whineG),whine2:osc('sine',whineG),whineG,hissF,hissG};
  }
  function quietTwin(t){if(!twin)return;twin.humG.gain.setTargetAtTime(0,t,0.1);twin.whineG.gain.setTargetAtTime(0,t,0.1);twin.hissG.gain.setTargetAtTime(0,t,0.1);}
  function updateTwin(t,r){
    if(!twin)twin=buildTwin();
    const s=window.SeaplaneApi.twinTurbineSound(r,{note:roughNote(t),silent:st.crashed,away:mode!=='fly'});
    twin.hum.frequency.setTargetAtTime(s.humHz,t,0.08);twin.hum2.frequency.setTargetAtTime(s.hum2Hz,t,0.08);
    twin.humF.frequency.setTargetAtTime(s.lowpassHz,t,0.1);twin.humG.gain.setTargetAtTime(s.humGain,t,0.12);
    twin.whine.frequency.setTargetAtTime(s.whineHz,t,0.25);twin.whine2.frequency.setTargetAtTime(s.whine2Hz,t,0.25);
    twin.whineG.gain.setTargetAtTime(s.whineGain,t,0.2);
    twin.hissF.frequency.setTargetAtTime(s.hissHz,t,0.2);twin.hissG.gain.setTargetAtTime(s.hissGain,t,0.15);
  }
  const twinEngined=()=>SIM.aircraft.shape().sound==='twinTurbine';
  // The engine speed heard: the propeller's, wound down on the sound's own clock once the engine stops, so that a
  // stopped engine goes quiet while the flight is paused too (behind the menu or a board the propeller's speed stands
  // still: js/api/engine-sound.js). A reset or a rewind puts a new propeller speed in place: the wind-down starts again.
  let windDown=null;
  function engineRpm(t){const A=window.SeaplaneApi;
    windDown=A.engineWindDown(windDown,A.aircraftThrustScale(SIM.aircraft)>0,st.rpm,t);return A.heardRpm(st.rpm,windDown,t);}
  SIM.on('reset',()=>{windDown=null;});SIM.on('rewind',()=>{windDown=null;});
  function update(){if(!ac)return;const t=ac.currentTime;const r=engineRpm(t);
    if(twinEngined()){engG.gain.setTargetAtTime(0,t,0.1);updateTwin(t,r);updateAir(t);return;}
    quietTwin(t);
    const f=(34+r*118)*roughNote(t);eng.frequency.setTargetAtTime(f,t,0.05);eng2.frequency.setTargetAtTime(f*0.5,t,0.05);
    engF.frequency.setTargetAtTime(260+r*1500,t,0.08);
    const turning=Math.min(1,r/0.12); // below idle rpm the engine is stopped or winding down: fade it out
    engG.gain.setTargetAtTime(st.crashed?0:(0.05+r*0.17)*turning*(mode==='fly'?1:0.35),t,0.1);
    updateAir(t);}
  // Wind, water and the stall horn: the same for every type.
  function updateAir(t){
    const v=st.ias;windG.gain.setTargetAtTime(Math.min(0.5,(v/70)**2*0.45),t,0.2);windF.frequency.setTargetAtTime(400+v*14,t,0.2);
    const gs=Math.hypot(st.vel.x,st.vel.z);watG.gain.setTargetAtTime(st.onWater&&!st.crashed?Math.min(0.35,gs/30*0.35):0,t,0.08);
    hornG.gain.setTargetAtTime(st.stall&&!st.onWater&&!st.crashed&&mode==='fly'?0.06:0,t,0.03);}
  function splash(s){if(!ac)return;const src=ac.createBufferSource();src.buffer=noiseBuf;const g=ac.createGain();const f=ac.createBiquadFilter();f.type='lowpass';f.frequency.value=1800;
    g.gain.setValueAtTime(0.5*s,ac.currentTime);g.gain.exponentialRampToValueAtTime(0.001,ac.currentTime+1.2);src.connect(f);f.connect(g);g.connect(master);src.start();src.stop(ac.currentTime+1.3);}
  // Another engine near by (sim.ui.motorSound): an outboard, level 0..1 and pitch 0..1. Made when first heard.
  function motorSound(level,pitch){if(!ac)return;const t=ac.currentTime;
    if(!motor){if(!(level>0))return;motor=ac.createOscillator();motor.type='sawtooth';motorF=ac.createBiquadFilter();motorF.type='lowpass';motorF.Q.value=3;
      motorG=ac.createGain();motorG.gain.value=0;motor.connect(motorF);motorF.connect(motorG);motorG.connect(master);motor.start();}
    const p=Math.max(0,Math.min(1,pitch||0));motor.frequency.setTargetAtTime(62+p*70,t,0.15);motorF.frequency.setTargetAtTime(500+p*900,t,0.15);
    motorG.gain.setTargetAtTime(Math.max(0,Math.min(1,level||0))*0.11,t,0.2);}
  function setOn(on){if(master)master.gain.setTargetAtTime(on?0.7:0,ac.currentTime,0.05);}
  function resume(){if(ac&&ac.state==='suspended')ac.resume();}
  // One short tone: an oscillator through a gain that rises in a few ms and dies away (and an optional lowpass).
  function tone(type,hz,startS,lengthS,peak,lowpassHz){
    const t0=ac.currentTime+startS;
    const osc=ac.createOscillator();osc.type=type;osc.frequency.value=hz;
    const g=ac.createGain();g.gain.setValueAtTime(0.0001,t0);g.gain.exponentialRampToValueAtTime(peak,t0+0.012);
    g.gain.exponentialRampToValueAtTime(0.0001,t0+lengthS);
    let out=osc;
    if(lowpassHz){const f=ac.createBiquadFilter();f.type='lowpass';f.frequency.value=lowpassHz;osc.connect(f);out=f;}
    out.connect(g);g.connect(master);osc.start(t0);osc.stop(t0+lengthS+0.05);
  }
  // A cue for sim.ui.flash: 'ok' a bright two-note chime (a rising fifth), 'miss' a short low buzz.
  // Played through the master gain, so it follows the Sound setting; nothing at all while Sound is Off.
  function cue(kind){
    if(!ac||!settings.sound)return;
    if(kind==='miss'){tone('sawtooth',98,0,0.3,0.14,520);tone('square',104,0,0.3,0.06,520);return;}
    tone('sine',880,0,0.32,0.16);tone('sine',1320,0.09,0.42,0.13);tone('sine',2640,0.09,0.2,0.025);
  }
  // The engine voices' loudness now, on the sound's clock: { radial, hum, whine, hiss } (the twin's null until it is
  // first heard), or null before the sound starts. Read by the tests (engine-switch).
  function engineLevels(){if(!ac)return null;const v=g=>twin?twin[g].gain.value:null;
    return {radial:engG.gain.value,hum:v('humG'),whine:v('whineG'),hiss:v('hissG')};}
  return {init,update,splash,setOn,resume,cue,motorSound,engineLevels};})();
SIM.on('ui:flash',e=>{if(e&&e.sound!==false)sfx.cue(e.kind);});
