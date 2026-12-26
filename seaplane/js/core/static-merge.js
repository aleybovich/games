'use strict';
/* js/core/static-merge.js: Many small meshes that never move against each other, drawn as one mesh per material.

   Every mesh is a draw call, and one more in each shadow map that it casts into (four with the High graphics'
   cascades). A model built from many small parts (the aircraft's engine cylinders, struts, cleats, gauges) is drawn
   the same with those parts merged: one shape per material, in the model's own space, so that the model still
   moves, turns and scales as one. mergeStaticMeshes does this once, after the model is built and before it is drawn.

   Left as they are: the nodes named in `keep` and everything under them (parts that move, hide, change colour or are
   found by reference: a propeller, a control surface, a light that blinks), see-through meshes (they are sorted one by
   one), thin instances, billboards, meshes with children and meshes with points of a kind of their own (a cut-out). */

// The draw settings a merged mesh must share: material, shadows, order, layers.
function staticMergeKey(mesh){
  return [mesh.material.uniqueId,castsShadow(mesh),mesh.receiveShadows,mesh.alphaIndex,mesh.layerMask,mesh.isEnabled(false),mesh.isVisible].join('|');
}
const MERGED_KINDS=['position','normal','uv','color'];
function canMergeMesh(mesh){
  if(!(mesh instanceof BABYLON.Mesh)||mesh.hasThinInstances||mesh.getChildren().length||mesh.billboardMode)return false;
  const m=mesh.material;
  if(!m||!mesh.geometry||m.needAlphaBlending()||mesh.subMeshes.length>1)return false;
  return mesh.getVerticesDataKinds().every(kind=>MERGED_KINDS.includes(kind));
}
// The meshes under root that may be merged, by merge key. Kept nodes are not entered.
function collectStaticMeshes(root,keep){
  const byKey=new Map();
  const visit=node=>{
    for(const child of node.getChildren()){
      if(keep.has(child))continue;
      if(canMergeMesh(child)){
        const key=staticMergeKey(child);
        if(!byKey.has(key))byKey.set(key,[]);
        byKey.get(key).push(child);
      } else visit(child);
    }
  };
  visit(root);
  return byKey;
}
// Where a node stands in the space of root, whatever root's own place is.
function matrixWithin(node,root){
  const out=BABYLON.Matrix.Identity(),own=new BABYLON.Matrix();
  for(let n=node;n&&n!==root;n=n.parent){
    BABYLON.Matrix.ComposeToRef(n.scaling,n.rotationQuaternion||BABYLON.Quaternion.FromEulerVector(n.rotation),n.position,own);
    out.multiplyToRef(own,out);
  }
  return out;
}
// The shape of a mesh, as Shape's methods want it (a copy).
function shapeOf(mesh){return Shape.from(BABYLON.VertexData.ExtractFromMesh(mesh,true,true));}
// One mesh in place of the list: each shape copied into root's space, then merged. Returns the merged mesh.
function mergeMeshList(root,list){
  const first=list[0],shape=Shape.merge(list.map(mesh=>shapeOf(mesh).apply(matrixWithin(mesh,root))));
  const merged=addMesh(shape,first.material,root,{name:'merged',cast:castsShadow(first),receive:first.receiveShadows,order:first.alphaIndex});
  merged.layerMask=first.layerMask;merged.isVisible=first.isVisible;merged.setEnabled(first.isEnabled(false));
  for(const mesh of list)removeNode(mesh);
  return merged;
}
// Groups left with nothing to draw under them.
function pruneEmptyGroups(node,keep){
  for(const child of node.getChildren()){
    if(keep.has(child))continue;
    pruneEmptyGroups(child,keep);
    if(!(child instanceof BABYLON.AbstractMesh)&&!child.getChildren().length)removeNode(child);
  }
}
/* Merges the meshes under root that are fixed to it, one mesh per material and draw settings; the nodes in keep (and
   all under them) stay as they are. Returns { before, after }: the meshes that were merged and the meshes that took
   their place. */
function mergeStaticMeshes(root,keep){
  const keepSet=new Set(keep);
  let before=0,after=0;
  for(const list of collectStaticMeshes(root,keepSet).values()){
    if(list.length<2)continue;
    mergeMeshList(root,list);
    before+=list.length;after++;
  }
  pruneEmptyGroups(root,keepSet);
  return {before,after};
}
