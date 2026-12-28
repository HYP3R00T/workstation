// The page of an owner's widget: its component, a look that matches the app, and a small way to talk to it. It is served
// with a policy that keeps it apart (http/apart.ts): no network, no session, no reach into the app. All it can do is ask
// the frame around it (features/apps/widgets/WidgetPage.tsx) for data and icons, hand it an answer, and say how high it
// is.
//
// The component is drawn in here and not in Core, whole, once the frame said where it is, and again when something it
// read has changed.
import { SCROLLBARS } from "../../base/shared/scrollbars.ts";
import type { Compiled } from "./compiled.ts";

const STYLE = `
*{box-sizing:border-box}
body{display:flow-root;margin:0;font:14px/1.45 system-ui,sans-serif;color:var(--foreground,CanvasText);overflow-wrap:break-word}
h1,h2,h3{margin:0 0 .4em;font-size:1em;font-weight:600}p,ul,ol{margin:0 0 .5em}ul,ol{padding-left:1.2em}
small,.muted{color:var(--muted-foreground);font-size:12px}a{color:inherit}
table{width:100%;border-collapse:collapse}th,td{padding:3px 6px 3px 0;text-align:left;border-bottom:1px solid var(--border)}th{color:var(--muted-foreground);font-weight:500;font-size:12px}
button,input,select,textarea{font:inherit;color:inherit;border:1px solid var(--border);border-radius:8px;padding:4px 10px;background:transparent}
input[type=checkbox],input[type=radio]{accent-color:var(--primary);width:auto;padding:0}
button{cursor:pointer;background:var(--secondary);color:var(--secondary-foreground);border-color:transparent}button:hover{opacity:.85}button:disabled{opacity:.5;cursor:default}
button.primary{background:var(--primary);color:var(--primary-foreground)}
:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
.big{font-size:24px;font-weight:600;font-variant-numeric:tabular-nums}
.small{font-size:12px}.ends{display:flex;justify-content:space-between;gap:12px;font-size:12px;font-variant-numeric:tabular-nums}
.item{display:flex;align-items:baseline;gap:8px;width:100%;padding:4px;background:none;color:inherit;border:0;border-radius:6px;text-align:left}button.item:hover{opacity:1;background:var(--accent)}
.item>span{flex:1;min-width:0}.item b,.item em{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;font-style:normal}.item em,.item small{color:var(--muted-foreground);font-size:12px}
.icon{flex:none;display:inline-grid;place-items:center;width:16px;height:16px;color:var(--muted-foreground);font-size:14px;line-height:1}.item>.icon{align-self:center}.icon svg{display:block;width:100%;height:100%}
.dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--muted-foreground);opacity:.5;translate:0 -1px}.dot:not([style=""]){opacity:1}
progress{appearance:none;display:block;height:4px;margin:2px 0 6px;border:0;border-radius:2px;overflow:hidden;background:var(--border)}progress::-webkit-progress-bar{background:var(--border)}progress::-webkit-progress-value{background:var(--muted-foreground)}progress::-moz-progress-bar{background:var(--muted-foreground)}
.row{display:flex;align-items:center;gap:8px}progress{width:100%}
`;

/** The page round it may add what lets the person point at things in it, which is code. */
const BRIDGE = `
const widget=(()=>{let data,project;const values=new Map(),waiting=new Map(),icons=new Map();
const tell=(message)=>parent.postMessage(message,"*");
addEventListener("message",(event)=>{if(event.source!==parent)return;const said=event.data;
for(const [name,value] of Object.entries(said.colors??{}))document.documentElement.style.setProperty(name,value);
if("pick" in said){if(said.code){const script=document.createElement("script");script.textContent=said.code;document.head.append(script)}
globalThis.workstationPick?.(said.pick?(part)=>tell({part:part??null}):undefined)}
let news=false;
if(said.read){const {path,value}=said.read;values.set(path,value);const wait=waiting.get(path);waiting.delete(path);if(wait)wait.done(structuredClone(value));else news=true}
if(said.icon){const {name,markup}=said.icon;icons.get(name)?.done(markup)}
if("data" in said){data=said.data;news=true}
if(said.colors&&!greeted){greeted=true;project=said.project;news=true}
if(news)draw()});
addEventListener("error",(event)=>tell({error:event.message}));
addEventListener("unhandledrejection",(event)=>tell({error:String(event.reason?.message??event.reason)}));
addEventListener("DOMContentLoaded",()=>{tell({ready:true});
new ResizeObserver(()=>{const {height}=document.body.getBoundingClientRect();if(shown!==undefined&&height>0)tell({height:Math.ceil(height)})}).observe(document.body)});
addEventListener("click",(event)=>{const at=event.target.closest?.("[data-open],[data-answer]");if(!at)return;
if(at.dataset.open!==undefined)widget.open(at.dataset.open);if(at.dataset.answer!==undefined)widget.answer(JSON.parse(at.dataset.answer))});
let greeted=false,render,scripts=[],shown,drawing=false,again=false;
const typing=()=>document.activeElement?.matches("input:not([type=checkbox],[type=radio],[type=button]),textarea,select");
addEventListener("focusout",()=>setTimeout(draw));
async function draw(){if(!greeted||!render)return;if(drawing){again=true;return}drawing=true;
try{do{again=false;const html=await render();if(again||html===shown||typing())continue;
shown=html;document.body.innerHTML=html;for(const script of scripts)await script()}while(again)}
catch(error){tell({error:String(error?.message??error)})}finally{drawing=false}}
setInterval(()=>{if(!document.hidden)draw()},60000);
globalThis.startWidget=(component,code)=>{render=component;scripts=code;draw()};
return{get data(){return data},get project(){return project},
read(path){if(values.has(path))return Promise.resolve(structuredClone(values.get(path)));
let wait=waiting.get(path);if(!wait){wait={};wait.value=new Promise((done)=>{wait.done=done});waiting.set(path,wait);tell({read:path})}return wait.value},
icon(name="square"){let icon=icons.get(name);if(!icon){icon={};icon.value=new Promise((done)=>{icon.done=done});icons.set(name,icon);tell({icon:name})}return icon.value},
answer(value){tell({answer:value})},open(address){tell({open:address})},idle(on=true){tell({idle:on})},
ago(at){const s=(Date.now()-at)/1000,[n,unit]=s<60?[0]:s<3600?[s/60,"min"]:s<86400?[s/3600,"h"]:[s/86400,"d"];return unit?Math.floor(n)+" "+unit:"now"}}})();
`;

/** Code inside a script element, which a text in it must not end. */
const within = (code: string) => code.replaceAll(/<(?=\/script|!--)/gi, "<\\");

export const widgetPage = ({ code, css }: Compiled, dark: boolean): string =>
  `<!doctype html><meta charset="utf-8"><style>:root{color-scheme:${dark ? "dark" : "light"}}${SCROLLBARS}${STYLE}</style><style>${css.replaceAll(/<\/style/gi, "<\\/style")}</style><script>${BRIDGE}</script><body><script>${within(code)}</script>`;
