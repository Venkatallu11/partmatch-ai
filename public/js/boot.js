// Runs before the page is drawn, so app pages never flash the home page first.
document.documentElement.classList.toggle('in-app', location.pathname !== '/');
