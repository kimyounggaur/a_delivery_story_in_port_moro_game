// Additive candidate B navigation. Candidate A remains the exact, unchanged
// orthogonal core. Each selected extension has ONE explicit city gateway;
// it cannot become a shortcut between two points in the protected core.
import { nearestCandidateRoad, roadRouteCandidate } from './candidateRouting.js';
import {
  nearestFlexibleRoad, routeFlexible, pointOnFlexibleSurface,
  sampleFlexibleHeight, pointInPolygon,
} from './flexibleRoadNetwork.js';
import { segmentBoxInterval } from './trafficGraph.js';

const EPS = 1e-5;
const finitePoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.z);
const same = (a,b) => Math.hypot(a.x-b.x,a.z-b.z) < EPS;
export const isCandidateB = profile => profile?.id === 'b';
export const isAdvancedMap = profile => profile?.id === 'a' || isCandidateB(profile);
const features = profile => isCandidateB(profile) ? profile.bFeatures || [] : [];
const coreLimit = walk => walk ? 585 : 590;
export const inCandidateCore = (x,z,walk=false) => Math.abs(x) <= coreLimit(walk)+EPS && Math.abs(z) <= coreLimit(walk)+EPS;
const baseNetwork = (profile, walk) => walk ? profile.walkNetwork : profile.network;

export function featureAtBPoint(profile, x, z, {walk=false,radius=0}={}) {
  if (!finitePoint({x,z})) return null;
  return features(profile).find(f => pointOnFlexibleSurface(f.network,x,z,{walk,radius})) ?? null;
}

function featureForDestination(profile,x,z,walk) {
  const on = featureAtBPoint(profile,x,z,{walk:true});
  if (on) return on;
  // Map taps on extension land may snap to a nearby eligible road, but
  // never snap an arbitrary ocean/off-map location into a distant feature.
  let best = null;
  for (const f of features(profile)) {
    const onLand = (f.land || []).some(l => pointInPolygon(x,z,l.points));
    if (!onLand) continue;
    const projected = nearestFlexibleRoad(f.network,x,z,{walk});
    if (projected && projected.distance <= 55 && (!best || projected.distance < best.distance)) best = { feature:f,distance:projected.distance };
  }
  return best?.feature ?? null;
}

export function allowBPosition(profile,x,z,{walk=false,radius=walk ? .38 : 1.25}={}) {
  if (!finitePoint({x,z})) return false;
  // EXACT historic movement envelope wherever no extension is selected.
  if (inCandidateCore(x,z,walk)) return true;
  return Boolean(featureAtBPoint(profile,x,z,{walk,radius}));
}

export function sampleBHeight(profile,x,z,{walk=false}={}) {
  // Candidate A uses its historical flat ground, including its gateway
  // approach. The new hill grade begins strictly outside that core.
  if (inCandidateCore(x,z,walk)) return 0;
  const f = featureAtBPoint(profile,x,z,{walk});
  if (!f) return 0;
  const y = typeof f.heightAt === 'function' ? f.heightAt(x,z) :
    sampleFlexibleHeight(f.network,x,z,{walk});
  return Number.isFinite(y) ? y : 0;
}

// The camera and ground decals can look over terrain outside the travel
// corridors. Sampling the authored land doesn't authorize actor movement.
export function sampleBTerrainHeight(profile,x,z) {
  if (!finitePoint({x,z}) || inCandidateCore(x,z)) return 0;
  const feature = featureAtBPoint(profile,x,z,{walk:true}) ??
    features(profile).find(f=>(f.land||[]).some(l=>pointInPolygon(x,z,l.points)));
  const height=feature?.heightAt?.(x,z);
  return Number.isFinite(height) ? height : 0;
}

export function nearestHybridRoad(profile,x,z,walk=false) {
  if (!finitePoint({x,z})) return null;
  if (inCandidateCore(x,z,walk)) return nearestCandidateRoad(baseNetwork(profile,walk),x,z,{walk});
  const feature = featureForDestination(profile,x,z,walk);
  if (!feature) {
    // A tiny tolerance just outside the historical boundary supports
    // recovery/map taps on the original rim without opening the ocean.
    if (Math.abs(x)<=600 && Math.abs(z)<=600) return nearestCandidateRoad(baseNetwork(profile,walk),x,z,{walk});
    return null;
  }
  // A marked walking-only surface (pier, stairs, footpath) is an
  // invalid vehicle destination, not a silently changed waypoint.
  if (!walk && pointOnFlexibleSurface(feature.network,x,z,{walk:true}) &&
      !pointOnFlexibleSurface(feature.network,x,z,{walk:false})) return null;
  const pos = nearestFlexibleRoad(feature.network,x,z,{walk});
  if (!pos || pos.distance>55 || !allowBPosition(profile,pos.x,pos.z,{walk,radius:walk ? .38 : 1.25})) return null;
  return pos;
}

function zone(profile,p,walk) {
  if (inCandidateCore(p.x,p.z,walk)) return null;
  return featureForDestination(profile,p.x,p.z,walk);
}
function appendPath(target, path) {
  if (!path?.length) return false;
  if (target.length && !same(target.at(-1),path[0])) return false;
  for (const p of path) if (!target.length || !same(target.at(-1),p)) target.push({x:p.x,z:p.z});
  return true;
}

/** Routes wholly inside A are byte-for-byte the original candidate guide.
 * The additive B graph can only be entered/exited at its validated gatewayInner.
 * A disconnected path returns [], never an invented straight connector.
 */
export function routeHybrid(profile,from,to,walk=false) {
  if (!finitePoint(from)||!finitePoint(to)) return [];
  if (inCandidateCore(from.x,from.z,walk)&&inCandidateCore(to.x,to.z,walk)) return roadRouteCandidate(baseNetwork(profile,walk),from,to,{walk});
  const f=zone(profile,from,walk), t=zone(profile,to,walk);
  // An off-map/ocean target does not have a valid route. The narrow
  // original rim is still eligible for its historical snap.
  const withinRim = p=>Math.abs(p.x)<=600&&Math.abs(p.z)<=600;
  if ((!f&&!withinRim(from))||(!t&&!withinRim(to))) return [];
  if (!walk && t && pointOnFlexibleSurface(t.network,to.x,to.z,{walk:true}) &&
      !pointOnFlexibleSurface(t.network,to.x,to.z,{walk:false})) return [];
  // Do not silently route a land destination to a remote road.
  if (t && (nearestFlexibleRoad(t.network,to.x,to.z,{walk})?.distance??Infinity)>55) return [];
  if (f&&f===t) return routeFlexible(f.network,from,to,{walk}).points.map(p=>({x:p.x,z:p.z}));
  const path=[];
  const fromGateway=f?.gatewayInner??f?.gateway;
  const toGateway=t?.gatewayInner??t?.gateway;
  if (f) {
    const local=routeFlexible(f.network,from,fromGateway,{walk});
    if (!local.reachable||!appendPath(path,local.points)) return [];
  }
  const city=roadRouteCandidate(baseNetwork(profile,walk),fromGateway??from,toGateway??to,{walk,allowRim:false});
  if (!appendPath(path,city)) return [];
  if (t) {
    const local=routeFlexible(t.network,toGateway,to,{walk});
    if (!local.reachable||!appendPath(path,local.points)) return [];
  }
  return path;
}

/** Test every substep, not only the new position: at high speed a user
 * cannot tunnel across a gap into a pier, foot-only road, or ocean.
 * On collision stop at the last legal sample (rather than teleport
 * to a clamped coordinate on an unrelated road).
 */
export function constrainBMotion(profile,before,current,{walk=false,radius=walk ? .38 : 1.25}={}) {
  const dx=current.x-before.x,dz=current.z-before.z,len=Math.hypot(dx,dz);
  const stepCount=Math.max(1,Math.ceil(len/.35));
  let safeX=before.x,safeZ=before.z;
  for(let i=1;i<=stepCount;i++){
    const t=i/stepCount,x=before.x+dx*t,z=before.z+dz*t;
    if(!allowBPosition(profile,x,z,{walk,radius})){
      current.x=safeX;current.z=safeZ;return true;
    }
    safeX=x;safeZ=z;
  }
  return false;
}

// Three.js yaw around Y: x'=cos*x + sin*z; z'=-sin*x + cos*z.
// Transform a segment to building local space and intersect its true OBB,
// instead of treating the enclosing AABB as if it were a solid building.
export function orientedSegmentInterval(a,b,box,padding=0) {
  const c=Math.cos(box.yaw||0),s=Math.sin(box.yaw||0);
  const local=p=>{const dx=p.x-box.x,dz=p.z-box.z;return{x:c*dx-s*dz,z:s*dx+c*dz};};
  return segmentBoxInterval(local(a),local(b),{minX:-box.w/2,maxX:box.w/2,minZ:-box.d/2,maxZ:box.d/2},padding);
}

export function orientedSegmentHits(index,a,b,padding=0) {
  if (!index) return null;
  const boxes=index.query(Math.min(a.x,b.x)-padding,Math.max(a.x,b.x)+padding,
    Math.min(a.z,b.z)-padding,Math.max(a.z,b.z)+padding);
  let best=null;
  for(const box of boxes){
    const hit=orientedSegmentInterval(a,b,box,padding);
    if(hit&&(!best||hit.enter<best.enter)) best={...hit,box};
  }
  return best;
}

export function orientedCameraSafePoint(index,anchor,desired,padding=.45,clearance=.35) {
  const hit=orientedSegmentHits(index,anchor,desired,padding);
  if(!hit)return desired;
  const len=Math.hypot(desired.x-anchor.x,desired.z-anchor.z);
  const t=len>EPS?Math.max(0,hit.enter-clearance/len):0;
  return {x:anchor.x+(desired.x-anchor.x)*t,y:anchor.y+(desired.y-anchor.y)*t,z:anchor.z+(desired.z-anchor.z)*t};
}
