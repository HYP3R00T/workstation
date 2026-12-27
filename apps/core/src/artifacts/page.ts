// An artifact's page as it is sent to a frame of the app: as the agent wrote it, with what lets the person point at
// things in it. It is served apart (http/apart.ts): no network, no session, no reach into the app.

/** The app around it adds the code for pointing (in-page-pick.js) when the person first points. */
const BRIDGE = `addEventListener("message",(event)=>{if(event.source!==parent||!("pick" in Object(event.data)))return;const {code,pick}=event.data;
if(code){const script=document.createElement("script");script.textContent=code;document.head.append(script);script.remove()}
globalThis.workstationPick?.(pick?(part)=>parent.postMessage({part:part??null},"*"):undefined)});
addEventListener("keydown",(event)=>{if(event.key==="Escape"&&!event.defaultPrevented)parent.postMessage({escape:true},"*")});
if(parent!==window)parent.postMessage({ready:true},"*");`;

export const artifactPage = (html: string): string =>
  `${/^\s*(<!--[\s\S]*?-->\s*)*<!doctype/i.test(html) ? "" : "<!doctype html>"}${html}\n<script>${BRIDGE}</script>`;
