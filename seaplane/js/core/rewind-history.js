'use strict';
/* js/core/rewind-history.js: the flight history behind "Rewind 30 s" as a ring of preallocated slots.
   Pure: no DOM, no BABYLON, no sim. What a slot holds is up to the caller (makeSlot); the history only
   keeps the slots in time order, reuses the oldest when full and finds the one to go back to.
   Allocation-free after creation. */

/**
 * createRewindHistory(capacity, makeSlot) -> history
 *   push(timeS) -> slot      the slot for a new entry at timeS (the oldest is reused when full): fill it
 *   size()                   entries held
 *   clear()                  forget everything
 *   timeAt(i), slotAt(i)     entry i, 0 = oldest, size() - 1 = newest
 *   indexAtOrBefore(timeS)   the newest entry not later than timeS; the oldest when all are later; -1 when empty
 *   dropAfter(i)             forget the entries newer than entry i (going back in time makes them a future
 *                            that will not happen)
 * Times must not decrease from one push to the next; clear() when the clock is set back.
 */
function createRewindHistory(capacity,makeSlot){
  const slots=[];
  for(let i=0;i<capacity;i++)slots.push(makeSlot());
  const times=new Float64Array(capacity);
  let first=0; // ring position of the oldest entry
  let count=0;

  function ringIndex(i){
    return (first+i)%capacity;
  }

  function push(timeS){
    if(count===capacity){
      first=(first+1)%capacity;
      count--;
    }
    const at=ringIndex(count);
    count++;
    times[at]=timeS;
    return slots[at];
  }

  function size(){
    return count;
  }

  function clear(){
    first=0;
    count=0;
  }

  function timeAt(i){
    return times[ringIndex(i)];
  }

  function slotAt(i){
    return slots[ringIndex(i)];
  }

  function indexAtOrBefore(timeS){
    if(count===0)return -1;
    for(let i=count-1;i>0;i--){
      if(timeAt(i)<=timeS)return i;
    }
    return 0;
  }

  function dropAfter(i){
    count=Math.min(count,Math.max(0,i+1));
  }

  return {push,size,clear,timeAt,slotAt,indexAtOrBefore,dropAfter};
}
