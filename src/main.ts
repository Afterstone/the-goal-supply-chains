import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/newsreader";
import "./styles/tokens.css";

const root = document.querySelector<HTMLDivElement>("#app");

if (root) {
  root.innerHTML = `
    <main style="max-width: 72ch; margin: 4rem auto; padding: 0 1.5rem;">
      <h1>The Goal in Software Supply Chains</h1>
      <p>Interactive Theory of Constraints simulation baseline ready.</p>
    </main>
  `;
}
