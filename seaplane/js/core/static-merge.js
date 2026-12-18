'use strict';
/* js/core/static-merge.js: Many small meshes that never move against each other, drawn as one mesh per material.

   Every mesh is a draw call, and one more in each shadow map that it casts into (three with the High graphics'
   cascades). A model built from many small parts (the aircraft's engine cylinders, struts, cleats, gauges) is drawn
   the same with those parts merged: one geometry per material, in the model's own space, so that the model still
   moves, turns and scales as one. mergeStaticMeshes does this once, after the model is built and before it is drawn.

   Left as they are: the objects named in `keep` and everything under them (parts that move, hide, change colour or are
   found by reference: a propeller, a control surface, a light that blinks), transparent meshes (they are sorted one by
   one), instanced meshes, meshes with children or a material array, mirrored meshes and geometries with morphs.
   Uses THREE.BufferGeometryUtils.mergeBufferGeometries (three.js examples, loaded from the CDN in index.html). */

// The draw settings a merged mesh must share: material, shadows, order, layers, depth materials.
function staticMergeKey(mesh){
  const g=mesh.geometry,names=Object.keys(g.attributes).sort();
  const attrs=names.map(n=>n+g.attributes[n].itemSize+(g.attributes[n].normalized?'n':'')).join(',');
  return [mesh.material.uuid,mesh.castShadow,mesh.receiveShadow,mesh.renderOrder,mesh.layers.mask,mesh.visible,
    mesh.frustumCulled,mesh.customDepthMaterial?mesh.customDepthMaterial.uuid:'',
    mesh.customDistanceMaterial?mesh.customDistanceMaterial.uuid:'',g.index?'i':'n',attrs].join('|');
}
function canMergeMesh(mesh){
  if(!mesh.isMesh||mesh.isInstancedMesh||mesh.isSkinnedMesh||mesh.children.length)return false;
  const m=mesh.material,g=mesh.geometry;
  if(!m||Array.isArray(m)||m.transparent||!g||!g.isBufferGeometry)return false;
  if(Object.keys(g.morphAttributes).length||g.attributes.position==null)return false; // groups only split a material array
  return mesh.matrixWorld.determinant()>0; // a mirrored part would turn its faces inside out once baked
}
// The meshes under root that may be merged, by merge key. Kept objects are not entered.
function collectStaticMeshes(root,keep){
  const byKey=new Map();
  const visit=object=>{
    for(const child of object.children){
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
// One mesh in place of the list: each geometry copied into root's space, then merged. Returns the merged mesh.
function mergeMeshList(root,list){
  const toRoot=new THREE.Matrix4().copy(root.matrixWorld).invert(),rel=new THREE.Matrix4();
  const parts=list.map(mesh=>mesh.geometry.clone().applyMatrix4(rel.multiplyMatrices(toRoot,mesh.matrixWorld)));
  const geometry=THREE.BufferGeometryUtils.mergeBufferGeometries(parts);
  parts.forEach(g=>g.dispose());
  if(!geometry)return null;
  geometry.computeBoundingSphere();
  const first=list[0],merged=new THREE.Mesh(geometry,first.material);
  merged.name='static-merged';
  for(const k of ['castShadow','receiveShadow','renderOrder','visible','frustumCulled','customDepthMaterial','customDistanceMaterial'])merged[k]=first[k];
  merged.layers.mask=first.layers.mask;
  root.add(merged);
  for(const mesh of list)mesh.parent.remove(mesh);
  return merged;
}
// Groups left with nothing to draw under them.
function pruneEmptyGroups(object,keep){
  for(const child of object.children.slice()){
    if(keep.has(child))continue;
    pruneEmptyGroups(child,keep);
    if(child.type==='Group'&&!child.children.length)object.remove(child);
  }
}
// The geometries of the removed meshes that nothing under root draws any more.
function disposeUnusedGeometries(root,removed){
  const used=new Set();
  root.traverse(o=>{if(o.geometry)used.add(o.geometry);});
  for(const g of removed)if(!used.has(g))g.dispose();
}
/* Merges the meshes under root that are fixed to it, one mesh per material and draw settings; the objects in keep
   (and all under them) stay as they are. Returns { before, after }: the meshes that were merged and the meshes that
   took their place. */
function mergeStaticMeshes(root,keep){
  if(!THREE.BufferGeometryUtils)return {before:0,after:0}; // the add-on did not load: drawn as built, only slower
  const keepSet=new Set(keep);
  root.updateMatrixWorld(true);
  const removed=[];let before=0,after=0;
  for(const list of collectStaticMeshes(root,keepSet).values()){
    if(list.length<2)continue;
    const geometries=list.map(m=>m.geometry);
    if(!mergeMeshList(root,list))continue;
    removed.push(...geometries);before+=list.length;after++;
  }
  pruneEmptyGroups(root,keepSet);
  disposeUnusedGeometries(root,removed);
  return {before,after};
}
