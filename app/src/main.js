import "@fontsource-variable/hanken-grotesk/wght.css";
import "@fontsource-variable/newsreader/wght.css";
import "./style.css";
import { checkPage } from "./check.js";
import { evidencePage } from "./evidence.js";

const main = document.getElementById("main");
let check;

function route(first) {
  const evidence = location.hash.startsWith("#/evidence");
  for (const a of document.querySelectorAll("nav [data-route]")) {
    if ((a.dataset.route === "evidence") === evidence) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  // The contract page is kept so that what the user typed survives a visit to the evidence page.
  main.replaceChildren(evidence ? evidencePage() : (check ??= checkPage()));
  if (!first) {
    main.focus({ preventScroll: true });
    scrollTo(0, 0);
  }
}

addEventListener("hashchange", () => {
  if (location.hash === "#main") return;
  route(false);
});
route(true);
