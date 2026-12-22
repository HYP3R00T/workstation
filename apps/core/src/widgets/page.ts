// The page of an owner's widget: what its file holds, after a look that matches the app and a small way to talk to it.
// It is served with a policy that keeps it apart (http/apart.ts): no network, no session, no reach into the app. All it
// can do is take data and hand an answer to the frame around it (features/widgets/OwnWidgetView.tsx).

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
.row{display:flex;align-items:center;gap:8px}progress{width:100%;accent-color:var(--primary)}
`;

const BRIDGE = `
const widget=(()=>{let data,project;const heard=[];
const tell=(message)=>parent.postMessage(message,"*");
addEventListener("message",(event)=>{if(event.source!==parent)return;const said=event.data;
for(const [name,value] of Object.entries(said.colors??{}))document.documentElement.style.setProperty(name,value);
if("project" in said)project=said.project;
if("data" in said){data=said.data;for(const listener of heard)listener(data)}});
addEventListener("error",(event)=>tell({error:event.message}));
addEventListener("unhandledrejection",(event)=>tell({error:String(event.reason?.message??event.reason)}));
addEventListener("DOMContentLoaded",()=>tell({ready:true}));
return{get data(){return data},get project(){return project},onData(listener){heard.push(listener);if(data!==undefined)listener(data)},answer(value){tell({answer:value})}}})();
`;

export const widgetPage = (html: string, dark: boolean): string =>
  `<!doctype html><meta charset="utf-8"><style>:root{color-scheme:${dark ? "dark" : "light"}}${STYLE}</style><script>${BRIDGE}</script>${html}`;
