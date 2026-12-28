// Runs beside each page, apart from its code. Gives the page of Core, the first screen or the find bar its few
// functions; the app checks again who asks (window/requests.ts).
import type { AboutApp, DesktopApp } from "@workstation/protocol";
import { contextBridge, ipcRenderer } from "electron";
import {
  CHANNELS,
  type FindBridge,
  type FindCount,
  type Screen,
  type ScreenBridge,
} from "./bridge.ts";
import { scrollAroundFrames } from "./scrolling/scroll-around.ts";

if (location.protocol === "file:" && location.pathname.endsWith("/find.html")) {
  const bridge: FindBridge = {
    look: (text, step) => ipcRenderer.send(CHANNELS.findLook, text, step),
    close: () => ipcRenderer.send(CHANNELS.findClose),
    onCount: (listener) => {
      ipcRenderer.on(CHANNELS.findCount, (_event, count: FindCount) =>
        listener(count),
      );
    },
    onOpen: (listener) => {
      ipcRenderer.on(CHANNELS.findOpen, (_event, colours) => listener(colours));
    },
  };
  contextBridge.exposeInMainWorld("workstationFind", bridge);
} else if (location.protocol === "file:") {
  const bridge: ScreenBridge = {
    now: () => ipcRenderer.invoke(CHANNELS.screenNow),
    do: (deed) => ipcRenderer.invoke(CHANNELS.screenDo, deed),
    onChange: (listener) => {
      ipcRenderer.on(CHANNELS.screen, (_event, screen: Screen) =>
        listener(screen),
      );
    },
  };
  contextBridge.exposeInMainWorld("workstationScreen", bridge);
} else {
  const bridge: Required<DesktopApp> = {
    about: () => ipcRenderer.invoke(CHANNELS.about),
    accelerate: (on) => ipcRenderer.invoke(CHANNELS.accelerate, on),
    spelling: (on) => ipcRenderer.invoke(CHANNELS.spelling, on),
    startAgain: () => ipcRenderer.invoke(CHANNELS.again),
    onChange: (listener) => {
      ipcRenderer.on(CHANNELS.aboutChanged, (_event, about: AboutApp) =>
        listener(about),
      );
    },
  };
  contextBridge.exposeInMainWorld("workstationDesktop", bridge);
  scrollAroundFrames();
}
