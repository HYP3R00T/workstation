// The page of an owner's widget: what its file holds, after a look that matches the app and a small way to talk to it.
// It is served with a policy that keeps it apart (http/apart.ts): no network, no session, no reach into the app. All it
// can do is ask the frame around it (features/widgets/OwnWidgetView.tsx) for data, and hand it an answer.

const STYLE = `
*{box-sizing:border-box}
body{margin:0;font:14px/1.45 system-ui,sans-serif;color:var(--foreground,CanvasText);overflow-wrap:break-word}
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
.dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--muted-foreground);opacity:.5;translate:0 -1px}.dot:not([style=""]){opacity:1}
progress{appearance:none;display:block;height:4px;margin:2px 0 6px;border:0;border-radius:2px;overflow:hidden;background:var(--border)}progress::-webkit-progress-bar{background:var(--border)}progress::-webkit-progress-value{background:var(--muted-foreground)}progress::-moz-progress-bar{background:var(--muted-foreground)}
.row{display:flex;align-items:center;gap:8px}progress{width:100%}
`;

/** `taught`: whether the page round it may add what lets the person point at things in it, which is code. */
const bridge = (taught: boolean) => `
const widget=(()=>{let data,project,greeted=false;const heard=[],reads=[];
const tell=(message)=>parent.postMessage(message,"*");
const ask=(read)=>{read.path=typeof read.from==="function"?read.from():read.from;tell({read:read.path})};
addEventListener("message",(event)=>{if(event.source!==parent)return;const said=event.data;
for(const [name,value] of Object.entries(said.colors??{}))document.documentElement.style.setProperty(name,value);
if(said.colors&&!greeted){greeted=true;project=said.project;reads.forEach(ask)}
if("pick" in said){if(${taught}&&said.code){const script=document.createElement("script");script.textContent=said.code;document.head.append(script)}
globalThis.workstationPick?.(said.pick?(part)=>tell({part:part??null}):undefined)}
if("data" in said){data=said.data;for(const listener of heard)listener(data)}
if(said.read)for(const {path,listener} of reads)if(path===said.read.path)listener(said.read.value)});
addEventListener("error",(event)=>tell({error:event.message}));
addEventListener("unhandledrejection",(event)=>tell({error:String(event.reason?.message??event.reason)}));
addEventListener("DOMContentLoaded",()=>tell({ready:true}));
const make=(tag,className,...children)=>{const element=document.createElement(tag);element.className=className;element.append(...children);return element};
return{get data(){return data},get project(){return project},
onData(listener){heard.push(listener);if(data!==undefined)listener(data)},
read(from,listener){const read={from,listener};reads.push(read);if(greeted)ask(read)},
answer(value){tell({answer:value})},open(address){tell({open:address})},idle(on=true){tell({idle:on})},
ago(at){const s=(Date.now()-at)/1000,[n,unit]=s<60?[0]:s<3600?[s/60,"min"]:s<86400?[s/3600,"h"]:[s/86400,"d"];return unit?Math.floor(n)+" "+unit:"now"},
rows(place,items,none=""){place.replaceChildren(...items.map(({dot,text,note,more,open})=>{
const row=make(open?"button":"div","item",make("span","",make("b","",text),...(more?[make("em","",more)]:[])),make("small","",note??""));
if(dot!==undefined){const mark=make("i","dot");mark.style.background=dot?"var(--"+dot+")":"";row.prepend(mark)}
if(open)row.onclick=()=>widget.open(open);return row}),...(items.length||!none?[]:[make("p","muted",none)]))}}})();
`;

export const widgetPage = (
  html: string,
  dark: boolean,
  taught: boolean,
): string =>
  `<!doctype html><meta charset="utf-8"><style>:root{color-scheme:${dark ? "dark" : "light"}}${STYLE}</style><script>${bridge(taught)}</script>${html}`;
