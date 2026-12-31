// Runs before the page is drawn.

// Showcase: the whole site runs in the visitor's browser with sample offers, and
// needs no server, database or keys. Set this to false to run the real product,
// then follow LAUNCH.md.
const SHOWCASE = true;

document.documentElement.classList.toggle('is-showcase', SHOWCASE);
// So app pages never flash the home page first.
document.documentElement.classList.toggle('in-app', location.pathname !== '/');
