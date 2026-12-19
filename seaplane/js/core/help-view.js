'use strict';
/* js/core/help-view.js: draws the menu's Help tab (#help) from js/core/help-model.js: one collapsible <details> per
   section, its items as a definition list, the keyboard's keys as a table of key caps. DOM only, built with
   textContent (no HTML strings). menu.js calls renderHelp() when the menu opens and when the Controls setting changes;
   a section the player opened or closed stays so through a redraw. */

// One line of text with its key caps (<kbd>) and on-screen labels (<b class="hs-ui">), from helpRuns().
function helpLine(tag,line){
  const node=document.createElement(tag);
  for(const run of helpRuns(line)){
    if(run.kind==='text'){node.append(run.text);continue;}
    const part=document.createElement(run.kind==='key'?'kbd':'b');
    if(run.kind==='button')part.className='hs-ui';
    part.textContent=run.text;node.append(part);
  }
  return node;
}

function helpItems(items){
  const list=document.createElement('dl');list.className='hs-list';
  for(const item of items){
    const row=document.createElement('div');row.className='hs-row';
    row.append(helpLine('dt',item.term),helpLine('dd',item.text));list.append(row);
  }
  return list;
}

function helpKeys(rows){
  const table=document.createElement('div');table.className='hs-keys';table.setAttribute('role','list');
  for(const row of rows){
    const line=document.createElement('div');line.className='hs-key';line.setAttribute('role','listitem');
    const caps=document.createElement('span');caps.className='hs-caps';
    for(const key of row.keys){const cap=document.createElement('kbd');cap.textContent=key;caps.append(cap);}
    const text=document.createElement('span');text.className='hs-does';text.textContent=row.text;
    line.append(caps,text);table.append(line);
  }
  return table;
}

function helpSection(section,open){
  const box=document.createElement('details');box.className='hs';box.dataset.section=section.id;box.open=open;
  const head=document.createElement('summary');head.textContent=section.title;box.append(head);
  if(section.keys)box.append(helpKeys(section.keys));
  if(section.items.length)box.append(helpItems(section.items));
  return box;
}

/** Draws `sections` into `box`, keeping each section open or closed as the player left it. */
function drawHelp(box,sections){
  const was={};
  for(const d of box.querySelectorAll('details.hs'))was[d.dataset.section]=d.open;
  box.replaceChildren(...sections.map(s=>helpSection(s,s.id in was?was[s.id]:s.open)));
}

function renderHelp(){drawHelp($('help'),helpSections(settings.control));}
