'use strict';
/* js/core/vec.js: the vectors and quaternions the game calculates with: Vec3 and Quat (ARCHITECTURE 4.4.1).

   Pure, and the same file everywhere the flight model runs: on the page, in the ferries' worker and in node
   (js/features/traffic/flight-core.js reads its text). That is why the flight does not use the graphics library's own
   vectors: a flight worked out in the worker must go, to the last bit, as one on the page does, and the recorded
   flights of tests/fixtures must keep holding whatever draws them. Every method does its operations in one fixed order;
   changing that order changes every trajectory.

   Right-handed axes: +x east, +y up, -z north; a quaternion turns counter-clockwise seen from the tip of its axis.
   Babylon.js nodes take them through placeNode and turnNode (js/core/scene-kit.js). Methods change the object they
   are called on and return it. */
class Vec3{
  constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this;}
  setY(y){this.y=y;return this;}
  copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;}
  clone(){return new Vec3(this.x,this.y,this.z);}
  add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this;}
  sub(v){this.x-=v.x;this.y-=v.y;this.z-=v.z;return this;}
  subVectors(a,b){this.x=a.x-b.x;this.y=a.y-b.y;this.z=a.z-b.z;return this;}
  addScaledVector(v,s){this.x+=v.x*s;this.y+=v.y*s;this.z+=v.z*s;return this;}
  multiplyScalar(s){this.x*=s;this.y*=s;this.z*=s;return this;}
  divideScalar(s){return this.multiplyScalar(1/s);}
  negate(){this.x=-this.x;this.y=-this.y;this.z=-this.z;return this;}
  dot(v){return this.x*v.x+this.y*v.y+this.z*v.z;}
  lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z;}
  length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z);}
  normalize(){return this.divideScalar(this.length()||1);}
  cross(v){return this.crossVectors(this,v);}
  crossVectors(a,b){
    const ax=a.x,ay=a.y,az=a.z,bx=b.x,by=b.y,bz=b.z;
    this.x=ay*bz-az*by;this.y=az*bx-ax*bz;this.z=ax*by-ay*bx;
    return this;
  }
  lerp(v,t){this.x+=(v.x-this.x)*t;this.y+=(v.y-this.y)*t;this.z+=(v.z-this.z)*t;return this;}
  distanceToSquared(v){const dx=this.x-v.x,dy=this.y-v.y,dz=this.z-v.z;return dx*dx+dy*dy+dz*dz;}
  distanceTo(v){return Math.sqrt(this.distanceToSquared(v));}
  applyQuaternion(q){
    const vx=this.x,vy=this.y,vz=this.z,qx=q.x,qy=q.y,qz=q.z,qw=q.w;
    // t: twice the cross product of the quaternion's vector part and the vector
    const tx=2*(qy*vz-qz*vy),ty=2*(qz*vx-qx*vz),tz=2*(qx*vy-qy*vx);
    // the vector, plus w times t, plus the cross product of the vector part and t
    this.x=vx+qw*tx+qy*tz-qz*ty;
    this.y=vy+qw*ty+qz*tx-qx*tz;
    this.z=vz+qw*tz+qx*ty-qy*tx;
    return this;
  }
  toArray(){return [this.x,this.y,this.z];}
  fromArray(a,at=0){this.x=a[at];this.y=a[at+1];this.z=a[at+2];return this;}
}

class Quat{
  constructor(x=0,y=0,z=0,w=1){this.x=x;this.y=y;this.z=z;this.w=w;}
  set(x,y,z,w){this.x=x;this.y=y;this.z=z;this.w=w;return this;}
  copy(q){this.x=q.x;this.y=q.y;this.z=q.z;this.w=q.w;return this;}
  clone(){return new Quat(this.x,this.y,this.z,this.w);}
  identity(){return this.set(0,0,0,1);}
  setFromAxisAngle(axis,angle){ // the axis is a unit vector
    const halfAngle=angle/2,s=Math.sin(halfAngle);
    this.x=axis.x*s;this.y=axis.y*s;this.z=axis.z*s;this.w=Math.cos(halfAngle);
    return this;
  }
  // The turn about x, then y, then z of the axes that turn with the object ("XYZ": the vector meets z first, x last).
  setFromEulerXYZ(x,y,z){
    const c1=Math.cos(x/2),c2=Math.cos(y/2),c3=Math.cos(z/2),s1=Math.sin(x/2),s2=Math.sin(y/2),s3=Math.sin(z/2);
    this.x=s1*c2*c3+c1*s2*s3;
    this.y=c1*s2*c3-s1*c2*s3;
    this.z=c1*c2*s3+s1*s2*c3;
    this.w=c1*c2*c3-s1*s2*s3;
    return this;
  }
  // The shortest turn from unit vector a to unit vector b.
  setFromUnitVectors(a,b){
    let r=a.x*b.x+a.y*b.y+a.z*b.z+1;
    if(r<1e-8){ // opposite: half a turn about any axis square to a
      r=0;
      if(Math.abs(a.x)>Math.abs(a.z)){this.x=-a.y;this.y=a.x;this.z=0;this.w=r;}
      else{this.x=0;this.y=-a.z;this.z=a.y;this.w=r;}
    }else{
      this.x=a.y*b.z-a.z*b.y;this.y=a.z*b.x-a.x*b.z;this.z=a.x*b.y-a.y*b.x;this.w=r;
    }
    return this.normalize();
  }
  // The attitude whose x, y and z axes are the given unit vectors, square to each other.
  setFromAxes(xAxis,yAxis,zAxis){
    const m11=xAxis.x,m12=yAxis.x,m13=zAxis.x,m21=xAxis.y,m22=yAxis.y,m23=zAxis.y,m31=xAxis.z,m32=yAxis.z,m33=zAxis.z;
    const trace=m11+m22+m33;
    if(trace>0){const s=0.5/Math.sqrt(trace+1);return this.set((m32-m23)*s,(m13-m31)*s,(m21-m12)*s,0.25/s);}
    if(m11>m22&&m11>m33){const s=2*Math.sqrt(1+m11-m22-m33);return this.set(0.25*s,(m12+m21)/s,(m13+m31)/s,(m32-m23)/s);}
    if(m22>m33){const s=2*Math.sqrt(1+m22-m11-m33);return this.set((m12+m21)/s,0.25*s,(m23+m32)/s,(m13-m31)/s);}
    const s=2*Math.sqrt(1+m33-m11-m22);return this.set((m13+m31)/s,(m23+m32)/s,0.25*s,(m21-m12)/s);
  }
  invert(){this.x*=-1;this.y*=-1;this.z*=-1;return this;}
  dot(q){return this.x*q.x+this.y*q.y+this.z*q.z+this.w*q.w;}
  multiply(q){return this.multiplyQuaternions(this,q);}
  premultiply(q){return this.multiplyQuaternions(q,this);}
  multiplyQuaternions(a,b){
    const ax=a.x,ay=a.y,az=a.z,aw=a.w,bx=b.x,by=b.y,bz=b.z,bw=b.w;
    this.x=ax*bw+aw*bx+ay*bz-az*by;
    this.y=ay*bw+aw*by+az*bx-ax*bz;
    this.z=az*bw+aw*bz+ax*by-ay*bx;
    this.w=aw*bw-ax*bx-ay*by-az*bz;
    return this;
  }
  length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w);}
  normalize(){
    let l=this.length();
    if(l===0){this.x=0;this.y=0;this.z=0;this.w=1;}
    else{l=1/l;this.x=this.x*l;this.y=this.y*l;this.z=this.z*l;this.w=this.w*l;}
    return this;
  }
  slerp(q,t){
    let x=q.x,y=q.y,z=q.z,w=q.w,dot=this.dot(q);
    if(dot<0){x=-x;y=-y;z=-z;w=-w;dot=-dot;}
    let s=1-t;
    if(dot<0.9995){
      const theta=Math.acos(dot),sin=Math.sin(theta);
      s=Math.sin(s*theta)/sin;t=Math.sin(t*theta)/sin;
      this.x=this.x*s+x*t;this.y=this.y*s+y*t;this.z=this.z*s+z*t;this.w=this.w*s+w*t;
      return this;
    }
    this.x=this.x*s+x*t;this.y=this.y*s+y*t;this.z=this.z*s+z*t;this.w=this.w*s+w*t;
    return this.normalize();
  }
  toArray(){return [this.x,this.y,this.z,this.w];}
  fromArray(a,at=0){this.x=a[at];this.y=a[at+1];this.z=a[at+2];this.w=a[at+3];return this;}
}
