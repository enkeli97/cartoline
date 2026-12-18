import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { startOffline } from "./lib/offline.js";

startOffline();

mount(App, { target: document.getElementById("app")! });
