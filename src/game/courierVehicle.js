import * as THREE from 'three';

// The Kestrel courier wagon is assembled here; no imported mesh is involved.
export function createCourierVehicle(color = '#91b8cf') {
  const model = new THREE.Group();
  model.name = 'Kestrel courier wagon';
  const bodyMaterial = new THREE.MeshPhysicalMaterial({ color, metalness: .36, roughness: .3, clearcoat: .65 });
  const enamel = new THREE.MeshStandardMaterial({ color: '#f1e6d4', metalness: .12, roughness: .5 });
  const dark = new THREE.MeshStandardMaterial({ color: '#243246', metalness: .22, roughness: .5 });
  const brass = new THREE.MeshStandardMaterial({ color: '#ad7051', metalness: .75, roughness: .3 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#24485d', metalness: .2, roughness: .18, clearcoat: .8 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#18202a', roughness: .96 });
  function part(geometry, material, position, rotation = [0, 0, 0], parent = model) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position); mesh.rotation.set(...rotation);
    mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  const box = (size, mat, pos, rot) => part(new THREE.BoxGeometry(...size), mat, pos, rot);
  function bevelBox(w, h, d, mat, pos, r = .08) {
    const shape = new THREE.Shape();
    shape.moveTo(-w/2+r, -h/2); shape.lineTo(w/2-r, -h/2);
    shape.quadraticCurveTo(w/2, -h/2, w/2, -h/2+r); shape.lineTo(w/2, h/2-r);
    shape.quadraticCurveTo(w/2, h/2, w/2-r, h/2); shape.lineTo(-w/2+r, h/2);
    shape.quadraticCurveTo(-w/2, h/2, -w/2, h/2-r); shape.lineTo(-w/2, -h/2+r);
    shape.quadraticCurveTo(-w/2, -h/2, -w/2+r, -h/2);
    const geo = new THREE.ExtrudeGeometry(shape, { depth:d, bevelEnabled:true, bevelSize:.025, bevelThickness:.025, bevelSegments:2, steps:1 });
    geo.translate(0,0,-d/2); return part(geo,mat,pos);
  }
  bevelBox(1.98,.63,4.43,bodyMaterial,[0,.78,0],.17);
  box([1.83,.17,4.5],dark,[0,.39,0]);
  bevelBox(1.73,.83,2.48,glass,[0,1.33,.34],.2);
  bevelBox(1.9,.16,2.73,enamel,[0,1.82,.36],.06);
  box([1.87,.08,2.64],brass,[0,1.72,.34]);
  box([1.8,.18,1.04],bodyMaterial,[0,1.12,-1.65],[-.08,0,0]);
  box([1.89,.18,.83],bodyMaterial,[0,1.13,1.78]);
  for (const side of [-1,1]) {
    for (const z of [-.9,.18,1.57]) box([.085,.7,.075],bodyMaterial,[side*.86,1.38,z]);
    box([.07,.11,2.75],enamel,[side*.95,1.0,.3]);
    for (const z of [-.62,.66]) {
      box([.035,.42,1.05],bodyMaterial,[side*1.016,.83,z]);
      box([.055,.055,.22],brass,[side*1.043,1.02,z+.25]);
      box([.045,.28,.025],dark,[side*1.04,.76,z+.5]);
    }
    box([.31,.13,.22],dark,[side*1.055,1.27,-.72]);
    box([.035,.09,.16],glass,[side*1.23,1.27,-.72]);
    box([.045,.07,2.75],brass,[side*.75,1.99,.36]);
    for(const z of [-.8,1.52])box([.045,.18,.045],brass,[side*.75,1.89,z]);
    for(const z of [-1.48,1.46]) {
      const guard=part(new THREE.TorusGeometry(.42,.085,6,20,Math.PI),bodyMaterial,[side*1.016,.39,z],[0,Math.PI/2,0]);
      guard.rotation.x=Math.PI/2;
    }
  }
  box([1.45,.09,.5],enamel,[0,2.03,.45]);
  for(const x of [-.55,0,.55])box([.035,.1,.63],brass,[x,2.11,.45]);
  // Distinct stacked lamps, inset split grille, and courier bumpers.
  const lamp = new THREE.MeshStandardMaterial({ color:'#fff5d7',emissive:'#f0ca83',emissiveIntensity:.65 });
  const rear = new THREE.MeshStandardMaterial({ color:'#b64d46',emissive:'#ad312d',emissiveIntensity:.42 });
  for(const side of [-1,1]) {
    for(const y of [.76,.97])part(new THREE.CylinderGeometry(.105,.105,.055,12),lamp,[side*.69,y,-2.27],[Math.PI/2,0,0]);
    box([.28,.14,.05],rear,[side*.68,.92,2.265]);
    box([.19,.08,.07],brass,[side*.82,.51,-2.33]);
    box([.19,.08,.07],brass,[side*.82,.51,2.33]);
  }
  box([.64,.24,.055],dark,[0,.78,-2.26]);
  for(let i=0;i<5;i++)box([.023,.19,.025],brass,[(i-2)*.11,.78,-2.3]);
  box([1.98,.105,.11],enamel,[0,.53,-2.29]);
  box([1.98,.105,.11],enamel,[0,.53,2.29]);
  const wheels=[];
  for(const side of [-1,1]) for(const z of [-1.48,1.46]) {
    const wheel=new THREE.Group();wheel.position.set(side*1.01,.38,z);model.add(wheel);wheels.push(wheel);
    part(new THREE.CylinderGeometry(.365,.365,.27,24),rubber,[0,0,0],[0,0,Math.PI/2],wheel);
    part(new THREE.CylinderGeometry(.263,.263,.285,20),enamel,[0,0,0],[0,0,Math.PI/2],wheel);
    part(new THREE.CylinderGeometry(.113,.113,.31,12),brass,[0,0,0],[0,0,Math.PI/2],wheel);
    for(let i=0;i<6;i++)part(new THREE.BoxGeometry(.3,.4,.039),brass,[0,0,0],[i*Math.PI/3,0,0],wheel);
    const tread=part(new THREE.TorusGeometry(.3,.018,5,24),dark,[side*.148,0,0],[0,Math.PI/2,0],wheel);
    tread.castShadow=false;
  }
  // Seats, steering wheel and parcel shelf remain visible through the wide windows.
  for(const x of [-.43,.43]) {
    bevelBox(.53,.57,.2,enamel,[x,1.13,.43],.1);
    bevelBox(.55,.13,.57,dark,[x,.87,.12],.05);
  }
  part(new THREE.TorusGeometry(.18,.023,6,18),brass,[-.44,1.28,-.47],[.7,0,0]);
  box([1.53,.12,.37],dark,[0,1.08,-.63]);
  model.userData.body=bodyMaterial;
  return { model, bodyMaterial, wheels };
}
