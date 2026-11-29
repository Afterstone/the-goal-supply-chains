import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/newsreader";
import "./styles/tokens.css";
import "./styles/app.css";
import { mountApp } from "./ui/app";

const root = document.querySelector<HTMLDivElement>("#app");

if (root) {
  mountApp(root);
}
