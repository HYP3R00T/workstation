// The scroll bars of pages that Core makes for a frame of the app: an agent's cards and the owner's widgets. They match the
// app's own (styles/index.css in apps/web), narrow, without arrows and not seen until the pointer is on their line, but
// without its script: here the line shows first, and the thumb once the pointer is on it.
export const SCROLLBARS =
  "::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-button{display:none}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}::-webkit-scrollbar-thumb{border:2px solid transparent;border-radius:9999px;background:transparent content-box}::-webkit-scrollbar-track:hover{background:#8882}::-webkit-scrollbar-thumb:hover,::-webkit-scrollbar-thumb:active{background-color:#888a}";
