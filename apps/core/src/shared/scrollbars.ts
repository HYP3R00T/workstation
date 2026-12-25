// The scroll bars of pages that Core makes for a frame of the app: an agent's cards and the owner's widgets. They match the
// app's own (styles/index.css in apps/web), rounded, without arrows and not seen until the pointer is on their line, but
// without its script: here the line shows first, and the thumb once the pointer is on it.
export const SCROLLBARS =
  "::-webkit-scrollbar{width:12px;height:12px}::-webkit-scrollbar-button{display:none}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}::-webkit-scrollbar-thumb{border:solid transparent;border-width:1px 3px 1px 1px;border-radius:9999px;background:transparent padding-box}::-webkit-scrollbar-thumb:horizontal{border-width:1px 1px 3px 1px}::-webkit-scrollbar-track:hover{background:#8881}::-webkit-scrollbar-thumb:hover,::-webkit-scrollbar-thumb:active{background-color:var(--border,#8884)}";
