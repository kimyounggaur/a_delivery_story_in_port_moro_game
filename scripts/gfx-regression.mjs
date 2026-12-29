import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { serve, openBrowser, openScene, draw, PLACES,TIMES } from '../screenshot.mjs';
const args=Object.fromEntries(Array.from({length:Math.floor(process.argv.slice(2).length/2)},(_,i)=>[process.argv[2+i*2].replace(/^--/,''),process.argv[3+i*2]]));
const map=args.map??'classic',mode=args.mode??'active',level=Number(args.level??1),root=path.resolve(args.root??'.'),out=path.resolve(args.out??'output/gfx/regression'),frames=args.frames?+args.frames:null;
if(!PLACES[map]||!['active','empty','switch'].includes(mode)||!Number.isInteger(level)||level<1||level>9)throw Error('Invalid mode/map/level');
await fs.mkdir(out,{recursive:true});
const game=await serve(root),browser=await openBrowser({chrome:args.chrome??process.env.GFX_CHROME});
let failed=0;const results=[];
const hash=b=>createHash('sha256').update(b).digest('hex');
async function diff(scene,a,b){
  return scene.page.evaluate(async({a,b})=>{
    const load=async u=>{const img=new Image();img.src=u;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height);};
    const x=await load(a),y=await load(b);let sum=0,big=0,flat=0,flatCount=0,lo=0,n=x.width*x.height,l0=0,l1=0;
    for(let i=0;i<n;i++){let local=0,max=0,f=true,r=i%x.width,col=Math.floor(i/x.width);for(let c=0;c<3;c++){const a=x.data[4*i+c],b=y.data[4*i+c];local+=Math.abs(a-b);max=Math.max(max,Math.abs(a-b));if(r===0||r===x.width-1||col===0||col===x.height-1)f=false;else for(const d of [-1,1,-x.width,x.width])if(Math.abs(a-x.data[4*(i+d)+c])>12)f=false;}
      sum+=local;if(max>8)big++;if(f){flat+=local;flatCount++;}if(col>=x.height/3)lo+=local;
      l0+=.2126*x.data[4*i]+.7152*x.data[4*i+1]+.0722*x.data[4*i+2];l1+=.2126*y.data[4*i]+.7152*y.data[4*i+1]+.0722*y.data[4*i+2];}
    return {mae:sum/(n*3),flat:flatCount?flat/(flatCount*3):null,big:100*big/n,lower:lo/(n*2),brightness:100*(l1-l0)/Math.max(1,l0)};
  },{a:a.url,b:b.url});
}
try{
  const shots=args.shot?[args.shot]:['main',...Object.keys(PLACES[map])],times=args.time?[args.time]:TIMES;
  if(mode==='switch'){
    const scene=await openScene(browser,game.url,{map,shot:shots[0],time:times[0],gfx:true,frames:frames??10,quality:args.quality??'balanced'});
    const original=await draw(scene,0);results.push({level:0,hash:hash(original.png),calls:original.calls,triangles:original.triangles});let l8;await fs.writeFile(path.join(out,'l0.png'),original.png);
    for(let l=1;l<=9;l++){try{const x=await draw(scene,l);await fs.writeFile(path.join(out,'l'+l+'.png'),x.png);const row={level:l,hash:hash(x.png),calls:x.calls,triangles:x.triangles,errors:[...scene.errors]};if(l===8)l8=x.png;if(l===9){row.identicalTo8=!!l8&&l8.equals(x.png);if(!row.identicalTo8)failed++;}results.push(row);console.log(JSON.stringify(row));if(row.errors.length)failed++;
    }catch(e){failed++;results.push({level:l,error:String(e)});console.log(String(e));break;}}
    const back=await draw(scene,0);const equal=original.png.equals(back.png);results.push({restored:equal,hash:hash(back.png)});if(!equal)failed++;await fs.writeFile(path.join(out,'restored.png'),back.png);await scene.close();
  }else for(const shot of shots)for(const time of times){
    const opts={map,shot,time,gfx:true,frames,quality:args.quality??'balanced',empty:mode==='empty',active:mode==='active'};
    const from=mode==='empty'?0:level-1,to=mode==='empty'?1:level;
    const first=await openScene(browser,game.url,{...opts,level:from});const a=await draw(first,from);
    const second=mode==='empty'?first:await openScene(browser,game.url,{...opts,level:to});const b=await draw(second,to);
    const metric=await diff(second,a,b);
    const row={map,shot,time,from,to,frames:second.state.frame,metric,original:{calls:a.calls,triangles:a.triangles,hash:hash(a.png)},candidate:{calls:b.calls,triangles:b.triangles,hash:hash(b.png)},errors:[...first.errors,...second.errors]};
    if(mode==='empty'&&(metric.mae>1||metric.flat>.3||metric.big>5)||row.errors.length)failed++;
    if(mode==='active'){await second.close();await first.close();const repeat=await openScene(browser,game.url,{...opts,level:to});const repeated=await draw(repeat,to);row.repeat=b.png.equals(repeated.png);if(!row.repeat)failed++;await repeat.close();}
    await fs.writeFile(path.join(out,shot+'-'+time+'-l'+from+'.png'),a.png);await fs.writeFile(path.join(out,shot+'-'+time+'-l'+to+'.png'),b.png);
    results.push(row);console.log(JSON.stringify(row));if(mode!=='active'){if(second!==first)await second.close();await first.close();}
  }
}finally{await fs.writeFile(path.join(out,'results.json'),JSON.stringify({mode,failed,results},null,2));await browser.close();game.stop();}
process.exitCode=failed?1:0;
