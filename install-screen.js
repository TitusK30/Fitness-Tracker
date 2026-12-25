// The first screen when a phone opens the link in a browser: how to put the app on the Home Screen.
// It stays away once the app is on the Home Screen, after "Use it in ... instead", and for anyone who already
// has things saved in this browser (the Home Screen app starts empty, so they would seem to lose them).
import { data } from "./store.js";
import { buildIconSvg } from "./icons.js";

const USES_BROWSER_KEY = "fitness-tracker-uses-browser";

const isAndroid = /Android/.test(navigator.userAgent);
const isPhoneOrTablet = isAndroid || /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // an iPad calls itself a Mac
const isHomeScreenApp = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const safariVersion = isAndroid ? 0 : Number(navigator.userAgent.match(/Version\/(\d+).* Safari/)?.[1] ?? 0); // 0 = another browser

function hasThingsSavedHere() {
  const savedLists = [data.workouts, data.savedWorkouts, data.goals, Object.keys(data.crews ?? {})];
  return Boolean(data.racePlan) || savedLists.some((list) => list.length > 0);
}

// Safari keeps moving its Share button, so the small line says where to look in this version.
function getShareStep() {
  if (isAndroid) return { icon: "more", title: "Tap your browser's menu", hint: "The three dots by the address" };
  if (safariVersion >= 27) return { icon: "share", title: "Tap Share in Safari", hint: "Don't see it? Tap the lines left of the address" };
  if (safariVersion === 26) return { icon: "share", title: "Tap Share in Safari", hint: "Don't see it? Tap the three dots first" };
  return { icon: "share", title: safariVersion ? "Tap Share in Safari" : "Tap Share in your browser" };
}

function buildStepHtml({ icon, title, hint }) {
  return `<li>${buildIconSvg(icon)}<span>${title}${hint ? `<small>${hint}</small>` : ""}</span></li>`;
}

function showInstallScreen() {
  const steps = [
    getShareStep(),
    { icon: "addSquare", title: "Tap Add to Home Screen", hint: "Don't see it? Scroll down or tap More" },
    { icon: "check", title: "Open Fitness from your Home Screen" },
  ];
  const installScreen = document.getElementById("install-screen");
  installScreen.innerHTML = `
    <img src="icon-192.png?v=4" alt="" width="104" height="104">
    <h1 class="display-title">Put it on your<br>Home Screen</h1>
    <ol>${steps.map(buildStepHtml).join("")}</ol>
    <button type="button" class="text-button">Use it in ${safariVersion ? "Safari" : "the browser"} instead</button>`;
  installScreen.querySelector("button").addEventListener("click", () => {
    localStorage.setItem(USES_BROWSER_KEY, "yes");
    installScreen.hidden = true;
  });
  installScreen.hidden = false; // style.css hides the rest of the app while this shows
}

const choseBrowser = localStorage.getItem(USES_BROWSER_KEY) === "yes";
if (isPhoneOrTablet && !isHomeScreenApp && !choseBrowser && !hasThingsSavedHere()) showInstallScreen();
