import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { watchUpdates } from "./lib/app-update.js";
import { startOffline } from "./lib/offline.js";

startOffline();
// In development Vite serves the modules: a cached shell would only get in the way.
if (import.meta.env.PROD && "serviceWorker" in navigator)
  watchUpdates(navigator.serviceWorker, document, () => location.reload()).catch((e) => console.error("service worker not registered", e));

mount(App, { target: document.getElementById("app")! });
